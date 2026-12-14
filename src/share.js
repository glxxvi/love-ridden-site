// Score cards and sharing to social accounts.
//
// Cards: the data a score graphic or post needs (teams, colors, logos, score, round, link), as JSON:
//   GET /api/cards/final/<schedule game id>   GET /api/cards/live/<live game id>   GET /api/cards/story/<article id>
// No picture yet: the look is still to be decided, and anything that draws cards reads this data.
//
// Sharing: posts a story or a final to PINES' accounts. Accounts connect in Admin → Sharing (keys pasted there are
// stored encrypted in the database, with a key derived from the SETUP_KEY secret; Facebook and Threads can also
// connect by signing in through Meta). Wrangler secrets with these names still work and take priority:
//   Facebook Page  FB_PAGE_ID, FB_PAGE_TOKEN
//   Threads        THREADS_USER_ID, THREADS_TOKEN
//   Bluesky        BSKY_HANDLE, BSKY_APP_PASSWORD
//   Mastodon       MASTODON_URL, MASTODON_TOKEN
//   X              X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET
//   Instagram      IG_USER_ID, IG_TOKEN (connects now; posts once there's a JPEG picture to post)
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
  // every Instagram post needs a JPEG picture: connected now, posts once score cards have pictures
  instagram: { label: 'Instagram', keys: ['IG_USER_ID', 'IG_TOKEN'], limit: 2200, needsImage: true },
};
const connected = (E, p) => !!((p === 'x' && E.X_OAUTH2_TOKEN) || PLATFORMS[p].keys.every(k => E[k]));

