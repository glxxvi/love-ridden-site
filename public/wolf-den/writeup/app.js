// app.js — the Wolf Den writeup tool: a form on one side, the forum post rendering live on the other.
// Everything is kept in one plain object (the "writeup"). Typing updates it and redraws the preview;
// Copy HTML hands over the finished post. Drafts stay in this browser; Export/Import moves them around.
import { buildPost, esc, pollOf, pollMock } from './render.js';
import { loadSchools, searchSchools, norm } from '/tools/football/schools.js';

const $ = (s, el = document) => el.querySelector(s);
const RAW = 'https://raw.githubusercontent.com/glxxvi/love-ridden-site/refs/heads/master/static';
const STORE = 'wd-writeup-v1';

let css = '', schools = [], stadiums = [], addresses = {}, wordmarks = {}, w = null;
const WM = 'wd-wordmarks-v1';
const localMarks = () => { try { return JSON.parse(localStorage.getItem(WM) || '{}'); } catch (e) { return {}; } };
const rememberMark = (id, url) => { if (!id) return; try { const m = localMarks(); if (url) m[id] = url; else delete m[id]; localStorage.setItem(WM, JSON.stringify(m)); } catch (e) {} };
let store = { current: null, drafts: {} };
let lastField = null;

// ---------- small helpers ----------
const get = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function set(o, path, v) {
  const ks = path.split('.'); let a = o;
  ks.slice(0, -1).forEach((k, i) => { if (a[k] == null) a[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; a = a[k]; });
  a[ks.at(-1)] = v;
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const uid = () => Math.random().toString(36).slice(2, 9);
function toHex(c) {
  if (!c) return '#888888';
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  const m = String(c).match(/(\d+)\D+(\d+)\D+(\d+)/);
  return m ? '#' + [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('') : '#888888';
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1800); }
function save() { try { store.drafts[store.current] = w; localStorage.setItem(STORE, JSON.stringify(store)); } catch (e) {} }
function load() { try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); if (s && s.drafts) store = s; } catch (e) {} }

function blank(keepL) {
  return {
    v: 1, title: 'New writeup',
    L: keepL ? clone(keepL) : { city: '', mascot: '', logo: '', wordmark: '', c1: '#c8102e', c2: '#111111' },
    R: { city: '', mascot: '', logo: '', wordmark: '', c1: '#444444', c2: '#dddddd' },
    kicker: 'Wolf Den Preview', headline: '', poll: { show: true, title: '', question: 'Who do you have taking it?', opts: [{ team: 'L', text: '' }, { team: 'R', text: '' }] }, date: '', time: '19:00',
    venue: { name: '', city: '', lat: null, lng: null, address: '', tip: '' }, chips: [{ text: '', hot: true }],
    watch: { text: '', link: '', linkText: 'Watch' }, tickets: { prices: [['Adults', ''], ['Students', '']], tip: '', link: '', linkText: 'Buy online' },
    season: ['Record', 'PPG', 'OPPG', 'Rush YPG', 'Pass YPG', 'Last Week', 'Current Streak'].map((label) => ({ label, L: '', R: '' })),
    district: [{ label: 'District', L: '', R: '' }, { label: 'Dist. PPG', L: '', R: '', vs: 'PPG', better: 'high' }, { label: 'Dist. OPPG', L: '', R: '', vs: 'OPPG', better: 'low' },
      { label: 'Dist. Rush YPG', L: '', R: '', vs: 'Rush YPG', better: 'high' }, { label: 'Dist. Pass YPG', L: '', R: '', vs: 'Pass YPG', better: 'high' }],
    story: ['', '', '', ''], players: [], series: { auto: true, sub: 'First meeting', rows: [] },
    programs: { sub: '', L: { name: '', facts: [] }, R: { name: '', facts: [] }, rows: [] },
    road: { show: false, sub: 'Winner → AT&T', semis: [], final: { title: '', sub: '' }, paths: [], foot: '' },
    notes: '', sources: [], photos: [],
  };
}

// ---------- the form ----------
const field = (label, k, opts = {}) => {
  const v = get(w, k) ?? '';
  const type = opts.type || 'text';
  const thumb = opts.img ? `<img class="thumb" data-thumb="${k}" alt=""${v ? ` src="${esc(v)}"` : ' hidden'}>` : '';
  const inp = type === 'textarea'
    ? `<textarea data-k="${k}" placeholder="${esc(opts.ph || '')}">${esc(v)}</textarea>`
    : `<input type="${type}" data-k="${k}" value="${esc(v)}" placeholder="${esc(opts.ph || '')}"${opts.num ? ' inputmode="decimal"' : ''}>`;
  return label ? `<label class="f">${esc(label)}${thumb}${inp}</label>` : (thumb ? `<span class="imgf">${thumb}${inp}</span>` : inp);
};
const check = (label, k) => `<label class="f inline"><input type="checkbox" data-k="${k}"${get(w, k) ? ' checked' : ''}> ${esc(label)}</label>`;
const btn = (txt, act, extra = '') => `<button type="button" class="b sm" data-act="${act}"${extra}>${txt}</button>`;
const del = (act) => `<button type="button" class="b x del" data-act="${act}" title="Remove">✕</button>`;
const sec = (id, title, sub, body) => `<details data-sec="${id}"${open.has(id) ? ' open' : ''}><summary><span>${title}${sub ? `<small>${esc(sub)}</small>` : ''}</span></summary><div class="sec">${body}</div></details>`;
const open = new Set(['teams', 'game']);

