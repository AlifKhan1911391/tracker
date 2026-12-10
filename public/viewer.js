"use strict";

const $ = (id) => document.getElementById(id);
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
};

const POLL_MS = 5000;
const COLORS = ["#e4572e", "#2e86ab", "#3a9d5d", "#a259c4", "#d98e04", "#17a2a2", "#c2185b", "#5c6bc0"];

let map;
let accCircle = null;
let selectedId = null;
let fitted = false;
let data = { now: Date.now(), devices: [] };
const markers = new Map(); // id -> { marker, sig }
const trails = new Map();  // id -> L.polyline
const trailOff = new Set(readJson("viewer.trailOff", []));

function readJson(key, fallback) {
  try { return JSON.parse(ls.get(key) || "") ?? fallback; } catch { return fallback; }
}

/* ---------- small helpers ---------- */

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text; // textContent only: device names are user input
  return e;
}

function colorFor(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

function statusOf(d, now) {
  const age = now - d.updated;
  if (age < Math.max(30000, (d.interval || 10) * 2500)) return "live";
  return age < 300000 ? "idle" : "offline";
}

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return "just now";
  if (s < 60) return s + "s ago";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m ago";
  const h = Math.floor(m / 60);
  return h < 48 ? h + "h ago" : Math.floor(h / 24) + "d ago";
}

const fmt = (v, digits, unit = "") => (v == null ? "n/a" : v.toFixed(digits) + unit);

/* ---------- map ---------- */

function initMap() {
  map = L.map("map", { worldCopyJump: true }).setView([20, 0], 2);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
}

function pinIcon(name, color, status) {
  const pin = el("div", "pin " + status);
  pin.style.setProperty("--c", color);
  pin.append(el("span", "dot"), el("span", "lbl", name));
  return L.divIcon({ html: pin, className: "", iconSize: [0, 0] });
}

function syncMap() {
  const ids = new Set();
  for (const d of data.devices) {
    if (!d.last) continue;
    ids.add(d.id);
    const status = statusOf(d, data.now);
    const color = colorFor(d.id);
    const pos = [d.last.lat, d.last.lng];
    const sig = [d.name, status, color].join("|");

    let m = markers.get(d.id);
    if (!m) {
      const marker = L.marker(pos, { icon: pinIcon(d.name, color, status), keyboard: false }).addTo(map);
      marker.on("click", () => select(d.id, false));
      m = { marker, sig };
      markers.set(d.id, m);
    } else {
      m.marker.setLatLng(pos);
      if (m.sig !== sig) { m.marker.setIcon(pinIcon(d.name, color, status)); m.sig = sig; }
    }

    // trail
    const path = d.history.map((p) => [p.lat, p.lng]);
    let line = trails.get(d.id);
    if (trailOff.has(d.id) || path.length < 2) {
      if (line) { line.remove(); trails.delete(d.id); }
    } else if (!line) {
      line = L.polyline(path, { color, weight: 3, opacity: 0.7 }).addTo(map);
      trails.set(d.id, line);
    } else {
      line.setLatLngs(path);
    }
  }
  for (const [id, m] of markers) if (!ids.has(id)) { m.marker.remove(); markers.delete(id); }
  for (const [id, l] of trails) if (!ids.has(id)) { l.remove(); trails.delete(id); }
  drawAccuracy();
}

function drawAccuracy() {
  if (accCircle) { accCircle.remove(); accCircle = null; }
  const d = data.devices.find((x) => x.id === selectedId);
  if (d && d.last && d.last.acc != null) {
    accCircle = L.circle([d.last.lat, d.last.lng], {
      radius: d.last.acc, color: colorFor(d.id), weight: 1, fillOpacity: 0.12, interactive: false,
    }).addTo(map);
  }
}

function fitAll() {
  const pts = data.devices.filter((d) => d.last).map((d) => [d.last.lat, d.last.lng]);
  if (!pts.length) return;
  map.fitBounds(L.latLngBounds(pts).pad(0.3), { maxZoom: 16 });
}

function select(id, fly = true) {
  selectedId = id;
  const d = data.devices.find((x) => x.id === id);
  if (fly && d && d.last) map.flyTo([d.last.lat, d.last.lng], Math.max(map.getZoom(), 16));
  renderList();
  drawAccuracy();
}

/* ---------- device list ---------- */

function stat(label, value) {
  const wrap = el("div");
  wrap.append(el("span", "", label), el("b", "", value));
  return wrap;
}