// ---------- stored accounts (encrypted) ----------
const te = new TextEncoder();
async function derive(env, info, usage) {
  if (!env.SETUP_KEY) throw new Error('The SETUP_KEY secret is missing, so keys can\'t be stored safely. Add it with: npx wrangler secret put SETUP_KEY');
  const base = await crypto.subtle.importKey('raw', te.encode(env.SETUP_KEY), 'HKDF', false, ['deriveKey']);
  const alg = usage === 'hmac' ? { name: 'HMAC', hash: 'SHA-256', length: 256 } : { name: 'AES-GCM', length: 256 };
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('lr-share-v1'), info: te.encode(info) }, base, alg, false, usage === 'hmac' ? ['sign', 'verify'] : ['encrypt', 'decrypt']);
}
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function loadAccounts(env) {
  const r = await env.DB.prepare("SELECT value FROM content WHERE key = 'share-accounts'").first().catch(() => null);
  if (!r) return {};
  try {
    const [iv, ct] = r.value.split('.').map(unb64);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await derive(env, 'share-accounts'), ct)));
  } catch { return {}; } // SETUP_KEY changed: stored keys can't be read; connect again
}
async function saveAccounts(env, acc, user) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await derive(env, 'share-accounts'), te.encode(JSON.stringify(acc)));
  await env.DB.prepare("INSERT INTO content (key, value, updated_at, updated_by) VALUES ('share-accounts', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
    .bind(`${b64(iv)}.${b64(ct)}`, Math.floor(Date.now() / 1000), user ? user.id : null).run();
}
// Everything posting needs: stored accounts, with any Wrangler secrets on top
async function creds(env) {
  const acc = await loadAccounts(env), E = {};
  for (const p of Object.keys(PLATFORMS)) Object.assign(E, (acc[p] && acc[p].keys) || {}); // includes X_OAUTH2_* for X
  for (const p of Object.values(PLATFORMS)) for (const k of p.keys) if (env[k]) E[k] = env[k];
  return { E, acc };
}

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
async function oauth1(method, url, k) {
  const o = { oauth_consumer_key: k.X_API_KEY, oauth_nonce: crypto.randomUUID().replace(/-/g, ''), oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: k.X_ACCESS_TOKEN, oauth_version: '1.0' };
  const base = [method, pct(url), pct(Object.keys(o).sort().map(x => `${pct(x)}=${pct(o[x])}`).join('&'))].join('&');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${pct(k.X_API_SECRET)}&${pct(k.X_ACCESS_SECRET)}`), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(base)))));
  return 'OAuth ' + Object.entries({ ...o, oauth_signature: sig }).map(([x, v]) => `${pct(x)}="${pct(v)}"`).join(', ');
}
async function postX(env, text) {
  const url = 'https://api.x.com/2/tweets';
  const auth = env.X_OAUTH2_TOKEN ? `Bearer ${env.X_OAUTH2_TOKEN}` : await oauth1('POST', url, env);
  const r = await fetch(url, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  const b = await json(r); if (!r.ok || !b.data) fail(r, b);
  return `https://x.com/i/web/status/${b.data.id}`;
}
// Instagram: a picture post (the caption carries the text). Needs card.imageJpeg, a public JPEG address.
async function postInstagram(env, text, link, card) {
  if (!card.imageJpeg) throw new Error('Instagram needs a picture with every post. It starts once score cards have pictures.');
  const host = env.IG_VIA === 'facebook' ? 'https://graph.facebook.com' : 'https://graph.instagram.com'; // linked to the Page, or its own sign-in
  const base = `${host}/v21.0/${env.IG_USER_ID}`;
  let r = await fetch(`${base}/media`, { method: 'POST', body: new URLSearchParams({ image_url: card.imageJpeg, caption: text, access_token: env.IG_TOKEN }) });
  let b = await json(r); if (!r.ok || !b.id) fail(r, b);
  r = await fetch(`${base}/media_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: b.id, access_token: env.IG_TOKEN }) });
  b = await json(r); if (!r.ok || !b.id) fail(r, b);
  const p = await json(await fetch(`${host}/v21.0/${b.id}?fields=permalink&access_token=${encodeURIComponent(env.IG_TOKEN)}`)).catch(() => ({}));
  return p.permalink || '';
}
const POST = { facebook: postFacebook, threads: postThreads, bluesky: postBluesky, mastodon: postMastodon, x: postX, instagram: postInstagram };
export const _testing = { POST, postText, fit, saveAccounts, refreshX };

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
    let { E, acc } = await creds(env).catch(() => ({ E: {}, acc: {} }));
    // 60-day sign-ins (Threads, Instagram) renew when an admin opens Sharing in their last week
    const soon = Date.now() / 1000 + 7 * 86400;
    if (acc.threads && acc.threads.expires && acc.threads.expires < soon) { await refreshThreads(env, acc).catch(() => {}); ({ E, acc } = await creds(env)); }
    if (acc.instagram && acc.instagram.expires && acc.instagram.expires < soon) { await refreshInstagram(env, acc).catch(() => {}); ({ E, acc } = await creds(env)); }
    const origin = new URL(req.url).origin;
    return out({
      platforms: Object.entries(PLATFORMS).map(([id, p]) => ({ id, label: p.label, connected: connected(E, id), keys: p.keys, needsImage: !!p.needsImage,
        source: p.keys.every(k => env[k]) ? 'secret' : acc[id] && acc[id].keys ? 'page' : '', account: (acc[id] && acc[id].name) || '', via: (acc[id] && acc[id].via) || '',
        choices: id === 'facebook' && acc.facebook && acc.facebook.choices ? acc.facebook.choices.map(c => ({ id: c.id, name: c.name })) : undefined,
        expires: (acc[id] && acc[id].expires) || null })),
      meta: { facebook: !!(acc.meta && acc.meta.facebook), threads: !!(acc.meta && acc.meta.threads),
        x: !!(acc.meta && acc.meta.x), xOauth2: !!(acc.x && acc.x.oauth2), instagram: !!(acc.meta && acc.meta.instagram),
        redirects: { facebook: `${origin}/api/admin/share/oauth/facebook/callback`, threads: `${origin}/api/admin/share/oauth/threads/callback`, x: `${origin}/api/admin/share/oauth/x/callback`, instagram: `${origin}/api/admin/share/oauth/instagram/callback` } },
      settings: await getSettings(env), recent: results || [], keysReady: !!env.SETUP_KEY,
    });
  }
  if (path === '/api/admin/share/settings' && m === 'PUT') {
    const b = await body(req), list = x => (Array.isArray(x) ? [...new Set(x)].filter(p => PLATFORMS[p] && !PLATFORMS[p].needsImage) : []);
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
    let { E, acc } = await creds(env);
    const want = (Array.isArray(b.platforms) ? b.platforms : b.auto ? (b.kind === 'story' ? settings.stories : settings.finals) : []).filter(p => PLATFORMS[p]);
    const results = [];
    for (const p of want) {
      if (PLATFORMS[p].needsImage && !card.imageJpeg) { results.push({ platform: p, status: 'skipped', error: 'Waits for score card pictures.' }); continue; }
      if (p === 'instagram' && acc.instagram && acc.instagram.expires && acc.instagram.expires < Date.now() / 1000 + 7 * 86400) { await refreshInstagram(env, acc).catch(() => {}); ({ E, acc } = await creds(env)); }
      if (p === 'threads' && acc.threads && acc.threads.expires && acc.threads.expires < Date.now() / 1000 + 7 * 86400) { await refreshThreads(env, acc).catch(() => {}); ({ E, acc } = await creds(env)); }
      if (p === 'x' && acc.x && acc.x.oauth2 && acc.x.expires < Date.now() / 1000 + 120) { await refreshX(env, acc).catch(() => {}); ({ E, acc } = await creds(env)); }
      if (!connected(E, p)) { results.push({ platform: p, status: 'skipped', error: `${PLATFORMS[p].label} isn't connected.` }); continue; }
      if (!b.again) {
        const done = await env.DB.prepare("SELECT post_url FROM shares WHERE kind = ? AND ref = ? AND platform = ? AND status = 'posted' LIMIT 1").bind(b.kind, String(b.id), p).first();
        if (done) { results.push({ platform: p, status: 'already', post_url: done.post_url }); continue; }
      }
      const text = (b.texts && typeof b.texts[p] === 'string' && b.texts[p].trim()) ? b.texts[p].slice(0, PLATFORMS[p].limit * 4) : postText(card, p, settings);
      const link = card.kind === 'story' ? card.url : card.link;
      let row;
      try { const url = await POST[p](E, text, link, card); row = { platform: p, status: 'posted', post_url: url || '' }; }
      catch (e) { row = { platform: p, status: 'failed', error: String(e.message || e).slice(0, 300) }; }
      await env.DB.prepare('INSERT INTO shares (at, user_id, kind, ref, platform, status, post_url, error, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(now(), user.id, b.kind, String(b.id), p, row.status, row.post_url || '', row.error || '', text).run();
      results.push(row);
    }
    return out({ ok: true, results, title: card.title || card.headline });
  }
  // ---- connecting accounts on the page ----
  const am = path.match(/^\/api\/admin\/share\/accounts\/(facebook|threads|bluesky|mastodon|x|instagram)$/);
  if (am && m === 'PUT') {
    const p = am[1], b = await body(req), acc = await loadAccounts(env);
    // Facebook: pick one of the Pages found when signing in
    if (p === 'facebook' && b.pageId && acc.facebook && acc.facebook.choices) {
      const pg = acc.facebook.choices.find(c => c.id === String(b.pageId));
      if (!pg) return bad(400, 'Pick one of your Pages.');
      acc.facebook = { name: pg.name, keys: { FB_PAGE_ID: pg.id, FB_PAGE_TOKEN: pg.token } };
      const ig = await linkInstagram(env, acc, pg.id, pg.token);
      await saveAccounts(env, acc, user);
      return out({ ok: true, platform: p, account: pg.name, instagram: ig });
    }
    // Instagram: use the one linked to the connected Facebook Page
    if (p === 'instagram' && b.fromFacebook) {
      const fb = acc.facebook && acc.facebook.keys;
      if (!fb) return bad(400, 'Connect Facebook first.');
      const ig = await linkInstagram(env, acc, fb.FB_PAGE_ID, fb.FB_PAGE_TOKEN);
      if (!ig) return bad(400, 'No Instagram account is linked to the PINES Page yet, or Facebook hasn\'t been given Instagram access. Link them (Instagram settings or Meta Business Suite → Linked accounts), then press Connect with Facebook again and allow Instagram.');
      await saveAccounts(env, acc, user);
      return out({ ok: true, platform: p, account: `${ig}, through Facebook` });
    }
    const keys = {};
    for (const k of PLATFORMS[p].keys) { const v = String((b.keys || {})[k] || '').trim(); if (!v) return bad(400, `Fill in ${k}.`); keys[k] = v.slice(0, 600); }
    if (p === 'mastodon' && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/?$/i.test(keys.MASTODON_URL)) return bad(400, 'Use the server address, like https://mastodon.social');
    let name = '';
    try { name = await CHECK[p](keys); } catch (e) { if (!b.anyway) return bad(400, `${PLATFORMS[p].label} didn't accept those keys: ${e.message}`); }
    acc[p] = { name, keys };
    await saveAccounts(env, acc, user);
    return out({ ok: true, platform: p, account: name });
  }
  if (am && m === 'DELETE') {
    const acc = await loadAccounts(env); delete acc[am[1]];
    await saveAccounts(env, acc, user);
    return out({ ok: true, platform: am[1] });
  }
  // Meta developer app (for the Facebook and Threads sign-in buttons)
  if (path === '/api/admin/share/meta' && m === 'PUT') {
    const b = await body(req), which = ['threads', 'x', 'instagram'].includes(b.which) ? b.which : 'facebook';
    const id = String(b.appId || '').trim(), secret = String(b.appSecret || '').trim();
    if (which === 'x' ? (!/^[A-Za-z0-9_-]{10,100}$/.test(id) || secret.length < 20) : (!/^\d{6,20}$/.test(id) || secret.length < 16))
      return bad(400, which === 'x' ? 'Paste the OAuth 2.0 Client ID and Client Secret from the X developer portal (Keys and tokens).' : 'Paste the app ID (numbers only) and the app secret from the Meta developer dashboard.');
    const acc = await loadAccounts(env); acc.meta = { ...(acc.meta || {}), [which]: { id, secret } };
    await saveAccounts(env, acc, user);
    return out({ ok: true, which, label: { facebook: 'Facebook', threads: 'Threads', x: 'X', instagram: 'Instagram' }[which] });
  }
  const om = path.match(/^\/api\/admin\/share\/oauth\/(facebook|threads|x|instagram)\/(start|callback)$/);
  if (om && m === 'GET') return oauth(om[1], om[2], req, env, user);
  return bad(404, 'Not found.');
}

