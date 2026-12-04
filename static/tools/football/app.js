import { store, selfTest, requestPersistence } from './storage.js';
import { parseRoster, previewLines } from './roster.js';
import { saveGame, newGameId, loadSnapshot, loadGame, clearGame } from './game-state.js';
import { loadSchools, searchSchools, findSchool } from './schools.js';
import { replay } from './engine/engine.js';

// ---------- The game already on this phone ----------
// A Home Screen app reopens on this setup page (e.g. after iOS closes it in the background), so the game in
// progress gets a Resume card here, and starting a new game first files the current one under
// Options → Saved games instead of replacing it outright.
function currentGameInfo() {
  const cur = loadGame();
  if (!cur || !cur.teams || !cur.gameId) return null;
  let events = [];
  try { events = JSON.parse(localStorage.getItem('safb:events:' + cur.gameId) || '[]') || []; } catch {}
  let g = null;
  try {
    g = replay({
      teams: cur.teams, roster: cur.roster, oppRoster: cur.oppRoster,
      openingKick: cur.openingKick, startQuarter: cur.startQuarter,
      initialPossession: cur.initialPossession, initialSpot: cur.initialSpot,
      initialDown: cur.initialDown, initialDistance: cur.initialDistance,
      initialScore: cur.initialScore, initialClock: cur.initialClock,
    }, events);
  } catch {}
  return { cur, events, g };
}
function archiveCurrentGame() {
  const info = currentGameInfo();
  if (!info || !info.events.length) return;
  const { cur, events, g } = info;
  const us = cur.teams.US.short || cur.teams.US.name || 'US', opp = cur.teams.OPP.short || cur.teams.OPP.name || 'OPP';
  const snap = {
    format: 'safb-game', version: 1, id: 's-' + Date.now(),
    name: `Autosave (replaced) · ${us} vs ${opp}`, savedAt: new Date().toISOString(),
    summary: { us, opp, scoreUS: g ? g.st.score.US : 0, scoreOPP: g ? g.st.score.OPP : 0, quarter: g ? g.st.quarter : 1, plays: g ? g.entries.length : events.length },
    game: cur, events,
  };
  try {
    const saves = JSON.parse(localStorage.getItem('safb:saves') || '[]');
    const keep = (Array.isArray(saves) ? saves : []).filter(x => x.name !== snap.name);
    keep.push(snap);
    localStorage.setItem('safb:saves', JSON.stringify(keep));
  } catch {}
}

const app = document.getElementById('app');

window.__handleLogoError = function(img) {
  const span = document.createElement('span');
  span.className = 'faceoff-initials';
  span.style.background = img.dataset.bg || 'var(--bg-3)';
  span.style.color = img.dataset.fg || 'var(--fg-muted)';
  span.textContent = img.dataset.abbr || '?';
  img.replaceWith(span);
};

