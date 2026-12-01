// schools.js — loads schools.json (built from schools/schools.csv) and turns each row
// into the theme shape app.js uses. Also does the search behind the team picker.

// Logos shipped inside the tool (precached by the service worker); every other logo
// comes from the site-wide library and is cached the first time it is shown.
const LOCAL_LOGOS = new Set([
  'san-augustine-wolves', 'joaquin-rams', 'garrison-bulldogs',
  'hemphill-hornets', 'shelbyville-dragons', 'timpson-bears',
]);
// Paths are worked out from this file, so other pages (like the Wolf Den hub) can import it.
const here = (rel) => new URL(rel, import.meta.url).pathname;
const LIBRARY = here('../../logos/schools/');
const NEUTRAL = [92, 98, 112];
const DARK = { bg: '#0a0a0b', bg2: '#141416', bg3: '#1c1c1f', border: '#2a2a2d' };
const LIGHT = { bg: '#f5f6f8', bg2: '#ffffff', bg3: '#eef0f4', border: '#d8dce4' };

export function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/'/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const sat = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
const mix = (c, w, t) => c.map((v, i) => Math.round(v + (w[i] - v) * t));
const rgb = c => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

// The game screen is dark, so a navy or black primary would vanish on it. Keep the hue,
// lift it just enough to read; a black/grey primary hands off to a colorful secondary.
function uiColor(p, s) {
  if (lum(p) >= 0.045) return p;
  if (sat(p) < 0.25 && s && sat(s) >= 0.35 && lum(s) >= 0.045) return s;
  let c = p;
  for (let t = 0.1; lum(c) < 0.045 && t <= 0.6; t += 0.05) c = mix(p, [255, 255, 255], t);
  return c;
}

function toTheme(r) {
  const school = r.n, name = [r.n, r.m].filter(Boolean).join(' ');
  const raw = r.p || NEUTRAL;
  const primary = r.p ? uiColor(raw, r.s) : NEUTRAL;
  const fg = lum(primary) > 0.32 ? '#111111' : '#ffffff';
  const logo = LOCAL_LOGOS.has(r.id) ? here(`./logos/${r.id}.png`) : r.logo ? LIBRARY + r.logo : null;
  const keys = [norm(name), norm(school), ...(r.k || [])];
  return {
    id: r.id,
    name,
    city: school,            // the label shown on top ("San Augustine" over "Wolves")
    town: r.c || null,
    mascot: r.m || '',
    stadium: r.st || null,
    capacity: r.cap || null,
    surface: r.sf || null,
    county: r.co || null,
    classification: r.cl || null,
    district: r.d || null,
    region: r.r || null,
    shortName: r.a || school.slice(0, 3).toUpperCase(),
    primary: rgb(primary),
    primaryRgb: primary.join(', '),
    primaryFg: fg,
    secondary: r.s ? rgb(r.s) : '#000000',
    brand: { primary: r.p ? rgb(r.p) : null, secondary: r.s ? rgb(r.s) : null, tertiary: r.t ? rgb(r.t) : null },
    logo,
    dark: DARK,
    light: LIGHT,
    matches: [...new Set(keys.filter(Boolean))],
    _school: norm(school), _name: norm(name), _town: norm(r.c), _mascot: norm(r.m),
  };
}

export async function loadSchools() {
  const res = await fetch(here('./schools.json'));
  if (!res.ok) throw new Error(`schools.json ${res.status}`);
  return (await res.json()).map(toTheme);
}

// Higher is better; 0 means no match.
function score(t, q, words) {
  if (t._name === q || t._school === q) return 100;
  if (t.matches.includes(q)) return 90;
  if (t._school.startsWith(q) || t._name.startsWith(q)) return 80;
  if (t.matches.some(m => m.startsWith(q))) return 65;
  if ((' ' + t._name).includes(' ' + q)) return 55;
  if (t._town.startsWith(q)) return 45;
  const hay = ' ' + [t._name, t._town, ...t.matches].join(' ');
  if (words.length > 1 && words.every(w => hay.includes(' ' + w))) return 40;
  if (t._mascot.startsWith(q)) return 30;
  if (hay.includes(q)) return 10;
  return 0;
}

export function searchSchools(themes, query, limit = 30) {
  const q = norm(query);
  if (!q) return [];
  const words = q.split(' ');
  return themes
    .map(t => [score(t, q, words), t])
    .filter(([s]) => s > 0)
    .sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name))
    .slice(0, limit)
    .map(([, t]) => t);
}

// Exact name/term match for text typed without using the dropdown.
export function findSchool(themes, text) {
  const q = norm(text);
  if (!q) return null;
  return themes.find(t => t._name === q) || themes.find(t => t._school === q) || themes.find(t => t.matches.includes(q)) || null;
}
