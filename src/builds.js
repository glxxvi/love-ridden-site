// Automatic site updates. Every 5 minutes (the Worker's cron trigger) this checks for changes that only show after a
// build: published stories, submitted game history, pages marked for deletion. If any are waiting, it asks GitHub to
// run .github/workflows/site-build.yml, which does what build.cmd + deploy.cmd do by hand, commits the synced files and
// reports back here. Every build records the Worker version it replaced, so Admin → Site updates can put the site
// back the way it was (and pauses automatic updates so the bad change isn't rebuilt).
//
// Needs (Wrangler secrets): GH_TOKEN (fine-grained token, this repo only, Actions: read and write),
// BUILD_KEY (any long random string; the same value is a GitHub secret). Optional var GH_REPO (default below).
const SETTINGS_KEY = 'build-settings';
const REPO = 'glxxvi/love-ridden-site';
const STALE = 30 * 60; // a build that hasn't reported back in 30 minutes is treated as failed

const now = () => Math.floor(Date.now() / 1000);
const configured = env => !!(env.GH_TOKEN && env.BUILD_KEY);

async function settings(env) {
  const r = await env.DB.prepare('SELECT value FROM content WHERE key = ?').bind(SETTINGS_KEY).first().catch(() => null);
  let s = {}; try { s = r ? JSON.parse(r.value) : {}; } catch {}
  return { auto: s.auto !== false, pausedReason: s.pausedReason || '', pausedAt: s.pausedAt || 0 };
}
async function saveSettings(env, s, who = null) {
  await env.DB.prepare('INSERT INTO content (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by').bind(SETTINGS_KEY, JSON.stringify(s), now(), who && who.id || null).run();
}
async function log(env, who, action, summary, target = 'build', link = '') {
  try {
    await env.DB.prepare('INSERT INTO activity (at, user_id, user_name, kind, action, summary, target, link) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(now(), who && who.id || null, who ? who.name || who.email || '' : 'Automatic update', 'build', action, summary, target, link).run();
  } catch {}
}

// what's waiting for a build (the same rules the sync scripts use)
async function pending(env) {
  const one = async (sql) => { try { return (await env.DB.prepare(sql).first()).n || 0; } catch { return 0; } };
  const stories = await one(`SELECT COUNT(*) AS n FROM articles WHERE (status = 'published' AND (publish_at IS NULL OR publish_at <= unixepoch()) AND (synced_at IS NULL OR updated_at > synced_at)) OR (status IN ('unpublished', 'deleted') AND synced_at IS NOT NULL AND updated_at > synced_at)`);
  const edits = await one(`SELECT COUNT(*) AS n FROM edits WHERE status = 'submitted'`);
  const removals = await one(`SELECT COUNT(*) AS n FROM hidden_pages WHERE remove = 1`);
  const parts = [stories && `${stories} ${stories === 1 ? 'story' : 'stories'}`, edits && `${edits} game history ${edits === 1 ? 'change' : 'changes'}`, removals && `${removals} deleted ${removals === 1 ? 'page' : 'pages'}`].filter(Boolean);
  return { stories, edits, removals, total: stories + edits + removals, summary: parts.join(', ') };
}

async function expireStale(env) {
  await env.DB.prepare(`UPDATE builds SET status = 'failed', finished_at = ?, error = 'No word back from GitHub. Open the run to see what happened.' WHERE status IN ('queued', 'running') AND requested_at < ?`).bind(now(), now() - STALE).run().catch(() => {});
}
const busy = async env => !!(await env.DB.prepare(`SELECT id FROM builds WHERE status IN ('queued', 'running') LIMIT 1`).first().catch(() => null));

async function dispatch(env, { kind = 'update', reason, summary = '', who = null, version = '', target = null }) {
  const at = now();
  const row = await env.DB.prepare('INSERT INTO builds (kind, status, reason, summary, requested_by, requested_at, prev_version, target) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(kind, 'queued', reason, summary, who ? who.name || who.email : 'Automatic', at, kind === 'rollback' ? version : null, target).first();
  const r = await fetch(`https://api.github.com/repos/${env.GH_REPO || REPO}/dispatches`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'loveridden-site', 'content-type': 'application/json' },
    body: JSON.stringify({ event_type: 'site-build', client_payload: { build_id: row.id, kind, version } }),
  }).catch(err => ({ ok: false, status: 0, text: async () => err.message }));
  if (!r.ok) {
    const why = r.status === 401 || r.status === 403 || r.status === 404 ? 'GitHub turned down the request. Check GH_TOKEN: it needs this repository and Actions: read and write.' : `GitHub didn't take the request (${r.status}).`;
    await env.DB.prepare(`UPDATE builds SET status = 'failed', finished_at = ?, error = ? WHERE id = ?`).bind(now(), why, row.id).run();
    throw new Error(why);
  }
  return row.id;
}

