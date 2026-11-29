// drive.js — Drive screen with full play entry, score, possession, and try flows.

import { replay, us, opp, clk, field as F } from './engine/engine.js';
import { FOULS, RULES } from './engine/config.js';
import { testSetup } from './engine/test-teams.js';
import { loadGame, saveGame, newGameId } from './game-state.js';

// ---------- Boot ----------
const stored = loadGame();
const isDev = new URLSearchParams(location.search).has('dev');

if (!stored && !isDev) {
  document.body.style.visibility = 'visible';
  document.body.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;padding:24px;text-align:center;font-family:'Geist Mono',ui-monospace,monospace;color:#e8e8ea;background:#0a0a0b">
      <h1 style="font-size:20px;margin:0 0 12px;font-weight:600">No game loaded</h1>
      <p style="color:#7e7e83;margin:0 0 24px;font-size:14px;line-height:1.5;max-width:320px">
        Start a game from the setup page, or append <code style="background:#1c1c1f;padding:2px 6px;border-radius:4px;font-size:12px">?dev=1</code> to this URL.
      </p>
      <a href="./index.html" style="background:#3ddc97;color:#052418;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">Go to Setup</a>
    </div>`;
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
  document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach(link => {
    link.href = game.teams.US.logo;
    if (link.rel === 'icon') link.type = 'image/png';
  });
}
if (devMode) document.getElementById('dev-badge').hidden = false;

// Our starters (picked on the setup screen, else first QB/ATH or K/PK on the roster). Only OUR team
// has defaults: the old code pre-filled OUR QB's number whenever the pad asked for a passer, so an
// opponent pass silently credited our quarterback.
function starter(team, kind) {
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
const starterNum = (team, kind) => { const r = starter(team, kind); return r ? r.num : ''; };
const getDefault = step => (typeof step.defaultRef === 'function' ? step.defaultRef() : step.defaultRef) || null;

// ---------- Options (persisted per device) ----------
const opts = {
  askTackler: (() => { try { return localStorage.getItem('safb:opt:askTackler') !== '0'; } catch { return true; } })(),
  runClock: (() => { try { return localStorage.getItem('safb:opt:runClock') !== '0'; } catch { return true; } })(),
};
function setOpt(key, val) { opts[key] = val; try { localStorage.setItem('safb:opt:' + key, val ? '1' : '0'); } catch {} }

const otherTeam = t => (t === 'US' ? 'OPP' : 'US');

// ---------- Events + bootstrap ----------
const events = [];
if (!game.initialPossession) {
  const receivingTeam = game.openingKick === 'US' ? 'OPP' : 'US';
  const kickingTeam = otherTeam(receivingTeam);
  events.push({
    id: 'ev0', type: 'possession', reason: 'kickoff',
    offense: receivingTeam, kickingTeam,
    kicker: starter(kickingTeam, 'k'),
    spot: F.pos(receivingTeam, 25),   // assumed return spot; fix it via Ball → Kickoff if needed
  });
}
const BASE_EVENTS = events.length;   // the bootstrap kickoff can't be undone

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
function persist() {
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
function renderScoreboard(g) {
  const s = g.st;
  scoreUS.textContent = s.score.US;
  scoreOpp.textContent = s.score.OPP;
  const lastEntry = g.entries[g.entries.length - 1];
  const lastEv = events[events.length - 1];
  const wantClock = lastEntry && lastEntry.needsClock && lastEv && lastEv.type !== 'clock';
  possUS.classList.toggle('active', s.offense === 'US');
  possOpp.classList.toggle('active', s.offense === 'OPP');
  if (opts.runClock) { paintClock(); return; }
  metaQ.textContent = s.quarter >= 5 ? 'OT' : F.ordinal(s.quarter);
  metaT.textContent = s.clock ? s.clock.text : '12:00';
  metaHint.textContent = wantClock ? '⏱ tap to set' : '';
  possUS.classList.toggle('active', s.offense === 'US');
  possOpp.classList.toggle('active', s.offense === 'OPP');
}
// pos 0..100 (yards from OUR goal line) → % across the field graphic, which includes two 10-yard end zones
const xPct = pos => ((10 + pos) / 120) * 100;

// ---------- camera ----------
// The field keeps its proportions (1200 × 505.6 drawing units) and fills the stage's height, so it is
// wider than the phone. The camera keeps the ball a little behind center so more of the field AHEAD
// of the offense is visible, and stops at the field's ends — near a goal line the end zone fills that edge.
const stageEl = $('stage');
const FIELD_RATIO = 1200 / 505.6;
const CAM_LEAD = 0.38;            // ball sits 38% across the screen, offense attacking toward the 62%
let camState = null;
function panCamera(pos, offense, awaiting, instant = false) {
  camState = { pos, offense, awaiting };
  const vw = stageEl.clientWidth, w = stageEl.clientHeight * FIELD_RATIO;
  rootStyle.setProperty('--world-w', `${w}px`);
  let cam;
  if (w <= vw) cam = (vw - w) / 2;
  else {
    const frac = awaiting || !offense ? 0.5 : offense === 'US' ? CAM_LEAD : 1 - CAM_LEAD;
    cam = vw * frac - (xPct(pos) / 100) * w;
    cam = Math.min(0, Math.max(vw - w, cam));
  }
  if (instant) fieldEl.classList.add('no-anim');
  rootStyle.setProperty('--cam', `${cam}px`);
  if (instant) requestAnimationFrame(() => fieldEl.classList.remove('no-anim'));
}
function renderField(g) {
  const s = g.st;
  const awaiting = !!(s.awaitingTry || s.awaitingPossession || !s.offense);
  const x = xPct(s.pos);
  ballMarker.style.left = losLine.style.left = `${x}%`;
  panCamera(s.pos, s.offense, awaiting);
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
  dirArrow.className = `dir ${s.offense === 'OPP' ? 'left' : 'right'}`;
  dirArrow.textContent = s.offense === 'OPP' ? '‹‹‹' : '›››';
  const { side, yd } = F.yardLine(s.pos);
  spotLabel.textContent = side ? `${abbrOf(side)} ${yd}` : 'Midfield';
}
function renderSituation(g) {
  const s = g.st;
  if (s.awaitingTry) situationEl.textContent = `PAT needed — ${g.names[s.awaitingTry.team]}`;
  else if (s.awaitingPossession) situationEl.textContent = 'Possession update needed';
  else situationEl.textContent = F.downAndDistance(s.offense, s.down, s.pos, s.ltg);
  situationEl.style.color = '';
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
  capScroll.textContent = entry.text || '';
  capScroll.style.transform = 'translateX(0)';
  lastPlayEl.classList.add('show');
  requestAnimationFrame(() => {
    const over = capScroll.scrollWidth - capText.clientWidth;
    if (over <= 4) { capTimer = setTimeout(hideCaption, 14000); return; }
    const pxPerSec = 26, hold = 1800;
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
  if (e.id !== capShownId) { capShownId = e.id; showCaption(e); }
}
function renderLog(g) {
  logList.innerHTML = g.entries.slice().reverse().map(e => `
    <article class="log-entry">
      <div class="log-title">${escapeHtml(e.title || e.type)}</div>
      <div class="log-text">${escapeHtml(e.text || '')}</div>
    </article>`).join('');
}
function maybeAutoOpen(g) {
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
function makeFlow(kind) {
  switch (kind) {
    case 'run': return {
      steps: [
        { key: 'carrier', prompt: 'Rusher #', type: 'number' },
        { key: 'spot',    prompt: 'Ball ended on', type: 'yard', posTeam: 'off' },
        { key: 'tackler', prompt: 'Tackler # (optional)', type: 'number', optional: true, when: () => opts.askTackler },
        { key: 'tackler2', prompt: 'Assisted by # (optional)', type: 'number', optional: true, when: d => opts.askTackler && d.tackler },
      ],
      allowFumble: () => true,
      onSubmit(data, extra) {
        pushEvent({
          type: 'play', kind: 'run',
          carrier: data.carrier ? offRef(data.carrier) : null,
          tackles: [data.tackler, data.tackler2].filter(Boolean).map(defRef),
          spot: data.spot,
        });
        persist();
        if (extra === 'fumble') {
          openPossessionOverlay('fumble', {
            offense: otherTeam(currentOff()),
            fumbledBy: data.carrier || null,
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
      ] },
    { key: 'receiver',    prompt: 'Receiver #',    type: 'number', when: d => d.completion === 'complete' },
    { key: 'spot',        prompt: 'Ball ended on', type: 'yard',   posTeam: 'off', when: d => d.completion === 'complete' },
    { key: 'tackler',     prompt: 'Tackler # (optional)', type: 'number', optional: true, when: d => opts.askTackler && d.completion === 'complete' },
    { key: 'tackler2',    prompt: 'Assisted by # (optional)', type: 'number', optional: true, when: d => opts.askTackler && d.completion === 'complete' && d.tackler },
    { key: 'interceptor', prompt: 'Intercepted by #', type: 'number', when: d => d.completion === 'int' },
    { key: 'returnSpot',  prompt: 'Returned to',   type: 'yard',   posTeam: 'def', when: d => d.completion === 'int' },
  ],
  allowFumble: d => d.completion === 'complete',
  onSubmit(data, extra) {
    if (data.completion === 'int') {
      pushEvent({
        type: 'possession', reason: 'interception',
        offense: otherTeam(currentOff()),
        spot: data.returnSpot,
        passer: data.passer ? offRef(data.passer) : null,
        interceptor: data.interceptor ? defRef(data.interceptor) : null,
      });
      persist(); render(); showToast('Interception logged');
      return;
    }
    pushEvent({
      type: 'play', kind: 'pass',
      passer: data.passer ? offRef(data.passer) : null,
      receiver: data.receiver ? offRef(data.receiver) : null,
      completed: data.completion === 'complete',
      tackles: [data.tackler, data.tackler2].filter(Boolean).map(defRef),
      spot: data.spot,
    });
    persist();
    if (extra === 'fumble' && data.completion === 'complete') {
      openPossessionOverlay('fumble', {
        offense: otherTeam(currentOff()),
        fumbledBy: data.receiver || null,
      });
    } else {
      render();
      showToast(data.completion === 'complete' ? 'Pass complete' : 'Incomplete logged');
    }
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
        if (data.sacker1) sackers.push(defRef(data.sacker1));
        if (data.sacker2) sackers.push(defRef(data.sacker2));
        pushEvent({
          type: 'play', kind: 'sack',
          passer: data.passer ? offRef(data.passer) : null,
          sackers, spot: data.spot,
        });
        persist();
        if (extra === 'fumble') {
          openPossessionOverlay('fumble', {
            offense: otherTeam(currentOff()),
            fumbledBy: data.passer || null,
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
          passer: data.passer ? offRef(data.passer) : null,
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
          passer: data.passer ? offRef(data.passer) : null,
          spot: g.st.pos,
        });
        persist(); render(); showToast('Spike logged');
      },
    };
  }
  return null;
}

// ---------- Chips ----------
playTypeChips.forEach(chip => {
  chip.addEventListener('click', () => {
    const kind = chip.dataset.kind;
    const f = makeFlow(kind);
    if (!f) { showToast(`${chip.textContent} — not implemented`); return; }
    playTypeChips.forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    activeKind = kind;
    flow = { ...f, idx: 0, data: {} };
    stepEnter();
  });
});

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
  }
   else if (step.type === 'choice') {
    mode = 'choice';
    padHeader.textContent = step.prompt;
  }
  renderPad();
}

function renderPad() {
  document.body.classList.toggle('entering', mode !== 'idle');
  padNumber.style.display = (mode === 'number' || mode === 'yard') ? 'grid' : 'none';
  padYard.style.display = mode === 'yard' ? 'flex' : 'none';
  $('pad-choice').style.display = mode === 'choice' ? 'flex' : 'none';

  const skipBtn = $('pad-skip-btn');
  const fumbleBtn = $('pad-fumble-btn');

  if (mode === 'number') {
    padDisplay.innerHTML = `${escapeHtml(numBuffer)}<span class="caret"></span>`;
    padDisplay.classList.toggle('empty', !numBuffer);
    const step = flow.steps[flow.idx];
    skipBtn.style.display = (getDefault(step) || step.optional) ? 'block' : 'none';
    fumbleBtn.style.display = 'none';
  } else if (mode === 'yard') {
    const sideTeam = sideChoice === 'own' ? currentPosTeam : otherTeam(currentPosTeam);
    padDisplay.innerHTML = `${escapeHtml(abbrOf(sideTeam))} ${escapeHtml(yardInput.value)}<span class="caret"></span>`;
    padDisplay.classList.toggle('empty', !yardInput.value);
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
    flow.data[step.key] = Number(numBuffer) || dflt.num;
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
  sideChoice = btn.dataset.side;
  renderPad();
});
yardInput.addEventListener('keydown', e => { if (e.key === 'Enter') submitYard(null); });
$('yard-submit').addEventListener('click', () => submitYard(null));

function submitYard(extra) {
  // An empty box used to read as 0 and silently put the ball on the goal line. Goal-line finishes go
  // through Score Update, so a play must end on the 1–50.
  const raw = yardInput.value.trim();
  const val = Number(raw);
  if (raw === '' || !Number.isInteger(val) || val < 1 || val > 50) { showToast('Enter a yard line 1–50'); return; }
  if (extra) flow.extra = extra;
  const team = sideChoice === 'own' ? currentPosTeam : otherTeam(currentPosTeam);
  const spot = F.pos(team, val);
  flow.data[flow.steps[flow.idx].key] = spot;
  flow.idx++;
  if (flow.idx >= flow.steps.length) finishFlow(extra);
  else stepEnter();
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
  events.pop(); persist(); render();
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
historyBtn.addEventListener('click', () => logDialog.showModal());
logClose.addEventListener('click', () => logDialog.close());

// ---------- FAB handlers ----------
$('fab-score').addEventListener('click', () => openScoreOverlay());
$('fab-possession').addEventListener('click', () => openPossessionOverlay(null));
$('fab-bigplay').addEventListener('click', () => showToast('Big Play — next increment'));
$('fab-penalty').addEventListener('click', () => showToast('Penalty — next increment'));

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

function openScoreOverlay() {
  pendingOverlay = 'score';
  const g = replay(setup, events);
  scoreDraft.type = 'td_pass';
  scoreDraft.team = g.st.offense;
  scoreDraft.made = true;
  scoreDraft.vals = {};
  scoreDraft.catchside = 'own';
  ovScore.classList.remove('hidden');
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
  const lock = scoreLock(t, g);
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
      ${lock ? `<div class="lock-note">🔒 ${lock.why} — locked to ${escapeHtml(game.teams[lock.team].short || lock.team)}</div>` : ''}
    </div>
    ${t === 'td_pass' ? field('s-passer', 'Passer #', starterNum(team, 'qb')) + field('s-receiver', 'Receiver #') + field('s-yards', 'Yards', ytg) : ''}
    ${t === 'td_rush' ? field('s-carrier', 'Carrier #') + field('s-yards', 'Yards', ytg) : ''}
    ${t === 'td_int_return' ? field('s-returner', 'Intercepted by #') + field('s-thrower', 'Thrown by #', starterNum(kicking, 'qb')) + field('s-yards', 'Return yards') : ''}
    ${t === 'td_fumble_return' ? field('s-returner', 'Recovered by #') + field('s-fumbler', 'Fumbled by #') + field('s-forcedby', 'Forced by #') + field('s-yards', 'Return yards') : ''}
    ${RETURN_TD(t) ? field('s-returner', 'Returner #') + field('s-kicker', (t === 'td_punt_return' ? 'Punter' : 'Kicker') + ' #', starterNum(kicking, 'k')) + `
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
    ${t === 'fg' ? field('s-kicker', 'Kicker #', starterNum(team, 'k')) + field('s-distance', 'Distance', ytg !== '' ? ytg + 17 : '') + `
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
}

function submitScore() {
  saveScoreInputs();
  const t = scoreDraft.type;
  const g = replay(setup, events);
  const num = id => { const raw = String((scoreDraft.vals || {})[id] ?? '').trim(); if (raw === '') return null; const n = Number(raw); return Number.isFinite(n) && n >= 0 ? n : null; };
  const pos = id => { const n = num(id); return n != null && n > 0 ? n : null; };
  const team = scoreDraft.team || g.st.offense;
  const other = otherTeam(team);
  const ref = (side, n) => (n ? (side === 'US' ? us(n) : opp(n)) : undefined);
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
  { id: 'free_kick',   label: 'Free Kick (after safety)' },
  { id: 'punt',        label: 'Punt' },
  { id: 'interception',label: 'Interception' },
  { id: 'fumble',      label: 'Fumble Recovery' },
  { id: 'blocked_punt',label: 'Blocked Punt' },
  { id: 'blocked_fg',  label: 'Blocked FG' },
  { id: 'missed_fg',   label: 'Missed FG' },
  { id: 'downs',       label: 'Turnover on Downs' },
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
  if (reason === 'kickoff' || reason === 'free_kick') {
    const recv = g.st.awaitingPossession && g.st.awaitingPossession.suggestedOffense;
    return recv ? { team: recv, why: 'Receiving team' } : null;
  }
  return null;
}

function openPossessionOverlay(reason, preset = {}) {
  pendingOverlay = 'possession';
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
    prefillFumbledBy: preset.fumbledBy || null,
    prefillPasser: preset.passer || null,
    prefillReceiver: preset.receiver || null,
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
  if (newReason === 'interception') possDraft.v_passer = String(preset.passer || starterNum(curOff, 'qb'));
  if (newReason === 'fumble') possDraft.v_fum = String(preset.fumbledBy || '') || '';

  ovPoss.classList.remove('hidden');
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
}

function renderPossOverlay() {
  const r = possDraft.reason;
  const g = replay(setup, events);
  const lock = possLock(r, g);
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
      ${lock ? `<div class="lock-note">🔒 ${lock.why} — locked to ${escapeHtml(game.teams[lock.team].short || lock.team)}</div>` : r === 'fumble' ? '<div class="lock-note">Pick the team that recovered — the offense can keep it.</div>' : (r === 'blocked_punt' || r === 'blocked_fg') ? '<div class="lock-note">Pick the team that recovered the blocked kick.</div>' : ''}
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
      <div class="ov-row"><label>Kick spot (own)</label><input id="p-override" inputmode="numeric" placeholder="${r==='free_kick' ? RULES.freeKickSpotYd : r==='kickoff' ? RULES.kickoffSpotYd : ''}" value="${possDraft.v_override}"></div>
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
    ` : ''}

    ${(r==='fumble'||r==='blocked_punt'||r==='blocked_fg') ? `
      <div class="ov-row"><label>Recovered by #</label><input id="p-recov" inputmode="numeric" value="${possDraft.v_recov}"></div>
    ` : ''}
    ${r==='fumble' ? `
      <div class="ov-row"><label>Fumbled by #</label><input id="p-fum" inputmode="numeric" value="${possDraft.prefillFumbledBy ?? possDraft.v_fum}"></div>
      <div class="ov-row"><label>Forced by #</label><input id="p-force" inputmode="numeric" value="${possDraft.v_force}"></div>
    ` : ''}
    ${(r==='blocked_punt'||r==='blocked_fg') ? `
      <div class="ov-row"><label>Blocked by #</label><input id="p-block" inputmode="numeric" value="${possDraft.v_block}"></div>
    ` : ''}

    ${!KICK_RET(r) || possDraft.touchback ? `
      <div class="ov-row"><label>New Spot${possDraft.touchback ? ' (after touchback)' : ''}</label>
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
    if (possDraft.touchback) {
      possDraft.v_spot = String(possDraft.reason === 'punt' ? 20 : 25);
    }
    renderPossOverlay();
  });

  // Side toggles
  ['catchside', 'returnside', 'pside'].forEach(attr => {
    const btns = ovPoss.querySelectorAll(`[data-${attr}]`);
    if (!btns.length) return;
    let current = 'own';
    btns.forEach(b => b.addEventListener('click', () => {
      current = b.dataset[attr];
      btns.forEach(x => x.classList.toggle('active', x.dataset[attr] === current));
      possDraft[attr] = current;
      if (attr === 'catchside') { const ci = ovPoss.querySelector('#p-catch'); if (ci) ci.placeholder = current === 'ez' ? 'yds deep' : '0–50'; }
    }));
    possDraft[attr] = possDraft[attr] || 'own';   // keep the user's pick across re-renders
  });

  // Restore toggle active states from possDraft after any re-render
  ovPoss.querySelectorAll('[data-catchside]').forEach(x => x.classList.toggle('active', x.dataset.catchside === (possDraft.catchside || 'own')));
  ovPoss.querySelectorAll('[data-returnside]').forEach(x => x.classList.toggle('active', x.dataset.returnside === (possDraft.returnside || 'own')));
  ovPoss.querySelectorAll('[data-pside]').forEach(x => x.classList.toggle('active', x.dataset.pside === (possDraft.pside || possDraft.sideChoice || 'own')));
  ovPoss.querySelectorAll('[data-pfield="offense"]').forEach(x => x.classList.toggle('active', x.dataset.pvalue === possDraft.offense));
  ovPoss.querySelectorAll('[data-pfield="touchback"]').forEach(x => x.classList.toggle('active', (x.dataset.pvalue === 'true') === possDraft.touchback));
  ovPoss.querySelectorAll('[data-pfield="fairCatch"]').forEach(x => x.classList.toggle('active', (x.dataset.pvalue === 'true') === possDraft.fairCatch));
}

function submitPossession() {
  savePossInputs();
  const r = possDraft.reason;
  // Blank must mean "not entered". Number('') is 0, so an empty "Tackled at" box used to put the ball
  // on the goal line and an empty kick-spot box moved a kickoff to the kicker's end line.
  const grab = v => { const t = String(v ?? '').trim(); if (t === '') return null; const n = Number(t); return Number.isFinite(n) && n >= 0 ? n : null; };
  const grabVal = v => { const n = grab(v); return n != null && n > 0 ? n : null; };

  const offense = possDraft.offense;
  const gNow = replay(setup, events);
  // Who had the ball comes from the game state, NOT "the other team than the new offense" — that was
  // wrong whenever the kicking team recovers its own blocked kick or the offense recovers its fumble.
  const oldOff = gNow.st.offense || otherTeam(offense);
  const kickingTeam = (r === 'kickoff' || r === 'free_kick') ? otherTeam(offense) : oldOff;

  let spot = null;
  const sideMap = { own: offense, opp: otherTeam(offense) };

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
    if (spot == null) { showToast('Enter the new spot'); return; }
  }

  const ev = { type: 'possession', reason: r, offense, kickingTeam };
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
      ? F.pos(kickingTeam, kickYardOwn)
      : (r === 'punt' ? gNow.st.pos : F.pos(kickingTeam, RULES.kickoffSpotYd));

    if (possDraft.touchback) {
      ev.distance = F.yardsToGoal(kickingTeam, kickSpotAbs);
    } else {
      const catchSide = possDraft.catchside || 'own';
      const catchYd = grab(possDraft.v_catch);
      if (catchYd != null) {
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
    const k = grabVal(possDraft.v_kicker); if (k) ev.kicker = kickingTeam === 'US' ? us(k) : opp(k);
  }
  if (KICK_RET(r)) {
    const ret = grabVal(possDraft.v_returner); if (ret) ev.returner = offense === 'US' ? us(ret) : opp(ret);
  }
  if (r === 'interception') {
    const p = grabVal(possDraft.v_passer);     if (p)  ev.passer     = oldOff === 'US' ? us(p) : opp(p);
    const ir = grabVal(possDraft.v_intended);  if (ir) ev.receiver   = oldOff === 'US' ? us(ir) : opp(ir);
    const i = grabVal(possDraft.v_interceptor); if (i) ev.interceptor = offense === 'US' ? us(i) : opp(i);
  }
  if (r === 'fumble') {
    const rec = grabVal(possDraft.v_recov); if (rec) ev.recoveredBy = offense === 'US' ? us(rec) : opp(rec);
    const fum = grabVal(possDraft.v_fum);   if (fum) ev.fumbledBy   = oldOff === 'US' ? us(fum) : opp(fum);
    const fr = grabVal(possDraft.v_force);  if (fr)  ev.forcedBy    = otherTeam(oldOff) === 'US' ? us(fr) : opp(fr);
  }
  if (r === 'blocked_punt' || r === 'blocked_fg') {
    const rec = grabVal(possDraft.v_recov); if (rec) ev.recoveredBy = offense === 'US' ? us(rec) : opp(rec);
    const blk = grabVal(possDraft.v_block); if (blk) ev.blockedBy   = otherTeam(oldOff) === 'US' ? us(blk) : opp(blk);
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
  ovTry.classList.remove('hidden');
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
    ${t==='kick' ? `<div class="ov-row"><label>Kicker #</label><input id="t-kicker" inputmode="numeric" value="${starterNum(tryDraft.team,'k')}"></div>` : ''}
    ${t==='rush' ? `<div class="ov-row"><label>Carrier #</label><input id="t-carrier" inputmode="numeric"></div>` : ''}
    ${t==='pass' ? `<div class="ov-row"><label>Passer #</label><input id="t-passer" inputmode="numeric" value="${starterNum(tryDraft.team,'qb')}"></div>` : ''}
    ${t==='pass' ? `<div class="ov-row"><label>Receiver #</label><input id="t-receiver" inputmode="numeric"></div>` : ''}
    <div class="ov-row"><label>Result</label><div class="seg">
      <button data-tfield="good" data-tvalue="true"  class="${tryDraft.good?'active':''}">Good</button>
      <button data-tfield="good" data-tvalue="false" class="${!tryDraft.good?'active':''}">No Good</button>
    </div></div>
  `;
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
  const grab = id => { const el = ovTry.querySelector('#'+id); const v = el ? Number(el.value) : NaN; return Number.isFinite(v) && v > 0 ? v : null; };
  const ev = { type: 'try', team: tryDraft.team, tryType: tryDraft.tryType, good: tryDraft.good };
  const isUS = tryDraft.team === 'US';
  if (tryDraft.tryType === 'kick') {
    const k = grab('t-kicker'); if (k) ev.kicker = isUS ? us(k) : opp(k);
  } else if (tryDraft.tryType === 'rush') {
    const c = grab('t-carrier'); if (c) ev.carrier = isUS ? us(c) : opp(c);
  } else if (tryDraft.tryType === 'pass') {
    const p = grab('t-passer');   if (p) ev.passer   = isUS ? us(p) : opp(p);
    const r = grab('t-receiver'); if (r) ev.receiver = isUS ? us(r) : opp(r);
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
           ['XP', p => `${n1(sv(p, 'kick.xpm'))}/${n1(sv(p, 'kick.xpa'))}`], ['KO', p => n1(sv(p, 'kick.ko'))], ['TB', p => n1(sv(p, 'kick.kotb'))], ['PTS', p => n1(sv(p, 'pts'))]] },
  { title: 'Punting', has: p => sv(p, 'punt.att') > 0, sort: p => sv(p, 'punt.att'),
    cols: [['NO', p => n1(sv(p, 'punt.att'))], ['YDS', p => n1(sv(p, 'punt.yds'))], ['AVG', p => p.d['punt.avg'] ?? '–'],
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

function playerLabel(p) {
  return `<span class="pn">#${p.num ?? '?'}</span> ${escapeHtml(p.name || '')}`;
}
function statTable(cat, players) {
  const rows = players.filter(cat.has).sort((a, b) => cat.sort(b) - cat.sort(a));
  if (!rows.length) return '';
  return `<section class="st-sec"><h3>${cat.title}</h3><div class="st-scroll"><table class="st">
    <thead><tr><th>Player</th>${cat.cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(p => `<tr><td>${playerLabel(p)}</td>${cat.cols.map(c => `<td>${c[1](p)}</td>`).join('')}</tr>`).join('')}</tbody>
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
  const topStr = T => (tv(T, 'top') ? mmss(tv(T, 'top')) + (T['top.estimated'] ? '~' : '') : '–');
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
  const quarterRow = (name, t, arr) => `<tr><td class="lbl">${name}</td>${arr.map(v => `<td>${v}</td>`).join('')}<td><strong>${g.st.score[t]}</strong></td></tr>`;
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
        ${row('Punts', T => (tv(T, 'punt.att') ? `${n1(tv(T, 'punt.att'))} · ${T['punt.avg']} avg` : '–'))}
        ${row('Field goals', T => `${n1(tv(T, 'fg.made'))}/${n1(tv(T, 'fg.att'))}`)}
        ${row('Extra points', T => `${n1(tv(T, 'xp.made'))}/${n1(tv(T, 'xp.att'))}`)}
        ${row('Kick returns', T => dash(tv(T, 'kr.att'), tv(T, 'kr.yds')))}
        ${row('Punt returns', T => dash(tv(T, 'pr.att'), tv(T, 'pr.yds')))}
        ${row('Sacks made', T => n1(tv(T, 'def.sacks')), 'def.sacks')}
        ${row('Tackles for loss', T => n1(tv(T, 'def.tfl')), 'def.tfl')}
        ${row('Big plays', T => n1(tv(T, 'big')), 'big')}
        ${row('Possession', topStr, 'top')}
      </div>
      <p class="st-note">Highlighted = leader. ~ = estimated (no clock readings for that team's drives).</p>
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
function openStats() { ovStats.classList.remove('hidden'); renderStats(); }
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
  if (liveClock.running && clockSecondsNow() <= 0) {
    liveClock.sec = 0; liveClock.running = false; clearInterval(clockTimer); saveClock();
    showToast(liveClock.q >= 4 ? 'End of regulation' : `End of the ${F.ordinal(liveClock.q)} quarter`);
  }
  paintClock();
}
function paintClock() {
  if (!opts.runClock) return;
  const sec = clockSecondsNow();
  metaQ.textContent = liveClock.q >= 5 ? 'OT' : F.ordinal(liveClock.q);
  metaT.textContent = fmtClock(Math.ceil(sec - 0.001));
  metaHint.textContent = liveClock.running ? '● tap to stop' : sec <= 0 ? (liveClock.q < 4 ? 'tap: next qtr' : 'final') : 'tap to start';
  meta.classList.toggle('running', liveClock.running);
}
function clockTap() {
  if (!opts.runClock) { openClockDialog(); return; }
  if (liveClock.running) { stopClock(); return; }
  if (clockSecondsNow() <= 0) {
    if (liveClock.q >= 4) return;
    if (!confirm(`Start the ${F.ordinal(liveClock.q + 1)} quarter?`)) return;
    liveClock = { q: liveClock.q + 1, sec: RULES.quarterSeconds, running: false, at: 0, touched: true };
    pushEvent({ type: 'clock', clock: clk(liveClock.q, fmtClock(RULES.quarterSeconds)) });
    persist(); saveClock(); render();
    return;
  }
  startClock();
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
function validSnapshot(d) {
  return d && d.format === 'safb-game' && d.game && d.game.teams && d.game.teams.US && d.game.teams.OPP && Array.isArray(d.events);
}
function applySnapshot(snap) {
  const g = { ...snap.game };
  if (!g.gameId) g.gameId = newGameId();
  try {
    saveGame(g);
    localStorage.setItem('safb:events:' + g.gameId, JSON.stringify(snap.events));
  } catch { showToast('Could not store that game on this device'); return; }
  location.replace('./drive.html');   // reload so every screen reads the loaded game
}
const defaultSaveName = () => `${game.teams.US.short || 'US'} vs ${game.teams.OPP.short || 'OPP'} · ${new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;

function renderGameMenu() {
  const saves = readSaves().slice().sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const g = replay(setup, events);
  $('gm-current').textContent = `${game.teams.US.short || 'US'} ${g.st.score.US} – ${g.st.score.OPP} ${game.teams.OPP.short || 'OPP'} · Q${g.st.quarter} · ${g.entries.length} plays`;
  $('gm-name').value = defaultSaveName();
  $('gm-tackler').checked = opts.askTackler;
  $('gm-clock').checked = opts.runClock;
  $('gm-list').innerHTML = saves.length ? saves.map(sv_ => `
    <div class="gm-save" data-id="${escapeHtml(sv_.id)}">
      <div class="gm-save-info"><strong>${escapeHtml(sv_.name)}</strong>
        <span>${escapeHtml(sv_.summary.us)} ${sv_.summary.scoreUS} – ${sv_.summary.scoreOPP} ${escapeHtml(sv_.summary.opp)} · Q${sv_.summary.quarter} · ${sv_.summary.plays} plays</span></div>
      <div class="gm-save-actions"><button data-gm="load">Load</button><button data-gm="del" class="danger">✕</button></div>
    </div>`).join('') : '<p class="st-empty" style="padding:8px 0">No saved games on this device yet.</p>';
}
$('btn-game').addEventListener('click', () => { renderGameMenu(); gameDialog.showModal(); });
$('gm-close').addEventListener('click', () => gameDialog.close());
$('gm-tackler').addEventListener('change', e => setOpt('askTackler', e.target.checked));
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

// keep the floating buttons just above the controls, whatever their height
const setAppH = () => rootStyle.setProperty('--app-h', `${window.innerHeight}px`);
setAppH();
window.addEventListener('resize', setAppH);
window.addEventListener('orientationchange', () => setTimeout(setAppH, 300));
document.addEventListener('touchmove', e => { if (!e.target.closest('.overlay, dialog, #st-body')) e.preventDefault(); }, { passive: false });
const controlsEl = $('controls');
const topbarEl = document.querySelector('.topbar');
const syncControlsH = () => {
  rootStyle.setProperty('--controls-h', `${controlsEl.offsetHeight}px`);
  // floating buttons: vertically centered on the field, on the screen edges
  const sr = stageEl.getBoundingClientRect(), colH = document.querySelector('.fab-col').offsetHeight || 122;
  rootStyle.setProperty('--stage-top', `${sr.top}px`);
  rootStyle.setProperty('--fab-top', `${sr.top + (sr.height - colH) / 2}px`);
  if (camState) panCamera(camState.pos, camState.offense, camState.awaiting, true);
};
if ('ResizeObserver' in window) { const ro = new ResizeObserver(syncControlsH); ro.observe(controlsEl); ro.observe(stageEl); }
window.addEventListener('resize', syncControlsH);
syncControlsH();

stageEl.addEventListener('click', e => {
  if (e.target.closest('#last-play, #cap-menu') || mode !== 'idle') return;
  const last = replay(setup, events).entries.at(-1);
  if (last && !lastPlayEl.classList.contains('show')) showCaption(last);
});

const rowSub = document.querySelector('.row-sub');
let tuckTimer = null;
const scheduleTuck = () => { clearTimeout(tuckTimer); tuckTimer = setTimeout(() => { if (mode === 'idle') rowSub.classList.add('collapsed'); else scheduleTuck(); }, 60000); };
$('row-grip').addEventListener('click', () => { rowSub.classList.remove('collapsed'); scheduleTuck(); });
rowSub.addEventListener('click', scheduleTuck);
scheduleTuck();

// ---------- Boot ----------
renderPad();
render();

let refreshing = false;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return; refreshing = true; location.reload();
  });
}