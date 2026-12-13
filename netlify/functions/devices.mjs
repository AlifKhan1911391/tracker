import { ID_RE, checkAuth, db, json, preflight } from "../lib/common.mjs";

export const config = { path: "/api/devices" };

/**
 * GET    /api/devices            -> { now, devices: [{ id, name, platform, interval, updated, last, history }] }
 * GET    /api/devices?trail=0    -> same, but each device's `history` is omitted (lighter poll)
 * DELETE /api/devices?id=<id>    -> removes a device and its history
 * Headers: x-api-key: <TRACKER_KEY>
 */
export default async (req) => {
  if (req.method === "OPTIONS") return preflight();

  const auth = checkAuth(req);
  if (!auth.ok) return json({ error: auth.error }, auth.status);

  const store = db();
  const url = new URL(req.url);

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id") ?? "";
    if (!ID_RE.test(id)) return json({ error: "Invalid id." }, 400);
    await store.delete(`dev/${id}`);
    return json({ ok: true });
  }

  if (req.method !== "GET") return json({ error: "Use GET or DELETE." }, 405);

  const { blobs } = await store.list({ prefix: "dev/" });
  const records = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  let devices = records.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));

  if (url.searchParams.get("trail") === "0") {
    devices = devices.map(({ history, ...rest }) => rest);
  }

  return json({ now: Date.now(), devices });
};
