// Builds the data behind PINES' school pages.
// Reads every program in static/tools/football/schools.json and its games in
// static/wolf-den/data/games/<id>.json, then writes one small summary per school
// to pines/data/summaries/<id>.json (records, seasons, playoff runs, rivalries).
//
// Run from the repo's top folder:  node scripts/pines-data.mjs   (build.cmd runs it for you)

import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { teamColor, themeCss, logoSvg, PALETTE } from '../src/team-theme.js';
import { SPORTS, ROUNDS as STORY_ROUNDS, defaultSeason, cleanSport, cleanSeason, cleanWeek, cleanRound, storyPath } from '../src/story-paths.js';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)); // works on Windows paths with spaces too
const SCHOOLS = join(ROOT, 'static/tools/football/schools.json');
const GAMES = join(ROOT, 'static/wolf-den/data/games');
const OUT = join(ROOT, 'pines/data/summaries');

const schools = JSON.parse(readFileSync(SCHOOLS, 'utf8'));
const byId = new Map(schools.map(s => [s.id, s]));

// Playoff rounds come spelled ~80 ways ("(ot) BD", "Reg.", "Semfinal", "(FINAL-5A-II)"...).
// Rank: 1 bi-district, 2 area, 3 regional, 4 quarterfinal, 5 semifinal, 6 state final; 0.5 = playoff game, round unknown.
const ROUNDS = { 0.5: 'Playoffs', 1: 'Bi-district', 2: 'Area', 3: 'Regional', 4: 'Quarterfinal', 5: 'Semifinal', 6: 'State final' };
// How each round reads in a sentence ("Lost in the region final"); quarterfinal = regional final in UIL terms
const RUN_NAMES = { 1: 'bi-district round', 2: 'area round', 3: 'regional semifinal', 4: 'region final', 5: 'state semifinal', 6: 'state final' };
function roundRank(raw) {
  if (!raw) return 0;
  const r = raw.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const all = raw.toLowerCase();
  if (/semi|semf|\bsf\b/.test(all)) return 5;
  if (/quarter|\bqf\b|^q$/.test(all) || r === 'q') return 4;
  if (/final/.test(all)) return 6;
  if (/reg|^r$|^r\b/.test(r) || r === 'r') return 3;
  if (/area|a rea/.test(all)) return 2;
  if (/\bbd\b|\bbi\b|bi-?dist|b-?district|\bbb\b/.test(all)) return 1;
  return 0.5;
}

const seasonOf = d => {
  if (typeof d === 'number') return d;
  const [y, m] = d.split('-').map(Number);
  return m && m <= 2 ? y - 1 : y; // January playoff games belong to the previous season
};
const result = (pf, pa) => (pf > pa ? 'w' : pf < pa ? 'l' : 't');
// District games: column 8 of a game row is 'D' for district, 'N' for non-district (from pigskinprep's * marks)
const isDistrict = row => row[7] === 'D';
const shortName = (id, name) => (id ? (byId.get(id)?.n ?? id) : name);

