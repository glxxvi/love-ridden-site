// Activity log: every change to the sites, for Admin -> Activity and admin mode.
// The Worker runs each write request through record(): it reads the request and the reply and writes one
// readable line. Changes with no description of their own still get a plain "method path" line, so nothing is missed.

import { storyPath } from './story-paths.js';

const SITE = 'https://pines.loveridden.com';
const FOLD = new Set(['story.edit', 'live.update', 'home.edit', 'ticker.defaults', 'history.draft', 'photo.upload']); // folded when repeated
const FOLD_SECS = 30 * 60;
const SKIP = [/^\/api\/admin\/builds/, /^\/api\/admin\/share\/preview$/, /^\/api\/(login|logout|setup|me)$/, /^\/api\/account\//, /^\/api\/ticker\/prefs$/, /^\/api\/admin\/articles\/render$/, /^\/api\/admin\/activity/];

const parse = s => { try { return JSON.parse(s); } catch { return null; } };
const nm = (byId, id) => (byId && byId.get(id) ? byId.get(id).n : id);

export async function log(env, e) {
  if (!env.DB) return;
  const at = e.at || Math.floor(Date.now() / 1000);
  let n = 1;
  try {
    if (FOLD.has(e.action)) {
      // the last such line, if it's still the newest thing that happened to this target: replace it so it moves to the top
      const last = await env.DB.prepare('SELECT id, n, action, user_id FROM activity WHERE target = ? AND at > ? ORDER BY id DESC LIMIT 1').bind(e.target || '', at - FOLD_SECS).first();
      if (last && last.action === e.action && last.user_id === (e.user_id ?? null)) { n = last.n + 1; await env.DB.prepare('DELETE FROM activity WHERE id = ?').bind(last.id).run(); }
    }
    await env.DB.prepare('INSERT INTO activity (at, user_id, user_name, kind, action, summary, target, link, n) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(at, e.user_id ?? null, e.user_name || '', e.kind, e.action, String(e.summary).slice(0, 300), e.target || '', e.link || '', n).run();
    if (Math.random() < 0.01) await env.DB.prepare('DELETE FROM activity WHERE id < (SELECT id FROM activity ORDER BY id DESC LIMIT 1 OFFSET 50000)').run();
  } catch (err) { console.error('activity log', err); } // the log must never break the change itself
}

// Look up what's about to be removed, so the entry can name it
export async function before(env, path, m) {
  if (m !== 'DELETE' && m !== 'PATCH') return null;
  const q = (sql, id) => env.DB.prepare(sql).bind(id).first().catch(() => null);
  let x;
  if ((x = path.match(/^\/api\/admin\/users\/(\d+)$/))) return q('SELECT name, email, role, disabled FROM users WHERE id = ?', +x[1]);
  if ((x = path.match(/^\/api\/admin\/schedule\/(\d+)$/))) return q('SELECT home_name, away_name, kickoff FROM schedule_games WHERE id = ?', +x[1]);
  if ((x = path.match(/^\/api\/admin\/ticker\/pins\/(\d+)$/))) return q('SELECT text FROM ticker_pins WHERE id = ?', +x[1]);
  if ((x = path.match(/^\/api\/admin\/articles\/(\d+)$/))) return q('SELECT title, slug, status FROM articles WHERE id = ?', +x[1]);
  if ((x = path.match(/^\/api\/admin\/edits\/(\d+)$/))) return q('SELECT summary, team FROM edits WHERE id = ?', +x[1]);
  if ((x = path.match(/^\/api\/admin\/article-templates\/(\d+)$/))) return q('SELECT name FROM article_templates WHERE id = ?', +x[1]);
  if ((x = path.match(/^\/api\/live\/([A-Za-z0-9_-]{4,80})$/))) return q('SELECT a_name, b_name FROM live_games WHERE id = ?', x[1]);
  return null;
}

// One readable entry for a change, or null to skip
export function describe(path, m, b, r, pre, byId) {
  b = b || {}; r = r || {};
  let x;
  const story = a => a ? `“${a.title}”` : 'a story';
  const ed = id => `/admin/editor/?id=${id}`;
  const live = a => (a && a.slug ? SITE + storyPath(a.slug, a.data) : '');
  if (path === '/api/admin/articles' && m === 'POST') return { kind: 'story', action: 'story.create', summary: `Started a new story: ${story(r.article)}`, target: `article:${r.article.id}`, link: ed(r.article.id) };
  if ((x = path.match(/^\/api\/admin\/articles\/(\d+)(\/[a-z]+)?$/))) {
    const id = +x[1], sub = x[2] || '', a = r.article, t = `article:${id}`;
    if (!sub && m === 'PUT') return { kind: 'story', action: 'story.edit', summary: `Edited ${story(a)}${a && a.hasPending ? ' (not public until Update)' : ''}`, target: t, link: ed(id) };
    if (sub === '/publish') return r.scheduled ? { kind: 'story', action: 'story.schedule', summary: `Scheduled ${story(a)} for ${new Date(a.publish_at * 1000).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`, target: t, link: ed(id) }
      : { kind: 'story', action: r.updated ? 'story.update' : 'story.publish', summary: `${r.updated ? 'Updated the live story' : 'Published'} ${story(a)}`, target: t, link: live(a) };
    if (sub === '/unpublish') return { kind: 'story', action: 'story.takedown', summary: `Took down ${story(a)}`, target: t, link: ed(id) };
    if (sub === '/discard') return { kind: 'story', action: 'story.discard', summary: `Threw away unpublished changes to ${story(a)}`, target: t, link: ed(id) };
    if (sub === '/duplicate') return { kind: 'story', action: 'story.create', summary: `Made a copy: ${story(a)}`, target: `article:${a.id}`, link: ed(a.id) };
    if (!sub && m === 'DELETE') return { kind: 'story', action: 'story.delete', summary: `Deleted ${story(pre)}`, target: t };
  }
  if (path === '/api/admin/share' && m === 'POST') {
    const done = (r.results || []).filter(x => x.status === 'posted'), bad = (r.results || []).filter(x => x.status === 'failed');
    if (!done.length && !bad.length) return null;
    const names = l => l.map(x => ({ facebook: 'Facebook', threads: 'Threads', bluesky: 'Bluesky', mastodon: 'Mastodon', x: 'X', instagram: 'Instagram' }[x.platform] || x.platform)).join(', ');
    return { kind: 'share', action: 'share.post', summary: `${done.length ? `Shared “${r.title}” to ${names(done)}` : `Couldn't share “${r.title}”`}${bad.length && done.length ? `; failed on ${names(bad)}` : bad.length ? ` to ${names(bad)}` : ''}`, target: `${b.kind === 'story' ? 'article' : b.kind === 'final' ? 'game' : 'live'}:${b.id}`, link: (done[0] && done[0].post_url) || '' };
  }
  if ((x = path.match(/^\/api\/admin\/share\/accounts\/([a-z]+)$/))) {
    const label = { facebook: 'Facebook', threads: 'Threads', bluesky: 'Bluesky', mastodon: 'Mastodon', x: 'X', instagram: 'Instagram' }[x[1]] || x[1];
    return m === 'DELETE' ? { kind: 'share', action: 'share.disconnect', summary: `Disconnected ${label}`, target: 'share' } : { kind: 'share', action: 'share.connect', summary: `Connected ${label}${r.account ? ` (${r.account})` : ''}`, target: 'share' };
  }
  if (path === '/api/admin/share/meta') return { kind: 'share', action: 'share.meta', summary: `Saved the ${r.label || r.which} app for sign-in`, target: 'share' };
  if (path === '/api/admin/share/settings') return { kind: 'share', action: 'share.settings', summary: `Changed automatic sharing: stories to ${(r.settings && r.settings.stories.join(', ')) || 'nowhere'}, finals to ${(r.settings && r.settings.finals.join(', ')) || 'nowhere'}`, target: 'share' };
  if (path === '/api/admin/media' && m === 'POST') return { kind: 'photo', action: 'photo.upload', summary: `Uploaded photos${b.credit ? ` (${b.credit})` : ''}`, target: b.articleId ? `article:${b.articleId}` : 'media', link: r.src || '' };
  if (path === '/api/admin/article-templates' && m === 'POST') return { kind: 'story', action: 'template.add', summary: `Saved a story template: “${b.name}”`, target: 'templates' };
  if (path.startsWith('/api/admin/article-templates/') && m === 'DELETE') return { kind: 'story', action: 'template.delete', summary: `Deleted the story template “${pre ? pre.name : ''}”`, target: 'templates' };
  if (path === '/api/admin/hidden') {
    const p = String(r.path || b.path || ''), page = pageUrl(p);
    if (m === 'POST') return { kind: 'page', action: b.remove ? 'page.delete' : 'page.hide', summary: `${b.remove ? 'Deleted' : 'Hid'} ${b.note ? `“${b.note}”` : short(p)}${b.remove ? ' (file removed at the next build)' : ''}`, target: hiddenTarget(p), link: page };
    if (m === 'DELETE') return { kind: 'page', action: 'page.unhide', summary: `Brought back ${short(p)}`, target: hiddenTarget(p), link: page };
  }
  if (path === '/api/admin/locks') {
    const p = r.path || b.path || '';
    if (m === 'POST') return { kind: 'page', action: 'page.lock', summary: `Locked ${short(p)} to ${b.level === 'admin' ? 'admins' : 'signed-in members'}`, target: hiddenTarget(p), link: pageUrl(p) };
    if (m === 'DELETE') return { kind: 'page', action: 'page.unlock', summary: `Opened ${short(p)} to everyone`, target: hiddenTarget(p), link: pageUrl(p) };
  }
  if (path === '/api/admin/users' && m === 'POST') return { kind: 'user', action: 'user.add', summary: `Added ${b.role === 'admin' ? 'admin' : 'member'} ${b.name || b.email} (${b.email})`, target: 'users' };
  if ((x = path.match(/^\/api\/admin\/users\/(\d+)$/))) {
    const who = pre ? pre.name || pre.email : `account #${x[1]}`;
    if (m === 'DELETE') return { kind: 'user', action: 'user.remove', summary: `Removed the account for ${who}`, target: 'users' };
    const ch = [];
    if (b.role !== undefined && pre && b.role !== pre.role) ch.push(b.role === 'admin' ? 'made an admin' : 'made a member');
    if (b.disabled !== undefined && pre && !!b.disabled !== !!pre.disabled) ch.push(b.disabled ? 'turned off' : 'turned back on');
    if (b.canBroadcast !== undefined) ch.push(b.canBroadcast ? 'allowed to broadcast' : 'no longer broadcasts');
    if (b.resetPassword) ch.push('password reset');
    if (b.name !== undefined && pre && b.name !== pre.name) ch.push(`renamed ${b.name}`);
    return { kind: 'user', action: 'user.change', summary: `${who}: ${ch.join(', ') || 'account updated'}`, target: 'users' };
  }
  if ((x = path.match(/^\/api\/admin\/content\/(ticker|cards)$/))) return { kind: 'home', action: 'home.edit', summary: `${m === 'DELETE' ? 'Reset' : 'Edited'} the homepage ${x[1] === 'ticker' ? 'news lines' : 'cards'}`, target: `home:${x[1]}`, link: 'https://loveridden.com/' };
  if (path === '/api/admin/ticker/pins' && m === 'POST') return { kind: 'ticker', action: 'ticker.pin', summary: `Pinned to the ticker: “${b.text}”`, target: 'ticker' };
  if (path.startsWith('/api/admin/ticker/pins/') && m === 'DELETE') return { kind: 'ticker', action: 'ticker.unpin', summary: `Removed the ticker message “${pre ? pre.text : ''}”`, target: 'ticker' };
  if (path === '/api/admin/ticker/defaults') return { kind: 'ticker', action: 'ticker.defaults', summary: 'Changed the default ticker lineup', target: 'ticker' };
  if (path === '/api/admin/schedule' && m === 'POST') return { kind: 'scores', action: 'scores.schedule', summary: `Added ${r.added ?? 'some'} game${r.added === 1 ? '' : 's'} to the schedule`, target: 'schedule' };
  if ((x = path.match(/^\/api\/admin\/schedule\/(\d+)$/))) {
    const g = pre ? `${pre.away_name} at ${pre.home_name}` : `game #${x[1]}`;
    if (m === 'DELETE') return { kind: 'scores', action: 'scores.remove', summary: `Removed ${g} from the schedule`, target: `game:${x[1]}` };
    if (b.status === 'canceled') return { kind: 'scores', action: 'scores.cancel', summary: `Marked ${g} canceled`, target: `game:${x[1]}` };
    if (b.homeScore !== undefined) return { kind: 'scores', action: 'scores.final', summary: `Final: ${pre ? `${pre.away_name} ${b.awayScore}, ${pre.home_name} ${b.homeScore}` : `${b.awayScore}-${b.homeScore}`}`, target: `game:${x[1]}` };
    return { kind: 'scores', action: 'scores.edit', summary: `Changed the date or details for ${g}`, target: `game:${x[1]}` };
  }
  if (path === '/api/admin/edits' && m === 'POST') return { kind: 'history', action: 'history.draft', summary: `Game history draft: ${r.summary || nm(byId, b.team)}`, target: `school:${b.team}`, link: `/admin/#history:${b.team}` };
  if (path === '/api/admin/edits/submit') return r.submitted ? { kind: 'history', action: 'history.submit', summary: `Submitted ${r.submitted} game history change${r.submitted === 1 ? '' : 's'} (in the ticker now; on pages after the next build)`, target: 'history' } : null;
  if (path === '/api/admin/edits/unsubmit') return r.unsubmitted ? { kind: 'history', action: 'history.unsubmit', summary: `Sent ${r.unsubmitted} submitted game history change${r.unsubmitted === 1 ? '' : 's'} back to drafts`, target: 'history' } : null;
  if ((x = path.match(/^\/api\/admin\/edits\/(\d+)\/unsubmit$/))) return { kind: 'history', action: 'history.unsubmit', summary: 'Sent a submitted game history change back to drafts', target: 'history' };
  if ((x = path.match(/^\/api\/admin\/edits\/(\d+)\/undo$/))) return { kind: 'history', action: 'history.undo', summary: `Undo added to drafts: ${r.summary || ''}`, target: 'history' };
  if (path.startsWith('/api/admin/edits/') && m === 'DELETE') return { kind: 'history', action: 'history.discard', summary: `Discarded a game history draft${pre ? `: ${pre.summary}` : ''}`, target: pre ? `school:${pre.team}` : 'history' };
  if (path === '/api/live' && m === 'POST') return { kind: 'live', action: 'live.update', summary: `${b.status === 'final' ? 'Finished' : 'Broadcasting'} ${(b.a && b.a.name) || 'Team'} ${b.a ? b.a.score : ''}, ${(b.b && b.b.name) || 'Team'} ${b.b ? b.b.score : ''}`, target: `live:${b.id}` };
  if (path.startsWith('/api/live/') && m === 'DELETE') return { kind: 'live', action: 'live.remove', summary: `Took ${pre ? `${pre.a_name} vs ${pre.b_name}` : 'a game'} off live scores`, target: `live:${path.split('/').pop()}` };
  return { kind: 'other', action: 'other', summary: `${m} ${path}`, target: path };
}
const short = p => pageUrl(p).replace(/^https:\/\//, '');
const pageUrl = p => (String(p).startsWith('/pines') ? SITE + (String(p).slice(6) || '/') : 'https://loveridden.com' + p);
// hidden pages and locks are about pages; story pages share a target with their editor entries when known
const hiddenTarget = p => { p = String(p); if (!p.endsWith('/') && !/\.\w+$/.test(p)) p += '/'; return p; };

// Wraps the API: logs successful writes. handler() is the normal API.
export async function record(req, env, url, handler, { user, schools }) {
  const path = url.pathname.replace(/\/+$/, ''), m = req.method;
  if (m === 'GET' || m === 'HEAD' || !env.DB || SKIP.some(r => r.test(path)) || !(path.startsWith('/api/admin/') || path.startsWith('/api/live'))) return handler(req);
  const isMedia = path === '/api/admin/media';
  const bodyText = isMedia ? '' : await req.clone().text().catch(() => '');
  const who = await user();
  const pre = who ? await before(env, path, m) : null;
  const res = await handler(req);
  if (!res.ok || !who) return res;
  let r = null;
  if ((res.headers.get('content-type') || '').includes('json')) r = await res.clone().json().catch(() => null);
  let b = parse(bodyText);
  if (isMedia) b = null;
  const byId = (path.startsWith('/api/admin/edits') && schools) ? await schools() : null;
  const d = describe(path, m, b, r, pre, byId);
  if (d) await log(env, { ...d, user_id: who.id, user_name: who.name || who.email });
  return res;
}

// Admin -> Activity
export async function activityApi(path, m, url, env, { json, fail }) {
  if (path !== '/api/admin/activity' || m !== 'GET') return null;
  const q = url.searchParams, where = [], args = [];
  const before = parseInt(q.get('before'), 10); if (before > 0) { where.push('id < ?'); args.push(before); }
  if (q.get('kind')) { where.push('kind = ?'); args.push(q.get('kind')); }
  if (q.get('user')) { where.push('user_id = ?'); args.push(+q.get('user')); }
  if (q.get('target')) { const t = q.get('target').split(',').slice(0, 5); where.push(`target IN (${t.map(() => '?').join(',')})`); args.push(...t); }
  if (q.get('q')) { where.push('summary LIKE ?'); args.push('%' + q.get('q').slice(0, 60).replace(/[%_]/g, '') + '%'); }
  const limit = Math.min(200, parseInt(q.get('limit'), 10) || 100);
  let rows = [];
  try { rows = (await env.DB.prepare(`SELECT * FROM activity ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`).bind(...args, limit + 1).all()).results || []; }
  catch { return fail(503, 'The activity log isn\'t set up yet. Run the database migrations.'); }
  return json({ entries: rows.slice(0, limit), more: rows.length > limit });
}
