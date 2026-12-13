// Custom ticker for loveridden.com, PINES and The Wolf Den.
// Builds the items for each viewer from their saved settings: news and pinned messages,
// live scores sent from the scorer, PINES headlines, final scores, history and stats.

import { liveRows, draftFromFinal } from './edits.js';
import { recentArticles } from './articles.js';
import { hiddenUrls } from './hidden.js';

export const SEGMENTS = ['news', 'live', 'headlines', 'finals', 'history', 'stats'];
export const SEGMENT_NAMES = { news: 'Love Ridden', live: 'Live', headlines: 'PINES', finals: 'Final scores', history: 'On this day', stats: 'By the numbers' };
const SITES = ['main', 'pines', 'wolfden'];

// Each site starts with the segments that fit it; viewers can change the lineup per site
const LINEUP = (on, order = SEGMENTS) => order.map(id => ({ id, on: on.includes(id) }));
export const SITE_LINEUPS = {
  main: LINEUP(['news', 'live', 'headlines'], ['news', 'live', 'headlines', 'finals', 'history', 'stats']),
  pines: LINEUP(['live', 'headlines', 'finals', 'stats', 'history'], ['live', 'headlines', 'finals', 'stats', 'history', 'news']),
  wolfden: LINEUP(['live', 'finals', 'history', 'stats', 'headlines'], ['live', 'finals', 'history', 'stats', 'headlines', 'news']),
};
// The Wolf Den is San Augustine's home: by default its ticker follows the Wolves
const SITE_FOCUS = { wolfden: { main: ['san-augustine-wolves'], teams: ['san-augustine-wolves'], districts: ['12-2a-1'] } };
export const MAX_MAIN = 3;

export const DEFAULT_PREFS = {
  enabled: true,
  lineups: JSON.parse(JSON.stringify(SITE_LINEUPS)),
  // main: up to 3 teams that lead the ticker and set its team color (empty = no main team)
  follow: { main: ['san-augustine-wolves'], teams: ['san-augustine-wolves'], districts: ['12-2a-1'] },
  colorTeam: '',       // team whose colors the "team" theme uses; '' = first main team
  speed: 5,            // 1 (crawl) – 10 (fast)
  size: 'regular',     // compact | regular | large
  position: 'top',     // top | bottom
  theme: 'dark',       // dark | light | pines | team
  sites: { main: true, pines: true, wolfden: true },
  logos: true,
  pauseOnHover: true,
  scoreAlerts: true,
  focus: { wolfden: true }, // The Wolf Den shows San Augustine unless the viewer turns this off
};

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const idRe = /^[a-z0-9-]{2,80}$/;

// Keep only known settings with sane values (prefs come from the browser)
export function cleanPrefs(p, base = DEFAULT_PREFS) {
  const out = JSON.parse(JSON.stringify(base));
  if (!p || typeof p !== 'object') return out;
  if (typeof p.enabled === 'boolean') out.enabled = p.enabled;
  if (p.focus && typeof p.focus.wolfden === 'boolean') out.focus.wolfden = p.focus.wolfden;
  const lineup = list => {
    const seen = new Set(), segs = [];
    for (const s of list) if (s && SEGMENTS.includes(s.id) && !seen.has(s.id)) { seen.add(s.id); segs.push({ id: s.id, on: !!s.on }); }
    for (const id of SEGMENTS) if (!seen.has(id)) segs.push({ id, on: false });
    return segs;
  };
  if (p.lineups && typeof p.lineups === 'object') for (const site of SITES) if (Array.isArray(p.lineups[site])) out.lineups[site] = lineup(p.lineups[site]);
  if (Array.isArray(p.segments)) for (const site of SITES) out.lineups[site] = lineup(p.segments); // older one-lineup settings
  if (p.follow && typeof p.follow === 'object') {
    if (Array.isArray(p.follow.teams)) out.follow.teams = [...new Set(p.follow.teams.filter(t => typeof t === 'string' && idRe.test(t)))].slice(0, 30);
    if (Array.isArray(p.follow.main)) out.follow.main = [...new Set(p.follow.main.filter(t => typeof t === 'string' && idRe.test(t)))].slice(0, MAX_MAIN);
    else if (Array.isArray(p.follow.teams)) out.follow.main = out.follow.teams.slice(0, 1); // settings saved before main teams existed
    out.follow.teams = [...new Set([...out.follow.main, ...out.follow.teams])].slice(0, 30);
    if (Array.isArray(p.follow.districts)) out.follow.districts = [...new Set(p.follow.districts.filter(t => typeof t === 'string' && /^\d{1,2}-[1-6]a(-[12])?$/.test(t)))].slice(0, 10);
  }
  if (Number.isFinite(+p.speed)) out.speed = clamp(Math.round(+p.speed), 1, 10);
  if (['compact', 'regular', 'large'].includes(p.size)) out.size = p.size;
  if (['top', 'bottom'].includes(p.position)) out.position = p.position;
  if (['dark', 'light', 'pines', 'team'].includes(p.theme)) out.theme = p.theme;
  if (p.colorTeam === '' || (typeof p.colorTeam === 'string' && idRe.test(p.colorTeam))) out.colorTeam = p.colorTeam;
  if (p.sites && typeof p.sites === 'object') for (const s of SITES) if (typeof p.sites[s] === 'boolean') out.sites[s] = p.sites[s];
  for (const k of ['logos', 'pauseOnHover', 'scoreAlerts']) if (typeof p[k] === 'boolean') out[k] = p[k];
  return out;
}

