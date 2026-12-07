// drive.js — Drive screen with full play entry, score, possession, and try flows.

import { replay, us, opp, clk, suggestPenalty, field as F } from './engine/engine.js';
import { FOULS, RULES, BIG_TYPES } from './engine/config.js';
import { testSetup } from './engine/test-teams.js';
import { loadGame, saveGame, newGameId, loadSnapshot, isSnapshot } from './game-state.js';
import { parseRoster } from './roster.js';

// ============================================================
// POP-UP CARDS: open at the top, tap outside to close (asks first if something was entered),
// a lock can be lifted to fix a mistake, and jersey boxes show the player's name
// ============================================================
let ovMem = { key: null, top: 0 };
function showOv(el, key = el.id) {
  el.classList.remove('hidden', 'outside');
  el.dataset.dirty = '';
  el.dataset.key = key;
  if (ovMem.key !== key) ovMem = { key, top: 0 };        // a different card: it starts at its own top
  const top = ovMem.top;
  el.scrollTop = top;
  requestAnimationFrame(() => { el.scrollTop = top; });   // after the card's contents are drawn
}
document.querySelectorAll('.overlay').forEach(el => el.addEventListener('scroll', () => {
  if (!el.classList.contains('hidden') && el.dataset.key === ovMem.key) ovMem.top = el.scrollTop;
}, { passive: true }));
document.querySelectorAll('.overlay').forEach(el => {
  el.addEventListener('input', () => { el.dataset.dirty = '1'; });
  el.addEventListener('click', e => { if (e.target.closest('[id$="-body"] button:not(.lock-btn)')) el.dataset.dirty = '1'; });
});
const lockBtn = text => `<button type="button" class="lock-note lock-btn" title="Unlock to fix a mistake">🔒 ${text} <span class="lock-tap">· tap to unlock</span></button>`;
function wireUnlock(root, onUnlock) {
  root.querySelectorAll('.lock-btn').forEach(b => b.addEventListener('click', () => {
    if (confirm('Unlock this? Only needed when something was entered wrong earlier.')) onUnlock();
  }));
}
// full name for the grey hint beside a jersey box
function playerName(team, num) {
  if (!isNum(num)) return '';
  const list = team === 'US' ? (game.roster || []).filter(r => r.active !== false) : (game.oppRoster || []);
  const p = list.find(r => Number(r.wornNumber) === Number(num)) || list.find(r => (r.numbers || []).some(n => Number(n) === Number(num)));
  return p ? String(p.displayName || '') : '';
}
function nameHints(root, teamOf) {
  root.querySelectorAll('input[inputmode="numeric"]').forEach(inp => {
    if (!inp.id || !teamOf(inp.id)) return;
    let wrap = inp.parentElement;
    if (!wrap.classList.contains('nh')) {
      wrap = document.createElement('span'); wrap.className = 'nh';
      inp.replaceWith(wrap); wrap.append(inp);
      const tag = document.createElement('span'); tag.className = 'nh-name'; tag.setAttribute('aria-live', 'polite'); wrap.append(tag);
    }
    const tag = wrap.querySelector('.nh-name');
    const upd = () => {
      const team = teamOf(inp.id);
      const names = String(inp.value).split(/[^0-9]+/).filter(Boolean).map(n => playerName(team, n) || (inp.value.trim() ? '' : ''));
      tag.textContent = names.filter(Boolean).join(', ');
      tag.classList.toggle('unknown', !!inp.value.trim() && !names.some(Boolean));
      if (inp.value.trim() && !names.some(Boolean)) tag.textContent = 'not on roster';
    };
    inp.addEventListener('input', upd); upd();
  });
}
const OV_CLOSE = {
  'ov-score': () => closeScoreOverlay(), 'ov-possession': () => closePossOverlay(), 'ov-penalty': () => closePenalty(),
  'ov-big': () => ovBig.classList.add('hidden'), 'ov-stats': () => ovStats.classList.add('hidden'),
};
const topOverlay = () => [...document.querySelectorAll('.overlay:not(.hidden)')].pop() || null;
// a tap outside the card closes it; anything typed or picked asks first
document.addEventListener('click', e => {
  const ov = topOverlay();
  if (!ov || !OV_CLOSE[ov.id] || document.querySelector('dialog[open]')) return;
  if (e.target.closest('.overlay, dialog, .fab-menu, .toast')) return;
  e.preventDefault(); e.stopPropagation();
  if (ov.dataset.dirty && !confirm('Close without saving? What you entered here will be lost.')) return;
  ov.classList.remove('outside'); ovGlow.hidden = true; document.body.classList.remove('ov-outside');
  OV_CLOSE[ov.id]();
}, true);
// with a mouse: the card's edge lights up on the side the pointer is on, as a hint that a click closes it
document.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse') return;
  const ov = topOverlay();
  document.querySelectorAll('.overlay.outside').forEach(x => { if (x !== ov) x.classList.remove('outside'); });
  if (!ov || !OV_CLOSE[ov.id]) return;
  const r = ov.getBoundingClientRect();
  const out = (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) && !document.querySelector('dialog[open]');
  ov.classList.toggle('outside', out);
  document.body.classList.toggle('ov-outside', out);
  ovGlow.hidden = !out;
  if (!out) return;
  // a soft bar of light lying along the edge nearest the pointer
  const x = Math.max(r.left, Math.min(e.clientX, r.right)), y = Math.max(r.top, Math.min(e.clientY, r.bottom));
  const side = e.clientY < r.top || e.clientY > r.bottom ? 'h' : 'v';
  ovGlow.className = `ov-glow ${side}`;
  ovGlow.style.left = `${x}px`; ovGlow.style.top = `${y}px`;
});
const ovGlow = document.createElement('div');
ovGlow.className = 'ov-glow'; ovGlow.hidden = true; document.body.append(ovGlow);
document.addEventListener('click', () => { if (!topOverlay()) { ovGlow.hidden = true; document.body.classList.remove('ov-outside'); } });

// ---------- Boot ----------
const stored = loadGame();
const isDev = new URLSearchParams(location.search).has('dev');