function teamBox(s) {
  const t = w[s];
  return `<div class="team" style="--tc:${esc(t.c1 || '')}">
    <div class="who">${t.logo ? `<img src="${esc(t.logo)}" alt="">` : ''}<span>${s === 'L' ? 'Left' : 'Right'} team${t.city ? ` · ${esc(t.city)} ${esc(t.mascot)}` : ''}</span></div>
    <div class="pick"><input type="search" data-pick="${s}" placeholder="Search schools to fill this side" aria-label="Find a school"><div role="listbox" hidden></div></div>
    <div class="row2">${field('City / school', s + '.city')}${field('Mascot', s + '.mascot')}</div>
    ${field('Logo URL', s + '.logo', { type: 'url', img: 1 })}
    ${field('Word mark URL (optional)', s + '.wordmark', { type: 'url', img: 1 })}
    ${t.id ? `<div class="hint">${wordmarks[t.id] ? 'Word mark on file for this school.' : 'A word mark you paste here is remembered for this school on this device. To keep it for good, add it as static/logos/wordmarks/' + esc(t.id) + '.png in the site.'}</div>` : ''}
    <div class="row2">
      <label class="f">Primary color<span style="display:flex;gap:.4rem"><input type="color" data-k="${s}.c1" value="${toHex(t.c1)}"><input type="text" data-k="${s}.c1" value="${esc(t.c1 || '')}"></span></label>
      <label class="f">Secondary color<span style="display:flex;gap:.4rem"><input type="color" data-k="${s}.c2" value="${toHex(t.c2)}"><input type="text" data-k="${s}.c2" value="${esc(t.c2 || '')}"></span></label>
    </div>
  </div>`;
}

function cmpGrid(key, withVs) {
  const rows = w[key];
  const labels = w.season.map((r) => r.label);
  return `<div class="grid-cmp"><span class="h">${esc(w.L.city || 'Left')}</span><span class="h" style="text-align:center">Stat</span><span class="h" style="text-align:right">${esc(w.R.city || 'Right')}</span><span></span>
    ${rows.map((r, i) => `${field('', `${key}.${i}.L`, { num: 1 })}<input type="text" class="lab" data-k="${key}.${i}.label" value="${esc(r.label)}">${field('', `${key}.${i}.R`, { num: 1 })}${del(`rm:${key}:${i}`)}
      ${withVs ? `<span></span><span class="hint" style="display:flex;gap:.3rem;align-items:center;justify-content:center">vs <select data-k="${key}.${i}.vs"><option value="">—</option>${labels.map((l) => `<option${r.vs === l ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><select data-k="${key}.${i}.better"><option value="high"${r.better !== 'low' ? ' selected' : ''}>higher is better</option><option value="low"${r.better === 'low' ? ' selected' : ''}>lower is better</option></select></span><span></span><span></span>` : ''}`).join('')}
  </div>${btn('+ Row', `add:${key}`)}`;
}

function playerCard(p, i) {
  return `<div class="card">${del(`rm:players:${i}`)}
    <div class="row3"><label class="f">Team<select data-k="players.${i}.side"><option value="L"${p.side !== 'R' ? ' selected' : ''}>${esc(w.L.city || 'Left')}</option><option value="R"${p.side === 'R' ? ' selected' : ''}>${esc(w.R.city || 'Right')}</option></select></label>${field('Name', `players.${i}.name`)}${field('Number', `players.${i}.num`)}</div>
    <div class="row3">${field('Class', `players.${i}.cls`, { ph: 'SR' })}${field('Position', `players.${i}.pos`, { ph: 'QB' })}${field('Photo URL', `players.${i}.photo`, { type: 'url', img: 1 })}</div>
    <div class="row2">${[0, 1, 2, 3].map((j) => `<span style="display:flex;gap:.3rem">${field('', `players.${i}.stats.${j}.0`, { ph: 'value' })}${field('', `players.${i}.stats.${j}.1`, { ph: 'label' })}</span>`).join('')}</div>
    ${field('Spotlight line', `players.${i}.spot`)}
    <div>${i > 0 ? btn('↑ Move up', `up:players:${i}`) : ''}</div>
  </div>`;
}

function coachBox(s) {
  const c = w.programs[s] || (w.programs[s] = { name: '', facts: [] });
  return `<div class="card"><b>${esc(w[s].city || (s === 'L' ? 'Left' : 'Right'))} coach</b>
    <div class="row2">${field('Name', `programs.${s}.name`)}${field('Photo URL', `programs.${s}.photo`, { type: 'url', img: 1 })}</div>
    <div class="row2">${field('Season', `programs.${s}.years`, { ph: '6th season' })}${field('Tenure', `programs.${s}.since`, { ph: '2021–Now' })}</div>
    <div class="list">${(c.facts || []).map((f, i) => `<span style="display:flex;gap:.3rem;align-items:center">${field('', `programs.${s}.facts.${i}.0`, { ph: 'label' })}${field('', `programs.${s}.facts.${i}.1`, { ph: 'value' })}${del(`rm:programs.${s}.facts:${i}`)}</span>`).join('')}</div>
    ${btn('+ Fact', `add:programs.${s}.facts`)}
  </div>`;
}

function seriesForm() {
  const s = w.series;
  s.rows ||= [];
  return `${check('Fill in from the game data when both teams are picked', 'series.auto')}
    ${btn('↻ Refresh from data', 'series')}
    ${field('Tile subtitle', 'series.sub', { ph: 'First meeting' })}
    ${field('Panel heading', 'series.title')}
    <div class="list">${s.rows.map((r, i) => `<span style="display:grid;grid-template-columns:1fr 1.2fr 1fr auto;gap:.3rem">${field('', `series.rows.${i}.0`)}${field('', `series.rows.${i}.1`)}${field('', `series.rows.${i}.2`)}${del(`rm:series.rows:${i}`)}</span>`).join('')}</div>
    ${btn('+ Row', 'add:series.rows')}
    ${field('Note under the table', 'series.foot')}
    <div class="hint">${s.auto ? 'Filled in from the game data (every game since 1998, playoff games before that). Editing a row turns autofill off.' : 'Autofill is off, so your rows stay as typed.'} A * in front of a result makes it bold (the winner). Scores the two teams' own schedules disagree on get a red box.</div>`;
}

