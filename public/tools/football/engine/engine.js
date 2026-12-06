// engine.js — the whole game model. Pure functions, no DOM, no storage.
//
//   const game = replay(setup, events);
//
// `events` is the append-only log the UI records. Everything else (field position, down &
// distance, score, drives, time of possession, play-by-play, stats) is DERIVED by replaying
// the log, so undo = drop the last event, and a correction = change an event and replay.
//
// Universality rules this file follows (so no code path is "US-only"):
//   * every yardage calculation goes through field.js (dir / gainFor / yardsToGoal ...)
//   * every stat is credited to the side of the ref it belongs to, never assumed to be US
//   * the "team that had the ball" always comes from state (st.offense), not from the new offense
//   * state objects handed in by the caller are copied, never mutated

import { RULES, TITLE, BIG_PLAY_RULES, BIG_TYPES, FOULS } from './config.js';
import * as F from './field.js';
import { StatBook, finalize } from './stats.js';
import * as P from './prose.js';

export * as field from './field.js';

// ---------- ref helpers ----------
export const us = (num, id) => ({ team: 'US', num, id });
export const opp = (num, name) => ({ team: 'OPP', num, name });
export const clk = (q, mmss) => {
  const [m, s] = String(mmss || '0:00').split(':').map(Number);
  return { q, seconds: (m || 0) * 60 + (s || 0), text: mmss };
};

function resolveRef(ref, roster) {
  if (!ref) return null;
  const num = ref.num != null && ref.num !== '' ? Number(ref.num) : null;

  if (ref.team === 'US') {
    if (ref.id) {
      const p = roster.find(r => r._side === 'US' && r.id === ref.id);
      if (p) return { key: `US:${p.id}`, team: 'US', num: Number(p.wornNumber), name: p.displayName, id: p.id };
    }
    if (num != null) {
      const p = roster.find(r => r._side === 'US' && Number(r.wornNumber) === num);
      if (p) return { key: `US:${p.id}`, team: 'US', num: Number(p.wornNumber), name: p.displayName, id: p.id };
      return { key: `US:#${num}`, team: 'US', num, name: ref.name || '', id: null };
    }
    if (ref.id) return { key: `US:${ref.id}`, team: 'US', num: null, name: ref.name || ref.id, id: ref.id };
    return null;
  }

  if (ref.team === 'OPP') {
    if (num != null) {
      // no lineup step for the opponent, so any number listed for a player matches (worn number first)
      const p = roster.find(r => r._side === 'OPP' && Number(r.wornNumber) === num)
        || roster.find(r => r._side === 'OPP' && (r.numbers || []).some(n => Number(n) === num));
      const name = ref.name || (p ? p.displayName : '');
      return { key: `OPP:#${num}`, team: 'OPP', num, name: name || '', id: null };
    }
    if (ref.name) return { key: `OPP:${ref.name}`, team: 'OPP', num: null, name: ref.name, id: null };
    return null;
  }
  return null;
}
const resolveAll = (refs, roster) => (refs || []).map(r => resolveRef(r, roster)).filter(Boolean);

function assertSpot(p, label = 'spot') {
  if (p == null) return;
  if (typeof p !== 'number' || Number.isNaN(p) || p < 0 || p > 100) {
    throw new Error(`${label} ${p} out of bounds (must be a number 0–100; convert side-relative input with F.pos())`);
  }
}
const assertTeam = (t, label) => {
  if (t !== 'US' && t !== 'OPP') throw new Error(`${label} needs a team ('US' or 'OPP')`);
};

// Seconds elapsed since kickoff, from a {q, seconds-remaining} reading. Overtime has no clock.
const elapsedAt = c => {
  if (!c || !c.q || c.q < 1 || c.q > 4) return null;
  return (c.q - 1) * RULES.quarterSeconds + (RULES.quarterSeconds - c.seconds);
};

// Plays logged without a time sit between two clock readings: spread the time between those readings
// evenly over them, so the play-by-play shows "~8:42" instead of repeating the last reading. Only inside
// one quarter, and only when the clock went down between the readings.
function estimateClocks(entries, readings) {
  for (let r = 0; r + 1 < readings.length; r++) {
    const a = readings[r], b = readings[r + 1];
    if (a.q !== b.q || b.sec > a.sec) continue;
    const gap = [];
    for (let i = a.at; i < b.at && i < entries.length; i++) if (!entries[i].ownClock) gap.push(entries[i]);
    gap.forEach((e, n) => {
      const sec = Math.round(a.sec - ((a.sec - b.sec) * (n + 1)) / (gap.length + 1));
      e.clock = { q: a.q, seconds: sec, text: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, est: true };
    });
  }
}

// ---------- state ----------
function newState(setup) {
  const offense = setup.initialPossession || null;
  const pos = setup.initialSpot ?? 50;
  const down = setup.initialDown ?? 1;
  const dist = setup.initialDistance ?? RULES.firstDownYards;
  const init = setup.initialScore || { US: 0, OPP: 0 };
  return {
    offense,
    pos,
    down,
    // No offense yet → no line to gain (the old `pos + 10` pointed the wrong way for OPP).
    ltg: offense ? F.lineToGain(offense, pos, dist) : null,
    // COPY the starting score: mutating setup.initialScore made every replay add to the last one.
    score: { US: init.US || 0, OPP: init.OPP || 0 },
    byQ: { US: [0, 0, 0, 0, 0], OPP: [0, 0, 0, 0, 0] },
    quarter: setup.startQuarter || 1,
    clock: setup.initialClock || null,
    // No starting possession = the game starts with the opening kickoff, which the user logs like any other kick.
    awaitingPossession: !offense && setup.openingKick
      ? { reason: 'kickoff', suggestedOffense: setup.openingKick === 'US' ? 'OPP' : 'US' } : null,
    awaitingTry: null,
    final: false,
    lastSpot: pos,
    timeouts: { US: RULES.timeoutsPerHalf, OPP: RULES.timeoutsPerHalf },
    toPeriod: periodOf(setup.startQuarter || 1),
  };
}
// Timeouts reset each half and each overtime period.
const periodOf = q => (q <= 2 ? 'H1' : q <= 4 ? 'H2' : `OT${q}`);
function syncTimeouts(st) {
  const p = periodOf(st.quarter || 1);
  if (p === st.toPeriod) return;
  st.toPeriod = p;
  const n = p.startsWith('OT') ? RULES.timeoutsPerOT : RULES.timeoutsPerHalf;
  st.timeouts = { US: n, OPP: n };
}