// Used only if schools.json can't load (first visit offline). The full list comes from schools.json.
const FALLBACK_THEMES = [
  {
    id: 'san-augustine',
    name: 'San Augustine Wolves',
    city: 'San Augustine',
    stadium: 'Wolf Stadium',
    shortName: 'SA',
    primary: 'rgb(243, 8, 8)',
    primaryRgb: '243, 8, 8',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: './logos/san-augustine-wolves.png',
    dark: { bg: '#0a0a0b', bg2: '#171718', bg3: '#232325', border: '#2f2f32' },
    light: { bg: '#f7f6f5', bg2: '#ffffff', bg3: '#f1efee', border: '#e2dedb' },
    matches: ['san augustine', 'san augustine wolves', 'sa', 'sa wolves', 'wolves', 'sa wolfpack', 'san augustine wolf pack'],
  },
  {
    id: 'joaquin',
    name: 'Joaquin Rams',
    city: 'Joaquin',
    stadium: 'Ram Stadium',
    shortName: 'RAMS',
    primary: 'rgb(0, 79, 158)',
    primaryRgb: '0, 79, 158',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: './logos/joaquin-rams.png',
    dark: { bg: '#08090d', bg2: '#10141b', bg3: '#191f29', border: '#232b38' },
    light: { bg: '#f5f7fa', bg2: '#ffffff', bg3: '#eef1f6', border: '#d4dae3' },
    matches: ['joaquin', 'joe quinn', 'joaquin rams', 'rams'],
  },
  // ---- District opponents (logos in ./logos, colors taken from the logos) ----
  {
    id: 'garrison',
    name: 'Garrison Bulldogs',
    city: 'Garrison',
    stadium: null,
    shortName: 'GAR',
    primary: 'rgb(122, 12, 16)',
    primaryRgb: '122, 12, 16',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: './logos/garrison-bulldogs.png',
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['garrison', 'garrison bulldogs', 'bulldogs'],
  },
  {
    id: 'hemphill',
    name: 'Hemphill Hornets',
    city: 'Hemphill',
    stadium: null,
    shortName: 'HEM',
    primary: 'rgb(11, 107, 58)',
    primaryRgb: '11, 107, 58',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: './logos/hemphill-hornets.png',
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['hemphill', 'hemphill hornets', 'hornets'],
  },
  {
    id: 'shelbyville',
    name: 'Shelbyville Dragons',
    city: 'Shelbyville',
    stadium: null,
    shortName: 'SHEL',
    primary: 'rgb(224, 16, 24)',
    primaryRgb: '224, 16, 24',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: './logos/shelbyville-dragons.png',
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['shelbyville', 'shelbyville dragons', 'dragons'],
  },
  {
    id: 'timpson',
    name: 'Timpson Bears',
    city: 'Timpson',
    stadium: null,
    shortName: 'TIM',
    primary: 'rgb(242, 176, 30)',
    primaryRgb: '242, 176, 30',
    primaryFg: '#111111',
    secondary: '#000000',
    logo: './logos/timpson-bears.png',
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['timpson', 'timpson bears', 'bears'],
  },
  // ---- Other opponents from recent schedules: no logo or verified colors yet (neutral until added) ----
  {
    id: 'axtell',
    name: 'Axtell Longhorns',
    city: 'Axtell',
    stadium: null,
    shortName: 'AXT',
    primary: 'rgb(92, 98, 112)',
    primaryRgb: '92, 98, 112',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: null,
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['axtell', 'axtell longhorns', 'longhorns'],
  },
  {
    id: 'brook-hill',
    name: 'Brook Hill Guard',
    city: 'Bullard',
    stadium: null,
    shortName: 'BH',
    primary: 'rgb(92, 98, 112)',
    primaryRgb: '92, 98, 112',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: null,
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['brook hill', 'brook hill guard', 'the brook hill school', 'guard'],
  },
  {
    id: 'groveton',
    name: 'Groveton Indians',
    city: 'Groveton',
    stadium: null,
    shortName: 'GROV',
    primary: 'rgb(92, 98, 112)',
    primaryRgb: '92, 98, 112',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: null,
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['groveton', 'groveton indians'],
  },
  {
    id: 'west-sabine',
    name: 'West Sabine Tigers',
    city: 'Pineland',
    stadium: null,
    shortName: 'WS',
    primary: 'rgb(92, 98, 112)',
    primaryRgb: '92, 98, 112',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: null,
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['west sabine', 'west sabine tigers', 'tigers'],
  },
  {
    id: 'elkhart',
    name: 'Elkhart Elks',
    city: 'Elkhart',
    stadium: null,
    shortName: 'ELK',
    primary: 'rgb(92, 98, 112)',
    primaryRgb: '92, 98, 112',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: null,
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['elkhart', 'elkhart elks', 'elks'],
  },
  {
    id: 'union-grove',
    name: 'Union Grove Lions',
    city: 'Gladewater',
    stadium: null,
    shortName: 'UG',
    primary: 'rgb(92, 98, 112)',
    primaryRgb: '92, 98, 112',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: null,
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['union grove', 'union grove lions', 'lions'],
  },
  {
    id: 'tom-bean',
    name: 'Tom Bean Tomcats',
    city: 'Tom Bean',
    stadium: null,
    shortName: 'TB',
    primary: 'rgb(92, 98, 112)',
    primaryRgb: '92, 98, 112',
    primaryFg: '#ffffff',
    secondary: '#000000',
    logo: null,
    dark: { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' },
    light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
    matches: ['tom bean', 'tom bean tomcats', 'tomcats'],
  },
];

// Teams the UIL sheet doesn't cover (private schools); kept alongside the loaded list.
const EXTRA_IDS = new Set(['brook-hill']);
let THEMES = FALLBACK_THEMES;
for (const t of FALLBACK_THEMES) { t._name = t.name.toLowerCase(); t._school = (t.city || '').toLowerCase(); t._town = t._school; t._mascot = ''; }

const DEFAULT_THEME = {
  id: 'default',
  name: 'Home Team',
  city: null,
  stadium: null,
  shortName: 'HOME',
  primary: '#3ddc97',
  primaryRgb: '61, 220, 151',
  primaryFg: '#052418',
  secondary: '#000000',
  logo: null,
  dark: { bg: '#0a0a0b', bg2: '#151516', bg3: '#1f1f21', border: '#2a2a2d' },
  light: { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' },
  matches: [],
};

const state = {
  screen: 'setup',
  setup: { home: 'San Augustine Wolves', opponent: '', homeId: null, oppId: null },
  teamTheme: DEFAULT_THEME,
  opponentTheme: DEFAULT_THEME,
  themeMode: 'dark',
  hasRoster: false,
  rosterCount: 0,
  roster: [],
  importPreview: null,
  importError: null,
  importTarget: 'us',      // 'us' = our roster, 'opp' = the opponent's (optional, saved per opponent)
  oppRoster: [],
  captains: null,          // { US: [{num,id,name}], OPP: [{num,name}] } for this game, or null if skipped
  lineupDraft: null,
  starters: { qb: null, k: null },
  kicking: null,
  gameEntry: null,
};

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// A team picked from the dropdown is remembered by id, so names shared by two schools
// ("Highland Park", "Robert E. Lee") stay on the one the user chose.
function detectTheme(name, id) {
  if (!name || !name.trim()) return DEFAULT_THEME;
  if (id) {
    const picked = THEMES.find(t => t.id === id);
    if (picked && picked.name === name.trim()) return picked;
  }
  return findSchool(THEMES, name) || DEFAULT_THEME;
}

function filterThemes(query) {
  return searchSchools(THEMES, query);
}

function initialsFor(name) {
  if (!name) return '?';
  const words = name.trim().split(/\s+/).filter(w => w.length > 0);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function faceoffAbbr(theme, name) {
  if (theme && theme.id !== 'default' && theme.shortName) return theme.shortName;
  return initialsFor(name);
}


function updateFavicon(theme) {
  if (!theme || !theme.logo) return;
  document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach(link => {
    link.href = theme.logo;
    if (link.rel === 'icon') link.type = 'image/png';
  });
}

function applyThemeVars(theme, mode) {
  const root = document.documentElement;
  const palette = mode === 'light' ? theme.light : theme.dark;
  root.style.setProperty('--team-primary', theme.primary);
  root.style.setProperty('--team-primary-rgb', theme.primaryRgb);
  root.style.setProperty('--team-primary-fg', theme.primaryFg);
  root.style.setProperty('--team-secondary', theme.secondary);
  root.style.setProperty('--bg', palette.bg);
  root.style.setProperty('--bg-2', palette.bg2);
  root.style.setProperty('--bg-3', palette.bg3);
  root.style.setProperty('--border', palette.border);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', palette.bg);
}

function headerTitle(theme) {
  return theme.city || theme.name || 'Game Scorer';
}

async function setThemeMode(mode) {
  state.themeMode = mode;
  document.documentElement.dataset.theme = mode;
  applyThemeVars(state.teamTheme, mode);
  await store.meta('themeMode', mode);
}

async function toggleThemeMode() {
  await setThemeMode(state.themeMode === 'dark' ? 'light' : 'dark');
  render();
}

const SETUP_STEPS = [
  ['Teams', ['setup', 'roster', 'rosterPreview']],
  ['Lineup', ['lineup']],
  ['Starters', ['starters', 'captains']],
  ['Kickoff', ['kicking', 'gameEntry']],
];
function renderHeader() {
  const theme = state.teamTheme;
  const logoHtml = theme.logo
    ? `<img src="${esc(theme.logo)}" class="app-logo" alt="" onerror="this.remove()">`
    : '';
  const at = SETUP_STEPS.findIndex(([, screens]) => screens.includes(state.screen));
  const steps = SETUP_STEPS.map(([label], i) =>
    `<li class="${i < at ? 'done' : i === at ? 'now' : ''}"><i></i><span>${label}</span></li>`).join('');
  return `
    <header class="app-header">
      ${logoHtml}
      <div class="hdr-txt"><span class="hdr-kicker">Live Scoring</span><span class="app-team">${esc(headerTitle(theme))}</span></div>
      <ol class="steps" aria-label="Setup steps">${steps}</ol>
    </header>
  `;
}

function faceoffLogoHtml(theme, abbr, isKnown) {
  const bg = isKnown ? theme.primary : 'var(--bg-3)';
  const fg = isKnown ? theme.primaryFg : 'var(--fg-muted)';

  if (isKnown && theme.logo) {
    return `<img src="${theme.logo}" alt=""
      data-abbr="${esc(abbr)}" data-bg="${bg}" data-fg="${fg}"
      onerror="window.__handleLogoError(this)">`;
  }
  return `<span class="faceoff-initials" style="background:${bg};color:${fg}">${esc(abbr)}</span>`;
}

function faceoffInner() {
  const userTheme = state.teamTheme;
  const oppTheme = state.opponentTheme;
  const userIsKnown = userTheme && userTheme.id !== 'default';
  const oppIsKnown = oppTheme && oppTheme.id !== 'default';

  const userName = (state.setup.home || '').trim() || 'User Team';
  const oppName = (state.setup.opponent || '').trim() || 'Opponent';

  const userAbbr = faceoffAbbr(userTheme, userName);
  const oppAbbr = faceoffAbbr(oppTheme, oppName);

  const userLogoHtml = faceoffLogoHtml(userTheme, userAbbr, userIsKnown);
  const oppLogoHtml = faceoffLogoHtml(oppTheme, oppAbbr, oppIsKnown);

  const userNameClass = state.setup.home.trim() ? 'faceoff-name' : 'faceoff-name muted-name';
  const oppNameClass = state.setup.opponent.trim() ? 'faceoff-name' : 'faceoff-name muted-name';

  const tc = (t, known) => (known ? t.primary : 'rgb(92, 98, 112)');
  // "San Augustine" over "Wolves", like the game screen's top bar
  const split = (name, t, known) => {
    if (known && t.city && name.toLowerCase().startsWith(t.city.toLowerCase())) return [t.city, name.slice(t.city.length).trim()];
    const w = name.split(/\s+/); return w.length > 1 ? [w.slice(0, -1).join(' '), w[w.length - 1]] : [name, ''];
  };
  const [uc, um] = split(userName, userTheme, userIsKnown), [oc, om] = split(oppName, oppTheme, oppIsKnown);
  return `
    <div class="fo-turf" style="--hc:${tc(userTheme, userIsKnown)};--oc:${tc(oppTheme, oppIsKnown)}">
      <div class="faceoff-team">
        <div class="faceoff-logo">${userLogoHtml}</div>
        <div class="${userNameClass}"><b>${esc(uc)}</b>${um ? `<small>${esc(um)}</small>` : ''}</div>
        <span class="fo-bar home"></span>
      </div>
      <div class="faceoff-vs">VS</div>
      <div class="faceoff-team">
        <div class="faceoff-logo">${oppLogoHtml}</div>
        <div class="${oppNameClass}"><b>${esc(oc)}</b>${om ? `<small>${esc(om)}</small>` : ''}</div>
        <span class="fo-bar opp"></span>
      </div>
    </div>
  `;
}

function updateFaceoff() {
  const el = document.getElementById('faceoff');
  if (el) el.innerHTML = faceoffInner();
}

function updateHeaderInPlace(newTheme) {
  const logoEl = app.querySelector('.app-logo');
  if (newTheme.logo) {
    if (logoEl) {
      logoEl.src = newTheme.logo;
      logoEl.style.display = '';
    } else {
      const txt = app.querySelector('.hdr-txt');
      if (txt) txt.insertAdjacentHTML('beforebegin', `<img src="${esc(newTheme.logo)}" class="app-logo" alt="" onerror="this.remove()">`);
    }
  } else if (logoEl) {
    logoEl.remove();
  }
  const teamEl = app.querySelector('.app-team');
  if (teamEl) teamEl.textContent = headerTitle(newTheme);
}

function attachTeamPicker(inputId) {
  const input = document.getElementById(inputId);
  const dropdown = document.getElementById(inputId + '-dropdown');
  if (!input || !dropdown) return;

  const closeDropdown = () => {
    dropdown.classList.remove('visible');
    dropdown.innerHTML = '';
  };

  const showDropdown = () => {
    const matches = filterThemes(input.value);
    if (matches.length === 0) { closeDropdown(); return; }
    dropdown.innerHTML = matches.map(t => {
      const logoHtml = t.logo
        ? `<img src="${esc(t.logo)}" class="team-item-logo" alt="" loading="lazy" onerror="this.style.display='none'">`
        : `<span class="team-item-logo-fallback" style="background:${t.primary};color:${t.primaryFg}">${esc(t.shortName.slice(0,4))}</span>`;
      const secondary = [t.town ? `${t.town}, TX` : null, t.classification, t.stadium].filter(Boolean).join(' · ');
      return `<div class="team-item" data-theme-id="${esc(t.id)}">
        ${logoHtml}
        <div class="team-item-info">
          <div class="team-item-name">${esc(t.name)}</div>
          <div class="team-item-alias">${esc(secondary)}</div>
        </div>
      </div>`;
    }).join('');
    dropdown.classList.add('visible');

    dropdown.querySelectorAll('.team-item').forEach(item => {
      item.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const theme = THEMES.find(t => t.id === item.dataset.themeId);
        if (!theme) return;
        input.value = theme.name;
        state.setup[inputId === 'opponent' ? 'oppId' : 'homeId'] = theme.id;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        closeDropdown();
        input.blur();
      });
    });
  };

  input.addEventListener('input', showDropdown);
  input.addEventListener('focus', showDropdown);
  input.addEventListener('blur', () => setTimeout(closeDropdown, 140));
}

function handleHomeInput(e) {
  state.setup.home = e.target.value;
  const newTheme = detectTheme(e.target.value, state.setup.homeId);
  state.setup.homeId = newTheme.id === 'default' ? null : newTheme.id;
  saveSetup();
  if (newTheme.id !== state.teamTheme.id) {
    state.teamTheme = newTheme;
    applyThemeVars(newTheme, state.themeMode);
    updateFavicon(newTheme);
    updateHeaderInPlace(newTheme);
  }
  updateFaceoff();
}

function handleOpponentInput(e) {
  state.setup.opponent = e.target.value;
  const newOpp = detectTheme(e.target.value, state.setup.oppId);
  state.setup.oppId = newOpp.id === 'default' ? null : newOpp.id;
  saveSetup();
  refreshOppRoster();
  if (newOpp.id !== state.opponentTheme.id) {
    state.opponentTheme = newOpp;
  }
  updateFaceoff();
  const btn = document.getElementById('startBtn');
  if (btn) btn.disabled = !(e.target.value.trim() && state.hasRoster);
  const hintEl = document.getElementById('setupHint');
  if (hintEl) hintEl.textContent = e.target.value.trim() ? '' : 'Enter an opponent to continue.';
}

async function refreshRoster() {
  const roster = await store.all('roster');
  roster.sort((a, b) => {
    const na = a.wornNumber ?? a.numbers[0];
    const nb = b.wornNumber ?? b.numbers[0];
    if (na !== nb) return na - nb;
    return a.displayName.localeCompare(b.displayName);
  });
  state.roster = roster;
  state.hasRoster = roster.length > 0;
  state.rosterCount = roster.length;
}

async function loadSetup() {
  const saved = await store.meta('setup');
  if (saved) state.setup = { ...state.setup, ...saved };
  state.teamTheme = detectTheme(state.setup.home, state.setup.homeId);
  state.opponentTheme = detectTheme(state.setup.opponent, state.setup.oppId);
  const savedTheme = await store.meta('themeMode');
  state.themeMode = savedTheme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = state.themeMode;
  applyThemeVars(state.teamTheme, state.themeMode);
  updateFavicon(state.teamTheme);
  await refreshRoster();
  await refreshOppRoster();
}

// ---------- Opponent roster (optional) ----------
// Saved per opponent, so a rematch or a playoff game finds it again. Only names by jersey number are used:
// opponent stats stay keyed by number, the roster just puts names on them.
function oppKey() {
  const name = (state.setup.opponent || '').trim().toLowerCase();
  if (!name) return null;
  return 'oppRoster:' + (state.setup.oppId || name.replace(/[^a-z0-9]+/g, '-'));
}
let oppLoadSeq = 0;
async function refreshOppRoster() {
  const seq = ++oppLoadSeq;
  const key = oppKey();
  const list = key ? ((await store.meta(key)) || []) : [];
  if (seq !== oppLoadSeq) return;            // a newer opponent was typed while this one loaded
  state.oppRoster = Array.isArray(list) ? list : [];
  const el = document.getElementById('oppRosterRow');
  if (el) { el.innerHTML = oppRosterRowInner(); bindOppRosterRow(); }
}
function oppRosterRowInner() {
  const n = state.oppRoster.length;
  const has = !!(state.setup.opponent || '').trim();
  return `
    <div>
      <strong>Opponent roster</strong>
      <div class="muted small">${!has ? 'Pick the opponent first' : n ? `${n} players · names show on their numbers` : 'Optional · numbers only without it'}</div>
    </div>
    <div class="roster-actions">
      ${n ? `<button id="clearOppRosterBtn" class="btn-secondary">Clear</button>` : ''}
      <button id="importOppBtn" class="btn-secondary" ${has ? '' : 'disabled'}>${n ? 'Replace' : 'Import'}</button>
    </div>`;
}
function bindOppRosterRow() {
  const imp = document.getElementById('importOppBtn');
  if (imp) imp.addEventListener('click', () => {
    state.importTarget = 'opp';
    state.importPreview = null;
    state.importError = null;
    state.screen = 'roster';
    render();
  });
  const clr = document.getElementById('clearOppRosterBtn');
  if (clr) clr.addEventListener('click', async () => {
    if (!confirm(`Remove the ${state.setup.opponent} roster?`)) return;
    const key = oppKey();
    if (key) await store.meta(key, []);
    await refreshOppRoster();
  });
}
// what goes into the game: number + name per player (the first listed number is the one worn)
function oppRosterForGame() {
  if (!state.oppRoster.length) return null;
  return state.oppRoster.map(p => ({
    id: p.id, displayName: p.displayName, numbers: p.numbers,
    wornNumber: Number(p.wornNumber ?? p.numbers[0]), positions: p.positions || [],
    captain: !!p.captain,
  }));
}

async function saveSetup() {
  await store.meta('setup', state.setup);
}

function resumeCardHtml() {
  const info = currentGameInfo();
  if (!info) return '';
  const { cur, g } = info;
  const us = cur.teams.US.short || cur.teams.US.name, opp = cur.teams.OPP.short || cur.teams.OPP.name;
  const line = g ? `${esc(us)} ${g.st.score.US} – ${g.st.score.OPP} ${esc(opp)} · ${g.st.quarter > 4 ? 'OT' : 'Q' + g.st.quarter} · ${g.entries.length} play${g.entries.length === 1 ? '' : 's'}` : `${esc(us)} vs ${esc(opp)}`;
  return `<div class="resume-card">
    <div><strong>Game in progress</strong><div class="muted small">${line}</div></div>
    <a class="btn-primary resume-btn" href="./drive.html">Resume</a>
    <button type="button" class="resume-del" id="resumeDelBtn" aria-label="Delete this game" title="Delete this game">×</button>
  </div>`;
}
// Delete the game in progress for good: the game, its plays and its clock. Saved copies under
// Options → Saved games and exported files are not touched.
function bindResumeCard() {
  const btn = document.getElementById('resumeDelBtn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const info = currentGameInfo();
    if (!info) return;
    const { cur, g } = info;
    const us = cur.teams.US.short || cur.teams.US.name, opp = cur.teams.OPP.short || cur.teams.OPP.name;
    const score = g ? ` (${g.st.score.US}–${g.st.score.OPP}, ${g.entries.length} play${g.entries.length === 1 ? '' : 's'})` : '';
    if (!confirm(`Delete ${us} vs ${opp}${score} for good? This can't be undone.`)) return;
    try {
      localStorage.removeItem('safb:events:' + cur.gameId);
      localStorage.removeItem('safb:clock:' + cur.gameId);
    } catch {}
    clearGame();
    const card = document.querySelector('.resume-card');
    if (card) card.remove();
  });
}