// The Instagram professional account linked to a Facebook Page, if any (posts with the Page's access)
async function linkInstagram(env, acc, pageId, pageToken) {
  const b = await getJson(`https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}?fields=instagram_business_account{id,username}&access_token=${encodeURIComponent(pageToken)}`).catch(() => ({}));
  const ig = b.instagram_business_account;
  if (!ig || !ig.id) return '';
  acc.instagram = { name: '@' + (ig.username || 'instagram'), via: 'facebook', keys: { IG_USER_ID: ig.id, IG_TOKEN: pageToken, IG_VIA: 'facebook' } };
  return acc.instagram.name;
}

// ---------- checking keys ----------
async function getJson(url, init) { const r = await fetch(url, init); const b = await json(r); if (!r.ok) fail(r, b); return b; }
const CHECK = {
  async bluesky(k) {
    const b = await getJson('https://bsky.social/xrpc/com.atproto.server.createSession', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: k.BSKY_HANDLE, password: k.BSKY_APP_PASSWORD }) });
    return '@' + (b.handle || k.BSKY_HANDLE);
  },
  async mastodon(k) { const b = await getJson(`${k.MASTODON_URL.replace(/\/+$/, '')}/api/v1/accounts/verify_credentials`, { headers: { authorization: `Bearer ${k.MASTODON_TOKEN}` } }); return '@' + b.acct; },
  async facebook(k) { const b = await getJson(`https://graph.facebook.com/v21.0/${encodeURIComponent(k.FB_PAGE_ID)}?fields=name&access_token=${encodeURIComponent(k.FB_PAGE_TOKEN)}`); return b.name; },
  async instagram(k) { const b = await getJson(`https://graph.instagram.com/v21.0/me?fields=username&access_token=${encodeURIComponent(k.IG_TOKEN)}`); return '@' + b.username; },
  async threads(k) { const b = await getJson(`https://graph.threads.net/v1.0/me?fields=username&access_token=${encodeURIComponent(k.THREADS_TOKEN)}`); return '@' + b.username; },
  async x(k) {
    const url = 'https://api.x.com/2/users/me';
    const b = await getJson(url, { headers: { authorization: await oauth1('GET', url, k) } });
    return '@' + b.data.username;
  },
};

