function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function extractTag(s, tag) {
  const re = new RegExp(`\\[${tag}\\]`, 'i');
  const found = re.test(s);
  return [s.replace(re, '').replace(/\s+/g, ' ').trim(), found];
}

function extractNickname(s) {
  // Nickname marks seen in roster sheets: "Max", “Max”, 'Jo', ‘Jo’, ''Jo'', (Jo), «Jo». Single quotes only count when
  // they wrap a whole word, so apostrophes inside names (O'Neal, De'Andre) are left alone.
  const m = s.match(/[“"«„]+([^”"»“]+)[”"»“]+/)
    || s.match(/(?:^|\s)[‘'`´]+([^‘'’`´]+?)[’'`´]+(?=\s|$)/)
    || s.match(/\(([^()]{2,})\)/);          // (Jo) — but not a one-letter tag like (C)
  if (!m) return { name: s.trim(), nickname: null };
  const nickname = m[1].trim();
  const name = s.replace(m[0], '').replace(/\s+/g, ' ').trim();
  return { name, nickname };
}

function makeDisplayName(name, nickname) {
  if (!nickname) return name;
  const parts = name.split(/\s+/);
  if (parts.length === 1) return nickname;
  return [nickname, ...parts.slice(1)].join(' ');
}

function slug(s) {
  return s.toLowerCase()
    .replace(/[“”"'’‘]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeHeight(s) {
  if (!s) return null;
  const t = s.replace(/[‘’`]/g, "'").trim();
  return t || null;
}

function parsePlayerRow(row) {
  if (!row || row.length === 0) return null;
  const numRaw = (row[0] || '').trim();
  if (!numRaw.startsWith('#')) return null;
  const numbers = numRaw.split('/').map(n => n.replace(/^#/, '').trim()).filter(Boolean);
  if (numbers.length === 0) return null;

  const playerRaw = (row[1] || '').trim();
  if (!playerRaw) return null;

  const [noCaptain, captain] = extractTag(playerRaw, 'C');
  const { name, nickname } = extractNickname(noCaptain);
  if (!name) return null;

  const classRaw = (row[3] || '').trim();
  const [classBase, transfer] = extractTag(classRaw, 'T');

  const positions = (row[2] || '')
    .split(',')
    .map(p => p.trim())
    .filter(Boolean);

  return {
    id: slug(name + (nickname ? ' ' + nickname : '')),
    numbers,
    name,
    nickname: nickname || null,
    displayName: makeDisplayName(name, nickname),
    positions,
    class: classBase || '',
    transfer,
    captain,
    height: normalizeHeight(row[4] || ''),
    weight: (row[5] || '').trim() || null,
    notes: (row[6] || '').trim() || '',
  };
}


// ---------------------------------------------------------------------------
// Other people's rosters → ours. MaxPreps and Hudl rosters copied off the page (or their CSV/Excel
// exports) come in many shapes: tab- or comma-separated, one cell per line, "Last, First", grades as
// "Sr." or "12" or a graduation year. convertRoster turns any of them into our roster CSV:
//   Number,Player,Position,Class,Height,Weight,Notes
// ---------------------------------------------------------------------------
const POS = new Set(['QB', 'RB', 'HB', 'FB', 'TB', 'WR', 'SB', 'TE', 'OL', 'OT', 'OG', 'G', 'T', 'C', 'LT', 'LG', 'RG', 'RT', 'DL', 'DE', 'DT', 'NT', 'NG', 'EDGE',
  'LB', 'ILB', 'MLB', 'OLB', 'DB', 'CB', 'S', 'FS', 'SS', 'K', 'P', 'PK', 'LS', 'KR', 'PR', 'ATH', 'H', 'SLOT', 'WB', 'OLB/DE', 'X', 'Y', 'Z']);
const isPos = (t) => t.split(/[\/,\s]+/).filter(Boolean).every((x) => POS.has(x.toUpperCase().replace(/\.$/, '')));
const CLASS_WORDS = { fr: 'FR', freshman: 'FR', '9': 'FR', '9th': 'FR', so: 'SO', soph: 'SO', sophomore: 'SO', '10': 'SO', '10th': 'SO',
  jr: 'JR', junior: 'JR', '11': 'JR', '11th': 'JR', sr: 'SR', senior: 'SR', '12': 'SR', '12th': 'SR', '8': '8TH', '8th': '8TH' };
// A football season runs Aug–Jan; a graduation year counts from the spring after it.
function seasonYear(d = new Date()) { return d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; }
function toClass(t, season) {
  const k = String(t || '').trim().toLowerCase().replace(/\.$/, '');
  if (!k) return '';
  if (CLASS_WORDS[k]) return CLASS_WORDS[k];
  const y = k.match(/^(?:'|’)?(\d{2}|\d{4})$/);
  if (y) {
    const grad = y[1].length === 2 ? 2000 + +y[1] : +y[1];
    const left = grad - season;
    return ({ 1: 'SR', 2: 'JR', 3: 'SO', 4: 'FR' })[left] || (left <= 0 ? 'SR' : '');
  }
  return '';
}
const isClass = (t, season) => !!toClass(t, season);
function toHeight(t) {
  const s = String(t || '').trim().replace(/[’‘`′]/g, "'").replace(/[”“″]/g, '"');
  let m = s.match(/^(\d)\s*(?:'|ft\.?|-|\s)\s*(\d{1,2})(?:\s*(?:"|''|in\.?))?$/i);
  if (m) return `${m[1]}'${+m[2]}`;
  m = s.match(/^(\d)'$/); if (m) return `${m[1]}'0`;
  m = s.match(/^(\d{2})$/); if (m && +m[1] >= 58 && +m[1] <= 84) return `${Math.floor(+m[1] / 12)}'${+m[1] % 12}`;   // inches
  return '';
}
const isHeight = (t) => !!toHeight(t) && !/^\d{2}$/.test(String(t).trim());
const toWeight = (t) => { const m = String(t || '').trim().match(/^(\d{2,3})(?:\s*(?:lbs?\.?|#))?$/i); return m && +m[1] >= 90 && +m[1] <= 400 ? m[1] : ''; };
const toNumber = (t) => { const m = String(t || '').trim().match(/^#?\s*(\d{1,2})(?:\s*\/\s*#?(\d{1,2}))*$/); return m ? String(t).replace(/#/g, '').split('/').map((x) => x.trim()).filter(Boolean) : null; };
function niceName(s) {
  let n = String(s || '').replace(/[“”„«»]/g, '"').replace(/(\s+[-–—])+\s*$/, '').replace(/\s+/g, ' ').trim();
  const lf = n.match(/^([^,]+),\s*([^,]+)$/);                       // "Renfro, Max" → "Max Renfro"
  if (lf && !/\b(jr|sr|ii|iii|iv)\.?$/i.test(lf[2])) n = `${lf[2]} ${lf[1]}`;
  if (n === n.toUpperCase() || n === n.toLowerCase()) {             // SHOUTED or lower-case names
    n = n.toLowerCase().replace(/(^|[\s\-'’"“(])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bMc([a-z])/g, (m, a) => 'Mc' + a.toUpperCase())
      .replace(/\b(Ii|Iii|Iv)\b/g, (m) => m.toUpperCase());
  }
  // a word typed in lower case ("braxton Williams"); small name particles stay lower (de, la, van)
  n = n.replace(/(^|\s)([a-z])([a-z'’]*)/g, (m, a, b, rest) => (/^(de|del|della|la|le|van|von|da|di|du|y)$/.test(b + rest) && a ? m : a + b.toUpperCase() + rest));
  n = n.replace(/\s(l{2,3}|I{2,3}|ii|iii)$/i, (m, x) => ' ' + 'I'.repeat(x.length));     // "Hamilton lll" → "Hamilton III"
  // D'adrian → D'Adrian, O'neal → O'Neal (a one-letter prefix only; Rhai'kehrin-style names are left as the source has them)
  n = n.replace(/(^|\s)([A-Z])(['’])([a-z])/g, (m, a, b, q, c) => a + b + q + c.toUpperCase());
  return n;
}
const HEAD = [
  ['num', /^(#|no\.?|num(ber)?|jersey|jersey\s*#|uni(form)?)$/],
  ['first', /^first(\s*name)?$/], ['last', /^last(\s*name)?$/],
  ['name', /^(name|player|athlete|full\s*name|player\s*name)$/],
  ['pos', /^(pos\.?|position|positions)$/],
  ['cls', /^(gr\.?|grade|cl\.?|class|class\s*of|yr\.?|year|grad(\s*year)?|grad\.?\s*yr)$/],
  ['ht', /^(ht\.?|height)$/], ['wt', /^(wt\.?|weight)$/],
];
function headerMap(cells) {
  const map = {};
  cells.forEach((c, i) => { const k = c.trim().toLowerCase(); for (const [f, re] of HEAD) if (re.test(k) && map[f] == null) { map[f] = i; break; } });
  return (map.num != null && (map.name != null || map.last != null)) ? map : null;
}
const csvCell = (v) => /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v);

// Copied web tables break each row over several lines and tabs, with extras between cells
// ("Claimed profile", "User Avatar", [name](link) when pasted as markdown). Read them as one stream of
// cells and cut it into rows the width of the header. "-" marks an empty cell, so the rows stay aligned.
// A paste can hold more than one table (MaxPreps and Hudl one after the other): each header starts a new one.
const NOISE = /^(claimed profile|user avatar|verified|view profile|roster last updated.*|photo|headshot)$/i;
function streamTables(text) {
  const cells = String(text).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').split(/[\t\n]+/).map((c) => c.replace(/ /g, ' ').trim()).filter((c) => c && !NOISE.test(c));
  const heads = [];
  for (let i = 0; i < cells.length; i++) {
    let n = 0;
    while (i + n < cells.length && HEAD.some(([, re]) => re.test(cells[i + n].toLowerCase()))) n++;
    const map = n >= 3 ? headerMap(cells.slice(i, i + n)) : null;
    if (map) { heads.push({ i, n, map, words: cells.slice(i, i + n).join(' ').toLowerCase() }); i += n - 1; }
  }
  const tables = [];
  heads.forEach((h, k) => {
    const end = k + 1 < heads.length ? heads[k + 1].i : cells.length;
    const body = cells.slice(h.i + h.n, end);
    const rows = [];
    for (let j = 0; j + h.n <= body.length; j += h.n) rows.push(body.slice(j, j + h.n));
    const ok = rows.filter((r) => toNumber(r[h.map.num]) || r[h.map.num] === '-').length;
    const source = /class of|jersey/.test(h.words) ? 'Hudl' : /grade/.test(h.words) ? 'MaxPreps' : '';
    // clean only if nothing is left over and no jersey-looking cell sits in another column (a shifted row)
    const stray = rows.some((r) => r.some((c, k) => k !== h.map.num && k !== h.map.cls && /^#?\d{1,2}$/.test(c)));
    if (rows.length && ok === rows.length && body.length % h.n === 0 && !stray) { tables.push({ map: h.map, rows, source }); return; }
    // A blank cell (no height, say) vanishes in a copy and shifts every row after it. When the number
    // comes first, start a new row at each number instead and sort the cells out by what they look like.
    if (h.map.num === 0) {
      const hashed = body.some((c) => /^#\s*\d/.test(c));
      const anch = []; let cur = null;
      for (const c of body) {
        const isNum = toNumber(c) && (hashed ? /^#/.test(c) : !cur || cur.length >= 2);
        if (isNum) { cur = [c]; anch.push(cur); } else if (cur) cur.push(c);
      }
      if (anch.length >= 3 && anch.every((r) => r.length >= 2 && r.length <= h.n + 2)) { tables.push({ map: null, rows: anch, source }); return; }
    }
    if (rows.length && ok >= rows.length * 0.8) tables.push({ map: h.map, rows, source });
  });
  return tables;
}

// Line-based tables: tab/comma/space separated, or one cell per line (a phone copy).
function lineTable(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').replace(/^﻿/, '').split('\n').map((l) => l.replace(/ /g, ' ').trimEnd());
  const nonEmpty = lines.filter((l) => l.trim());
  const tabbed = nonEmpty.filter((l) => l.includes('\t')).length >= nonEmpty.length / 2;
  // Comma-separated only when most lines have several commas ("Renfro, Max" alone doesn't count).
  const commas = !tabbed && nonEmpty.filter((l) => (l.match(/,/g) || []).length >= 3).length >= nonEmpty.length / 2;
  // Exports write heights like 5'10" unquoted, so a quote only opens a quoted cell at the start of one.
  const csvLine = (l) => { const out = []; let f = '', q = false; for (let i = 0; i < l.length; i++) { const c = l[i];
    if (q) { if (c === '"' && l[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"' && !f.trim()) q = true; else if (c === ',') { out.push(f); f = ''; } else f += c; } out.push(f); return out; };
  const split = (l) => tabbed ? l.split('\t') : commas ? csvLine(l) : (/\s{2,}/.test(l.trim()) ? l.trim().split(/\s{2,}/) : l.trim().split(/\s+/));
  const lone = nonEmpty.filter((l) => toNumber(l)).length;
  const vertical = !tabbed && !commas && nonEmpty.length > 6 && lone >= 2 && nonEmpty.every((l) => l.trim().split(/\s+/).length <= 4 && !/\s{2,}/.test(l.trim()));
  let rows = vertical ? nonEmpty.map((l) => [l.trim()]) : nonEmpty.map((l) => split(l).map((c) => c.trim()));
  if (vertical) {
    const grouped = []; let cur = null;
    for (const [c] of rows) {
      if (toNumber(c) && (!cur || cur.length >= 3)) { cur = [c]; grouped.push(cur); }
      else if (cur) cur.push(c);
    }
    rows = grouped;
  }
  const hi = rows.findIndex((r) => headerMap(r));
  return { map: hi >= 0 ? headerMap(rows[hi]) : null, rows: rows.slice(hi + 1), source: /maxpreps/i.test(text) ? 'MaxPreps' : /hudl/i.test(text) ? 'Hudl' : '' };
}

// One table's rows → players. Players with no jersey number are kept here (num: []) so a merge can still use them.
function readRows(t, season) {
  const dash = (v) => (String(v ?? '').trim() === '-' ? '' : v);
  const out = []; let guessed = 0;
  for (let r of t.rows) {
    let num = null, name, pos = '', cls = '', ht = '', wt = '';
    if (t.map) {
      const m = t.map; r = r.map(dash);
      num = toNumber(r[m.num]);
      name = m.name != null ? r[m.name] : [r[m.first], r[m.last]].filter(Boolean).join(' ');
      pos = m.pos != null ? r[m.pos] || '' : '';
      cls = m.cls != null ? toClass(r[m.cls], season) : '';
      ht = m.ht != null ? toHeight(r[m.ht]) : '';
      wt = m.wt != null ? toWeight(r[m.wt]) : '';
      if (m.cls != null && cls && !CLASS_WORDS[String(r[m.cls]).trim().toLowerCase().replace(/\.$/, '')]) guessed++;
    } else {
      const left = [];
      for (const c of r.filter((x) => x && !/^[-–—]+$/.test(String(x).trim()))) {
        if (!num && toNumber(c)) { num = toNumber(c); continue; }
        if (!pos && isPos(c)) { pos = c; continue; }
        if (!cls && isClass(c, season)) { cls = toClass(c, season); if (!CLASS_WORDS[c.toLowerCase().replace(/\.$/, '')]) guessed++; continue; }
        if (!ht && isHeight(c)) { ht = toHeight(c); continue; }
        if (!wt && toWeight(c)) { wt = toWeight(c); continue; }
        left.push(c);
      }
      name = left.join(' ');
    }
    if (!name || !/[a-z]/i.test(name) || /^coach\b/i.test(String(name).trim())) continue;
    pos = toATH(String(pos).toUpperCase().split(/[\/,]+|\s+/).map((x) => x.trim().replace(/\.$/, '')).filter(Boolean)).join(', ');
    out.push({ num: num || [], name: niceName(name), pos, cls, ht, wt, src: t.source, aka: [] });
  }
  return { players: out, guessed };
}

// More than one offensive skill spot (RB and WR, QB and WR) → ATH, so the kid shows up under ATH in the
// quarterback list instead of being lumped in with one skill group. Defensive spots stay as they are.
const OFF = new Set(['QB', 'RB', 'HB', 'FB', 'TB', 'WR', 'SB', 'TE', 'SLOT', 'WB', 'X', 'Y', 'Z', 'H']);
function toATH(list) {
  const off = [...new Set(list.filter((x) => OFF.has(x)))];
  if (off.length < 2) return [...new Set(list)];
  const out = []; for (const x of list) { const y = OFF.has(x) ? 'ATH' : x; if (!out.includes(y)) out.push(y); }
  return out;
}

// ---- telling two listings of the same kid apart from two different kids ----
const NICK = { abe: 'abraham', chris: 'christopher', jo: 'joseph', joe: 'joseph', cam: 'camron', mike: 'michael', matt: 'matthew', nate: 'nathan', nick: 'nicholas',
  tony: 'anthony', ant: 'anthony', will: 'william', bill: 'william', bob: 'robert', rob: 'robert', bobby: 'robert', zach: 'zachary', zac: 'zachary', alex: 'alexander',
  sam: 'samuel', dan: 'daniel', danny: 'daniel', dave: 'david', jim: 'james', jimmy: 'james', jon: 'john', johnny: 'john', josh: 'joshua', ben: 'benjamin', jake: 'jacob',
  max: 'maxwell', tom: 'thomas', tommy: 'thomas', ed: 'edward', eddie: 'edward', greg: 'gregory', jeff: 'jeffrey', ken: 'kenneth', kenny: 'kenneth', ray: 'raymond', rick: 'richard', ricky: 'richard' };
const SUFFIX = /^(jr|sr|ii|iii|iv|v|ll|lll)$/;
function nameParts(n) {
  const w = String(n).toLowerCase().replace(/["“”«»(][^"“”«»()]*["“”«»)]/g, ' ').replace(/['’`´.]/g, '').replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter((x) => x && !SUFFIX.test(x));
  return { first: w[0] || '', last: w[w.length - 1] || '', all: w };
}
function editDist(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);   // Que/Qeu
  }
  return d[a.length][b.length];
}
const firstClose = (a, b) => a === b || (a[0] === b[0] && [a, b].some((x) => /^[a-z][^aeiouy]?$/.test(x))) || (NICK[a] || a) === (NICK[b] || b) || (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) || editDist(a, b) <= (Math.min(a.length, b.length) >= 5 ? 2 : 1);
// how sure we are that p and q are the same kid: 0 = no
function sameKid(p, q) {
  // a nickname ("Max" Renfro) counts as another spelling of the name
  let best = 0;
  for (const x of [p.name, ...(p.nick || [])]) for (const y of [q.name, ...(q.nick || [])]) best = Math.max(best, sameKidNames({ ...p, name: x }, { ...q, name: y }));
  return best;
}
function sameKidNames(p, q) {
  const a = nameParts(p.name), b = nameParts(q.name);
  if (a.all.join(' ') === b.all.join(' ')) return 3;
  const sharedNum = p.num.some((n) => q.num.includes(n));
  const lastSame = a.last === b.last || (a.all.includes(b.last) && b.all.includes(a.first)) || (b.all.includes(a.last) && a.all.includes(b.first));
  if (lastSame && firstClose(a.first, b.first)) return 2;
  if (lastSame && sharedNum) return 1;            // same number, same last name, odd first name: the "bad naming" case
  // a one-letter slip in the last name (Pierce/Piece, Templeton/Templton, Cavasos/Cavazos) with the same first name
  if (a.last.length >= 4 && b.last.length >= 4 && editDist(a.last, b.last) <= 1 && firstClose(a.first, b.first)) return sharedNum || a.first === b.first ? 2 : 1;
  return 0;
}
const filled = (p) => ['pos', 'cls', 'ht', 'wt'].filter((f) => p[f]).length + (p.num.length ? 2 : 0);

// Inside one source: the same kid listed twice (spelling slips, a leftover JV entry) becomes one.
function dedupe(players, log) {
  const out = [];
  for (const p of players) {
    // Two numbered entries are one kid only when they share a number (John/Jon Jones #33, Joseph/"Jy'Rhianna" Holman #65)
    // or the name is identical. Different numbers + similar names are usually brothers or twins (Josuan/Jaysuan Feliciano).
    const q = out.find((x) => { const s = sameKid(x, p); if (s >= 3) return true;
      if (x.num.length && p.num.length) return s >= 1 && x.num.some((n) => p.num.includes(n));
      return s >= 2; });
    if (!q) { out.push(p); continue; }
    const keep = filled(p) > filled(q) ? p : q, drop = keep === p ? q : p;
    for (const n of drop.num) if (!keep.num.includes(n)) keep.num.push(n);
    for (const f of ['pos', 'cls', 'ht', 'wt']) keep[f] ||= drop[f];
    keep.aka = [...new Set([...keep.aka, ...drop.aka, drop.name].filter((n) => n !== keep.name))];
    if (keep !== q) out[out.indexOf(q)] = keep;
    if (drop.name !== keep.name) log.push(`${keep.src || 'Roster'} lists ${drop.name} and ${keep.name}${keep.num.length ? ` (#${keep.num.join('/')})` : ''}; treated as one player.`);
  }
  return out;
}

export const rosterCsvLine = (cells) => cells.map(csvCell).join(',');
const csvRow = (p) => (p.raw ? [...p.raw.slice(0, 6), p.raw[6] || ''] : [p.num.map((n) => '#' + n).join('/'), p.name, p.pos, p.cls, p.ht, p.wt, p.note || '']).map(csvCell).join(',');
const isOurs = (text) => parseCSV(String(text).replace(/\r\n?/g, '\n').replace(/^﻿/, '')).some((r) => (r[0] || '').trim().toLowerCase() === 'number' && /player|name/i.test(r[1] || ''));
// Which list wins when they disagree: your own roster (checked by hand), then any other site's roster
// (a school history site like LoboHistory is kept by people who check it), then MaxPreps, then Hudl.
const RANK = (src) => (src === 'Your roster' ? 0 : src === 'MaxPreps' ? 2 : src === 'Hudl' ? 3 : 1);

// One pasted box → one or more lists of players.
function readBox(text, season, log, counter) {
  if (isOurs(text)) {
    const rows = parseCSV(String(text).replace(/\r\n?/g, '\n').replace(/^﻿/, ''));
    const players = rows.map((r) => { const p = parsePlayerRow(r); return p && { num: p.numbers, name: p.name, pos: p.positions.join(', '), cls: p.class, ht: p.height || '', wt: p.weight || '', src: 'Your roster', aka: [], nick: p.nickname ? [p.displayName] : [], raw: r }; }).filter(Boolean);
    return [{ source: 'Your roster', players }];
  }
  let tables = /\t/.test(text) || /\]\(https?:/.test(text) ? streamTables(text) : [];
  if (!tables.length) tables = [lineTable(text)];
  return tables.map((t) => { const r = readRows(t, season); counter.guessed += r.guessed; return { source: t.source, players: dedupe(r.players, log) }; });
}

// Fold one more list into the merged one. Players already in `players` win; `other` confirms and fills gaps.
function mergeInto(players, other, log, notes, above, left) {
  const O = other.source;
  // Pair up the surest matches first, so "Jo Holman" can't grab Joseph Holman before MaxPreps' own Joseph Holman does.
  const pairs = [];
  for (const p of players) for (const q of other.players) {
    const s = sameKid(p, q);
    if (s) pairs.push({ p, q, s: s + (q.num.some((n) => p.num.includes(n)) ? 0.5 : 0) });
  }
  pairs.sort((a, b) => b.s - a.s);
  // A match on number + last name alone (different first names) is only a hint across sites: it could be
  // two brothers, or a stale Hudl number. Those aren't merged, just flagged.
  const used = new Set(), pick = new Map(), hint = new Map();
  for (const { p, q, s } of pairs) if (!pick.has(p) && !used.has(q)) {
    if (s >= 2) { pick.set(p, q); used.add(q); } else if (!hint.has(p)) hint.set(p, q);
  }
  const key = (n) => nameParts(n).all.join(' ');
  for (const p of players) {
    const q = pick.get(p);
    if (!q) { const h = hint.get(p); if (h && !used.has(h)) log.push(`${p.name} (#${p.num.join('/')}): ${O} has ${h.name} at that number. Kept apart; same kid or not?`); continue; }
    p.seen.push(O);
    if (!p.raw) {
      // a list that had this kid twice: go with the spelling the other site also uses
      const alt = p.aka.find((a) => key(a) === key(q.name));
      if (alt) { p.aka = [p.name, ...p.aka.filter((a) => a !== alt)]; p.name = alt; }
      for (const f of ['pos', 'cls', 'ht', 'wt']) p[f] ||= q[f];
    }
    const bits = [];
    if (![p.name, ...(p.nick || [])].some((n) => key(n) === key(q.name))) { bits.push(`${O} name: ${q.name}`); p.altNames.push(q.name); }
    if (q.num.length && !q.num.some((n) => p.num.includes(n))) { bits.push(`${O} #${q.num.join('/')}`); p.altNums.push({ num: q.num.join('/'), src: O }); }
    if (q.cls && p.cls && q.cls !== p.cls) bits.push(`${O} class ${q.cls}`);
    if (bits.length) { p.diffs.push(...bits); log.push(`${p.name} (#${p.num.join('/')}): ${bits.join(', ')}.`); }
  }
  const taken = new Set(players.flatMap((p) => p.num));
  const added = [], skipped = [];
  for (const q of other.players) {
    if (used.has(q)) continue;
    if (!q.num.length) { skipped.push(`${q.name} (no number)`); left.push({ ...q, why: `${O}, no number` }); continue; }
    if (q.num.some((n) => taken.has(n))) { const who = players.find((p) => p.num.some((n) => q.num.includes(n))).name; skipped.push(`${q.name} (#${q.num.join('/')} is already ${who}'s)`); left.push({ ...q, why: `${O} #${q.num.join('/')}, taken by ${who}` }); continue; }
    players.push({ ...q, seen: [O], diffs: [], altNames: [], altNums: [] }); q.num.forEach((n) => taken.add(n)); added.push(`${q.name} #${q.num.join('/')}`);
  }
  notes.push(`${O}: ${used.size} matched${added.length ? `, ${added.length} added (not on ${above}${/Hudl/.test(O) ? '; could be JV' : ''}): ${added.join(', ')}` : ''}.`);
  if (skipped.length) notes.push(`Left out from ${O}: ${skipped.join(', ')}.`);
}

// texts: one string per pasted box (or one string holding several tables).
export function convertRosters(texts, opts = {}) {
  const season = opts.season || seasonYear();
  const notes = [], log = [], counter = { guessed: 0 };
  const lists = texts.filter((t) => String(t || '').trim()).flatMap((t) => readBox(t, season, log, counter)).filter((l) => l.players.length);
  if (!lists.length) throw new Error('Could not find any players. Paste the roster table (numbers and names) from MaxPreps or Hudl, or our roster CSV.');
  lists.forEach((l) => { if (!l.source) l.source = 'Other site'; });
  // the same site pasted twice gets told apart
  const seenSrc = {};
  for (const l of lists) { seenSrc[l.source] = (seenSrc[l.source] || 0) + 1; if (seenSrc[l.source] > 1) l.source += ` (${seenSrc[l.source]})`; }
  lists.sort((a, b) => RANK(a.source) - RANK(b.source));

  const [base, ...rest] = lists;
  const left = [];
  const players = base.players.filter((p) => p.num.length).map((p) => ({ ...p, seen: [base.source], diffs: [], altNames: [], altNums: [] }));
  const dropped = base.players.filter((p) => !p.num.length).map((p) => { left.push({ ...p, why: `${base.source}, no number` }); return p.name; });
  if (dropped.length) notes.push(`Left out ${dropped.length} player${dropped.length > 1 ? 's' : ''} from ${base.source} with no jersey number (often JV or freshmen on Hudl): ${dropped.join(', ')}.`);
  if (rest.length) notes.unshift(`Merged ${lists.map((l) => l.source).join(', then ')}. When they disagree, ${lists.map((l) => l.source).join(' beats ')}${base.raw ? '' : ''}; later lists only fill blanks${base.source === 'Your roster' ? ' (your roster rows are kept exactly as you wrote them)' : ''}. Each player's sources are in the Notes column.`);
  rest.forEach((o, i) => mergeInto(players, o, log, notes, lists.slice(0, i + 1).map((l) => l.source).join(' or '), left));
  if (!rest.length && base.source === 'Hudl') notes.push('Tip: tap "Add another source" and paste the MaxPreps roster too. They get merged, MaxPreps numbers first.');

  for (const p of players) {
    if (!rest.length) { p.note = ''; continue; }
    const where = p.seen.length === lists.length ? (lists.length === 2 ? 'both' : `all ${lists.length}`) : `${p.seen.join(' + ')} only`;
    p.note = [where, ...p.diffs].join('; ');
  }
  players.sort((a, b) => +a.num[0] - +b.num[0]);
  const byNum = {};
  for (const p of players) for (const n of p.num) (byNum[n] ||= []).push(p.name);
  for (const [n, names] of Object.entries(byNum)) if (names.length > 1) log.push(`#${n} is listed for ${names.join(' and ')}. Both are kept (two-way kids can share a number; if one is JV, fix or remove him below).`);
  notes.push(...log.map((l) => 'Check: ' + l));
  if (counter.guessed) notes.push(`Classes from graduation years were worked out for the ${season}–${String(season + 1).slice(2)} season.`);
  const athN = players.filter((p) => !p.raw && /\bATH\b/.test(p.pos)).length;
  if (athN) notes.push(`${athN} player${athN > 1 ? 's' : ''} listed at more than one offensive spot ${athN > 1 ? 'are' : 'is'} marked ATH, so ${athN > 1 ? 'they show' : 'he shows'} up under ATH in the quarterback list.`);
  const csv = ['Number,Player,Position,Class,Height,Weight,Notes', ...players.map(csvRow)].join('\n');
  // for the on-screen editor: each row's cells, plus other spellings/numbers to pick from
  const cellsOf = (p) => (p.raw ? [...p.raw.slice(0, 6), p.raw[6] || ''] : [p.num.map((n) => '#' + n).join('/'), p.name, p.pos, p.cls, p.ht, p.wt, p.note || '']).map((c) => String(c ?? ''));
  const rows = players.map((p) => ({ cells: cellsOf(p), altNames: [...new Set([...(p.aka || []), ...(p.altNames || [])])].filter((n) => n !== p.name), altNums: p.altNums || [] }));
  const leftRows = left.map((q) => ({ cells: cellsOf({ ...q, note: q.why }), why: q.why }));
  return { csv, count: players.length, source: lists.map((l) => l.source).join(' + '), notes, rows, left: leftRows, plain: lists.length === 1 && base.source === 'Your roster' };
}
export const convertRoster = (text, opts) => convertRosters([text], opts);

// What a pasted box looks like, for the label above it.
export function sniffSource(text) {
  if (!String(text || '').trim()) return '';
  if (isOurs(text)) return 'Your roster CSV';
  try {
    let t = /\t/.test(text) || /\]\(https?:/.test(text) ? streamTables(text) : [];
    if (!t.length) t = [lineTable(text)];
    const names = [...new Set(t.map((x) => x.source).filter(Boolean))];
    return names.length ? names.join(' + ') : 'a roster table';
  } catch { return ''; }
}

// Several pasted boxes → a parsed roster. One box of our own CSV goes straight through untouched.
export function parseRosters(texts) {
  const filled = texts.filter((t) => String(t || '').trim());
  const c = convertRosters(filled);
  const res = parseRoster(c.csv);
  res.converted = c;
  return res;
}

export function parseRoster(text) {
  text = text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  const rows = parseCSV(text);

  let headerIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    if ((rows[i][0] || '').trim().toLowerCase() === 'number' && /player|name/i.test(rows[i][1] || '')) { headerIdx = i; break; }
  }
  if (headerIdx === -1) {
    // Not our CSV: try reading it as a MaxPreps / Hudl roster and convert it.
    const c = convertRoster(text);
    const res = parseRoster(c.csv);
    res.converted = c;
    return res;
  }

  const players = [];
  const warnings = [];
  const seenIds = new Set();
  const numberOwners = new Map();

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    const numRaw = (row[0] || '').trim();
    if (!numRaw) continue;
    if (!numRaw.startsWith('#')) break;

    const p = parsePlayerRow(row);
    if (!p) { warnings.push(`Row ${i + 1}: could not parse player "${row[1] || ''}"`); continue; }
    if (seenIds.has(p.id)) { warnings.push(`Row ${i + 1}: duplicate name "${p.name}" — skipped.`); continue; }
    seenIds.add(p.id);

    for (const n of p.numbers) {
      if (numberOwners.has(n) && numberOwners.get(n) !== p.id) {
        warnings.push(`Number #${n} shared by ${numberOwners.get(n)} and ${p.id} — worn-number prompt will trigger.`);
      } else {
        numberOwners.set(n, p.id);
      }
    }
    players.push(p);
  }

  if (players.length === 0) throw new Error('No players found in roster.');
  return { players, warnings };
}

export function previewLines(player) {
  const numStr = player.numbers.length > 1
    ? player.numbers.map(n => `#${n}`).join(' / ')
    : `#${player.numbers[0]}`;
  return {
    numStr,
    tag: player.captain ? 'C' : null,
    multi: player.numbers.length > 1,
  };
}