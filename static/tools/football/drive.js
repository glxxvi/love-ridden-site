// drive.js — Drive screen with full play entry, score, possession, and try flows.

import { replay, us, opp, field as F } from './engine/engine.js';
import { FOULS } from './engine/config.js';
import { testSetup } from './engine/test-teams.js';
import { loadGame } from './game-state.js';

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

if (game.teams.US?.primary) {
  document.documentElement.style.setProperty('--team-primary', game.teams.US.primary);
  document.documentElement.style.setProperty('--team-primary-fg', game.teams.US.secondary || '#052418');
  document.documentElement.style.setProperty('--us-logo', game.teams.US.primary);
}
if (game.teams.OPP?.primary) {
  document.documentElement.style.setProperty('--opp-logo', game.teams.OPP.primary);
}
document.body.style.visibility = 'visible';

function initialsOf(name) {
  if (!name) return '?';
  return name.split(/\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase();
}
document.querySelector('.team.us .logo').textContent = game.teams.US.abbr || initialsOf(game.teams.US.short);
document.querySelector('.team.opp .logo').textContent = game.teams.OPP.abbr || initialsOf(game.teams.OPP.short);

if (game.teams.US?.logo) {
  document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach(link => {
    link.href = game.teams.US.logo;
    if (link.rel === 'icon') link.type = 'image/png';
  });
}
if (devMode) document.getElementById('dev-badge').hidden = false;

function defaultQB() {
  const p = (game.roster || []).find(r => r.active !== false && (r.positions || []).some(x => /^(QB|ATH)$/i.test(x)));
  return p ? us(Number(p.wornNumber), p.id) : null;
}
function defaultK() {
  const p = (game.roster || []).find(r => r.active !== false && (r.positions || []).some(x => /^(K|PK)$/i.test(x)));
  return p ? us(Number(p.wornNumber), p.id) : null;
}
const STARTING_QB = defaultQB();
const STARTING_K = defaultK();

const otherTeam = t => (t === 'US' ? 'OPP' : 'US');

// ---------- Events + bootstrap ----------
const events = [];
if (!game.initialPossession) {
  const receivingTeam = game.openingKick === 'US' ? 'OPP' : 'US';
  const kickingTeam = otherTeam(receivingTeam);
  events.push({
    id: 'ev0', type: 'possession', reason: 'kickoff',
    offense: receivingTeam, kickingTeam,
    kicker: kickingTeam === 'OPP' ? opp(3) : us(3),
    returner: receivingTeam === 'US' ? us(1) : opp(1),
    spot: F.pos(receivingTeam, 25),
  });
}

// ---------- Offense helpers ----------
function currentOff() { return replay(setup, events).st.offense || 'US'; }
function offRef(num) { return currentOff() === 'US' ? us(num) : opp(num); }
function defRef(num) { return currentOff() === 'US' ? opp(num) : us(num); }

// ---------- DOM ----------
const $ = id => document.getElementById(id);
const scoreUS = $('score-us'), scoreOpp = $('score-opp'), meta = $('meta');
const possUS = $('poss-us'), possOpp = $('poss-opp');
const situationEl = $('situation'), lastPlayEl = $('last-play');
const ballGroup = $('ball-group');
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
function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove('show'), 1800);
}
function nextId() { return 'ev' + (events.length + 1); }
function pushEvent(ev) {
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
    if (Array.isArray(parsed) && parsed.length > events.length) {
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
    undoBtn.disabled = events.length <= 1;
    maybeAutoOpen(g);
  } catch (err) {
    console.error(err);
    situationEl.textContent = 'ERROR';
    situationEl.style.color = '#ff6b6b';
    lastPlayEl.textContent = err.message || String(err);
  }
}
function renderScoreboard(g) {
  const s = g.st;
  scoreUS.textContent = s.score.US;
  scoreOpp.textContent = s.score.OPP;
  meta.textContent = `Q${s.quarter} · ${s.clock ? s.clock.text : '12:00'}`;
  possUS.classList.toggle('active', s.offense === 'US');
  possOpp.classList.toggle('active', s.offense === 'OPP');
}
function renderField(g) {
  const x = 100 + g.st.pos * 10;
  ballGroup.setAttribute('transform', `translate(${x}, 320)`);
}
function renderSituation(g) {
  const s = g.st;
  if (s.awaitingTry) situationEl.textContent = `PAT needed — ${g.names[s.awaitingTry.team]}`;
  else if (s.awaitingPossession) situationEl.textContent = 'Possession update needed';
  else situationEl.textContent = `${F.downAndDistance(s.offense, s.down, s.pos, s.ltg)} · ${F.spotText(s.offense, s.pos, g.names)}`;
  situationEl.style.color = 'var(--team-primary)';
}
function renderLastPlay(g) {
  lastPlayEl.textContent = g.entries.length ? (g.entries[g.entries.length - 1].text || '—') : '—';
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
    openPossessionOverlay(reason, { inheritSpot: g.st.pos });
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
      ],
      allowFumble: () => true,
      onSubmit(data, extra) {
        pushEvent({
          type: 'play', kind: 'run',
          carrier: data.carrier ? offRef(data.carrier) : null,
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
    { key: 'passer',   prompt: 'Passer #', type: 'number', defaultRef: STARTING_QB },
    { key: 'completion', prompt: 'Result', type: 'choice',
      options: [
        { label: 'Complete', value: 'complete' },
        { label: 'Incomplete', value: 'incomplete' },
        { label: 'Intercepted', value: 'int' },
      ] },
    { key: 'receiver',    prompt: 'Receiver #',    type: 'number', when: d => d.completion === 'complete' },
    { key: 'spot',        prompt: 'Ball ended on', type: 'yard',   posTeam: 'off', when: d => d.completion === 'complete' },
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
        { key: 'passer',  prompt: 'QB sacked #', type: 'number', defaultRef: STARTING_QB },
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
        { key: 'passer', prompt: 'QB #', type: 'number', defaultRef: STARTING_QB },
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
        { key: 'passer', prompt: 'QB #', type: 'number', defaultRef: STARTING_QB },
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
  numBuffer = step.defaultRef && step.defaultRef.num ? String(step.defaultRef.num) : '';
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
  padNumber.style.display = mode === 'number' ? 'grid' : 'none';
  padYard.style.display = mode === 'yard' ? 'flex' : 'none';
  $('pad-choice').style.display = mode === 'choice' ? 'flex' : 'none';

  const skipBtn = $('pad-skip-btn');
  const fumbleBtn = $('pad-fumble-btn');

  if (mode === 'number') {
    padDisplay.textContent = numBuffer || '—';
    padDisplay.classList.toggle('empty', !numBuffer);
    const step = flow.steps[flow.idx];
    skipBtn.style.display = (step.defaultRef || step.optional) ? 'block' : 'none';
    fumbleBtn.style.display = 'none';
  } else if (mode === 'yard') {
    padDisplay.textContent = sideChoice === 'own' ? 'Own' : 'Opp';
    padDisplay.classList.remove('empty');
    sideToggle.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.side === sideChoice));
    skipBtn.style.display = 'none';
    const allowed = typeof flow.allowFumble === 'function' ? flow.allowFumble(flow.data) : !!flow.allowFumble;
    fumbleBtn.style.display = allowed ? 'block' : 'none';
    setTimeout(() => yardInput.focus(), 20);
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
  const step = flow.steps[flow.idx];
  if (key === 'back') {
    if (!numBufferDirty) { numBuffer = ''; numBufferDirty = true; }
    else numBuffer = numBuffer.slice(0, -1);
  } else if (key === 'ok') {
    const val = numBuffer || (step.defaultRef ? String(step.defaultRef.num) : null);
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
  if (step.defaultRef) {
    flow.data[step.key] = Number(numBuffer) || step.defaultRef.num;
    flow.idx++;
    stepEnter();
  } else if (step.optional) {
    flow.data[step.key] = null;
    flow.idx++;
    stepEnter();
  }
});

$('pad-fumble-btn').addEventListener('click', () => submitYard('fumble'));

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
  const val = Number(yardInput.value);
  if (!Number.isFinite(val) || val < 0 || val > 50) { showToast('Enter 0–50'); return; }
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
  flow = null; mode = 'idle'; activeKind = null;
  playTypeChips.forEach(c => c.classList.remove('active'));
  renderPad();
  fn(data, extra);
}

