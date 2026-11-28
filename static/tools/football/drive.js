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

// ---------- Current-offense helpers ----------
function currentOff() {
  return replay(setup, events).st.offense || 'US';
}
function offRef(num) {
  return currentOff() === 'US' ? us(num) : opp(num);
}
function defRef(num) {
  return currentOff() === 'US' ? opp(num) : us(num);
}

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
  if (g.st.awaitingPossession && pendingOverlay !== 'possession') { openPossessionOverlay(g.st.awaitingPossession.reason); return; }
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
        } else {
          render(); showToast('Run logged');
        }
      },
    };

    case 'pass': return {
      steps: [
        { key: 'passer',   prompt: 'Passer #', type: 'number', defaultRef: STARTING_QB },
        { key: 'receiver', prompt: 'Receiver #', type: 'number' },
        { key: 'completion', prompt: 'Result', type: 'choice',
          options: [
            { label: 'Complete', value: 'complete' },
            { label: 'Incomplete', value: 'incomplete' },
            { label: 'Intercepted', value: 'int' },
          ] },
        { key: 'spot',        prompt: 'Ball ended on',     type: 'yard',   posTeam: 'off', when: d => d.completion === 'complete' },
        { key: 'interceptor', prompt: 'Intercepted by #',  type: 'number', when: d => d.completion === 'int' },
        { key: 'returnSpot',  prompt: 'Returned to',       type: 'yard',   posTeam: 'def', when: d => d.completion === 'int' },
      ],
      allowFumble: d => d.completion === 'complete',
      onSubmit(data, extra) {
        if (data.completion === 'int') {
          pushEvent({
            type: 'possession', reason: 'interception',
            offense: otherTeam(currentOff()),
            spot: data.returnSpot,
            passer: data.passer ? offRef(data.passer) : null,
            receiver: data.receiver ? offRef(data.receiver) : null,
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
        } else {
          render(); showToast('Sack logged');
        }
      },
    };

    case 'kneel': return {
      steps: [{ key: 'spot', prompt: 'Kneel end spot', type: 'yard', posTeam: 'off' }],
      onSubmit(data) {
        pushEvent({ type: 'play', kind: 'kneel', spot: data.spot });
        persist(); render(); showToast('Kneel logged');
      },
    };

    case 'spike': return {
      steps: [{ key: 'spot', prompt: 'Spike end spot', type: 'yard', posTeam: 'off' }],
      onSubmit(data) {
        pushEvent({ type: 'play', kind: 'spike', spot: data.spot });
        persist(); render(); showToast('Spike logged');
      },
    };
  }
  return null;
}

// ---------- Chip handlers ----------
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
    const def = step.defaultRef && step.defaultRef.num ? ` (${step.defaultRef.num})` : '';
    padHeader.textContent = step.prompt + def;
  } else if (step.type === 'yard') {
    mode = 'yard';
    padHeader.textContent = step.prompt;
    const g = replay(setup, events);
    currentPosTeam = step.posTeam === 'def' ? otherTeam(g.st.offense) : g.st.offense;
    sideChoice = 'own';
    yardInput.value = '';
  } else if (step.type === 'choice') {
    mode = 'choice';
    padHeader.textContent = step.prompt;
  }
  renderPad();
}

function renderPad() {
  padNumber.style.display = mode === 'number' ? 'grid' : 'none';
  padYard.style.display = mode === 'yard' ? 'flex' : 'none';
  $('pad-choice').style.display = mode === 'choice' ? 'flex' : 'none';

  if (mode === 'number') {
    padDisplay.textContent = numBuffer || '—';
    padDisplay.classList.toggle('empty', !numBuffer);
  } else if (mode === 'yard') {
    padDisplay.textContent = sideChoice === 'own' ? 'Own' : 'Opp';
    padDisplay.classList.remove('empty');
    sideToggle.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.side === sideChoice));
    const fumbleBtn = $('yard-fumble');
    if (fumbleBtn) {
      const allowed = typeof flow.allowFumble === 'function' ? flow.allowFumble(flow.data) : !!flow.allowFumble;
      fumbleBtn.style.display = allowed ? 'block' : 'none';
    }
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
  } else {
    padDisplay.textContent = '—';
    padDisplay.classList.add('empty');
  }
}

