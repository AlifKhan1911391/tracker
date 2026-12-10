import { getStore } from "@netlify/blobs";
import { timingSafeEqual } from "node:crypto";

export const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const MAX_HISTORY = 500; // points kept per device

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type, x-api-key",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
};

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS },
  });
}

export function preflight() {
  return new Response(null, { status: 204, headers: CORS });
}

/** Shared-secret check. The key lives in the TRACKER_KEY environment variable. */
export function checkAuth(req) {
  const expected = process.env.TRACKER_KEY;
  if (!expected) {
    return {
      ok: false,
      status: 500,
      error: "Server is not configured: set the TRACKER_KEY environment variable in Netlify and redeploy.",
    };
  }
  const got = Buffer.from(req.headers.get("x-api-key") ?? "");
  const want = Buffer.from(expected);
  if (got.length !== want.length || !timingSafeEqual(got, want)) {
    return { ok: false, status: 401, error: "Invalid access key." };
  }
  return { ok: true };
}

export function db() {
  return getStore({ name: "tracker", consistency: "strong" });
}

export const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Strip control characters and angle brackets, trim, and cap the length. */
export function cleanText(v, max) {
  return String(v ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .trim()
    .slice(0, max);
}

/** Validate one location sample. Returns null if it is unusable. */
export function cleanPoint(p) {
  const lat = num(p?.lat);
  const lng = num(p?.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;

  const now = Date.now();
  let t = num(p.t) ?? now;
  if (t > now + 60_000) t = now; // ignore clocks far in the future

  const battery = num(p.battery);
  return {
    t,
    lat,
    lng,
    alt: num(p.alt), // altitude in metres (null if the device cannot provide it)
    acc: num(p.acc), // horizontal accuracy, metres
    altAcc: num(p.altAcc), // vertical accuracy, metres
    speed: num(p.speed), // metres per second
    heading: num(p.heading), // degrees
    age: num(p.age), // how old the GPS fix was when sent, ms
    battery: battery === null ? null : Math.min(100, Math.max(0, Math.round(battery))),
    charging: typeof p.charging === "boolean" ? p.charging : null,
  };
}
