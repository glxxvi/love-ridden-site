// Where PINES stories live: pines.loveridden.com/<sport>/<season>/<slug>/
//   football 2026 → /football/2026/san-augustine-carlisle-region-final/
//   basketball 2026-27 (seasons that span two years) → /basketball/2026-27/...
// Week and playoff round are stored with the story (not in its address) and drive the list pages:
//   /football/2026/  /football/2026/week-6/  /football/2026/playoffs/
// Used by the Worker (src/articles.js), the build (scripts/) and mirrored in the story editor.

export const SPORTS = {
  football:   { label: 'Football',   span: false, fall: true },
  volleyball: { label: 'Volleyball', span: false, fall: true },
  basketball: { label: 'Basketball', span: true },
  soccer:     { label: 'Soccer',     span: true },
  baseball:   { label: 'Baseball',   span: false },
  softball:   { label: 'Softball',   span: false },
  track:      { label: 'Track and field', span: false },
  news:       { label: 'News',       span: false },
};

export const ROUNDS = {
  'bi-district':          'Bi-district',
  'area':                 'Area',
  'regional-quarterfinal':'Regional quarterfinal',
  'regional-semifinal':   'Regional semifinal',
  'regional':             'Regional',
  'region-final':         'Region final',
  'state-semifinal':      'State semifinal',
  'state-final':          'State final',
};

// The season a story belongs to by default, from its date
export function defaultSeason(sport, date) {
  const d = date ? new Date(date) : new Date(), y = d.getFullYear(), m = d.getMonth() + 1;
  const s = SPORTS[sport] || SPORTS.football;
  if (s.span) { const start = m >= 7 ? y : y - 1; return `${start}-${String((start + 1) % 100).padStart(2, '0')}`; }
  if (s.fall && m <= 2) return String(y - 1); // a January story about the fall season
  return String(y);
}

export const cleanSport = v => (SPORTS[v] ? v : 'football');
export const cleanSeason = v => (/^\d{4}(-\d{2})?$/.test(String(v || '')) ? String(v) : '');
export const cleanWeek = v => { const n = parseInt(v, 10); return n >= 0 && n <= 20 ? n : null; };
export const cleanRound = v => (ROUNDS[v] ? v : '');

// The address of a story
export function storyPath(slug, data, date) {
  const sport = cleanSport(data && data.sport);
  const season = cleanSeason(data && data.season) || defaultSeason(sport, date);
  return `/${sport}/${season}/${slug}/`;
}
export const STORY_PATH = /^\/([a-z]+)\/(\d{4}(?:-\d{2})?)\/([a-z0-9][a-z0-9-]{1,89})\/?$/;