function renderSetup() {
  const { home, opponent } = state.setup;
  const ready = opponent.trim() && state.hasRoster;
  const activeCount = state.roster.filter(p => p.active !== false).length;

  let hint = '';
  if (!opponent.trim()) hint = 'Enter an opponent to continue.';
  else if (!state.hasRoster) hint = 'Import a roster to continue.';

  app.innerHTML = `
    ${renderHeader()}
    <main class="app-main">
      <div class="screen">
        ${resumeCardHtml()}
        <h1>Game Setup</h1>
        <p class="sub muted small">Pick the two teams, load your roster, then set the lineup.</p>

        <div class="faceoff" id="faceoff">${faceoffInner()}</div>

        <div class="field">
          <span>User Team</span>
          <div class="team-picker">
            <input id="home" type="text" value="${esc(home)}" autocomplete="off" spellcheck="false">
            <div class="team-dropdown" id="home-dropdown"></div>
          </div>
        </div>

        <div class="field">
          <span>Opponent</span>
          <div class="team-picker">
            <input id="opponent" type="text" value="${esc(opponent)}" placeholder="e.g. Tom Bean" autocomplete="off" spellcheck="false">
            <div class="team-dropdown" id="opponent-dropdown"></div>
          </div>
        </div>

        <div class="roster-row">
          <div>
            <strong>Roster</strong>
            <div class="muted small">
              ${state.hasRoster
                ? `${state.rosterCount} players · ${activeCount} active`
                : 'No roster yet'}
            </div>
          </div>
          <div class="roster-actions">
            ${state.hasRoster ? `<button id="viewRosterBtn" class="btn-secondary">View</button>` : ''}
            <button id="importBtn" class="btn-secondary">${state.hasRoster ? 'Replace' : 'Import'}</button>
          </div>
        </div>

        <div class="roster-row" id="oppRosterRow">${oppRosterRowInner()}</div>

        <button id="startBtn" class="btn-primary" ${ready ? '' : 'disabled'}>Start Game</button>
        <p class="muted small" id="setupHint" style="text-align:center">${hint}</p>
        <label class="btn-secondary" style="display:block;text-align:center;margin-top:.75rem;cursor:pointer">Load a game file<input id="loadGameFile" type="file" accept=".json,application/json" hidden></label>
        <p class="muted small" style="text-align:center">Picks up a game exported from another device, rosters and all.</p>
      </div>
    </main>
  `;

  document.getElementById('home').addEventListener('input', handleHomeInput);
  document.getElementById('opponent').addEventListener('input', handleOpponentInput);
  attachTeamPicker('home');
  attachTeamPicker('opponent');

  bindOppRosterRow();
  bindResumeCard();
  document.getElementById('importBtn').addEventListener('click', () => {
    state.importTarget = 'us';
    state.screen = 'roster';
    state.importPreview = null;
    state.importError = null;
    render();
  });

  const viewBtn = document.getElementById('viewRosterBtn');
  if (viewBtn) viewBtn.addEventListener('click', () => {
    state.screen = 'rosterPreview';
    render();
  });

  document.getElementById('loadGameFile').addEventListener('change', async e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data = null;
    try { data = JSON.parse(await file.text()); } catch {}
    if (!data) { alert('That file is not a saved game'); return; }
    const cur = loadGame();
    if (cur && cur.teams && !confirm(`Open this file in place of the game in progress (${cur.teams.US?.short || 'Us'} vs ${cur.teams.OPP?.short || 'Opponent'})? The current game is kept under Options → Saved games.`)) return;
    archiveCurrentGame();
    const err = loadSnapshot(data);
    if (err) { alert(err); return; }
    location.href = './drive.html';
  });
  document.getElementById('startBtn').addEventListener('click', () => {
    const info = currentGameInfo();
    if (info && info.events.length && !confirm(`A game is in progress (${info.cur.teams.US.short || 'Us'} vs ${info.cur.teams.OPP.short || 'Opponent'}). Set up a new one? The current game will be kept under Options → Saved games.`)) return;
    state.lineupDraft = null;
    state.screen = 'lineup';
    render();
  });
}