// Team colors softened for page accents (same idea as the ticker): returns [h, s, l] or null
function soften(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return null;
  const [r, g, b] = rgb.map(n => n / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0, sat = 0, l = (mx + mn) / 2;
  if (d) {
    sat = d / (1 - Math.abs(2 * l - 1));
    h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  if (sat < 0.12) return null;
  return [Math.round(h), Math.round(Math.min(sat, 0.56) * 100), Math.round(Math.min(0.46, Math.max(0.3, l)) * 100)];
}

// Exact school colors for page accents. hero = the main color (the secondary when the main one is nearly white),
// ink = text color that reads on it, alt = a second school color with enough contrast for the mascot name
const luma = c => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
const rgbOk = c => Array.isArray(c) && c.length >= 3;
const far = (a, b) => Math.abs(luma(a) - luma(b)) > 0.28 || Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 160;
function pageColors(s) {
  const list = [s.p, s.s, s.t].filter(rgbOk);
  if (!list.length) return null;
  const hero = luma(list[0]) > 0.85 && list[1] ? list[1] : list[0];
  const ink = luma(hero) > 0.6 ? 'dark' : 'light';
  const alt = list.find(c => c !== hero && far(c, hero)) || null;
  // altInk: text on the second color (white or near-white second colors get dark text)
  return { hero: hero.slice(0, 3), ink, alt: alt ? alt.slice(0, 3) : null, altInk: alt && luma(alt) > 0.6 ? 'dark' : 'light' };
}

// District standings need every school's district games, so collect them first
const distGames = new Map(); // `${season}|${id}` -> { w, l, t, opps:Set }
for (const s of schools) {
  let games = [];
  try { games = JSON.parse(readFileSync(join(GAMES, `${s.id}.json`), 'utf8')).g || []; } catch { continue; }
  for (const row of games) {
    if (!isDistrict(row)) continue;
    const key = `${seasonOf(row[0])}|${s.id}`;
    if (!distGames.has(key)) distGames.set(key, { w: 0, l: 0, t: 0, opps: new Set() });
    const dg = distGames.get(key); dg[result(row[3], row[4])]++; if (row[1]) dg.opps.add(row[1]);
  }
}
const pct = r => (r.w + r.t / 2) / Math.max(1, r.w + r.l + r.t);
function districtFinish(y, id) {
  const me = distGames.get(`${y}|${id}`);
  if (!me) return null;
  const field = [[id, me], ...[...me.opps].map(o => [o, distGames.get(`${y}|${o}`)]).filter(x => x[1])];
  const mine = pct(me);
  const place = 1 + field.filter(([, r]) => pct(r) > mine).length;
  const tied = field.filter(([o, r]) => o !== id && pct(r) === mine).length > 0;
  return { w: me.w, l: me.l, t: me.t, place, of: Math.max(field.length, me.opps.size + 1), tied };
}

if (existsSync(OUT)) rmSync(OUT, { recursive: true });
mkdirSync(OUT, { recursive: true });

let written = 0, totalGames = 0;
const overall = new Map(); // `${season}|${id}` -> { w, l, t } for district tables
const summaries = new Map();
for (const s of schools) {
  let games = [];
  try { games = JSON.parse(readFileSync(join(GAMES, `${s.id}.json`), 'utf8')).g || []; } catch { /* no game file */ }
  totalGames += games.length;

  const all = { w: 0, l: 0, t: 0 };
  const seasons = new Map();
  const po = { w: 0, l: 0, t: 0, apps: new Set(), titles: [], finals: [] };
  const series = new Map();
  const perSeason = new Map(); // y -> games list
  const ladders = new Map();   // y -> { rank: res }

  for (const row of games) {
    const [date, oppId, oppName, pf, pa, round] = row;
    const y = seasonOf(date), res = result(pf, pa), rank = roundRank(round);
    all[res]++;
    if (!seasons.has(y)) seasons.set(y, { w: 0, l: 0, t: 0, pf: 0, pa: 0, rank: 0, champ: false, n: 0 });
    const se = seasons.get(y);
    se[res]++; se.pf += pf; se.pa += pa; se.n++;
    if (!perSeason.has(y)) perSeason.set(y, []);
    perSeason.get(y).push({ date: /^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? date : '', opp: oppId, oppName: shortName(oppId, oppName), pf, pa, res,
      round: rank ? ROUNDS[rank] : '', dist: isDistrict(row) });
    if (rank) {
      if (!ladders.has(y)) ladders.set(y, {});
      if (rank >= 1) ladders.get(y)[Math.floor(rank)] = res;
      po[res]++; po.apps.add(y);
      if (rank > se.rank) se.rank = rank;
      if (rank === 6) { po.finals.push(y); if (res === 'w') { se.champ = true; po.titles.push(y); } }
    }
    const key = oppId || `name:${oppName}`;
    if (!series.has(key)) series.set(key, { id: oppId || '', name: oppId ? (byId.get(oppId) ? `${byId.get(oppId).n} ${byId.get(oppId).m}` : oppId) : oppName, w: 0, l: 0, t: 0, first: y, last: y, n: 0 });
    const sr = series.get(key);
    sr[res]++; sr.n++; sr.first = Math.min(sr.first, y); sr.last = Math.max(sr.last, y);
  }

  const years = [...seasons.keys()].sort((a, b) => b - a);
  const best = Math.max(0, ...years.map(y => seasons.get(y).rank));
  const latestYear = years[0];
  const latest = latestYear === undefined ? [] : games
    .filter(g => seasonOf(g[0]) === latestYear)
    .map(([date, oppId, oppName, pf, pa, round]) => ({
      date: typeof date === 'number' ? '' : date,
      opp: oppId, oppName: oppId ? (byId.get(oppId)?.n ?? oppId) : oppName,
      pf, pa, res: result(pf, pa), round: roundRank(round) ? ROUNDS[roundRank(round)] : '',
    }));

  const summary = {
    games: games.length,
    all: [all.w, all.l, all.t],
    first: years.at(-1) ?? null,
    last: latestYear ?? null,
    seasonCount: years.length,
    winPct: games.length ? Math.round(((all.w + all.t / 2) / games.length) * 1000) / 10 : null,
    seasons: years.map(y => {
      const se = seasons.get(y);
      // Playoff ladder: one step per round, 'w' won / 'l' lost / 't' tied / '' not reached
      const lad = ladders.get(y) || {};
      const ladder = [1, 2, 3, 4, 5, 6].map(k => lad[k] || '');
      const lastRank = Math.floor(se.rank);
      const lastRes = lad[lastRank] || '';
      let run = '';
      if (se.champ) run = 'State champions';
      else if (lastRank === 6) run = 'State runner-up';
      else if (se.rank === 0.5) run = 'Made the playoffs';
      else if (lastRank && lastRes === 'w') run = `Won the ${RUN_NAMES[lastRank]}`;
      else if (lastRank) run = `Lost in the ${RUN_NAMES[lastRank]}`;
      const regionChamp = (lad[4] === 'w') || lastRank >= 5;
      return { y, w: se.w, l: se.l, t: se.t, pf: se.pf, pa: se.pa, po: se.rank ? ROUNDS[se.rank] : '', champ: se.champ,
        ladder, run, regionChamp, live: y === latestYear && lastRes === 'w' && !se.champ,
        dist: districtFinish(y, s.id), games: perSeason.get(y) || [] };
    }),
    playoffs: {
      apps: po.apps.size, w: po.w, l: po.l, t: po.t,
      titles: [...new Set(po.titles)].sort((a, b) => a - b), finals: [...new Set(po.finals)].sort((a, b) => a - b),
      best: best ? ROUNDS[best] : '',
      bestYears: best ? years.filter(y => seasons.get(y).rank === best).sort((a, b) => a - b) : [],
    },
    rivals: [...series.values()].sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 12),
    latest: { y: latestYear ?? null, games: latest },
    colors: pageColors(s),
  };
  writeFileSync(join(OUT, `${s.id}.json`), JSON.stringify(summary));
  for (const [y, se] of seasons) overall.set(`${y}|${s.id}`, { w: se.w, l: se.l, t: se.t });
  summaries.set(s.id, summary);
  written++;
}

// ---------- The Wolf Den: San Augustine's program summary and district history ----------
// Written to static/wolf-den/data/san-augustine.json for the Wolf Den homepage and district page.
{
  const WD = 'san-augustine-wolves';
  const sum = summaries.get(WD);
  const games = JSON.parse(readFileSync(join(GAMES, `${WD}.json`), 'utf8')).g || [];
  const nameOf = id => (byId.get(id) ? `${byId.get(id).n}` : id);
  const districts = [];
  for (const se of sum.seasons) {
    const me = distGames.get(`${se.y}|${WD}`);
    if (!me) continue;
    const ids = [WD, ...me.opps];
    const table = ids.map(id => {
      const d = distGames.get(`${se.y}|${id}`) || { w: 0, l: 0, t: 0 };
      const o = overall.get(`${se.y}|${id}`) || { w: 0, l: 0, t: 0 };
      return { id, name: nameOf(id), logo: byId.get(id)?.logo || '', dw: d.w, dl: d.l, dt: d.t, w: o.w, l: o.l, t: o.t };
    }).sort((a, b) => pct({ w: b.dw, l: b.dl, t: b.dt }) - pct({ w: a.dw, l: a.dl, t: a.dt }) || b.w - a.w);
    const vs = games.filter(r => isDistrict(r) && seasonOf(r[0]) === se.y)
      .map(r => ({ date: /^\d{4}-\d{2}-\d{2}$/.test(String(r[0])) ? r[0] : '', opp: r[1], name: shortName(r[1], r[2]), pf: r[3], pa: r[4], res: result(r[3], r[4]) }));
    districts.push({ y: se.y, place: se.dist?.place ?? null, tied: !!se.dist?.tied, w: se.dist?.w ?? 0, l: se.dist?.l ?? 0, playoffs: se.run || '', table, games: vs });
  }
  const s0 = byId.get(WD);
  const current = schools.filter(x => x.cl === s0.cl && x.d === s0.d).map(x => ({ id: x.id, name: `${x.n} ${x.m}`, logo: x.logo, city: x.c }));
  const out = {
    team: WD, updated: new Date().toISOString().slice(0, 10),
    all: sum.all, winPct: sum.winPct, first: sum.first, last: sum.last, seasonCount: sum.seasonCount,
    playoffs: { apps: sum.playoffs.apps, w: sum.playoffs.w, l: sum.playoffs.l, titles: sum.playoffs.titles },
    regionTitles: sum.seasons.filter(x => x.regionChamp).map(x => x.y).sort((a, b) => a - b),
    districtTitles: districts.filter(x => x.place === 1).map(x => ({ y: x.y, shared: x.tied })),
    recent: sum.seasons.slice(0, 6).map(({ y, w, l, t, run, dist, ladder, champ }) => ({ y, w, l, t, run, ladder, champ, dist: dist ? { place: dist.place, tied: dist.tied, w: dist.w, l: dist.l } : null })),
    latest: sum.latest,
    district: { cl: s0.cl, d: s0.d, region: s0.r, current },
    districts,
  };
  const WD_OUT = join(ROOT, 'static/wolf-den/data/san-augustine.json');
  writeFileSync(WD_OUT, JSON.stringify(out));
  console.log(`Wolf Den data: ${districts.length} district seasons → static/wolf-den/data/san-augustine.json`);
}

console.log(`PINES data: ${written} school summaries from ${totalGames.toLocaleString()} games → pines/data/summaries/`);

// Team colors: each school's basic color (school pages and stories take it) and the styles for every color
const themes = Object.fromEntries(schools.map(s => [s.id, teamColor(s)]));
writeFileSync(join(ROOT, 'pines/data/themes.json'), JSON.stringify(themes));
writeFileSync(join(ROOT, 'pines/assets/team-themes.css'), '/* Made by scripts/pines-data.mjs from src/team-theme.js. Edit those, not this. */\n' + themeCss());
writeFileSync(join(ROOT, 'pines/data/palette.json'), JSON.stringify(PALETTE));
// PINES logo in every color, for anywhere outside the site header (the header colors its logo itself)
const LOGO = readFileSync(join(ROOT, 'pines/static/brand/pines-b2-light.svg'), 'utf8');
mkdirSync(join(ROOT, 'pines/static/brand/teams'), { recursive: true });
for (const [k, c] of Object.entries(PALETTE)) {
  writeFileSync(join(ROOT, `pines/static/brand/teams/pines-${k}-light.svg`), logoSvg(LOGO, c.light, '#151515'));
  writeFileSync(join(ROOT, `pines/static/brand/teams/pines-${k}-dark.svg`), logoSvg(LOGO, c.dark, '#f3efe6'));
}
console.log(`Team colors: ${schools.length} schools → pines/data/themes.json, pines/assets/team-themes.css`);

// Search index for the PINES header search: [id, name, mascot, city, county, class, district, nicknames]
const search = schools.map(s => [s.id, s.n, s.m, s.c || '', s.co || '', s.cl, s.d, (s.k || []).join(' ')]);
writeFileSync(join(ROOT, 'pines/static/search.json'), JSON.stringify(search));
console.log(`Search: ${search.length} schools → pines/static/search.json`);

// Story index: which sport / season / week / playoff list pages to build (pines/content/_content.gotmpl),
// plus the sport and round names the templates show. Reads each story's front matter.
{
  const dir = join(ROOT, 'pines/content/stories');
  const fm = (txt, k) => { const m = txt.match(new RegExp(`^${k}:\\s*(.+)$`, 'm')); return m ? m[1].trim().replace(/^["']|["']$/g, '') : ''; };
  const seen = new Map();
  for (const f of readdirSync(dir).filter(f => /\.(md|html)$/.test(f) && !f.startsWith('_'))) {
    const txt = readFileSync(join(dir, f), 'utf8'), head = txt.slice(0, txt.indexOf('\n---', 4) + 1);
    if (/^draft:\s*true/m.test(head)) continue;
    const sport = cleanSport(fm(head, 'sport')), date = fm(head, 'date');
    const season = cleanSeason(fm(head, 'season')) || defaultSeason(sport, date);
    const week = cleanWeek(fm(head, 'week')), round = cleanRound(fm(head, 'round'));
    const url = fm(head, 'url'), slug = fm(head, 'slug') || f.replace(/\.\w+$/, '');
    if (sport !== 'football' && !url) console.log(`  note: ${f} is ${sport} but has no url, so it lands under /football/. Add url: ${storyPath(slug, { sport, season })}`);
    const k = `${sport}/${season}`;
    if (!seen.has(k)) seen.set(k, { sport, season, weeks: new Set(), playoffs: false });
    const e = seen.get(k); if (week != null) e.weeks.add(week); if (round) e.playoffs = true;
  }
  const index = [...seen.values()].map(e => ({ sport: e.sport, season: e.season, weeks: [...e.weeks].sort((a, b) => a - b), playoffs: e.playoffs }));
  writeFileSync(join(ROOT, 'pines/data/storyindex.json'), JSON.stringify({ seasons: index, sports: Object.fromEntries(Object.entries(SPORTS).map(([k, v]) => [k, v.label])), rounds: STORY_ROUNDS, roundOrder: Object.keys(STORY_ROUNDS) }));
  console.log(`Story lists: ${index.length} sport season${index.length === 1 ? '' : 's'} → pines/data/storyindex.json`);
}