// ---------- signing in through Meta (Facebook Page, Threads) ----------
async function stateFor(env, user) {
  const msg = `${user.id}.${Math.floor(Date.now() / 1000)}`;
  const sig = b64(await crypto.subtle.sign('HMAC', await derive(env, 'oauth-state', 'hmac'), te.encode(msg))).replace(/[+/=]/g, c => ({ '+': '-', '/': '_', '=': '' }[c]));
  return `${msg}.${sig}`;
}
async function stateOk(env, user, state) {
  const [uid, ts, sig] = String(state || '').split('.');
  if (+uid !== user.id || Date.now() / 1000 - +ts > 900) return false;
  const good = (await stateFor(env, user)).split('.')[2];
  const again = b64(await crypto.subtle.sign('HMAC', await derive(env, 'oauth-state', 'hmac'), te.encode(`${uid}.${ts}`))).replace(/[+/=]/g, c => ({ '+': '-', '/': '_', '=': '' }[c]));
  return sig === again && !!good;
}
const back = (req, q) => new Response(null, { status: 302, headers: { location: `${new URL(req.url).origin}/admin/?${q}#share`, 'cache-control': 'no-store' } });
async function oauth(p, step, req, env, user) {
  const url = new URL(req.url), acc = await loadAccounts(env), app = acc.meta && acc.meta[p];
  const redirect = `${url.origin}/api/admin/share/oauth/${p}/callback`;
  const LABEL = { facebook: 'Facebook', threads: 'Threads', x: 'X', instagram: 'Instagram' }[p];
  if (!app) return back(req, 'shareError=' + encodeURIComponent(`Save the ${LABEL} app ID and secret on the ${LABEL} card first.`));
  if (step === 'start') {
    const state = await stateFor(env, user);
    const to = p === 'facebook'
      ? `https://www.facebook.com/v21.0/dialog/oauth?${new URLSearchParams({ client_id: app.id, redirect_uri: redirect, state, scope: 'pages_show_list,pages_read_engagement,pages_manage_posts,business_management,instagram_basic,instagram_content_publish' })}`
      : p === 'instagram'
      ? `https://www.instagram.com/oauth/authorize?${new URLSearchParams({ client_id: app.id, redirect_uri: redirect, state, scope: 'instagram_business_basic,instagram_business_content_publish', response_type: 'code' })}`
      : p === 'x'
      ? `https://x.com/i/oauth2/authorize?${new URLSearchParams({ response_type: 'code', client_id: app.id, redirect_uri: redirect, state, scope: 'tweet.read tweet.write users.read offline.access', code_challenge: await pkce(env, state), code_challenge_method: 'S256' })}`
      : `https://threads.net/oauth/authorize?${new URLSearchParams({ client_id: app.id, redirect_uri: redirect, state, scope: 'threads_basic,threads_content_publish', response_type: 'code' })}`;
    return new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store' } });
  }
  if (url.searchParams.get('error')) return back(req, 'shareError=' + encodeURIComponent(url.searchParams.get('error_description') || 'Sign-in was cancelled.'));
  const state = url.searchParams.get('state');
  if (!(await stateOk(env, user, state))) return back(req, 'shareError=' + encodeURIComponent('That sign-in link expired. Try Connect again.'));
  const code = url.searchParams.get('code') || '';
  try {
    if (p === 'facebook') {
      const short = await getJson(`https://graph.facebook.com/v21.0/oauth/access_token?${new URLSearchParams({ client_id: app.id, client_secret: app.secret, redirect_uri: redirect, code })}`);
      const long = await getJson(`https://graph.facebook.com/v21.0/oauth/access_token?${new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: app.id, client_secret: app.secret, fb_exchange_token: short.access_token })}`);
      const tok = encodeURIComponent(long.access_token);
      let pages = (await getJson(`https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token&limit=100&access_token=${tok}`)).data || [];
      // Pages owned by a business portfolio don't always show up there: look through the businesses too
      if (!pages.length) {
        const biz = (await getJson(`https://graph.facebook.com/v21.0/me/businesses?fields=owned_pages{id,name,access_token},client_pages{id,name,access_token}&limit=50&access_token=${tok}`).catch(() => ({}))).data || [];
        for (const bz of biz) for (const x of [...((bz.owned_pages || {}).data || []), ...((bz.client_pages || {}).data || [])]) if (x.access_token && !pages.some(y => y.id === x.id)) pages.push(x);
      }
      if (!pages.length) {
        const granted = ((await getJson(`https://graph.facebook.com/v21.0/me/permissions?access_token=${tok}`).catch(() => ({}))).data || []).filter(x => x.status === 'granted').map(x => x.permission);
        const missing = ['pages_show_list', 'pages_manage_posts'].filter(x => !granted.includes(x));
        return back(req, 'shareError=' + encodeURIComponent(missing.length
          ? `Facebook signed you in but didn't grant ${missing.join(' and ')}. Add them to the app's "Manage everything on your Page" use case, then Connect again and allow the PINES Page.`
          : `Facebook signed you in but shared no Pages. Connect again and, when Facebook asks which Pages the app can use, select the PINES Page. (Granted: ${granted.join(', ') || 'none'})`));
      }
      const choices = pages.map(x => ({ id: x.id, name: x.name, token: x.access_token }));
      acc.facebook = choices.length === 1 ? { name: choices[0].name, keys: { FB_PAGE_ID: choices[0].id, FB_PAGE_TOKEN: choices[0].token } } : { choices };
      const ig = choices.length === 1 ? await linkInstagram(env, acc, choices[0].id, choices[0].token) : '';
      await saveAccounts(env, acc, user);
      await logConnect(env, user, 'Facebook', acc.facebook.name || 'pick a Page');
      if (ig) await logConnect(env, user, 'Instagram', `${ig}, through Facebook`);
      return back(req, 'shareConnected=facebook');
    }
    if (p === 'instagram') {
      const short = await getJson('https://api.instagram.com/oauth/access_token', { method: 'POST', body: new URLSearchParams({ client_id: app.id, client_secret: app.secret, grant_type: 'authorization_code', redirect_uri: redirect, code }) });
      const long = await getJson(`https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: app.secret, access_token: short.access_token })}`);
      const me = await getJson(`https://graph.instagram.com/v21.0/me?fields=user_id,username&access_token=${encodeURIComponent(long.access_token)}`);
      acc.instagram = { name: '@' + me.username, expires: Math.floor(Date.now() / 1000) + (long.expires_in || 5184000), keys: { IG_USER_ID: String(me.user_id || short.user_id || me.id), IG_TOKEN: long.access_token } };
      await saveAccounts(env, acc, user);
      await logConnect(env, user, 'Instagram', acc.instagram.name);
      return back(req, 'shareConnected=instagram');
    }
    if (p === 'x') {
      const t = await getJson('https://api.x.com/2/oauth2/token', { method: 'POST', headers: { authorization: 'Basic ' + btoa(`${app.id}:${app.secret}`), 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: await pkceVerifier(env, state), client_id: app.id }) });
      const me = await getJson('https://api.x.com/2/users/me', { headers: { authorization: `Bearer ${t.access_token}` } });
      acc.x = { name: '@' + me.data.username, oauth2: true, expires: Math.floor(Date.now() / 1000) + (t.expires_in || 7200), keys: { X_OAUTH2_TOKEN: t.access_token, X_OAUTH2_REFRESH: t.refresh_token || '' } };
      await saveAccounts(env, acc, user);
      await logConnect(env, user, 'X', acc.x.name);
      return back(req, 'shareConnected=x');
    }
    const short = await getJson('https://graph.threads.net/oauth/access_token', { method: 'POST', body: new URLSearchParams({ client_id: app.id, client_secret: app.secret, grant_type: 'authorization_code', redirect_uri: redirect, code }) });
    const long = await getJson(`https://graph.threads.net/access_token?${new URLSearchParams({ grant_type: 'th_exchange_token', client_secret: app.secret, access_token: short.access_token })}`);
    const me = await getJson(`https://graph.threads.net/v1.0/me?fields=username&access_token=${encodeURIComponent(long.access_token)}`);
    acc.threads = { name: '@' + me.username, expires: Math.floor(Date.now() / 1000) + (long.expires_in || 5184000), keys: { THREADS_USER_ID: String(short.user_id || me.id), THREADS_TOKEN: long.access_token } };
    await saveAccounts(env, acc, user);
    await logConnect(env, user, 'Threads', acc.threads.name);
    return back(req, 'shareConnected=threads');
  } catch (e) { return back(req, 'shareError=' + encodeURIComponent(`${LABEL} sign-in didn't finish: ${e.message}`)); }
}
// X sign-in (OAuth 2.0 with PKCE): the verifier is derived from the signed state, so nothing has to be stored mid-sign-in
async function pkceVerifier(env, state) {
  return b64(await crypto.subtle.sign('HMAC', await derive(env, 'x-pkce', 'hmac'), te.encode(String(state)))).replace(/[+/=]/g, c => ({ '+': '-', '/': '_', '=': '' }[c]));
}
async function pkce(env, state) {
  return b64(await crypto.subtle.digest('SHA-256', te.encode(await pkceVerifier(env, state)))).replace(/[+/=]/g, c => ({ '+': '-', '/': '_', '=': '' }[c]));
}
// X sign-ins last two hours; the site renews them with the refresh token (which X replaces each time)
async function refreshX(env, acc) {
  const app = acc.meta && acc.meta.x; if (!app || !acc.x.keys.X_OAUTH2_REFRESH) return;
  const t = await getJson('https://api.x.com/2/oauth2/token', { method: 'POST', headers: { authorization: 'Basic ' + btoa(`${app.id}:${app.secret}`), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: acc.x.keys.X_OAUTH2_REFRESH, client_id: app.id }) });
  acc.x = { ...acc.x, expires: Math.floor(Date.now() / 1000) + (t.expires_in || 7200), keys: { X_OAUTH2_TOKEN: t.access_token, X_OAUTH2_REFRESH: t.refresh_token || acc.x.keys.X_OAUTH2_REFRESH } };
  await saveAccounts(env, acc, null);
}

