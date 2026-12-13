// Admin edits to a school's game history, shared by the Worker (checks + live view) and scripts/sync-edits.mjs
// (which writes submitted edits into static/wolf-den/data/games/<id>.json at build time).
//
// A game row in the files is: [date, oppId, oppName, pf, pa, round, flag, district, source]
//   date      "YYYY-MM-DD" (or "YYYY" for old games with no known date)
//   oppId     school id, or "" when the opponent isn't one of our schools (then oppName holds the name)
//   pf, pa    this team's points, the opponent's points
//   round     "" for regular season, otherwise one of ROUNDS
//   flag      kept as is from the original data
//   district  "D" district game, "N" non-district ("" when unknown)
//   source    "a" = entered by an admin (scripts/district_tags.py leaves these tags alone)
//
// Every edit is applied to the team's file and, when the opponent is one of our schools, to the opponent's file
// as the mirror game, so both histories always agree.

export const ROUNDS = ['', 'Bi-district', 'Area', 'Regional', 'Quarterfinal', 'Semifinal', 'Final'];
export const ROUND_LABELS = { '': 'Regular season', 'Bi-district': 'Bi-district', Area: 'Area', Regional: 'Regional (region semifinal)', Quarterfinal: 'Quarterfinal (region final)', Semifinal: 'State semifinal', Final: 'State final' };

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const dateOk = d => {
  if (/^(19|20)\d\d$/.test(d)) return true;
  if (!/^(19|20)\d\d-\d\d-\d\d$/.test(d)) return false;
  const t = new Date(d + 'T12:00:00Z');
  return !isNaN(t) && t.toISOString().slice(0, 10) === d;
};
export const seasonOf = d => {
  d = String(d);
  if (!d.includes('-')) return +d;
  const y = +d.slice(0, 4), m = +d.slice(5, 7);
  return m <= 2 ? y - 1 : y;
};

// Check and tidy one game from the admin panel. `has(id)` says whether a school id exists.
// Returns { game } or { error }.
export function cleanGame(g, has) {
  if (!g || typeof g !== 'object') return { error: 'Missing game details.' };
  const date = String(g.date || '').trim();
  if (!dateOk(date)) return { error: 'Use a real date like 2026-12-04 (or just the year, like 1975, if the date is unknown).' };
  const oppId = String(g.oppId || '').trim().toLowerCase();
  const oppName = String(g.oppName || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60);
  if (oppId && !has(oppId)) return { error: `"${oppId}" isn't a school in the database. Pick one from the list, or type the opponent's name instead.` };
  if (!oppId && !oppName) return { error: 'Pick the opponent, or type its name if it isn\'t in the list.' };
  const pf = Number(g.pf), pa = Number(g.pa);
  if (!Number.isInteger(pf) || !Number.isInteger(pa) || pf < 0 || pa < 0 || pf > 250 || pa > 250) return { error: 'Scores must be whole numbers from 0 to 250.' };
  const round = ROUNDS.includes(g.round) ? g.round : null;
  if (round === null) return { error: 'Pick the round from the list.' };
  const district = round ? '' : (g.district === true || g.district === 'D' ? 'D' : g.district === false || g.district === 'N' ? 'N' : '');
  return { game: { date, oppId, oppName: oppId ? '' : oppName, pf, pa, round, district } };
}

// Same game? (same date and same opponent)
const sameGame = (row, date, oppId, oppName) =>
  String(row[0]) === String(date) && (oppId ? row[1] === oppId : !row[1] && norm(row[2]) === norm(oppName));

// The row for `team`, built from a game entered for `edit.team`
function rowFor(team, edit, g) {
  if (team === edit.team) return [g.date, g.oppId, g.oppName, g.pf, g.pa, g.round, '', g.district, 'a'];
  return [g.date, edit.team, '', g.pa, g.pf, g.round, '', g.district, 'a']; // mirror: the opponent's side of the same game
}

// Which files an edit touches
export function teamsOf(edit) {
  const p = edit.payload || {};
  const ids = new Set([edit.team]);
  for (const g of [p.game, p.match]) if (g && g.oppId) ids.add(g.oppId);
  return [...ids];
}

// Apply edits (oldest first) to one team's rows. Returns a new array, sorted by date, with no duplicate games.
export function applyEdits(rows, team, edits) {
  let out = rows.map(r => r.slice());
  for (const e of edits) {
    if (!teamsOf(e).includes(team)) continue;
    const p = e.payload || {};
    // The game as seen from this team's side, for matching
    const side = g => (team === e.team ? { date: g.date, oppId: g.oppId, oppName: g.oppName } : { date: g.date, oppId: e.team, oppName: '' });
    if (p.match) { const m = side(p.match); out = out.filter(r => !sameGame(r, m.date, m.oppId, m.oppName)); }
    if (e.kind !== 'game_delete' && p.game) {
      const g = side(p.game);
      out = out.filter(r => !sameGame(r, g.date, g.oppId, g.oppName));
      if (team === e.team || p.game.oppId === team) out.push(rowFor(team, e, p.game));
    }
  }
  return out.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

// Is this game already in the team's rows?
export const findGame = (rows, date, oppId, oppName) => rows.find(r => sameGame(r, date, oppId, oppName)) || null;

// Turn a stored row back into the editor's shape
export const gameOf = r => ({ date: String(r[0]), oppId: r[1] || '', oppName: r[2] || '', pf: r[3], pa: r[4], round: ROUNDS.includes(r[5]) ? r[5] : (r[5] ? r[5] : ''), district: r[7] || '', admin: r[8] === 'a' });
