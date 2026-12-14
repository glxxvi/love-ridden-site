import { tickerApi, teamList } from './ticker.js';
import { editsApi, liveRows } from './edits.js';
import { articlesApi, articlePage, mediaFile, recentArticles } from './articles.js';
import { hiddenApi, isHidden, hiddenUrls, notAvailable } from './hidden.js';
import { record, activityApi } from './activity.js';
import { shareApi } from './share.js';
import { buildsApi, buildReport, scheduledBuild } from './builds.js';

// Love Ridden site worker
// Runs in front of the static site (public/). Handles accounts, admin tools,
// page locks and editable homepage content, then hands everything else to the
// static files. Data lives in the D1 database bound as DB.

const COOKIE = 'lr_session';
const PBKDF2_ITER = 100000;          // Workers' maximum for PBKDF2
const MIN_PASSWORD = 10;
const EMAIL_LIMIT = 8;               // failed sign-ins per email per window
const IP_LIMIT = 30;                 // failed sign-ins per IP per window
const LIMIT_WINDOW = 15 * 60;        // seconds
const BUILT_IN_LOCKS = [{ path: '/admin', level: 'admin', note: 'Admin panel', builtIn: true }];

const DEFAULT_CONTENT = {
  ticker: [
    { label: 'Records', text: 'New single in the works', link: '' },
    { label: 'The Wolf Den', text: 'Archive updated with this season', link: '/wolf-den/' },
    { label: 'PINES', text: 'Deep East Texas coverage launching soon', link: 'https://pines.loveridden.com/' },
    { label: 'Studio', text: 'Booking sessions for the new year', link: '' },
    { label: 'Shop', text: 'Merch drop coming soon', link: '' },
  ],
  cards: [
    { id: 'records', name: 'Records', tag: 'the label', desc: 'The flagship label. Artist development, honest storytelling and high-fidelity production out of East Texas.', link: '', go: 'Enter Records' },
    { id: 'wolf-den', name: 'The Wolf Den', tag: 'the archive', desc: 'The athletic history of San Augustine County: game annals, rosters, records and the people behind them.', link: '/wolf-den/', go: 'Enter The Wolf Den' },
    { id: 'pines', name: 'PINES', tag: 'new!', desc: 'High school sports coverage for Deep East Texas. Stories, scores and features, published here first.', link: 'https://pines.loveridden.com/', go: 'Enter PINES' },
    { id: 'hotseat', name: 'Hotseat', tag: 'locals only', desc: 'Independent work by locals: articles, short films, podcasts and experiments, on rotation.', link: '', go: 'Enter Hotseat' },
  ],
};

// ---------- small helpers ----------
const now = () => Math.floor(Date.now() / 1000);
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, key, 256);
  return hex(bits);
}