function addPoints(st, team, pts) {
  if (!pts) return;
  st.score[team] += pts;
  st.byQ[team][Math.min(Math.max(st.quarter, 1), 5) - 1] += pts;
}

function setFirstDown(st, team, pos) {
  st.down = 1;
  st.ltg = F.lineToGain(team, pos, RULES.firstDownYards);
}

function afterDownAdvance(st) {
  if (st.down > 4) st.awaitingPossession = { reason: 'downs', suggestedOffense: st.offense ? F.other(st.offense) : null };
}

// 3rd/4th-down attempt + conversion bookkeeping, called BEFORE the down is advanced.
function downTry(book, st, team, converted) {
  if (st.offense !== team) return;
  const k = st.down === 3 ? 'third' : st.down === 4 ? 'fourth' : null;
  if (!k) return;
  book.team(team, `${k}.att`);
  if (converted) book.team(team, `${k}.conv`);
}

// ---------- big play detection ----------
function detectBig(f) {
  const hits = [];
  for (const rule of BIG_PLAY_RULES) {
    if (rule.test(f)) {
      const label = typeof rule.label === 'function' ? rule.label(f) : rule.label;
      if (label) hits.push(label);
    }
  }
  return hits;
}

// ---------- stat credit ----------
function creditRun(book, f) {
  const c = f.carrier, off = f.off;
  if (f.kind === 'kneel' && !RULES.kneelCountsAsRush) return;
  book.team(off, 'rush.att'); book.team(off, 'rush.yds', f.gain);
  // NCAA stat manual sec. 12: a kneel-down is a TEAM rush; the quarterback is not charged with it
  if (f.kind === 'kneel') return;
  book.teamMax(off, 'rush.long', f.gain);
  if (c) { book.add(c, 'rush.att'); book.add(c, 'rush.yds', f.gain); book.max(c, 'rush.long', f.gain); }
}
function creditPass(book, f) {
  const off = f.off;
  book.team(off, 'pass.att');
  if (f.completed) { book.team(off, 'pass.cmp'); book.team(off, 'pass.yds', f.gain); book.teamMax(off, 'pass.long', f.gain); }
  if (f.passer) {
    book.add(f.passer, 'pass.att');
    if (f.completed) { book.add(f.passer, 'pass.cmp'); book.add(f.passer, 'pass.yds', f.gain); book.max(f.passer, 'pass.long', f.gain); }
  }
  if (f.receiver) {
    book.add(f.receiver, 'rec.tgt');
    if (f.completed) { book.add(f.receiver, 'rec.rec'); book.add(f.receiver, 'rec.yds', f.gain); book.max(f.receiver, 'rec.long', f.gain); }
  }
  if (f.pbu) book.add(f.pbu, 'def.pbu');
  if (f.hurry) book.add(f.hurry, 'def.hurry');
}
// A sack is NOT a pass attempt and its yards are NOT passing yards (the old code counted both,
// which skews completion % and yards per attempt). It still counts as a play and in total yards.
function creditSack(book, f) {
  const off = f.off, def = F.other(off), loss = -f.gain;
  book.team(off, 'sack.n'); book.team(off, 'sack.yds', loss);
  book.team(def, 'def.sacks'); book.team(def, 'def.sackyds', loss);
  if (f.passer) { book.add(f.passer, 'pass.sacked'); book.add(f.passer, 'pass.sackyds', loss); }
  if (RULES.sackCountsAsRush) {
    book.team(off, 'rush.att'); book.team(off, 'rush.yds', f.gain);
    if (f.passer) { book.add(f.passer, 'rush.att'); book.add(f.passer, 'rush.yds', f.gain); }
  }
  const n = f.sackers.length;
  for (const s of f.sackers) {
    book.add(s, 'def.sack', 1 / n); book.add(s, 'def.sackyds', loss / n);
    if (RULES.sackCountsAsTackle) book.add(s, n === 1 ? 'def.tkl' : 'def.ast');
    if (RULES.sackCountsAsTfl) {
      const share = RULES.shareTfl ? 1 / n : 1;
      book.add(s, 'def.tfl', share); book.add(s, 'def.tflyds', f.gain * share);
    }
  }
  if (RULES.sackCountsAsTfl) { book.team(def, 'def.tfl'); book.team(def, 'def.tflyds', f.gain); }
}
// Tackles on ANY scrimmage play (run, completed pass, defense-only entry) — previously only the
// defense-only entry credited tackles, so tackles named on a normal run or pass were dropped.
function creditTackles(book, f) {
  if (f.kind === 'sack') return;
  const def = F.other(f.off), n = f.tacklers.length;
  if (!n) return;
  const tfl = f.gain < 0 && (f.kind === 'run' || f.kind === 'tackle' || (f.kind === 'pass' && f.completed));
  for (const t of f.tacklers) {
    book.add(t, n === 1 ? 'def.tkl' : 'def.ast');
    if (tfl) {
      const share = RULES.shareTfl ? 1 / n : 1;
      book.add(t, 'def.tfl', share); book.add(t, 'def.tflyds', f.gain * share);
    }
  }
  if (tfl) { book.team(def, 'def.tfl'); book.team(def, 'def.tflyds', f.gain); }
}
function creditFumble(book, f) {
  if (!f.fumble) return;
  const { by, forcedBy, recoveredBy } = f.fumble;
  if (by) { book.add(by, 'fum.n'); book.team(by.team, 'fum.n'); }
  if (forcedBy) { book.add(forcedBy, 'def.ff'); }
  if (!recoveredBy) return;                       // unknown recoverer: don't guess it was lost
  if (by && recoveredBy.team !== by.team) {
    book.add(by, 'fum.lost'); book.team(by.team, 'to.fum'); book.team(recoveredBy.team, 'def.fr');
    book.add(recoveredBy, 'def.fr');
  } else {
    book.add(recoveredBy, 'fum.rec');
  }
}

