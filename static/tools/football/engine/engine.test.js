// Run with:  node --test static/tools/football/engine/
// No dependencies — uses Node's built-in test runner.

import test from 'node:test';
import assert from 'node:assert/strict';
import { replay, preview, suggestPenalty, us, opp, clk, field as F } from './engine.js';
import { testSetup } from './test-teams.js';

const setup = testSetup();
const poss = (offense, spot, extra = {}) => ({ type: 'possession', reason: 'other', offense, spot, ...extra });
const play = (kind, extra = {}) => ({ type: 'play', kind, ...extra });
const last = g => g.entries[g.entries.length - 1];
const P = (g, key) => g.stats.players.find(p => p.key === key);

// ---------- 1: exact prose on a simple run ----------
test('typical run: exact prose, title, down & distance, stat', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 38)),
    play('run', { carrier: us(10), spot: F.pos('OPP', 35) }),
  ]);
  const e = last(g);
  assert.equal(e.title, 'Short Run');
  assert.equal(e.text, "Love Ridden - #10 Darion Brown 3 yard rush, ball on Pfenex's 35. 2nd & 7.");
  assert.equal(P(g, 'US:darion-brown').s['rush.yds'], 3);
});

// ---------- 2: defense-only tackle flagged as TFL big play ----------
test('opponent run then defense-only tackle becomes a TFL big play', () => {
  const g = replay(setup, [
    poss('OPP', F.pos('OPP', 39)),
    play('run', { carrier: opp(12, 'First Last'), spot: F.pos('OPP', 42) }),
    play('tackle', { tackles: [us(13)], spot: F.pos('OPP', 35) }),
  ]);
    assert.equal(g.entries[1].text, "Pfenex - #12 First Last 3 yard rush, Pfenex ball on its own 42. 2nd & 7.");
  const e = last(g);
  assert.equal(e.gain, -7);
  assert.deepEqual(e.big, ['Tackle for Loss']);
  assert.equal(e.title, 'Big Play: Tackle for Loss');
  const garner = P(g, 'US:jadavian-garner').s;
  assert.equal(garner['def.tfl'], 1);
  assert.equal(garner['def.tflyds'], -7);
  assert.equal(garner['def.tkl'], 1);
  assert.ok(g.warnings.some(w => w.level === 'info' && /Defense-only/.test(w.message)));
});

// ---------- 3: 15+ yd plays are big plays; 14 is not. FIX: OPP 16-yd pass goes FORWARD ----------
test('15+ yard offensive plays are auto Big Plays for either team; 14 is not', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 25)),
    play('run', { carrier: us(10), spot: F.pos('US', 39) }),
    play('pass', { passer: us(7), receiver: us(11), completed: true, spot: F.pos('US', 39) + 15 }),
    poss('OPP', F.pos('OPP', 30)),
    // 16-yard GAIN: opponent's own 30 → own 46 (= stored 54)
    play('pass', { passer: opp(5), receiver: opp(80), completed: true, spot: F.pos('OPP', 46) }),
  ]);
  assert.deepEqual(g.entries[1].big, []);
  assert.deepEqual(g.entries[2].big, ['15-Yard Pass']);
  assert.equal(g.entries[2].title, 'Big Play: 15-Yard Pass');
  assert.deepEqual(g.entries[4].big, ['16-Yard Pass']);
  assert.equal(g.entries[4].title, 'Big Play: 16-Yard Pass');
});

// ---------- 4: first down resets the chains; 3rd-down conversions counted ----------
test('first down resets chains; 3rd-down conversion is counted', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 25)),
    play('run', { carrier: us(10), spot: F.pos('US', 30) }),
    play('run', { carrier: us(10), spot: F.pos('US', 33) }),
    play('run', { carrier: us(10), spot: F.pos('US', 40) }),
  ]);
  const t = g.stats.teams.US;
  assert.equal(t['third.att'], 1);
  assert.equal(t['third.conv'], 1);
  assert.equal(g.st.down, 1);
});

// ---------- 5: 45-yard rushing TD; expects a try next ----------
test('score: rushing TD uses typed yards, scores, expects a try', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 45)),
    { type: 'score', team: 'US', scoreType: 'td_rush', carrier: us(10), yards: 45 },
  ]);
  assert.equal(g.st.score.US, 6);
  assert.ok(g.st.awaitingTry && g.st.awaitingTry.team === 'US');
  assert.equal(P(g, 'US:darion-brown').s['pts'], 6);

  const g2 = replay(setup, [
    poss('US', F.pos('OPP', 45)),
    { type: 'score', team: 'US', scoreType: 'td_rush', carrier: us(10), yards: 45 },
    { type: 'try', team: 'US', tryType: 'kick', good: true, kicker: us(3) },
  ]);
  assert.equal(g2.st.score.US, 7);
  assert.equal(g2.st.awaitingTry, null);
});

// ---------- 6: pick-six ----------
test('pick-six scores for the defense and ends the drive', () => {
  const g = replay(setup, [
    poss('OPP', F.pos('OPP', 40)),
    { type: 'score', team: 'US', scoreType: 'td_int_return', returner: us(13), interceptor: us(13), yards: 60 },
  ]);
  assert.equal(g.st.score.US, 6);
  const garner = P(g, 'US:jadavian-garner').s;
  assert.equal(garner['pts'], 6);
  assert.equal(garner['def.inttd'], 1);
});

// ---------- 7: interception possession update ----------
test('interception possession update ends the offense drive', () => {
  const g = replay(setup, [
    poss('OPP', F.pos('OPP', 40)),
    play('pass', { passer: opp(5), receiver: opp(80), completed: false }),
    { type: 'possession', reason: 'interception', offense: 'US', interceptor: us(13), spot: F.pos('US', 45) },
  ]);
  assert.equal(g.st.offense, 'US');
  assert.equal(g.st.pos, 45);
  assert.equal(g.st.down, 1);
  assert.equal(P(g, 'US:jadavian-garner').s['def.int'], 1);
});

// ---------- 8: false start moves back & keeps the down; defensive holding auto-first ----------
test('penalties: false start moves back, keeps down; defensive holding auto first', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    { type: 'penalty', team: 'US', foul: 'false_start', players: { US: 70 } },
  ]);
  assert.equal(g.st.pos, 25);       // moved BACK to own 25
  assert.equal(g.st.down, 1);       // still 1st down (no down consumed)

  const g2 = replay(setup, [
    poss('US', F.pos('US', 30)),
    play('run', { carrier: us(10), spot: F.pos('US', 32) }),  // 2nd & 8
    { type: 'penalty', team: 'OPP', foul: 'defensive_holding' },
  ]);
  assert.equal(g2.st.down, 1);      // auto first
});

