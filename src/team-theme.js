// Team colors for PINES pages (school pages and stories).
// Each school maps to one of a dozen basic colors, not its exact RGB, so every page stays readable in
// light and dark mode and the PINES logo has a tuned version for each. Used by scripts/pines-data.mjs
// (writes pines/data/themes.json and pines/assets/team-themes.css) and by the Worker for editor stories.

// light: on the cream page (#f8f6f1). dark: on the dark page (#121513). band: footer / buttons, with cream text.
export const PALETTE = {
  red:       { label: 'Red',        light: '#b01e23', dark: '#ff7b72', band: '#8c1519' },
  maroon:    { label: 'Maroon',     light: '#7d2230', dark: '#e3919c', band: '#5c1621' },
  orange:    { label: 'Orange',     light: '#b04e0a', dark: '#ffa15c', band: '#8a3c06' },
  gold:      { label: 'Gold',       light: '#866400', dark: '#f0c537', band: '#5a4300' },
  green:     { label: 'Green',      light: '#1d6b3b', dark: '#71cf91', band: '#17462d' },
  teal:      { label: 'Teal',       light: '#0a6c6c', dark: '#4fd0c4', band: '#0a4848' },
  lightblue: { label: 'Light blue', light: '#1f6aa0', dark: '#7cc3f0', band: '#174b70' },
  royal:     { label: 'Royal blue', light: '#2149b8', dark: '#8ea9ff', band: '#1a3584' },
  navy:      { label: 'Navy',       light: '#1f3563', dark: '#a0b5e6', band: '#16264a' },
  purple:    { label: 'Purple',     light: '#5c2b8e', dark: '#c39df3', band: '#3f1d61' },
  black:     { label: 'Black',      light: '#2b2b2b', dark: '#d9d5cd', band: '#1c1c1c' },
};

function hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
const neutral = c => { const [, s, l] = hsl(c); return s < 0.2 || l > 0.9 || l < 0.1; };

// One basic color for an [r, g, b]
export function colorName(c) {
  const [h, s, l] = hsl(c);
  if (s < 0.2 || l > 0.9 || l < 0.1) return 'black';
  if (h >= 345 || h < 15) return l < 0.33 ? 'maroon' : 'red';
  if (h < 40) return l < 0.3 ? 'maroon' : 'orange';
  if (h < 68) return 'gold';
  if (h < 165) return 'green';
  if (h < 192) return 'teal';
  if (h < 250) return l < 0.28 ? 'navy' : (l > 0.55 || (h < 205 && l > 0.4)) ? 'lightblue' : 'royal';
  if (h < 320) return 'purple';
  return l > 0.6 ? 'purple' : l < 0.45 ? 'maroon' : 'red'; // pinks and berry colors
}

// A school's color: its main color, or its second one when the main is white, black or gray
export function teamColor(school) {
  if (!school) return '';
  const p = school.p, s = school.s;
  if (p && !neutral(p)) return colorName(p);
  if (s && !neutral(s)) return colorName(s);
  return 'black';
}

// Which team a story takes its colors from: the editor's choice, else its first team
export function storyTeam(theme, teams, game) {
  if (theme === 'none') return '';
  if (theme) return theme;
  return (teams && teams[0]) || (game && game.teams && game.teams[0]) || '';
}

// The PINES logo in one color: tree in the team color, letters in ink (light pages) or cream (dark pages)
export function logoSvg(svg, tree, ink) {
  return svg.replace(/fill="#1f4130"/gi, `fill="${tree}"`).replace(/fill="#151515"/gi, `fill="${ink}"`);
}

// CSS for every color (written to pines/assets/team-themes.css by scripts/pines-data.mjs)
export function themeCss() {
  return Object.entries(PALETTE).map(([k, c]) =>
    `html[data-tt=${k}]{--accent:${c.light};--green:${c.band};--logo-tree:${c.light}}\n` +
    `html[data-tt=${k}][data-theme=dark]{--accent:${c.dark};--green:${c.band};--logo-tree:${c.dark}}`).join('\n') + '\n';
}
