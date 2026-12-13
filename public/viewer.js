"use strict";

const $ = (id) => document.getElementById(id);
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
};

const FULL_POLL_MS = 30000; // full refresh, with trails
const LIGHT_POLL_MS = 10000; // lightweight refresh, no trails (skipped while the tab is hidden)

const STATES = {
  live: { color: "var(--live)", ink: "var(--live-ink)", label: "live" },
  idle: { color: "var(--idle)", ink: "var(--idle-ink)", label: "idle" },
  offline: { color: "var(--offline)", ink: "var(--offline-ink)", label: "offline" },
};

let map = null;
let accuracyCircle = null;
let selectedId = null;
let fitted = false;
let data = { now: Date.now(), devices: [] };
const markers = new Map(); // id -> { marker, sig }
const trails = new Map();  // id -> L.Polyline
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

const fmt = (v, digits, unit = "") => (v == null ? "—" : v.toFixed(digits) + unit);
const resolveVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#7c8ba6";

/* ---------- map (Leaflet + OpenStreetMap — no API key needed) ---------- */

function initMap() {
  map = L.map("map-canvas", { worldCopyJump: true }).setView([20, 0], 2);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
}

function pinIcon(name, status) {
  const pin = el("div", "pin " + status);
  pin.append(el("span", "dot"), el("span", "lbl", name));
  return L.divIcon({ html: pin, className: "", iconSize: [0, 0] });
}

function syncMap() {
  const ids = new Set();
  for (const d of data.devices) {
    if (!d.last) continue;
    ids.add(d.id);
    const status = statusOf(d, data.now);
    const pos = [d.last.lat, d.last.lng];
    const sig = d.name + "|" + status;

    let m = markers.get(d.id);
    if (!m) {
      const marker = L.marker(pos, { icon: pinIcon(d.name, status), keyboard: false }).addTo(map);
      marker.on("click", () => select(d.id, false));
      m = { marker, sig };
      markers.set(d.id, m);
    } else {
      m.marker.setLatLng(pos);
      if (m.sig !== sig) { m.marker.setIcon(pinIcon(d.name, status)); m.sig = sig; }
    }

    const path = (d.history || []).map((p) => [p.lat, p.lng]);
    let line = trails.get(d.id);
    if (trailOff.has(d.id) || path.length < 2) {
      if (line) { line.remove(); trails.delete(d.id); }
    } else {
      const color = resolveVar(status === "offline" ? "--offline" : status === "idle" ? "--idle" : "--live");
      if (!line) {
        line = L.polyline(path, { color, weight: 3, opacity: 0.75 }).addTo(map);
        trails.set(d.id, line);
      } else {
        line.setLatLngs(path);
        line.setStyle({ color });
      }
    }
  }
  for (const [id, m] of markers) if (!ids.has(id)) { m.marker.remove(); markers.delete(id); }
  for (const [id, l] of trails) if (!ids.has(id)) { l.remove(); trails.delete(id); }
  drawAccuracy();
}

function drawAccuracy() {
  if (accuracyCircle) { accuracyCircle.remove(); accuracyCircle = null; }
  const d = data.devices.find((x) => x.id === selectedId);
  if (d?.last?.acc != null) {
    accuracyCircle = L.circle([d.last.lat, d.last.lng], {
      radius: d.last.acc, color: resolveVar("--live"), weight: 1, fillOpacity: 0.12, interactive: false,
    }).addTo(map);
  }
}

function fitAll() {
  const pts = data.devices.filter((d) => d.last).map((d) => [d.last.lat, d.last.lng]);
  if (!pts.length) return;
  map.fitBounds(L.latLngBounds(pts).pad(0.3), { maxZoom: 16 });
}
$("fit").addEventListener("click", fitAll);

function select(id, fly = true) {
  selectedId = id;
  const d = data.devices.find((x) => x.id === id);
  if (fly && d?.last) map.flyTo([d.last.lat, d.last.lng], Math.max(map.getZoom(), 16));
  renderList();
  drawAccuracy();
}

/* ---------- theme ---------- */

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("theme").innerHTML = theme === "light"
    ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="1.6"/></svg>'
    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
}
$("theme").addEventListener("click", () => {
  const next = (document.documentElement.dataset.theme || "dark") === "dark" ? "light" : "dark";
  ls.set("viewer.theme", next);
  applyTheme(next);
});
applyTheme(ls.get("viewer.theme") || "dark");

/* ---------- device list ---------- */

function stat(label, value) {
  const wrap = el("div");
  wrap.append(el("span", "", label), el("b", "", value));
  return wrap;
}

function emptyState() {
  return `<svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7Z" stroke="currentColor" stroke-width="1.4"/><circle cx="12" cy="9" r="2.6" stroke="currentColor" stroke-width="1.4"/></svg>
    <span>No devices yet.<br>Open the tracker app on a phone and start tracking — it appears here within seconds.</span>`;
}