// ---------- series from the game data ----------
const gameCache = {};
const teamGames = (id) => (gameCache[id] ||= fetch(`/wolf-den/data/games/${id}.json`).then((r) => (r.ok ? r.json() : { g: [] })).then((d) => d.g).catch(() => []));
const cityOf = (id, fallback) => (schools.find((t) => t.id === id) || {}).city || fallback || id;
const yr = (d) => String(d).slice(0, 4);
const res = (pf, pa) => (pf > pa ? 'W' : pf < pa ? 'L' : 'T');
const flag = (g, txt) => (g[6] === 'd' ? `{{${txt}}}` : txt);
async function autoSeries(force) {
  const s = w.series;
  if (!w.L.id || !w.R.id || (!s.auto && !force)) return;
  const Lid = w.L.id, Rid = w.R.id, Lc = w.L.city, Rc = w.R.city;
  const [Lg, Rg] = await Promise.all([teamGames(Lid), teamGames(Rid)]);
  if (w.L.id !== Lid || w.R.id !== Rid) return;           // teams changed while loading
  const meet = Lg.filter((g) => g[1] === Rid && !(w.date && String(g[0]) >= w.date));
  const out = { auto: true };
  if (meet.length) {
    let W = 0, L = 0, T = 0;
    for (const g of meet) { const r = res(g[3], g[4]); r === 'W' ? W++ : r === 'L' ? L++ : T++; }
    const rec = `${W}-${L}${T ? '-' + T : ''}`;
    out.sub = W > L ? `${Lc} leads ${rec}` : L > W ? `${Rc} leads ${L}-${W}${T ? '-' + T : ''}` : `Tied ${rec}`;
    out.title = `${meet.length} meeting${meet.length > 1 ? 's' : ''} since ${yr(meet[0][0])}`;
    out.rows = meet.slice(-8).reverse().map((g) => {
      const won = g[3] > g[4], lost = g[3] < g[4];
      return [`${won ? '*' : ''}${flag(g, String(g[3]))}`, [yr(g[0]), g[5]].filter(Boolean).join(' · '), `${lost ? '*' : ''}${flag(g, String(g[4]))}`];
    });
    out.foot = `${meet.length > 8 ? 'Last 8 shown. ' : ''}Every game since 1998; before that, playoff games only.`;
  } else {
    const season = w.date ? w.date.slice(0, 4) : yr(Lg.at(-1)?.[0] || '');
    const inSeason = (gs) => gs.filter((g) => yr(g[0]) === season && g[1] && !(w.date && String(g[0]) >= w.date));
    const Ls = inSeason(Lg), Rs = inSeason(Rg);
    const Rby = new Map(Rs.map((g) => [g[1], g]));
    const common = Ls.filter((g) => Rby.has(g[1]) && g[1] !== Lid && g[1] !== Rid);
    out.sub = 'First meeting';
    out.rows = [];
    if (common.length) {
      out.title = `No meetings on record. Common opponents in ${season}:`;
      out.rows = common.map((g) => { const r = Rby.get(g[1]); return [flag(g, `${res(g[3], g[4])} ${g[3]}-${g[4]}`), cityOf(g[1]), flag(r, `${res(r[3], r[4])} ${r[3]}-${r[4]}`)]; });
      out.foot = `Each side's result against the shared opponent.`;
    } else {
      // one step apart: Left played X, X played Y, Right played Y
      const Ropp = new Set(Rs.map((g) => g[1]));
      const chains = [];
      for (const g of Ls) {
        if (g[1] === Rid) continue;
        const xg = await teamGames(g[1]);
        for (const h of xg) if (yr(h[0]) === season && h[1] && Ropp.has(h[1]) && h[1] !== Lid && !(w.date && String(h[0]) >= w.date)) chains.push([g, h, Rby.get(h[1])]);
      }
      if (w.L.id !== Lid || w.R.id !== Rid) return;
      out.title = chains.length ? `No meetings on record and no common opponents. One step apart in ${season}:` : `No meetings on record.`;
      out.rows = chains.slice(0, 6).map(([g, h, r]) => [`${flag(g, `${res(g[3], g[4])} ${g[3]}-${g[4]}`)} vs ${cityOf(g[1])}`, `${cityOf(g[1])} ${flag(h, `${res(h[3], h[4])} ${h[3]}-${h[4]}`)} vs ${cityOf(h[1])}`, `${flag(r, `${res(r[3], r[4])} ${r[3]}-${r[4]}`)} vs ${cityOf(r[1])}`]);
      out.foot = chains.length ? `${Lc} results on the left, ${Rc} on the right; the middle links the two.` : '';
    }
  }
  w.series = out;
  changed(true);
}