// ---------- 9: offsetting / declined penalties ----------
test('offsetting and declined penalties do not move the ball or count in totals', () => {
  const before = replay(setup, [poss('US', F.pos('US', 30))]);
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    { type: 'penalty', team: 'US', foul: 'false_start', offsetting: true },
  ]);
  assert.equal(g.st.pos, before.st.pos);

  const g2 = replay(setup, [
    poss('US', F.pos('US', 30)),
    { type: 'penalty', team: 'US', foul: 'false_start', accepted: false },
  ]);
  assert.equal(g2.st.pos, 30);
});

// ---------- 10: penalty can nullify a previous play ----------
test('a penalty can nullify the previous play', () => {
  const base = [
    poss('US', F.pos('US', 30)),
    play('run', { carrier: us(10), spot: F.pos('US', 40) }),
  ];
  const g1 = replay(setup, base);
  const gainBefore = g1.st.pos;

  const g2 = replay(setup, [
    ...base,
    { type: 'void', target: 'e1' },   // the run is event index 1
  ]);
  assert.notEqual(g2.st.pos, gainBefore);
  assert.equal(P(g2, 'US:darion-brown').s['rush.yds'], undefined);
});

// ---------- 11: failed 4th down waits for possession update ----------
test('failed 4th down waits for a Possession Update, flips at same spot', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    play('run', { carrier: us(10), spot: F.pos('US', 33) }),
    play('run', { carrier: us(10), spot: F.pos('US', 36) }),
    play('run', { carrier: us(10), spot: F.pos('US', 38) }),   // now 4th & 2
    play('run', { carrier: us(10), spot: F.pos('US', 39) }),   // 4th-down play fails: 1 yd, short of 40
  ]);
  assert.ok(g.st.awaitingPossession);
  assert.equal(g.st.awaitingPossession.reason, 'downs');
  assert.equal(g.st.pos, 39);
});
// ---------- 12: sack, split credit ----------
test('sack: split credit, QB sacked, big play', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 40)),
    play('sack', { passer: us(7), sackers: [opp(54), opp(55)], spot: F.pos('US', 33) }),
  ]);
  assert.deepEqual(last(g).big, ['Sack']);
  const miller = P(g, 'US:jake-miller').s;
  assert.equal(miller['pass.sacked'], 1);
  assert.equal(miller['pass.sackyds'], 7);
});

// ---------- 13: punt gross/return/net ----------
test('punt: gross from LoS, return yards, net', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    { type: 'possession', reason: 'punt', offense: 'OPP',
      kicker: us(3), returner: opp(2),
      spot: F.pos('OPP', 42) },
  ]);
  const kicker = P(g, 'US:kyle-kicker').s;
  assert.ok(kicker['punt.att'] >= 1);
  assert.ok(kicker['punt.yds'] >= 28);  // 30 → 100-42 = 58; kicker's gross = 58 - 30 = 28
});

// ---------- 14: fumble lost ----------
test('fumble lost: fumbler and recoverer credited', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 40)),
    play('run', {
      carrier: us(10), spot: F.pos('US', 45),
      fumble: { by: us(10), forcedBy: opp(54), recoveredBy: opp(55) },
    }),
  ]);
  const darion = P(g, 'US:darion-brown').s;
  assert.equal(darion['fum.n'], 1);
  assert.equal(darion['fum.lost'], 1);
});

// ---------- 15: TOP from clock readings ----------
test('time of possession from clock readings', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 25)),
    { type: 'clock', clock: clk(1, '12:00') },
    play('run', { carrier: us(10), spot: F.pos('US', 30), clock: clk(1, '11:30') }),
    play('run', { carrier: us(10), spot: F.pos('US', 35), clock: clk(1, '11:00') }),
  ]);
  assert.ok(g.stats.teams.US['top'] > 0);
});

// ---------- 16: drives with no clock readings still flagged ----------
test('drives with no clock fall back to a flagged estimate', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 25)),
    play('run', { carrier: us(10), spot: F.pos('US', 30) }),
  ]);
  // no clock was ever set, so TOP should be 0 or a flagged estimate
  assert.ok(g.stats.teams.US['top'] === undefined || g.stats.teams.US['top'] === 0 || g.stats.teams.US['top.estimated'] === true);
});

// ---------- 17: void and preview ----------
test('void removes an event; preview shows what an entry would produce', () => {
  const base = [
    poss('US', F.pos('US', 25)),
    play('run', { carrier: us(10), spot: F.pos('US', 32) }),
  ];
  const g = replay(setup, [...base, { type: 'void', target: 'e1' }]);
  assert.equal(g.entries.length, 1);  // only the possession entry remains

  const p = preview(setup, base, play('run', { carrier: us(10), spot: F.pos('US', 38) }));
  assert.ok(p.entry);
  assert.equal(p.entry.type, 'play');
});

// ---------- 18: manual big play credits the right counter ----------
test('manual big play attaches and credits non-derived stats once', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    { type: 'bigplay', bigType: 'pbu', player: us(13), note: 'breakup on 3rd down' },
  ]);
  assert.equal(P(g, 'US:jadavian-garner').s['def.pbu'], 1);
  assert.equal(g.entries[1].title, 'Big Play: Pass Breakup');
});

// ---------- 19: suggestPenalty half-the-distance ----------
test('suggestPenalty applies half-the-distance near the goal line', () => {
  const r = suggestPenalty('holding', 8, 'US');  // US at own 8, 10-yd holding
  assert.equal(r.halfApplied, true);
  assert.equal(r.newSpot, 4);
});

// ---------- 20: warnings not crashes ----------
test('problems are warnings, not crashes', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    { type: 'nonsense_event' },
  ]);
  assert.ok(g.warnings.length > 0);
  assert.equal(g.entries.length, 1);
});

// ---------- 21: NEW — blocked punt ----------
test('blocked punt: no crash, credited to blocker, ball to recovering team', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    { type: 'possession', reason: 'blocked_punt', offense: 'OPP',
      kickingTeam: 'US', blockedBy: us(13), spot: F.pos('US', 20) },
  ]);
  assert.equal(g.st.offense, 'OPP');
  assert.equal(P(g, 'US:jadavian-garner').s['def.blk'], 1);
  assert.ok(last(g).big.includes('Blocked Punt'));
});

// ---------- 22: NEW — safety ----------
test('safety: 2 points to the defense, free kick next', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 5)),
    { type: 'score', team: 'OPP', scoreType: 'safety' },
  ]);
  assert.equal(g.st.score.OPP, 2);
  assert.ok(g.st.awaitingPossession && g.st.awaitingPossession.reason === 'free_kick');
});

// ---------- 23: NEW — 2-point try ----------
test('2-point try: successful run adds 2 to the score', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 20)),
    { type: 'score', team: 'US', scoreType: 'td_rush', carrier: us(10), yards: 20 },
    { type: 'try', team: 'US', tryType: 'run', good: true, carrier: us(10) },
  ]);
  assert.equal(g.st.score.US, 8);
  assert.equal(P(g, 'US:darion-brown').s['two.made'], 1);
});