function renderRosterPreview() {
  const active = state.roster.filter(p => p.active !== false).length;
  const items = state.roster.map(p => {
    const suited = p.active !== false;
    const worn = p.wornNumber ?? p.numbers[0];
    const numStr = p.numbers.length > 1
      ? `<span title="originally ${p.numbers.map(n => '#' + n).join('/')}">#${worn}</span>`
      : `#${p.numbers[0]}`;
    const tags = p.captain ? `<span class="badge">C</span>` : '';
    return `<div class="player-row ${suited ? '' : 'inactive-player'}">
      <span class="num">${numStr}</span>
      <span class="pname">${esc(p.displayName)} ${tags}</span>
      <span class="meta">${esc(p.positions.join(', '))}${p.class ? ' · ' + esc(p.class) : ''}${suited ? '' : ' · <em>not dressed</em>'}</span>
    </div>`;
  }).join('');

  app.innerHTML = `
    ${renderHeader()}
    <main class="app-main">
      <div class="screen">
        <h1>Roster</h1>
        <p class="muted" style="text-align:center">${state.roster.length} players · ${active} active</p>
        <div class="player-list">${items}</div>
        <button id="backBtn" class="btn-secondary">Back</button>
      </div>
    </main>
  `;

  document.getElementById('backBtn').addEventListener('click', () => {
    state.screen = 'setup';
    render();
  });
}

function buildLineupDraft() {
  return state.roster.map(p => ({
    id: p.id,
    active: p.active !== false,
    wornNumber: p.wornNumber ?? p.numbers[0],
  }));
}

