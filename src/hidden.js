// Pages hidden by an admin from admin mode (migrations/0005_hidden.sql).
let cache = { rows: null, at: 0 };
export async function hiddenPages(env) {
  if (!env.DB) return [];
  if (cache.rows && Date.now() - cache.at < 15000) return cache.rows;
  try { cache = { rows: (await env.DB.prepare('SELECT path, note, remove, created_at FROM hidden_pages').all()).results || [], at: Date.now() }; }
  catch { cache = { rows: [], at: Date.now() }; } // table not set up yet
  return cache.rows;
}
export const dropHiddenCache = () => { cache = { rows: null, at: 0 }; };
const norm = p => { p = String(p || '/').split(/[?#]/)[0]; if (!p.startsWith('/')) p = '/' + p; if (!/\.[a-z0-9]+$/i.test(p) && !p.endsWith('/')) p += '/'; return p.replace(/\/{2,}/g, '/'); };
export const hiddenPath = norm;
export async function isHidden(env, path) { const p = norm(path); return (await hiddenPages(env)).find(h => h.path === p) || null; }
// Public URL paths (as visitors see them on each host) of hidden pages, for feeds and lists
export async function hiddenUrls(env) {
  return (await hiddenPages(env)).map(h => h.path.startsWith('/pines/') ? 'https://pines.loveridden.com' + h.path.slice(6) : 'https://loveridden.com' + h.path);
}

const notAvailable = () => new Response('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Not available</title></head><body style="font:18px/1.5 system-ui,sans-serif;max-width:560px;margin:12vh auto;padding:0 24px"><h1 style="font-size:28px">This page isn\'t available.</h1><p><a href="/">Go to the front page</a></p></body></html>',
  { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60' } });

// Admin API: list, hide (or mark for removal), unhide
export async function hiddenApi(path, m, req, env, { user, json, fail, body, now }) {
  if (path !== '/api/admin/hidden') return null;
  if (m === 'GET') return json({ hidden: await hiddenPages(env) });
  if (m === 'POST') {
    const b = await body(req);
    const p = norm(b.path);
    if (p === '/' || p === '/pines/' || /^\/(admin|account|api|ticker|home|logos)\//.test(p)) return fail(400, "That page can't be hidden.");
    await env.DB.prepare('INSERT INTO hidden_pages (path, note, remove, created_at, created_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET note = excluded.note, remove = MAX(remove, excluded.remove)')
      .bind(p, String(b.note || '').slice(0, 200), b.remove ? 1 : 0, now(), user.id).run();
    dropHiddenCache();
    return json({ ok: true, path: p });
  }
  if (m === 'DELETE') {
    const b = await body(req);
    await env.DB.prepare('DELETE FROM hidden_pages WHERE path = ?').bind(norm(b.path)).run();
    dropHiddenCache();
    return json({ ok: true });
  }
  return fail(405, 'Not allowed.');
}
export { notAvailable };