// ---------- 24: NEW — blocked field goal ----------
test('blocked field goal: no score, ball to defense, blocker credited', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 25)),
    { type: 'possession', reason: 'blocked_fg', offense: 'OPP',
      kickingTeam: 'US', blockedBy: us(13), spot: F.pos('US', 35) },
  ]);
  assert.equal(g.st.score.US, 0);
  assert.equal(g.st.score.OPP, 0);
  assert.equal(g.st.offense, 'OPP');
  assert.equal(P(g, 'US:jadavian-garner').s['def.blk'], 1);
});
// ---------- 25: NEW — no roster: US players fall back to number-only ----------
test('no roster: US players fall back to number-only, like the opponent', () => {
  const noRoster = { teams: setup.teams, openingKick: 'OPP' };
  const g = replay(noRoster, [
    poss('US', F.pos('US', 25)),
    play('run', { carrier: us(10), spot: F.pos('US', 30) }),
  ]);
    const e = last(g);
  assert.equal(e.title, 'Medium Run');
  assert.equal(e.text, "Love Ridden - #10 5 yard rush, ball on own 30. 2nd & 5.");
  const p = g.stats.players.find(pp => pp.key === 'US:#10');
  assert.ok(p, 'US:#10 player should exist');
  assert.equal(p.s['rush.yds'], 5);
  assert.equal(p.name, '');

  // Opponent stays identical to before.
  const g2 = replay(noRoster, [
    poss('OPP', F.pos('OPP', 30)),
    play('run', { carrier: opp(22, 'Some Kid'), spot: F.pos('OPP', 34) }),
  ]);
    assert.equal(last(g2).text, "Pfenex - #22 Some Kid 4 yard rush, Pfenex ball on its own 34. 2nd & 6.");
});
// ---------- 26: broken spots are rejected ----------
test('spot: 105 and spot: -5 are rejected with a warning, event not applied', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    play('run', { carrier: us(10), spot: 105 }),
  ]);
  assert.equal(g.entries.length, 1);                 // only the possession entry
  assert.ok(g.warnings.some(w => /play\.spot 105 out of bounds/.test(w.message)));

  const g2 = replay(setup, [
    poss('US', F.pos('US', 30)),
    play('run', { carrier: us(10), spot: -5 }),
  ]);
  assert.equal(g2.entries.length, 1);
  assert.ok(g2.warnings.some(w => /play\.spot -5 out of bounds/.test(w.message)));
});

// ---------- 27: 50 yard line accepted both ways ----------
test('50 yard line is identical via US side, OPP side, or raw', () => {
  assert.equal(F.pos('US', 50), 50);
  assert.equal(F.pos('OPP', 50), 50);
  assert.equal(50, 50);
  const g = replay(setup, [
    poss('US', F.pos('US', 45)),
    play('run', { carrier: us(10), spot: F.pos('US', 50) }),   // via US-side 50
  ]);
  assert.equal(g.st.pos, 50);
});

// ---------- 28: PAT skip warns ----------
test('logging a play while a try is pending warns (PAT skipped?)', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 20)),
    { type: 'score', team: 'US', scoreType: 'td_rush', carrier: us(10), yards: 20 },
    play('run', { carrier: us(2), spot: F.pos('US', 25) }),  // logged a play instead of a try
  ]);
  assert.ok(g.warnings.some(w => /PAT skipped/.test(w.message)));
});

// ---------- 29: the Pfenex roster exists and is complete ----------
test('both test rosters have 28 players with unique numbers', async () => {
  const { LOVE_RIDDEN_ANGELS, PFENEX_FINANCIAL_GROUP } = await import('./test-teams.js');
  for (const team of [LOVE_RIDDEN_ANGELS, PFENEX_FINANCIAL_GROUP]) {
    assert.equal(team.roster.length, 28);
    const nums = new Set(team.roster.map(r => r.wornNumber));
    assert.equal(nums.size, 28, `${team.name} has duplicate numbers`);
  }
});
// =====================================================================
// Universality / football-logic regression tests (added in the logic audit)
// =====================================================================
const T = (g, side) => g.stats.teams[side];

test('AUDIT: a mid-game initialScore is copied, not mutated by replay (score used to inflate every render)', () => {
  const s = { ...setup, initialPossession: 'US', initialSpot: 30, initialScore: { US: 7, OPP: 0 } };
  const ev = [{ type: 'score', team: 'US', scoreType: 'fg', kicker: us(3), distance: 40 }];
  replay(s, ev); replay(s, ev);
  assert.equal(replay(s, ev).st.score.US, 10);
  assert.equal(s.initialScore.US, 7);
});

test('AUDIT: missed field goal scores nothing, credits the attempt, and hands the ball over', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 20)),
    { type: 'score', team: 'US', scoreType: 'fg', kicker: us(3), distance: 37, missed: true },
  ]);
  assert.equal(g.st.score.US, 0);
  assert.equal(P(g, 'US:kyle-kicker').s['kick.fga'], 1);
  assert.equal(P(g, 'US:kyle-kicker').s['kick.fgm'], undefined);
  assert.equal(g.st.awaitingPossession.reason, 'missed_fg');
  assert.equal(g.st.awaitingPossession.suggestedOffense, 'OPP');
});

test('AUDIT: safety is credited once, to the scoring (defensive) team, with a safety stat not a tackle', () => {
  const g = replay(setup, [
    poss('OPP', F.pos('OPP', 4)),
    { type: 'score', team: 'US', scoreType: 'safety', causedBy: us(13) },
  ]);
  assert.equal(g.st.score.US, 2);
  assert.equal(T(g, 'US').safety, 1);
  assert.equal(T(g, 'OPP').safety, undefined);
  assert.equal(P(g, 'US:jadavian-garner').s['def.safety'], 1);
  assert.equal(P(g, 'US:jadavian-garner').s['def.tkl'], undefined);
  // the team that gave up the safety free-kicks, so the SCORING team receives
  assert.equal(g.st.awaitingPossession.suggestedOffense, 'US');
});

test('AUDIT: points are tracked per quarter', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 10), { clock: clk(1, '5:00') }),
    { type: 'score', team: 'US', scoreType: 'td_rush', carrier: us(10), yards: 10, clock: clk(1, '4:40') },
    { type: 'try', team: 'US', tryType: 'kick', kicker: us(3), good: true },
    { type: 'possession', reason: 'kickoff', offense: 'OPP', spot: F.pos('OPP', 25), clock: clk(2, '12:00') },
    { type: 'score', team: 'OPP', scoreType: 'fg', kicker: opp(8), distance: 30, clock: clk(2, '9:00') },
  ]);
  assert.deepEqual(g.byQuarter.US, [7, 0, 0, 0, 0]);
  assert.deepEqual(g.byQuarter.OPP, [0, 3, 0, 0, 0]);
});

