// Score cards and sharing to social accounts.
//
// Cards: the data a score graphic or post needs (teams, colors, logos, score, round, link), as JSON:
//   GET /api/cards/final/<schedule game id>   GET /api/cards/live/<live game id>   GET /api/cards/story/<article id>
// No picture yet: the look is still to be decided, and anything that draws cards reads this data.
//
// Sharing: posts a story or a final to the accounts connected with Wrangler secrets:
//   Facebook Page  FB_PAGE_ID, FB_PAGE_TOKEN
//   Threads        THREADS_USER_ID, THREADS_TOKEN
//   Bluesky        BSKY_HANDLE, BSKY_APP_PASSWORD
//   Mastodon       MASTODON_URL, MASTODON_TOKEN
//   X              X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET
// Instagram needs a picture (JPEG) with every post, so it waits for the card image.
import { schoolMap, pathOf } from './articles.js';
import { teamColor, PALETTE } from './team-theme.js';
import { SPORTS, ROUNDS } from './story-paths.js';

const SITE = 'https://pines.loveridden.com';
const parse = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

export const PLATFORMS = {
  facebook: { label: 'Facebook', keys: ['FB_PAGE_ID', 'FB_PAGE_TOKEN'], limit: 5000 },
  threads:  { label: 'Threads', keys: ['THREADS_USER_ID', 'THREADS_TOKEN'], limit: 500 },
  bluesky:  { label: 'Bluesky', keys: ['BSKY_HANDLE', 'BSKY_APP_PASSWORD'], limit: 300 },
  mastodon: { label: 'Mastodon', keys: ['MASTODON_URL', 'MASTODON_TOKEN'], limit: 500 },
  x:        { label: 'X', keys: ['X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_SECRET'], limit: 280 },
};
const connected = (env, p) => PLATFORMS[p].keys.every(k => env[k]);

// ---------- cards ----------
function team(byId, id, name, score) {
  const s = id && byId.get(id);
  const color = s ? teamColor(s) : '';
  return {
    id: id || '', name: s ? s.n : name, mascot: s ? s.m : '', full: s ? `${s.n} ${s.m}` : name,
    logo: s ? `${SITE}/logos/schools/${s.logo}` : '', page: s ? `${SITE}/schools/${s.id}/` : '',
    color: color ? { name: color, hex: PALETTE[color].light, band: PALETTE[color].band } : null,
    rgb: s ? { primary: s.p || null, secondary: s.s || null } : null,
    classification: s ? s.cl : '', district: s ? s.d : '', score: score ?? null,
  };
}
function finalOf(teams, extra) {
  const [a, b] = teams, done = a.score != null && b.score != null;
  const winner = done ? (a.score > b.score ? 0 : b.score > a.score ? 1 : -1) : null;
  const order = winner === 1 ? [b, a] : [a, b];
  return { kind: 'final', ...extra, teams, winner, tie: winner === -1, headline: done ? `${order[0].name} ${order[0].score}, ${order[1].name} ${order[1].score}` : `${a.name} vs. ${b.name}` };
}
export async function finalCard(env, id) {
  const g = await env.DB.prepare('SELECT * FROM schedule_games WHERE id = ?').bind(+id).first();
  if (!g || g.status !== 'final') return null;
  const byId = await schoolMap(env);
  const home = team(byId, g.home_id, g.home_name, g.home_score), away = team(byId, g.away_id, g.away_name, g.away_score);
  const round = g.round || '';
  return finalOf([away, home], {
    id: `final:${g.id}`, sport: 'football', level: 'Varsity', status: 'Final', date: new Date(g.kickoff * 1000).toISOString().slice(0, 10),
    season: String(g.season), week: g.week ?? null, round, district: !!g.district, note: g.note || '',
    context: round ? `${round} playoff` : g.district ? 'District game' : g.week ? `Week ${g.week}` : '',
    link: (home.score >= away.score ? home : away).page || SITE + '/',
  });
}
export async function liveCard(env, id) {
  const g = await env.DB.prepare('SELECT * FROM live_games WHERE id = ?').bind(String(id)).first();
  if (!g || g.status !== 'final') return null;
  const byId = await schoolMap(env);
  const a = team(byId, g.a_id, g.a_name, g.a_score), b = team(byId, g.b_id, g.b_name, g.b_score);
  return finalOf([a, b], { id: `live:${g.id}`, sport: 'football', level: 'Varsity', status: 'Final', date: new Date(g.updated_at * 1000).toISOString().slice(0, 10), context: '', link: ((a.score >= b.score ? a : b).page) || SITE + '/' });
}
export async function storyCard(env, id, { admin = false } = {}) {
  const r = await env.DB.prepare('SELECT * FROM articles WHERE id = ?').bind(+id).first();
  if (!r || (!admin && !(r.status === 'published' && (r.publish_at || 0) <= Date.now() / 1000))) return null;
  const a = { ...r, data: parse(r.data) }, d = a.data, byId = await schoolMap(env);
  const g = d.game;
  return {
    kind: 'story', id: `story:${a.id}`, title: a.title, summary: d.summary || '', label: d.label || '', url: SITE + pathOf(a),
    sport: d.sport || 'football', season: d.season || '', week: d.week ?? null, round: d.round ? ROUNDS[d.round] : '',
    image: d.image ? (d.image.src.startsWith('http') ? d.image.src : SITE + d.image.src) : '', imageCredit: d.image ? d.image.credit : '',
    teams: (d.teams || []).map(t => team(byId, t, t)),
    game: g ? finalOf(g.teams.map((t, i) => team(byId, t, t, g.scores ? g.scores[i] : null)), { status: g.status || 'Final' }) : null,
  };
}