// ---------- data from the static site (cached per worker instance) ----------
const cache = new Map();
async function asset(env, path, ttl = 300000) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  let v = null;
  try {
    const r = await env.ASSETS.fetch(new Request('https://assets.invalid' + path));
    if (r.ok) v = await r.json();
  } catch { /* missing file */ }
  if (cache.size > 400) cache.clear();
  cache.set(path, { v, at: Date.now() });
  return v;
}
async function schools(env) {
  const list = (await asset(env, '/tools/football/schools.json', 3600000)) || [];
  if (!list.byId) Object.defineProperty(list, 'byId', { value: new Map(list.map(s => [s.id, s])) });
  return list;
}
const games = async (env, id) => liveRows(env, id, ((await asset(env, `/wolf-den/data/games/${id}.json`, 3600000)) || {}).g || []);
// PINES stories: the built feed plus anything published from the editor since the last build
const stories = async env => {
  const built = ((await asset(env, '/pines/feeds/stories.json', 60000)) || {}).stories || [];
  const fresh = await recentArticles(env, { unsyncedOnly: true }).catch(() => []);
  const seen = new Set(built.map(s => s.url));
  const hidden = new Set(await hiddenUrls(env).catch(() => []));
  return [...fresh.filter(s => !seen.has(s.url)).map(s => ({ title: s.title, url: s.url, date: s.date, label: s.label, teams: s.teams })), ...built].filter(s => !hidden.has(s.url));
};

export async function teamList(env) {
  return (await schools(env)).map(s => [s.id, s.n, s.m, s.cl, s.d, s.p || null, s.s || null]);
}

const districtOf = s => `${s.d}-${String(s.cl).toLowerCase()}`;
const districtName = s => {
  const [c, div] = String(s.cl).split('-');
  return `District ${s.d}-${c}${div ? (div === '1' ? '-I' : '-II') : ''}`;
};
const seasonOf = d => { if (typeof d === 'number') return d; const [y, m] = d.split('-').map(Number); return m && m <= 2 ? y - 1 : y; };
const short = (all, id, fallback) => (all.byId.get(id)?.n) || fallback || id;
const roundName = r => {
  const x = String(r || '').toLowerCase();
  if (!x) return '';
  if (/semi|semf|\bsf\b/.test(x)) return 'Semifinal';
  if (/quarter|\bqf\b/.test(x)) return 'Quarterfinal';
  if (/final/.test(x)) return 'State final';
  if (/reg/.test(x)) return 'Regional';
  if (/area/.test(x)) return 'Area';
  return 'Bi-district';
};
const pinesUrl = path => `https://pines.loveridden.com${path}`;

// Central-time month/day for "on this day"
function todayMD() {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: '2-digit', day: '2-digit', year: 'numeric' }).formatToParts(new Date());
  const get = t => +p.find(x => x.type === t).value;
  return { y: get('year'), m: get('month'), d: get('day') };
}

// ---------- segment builders ----------
async function followedTeams(env, prefs) {
  const all = await schools(env);
  const ids = new Set(prefs.follow.teams.filter(id => all.byId.has(id)));
  for (const d of prefs.follow.districts) for (const s of all) if (districtOf(s) === d) ids.add(s.id);
  return { all, ids: [...ids].slice(0, 40) };
}