function renderList() {
  const box = $("list");
  box.replaceChildren();

  if (!data.devices.length) {
    const e = el("div", "empty");
    e.innerHTML = emptyState();
    box.append(e);
    return;
  }

  const order = { live: 0, idle: 1, offline: 2 };
  const devices = [...data.devices].sort(
    (a, b) => order[statusOf(a, data.now)] - order[statusOf(b, data.now)] || a.name.localeCompare(b.name)
  );

  for (const d of devices) {
    const status = statusOf(d, data.now);
    const st = STATES[status];
    const p = d.last;
    const row = el("div", "row" + (d.id === selectedId ? " sel" : ""));
    row.style.setProperty("--state", st.color);
    row.style.setProperty("--state-ink", st.ink);
    row.addEventListener("click", () => select(d.id));

    const top = el("div", "row-top");
    const chip = el("span", "chip" + (status === "live" ? " live" : ""));
    chip.append(el("span", "dot-sm"), document.createTextNode(st.label));
    top.append(el("span", "name", d.name), chip);

    const grid = el("div", "stats");
    grid.append(
      stat("Lat", p ? p.lat.toFixed(5) : "—"),
      stat("Lng", p ? p.lng.toFixed(5) : "—"),
      stat("Alt", p ? fmt(p.alt, 0, " m") : "—"),
      stat("Speed", p?.speed != null ? (p.speed * 3.6).toFixed(0) + " km/h" : "—"),
      stat("Accuracy", p?.acc != null ? "±" + Math.round(p.acc) + " m" : "—"),
      stat("Battery", p?.battery != null ? p.battery + "%" + (p.charging ? " ⚡" : "") : "—")
    );

    const foot = el("div", "row-foot");
    let seen = "Seen " + ago(data.now - d.updated);
    const trailLabel = el("label");
    const cb = el("input"); cb.type = "checkbox"; cb.checked = !trailOff.has(d.id);
    cb.addEventListener("click", (e) => e.stopPropagation());
    cb.addEventListener("change", () => {
      cb.checked ? trailOff.delete(d.id) : trailOff.add(d.id);
      ls.set("viewer.trailOff", JSON.stringify([...trailOff]));
      syncMap();
    });
    trailLabel.append(cb, document.createTextNode("Trail"));
    trailLabel.addEventListener("click", (e) => e.stopPropagation());

    const del = el("button", "remove", "Remove");
    del.type = "button";
    del.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!confirm(`Remove "${d.name}" and its history from the server?`)) return;
      await api("DELETE", "?id=" + encodeURIComponent(d.id)).catch(() => {});
      refresh(true);
    });

    foot.append(el("span", "", seen), el("span", "sp"), trailLabel, del);
    row.append(top, grid, foot);
    box.append(row);
  }
}

function renderReadout() {
  const n = data.devices.length;
  const live = data.devices.filter((d) => statusOf(d, data.now) === "live").length;
  const text = n ? `<strong>${live}</strong> of <strong>${n}</strong> device${n === 1 ? "" : "s"} live` : "No devices yet";
  $("readout").innerHTML = text;    // shown in the header on wide layouts
  $("rail-count").innerHTML = text; // shown beside "Devices" on narrow layouts
}

/* ---------- server ---------- */

async function api(method, query = "") {
  const res = await fetch("/api/devices" + query, { method, headers: { "x-api-key": ls.get("tracker.key") || "" } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || "HTTP " + res.status), { status: res.status });
  return body;
}

function showGate(message) {
  $("gate").hidden = false;
  $("gate-msg").textContent = message || "";
  $("gate-key").focus();
}
function openKeys() { showGate(); $("gate-key").value = ls.get("tracker.key") || ""; }
$("keys").addEventListener("click", openKeys);

async function refresh(full = false, isTimer = false) {
  if (!ls.get("tracker.key")) { showGate(); return; }
  if (isTimer && document.hidden) return; // save requests while the tab isn't visible
  try {
    data = await api("GET", full ? "" : "?trail=0");
    if (!full) {
      // keep previously-fetched trails for devices we didn't just refresh fully
      const prevById = new Map(lastFull.devices.map((d) => [d.id, d]));
      data.devices = data.devices.map((d) => ({ ...d, history: prevById.get(d.id)?.history || [] }));
    } else {
      lastFull = data;
    }
    $("gate").hidden = true;
    syncMap();
    renderList();
    renderReadout();
    if (!fitted && data.devices.some((d) => d.last)) { fitted = true; fitAll(); }
  } catch (err) {
    if (err.status === 401 || err.status === 500) showGate(err.message);
    else $("readout").textContent = "Can't reach the server. Retrying…";
  }
}
let lastFull = { now: Date.now(), devices: [] };

/* ---------- init ---------- */

const hashKey = location.hash.match(/key=([^&]+)/);
if (hashKey) { ls.set("tracker.key", decodeURIComponent(hashKey[1])); history.replaceState(null, "", location.pathname); }

$("gate-form").addEventListener("submit", (e) => {
  e.preventDefault();
  ls.set("tracker.key", $("gate-key").value.trim());
  refresh(true);
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(true); });

initMap();
refresh(true);
setInterval(() => refresh(false, true), LIGHT_POLL_MS);
setInterval(() => refresh(true, true), FULL_POLL_MS);
