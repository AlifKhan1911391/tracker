import { ID_RE, MAX_HISTORY, checkAuth, cleanPoint, cleanText, db, json, num, preflight } from "../lib/common.mjs";

export const config = { path: "/api/ingest" };

/**
 * POST /api/ingest
 * Headers: x-api-key: <TRACKER_KEY>
 * Body: {
 *   device: { id, name, platform?, interval? },
 *   points: [{ t, lat, lng, alt, acc, altAcc, speed, heading, age, battery, charging }]
 * }
 */
export default async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const auth = checkAuth(req);
  if (!auth.ok) return json({ error: auth.error }, auth.status);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body must be valid JSON." }, 400);
  }

  const id = String(body?.device?.id ?? "");
  if (!ID_RE.test(id)) return json({ error: "device.id must be 8-64 chars: letters, digits, _ or -." }, 400);

  const name = cleanText(body.device.name, 40) || "Unnamed device";
  const platform = cleanText(body.device.platform, 60);
  const interval = num(body.device.interval);

  const incoming = (Array.isArray(body.points) ? body.points : [])
    .slice(0, 500)
    .map(cleanPoint)
    .filter(Boolean)
    .sort((a, b) => a.t - b.t);
  if (!incoming.length) return json({ error: "No valid points in request." }, 400);

  const store = db();
  const key = `dev/${id}`;
  const existing = (await store.get(key, { type: "json" })) ?? { history: [] };

  // Merge, drop duplicate timestamps, keep the newest MAX_HISTORY points.
  const seen = new Set();
  const history = [...existing.history, ...incoming]
    .sort((a, b) => a.t - b.t)
    .filter((p) => (seen.has(p.t) ? false : (seen.add(p.t), true)))
    .slice(-MAX_HISTORY);

  await store.setJSON(key, {
    id,
    name, // the latest name always wins, so renaming a device is just changing it on the device
    platform,
    interval: interval === null ? existing.interval ?? null : Math.min(3600, Math.max(1, interval)),
    first: existing.first ?? Date.now(),
    updated: Date.now(), // server clock: used to decide live / idle / offline
    last: history[history.length - 1],
    history,
  });

  return json({ ok: true, stored: incoming.length });
};