// ---------- Number pad ----------
padNumber.addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const key = btn.dataset.key;
  const step = flow.steps[flow.idx];
  if (key === 'back') numBuffer = numBuffer.slice(0, -1);
  else if (key === 'skip') {
    if (step.defaultRef) { flow.data[step.key] = step.defaultRef.num; flow.idx++; stepEnter(); }
    else if (step.optional) { flow.data[step.key] = null; flow.idx++; stepEnter(); }
    return;
  } else if (key === 'ok') {
    if (!numBuffer) return;
    flow.data[step.key] = Number(numBuffer);
    flow.idx++;
    stepEnter();
    return;
  } else if (/^\d$/.test(key)) {
    if (numBuffer.length < 2) numBuffer += key;
  }
  renderPad();
});

// ---------- Yard entry ----------
sideToggle.addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  sideChoice = btn.dataset.side;
  renderPad();
});
yardInput.addEventListener('keydown', e => { if (e.key === 'Enter') submitYard(null); });
$('yard-submit').addEventListener('click', () => submitYard(null));
$('yard-fumble').addEventListener('click', () => submitYard('fumble'));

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
  { id: 'td_rush',            label: 'TD — Rush' },
  { id: 'td_pass',            label: 'TD — Pass' },
  { id: 'td_int_return',      label: 'Pick Six' },
  { id: 'td_fumble_return',   label: 'Fumble Return TD' },
  { id: 'td_kick_return',     label: 'Kick Return TD' },
  { id: 'td_punt_return',     label: 'Punt Return TD' },
  { id: 'fg',                 label: 'Field Goal' },
  { id: 'safety',             label: 'Safety' },
];

let scoreDraft = { team: 'US', type: 'td_rush', made: true };

function openScoreOverlay() {
  pendingOverlay = 'score';
  ovScore.classList.remove('hidden');
  renderScoreOverlay();
}
function closeScoreOverlay() { pendingOverlay = null; ovScore.classList.add('hidden'); }