// ---------- post text ----------
const TAGS = { football: '#txhsfb', basketball: '#txhsbb', volleyball: '#txhsvb', baseball: '#txhsbaseball', softball: '#txhssoftball', soccer: '#txhssoccer', track: '#txhstrack' };
function graphemes(s) { try { return [...new Intl.Segmenter().segment(s)].length; } catch { return [...s].length; } }
// Fit "body + link + tags" in a platform's limit (X counts every link as 23 characters)
function fit(body, link, tags, p) {
  const limit = PLATFORMS[p].limit, linkLen = p === 'x' ? 23 : graphemes(link);
  const tail = `\n\n${link}${tags ? `\n${tags}` : ''}`, room = limit - linkLen - (graphemes(tail) - graphemes(link)) - 1;
  let b = body;
  if (graphemes(b) > room) { const chars = [...b]; b = chars.slice(0, Math.max(0, room - 1)).join('').replace(/\s+\S*$/, '') + '…'; }
  return b + tail;
}
export function postText(card, p, settings = {}) {
  const tags = (settings.hashtags !== false) ? (TAGS[card.sport] || '') : '';
  if (card.kind === 'story') {
    const body = card.summary ? `${card.title}\n\n${card.summary}` : card.title;
    return fit(body, card.url, tags, p);
  }
  const line = `FINAL${card.context ? ` (${card.context})` : ''}: ${card.headline}`;
  const teams = card.teams.filter(t => t.mascot).map(t => t.mascot).join(' vs. ');
  return fit(teams ? `${line}\n${card.teams.map(t => t.full).join(' vs. ')}` : line, card.link, tags, p);
}

// ---------- posting ----------
async function json(res) { const t = await res.text(); try { return JSON.parse(t); } catch { return { raw: t.slice(0, 200) }; } }
const fail = (r, b) => { throw new Error((b && (b.error?.message || b.error_description || b.message || b.detail || b.title || b.error || b.raw)) || `answered ${r.status}`); };