if (!stored && !isDev) {
  document.body.style.visibility = 'visible';
  document.body.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;padding:24px;text-align:center;font-family:'Geist Mono',ui-monospace,monospace;color:#e8e8ea;background:#0a0a0b">
      <h1 style="font-size:20px;margin:0 0 12px;font-weight:600">No game loaded</h1>
      <p style="color:#7e7e83;margin:0 0 24px;font-size:14px;line-height:1.5;max-width:320px">
        Start a game from the setup page, or load a game file exported from another device.
      </p>
      <a href="./index.html" style="background:#3ddc97;color:#052418;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">Go to Setup</a>
      <label style="margin-top:12px;border:1px solid #2a2a2d;color:#e8e8ea;padding:12px 24px;border-radius:8px;font-weight:600;cursor:pointer">Load game file<input id="nogame-import" type="file" accept=".json,application/json" hidden></label>
      <p id="nogame-err" style="color:#ff8a80;font-size:13px;min-height:18px;margin-top:12px"></p>
    </div>`;
  document.getElementById('nogame-import').addEventListener('change', async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    let data = null;
    try { data = JSON.parse(await file.text()); } catch {}
    const err = data ? loadSnapshot(data) : 'That file is not a saved game';
    if (err) { document.getElementById('nogame-err').textContent = err; return; }
    location.replace('./drive.html');
  });
  throw new Error('No game loaded');
}

const devMode = !stored;
const game = stored || (() => {
  const t = testSetup();
  return {
    gameId: 'dev',
    teams: {
      US:  { ...t.teams.US,  abbr: 'SA',  primary: '#3d5a80', secondary: '#e0fbfc', logo: null },
      OPP: { ...t.teams.OPP, abbr: 'JOQ', primary: '#c8102e', secondary: '#ffffff', logo: null },
    },
    roster: t.roster, oppRoster: t.oppRoster,
    openingKick: t.openingKick, startQuarter: t.startQuarter,
  };
})();

document.title = `${game.teams.US.short || game.teams.US.name} vs ${game.teams.OPP.short || game.teams.OPP.name} — Scorer`;

const setup = {
  teams: game.teams, roster: game.roster, oppRoster: game.oppRoster,
  openingKick: game.openingKick, startQuarter: game.startQuarter,
  initialPossession: game.initialPossession, initialSpot: game.initialSpot,
  initialDown: game.initialDown, initialDistance: game.initialDistance,
  initialScore: game.initialScore, initialClock: game.initialClock,
};

const rootStyle = document.documentElement.style;
if (game.teams.US?.primary) {
  rootStyle.setProperty('--team-primary', game.teams.US.primary);
  rootStyle.setProperty('--team-primary-fg', game.teams.US.secondary || '#052418');
  rootStyle.setProperty('--us-color', game.teams.US.primary);
  rootStyle.setProperty('--us-fg', game.teams.US.secondary || '#ffffff');
}
if (game.teams.OPP?.primary) {
  rootStyle.setProperty('--opp-color', game.teams.OPP.primary);
  rootStyle.setProperty('--opp-fg', game.teams.OPP.secondary || '#ffffff');
}
document.body.style.visibility = 'visible';

function initialsOf(name) {
  if (!name) return '?';
  return name.split(/\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase();
}
const abbrOf = t => game.teams[t].abbr || initialsOf(game.teams[t].short || game.teams[t].name);
function paintLogo(t) {
  const el = document.getElementById(t === 'US' ? 'logo-us' : 'logo-opp');
  const showInitials = () => { el.className = `logo initials ${t === 'US' ? 'us' : 'opp'}`; el.textContent = abbrOf(t); };
  const url = game.teams[t].logo;
  if (!url) return showInitials();
  const img = new Image();
  img.alt = '';
  img.onerror = showInitials;        // offline / missing file → colored initials
  img.src = url;
  el.className = 'logo';
  el.replaceChildren(img);
}
paintLogo('US'); paintLogo('OPP');
// Top bar: "San Augustine" over "Wolves" (place name over mascot, split from the full team name)
for (const t of ['US', 'OPP']) {
  const full = game.teams[t].name || '', place = game.teams[t].short || full;
  const mascot = full.toLowerCase().startsWith(place.toLowerCase()) ? full.slice(place.length).trim() : '';
  document.getElementById(t === 'US' ? 'name-us' : 'name-opp').textContent = place || abbrOf(t);
  document.getElementById(t === 'US' ? 'mascot-us' : 'mascot-opp').textContent = mascot;
}

if (game.teams.US?.logo) {
  // the Home Screen (apple-touch) icon stays the square app icon; only the tab icon follows the team
  document.querySelectorAll('link[rel="icon"]').forEach(link => {
    link.href = game.teams.US.logo;
    if (link.rel === 'icon') link.type = 'image/png';
  });
}
if (devMode) document.getElementById('dev-badge').hidden = false;

// Jersey #0 is a real number: test for 'entered', never truthiness.
const isNum = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0;
// Our starters (picked on the setup screen, else first QB/ATH or K/PK on the roster). Only OUR team
// has defaults: the old code pre-filled OUR QB's number whenever the pad asked for a passer, so an
// opponent pass silently credited our quarterback.
function starter(team, kind) {
  const used = lastUsed(team, kind);           // whoever was entered last (injury / sub) becomes the default
  if (used) return used;
  if (team !== 'US') return null;
  const roster = (game.roster || []).filter(r => r.active !== false);
  const id = game.starters && game.starters[kind];
  let p = id ? roster.find(r => r.id === id) : null;
  if (!p) {
    const re = kind === 'qb' ? /^(QB|ATH)$/i : /^(K|PK)$/i;
    p = roster.find(r => (r.positions || []).some(x => re.test(x)));
  }
  return p ? us(Number(p.wornNumber), p.id) : null;
}
// The QB / kicker number most recently logged for a team. Changing the number on a play changes the default.
function lastUsed(team, kind) {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    let r = null;
    if (kind === 'qb') {
      if ((e.type === 'play' && ['pass', 'sack', 'spike', 'kneel'].includes(e.kind)) || (e.type === 'try' && e.tryType === 'pass') || (e.type === 'score' && e.scoreType === 'td_pass')) r = e.passer || (e.kind === 'kneel' ? e.carrier : null);
      else if (e.type === 'possession' && e.reason === 'interception') r = e.passer;
    } else if ((e.type === 'possession' && ['kickoff', 'onside', 'free_kick', 'missed_fg', 'blocked_fg'].includes(e.reason)) || (e.type === 'try' && e.tryType === 'kick') || (e.type === 'score' && e.scoreType === 'fg')) r = e.kicker;
    if (r && r.team === team && isNum(r.num)) return team === 'US' ? us(Number(r.num)) : opp(Number(r.num));
  }
  return null;
}
const starterNum = (team, kind) => { const r = starter(team, kind); return r ? r.num : ''; };
// The last kicker (kind 'k': kickoffs, PATs, field goals) or punter ('p') a team used this game, else the setup starter.
function kickerNum(team, kind = 'k') {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    const isPunt = e.type === 'possession' && (e.reason === 'punt' || e.reason === 'blocked_punt');
    const isK = (e.type === 'possession' && ['kickoff', 'onside', 'free_kick', 'missed_fg', 'blocked_fg'].includes(e.reason))
      || (e.type === 'try' && e.tryType === 'kick') || (e.type === 'score' && e.scoreType === 'fg');
    if (!(kind === 'p' ? isPunt : isK)) continue;
    const k = e.kicker;
    if (k && k.team === team && isNum(k.num)) return Number(k.num);
  }
  if (kind === 'p') return kickerNum(team, 'k') ?? '';
  return starterNum(team, 'k');
}
const getDefault = step => (typeof step.defaultRef === 'function' ? step.defaultRef() : step.defaultRef) || null;

// ---------- Options (persisted per device) ----------
const opts = {
  askTackler: (() => { try { return localStorage.getItem('safb:opt:askTackler') !== '0'; } catch { return true; } })(),
  keepAwake: (() => { try { return localStorage.getItem('safb:opt:keepAwake') !== '0'; } catch { return true; } })(),
  runClock: (() => { try { return localStorage.getItem('safb:opt:runClock') !== '0'; } catch { return true; } })(),
};
function setOpt(key, val) { opts[key] = val; try { localStorage.setItem('safb:opt:' + key, val ? '1' : '0'); } catch {} }

const otherTeam = t => (t === 'US' ? 'OPP' : 'US');

// ---------- Events + bootstrap ----------
// A game started "from kickoff" has no events yet: the engine asks for the opening kickoff and the kickoff
// form opens on load (receiving team locked), so the kick, return and spot are entered like any other kickoff.
// Older saved games still carry the old automatic kickoff as their first event and replay as before.
const events = [];
const BASE_EVENTS = 0;

// ---------- Offense helpers ----------
function currentOff() { return replay(setup, events).st.offense || 'US'; }
function offRef(num) { return currentOff() === 'US' ? us(num) : opp(num); }
function defRef(num) { return currentOff() === 'US' ? opp(num) : us(num); }

// ---------- DOM ----------
const $ = id => document.getElementById(id);
const scoreUS = $('score-us'), scoreOpp = $('score-opp'), meta = $('meta');
const possUS = $('poss-us'), possOpp = $('poss-opp');
const situationEl = $('situation'), lastPlayEl = $('last-play');
const fieldEl = $('field'), ballMarker = $('ball-marker'), losLine = $('los-line'), ltgLine = $('ltg-line');
const dirArrow = $('dir-arrow'), spotLabel = $('spot-label'), chipTeam = $('chip-team');
const capTag = $('cap-tag'), capText = $('cap-text'), capScroll = $('cap-scroll');
const metaQ = $('meta-q'), metaT = $('meta-t'), metaHint = $('meta-hint');
const padHeader = $('pad-header'), padDisplay = $('pad-display');
const padNumber = $('pad-number'), padYard = $('pad-yard');
const sideToggle = $('side-toggle'), yardInput = $('yard-input');
const undoBtn = $('btn-undo'), historyBtn = $('btn-history');
const playTypeChips = document.querySelectorAll('.chip');
const logDialog = $('log-dialog'), logList = $('log-list'), logClose = $('log-close');
const toast = $('toast');
const ovScore = $('ov-score'), ovPoss = $('ov-possession'), ovTry = $('ov-try');

// ---------- State ----------
let mode = 'idle';
let activeKind = null;
let numBuffer = '';
let numBufferDirty = false;
let sideChoice = 'own';
let currentPosTeam = 'US';
let flow = null;
let pendingOverlay = null;

// ---------- Helpers ----------
function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
// The TV caption already confirms every logged play, so plain "logged" confirmations stay quiet;
// warnings and errors still pop up.
const QUIET_TOASTS = /( logged|^Pass complete|^Clock set)$/;
function showToast(msg) {
  if (QUIET_TOASTS.test(msg)) return;
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove('show'), 1800);
}
function nextId() { return 'ev' + (events.length + 1); }
function pushEvent(ev) {
  if (opts.runClock && typeof liveClock !== 'undefined' && liveClock && ev.type !== 'clock' && !ev.clock && liveClock.touched) {
    ev.clock = clk(liveClock.q, fmtClock(clockSecondsNow()));
  }
  ev.id = ev.id || nextId();
  events.push(ev);
  return ev;
}
let eventsRev = 0;              // bumped on every save, so the clock tick can reuse its last replay
function persist() {
  eventsRev++;
  try { localStorage.setItem('safb:events:' + game.gameId, JSON.stringify(events)); } catch {}
}
function restoreEvents() {
  try {
    const raw = localStorage.getItem('safb:events:' + game.gameId);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      events.length = 0;
      parsed.forEach(e => events.push(e));
    }
  } catch {}
}
restoreEvents();

// ---------- Render ----------
function render() {
  try {
    const g = replay(setup, events);
    renderScoreboard(g);
    updateQuarterEnd();
    renderField(g);
    renderSituation(g);
    renderLastPlay(g);
    renderLog(g);
    if (!ovStats.classList.contains('hidden')) renderStats(g);
    undoBtn.disabled = events.length <= BASE_EVENTS;
    maybeAutoOpen(g);
  } catch (err) {
    console.error(err);
    situationEl.textContent = 'ERROR';
    situationEl.style.color = 'var(--danger)';
    showToast(err.message || String(err));
  }
}
let scoreSeen = null, scoreEvLen = -1, autoOpenHold = 0;
function scorePop(team, n) {
  const fs = document.querySelector(team === 'US' ? '.fs.us' : '.fs.opp'), sc = team === 'US' ? scoreUS : scoreOpp;
  const tag = document.createElement('div');
  tag.className = 'score-pop'; tag.innerHTML = `<span class="plus">+</span>${n}`;
  fs.appendChild(tag);
  tag.animate([
    { opacity: 0, transform: 'translate(-50%, 10px) scale(.6)' },
    { opacity: 1, transform: 'translate(-50%, 0) scale(1.15)', offset: .18 },
    { opacity: 1, transform: 'translate(-50%, 0) scale(1)', offset: .3 },
    { opacity: 1, transform: 'translate(-50%, 0) scale(1)', offset: .8 },
    { opacity: 0, transform: 'translate(-50%, -12px) scale(.95)' },
  ], { duration: 1900, easing: 'ease-out', fill: 'forwards' }).onfinish = () => tag.remove();
  sc.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: .25 }, { transform: 'scale(1)' }], { duration: 650, easing: 'cubic-bezier(.3,.7,.3,1)' });
  fs.querySelector('.bar').animate([{ opacity: .9 }, { opacity: 1, filter: 'brightness(1.8)', transform: 'scaleX(1.25)', offset: .3 }, { opacity: .9 }], { duration: 900 });
}
function renderScoreboard(g) {
  const s = g.st;
  if (scoreSeen && events.length > scoreEvLen) {
    for (const t of ['US', 'OPP']) {
      const d = s.score[t] - scoreSeen[t];
      if (d > 0) { scorePop(t, d); autoOpenHold = Date.now() + 1500; }
    }
  }
  scoreSeen = { ...s.score }; scoreEvLen = events.length;
  scoreUS.textContent = s.score.US;
  scoreOpp.textContent = s.score.OPP;
  const lastEntry = g.entries[g.entries.length - 1];
  const lastEv = events[events.length - 1];
  const wantClock = lastEntry && lastEntry.needsClock && lastEv && lastEv.type !== 'clock';
  const latest = g.entries[g.entries.length - 1];
  if (!(latest && (latest.type === 'penalty' || latest.type === 'timeout')) || Date.now() >= flagBoxUntil) $('flag-box').hidden = true;
  if (opts.runClock) { paintClock(); return; }
  metaQ.textContent = s.quarter >= 5 ? 'OT' : F.ordinal(s.quarter);
  metaT.textContent = s.clock ? s.clock.text : '12:00';
  metaHint.textContent = wantClock ? '⏱ tap to set' : '';
}
// pos 0..100 (yards from OUR goal line) → % across the field graphic, which includes two 10-yard end zones
// Teams switch ends every quarter: the field is drawn mirrored in the 2nd and 4th quarters
// (positions stay "yards from our goal line"; only the drawing flips).
let fieldFlip = false;
// Where the ball should sit while nothing is in play: a try is snapped at the 3 (UIL exception 47), a
// kickoff from the kicking team's 40 (exception 44) and a free kick after a safety from its 20.
// The engine keeps the last scrimmage spot for stats; the field shows the spot of the next snap or kick.
function ballSpot(s) {
  if (s.awaitingTry && s.awaitingTry.team) { const t = s.awaitingTry.team; return F.clamp(F.goalPos(t) - 3 * F.dir(t)); }
  const a = s.awaitingPossession;
  if (a && (a.reason === 'kickoff' || a.reason === 'free_kick') && a.suggestedOffense)
    return F.pos(otherTeam(a.suggestedOffense), a.reason === 'free_kick' ? RULES.freeKickSpotYd : RULES.kickoffSpotYd);
  return s.pos;
}
const xPct = pos => ((10 + (fieldFlip ? 100 - pos : pos)) / 120) * 100;
const attacksRight = team => (team === 'US') !== fieldFlip;

// ---------- ball motion ----------
// A new completed pass flies along an arc with a contrail; a run (or sack) slides the ball with dust
// kicking up behind it. Undo, reloads and non-play entries just move the ball as before.
let animSeenId, animEventsLen = 0, animPrevPos = null;
const BALL_ROW = 37.6;           // % down the field drawing where the ball rides (near hash)
function animateBall(g) {
  const lastE = g.entries[g.entries.length - 1];
  const isNew = animSeenId !== undefined && lastE && lastE.id !== animSeenId && events.length > animEventsLen;
  const from = animPrevPos, to = ballSpot(g.st);
  animSeenId = lastE ? lastE.id : null; animEventsLen = events.length; animPrevPos = to;
  if (!isNew || to == null) return false;
  const ev = events.find(e => e.id === lastE.id) || {};
  if (lastE.type === 'possession') return replayChange(ev, from, to, g);
  if (lastE.type === 'score') return replayScore(ev, from, g);
  if (lastE.type === 'try') return replayTry(ev, g);
  if (from == null || lastE.type !== 'play') return false;
  if (ev.kind === 'pass' && ev.completed && from !== to) {
    const s = g.st, awaiting = !!(s.awaitingTry || s.awaitingPossession || !s.offense);
    flightArc(xPct(from), xPct(to), { done: () => panCamera(s.pos, s.offense, awaiting) });
    return true;
  }
  else if (['run', 'kneel', 'sack', 'tackle'].includes(ev.kind)) runDust(xPct(from), xPct(to));
  return false;
}
// Kickoffs, punts and interceptions replay the whole change of hands: the ball's flight (with a contrail),
// then the return along the ground, with the camera following. Returns true when it drives the camera.
function replayChange(ev, from, to, g) {
  const r = ev.reason;
  const kick = ['kickoff', 'onside', 'free_kick', 'punt'].includes(r);
  const launch = kick ? (ev.kickFrom ?? from) : r === 'interception' ? from : null;
  if (launch == null) return false;
  let land = ev.catchAt;
  if (land == null && kick && ev.touchback) land = F.pos(ev.offense || g.st.offense, -6);    // into the end zone
  if (land == null) return false;
  const big = kick && r !== 'onside';
  const flight = big ? 1500 : 950;
  const off = g.st.offense, awaiting = !!(g.st.awaitingTry || g.st.awaitingPossession || !off);
  panCamera(launch, null, true, true);
  fieldEl.classList.add('in-flight');
  requestAnimationFrame(() => {
    flightArc(xPct(launch), xPct(land), {
      dur: flight, peak: big ? 34 : null, keepHidden: true,
      done: () => {
        const ret = ev.touchback ? 0 : Math.abs(to - land);
        if (ret < 0.5) { fieldEl.classList.remove('in-flight'); panCamera(to, off, awaiting); return; }
        const rd = Math.min(1600, 500 + ret * 30);
        groundBall(xPct(land), xPct(to), rd, () => { fieldEl.classList.remove('in-flight'); panCamera(to, off, awaiting); });
      },
    });
  });
  return true;
}
// Scores replay too: the run or pass into the end zone, the kick through the uprights, the return to the house.
function replayScore(ev, from, g) {
  const team = ev.team; if (!team || from == null) return false;
  const d = F.dir(team), goal = team === 'US' ? 100 : 0;          // the goal line this team attacks
  const inEZ = F.clamp(goal + 4 * d, -10, 110), yards = Number(ev.yards) || 0;
  const start = yards ? F.clamp(goal - yards * d) : from;
  const t = ev.scoreType;
  const off = g.st.offense, awaiting = true;
  const follow = () => {};                                          // the camera tracks the ball itself
  const settle = () => { fieldEl.classList.remove('in-flight'); panCamera(ballSpot(g.st), off, awaiting); };
  const run = (a, b, then) => { const ms = Math.min(1700, 450 + Math.abs(b - a) * 28); groundBall(xPct(a), xPct(b), ms, then); };
  fieldEl.classList.add('in-flight');
  panCamera(from, null, true, true);
  requestAnimationFrame(() => {
    if (t === 'fg') {
      const hold = F.clamp(from - 7 * d), post = F.clamp(goal + 10 * d, -10, 110);
      follow(post, 1300);
      flightArc(xPct(hold), xPct(F.clamp(goal + 13 * d, -10, 110)), { dur: 1300, peak: 30, keepHidden: true, done: settle });
    } else if (t === 'td_pass') {
      follow(inEZ, 1100);
      flightArc(xPct(from), xPct(inEZ), { dur: 1100, keepHidden: true, done: settle });
    } else if (t === 'td_int_return' || t === 'td_punt_return') {
      follow(start, 1000);
      flightArc(xPct(from), xPct(start), { dur: 1000, peak: t === 'td_punt_return' ? 32 : null, keepHidden: true, done: () => run(start, inEZ, settle) });
    } else if (t === 'td_kick_return') {
      const kickFrom = F.pos(F.other(team), RULES.kickoffSpotYd);
      panCamera(kickFrom, null, true, true); follow(start, 1300);
      flightArc(xPct(kickFrom), xPct(start), { dur: 1300, peak: 34, keepHidden: true, done: () => run(start, inEZ, settle) });
    } else {
      // rush TD, fumble return, safety: carried into the end zone
      run(t === 'td_rush' || t === 'safety' ? from : start, inEZ, settle);
    }
  });
  autoOpenHold = Math.max(autoOpenHold, Date.now() + 2400);
  return true;
}
// PATs and 2-point tries: the kick through the uprights, or the run / throw from the 3 into the end zone.
function replayTry(ev, g) {
  const team = ev.team; if (!team) return false;
  const d = F.dir(team), goal = team === 'US' ? 100 : 0, snap = F.clamp(goal - 3 * d);
  const tt = ev.tryType === 'rush' ? 'run' : ev.tryType || 'kick';
  const off = g.st.offense, awaiting = !!(g.st.awaitingTry || g.st.awaitingPossession || !off);
  const settle = () => { fieldEl.classList.remove('in-flight'); panCamera(ballSpot(g.st), off, awaiting); };
  fieldEl.classList.add('in-flight');
  panCamera(snap, null, true, true);
  requestAnimationFrame(() => {
    if (tt === 'kick') {
      const hold = F.clamp(goal - 10 * d), land = ev.good ? goal + 13 * d : goal + 9 * d;
      flightArc(xPct(hold), xPct(F.clamp(land, -10, 110)), { dur: 1100, peak: ev.good ? 28 : 18, keepHidden: true, done: settle });
    } else if (tt === 'pass') {
      flightArc(xPct(F.clamp(goal - 8 * d)), xPct(F.clamp(goal + 4 * d, -10, 110)), { dur: 900, keepHidden: true, done: settle });
    } else {
      groundBall(xPct(snap), xPct(ev.good ? F.clamp(goal + 3 * d, -10, 110) : F.clamp(goal - 1 * d)), 800, settle);
    }
  });
  autoOpenHold = Math.max(autoOpenHold, Date.now() + 1900);
  return true;
}
const BALL_SVG = '<svg viewBox="0 0 42 26" width="100%" height="100%"><ellipse cx="21" cy="13" rx="19" ry="11" fill="#8a4b22" stroke="#ffcc33" stroke-width="1.8"/><line x1="14" y1="13" x2="28" y2="13" stroke="#fff" stroke-width="1.6"/></svg>';
const easeFlight = t => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2) * .7 + t * .3;
// One-piece contrail: a filled ribbon from the launch point to the ball, thin at the start and full width at the ball.
function flightArc(fx, tx, o = {}) {
  const trail = $('trail');
  if (trail.parentElement !== fieldEl) fieldEl.appendChild(trail);   // must pan with the field
  const mx = (fx + tx) / 2, peak = BALL_ROW - (o.peak ?? Math.min(30, 10 + Math.abs(tx - fx) * 1.6));
  const pt = t => ({ x: (1 - t) * (1 - t) * fx + 2 * (1 - t) * t * mx + t * t * tx, y: (1 - t) * (1 - t) * BALL_ROW + 2 * (1 - t) * t * peak + t * t * BALL_ROW });
  trail.innerHTML = '<path fill="rgba(255,255,255,.78)"/>';
  const path = trail.firstChild;
  const ball = document.createElement('div');
  ball.className = 'fly-ball'; ball.innerHTML = BALL_SVG;
  fieldEl.appendChild(ball);
  fieldEl.classList.add('in-flight');
  const W = fieldEl.clientWidth || 1, H = fieldEl.clientHeight || 1, dur = o.dur || 950, spin = tx > fx ? 1 : -1;
  const HW = 3.2;                                  // half-width at the ball, in px
  const ribbon = head => {
    const K = 36, L = [], R = [];
    for (let i = 0; i <= K; i++) {
      const s = (i / K) * head, p = pt(s), q = pt(Math.min(1, s + .002)), p0 = pt(Math.max(0, s - .002));
      const dx = (q.x - p0.x) * W, dy = (q.y - p0.y) * H, len = Math.hypot(dx, dy) || 1;
      const w = HW * Math.pow(i / K, 1.4) + .25;
      const nx = (-dy / len) * w, ny = (dx / len) * w;
      L.push(`${p.x + (nx / W) * 100} ${p.y + (ny / H) * 100}`);
      R.push(`${p.x - (nx / W) * 100} ${p.y - (ny / H) * 100}`);
    }
    return `M${L.join(' L')} L${R.reverse().join(' L')} Z`;
  };
  const t0 = performance.now();
  const frame = now => {
    const k = Math.min(1, (now - t0) / dur), t = easeFlight(k), p = pt(t);
    path.setAttribute('d', ribbon(Math.max(.001, t)));
    ball.style.left = `${p.x}%`; ball.style.top = `${p.y}%`;
    if (o.track !== false) camTrack(p.x, tx > fx);
    ball.style.transform = `rotate(${spin * t * (o.peak ? 540 : 30) - 15 * spin}deg)`;
    if (k < 1) { requestAnimationFrame(frame); return; }
    ball.remove();
    camRelease();
    if (!o.keepHidden) fieldEl.classList.remove('in-flight');
    path.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 800, fill: 'forwards' }).onfinish = () => { trail.innerHTML = ''; };
    if (o.done) o.done();
  };
  requestAnimationFrame(frame);
}
// a ball carried along the ground (kick / interception returns), kicking up dust behind it
function groundBall(fx, tx, dur, done) {
  const ball = document.createElement('div');
  ball.className = 'fly-ball'; ball.innerHTML = BALL_SVG;
  ball.style.top = `${BALL_ROW}%`; ball.style.left = `${fx}%`;
  fieldEl.appendChild(ball);
  const ease = t => 1 - Math.pow(1 - t, 2.2), t0 = performance.now();
  const frame = now => {
    const k = Math.min(1, (now - t0) / dur), x = fx + (tx - fx) * ease(k);
    ball.style.left = `${x}%`; camTrack(x, tx > fx);
    if (k < 1) { requestAnimationFrame(frame); return; }
    ball.remove(); camRelease(); done && done();
  };
  requestAnimationFrame(frame);
  runDust(fx, tx, dur, true);
}
function runDust(fx, tx, dur = 520, noMarker = false) {
  if (!noMarker) { fieldEl.classList.add('run-move'); setTimeout(() => fieldEl.classList.remove('run-move'), 650); }
  const puffs = Math.max(4, Math.min(14, Math.round(Math.abs(tx - fx) / 1.2)));
  for (let i = 0; i <= puffs; i++) {
    const t = i / puffs, x = fx + (tx - fx) * t;
    setTimeout(() => {
      for (let j = 0; j < (i === puffs ? 3 : 2); j++) {
        const d = document.createElement('div');
        d.className = 'dust';
        d.style.left = `${x + (Math.random() - .5) * 1}%`;
        d.style.top = `${BALL_ROW + 1.5 + (Math.random() - .5) * 2}%`;
        fieldEl.appendChild(d);
        const big = i === puffs ? 1.8 : 1.2;
        d.animate([
          { opacity: 1, transform: 'scale(.5) translate(0, 0)' },
          { opacity: .7, transform: `scale(${1.6 * big}) translate(${(Math.random() - .5) * 10}px, -6px)`, offset: .35 },
          { opacity: 0, transform: `scale(${2.6 * big}) translate(${(Math.random() - .5) * 16}px, -12px)` },
        ], { duration: 900 + Math.random() * 400, easing: 'ease-out', fill: 'forwards' }).onfinish = () => d.remove();
      }
    }, t * dur);
  }
}

// ---------- camera ----------
// The field keeps its proportions (1200 × 505.6 drawing units) and fills the stage's height, so it is
// wider than the phone. The camera keeps the ball a little behind center so more of the field AHEAD
// of the offense is visible, and stops at the field's ends — near a goal line the end zone fills that edge.
const stageEl = $('stage');
const FIELD_RATIO = 1200 / 505.6;
const CAM_LEAD = 0.38;            // ball sits 38% across the screen, offense attacking toward the 62%
let camState = null;
// While a ball is in the air (or being returned) the camera follows it frame by frame, keeping the ball
// between the middle of the screen and a little ahead of it, so a long throw never outruns the view.
let camNow = 0;
function camTrack(xp, right) {
  const vw = stageEl.clientWidth, w = stageEl.clientHeight * FIELD_RATIO;
  if (w <= vw) return;
  const bx = (xp / 100) * w, frac = (bx + camNow) / vw;
  const lo = right ? 0.5 : 0.36, hi = right ? 0.64 : 0.5;          // ball lives in this band of the screen
  let target = camNow;
  if (frac > hi) target = vw * hi - bx; else if (frac < lo) target = vw * lo - bx;
  let cam = camNow + (target - camNow) * 0.35;                       // ease toward the band…
  const f2 = (bx + cam) / vw;                                        // …but never let the ball leave the screen
  if (f2 > 0.7) cam = vw * 0.7 - bx; else if (f2 < 0.3) cam = vw * 0.3 - bx;
  cam = Math.min(0, Math.max(vw - w, cam));
  fieldEl.classList.add('no-anim');
  camNow = cam; rootStyle.setProperty('--cam', `${cam}px`);
}
function camRelease() { fieldEl.classList.remove('no-anim'); }
let stageSize = null, worldW = null;   // kept by syncLayoutNow, so panning the camera doesn't measure the page
function panCamera(pos, offense, awaiting, instant = false) {
  camState = { pos, offense, awaiting };
  const vw = stageSize ? stageSize.w : stageEl.clientWidth, w = (stageSize ? stageSize.h : stageEl.clientHeight) * FIELD_RATIO;
  if (worldW !== w) { rootStyle.setProperty('--world-w', `${w}px`); worldW = w; }
  let cam;
  if (w <= vw) cam = (vw - w) / 2;
  else {
    const frac = awaiting || !offense ? 0.5 : attacksRight(offense) ? CAM_LEAD : 1 - CAM_LEAD;
    cam = vw * frac - (xPct(pos) / 100) * w;
    cam = Math.min(0, Math.max(vw - w, cam));
  }
  if (instant) fieldEl.classList.add('no-anim'); else fieldEl.classList.remove('no-anim');
  camNow = cam; rootStyle.setProperty('--cam', `${cam}px`);
  if (instant) requestAnimationFrame(() => fieldEl.classList.remove('no-anim'));
}
function renderField(g) {
  const s = g.st;
  const flip = s.quarter === 2 || s.quarter === 4;
  if (flip !== fieldFlip) {
    const first = animSeenId === undefined;
    fieldFlip = flip;
    fieldEl.classList.toggle('flip', flip);
    fieldEl.classList.add('flipping');                 // jump straight to the new ends, then fade in
    requestAnimationFrame(() => requestAnimationFrame(() => fieldEl.classList.remove('flipping')));
    if (!first) {
      fieldEl.animate([{ opacity: .15, filter: 'blur(3px)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 650, easing: 'ease-out' });
      clockNote('⇄ Teams switched ends');
    }
  }
  // possession arrow beside the logo points the way that team is going on the field
  for (const [t, el] of [['US', possUS], ['OPP', possOpp]]) {
    el.classList.toggle('active', s.offense === t);
    el.classList.toggle('right', attacksRight(t)); el.classList.toggle('left', !attacksRight(t));
  }
  const awaiting = !!(s.awaitingTry || s.awaitingPossession || !s.offense);
  const bp = ballSpot(s);
  ballMarker.style.left = losLine.style.left = `${xPct(bp)}%`;
  if (!animateBall(g)) panCamera(bp, s.offense, awaiting);
  fieldEl.classList.toggle('awaiting', awaiting);
  const showLtg = !awaiting && s.ltg != null && !F.isGoalToGo(s.offense, s.ltg);
  ltgLine.hidden = !showLtg;
  if (showLtg) ltgLine.style.left = `${xPct(s.ltg)}%`;
  // the team with the ball colors the ring, arrows and the down & distance tag
  const offT = s.offense === 'OPP' ? 'OPP' : 'US', defT = otherTeam(offT);
  const cv = t => (t === 'US' ? 'var(--us-color)' : 'var(--opp-color)');
  const fv = t => (t === 'US' ? 'var(--us-fg)' : 'var(--opp-fg)');
  rootStyle.setProperty('--off-color', cv(offT));
  rootStyle.setProperty('--off-fg', fv(offT));
  rootStyle.setProperty('--def-color', cv(defT));
  chipTeam.textContent = abbrOf(offT);
  const right = attacksRight(s.offense === 'OPP' ? 'OPP' : 'US');
  dirArrow.className = `dir ${right ? 'right' : 'left'}`;
  dirArrow.textContent = right ? '›››' : '‹‹‹';
  const { side, yd } = F.yardLine(bp);
  spotLabel.textContent = side ? `${abbrOf(side)} ${yd}` : 'Midfield';
}
function renderSituation(g) {
  const s = g.st;
  if (s.awaitingTry) situationEl.textContent = `PAT needed — ${g.names[s.awaitingTry.team]}`;
  else if (s.awaitingPossession) situationEl.textContent = 'Possession update needed';
  else situationEl.textContent = F.downAndDistance(s.offense, s.down, s.pos, s.ltg, s.inches);
  situationEl.style.color = '';
  renderSitTag(g);
}
// Down & distance and the spot, hung under the clock. The pad and every card float over the field
// (hiding the ball chip) but never over the top bar, so this is always readable while entering a play.
// It shows the state BEFORE the play being entered: nothing changes until the play is saved.
const metaSit = $('meta-sit'), metaDD = $('meta-dd'), metaSpot = $('meta-spot');
function spotName(p) {
  if (p == null) return '';
  const { side, yd } = F.yardLine(p);
  return side ? `${abbrOf(side)} ${yd}` : 'Midfield';
}
function renderSitTag(g) {
  const s = g.st;
  let dd, spot = '';
  if (s.awaitingTry) dd = `PAT · ${abbrOf(s.awaitingTry.team)}`;
  else if (!s.offense) { dd = 'Kickoff'; }
  else if (s.awaitingPossession) { dd = 'New poss.'; spot = spotName(s.pos); }
  else { dd = s.down > 4 ? 'Downs' : F.downAndDistance(s.offense, s.down, s.pos, s.ltg, s.inches); spot = spotName(s.pos); }
  metaDD.textContent = dd;
  metaSpot.textContent = spot;
  metaSit.classList.toggle('none', !s.offense || !!s.awaitingTry);
}
// ---------- TV caption ----------
// A new play pops a caption up over the bottom of the field. Long text scrolls to its end, scrolls
// back to the start once, holds, then the caption drops away. Tap it to open the play-by-play.
let capShownId = null, capAnim = null, capTimer = null;
// Short caption labels leave more room for the play itself ("Medium Run" → "Med. Run").
const CAP_ABBR = [
  [/^Big Play: /, '★ '], [/Medium/, 'Med.'], [/Incomplete/, 'Inc.'], [/Interception/, 'INT'], [/Tackle for Loss/, 'TFL'],
  [/Turnover on Downs/, 'Downs'], [/Missed Field Goal/, 'Missed FG'], [/Blocked Field Goal/, 'Blocked FG'], [/Field Goal/, 'FG'],
  [/Fumble Recovery/, 'Fumble Rec.'], [/Extra Point/, 'PAT'], [/2-Point Try/, '2-Pt Try'], [/Touchdown/, 'TD'],
  [/Offsetting Penalties/, 'Offsetting'], [/Penalty Declined/, 'Pen. Declined'], [/(\d+)-Yard /, '$1-Yd '], [/Kneel Down/, 'Kneel'],
];
const capLabel = t => CAP_ABBR.reduce((x, [re, rep]) => x.replace(re, rep), t);
function hideCaption() { lastPlayEl.classList.remove('show'); }
function showCaption(entry) {
  clearTimeout(capTimer);
  if (capAnim) { capAnim.cancel(); capAnim = null; }
  capTag.textContent = capLabel(entry.title || entry.type || '');
  // a timeout's caption wears the color of the team that called it
  const tagBox = capTag.parentElement, tt = entry.type === 'timeout' && entry.team ? (entry.team === 'US' ? 'us' : 'opp') : null;
  tagBox.style.background = tt ? `var(--${tt}-color)` : '';
  tagBox.style.color = tt ? `var(--${tt}-fg)` : '';
  capScroll.textContent = entry.text || '';
  capScroll.style.transform = 'translateX(0)';
  lastPlayEl.classList.add('show');
  requestAnimationFrame(() => {
    const over = capScroll.scrollWidth - capText.clientWidth;
    if (over <= 4) { capTimer = setTimeout(hideCaption, 14000); return; }
    // short lines crawl so they can be read; long ones move faster so the whole play fits on screen in time
    const pxPerSec = Math.min(80, Math.max(24, 18 + over / 9)), hold = over > 400 ? 1400 : 1800;
    const run = (over / pxPerSec) * 1000, back = run * 0.6;
    const total = hold + run + hold + back + hold;
    const at = ms => ms / total;
    capAnim = capScroll.animate([
      { transform: 'translateX(0)', offset: 0 },
      { transform: 'translateX(0)', offset: at(hold) },
      { transform: `translateX(${-over}px)`, offset: at(hold + run) },
      { transform: `translateX(${-over}px)`, offset: at(hold + run + hold) },
      { transform: 'translateX(0)', offset: at(hold + run + hold + back) },
      { transform: 'translateX(0)', offset: 1 },
    ], { duration: total, easing: 'ease-in-out', fill: 'forwards' });
    capAnim.onfinish = () => { capTimer = setTimeout(hideCaption, 8000); };
  });
}
function renderLastPlay(g) {
  const e = g.entries[g.entries.length - 1];
  if (!e) { hideCaption(); capShownId = null; return; }
  if (e.id !== capShownId) {
    capShownId = e.id;
    const grp = groupEntries(g).pop();
    showCaption(grp.length > 1 ? { ...e, text: grp.map(x => x.text).join('  ▸  ') } : e);
  }
}
// entries that came from the same play (a run that ended in a fumble) share one card
function groupEntries(g) {
  const byId = new Map(events.map(e => [e.id, e]));
  const groups = [];
  for (const e of g.entries) {
    const ev = byId.get(e.id), last = groups[groups.length - 1];
    if (ev && ev.linked && last && last.some(x => x.id === ev.linked)) last.push(e);
    else groups.push([e]);
  }
  return groups;
}
const ROLLBACK_N = 5;
function renderLog(g) {
  const groups = groupEntries(g);
  const n = groups.length;
  logList.innerHTML = groups.map((grp, i) => {
    const back = n - 1 - i;                         // how many plays came after this one
    const parts = grp.map(e => `
      <div class="log-part">
        <div class="log-title">${escapeHtml(e.title || e.type)}${e.clock ? `<span class="log-clock"${e.clock.est ? ' title="Estimated from the clock times around it"' : ''}>${escapeHtml(F.ordinal(e.clock.q))} ${e.clock.est ? '~' : ''}${escapeHtml(e.clock.text || fmtClock(e.clock.seconds))}</span>` : ''}</div>
        <div class="log-text">${escapeHtml(e.text || '')}</div>
      </div>`).join('<div class="log-sep" role="separator"></div>');
    const rb = back >= 1 && back <= ROLLBACK_N
      ? `<button type="button" class="log-rollback" data-rollback="${escapeHtml(grp[grp.length - 1].id)}" data-n="${back}">↺ Roll back to here <small>(removes the ${back} after this)</small></button>` : '';
    return `<article class="log-entry${grp.length > 1 ? ' multi' : ''}">${grp.length > 1 ? '<div class="log-same">Same play</div>' : ''}${parts}${rb}</article>`;
  }).join('');
  logList.querySelectorAll('[data-rollback]').forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.rollback, k = Number(btn.dataset.n);
    if (!confirm(`Roll back to this play? The last ${k} play${k === 1 ? '' : 's'} after it will be removed.`)) return;
    const idx = events.findIndex(e => e.id === id);
    if (idx < 0 || idx + 1 < BASE_EVENTS) return;
    const gone = events.slice(idx + 1);
    events.length = idx + 1;
    resyncClockAfterUndo(gone);
    persist(); render(); showToast(`Rolled back ${k} play${k === 1 ? '' : 's'}`);
    requestAnimationFrame(() => { logList.scrollTop = logList.scrollHeight; });
  }));
}
function maybeAutoOpen(g) {
  const wait = autoOpenHold - Date.now();
  if (wait > 0) { clearTimeout(maybeAutoOpen._t); maybeAutoOpen._t = setTimeout(() => maybeAutoOpen(replay(setup, events)), wait); return; }
  if (g.st.awaitingTry && pendingOverlay !== 'try') { openTryOverlay(g.st.awaitingTry.team); return; }
  if (g.st.awaitingPossession && pendingOverlay !== 'possession') {
    const reason = g.st.awaitingPossession.reason;
    const preset = { offense: g.st.awaitingPossession.suggestedOffense || undefined };
    if (reason === 'downs' || reason === 'missed_fg') preset.inheritSpot = g.st.pos;
    openPossessionOverlay(reason, preset);
    return;
  }
}

// ---------- Flows ----------
// Ball spotted exactly on the line to gain: the scorer can't see inches, so ask what the chains said.
function atLineToGain(spot) {
  if (spot == null) return false;
  const s = replay(setup, events).st;
  return !!s.offense && s.ltg != null && !F.isGoalToGo(s.offense, s.ltg) && spot === s.ltg;
}
const MEASURE_STEP = (also = () => true) => ({
  key: 'measure', prompt: 'At the sticks: chains say', type: 'choice',
  options: [{ label: '1st down', value: 'first' }, { label: 'Short (inches)', value: 'short' }],
  when: d => also(d) && atLineToGain(d.spot),
});
// "Short" moves the spot a yard back: the NCAA stat manual's one-yard rule (there is always at least
// a yard left to gain), and the next down reads "& inches".
function measuredSpot(data) {
  if (data.measure !== 'short') return { spot: data.spot };
  const off = currentOff();
  return { spot: F.clamp(data.spot - F.dir(off)), inches: true };
}
function makeFlow(kind) {
  switch (kind) {
    case 'run': return {
      steps: [
        { key: 'carrier', prompt: 'Rusher #', type: 'number' },
        { key: 'spot',    prompt: 'Ball ended on', type: 'yard', posTeam: 'off' },
        MEASURE_STEP(),
        { key: 'tackler', prompt: 'Tackler # (optional)', type: 'number', optional: true, when: () => opts.askTackler },
        { key: 'tackler2', prompt: 'Assisted by # (optional)', type: 'number', optional: true, when: d => opts.askTackler && isNum(d.tackler) },
      ],
      allowFumble: () => true,
      onSubmit(data, extra) {
        pushEvent({
          type: 'play', kind: 'run',
          carrier: isNum(data.carrier) ? offRef(data.carrier) : null,
          tackles: [data.tackler, data.tackler2].filter(isNum).map(defRef),
          ...measuredSpot(data),
        });
        persist();
        if (extra === 'fumble') {
          openPossessionOverlay('fumble', {
            offense: otherTeam(currentOff()),
            fumbledBy: data.carrier ?? null,
            linked: events[events.length - 1].id, recoverAt: data.spot ?? null, forcedBy: data.tackler ?? null,
          });
        } else { render(); showToast('Run logged'); }
      },
    };

    case 'pass': return {
  steps: [
    { key: 'passer',   prompt: 'Passer #', type: 'number', defaultRef: () => starter(currentOff(), 'qb') },
    { key: 'completion', prompt: 'Result', type: 'choice',
      options: [
        { label: 'Complete', value: 'complete' },
        { label: 'Incomplete', value: 'incomplete' },
        { label: 'Intercepted', value: 'int' },
        { label: 'Sacked', value: 'sack' },
      ] },
    { key: 'receiver',    prompt: 'Receiver #',    type: 'number', when: d => d.completion === 'complete' },
    { key: 'spot',        prompt: 'Ball ended on', type: 'yard',   posTeam: 'off', when: d => d.completion === 'complete' },
    MEASURE_STEP(d => d.completion === 'complete'),
    { key: 'tackler',     prompt: 'Tackler # (optional)', type: 'number', optional: true, when: d => opts.askTackler && d.completion === 'complete' },
    { key: 'tackler2',    prompt: 'Assisted by # (optional)', type: 'number', optional: true, when: d => opts.askTackler && d.completion === 'complete' && isNum(d.tackler) },
    { key: 'intended',    prompt: 'Intended receiver # (optional)', type: 'number', optional: true, when: d => d.completion === 'int' || d.completion === 'incomplete' },
    { key: 'breakup',     prompt: 'Broken up by # (optional)', type: 'number', optional: true, when: d => d.completion === 'incomplete' },
    { key: 'sacker1',     prompt: 'Sacker #', type: 'number', when: d => d.completion === 'sack' },
    { key: 'sacker2',     prompt: 'Second sacker (optional)', type: 'number', optional: true, when: d => d.completion === 'sack' && isNum(d.sacker1) },
    { key: 'sackSpot',    prompt: 'Ball ended on', type: 'yard', posTeam: 'off', when: d => d.completion === 'sack' },
    { key: 'interceptor', prompt: 'Intercepted by #', type: 'number', when: d => d.completion === 'int' },
    { key: 'intAt',       prompt: 'Intercepted at',   type: 'yard', posTeam: 'def', when: d => d.completion === 'int' },
    { key: 'returnSpot',  prompt: 'Returned to',   type: 'yard',   posTeam: 'def', when: d => d.completion === 'int' },
  ],
  allowFumble: d => d.completion === 'complete' || d.completion === 'sack',
  onSubmit(data, extra) {
    if (data.completion === 'sack') {
      pushEvent({ type: 'play', kind: 'sack', passer: isNum(data.passer) ? offRef(data.passer) : null,
        sackers: [data.sacker1, data.sacker2].filter(isNum).map(defRef), spot: data.sackSpot });
      persist();
      if (extra === 'fumble') {
        openPossessionOverlay('fumble', { offense: otherTeam(currentOff()), fumbledBy: data.passer ?? null,
          linked: events[events.length - 1].id, recoverAt: data.sackSpot ?? null, forcedBy: data.sacker1 ?? null });
      } else { render(); showToast('Sack logged'); }
      return;
    }
    if (data.completion === 'int') {
      pushEvent({
        type: 'possession', reason: 'interception',
        offense: otherTeam(currentOff()),
        spot: data.returnSpot,
        passer: isNum(data.passer) ? offRef(data.passer) : null,
        receiver: isNum(data.intended) ? offRef(data.intended) : null,
        interceptor: isNum(data.interceptor) ? defRef(data.interceptor) : null,
        // return yards = from the pick to where the return ended, in the intercepting team's direction
        returnYards: Math.max(0, F.gainFor(otherTeam(currentOff()), data.intAt, data.returnSpot)),
        catchAt: data.intAt,
      });
      persist(); render(); showToast('Interception logged');
      return;
    }
    pushEvent({
      type: 'play', kind: 'pass',
      passer: isNum(data.passer) ? offRef(data.passer) : null,
      receiver: isNum(data.receiver) ? offRef(data.receiver) : isNum(data.intended) ? offRef(data.intended) : null,
      completed: data.completion === 'complete',
      ...(data.completion === 'incomplete' && isNum(data.breakup) ? { pbu: defRef(data.breakup) } : {}),
      tackles: [data.tackler, data.tackler2].filter(isNum).map(defRef),
      ...(data.completion === 'complete' ? measuredSpot(data) : { spot: data.spot }),
    });
    persist();
    if (extra === 'fumble' && data.completion === 'complete') {
      openPossessionOverlay('fumble', {
        offense: otherTeam(currentOff()),
        fumbledBy: data.receiver ?? null,
        linked: events[events.length - 1].id, recoverAt: data.spot ?? null, forcedBy: data.tackler ?? null,
      });
    } else {
      render();
      showToast(data.completion === 'complete' ? 'Pass complete' : 'Incomplete logged');
    }
  },
};

    case 'pbu': return {
      steps: [
        { key: 'passer', prompt: 'Passer #', type: 'number', defaultRef: () => starter(currentOff(), 'qb') },
        { key: 'receiver', prompt: 'Intended receiver # (optional)', type: 'number', optional: true },
        { key: 'defender', prompt: 'Broken up by #', type: 'number' },
      ],
      onSubmit(data) {
        pushEvent({ type: 'play', kind: 'pass', completed: false,
          passer: isNum(data.passer) ? offRef(data.passer) : null, receiver: isNum(data.receiver) ? offRef(data.receiver) : null,
          pbu: isNum(data.defender) ? defRef(data.defender) : null });
        persist(); render();
      },
    };

    case 'hurry': return {
      steps: [
        { key: 'passer', prompt: 'Passer #', type: 'number', defaultRef: () => starter(currentOff(), 'qb') },
        { key: 'defender', prompt: 'Hurried by #', type: 'number' },
        { key: 'receiver', prompt: 'Intended receiver # (optional)', type: 'number', optional: true },
      ],
      onSubmit(data) {
        pushEvent({ type: 'play', kind: 'pass', completed: false,
          passer: isNum(data.passer) ? offRef(data.passer) : null, receiver: isNum(data.receiver) ? offRef(data.receiver) : null,
          hurry: isNum(data.defender) ? defRef(data.defender) : null });
        persist(); render();
      },
    };

    case 'sack': return {
      steps: [
        { key: 'passer',  prompt: 'QB sacked #', type: 'number', defaultRef: () => starter(currentOff(), 'qb') },
        { key: 'sacker1', prompt: 'Sacker #', type: 'number' },
        { key: 'sacker2', prompt: 'Second sacker (optional)', type: 'number', optional: true },
        { key: 'spot',    prompt: 'Ball ended on', type: 'yard', posTeam: 'off' },
      ],
      allowFumble: () => true,
      onSubmit(data, extra) {
        const sackers = [];
        if (isNum(data.sacker1)) sackers.push(defRef(data.sacker1));
        if (isNum(data.sacker2)) sackers.push(defRef(data.sacker2));
        pushEvent({
          type: 'play', kind: 'sack',
          passer: isNum(data.passer) ? offRef(data.passer) : null,
          sackers, spot: data.spot,
        });
        persist();
        if (extra === 'fumble') {
          openPossessionOverlay('fumble', {
            offense: otherTeam(currentOff()),
            fumbledBy: data.passer ?? null,
            linked: events[events.length - 1].id, recoverAt: data.spot ?? null, forcedBy: data.sacker1 ?? null,
          });
        } else { render(); showToast('Sack logged'); }
      },
    };

    case 'kneel': return {
      steps: [
        { key: 'passer', prompt: 'QB #', type: 'number', defaultRef: () => starter(currentOff(), 'qb') },
        { key: 'spot',   prompt: 'Kneel end spot', type: 'yard', posTeam: 'off' },
      ],
      onSubmit(data) {
        const g = replay(setup, events);
        pushEvent({
          type: 'play', kind: 'kneel',
          passer: isNum(data.passer) ? offRef(data.passer) : null,
          spot: data.spot ?? g.st.pos,
        });
        persist(); render(); showToast('Kneel logged');
      },
    };

    case 'spike': return {
      steps: [
        { key: 'passer', prompt: 'QB #', type: 'number', defaultRef: () => starter(currentOff(), 'qb') },
      ],
      onSubmit(data) {
        const g = replay(setup, events);
        pushEvent({
          type: 'play', kind: 'spike',
          passer: isNum(data.passer) ? offRef(data.passer) : null,
          spot: g.st.pos,
        });
        persist(); render(); showToast('Spike logged');
      },
    };
  }
  return null;
}

// ---------- Chips ----------
function startFlow(kind, chipKind = kind) {
  const f = makeFlow(kind);
  if (!f) return;
  playTypeChips.forEach(c => c.classList.toggle('active', c.dataset.kind === chipKind));
  activeKind = kind;
  flow = { ...f, idx: 0, data: {} };
  stepEnter();
}
playTypeChips.forEach(chip => chip.addEventListener('click', () => startFlow(chip.dataset.kind)));

// ---------- Step stepping ----------
function stepEnter() {
  if (!flow) { mode = 'idle'; renderPad(); return; }
  while (flow.idx < flow.steps.length) {
    const step = flow.steps[flow.idx];
    if (!step.when || step.when(flow.data)) break;
    flow.idx++;
  }
  if (flow.idx >= flow.steps.length) { finishFlow(null); return; }
  const step = flow.steps[flow.idx];
  numBuffer = '';

  if (step.type === 'number') {
  mode = 'number';
  const dflt = getDefault(step);
  numBuffer = dflt && dflt.num ? String(dflt.num) : '';
  numBufferDirty = false;
  padHeader.textContent = step.prompt;
}
    else if (step.type === 'yard') {
    mode = 'yard';
    padHeader.textContent = step.prompt;
    const g = replay(setup, events);
    currentPosTeam = step.posTeam === 'def' ? otherTeam(g.st.offense) : g.st.offense;
    const prevSpot = g.st.pos;
    const { side } = F.yardLine(prevSpot);
    sideChoice = (!side || side === currentPosTeam) ? 'own' : 'opp';
    yardInput.value = '';
    // what the faded text and the reference line measure from: the snap spot, or where the pick
    // happened for an interception return
    const s = g.st;
    flow.yref = (step.key === 'returnSpot' && flow.data.intAt != null)
      ? { spot: flow.data.intAt, label: 'Picked off at', kind: 'return', team: otherTeam(s.offense) }
      : { spot: prevSpot, label: 'Snapped at', kind: step.posTeam === 'off' ? 'gain' : 'none',
          team: s.offense, down: s.down, ltg: s.ltg, inches: !!s.inches };
    if (flow.yref.kind === 'return') {
      const r = F.yardLine(flow.yref.spot).side;
      sideChoice = (!r || r === currentPosTeam) ? 'own' : 'opp';
    }
  }
   else if (step.type === 'choice') {
    mode = 'choice';
    padHeader.textContent = step.prompt;
  }
  renderPad();
}

const padRefEl = $('pad-ref'), padWhoEl = $('pad-who');
// which side a jersey number on each step belongs to
const OFF_KEYS = new Set(['carrier', 'passer', 'receiver', 'intended']);
function stepTeam(key) { const off = currentOff(); return OFF_KEYS.has(key) ? off : otherTeam(off); }
function rosterName(team, num) {
  if (!isNum(num)) return '';
  const list = team === 'US' ? (game.roster || []).filter(r => r.active !== false) : (game.oppRoster || []);
  const p = list.find(r => Number(r.wornNumber) === Number(num))
    || (team !== 'US' ? list.find(r => (r.numbers || []).some(n => Number(n) === Number(num))) : null);
  if (!p || !p.displayName) return '';
  const parts = String(p.displayName).trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(' ') : parts[0];     // last name keeps the line short
}
const tagOf = (team, num) => { const n = rosterName(team, num); return `#${num}${n ? ' ' + n : ''}`; };
// "#12 Miller → #84 Jones · tkl #55 Lee": everyone entered so far on this play
const WHO_PREFIX = { carrier: '', passer: '', receiver: '→ ', intended: '→ ', interceptor: 'INT ', defender: 'by ', breakup: 'PBU ',
  tackler: 'tkl ', tackler2: '+ ', sacker1: 'sack ', sacker2: '+ ' };
function renderWho() {
  if (!flow) { padWhoEl.textContent = ''; return; }
  const parts = [];
  for (const st of flow.steps) {
    if (st.type !== 'number' || !(st.key in WHO_PREFIX) || !isNum(flow.data[st.key])) continue;
    parts.push(WHO_PREFIX[st.key] + tagOf(stepTeam(st.key), flow.data[st.key]));
  }
  padWhoEl.textContent = parts.join(' ');
}
function yardRef() { return (flow && flow.yref) || { spot: null }; }
function renderPadRef(ref, sideTeam) {
  if (ref.spot == null) { padRefEl.innerHTML = ''; return; }
  const from = escapeHtml(spotName(ref.spot));
  const raw = yardInput.value, val = Number(raw);
  if (raw === '') {
    const dd = ref.kind === 'gain' && ref.team ? ` <span class="dim">· ${escapeHtml(F.downAndDistance(ref.team, ref.down, ref.spot, ref.ltg, ref.inches))}</span>` : '';
    padRefEl.innerHTML = `<span class="dim">${ref.label}</span> ${from}${dd}`;
    return;
  }
  if (!Number.isInteger(val) || val < 1 || val > 50) { padRefEl.innerHTML = `<span class="bad">Yard line must be 1–50</span>`; return; }
  const to = F.pos(sideTeam, val);
  const arrow = `${from} <span class="dim">→</span> ${escapeHtml(spotName(to))}`;
  if (ref.kind === 'none' || !ref.team) { padRefEl.innerHTML = arrow; return; }
  const gain = F.gainFor(ref.team, ref.spot, to);
  const gainTxt = gain === 0 ? 'No gain' : `${gain > 0 ? '+' : '−'}${Math.abs(gain)}`;
  if (ref.kind === 'return') {
    padRefEl.innerHTML = `${arrow} <span class="dim">·</span> <span class="${gain < 0 ? 'bad' : ''}">return ${gainTxt}</span>`;
    return;
  }
  let note = '';
  if (!F.isGoalToGo(ref.team, ref.ltg) && to === ref.ltg) note = ` <span class="dim">·</span> <span class="good">on the line</span>`;
  else if (!F.isGoalToGo(ref.team, ref.ltg) && F.gainFor(ref.team, to, ref.ltg) <= 0) note = ` <span class="dim">·</span> <span class="good">1st down</span>`;
  else if (ref.down >= 4) note = ` <span class="dim">·</span> <span class="bad">turnover on downs</span>`;
  padRefEl.innerHTML = `${arrow} <span class="dim">·</span> <span class="${gain < 0 ? 'bad' : ''}">${gainTxt}</span>${note}`;
}

function renderPad() {
  document.body.classList.toggle('entering', mode !== 'idle');
  if (mode !== 'yard') padRefEl.innerHTML = '';
  renderWho();
  padNumber.style.display = (mode === 'number' || mode === 'yard') ? 'grid' : 'none';
  padYard.style.display = mode === 'yard' ? 'flex' : 'none';
  $('pad-choice').style.display = mode === 'choice' ? 'flex' : 'none';

  const skipBtn = $('pad-skip-btn');
  const fumbleBtn = $('pad-fumble-btn');

  if (mode === 'number') {
    padDisplay.innerHTML = `${escapeHtml(numBuffer)}<span class="caret"></span>`;
    padDisplay.classList.toggle('empty', !numBuffer);
    const step = flow.steps[flow.idx];
    // the name for the number being typed, so a wrong jersey is caught before ✓
    const shown = numBuffer || (getDefault(step) ? String(getDefault(step).num) : '');
    if (shown !== '') {
      const nm = rosterName(stepTeam(step.key), shown);
      padRefEl.innerHTML = nm ? `<span class="dim">#${escapeHtml(shown)}</span> ${escapeHtml(nm)}` : '';
    }
    skipBtn.style.display = (getDefault(step) || step.optional) ? 'block' : 'none';
    fumbleBtn.style.display = 'none';
  } else if (mode === 'yard') {
    const sideTeam = sideChoice === 'own' ? currentPosTeam : otherTeam(currentPosTeam);
    const ref = yardRef();
    if (!yardInput.value && ref.spot != null) {
      // faded reference spot; the first digit typed replaces it, and a blank box is never accepted
      padDisplay.innerHTML = `<span class="ghost">${escapeHtml(spotName(ref.spot))}</span><span class="caret"></span>`;
    } else {
      padDisplay.innerHTML = `${escapeHtml(abbrOf(sideTeam))} ${escapeHtml(yardInput.value)}<span class="caret"></span>`;
    }
    padDisplay.classList.toggle('empty', !yardInput.value);
    renderPadRef(ref, sideTeam);
    sideToggle.querySelectorAll('button').forEach(b => {
      b.classList.toggle('active', b.dataset.side === sideChoice);
      b.textContent = `${b.dataset.side === 'own' ? 'Own' : 'Opp'} · ${abbrOf(b.dataset.side === 'own' ? currentPosTeam : otherTeam(currentPosTeam))}`;
    });
    skipBtn.style.display = 'none';
    const allowed = typeof flow.allowFumble === 'function' ? flow.allowFumble(flow.data) : !!flow.allowFumble;
    fumbleBtn.style.display = allowed ? 'block' : 'none';
  } else if (mode === 'choice') {
    padDisplay.textContent = '—';
    padDisplay.classList.add('empty');
    const step = flow.steps[flow.idx];
    if (step.key === 'measure') {
      padDisplay.textContent = spotName(flow.data.spot);
      padDisplay.classList.remove('empty');
      padRefEl.innerHTML = `<span class="dim">Short:</span> next down is & inches`;
    }
    const wrap = $('pad-choice');
    wrap.innerHTML = '';
    if (step.options) {
      step.options.forEach(opt => {
        const b = document.createElement('button');
        b.className = 'choice-btn' + (opt.value === 'int' ? ' danger' : '');
        b.textContent = opt.label;
        b.addEventListener('click', () => {
          flow.data[step.key] = opt.value;
          flow.idx++;
          stepEnter();
        });
        wrap.appendChild(b);
      });
    }
    skipBtn.style.display = 'none';
    fumbleBtn.style.display = 'none';
  } else {
    padDisplay.textContent = '—';
    padDisplay.classList.add('empty');
    skipBtn.style.display = 'none';
    fumbleBtn.style.display = 'none';
  }
}

// ---------- Number pad ----------
padNumber.addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const key = btn.dataset.key;
  if (!key || !flow) return;               // Skip / Fumble have their own handlers
  clearPadAlert();
  if (mode === 'yard') {
    if (key === 'back') yardInput.value = yardInput.value.slice(0, -1);
    else if (key === 'ok') { submitYard(null); return; }
    else if (/^\d$/.test(key) && yardInput.value.length < 2) yardInput.value += key;
    renderPad();
    return;
  }
  const step = flow.steps[flow.idx];
  if (key === 'back') {
    if (!numBufferDirty) { numBuffer = ''; numBufferDirty = true; }
    else numBuffer = numBuffer.slice(0, -1);
  } else if (key === 'ok') {
    const dflt = getDefault(step);
    const val = numBuffer || (dflt ? String(dflt.num) : null);
    if (val == null) return;
    flow.data[step.key] = Number(val);
    flow.idx++;
    stepEnter();
    return;
  } else if (/^\d$/.test(key)) {
    if (!numBufferDirty) { numBuffer = ''; numBufferDirty = true; }
    if (numBuffer.length < 2) numBuffer += key;
  }
  renderPad();
});