function renderLineup() {
  if (!state.lineupDraft) state.lineupDraft = buildLineupDraft();
  const draft = state.lineupDraft;

  const rows = state.roster.map((p, i) => {
    const d = draft[i];
    const isMulti = p.numbers.length > 1;
    const tags = p.captain ? `<span class="badge">C</span>` : '';

    let numberControl;
    if (isMulti) {
      const opts = p.numbers.map(n =>
        `<option value="${n}" ${n === d.wornNumber ? 'selected' : ''}>#${n}</option>`
      ).join('');
      numberControl = `<select class="worn-select" data-idx="${i}">${opts}</select>`;
    } else {
      numberControl = `<span class="num-fixed">#${p.numbers[0]}</span>`;
    }

    return `<div class="lineup-row ${d.active ? '' : 'inactive'}">
      <input type="checkbox" class="lineup-check" data-idx="${i}" ${d.active ? 'checked' : ''}>
      <div class="lineup-details">
        <div class="lineup-name">${esc(p.displayName)} ${tags}</div>
        <div class="lineup-meta">${esc(p.positions.join(', '))}${p.class ? ' · ' + esc(p.class) : ''}</div>
      </div>
      <div class="lineup-number">${numberControl}</div>
    </div>`;
  }).join('');

  const activeCount = draft.filter(d => d.active).length;

  app.innerHTML = `
    ${renderHeader()}
    <main class="app-main">
      <div class="screen">
        <h1>Lineup</h1>
        <p class="muted" id="lineupCount" style="text-align:center">${activeCount} of ${state.roster.length} active. Uncheck anyone not dressed.</p>
        <div class="player-list">${rows}</div>
        <div class="row-buttons">
          <button id="cancelBtn" class="btn-secondary">Cancel</button>
          <button id="continueBtn" class="btn-primary">Continue</button>
        </div>
      </div>
    </main>
  `;

  document.querySelectorAll('.lineup-check').forEach(cb => {
    cb.addEventListener('change', e => {
      const idx = parseInt(e.target.dataset.idx, 10);
      draft[idx].active = e.target.checked;
      e.target.closest('.lineup-row').classList.toggle('inactive', !e.target.checked);
      const n = draft.filter(x => x.active).length;
      document.getElementById('lineupCount').textContent =
        `${n} of ${state.roster.length} active. Uncheck anyone not dressed.`;
    });
  });

  document.querySelectorAll('.worn-select').forEach(sel => {
    sel.addEventListener('change', e => {
      const idx = parseInt(e.target.dataset.idx, 10);
      draft[idx].wornNumber = parseInt(e.target.value, 10);
    });
  });

  document.getElementById('cancelBtn').addEventListener('click', () => {
    state.lineupDraft = null;
    state.screen = 'setup';
    render();
  });

  document.getElementById('continueBtn').addEventListener('click', async () => {
    const updated = state.roster.map((p, i) => ({
      ...p,
      active: draft[i].active,
      wornNumber: draft[i].wornNumber,
    }));
    await store.putMany('roster', updated);
    await refreshRoster();
    state.lineupDraft = null;
    state.starters = { qb: null, k: null };
    state.screen = 'starters';
    render();
  });
}

function buildGroupedPlayerOptions(players, tiers, selectedId) {
  const assigned = new Set();
  const sorted = [...players].sort((a, b) => {
    const na = a.wornNumber ?? a.numbers[0];
    const nb = b.wornNumber ?? b.numbers[0];
    if (na !== nb) return na - nb;
    return a.displayName.localeCompare(b.displayName);
  });

  let html = '';
  for (const tier of tiers) {
    const matches = tier.match
      ? sorted.filter(p => !assigned.has(p.id) && p.positions.some(pos => tier.match.test(pos.trim())))
      : sorted.filter(p => !assigned.has(p.id));
    matches.forEach(p => assigned.add(p.id));
    if (matches.length === 0) continue;
    html += `<optgroup label="${tier.label}">`;
    html += matches.map(p => {
      const worn = p.wornNumber ?? p.numbers[0];
      const sel = p.id === selectedId ? ' selected' : '';
      return `<option value="${p.id}"${sel}>#${worn} ${esc(p.displayName)}</option>`;
    }).join('');
    html += `</optgroup>`;
  }
  return html;
}

function renderStarters() {
  const active = state.roster.filter(p => p.active !== false);

  const isQB = p => p.positions.some(pos => /^QB$/i.test(String(pos).trim()));
  const isATH = p => p.positions.some(pos => /^ATH$/i.test(String(pos).trim()));

  const classRank = { Senior: 1, Junior: 2, Sophomore: 3, Freshman: 4 };
  const bySeniorityThenNumber = (a, b) => {
    const ca = classRank[(a.class || '').trim()] || 99;
    const cb = classRank[(b.class || '').trim()] || 99;
    if (ca !== cb) return ca - cb;
    return (a.wornNumber ?? a.numbers[0]) - (b.wornNumber ?? b.numbers[0]);
  };

  const qbs = active.filter(isQB).sort(bySeniorityThenNumber);
  const aths = active.filter(p => !isQB(p) && isATH(p)).sort(bySeniorityThenNumber);
  const claimed = new Set([...qbs, ...aths].map(p => p.id));
  const remaining = active.filter(p => !claimed.has(p.id));

  const qbOptions =
    qbs.map(p => {
      const worn = p.wornNumber ?? p.numbers[0];
      const sel = p.id === state.starters.qb ? ' selected' : '';
      return `<option value="${p.id}"${sel}>#${worn} ${esc(p.displayName)}</option>`;
    }).join('') +
    aths.map(p => {
      const worn = p.wornNumber ?? p.numbers[0];
      const sel = p.id === state.starters.qb ? ' selected' : '';
      return `<option value="${p.id}"${sel}>#${worn} ${esc(p.displayName)} (ATH)</option>`;
    }).join('');

  const restTiers = [
    { label: 'Skill Positions', match: /^(RB|HB|FB|WR|TE)$/i },
    { label: 'Everyone Else', match: null },
  ];
  const restOptions = buildGroupedPlayerOptions(remaining, restTiers, state.starters.qb);

  const kTiers = [
    { label: 'Kickers', match: /^(K|PK)$/i },
    { label: 'Punters', match: /^P$/i },
    { label: 'Everyone Else', match: null },
  ];

  const ready = state.starters.qb && state.starters.k;

  app.innerHTML = `
    ${renderHeader()}
    <main class="app-main">
      <div class="screen">
        <h1>Starters</h1>
        <p class="muted" style="text-align:center">Pick who's taking the first snap and kicking.</p>

        <label class="field">
          <span>Starting QB</span>
          <select id="qbSelect">
            <option value="">— Select —</option>
            ${qbOptions ? `<optgroup label="Quarterbacks">${qbOptions}</optgroup>` : ''}
            ${restOptions}
          </select>
        </label>

        <label class="field">
          <span>Starting K</span>
          <select id="kSelect">
            <option value="">— Select —</option>
            ${buildGroupedPlayerOptions(active, kTiers, state.starters.k)}
          </select>
        </label>

        <div class="row-buttons">
          <button id="backBtn" class="btn-secondary">Back</button>
          <button id="continueBtn" class="btn-primary" ${ready ? '' : 'disabled'}>Continue</button>
        </div>
      </div>
    </main>
  `;

  document.getElementById('qbSelect').addEventListener('change', e => {
    state.starters.qb = e.target.value || null;
    document.getElementById('continueBtn').disabled = !(state.starters.qb && state.starters.k);
  });
  document.getElementById('kSelect').addEventListener('change', e => {
    state.starters.k = e.target.value || null;
    document.getElementById('continueBtn').disabled = !(state.starters.qb && state.starters.k);
  });

  document.getElementById('backBtn').addEventListener('click', () => {
    state.screen = 'lineup';
    render();
  });
  document.getElementById('continueBtn').addEventListener('click', () => {
    state.kicking = { quarter: 1, kickingTeam: null };
    capState.US = capState.OPP = null;      // reload defaults so lineup changes are picked up
    state.screen = 'captains';
    render();
  });
}

// ---------- Captains (both teams, optional, before the opening kickoff) ----------
// Known captains are filled in as chips (tap × to drop one for this game); type a jersey number to add.
// Ours default to last game's picks, else [C] in the roster CSV. Theirs default to the picks saved for
// that opponent, else [C] in their roster. Works without an opponent roster (numbers only).
const capState = { US: null, OPP: null };            // working picks: [{ num, id?, name }]
const usActive = () => state.roster.filter(p => p.active !== false);
const wornOf = p => Number(p.wornNumber ?? p.numbers[0]);
const usByNum = n => usActive().find(p => wornOf(p) === n);
const oppByNum = n => state.oppRoster.find(p => wornOf(p) === n)
  || state.oppRoster.find(p => (p.numbers || []).some(x => Number(x) === n));
const oppCapKey = () => { const k = oppKey(); return k ? k.replace(/^oppRoster:/, 'oppCaptains:') : null; };

async function loadCaptainDefaults() {
  const savedUS = await store.meta('captains:us');
  let us = Array.isArray(savedUS) ? savedUS.map(id => usActive().find(p => p.id === id)).filter(Boolean) : [];
  if (!us.length) us = usActive().filter(p => p.captain);
  capState.US = us.map(p => ({ num: wornOf(p), id: p.id, name: p.displayName }));
  const k = oppCapKey();
  const savedOPP = k ? await store.meta(k) : null;
  const nums = Array.isArray(savedOPP) && savedOPP.length ? savedOPP.map(Number)
    : state.oppRoster.filter(p => p.captain).map(wornOf);
  capState.OPP = nums.map(n => { const p = oppByNum(n); return { num: n, name: p ? p.displayName : '' }; });
}

