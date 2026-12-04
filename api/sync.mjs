// Sync API for the 3D print cost calculator (no dependencies).
// GET  /  -> { data, updated_at }                  public read
// PUT  /  -> body { data }, header X-Sync-Key      write, key must match SYNC_KEY
import { timingSafeEqual } from 'node:crypto';

const CS = process.env.DATABASE_URL || '';
const HOST = CS ? new URL(CS).hostname : '';
async function sql(query, params = []) {
  const r = await fetch(`https://${HOST}/sql`, {
    method: 'POST',
    headers: { 'Neon-Connection-String': CS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, params }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.message || 'sql ' + r.status);
  return j.rows;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Key',
  'Access-Control-Max-Age': '86400',
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function keyOk(given) {
  const want = process.env.SYNC_KEY || '';
  if (!want || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (req.method === 'GET') {
        const rows = await sql("SELECT data, updated_at FROM settings WHERE id = 'main'");
        return json(rows[0] || { data: null, updated_at: null });
      }
      if (req.method === 'PUT') {
        if (!keyOk(req.headers.get('x-sync-key'))) return json({ error: 'bad key' }, 401);
        const text = await req.text();
        if (text.length > 100000) return json({ error: 'too large' }, 413);
        let body;
        try { body = JSON.parse(text); } catch { return json({ error: 'bad json' }, 400); }
        const d = body && body.data;
        if (!d || typeof d !== 'object' || Array.isArray(d) || !Array.isArray(d.mats) || !Array.isArray(d.printers))
          return json({ error: 'bad data' }, 400);
        const rows = await sql(
          "INSERT INTO settings (id, data, updated_at) VALUES ('main', $1::jsonb, now()) " +
          "ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now() RETURNING updated_at",
          [JSON.stringify(d)]
        );
        return json({ ok: true, updated_at: rows[0].updated_at });
      }
      return json({ error: 'method not allowed' }, 405);
    } catch (e) {
      console.error(e);
      return json({ error: 'server error' }, 500);
    }
  },
};