$('pad-skip-btn').addEventListener('click', () => {
  if (!flow) return;
  const step = flow.steps[flow.idx];
  const dflt = getDefault(step);
  if (dflt) {
    flow.data[step.key] = numBuffer !== '' ? Number(numBuffer) : dflt.num;
    flow.idx++;
    stepEnter();
  } else if (step.optional) {
    flow.data[step.key] = null;
    flow.idx++;
    stepEnter();
  }
});

$('pad-fumble-btn').addEventListener('click', () => submitYard('fumble'));
$('pad-cancel').addEventListener('click', () => {
  flow = null; mode = 'idle'; activeKind = null;
  playTypeChips.forEach(c => c.classList.remove('active'));
  renderPad();
});
// tap outside the pad (on the field) to drop the play, like the cards; asks first once something was entered
document.addEventListener('click', e => {
  if (mode === 'idle' || !flow || topOverlay() || document.querySelector('dialog[open]')) return;
  if (e.target.closest('.entry-ui, .chip, #meta, #tobar, .tb-btn, .to-menu, .fab-col, .fab-menu, .cap-menu, #last-play, .toast, dialog, .overlay')) return;   // the clock and timeouts still work mid-entry
  e.preventDefault(); e.stopPropagation();
  const entered = flow.idx > 0 || numBufferDirty || !!yardInput.value;
  if (entered && !confirm('Drop this play? What you entered will be lost.')) return;
  $('pad-cancel').click();
}, true);
// hardware keyboard (tablets / testing on a laptop): digits, Backspace, Enter, Escape
document.addEventListener('keydown', e => {
  if (mode === 'idle' || document.querySelector('dialog[open]') || document.querySelector('.overlay:not(.hidden)')) return;
  if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'hidden') return;
  const k = /^\d$/.test(e.key) ? e.key : e.key === 'Backspace' ? 'back' : e.key === 'Enter' ? 'ok' : null;
  if (e.key === 'Escape') { $('pad-cancel').click(); return; }
  if (!k) return;
  const b = padNumber.querySelector(`[data-key="${k}"]`);
  if (b && padNumber.style.display !== 'none') { e.preventDefault(); b.click(); }
});