function pollForm() {
  if (typeof w.poll === 'string' || !w.poll) w.poll = pollOf(w);
  const p = w.poll;
  const teamSel = (i) => `<select data-k="poll.opts.${i}.team"><option value="L"${p.opts[i].team === 'L' ? ' selected' : ''}>${esc(w.L.city || 'Left team')} (logo + colors)</option><option value="R"${p.opts[i].team === 'R' ? ' selected' : ''}>${esc(w.R.city || 'Right team')} (logo + colors)</option><option value="none"${p.opts[i].team === 'none' ? ' selected' : ''}>Neither (gray, no logo)</option></select>`;
  return `${check('Style the forum poll for this game', 'poll.show')}
    ${field('Poll title on the forum (preview only)', 'poll.title', { ph: 'Poll' })}
    ${field('Question', 'poll.question', { ph: 'Who do you have taking it?' })}
    <div class="row2">${[0, 1].map((i) => `<div class="card"><b>Option ${i + 1}</b><label class="f">Goes with${teamSel(i)}</label>${field('Option text (as typed on the forum)', `poll.opts.${i}.text`, { ph: i ? (w.R.city || '') : (w.L.city || '') })}</div>`).join('')}</div>
    <div class="hint">Enter the options on the forum in this same order: option 1 first. The tool matches each option to its team's logo and colors by order. Quotes and line breaks in the question are made safe automatically.</div>`;
}