// ---------- play ----------
function applyPlay(ev, st, book, roster) {
  const off = ev.offense || st.offense;
  assertTeam(off, 'play');
  assertSpot(ev.spot, 'play.spot');
  const from = st.pos;
  const kind = ev.kind;
  const completed = kind === 'pass' ? !!ev.completed : false;
  const moves = kind !== 'spike' && (kind !== 'pass' || completed);
  const to = !moves ? from : ev.spot != null ? ev.spot : F.clamp(from + (ev.yards || 0) * F.dir(off));
  const gain = F.gainFor(off, from, to);

  const f = {
    kind, gain, off, completed, scrimmage: true,
    carrier: resolveRef(ev.carrier, roster),
    passer: resolveRef(ev.passer, roster),
    receiver: resolveRef(ev.receiver, roster),
    tacklers: resolveAll(ev.tackles, roster),
    sackers: resolveAll(ev.sackers, roster),
    pbu: resolveRef(ev.pbu, roster),
    hurry: resolveRef(ev.hurry, roster),
    fumble: ev.fumble ? {
      by: resolveRef(ev.fumble.by, roster),
      forcedBy: resolveRef(ev.fumble.forcedBy, roster),
      recoveredBy: resolveRef(ev.fumble.recoveredBy, roster),
    } : null,
    spot: to,
  };
  if (kind === 'kneel' && !f.carrier) f.carrier = f.passer;   // the UI logs the kneeling QB as `passer`

  // Every scrimmage play is a play and gains/loses yards for the OFFENSE (the old defense-only
  // 'tackle' entry credited the play to the defense and dropped the yards).
  book.team(off, 'plays'); book.team(off, 'yds', gain);

  if (kind === 'run' || kind === 'kneel') creditRun(book, f);
  else if (kind === 'pass') creditPass(book, f);
  else if (kind === 'sack') creditSack(book, f);
  else if (kind === 'spike' && RULES.spikeCountsAsPass) {
    book.team(off, 'pass.att');   // NCAA stat manual sec. 12: a TEAM pass attempt; the QB is not charged
  }
  creditTackles(book, f);
  creditFumble(book, f);

  // Advance state
  st.pos = to;
  const reached = moves && gain > 0 && (off === 'US' ? to >= st.ltg : to <= st.ltg);
  const convKey = st.down === 3 ? 'third.conv' : st.down === 4 ? 'fourth.conv' : null;
  downTry(book, st, off, reached);
  // if this play is followed by a lost fumble, its first down and conversion are taken back
  // (NCAA stat manual 1-4: no first down when possession is lost on the play)
  st.lastPlay = { id: null, off, reached, fdKey: null, convKey: reached ? convKey : null };
  if (reached) {
    // first downs are attributed by how they were earned, so fd.total (their sum) is complete
    st.lastPlay.fdKey = kind === 'pass' ? 'fd.pass' : kind === 'tackle' ? 'fd.other' : 'fd.rush';
    book.team(off, st.lastPlay.fdKey);
    setFirstDown(st, off, to);
  } else {
    st.down += 1;
    // "Short" at the line to gain: the ball was spotted a yard back (the stat manual's one-yard rule)
    // and the next down reads "& inches"
    if (ev.inches) st.inches = true;
    afterDownAdvance(st);
  }
  return f;
}