// ---------- Undo / History ----------
undoBtn.addEventListener('click', () => {
  if (events.length <= 1) return;
  events.pop(); persist(); render();
});
lastPlayEl.addEventListener('click', () => logDialog.showModal());
historyBtn.addEventListener('click', () => logDialog.showModal());
logClose.addEventListener('click', () => logDialog.close());

// ---------- FAB handlers ----------
$('fab-score').addEventListener('click', () => openScoreOverlay());
$('fab-possession').addEventListener('click', () => openPossessionOverlay('kickoff'));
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
  ovScore.classList.remove('hidden');
  renderScoreOverlay();
}
function closeScoreOverlay() { pendingOverlay = null; ovScore.classList.add('hidden'); }

function renderScoreOverlay() {
  const t = scoreDraft.type;
    const g = replay(setup, events);
  const offTeam = g.st.offense;

  // Determine if team is locked based on score type
  let forcedTeam = null;
  if (['td_pass', 'td_rush', 'fg'].includes(t)) forcedTeam = offTeam;
  else if (t === 'safety') forcedTeam = otherTeam(offTeam);
  if (forcedTeam) scoreDraft.team = forcedTeam;
  const locked = forcedTeam !== null;

  const needs = {
    passer: t === 'td_pass',
    receiver: t === 'td_pass',
    carrier: t === 'td_rush',
    returner: ['td_int_return','td_fumble_return','td_kick_return','td_punt_return'].includes(t),
    forcedBy: t === 'td_fumble_return',
    causedBy: t === 'safety',
    kicker: t === 'fg',
    distance: t === 'fg',
    yards: ['td_pass','td_rush','td_int_return','td_fumble_return','td_kick_return','td_punt_return'].includes(t),
  };

  // Auto-fill yards with yards-to-goal for offensive TDs
  const ytg = F.yardsToGoal(offTeam, g.st.pos);
  const prefillYards = (t === 'td_pass' || t === 'td_rush') ? ytg : '';

  const teamA = escapeHtml(game.teams.US.short||'US');
  const teamB = escapeHtml(game.teams.OPP.short||'OPP');
  const lockUS = locked && offTeam !== 'US';
  const lockOPP = locked && offTeam !== 'OPP';

  ovScore.querySelector('#ov-score-body').innerHTML = `
    <div class="ov-row"><label>Team</label>
      <div class="seg">
        <button data-sfield="team" data-svalue="US"  class="${scoreDraft.team==='US'?'active':''}" ${lockUS?'disabled style="opacity:0.35;cursor:not-allowed"':''}>${teamA}</button>
        <button data-sfield="team" data-svalue="OPP" class="${scoreDraft.team==='OPP'?'active':''}" ${lockOPP?'disabled style="opacity:0.35;cursor:not-allowed"':''}>${teamB}</button>
      </div>
      ${locked ? `<div style="font-size:11px;color:var(--text-dim);margin-top:4px">Offensive score — locked to ${escapeHtml(game.teams[offTeam].short||offTeam)}</div>` : ''}
    </div>
    <div class="ov-row"><label>Type</label>
      <select id="score-type">
        ${SCORE_TYPES.map(x => `<option value="${x.id}" ${x.id===t?'selected':''}>${x.label}</option>`).join('')}
      </select>
    </div>
    ${needs.passer   ? `<div class="ov-row"><label>Passer #</label><input id="s-passer" inputmode="numeric" placeholder="${STARTING_QB?STARTING_QB.num:''}"></div>` : ''}
    ${needs.receiver ? `<div class="ov-row"><label>Receiver #</label><input id="s-receiver" inputmode="numeric"></div>` : ''}
    ${needs.carrier  ? `<div class="ov-row"><label>Carrier #</label><input id="s-carrier" inputmode="numeric"></div>` : ''}
    ${needs.returner ? `<div class="ov-row"><label>Returner #</label><input id="s-returner" inputmode="numeric"></div>` : ''}
    ${needs.forcedBy ? `<div class="ov-row"><label>Forced by #</label><input id="s-forcedby" inputmode="numeric"></div>` : ''}
    ${needs.causedBy ? `<div class="ov-row"><label>Caused by # (tackled in end zone)</label><input id="s-causedby" inputmode="numeric"></div>` : ''}
    ${needs.kicker   ? `<div class="ov-row"><label>Kicker #</label><input id="s-kicker" inputmode="numeric" placeholder="${STARTING_K?STARTING_K.num:''}"></div>` : ''}
    ${needs.yards    ? `<div class="ov-row"><label>Yards</label><input id="s-yards" inputmode="numeric" value="${prefillYards}"></div>` : ''}
    ${needs.distance ? `<div class="ov-row"><label>Distance</label><input id="s-distance" inputmode="numeric"></div>` : ''}
    ${t === 'fg'     ? `<div class="ov-row"><label>Result</label><div class="seg">
      <button data-sfield="made" data-svalue="true"  class="${scoreDraft.made?'active':''}">Made</button>
      <button data-sfield="made" data-svalue="false" class="${!scoreDraft.made?'active':''}">Missed</button>
    </div></div>` : ''}
    ${t === 'safety' ? `<div style="font-size:12px;color:var(--danger);margin:12px 0;padding:10px;background:rgba(255,107,107,0.1);border-radius:6px;border:1px solid var(--danger)">
      ⚠ Safety: <strong>${escapeHtml(game.teams[scoreDraft.team].short||scoreDraft.team)}</strong> receives 2 points (defense scores).
    </div>` : ''}
  `;
  ovScore.querySelectorAll('[data-sfield]').forEach(b => {
    b.addEventListener('click', () => {
      if (b.disabled) return;
      const f = b.dataset.sfield, v = b.dataset.svalue;
      if (f === 'made') scoreDraft.made = v === 'true';
      else scoreDraft[f] = v;
      // In-place toggle only for `made` — team/type rebuild is fine since they don't hold text
      if (f === 'made') {
        b.parentElement.querySelectorAll('button').forEach(x => {
          x.classList.toggle('active', x.dataset.svalue === v);
        });
      } else {
        renderScoreOverlay();
      }
    });
  });
  ovScore.querySelector('#score-type').addEventListener('change', e => {
    scoreDraft.type = e.target.value; renderScoreOverlay();
  });
}

function submitScore() {
  const t = scoreDraft.type;
  const grab = id => { const el = ovScore.querySelector('#'+id); const v = el ? Number(el.value) : NaN; return Number.isFinite(v) && v > 0 ? v : null; };
  const ev = { type: 'score', team: scoreDraft.team, scoreType: t };
  const isUS = scoreDraft.team === 'US';

  if (t === 'td_pass') {
    const p = grab('s-passer');   if (p) ev.passer   = isUS ? us(p) : opp(p);
    const r = grab('s-receiver'); if (r) ev.receiver = isUS ? us(r) : opp(r);
    ev.yards = grab('s-yards') || 0;
  } else if (t === 'td_rush') {
    const c = grab('s-carrier'); if (c) ev.carrier = isUS ? us(c) : opp(c);
    ev.yards = grab('s-yards') || 0;
  } else if (['td_int_return','td_fumble_return','td_kick_return','td_punt_return'].includes(t)) {
    const r = grab('s-returner'); if (r) ev.returner = isUS ? us(r) : opp(r);
    ev.yards = grab('s-yards') || 0;
    if (t === 'td_fumble_return') {
      const fb = grab('s-forcedby'); if (fb) ev.forcedBy = isUS ? us(fb) : opp(fb);
    }
  } else if (t === 'fg') {
    const k = grab('s-kicker'); if (k) ev.kicker = isUS ? us(k) : opp(k);
    ev.distance = grab('s-distance') || 0;
    if (!scoreDraft.made) ev.missed = true;
  } else if (t === 'safety') {
    const cb = grab('s-causedby'); if (cb) ev.causedBy = isUS ? us(cb) : opp(cb);
  }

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
  { id: 'downs',       label: 'Turnover on Downs' },
];

let possDraft = {};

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

function openPossessionOverlay(reason, preset = {}) {
  pendingOverlay = 'possession';
  const g = replay(setup, events);
  const curOff = g.st.offense;
  const newReason = reason || 'kickoff';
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
  if (newReason === 'interception') possDraft.v_passer = String(preset.passer || (STARTING_QB ? STARTING_QB.num : '')) || '';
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
  const kickingTeam = otherTeam(possDraft.offense);

  ovPoss.querySelector('#ov-poss-body').innerHTML = `
    <div class="ov-row"><label>Reason</label>
      <select id="poss-reason">
        ${POSS_TYPES.map(t => `<option value="${t.id}" ${t.id===r?'selected':''}>${t.label}</option>`).join('')}
      </select>
    </div>
    <div class="ov-row"><label>New Offense</label>
      <div class="seg">
        <button data-pfield="offense" data-pvalue="US"  class="${possDraft.offense==='US'?'active':''}">${escapeHtml(game.teams.US.short||'US')}</button>
        <button data-pfield="offense" data-pvalue="OPP" class="${possDraft.offense==='OPP'?'active':''}">${escapeHtml(game.teams.OPP.short||'OPP')}</button>
      </div>
    </div>

    ${(r==='kickoff'||r==='punt'||r==='blocked_punt'||r==='blocked_fg') ? `
      <div class="ov-row"><label>Kicker #</label><input id="p-kicker" inputmode="numeric" value="${possDraft.v_kicker}"></div>
    ` : ''}
    ${(r==='kickoff'||r==='punt') ? `
      <div class="ov-row"><label>Returner #</label><input id="p-returner" inputmode="numeric" value="${possDraft.v_returner}"></div>
      <div class="ov-row"><label>Caught at</label>
        <div style="display:flex;gap:6px">
          <button class="side-btn" data-catchside="own">Own</button>
          <button class="side-btn" data-catchside="opp">Opp</button>
          <input id="p-catch" inputmode="numeric" placeholder="0–50" value="${possDraft.v_catch}" style="flex:1">
        </div>
      </div>
      <div class="ov-row"><label>Tackled at</label>
        <div style="display:flex;gap:6px">
          <button class="side-btn" data-returnside="own">Own</button>
          <button class="side-btn" data-returnside="opp">Opp</button>
          <input id="p-return-end" inputmode="numeric" placeholder="0–50" value="${possDraft.v_returnEnd}" style="flex:1">
        </div>
      </div>
      <div class="ov-row"><label>Kick spot (own)</label><input id="p-override" inputmode="numeric" placeholder="40" value="${possDraft.v_override}"></div>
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
      <div class="ov-row"><label>Passer #</label><input id="p-passer" inputmode="numeric" placeholder="${STARTING_QB?STARTING_QB.num:''}" value="${possDraft.v_passer}"></div>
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

    ${(r !== 'kickoff' && r !== 'punt') ? `
      <div class="ov-row"><label>New Spot</label>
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
      if (f === 'touchback' || f === 'fairCatch') possDraft[f] = v === 'true';
      else possDraft[f] = v;
      b.parentElement.querySelectorAll('button').forEach(x => {
        x.classList.toggle('active', x.dataset.pvalue === v);
      });
    });
  });

  // Reason change: save inputs, re-render
  ovPoss.querySelector('#poss-reason').addEventListener('change', e => {
    savePossInputs();
    possDraft.reason = e.target.value;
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
    }));
    possDraft[attr] = 'own';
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
  const grab = v => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };
  const grabVal = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };

  const offense = possDraft.offense;
  const oldOff = otherTeam(offense);  // the team that had the ball before this event
  const kickingTeam = otherTeam(offense);

  // New spot: for kickoff/punt with catch/return fields, compute from return end; else use p-spot
  let spot = null;
  const sideMap = { own: offense, opp: otherTeam(offense) };

  if (r === 'kickoff' || r === 'punt') {
    if (!possDraft.touchback) {
      const retSide = possDraft.returnside || 'own';
      const retYd = grab(possDraft.v_returnEnd);
      const catchSide = possDraft.catchside || 'own';
      const catchYd = grab(possDraft.v_catch);
      if (retYd != null) spot = F.pos(sideMap[retSide], retYd);
      else if (catchYd != null) spot = F.pos(sideMap[catchSide], catchYd);
      if (spot == null) { showToast('Enter catch or return end'); return; }
    }
  } else {
    const pside = possDraft.pside || possDraft.sideChoice || 'own';
    const yardVal = grab(possDraft.v_spot);
    if (yardVal != null) spot = F.pos(sideMap[pside], yardVal);
    if (spot == null) { showToast('Enter new spot'); return; }
  }

  const ev = { type: 'possession', reason: r, offense };
  if (spot != null) ev.spot = spot;

  // Kickoff/punt: compute distance + return yards
  if ((r === 'kickoff' || r === 'punt') && !possDraft.touchback) {
    const kickYardOwn = grab(possDraft.v_override) ?? (r === 'kickoff' ? 40 : null);
    const kickSpotAbs = kickYardOwn != null
      ? F.pos(kickingTeam, kickYardOwn)
      : (r === 'punt' ? replay(setup, events).st.pos : F.pos(kickingTeam, 40));

    const catchSide = possDraft.catchside || 'own';
    const catchYd = grab(possDraft.v_catch);
    if (catchYd != null) {
      const catchSpotAbs = F.pos(sideMap[catchSide], catchYd);
      ev.distance = Math.abs(catchSpotAbs - kickSpotAbs);
      if (spot != null && spot !== catchSpotAbs) {
        ev.returnYards = Math.abs(spot - catchSpotAbs);
      }
    }
  }

  // Individual refs
  if (r === 'kickoff' || r === 'punt' || r === 'blocked_punt' || r === 'blocked_fg') {
    const k = grabVal(possDraft.v_kicker); if (k) ev.kicker = kickingTeam === 'US' ? us(k) : opp(k);
  }
  if (r === 'kickoff' || r === 'punt') {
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
    const fr = grabVal(possDraft.v_force);  if (fr)  ev.forcedBy    = offense === 'US' ? us(fr) : opp(fr);
  }
  if (r === 'blocked_punt' || r === 'blocked_fg') {
    const rec = grabVal(possDraft.v_recov); if (rec) ev.recoveredBy = offense === 'US' ? us(rec) : opp(rec);
    const blk = grabVal(possDraft.v_block); if (blk) ev.blockedBy   = offense === 'US' ? opp(blk) : us(blk);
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
    ${t==='kick' ? `<div class="ov-row"><label>Kicker #</label><input id="t-kicker" inputmode="numeric" placeholder="${STARTING_K?STARTING_K.num:''}"></div>` : ''}
    ${t==='rush' ? `<div class="ov-row"><label>Carrier #</label><input id="t-carrier" inputmode="numeric"></div>` : ''}
    ${t==='pass' ? `<div class="ov-row"><label>Passer #</label><input id="t-passer" inputmode="numeric" placeholder="${STARTING_QB?STARTING_QB.num:''}"></div>` : ''}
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

// ---------- Boot ----------
renderPad();
render();

let refreshing = false;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return; refreshing = true; location.reload();
  });
}