test('AUDIT: tackles named on a normal run/pass are credited (they were silently dropped)', () => {
  const g = replay(setup, [
    poss('OPP', F.pos('OPP', 30)),
    play('run', { carrier: opp(22), spot: F.pos('OPP', 35), tackles: [us(13)] }),                // OPP own 30 → own 35: a 5-yard gain
  ]);
  const gar = P(g, 'US:jadavian-garner').s;
  assert.equal(gar['def.tkl'], 1);
  assert.equal(gar['def.tfl'], undefined);                                                       // a gain is not a TFL
  const g2 = replay(setup, [
    poss('OPP', F.pos('OPP', 30)),
    play('run', { carrier: opp(22), spot: F.pos('OPP', 27), tackles: [us(13), us(10)] }),         // OPP own 30 → own 27: a 3-yard loss, two tacklers
  ]);
  assert.equal(P(g2, 'US:jadavian-garner').s['def.ast'], 1);
  assert.equal(P(g2, 'US:jadavian-garner').s['def.tfl'], 0.5);
  assert.equal(P(g2, 'US:darion-brown').s['def.tflyds'], -1.5);
  assert.equal(T(g2, 'US')['def.tfl'], 1);
});

test('AUDIT: a sack is not a pass attempt and not passing yardage, but is a play and total yards', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    play('sack', { passer: us(7), sackers: [opp(90)], spot: F.pos('US', 24) }),
  ]);
  assert.equal(P(g, 'US:jake-miller').s['pass.att'], undefined);
  assert.equal(P(g, 'US:jake-miller').s['pass.sackyds'], 6);
  assert.equal(T(g, 'US')['pass.att'], undefined);
  assert.equal(T(g, 'US').plays, 1);
  assert.equal(T(g, 'US').yds, -6);
  assert.equal(T(g, 'OPP')['def.sacks'], 1);
});

test('NCAA: a kneel is a TEAM rush (the QB is not charged); defense-only tackle credits the OFFENSE a play and the yards', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    play('kneel', { passer: us(7), spot: F.pos('US', 29) }),
  ]);
  assert.equal(T(g, 'US')['rush.att'], 1);
  assert.equal(T(g, 'US')['rush.yds'], -1);
  assert.equal(P(g, 'US:jake-miller').s['rush.att'], undefined);
  assert.equal(P(g, 'US:jake-miller').s['rush.yds'], undefined);
  const g2 = replay(setup, [
    poss('OPP', F.pos('OPP', 40)),
    play('tackle', { tackles: [us(13)], spot: F.pos('OPP', 34) }),   // OPP own 40 → own 34: a 6-yard loss
  ]);
  assert.equal(T(g2, 'OPP').plays, 1);
  assert.equal(T(g2, 'OPP').yds, -6);
  assert.equal(T(g2, 'US').plays, undefined);
});

test('AUDIT: first downs are all counted (3rd/4th-down conversions used to vanish from fd.total) and split rush/pass', () => {
  const g = replay(setup, [
    poss('US', 25),
    play('run', { carrier: us(10), spot: 28 }),
    play('run', { carrier: us(10), spot: 30 }),
    play('pass', { passer: us(7), receiver: us(11), completed: true, spot: 36 }),   // converts on 3rd down
    play('run', { carrier: us(10), spot: 48 }),                                        // 1st down by rush
  ]);
  assert.equal(T(g, 'US')['fd.pass'], 1);
  assert.equal(T(g, 'US')['fd.rush'], 1);
  assert.equal(T(g, 'US')['fd.total'], 2);
  assert.equal(T(g, 'US')['third.conv'], 1);
  assert.equal(T(g, 'US').ypp, 5.8);   // 23 yards / 4 plays = 5.75, shown to one decimal (ypp used to be missing: team yds was never summed)
});

test('AUDIT: a touchdown on 3rd down is a 3rd-down conversion and the team rushing totals include it', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 20)),
    play('run', { carrier: us(10), spot: F.pos('OPP', 18) }),
    play('run', { carrier: us(10), spot: F.pos('OPP', 17) }),
    { type: 'score', team: 'US', scoreType: 'td_rush', carrier: us(10), yards: 17 },
  ]);
  assert.equal(T(g, 'US')['third.att'], 1);
  assert.equal(T(g, 'US')['third.conv'], 1);
  assert.equal(T(g, 'US')['rush.yds'], 20);
  assert.equal(T(g, 'US')['rush.td'], 1);
  assert.equal(T(g, 'US').plays, 3);
  assert.equal(P(g, 'US:darion-brown').s['rush.td'], 1);
});

test('AUDIT: TD pass credits the receiver even when no passer was entered; team passing totals include it', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 30)),
    { type: 'score', team: 'US', scoreType: 'td_pass', receiver: us(11), yards: 30 },
  ]);
  assert.equal(P(g, 'US:cole-reed').s['rec.td'], 1);
  assert.equal(P(g, 'US:cole-reed').s.pts, 6);
  assert.equal(T(g, 'US')['pass.yds'], 30);
  assert.equal(T(g, 'US')['pass.td'], 1);
});

test('AUDIT: pick-six credits the interception, return yards and the thrower; the offense gets the attempt + turnover', () => {
  const g = replay(setup, [
    poss('OPP', F.pos('OPP', 40)),
    { type: 'score', team: 'US', scoreType: 'td_int_return', returner: us(13), passer: opp(7), yards: 55 },
  ]);
  assert.equal(P(g, 'US:jadavian-garner').s['def.int'], 1);
  assert.equal(P(g, 'US:jadavian-garner').s['def.intyds'], 55);
  assert.equal(P(g, 'OPP:#7').s['pass.int'], 1);
  assert.equal(T(g, 'OPP')['to.int'], 1);
  assert.equal(T(g, 'OPP').plays, 1);
  assert.equal(T(g, 'OPP')['pass.att'], 1);
});

test('AUDIT: UI try type "rush" behaves like "run" (2 pts, credited, correct prose)', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 20)),
    { type: 'score', team: 'US', scoreType: 'td_rush', carrier: us(10), yards: 20 },
    { type: 'try', team: 'US', tryType: 'rush', good: true, carrier: us(10) },
  ]);
  assert.equal(g.st.score.US, 8);
  assert.equal(P(g, 'US:darion-brown').s['two.att'], 1);
  assert.equal(P(g, 'US:darion-brown').s.pts, 8);
  assert.match(last(g).text, /2-point|rush good for 2/);
  assert.equal(T(g, 'US')['two.att'], 1);
});