function renderList() {
  const box = $("list");
  box.replaceChildren();

  if (!data.devices.length) {
    box.append(el("p", "empty", "No devices yet. Open the tracker page on a phone or computer and press Start tracking."));
    return;
  }

  const order = { live: 0, idle: 1, offline: 2 };
  const devices = [...data.devices].sort(
    (a, b) => order[statusOf(a, data.now)] - order[statusOf(b, data.now)] || a.name.localeCompare(b.name)
  );

  for (const d of devices) {
    const status = statusOf(d, data.now);
    const p = d.last;
    const card = el("div", "dev" + (d.id === selectedId ? " sel" : ""));
    card.addEventListener("click", () => select(d.id));

    const head = el("div", "dev-head");
    const sw = el("span", "sw");
    sw.style.background = colorFor(d.id);
    const chip = el("span", "pill " + (status === "live" ? "ok" : status === "idle" ? "warn" : ""), status);
    head.append(sw, el("span", "nm", d.name), el("span", "idn", "#" + d.id.slice(-4)), chip);

    const grid = el("div", "dev-grid");
    grid.append(
      stat("Latitude", p ? p.lat.toFixed(5) : "—"),
      stat("Longitude", p ? p.lng.toFixed(5) : "—"),
      stat("Altitude", p ? fmt(p.alt, 1, " m") : "—"),
      stat("Speed", p && p.speed != null ? (p.speed * 3.6).toFixed(1) + " km/h" : "n/a"),
      stat("Accuracy", p && p.acc != null ? "±" + Math.round(p.acc) + " m" : "n/a"),
      stat("Battery", p && p.battery != null ? p.battery + "%" + (p.charging ? " ⚡" : "") : "n/a")
    );

    const foot = el("div", "dev-foot");
    let seen = "Seen " + ago(data.now - d.updated);
    if (p && p.age > 60000) seen += " · GPS fix " + ago(p.age);
    const trailLabel = el("label");
    const cb = el("input");
    cb.type = "checkbox";
    cb.checked = !trailOff.has(d.id);
    cb.addEventListener("click", (e) => e.stopPropagation());
    cb.addEventListener("change", () => {
      cb.checked ? trailOff.delete(d.id) : trailOff.add(d.id);
      ls.set("viewer.trailOff", JSON.stringify([...trailOff]));
      syncMap();
    });
    trailLabel.append(cb, document.createTextNode("Trail"));
    trailLabel.addEventListener("click", (e) => e.stopPropagation());

    const del = el("button", "small", "Remove");
    del.type = "button";
    del.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!confirm(`Remove "${d.name}" and its history from the server?`)) return;
      await api("DELETE", "?id=" + encodeURIComponent(d.id)).catch(() => {});
      refresh();
    });

    foot.append(el("span", "", seen), el("span", "sp"), trailLabel, del);
    card.append(head, grid, foot);
    box.append(card);
  }
}

function renderSummary() {
  const n = data.devices.length;
  const live = data.devices.filter((d) => statusOf(d, data.now) === "live").length;
  $("summary").textContent = `${n} device${n === 1 ? "" : "s"} · ${live} live`;
}

/* ---------- server ---------- */

async function api(method, query = "") {
  const res = await fetch("/api/devices" + query, {
    method,
    headers: { "x-api-key": ls.get("tracker.key") || "" },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || "HTTP " + res.status), { status: res.status });
  return body;
}

function showGate(message) {
  $("gate").hidden = false;
  $("gate-msg").textContent = message || "";
  $("gate-key").focus();
}

async function refresh() {
  if (!ls.get("tracker.key")) { showGate(); return; }
  try {
    data = await api("GET");
    $("gate").hidden = true;
    syncMap();
    renderList();
    renderSummary();
    if (!fitted && data.devices.some((d) => d.last)) { fitted = true; fitAll(); }
  } catch (err) {
    if (err.status === 401 || err.status === 500) showGate(err.message);
    else $("summary").textContent = "Can't reach the server. Retrying…";
  }
}

/* ---------- init ---------- */

const hashKey = location.hash.match(/key=([^&]+)/);
if (hashKey) {
  ls.set("tracker.key", decodeURIComponent(hashKey[1]));
  history.replaceState(null, "", location.pathname); // don't leave the key in the address bar
}

initMap();
$("fit").addEventListener("click", fitAll);
$("rekey").addEventListener("click", () => showGate());
$("gate-form").addEventListener("submit", (e) => {
  e.preventDefault();
  ls.set("tracker.key", $("gate-key").value.trim());
  refresh();
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });

refresh();
setInterval(refresh, POLL_MS);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