async function postFacebook(env, text, link) {
  const r = await fetch(`https://graph.facebook.com/v21.0/${env.FB_PAGE_ID}/feed`, { method: 'POST', body: new URLSearchParams({ message: text.replace(link, '').trim(), link, access_token: env.FB_PAGE_TOKEN }) });
  const b = await json(r); if (!r.ok || !b.id) fail(r, b);
  return `https://www.facebook.com/${b.id}`;
}
async function postThreads(env, text) {
  const base = `https://graph.threads.net/v1.0/${env.THREADS_USER_ID}`;
  let r = await fetch(`${base}/threads`, { method: 'POST', body: new URLSearchParams({ media_type: 'TEXT', text, access_token: env.THREADS_TOKEN }) });
  let b = await json(r); if (!r.ok || !b.id) fail(r, b);
  r = await fetch(`${base}/threads_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: b.id, access_token: env.THREADS_TOKEN }) });
  b = await json(r); if (!r.ok || !b.id) fail(r, b);
  const p = await json(await fetch(`https://graph.threads.net/v1.0/${b.id}?fields=permalink&access_token=${encodeURIComponent(env.THREADS_TOKEN)}`)).catch(() => ({}));
  return p.permalink || '';
}
async function postBluesky(env, text, link, card) {
  let r = await fetch('https://bsky.social/xrpc/com.atproto.server.createSession', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: env.BSKY_HANDLE, password: env.BSKY_APP_PASSWORD }) });
  const s = await json(r); if (!r.ok || !s.accessJwt) fail(r, s);
  const enc = new TextEncoder(), at = text.indexOf(link);
  const facets = [];
  if (at >= 0) { const start = enc.encode(text.slice(0, at)).length; facets.push({ index: { byteStart: start, byteEnd: start + enc.encode(link).length }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: link }] }); }
  for (const m of text.matchAll(/#[a-z0-9]+/gi)) { const start = enc.encode(text.slice(0, m.index)).length; facets.push({ index: { byteStart: start, byteEnd: start + enc.encode(m[0]).length }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: m[0].slice(1) }] }); }
  const record = { $type: 'app.bsky.feed.post', text, createdAt: new Date().toISOString(), facets,
    embed: { $type: 'app.bsky.embed.external', external: { uri: link, title: card.title || card.headline || 'PINES Network', description: card.summary || card.context || '' } } };
  r = await fetch('https://bsky.social/xrpc/com.atproto.repo.createRecord', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.accessJwt}` }, body: JSON.stringify({ repo: s.did, collection: 'app.bsky.feed.post', record }) });
  const b = await json(r); if (!r.ok || !b.uri) fail(r, b);
  return `https://bsky.app/profile/${env.BSKY_HANDLE}/post/${b.uri.split('/').pop()}`;
}
async function postMastodon(env, text) {
  const r = await fetch(`${env.MASTODON_URL.replace(/\/+$/, '')}/api/v1/statuses`, { method: 'POST', headers: { authorization: `Bearer ${env.MASTODON_TOKEN}` }, body: new URLSearchParams({ status: text }) });
  const b = await json(r); if (!r.ok || !b.url) fail(r, b);
  return b.url;
}
// X: OAuth 1.0a user context, signed with HMAC-SHA1
const pct = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
async function postX(env, text) {
  const url = 'https://api.x.com/2/tweets';
  const o = { oauth_consumer_key: env.X_API_KEY, oauth_nonce: crypto.randomUUID().replace(/-/g, ''), oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: env.X_ACCESS_TOKEN, oauth_version: '1.0' };
  const base = ['POST', pct(url), pct(Object.keys(o).sort().map(k => `${pct(k)}=${pct(o[k])}`).join('&'))].join('&');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${pct(env.X_API_SECRET)}&${pct(env.X_ACCESS_SECRET)}`), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(base)))));
  const auth = 'OAuth ' + Object.entries({ ...o, oauth_signature: sig }).map(([k, v]) => `${pct(k)}="${pct(v)}"`).join(', ');
  const r = await fetch(url, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  const b = await json(r); if (!r.ok || !b.data) fail(r, b);
  return `https://x.com/i/web/status/${b.data.id}`;
}
const POST = { facebook: postFacebook, threads: postThreads, bluesky: postBluesky, mastodon: postMastodon, x: postX };
export const _testing = { POST, postText, fit };

// ---------- settings and API ----------
const SETTINGS_KEY = 'share';
async function getSettings(env) {
  const r = await env.DB.prepare('SELECT value FROM content WHERE key = ?').bind(SETTINGS_KEY).first().catch(() => null);
  const v = r ? parse(r.value) : {};
  const list = x => (Array.isArray(x) ? x.filter(p => PLATFORMS[p]) : []);
  return { stories: list(v.stories), finals: list(v.finals), hashtags: v.hashtags !== false };
}
async function cardFor(env, kind, id) {
  return kind === 'story' ? storyCard(env, id, { admin: true }) : kind === 'final' ? finalCard(env, id) : kind === 'live' ? liveCard(env, id) : null;
}

export async function shareApi(path, m, req, env, { user, json: out, fail: bad, body, now }) {
  // public card data
  let c = path.match(/^\/api\/cards\/(final|live|story)\/([A-Za-z0-9_-]{1,80})$/);
  if (c && m === 'GET') {
    const card = c[1] === 'story' ? await storyCard(env, c[2]) : await cardFor(env, c[1], c[2]);
    return card ? out(card, 200, { 'cache-control': 'public, max-age=60', 'access-control-allow-origin': '*' }) : bad(404, 'No such final or story.');
  }
  if (!path.startsWith('/api/admin/share')) return null;
  if (!user || user.role !== 'admin') return bad(403, 'Admins only.');

  if (path === '/api/admin/share' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT s.*, u.name AS by_name FROM shares s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.id DESC LIMIT 60').all().catch(() => ({ results: [] }));
    return out({ platforms: Object.entries(PLATFORMS).map(([id, p]) => ({ id, label: p.label, connected: connected(env, id), keys: p.keys })), settings: await getSettings(env), recent: results || [] });
  }
  if (path === '/api/admin/share/settings' && m === 'PUT') {
    const b = await body(req), list = x => (Array.isArray(x) ? [...new Set(x)].filter(p => PLATFORMS[p]) : []);
    const v = { stories: list(b.stories), finals: list(b.finals), hashtags: b.hashtags !== false };
    await env.DB.prepare('INSERT INTO content (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
      .bind(SETTINGS_KEY, JSON.stringify(v), now(), user.id).run();
    return out({ ok: true, settings: v });
  }
  if (path === '/api/admin/share/preview' && m === 'POST') {
    const b = await body(req), card = await cardFor(env, b.kind, b.id);
    if (!card) return bad(404, "That story or final isn't ready to share yet.");
    const settings = await getSettings(env);
    return out({ card, texts: Object.fromEntries(Object.keys(PLATFORMS).map(p => [p, postText(card, p, settings)])) });
  }
  if (path === '/api/admin/share' && m === 'POST') {
    const b = await body(req), card = await cardFor(env, b.kind, b.id);
    if (!card) return bad(404, "That story or final isn't ready to share yet.");
    if (card.kind === 'story' && !card.url) return bad(400, 'Publish the story first.');
    const settings = await getSettings(env);
    const want = (Array.isArray(b.platforms) ? b.platforms : b.auto ? (b.kind === 'story' ? settings.stories : settings.finals) : []).filter(p => PLATFORMS[p]);
    const results = [];
    for (const p of want) {
      if (!connected(env, p)) { results.push({ platform: p, status: 'skipped', error: `${PLATFORMS[p].label} isn't connected.` }); continue; }
      if (!b.again) {
        const done = await env.DB.prepare("SELECT post_url FROM shares WHERE kind = ? AND ref = ? AND platform = ? AND status = 'posted' LIMIT 1").bind(b.kind, String(b.id), p).first();
        if (done) { results.push({ platform: p, status: 'already', post_url: done.post_url }); continue; }
      }
      const text = (b.texts && typeof b.texts[p] === 'string' && b.texts[p].trim()) ? b.texts[p].slice(0, PLATFORMS[p].limit * 4) : postText(card, p, settings);
      const link = card.kind === 'story' ? card.url : card.link;
      let row;
      try { const url = await POST[p](env, text, link, card); row = { platform: p, status: 'posted', post_url: url || '' }; }
      catch (e) { row = { platform: p, status: 'failed', error: String(e.message || e).slice(0, 300) }; }
      await env.DB.prepare('INSERT INTO shares (at, user_id, kind, ref, platform, status, post_url, error, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(now(), user.id, b.kind, String(b.id), p, row.status, row.post_url || '', row.error || '', text).run();
      results.push(row);
    }
    return out({ ok: true, results, title: card.title || card.headline });
  }
  return bad(404, 'Not found.');
}