function renderScoreOverlay() {
  const t = scoreDraft.type;
  const needs = {
    passer: t === 'td_pass',
    receiver: t === 'td_pass',
    carrier: t === 'td_rush',
    returner: ['td_int_return','td_fumble_return','td_kick_return','td_punt_return'].includes(t),
    kicker: t === 'fg',
    distance: t === 'fg',
    yards: ['td_rush','td_pass','td_int_return','td_fumble_return','td_kick_return','td_punt_return'].includes(t),
  };
  ovScore.querySelector('#ov-score-body').innerHTML = `
    <div class="ov-row"><label>Team</label>
      <div class="seg">
        <button data-sfield="team" data-svalue="US"  class="${scoreDraft.team==='US'?'active':''}">${escapeHtml(game.teams.US.short||'US')}</button>
        <button data-sfield="team" data-svalue="OPP" class="${scoreDraft.team==='OPP'?'active':''}">${escapeHtml(game.teams.OPP.short||'OPP')}</button>
      </div>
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
    ${needs.kicker   ? `<div class="ov-row"><label>Kicker #</label><input id="s-kicker" inputmode="numeric" placeholder="${STARTING_K?STARTING_K.num:''}"></div>` : ''}
    ${needs.yards    ? `<div class="ov-row"><label>Yards</label><input id="s-yards" inputmode="numeric"></div>` : ''}
    ${needs.distance ? `<div class="ov-row"><label>Distance</label><input id="s-distance" inputmode="numeric"></div>` : ''}
    ${t === 'fg'     ? `<div class="ov-row"><label>Result</label><div class="seg">
      <button data-sfield="made" data-svalue="true"  class="${scoreDraft.made?'active':''}">Made</button>
      <button data-sfield="made" data-svalue="false" class="${!scoreDraft.made?'active':''}">Missed</button>
    </div></div>` : ''}
  `;
  ovScore.querySelectorAll('[data-sfield]').forEach(b => {
    b.addEventListener('click', () => {
      const f = b.dataset.sfield, v = b.dataset.svalue;
      if (f === 'made') scoreDraft.made = v === 'true';
      else scoreDraft[f] = v;
      renderScoreOverlay();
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
  } else if (t === 'fg') {
    const k = grab('s-kicker'); if (k) ev.kicker = isUS ? us(k) : opp(k);
    ev.distance = grab('s-distance') || 0;
    if (!scoreDraft.made) ev.missed = true;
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

let possDraft = { reason: 'kickoff', offense: 'US', touchback: false, fairCatch: false, prefillFumbledBy: null };

function openPossessionOverlay(reason, preset = {}) {
  pendingOverlay = 'possession';
  possDraft.reason = reason || 'kickoff';
  possDraft.offense = preset.offense || 'US';
  possDraft.touchback = false;
  possDraft.fairCatch = false;
  possDraft.prefillFumbledBy = preset.fumbledBy || null;
  ovPoss.classList.remove('hidden');
  renderPossOverlay();
}
function closePossOverlay() { pendingOverlay = null; ovPoss.classList.add('hidden'); }

function renderPossOverlay() {
  const r = possDraft.reason;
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
    ${r==='kickoff'||r==='punt'||r==='blocked_punt' ? `<div class="ov-row"><label>Kicker #</label><input id="p-kicker" inputmode="numeric"></div>` : ''}
    ${r==='kickoff'||r==='punt' ? `<div class="ov-row"><label>Returner #</label><input id="p-returner" inputmode="numeric"></div>` : ''}
    ${r==='interception' ? `<div class="ov-row"><label>Passer #</label><input id="p-passer" inputmode="numeric" placeholder="${STARTING_QB?STARTING_QB.num:''}"></div>` : ''}
    ${r==='interception' ? `<div class="ov-row"><label>Intended Receiver #</label><input id="p-intended" inputmode="numeric"></div>` : ''}
    ${r==='interception' ? `<div class="ov-row"><label>Interceptor #</label><input id="p-interceptor" inputmode="numeric"></div>` : ''}
    ${r==='fumble'||r==='blocked_punt'||r==='blocked_fg' ? `<div class="ov-row"><label>Recovered by #</label><input id="p-recov" inputmode="numeric"></div>` : ''}
    ${r==='fumble' ? `<div class="ov-row"><label>Fumbled by #</label><input id="p-fum" inputmode="numeric" value="${possDraft.prefillFumbledBy ?? ''}"></div>` : ''}
    ${r==='fumble' ? `<div class="ov-row"><label>Forced by #</label><input id="p-force" inputmode="numeric"></div>` : ''}
    ${r==='blocked_punt'||r==='blocked_fg' ? `<div class="ov-row"><label>Blocked by #</label><input id="p-block" inputmode="numeric"></div>` : ''}
    ${r==='punt'||r==='kickoff' ? `<div class="ov-row"><label>Distance</label><input id="p-dist" inputmode="numeric"></div>` : ''}
    ${r==='kickoff'||r==='punt' ? `<div class="ov-row"><label>Touchback</label><div class="seg">
      <button data-pfield="touchback" data-pvalue="false" class="${!possDraft.touchback?'active':''}">No</button>
      <button data-pfield="touchback" data-pvalue="true"  class="${possDraft.touchback?'active':''}">Yes</button>
    </div></div>` : ''}
    ${r==='kickoff'||r==='punt' ? `<div class="ov-row"><label>Fair Catch</label><div class="seg">
      <button data-pfield="fairCatch" data-pvalue="false" class="${!possDraft.fairCatch?'active':''}">No</button>
      <button data-pfield="fairCatch" data-pvalue="true"  class="${possDraft.fairCatch?'active':''}">Yes</button>
    </div></div>` : ''}
    <div class="ov-row"><label>New Spot</label>
      <div style="display:flex;gap:6px">
        <button class="side-btn active" data-pside="own">Own</button>
        <button class="side-btn" data-pside="opp">Opp</button>
        <input id="p-spot" inputmode="numeric" placeholder="0–50" style="flex:1">
      </div>
    </div>
  `;
  ovPoss.querySelectorAll('[data-pfield]').forEach(b => {
    b.addEventListener('click', () => {
      const f = b.dataset.pfield, v = b.dataset.pvalue;
      if (f === 'touchback' || f === 'fairCatch') possDraft[f] = v === 'true';
      else possDraft[f] = v;
      renderPossOverlay();
    });
  });
  ovPoss.querySelector('#poss-reason').addEventListener('change', e => {
    possDraft.reason = e.target.value; renderPossOverlay();
  });
  let pside = 'own';
  const sb = ovPoss.querySelectorAll('[data-pside]');
  sb.forEach(b => b.addEventListener('click', () => {
    pside = b.dataset.pside;
    sb.forEach(x => x.classList.toggle('active', x.dataset.pside === pside));
  }));
  ovPoss._getSide = () => pside;
}

function submitPossession() {
  const r = possDraft.reason;
  const grab = id => { const el = ovPoss.querySelector('#'+id); const v = el ? Number(el.value) : NaN; return Number.isFinite(v) && v >= 0 ? v : null; };
  const side = (ovPoss._getSide && ovPoss._getSide()) || 'own';
  const yardVal = grab('p-spot');
  if (yardVal == null) { showToast('Enter spot yard'); return; }
  const posTeam = side === 'own' ? possDraft.offense : otherTeam(possDraft.offense);
  const spot = F.pos(posTeam, yardVal);

  const ev = { type: 'possession', reason: r, offense: possDraft.offense, spot };
  const oldOff = otherTeam(possDraft.offense); // team that HAD the ball before this event

  if (r === 'kickoff' || r === 'punt') {
    const k = grab('p-kicker');    if (k)   ev.kicker   = possDraft.offense === 'US' ? opp(k) : us(k);
    const ret = grab('p-returner'); if (ret) ev.returner = possDraft.offense === 'US' ? us(ret) : opp(ret);
    const d = grab('p-dist');       if (d)   ev.distance = d;
    ev.touchback = possDraft.touchback;
    ev.fairCatch = possDraft.fairCatch;
  } else if (r === 'interception') {
    const p = grab('p-passer');     if (p)  ev.passer     = oldOff === 'US' ? us(p) : opp(p);
    const ir = grab('p-intended');  if (ir) ev.receiver   = oldOff === 'US' ? us(ir) : opp(ir);
    const i = grab('p-interceptor'); if (i) ev.interceptor = possDraft.offense === 'US' ? us(i) : opp(i);
  } else if (r === 'fumble') {
    const rec = grab('p-recov'); if (rec) ev.recoveredBy = possDraft.offense === 'US' ? us(rec) : opp(rec);
    const fum = grab('p-fum');   if (fum) ev.fumbledBy   = oldOff === 'US' ? us(fum) : opp(fum);
    const fr = grab('p-force');  if (fr)  ev.forcedBy    = possDraft.offense === 'US' ? us(fr) : opp(fr);
  } else if (r === 'blocked_punt' || r === 'blocked_fg') {
    const rec = grab('p-recov'); if (rec) ev.recoveredBy = possDraft.offense === 'US' ? us(rec) : opp(rec);
    const blk = grab('p-block'); if (blk) ev.blockedBy   = possDraft.offense === 'US' ? opp(blk) : us(blk);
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
      renderTryOverlay();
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