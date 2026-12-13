// Builds the data behind PINES' school pages.
// Reads every program in static/tools/football/schools.json and its games in
// static/wolf-den/data/games/<id>.json, then writes one small summary per school
// to pines/data/summaries/<id>.json (records, seasons, playoff runs, rivalries).
//
// Run from the repo's top folder:  node scripts/pines-data.mjs   (build.cmd runs it for you)

import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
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

if (existsSync(OUT)) rmSync(OUT, { recursive: true });
mkdirSync(OUT, { recursive: true });

let written = 0, totalGames = 0;
for (const s of schools) {
  let games = [];
  try { games = JSON.parse(readFileSync(join(GAMES, `${s.id}.json`), 'utf8')).g || []; } catch { /* no game file */ }
  totalGames += games.length;

  const all = { w: 0, l: 0, t: 0 };
  const seasons = new Map();
  const po = { w: 0, l: 0, t: 0, apps: new Set(), titles: [], finals: [] };
  const series = new Map();

  for (const [date, oppId, oppName, pf, pa, round] of games) {
    const y = seasonOf(date), res = result(pf, pa), rank = roundRank(round);
    all[res]++;
    if (!seasons.has(y)) seasons.set(y, { w: 0, l: 0, t: 0, pf: 0, pa: 0, rank: 0, champ: false, n: 0 });
    const se = seasons.get(y);
    se[res]++; se.pf += pf; se.pa += pa; se.n++;
    if (rank) {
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
      return { y, w: se.w, l: se.l, t: se.t, pf: se.pf, pa: se.pa, po: se.rank ? ROUNDS[se.rank] : '', champ: se.champ };
    }),
    playoffs: {
      apps: po.apps.size, w: po.w, l: po.l, t: po.t,
      titles: [...new Set(po.titles)].sort((a, b) => a - b), finals: [...new Set(po.finals)].sort((a, b) => a - b),
      best: best ? ROUNDS[best] : '',
      bestYears: best ? years.filter(y => seasons.get(y).rank === best).sort((a, b) => a - b) : [],
    },
    rivals: [...series.values()].sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 12),
    latest: { y: latestYear ?? null, games: latest },
  };
  writeFileSync(join(OUT, `${s.id}.json`), JSON.stringify(summary));
  written++;
}

console.log(`PINES data: ${written} school summaries from ${totalGames.toLocaleString()} games → pines/data/summaries/`);