// ---------- Yard ----------
sideToggle.addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  sideChoice = btn.dataset.side; clearPadAlert();
  renderPad();
});
yardInput.addEventListener('keydown', e => { if (e.key === 'Enter') submitYard(null); });
$('yard-submit').addEventListener('click', () => submitYard(null));

function submitYard(extra) {
  // An empty box used to read as 0 and silently put the ball on the goal line. Goal-line finishes go
  // through Score Update, so a play must end on the 1–50.
  const raw = yardInput.value.trim();
  const val = Number(raw);
  if (raw === '' || !Number.isInteger(val) || val < 1 || val > 50) {
    if (extra === 'fumble') padAlert('Enter where the ball carrier was down first — the run keeps its yards, then log the fumble');
    else if (raw === '') padAlert('Type the spot. Faded = where it was snapped');
    else padAlert('Enter a yard line 1–50');
    return;
  }
  if (extra) flow.extra = extra;
  const team = sideChoice === 'own' ? currentPosTeam : otherTeam(currentPosTeam);
  const spot = F.pos(team, val);
  flow.data[flow.steps[flow.idx].key] = spot;
  flow.idx++;
  if (flow.idx >= flow.steps.length) finishFlow(extra);
  else stepEnter();
}

// A loud, in-place warning on the pad itself (a toast can hide under the pad).
function clearPadAlert() {
  if (!padHeader.classList.contains('alert')) return;
  clearTimeout(padAlert._t);
  padHeader.classList.remove('alert'); padDisplay.classList.remove('shake');
  if (flow && flow.steps[flow.idx]) padHeader.textContent = flow.steps[flow.idx].prompt;
}
padDisplay.addEventListener('animationend', () => padDisplay.classList.remove('shake'));
function padAlert(msg) {
  const step = flow && flow.steps[flow.idx];
  padHeader.textContent = msg; padHeader.classList.add('alert');
  padDisplay.classList.remove('shake'); void padDisplay.offsetWidth; padDisplay.classList.add('shake');
  if (navigator.vibrate) try { navigator.vibrate(120); } catch {}
  clearTimeout(padAlert._t);
  padAlert._t = setTimeout(() => { padHeader.classList.remove('alert'); padDisplay.classList.remove('shake'); if (flow && step === flow.steps[flow.idx]) padHeader.textContent = step.prompt; }, 3200);
}

function finishFlow(extra) {
  const fn = flow.onSubmit;
  const data = flow.data;
  const ex = extra || flow.extra || null;
  flow = null; mode = 'idle'; activeKind = null;
  playTypeChips.forEach(c => c.classList.remove('active'));
  renderPad();
  fn(data, ex);
}

// ---------- Undo / History ----------
undoBtn.addEventListener('click', () => {
  if (events.length <= BASE_EVENTS) return;
  const gone = events.pop(); persist(); resyncClockAfterUndo([gone]); render();
});
// Tapping the caption opens Undo / Play-by-play. Tapping the field brings the last caption back.
const capMenu = $('cap-menu'), capMenuWhat = $('cap-menu-what');
function openCapMenu() {
  clearTimeout(capTimer);
  if (capAnim) capAnim.pause();
  const e = replay(setup, events).entries.at(-1);
  capMenuWhat.textContent = e ? `Last: ${e.text}` : '';
  capMenu.hidden = false;
  document.body.classList.add('menu-open');
}
function closeCapMenu(keepCaption = false) {
  if (capMenu.hidden) return;
  capMenu.hidden = true;
  document.body.classList.remove('menu-open');
  if (capAnim) capAnim.play();
  if (!keepCaption) { clearTimeout(capTimer); capTimer = setTimeout(hideCaption, 6000); }
}
lastPlayEl.addEventListener('click', e => { e.stopPropagation(); capMenu.hidden ? openCapMenu() : closeCapMenu(); });
capMenu.addEventListener('click', e => e.stopPropagation());
document.addEventListener('click', () => closeCapMenu());
undoBtn.addEventListener('click', () => { closeCapMenu(true); showToast('Play undone'); });
historyBtn.addEventListener('click', () => closeCapMenu());
historyBtn.addEventListener('click', () => { openQuiet(logDialog); requestAnimationFrame(() => { logList.scrollTop = logList.scrollHeight; }); });
logClose.addEventListener('click', () => logDialog.close());

// ---------- FAB handlers ----------
['fab-score', 'fab-possession', 'fab-penalty', 'fab-bigplay'].forEach(id => $(id).addEventListener('click', e => { e.stopPropagation(); openFabMenu(id); }));

// ============================================================
// SCORE OVERLAY
// ============================================================
const SCORE_TYPES = [
  { id: 'td_pass',            label: 'TD — Pass' },
  { id: 'td_rush',            label: 'TD — Rush' },
  { id: 'td_int_return',      label: 'Pick Six' },
  { id: 'td_fumble_return',   label: 'Fumble Return TD' },
  { id: 'td_kick_return',     label: 'Kick Return TD' },
  { id: 'td_punt_return',     label: 'Punt Return TD' },
  { id: 'fg',                 label: 'Field Goal' },
  { id: 'safety',             label: 'Safety' },
];

const OFFENSIVE_SCORES = ['td_pass', 'td_rush', 'fg'];

let scoreDraft = { team: 'US', type: 'td_pass', made: true };

function openScoreOverlay(type = 'td_pass') {
  pendingOverlay = 'score';
  const g = replay(setup, events);
  scoreDraft.type = type;
  scoreDraft.team = g.st.offense;
  scoreDraft.made = true;
  scoreDraft.vals = {};
  scoreDraft.catchside = 'own';
  scoreDraft.unlocked = false;
  showOv(ovScore);
  renderScoreOverlay();
}
function closeScoreOverlay() { pendingOverlay = null; ovScore.classList.add('hidden'); }

// Who a score type belongs to. Offensive scores lock to the team with the ball; defensive scores and
// punt returns lock to the other team; a kickoff return locks to the receiving team when it's known.
function scoreLock(t, g) {
  const off = g.st.offense;
  if (['td_pass', 'td_rush', 'fg'].includes(t)) return off ? { team: off, why: 'Offensive score' } : null;
  if (['safety', 'td_int_return', 'td_fumble_return'].includes(t)) return off ? { team: otherTeam(off), why: 'Defensive score' } : null;
  if (t === 'td_punt_return') return off ? { team: otherTeam(off), why: 'Punt return' } : null;
  if (t === 'td_kick_return') {
    const recv = g.st.awaitingPossession && g.st.awaitingPossession.suggestedOffense;
    return recv ? { team: recv, why: 'Kick return' } : null;
  }
  return null;
}
const RETURN_TD = t => t === 'td_kick_return' || t === 'td_punt_return';
function saveScoreInputs() {
  scoreDraft.vals = scoreDraft.vals || {};
  ovScore.querySelectorAll('#ov-score-body input').forEach(i => { scoreDraft.vals[i.id] = i.value; });
}
// Where a kick was caught → absolute position. 'ez' = in the RETURNER's end zone, `yd` yards deep.
function catchAbs(side, yd, returnTeam) {
  if (side === 'ez') return returnTeam === 'US' ? -yd : 100 + yd;
  return F.pos(side === 'own' ? returnTeam : otherTeam(returnTeam), yd);
}

function renderScoreOverlay() {
  const t = scoreDraft.type;
  const g = replay(setup, events);
  const offTeam = g.st.offense;
  const lock = scoreDraft.unlocked ? null : scoreLock(t, g);
  if (lock) scoreDraft.team = lock.team;
  const team = scoreDraft.team || offTeam || 'US';
  const kicking = otherTeam(team);
  const v = (id, dflt = '') => escapeHtml(scoreDraft.vals && scoreDraft.vals[id] != null ? scoreDraft.vals[id] : dflt);

  const ytg = offTeam ? F.yardsToGoal(offTeam, g.st.pos) : '';
  const field = (id, label, dflt = '') => `<div class="ov-row"><label>${label}</label><input id="${id}" inputmode="numeric" value="${v(id, dflt)}"></div>`;
  const teamBtn = side => {
    const isLocked = lock && lock.team !== side;
    return `<button data-sfield="team" data-svalue="${side}" class="${team === side ? 'active' : ''}${isLocked ? ' locked' : ''}" ${isLocked ? 'disabled' : ''}>${escapeHtml(game.teams[side].short || side)}</button>`;
  };
  const cs = scoreDraft.catchside || 'own';

  ovScore.querySelector('#ov-score-body').innerHTML = `
    <div class="ov-row"><label>Type</label>
      <select id="score-type">
        ${SCORE_TYPES.map(x => `<option value="${x.id}" ${x.id === t ? 'selected' : ''}>${x.label}</option>`).join('')}
      </select>
    </div>
    <div class="ov-row"><label>Scoring team</label>
      <div class="seg">${teamBtn('US')}${teamBtn('OPP')}</div>
      ${lock ? lockBtn(`${lock.why} — locked to ${escapeHtml(game.teams[lock.team].short || lock.team)}`) : ''}
    </div>
    ${t === 'td_pass' ? field('s-passer', 'Passer #', starterNum(team, 'qb')) + field('s-receiver', 'Receiver #') + field('s-yards', 'Yards', ytg) : ''}
    ${t === 'td_rush' ? field('s-carrier', 'Carrier #') + field('s-yards', 'Yards', ytg) : ''}
    ${t === 'td_int_return' ? field('s-returner', 'Intercepted by #') + field('s-thrower', 'Thrown by #', starterNum(kicking, 'qb')) + field('s-yards', 'Return yards') : ''}
    ${t === 'td_fumble_return' ? field('s-returner', 'Recovered by #') + field('s-fumbler', 'Fumbled by #') + field('s-forcedby', 'Forced by #') + field('s-yards', 'Return yards') : ''}
    ${RETURN_TD(t) ? field('s-returner', 'Returner #') + field('s-kicker', (t === 'td_punt_return' ? 'Punter' : 'Kicker') + ' #', kickerNum(kicking, t === 'td_punt_return' ? 'p' : 'k')) + `
      <div class="ov-row"><label>Caught at</label>
        <div class="catch-row">
          <button class="side-btn ${cs === 'own' ? 'active' : ''}" data-scatch="own">Own</button>
          <button class="side-btn ${cs === 'opp' ? 'active' : ''}" data-scatch="opp">Opp</button>
          <button class="side-btn ${cs === 'ez' ? 'active' : ''}" data-scatch="ez">End zone</button>
          <input id="s-catch" inputmode="numeric" placeholder="${cs === 'ez' ? 'yds deep' : '0–50'}" value="${v('s-catch')}">
        </div>
        <div class="lock-note">Return yards and the ${t === 'td_punt_return' ? 'punt' : 'kick'} distance are worked out from this spot.</div>
      </div>
      ${t === 'td_kick_return' ? field('s-kickspot', 'Kicked from (kicking team\'s own yard line)', RULES.kickoffSpotYd) : ''}` : ''}
    ${t === 'fg' ? field('s-kicker', 'Kicker #', kickerNum(team, 'k')) + field('s-distance', 'Distance', ytg !== '' ? ytg + 17 : '') + `
      <div class="ov-row"><label>Result</label><div class="seg">
        <button data-sfield="made" data-svalue="true" class="${scoreDraft.made ? 'active' : ''}">Made</button>
        <button data-sfield="made" data-svalue="false" class="${!scoreDraft.made ? 'active' : ''}">Missed</button>
      </div></div>` : ''}
    ${t === 'safety' ? field('s-causedby', 'Tackled in end zone by #') + `<div class="lock-note warn">⚠ Safety: ${escapeHtml(game.teams[team].short || team)} receives 2 points and the ball on the free kick.</div>` : ''}
  `;
  ovScore.querySelectorAll('[data-sfield]').forEach(b => b.addEventListener('click', () => {
    if (b.disabled) return;
    saveScoreInputs();
    const f = b.dataset.sfield, val = b.dataset.svalue;
    if (f === 'made') scoreDraft.made = val === 'true'; else scoreDraft[f] = val;
    renderScoreOverlay();
  }));
  ovScore.querySelectorAll('[data-scatch]').forEach(b => b.addEventListener('click', () => {
    saveScoreInputs(); scoreDraft.catchside = b.dataset.scatch; renderScoreOverlay();
  }));
  ovScore.querySelector('#score-type').addEventListener('change', e => {
    saveScoreInputs(); scoreDraft.type = e.target.value; renderScoreOverlay();
  });
  wireUnlock(ovScore, () => { saveScoreInputs(); scoreDraft.unlocked = true; renderScoreOverlay(); });
  nameHints(ovScore, id => {
    const tm = scoreDraft.team || 'US', ot = otherTeam(tm), ty = scoreDraft.type;
    if (['s-passer', 's-receiver', 's-carrier', 's-returner', 's-forcedby', 's-causedby'].includes(id)) return tm;
    if (id === 's-thrower' || id === 's-fumbler') return ot;
    if (id === 's-kicker') return ty === 'fg' ? tm : ot;
    return null;
  });
}

function submitScore() {
  saveScoreInputs();
  const t = scoreDraft.type;
  const g = replay(setup, events);
  const num = id => { const raw = String((scoreDraft.vals || {})[id] ?? '').trim(); if (raw === '') return null; const n = Number(raw); return Number.isFinite(n) && n >= 0 ? n : null; };
  const pos = id => num(id);   // jersey numbers, 0 included
  const team = scoreDraft.team || g.st.offense;
  const other = otherTeam(team);
  const ref = (side, n) => (n != null ? (side === 'US' ? us(n) : opp(n)) : undefined);
  const ev = { type: 'score', team, scoreType: t };

  if (t === 'td_pass') {
    ev.passer = ref(team, pos('s-passer')); ev.receiver = ref(team, pos('s-receiver')); ev.yards = num('s-yards') || 0;
  } else if (t === 'td_rush') {
    ev.carrier = ref(team, pos('s-carrier')); ev.yards = num('s-yards') || 0;
  } else if (t === 'td_int_return') {
    ev.returner = ref(team, pos('s-returner')); ev.passer = ref(other, pos('s-thrower')); ev.yards = num('s-yards') || 0;
  } else if (t === 'td_fumble_return') {
    ev.returner = ref(team, pos('s-returner')); ev.fumbledBy = ref(other, pos('s-fumbler'));
    ev.forcedBy = ref(team, pos('s-forcedby')); ev.yards = num('s-yards') || 0;
  } else if (RETURN_TD(t)) {
    const yd = num('s-catch');
    const cs = scoreDraft.catchside || 'own';
    if (yd == null || (cs !== 'ez' && yd > 50) || (cs === 'ez' && yd > 10)) { showToast(cs === 'ez' ? 'Enter how deep in the end zone (0–10)' : 'Enter where it was caught (0–50)'); return; }
    const caught = catchAbs(cs, yd, team);
    const from = t === 'td_kick_return' ? F.pos(other, num('s-kickspot') ?? RULES.kickoffSpotYd) : g.st.pos;
    ev.returner = ref(team, pos('s-returner')); ev.kicker = ref(other, pos('s-kicker'));
    ev.yards = F.yardsToGoal(team, caught);            // can top 100 on a catch deep in the end zone
    ev.distance = F.gainFor(other, from, caught);      // kick / punt distance to the catch
  } else if (t === 'fg') {
    ev.kicker = ref(team, pos('s-kicker')); ev.distance = num('s-distance') || 0;
    if (!scoreDraft.made) ev.missed = true;
  } else if (t === 'safety') {
    ev.causedBy = ref(team, pos('s-causedby'));   // the tackler is on the defense, i.e. the scoring team
  }
  for (const k of Object.keys(ev)) if (ev[k] === undefined) delete ev[k];
  pushEvent(ev); persist(); closeScoreOverlay(); render(); showToast('Score logged');
}
ovScore.querySelector('#ov-score-submit').addEventListener('click', submitScore);
ovScore.querySelector('#ov-score-cancel').addEventListener('click', closeScoreOverlay);

// ============================================================
// POSSESSION OVERLAY
// ============================================================
const POSS_TYPES = [
  { id: 'kickoff',     label: 'Kickoff' },
  { id: 'punt',        label: 'Punt' },
  { id: 'interception',label: 'Interception' },
  { id: 'fumble',      label: 'Fumble Recovery' },
  { id: 'blocked_punt',label: 'Blocked Punt' },
  { id: 'blocked_fg',  label: 'Blocked FG' },
  { id: 'missed_fg',   label: 'Missed FG' },
  { id: 'downs',       label: 'Turnover on Downs' },
  { id: 'free_kick',   label: 'Free Kick (after safety)' },
  { id: 'ot',          label: 'Overtime series (opp. 25)' },
];

let possDraft = {};
const KICK_RET = r => r === 'kickoff' || r === 'punt' || r === 'free_kick';
const KICKER_NEEDED = r => KICK_RET(r) || r === 'blocked_punt' || r === 'blocked_fg' || r === 'missed_fg';

function autoNewOffense(reason, currentOff) {
  switch (reason) {
    case 'kickoff': {
      // If the most recent event was a score or try, the scoring team just kicked off
      const last = events[events.length - 1];
      if (last && (last.type === 'score' || last.type === 'try')) {
        return otherTeam(last.team);
      }
      return otherTeam(currentOff);
    }
    case 'punt':
    case 'interception':
    case 'fumble':
    case 'blocked_punt':
    case 'blocked_fg':
    case 'downs':
      return otherTeam(currentOff);
    default:
      return currentOff;
  }
}

// Who gets the ball is fixed for punts, interceptions, downs and missed FGs (the other team), and for a
// kickoff when the engine knows the receiving team. Fumbles and blocked kicks can go either way.
function possLock(reason, g) {
  const off = g.st.offense;
  if (['punt', 'interception', 'downs', 'missed_fg'].includes(reason)) return off ? { team: otherTeam(off), why: 'Change of possession' } : null;
  if (reason === 'kickoff' || reason === 'free_kick' || reason === 'ot') {
    const recv = g.st.awaitingPossession && g.st.awaitingPossession.suggestedOffense;
    return recv ? { team: recv, why: reason === 'ot' ? 'Next overtime series' : 'Receiving team' } : null;
  }
  return null;
}

function openPossessionOverlay(reason, preset = {}) {
  pendingOverlay = 'possession';
  // Ball → Fumble right after a play: assume it came on that play (carrier, tackler, spot), like the pad's Fumble button
  if (reason === 'fumble' && !preset.linked) {
    const last = events[events.length - 1];
    if (last && last.type === 'play' && (last.kind === 'run' || last.kind === 'sack' || (last.kind === 'pass' && last.completed))) {
      const carrier = last.kind === 'run' ? last.carrier : last.kind === 'sack' ? last.passer : last.receiver;
      const stopper = last.kind === 'sack' ? (last.sackers || [])[0] : (last.tackles || [])[0];
      preset = { ...preset, linked: last.id, fumbledBy: carrier ? carrier.num : null, forcedBy: stopper ? stopper.num : null, recoverAt: last.spot ?? null };
    }
  }
    const g = replay(setup, events);
  const curOff = g.st.offense;

  // Compute a sensible default if no reason was supplied (e.g. from the FAB)
  let newReason = reason;
  if (!newReason) {
    const last = events[events.length - 1];
    if (last && (last.type === 'score' || last.type === 'try' || last.type === 'quarter')) {
      newReason = 'kickoff';
    } else if (g.st.down >= 4) {
      newReason = 'downs';
    } else {
      newReason = 'punt';
    }
  }
  possDraft = {
    reason: newReason,
    offense: preset.offense || autoNewOffense(newReason, curOff),
    touchback: false,
    fairCatch: false,
    prefillFumbledBy: preset.fumbledBy ?? null,
    linked: preset.linked || null,
    prefillPasser: preset.passer ?? null,
    prefillReceiver: preset.receiver ?? null,
    inheritSpot: preset.inheritSpot ?? null,
    kickSpotOwn: 40,       // default: kicking team's own 40 for kickoffs
    catchSpot: '',
    returnEnd: '',
    // cached input values across re-renders
    v_kicker: '', v_returner: '', v_passer: '', v_intended: '', v_interceptor: '',
    v_recov: '', v_fum: '', v_force: '', v_block: '', v_spot: '', v_catch: '',
    v_override: '', v_returnEnd: '',
  };
  // Pre-fill inherit spot (turnover on downs)
  if (possDraft.inheritSpot != null) {
    const { side, yd } = F.yardLine(possDraft.inheritSpot);
    if (side) {
      possDraft.sideChoice = side === possDraft.offense ? 'own' : 'opp';
      possDraft.v_spot = String(yd);
    } else {
      possDraft.sideChoice = 'own';
      possDraft.v_spot = '50';
    }
  } else {
    possDraft.sideChoice = 'own';
  }
  {
    const kickTeam = ['kickoff', 'onside', 'free_kick'].includes(newReason) ? otherTeam(possDraft.offense) : curOff;
    if (['kickoff', 'onside', 'free_kick', 'missed_fg', 'blocked_fg'].includes(newReason)) possDraft.v_kicker = String(kickerNum(kickTeam, 'k') ?? '');
    if (newReason === 'punt' || newReason === 'blocked_punt') possDraft.v_kicker = String(kickerNum(kickTeam, 'p') ?? '');
  }
  if (newReason === 'ot') { possDraft.v_spot = String(RULES.otStartYd); possDraft.sideChoice = 'opp'; possDraft.pside = 'opp'; }
  if (newReason === 'interception') possDraft.v_passer = String(preset.passer ?? starterNum(curOff, 'qb'));
  if (newReason === 'fumble') {
    possDraft.v_fum = String(preset.fumbledBy ?? '');
    if (isNum(preset.forcedBy)) possDraft.v_force = String(preset.forcedBy);
    if (preset.recoverAt != null) {               // recovered where the play ended; "returned to" stays blank = no return
      const { side, yd } = F.yardLine(preset.recoverAt);
      possDraft.takeside = !side || side === possDraft.offense ? 'own' : 'opp';
      possDraft.v_takeAt = String(yd);
    }
  }

  $('ov-poss-title').textContent = !events.length && newReason === 'kickoff' ? 'Opening Kickoff' : 'Possession Update';
  ovPoss.classList.toggle('full', !events.length && newReason === 'kickoff');
  showOv(ovPoss, 'poss:' + newReason);
  renderPossOverlay();
}
function closePossOverlay() { pendingOverlay = null; ovPoss.classList.add('hidden'); }