// ---------- score ----------
function applyScore(ev, st, book, roster) {
  const team = ev.team;
  assertTeam(team, 'score');
  const oppT = F.other(team);
  const type = ev.scoreType || ev.type2 || 'td_rush';
  const f = {
    team, type, yards: ev.yards || 0,
    carrier: resolveRef(ev.carrier, roster),
    passer: resolveRef(ev.passer, roster),
    receiver: resolveRef(ev.receiver, roster),
    returner: resolveRef(ev.returner, roster),
    interceptor: resolveRef(ev.interceptor, roster),
    kicker: resolveRef(ev.kicker, roster),
    fumbledBy: resolveRef(ev.fumbledBy, roster),
    blockedBy: resolveRef(ev.blockedBy, roster),
    distance: ev.distance || 0,
    forcedBy: resolveRef(ev.forcedBy, roster),
    causedBy: resolveRef(ev.causedBy, roster),
    missed: type === 'fg' && !!ev.missed,
  };
  // prose/big-play detection use these for the turnover touchdowns
  f.reason = type === 'td_int_return' ? 'interception' : type === 'td_fumble_return' ? 'fumble' : null;

  const y = f.yards;
  const taker = f.returner || f.interceptor;
  const isTd = type.startsWith('td');
  let scorer = null;
  let pts = isTd ? RULES.points.td : type === 'fg' ? (f.missed ? 0 : RULES.points.fg) : RULES.points.safety;

  switch (type) {
    case 'td_rush':
      scorer = f.carrier;
      book.team(team, 'plays'); book.team(team, 'yds', y);
      book.team(team, 'rush.att'); book.team(team, 'rush.yds', y); book.team(team, 'rush.td'); book.teamMax(team, 'rush.long', y);
      if (f.carrier) { book.add(f.carrier, 'rush.att'); book.add(f.carrier, 'rush.yds', y); book.max(f.carrier, 'rush.long', y); book.add(f.carrier, 'rush.td'); }
      if (st.offense === team && st.ltg != null && !F.isGoalToGo(team, st.ltg)) book.team(team, 'fd.rush');
      downTry(book, st, team, true);
      break;
    case 'td_pass':
      scorer = f.receiver;
      book.team(team, 'plays'); book.team(team, 'yds', y);
      book.team(team, 'pass.att'); book.team(team, 'pass.cmp'); book.team(team, 'pass.yds', y); book.team(team, 'pass.td'); book.teamMax(team, 'pass.long', y);
      if (f.passer) { book.add(f.passer, 'pass.att'); book.add(f.passer, 'pass.cmp'); book.add(f.passer, 'pass.yds', y); book.max(f.passer, 'pass.long', y); book.add(f.passer, 'pass.td'); }
      if (f.receiver) { book.add(f.receiver, 'rec.tgt'); book.add(f.receiver, 'rec.rec'); book.add(f.receiver, 'rec.yds', y); book.max(f.receiver, 'rec.long', y); book.add(f.receiver, 'rec.td'); }
      if (st.offense === team && st.ltg != null && !F.isGoalToGo(team, st.ltg)) book.team(team, 'fd.pass');
      downTry(book, st, team, true);
      break;
    case 'td_int_return':
      scorer = taker;
      book.team(oppT, 'plays'); book.team(oppT, 'pass.att'); book.team(oppT, 'to.int'); book.team(team, 'def.int');
      downTry(book, st, oppT, false);
      if (f.passer) { book.add(f.passer, 'pass.att'); book.add(f.passer, 'pass.int'); }
      if (taker) { book.add(taker, 'def.int'); book.add(taker, 'def.intyds', y); book.add(taker, 'def.inttd'); }
      break;
    case 'td_fumble_return':
      scorer = taker;
      book.team(oppT, 'to.fum'); book.team(oppT, 'fum.n'); book.team(team, 'def.fr');
      if (f.fumbledBy) { book.add(f.fumbledBy, 'fum.n'); book.add(f.fumbledBy, 'fum.lost'); }
      if (taker) { book.add(taker, 'def.fr'); book.add(taker, 'def.fryds', y); book.add(taker, 'def.frtd'); }
      if (f.forcedBy) book.add(f.forcedBy, 'def.ff');
      break;
    case 'td_kick_return':
      scorer = taker;
      book.team(oppT, 'kick.n');
      if (f.kicker) { book.add(f.kicker, 'kick.ko'); if (f.distance) book.add(f.kicker, 'kick.koyds', f.distance); }
      book.team(team, 'kr.att'); book.team(team, 'kr.yds', y); book.team(team, 'kr.td');
      if (taker) { book.add(taker, 'kr.att'); book.add(taker, 'kr.yds', y); book.max(taker, 'kr.long', y); book.add(taker, 'kr.td'); }
      break;
    case 'td_punt_return':
      scorer = taker;
      book.team(oppT, 'punt.att'); book.team(oppT, 'punt.retyds', y);
      if (f.distance) book.team(oppT, 'punt.yds', f.distance);
      if (f.kicker) { book.add(f.kicker, 'punt.att'); if (f.distance) { book.add(f.kicker, 'punt.yds', f.distance); book.max(f.kicker, 'punt.long', f.distance); } }
      book.team(team, 'pr.att'); book.team(team, 'pr.yds', y); book.team(team, 'pr.td');
      if (taker) { book.add(taker, 'pr.att'); book.add(taker, 'pr.yds', y); book.max(taker, 'pr.long', y); book.add(taker, 'pr.td'); }
      break;
    case 'td_blocked_return':
      scorer = taker;
      if (f.blockedBy) book.add(f.blockedBy, 'def.blk');
      if (taker) { book.add(taker, 'def.blktd'); }
      break;
    case 'fg':
      scorer = f.missed ? null : f.kicker;
      book.team(team, 'fg.att');
      if (f.kicker) book.add(f.kicker, 'kick.fga');
      if (!f.missed) {
        book.team(team, 'fg.made');
        if (f.kicker) { book.add(f.kicker, 'kick.fgm'); book.max(f.kicker, 'kick.fglong', f.distance); }
      }
      break;
    case 'safety':
      // 2 points to the defense — credited ONCE (the old code credited the safety to both teams
      // and gave the tackler a normal tackle instead of a safety).
      book.team(team, 'safety');
      if (f.causedBy) book.add(f.causedBy, 'def.safety');
      break;
    default:
      throw new Error(`Unknown score type "${type}"`);
  }
  if (isTd) book.team(team, 'td');
  if (scorer && pts) book.add(scorer, 'pts', pts);
  addPoints(st, team, pts);

  if (type === 'safety') st.awaitingPossession = { reason: 'free_kick', suggestedOffense: team };
  else if (isTd) st.awaitingTry = { team };
  else if (f.missed) st.awaitingPossession = { reason: 'missed_fg', suggestedOffense: oppT };
  else st.awaitingPossession = { reason: 'kickoff', suggestedOffense: oppT };
  return f;
}

