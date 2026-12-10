"use strict";

const $ = (id) => document.getElementById(id);
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
};

const QUEUE_KEY = "tracker.queue";
const MAX_QUEUE = 2000; // oldest points are dropped beyond this
const BATCH = 100;      // points per request

let queue = loadQueue();
let watchId = null;
let timer = null;
let wakeLock = null;
let latest = null;      // last GPS fix
let battery = null;
let sending = false;
let running = false;
let firstFixSent = false;
let sentTotal = 0;
let lastSentAt = null;

/* ---------- helpers ---------- */

function loadQueue() {
  try {
    const q = JSON.parse(ls.get(QUEUE_KEY) || "[]");
    return Array.isArray(q) ? q : [];
  } catch { return []; }
}
function saveQueue() { ls.set(QUEUE_KEY, JSON.stringify(queue)); }

function deviceId() {
  let id = ls.get("tracker.id");
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + Math.random().toString(36).slice(2))
      .replace(/[^A-Za-z0-9_-]/g, "");
    ls.set("tracker.id", id);
  }
  return id;
}

function platformName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android phone";
  if (/Windows/.test(ua)) return "Windows PC";
  if (/Mac/.test(ua)) return "Mac";
  if (/Linux/.test(ua)) return "Linux PC";
  return "Device";
}

function readCfg() {
  return {
    name: $("name").value.trim(),
    key: $("key").value.trim(),
    interval: Math.max(1, Number($("interval").value) || 10),
  };
}

function note(text, kind) {
  const m = $("msg");
  m.textContent = text;
  m.className = "note" + (kind ? " " + kind : "");
}

function setPill(text, kind) {
  const p = $("pill");
  p.textContent = text;
  p.className = "pill" + (kind ? " " + kind : "");
}

function setRunningUi(on) {
  running = on;
  const b = $("toggle");
  b.textContent = on ? "Stop tracking" : "Start tracking";
  b.classList.toggle("stop", on);
  $("key").disabled = on;
  $("interval").disabled = on;
  if (!on) setPill("Stopped");
}

function render() {
  const p = latest;
  $("r-lat").textContent = p ? p.lat.toFixed(6) : "—";
  $("r-lng").textContent = p ? p.lng.toFixed(6) : "—";
  $("r-alt").textContent = p ? (p.alt != null ? p.alt.toFixed(1) + " m" : "n/a") : "—";
  $("r-acc").textContent = p && p.acc != null ? "±" + Math.round(p.acc) + " m" : "—";
  $("r-speed").textContent = p && p.speed != null ? (p.speed * 3.6).toFixed(1) + " km/h" : "—";
  $("r-last").textContent = lastSentAt ? new Date(lastSentAt).toLocaleTimeString() : "—";
  $("r-sent").textContent = String(sentTotal);
  $("r-queued").textContent = String(queue.length);
}

/* ---------- location ---------- */

function onPosition(pos) {
  const c = pos.coords;
  latest = {
    lat: c.latitude, lng: c.longitude, alt: c.altitude, acc: c.accuracy,
    altAcc: c.altitudeAccuracy, speed: c.speed, heading: c.heading, fix: pos.timestamp,
  };
  setPill("Tracking", "ok");
  render();
  if (!firstFixSent) { firstFixSent = true; tick(); } // send the first fix right away
}

function onGeoError(err) {
  if (err.code === 1) {
    note("Location permission denied. Allow location for this site in your browser settings, then press Start again.", "bad");
    stop();
  } else {
    setPill("Waiting for GPS", "warn");
    note("Waiting for a location fix…", "warn");
  }
}

/** Every interval: queue the latest fix (with a fresh send time) and try to upload. */
function tick() {
  if (!latest) return;
  const now = Date.now();
  queue.push({
    t: now,
    lat: latest.lat, lng: latest.lng, alt: latest.alt, acc: latest.acc, altAcc: latest.altAcc,
    speed: latest.speed, heading: latest.heading,
    age: Math.max(0, now - latest.fix),
    battery: battery ? Math.round(battery.level * 100) : null,
    charging: battery ? battery.charging : null,
  });
  if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
  saveQueue();
  render();
  flush();
}

async function flush() {
  if (sending || !queue.length) return;
  const cfg = readCfg();
  if (!cfg.key) return;

  sending = true;
  const batch = queue.slice(0, BATCH);
  let more = false;
  try {
    const res = await fetch("/api/ingest", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": cfg.key },
      body: JSON.stringify({
        device: { id: deviceId(), name: cfg.name || platformName(), platform: platformName(), interval: cfg.interval },
        points: batch,
      }),
    });
    if (res.ok) {
      const sent = new Set(batch);
      queue = queue.filter((p) => !sent.has(p));
      saveQueue();
      sentTotal += batch.length;
      lastSentAt = Date.now();
      note("Sending OK.", "ok");
      more = queue.length > 0;
    } else {
      const e = await res.json().catch(() => ({}));
      note(res.status === 401 ? "The server rejected the access key." : e.error || "Server error " + res.status, "bad");
    }
  } catch {
    note("Offline. Points are saved and will be sent when the connection returns.", "warn");
  } finally {
    sending = false;
    render();
  }
  if (more) flush();
}

/* ---------- screen wake lock (keeps the page alive while it is visible) ---------- */

async function lockScreen() {
  try {
    if ("wakeLock" in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
    }
  } catch { /* not allowed (e.g. low battery); tracking still works */ }
}

document.addEventListener("visibilitychange", () => {
  if (running && document.visibilityState === "visible") { lockScreen(); flush(); }
});
window.addEventListener("online", flush);

/* ---------- start / stop ---------- */

function start() {
  const cfg = readCfg();
  if (!cfg.name) { note("Give this device a name.", "bad"); $("name").focus(); return; }
  if (!cfg.key) { note("Enter the access key.", "bad"); $("key").focus(); return; }
  if (!("geolocation" in navigator)) { note("This browser has no geolocation support.", "bad"); return; }

  ls.set("tracker.name", cfg.name);
  ls.set("tracker.key", cfg.key);
  ls.set("tracker.interval", String(cfg.interval));
  ls.set("tracker.running", "1");

  firstFixSent = false;
  setRunningUi(true);
  setPill("Waiting for GPS", "warn");
  note("Starting…");

  watchId = navigator.geolocation.watchPosition(onPosition, onGeoError, {
    enableHighAccuracy: true, maximumAge: 0, timeout: 30000,
  });
  timer = setInterval(tick, cfg.interval * 1000);
  lockScreen();
}

function stop() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  if (timer !== null) clearInterval(timer);
  watchId = timer = null;
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  ls.set("tracker.running", "0");
  setRunningUi(false);
}

/* ---------- init ---------- */

$("name").value = ls.get("tracker.name") || platformName();
$("key").value = ls.get("tracker.key") || "";
$("interval").value = ls.get("tracker.interval") || "10";
$("name").addEventListener("change", () => ls.set("tracker.name", $("name").value.trim()));
$("toggle").addEventListener("click", () => (running ? stop() : start()));

if (navigator.getBattery) navigator.getBattery().then((b) => { battery = b; }).catch(() => {});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

render();
// Opening the page resumes tracking automatically once it has been started on this device.
if (ls.get("tracker.running") === "1" && $("key").value) start();