function savePossInputs() {
  const grab = id => ovPoss.querySelector('#'+id)?.value ?? '';
  possDraft.v_kicker = grab('p-kicker');
  possDraft.v_returner = grab('p-returner');
  possDraft.v_passer = grab('p-passer');
  possDraft.v_intended = grab('p-intended');
  possDraft.v_interceptor = grab('p-interceptor');
  possDraft.v_recov = grab('p-recov');
  possDraft.v_fum = grab('p-fum');
  possDraft.v_force = grab('p-force');
  possDraft.v_block = grab('p-block');
  possDraft.v_spot = grab('p-spot');
  possDraft.v_catch = grab('p-catch');
  possDraft.v_returnEnd = grab('p-return-end');
  possDraft.v_override = grab('p-override');
  possDraft.v_takeAt = grab('p-takeat');
  possDraft.v_tackle = grab('p-tackle');
  if (ovPoss.querySelector('#p-fgdist')) possDraft.v_fgdist = grab('p-fgdist');
}

function renderPossOverlay() {
  const r = possDraft.reason;
  const g = replay(setup, events);
  // a punt is kicked from the line of scrimmage: fill it in (relative to the punting team) unless typed over
  if (r === 'punt' && possDraft.v_override === '' && g.st.offense && g.st.pos != null) {
    const { side, yd } = F.yardLine(g.st.pos);
    possDraft.kickside = !side || side === g.st.offense ? 'own' : 'opp';
    possDraft.v_override = String(yd);
  }
  if (r !== 'punt' && possDraft.kickside) { possDraft.kickside = 'own'; }
  const lock = possDraft.unlocked ? null : possLock(r, g);
  if (lock) possDraft.offense = lock.team;
  const offBtn = side => {
    const isLocked = lock && lock.team !== side;
    return `<button data-pfield="offense" data-pvalue="${side}" class="${possDraft.offense === side ? 'active' : ''}${isLocked ? ' locked' : ''}" ${isLocked ? 'disabled' : ''}>${escapeHtml(game.teams[side].short || side)}</button>`;
  };

  ovPoss.querySelector('#ov-poss-body').innerHTML = `
    <div class="ov-row"><label>Reason</label>
      <select id="poss-reason">
        ${POSS_TYPES.map(t => `<option value="${t.id}" ${t.id===r?'selected':''}>${t.label}</option>`).join('')}
      </select>
    </div>
    <div class="ov-row"><label>New Offense</label>
      <div class="seg">
        ${offBtn('US')}${offBtn('OPP')}
      </div>
      ${lock ? lockBtn(`${lock.why} — locked to ${escapeHtml(game.teams[lock.team].short || lock.team)}`) : r === 'fumble' ? '<div class="lock-note">Pick the team that recovered — the offense can keep it.</div>' : (r === 'blocked_punt' || r === 'blocked_fg') ? '<div class="lock-note">Pick the team that recovered the blocked kick.</div>' : ''}
    </div>

    ${KICKER_NEEDED(r) ? `
      <div class="ov-row"><label>Kicker #</label><input id="p-kicker" inputmode="numeric" value="${possDraft.v_kicker}"></div>
    ` : ''}
    ${KICK_RET(r) ? `
      <div class="ov-row"><label>Returner #</label><input id="p-returner" inputmode="numeric" value="${possDraft.v_returner}"></div>
      <div class="ov-row"><label>Caught at</label>
        <div style="display:flex;gap:6px">
          <button class="side-btn" data-catchside="own">Own</button>
          <button class="side-btn" data-catchside="opp">Opp</button>
          <button class="side-btn" data-catchside="ez">End zone</button>
          <input id="p-catch" inputmode="numeric" placeholder="${possDraft.catchside === 'ez' ? 'yds deep' : '0–50'}" value="${possDraft.v_catch}" style="flex:1;min-width:0">
        </div>
      </div>
      <div class="ov-row"><label>Tackled at</label>
        <div style="display:flex;gap:6px">
          <button class="side-btn" data-returnside="own">Own</button>
          <button class="side-btn" data-returnside="opp">Opp</button>
          <input id="p-return-end" inputmode="numeric" placeholder="0–50" value="${possDraft.v_returnEnd}" style="flex:1">
        </div>
      </div>
      <div class="ov-row"><label>${r === 'punt' ? 'Punted from (line of scrimmage)' : 'Kicked from (kicking team\'s own yard line)'}</label>
        <div class="catch-row">
          ${r === 'punt' ? `<button class="side-btn ${possDraft.kickside !== 'opp' ? 'active' : ''}" data-kickside="own">Own</button><button class="side-btn ${possDraft.kickside === 'opp' ? 'active' : ''}" data-kickside="opp">Opp</button>` : ''}
          <input id="p-override" inputmode="numeric" placeholder="${r==='free_kick' ? RULES.freeKickSpotYd : r==='kickoff' ? RULES.kickoffSpotYd : '0–50'}" value="${possDraft.v_override}">
        </div>
        ${r === 'punt' ? '<div class="lock-note">Filled in from the current down &amp; spot.</div>' : ''}
      </div>
      <div class="ov-row"><label>Touchback</label><div class="seg">
        <button data-pfield="touchback" data-pvalue="false" class="${!possDraft.touchback?'active':''}">No</button>
        <button data-pfield="touchback" data-pvalue="true"  class="${possDraft.touchback?'active':''}">Yes</button>
      </div></div>
      <div class="ov-row"><label>Fair Catch</label><div class="seg">
        <button data-pfield="fairCatch" data-pvalue="false" class="${!possDraft.fairCatch?'active':''}">No</button>
        <button data-pfield="fairCatch" data-pvalue="true"  class="${possDraft.fairCatch?'active':''}">Yes</button>
      </div></div>
    ` : ''}

    ${r==='interception' ? `
      <div class="ov-row"><label>Passer #</label><input id="p-passer" inputmode="numeric" value="${possDraft.v_passer}"></div>
      <div class="ov-row"><label>Intended Receiver #</label><input id="p-intended" inputmode="numeric" value="${possDraft.v_intended}"></div>
      <div class="ov-row"><label>Interceptor #</label><input id="p-interceptor" inputmode="numeric" value="${possDraft.v_interceptor}"></div>
      <div class="ov-row"><label>Intercepted at</label>
        <div style="display:flex;gap:6px">
          <button class="side-btn" data-takeside="own">Own</button>
          <button class="side-btn" data-takeside="opp">Opp</button>
          <input id="p-takeat" inputmode="numeric" placeholder="0–50" value="${possDraft.v_takeAt || ''}" style="flex:1;min-width:0">
        </div>
        <div class="lock-note">Return yards are counted from here to the new spot. Own/Opp = the team that took the ball.</div>
      </div>
    ` : ''}

    ${(r==='fumble'||r==='blocked_punt'||r==='blocked_fg') ? `
      <div class="ov-row"><label>Recovered by #</label><input id="p-recov" inputmode="numeric" value="${possDraft.v_recov}"></div>
    ` : ''}
    ${r==='fumble' ? `
      <div class="ov-row"><label>Fumbled by #</label><input id="p-fum" inputmode="numeric" value="${possDraft.prefillFumbledBy ?? possDraft.v_fum}"></div>
      <div class="ov-row"><label>Forced by #</label><input id="p-force" inputmode="numeric" value="${possDraft.v_force}"></div>
      <div class="ov-row"><label>Recovered at</label>
        <div style="display:flex;gap:6px">
          <button class="side-btn" data-takeside="own">Own</button>
          <button class="side-btn" data-takeside="opp">Opp</button>
          <input id="p-takeat" inputmode="numeric" placeholder="0–50" value="${possDraft.v_takeAt || ''}" style="flex:1;min-width:0">
        </div>
        <div class="lock-note">Return yards are counted from here to the new spot. Own/Opp = the team that took the ball.</div>
      </div>
    ` : ''}
    ${(r==='missed_fg'||r==='blocked_fg') ? `
      <div class="ov-row"><label>Field goal distance</label><input id="p-fgdist" inputmode="numeric" value="${possDraft.v_fgdist ?? (g.st.offense ? F.yardsToGoal(g.st.offense, g.st.pos) + 17 : '')}"></div>
    ` : ''}
    ${(r==='blocked_punt'||r==='blocked_fg') ? `
      <div class="ov-row"><label>Blocked by #</label><input id="p-block" inputmode="numeric" value="${possDraft.v_block}"></div>
    ` : ''}

    ${(KICK_RET(r) && !possDraft.touchback && !possDraft.fairCatch) || ['interception', 'fumble', 'blocked_punt', 'blocked_fg'].includes(r) ? `
      <div class="ov-row"><label>Return tackled by # (optional)</label><input id="p-tackle" inputmode="numeric" placeholder="34 — or 34, 52 for an assist" value="${escapeHtml(possDraft.v_tackle || '')}"></div>
    ` : ''}
    ${!KICK_RET(r) || possDraft.touchback ? `
      <div class="ov-row"><label>${possDraft.touchback ? 'New spot (after touchback)' : (r === 'interception' || r === 'fumble') ? 'Returned to (new spot) — blank if no return' : 'New spot'}</label>
        <div style="display:flex;gap:6px">
          <button class="side-btn" data-pside="own">Own</button>
          <button class="side-btn" data-pside="opp">Opp</button>
          <input id="p-spot" inputmode="numeric" placeholder="0–50" value="${possDraft.v_spot}" style="flex:1">
        </div>
      </div>
    ` : ''}  `;

  // Toggles update in place (do NOT re-render — would wipe typed fields)
    ovPoss.querySelectorAll('[data-pfield]').forEach(b => {
    b.addEventListener('click', () => {
      const f = b.dataset.pfield, v = b.dataset.pvalue;
      if (f === 'touchback' || f === 'fairCatch') {
        possDraft[f] = v === 'true';
        if (f === 'touchback') {
          savePossInputs();
          if (possDraft.touchback) {
            const yard = possDraft.reason === 'punt' ? 20 : 25;
            possDraft.v_spot = String(yard);
            possDraft.pside = 'own';
            possDraft.v_returnEnd = '';
            possDraft.v_catch = '';
          }
          renderPossOverlay();
          return;
        }
      } else possDraft[f] = v;
      b.parentElement.querySelectorAll('button').forEach(x => {
        x.classList.toggle('active', x.dataset.pvalue === v);
      });
    });
  });

  // Reason change: save inputs, re-render
    ovPoss.querySelector('#poss-reason').addEventListener('change', e => {
    savePossInputs();
    possDraft.reason = e.target.value;
    // a new reason re-derives who gets the ball (the old offense stayed put before)
    possDraft.offense = autoNewOffense(possDraft.reason, replay(setup, events).st.offense);
    possDraft.v_override = '';
    if (possDraft.touchback) {
      possDraft.v_spot = String(possDraft.reason === 'punt' ? 20 : 25);
    }
    renderPossOverlay();
  });

  // Side toggles
  ['catchside', 'returnside', 'pside', 'takeside'].forEach(attr => {
    const btns = ovPoss.querySelectorAll(`[data-${attr}]`);
    if (!btns.length) return;
    let current = 'own';
    btns.forEach(b => b.addEventListener('click', () => {
      current = b.dataset[attr];
      btns.forEach(x => x.classList.toggle('active', x.dataset[attr] === current));
      possDraft[attr] = current;
      if (attr === 'catchside') { const ci = ovPoss.querySelector('#p-catch'); if (ci) ci.placeholder = current === 'ez' ? 'yds deep' : '0–50'; }
    }));
    // keep the user's pick across re-renders; the new-spot side starts from the prefilled spot (downs, fumbles)
    possDraft[attr] = possDraft[attr] || (attr === 'pside' && possDraft.sideChoice) || 'own';
  });

  ovPoss.querySelectorAll('[data-kickside]').forEach(b => b.addEventListener('click', () => {
    possDraft.kickside = b.dataset.kickside;
    ovPoss.querySelectorAll('[data-kickside]').forEach(x => x.classList.toggle('active', x === b));
  }));

  // Restore toggle active states from possDraft after any re-render
  ovPoss.querySelectorAll('[data-catchside]').forEach(x => x.classList.toggle('active', x.dataset.catchside === (possDraft.catchside || 'own')));
  ovPoss.querySelectorAll('[data-returnside]').forEach(x => x.classList.toggle('active', x.dataset.returnside === (possDraft.returnside || 'own')));
  ovPoss.querySelectorAll('[data-takeside]').forEach(x => x.classList.toggle('active', x.dataset.takeside === (possDraft.takeside || 'own')));
  ovPoss.querySelectorAll('[data-pside]').forEach(x => x.classList.toggle('active', x.dataset.pside === (possDraft.pside || possDraft.sideChoice || 'own')));
  ovPoss.querySelectorAll('[data-pfield="offense"]').forEach(x => x.classList.toggle('active', x.dataset.pvalue === possDraft.offense));
  ovPoss.querySelectorAll('[data-pfield="touchback"]').forEach(x => x.classList.toggle('active', (x.dataset.pvalue === 'true') === possDraft.touchback));
  ovPoss.querySelectorAll('[data-pfield="fairCatch"]').forEach(x => x.classList.toggle('active', (x.dataset.pvalue === 'true') === possDraft.fairCatch));
  wireUnlock(ovPoss, () => { savePossInputs(); possDraft.unlocked = true; renderPossOverlay(); });
  nameHints(ovPoss, id => {
    const r2 = possDraft.reason, off = possDraft.offense, oldOff = g.st.offense || otherTeam(off);
    const kicking = (r2 === 'kickoff' || r2 === 'free_kick') ? otherTeam(off) : oldOff;
    return ({ 'p-kicker': kicking, 'p-returner': off, 'p-passer': oldOff, 'p-intended': oldOff, 'p-interceptor': off, 'p-recov': off,
      'p-fum': oldOff, 'p-force': otherTeam(oldOff), 'p-block': otherTeam(oldOff), 'p-tackle': KICK_RET(r2) ? kicking : oldOff })[id] || null;
  });
}

function submitPossession() {
  savePossInputs();
  const r = possDraft.reason;
  // Blank must mean "not entered". Number('') is 0, so an empty "Tackled at" box used to put the ball
  // on the goal line and an empty kick-spot box moved a kickoff to the kicker's end line.
  const grab = v => { const t = String(v ?? '').trim(); if (t === '') return null; const n = Number(t); return Number.isFinite(n) && n >= 0 ? n : null; };
  const grabVal = v => grab(v);   // jersey numbers, 0 included

  const offense = possDraft.offense;
  const gNow = replay(setup, events);
  // Who had the ball comes from the game state, NOT "the other team than the new offense" — that was
  // wrong whenever the kicking team recovers its own blocked kick or the offense recovers its fumble.
  const oldOff = gNow.st.offense || otherTeam(offense);
  const kickingTeam = (r === 'kickoff' || r === 'free_kick') ? otherTeam(offense) : oldOff;

  let spot = null;
  const sideMap = { own: offense, opp: otherTeam(offense) };
  // a spot box over 50 is a typo (e.g. 355 or 65): F.pos would quietly put the ball on the wrong side
  const over50 = [possDraft.v_spot, possDraft.v_returnEnd, possDraft.v_takeAt, possDraft.v_override]
    .some(v => { const n = grab(v); return n != null && n > 50; });
  if (over50) { showToast('Yard lines are 0–50. Check the spot boxes'); return; }

  if (KICK_RET(r)) {
    if (possDraft.touchback) {
      const pside = possDraft.pside || 'own';
      const yardVal = grab(possDraft.v_spot);
      const yard = yardVal != null ? yardVal : (r === 'punt' ? 20 : 25);
      spot = F.pos(sideMap[pside], yard);
    } else {
      const retSide = possDraft.returnside || 'own';
      const retYd = grab(possDraft.v_returnEnd);
      const catchSide = possDraft.catchside || 'own';
      const catchYd = grab(possDraft.v_catch);
      if (retYd != null) spot = F.pos(sideMap[retSide], retYd);
      else if (catchYd != null && catchSide !== 'ez') spot = F.pos(sideMap[catchSide], catchYd);
      if (spot == null) { showToast(catchSide === 'ez' ? 'Enter where the return was tackled' : 'Enter where it was caught or tackled'); return; }
    }
  } else {
    const pside = possDraft.pside || possDraft.sideChoice || 'own';
    const yardVal = grab(possDraft.v_spot);
    if (yardVal != null) spot = F.pos(sideMap[pside], yardVal);
    if (spot == null && (r === 'interception' || r === 'fumble')) {
      const ty0 = grab(possDraft.v_takeAt);
      if (ty0 != null) spot = F.pos((possDraft.takeside || 'own') === 'own' ? offense : otherTeam(offense), ty0);
    }
    if (spot == null) { showToast('Enter the new spot'); return; }
  }

  const ev = { type: 'possession', reason: r, offense, kickingTeam };
  if (possDraft.linked && events.some(e => e.id === possDraft.linked)) ev.linked = possDraft.linked;
  if (spot != null) ev.spot = spot;
  // these flags were collected by the toggles but never put on the event, so touchbacks and fair
  // catches were ignored and a touchback kickoff started from a stale ball position
  if (KICK_RET(r)) {
    ev.touchback = !!possDraft.touchback;
    ev.fairCatch = !!possDraft.fairCatch;
  }

  // Kickoff / punt: kick distance and return yards
  if (KICK_RET(r)) {
    const dfltOwn = r === 'kickoff' ? RULES.kickoffSpotYd : r === 'free_kick' ? RULES.freeKickSpotYd : null;
    const kickYardOwn = grab(possDraft.v_override) ?? dfltOwn;
    const kickSpotAbs = kickYardOwn != null
      ? F.pos(r === 'punt' && possDraft.kickside === 'opp' ? otherTeam(kickingTeam) : kickingTeam, kickYardOwn)
      : (r === 'punt' ? gNow.st.pos : F.pos(kickingTeam, RULES.kickoffSpotYd));

    ev.kickFrom = kickSpotAbs;
    if (possDraft.touchback) {
      ev.distance = F.yardsToGoal(kickingTeam, kickSpotAbs);
    } else {
      const catchSide = possDraft.catchside || 'own';
      const catchYd = grab(possDraft.v_catch);
      if (catchYd == null) { showToast('Enter where the kick was caught — it sets the kick and return yards'); return; }
      if (catchYd != null) {
        ev.catchAt = catchAbs(catchSide, catchYd, offense);
        const catchSpotAbs = catchAbs(catchSide, catchYd, offense);   // end-zone catches count the extra depth
        ev.distance = Math.abs(catchSpotAbs - kickSpotAbs);
        if (spot != null && spot !== catchSpotAbs && !possDraft.fairCatch) {
          ev.returnYards = Math.abs(spot - catchSpotAbs);
        }
      }
    }
  }

  // Individual refs
  if (KICKER_NEEDED(r)) {
    const k = grabVal(possDraft.v_kicker); if (k != null) ev.kicker = kickingTeam === 'US' ? us(k) : opp(k);
  }
  if (KICK_RET(r)) {
    const ret = grabVal(possDraft.v_returner); if (ret != null) ev.returner = offense === 'US' ? us(ret) : opp(ret);
  }
  if (r === 'interception') {
    const p = grabVal(possDraft.v_passer);     if (p != null)  ev.passer     = oldOff === 'US' ? us(p) : opp(p);
    const ir = grabVal(possDraft.v_intended);  if (ir != null) ev.receiver   = oldOff === 'US' ? us(ir) : opp(ir);
    const i = grabVal(possDraft.v_interceptor); if (i != null) ev.interceptor = offense === 'US' ? us(i) : opp(i);
  }
  if (r === 'fumble') {
    const rec = grabVal(possDraft.v_recov); if (rec != null) ev.recoveredBy = offense === 'US' ? us(rec) : opp(rec);
    const fum = grabVal(possDraft.v_fum);   if (fum != null) ev.fumbledBy   = oldOff === 'US' ? us(fum) : opp(fum);
    const fr = grabVal(possDraft.v_force);  if (fr != null)  ev.forcedBy    = otherTeam(oldOff) === 'US' ? us(fr) : opp(fr);
  }
  if (r === 'blocked_punt' || r === 'blocked_fg') {
    const rec = grabVal(possDraft.v_recov); if (rec != null) ev.recoveredBy = offense === 'US' ? us(rec) : opp(rec);
    const blk = grabVal(possDraft.v_block); if (blk != null) ev.blockedBy   = otherTeam(oldOff) === 'US' ? us(blk) : opp(blk);
  }

  if (r === 'interception' || r === 'fumble') {
    const ty = grab(possDraft.v_takeAt);
    if (ty != null && spot != null) {
      const takeAbs = F.pos((possDraft.takeside || 'own') === 'own' ? offense : otherTeam(offense), ty);
      ev.catchAt = takeAbs;
      ev.returnYards = Math.max(0, F.gainFor(offense, takeAbs, spot));
    }
  }
  if (r === 'missed_fg' || r === 'blocked_fg') { const fd = grab(possDraft.v_fgdist); if (fd) ev.distance = fd; }
  {
    // the return was stopped by the team that gave the ball up (kicking team / old offense)
    const stopper = KICK_RET(r) ? kickingTeam : oldOff;
    const nums = String(possDraft.v_tackle || '').split(/[^0-9]+/).filter(t => t !== '').map(Number).slice(0, 2);   // "1, 11" or "1,11"
    if (nums.length && stopper && !ev.touchback && !ev.fairCatch) ev.tacklers = nums.map(n => (stopper === 'US' ? us(n) : opp(n)));
  }
  pushEvent(ev); persist(); closePossOverlay(); render(); showToast('Possession logged');
}
ovPoss.querySelector('#ov-poss-submit').addEventListener('click', submitPossession);
ovPoss.querySelector('#ov-poss-cancel').addEventListener('click', closePossOverlay);

// ============================================================
// TRY OVERLAY
// ============================================================
let tryDraft = { team: 'US', tryType: 'kick', good: true };

function openTryOverlay(team) {
  pendingOverlay = 'try';
  tryDraft.team = team;
  showOv(ovTry);
  renderTryOverlay();
}
function closeTryOverlay() { pendingOverlay = null; ovTry.classList.add('hidden'); }