test('AUDIT: extra-point attempts are counted whether good or not', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 5)),
    { type: 'score', team: 'US', scoreType: 'td_rush', carrier: us(10), yards: 5 },
    { type: 'try', team: 'US', tryType: 'kick', kicker: us(3), good: false },
  ]);
  assert.equal(T(g, 'US')['xp.att'], 1);
  assert.equal(T(g, 'US')['xp.made'], undefined);
  assert.equal(P(g, 'US:kyle-kicker').s['kick.xpa'], 1);
  assert.equal(g.st.score.US, 6);
});

test('AUDIT: punt gross/return come from the entered distance + return yards, not the final spot', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    { type: 'possession', reason: 'punt', offense: 'OPP', kicker: us(3), returner: opp(2),
      distance: 40, returnYards: 8, spot: F.pos('US', 62) },
  ]);
  const k = P(g, 'US:kyle-kicker').s;
  assert.equal(k['punt.yds'], 40);                 // not |spot - LoS| = 32 (which hid the return)
  assert.equal(P(g, 'OPP:#2').s['pr.yds'], 8);     // return yards used to be dropped entirely
  assert.equal(T(g, 'US')['punt.att'], 1);
  assert.equal(T(g, 'US')['punt.net'], 32);
});

test('AUDIT: team punt stats exist even when no kicker is entered; in-20 and touchback tracked', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 45)),
    { type: 'possession', reason: 'punt', offense: 'OPP', distance: 30, spot: F.pos('OPP', 15), fairCatch: true },
  ]);
  assert.equal(T(g, 'US')['punt.att'], 1);
  assert.equal(T(g, 'US')['punt.in20'], 1);
  const g2 = replay(setup, [
    poss('US', F.pos('OPP', 45)),
    { type: 'possession', reason: 'punt', offense: 'OPP', touchback: true, kicker: us(3) },
  ]);
  assert.equal(T(g2, 'US')['punt.tb'], 1);
  assert.equal(g2.st.pos, 80);   // OPP's own 20
});

test('AUDIT: kickoffs credit the kicker, the returner and team return yardage', () => {
  const g = replay(setup, [
    { type: 'possession', reason: 'kickoff', offense: 'OPP', kickingTeam: 'US', kicker: us(3), returner: opp(2), distance: 58, returnYards: 22, spot: F.pos('OPP', 28) },
  ]);
  assert.equal(P(g, 'US:kyle-kicker').s['kick.ko'], 1);
  assert.equal(P(g, 'US:kyle-kicker').s['kick.koyds'], 58);
  assert.equal(P(g, 'OPP:#2').s['kr.yds'], 22);
  assert.equal(T(g, 'OPP')['kr.att'], 1);
});

test('AUDIT: fumble lost is credited even if the recoverer is left blank', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 40)),
    play('run', { carrier: us(10), spot: F.pos('US', 45) }),
    { type: 'possession', reason: 'fumble', offense: 'OPP', fumbledBy: us(10), forcedBy: opp(54), spot: F.pos('US', 45) },
  ]);
  assert.equal(P(g, 'US:darion-brown').s['fum.lost'], 1);
  assert.equal(P(g, 'OPP:#54').s['def.ff'], 1);
  assert.equal(T(g, 'US')['to.fum'], 1);
  assert.equal(g.st.offense, 'OPP');
});

test('AUDIT: a fumble the offense recovers itself keeps the drive, down and line to gain', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 40)),
    play('run', { carrier: us(10), spot: F.pos('US', 43) }),
    { type: 'possession', reason: 'fumble', offense: 'US', fumbledBy: us(10), recoveredBy: us(7), spot: F.pos('US', 41) },
  ]);
  assert.equal(g.st.offense, 'US');
  assert.equal(g.st.down, 2);
  assert.equal(g.st.pos, 41);
  assert.equal(g.drives.length, 1);
  assert.equal(P(g, 'US:darion-brown').s['fum.n'], 1);
  assert.equal(P(g, 'US:darion-brown').s['fum.lost'], undefined);
  assert.equal(T(g, 'US')['to.fum'], undefined);
});

test('AUDIT: a blocked punt the KICKING team recovers does not flip possession logic or credit the wrong side', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    { type: 'possession', reason: 'blocked_punt', offense: 'US', kicker: us(3), blockedBy: opp(90), recoveredBy: us(7), spot: F.pos('US', 22) },
  ]);
  assert.equal(P(g, 'OPP:#90').s['def.blk'], 1);
  assert.equal(P(g, 'US:kyle-kicker').s['punt.blk'], 1);
});

test('AUDIT: the same logic works for the OPPONENT on offense (no US-only assumptions)', () => {
  // OPP attacks toward pos 0. It starts at pos 65 (its own 35), so moving DOWN in pos is moving forward.
  const g = replay(setup, [
    poss('OPP', 65),
    play('run', { carrier: opp(22), spot: 60 }),                                         // +5
    play('pass', { passer: opp(5), receiver: opp(80), completed: true, spot: 40 }),      // +20: big play and a first down
    { type: 'penalty', team: 'OPP', foul: 'holding', players: { OPP: 71 } },            // offense foul: ball goes BACK toward pos 100
    { type: 'penalty', team: 'US', foul: 'defensive_holding', players: { US: 13 } },    // defense foul: ball goes FORWARD toward pos 0
  ]);
  assert.equal(P(g, 'OPP:#22').s['rush.yds'], 5);
  assert.equal(P(g, 'OPP:#5').s['pass.yds'], 20);
  assert.deepEqual(g.entries[2].big, ['20-Yard Pass']);
  assert.equal(T(g, 'OPP')['fd.pass'], 1);
  assert.equal(P(g, 'OPP:#71').s['pen.yds'], 10);          // pos 40 → 50
  assert.equal(P(g, 'US:jadavian-garner').s['pen.yds'], 10); // NCAA defensive holding: pos 50 → 40, OPP's ball
  assert.equal(g.st.pos, 40);
  assert.equal(g.st.down, 1);
  assert.equal(T(g, 'OPP')['pen.n'], 1);
  assert.equal(T(g, 'US')['pen.n'], 1);
  assert.equal(T(g, 'OPP')['fd.pen'], 1);
});

test('AUDIT: penalty counts are charged to the offending side only (they used to be bumped for both teams)', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    { type: 'penalty', team: 'US', foul: 'false_start', players: { US: 70, OPP: 90 } },
  ]);
  assert.equal(T(g, 'US')['pen.n'], 1);
  assert.equal(T(g, 'OPP')['pen.n'], undefined);
  assert.equal(P(g, 'US:#70').s['pen.n'], 1);
  assert.equal(P(g, 'OPP:#90'), undefined);
});

test('AUDIT: penalties honor the entered start/end yard lines and give a first down when a defensive foul reaches the line to gain', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    play('run', { carrier: us(10), spot: F.pos('US', 31) }),                  // 2nd & 9, line to gain = own 40
    { type: 'penalty', team: 'OPP', foul: 'offside', from: F.pos('US', 31), to: F.pos('US', 41), players: { OPP: 90 } },
  ]);
  assert.equal(g.st.pos, 41);
  assert.equal(g.st.down, 1);
  assert.equal(T(g, 'US')['fd.pen'], 1);
  assert.equal(P(g, 'OPP:#90').s['pen.yds'], 10);
});