function renderCaptains(focusSide) {
  if (!capState.US || !capState.OPP) {
    app.innerHTML = renderHeader();
    loadCaptainDefaults().then(() => renderCaptains());
    return;
  }
  const card = side => {
    const theme = side === 'US' ? state.teamTheme : state.opponentTheme;
    const name = side === 'US' ? (state.setup.home || 'Us') : (state.setup.opponent || 'Opponent');
    const chips = capState[side].map((c, i) =>
      `<span class="cap-chip"><b>#${c.num}</b>${c.name ? ' ' + esc(c.name) : ''}<button type="button" class="cap-x" data-side="${side}" data-i="${i}" aria-label="Remove #${c.num}">×</button></span>`).join('');
    return `<section class="cap-card" style="--cap-color:${esc(theme.primary || '#888')}">
      <div class="cap-head"><span class="cap-dot"></span>${esc(name)}</div>
      <div class="cap-chips">${chips || '<span class="muted small">None yet</span>'}</div>
      <form class="cap-add" data-side="${side}" autocomplete="off">
        <input class="cap-num" id="capnum-${side}" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" placeholder="#" enterkeyhint="done">
        <span class="cap-preview" id="cappv-${side}"></span>
        <button type="submit" class="btn-secondary cap-add-btn">Add</button>
      </form>
    </section>`;
  };

  app.innerHTML = `
    ${renderHeader()}
    <main class="app-main">
      <div class="screen">
        <h1>Captains</h1>
        <p class="muted small" style="text-align:center">Tap × to drop one. Type a number to add.</p>
        ${card('US')}
        ${card('OPP')}
        <div class="row-buttons">
          <button id="backBtn" class="btn-secondary">Back</button>
          <button id="continueBtn" class="btn-primary">Continue</button>
        </div>
        <button id="skipBtn" class="btn-secondary" style="width:100%;margin-top:.5rem">Skip: no captains this game</button>
      </div>
    </main>
  `;

  const lookup = (side, n) => {
    if (side === 'US') { const p = usByNum(n); return p ? { ok: true, id: p.id, name: p.displayName } : { ok: false, msg: `No #${n} in your lineup` }; }
    const p = oppByNum(n);
    if (p) return { ok: true, name: p.displayName };
    return { ok: true, name: '', msg: state.oppRoster.length ? `#${n} isn't on their roster: adds as #${n}` : '' };
  };
  for (const side of ['US', 'OPP']) {
    const input = document.getElementById('capnum-' + side);
    const pv = document.getElementById('cappv-' + side);
    input.addEventListener('input', () => {
      input.value = input.value.replace(/\D/g, '').slice(0, 2);
      if (input.value === '') { pv.textContent = ''; pv.className = 'cap-preview'; return; }
      const n = Number(input.value), r = lookup(side, n);
      const dup = capState[side].some(c => c.num === n);
      pv.textContent = dup ? 'Already added' : (r.name || r.msg || '');
      pv.className = 'cap-preview' + (!r.ok || dup ? ' bad' : r.name ? ' good' : '');
    });
  }
  document.querySelectorAll('.cap-add').forEach(f => f.addEventListener('submit', e => {
    e.preventDefault();
    const side = f.dataset.side;
    const input = document.getElementById('capnum-' + side);
    if (input.value === '') return;
    const n = Number(input.value), r = lookup(side, n);
    if (!r.ok || capState[side].some(c => c.num === n)) { input.select(); return; }
    capState[side].push({ num: n, ...(r.id ? { id: r.id } : {}), name: r.name });
    renderCaptains(side);
  }));
  document.querySelectorAll('.cap-x').forEach(b => b.addEventListener('click', () => {
    capState[b.dataset.side].splice(Number(b.dataset.i), 1);
    renderCaptains();
  }));
  if (focusSide) document.getElementById('capnum-' + focusSide).focus();

  document.getElementById('backBtn').addEventListener('click', () => { state.screen = 'starters'; render(); });
  document.getElementById('skipBtn').addEventListener('click', () => {
    state.captains = null;
    state.screen = 'kicking';
    render();
  });
  document.getElementById('continueBtn').addEventListener('click', async () => {
    state.captains = { US: capState.US.slice(), OPP: capState.OPP.slice() };
    await store.meta('captains:us', capState.US.map(c => c.id).filter(Boolean));
    const k = oppCapKey();
    if (k) await store.meta(k, capState.OPP.map(c => c.num));
    state.screen = 'kicking';
    render();
  });
}

function qLabel(q) {
  return q === 1 ? '1st' : q === 2 ? '2nd' : q === 3 ? '3rd' : q === 4 ? '4th' : 'OT';
}

function renderKicking() {
  if (!state.kicking) state.kicking = { quarter: 1, kickingTeam: null };
  const k = state.kicking;
  const home = state.setup.home || 'Home';
  const opp = state.setup.opponent || 'Opponent';

  app.innerHTML = `
    ${renderHeader()}
    <main class="app-main">
      <div class="screen">
        <h1>Start Game</h1>
        <label class="field">
          <span>Starting Quarter</span>
          <select id="quarterSelect">
            ${[1,2,3,4,5].map(q =>
              `<option value="${q}" ${k.quarter === q ? 'selected' : ''}>${qLabel(q)}</option>`
            ).join('')}
          </select>
        </label>
        <p class="muted small" style="text-align:center">Who is kicking off?</p>
        <div class="kickoff-buttons">
          <button id="kickSA" class="btn-secondary ${k.kickingTeam === 'SA' ? 'selected' : ''}">${esc(home)}</button>
          <button id="kickOPP" class="btn-secondary ${k.kickingTeam === 'OPP' ? 'selected' : ''}">${esc(opp)}</button>
        </div>
                <div class="row-buttons">
          <button id="backBtn" class="btn-secondary">Back</button>
          <button id="startBtn" class="btn-primary" ${k.kickingTeam ? '' : 'disabled'}>Start from Kickoff</button>
        </div>
        <button id="inProgressBtn" class="btn-link" style="align-self:center">Enter game in progress →</button>
      </div>
    </main>
  `;

  document.getElementById('quarterSelect').addEventListener('change', e => {
    k.quarter = parseInt(e.target.value, 10);
  });

  document.getElementById('kickSA').addEventListener('click', () => {
    k.kickingTeam = 'SA';
    render();
  });
  document.getElementById('kickOPP').addEventListener('click', () => {
    k.kickingTeam = 'OPP';
    render();
  });

  document.getElementById('backBtn').addEventListener('click', () => {
    state.screen = 'captains';
    render();
  });

      document.getElementById('startBtn').addEventListener('click', () => {
    if (!k.kickingTeam) return;

    const usTheme = state.teamTheme;
    const oppTheme = state.opponentTheme;
    const usName = state.setup.home || 'Home';
    const oppName = state.setup.opponent || 'Opponent';

    const roster = state.roster
      .filter(p => p.active !== false)
      .map(p => ({
        id: p.id,
        displayName: p.displayName,
        numbers: p.numbers,
        wornNumber: Number(p.wornNumber ?? p.numbers[0]),
        captain: !!p.captain,
        active: true,
      }));

    const game = {
      gameId: newGameId(),
      startedAt: new Date().toISOString(),
      teams: {
        US: {
          name: usName,
          short: usTheme.city || usName,
          abbr: usTheme.shortName || initialsFor(usName),
          primary: usTheme.primary,
          secondary: usTheme.primaryFg,
          logo: usTheme.logo || null,
        },
        OPP: {
          name: oppName,
          short: oppTheme.city || oppName,
          abbr: oppTheme.shortName || initialsFor(oppName),
          primary: oppTheme.primary,
          secondary: oppTheme.primaryFg,
          logo: oppTheme.logo || null,
        },
      },
      roster,
      oppRoster: oppRosterForGame(),
      captains: state.captains || null,
      openingKick: k.kickingTeam === 'SA' ? 'US' : 'OPP',
      startQuarter: k.quarter,
      starters: state.starters,
      themeMode: state.themeMode,
    };

    archiveCurrentGame();
    saveGame(game);
    window.location.href = './drive.html';
  });

  document.getElementById('inProgressBtn').addEventListener('click', () => {
    state.gameEntry = {
      quarter: k.quarter,
      scores: { 1: { us: 0, opp: 0 }, 2: { us: 0, opp: 0 }, 3: { us: 0, opp: 0 }, 4: { us: 0, opp: 0 } },
      possession: 'US',
      spotSide: 'US',
      spotYard: 35,
      down: 1,
      distance: 10,
    };
    state.screen = 'gameEntry';
    render();
  });
}