function renderTryOverlay() {
  const t = tryDraft.tryType;
  ovTry.querySelector('#ov-try-body').innerHTML = `
    <p style="color:var(--text-dim);font-size:13px;margin:0 0 12px">PAT for ${escapeHtml(game.teams[tryDraft.team].short||tryDraft.team)}</p>
    <div class="ov-row"><label>Type</label><div class="seg">
      <button data-tfield="tryType" data-tvalue="kick" class="${t==='kick'?'active':''}">PAT Kick</button>
      <button data-tfield="tryType" data-tvalue="rush" class="${t==='rush'?'active':''}">Rush 2pt</button>
      <button data-tfield="tryType" data-tvalue="pass" class="${t==='pass'?'active':''}">Pass 2pt</button>
    </div></div>
    ${t==='kick' ? `<div class="ov-row"><label>Kicker #</label><input id="t-kicker" inputmode="numeric" value="${kickerNum(tryDraft.team,'k')}"></div>` : ''}
    ${t==='rush' ? `<div class="ov-row"><label>Carrier #</label><input id="t-carrier" inputmode="numeric"></div>` : ''}
    ${t==='pass' ? `<div class="ov-row"><label>Passer #</label><input id="t-passer" inputmode="numeric" value="${starterNum(tryDraft.team,'qb')}"></div>` : ''}
    ${t==='pass' ? `<div class="ov-row"><label>Receiver #</label><input id="t-receiver" inputmode="numeric"></div>` : ''}
    <div class="ov-row"><label>Result</label><div class="seg">
      <button data-tfield="good" data-tvalue="true"  class="${tryDraft.good?'active':''}">Good</button>
      <button data-tfield="good" data-tvalue="false" class="${!tryDraft.good?'active':''}">No Good</button>
    </div></div>
  `;
  nameHints(ovTry, id => (/^t-(kicker|carrier|passer|receiver)$/.test(id) ? tryDraft.team : null));
  ovTry.querySelectorAll('[data-tfield]').forEach(b => {
    b.addEventListener('click', () => {
      const f = b.dataset.tfield, v = b.dataset.tvalue;
      if (f === 'good') tryDraft.good = v === 'true';
      else tryDraft[f] = v;
      b.parentElement.querySelectorAll('button').forEach(x => {
        x.classList.toggle('active', x.dataset.tvalue === v || x.dataset.tvalue === b.dataset.tvalue);
      });
      if (f === 'tryType') renderTryOverlay();
    });
  });
}

function submitTry() {
  const grab = id => { const el = ovTry.querySelector('#'+id); const t = el ? el.value.trim() : ''; return isNum(t) ? Number(t) : null; };
  const ev = { type: 'try', team: tryDraft.team, tryType: tryDraft.tryType, good: tryDraft.good };
  const isUS = tryDraft.team === 'US';
  if (tryDraft.tryType === 'kick') {
    const k = grab('t-kicker'); if (k != null) ev.kicker = isUS ? us(k) : opp(k);
  } else if (tryDraft.tryType === 'rush') {
    const c = grab('t-carrier'); if (c != null) ev.carrier = isUS ? us(c) : opp(c);
  } else if (tryDraft.tryType === 'pass') {
    const p = grab('t-passer');   if (p != null) ev.passer   = isUS ? us(p) : opp(p);
    const r = grab('t-receiver'); if (r != null) ev.receiver = isUS ? us(r) : opp(r);
  }
  pushEvent(ev); persist(); closeTryOverlay(); render(); showToast('Try logged');
}
ovTry.querySelector('#ov-try-submit').addEventListener('click', submitTry);

// ============================================================
// STATS VIEW  (live, derived from the event log on every open)
// ============================================================
const ovStats = $('ov-stats');
let statsTeam = 'US';
let statsTab = 'players';

const n1 = v => { const r = Math.round(v * 10) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1); };
const sv = (p, k) => p.s[k] ?? 0;
const tv = (t, k) => t[k] ?? 0;
const mmss = sec => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
const dash = (a, b) => `${n1(a)}-${n1(b)}`;

const PLAYER_CATS = [
  { title: 'Passing', has: p => sv(p, 'pass.att') > 0 || sv(p, 'pass.sacked') > 0, sort: p => sv(p, 'pass.yds'),
    cols: [['C/A', p => `${n1(sv(p, 'pass.cmp'))}/${n1(sv(p, 'pass.att'))}`], ['YDS', p => n1(sv(p, 'pass.yds'))], ['TD', p => n1(sv(p, 'pass.td'))],
           ['INT', p => n1(sv(p, 'pass.int'))], ['LNG', p => n1(sv(p, 'pass.long'))], ['SCK', p => n1(sv(p, 'pass.sacked'))]] },
  { title: 'Rushing', has: p => sv(p, 'rush.att') > 0, sort: p => sv(p, 'rush.yds'),
    cols: [['ATT', p => n1(sv(p, 'rush.att'))], ['YDS', p => n1(sv(p, 'rush.yds'))], ['AVG', p => p.d['rush.avg'] ?? '–'],
           ['LNG', p => n1(sv(p, 'rush.long'))], ['TD', p => n1(sv(p, 'rush.td'))]] },
  { title: 'Receiving', has: p => sv(p, 'rec.tgt') > 0 || sv(p, 'rec.rec') > 0, sort: p => sv(p, 'rec.yds'),
    cols: [['TGT', p => n1(sv(p, 'rec.tgt'))], ['REC', p => n1(sv(p, 'rec.rec'))], ['YDS', p => n1(sv(p, 'rec.yds'))],
           ['AVG', p => p.d['rec.avg'] ?? '–'], ['LNG', p => n1(sv(p, 'rec.long'))], ['TD', p => n1(sv(p, 'rec.td'))]] },
  { title: 'Defense', sort: p => sv(p, 'def.tkl') + sv(p, 'def.ast'),
    has: p => ['def.tkl', 'def.ast', 'def.tfl', 'def.sack', 'def.int', 'def.pbu', 'def.ff', 'def.fr', 'def.blk', 'def.hurry', 'def.safety'].some(k => sv(p, k) > 0),
    cols: [['TOT', p => n1(sv(p, 'def.tkl') + sv(p, 'def.ast'))], ['SOLO', p => n1(sv(p, 'def.tkl'))], ['AST', p => n1(sv(p, 'def.ast'))],
           ['TFL', p => n1(sv(p, 'def.tfl'))], ['SCK', p => n1(sv(p, 'def.sack'))], ['INT', p => n1(sv(p, 'def.int'))], ['PBU', p => n1(sv(p, 'def.pbu'))],
           ['FF', p => n1(sv(p, 'def.ff'))], ['FR', p => n1(sv(p, 'def.fr'))], ['BLK', p => n1(sv(p, 'def.blk'))]] },
  { title: 'Kicking', has: p => sv(p, 'kick.fga') > 0 || sv(p, 'kick.xpa') > 0 || sv(p, 'kick.ko') > 0, sort: p => sv(p, 'pts'),
    cols: [['FG', p => `${n1(sv(p, 'kick.fgm'))}/${n1(sv(p, 'kick.fga'))}`], ['LNG', p => n1(sv(p, 'kick.fglong'))],
           ['XP', p => `${n1(sv(p, 'kick.xpm'))}/${n1(sv(p, 'kick.xpa'))}`], ['KO', p => n1(sv(p, 'kick.ko'))], ['KO YDS', p => n1(sv(p, 'kick.koyds'))], ['KO AVG', p => p.d['ko.avg'] ?? '–'], ['KO NET', p => p.d['ko.navg'] ?? '–'], ['TB', p => n1(sv(p, 'kick.kotb'))], ['PTS', p => n1(sv(p, 'pts'))]] },
  { title: 'Punting', has: p => sv(p, 'punt.att') > 0, sort: p => sv(p, 'punt.att'),
    cols: [['NO', p => n1(sv(p, 'punt.att'))], ['YDS', p => n1(sv(p, 'punt.yds'))], ['AVG', p => p.d['punt.avg'] ?? '–'], ['NET', p => n1(sv(p, 'punt.netyds'))], ['NET AVG', p => p.d['punt.navg'] ?? '–'],
           ['LNG', p => n1(sv(p, 'punt.long'))], ['IN20', p => n1(sv(p, 'punt.in20'))], ['TB', p => n1(sv(p, 'punt.tb'))], ['BLK', p => n1(sv(p, 'punt.blk'))]] },
  { title: 'Returns', has: p => ['kr.att', 'pr.att', 'kr.fc', 'pr.fc'].some(k => sv(p, k) > 0), sort: p => sv(p, 'kr.yds') + sv(p, 'pr.yds'),
    cols: [['KR', p => dash(sv(p, 'kr.att'), sv(p, 'kr.yds'))], ['LNG', p => n1(sv(p, 'kr.long'))], ['TD', p => n1(sv(p, 'kr.td'))],
           ['PR', p => dash(sv(p, 'pr.att'), sv(p, 'pr.yds'))], ['LNG', p => n1(sv(p, 'pr.long'))], ['TD', p => n1(sv(p, 'pr.td'))]] },
  { title: 'Scoring', has: p => sv(p, 'pts') > 0, sort: p => sv(p, 'pts'),
    cols: [['TD', p => n1(['rush.td', 'rec.td', 'def.inttd', 'def.frtd', 'kr.td', 'pr.td'].reduce((a, k) => a + sv(p, k), 0))],
           ['FG', p => n1(sv(p, 'kick.fgm'))], ['XP', p => n1(sv(p, 'kick.xpm'))], ['2PT', p => n1(sv(p, 'two.made'))], ['PTS', p => n1(sv(p, 'pts'))]] },
  { title: 'Fumbles', has: p => sv(p, 'fum.n') > 0, sort: p => sv(p, 'fum.n'),
    cols: [['FUM', p => n1(sv(p, 'fum.n'))], ['LOST', p => n1(sv(p, 'fum.lost'))]] },
  { title: 'Penalties', has: p => sv(p, 'pen.n') > 0 || sv(p, 'pen.offset') > 0, sort: p => sv(p, 'pen.yds'),
    cols: [['NO', p => n1(sv(p, 'pen.n'))], ['YDS', p => n1(sv(p, 'pen.yds'))], ['OFFSET', p => n1(sv(p, 'pen.offset'))]] },
];

// captains picked on the setup screen get a small C in the box score: ours by roster id or number, theirs by number
function isCaptain(p) {
  const c = game.captains && game.captains[p.team];
  if (!c || !c.length) return false;
  return c.some(x => (p.id && x.id === p.id) || Number(x.num) === Number(p.num));
}
function playerLabel(p) {
  return `<span class="pn">#${p.num ?? '?'}</span> ${escapeHtml(p.name || '')}${isCaptain(p) ? ' <span class="cap-c">C</span>' : ''}`;
}
// Box-score tables are sized to fit a phone without sideways scrolling: columns that are zero for every
// player in the table are dropped (the first two always stay), names are shortened to "C. Montgomery",
// and two-word headers wrap. The scroll box only ever scrolls as a fallback.
const isZeroCell = v => /^(0|–|-|0\/0|0-0|0\.0)?$/.test(String(v).trim());
function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : (parts[0] || '');
}
function statTable(cat, players) {
  const rows = players.filter(cat.has).sort((a, b) => cat.sort(b) - cat.sort(a));
  if (!rows.length) return '';
  const cols = cat.cols.filter((c, i) => i < 2 || rows.some(p => !isZeroCell(c[1](p))));
  const label = p => `<span class="pn">#${p.num ?? '?'}</span> ${escapeHtml(shortName(p.name))}${isCaptain(p) ? ' <span class="cap-c">C</span>' : ''}`;
  return `<section class="st-sec"><h3>${cat.title}</h3><div class="st-scroll"><table class="st">
    <thead><tr><th>Player</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(p => `<tr><td class="st-name">${label(p)}</td>${cols.map(c => `<td>${c[1](p)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div></section>`;
}

function renderPlayersTab(g) {
  const players = g.stats.players.filter(p => p.team === statsTeam);
  const html = PLAYER_CATS.map(c => statTable(c, players)).join('');
  return html || `<p class="st-empty">No ${escapeHtml(game.teams[statsTeam].short || statsTeam)} player stats yet.<br>They appear here as plays are logged.</p>`;
}

function renderTeamTab(g) {
  const A = g.stats.teams.US, B = g.stats.teams.OPP, q = g.byQuarter;
  const nameA = escapeHtml(game.teams.US.short || 'US'), nameB = escapeHtml(game.teams.OPP.short || 'OPP');
  const topStr = T => (tv(T, 'top') ? mmss(tv(T, 'top')) : tv(T, 'plays') ? `~${mmss(tv(T, 'plays') * RULES.defaultSecPerPlay)}` : '0:00');
  // value A | label | value B; `better` marks the leader ('hi' = more is better, 'lo' = less is better)
  const row = (label, f, key, better = 'hi', sub) => {
    const a = f(A), b = f(B);
    let la = '', lb = '';
    if (key) {
      const x = typeof key === 'function' ? key(A) : tv(A, key), y = typeof key === 'function' ? key(B) : tv(B, key);
      if (x !== y && (x || y)) { const aWins = better === 'hi' ? x > y : x < y; la = aWins ? ' lead' : ''; lb = aWins ? '' : ' lead'; }
    }
    return `<div class="cmp-row"><span class="a${la}">${a}</span><span class="l">${label}</span><span class="b${lb}">${b}</span>${sub ? `<span class="cmp-sub">${sub}</span>` : ''}</div>`;
  };
  const hadOT = g.st.quarter >= 5 || q.US[4] || q.OPP[4];
  const quarterRow = (name, t, arr) => `<tr><td class="lbl">${name}</td>${arr.map((v, i) => `<td>${i === 4 && !hadOT ? '–' : v}</td>`).join('')}<td><strong>${g.st.score[t]}</strong></td></tr>`;
  return `
    <section class="st-sec"><h3>Score by quarter</h3><div class="st-scroll"><table class="st">
      <thead><tr><th>Team</th><th>1</th><th>2</th><th>3</th><th>4</th><th>OT</th><th>T</th></tr></thead>
      <tbody>${quarterRow(nameA, 'US', q.US)}${quarterRow(nameB, 'OPP', q.OPP)}</tbody>
    </table></div></section>
    <section class="st-sec">
      <div class="cmp-head"><span class="t us"><i class="sw" style="background:var(--us-color)"></i>${nameA}</span><span class="vs">VS</span><span class="t opp">${nameB}<i class="sw" style="background:var(--opp-color)"></i></span></div>
      <div class="cmp">
        ${row('Total yards', T => n1(tv(T, 'yds')), 'yds')}
        ${row('Plays', T => n1(tv(T, 'plays')))}
        ${row('Yds / play', T => T.ypp ?? '–', T => T.ypp ?? 0)}
        ${row('Rushing', T => `${n1(tv(T, 'rush.yds'))}`, 'rush.yds', 'hi')}
        ${row('Rush att', T => n1(tv(T, 'rush.att')))}
        ${row('Passing', T => `${n1(tv(T, 'pass.yds'))}`, 'pass.yds')}
        ${row('Comp / att', T => `${n1(tv(T, 'pass.cmp'))}/${n1(tv(T, 'pass.att'))}`)}
        ${row('Sacked', T => dash(tv(T, 'sack.n'), tv(T, 'sack.yds')), 'sack.n', 'lo')}
        ${row('First downs', T => n1(tv(T, 'fd.total')), 'fd.total')}
        ${row('3rd down', T => `${n1(tv(T, 'third.conv'))}/${n1(tv(T, 'third.att'))}`)}
        ${row('4th down', T => `${n1(tv(T, 'fourth.conv'))}/${n1(tv(T, 'fourth.att'))}`)}
        ${row('Turnovers', T => n1(tv(T, 'to.total')), 'to.total', 'lo')}
        ${row('Penalties', T => dash(tv(T, 'pen.n'), tv(T, 'pen.yds')), 'pen.yds', 'lo')}
        ${row('Punts', T => (tv(T, 'punt.att') ? `${n1(tv(T, 'punt.att'))} · ${T['punt.avg']} avg · ${T['punt.net']} net` : '–'))}
        ${row('Kickoffs', T => (tv(T, 'kick.n') ? `${n1(tv(T, 'kick.n'))} · ${T['kick.avg']} avg · ${T['kick.navg']} net` : '–'))}
        ${row('Field goals', T => `${n1(tv(T, 'fg.made'))}/${n1(tv(T, 'fg.att'))}`)}
        ${row('Extra points', T => `${n1(tv(T, 'xp.made'))}/${n1(tv(T, 'xp.att'))}`)}
        ${row('Kickoffs', T => (tv(T, 'kick.n') ? `${n1(tv(T, 'kick.n'))} · ${tv(T, 'kick.yds') ? n1(tv(T, 'kick.yds') / tv(T, 'kick.n')) : '–'} avg` : '–'))}
        ${row('Kick returns', T => dash(tv(T, 'kr.att'), tv(T, 'kr.yds')))}
        ${row('Punt returns', T => dash(tv(T, 'pr.att'), tv(T, 'pr.yds')))}
        ${row('Sacks made', T => n1(tv(T, 'def.sacks')), 'def.sacks')}
        ${row('Tackles for loss', T => n1(tv(T, 'def.tfl')), 'def.tfl')}
        ${row('Big plays', T => n1(tv(T, 'big')), 'big')}
        ${row('Timeouts used', T => n1(tv(T, 'timeouts')))}
        ${row('Time of poss.', topStr, T => tv(T, 'top') || tv(T, 'plays') * RULES.defaultSecPerPlay)}
      </div>
      <p class="st-note">Highlighted = leader. ~ = estimated from plays run (start the game clock for exact time of possession).</p>
    </section>`;
}

function renderStats(g = replay(setup, events)) {
  ovStats.querySelectorAll('[data-stab]').forEach(b => b.classList.toggle('active', b.dataset.stab === statsTab));
  ovStats.querySelectorAll('[data-steam]').forEach(b => {
    b.classList.toggle('active', b.dataset.steam === statsTeam);
    b.textContent = game.teams[b.dataset.steam].short || b.dataset.steam;
  });
  $('st-team-toggle').style.display = statsTab === 'players' ? 'flex' : 'none';
  $('st-body').innerHTML = statsTab === 'players' ? renderPlayersTab(g) : renderTeamTab(g);
  const w = g.warnings.filter(x => x.level === 'warn');
  $('st-warn').innerHTML = w.length ? `⚠ ${w.length} event${w.length === 1 ? '' : 's'} could not be applied — see History.` : '';
}
function openStats() { showOv(ovStats); renderStats(); }
$('btn-stats').addEventListener('click', openStats);
$('st-close').addEventListener('click', () => ovStats.classList.add('hidden'));
ovStats.addEventListener('click', e => {
  const t = e.target.closest('[data-stab],[data-steam]');
  if (!t) return;
  if (t.dataset.stab) statsTab = t.dataset.stab;
  if (t.dataset.steam) statsTeam = t.dataset.steam;
  renderStats();
});

// ============================================================
// CLOCK  (tap the scoreboard) — feeds time of possession and per-quarter scoring
// ============================================================
const clockDialog = $('clock-dialog');
function openClockDialog() {
  const g = replay(setup, events);
  $('clock-q').value = String(opts.runClock && liveClock ? liveClock.q : (g.st.quarter || 1));
  $('clock-time').value = '';
  clockDialog.showModal();
  setTimeout(() => $('clock-time').focus(), 30);
}

// ---------- running game clock ----------
// Tap the clock to start / stop it; hold it to set the time. While it runs, every play is stamped with
// the time, so time of possession fills in by itself. Survives a refresh (it keeps counting from when it
// was started). Turn it off in Save → Options to go back to typing the time.
const fmtClock = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const CLOCK_KEY = 'safb:clock:' + game.gameId;
let liveClock = null, clockTimer = null;
(function loadClock() {
  try { liveClock = JSON.parse(localStorage.getItem(CLOCK_KEY) || 'null'); } catch { liveClock = null; }
  if (!liveClock) {
    const g = replay(setup, events);
    liveClock = { q: g.st.quarter || 1, sec: g.st.clock ? g.st.clock.seconds : RULES.quarterSeconds, running: false, at: 0, touched: !!g.st.clock };
  }
})();
const saveClock = () => { try { localStorage.setItem(CLOCK_KEY, JSON.stringify(liveClock)); } catch {} };
function clockSecondsNow() {
  if (!liveClock.running) return liveClock.sec;
  return Math.max(0, liveClock.sec - (Date.now() - liveClock.at) / 1000);
}
function stopClock() {
  if (!liveClock.running) return;
  liveClock.sec = clockSecondsNow(); liveClock.running = false;
  clearInterval(clockTimer); saveClock(); paintClock();
}
function startClock() {
  if (liveClock.running || liveClock.sec <= 0) return;
  liveClock.running = true; liveClock.at = Date.now(); liveClock.touched = true;
  saveClock(); tickClock();
  clearInterval(clockTimer); clockTimer = setInterval(tickClock, 250);
}
function tickClock() {
  // 2-minute warning (Q2 and Q4): stop the clock once as it passes 2:00
  if (RULES.twoMinuteWarning && liveClock.running && (liveClock.q === 2 || liveClock.q === 4) && liveClock.tmw !== liveClock.q && clockSecondsNow() <= 120) {
    liveClock.sec = 120; liveClock.running = false; liveClock.tmw = liveClock.q; clearInterval(clockTimer); saveClock();
    showTwoMinute();
  }
  if (liveClock.running && clockSecondsNow() <= 0) {
    liveClock.sec = 0; liveClock.running = false; clearInterval(clockTimer); saveClock();
    clockNote(liveClock.q >= 5 ? 'End of overtime' : liveClock.q === 4 ? 'End of regulation' : liveClock.q === 2 ? 'End of the first half' : `End of the ${F.ordinal(liveClock.q)} quarter`);
  }
  paintClock();
}
const paintCache = { t: null, h: null, r: null };
function paintClock() {
  updateQuarterEnd();
  if (!opts.runClock) return;
  const sec = clockSecondsNow();
  metaQ.textContent = liveClock.q >= 5 ? 'OT' : F.ordinal(liveClock.q);
  const shown = fmtClock(Math.ceil(sec - 0.001)).split(':');
  // write only what changed: most ticks change nothing on screen
  const tHtml = `${shown[0]}<span class="colon">:</span>${shown[1]}`;
  const hHtml = liveClock.running ? '<span class="hint-play" aria-label="running"></span>' : sec <= 0 ? (liveClock.q < 4 ? 'tap: next qtr' : 'final') : 'tap to start';
  if (paintCache.t !== tHtml) { metaT.innerHTML = tHtml; paintCache.t = tHtml; }
  if (paintCache.h !== hHtml) { metaHint.innerHTML = hHtml; paintCache.h = hHtml; }
  if (paintCache.r !== liveClock.running) { meta.classList.toggle('running', liveClock.running); paintCache.r = liveClock.running; }
}
function clockTap() {
  if (!opts.runClock) { openClockDialog(); return; }
  if (liveClock.running) { stopClock(); return; }
  if (clockSecondsNow() <= 0) { endQuarter(); return; }   // same path as the End … button (halftime kickoff, OT, final)
  startClock();
}
// Undoing a quarter change (or a clock reading) puts the running clock back to what the log now says.
function resyncClockAfterUndo(gone) {
  if (!opts.runClock || !gone.some(e => e && (e.type === 'quarter' || e.type === 'final' || (e.type === 'clock')))) return;
  const g = replay(setup, events);
  clearInterval(clockTimer);
  liveClock = { q: g.st.quarter || 1, sec: g.st.clock ? g.st.clock.seconds : RULES.quarterSeconds, running: false, at: 0, touched: true, tmw: liveClock.tmw };
  saveClock(); paintClock();
}
// ---- end of quarter ----
// one quiet line under the Timeout button for clock news (quarter starts and ends, halftime, teams switching ends)
function clockNote(text) {
  const note = $('ends-note');
  const now = Date.now();
  note.textContent = note._at && now - note._at < 400 && note.textContent && note.textContent !== text ? `${note.textContent} · ${text}` : text;
  note._at = now;
  note.classList.add('show'); clearTimeout(note._t); note._t = setTimeout(() => note.classList.remove('show'), 5000);
}
const tobar = $('tobar'), toMenu = $('to-menu'), toMenuList = $('to-menu-list'), tmwBanner = $('tmw');
function showTwoMinute() {
  tmwBanner.hidden = false;
  if (navigator.vibrate) try { navigator.vibrate([60, 60, 60]); } catch {}
  setTimeout(() => { tmwBanner.hidden = true; }, 2600);
}
function clockState() {
  if (opts.runClock && liveClock) return { q: liveClock.q, sec: clockSecondsNow() };
  const g = replay(setup, events);
  return { q: g.st.quarter || 1, sec: g.st.clock ? g.st.clock.seconds : RULES.quarterSeconds, final: g.st.final };
}
const QEND_LABEL = { 1: 'End 1st quarter', 2: 'End first half', 3: 'End 3rd quarter', 4: 'End of regulation' };
let endAvail = false;
// the clock ticks four times a second: replay the game only when the log has actually changed
let tickReplay = { key: '', g: null };
function replayForTick() {
  const key = `${eventsRev}|${events.length}|${events.length ? events[events.length - 1].id : ''}`;
  if (tickReplay.key !== key) tickReplay = { key, g: replay(setup, events) };
  return tickReplay.g;
}
function updateQuarterEnd() {
  if (!tobar) return;
  const c = clockState(), g = replayForTick();
  const show = !g.st.final && c.sec <= 60 && (c.q <= 4 || c.sec <= 0);
  if (show && !endAvail) {                       // newly available: the chevron joins the bar and it flashes
    tobar.classList.remove('flash'); void tobar.offsetWidth; tobar.classList.add('flash');
    setTimeout(() => tobar.classList.remove('flash'), 3400);
  }
  endAvail = show;
  tobar.classList.toggle('has-end', show);
  const lab = show ? `Timeout or ${endLabel(c.q).toLowerCase()}` : 'Timeout';
  if (tobar.getAttribute('aria-label') !== lab) tobar.setAttribute('aria-label', lab);
  renderTimeoutPips(g);
}
const endLabel = q => (q <= 4 ? QEND_LABEL[q] : `End overtime ${q - 4}`);
function renderTimeoutPips(g) {
  const per = g.st.quarter >= 5 ? RULES.timeoutsPerOT : RULES.timeoutsPerHalf;
  for (const [t, id] of [['US', 'to-us'], ['OPP', 'to-opp']]) {
    const left = g.st.timeouts ? g.st.timeouts[t] : per;
    const el = $(id), key = `${per}/${left}`;
    if (el.dataset.k === key) continue;
    el.dataset.k = key;
    el.innerHTML = Array.from({ length: per }, (_, i) => `<i class="${i < left ? 'on' : ''}"></i>`).join('');
    el.setAttribute('aria-label', `${left} timeout${left === 1 ? '' : 's'} left`);
  }
}
// ---- clock menu: a timeout for either team, plus "End …" once the quarter is inside 1:00 ----
function openToMenu() {
  if (!toMenu.hidden) { closeToMenu(); return; }
  closeFabMenu(); closeCapMenu();
  const g = replay(setup, events), c = clockState();
  const row = t => {
    const left = g.st.timeouts[t];
    return `<button type="button" data-to="${t}"><span style="display:flex;align-items:center;gap:10px"><span class="to-sw" style="background:var(--${t === 'US' ? 'us' : 'opp'}-color)"></span>Timeout · ${escapeHtml(abbrOf(t))}</span><small>${left} left</small></button>`;
  };
  $('to-menu-title').textContent = c.q >= 5 ? 'Overtime' : `${F.ordinal(c.q)} quarter · ${fmtClock(Math.ceil(c.sec))}`;
  toMenuList.innerHTML = row('US') + row('OPP') + (endAvail ? `<button type="button" class="end" data-end="1">${escapeHtml(endLabel(c.q))}</button>` : '');
  toMenuList.querySelectorAll('[data-to]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); closeToMenu(); callTimeout(b.dataset.to); }));
  const end = toMenuList.querySelector('[data-end]');
  if (end) end.addEventListener('click', e => { e.stopPropagation(); closeToMenu(); endQuarter(); });
  const r = tobar.getBoundingClientRect();
  toMenu.style.top = `${r.bottom + 8}px`;
  toMenu.style.left = `${Math.max(8, Math.min(window.innerWidth - 256, r.left + r.width / 2 - 124))}px`;
  toMenu.hidden = false;
  tobar.classList.add('open');
}
function closeToMenu() { if (toMenu.hidden) return; toMenu.hidden = true; tobar.classList.remove('open'); }
tobar.addEventListener('click', e => { e.stopPropagation(); openToMenu(); });
toMenu.addEventListener('click', e => e.stopPropagation());
document.addEventListener('click', () => closeToMenu());
function callTimeout(team) {
  const g = replay(setup, events);
  if (g.st.timeouts[team] <= 0 && !confirm(`${g.names[team]} has no timeouts left this ${g.st.quarter >= 5 ? 'period' : 'half'}. Log it anyway?`)) return;
  if (opts.runClock) stopClock();
  pushEvent({ type: 'timeout', team });
  persist(); render();
  showCallout('TIMEOUT', team);
}
function endQuarter() {
  const c = clockState(), g = replay(setup, events), q = c.q;
  const tied = g.st.score.US === g.st.score.OPP;
  const label = endLabel(q);
  if (g.st.final) return;
  if (!confirm(`${label}?${q >= 4 && tied ? ' The score is tied, so this goes to overtime.' : ''}`)) return;
  if (opts.runClock) stopClock();
  if (q >= 4 && !tied) {
    pushEvent({ type: 'final', clock: clk(q, '0:00') });
    if (opts.runClock) { liveClock.sec = 0; saveClock(); }
    persist(); render(); clockNote('Final');
    return;
  }
  const next = q + 1;
  const start = next >= 5 ? '0:00' : fmtClock(RULES.quarterSeconds);
  pushEvent({ type: 'quarter', q: next, clock: clk(next, start) });
  liveClock = { q: next, sec: next >= 5 ? 0 : RULES.quarterSeconds, running: false, at: 0, touched: true };
  // the quarter news goes first; "teams switched ends" (from render) joins it on the same line
  clockNote(q === 2 ? 'Halftime — second-half kickoff' : next >= 5 ? (next === 5 ? 'Overtime' : `Overtime ${next - 4}`) : `Start of the ${F.ordinal(next)} quarter`);
  saveClock(); persist(); render();
}

// tap vs. hold on the clock button
let holdTimer = null, held = false;
meta.addEventListener('pointerdown', () => { held = false; holdTimer = setTimeout(() => { held = true; openClockDialog(); }, 550); });
['pointerup', 'pointerleave', 'pointercancel'].forEach(t => meta.addEventListener(t, () => clearTimeout(holdTimer)));
meta.addEventListener('click', e => { e.preventDefault(); if (held) { held = false; return; } clockTap(); });
meta.addEventListener('contextmenu', e => e.preventDefault());
if (liveClock.running) { clockTimer = setInterval(tickClock, 250); }
paintClock();
$('clock-cancel').addEventListener('click', () => clockDialog.close());
$('clock-set').addEventListener('click', () => {
  const text = $('clock-time').value.trim();
  const m = /^(\d{1,2}):?(\d{2})$/.exec(text.includes(':') ? text : text.padStart(3, '0'));
  const q = Number($('clock-q').value);
  if (!m || Number(m[2]) > 59 || Number(m[1]) * 60 + Number(m[2]) > RULES.quarterSeconds) { showToast('Enter time left as m:ss, up to 12:00'); return; }
  const secs = Number(m[1]) * 60 + Number(m[2]);
  liveClock = { q, sec: secs, running: false, at: 0, touched: true };
  clearInterval(clockTimer); saveClock();
  pushEvent({ type: 'clock', clock: clk(q, `${Number(m[1])}:${m[2]}`) });
  persist(); clockDialog.close(); render(); showToast('Clock set');
});
$('clock-time').addEventListener('keydown', e => { if (e.key === 'Enter') $('clock-set').click(); });

// ============================================================
// GAME MENU: save / load / export / import
// ============================================================
const gameDialog = $('game-dialog');
const SAVES_KEY = 'safb:saves';
const readSaves = () => { try { const a = JSON.parse(localStorage.getItem(SAVES_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const writeSaves = a => { try { localStorage.setItem(SAVES_KEY, JSON.stringify(a)); return true; } catch { return false; } };
const slug = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function makeSnapshot(name) {
  const g = replay(setup, events);
  return {
    format: 'safb-game', version: 1,
    id: 's-' + Date.now(), name, savedAt: new Date().toISOString(),
    summary: {
      us: game.teams.US.short || game.teams.US.name, opp: game.teams.OPP.short || game.teams.OPP.name,
      scoreUS: g.st.score.US, scoreOPP: g.st.score.OPP, quarter: g.st.quarter, plays: g.entries.length,
    },
    game: JSON.parse(JSON.stringify(game)),
    events: JSON.parse(JSON.stringify(events)),
  };
}
const validSnapshot = isSnapshot;
function applySnapshot(snap) {
  const err = loadSnapshot(snap);
  if (err) { showToast(err); return; }
  location.replace('./drive.html');   // reload so every screen reads the loaded game
}
const defaultSaveName = () => `${game.teams.US.short || 'US'} vs ${game.teams.OPP.short || 'OPP'} · ${new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;

function renderGameMenu() {
  const saves = readSaves().slice().sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const g = replay(setup, events);
  $('gm-current').textContent = `${game.teams.US.short || 'US'} ${g.st.score.US} – ${g.st.score.OPP} ${game.teams.OPP.short || 'OPP'} · Q${g.st.quarter} · ${g.entries.length} plays`;
  $('gm-name').value = defaultSaveName();
  renderRosterInfo();
  $('gm-tackler').checked = opts.askTackler;
  $('gm-clock').checked = opts.runClock;
  $('gm-awake').checked = opts.keepAwake;
  $('gm-list').innerHTML = saves.length ? saves.map(sv_ => `
    <div class="gm-save" data-id="${escapeHtml(sv_.id)}">
      <div class="gm-save-info"><strong>${escapeHtml(sv_.name)}</strong>
        <span>${escapeHtml(sv_.summary.us)} ${sv_.summary.scoreUS} – ${sv_.summary.scoreOPP} ${escapeHtml(sv_.summary.opp)} · Q${sv_.summary.quarter} · ${sv_.summary.plays} plays</span></div>
      <div class="gm-save-actions"><button data-gm="load">Load</button><button data-gm="del" class="danger">✕</button></div>
    </div>`).join('') : '<p class="st-empty" style="padding:8px 0">No saved games on this device yet.</p>';
}
// iOS raises the keyboard if a dialog opens with a text box focused: keep focus on the title instead
function openQuiet(dlg) {
  dlg.showModal();
  const h = dlg.querySelector('h2[tabindex]');
  if (h && document.activeElement !== h) h.focus({ preventScroll: true });
}
$('btn-game').addEventListener('click', () => { renderGameMenu(); openQuiet(gameDialog); });
$('gm-close').addEventListener('click', () => gameDialog.close());
$('gm-tackler').addEventListener('change', e => setOpt('askTackler', e.target.checked));
$('gm-awake').addEventListener('change', e => { setOpt('keepAwake', e.target.checked); if (e.target.checked) keepAwake(); else releaseAwake(); });
$('gm-clock').addEventListener('change', e => { setOpt('runClock', e.target.checked); if (!e.target.checked) stopClock(); render(); });

$('gm-save').addEventListener('click', () => {
  const name = $('gm-name').value.trim() || defaultSaveName();
  const saves = readSaves().filter(x => x.name !== name);     // same name = overwrite
  saves.push(makeSnapshot(name));
  if (!writeSaves(saves)) { showToast('Storage full — use Export to file instead'); return; }
  renderGameMenu(); showToast('Game saved');
});
$('gm-list').addEventListener('click', e => {
  const btn = e.target.closest('[data-gm]');
  if (!btn) return;
  const id = btn.closest('.gm-save').dataset.id;
  const saves = readSaves();
  const snap = saves.find(x => x.id === id);
  if (!snap) return;
  if (btn.dataset.gm === 'del') {
    if (!confirm(`Delete "${snap.name}"?`)) return;
    writeSaves(saves.filter(x => x.id !== id)); renderGameMenu(); return;
  }
  if (!validSnapshot(snap)) { showToast('That save is damaged'); return; }
  if (!confirm(`Load "${snap.name}"? Your current game is saved first as "Autosave (before load)".`)) return;
  const keep = saves.filter(x => x.name !== 'Autosave (before load)');
  keep.push(makeSnapshot('Autosave (before load)'));
  writeSaves(keep);
  applySnapshot(snap);
});
$('gm-export').addEventListener('click', () => {
  const snap = makeSnapshot(defaultSaveName());
  const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  a.href = URL.createObjectURL(blob);
  a.download = `${slug(game.teams.US.short || 'us')}-vs-${slug(game.teams.OPP.short || 'opp')}-${stamp}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$('gm-import').addEventListener('change', async e => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { showToast('That file is not valid JSON'); return; }
  if (!validSnapshot(data)) { showToast('Not a saved game file'); return; }
  if (!confirm(`Load "${data.name || file.name}"? Your current game is saved first as "Autosave (before load)".`)) return;
  const keep = readSaves().filter(x => x.name !== 'Autosave (before load)');
  keep.push(makeSnapshot('Autosave (before load)'));
  writeSaves(keep);
  applySnapshot(data);
});

// ---------- Rosters inside the game ----------
// Both rosters live in the game object (and so in every save and export). Opponent players are tracked by
// jersey number, so their roster can be added or replaced mid-game: names fill in on plays already logged.
function renderRosterInfo() {
  const usN = (game.roster || []).filter(r => r.active !== false).length;
  const oppN = (game.oppRoster || []).length;
  $('gm-roster-us').textContent = `${game.teams.US.short || 'Us'}: ${usN ? usN + ' players' : 'no roster'}`;
  $('gm-roster-opp').textContent = `${game.teams.OPP.short || 'Opponent'}: ${oppN ? oppN + ' players' : 'numbers only'}`;
  $('gm-opp-label').firstChild.textContent = oppN ? 'Replace CSV' : 'Import CSV';
}
$('gm-opp-import').addEventListener('change', async e => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let parsed;
  try { parsed = parseRoster(await file.text()); } catch (err) { showToast(err.message || 'Could not read that roster'); return; }
  const list = parsed.players.map(p => ({
    id: p.id, displayName: p.displayName, numbers: p.numbers,
    wornNumber: Number(p.numbers[0]), positions: p.positions || [], captain: !!p.captain,
  }));
  const had = (game.oppRoster || []).length;
  if (had && !confirm(`Replace the ${had}-player ${game.teams.OPP.short || 'opponent'} roster with ${list.length} players?`)) return;
  game.oppRoster = list;
  setup.oppRoster = list;
  try { saveGame(game); } catch { showToast('Could not save the roster on this device'); return; }
  renderRosterInfo();
  render();
  showToast(`${list.length} ${game.teams.OPP.short || 'opponent'} players loaded`);
});

// ---------- Save both team logos for offline ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.ready.then(reg => {
    const urls = [game.teams.US.logo, game.teams.OPP.logo].filter(Boolean).map(u => new URL(u, location.href).href);
    if (urls.length && reg.active) reg.active.postMessage({ type: 'cache-logos', urls });
  }).catch(() => {});
}

// ---------- Keep the screen awake while scoring ----------
// Screen Wake Lock (Safari 16.4+, and in Home Screen apps since iOS 18.4). iOS drops the lock whenever the app
// leaves the screen, so it is asked for again on return and on the next tap. Older iOS: nothing happens.
let wakeLock = null;
async function keepAwake() {
  if (!opts.keepAwake || wakeLock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch { wakeLock = null; }
}
function releaseAwake() { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
document.addEventListener('pointerdown', () => { if (!wakeLock) keepAwake(); }, { passive: true });
keepAwake();

// keep the floating buttons just above the controls, whatever their height
const setAppH = () => rootStyle.setProperty('--app-h', `${window.innerHeight}px`);
setAppH();
window.addEventListener('resize', setAppH);
window.addEventListener('orientationchange', () => setTimeout(setAppH, 300));
document.addEventListener('touchmove', e => { if (!e.target.closest('.overlay, dialog, #st-body, .fab-menu, .entry-ui')) e.preventDefault(); }, { passive: false });
const controlsEl = $('controls');
const topbarEl = document.querySelector('.topbar');
// Runs whenever the controls or the field change size (the play pad opening, the lower row tucking away).
// Batched to once a frame, reads everything before writing anything, and skips frames where nothing moved,
// so it doesn't force the browser to lay the page out again and again during those animations.
let syncQueued = false, syncKey = '';
const syncControlsH = () => {
  if (syncQueued) return;
  syncQueued = true;
  requestAnimationFrame(() => { syncQueued = false; syncLayoutNow(); });
};
function syncLayoutNow() {
  const ch = controlsEl.offsetHeight, sr = stageEl.getBoundingClientRect(), colH = document.querySelector('.fab-col').offsetHeight || 122;
  const key = `${ch}|${sr.top}|${sr.width}|${sr.height}|${colH}`;
  if (key === syncKey) return;
  const stageChanged = syncKey.split('|').slice(2, 4).join('|') !== `${sr.width}|${sr.height}`;
  syncKey = key;
  stageSize = { w: sr.width, h: sr.height };
  rootStyle.setProperty('--controls-h', `${ch}px`);
  // floating buttons: vertically centered on the field, on the screen edges
  rootStyle.setProperty('--stage-top', `${sr.top}px`);
  rootStyle.setProperty('--fab-top', `${sr.top + (sr.height - colH) / 2}px`);
  if (camState && stageChanged) panCamera(camState.pos, camState.offense, camState.awaiting, true);
}
if ('ResizeObserver' in window) { const ro = new ResizeObserver(syncControlsH); ro.observe(controlsEl); ro.observe(stageEl); }
window.addEventListener('resize', syncControlsH);
syncLayoutNow();

stageEl.addEventListener('click', e => {
  if (e.target.closest('#last-play, #cap-menu') || mode !== 'idle') return;
  const last = replay(setup, events).entries.at(-1);
  if (last && !lastPlayEl.classList.contains('show')) showCaption(last);
});

const rowSub = document.querySelector('.row-sub');
let tuckTimer = null;
const scheduleTuck = () => { clearTimeout(tuckTimer); tuckTimer = setTimeout(() => { if (mode === 'idle') rowSub.classList.add('collapsed'); else scheduleTuck(); }, 60000); };
$('row-grip').addEventListener('click', () => { if (rowSub.classList.toggle('collapsed')) clearTimeout(tuckTimer); else scheduleTuck(); });
rowSub.addEventListener('click', scheduleTuck);
scheduleTuck();

// ============================================================
// FLOATING BUTTON → TYPE MENU (kept inside the field)
// ============================================================
const fabMenu = $('fab-menu'), fabMenuList = $('fab-menu-list'), fabMenuTitle = $('fab-menu-title');
const COMMON_FOULS = ['false_start', 'offside', 'holding', 'defensive_holding', 'pass_interference_def', 'pass_interference_off', 'personal_foul', 'face_mask', 'delay_of_game', 'unsportsmanlike'];
const foulLabel = k => (k === 'pass_interference_def' ? 'Def. Pass Interference' : k === 'pass_interference_off' ? 'Off. Pass Interference' : (FOULS[k] || {}).label || k);
const BIG_PICK = Object.entries(BIG_TYPES).filter(([k]) => !['sack', 'tfl', 'interception'].includes(k)); // those are detected automatically
// Which side commits each foul. 'either' fouls show up for both sides.
const OFF_FOULS = ['false_start', 'holding', 'delay_of_game', 'illegal_formation', 'illegal_motion', 'illegal_shift', 'pass_interference_off', 'illegal_block_in_back', 'illegal_block', 'clipping', 'intentional_grounding', 'illegal_forward_pass', 'ineligible_downfield'];
const DEF_ONLY_FOULS = ['offside', 'encroachment', 'defensive_holding', 'pass_interference_def', 'roughing_passer', 'roughing_kicker', 'running_into_kicker', 'horse_collar', 'kick_catch_interference'];
const EITHER_FOULS = Object.keys(FOULS).filter(k => !FOULS[k].unlisted && !OFF_FOULS.includes(k) && !DEF_ONLY_FOULS.includes(k));
const foulsFor = side => (side === 'off' ? OFF_FOULS : DEF_ONLY_FOULS).filter(k => FOULS[k]).concat(EITHER_FOULS);
// The play-type buttons log real plays from here, so a pass breakup or a hurry uses up a down.
const BIG_MENU = [
  ['sack', 'Sack'], ['hurry', 'QB hurry (incomplete)'], ['ff', 'Forced fumble'],
  ['blocked_punt', 'Blocked punt'], ['blocked_fg', 'Blocked field goal'], ['other', 'Note / other big play'],
];
function fabMenuSpec(id) {
  // two-step menus: pick the unit / kind first, then the specific play
  const twoStep = (title, groups, open) => ({
    title, items: groups.map(([k, label]) => [k, label]),
    pick: k => {
      const grp = groups.find(x => x[0] === k);
      return { title: grp[1], items: [['__back', '‹ Back'], ...grp[2]], pick: v => (v === '__back' ? twoStep(title, groups, open) : open(v)) };
    },
  });
  const lbl = (list, ids) => ids.map(i => [i, list.find(t => t.id === i).label]);
  if (id === 'fab-score') {
    const off = replay(setup, events).st.offense || 'US', def = otherTeam(off);
    return twoStep('Score by…', [
      ['off', `Offense · ${abbrOf(off)}`, lbl(SCORE_TYPES, ['td_rush', 'td_pass', 'fg'])],
      ['def', `Defense · ${abbrOf(def)}`, lbl(SCORE_TYPES, ['td_int_return', 'td_fumble_return', 'safety'])],
      ['st', 'Special teams', lbl(SCORE_TYPES, ['td_kick_return', 'td_punt_return'])],
    ], v => openScoreOverlay(v));
  }
  if (id === 'fab-possession') return twoStep('Ball changes hands', [
    ...(replay(setup, events).st.quarter >= 5 ? [['otg', 'Overtime', lbl(POSS_TYPES, ['ot'])]] : []),
    ['kick', 'Kicks', lbl(POSS_TYPES, ['kickoff', 'punt', 'free_kick'])],
    ['to', 'Turnovers', lbl(POSS_TYPES, ['interception', 'fumble', 'downs'])],
    ['fg', 'Field goals & blocks', lbl(POSS_TYPES, ['missed_fg', 'blocked_fg', 'blocked_punt'])],
  ], v => openPossessionOverlay(v));
  if (id === 'fab-penalty') {
    const off = replay(setup, events).st.offense || 'US', def = otherTeam(off);
    return {
      title: 'Flag on…',
      items: [['off', `Offense · ${abbrOf(off)}`], ['def', `Defense · ${abbrOf(def)}`], ['both', 'Both (offsetting)'], ['other', 'Other · only know the yardage']],
      pick: side => side === 'both' ? openPenaltyOverlay(null, 'both') : side === 'other' ? openPenaltyOverlay('unknown', 'other') : ({
        title: `Flag on ${side === 'off' ? 'offense' : 'defense'} · ${abbrOf(side === 'off' ? off : def)}`,
        items: [['__back', '‹ Back'], ...foulsFor(side).map(k => [k, foulLabel(k)])],
        pick: k => k === '__back' ? fabMenuSpec('fab-penalty') : openPenaltyOverlay(k, side),
      }),
    };
  }
  return {
    title: 'Big play', items: BIG_MENU,
    pick: v => {
      if (v === 'sack' || v === 'hurry') { startFlow(v, 'pass'); return; }
      if (v === 'ff') { openPossessionOverlay('fumble'); return; }
      if (v === 'blocked_punt' || v === 'blocked_fg') { openPossessionOverlay(v); return; }
      openBigOverlay('other');
    },
  };
}
let fabMenuFor = null;
function closeFabMenu() {
  if (!fabMenuFor) return;
  fabMenu.hidden = true;
  document.body.classList.remove('fabmenu-open');
  document.querySelectorAll('.fab.picked, .fab-col.dim').forEach(x => x.classList.remove('picked', 'dim'));
  fabMenuFor = null;
}
function openFabMenu(id) {
  if (fabMenuFor === id) { closeFabMenu(); return; }
  closeFabMenu();
  const btn = $(id), col = btn.closest('.fab-col');
  const fill = spec => {
    fabMenuTitle.textContent = spec.title;
    fabMenuList.innerHTML = spec.items.map(([v, label]) => `<button type="button" data-v="${escapeHtml(v)}"${v === '__back' ? ' class="back"' : ''}>${escapeHtml(label)}</button>`).join('');
    fabMenuList.scrollTop = 0;
    fabMenuList.querySelectorAll('button').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      const next = spec.pick(b.dataset.v);
      if (next && next.items) { fill(next); return; }     // second level (e.g. flag → fouls for that side)
      closeFabMenu();
    }));
  };
  fill(fabMenuSpec(id));
  fabMenu.hidden = false;
  // keep it inside the field: beside the button, clamped to the stage's top and bottom
  const st = stageEl.getBoundingClientRect(), br = btn.getBoundingClientRect();
  const maxH = st.height - 16;
  fabMenu.style.maxHeight = `${maxH}px`;
  const h = Math.min(fabMenu.scrollHeight, maxH);
  const top = Math.min(Math.max(br.top + br.height / 2 - h / 2, st.top + 8), st.bottom - 8 - h);
  fabMenu.style.top = `${top}px`;
  const isLeft = col.classList.contains('left');
  fabMenu.style.left = isLeft ? `${br.right + 10}px` : '';
  fabMenu.style.right = isLeft ? '' : `${window.innerWidth - br.left + 10}px`;
  fabMenu.style.transformOrigin = isLeft ? 'left center' : 'right center';
  btn.classList.add('picked');
  document.body.classList.add('fabmenu-open');
  fabMenuFor = id;
}
fabMenu.addEventListener('click', e => e.stopPropagation());
document.addEventListener('click', () => closeFabMenu());
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeFabMenu(); });