function applyTry(ev, st, book, roster) {
  const team = ev.team ?? st.awaitingTry?.team;
  assertTeam(team, 'try');
  const tt = ev.tryType === 'rush' ? 'run' : (ev.tryType || 'kick');   // the UI says "rush", the engine says "run"
  const good = !!ev.good;
  const f = {
    team, tryType: tt, good,
    kicker: resolveRef(ev.kicker, roster),
    carrier: resolveRef(ev.carrier, roster),
    passer: resolveRef(ev.passer, roster),
    receiver: resolveRef(ev.receiver, roster),
  };
  let pts = 0;
  if (tt === 'kick') {
    book.team(team, 'xp.att');
    if (f.kicker) book.add(f.kicker, 'kick.xpa');
    if (good) {
      pts = RULES.points.kickTry;
      book.team(team, 'xp.made');
      if (f.kicker) { book.add(f.kicker, 'kick.xpm'); book.add(f.kicker, 'pts', pts); }
    }
  } else {
    book.team(team, 'two.att');
    for (const p of [f.carrier, f.passer, f.receiver]) if (p) book.add(p, 'two.att');
    if (good) {
      pts = RULES.points.twoPoint;
      book.team(team, 'two.made');
      for (const p of [f.carrier, f.passer, f.receiver]) if (p) book.add(p, 'two.made');
      const scorer = tt === 'run' ? f.carrier : f.receiver;
      if (scorer) book.add(scorer, 'pts', pts);
    }
  }
  addPoints(st, team, pts);
  st.awaitingTry = null;
  st.awaitingPossession = { reason: 'kickoff', suggestedOffense: F.other(team) };
  return f;
}

// ---------- possession ----------
function applyPossession(ev, st, book, roster) {
  const team = ev.offense;                       // team taking over
  assertTeam(team, 'possession');
  const reason = ev.reason || 'other';
  // The team that HAD the ball comes from state — never infer it as "the other team than the new
  // offense" (wrong when a kicking team recovers its own blocked kick, or retains a fumble).
  const prevOff = st.offense;
  const kicking = ev.kickingTeam || (reason === 'punt' || reason === 'blocked_punt' || reason === 'missed_fg' || reason === 'blocked_fg'
    ? (prevOff || F.other(team)) : F.other(team));

  assertSpot(ev.spot, 'possession.spot');
  let spot = ev.spot != null ? ev.spot : st.pos;
  // touchback: the UI may send the spot (kickoff vs punt touchbacks differ); otherwise use the config default
  const isKickoffType = reason === 'kickoff' || reason === 'onside' || reason === 'free_kick';
  if (ev.touchback && ev.spot == null) spot = F.pos(team, isKickoffType ? RULES.kickoffTouchbackYd : RULES.touchbackYd);
  // NCAA / UIL: a fair catch of a kickoff short of the receiving team's 25 is moved out to the 25
  if (isKickoffType && ev.fairCatch && !ev.touchback && spot != null && F.yardsFromOwnGoal(team, spot) < RULES.kickoffFairCatchYd) {
    spot = F.pos(team, RULES.kickoffFairCatchYd);
  }
  if (spot == null) throw new Error('possession needs a spot');

  const f = {
    reason, offense: team, kickingTeam: kicking,
    spot, touchback: !!ev.touchback, fairCatch: !!ev.fairCatch,
    kicker: resolveRef(ev.kicker, roster),
    returner: resolveRef(ev.returner, roster),
    passer: resolveRef(ev.passer, roster),
    receiver: resolveRef(ev.receiver, roster),
    interceptor: resolveRef(ev.interceptor, roster),
    recoveredBy: resolveRef(ev.recoveredBy, roster),
    fumbledBy: resolveRef(ev.fumbledBy, roster),
    forcedBy: resolveRef(ev.forcedBy, roster),
    blockedBy: resolveRef(ev.blockedBy, roster),
    distance: ev.distance || 0,
    returnYards: ev.returnYards || 0,
    scrimmage: false,
    retained: false,
    linked: ev.linked || null,          // same play as the previous entry (e.g. a run that ended in a fumble)
    tacklers: (ev.tacklers || []).map(r => resolveRef(r, roster)).filter(Boolean),   // who stopped the return
  };
  // a return that was tackled credits the tackle (or assists) to the team that gave the ball up
  if (f.tacklers.length && !f.touchback && !f.fairCatch) {
    for (const t of f.tacklers) book.add(t, f.tacklers.length === 1 ? 'def.tkl' : 'def.ast');
  }
  const from = st.pos;
  const isKick = reason === 'kickoff' || reason === 'onside' || reason === 'free_kick';

  if (isKick) {
    // net: from the kick spot to where the receiving team took over (return and touchback included)
    const kickFrom = ev.kickFrom != null ? ev.kickFrom : F.pos(kicking, reason === 'free_kick' ? RULES.freeKickSpotYd : RULES.kickoffSpotYd);
    const net = F.gainFor(kicking, kickFrom, spot);
    book.team(kicking, 'kick.n');
    if (f.distance) book.team(kicking, 'kick.yds', f.distance);
    book.team(kicking, 'kick.net', net);
    if (f.touchback) book.team(kicking, 'kick.tb');
    if (f.kicker) {
      book.add(f.kicker, 'kick.ko');
      if (f.distance) book.add(f.kicker, 'kick.koyds', f.distance);
      book.add(f.kicker, 'kick.konet', net);
      if (f.touchback) book.add(f.kicker, 'kick.kotb');
      if (reason === 'onside') book.add(f.kicker, 'kick.onside');
    }
    if (f.returner && !f.touchback) {
      if (f.fairCatch) book.add(f.returner, 'kr.fc');
      else {
        book.add(f.returner, 'kr.att'); book.add(f.returner, 'kr.yds', f.returnYards); book.max(f.returner, 'kr.long', f.returnYards);
        book.team(team, 'kr.att'); book.team(team, 'kr.yds', f.returnYards);
      }
    }
  } else if (reason === 'punt') {
    const gross = ev.distance != null && ev.distance !== ''
      ? Number(ev.distance)
      : (f.touchback ? F.yardsToGoal(kicking, from) : Math.abs(spot - from));
    const landing = F.clamp(from + F.dir(kicking) * gross);
    const in20 = !f.touchback && F.yardsFromOwnGoal(team, landing) <= 20;
    // team stats don't depend on a kicker being entered (the old code dropped them without one)
    // net: from the line of scrimmage to where the receiving team took over (return and touchback included)
    const net = F.gainFor(kicking, ev.kickFrom != null ? ev.kickFrom : from, spot);
    book.team(kicking, 'punt.att'); book.team(kicking, 'punt.yds', gross); book.team(kicking, 'punt.retyds', f.returnYards);
    book.team(kicking, 'punt.netyds', net);
    if (f.touchback) book.team(kicking, 'punt.tb');
    if (in20) book.team(kicking, 'punt.in20');
    if (f.kicker) {
      book.add(f.kicker, 'punt.att'); book.add(f.kicker, 'punt.yds', gross); book.max(f.kicker, 'punt.long', gross);
      book.add(f.kicker, 'punt.netyds', net); book.add(f.kicker, 'punt.ret', f.returnYards);
      if (f.touchback) book.add(f.kicker, 'punt.tb');
      if (in20) book.add(f.kicker, 'punt.in20');
    }
    if (f.returner && !f.touchback) {
      if (f.fairCatch) book.add(f.returner, 'pr.fc');
      else {
        book.add(f.returner, 'pr.att'); book.add(f.returner, 'pr.yds', f.returnYards); book.max(f.returner, 'pr.long', f.returnYards);
        book.team(team, 'pr.att'); book.team(team, 'pr.yds', f.returnYards);
      }
    }
  } else if (reason === 'blocked_punt') {
    book.team(kicking, 'punt.att'); book.team(kicking, 'punt.blk');
    if (f.kicker) { book.add(f.kicker, 'punt.att'); book.add(f.kicker, 'punt.blk'); }
    if (f.blockedBy) book.add(f.blockedBy, 'def.blk');
  } else if (reason === 'missed_fg' || reason === 'blocked_fg') {
    book.team(kicking, 'fg.att');
    if (f.kicker) book.add(f.kicker, 'kick.fga');
    if (reason === 'blocked_fg') {
      book.team(kicking, 'fg.blk');
      if (f.kicker) book.add(f.kicker, 'kick.fgblk');
      if (f.blockedBy) book.add(f.blockedBy, 'def.blk');
    }
  } else if (reason === 'interception') {
    const thrower = prevOff || F.other(team);
    book.team(thrower, 'plays'); book.team(thrower, 'pass.att'); book.team(thrower, 'to.int'); book.team(team, 'def.int');
    downTry(book, st, thrower, false);
    if (f.passer) { book.add(f.passer, 'pass.att'); book.add(f.passer, 'pass.int'); }
    if (f.receiver) book.add(f.receiver, 'rec.tgt');
    if (f.interceptor) { book.add(f.interceptor, 'def.int'); if (f.returnYards) book.add(f.interceptor, 'def.intyds', f.returnYards); }
  } else if (reason === 'fumble') {
    f.retained = prevOff === team;
    // Credit the fumble whether or not a recoverer was entered (the old code skipped the whole
    // block — fumble, turnover, forced fumble — when the recovering player was left blank).
    if (f.fumbledBy) { book.add(f.fumbledBy, 'fum.n'); }
    book.team(prevOff || F.other(team), 'fum.n');
    if (f.forcedBy) book.add(f.forcedBy, 'def.ff');
    if (f.retained) {
      if (f.recoveredBy) book.add(f.recoveredBy, 'fum.rec');
    } else {
      const lp = st.lastPlay;
      if (lp && lp.reached && lp.id && f.linked === lp.id && lp.off === prevOff) {
        if (lp.fdKey) book.team(lp.off, lp.fdKey, -1);
        if (lp.convKey) book.team(lp.off, lp.convKey, -1);
      }
      if (f.fumbledBy) book.add(f.fumbledBy, 'fum.lost');
      book.team(prevOff || F.other(team), 'to.fum'); book.team(team, 'def.fr');
      if (f.recoveredBy) { book.add(f.recoveredBy, 'def.fr'); if (f.returnYards) book.add(f.recoveredBy, 'def.fryds', f.returnYards); }
    }
  } else if (reason === 'downs') {
    book.team(prevOff || F.other(team), 'to.downs');
  }

  st.awaitingPossession = null;
  st.awaitingTry = null;
  if (f.retained) {          // offense recovered its own fumble: same drive, same down & distance
    st.pos = spot;
    return f;
  }
  st.offense = team;
  st.pos = spot;
  setFirstDown(st, team, spot);
  return f;
}