function renderGameEntry() {
  const e = state.gameEntry;
  if (!e) {
    state.screen = 'kicking';
    render();
    return;
  }
  const home = state.setup.home || 'Home';
  const opp = state.setup.opponent || 'Opponent';

  const scoreRows = [1, 2, 3, 4].map(q => {
    const enabled = q <= e.quarter;
    const us = e.scores[q]?.us ?? 0;
    const op = e.scores[q]?.opp ?? 0;
    return `
      <tr>
        <td style="padding:0.5rem;color:var(--fg-muted);font-size:0.875rem">${qLabel(q)}</td>
        <td style="padding:0.25rem">
          <input class="score-input" type="number" min="0" max="99" step="1" data-q="${q}" data-team="us" value="${us}" ${enabled ? '' : 'disabled'} style="width:100%;padding:0.5rem;text-align:center">
        </td>
        <td style="padding:0.25rem">
          <input class="score-input" type="number" min="0" max="99" step="1" data-q="${q}" data-team="opp" value="${op}" ${enabled ? '' : 'disabled'} style="width:100%;padding:0.5rem;text-align:center">
        </td>
      </tr>
    `;
  }).join('');

  app.innerHTML = `
    ${renderHeader()}
    <main class="app-main">
      <div class="screen">
        <h1>Game in Progress</h1>
        <p class="muted small" style="text-align:center">Enter the state when you started scoring.</p>

        <label class="field">
          <span>Current Quarter</span>
          <select id="geQuarter">
            ${[1,2,3,4,5].map(q =>
              `<option value="${q}" ${e.quarter === q ? 'selected' : ''}>${qLabel(q)}</option>`
            ).join('')}
          </select>
        </label>

        <div class="field">
          <span>Box Score</span>
          <table style="width:100%;border-collapse:collapse;background:var(--bg-2);border:1px solid var(--border);border-radius:var(--radius);overflow:hidden">
            <thead>
              <tr style="background:var(--bg-3)">
                <th style="padding:0.5rem;text-align:left;font-size:0.75rem;color:var(--fg-muted);text-transform:uppercase;letter-spacing:0.05em">Q</th>
                <th style="padding:0.5rem;text-align:center;font-size:0.75rem;color:var(--fg-muted);text-transform:uppercase;letter-spacing:0.05em">${esc(faceoffAbbr(state.teamTheme, home))}</th>
                <th style="padding:0.5rem;text-align:center;font-size:0.75rem;color:var(--fg-muted);text-transform:uppercase;letter-spacing:0.05em">${esc(faceoffAbbr(state.opponentTheme, opp))}</th>
              </tr>
            </thead>
            <tbody>${scoreRows}</tbody>
          </table>
        </div>

        <div class="field">
          <span>Possession</span>
          <div class="kickoff-buttons">
            <button id="gePossUS" class="btn-secondary ${e.possession === 'US' ? 'selected' : ''}">${esc(home)}</button>
            <button id="gePossOPP" class="btn-secondary ${e.possession === 'OPP' ? 'selected' : ''}">${esc(opp)}</button>
          </div>
        </div>

        <div class="field">
          <span>Ball spot</span>
          <div class="kickoff-buttons" style="margin-bottom:0.5rem">
            <button id="geSideUS" class="btn-secondary ${e.spotSide === 'US' ? 'selected' : ''}">Own</button>
            <button id="geSideOPP" class="btn-secondary ${e.spotSide === 'OPP' ? 'selected' : ''}">Opponent's</button>
          </div>
          <input id="geYard" type="number" min="0" max="50" step="1" value="${e.spotYard}" placeholder="0–50 (50 = midfield)">
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem">
          <label class="field">
            <span>Down</span>
            <select id="geDown">
              ${[1,2,3,4].map(d => `<option value="${d}" ${e.down === d ? 'selected' : ''}>${qLabel(d).replace('th','')}${['1st','2nd','3rd','4th'][d-1] ? '' : ''}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>Distance</span>
            <input id="geDist" type="number" min="1" max="99" step="1" value="${e.distance}">
          </label>
        </div>

        <div class="row-buttons">
          <button id="geBack" class="btn-secondary">Back</button>
          <button id="geStart" class="btn-primary">Start Game</button>
        </div>
      </div>
    </main>
  `;

  const $ = id => document.getElementById(id);
  const rerender = () => render();

  $('geQuarter').addEventListener('change', ev => {
    e.quarter = parseInt(ev.target.value, 10);
    rerender();
  });
  document.querySelectorAll('.score-input').forEach(inp => {
    inp.addEventListener('input', ev => {
      const q = parseInt(ev.target.dataset.q, 10);
      const team = ev.target.dataset.team;
      e.scores[q] = e.scores[q] || { us: 0, opp: 0 };
      e.scores[q][team] = Math.max(0, parseInt(ev.target.value, 10) || 0);
    });
  });
  $('gePossUS').addEventListener('click', () => { e.possession = 'US'; rerender(); });
  $('gePossOPP').addEventListener('click', () => { e.possession = 'OPP'; rerender(); });
  $('geSideUS').addEventListener('click', () => { e.spotSide = 'US'; rerender(); });
  $('geSideOPP').addEventListener('click', () => { e.spotSide = 'OPP'; rerender(); });
  $('geYard').addEventListener('input', ev => { e.spotYard = Math.min(50, Math.max(0, parseInt(ev.target.value, 10) || 0)); });
  $('geDown').addEventListener('change', ev => { e.down = parseInt(ev.target.value, 10); });
  $('geDist').addEventListener('input', ev => { e.distance = Math.max(1, parseInt(ev.target.value, 10) || 10); });

  $('geBack').addEventListener('click', () => {
    state.screen = 'kicking';
    render();
  });

  $('geStart').addEventListener('click', () => {
    let totalUS = 0, totalOPP = 0;
    for (let q = 1; q <= e.quarter; q++) {
      totalUS += e.scores[q]?.us || 0;
      totalOPP += e.scores[q]?.opp || 0;
    }

    const spotPos = e.spotSide === 'US' ? e.spotYard : 100 - e.spotYard;

    const usTheme = state.teamTheme;
    const oppTheme = state.opponentTheme;
    const usName = state.setup.home || 'Home';
    const oppName = state.setup.opponent || 'Opponent';

    const roster = state.roster
      .filter(p => p.active !== false)
      .map(p => ({
        id: p.id,
        displayName: p.displayName,
        numbers: p.numbers,
        wornNumber: Number(p.wornNumber ?? p.numbers[0]),
        captain: !!p.captain,
        active: true,
      }));

    const game = {
      gameId: newGameId(),
      startedAt: new Date().toISOString(),
      teams: {
        US: {
          name: usName,
          short: usTheme.city || usName,
          abbr: usTheme.shortName || initialsFor(usName),
          primary: usTheme.primary,
          secondary: usTheme.primaryFg,
          logo: usTheme.logo || null,
        },
        OPP: {
          name: oppName,
          short: oppTheme.city || oppName,
          abbr: oppTheme.shortName || initialsFor(oppName),
          primary: oppTheme.primary,
          secondary: oppTheme.primaryFg,
          logo: oppTheme.logo || null,
        },
      },
      roster,
      oppRoster: oppRosterForGame(),
      captains: state.captains || null,
      openingKick: state.kicking.kickingTeam === 'SA' ? 'US' : 'OPP',
      startQuarter: e.quarter,
      starters: state.starters,
      themeMode: state.themeMode,
      initialPossession: e.possession,
      initialSpot: spotPos,
      initialDown: e.down,
      initialDistance: e.distance,
      initialScore: { US: totalUS, OPP: totalOPP },
    };

    archiveCurrentGame();
    saveGame(game);
    window.location.href = './drive.html';
  });
}

function getPlayer(id) {
  return state.roster.find(p => p.id === id) || null;
}

function playerLine(id) {
  const p = getPlayer(id);
  if (!p) return '—';
  const worn = p.wornNumber ?? p.numbers[0];
  return `#${worn} ${p.displayName}`;
}