async function enteredFinals(env, all, ids) {
  if (!ids.length) return [];
  const q = ids.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT * FROM schedule_games WHERE status = 'final' AND (home_id IN (${q}) OR away_id IN (${q})) ORDER BY kickoff DESC LIMIT 30`).bind(...ids, ...ids).all();
  return (results || []).map(r => ({ seg: 'finals', date: new Date(r.kickoff * 1000).toISOString().slice(0, 10), tag: r.round || '',
    a: { id: r.home_id, name: r.home_id ? short(all, r.home_id) : r.home_name, score: r.home_score },
    b: { id: r.away_id, name: r.away_id ? short(all, r.away_id) : r.away_name, score: r.away_score },
    link: r.home_id ? pinesUrl(`/schools/${r.home_id}/`) : '' }));
}

async function finals(env, all, ids) {
  const out = [], seen = new Set();
  for (const f of await enteredFinals(env, all, ids)) {
    const key = [f.a.id || f.a.name, f.b.id || f.b.name].sort().join('|') + f.date;
    if (!seen.has(key)) { seen.add(key); out.push(f); }
  }
  for (const id of ids.slice(0, 24)) {
    const g = (await games(env, id)).at(-1);
    if (!g) continue;
    const [date, opp, oppName, pf, pa, round] = g;
    const key = [id, opp || oppName].sort().join('|') + date;
    if (out.some(f => f.date === String(date) && [f.a.id, f.b.id].includes(id))) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ seg: 'finals', date: typeof date === 'string' ? date : String(date), tag: roundName(round),
      a: { id, name: short(all, id), score: pf }, b: { id: opp, name: short(all, opp, oppName), score: pa },
      link: pinesUrl(`/schools/${id}/`) });
  }
  return out.sort((x, y) => (y.date > x.date ? 1 : -1)).slice(0, 14);
}

async function history(env, all, ids) {
  const { y, m, d } = todayMD(), out = [];
  for (const id of ids.slice(0, 12)) {
    const g = await games(env, id), name = short(all, id);
    // On this day: same month/day; if none, within three days
    const md = x => typeof x[0] === 'string' ? x[0].slice(5) : '';
    const want = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    let hits = g.filter(x => md(x) === want);
    if (!hits.length) hits = g.filter(x => { const v = md(x); if (!v) return false; const [mm, dd] = v.split('-').map(Number); return mm === m && Math.abs(dd - d) <= 3; });
    const best = hits.filter(x => x[3] > x[4]).sort((a, b) => (roundName(b[5]) ? 1 : 0) - (roundName(a[5]) ? 1 : 0) || (b[3] - b[4]) - (a[3] - a[4]))[0] || hits[0];
    if (best) {
      const yrs = y - seasonOf(best[0]), won = best[3] > best[4];
      out.push({ seg: 'history', text: `${yrs} year${yrs === 1 ? '' : 's'} ago: ${name} ${won ? 'beat' : best[3] === best[4] ? 'tied' : 'fell to'} ${short(all, best[1], best[2])} ${best[3]}-${best[4]}${roundName(best[5]) ? ` in the ${roundName(best[5]).toLowerCase()}` : ''}`, logos: [id, best[1]].filter(Boolean), link: pinesUrl(`/schools/${id}/`) });
    }
    // Most-played rivalry
    const series = new Map();
    for (const x of g) { const k = x[1] || x[2]; const s = series.get(k) || { w: 0, l: 0, t: 0, n: 0, id: x[1], name: x[2] }; s[x[3] > x[4] ? 'w' : x[3] < x[4] ? 'l' : 't']++; s.n++; series.set(k, s); }
    const top = [...series.values()].sort((a, b) => b.n - a.n)[0];
    if (top && top.n >= 5) {
      const lead = top.w > top.l ? `leads` : top.w < top.l ? `trails` : `is even with`;
      out.push({ seg: 'history', text: `Rivalry: ${name} ${lead} ${short(all, top.id, top.name)} ${top.w}-${top.l}${top.t ? `-${top.t}` : ''} all-time`, logos: [id, top.id].filter(Boolean), link: pinesUrl(`/schools/${id}/`) });
    }
  }
  return out.slice(0, 12);
}

async function stats(env, all, ids, prefs) {
  const out = [];
  const rec = g => g.reduce((r, x) => (r[x[3] > x[4] ? 0 : x[3] < x[4] ? 1 : 2]++, r), [0, 0, 0]);
  const fmt = r => r[2] ? `${r[0]}-${r[1]}-${r[2]}` : `${r[0]}-${r[1]}`;
  for (const id of ids.slice(0, 10)) {
    const g = await games(env, id);
    if (!g.length) continue;
    const name = short(all, id);
    // Current streak
    let k = 0; const last = g.at(-1), dir = Math.sign(last[3] - last[4]);
    for (let i = g.length - 1; i >= 0 && Math.sign(g[i][3] - g[i][4]) === dir && dir !== 0; i--) k++;
    if (k >= 3) out.push({ seg: 'stats', text: `${name} ${dir > 0 ? 'has won' : 'has lost'} ${k} straight`, logos: [id] });
    const titles = new Set(g.filter(x => roundName(x[5]) === 'State final' && x[3] > x[4]).map(x => seasonOf(x[0])));
    const apps = new Set(g.filter(x => roundName(x[5])).map(x => seasonOf(x[0])));
    out.push({ seg: 'stats', text: `${name}: ${fmt(rec(g))} all-time, ${apps.size} playoff trip${apps.size === 1 ? '' : 's'}${titles.size ? `, ${titles.size} state title${titles.size === 1 ? '' : 's'}` : ''}`, logos: [id], link: pinesUrl(`/schools/${id}/`) });
    const wins = rec(g)[0], next = Math.ceil((wins + 1) / 50) * 50;
    if (next - wins <= 5) out.push({ seg: 'stats', text: `${name} is ${next - wins} win${next - wins === 1 ? '' : 's'} from ${next} all-time`, logos: [id] });
  }
  // District standings for the latest season of each followed district
  for (const dk of prefs.follow.districts.slice(0, 3)) {
    const members = all.filter(s => districtOf(s) === dk);
    if (!members.length) continue;
    let season = 0;
    const rows = [];
    for (const s of members) { const g = await games(env, s.id); const yr = g.length ? seasonOf(g.at(-1)[0]) : 0; season = Math.max(season, yr); rows.push({ s, g }); }
    const table = rows.map(({ s, g }) => ({ s, r: rec(g.filter(x => seasonOf(x[0]) === season)) })).filter(x => x.r[0] + x.r[1] + x.r[2]).sort((a, b) => b.r[0] - a.r[0] || a.r[1] - b.r[1]);
    if (table.length) out.push({ seg: 'stats', text: `${districtName(members[0])} ${season}: ${table.map(x => `${x.s.n} ${fmt(x.r)}`).join(' · ')}`, link: pinesUrl(`/districts/${dk}/`) });
  }
  return out.slice(0, 16);
}

async function liveGames(env) {
  const now = Math.floor(Date.now() / 1000);
  const { results } = await env.DB.prepare(
    `SELECT * FROM live_games WHERE (status = 'live' AND updated_at > ?) OR (status = 'final' AND updated_at > ?) ORDER BY status = 'live' DESC, updated_at DESC LIMIT 20`
  ).bind(now - 4 * 3600, now - 36 * 3600).all();
  return (results || []).map(r => ({ seg: 'live', live: r.status === 'live', id: r.id, period: r.period, clock: r.clock,
    a: { id: r.a_id, name: r.a_name, score: r.a_score }, b: { id: r.b_id, name: r.b_name, score: r.b_score },
    link: r.a_id ? pinesUrl(`/schools/${r.a_id}/`) : '' }));
}

async function pins(env, site) {
  const now = Math.floor(Date.now() / 1000);
  const { results } = await env.DB.prepare(
    `SELECT * FROM ticker_pins WHERE (starts_at IS NULL OR starts_at <= ?) AND (ends_at IS NULL OR ends_at > ?) ORDER BY id DESC LIMIT 10`
  ).bind(now, now).all();
  return (results || []).filter(p => p.sites.split(',').includes(site)).map(p => ({ seg: 'news', pinned: true, text: p.text, link: p.link }));
}

export async function buildTicker(env, prefs, site, newsItems) {
  const want = (prefs.lineups[site] || SITE_LINEUPS[site]).filter(s => s.on).map(s => s.id);
  const focused = !!SITE_FOCUS[site] && (prefs.focus || {})[site] !== false;
  const mine = prefs.follow;
  if (focused) prefs = { ...prefs, follow: SITE_FOCUS[site] };
  const { all, ids } = await followedTeams(env, prefs);
  const parts = {};
  const tasks = {
    news: async () => [...await pins(env, site), ...(newsItems || []).map(n => ({ seg: 'news', text: `${n.label}: ${n.text}`, link: n.link || '' }))],
    live: () => liveGames(env),
    headlines: async () => {
      const list = await stories(env);
      const mine = list.filter(s => (s.teams || []).some(t => ids.includes(t)));
      return (mine.length || focused ? mine : list).slice(0, 8).map(s => ({ seg: 'headlines', text: s.title, tag: s.label || '', link: s.url, logos: (s.teams || []).slice(0, 2) }));
    },
    finals: () => finals(env, all, ids),
    history: () => history(env, all, ids),
    stats: () => stats(env, all, ids, prefs),
  };
  await Promise.all(want.map(async id => { try { parts[id] = await tasks[id](); } catch (e) { console.error('ticker', id, e); parts[id] = []; } }));
  const segments = want.map(id => ({ id, name: SEGMENT_NAMES[id], items: parts[id] || [] })).filter(s => s.items.length);
  // Pinned messages show on the sites an admin picked, even when the viewer's lineup has news off
  if (!want.includes('news')) {
    const pinned = await pins(env, site).catch(() => []);
    if (pinned.length) segments.unshift({ id: 'news', name: SEGMENT_NAMES.news, items: pinned });
  }
  // Team color: the viewer's pick, else the first main team, else the first team they follow
  const main = prefs.follow.main || [];
  const pickId = [prefs.colorTeam, main[0], mine.main && mine.main[0], prefs.follow.teams[0], ids[0]].find(id => id && all.byId.has(id));
  const pick = pickId ? all.byId.get(pickId) : null;
  const teamColors = pick ? { id: pick.id, name: pick.n, p: pick.p || null, s: pick.s || null } : null;
  return { segments, main, teamColors, teamColor: teamColors ? teamColors.p : null, hasLive: (parts.live || []).some(x => x.live) };
}

// ---------- API ----------
// ctx: { user, json, fail, body, cleanText, validLink, now, getContent }
export async function tickerApi(path, m, req, env, url, ctx) {
  const { user, json, fail, body, cleanText, validLink, now } = ctx;

  const defaults = async () => {
    const row = await env.DB.prepare(`SELECT value FROM content WHERE key = 'tickerDefaults'`).first();
    try { return cleanPrefs(row ? JSON.parse(row.value) : null); } catch { return cleanPrefs(null); }
  };
  const myPrefs = async () => {
    const base = await defaults();
    if (!user) return { prefs: base, custom: false };
    const row = await env.DB.prepare(`SELECT value FROM user_prefs WHERE user_id = ? AND key = 'ticker'`).bind(user.id).first();
    try { return row ? { prefs: cleanPrefs(JSON.parse(row.value), base), custom: true } : { prefs: base, custom: false }; } catch { return { prefs: base, custom: false }; }
  };

  if (path === '/api/ticker' && m === 'GET') {
    const site = SITES.includes(url.searchParams.get('site')) ? url.searchParams.get('site') : 'main';
    const { prefs, custom } = await myPrefs();
    if (!prefs.enabled || !prefs.sites[site]) return json({ prefs, custom, site, signedIn: !!user, off: true, segments: [] });
    const content = await ctx.getContent(env);
    const t = await buildTicker(env, prefs, site, content.ticker);
    const admin = user && user.role === 'admin' ? { pendingScores: await pendingCount(env) } : null;
    return json({ prefs, custom, site, focus: SITE_FOCUS[site] && (prefs.focus || {})[site] !== false ? SITE_FOCUS[site] : null, signedIn: !!user, admin, ...t, refresh: t.hasLive ? 20 : 120 });
  }

  // The Wolf Den shows PINES' San Augustine stories as headline + excerpt + link (PINES publishes, The Wolf Den links)
  if (path === '/api/wolfden/stories' && m === 'GET') {
    const feed = await asset(env, '/pines/feeds/san-augustine.json', 120000);
    const fresh = (await recentArticles(env, { unsyncedOnly: true }).catch(() => [])).filter(a => a.teams.includes('san-augustine-wolves'));
    const built = (feed && feed.stories) || [];
    const seen = new Set(built.map(x => x.url));
    const hiddenSet = new Set(await hiddenUrls(env).catch(() => []));
    const stories = [...fresh.filter(x => !seen.has(x.url)), ...built].filter(x => !hiddenSet.has(x.url)).slice(0, 6).map(x => ({ title: x.title, url: x.url, date: x.date, label: x.label, excerpt: x.excerpt, image: x.image || '', credit: x.credit || '', game: x.game || null }));
    return json({ stories }, 200, { 'cache-control': 'public, max-age=300' });
  }

  if (path === '/api/ticker/teams' && m === 'GET') {
    return json({ teams: await teamList(env) }, 200, { 'cache-control': 'public, max-age=3600' });
  }

  if (path === '/api/ticker/prefs') {
    if (!user) return fail(401, 'Sign in to save your ticker.');
    if (m === 'PUT') {
      const b = await body(req);
      const prefs = cleanPrefs(b.prefs, await defaults());
      await env.DB.prepare(`INSERT INTO user_prefs (user_id, key, value, updated_at) VALUES (?, 'ticker', ?, ?)
        ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(user.id, JSON.stringify(prefs), now()).run();
      return json({ ok: true, prefs });
    }
    if (m === 'DELETE') {
      await env.DB.prepare(`DELETE FROM user_prefs WHERE user_id = ? AND key = 'ticker'`).bind(user.id).run();
      return json({ ok: true, prefs: await defaults() });
    }
  }

  // Live scores
  if (path === '/api/live' && m === 'GET') return json({ games: await liveGames(env) }, 200, { 'cache-control': 'no-store' });
  if (path === '/api/live' && m === 'POST') {
    if (!user) return fail(401, 'Sign in on loveridden.com to broadcast.');
    if (user.role !== 'admin' && !user.can_broadcast) return fail(403, 'This account can\'t broadcast yet. Ask an admin to turn it on.');
    const b = await body(req);
    const id = cleanText(b.id, 80);
    if (!/^[A-Za-z0-9_-]{4,80}$/.test(id)) return fail(400, 'Missing game id.');
    const side = s => ({ id: idRe.test(s?.id || '') ? s.id : '', name: cleanText(s?.name, 60) || 'Team', score: clamp(parseInt(s?.score, 10) || 0, 0, 255) });
    const a = side(b.a), bb = side(b.b);
    const status = b.status === 'final' ? 'final' : 'live';
    const existing = await env.DB.prepare('SELECT created_by FROM live_games WHERE id = ?').bind(id).first();
    if (existing && existing.created_by !== user.id && user.role !== 'admin') return fail(403, 'Someone else is broadcasting this game.');
    await env.DB.prepare(`INSERT INTO live_games (id, a_id, a_name, a_score, b_id, b_name, b_score, period, clock, status, updated_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET a_id=excluded.a_id, a_name=excluded.a_name, a_score=excluded.a_score, b_id=excluded.b_id, b_name=excluded.b_name,
        b_score=excluded.b_score, period=excluded.period, clock=excluded.clock, status=excluded.status, updated_at=excluded.updated_at`)
      .bind(id, a.id, a.name, a.score, bb.id, bb.name, bb.score, cleanText(b.period, 12), cleanText(b.clock, 8), status, now(), user.id).run();
    return json({ ok: true });
  }
  const lm = path.match(/^\/api\/live\/([A-Za-z0-9_-]{4,80})$/);
  if (lm && m === 'DELETE') {
    if (!user) return fail(401, 'Sign in first.');
    const row = await env.DB.prepare('SELECT created_by FROM live_games WHERE id = ?').bind(lm[1]).first();
    if (!row) return json({ ok: true });
    if (row.created_by !== user.id && user.role !== 'admin') return fail(403, 'Only the scorer or an admin can remove this game.');
    await env.DB.prepare('DELETE FROM live_games WHERE id = ?').bind(lm[1]).run();
    return json({ ok: true });
  }

  // Admin: schedules and final scores
  if (path.startsWith('/api/admin/schedule')) {
    if (!user) return fail(401, 'Sign in first.');
    if (user.role !== 'admin') return fail(403, 'Admins only.');
    return scheduleApi(path, m, req, env, ctx);
  }

  // Admin: pinned messages and the default lineup
  if (path.startsWith('/api/admin/ticker')) {
    if (!user) return fail(401, 'Sign in first.');
    if (user.role !== 'admin') return fail(403, 'Admins only.');
    if (path === '/api/admin/ticker/pins' && m === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM ticker_pins ORDER BY id DESC').all();
      return json({ pins: results || [] });
    }
    if (path === '/api/admin/ticker/pins' && m === 'POST') {
      const b = await body(req);
      const text = cleanText(b.text, 160);
      if (!text) return fail(400, 'Write the message first.');
      const sites = (Array.isArray(b.sites) ? b.sites : SITES).filter(s => SITES.includes(s));
      const ts = v => { const n = Date.parse(v); return Number.isFinite(n) ? Math.floor(n / 1000) : null; };
      await env.DB.prepare('INSERT INTO ticker_pins (text, link, sites, starts_at, ends_at, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(text, validLink(b.link), (sites.length ? sites : SITES).join(','), ts(b.starts), ts(b.ends), now(), user.id).run();
      return json({ ok: true }, 201);
    }
    const pm = path.match(/^\/api\/admin\/ticker\/pins\/(\d+)$/);
    if (pm && m === 'DELETE') {
      await env.DB.prepare('DELETE FROM ticker_pins WHERE id = ?').bind(+pm[1]).run();
      return json({ ok: true });
    }
    if (path === '/api/admin/ticker/defaults' && m === 'GET') return json({ prefs: await defaults(), segments: SEGMENTS, names: SEGMENT_NAMES, focus: SITE_FOCUS });
    if (path === '/api/admin/ticker/defaults' && m === 'PUT') {
      const b = await body(req);
      const prefs = cleanPrefs(b.prefs);
      await env.DB.prepare(`INSERT INTO content (key, value, updated_at, updated_by) VALUES ('tickerDefaults', ?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(JSON.stringify(prefs), now(), user.id).run();
      return json({ ok: true, prefs });
    }
  }
  return null;
}

// ---------- schedules and scores ----------
export async function pendingCount(env) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM schedule_games WHERE status = 'scheduled' AND kickoff <= ?`).bind(Math.floor(Date.now() / 1000)).first();
  return r ? r.n : 0;
}

// Match a typed team ("San Augustine", "SA Wolves", "garrison-bulldogs") to a school id
function findTeam(all, text) {
  const t = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t) return null;
  if (all.byId.has(t)) return all.byId.get(t);
  const exact = all.filter(s => s.n.toLowerCase() === t || `${s.n} ${s.m}`.toLowerCase() === t || (s.k || []).includes(t));
  if (exact.length === 1) return exact[0];
  const loose = all.filter(s => `${s.n} ${s.m}`.toLowerCase().includes(t));
  return loose.length === 1 ? loose[0] : null;
}

// "2027-08-27 7:00 PM" or "2027-08-27 19:00" in Central time → unix seconds
function kickoffFrom(date, time) {
  const d = String(date || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/) || String(date || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!d) return null;
  const [y, mo, da] = d[0].includes('/') ? [+d[3], +d[1], +d[2]] : [+d[1], +d[2], +d[3]];
  let h = 19, mi = 0;
  const tm = String(time || '').trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (tm) { h = +tm[1]; mi = +(tm[2] || 0); if (tm[3] === 'pm' && h < 12) h += 12; if (tm[3] === 'am' && h === 12) h = 0; }
  // Central time: CDT (UTC-5) Mar–Oct, CST (UTC-6) otherwise; close enough for game nights
  const offset = mo >= 3 && mo <= 10 ? 5 : 6;
  const ms = Date.UTC(y, mo - 1, da, h + offset, mi);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

async function scheduleApi(path, m, req, env, ctx) {
  const { user, json, fail, body, cleanText, now } = ctx;
  const all = await schools(env);
  const row = r => ({ ...r, kickoffIso: new Date(r.kickoff * 1000).toISOString(), needsScore: r.status === 'scheduled' && r.kickoff <= now(),
    homeLogo: r.home_id ? all.byId.get(r.home_id)?.logo || '' : '', awayLogo: r.away_id ? all.byId.get(r.away_id)?.logo || '' : '' });

  if (path === '/api/admin/schedule' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM schedule_games ORDER BY kickoff DESC LIMIT 500').all();
    const games = (results || []).map(row);
    return json({ games, pending: games.filter(g => g.needsScore).length });
  }

  // Add games. Body: { games: [{date, time, home, away, week, round, district, note}] } or { text: "one game per line" }
  if (path === '/api/admin/schedule' && m === 'POST') {
    const b = await body(req);
    let list = Array.isArray(b.games) ? b.games : [];
    if (typeof b.text === 'string') {
      // One game per line: date, time, home, away[, week[, round or note]]  (commas or tabs)
      list = b.text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => {
        const c = l.split(/\t|\s*,\s*/);
        return { date: c[0], time: c[1], home: c[2], away: c[3], week: c[4], round: c[5] || '', district: /district/i.test(l) };
      });
    }
    if (!list.length) return fail(400, 'Add at least one game.');
    if (list.length > 200) return fail(400, 'Add up to 200 games at a time.');
    const problems = [], ok = [];
    list.forEach((g, i) => {
      const k = kickoffFrom(g.date, g.time);
      const h = findTeam(all, g.home), a = findTeam(all, g.away);
      const hn = cleanText(g.home, 60), an = cleanText(g.away, 60);
      if (!k) problems.push(`Line ${i + 1}: couldn't read the date "${g.date || ''}". Use 2027-08-27 or 8/27/2027.`);
      else if (!hn || !an) problems.push(`Line ${i + 1}: both teams are needed.`);
      else ok.push({ k, h, a, hn, an, week: parseInt(g.week, 10) || null, round: cleanText(g.round, 30), district: g.district ? 1 : 0, note: cleanText(g.note, 120) });
    });
    if (problems.length) return fail(400, problems.slice(0, 8).join(' '));
    for (const g of ok) {
      const season = new Date(g.k * 1000).getUTCMonth() < 2 ? new Date(g.k * 1000).getUTCFullYear() - 1 : new Date(g.k * 1000).getUTCFullYear();
      await env.DB.prepare(`INSERT INTO schedule_games (season, week, kickoff, home_id, home_name, away_id, away_name, round, district, note, created_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(season, g.week, g.k, g.h?.id || '', g.h ? g.h.n : g.hn, g.a?.id || '', g.a ? g.a.n : g.an, g.round, g.district, g.note, now(), user.id).run();
    }
    const unmatched = ok.flatMap(g => [g.h ? null : g.hn, g.a ? null : g.an]).filter(Boolean);
    return json({ ok: true, added: ok.length, unmatched: [...new Set(unmatched)] }, 201);
  }

  const sm = path.match(/^\/api\/admin\/schedule\/(\d+)$/);
  if (sm && m === 'PATCH') {
    const b = await body(req);
    const g = await env.DB.prepare('SELECT * FROM schedule_games WHERE id = ?').bind(+sm[1]).first();
    if (!g) return fail(404, 'No such game.');
    if (b.status === 'canceled') {
      await env.DB.prepare(`UPDATE schedule_games SET status = 'canceled' WHERE id = ?`).bind(g.id).run();
      return json({ ok: true });
    }
    if (b.homeScore !== undefined || b.awayScore !== undefined) {
      const hs = parseInt(b.homeScore, 10), as = parseInt(b.awayScore, 10);
      if (!(hs >= 0 && hs < 256 && as >= 0 && as < 256)) return fail(400, 'Enter both scores as numbers.');
      await env.DB.prepare(`UPDATE schedule_games SET home_score = ?, away_score = ?, status = 'final', scored_at = ?, scored_by = ? WHERE id = ?`).bind(hs, as, now(), user.id, g.id).run();
      // The final also joins the History batch so it reaches the game files once submitted
      let history = null;
      try { history = await draftFromFinal(env, user, now, g, hs, as); } catch (e) { console.error('final -> history', e); }
      return json({ ok: true, history: history && !history.error ? history.summary : null });
    }
    // Reschedule / edit details
    const k = b.date ? kickoffFrom(b.date, b.time) : g.kickoff;
    if (!k) return fail(400, 'Couldn\'t read that date.');
    await env.DB.prepare(`UPDATE schedule_games SET kickoff = ?, week = ?, round = ?, note = ?, status = CASE WHEN status = 'canceled' THEN 'scheduled' ELSE status END WHERE id = ?`)
      .bind(k, b.week !== undefined ? (parseInt(b.week, 10) || null) : g.week, b.round !== undefined ? cleanText(b.round, 30) : g.round, b.note !== undefined ? cleanText(b.note, 120) : g.note, g.id).run();
    return json({ ok: true });
  }
  if (sm && m === 'DELETE') {
    await env.DB.prepare('DELETE FROM schedule_games WHERE id = ?').bind(+sm[1]).run();
    return json({ ok: true });
  }
  return fail(404, 'Not found.');
}