// ---------- penalty ----------
/**
 * Where a penalty leaves the ball, with the half-the-distance rule.
 *   offenseTeam   = team that has the ball          penalizedTeam = team that committed the foul
 * An offensive foul moves the ball toward the offense's OWN goal; a defensive foul moves it toward
 * the goal the offense attacks. (The old version always assumed the offense was the offender.)
 */
export function suggestPenalty(foulKey, spot, offenseTeam, penalizedTeam = offenseTeam, yardsOverride = null) {
  const foul = FOULS[foulKey] || { yards: 5, half: true };
  const base = yardsOverride != null ? yardsOverride : foul.yards;
  const onOffense = penalizedTeam === offenseTeam;
  const moveDir = onOffense ? -F.dir(offenseTeam) : F.dir(offenseTeam);
  const room = onOffense ? F.yardsFromOwnGoal(offenseTeam, spot) : F.yardsToGoal(offenseTeam, spot);
  let yards = base;
  if (foul.half !== false && base > room / 2) {
    yards = RULES.halfDistanceRounding === 'ceil' ? Math.ceil(room / 2) : Math.floor(room / 2);
  }
  const newSpot = F.clamp(spot + moveDir * yards);
  return {
    foulKey, yards, newSpot, halfApplied: yards !== base,
    autoFirst: !!foul.autoFirst, lossOfDown: !!foul.lossOfDown,
  };
}