// Instagram sign-ins last 60 days too
async function refreshInstagram(env, acc) {
  const b = await getJson(`https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: acc.instagram.keys.IG_TOKEN })}`);
  acc.instagram = { ...acc.instagram, expires: Math.floor(Date.now() / 1000) + (b.expires_in || 5184000), keys: { ...acc.instagram.keys, IG_TOKEN: b.access_token } };
  await saveAccounts(env, acc, null);
}

// Threads sign-ins last 60 days; refreshed automatically when one is used in its last week
async function refreshThreads(env, acc) {
  const b = await getJson(`https://graph.threads.net/refresh_access_token?${new URLSearchParams({ grant_type: 'th_refresh_token', access_token: acc.threads.keys.THREADS_TOKEN })}`);
  acc.threads = { ...acc.threads, expires: Math.floor(Date.now() / 1000) + (b.expires_in || 5184000), keys: { ...acc.threads.keys, THREADS_TOKEN: b.access_token } };
  await saveAccounts(env, acc, null);
}
async function logConnect(env, user, label, name) {
  const { log } = await import('./activity.js');
  await log(env, { kind: 'share', action: 'share.connect', summary: `Connected ${label}${name ? ` (${name})` : ''}`, target: 'share', user_id: user.id, user_name: user.name || user.email });
}