function tempPassword() {
  // 14 characters, no look-alikes
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  return [...bytes].map(b => chars[b % chars.length]).join('');
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const fail = (status, error) => json({ error }, status);

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

const cleanEmail = e => String(e || '').trim().toLowerCase();
const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
const cleanText = (s, max) => String(s ?? '').trim().slice(0, max);

function normalizePath(p) {
  let s = String(p || '').trim();
  try { s = decodeURIComponent(s); } catch { /* keep raw */ }
  s = ('/' + s).replace(/\/{2,}/g, '/').toLowerCase();
  s = s.replace(/\/index\.html?$/, '').replace(/\.html?$/, '');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s || '/';
}

const publicUser = u => u && ({ id: u.id, email: u.email, name: u.name, role: u.role, mustChange: !!u.must_change, disabled: !!u.disabled, canBroadcast: !!u.can_broadcast, createdAt: u.created_at, lastLogin: u.last_login });

// ---------- cookies & sessions ----------
function readCookie(req, name) {
  const h = req.headers.get('cookie') || '';
  for (const part of h.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

function cookieDomain(env, url) {
  const d = (env.COOKIE_DOMAIN || '').replace(/^\./, '');
  return d && (url.hostname === d || url.hostname.endsWith('.' + d)) ? `; Domain=${d}` : '';
}

// Readable hint cookie so pages know to load admin mode (/admin/mode.js). It grants nothing: every admin action checks the session.
function adminHint(env, url, on) {
  return `lr_admin=${on ? 1 : ''}; Path=/; SameSite=Lax; Max-Age=${on ? 2592000 : 0}${url.protocol === 'https:' ? '; Secure' : ''}${cookieDomain(env, url)}`;
}
const withHint = (res, env, url, on) => { res.headers.append('set-cookie', adminHint(env, url, on)); return res; };

function sessionCookie(env, url, token, maxAge) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}${cookieDomain(env, url)}`;
}

const sessionDays = env => Math.max(1, Number(env.SESSION_DAYS) || 30);

async function createSession(env, url, userId) {
  const token = randomHex(32);
  const t = now(), ttl = sessionDays(env) * 86400;
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, t, t + ttl).run();
  return sessionCookie(env, url, token, ttl);
}

async function currentUser(req, env, url) {
  const token = readCookie(req, COOKIE);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return { user: null };
  const th = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
  ).bind(th).first();
  if (!row || row.expires_at < now() || row.disabled) return { user: null, clear: true };
  // keep active sessions alive: extend when less than a week remains
  let setCookie = null;
  const ttl = sessionDays(env) * 86400;
  if (row.expires_at - now() < 7 * 86400) {
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now() + ttl, th).run();
    setCookie = sessionCookie(env, url, token, ttl);
  }
  return { user: row, tokenHash: th, setCookie };
}

// ---------- locks ----------
let lockCache = { rows: null, at: 0 };
async function getLocks(env) {
  if (lockCache.rows && Date.now() - lockCache.at < 15000) return lockCache.rows;
  const { results } = await env.DB.prepare('SELECT path, level, note, created_at FROM locks').all();
  lockCache = { rows: results || [], at: Date.now() };
  return lockCache.rows;
}
const dropLockCache = () => { lockCache = { rows: null, at: 0 }; };

function lockFor(path, locks) {
  const p = normalizePath(path);
  let best = null;
  for (const l of [...BUILT_IN_LOCKS, ...locks]) {
    const lp = l.path;
    const hit = lp === '/' || p === lp || p.startsWith(lp + '/');
    if (!hit) continue;
    // strictest level wins; among equals the longest path
    const rank = x => (x.level === 'admin' ? 2 : 1);
    if (!best || rank(l) > rank(best) || (rank(l) === rank(best) && lp.length > best.path.length)) best = l;
  }
  return best;
}

const allowed = (user, level) => !!user && !user.disabled && (level === 'member' || user.role === 'admin');

// ---------- request guards ----------
function checkOrigin(req, env, url) {
  const origin = req.headers.get('origin');
  if (!origin) throw new HttpError(403, 'Missing origin.');
  let o;
  try { o = new URL(origin); } catch { throw new HttpError(403, 'Bad origin.'); }
  const d = (env.COOKIE_DOMAIN || '').replace(/^\./, '');
  const ok = o.host === url.host || (d && (o.hostname === d || o.hostname.endsWith('.' + d)));
  if (!ok) throw new HttpError(403, 'Cross-site request refused.');
}

async function body(req, max = 100000) {
  if (!(req.headers.get('content-type') || '').includes('application/json')) throw new HttpError(415, 'Send JSON.');
  const text = await req.text();
  if (text.length > max) throw new HttpError(413, 'Request too large.');
  try { return JSON.parse(text || '{}'); } catch { throw new HttpError(400, 'Invalid JSON.'); }
}

// ---------- sign-in rate limit ----------
async function limited(env, key, max) {
  const r = await env.DB.prepare('SELECT count, reset_at FROM login_attempts WHERE key = ?').bind(key).first();
  return r && r.reset_at > now() && r.count >= max;
}
async function bump(env, key) {
  const t = now();
  await env.DB.prepare(
    `INSERT INTO login_attempts (key, count, reset_at) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
                                     reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END`
  ).bind(key, t + LIMIT_WINDOW, t, t, t + LIMIT_WINDOW).run();
}

// ---------- content ----------
async function getContent(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM content').all();
  const out = JSON.parse(JSON.stringify(DEFAULT_CONTENT));
  for (const r of results || []) {
    try { if (r.key in out) out[r.key] = JSON.parse(r.value); } catch { /* keep default */ }
  }
  return out;
}

function validLink(s) {
  let v = cleanText(s, 300);
  if (!v) return '';
  if (v.startsWith('/') && !v.startsWith('//')) return v;
  // "pines.loveridden.com" or "www.example.com/page" → add https:// for them
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v)) v = 'https://' + v;
  try { const u = new URL(v); if (u.protocol === 'https:' || u.protocol === 'http:') return u.href; } catch { /* fallthrough */ }
  throw new HttpError(400, `Use a page on this site like /wolf-den/, or a web address like pines.loveridden.com (got "${v}").`);
}

function validateContent(key, value) {
  if (key === 'ticker') {
    if (!Array.isArray(value) || value.length > 20) throw new HttpError(400, 'The ticker takes up to 20 items.');
    return value.map(i => {
      const label = cleanText(i?.label, 40), text = cleanText(i?.text, 140);
      if (!label || !text) throw new HttpError(400, 'Every ticker item needs a label and text.');
      return { label, text, link: validLink(i?.link) };
    });
  }
  if (key === 'cards') {
    const ids = DEFAULT_CONTENT.cards.map(c => c.id);
    if (!Array.isArray(value)) throw new HttpError(400, 'Cards must be a list.');
    return ids.map(id => {
      const c = value.find(x => x?.id === id) || DEFAULT_CONTENT.cards.find(x => x.id === id);
      const name = cleanText(c.name, 40);
      if (!name) throw new HttpError(400, 'Every card needs a name.');
      return { id, name, tag: cleanText(c.tag, 24), desc: cleanText(c.desc, 300), link: validLink(c.link), go: cleanText(c.go, 40) || `Enter ${name}` };
    });
  }
  throw new HttpError(404, 'Unknown content.');
}

// ---------- API ----------
async function api(req, env, url) {
  const path = url.pathname.replace(/\/+$/, '');
  const m = req.method;
  const write = m !== 'GET' && m !== 'HEAD';
  // the cloud build's report carries BUILD_KEY instead of a browser origin
  if (write && path !== '/api/build/report') checkOrigin(req, env, url);

  const { user, tokenHash, setCookie, clear } = await currentUser(req, env, url);
  const withCookie = res => {
    if (setCookie) res.headers.append('set-cookie', setCookie);
    else if (clear) res.headers.append('set-cookie', sessionCookie(env, url, '', 0));
    return res;
  };

  // Ticker, live scores, schedules (handles its own sign-in checks)
  const tick = await tickerApi(path, m, req, env, url, { user, json, fail, body, cleanText, validLink, now, getContent });
  if (tick) return withCookie(tick);

  // --- public ---
  // Score card data for finals and stories (src/share.js)
  if (path.startsWith('/api/cards/')) return withCookie(await shareApi(path, m, req, env, { json, fail, body, now }));
  // the cloud build reporting progress (src/builds.js; checked with BUILD_KEY)
  if (path === '/api/build/report' && m === 'POST') return await buildReport(req, env, { json, fail });

  // Published editor articles (front page, The Wolf Den, anything that wants the newest stories)
  if (path === '/api/articles/recent' && m === 'GET') {
    return withCookie(json({ articles: await recentArticles(env, { unsyncedOnly: url.searchParams.has('new'), limit: 12 }), hidden: await hiddenUrls(env) }, 200, { 'cache-control': 'public, max-age=60' }));
  }

  if (path === '/api/me' && m === 'GET') {
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
    const res = withCookie(json({ user: publicUser(user), needsSetup: !count?.n, setupEnabled: !!env.SETUP_KEY }));
    const isAdmin = !!user && user.role === 'admin' && !user.disabled;
    const hinted = /(?:^|;\s*)lr_admin=1/.test(req.headers.get('cookie') || '');
    return isAdmin !== hinted ? withHint(res, env, url, isAdmin) : res;
  }

  if (path === '/api/content' && m === 'GET') {
    return json(await getContent(env), 200, { 'cache-control': 'public, max-age=60' });
  }

  if (path === '/api/setup' && m === 'POST') {
    const b = await body(req);
    if (!env.SETUP_KEY) return fail(403, 'Setup is off. Add a SETUP_KEY secret in Cloudflare first.');
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
    if (count?.n) return fail(409, 'Setup is already done. Sign in instead.');
    if (!sameHex(await sha256(String(b.key || '')), await sha256(env.SETUP_KEY))) return fail(403, 'That setup key is wrong.');
    const email = cleanEmail(b.email), name = cleanText(b.name, 80), pw = String(b.password || '');
    if (!validEmail(email)) return fail(400, 'Enter a valid email.');
    if (pw.length < MIN_PASSWORD) return fail(400, `Use at least ${MIN_PASSWORD} characters for the password.`);
    const salt = randomHex(16);
    const r = await env.DB.prepare('INSERT INTO users (email, name, role, pw_hash, pw_salt, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(email, name, 'admin', await hashPassword(pw, salt), salt, now(), now()).run();
    const cookie = await createSession(env, url, r.meta.last_row_id);
    const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(r.meta.last_row_id).first();
    return withHint(json({ user: publicUser(u) }, 201, { 'set-cookie': cookie }), env, url, true);
  }

  if (path === '/api/login' && m === 'POST') {
    const b = await body(req);
    const email = cleanEmail(b.email), pw = String(b.password || '');
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    if (await limited(env, 'e:' + email, EMAIL_LIMIT) || await limited(env, 'ip:' + ip, IP_LIMIT))
      return fail(429, 'Too many tries. Wait 15 minutes and try again.');
    const u = validEmail(email) ? await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first() : null;
    // hash even when the account doesn't exist, so timing doesn't reveal which emails are real
    const h = await hashPassword(pw, u ? u.pw_salt : '00'.repeat(16));
    if (!u || !sameHex(h, u.pw_hash) || u.disabled) {
      await bump(env, 'e:' + email); await bump(env, 'ip:' + ip);
      return fail(401, u?.disabled && sameHex(h, u.pw_hash) ? 'This account is turned off. Ask an admin.' : 'That email and password don\'t match.');
    }
    await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind('e:' + email).run();
    await env.DB.prepare('UPDATE users SET last_login = ? WHERE id = ?').bind(now(), u.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()).run();
    const cookie = await createSession(env, url, u.id);
    return withHint(json({ user: publicUser(u) }, 200, { 'set-cookie': cookie }), env, url, u.role === 'admin');
  }

  if (path === '/api/logout' && m === 'POST') {
    if (tokenHash) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return withHint(json({ ok: true }, 200, { 'set-cookie': sessionCookie(env, url, '', 0) }), env, url, false);
  }

  // --- signed in ---
  if (!user) return withCookie(fail(401, 'Sign in first.'));

  if (path === '/api/account/password' && m === 'POST') {
    const b = await body(req);
    const pw = String(b.password || '');
    if (!sameHex(await hashPassword(String(b.current || ''), user.pw_salt), user.pw_hash)) return fail(403, 'Your current password is wrong.');
    if (pw.length < MIN_PASSWORD) return fail(400, `Use at least ${MIN_PASSWORD} characters.`);
    const salt = randomHex(16);
    await env.DB.prepare('UPDATE users SET pw_hash = ?, pw_salt = ?, must_change = 0 WHERE id = ?').bind(await hashPassword(pw, salt), salt, user.id).run();
    // sign out everywhere else
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, tokenHash).run();
    return json({ ok: true });
  }

  if (path === '/api/account/profile' && m === 'POST') {
    const b = await body(req);
    await env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(cleanText(b.name, 80), user.id).run();
    return json({ ok: true });
  }

  if (path === '/api/account/signout-all' && m === 'POST') {
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(env, url, '', 0) });
  }

  // --- admin ---
  if (!path.startsWith('/api/admin/')) return fail(404, 'Not found.');
  if (user.role !== 'admin') return fail(403, 'Admins only.');

  // Admin -> Sharing: post stories and finals to social accounts (src/share.js)
  if (path.startsWith('/api/admin/share')) return await shareApi(path, m, req, env, { user, json, fail, body, now });
  if (path.startsWith('/api/admin/builds')) { const r = await buildsApi(path, m, req, env, { user, json, fail, body }); if (r) return r; }

  // Admin -> Activity (src/activity.js)
  {
    const r = await activityApi(path, m, url, env, { json, fail });
    if (r) return r;
  }

  // Admin mode: pages hidden from the live site (src/hidden.js)
  {
    const r = await hiddenApi(path, m, req, env, { user, json, fail, body, now });
    if (r) return r;
  }

  // Admin -> Editor: PINES articles (src/articles.js)
  {
    const r = await articlesApi(path, m, req, env, { user, json, fail, body: (q, max) => body(q, max || (path.startsWith('/api/admin/media') ? 3600000 : 700000)), now });
    if (r) return r;
  }

  // Admin -> History: game edits reviewed as a batch (src/edits.js)
  {
    const r = await editsApi(path, m, req, env, { user, json, fail, body, now });
    if (r) return r;
  }

  const adminCount = async () => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0`).first()).n;

  if (path === '/api/admin/users' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM users ORDER BY created_at').all();
    return json({ users: results.map(publicUser), me: user.id });
  }

  if (path === '/api/admin/users' && m === 'POST') {
    const b = await body(req);
    const email = cleanEmail(b.email), name = cleanText(b.name, 80), role = b.role === 'admin' ? 'admin' : 'member';
    if (!validEmail(email)) return fail(400, 'Enter a valid email.');
    if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) return fail(409, 'An account with that email already exists.');
    const temp = tempPassword(), salt = randomHex(16);
    await env.DB.prepare('INSERT INTO users (email, name, role, pw_hash, pw_salt, must_change, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)')
      .bind(email, name, role, await hashPassword(temp, salt), salt, now()).run();
    return json({ ok: true, tempPassword: temp }, 201);
  }

  const um = path.match(/^\/api\/admin\/users\/(\d+)$/);
  if (um) {
    const id = Number(um[1]);
    const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    if (!target) return fail(404, 'No such account.');
    const lastAdmin = target.role === 'admin' && !target.disabled && (await adminCount()) <= 1;

    if (m === 'DELETE') {
      if (id === user.id) return fail(400, 'You can\'t delete your own account here.');
      if (lastAdmin) return fail(400, 'You can\'t delete the last admin.');
      await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
      await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
    if (m === 'PATCH') {
      const b = await body(req);
      const role = b.role === undefined ? target.role : (b.role === 'admin' ? 'admin' : 'member');
      const disabled = b.disabled === undefined ? target.disabled : (b.disabled ? 1 : 0);
      if (lastAdmin && (role !== 'admin' || disabled)) return fail(400, 'Keep at least one active admin.');
      if (id === user.id && disabled) return fail(400, 'You can\'t turn off your own account.');
      const name = b.name === undefined ? target.name : cleanText(b.name, 80);
      const canBroadcast = b.canBroadcast === undefined ? target.can_broadcast : (b.canBroadcast ? 1 : 0);
      await env.DB.prepare('UPDATE users SET name = ?, role = ?, disabled = ?, can_broadcast = ? WHERE id = ?').bind(name, role, disabled, canBroadcast, id).run();
      let temp;
      if (b.resetPassword) {
        temp = tempPassword(); const salt = randomHex(16);
        await env.DB.prepare('UPDATE users SET pw_hash = ?, pw_salt = ?, must_change = 1 WHERE id = ?').bind(await hashPassword(temp, salt), salt, id).run();
      }
      // role change, turn-off and password reset all end that person's sessions (except your own current one)
      if (b.resetPassword || disabled !== target.disabled || role !== target.role)
        await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(id, tokenHash).run();
      return json({ ok: true, ...(temp ? { tempPassword: temp } : {}) });
    }
  }

  if (path === '/api/admin/locks' && m === 'GET') {
    dropLockCache();
    return json({ locks: await getLocks(env), builtIn: BUILT_IN_LOCKS });
  }
  if (path === '/api/admin/locks' && m === 'POST') {
    const b = await body(req);
    const p = normalizePath(b.path), level = b.level === 'admin' ? 'admin' : 'member';
    if (p === '/api' || p.startsWith('/api/') || p === '/account' || p.startsWith('/account/'))
      return fail(400, 'That path has to stay open so people can sign in.');
    if (p === '/') return fail(400, 'Locking / would lock the whole site, including the homepage. Lock a section instead.');
    await env.DB.prepare(`INSERT INTO locks (path, level, note, created_at) VALUES (?, ?, ?, ?)
                          ON CONFLICT(path) DO UPDATE SET level = excluded.level, note = excluded.note`)
      .bind(p, level, cleanText(b.note, 120), now()).run();
    dropLockCache();
    return json({ ok: true, path: p });
  }
  if (path === '/api/admin/locks' && m === 'DELETE') {
    const b = await body(req);
    await env.DB.prepare('DELETE FROM locks WHERE path = ?').bind(normalizePath(b.path)).run();
    dropLockCache();
    return json({ ok: true });
  }

  if (path === '/api/admin/content' && m === 'GET') return json(await getContent(env));
  const cm = path.match(/^\/api\/admin\/content\/(ticker|cards)$/);
  if (cm && m === 'PUT') {
    const b = await body(req);
    const value = validateContent(cm[1], b.value);
    await env.DB.prepare(`INSERT INTO content (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
                          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(cm[1], JSON.stringify(value), now(), user.id).run();
    return json({ ok: true, value });
  }
  if (cm && m === 'DELETE') {
    await env.DB.prepare('DELETE FROM content WHERE key = ?').bind(cm[1]).run();
    return json({ ok: true, value: DEFAULT_CONTENT[cm[1]] });
  }

  return fail(404, 'Not found.');
}

// ---------- pages ----------
function deniedPage(user) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Locked | Love Ridden</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#ede9e2;font:16px/1.55 system-ui,sans-serif;padding:24px}main{max-width:420px}h1{font:900 48px/1 Impact,sans-serif;margin:0 0 12px}a{color:#ede9e2}</style></head>
<body><main><h1>This page is locked.</h1><p>You're signed in as ${String(user.email).replace(/[&<>"']/g, '')}, but this page is for admins only.</p><p><a href="/">Back to the homepage</a> · <a href="/account/">Your account</a></p></main></body></html>`;
  return new Response(html, { status: 403, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' } });
}

// Statewide tools that moved from The Wolf Den to PINES. Old links (including map embeds in forum posts) forward
// to the same view on PINES. Files the Wolf Den still uses, like /wolf-den/map/stadiums.json, stay where they are.
const PINES = 'https://pines.loveridden.com';
export function legacyForward(url) {
  const p = url.pathname.replace(/index\.html$/, '');
  const q = url.searchParams;
  if (p === '/wolf-den/map/' || p === '/wolf-den/map') return PINES + '/map/' + url.search;
  if (p === '/wolf-den/schools/' || p === '/wolf-den/schools') {
    const team = (q.get('team') || '').toLowerCase();
    return PINES + (/^[a-z0-9-]{2,80}$/.test(team) ? `/schools/${team}/` : '/schools/');
  }
  if (p === '/wolf-den/districts/' || p === '/wolf-den/districts') {
    // The bare page is now San Augustine's district history; only old lookups with settings forward
    const team = (q.get('team') || '').toLowerCase(), cl = (q.get('cl') || '').toLowerCase(), d = q.get('d') || '';
    if (/^[a-z0-9-]{2,80}$/.test(team)) return PINES + `/schools/${team}/`;
    if (/^[1-6]a(-[12])?$/.test(cl) && /^\d{1,2}$/.test(d)) return PINES + `/districts/${d}-${cl}/`;
    if (cl || d) return PINES + '/districts/';
  }
  return null;
}

function hostRoutes(env) {
  try { return JSON.parse(env.HOST_ROUTES || '{}'); } catch { return {}; }
}

async function handle(req, env) {
  const url = new URL(req.url);

  // Subdomain routing, e.g. HOST_ROUTES = {"pines.loveridden.com": "/pines"}
  const routes = hostRoutes(env);
  const prefix = routes[url.hostname];

  // Photos uploaded in the article editor (any host)
  if (url.pathname.startsWith('/media/')) { const r = await mediaFile(env, url.pathname); if (r) return r; }
  // Stories published from the article editor, on PINES
  if (prefix === '/pines') { const r = await articlePage(req, env, url.pathname); if (r) return r; }
  if (prefix && !url.pathname.startsWith('/api/') && !url.pathname.startsWith(prefix + '/') && url.pathname !== prefix) {
    // Pages and files that live on the main site but should also work on a subdomain
    const shared = ['/account', '/admin', '/home/', '/logos/', '/api/', '/ticker/'].some(p => url.pathname.startsWith(p));
    if (!shared) url.pathname = prefix + url.pathname;
  } else if (!prefix && env.REDIRECT_TO_SUBDOMAINS === 'true') {
    for (const [host, pre] of Object.entries(routes)) {
      if (url.pathname === pre || url.pathname.startsWith(pre + '/')) {
        const to = new URL(url); to.hostname = host; to.pathname = url.pathname.slice(pre.length) || '/';
        // Browsers remember this forward for an hour, not forever, so a mistake clears itself
        return new Response(null, { status: 301, headers: { location: to.href, 'cache-control': 'public, max-age=3600' } });
      }
    }
  }

  if (!prefix) {
    const moved = legacyForward(url);
    if (moved) return new Response(null, { status: 301, headers: { location: moved, 'cache-control': 'public, max-age=3600' } });
  }

  if (url.pathname.startsWith('/api/')) {
    // record() writes each successful change to the activity log (src/activity.js)
    const schoolNames = async () => new Map((await teamList(env)).map(t => [t[0], { n: `${t[1]} ${t[2]}` }]));
    try { return await record(req, env, url, q => api(q, env, url), { user: async () => (await currentUser(req, env, url)).user, schools: schoolNames }); }
    catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.message);
      console.error(e);
      return fail(500, 'Something went wrong on our end. Try again.');
    }
  }

  // Game histories: merge in admin edits that were submitted but aren't in the files yet, so they show right away
  const gm = req.method === 'GET' && !prefix && url.pathname.match(/^\/wolf-den\/data\/games\/([a-z0-9-]{2,80})\.json$/);
  if (gm && env.DB) {
    const res = await env.ASSETS.fetch(new Request(url.href, req));
    const data = res.ok ? await res.json().catch(() => null) : null;
    const rows = (data && data.g) || [];
    const live = await liveRows(env, gm[1], rows);
    if (live !== rows) return json({ g: live }, 200, { 'cache-control': 'public, max-age=60' });
    if (res.ok) return new Response(JSON.stringify(data), { headers: res.headers });
    if (live.length) return json({ g: live }, 200, { 'cache-control': 'public, max-age=60' });
  }

  const assetReq = url.href === req.url ? req : new Request(url.href, req);

  // Pages an admin hid in admin mode: visitors get "not available", admins still see them
  if (req.method === 'GET' && env.DB && await isHidden(env, url.pathname)) {
    const { user } = await currentUser(req, env, url);
    if (!user || user.role !== 'admin' || user.disabled) return notAvailable();
    const res = await env.ASSETS.fetch(assetReq);
    const out = new Response(res.body, res); out.headers.set('cache-control', 'private, no-store'); out.headers.set('x-robots-tag', 'noindex');
    return out;
  }

  const lock = lockFor(url.pathname, await getLocks(env));
  if (!lock) {
    const res = await env.ASSETS.fetch(assetReq);
    // public photos can be read by the site's own pages on either host (the Medium tool turns them into JPEGs)
    if (/\.(webp|jpe?g|png|gif|avif)$/i.test(url.pathname) && res.ok) { const out = new Response(res.body, res); out.headers.set('access-control-allow-origin', '*'); return out; }
    return res;
  }

  const { user } = await currentUser(req, env, url);
  if (!user) {
    const to = new URL('/account/', url);
    to.searchParams.set('next', url.pathname + url.search);
    return new Response(null, { status: 302, headers: { location: to.pathname + to.search, 'cache-control': 'private, no-store' } });
  }
  if (!allowed(user, lock.level)) return deniedPage(user);

  const res = await env.ASSETS.fetch(assetReq);
  const out = new Response(res.body, res);
  out.headers.set('cache-control', 'private, no-store');
  return out;
}

export default {
  fetch: (req, env) => handle(req, env),
  // every 5 minutes (triggers.crons in wrangler.jsonc): start a site update if changes are waiting (src/builds.js)
  scheduled: (event, env, ctx) => ctx.waitUntil(scheduledBuild(env)),
};

// exported for tests
export { normalizePath, lockFor, validateContent, DEFAULT_CONTENT };