function applyPenalty(ev, st, book, roster) {
  const f = { ...ev };
  const off = st.offense;
  const players = {};
  for (const side of ['US', 'OPP']) {
    const v = ev.players ? ev.players[side] : null;
    players[side] = v == null || v === '' ? null : resolveRef(typeof v === 'object' ? v : { team: side, num: v }, roster);
  }
  f.offenders = players;

  if (ev.offsetting || ev.team === 'BOTH') {
    for (const side of ['US', 'OPP']) if (players[side]) book.add(players[side], 'pen.offset');
    f.offsetting = true;
    return f;
  }
  const team = ev.team;
  assertTeam(team, 'penalty');
  if (ev.accepted === false) {
    book.team(team, 'pen.declined');
    if (players[team]) book.add(players[team], 'pen.declined');
    return f;
  }

  const info = FOULS[ev.foul] || { yards: 5 };
  const from = ev.from ?? st.pos;
  assertSpot(ev.from, 'penalty.from');
  assertSpot(ev.to, 'penalty.to');
  let to = ev.to;
  if (to == null) {
    to = off
      ? suggestPenalty(ev.foul, from, off, team, ev.yards ?? null).newSpot
      : F.clamp(from + (ev.yards ?? info.yards ?? 0) * F.dir(team));
  }
  const yds = Math.abs(to - from);

  book.team(team, 'pen.n'); book.team(team, 'pen.yds', yds);
  // only the offending side's player is charged (the old code bumped BOTH teams' counts)
  if (players[team]) { book.add(players[team], 'pen.n'); book.add(players[team], 'pen.yds', yds); }

  st.pos = to;
  if (off) {
    if (team !== off) {
      // defensive foul: automatic first down, or a first down if the yardage reaches the line to gain
      const reached = off === 'US' ? to >= st.ltg : to <= st.ltg;
      if ((ev.autoFirst ?? info.autoFirst) || reached) {
        setFirstDown(st, off, to);
        book.team(off, 'fd.pen');
      }
    } else if (ev.lossOfDown ?? info.lossOfDown) {
      st.down += 1;
      afterDownAdvance(st);
    }
  }
  return { ...f, from, to, yards: yds };
}

// ---------- main replay ----------
const SCORE_TITLE = { fg: 'Field Goal', safety: 'Safety' };
const POSS_TITLE = {
  kickoff: 'Kickoff', onside: 'Onside Kick', free_kick: 'Free Kick', punt: 'Punt',
  interception: 'Interception', fumble: 'Fumble Recovery', downs: 'Turnover on Downs',
  missed_fg: 'Missed Field Goal', blocked_fg: 'Blocked Field Goal', blocked_punt: 'Blocked Punt',
  ot: 'Overtime Possession',
};