function renderDriveStub() {
  const k = state.kicking;
  const home = state.setup.home || 'Home';
  const opp = state.setup.opponent || 'Opponent';
  const kickingLabel = k.kickingTeam === 'SA' ? home : opp;
  const activeCount = state.roster.filter(p => p.active !== false).length;

  app.innerHTML = `
    ${renderHeader()}
    <main class="app-main">
      <div class="screen">
        <h1>Drive</h1>
        <p class="muted" style="text-align:center">Game started. Play entry coming next.</p>
        <div class="roster-row">
          <div>
            <strong>${qLabel(k.quarter)} Quarter</strong>
            <div class="muted small">${esc(kickingLabel)} kicking off · ${activeCount} active players</div>
          </div>
        </div>
        <div class="roster-row">
          <div>
            <strong>Starters</strong>
            <div class="muted small">QB: ${esc(playerLine(state.starters.qb))} · K: ${esc(playerLine(state.starters.k))}</div>
          </div>
        </div>
        <button id="resetBtn" class="btn-secondary">Back to Setup (for testing)</button>
      </div>
    </main>
  `;

  document.getElementById('resetBtn').addEventListener('click', () => {
    state.kicking = null;
    state.starters = { qb: null, k: null };
    state.screen = 'setup';
    render();
  });
}

function renderRosterImport() {
  const pv = state.importPreview;
  const err = state.importError;

  let body = '';
  if (pv) {
    const items = pv.players.map(p => {
      const info = previewLines(p);
      const tags = [];
      if (info.tag) tags.push(`<span class="badge">C</span>`);
      if (p.transfer) tags.push(`<span class="badge muted-badge">T</span>`);
      if (info.multi) tags.push(`<span class="badge warn-badge">multi</span>`);
      return `<div class="player-row">
        <span class="num">${info.numStr}</span>
        <span class="pname">${esc(p.displayName)} ${tags.join('')}</span>
        <span class="meta">${esc(p.positions.join(', '))}${p.class ? ' · ' + esc(p.class) : ''}</span>
      </div>`;
    }).join('');
    const warnHtml = pv.warnings.length
      ? `<details class="warn-box"><summary>${pv.warnings.length} warning${pv.warnings.length === 1 ? '' : 's'}</summary><ul>${pv.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></details>`
      : '';
    body = `
      <p class="ok" style="text-align:center">Parsed ${pv.players.length} player${pv.players.length === 1 ? '' : 's'}.</p>
      ${warnHtml}
      <div class="player-list">${items}</div>
      <div class="row-buttons">
        <button id="cancelBtn" class="btn-secondary">Cancel</button>
        <button id="confirmBtn" class="btn-primary">Confirm Import</button>
      </div>
    `;
    } else {
    body = `
      <p class="muted" style="text-align:center">Paste the roster CSV below, or drop a file.</p>
      ${err ? `<p class="bad" style="text-align:center">${esc(err)}</p>` : ''}
      <div id="fileDrop" class="file-drop">
        <p>Drop a CSV here, or <label class="file-label">browse<input id="fileInput" type="file" accept=".csv,text/csv" hidden></label></p>
      </div>
      <textarea id="pasteArea" class="textarea" placeholder="Number,Player,Position,Class,Height,Weight,Notes&#10;#1,Player Name,QB,Senior,6'0,180,"></textarea>
      <div class="row-buttons">
        <button id="backBtn" class="btn-secondary">Cancel</button>
        <button id="previewBtn" class="btn-primary">Preview</button>
      </div>
    `;
  }

  app.innerHTML = `
    ${renderHeader()}
    <main class="app-main">
      <div class="screen">
        <h1>${state.importTarget === 'opp' ? `${esc(state.setup.opponent || 'Opponent')} Roster` : 'Import Roster'}</h1>
        ${body}
      </div>
    </main>
  `;

  if (pv) {
    document.getElementById('cancelBtn').addEventListener('click', () => {
      state.importPreview = null;
      render();
    });
    document.getElementById('confirmBtn').addEventListener('click', async () => {
      if (state.importTarget === 'opp') {
        const key = oppKey();
        const players = state.importPreview.players.map(p => ({ ...p, wornNumber: p.numbers[0] }));
        if (key) await store.meta(key, players);
        state.importPreview = null;
        state.importTarget = 'us';
        state.screen = 'setup';
        await refreshOppRoster();
        render();
        return;
      }
      const players = state.importPreview.players.map(p => ({
        ...p,
        active: true,
        wornNumber: p.numbers[0],
      }));
      await store.clear('roster');
      await store.putMany('roster', players);
      await refreshRoster();
      state.importPreview = null;
      state.screen = 'setup';
      render();
    });
    return;
  }

    document.getElementById('backBtn').addEventListener('click', () => {
    state.importError = null;
    state.importTarget = 'us';
    state.screen = 'setup';
    render();
  });

  const fileInput = document.getElementById('fileInput');
  const pasteArea = document.getElementById('pasteArea');
  const drop = document.getElementById('fileDrop');

  const loadFile = async (file) => {
    if (!file) return;
    pasteArea.value = await file.text();
    drop.classList.add('has-file');
    drop.querySelector('p').innerHTML = `Loaded <strong>${esc(file.name)}</strong> — <label class="file-label">change<input id="fileInput" type="file" accept=".csv,text/csv" hidden></label>`;
    document.getElementById('fileInput').addEventListener('change', e => loadFile(e.target.files?.[0]));
  };

  fileInput.addEventListener('change', e => loadFile(e.target.files?.[0]));

  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => {
    e.preventDefault();
    e.stopPropagation();
    drop.classList.add('dragover');
  }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => {
    e.preventDefault();
    e.stopPropagation();
    if (ev === 'dragleave' && drop.contains(e.relatedTarget)) return;
    drop.classList.remove('dragover');
  }));
  drop.addEventListener('drop', e => {
    const file = e.dataTransfer?.files?.[0];
    if (file) loadFile(file);
  });
  drop.addEventListener('click', e => {
    if (e.target.closest('label')) return;
    document.getElementById('fileInput').click();
  });

  document.getElementById('previewBtn').addEventListener('click', () => {
    const text = pasteArea.value.trim();
    if (!text) { state.importError = 'Nothing to import.'; render(); return; }
    try {
      state.importPreview = parseRoster(text);
      state.importError = null;
      render();
    } catch (e) {
      state.importError = e.message;
      render();
    }
  });
}

function render() {
  switch (state.screen) {
    case 'setup': renderSetup(); break;
    case 'roster': renderRosterImport(); break;
    case 'rosterPreview': renderRosterPreview(); break;
    case 'lineup': renderLineup(); break;
    case 'starters': renderStarters(); break;
    case 'captains': renderCaptains(); break;
    case 'kicking': renderKicking(); break;
	case 'gameEntry': renderGameEntry(); break;
    case 'drive': renderDriveStub(); break;
  }
}

app.addEventListener('click', (e) => {
  if (e.target.closest('[data-action="toggle-theme"]')) {
    toggleThemeMode();
  }
});

async function boot() {
  try {
    await selfTest();
    await requestPersistence();
    await store.init();
    try {
      const loaded = await loadSchools();
      THEMES = [...loaded, ...FALLBACK_THEMES.filter(t => EXTRA_IDS.has(t.id))];
    } catch (e) { console.warn('school list unavailable, using built-in teams', e); }
    await loadSetup();
    await setThemeMode('dark');          // the game screen is dark-only; setup matches it
    render();
  } catch (e) {
    app.innerHTML = `<p class="bad" style="padding:1rem">Boot failed: ${esc(e.message)}</p>`;
  }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
}

boot();