test('AUDIT: suggestPenalty moves the ball the right way for defensive fouls, with half-the-distance', () => {
  // US offense at OPP 8: a 15-yard defensive foul is half the distance → OPP 4
  const d = suggestPenalty('roughing_passer', F.pos('OPP', 8), 'US', 'OPP');
  assert.equal(d.newSpot, F.pos('OPP', 4));
  assert.equal(d.halfApplied, true);
  assert.equal(d.autoFirst, true);
  // OPP offense at its own 30 (pos 70): offensive holding moves it toward its OWN goal (pos up to 80)
  const o = suggestPenalty('holding', 70, 'OPP', 'OPP');
  assert.equal(o.newSpot, 80);
  // OPP offense, DEFENSIVE (US) foul: moves toward OPP's goal target (pos down)
  const dd = suggestPenalty('defensive_holding', 70, 'OPP', 'US');
  assert.equal(dd.newSpot, 60);   // NCAA 9-3-4: 10 yards
});

test('AUDIT: a penalty with negatesPrev wipes the previous play and its stats', () => {
  const g = replay(setup, [
    poss('US', 25),
    play('run', { carrier: us(10), spot: 45 }),
    { type: 'penalty', team: 'US', foul: 'holding', from: 25, to: 15, players: { US: 70 }, negatesPrev: true },
  ]);
  assert.equal(g.entries[1].nullified, true);
  assert.equal(P(g, 'US:darion-brown').s['rush.yds'], undefined);
  assert.equal(T(g, 'US').plays, undefined);
  assert.equal(g.st.pos, 15);
  assert.equal(g.st.down, 1);
});

test('AUDIT: time of possession survives a quarter break (clock compared as elapsed time, not bare seconds)', () => {
  const g = replay(setup, [
    poss('US', 30, { clock: clk(1, '3:00') }),
    play('run', { carrier: us(10), spot: 36, clock: clk(1, '0:30') }),
    play('run', { carrier: us(10), spot: 40, clock: clk(2, '10:00') }),
    { type: 'possession', reason: 'punt', offense: 'OPP', kicker: us(3), distance: 40, spot: F.pos('OPP', 20), clock: clk(2, '9:00') },
  ]);
  // 3:00 left in Q1 → 9:00 left in Q2 = 3:00 + 3:00 = 6:00 = 360s
  assert.equal(g.drives[0].top, 360);
  assert.equal(g.drives[0].topEstimated, false);
});

test('AUDIT: no offense yet gives no line to gain, and a play before any possession is a warning, not a crash', () => {
  const g = replay(setup, [play('run', { carrier: us(10), spot: 40 })]);
  assert.equal(g.entries.length, 0);
  assert.ok(g.warnings.some(w => /needs a team/.test(w.message)));
});

test('AUDIT: after a TD + try the kickoff suggestion is the OTHER team (the scoring team kicks)', () => {
  const g = replay(setup, [
    poss('OPP', F.pos('OPP', 20)),
    { type: 'score', team: 'OPP', scoreType: 'td_rush', carrier: opp(22), yards: 20 },
    { type: 'try', team: 'OPP', tryType: 'kick', good: true, kicker: opp(3) },
  ]);
  assert.equal(g.st.score.OPP, 7);
  assert.deepEqual(g.st.awaitingPossession, { reason: 'kickoff', suggestedOffense: 'US' });
});

test('AUDIT: spike is a play that uses a down; its pass-attempt credit is a single config switch', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    play('spike', { passer: us(7) }),
  ]);
  assert.equal(g.st.down, 2);
  assert.equal(T(g, 'US').plays, 1);
  assert.equal(T(g, 'US').yds, 0);
});

