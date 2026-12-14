// Admin -> History: add, change or remove games in any school's history, reviewed as a batch.
// Submitted edits show right away on The Wolf Den and the ticker (the Worker merges them into the game files it
// serves); the next build writes them into the repo files (scripts/sync-edits.mjs) so PINES pages, records,
// standings and pennants all rebuild from complete data.
import { cleanGame, applyEdits, findGame, teamsOf, gameOf, ROUNDS, seasonOf } from './game-edits.js';

const parse = r => ({ ...r, payload: (() => { try { return JSON.parse(r.payload); } catch { return {}; } })() });

async function assetJson(env, path) {
  try {
    const r = await env.ASSETS.fetch(new Request('https://assets.invalid' + path));
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
let schoolCache = null;
async function schoolMap(env) {
  if (schoolCache && Date.now() - schoolCache.at < 3600000) return schoolCache.map;
  const list = (await assetJson(env, '/tools/football/schools.json')) || [];
  schoolCache = { at: Date.now(), map: new Map(list.map(s => [s.id, s])) };
  return schoolCache.map;
}
const fileRows = async (env, id) => ((await assetJson(env, `/wolf-den/data/games/${id}.json`)) || {}).g || [];

// Submitted edits not yet written into the files (cached briefly per Worker instance)
let liveCache = null;
export async function liveEdits(env, fresh = false) {
  if (!env.DB) return [];
  if (!fresh && liveCache && Date.now() - liveCache.at < 30000) return liveCache.v;
  let v = [];
  try { v = ((await env.DB.prepare(`SELECT * FROM edits WHERE status = 'submitted' OR (status = 'synced' AND synced_at > unixepoch() - 172800) ORDER BY id`).all()).results || []).map(parse); } catch { v = []; }
  liveCache = { at: Date.now(), v };
  return v;
}
export const dropLiveCache = () => { liveCache = null; };

// A team's rows with submitted edits merged in. Changes a build wrote into the files in the last two days are
// merged too (harmless if the files already have them), so nothing drops out between build and deploy.
export async function liveRows(env, id, rows) {
  const ed = (await liveEdits(env)).filter(e => teamsOf(e).includes(id));
  return ed.length ? applyEdits(rows, id, ed) : rows;
}

// Map any round spelling to the editor's list
export function canonRound(raw) {
  const a = String(raw || '').toLowerCase();
  if (!a) return '';
  if (/semi|semf|\bsf\b/.test(a)) return 'Semifinal';
  if (/quarter|\bqf\b|^q$|region(al)? final|reg\.? ?f/.test(a)) return 'Quarterfinal';
  if (/final|state/.test(a)) return 'Final';
  if (/reg|^r$/.test(a)) return 'Regional';
  if (/area/.test(a)) return 'Area';
  if (/bi|bd|b-?dist/.test(a)) return 'Bi-district';
  return '';
}

const scoreLine = (g, name) => `${g.date}: ${g.pf}-${g.pa} vs ${name}${g.round ? ` (${g.round})` : ''}`;
function summarize(kind, team, p, schools) {
  const nm = id => (schools.get(id) ? schools.get(id).n : id);
  const opp = g => (g.oppId ? nm(g.oppId) : g.oppName);
  if (kind === 'game_add') return `${nm(team)}: add ${scoreLine(p.game, opp(p.game))}`;
  if (kind === 'game_delete') return `${nm(team)}: remove ${p.match.date} vs ${opp(p.match)}`;
  return `${nm(team)}: change ${p.match.date} vs ${opp(p.match)} to ${scoreLine(p.game, opp(p.game))}`;
}

// Save one edit to the draft batch, after checking it against the team's history (files + submitted + drafts)
export async function addDraft(env, user, now, { kind, team, game, match }, source = 'history') {
  const schools = await schoolMap(env);
  team = String(team || '').toLowerCase();
  if (!schools.has(team)) return { status: 400, error: 'Pick a school first.' };
  if (!['game_add', 'game_edit', 'game_delete'].includes(kind)) return { status: 400, error: 'Unknown change.' };
  const drafts = ((await env.DB.prepare(`SELECT * FROM edits WHERE status IN ('submitted','draft') OR (status = 'synced' AND synced_at > unixepoch() - 172800) ORDER BY id`).all()).results || []).map(parse);
  const current = applyEdits(await fileRows(env, team), team, drafts.filter(e => teamsOf(e).includes(team)));
  const payload = {};
  if (kind !== 'game_add') {
    const m = match || {};
    const hit = findGame(current, String(m.date || ''), String(m.oppId || ''), String(m.oppName || ''));
    if (!hit) return { status: 404, error: 'That game isn\'t in this school\'s history anymore. Reload and try again.' };
    payload.match = { date: String(hit[0]), oppId: hit[1] || '', oppName: hit[1] ? '' : hit[2] || '' };
    payload.before = hit.slice(0, 9); // the game as it was, so the change can be undone later
  }
  if (kind !== 'game_delete') {
    const c = cleanGame(game, id => schools.has(id));
    if (c.error) return { status: 400, error: c.error };
    if (c.game.oppId === team) return { status: 400, error: 'A team can\'t play itself.' };
    const dup = findGame(current, c.game.date, c.game.oppId, c.game.oppName);
    const same = payload.match && dup && String(dup[0]) === payload.match.date && (dup[1] || '') === payload.match.oppId;
    if (dup && !same) return { status: 409, error: `${schools.get(team).n} already has a game on ${c.game.date} against that opponent. Change that game instead.` };
    // The opponent's side must not clash either
    if (c.game.oppId) {
      const theirs = applyEdits(await fileRows(env, c.game.oppId), c.game.oppId, drafts.filter(e => teamsOf(e).includes(c.game.oppId)));
      const clash = findGame(theirs, c.game.date, team, '');
      if (clash && !same && kind === 'game_add') {
        // The opponent already has this game (from their own history): treat it as the same game and keep both sides in step
        if (clash[3] !== c.game.pa || clash[4] !== c.game.pf) payload.note = 'opponent had a different score';
      }
    }
    payload.game = c.game;
  }
  const summary = summarize(kind, team, payload, schools);
  const r = await env.DB.prepare(`INSERT INTO edits (kind, team, payload, summary, status, source, created_at, created_by) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)`)
    .bind(kind, team, JSON.stringify(payload), summary, source, now(), user ? user.id : null).run();
  return { status: 201, id: r.meta?.last_row_id, summary };
}

const centralDate = unix => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(unix * 1000));

// A final score entered under Admin -> Scores joins the batch as a game for the history files
export async function draftFromFinal(env, user, now, g, hs, as) {
  const team = g.home_id || g.away_id;
  if (!team) return null; // neither team is one of our schools
  const home = team === g.home_id;
  const date = centralDate(g.kickoff);
  const oppId = home ? g.away_id || '' : g.home_id || '';
  const oppName = oppId ? '' : (home ? g.away_name : g.home_name) || '';
  const round = canonRound(g.round);
  const game = { date, oppId, oppName, pf: home ? hs : as, pa: home ? as : hs, round, district: round ? '' : (g.district ? 'D' : '') };
  // Replace an earlier entry for the same game rather than stacking two
  const prior = ((await env.DB.prepare(`SELECT * FROM edits WHERE status = 'draft' AND source = 'final' AND team = ?`).bind(team).all()).results || []).map(parse)
    .find(e => e.payload.game && e.payload.game.date === date && (e.payload.game.oppId || e.payload.game.oppName) === (oppId || oppName));
  if (prior) await env.DB.prepare(`UPDATE edits SET status = 'discarded' WHERE id = ?`).bind(prior.id).run();
  const existing = findGame(await liveRows(env, team, await fileRows(env, team)), date, oppId, oppName);
  return addDraft(env, user, now, existing ? { kind: 'game_edit', team, game, match: { date, oppId, oppName } } : { kind: 'game_add', team, game }, 'final');
}

// ---------- API: /api/admin/history/..., /api/admin/edits/... (admins only; the Worker checks before calling) ----------
export async function editsApi(path, m, req, env, ctx) {
  const { user, json, fail, body, now } = ctx;

  const hm = path.match(/^\/api\/admin\/history\/([a-z0-9-]{2,80})$/);
  if (hm && m === 'GET') {
    const team = hm[1], schools = await schoolMap(env);
    const s = schools.get(team);
    if (!s) return fail(404, 'No such school.');
    const all = ((await env.DB.prepare(`SELECT * FROM edits WHERE status IN ('submitted','draft') OR (status = 'synced' AND synced_at > unixepoch() - 172800) ORDER BY id`).all()).results || []).map(parse).filter(e => teamsOf(e).includes(team));
    const file = await fileRows(env, team);
    const live = applyEdits(file, team, all.filter(e => e.status !== 'draft'));
    const preview = applyEdits(live, team, all.filter(e => e.status === 'draft'));
    const nm = id => (schools.get(id) ? `${schools.get(id).n}` : '');
    const shape = rows => rows.map(r => ({ ...gameOf(r), oppLabel: r[1] ? nm(r[1]) || r[1] : r[2], season: seasonOf(r[0]), roundCanon: canonRound(r[5]) }));
    const key = g => `${g.date}|${g.oppId || g.oppName}`;
    const liveKeys = new Map(live.map(r => [key(gameOf(r)), r.join('|')]));
    const games = shape(preview).map(g => {
      const was = liveKeys.get(key(g));
      const row = preview.find(r => key(gameOf(r)) === key(g));
      return { ...g, pending: !was ? 'new' : was !== row.join('|') ? 'changed' : '' };
    });
    const removed = shape(live).filter(g => !preview.some(r => key(gameOf(r)) === key(g))).map(g => ({ ...g, pending: 'removed' }));
    return json({ team: { id: s.id, name: `${s.n} ${s.m}`, logo: s.logo, cl: s.cl, d: s.d }, games: [...games, ...removed].sort((a, b) => b.date.localeCompare(a.date)), rounds: ROUNDS });
  }

  if (path === '/api/admin/edits' && m === 'GET') {
    const q = async st => ((await env.DB.prepare(`SELECT e.*, u.name AS by_name, u.email AS by_email FROM edits e LEFT JOIN users u ON u.id = e.created_by WHERE e.status = ? ORDER BY e.id ${st === 'synced' ? 'DESC LIMIT 20' : ''}`).bind(st).all()).results || []).map(parse);
    return json({ draft: await q('draft'), submitted: await q('submitted'), synced: await q('synced') });
  }

  if (path === '/api/admin/edits' && m === 'POST') {
    const b = await body(req);
    const r = await addDraft(env, user, now, b);
    return r.error ? fail(r.status, r.error) : json({ ok: true, id: r.id, summary: r.summary }, 201);
  }

  if (path === '/api/admin/edits/submit' && m === 'POST') {
    const r = await env.DB.prepare(`UPDATE edits SET status = 'submitted', submitted_at = ?, submitted_by = ? WHERE status = 'draft'`).bind(now(), user.id).run();
    dropLiveCache();
    return json({ ok: true, submitted: r.meta?.changes ?? 0 });
  }

  // Send the whole submitted batch back to drafts (before the build writes it into the files)
  if (path === '/api/admin/edits/unsubmit' && m === 'POST') {
    const r = await env.DB.prepare(`UPDATE edits SET status = 'draft', submitted_at = NULL, submitted_by = NULL WHERE status = 'submitted'`).run();
    dropLiveCache();
    return json({ ok: true, unsubmitted: r.meta?.changes ?? 0 });
  }
  const um = path.match(/^\/api\/admin\/edits\/(\d+)\/(unsubmit|undo)$/);
  if (um && m === 'POST') {
    const e = await env.DB.prepare('SELECT * FROM edits WHERE id = ?').bind(+um[1]).first();
    if (!e) return fail(404, 'No such change.');
    if (um[2] === 'unsubmit') {
      if (e.status !== 'submitted') return fail(400, e.status === 'synced' ? 'That change is already in the game files. Use Undo instead.' : 'That change isn\'t submitted.');
      await env.DB.prepare(`UPDATE edits SET status = 'draft', submitted_at = NULL, submitted_by = NULL WHERE id = ?`).bind(e.id).run();
      dropLiveCache();
      return json({ ok: true });
    }
    // Undo a change that's already in the files: add the opposite change to the drafts
    if (e.status !== 'synced') return fail(400, e.status === 'submitted' ? 'That change isn\'t in the files yet. Send it back to drafts instead.' : 'Only changes already in the files can be undone this way.');
    const p = parse(e).payload, undone = p.undoneBy;
    if (undone) return fail(400, 'That change was already undone.');
    const asGame = r => ({ date: String(r[0]), oppId: r[1] || '', oppName: r[1] ? '' : r[2] || '', pf: r[3], pa: r[4], round: r[5] || '', district: r[7] || '' });
    let req2;
    if (e.kind === 'game_add') req2 = { kind: 'game_delete', team: e.team, match: { date: p.game.date, oppId: p.game.oppId, oppName: p.game.oppName } };
    else if (!p.before) return fail(400, 'That change was made before undo was available, so the old game details weren\'t saved. Fix the game in School history instead.');
    else if (e.kind === 'game_delete') req2 = { kind: 'game_add', team: e.team, game: asGame(p.before) };
    else req2 = { kind: 'game_edit', team: e.team, match: { date: p.game.date, oppId: p.game.oppId, oppName: p.game.oppName }, game: asGame(p.before) };
    const r = await addDraft(env, user, now, req2);
    if (r.error) return fail(r.status, r.error);
    await env.DB.prepare('UPDATE edits SET payload = ? WHERE id = ?').bind(JSON.stringify({ ...p, undoneBy: r.id }), e.id).run();
    return json({ ok: true, id: r.id, summary: r.summary }, 201);
  }

  const em = path.match(/^\/api\/admin\/edits\/(\d+)$/);
  if (em && m === 'DELETE') {
    const e = await env.DB.prepare('SELECT * FROM edits WHERE id = ?').bind(+em[1]).first();
    if (!e) return fail(404, 'No such change.');
    if (e.status !== 'draft') return fail(400, e.status === 'submitted' ? 'Send it back to drafts first, then discard it.' : 'That change is already in the game files. Use Undo instead.');
    await env.DB.prepare(`UPDATE edits SET status = 'discarded' WHERE id = ?`).bind(e.id).run();
    return json({ ok: true });
  }
  return null;
}