export function replay(setup, events) {
  events = events || [];
  const usRoster = (setup.roster || []).filter(r => r.active !== false);
  const oppRoster = setup.oppRoster || [];
  const roster = [
    ...usRoster.map(r => ({ ...r, _side: 'US' })),
    ...oppRoster.map(r => ({ ...r, _side: 'OPP' })),
  ];
  const teams = setup.teams || {};
  const names = {
    US: ((teams.US && (teams.US.short || teams.US.name)) || 'US'),
    OPP: ((teams.OPP && (teams.OPP.short || teams.OPP.name)) || 'OPP'),
  };
  const book = new StatBook();

  // Pre-register active US roster players so they appear in the box score even with no stats.
  for (const r of roster) {
    if (r._side !== 'US') continue;
    book.player({ key: `US:${r.id}`, team: 'US', num: Number(r.wornNumber), name: r.displayName, id: r.id });
  }

  const st = newState(setup);
  const entries = [];
  const warnings = [];
  const drives = [];
  let currentDrive = null;
  let prevElapsed = null;
  const readings = [];            // every clock the scorer entered (or the running clock stamped), by position in the log

  // Pre-scan: explicit voids, plus plays wiped out by a penalty (negates / negatesPrev).
  const ids = events.map((ev, i) => ev.id || `e${i}`);
  const voided = new Set();
  const nullified = new Set();
  events.forEach((ev, i) => {
    if (ev.type === 'void' && ev.target) voided.add(ev.target);
  });
  events.forEach((ev, i) => {
    if (ev.type !== 'penalty' || voided.has(ids[i])) return;
    (ev.negates || []).forEach(t => nullified.add(t));
    if (ev.negatesPrev) {
      for (let j = i - 1; j >= 0; j--) {
        if (events[j].type === 'play' && !voided.has(ids[j]) && !nullified.has(ids[j])) { nullified.add(ids[j]); break; }
      }
    }
  });

  function finishDrive() {
    if (!currentDrive) return;
    if (!currentDrive.hadReading) currentDrive.topEstimated = true;
    drives.push(currentDrive);
    currentDrive = null;
  }
  function startDrive(team) {
    finishDrive();
    currentDrive = { team, top: 0, topEstimated: false, hadReading: false };
  }
  // Time of possession from clock readings. Uses ELAPSED game time (quarter-aware) — the old
  // version compared bare seconds-remaining, so a drive spanning a quarter lost its time.
  function noteClock(ev) {
    if (!ev.clock) return;
    if (ev.clock.q >= 1 && ev.clock.q <= 4 && Number.isFinite(ev.clock.seconds)) readings.push({ at: entries.length, q: ev.clock.q, sec: ev.clock.seconds });
    st.clock = ev.clock;
    if (ev.clock.q) st.quarter = ev.clock.q;
    const el = elapsedAt(ev.clock);
    if (el == null) return;
    if (currentDrive && prevElapsed != null) {
      currentDrive.top += Math.max(0, el - prevElapsed);
      currentDrive.hadReading = true;
    }
    prevElapsed = el;
  }

  const cx = { st, names, prose: { showTacklers: true } };

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const id = ids[i];

    if (ev.type === 'void') continue;
    if (voided.has(id)) continue;
    if (nullified.has(id)) {
      entries.push({ id, type: 'play', title: 'No Play', text: 'Play nullified by penalty.', nullified: true, needsClock: false, clock: st.clock || null });
      continue;
    }

    try {
      noteClock(ev);
      syncTimeouts(st);
      if (st.awaitingTry && !['try', 'clock', 'quarter', 'timeout', 'void'].includes(ev.type)) {
        warnings.push({ id, level: 'warn', message: `Logged a ${ev.type} while a try was pending — PAT skipped?` });
      }
      const entry = { id, type: ev.type, needsClock: false };
      if (['play', 'score', 'possession', 'penalty'].includes(ev.type)) st.inches = false;
      if (!['possession', 'clock', 'timeout', 'bigplay'].includes(ev.type)) st.lastPlay = null;

      if (ev.type === 'play') {
        const f = applyPlay(ev, st, book, roster);
        if (st.lastPlay) st.lastPlay.id = id;
        entry.gain = f.gain;
        entry.big = detectBig(f);
        if (entry.big.length) book.team(f.off, 'big');
        entry.title = TITLE[f.kind] ? TITLE[f.kind](f.gain, f.completed) : 'Play';
        if (entry.big.length) entry.title = `Big Play: ${entry.big[0]}`;
        entry.text = P.playText(cx, f);
        entry.needsClock = !ev.clock && (st.down === 1 || entry.big.length > 0);
        if (f.kind === 'tackle') warnings.push({ id, level: 'info', message: 'Defense-only entry logged' });
      } else if (ev.type === 'score') {
        const f = applyScore(ev, st, book, roster);
        entry.big = detectBig(f);
        entry.title = SCORE_TITLE[f.type] || 'Touchdown';
        entry.text = P.scoreText(cx, f);
        entry.needsClock = !ev.clock;
      } else if (ev.type === 'try') {
        const f = applyTry(ev, st, book, roster);
        entry.title = f.tryType === 'kick' ? 'Extra Point' : '2-Point Try';
        entry.text = P.tryText(cx, f);
      } else if (ev.type === 'possession') {
        const f = applyPossession(ev, st, book, roster);
        if (!f.retained) startDrive(f.offense);
        entry.big = detectBig(f);
        if (entry.big.length) book.team(f.offense, 'big');
        entry.title = POSS_TITLE[f.reason] || 'Possession';
        if (entry.big.length) entry.title = `Big Play: ${entry.big[0]}`;
        entry.text = P.possessionText(cx, f);
        entry.needsClock = !ev.clock;
      } else if (ev.type === 'penalty') {
        const f = applyPenalty(ev, st, book, roster);
        entry.title = f.offsetting ? 'Offsetting Penalties' : ev.accepted === false ? 'Penalty Declined' : 'Penalty';
        entry.text = P.penaltyText(cx, f);
      } else if (ev.type === 'bigplay') {
        const meta = BIG_TYPES[ev.bigType] || { label: 'Big Play' };
        const player = resolveRef(ev.player, roster);
        if (meta.credit && player) book.add(player, meta.credit);
        entry.title = `Big Play: ${meta.label}`;
        entry.text = P.bigPlayText(cx, { label: meta.label, player, note: ev.note });
      } else if (ev.type === 'clock') {
        continue;
      } else if (ev.type === 'quarter') {
        st.quarter = ev.q;
        syncTimeouts(st);
        // second half opens with a kickoff: the team that kicked to start the game receives
        if (ev.q === 3 && setup.openingKick) {
          st.awaitingTry = null;
          st.awaitingPossession = { reason: 'kickoff', suggestedOffense: setup.openingKick };
        }
        // overtime has no kickoffs: each series starts at the opponent's 25 (the coin toss decides who goes first)
        if (ev.q >= 5) { st.awaitingTry = null; st.awaitingPossession = { reason: 'ot', suggestedOffense: null }; }
        continue;
      } else if (ev.type === 'timeout') {
        const t = ev.team === 'OPP' ? 'OPP' : 'US';
        syncTimeouts(st);
        if (st.timeouts[t] <= 0) warnings.push({ id, level: 'warn', message: `${names[t]} had no timeouts left` });
        st.timeouts[t] = Math.max(0, st.timeouts[t] - 1);
        book.team(t, 'timeouts');
        entry.title = 'Timeout';
        entry.team = t;
        entry.text = P.timeoutText(cx, { team: t, left: st.timeouts[t] });
      } else if (ev.type === 'final') {
        st.awaitingPossession = null;
        st.awaitingTry = null;
        st.final = true;
        continue;
      } else {
        warnings.push({ id, level: 'warn', message: `Unknown event type: ${ev.type}` });
        continue;
      }

      // in overtime a score is followed by the other team's series from the 25, never a kickoff
      if (st.quarter >= 5 && st.awaitingPossession && ['kickoff', 'free_kick'].includes(st.awaitingPossession.reason)) st.awaitingPossession.reason = 'ot';
      entry.clock = st.clock || null;
      entry.ownClock = !!ev.clock;
      entry.q = st.quarter;
      entries.push(entry);
    } catch (e) {
      warnings.push({ id, level: 'warn', message: `Could not apply event: ${e.message}` });
    }
  }

  finishDrive();
  estimateClocks(entries, readings);
  const stats = finalize(book, drives);
  return { st, entries, warnings, stats, drives, names, roster, byQuarter: st.byQ, score: st.score };
}

// ---------- preview (compute what an event would produce) ----------
export function preview(setup, events, extraEvent) {
  const before = replay(setup, events);
  const after = replay(setup, [...events, extraEvent]);
  const entry = after.entries[after.entries.length - 1] || null;
  return { entry, before, after };
}
