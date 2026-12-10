import { ID_RE, checkAuth, db, json, preflight } from "../lib/common.mjs";

export const config = { path: "/api/devices" };

/**
 * GET    /api/devices          -> { now, devices: [{ id, name, platform, interval, updated, last, history }] }
 * DELETE /api/devices?id=<id>  -> removes a device and its history
 * Headers: x-api-key: <TRACKER_KEY>
 */
export default async (req) => {
  if (req.method === "OPTIONS") return preflight();

  const auth = checkAuth(req);
  if (!auth.ok) return json({ error: auth.error }, auth.status);

  const store = db();

  if (req.method === "DELETE") {
    const id = new URL(req.url).searchParams.get("id") ?? "";
    if (!ID_RE.test(id)) return json({ error: "Invalid id." }, 400);
    await store.delete(`dev/${id}`);
    return json({ ok: true });
  }

  if (req.method !== "GET") return json({ error: "Use GET or DELETE." }, 405);

  const { blobs } = await store.list({ prefix: "dev/" });
  const records = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  const devices = records.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));

  return json({ now: Date.now(), devices });
};
