// broadcast.js — sends the live score to loveridden.com while "Broadcast" is on.
// Separate from the scorer: it only reads the saved game (same as the Resume card) and never changes it.
// Works offline as before; when there's no signal it keeps retrying quietly.
import { replay } from './engine/engine.js';
import { loadGame } from './game-state.js';

const game = loadGame();
if (game && game.teams && game.gameId) {
  const KEY = 'safb:broadcast:' + game.gameId;
  const idFromLogo = l => (String(l || '').split('/').pop() || '').replace(/\.png$/i, '').toLowerCase();
  let on = localStorage.getItem(KEY) === '1', last = '', lastSent = 0, status = '', busy = false;

  const pill = document.createElement('div');
  pill.setAttribute('role', 'group');
  pill.setAttribute('aria-label', 'Live broadcast');
  pill.style.cssText = 'position:fixed;left:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:9999;display:flex;gap:6px;align-items:center;font:600 13px system-ui,sans-serif';
  document.body.appendChild(pill);

  function snapshot() {
    let events = [];
    try { events = JSON.parse(localStorage.getItem('safb:events:' + game.gameId) || '[]') || []; } catch {}
    const g = replay({
      teams: game.teams, roster: game.roster, oppRoster: game.oppRoster,
      openingKick: game.openingKick, startQuarter: game.startQuarter,
      initialPossession: game.initialPossession, initialSpot: game.initialSpot,
      initialDown: game.initialDown, initialDistance: game.initialDistance,
      initialScore: game.initialScore, initialClock: game.initialClock,
    }, events);
    let clock = '';
    try {
      const c = JSON.parse(localStorage.getItem('safb:clock:' + game.gameId) || 'null');
      if (c) { const sec = c.running ? Math.max(0, c.sec - (Date.now() - c.at) / 1000) : c.sec; clock = `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`; }
    } catch {}
    const q = g.st.quarter || 1;
    return {
      id: game.gameId,
      a: { id: idFromLogo(game.teams.US.logo), name: game.teams.US.short || game.teams.US.name, score: g.st.score.US },
      b: { id: idFromLogo(game.teams.OPP.logo), name: game.teams.OPP.short || game.teams.OPP.name, score: g.st.score.OPP },
      period: q > 4 ? 'OT' : 'Q' + q, clock,
    };
  }

  async function send(final) {
    if (busy) return;
    let snap;
    try { snap = snapshot(); } catch { return; }
    const body = JSON.stringify({ ...snap, status: final ? 'final' : 'live' });
    if (!final && body === last && Date.now() - lastSent < 60000) return;
    busy = true;
    try {
      const r = await fetch('/api/live', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { last = body; lastSent = Date.now(); status = final ? 'Sent as final' : 'Live on site'; }
      else if (r.status === 401 || r.status === 403) { status = j.error || 'Not allowed to broadcast'; on = false; localStorage.removeItem(KEY); }
      else status = 'Retrying…';
    } catch { status = 'No signal, retrying…'; }
    busy = false;
    draw();
  }

  const btn = (label, bg, fg, onclick) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.style.cssText = `min-height:40px;padding:0 14px;border:0;border-radius:999px;background:${bg};color:${fg};font:inherit;box-shadow:0 4px 14px rgba(0,0,0,.35);cursor:pointer`;
    b.onclick = onclick;
    return b;
  };
  function draw() {
    pill.replaceChildren();
    if (on) {
      pill.append(btn(`● ${status || 'Live on site'}`, '#e5322d', '#fff', () => { on = false; localStorage.removeItem(KEY); status = ''; draw(); }));
      pill.append(btn('Send final', '#222', '#fff', async () => { await send(true); on = false; localStorage.removeItem(KEY); draw(); }));
    } else {
      pill.append(btn(status && /allowed|sign in|broadcast/i.test(status) ? status : 'Broadcast', 'rgba(20,20,20,.85)', '#ddd', () => { on = true; localStorage.setItem(KEY, '1'); status = 'Connecting…'; draw(); send(false); }));
    }
  }
  draw();
  setInterval(() => { if (on && navigator.onLine !== false) send(false); }, 8000);
  addEventListener('storage', () => { if (on) send(false); });
}