// ============================================================
// FLAG (penalty) — form + the thrown-flag animation
// ============================================================
const ovPen = $('ov-penalty');
const DEF_FOULS = new Set(['offside', 'encroachment', 'defensive_holding', 'pass_interference_def', 'roughing_passer', 'roughing_kicker', 'running_into_kicker']);
let penDraft = {};
const spotParts = (p, off) => { const { side, yd } = F.yardLine(p); return { side: !side || side === off ? 'own' : 'opp', yd }; };
const partsToPos = (side, yd, off) => F.pos(side === 'own' ? off : otherTeam(off), yd);

function openPenaltyOverlay(foul, side) {
  const g = replay(setup, events);
  const off = g.st.offense || 'US';
  const from = spotParts(g.st.pos, off);
  penDraft = {
    foul: foul || (side === 'def' ? 'offside' : 'holding'), on: side === 'other' ? 'off' : side || (DEF_FOULS.has(foul) ? 'def' : 'off'),
    locked: side === 'other' ? null : side || null, unknown: side === 'other',
    dirn: 'loss', yds: '', downRule: 'replay',
    result: 'accepted', wipe: false, off,
    fromSide: from.side, fromYd: String(from.yd), toSide: from.side, toYd: '', toTouched: false, vals: {},
  };
  if (side !== 'other') suggestPenaltySpot();
  showOv(ovPen);
  renderPenalty();
}
function suggestPenaltySpot() {
  const d = penDraft;
  if (d.on === 'both' || d.result === 'declined' || d.toTouched) return;
  const fromYd = Number(d.fromYd);
  if (!Number.isFinite(fromYd)) return;
  const flagged = d.on === 'off' ? d.off : otherTeam(d.off);
  const sug = suggestPenalty(d.foul, partsToPos(d.fromSide, fromYd, d.off), d.off, flagged);
  const to = spotParts(sug.newSpot, d.off);
  d.toSide = to.side; d.toYd = String(to.yd); d.sug = sug;
}
function savePenInputs() {
  ovPen.querySelectorAll('#ov-pen-body input[type=text], #ov-pen-body input[inputmode]').forEach(i => { penDraft.vals[i.id] = i.value; });
  const fy = ovPen.querySelector('#pen-from'), ty = ovPen.querySelector('#pen-to');
  if (fy) penDraft.fromYd = fy.value;
  if (ty) { if (ty.value !== penDraft.toYd) penDraft.toTouched = true; penDraft.toYd = ty.value; }
  const w = ovPen.querySelector('#pen-wipe'); if (w) penDraft.wipe = w.checked;
}
function renderPenaltyUnknown() {
  const d = penDraft, off = d.off, def = otherTeam(off), ab = t => escapeHtml(abbrOf(t));
  const segp = (field, val, label) => `<button data-penu="${field}" data-val="${val}" class="${d[field] === val ? 'active' : ''}">${label}</button>`;
  const sideB = (field) => `<button class="side-btn ${d[field] === 'own' ? 'active' : ''}" data-penu="${field}" data-val="own">Own · ${ab(off)}</button><button class="side-btn ${d[field] === 'opp' ? 'active' : ''}" data-penu="${field}" data-val="opp">Opp · ${ab(def)}</button>`;
  const fy = Number(d.fromYd), ty = Number(d.toYd);
  let preview = '';
  if (d.fromYd !== '' && d.toYd !== '' && fy >= 0 && fy <= 50 && ty >= 0 && ty <= 50) {
    const gain = F.gainFor(off, partsToPos(d.fromSide, fy, off), partsToPos(d.toSide, ty, off));
    preview = gain === 0 ? 'Same spot: nothing marked off.'
      : `${ab(off)} ${gain > 0 ? 'gains' : 'loses'} <b>${Math.abs(gain)} yards</b> · flag on the ${gain > 0 ? `defense (${ab(def)})` : `offense (${ab(off)})`}`;
  }
  ovPen.querySelector('#ov-pen-body').innerHTML = `
    <div class="lock-note" style="margin-bottom:12px">Didn't hear the call? Just mark where the ball was and where it is now. The yards are worked out for you, and the play-by-play shows the foul as "not announced".</div>
    <div class="ov-row"><label>Ball was on</label><div class="pen-spot">${sideB('fromSide')}<input id="pen-from" inputmode="numeric" value="${escapeHtml(d.fromYd)}" placeholder="0–50"></div>
      <div class="lock-note">Filled in from the last spot.</div></div>
    <div class="ov-row"><label>Ball is now on</label><div class="pen-spot">${sideB('toSide')}<input id="pen-to" inputmode="numeric" value="${escapeHtml(d.toYd)}" placeholder="0–50"></div></div>
    ${preview ? `<div class="lock-note pen-preview">${preview}</div>` : ''}
    <div class="ov-row"><label>Down</label><div class="seg">${segp('downRule', 'replay', 'Replay down')}${segp('downRule', 'first', 'First down')}${segp('downRule', 'loss', 'Loss of down')}</div></div>
    <div class="ov-row"><label class="chk"><input type="checkbox" id="pen-wipe" ${d.wipe ? 'checked' : ''}> Flag was on the last play — wipe that play out</label></div>`;
  const keep = () => { d.fromYd = ovPen.querySelector('#pen-from').value.trim(); d.toYd = ovPen.querySelector('#pen-to').value.trim(); d.wipe = ovPen.querySelector('#pen-wipe').checked; };
  ovPen.querySelectorAll('[data-penu]').forEach(b => b.addEventListener('click', () => { keep(); d[b.dataset.penu] = b.dataset.val; renderPenaltyUnknown(); }));
  ['#pen-from', '#pen-to'].forEach(sel => ovPen.querySelector(sel).addEventListener('input', () => {
    keep();
    // update the yards line without re-rendering (the keyboard stays up)
    const fy2 = Number(d.fromYd), ty2 = Number(d.toYd);
    let box = ovPen.querySelector('.pen-preview');
    if (d.fromYd === '' || d.toYd === '' || !(fy2 >= 0 && fy2 <= 50 && ty2 >= 0 && ty2 <= 50)) { if (box) box.remove(); return; }
    const gain = F.gainFor(off, partsToPos(d.fromSide, fy2, off), partsToPos(d.toSide, ty2, off));
    if (!box) { box = document.createElement('div'); box.className = 'lock-note pen-preview'; ovPen.querySelector('#pen-to').closest('.ov-row').after(box); }
    box.innerHTML = gain === 0 ? 'Same spot: nothing marked off.' : `${ab(off)} ${gain > 0 ? 'gains' : 'loses'} <b>${Math.abs(gain)} yards</b> · flag on the ${gain > 0 ? `defense (${ab(def)})` : `offense (${ab(off)})`}`;
  }));
}
function renderPenalty() {
  if (penDraft.unknown) { renderPenaltyUnknown(); return; }
  const d = penDraft, off = d.off, def = otherTeam(off);
  const ab = t => escapeHtml(abbrOf(t));
  const v = id => escapeHtml(d.vals[id] ?? '');
  const seg = (field, val, label) => {
    const isLocked = field === 'on' && d.locked && d.locked !== val;
    return `<button data-pen="${field}" data-val="${val}" class="${d[field] === val ? 'active' : ''}${isLocked ? ' locked' : ''}" ${isLocked ? 'disabled' : ''}>${label}</button>`;
  };
  const foulList = d.on === 'both' ? Object.keys(FOULS) : foulsFor(d.on);
  const sideBtns = (field) => `<button class="side-btn ${d[field] === 'own' ? 'active' : ''}" data-pen="${field}" data-val="own">Own</button><button class="side-btn ${d[field] === 'opp' ? 'active' : ''}" data-pen="${field}" data-val="opp">Opp</button>`;
  const info = FOULS[d.foul] || {};
  const notes = [info.autoFirst && d.on === 'def' ? 'automatic first down' : '', info.lossOfDown && d.on === 'off' ? 'loss of down' : '', d.sug && d.sug.halfApplied ? 'half the distance' : ''].filter(Boolean);
  ovPen.querySelector('#ov-pen-body').innerHTML = `
    <div class="ov-row"><label>Foul</label>
      <select id="pen-foul">${foulList.map(k => `<option value="${k}" ${k === d.foul ? 'selected' : ''}>${escapeHtml(foulLabel(k))} · ${FOULS[k].yards} yds</option>`).join('')}</select>
      ${notes.length ? `<div class="lock-note">${notes.join(' · ')}</div>` : ''}
    </div>
    <div class="ov-row"><label>Flag on</label>
      <div class="seg">${seg('on', 'off', `Offense · ${ab(off)}`)}${seg('on', 'def', `Defense · ${ab(def)}`)}${seg('on', 'both', 'Both')}</div>
      ${d.locked ? lockBtn(`${d.locked === 'both' ? 'Offsetting fouls' : `Flag on the ${d.locked === 'off' ? 'offense' : 'defense'}`} — locked`) : ''}
    </div>
    ${d.on === 'both'
      ? `<div class="ov-row"><label>${ab('US')} offender #</label><input id="pen-us" inputmode="numeric" value="${v('pen-us')}"></div>
         <div class="ov-row"><label>${ab('OPP')} offender #</label><input id="pen-opp" inputmode="numeric" value="${v('pen-opp')}"></div>
         <div class="lock-note">Offsetting fouls: no yardage, the down is replayed.</div>`
      : `<div class="ov-row"><label>Offender # (${ab(d.on === 'off' ? off : def)})</label><input id="pen-player" inputmode="numeric" value="${v('pen-player')}"></div>
         <div class="ov-row"><label>Result</label><div class="seg">${seg('result', 'accepted', 'Accepted')}${seg('result', 'declined', 'Declined')}</div></div>
         ${d.result === 'accepted' ? `
         <div class="ov-row"><label>Ball was on (offense ${ab(off)})</label><div class="pen-spot">${sideBtns('fromSide')}<input id="pen-from" inputmode="numeric" value="${escapeHtml(d.fromYd)}" placeholder="0–50"></div></div>
         <div class="ov-row"><label>Ball goes to</label><div class="pen-spot">${sideBtns('toSide')}<input id="pen-to" inputmode="numeric" value="${escapeHtml(d.toYd)}" placeholder="0–50"></div>
           <div class="lock-note">Filled in from the foul${d.sug ? ` (${d.sug.yards} yds)` : ''} — change it if the officials marked it differently.</div></div>
         <div class="ov-row"><label class="chk"><input type="checkbox" id="pen-wipe" ${d.wipe ? 'checked' : ''}> Flag was on the last play — wipe that play out</label></div>` : ''}`}
  `;
  ovPen.querySelectorAll('[data-pen]').forEach(b => b.addEventListener('click', () => {
    if (b.disabled) return;
    savePenInputs();
    d[b.dataset.pen] = b.dataset.val;
    if (b.dataset.pen === 'on' || b.dataset.pen === 'fromSide') d.toTouched = false;
    if (b.dataset.pen === 'toSide') d.toTouched = true;
    suggestPenaltySpot(); renderPenalty();
  }));
  ovPen.querySelector('#pen-foul').addEventListener('change', e => {
    savePenInputs(); d.foul = e.target.value; if (!d.locked) d.on = DEF_FOULS.has(d.foul) ? 'def' : 'off'; d.toTouched = false; suggestPenaltySpot(); renderPenalty();
  });
  const fromIn = ovPen.querySelector('#pen-from');
  if (fromIn) fromIn.addEventListener('change', () => { savePenInputs(); d.toTouched = false; suggestPenaltySpot(); renderPenalty(); });
  wireUnlock(ovPen, () => { savePenInputs(); d.locked = null; renderPenalty(); });
  nameHints(ovPen, id => (id === 'pen-player' ? (d.on === 'off' ? off : def) : id === 'pen-us' ? 'US' : id === 'pen-opp' ? 'OPP' : null));
}
function closePenalty() { ovPen.classList.add('hidden'); }
$('ov-pen-cancel').addEventListener('click', closePenalty);
$('ov-pen-submit').addEventListener('click', () => {
  const d = penDraft, off = d.off;
  if (d.unknown) {
    d.fromYd = ovPen.querySelector('#pen-from').value.trim(); d.toYd = ovPen.querySelector('#pen-to').value.trim(); d.wipe = ovPen.querySelector('#pen-wipe').checked;
    const fy = Number(d.fromYd), ty = Number(d.toYd);
    if (d.fromYd === '' || !Number.isFinite(fy) || fy < 0 || fy > 50) { showToast('Enter where the ball was (0–50)'); return; }
    if (d.toYd === '' || !Number.isFinite(ty) || ty < 0 || ty > 50) { showToast('Enter where the ball is now (0–50)'); return; }
    const from = partsToPos(d.fromSide, fy, off), to = partsToPos(d.toSide, ty, off), gain = F.gainFor(off, from, to);
    if (gain === 0) { showToast('The ball didn\'t move. Change a spot, or cancel'); return; }
    const team = gain > 0 ? otherTeam(off) : off;
    const ev = { type: 'penalty', foul: 'unknown', team, accepted: true, from, to,
      autoFirst: d.downRule === 'first', lossOfDown: d.downRule === 'loss' };
    if (d.wipe) ev.negatesPrev = true;
    pushEvent(ev); persist(); closePenalty(); render(); throwFlag();
    return;
  }
  savePenInputs();
  const n = id => { const t = String(d.vals[id] ?? '').trim(); return isNum(t) ? Number(t) : null; };
  const ev = { type: 'penalty', foul: d.foul };
  if (d.on === 'both') {
    Object.assign(ev, { team: 'BOTH', offsetting: true, players: { US: n('pen-us'), OPP: n('pen-opp') } });
  } else {
    const team = d.on === 'off' ? off : otherTeam(off);
    Object.assign(ev, { team, players: { [team]: n('pen-player') }, accepted: d.result === 'accepted' });
    if (d.result === 'accepted') {
      const fy = Number(d.fromYd), ty = Number(d.toYd);
      if (!Number.isFinite(fy) || !Number.isFinite(ty) || fy < 0 || fy > 50 || ty < 0 || ty > 50 || d.fromYd === '' || d.toYd === '') { showToast('Enter both yard lines (0–50)'); return; }
      ev.from = partsToPos(d.fromSide, fy, off); ev.to = partsToPos(d.toSide, ty, off);
      if (d.wipe) ev.negatesPrev = true;
    }
  }
  pushEvent(ev); persist(); closePenalty(); render(); throwFlag();
});
// a yellow flag arcs in from the corner, lands by the ball, and settles into a flag on a pole
let flagBoxUntil = 0, flagBoxTimer = null;
function showCallout(text, team) {
  const box = $('flag-box');
  box.textContent = text;
  box.classList.toggle('callout-team', !!team);
  if (team) { box.style.setProperty('--co-bg', `var(--${team === 'US' ? 'us' : 'opp'}-color)`); box.style.setProperty('--co-fg', `var(--${team === 'US' ? 'us' : 'opp'}-fg)`); }
  showFlagBox(true);
}
function showFlagBox(keep) {
  const box = $('flag-box');
  if (!keep) { box.textContent = 'FLAG'; box.classList.remove('callout-team'); }
  flagBoxUntil = Date.now() + 5200;
  box.hidden = false; box.classList.remove('gone');
  clearTimeout(flagBoxTimer);
  flagBoxTimer = setTimeout(() => { box.classList.add('gone'); setTimeout(() => { if (Date.now() >= flagBoxUntil) box.hidden = true; }, 600); }, 5200);
}
function throwFlag() {
  showFlagBox();
  const el = $('flag-throw'), st = stageEl.getBoundingClientRect(), b = ballMarker.getBoundingClientRect();
  const nfl = el.querySelector('.flag-nfl'), pole = el.querySelector('.flag-pole');
  const x1 = b.left - st.left + b.width / 2 + 40, y1 = b.top - st.top + 4;          // lands just beside the ball
  const fromRight = x1 < st.width / 2;
  const x0 = fromRight ? st.width + 60 : -60, y0 = st.height * 0.22;
  const cx = st.width / 2, cy = st.height * 0.3;
  const spin = fromRight ? -1 : 1;
  [el, nfl, pole].forEach(x => x.getAnimations().forEach(a => a.cancel()));
  nfl.style.opacity = 1; pole.style.opacity = 0;
  el.animate([
    { transform: `translate(${x0}px, ${y0}px) rotate(${spin * -90}deg) scale(2.4)`, opacity: 0 },
    { transform: `translate(${(x0 + cx) / 2}px, ${cy - 30}px) rotate(${spin * 90}deg) scale(2.7)`, opacity: 1, offset: .2 },
    { transform: `translate(${cx}px, ${cy - 50}px) rotate(${spin * 300}deg) scale(2.8)`, opacity: 1, offset: .45 },
    { transform: `translate(${(cx + x1) / 2}px, ${(cy + y1) / 2 - 40}px) rotate(${spin * 520}deg) scale(1.8)`, opacity: 1, offset: .68 },
    { transform: `translate(${x1}px, ${y1}px) rotate(${spin * 724}deg) scale(1)`, opacity: 1, offset: .86 },
    { transform: `translate(${x1}px, ${y1 + 5}px) rotate(${spin * 716}deg) scale(.96)`, opacity: 1, offset: .93 },
    { transform: `translate(${x1}px, ${y1}px) rotate(${spin * 720}deg) scale(1)`, opacity: 1 },
  ], { duration: 1500, easing: 'cubic-bezier(.33,.0,.3,1)', fill: 'forwards' }).onfinish = () => {
    // morph: the cloth folds away as the pole rises out of the turf
    nfl.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.55) translateY(10px)' }], { duration: 420, easing: 'ease-in', fill: 'forwards' });
    pole.animate([{ opacity: 0, transform: 'scaleY(.2)' }, { opacity: 1, transform: 'scaleY(1.06)', offset: .7 }, { opacity: 1, transform: 'scaleY(1)' }], { duration: 520, delay: 120, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
    el.animate([{ opacity: 1 }, { opacity: 1, offset: .8 }, { opacity: 0 }], { duration: 4200, fill: 'forwards' });
  };
}

// ============================================================
// BIG PLAY
// ============================================================
const ovBig = $('ov-big');
let bigDraft = {};
const DEF_BIG = new Set(['pbu', 'hurry', 'ff', 'blocked_kick']);
function openBigOverlay(type) {
  const off = replay(setup, events).st.offense || 'US';
  bigDraft = { type: type || 'pbu', team: DEF_BIG.has(type) ? otherTeam(off) : off, vals: {} };
  showOv(ovBig); renderBig();
}
function renderBig() {
  const d = bigDraft;
  const v = id => escapeHtml(d.vals[id] ?? '');
  ovBig.querySelector('#ov-big-body').innerHTML = `
    <div class="ov-row"><label>What happened</label>
      <select id="big-type">${BIG_PICK.map(([k, x]) => `<option value="${k}" ${k === d.type ? 'selected' : ''}>${escapeHtml(x.label)}</option>`).join('')}</select>
      <div class="lock-note">Sacks, tackles for loss, interceptions and 15+ yard plays are flagged automatically.</div>
    </div>
    <div class="ov-row"><label>Team</label><div class="seg">
      <button data-big="US" class="${d.team === 'US' ? 'active' : ''}">${escapeHtml(game.teams.US.short || 'US')}</button>
      <button data-big="OPP" class="${d.team === 'OPP' ? 'active' : ''}">${escapeHtml(game.teams.OPP.short || 'OPP')}</button>
    </div></div>
    <div class="ov-row"><label>Player #</label><input id="big-player" inputmode="numeric" value="${v('big-player')}"></div>
    <div class="ov-row"><label>Note (optional)</label><input id="big-note" type="text" value="${v('big-note')}" placeholder="e.g. tipped at the line"></div>`;
  const save = () => ovBig.querySelectorAll('#ov-big-body input').forEach(i => { d.vals[i.id] = i.value; });
  ovBig.querySelectorAll('[data-big]').forEach(b => b.addEventListener('click', () => { save(); d.team = b.dataset.big; renderBig(); }));
  ovBig.querySelector('#big-type').addEventListener('change', e => { save(); d.type = e.target.value; renderBig(); });
  nameHints(ovBig, id => (id === 'big-player' ? d.team : null));
}
$('ov-big-cancel').addEventListener('click', () => ovBig.classList.add('hidden'));
$('ov-big-submit').addEventListener('click', () => {
  const d = bigDraft;
  const raw = ovBig.querySelector('#big-player').value.trim(), num = Number(raw);
  const note = ovBig.querySelector('#big-note').value.trim();
  const ev = { type: 'bigplay', bigType: d.type };
  if (isNum(raw)) ev.player = d.team === 'US' ? us(num) : opp(num);
  if (note) ev.note = note;
  pushEvent(ev); persist(); ovBig.classList.add('hidden'); render();
});

// ---------- Boot ----------
renderPad();
render();

// A new version of the scorer takes over: reload into it, but never in the middle of entering something.
// Between plays (no pad, card, menu or dialog open) it reloads right away; otherwise it waits for that moment.
// The game itself is saved after every play, so a reload loses nothing that was confirmed.
let refreshing = false, updateWaiting = false;
const quietMoment = () => mode === 'idle' && !topOverlay() && !document.querySelector('dialog[open]') && fabMenu.hidden;
function reloadIfQuiet() {
  if (refreshing || !updateWaiting || !quietMoment()) return;
  refreshing = true; location.reload();
}
if ('serviceWorker' in navigator) {
  // the game screen can be opened straight from the Home Screen shortcut, so it registers the worker too
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    updateWaiting = true;
    if (quietMoment()) { reloadIfQuiet(); return; }
    showToast('Scorer updated: it reloads after this entry');
    setInterval(reloadIfQuiet, 1500);
  });
}