test('AUDIT: opponent with no roster prints the jersey number once', () => {
  const g = replay({ ...setup, oppRoster: null }, [poss('OPP', 60), play('run', { carrier: opp(12), spot: 55 })]);
  assert.match(last(g).text, /^Pfenex - #12 5 yard rush/);
  assert.doesNotMatch(last(g).text, /#12 #12/);
});

test('AUDIT: kick and punt return TDs credit the kicker (distance to the catch) and the return yards', () => {
  const g = replay(setup, [
    { type: 'score', team: 'OPP', scoreType: 'td_kick_return', returner: opp(2), kicker: us(3), distance: 63, yards: 103 },
  ]);
  assert.equal(P(g, 'US:kyle-kicker').s['kick.ko'], 1);
  assert.equal(P(g, 'US:kyle-kicker').s['kick.koyds'], 63);
  assert.equal(P(g, 'OPP:#2').s['kr.yds'], 103);        // caught 3 yards deep in the end zone
  const h = replay(setup, [
    poss('US', 30),
    { type: 'score', team: 'OPP', scoreType: 'td_punt_return', returner: opp(2), kicker: us(3), distance: 42, yards: 72 },
  ]);
  assert.equal(P(h, 'US:kyle-kicker').s['punt.yds'], 42);
  assert.equal(T(h, 'US')['punt.att'], 1);
  assert.equal(T(h, 'US')['punt.retyds'], 72);
});

test('NCAA/UIL: kickoff fair catch inside the 25 comes out to the 25; kickoff touchback to the 25, punt touchback to the 20', () => {
  const g = replay(setup, [{ type: 'possession', reason: 'kickoff', offense: 'US', kickingTeam: 'OPP', fairCatch: true, spot: F.pos('US', 12), distance: 53 }]);
  assert.equal(g.st.pos, 25);
  const h = replay(setup, [{ type: 'possession', reason: 'kickoff', offense: 'US', kickingTeam: 'OPP', touchback: true, distance: 65 }]);
  assert.equal(h.st.pos, 25);
  assert.equal(T(h, 'OPP')['kick.yds'], 65);
  const k = replay(setup, [poss('OPP', 40), { type: 'possession', reason: 'punt', offense: 'US', touchback: true }]);
  assert.equal(k.st.pos, 20);
});

test('College/HS convention: a sack is a QB rush for negative yards (and still not a pass attempt)', () => {
  const g = replay(setup, [poss('US', 30), play('sack', { passer: us(7), sackers: [opp(90)], spot: 24 })]);
  const qb = P(g, 'US:jake-miller').s;
  assert.equal(qb['rush.att'], 1);
  assert.equal(qb['rush.yds'], -6);
  assert.equal(qb['pass.att'], undefined);
  assert.equal(T(g, 'US')['rush.yds'], -6);
});

test('Timeouts: three per half, reset at halftime, one per team in overtime', () => {
  const S = testSetup();
  const ev = [
    { type: 'timeout', team: 'US', clock: clk(1, '8:00') },
    { type: 'timeout', team: 'US', clock: clk(2, '1:10') },
    { type: 'timeout', team: 'OPP', clock: clk(2, '0:40') },
  ];
  let g = replay(S, ev);
  assert.deepEqual(g.st.timeouts, { US: 1, OPP: 2 });
  assert.equal(g.entries[0].title, 'Timeout');
  assert.match(g.entries[0].text, /^Timeout, .+ \(2 timeouts left\)\./);
  assert.equal(g.stats.teams.US.timeouts, 2);
  g = replay(S, [...ev, { type: 'quarter', q: 3, clock: clk(3, '12:00') }]);
  assert.deepEqual(g.st.timeouts, { US: 3, OPP: 3 });
  g = replay(S, [...ev, { type: 'quarter', q: 5 }, { type: 'timeout', team: 'OPP' }]);
  assert.deepEqual(g.st.timeouts, { US: 1, OPP: 0 });
  g = replay(S, [...ev, { type: 'timeout', team: 'US' }, { type: 'timeout', team: 'US' }]);
  assert.equal(g.st.timeouts.US, 0);
  assert.ok(g.warnings.some(w => /no timeouts left/.test(w.message)));
});

test('Unannounced foul: only the yardage is known, down rule chosen by the user', () => {
  const S = testSetup();
  const base = [{ type: 'possession', reason: 'other', offense: 'US', spot: 40 }];
  let g = replay(S, [...base, { type: 'penalty', foul: 'unknown', team: 'OPP', accepted: true, from: 40, to: 45, autoFirst: false, lossOfDown: false }]);
  assert.equal(g.st.pos, 45); assert.equal(g.st.down, 1);
  assert.match(last(g).text, /^PENALTY on .+: Foul \(not announced\), 5 yards, accepted\./);
  g = replay(S, [...base, { type: 'play', kind: 'run', carrier: us(22), spot: 42 },
    { type: 'penalty', foul: 'unknown', team: 'US', accepted: true, from: 42, to: 32, autoFirst: false, lossOfDown: true }]);
  assert.equal(g.st.pos, 32); assert.equal(g.st.down, 3);
});

test('A fumble linked to the run it came from says so', () => {
  const S = testSetup();
  const g = replay(S, [{ type: 'possession', reason: 'other', offense: 'US', spot: 30 },
    { type: 'play', kind: 'run', carrier: us(22), spot: 36, id: 'r' },
    { type: 'possession', reason: 'fumble', offense: 'OPP', fumbledBy: us(22), recoveredBy: opp(44), spot: 36, linked: 'r' }]);
  assert.match(last(g).text, /^FUMBLE on the play: #22 .+ fumbles, recovered by #44 for .+\. .+ ball on .+'s 36\. 1st & 10\.$/);
  assert.equal(P(g, g.stats.players.find(p => p.num === 22 && p.team === 'US').key).s['rush.yds'], 6);
});

test('Second half opens with a kickoff to the team that kicked off the game', () => {
  const S = { ...testSetup(), openingKick: 'OPP' };
  const g = replay(S, [{ type: 'possession', reason: 'other', offense: 'OPP', spot: 60 }, { type: 'quarter', q: 3, clock: clk(3, '12:00') }]);
  assert.deepEqual(g.st.awaitingPossession, { reason: 'kickoff', suggestedOffense: 'OPP' });
});

test('Return tacklers get the tackle; the return prose names them', () => {
  const S = testSetup();
  const g = replay(S, [{ type: 'possession', reason: 'kickoff', offense: 'OPP', kicker: us(19), returner: opp(3), catchAt: 95, spot: 72, returnYards: 23, distance: 55, tacklers: [us(34)] }]);
  assert.match(last(g).text, /returned by #3[^,]* for 23 yards \(tackled by #34[^)]*\)\./);
  const t = g.stats.players.find(p => p.team === 'US' && p.num === 34);
  assert.equal(t.s['def.tkl'], 1);
});

test('Overtime: series start at the opponent 25 and a score is followed by the other team\'s series, not a kickoff', () => {
  const S = testSetup();
  let g = replay(S, [{ type: 'possession', reason: 'other', offense: 'US', spot: 50 }, { type: 'quarter', q: 5 }]);
  assert.equal(g.st.awaitingPossession.reason, 'ot');
  g = replay(S, [{ type: 'possession', reason: 'other', offense: 'US', spot: 50 }, { type: 'quarter', q: 5 },
    { type: 'possession', reason: 'ot', offense: 'US', spot: 75 }]);
  assert.equal(g.st.pos, 75); assert.equal(g.st.down, 1);
  assert.match(last(g).text, /^Overtime series\. Love Ridden ball on Pfenex's 25\. 1st & 10\.$/);
  g = replay(S, [{ type: 'possession', reason: 'other', offense: 'US', spot: 50 }, { type: 'quarter', q: 5 },
    { type: 'possession', reason: 'ot', offense: 'US', spot: 75 }, { type: 'score', team: 'US', scoreType: 'td_rush', carrier: us(22), yards: 25 },
    { type: 'try', team: 'US', tryType: 'kick', good: true, kicker: us(3) }]);
  assert.deepEqual(g.st.awaitingPossession, { reason: 'ot', suggestedOffense: 'OPP' });
});

test('A game started from kickoff waits for the opening kickoff (receiving team = the other side)', () => {
  const g = replay({ ...testSetup(), openingKick: 'US' }, []);
  assert.deepEqual(g.st.awaitingPossession, { reason: 'kickoff', suggestedOffense: 'OPP' });
  assert.equal(g.st.offense, null);
});

// ---------- UIL / NCAA stat-manual rules (Dec 2026) ----------
test('NCAA 1-1: a touchdown from scrimmage is a first down, except when the series started goal-to-go', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 40)),
    { type: 'score', team: 'US', scoreType: 'td_rush', carrier: us(22), yards: 60 },
  ]);
  assert.equal(T(g, 'US')['fd.rush'], 1);
  assert.equal(T(g, 'US')['fd.total'], 1);
  const g2 = replay(setup, [
    poss('US', F.pos('OPP', 5)),        // 1st & Goal at the 5
    { type: 'score', team: 'US', scoreType: 'td_pass', passer: us(7), receiver: us(80), yards: 5 },
  ]);
  assert.equal(T(g2, 'US')['fd.pass'], undefined);
  assert.equal(T(g2, 'US')['fd.total'], 0);
});