function drawForm() {
  const ed = $('#ed');
  ed.querySelectorAll('details').forEach((d) => (d.open ? open.add(d.dataset.sec) : open.delete(d.dataset.sec)));
  const r = w.road;
  ed.innerHTML = [
    sec('teams', 'Teams', 'pick both sides', `${field('Writeup name (only you see this)', 'title')}<div class="row2">${teamBox('L')}${teamBox('R')}</div>${btn('⇄ Swap sides', 'swap')}`),
    sec('game', 'Game', w.date || '', `
      <div class="row2">${field('Kicker (small line on top)', 'kicker')}${field('Headline', 'headline')}</div>
      <div class="row2">${field('Date', 'date', { type: 'date' })}${field('Kickoff', 'time', { type: 'time' })}</div>
      <div class="pick"><label class="f">Venue<input type="search" data-pick="venue" placeholder="Search stadiums by name or town" value=""></label><div role="listbox" hidden></div></div>
      <div class="row2">${field('Stadium', 'venue.name')}${field('Town', 'venue.city')}</div>
      ${field('Address (optional)', 'venue.address')}
      ${field('Directions tip (optional)', 'venue.tip')}
      <div class="hint">${w.venue.lat ? `Map pin: ${w.venue.lat}, ${w.venue.lng} (from the stadium list)` : 'Pick a stadium from the search to drop an exact map pin; otherwise the map searches the name and address.'}</div>
      <b style="font-size:.85rem">Tags under the date</b>
      <div class="list">${w.chips.map((c, i) => `<span style="display:flex;gap:.4rem;align-items:center">${field('', `chips.${i}.text`, { ph: 'State Semifinal' })}<label class="f inline"><input type="checkbox" data-k="chips.${i}.hot"${c.hot ? ' checked' : ''}> bold</label>${del(`rm:chips:${i}`)}</span>`).join('')}</div>
      ${btn('+ Tag', 'add:chips')}`),
    sec('poll', 'Poll', pollOf(w).show ? pollOf(w).question : 'off', pollForm()),
    sec('panels', 'Map, Watch & Tickets', '', `
      ${field('How to watch', 'watch.text', { type: 'textarea' })}
      <div class="row2">${field('Watch link', 'watch.link', { type: 'url' })}${field('Link text', 'watch.linkText')}</div>
      <b style="font-size:.85rem">Ticket prices</b>
      <div class="list">${w.tickets.prices.map((p, i) => `<span style="display:flex;gap:.4rem;align-items:center">${field('', `tickets.prices.${i}.0`, { ph: 'Adults' })}${field('', `tickets.prices.${i}.1`, { ph: '$10' })}${del(`rm:tickets.prices:${i}`)}</span>`).join('')}</div>
      ${btn('+ Price', 'add:tickets.prices')}
      ${field('Ticket note', 'tickets.tip')}
      <div class="row2">${field('Ticket link', 'tickets.link', { type: 'url' })}${field('Link text', 'tickets.linkText')}</div>
      <div class="hint">A button only shows when it has something in it.</div>`),
    sec('cmp', 'Comparison table', 'season & district', `
      <b style="font-size:.85rem">Season</b>${cmpGrid('season')}
      <b style="font-size:.85rem">District</b>${cmpGrid('district', true)}
      <div class="hint">Rows left blank on both sides stay hidden. District rows compare to a season row and color the difference green or red.</div>`),
    sec('story', 'Story', `${w.story.filter((p) => p.trim()).length} paragraphs`, `
      <div class="hint"><code>**bold**</code> for bold · <code>{{like this}}</code> or <code>219~</code> puts a red “not confirmed” box over it · or select text and press <b>Not confirmed</b>.</div>
      ${w.story.map((p, i) => `<div class="card">${del(`rm:story:${i}`)}${field(`Paragraph ${i + 1}`, `story.${i}`, { type: 'textarea' })}${i > 0 ? `<div>${btn('↑ Move up', `up:story:${i}`)}</div>` : ''}</div>`).join('')}
      ${btn('+ Paragraph', 'add:story')}`),
    sec('players', 'Key players', `${w.players.length} cards`, `<div class="list">${w.players.map(playerCard).join('')}</div>${btn('+ Player', 'add:players')}
      <div class="hint">Cards show in this order. Alternate sides for the swipe.</div>`),
    sec('series', 'Series', w.series.sub || '', seriesForm()),
    sec('programs', 'Programs & coaches', '', `${field('Tile subtitle', 'programs.sub', { ph: '1 title vs 4' })}<div class="row2">${coachBox('L')}${coachBox('R')}</div>
      <b style="font-size:.85rem">Program rows</b>
      <div class="list">${w.programs.rows.map((r, i) => `<span style="display:grid;grid-template-columns:1fr 1.2fr 1fr auto;gap:.3rem">${field('', `programs.rows.${i}.0`)}${field('', `programs.rows.${i}.1`, { ph: 'State titles' })}${field('', `programs.rows.${i}.2`)}${del(`rm:programs.rows:${i}`)}</span>`).join('')}</div>
      ${btn('+ Row', 'add:programs.rows')}`),
    sec('road', 'Road to State', r.show ? 'on' : 'off', `${check('Show the Road to State tile (playoffs)', 'road.show')}
      ${field('Tile subtitle', 'road.sub')}
      <b style="font-size:.85rem">Semifinal boxes</b>
      <div class="list">${r.semis.map((s, i) => `<div class="card">${del(`rm:road.semis:${i}`)}${field('Label', `road.semis.${i}.label`, { ph: 'Region III vs IV · Thu, Dec 10 · New Caney' })}${check('Highlight (this game)', `road.semis.${i}.now`)}
        ${[0, 1].map((j) => `<div class="row3">${field('', `road.semis.${i}.teams.${j}.name`, { ph: 'Team' })}${field('', `road.semis.${i}.teams.${j}.rec`, { ph: '12-2' })}<span style="display:flex;gap:.3rem"><input type="color" data-k="road.semis.${i}.teams.${j}.color" value="${toHex(get(w, `road.semis.${i}.teams.${j}.color`))}">${field('', `road.semis.${i}.teams.${j}.logo`, { ph: 'logo URL', img: 1 })}</span></div>`).join('')}</div>`).join('')}</div>
      ${btn('+ Semifinal', 'add:road.semis')}
      <div class="row2">${field('Final title', 'road.final.title', { ph: '2A Division I State Final' })}${field('Final details', 'road.final.sub', { type: 'textarea', ph: 'Dec. 16–19\nAT&T Stadium, Arlington' })}</div>
      <b style="font-size:.85rem">How they got here</b>
      <div class="list">${r.paths.map((p, i) => `<span style="display:grid;grid-template-columns:1fr .8fr 1fr .8fr 1fr auto;gap:.3rem">${field('', `road.paths.${i}.0`, { ph: 'Round' })}${field('', `road.paths.${i}.1`, { ph: 'W 33-7' })}${field('', `road.paths.${i}.2`, { ph: 'Opponent' })}${field('', `road.paths.${i}.3`, { ph: 'W 70-7' })}${field('', `road.paths.${i}.4`, { ph: 'Opponent' })}${del(`rm:road.paths:${i}`)}</span>`).join('')}</div>
      ${btn('+ Round', 'add:road.paths')}
      ${field('Note under the table', 'road.foot')}`),
    sec('notes', 'Notes & sources', `${w.sources.length} sources`, `${field('Note', 'notes', { type: 'textarea' })}
      <b style="font-size:.85rem">Reporting sources</b>
      <div class="list">${w.sources.map((s, i) => `<span style="display:flex;gap:.3rem;align-items:center">${field('', `sources.${i}.0`, { ph: 'Name' })}${field('', `sources.${i}.1`, { ph: 'website.com (for the icon)' })}${del(`rm:sources:${i}`)}</span>`).join('')}</div>
      ${btn('+ Source', 'add:sources')}
      <b style="font-size:.85rem">Photo credits</b>
      <div class="list">${w.photos.map((p, i) => `<span style="display:flex;gap:.3rem;align-items:center">${field('', `photos.${i}`)}${del(`rm:photos:${i}`)}</span>`).join('')}</div>
      ${btn('+ Photo credit', 'add:photos')}`),
  ].join('');
  markUnv();
}

