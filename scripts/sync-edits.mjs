// Writes the game edits submitted in Admin -> History into the repo's game files, so every page built from them
// (PINES school pages, standings, pennants, The Wolf Den, the ticker) has the complete history.
//
// build.cmd runs this first. It asks the live database (through Wrangler) for submitted edits, applies each one to
// the team's file and to the opponent's file (the same game from their side), keeps every file sorted by date with
// no duplicate games, checks every row is complete, then marks the edits as synced.
//
//   node scripts/sync-edits.mjs              normal run (needs Wrangler signed in, like deploy)
//   node scripts/sync-edits.mjs --dry-run    show what would change, write nothing
//   node scripts/sync-edits.mjs --offline    skip the database (build from the files as they are)
//
// If the database can't be reached it changes nothing and the build carries on. Running it twice is safe.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { applyEdits, teamsOf } from '../src/game-edits.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GAMES = join(ROOT, 'static/wolf-den/data/games');
const DB = 'love-ridden';
const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const fromFile = args.includes('--from') ? args[args.indexOf('--from') + 1] : null; // for testing: a JSON list of edits

if (args.includes('--offline')) { console.log('Game edits: skipped (--offline).'); process.exit(0); }

function wrangler(sql) {
  const out = execSync(`npx wrangler d1 execute ${DB} --remote --json --command "${sql.replace(/"/g, '\\"')}"`, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 });
  const start = out.indexOf('[');
  return JSON.parse(out.slice(start));
}

let edits;
try {
  if (fromFile) edits = JSON.parse(readFileSync(fromFile, 'utf8'));
  else edits = wrangler(`SELECT id, kind, team, payload FROM edits WHERE status = 'submitted' ORDER BY id`)[0].results || [];
  edits = edits.map(e => ({ ...e, payload: typeof e.payload === 'string' ? JSON.parse(e.payload) : e.payload }));
} catch (e) {
  const msg = String(e.stderr || e.message || e).split('\n').find(l => l.trim()) || 'unknown error';
  if (/no such table/i.test(msg)) console.log('Game edits: the edits table isn\'t set up yet. Run: npx wrangler d1 migrations apply love-ridden --remote');
  else console.log(`Game edits: couldn't reach the database (${msg.trim()}), so the game files were left as they are.`);
  process.exit(0);
}
if (!edits.length) { console.log('Game edits: nothing new to write.'); process.exit(0); }

const teams = new Set(edits.flatMap(teamsOf));
const changed = [];
for (const team of teams) {
  const file = join(GAMES, `${team}.json`);
  const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).g || [] : [];
  const after = applyEdits(before, team, edits.filter(e => teamsOf(e).includes(team)));
  // No gaps: every row has a date, an opponent and two whole-number scores (new rows carry all 9 columns)
  for (const r of after) {
    if (r.length < 7 || !r[0] || !Number.isInteger(r[3]) || !Number.isInteger(r[4]) || (!r[1] && !r[2])) {
      console.error(`Game edits: ${team} would get an incomplete game (${JSON.stringify(r)}). Nothing was written.`);
      process.exit(1);
    }
  }
  const keys = after.map(r => `${r[0]}|${r[1] || r[2]}`);
  if (new Set(keys).size !== keys.length) { console.error(`Game edits: ${team} would get a duplicate game. Nothing was written.`); process.exit(1); }
  if (JSON.stringify(before) !== JSON.stringify(after)) changed.push([team, file, before.length, after]);
}

for (const [team, file, n, after] of changed) {
  console.log(`  ${team}: ${n} -> ${after.length} games`);
  if (!dry) writeFileSync(file, JSON.stringify({ g: after }));
}
if (dry) { console.log(`Game edits: ${edits.length} submitted edit(s) would update ${changed.length} file(s) (dry run, nothing written).`); process.exit(0); }

if (!fromFile) {
  // activity log line (skipped quietly if that table isn't set up yet)
  const note = `Build wrote ${edits.length} game history change${edits.length === 1 ? '' : 's'} into ${changed.length} game file${changed.length === 1 ? '' : 's'}`.replace(/'/g, "''");
  try { wrangler(`UPDATE edits SET status = 'synced', synced_at = unixepoch() WHERE status = 'submitted' AND id IN (${edits.map(e => +e.id).join(',')})`); try { wrangler(`INSERT INTO activity (at, user_name, kind, action, summary, target) VALUES (unixepoch(), 'Build', 'build', 'build.edits', '${note}', 'history')`); } catch {} }
  catch { console.log('Game edits: files updated, but marking the edits as synced failed. That\'s fine; the next build will finish it.'); }
}
console.log(`Game edits: wrote ${edits.length} edit(s) into ${changed.length} game file(s).`);