test('NCAA 1-4: no first down or 3rd-down conversion when the ball is fumbled away on the play', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 30)),
    play('run', { id: 'a', carrier: us(22), spot: F.pos('US', 32) }),
    play('run', { id: 'b', carrier: us(22), spot: F.pos('US', 33) }),
    play('run', { id: 'c', carrier: us(22), spot: F.pos('US', 45) }),     // 3rd & 7: gets there, then fumbles
    { type: 'possession', reason: 'fumble', offense: 'OPP', spot: F.pos('US', 45), linked: 'c', fumbledBy: us(22) },
  ]);
  assert.equal(T(g, 'US')['fd.rush'] ?? 0, 0);
  assert.equal(T(g, 'US')['fd.total'], 0);
  assert.equal(T(g, 'US')['third.att'], 1);
  assert.equal(T(g, 'US')['third.conv'] ?? 0, 0);
  assert.equal(T(g, 'US')['to.fum'], 1);
  assert.equal(g.stats.players.find(p => p.team === 'US' && p.num === 22).s['rush.yds'], 15);   // the rushing yards still count
  // recovered by the offense: the first down stands
  const g2 = replay(setup, [
    poss('US', F.pos('US', 30)),
    play('run', { id: 'a', carrier: us(22), spot: F.pos('US', 45) }),
    { type: 'possession', reason: 'fumble', offense: 'US', spot: F.pos('US', 45), linked: 'a', fumbledBy: us(22) },
  ]);
  assert.equal(T(g2, 'US')['fd.rush'], 1);
});

test('NCAA sec. 12: a spike is a team pass attempt only', () => {
  const g = replay(setup, [poss('US', F.pos('US', 30)), play('spike', { passer: us(7) })]);
  assert.equal(T(g, 'US')['pass.att'], 1);
  assert.equal(P(g, 'US:jake-miller').s['pass.att'], undefined);
});

test('Turnovers are interceptions + fumbles lost, not turnovers on downs', () => {
  const g = replay(setup, [
    poss('US', F.pos('OPP', 40)),
    play('run', { spot: F.pos('OPP', 40) }), play('run', { spot: F.pos('OPP', 40) }),
    play('run', { spot: F.pos('OPP', 40) }), play('run', { spot: F.pos('OPP', 40) }),
    { type: 'possession', reason: 'downs', offense: 'OPP', spot: F.pos('OPP', 40) },
  ]);
  assert.equal(T(g, 'US')['to.downs'], 1);
  assert.equal(T(g, 'US')['to.total'], 0);
});

test('Short by inches: spotted a yard back (one-yard rule), next down reads "& inches"', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 25)),                                  // 1st & 10, line to gain = own 35
    play('run', { carrier: us(22), spot: F.pos('US', 34), inches: true }),
  ]);
  assert.equal(g.st.down, 2);
  assert.equal(F.downAndDistance('US', g.st.down, g.st.pos, g.st.ltg, g.st.inches), '2nd & inches');
  assert.equal(g.stats.players.find(p => p.team === 'US' && p.num === 22).s['rush.yds'], 9);
  assert.match(g.entries[1].text, /2nd & inches/);
  // the next snap clears it
  const g2 = replay(setup, [
    poss('US', F.pos('US', 25)),
    play('run', { spot: F.pos('US', 34), inches: true }),
    play('run', { spot: F.pos('US', 34) }),
  ]);
  assert.equal(F.downAndDistance('US', g2.st.down, g2.st.pos, g2.st.ltg, g2.st.inches), '3rd & 1');
});

test('NCAA penalties: defensive personal fouls give a first down; offensive ones do not', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 25)),
    play('run', { spot: F.pos('US', 27) }),                                  // 2nd & 8
    { type: 'penalty', team: 'OPP', foul: 'face_mask', accepted: true },     // 15 yards + first down
  ]);
  assert.equal(g.st.down, 1);
  assert.equal(T(g, 'US')['fd.pen'], 1);
  const g2 = replay(setup, [
    poss('US', F.pos('US', 25)),
    play('run', { spot: F.pos('US', 27) }),
    { type: 'penalty', team: 'US', foul: 'personal_foul', accepted: true },  // offense: 15 back, replay 2nd down
  ]);
  assert.equal(g2.st.down, 2);
  assert.equal(T(g2, 'US')['fd.pen'], undefined);
  const g3 = replay(setup, [
    poss('US', F.pos('US', 25)),
    { type: 'penalty', team: 'US', foul: 'pass_interference_off', accepted: true },   // 10 yards, no loss of down
  ]);
  assert.equal(g3.st.down, 1);
  assert.equal(g3.st.pos, F.pos('US', 15));
});

test('Opponent roster: names attach to any listed number', () => {
  const oppRoster = [{ id: 'bo-hill', displayName: 'Bo Hill', numbers: ['5', '25'], wornNumber: 5 }];
  const g = replay({ ...setup, oppRoster }, [poss('OPP', 60), play('run', { carrier: opp(25), spot: 55 })]);
  const p = g.stats.players.find(x => x.team === 'OPP' && x.num === 25);
  assert.equal(p.name, 'Bo Hill');
});

test('punts and kickoffs keep gross and net yards for the kicker', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 26)),
    // 54-yard punt from the 26 caught at the OPP 20, returned 24 yards to the OPP 44: net 30
    { type: 'possession', reason: 'punt', offense: 'OPP', kicker: us(3), distance: 54, returnYards: 24, spot: F.pos('OPP', 44) },
  ]);
  const k = P(g, 'US:kyle-kicker');
  assert.equal(k.s['punt.yds'], 54);
  assert.equal(k.s['punt.netyds'], 30);
  assert.equal(k.d['punt.navg'], 30);
  assert.equal(T(g, 'US')['punt.net'], 30);
  const g2 = replay(setup, [
    { type: 'possession', reason: 'kickoff', offense: 'OPP', kickingTeam: 'US', kicker: us(3), kickFrom: F.pos('US', 40),
      distance: 55, returnYards: 20, spot: F.pos('OPP', 25) },
  ]);
  const k2 = P(g2, 'US:kyle-kicker');
  assert.equal(k2.s['kick.koyds'], 55);
  assert.equal(k2.s['kick.konet'], 35);             // own 40 → OPP 25
  assert.equal(T(g2, 'US')['kick.navg'], 35);
});

test('plays with no time get an estimate between two clock readings', () => {
  const g = replay(setup, [
    poss('US', F.pos('US', 25)),
    { type: 'clock', clock: clk(1, '12:00') },
    { type: 'play', kind: 'run', spot: F.pos('US', 29) },
    { type: 'play', kind: 'run', spot: F.pos('US', 33) },
    { type: 'play', kind: 'run', spot: F.pos('US', 37) },
    { type: 'clock', clock: clk(1, '8:00') },
    { type: 'play', kind: 'run', spot: F.pos('US', 40) },
  ]);
  const runs = g.entries.filter(e => e.type === 'play');
  assert.deepEqual(runs.slice(0, 3).map(e => e.clock.text), ['11:00', '10:00', '9:00']);
  assert.ok(runs[0].clock.est);
  assert.equal(runs[3].clock.text, '8:00');        // after the last reading: nothing to estimate against
});