// cron: every 5 minutes
export async function scheduledBuild(env) {
  if (!env.DB || !configured(env)) return;
  await expireStale(env);
  const s = await settings(env);
  if (!s.auto || await busy(env)) return;
  const p = await pending(env);
  if (!p.total) return;
  // two failed updates in a row: stop trying until someone looks
  const last = (await env.DB.prepare(`SELECT status FROM builds WHERE kind = 'update' ORDER BY id DESC LIMIT 2`).all().catch(() => ({ results: [] }))).results;
  if (last.length === 2 && last.every(b => b.status === 'failed')) {
    await saveSettings(env, { auto: false, pausedReason: 'Two updates in a row failed.', pausedAt: now() });
    await log(env, null, 'build.paused', 'Paused automatic updates: two in a row failed');
    return;
  }
  try { await dispatch(env, { reason: 'auto', summary: p.summary }); } catch {}
}

// GitHub reporting progress: POST /api/build/report with Authorization: Bearer <BUILD_KEY>
async function sameKey(a, b) {
  const enc = new TextEncoder(), [x, y] = await Promise.all([a, b].map(v => crypto.subtle.digest('SHA-256', enc.encode(String(v)))));
  const p = new Uint8Array(x), q = new Uint8Array(y); let d = 0; for (let i = 0; i < p.length; i++) d |= p[i] ^ q[i]; return d === 0;
}
export async function buildReport(req, env, { json, fail }) {
  if (!env.BUILD_KEY) return fail(404, 'Not found.');
  const auth = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!auth || !(await sameKey(auth, env.BUILD_KEY))) return fail(401, 'Wrong key.');
  let b; try { b = await req.json(); } catch { return fail(400, 'Bad request.'); }
  const status = ['running', 'done', 'nothing', 'failed'].includes(b.status) ? b.status : null;
  if (!status) return fail(400, 'Unknown status.');
  const t = v => (v == null ? null : String(v).slice(0, 300));
  let id = parseInt(b.id, 10);
  if (!id) { // started by hand on GitHub
    id = (await env.DB.prepare(`INSERT INTO builds (kind, status, reason, requested_by, requested_at) VALUES (?, 'queued', 'github', 'GitHub', ?) RETURNING id`).bind(b.kind === 'rollback' ? 'rollback' : 'update', now()).first()).id;
  }
  const row = await env.DB.prepare('SELECT * FROM builds WHERE id = ?').bind(id).first();
  if (!row) return fail(404, 'No such build.');
  let status2 = status, err = b.error;
  // nothing came out of the database although changes are waiting: the build couldn't read it
  if (status === 'done' && row.kind === 'update' && b.changed === 'no' && (await pending(env)).total) { status2 = 'failed'; err = 'Changes are waiting, but the build found none. It probably couldn\'t read the database: check that CLOUDFLARE_API_TOKEN has D1: Edit.'; }
  await env.DB.prepare(`UPDATE builds SET status = ?, started_at = COALESCE(started_at, ?), finished_at = ?, commit_sha = COALESCE(?, commit_sha), version = COALESCE(?, version), prev_version = COALESCE(prev_version, ?), run_url = COALESCE(?, run_url), error = ? WHERE id = ?`)
    .bind(status2, now(), status2 === 'running' ? null : now(), t(b.commit), t(b.version), t(b.prev_version), t(b.run_url), status2 === 'failed' ? t(err) || 'The build failed. Open the run to see why.' : null, id).run();
  if (status2 !== 'running') {
    const link = t(b.run_url) || row.run_url || '';
    const status = status2;
    if (row.kind === 'rollback') await log(env, null, status === 'failed' ? 'build.rollback-failed' : 'build.rollback', status === 'failed' ? `Couldn't put the site back to before update #${row.target}` : `Put the site back to before update #${row.target}`, 'build', link);
    else if (status === 'done') await log(env, null, 'build.done', `Site updated${row.summary ? ': ' + row.summary : ''}`, 'build', link);
    else if (status === 'failed') await log(env, null, 'build.failed', `Site update failed${row.summary ? ' (' + row.summary + ')' : ''}`, 'build', link);
  }
  return json({ ok: true, id });
}