const NEW = {
  chips: () => ({ text: '', hot: false }), 'tickets.prices': () => ['', ''], season: () => ({ label: '', L: '', R: '' }),
  district: () => ({ label: '', L: '', R: '', vs: '', better: 'high' }), story: () => '',
  players: () => ({ side: w.players.length % 2 ? 'R' : 'L', name: '', num: '', cls: '', pos: '', photo: '', stats: [['', ''], ['', ''], ['', ''], ['', '']], spot: '' }),
  'programs.L.facts': () => ['', ''], 'programs.R.facts': () => ['', ''], 'programs.rows': () => ['', '', ''],
  'road.semis': () => ({ label: '', now: false, teams: [{ name: '', rec: '', color: '#888888', logo: '' }, { name: '', rec: '', color: '#888888', logo: '' }] }),
  'road.paths': () => ['', '', '', '', ''], 'series.rows': () => ['', '', ''], sources: () => ['', ''], photos: () => '',
};

function act(a) {
  const [op, key, idx] = a.split(':');
  if (op === 'swap') { setTimeout(autoSeries, 0); [w.L, w.R] = [w.R, w.L]; for (const r of [...w.season, ...w.district]) [r.L, r.R] = [r.R, r.L]; w.players.forEach((p) => (p.side = p.side === 'R' ? 'L' : 'R')); [w.programs.L, w.programs.R] = [w.programs.R, w.programs.L]; w.programs.rows.forEach((r) => ([r[0], r[2]] = [r[2], r[0]])); w.road.paths.forEach((p) => { [p[1], p[3]] = [p[3], p[1]]; [p[2], p[4]] = [p[4], p[2]]; }); }
  const list = key && get(w, key);
  if (op === 'series') { autoSeries(true); return; }
  if (op === 'add') { if (!list) set(w, key, []); get(w, key).push(NEW[key] ? NEW[key]() : ''); }
  if (op === 'rm') list.splice(+idx, 1);
  if (op === 'up' && +idx > 0) list.splice(+idx - 1, 0, list.splice(+idx, 1)[0]);
  changed(true);
}

// ---------- pickers (schools for each side, stadiums for the venue) ----------
function pickTeam(s, t) {
  const logo = t.logo ? (t.logo.startsWith('http') ? t.logo : RAW + t.logo) : '';
  const prev = w[s];
  const pl = typeof w.poll === 'object' && w.poll ? w.poll : null;
  if (pl) (pl.opts || []).forEach((o) => { if (o.team === s && (!o.text || o.text === prev.city)) o.text = t.city; });
  const mark = localMarks()[t.id] || wordmarks[t.id] || (prev.id === t.id ? prev.wordmark : '');
  w[s] = { id: t.id, city: t.city, mascot: t.mascot, logo, wordmark: mark, c1: t.brand.primary || t.primary, c2: t.brand.secondary || t.secondary };
  changed(true);
  if (!mark) fetch(`/logos/wordmarks/${t.id}.png`, { method: 'HEAD' }).then((r) => { if (r.ok && w[s].id === t.id && !w[s].wordmark) { w[s].wordmark = `${RAW}/logos/wordmarks/${t.id}.png`; changed(true); } }).catch(() => {});
  autoSeries();
}
function pickVenue(v) {
  const same = w.venue && w.venue.name === v.n && w.venue.city === v.c;
  w.venue = { name: v.n, city: v.c, lat: v.y, lng: v.x, address: addresses[v.k] || '', tip: same ? w.venue.tip || '' : '' };
  changed(true);
}
function showPicks(inp) {
  const box = inp.closest('.pick').querySelector('[role=listbox]');
  const q = inp.value.trim();
  if (!q) { box.hidden = true; return; }
  let items;
  if (inp.dataset.pick === 'venue') {
    const nq = norm(q), words = nq.split(' ');
    items = stadiums.filter((s) => { const h = norm(s.n + ' ' + s.c); return words.every((x) => h.includes(x)); }).slice(0, 10)
      .map((s, i) => `<div role="option" data-i="${stadiums.indexOf(s)}">${esc(s.n)}<small>${esc(s.c)}</small></div>`);
  } else {
    items = searchSchools(schools, q, 10).map((t) => `<div role="option" data-id="${t.id}">${t.logo ? `<img src="${esc(t.logo)}" alt="">` : '<span class="ini"></span>'}${esc(t.name)}<small>${esc([t.classification, t.district && 'D' + t.district].filter(Boolean).join(' · '))}</small></div>`);
  }
  box.innerHTML = items.join('') || '<div class="hint" style="padding:.5rem">No matches</div>';
  box.hidden = false;
}

// ---------- preview ----------
const FORUM = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { margin: 0; padding: 18px 14px 40px; font: 15px/1.5 "Helvetica Neue", Helvetica, Arial, sans-serif; background: #fff; color: rgb(53,60,65); }
  body.dark { --theme-text_color: 226,229,233; --theme-area_background_light: 44,47,52; --theme-area_background_reset: 30,32,36; background: #1d1f22; color: rgb(226,229,233); }
  a { color: inherit; }
</style></head><body><div id="post"></div></body></html>`;
let pvReady = null;
function frameDoc() {
  const f = $('#pv');
  if (!pvReady) pvReady = new Promise((ok) => { f.addEventListener('load', () => ok(f.contentDocument), { once: true }); f.srcdoc = FORUM; });
  return pvReady;
}
let pvTimer = 0;
function drawPreview() {
  clearTimeout(pvTimer);
  pvTimer = setTimeout(async () => {
    const doc = await frameDoc();
    const { html } = buildPost(w, css);
    doc.getElementById('post').innerHTML = html + pollMock(w);
    doc.body.classList.toggle('dark', $('#pvFrame').classList.contains('dark'));
  }, 120);
}

function markUnv() {
  document.querySelectorAll('#ed [data-k]').forEach((el) => el.classList.toggle('unv-has', /\{\{.+?\}\}|\d~/.test(el.value || '')));
}

function drawDrafts() {
  const sel = $('#drafts');
  sel.innerHTML = Object.entries(store.drafts).sort((a, b) => (b[1].saved || 0) - (a[1].saved || 0))
    .map(([id, d]) => `<option value="${id}"${id === store.current ? ' selected' : ''}>${esc(d.title || 'Untitled')}</option>`).join('');
}

function changed(redraw) {
  w.saved = Date.now();
  save();
  if (redraw) { drawForm(); drawDrafts(); }
  drawPreview();
}

function use(d, id) {
  store.current = id || uid();
  w = d;
  store.drafts[store.current] = w;
  changed(true);
}

// ---------- wiring ----------
function wire() {
  const ed = $('#ed');
  ed.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.pick) { showPicks(el); return; }
    const k = el.dataset.k; if (!k) return;
    set(w, k, el.type === 'checkbox' ? el.checked : el.value);
    if (/^series\.(rows|title|foot|sub)/.test(k)) w.series.auto = false;
    if (k === 'series.auto' && el.checked) autoSeries(true);
    if (el.type === 'color') ed.querySelectorAll(`input[type=text][data-k="${k}"]`).forEach((x) => (x.value = el.value));
    else if (/\.c[12]$/.test(k)) ed.querySelectorAll(`input[type=color][data-k="${k}"]`).forEach((x) => (x.value = toHex(el.value)));
    el.classList.toggle('unv-has', /\{\{.+?\}\}|\d~/.test(el.value || ''));
    const th = ed.querySelector(`img[data-thumb="${k}"]`);
    if (th) { th.hidden = !el.value; if (el.value) th.src = el.value; }
    const wm = k.match(/^(L|R)\.wordmark$/); if (wm) rememberMark(w[wm[1]].id, el.value);
    const structural = el.type === 'checkbox' || el.tagName === 'SELECT' || k === 'title' || /^(L|R)\.city$/.test(k);
    if (structural && k !== 'title') changed(false); else changed(false);
    if (k === 'title') drawDrafts();
  });
  ed.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT' || /^(L|R)\.(city|logo)$/.test(e.target.dataset.k || '')) drawForm(); });
  ed.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (b) { act(b.dataset.act); return; }
    const o = e.target.closest('[role=option]');
    if (o) {
      const inp = o.closest('.pick').querySelector('input[data-pick]');
      if (inp.dataset.pick === 'venue') pickVenue(stadiums[+o.dataset.i]);
      else pickTeam(inp.dataset.pick, schools.find((t) => t.id === o.dataset.id));
    }
  });
  ed.addEventListener('focusin', (e) => { if (e.target.matches('input[type=text], input:not([type]), textarea')) lastField = e.target; });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.pick')) document.querySelectorAll('.pick [role=listbox]').forEach((b) => (b.hidden = true)); });

  $('#markUnv').addEventListener('pointerdown', (e) => e.preventDefault());   // keep the text selection
  $('#markUnv').addEventListener('click', () => {
    const el = lastField;
    if (!el || !el.dataset.k) { toast('Click into a field first'); return; }
    let a = el.selectionStart, b = el.selectionEnd;
    if (a === b) { a = 0; b = el.value.length; }
    const sel = el.value.slice(a, b);
    if (!sel.trim()) { toast('Select the text to flag'); return; }
    el.value = sel.startsWith('{{') && sel.endsWith('}}') ? el.value.slice(0, a) + sel.slice(2, -2) + el.value.slice(b) : el.value.slice(0, a) + '{{' + sel + '}}' + el.value.slice(b);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
  });

  $('#copy').addEventListener('click', async () => {
    const { html, unconfirmed } = buildPost(w, css);
    try { await navigator.clipboard.writeText(html); }
    catch (e) { const t = document.createElement('textarea'); t.value = html; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
    toast(unconfirmed ? 'Copied. Heads up: it still has unconfirmed boxes' : 'Copied the post HTML');
  });
  $('#drafts').addEventListener('change', (e) => { store.current = e.target.value; w = store.drafts[store.current]; changed(true); });
  $('#newWeek').addEventListener('click', () => {
    const d = clone(w);
    d.title = (w.title || 'Writeup') + ' → next week';
    d.date = ''; d.R = { city: '', mascot: '', logo: '', wordmark: '', c1: '#444444', c2: '#dddddd' };
    for (const r of [...d.season, ...d.district]) r.R = '';
    d.players = d.players.filter((p) => p.side !== 'R');
    d.programs.R = { name: '', facts: [] }; d.programs.rows.forEach((r) => (r[2] = ''));
    d.road.paths.forEach((p) => { p[3] = ''; p[4] = ''; });
    d.series = { auto: true, sub: 'First meeting', rows: [] };
    use(d); toast('New week: your side kept, opponent cleared');
  });
  $('#blank').addEventListener('click', () => { use(blank(w.L)); toast('Started a blank writeup'); });
  $('#export').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(w, null, 2)], { type: 'application/json' }));
    a.download = (w.title || 'writeup').replace(/[^\w-]+/g, '-').toLowerCase() + '.json';
    a.click(); URL.revokeObjectURL(a.href);
  });
  $('#importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const d = JSON.parse(await f.text()); use({ ...blank(), ...d }); toast('Imported ' + (d.title || f.name)); }
    catch (err) { toast('That file isn’t a writeup'); }
    e.target.value = '';
  });

  const setView = (v) => { $('#cols').dataset.view = v; $('#tabEdit').setAttribute('aria-pressed', v === 'edit'); $('#tabPrev').setAttribute('aria-pressed', v === 'preview'); $('#fab').hidden = v !== 'edit'; window.scrollTo({ top: 0 }); };
  $('#tabEdit').addEventListener('click', () => setView('edit'));
  $('#tabPrev').addEventListener('click', () => setView('preview'));
  $('#fab').addEventListener('click', () => setView('preview'));
  $('#pvWidth').addEventListener('click', (e) => { const on = $('#pvFrame').classList.toggle('phone'); e.target.textContent = on ? 'Full width' : 'Phone width'; });
  $('#pvTheme').addEventListener('click', (e) => { const on = $('#pvFrame').classList.toggle('dark'); e.target.textContent = on ? 'Light forum' : 'Dark forum'; drawPreview(); });
}

// ---------- start ----------
(async function start() {
  load();
  const [c, sample] = await Promise.all([
    fetch('/wolf-den/writeup/post.css').then((r) => r.text()),
    fetch('/wolf-den/writeup/sample.json').then((r) => r.json()),
  ]);
  css = c;
  loadSchools().then((s) => (schools = s)).catch(() => {});
  fetch('/wolf-den/writeup/stadium-addresses.json').then((r) => r.json()).then((d) => (addresses = d)).catch(() => {});
  fetch('/wolf-den/writeup/wordmarks.json').then((r) => r.json()).then((d) => (wordmarks = d)).catch(() => {});
  fetch('/wolf-den/map/stadiums.json').then((r) => r.json()).then((d) => (stadiums = d.v || [])).catch(() => {});
  wire();
  if (store.current && store.drafts[store.current]) { w = store.drafts[store.current]; changed(true); }
  else use(sample, 'sample');
  if (w.series && w.series.auto && !(w.series.rows || []).length) loadSchools().then((s) => { schools = s; autoSeries(); });
})();