// Admin → Site updates
export async function buildsApi(path, m, req, env, { user, json, fail, body }) {
  if (path === '/api/admin/builds' && m === 'GET') {
    await expireStale(env);
    const [s, p] = await Promise.all([settings(env), pending(env)]);
    const rows = (await env.DB.prepare('SELECT * FROM builds ORDER BY id DESC LIMIT 25').all().catch(() => ({ results: [] }))).results;
    // updates a finished rollback took back off the site
    const undone = new Set();
    for (const r of rows) if (r.kind === 'rollback' && r.status === 'done' && r.target) rows.forEach(u => { if (u.kind === 'update' && u.id >= r.target && u.id < r.id) undone.add(u.id); });
    const live = rows.find(r => r.status === 'done' && (r.kind === 'rollback' || !undone.has(r.id)));
    return json({
      configured: configured(env), repo: env.GH_REPO || REPO, settings: s, pending: p,
      builds: rows.map(r => ({ ...r, undone: undone.has(r.id), canRollback: r.kind === 'update' && r.status === 'done' && !!r.prev_version && !undone.has(r.id) })),
      liveId: live ? live.id : null,
    });
  }
  if (path === '/api/admin/builds/settings' && m === 'PUT') {
    const b = await body(req); const s = await settings(env);
    const auto = !!b.auto;
    await saveSettings(env, { auto, pausedReason: auto ? '' : 'Paused by ' + (user.name || user.email), pausedAt: auto ? 0 : now() }, user);
    await log(env, user, auto ? 'build.resume' : 'build.pause', auto ? 'Turned automatic site updates on' : 'Paused automatic site updates');
    return json({ ok: true, settings: await settings(env), was: s.auto });
  }
  if (path === '/api/admin/builds' && m === 'POST') {
    if (!configured(env)) return fail(400, 'Automatic updates aren\'t set up yet. See the steps on this page.');
    await expireStale(env);
    if (await busy(env)) return fail(409, 'An update is already running. It usually takes 2 or 3 minutes.');
    const p = await pending(env);
    try { const id = await dispatch(env, { reason: 'manual', summary: p.summary || 'Rebuild', who: user }); await log(env, user, 'build.request', `Started a site update${p.summary ? ': ' + p.summary : ''}`); return json({ ok: true, id }); }
    catch (err) { return fail(502, err.message); }
  }
  let x;
  if ((x = path.match(/^\/api\/admin\/builds\/(\d+)\/rollback$/)) && m === 'POST') {
    if (!configured(env)) return fail(400, 'Automatic updates aren\'t set up yet.');
    const row = await env.DB.prepare('SELECT * FROM builds WHERE id = ?').bind(+x[1]).first();
    if (!row || row.kind !== 'update' || row.status !== 'done' || !row.prev_version) return fail(400, 'That update can\'t be rolled back from here.');
    await expireStale(env);
    if (await busy(env)) return fail(409, 'An update is running. Try again when it finishes.');
    // stop the next automatic update from putting the same change straight back
    await saveSettings(env, { auto: false, pausedReason: `Rolled back update #${row.id}. Fix what was wrong, then turn updates back on.`, pausedAt: now() });
    try {
      const id = await dispatch(env, { kind: 'rollback', reason: 'rollback', summary: `Back to before update #${row.id}`, who: user, version: row.prev_version, target: row.id });
      await log(env, user, 'build.rollback-request', `Asked to put the site back to before update #${row.id} and paused automatic updates`);
      return json({ ok: true, id });
    } catch (err) { return fail(502, err.message); }
  }
  return null;
}
