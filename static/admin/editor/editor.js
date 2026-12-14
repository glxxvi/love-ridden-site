// Story editor for PINES (Admin -> Editor). Talks to src/articles.js.
(() => {
'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
const api = async (path, method = 'GET', data) => {
  const res = await fetch(path, { method, credentials: 'same-origin', headers: data ? { 'content-type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined });
  if (res.status === 401) { location.href = '/account/?next=' + encodeURIComponent(location.pathname + location.search); throw new Error('Signed out.'); }
  const ct = res.headers.get('content-type') || '';
  const body = ct.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error((body && body.error) || `Something went wrong (${res.status}).`);
  return body;
};
let toastT;
const toast = t => { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (el.hidden = true), 3200); };
const when = t => new Date(t * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// ---------- state ----------
let schools = [], byId = new Map(), byName = new Map();
let list = [], cur = null, dirty = false, saving = null, lastRev = 0, nowSkew = 0, filter = '';
const vis = $('#vis');

const loadSchools = async () => {
  try { schools = await (await fetch('/tools/football/schools.json')).json(); } catch { schools = []; }
  byId = new Map(schools.map(s => [s.id, s]));
  byName = new Map(schools.map(s => [`${s.n} ${s.m}`.toLowerCase(), s]));
  $('#schools').innerHTML = schools.map(s => `<option value="${esc(s.n + ' ' + s.m)}">`).join('');
};
// Find a school from what was typed: exact name, its id ("price-carlisle-indians"), or words that only one school matches
const schoolFrom = v => {
  v = String(v || '').trim().toLowerCase(); if (!v) return null;
  const hit = byName.get(v) || byId.get(v) || byId.get(slugify(v)) || schools.find(s => s.n.toLowerCase() === v);
  if (hit) return hit;
  const words = v.split(/[^a-z0-9]+/).filter(Boolean);
  const found = schools.filter(s => { const hay = `${s.id} ${s.n} ${s.m} ${(s.k || []).join(' ')}`.toLowerCase(); return words.every(w => hay.includes(w)); });
  return found.length === 1 ? found[0] : null;
};
const fullName = id => { const s = byId.get(id); return s ? `${s.n} ${s.m}` : ''; };

// ---------- list ----------
const statusOf = a => a.status === 'published' && a.publish_at > (Date.now() / 1000 + nowSkew + 30) ? 'scheduled' : a.status;
async function loadList() {
  const r = await api('/api/admin/articles');
  list = r.articles; nowSkew = r.now - Date.now() / 1000;
  drawList();
}
function drawList() {
  const q = $('#find').value.trim().toLowerCase();
  const rows = list.filter(a => (!filter || statusOf(a) === filter) && (!q || a.title.toLowerCase().includes(q) || a.slug.includes(q)));
  $('#stories').innerHTML = rows.length ? rows.map(a => { const st = statusOf(a); return `<li><button data-id="${a.id}" aria-current="${cur && cur.id === a.id}"><b>${esc(a.title || 'Untitled')}</b><small><span class="st ${st}">${{ published: 'Live', scheduled: 'Scheduled', draft: 'Draft', unpublished: 'Taken down' }[st] || st}</span>${st === 'scheduled' ? when(a.publish_at) : 'Edited ' + when(a.updated_at)}${a.by_name ? ' · ' + esc(a.by_name) : ''}</small></button></li>`; }).join('') : '<li class="muted" style="padding:12px">No stories here yet.</li>';
}
$('#stories').addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (b) { open(+b.dataset.id); if (innerWidth <= 1100) toggleSide(false); } });
$('#find').addEventListener('input', drawList);
$$('.side-filter button').forEach(b => b.addEventListener('click', () => { filter = b.dataset.f; $$('.side-filter button').forEach(x => x.setAttribute('aria-pressed', x === b)); drawList(); }));
const toggleSide = show => { $('#side').hidden = !show; $('#listBtn').setAttribute('aria-expanded', show); };
$('#listBtn').addEventListener('click', () => toggleSide($('#side').hidden));

// ---------- editing surface ----------
const BLOCKS = 'figure, .stats, .pullquote, .callout, table, .table-wrap, .embed, .gallery, hr, .btn-link-wrap, [data-html]';
const blockName = el => el.matches('figure') ? 'Photo' : el.matches('.gallery') ? 'Gallery' : el.matches('.stats') ? 'Stats' : el.matches('.pullquote') ? 'Pull quote' : el.matches('.callout') ? 'Callout' : el.matches('.linescore') ? 'Line score' : el.matches('table, .table-wrap') ? 'Table' : el.matches('.embed') ? 'Video' : el.matches('hr') ? 'Divider' : el.matches('.btn-link-wrap') ? 'Button' : 'HTML';

// HTML going into the editor: template placeholders become real blocks, prompts get highlighted
function toVis(html) {
  const d = document.createElement('div'); d.innerHTML = html || '<p></p>';
  d.querySelectorAll('[data-block="linescore"]').forEach(el => el.outerHTML = linescoreHtml(['', '', '', ''], ['', '', '', '']));
  d.querySelectorAll('[data-block="gallery-empty"]').forEach(el => el.outerHTML = '<p class="ph">[Use Insert → Photo gallery to add the photos.]</p>');
  return d.innerHTML;
}
// HTML coming out of the editor: drop editor-only marks
function fromVis() {
  const d = vis.cloneNode(true);
  d.querySelectorAll('.lr-sel').forEach(el => el.classList.remove('lr-sel'));
  d.querySelectorAll('.ph').forEach(el => el.classList.remove('ph'));
  d.querySelectorAll('[class=""]').forEach(el => el.removeAttribute('class'));
  d.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
  let h = d.innerHTML.replace(/<p><br><\/p>\s*$/, '').replace(/&nbsp;/g, ' ').trim();
  return h;
}

let range = null;
document.addEventListener('selectionchange', () => { const s = getSelection(); if (s.rangeCount && vis.contains(s.anchorNode)) { range = s.getRangeAt(0).cloneRange(); syncFmt(); } });
const restore = () => { vis.focus(); if (range) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); } };
const topBlock = node => { while (node && node.parentNode !== vis) node = node.parentNode; return node && node.parentNode === vis ? node : null; };
function insertBlock(html) {
  const t = document.createElement('div'); t.innerHTML = html.trim();
  const nodes = [...t.childNodes];
  const at = range && vis.contains(range.startContainer) ? topBlock(range.startContainer) : null;
  const ref = at ? at.nextSibling : null;
  nodes.forEach(n => vis.insertBefore(n, ref));
  const last = nodes[nodes.length - 1];
  if (!last.nextSibling) vis.appendChild(Object.assign(document.createElement('p'), { innerHTML: '<br>' }));
  if (at && /^\s*$/.test(at.textContent) && at.matches('p') && !at.querySelector('img')) at.remove();
  changed(); last.scrollIntoView({ block: 'nearest' });
  return nodes.find(n => n.nodeType === 1);
}
const syncFmt = () => { const b = range && topBlock(range.startContainer); const tag = b && b.tagName ? b.tagName.toLowerCase() : 'p'; $('#blockFmt').value = ['h2', 'h3', 'blockquote'].includes(tag) ? tag : 'p'; };

$('.tb').addEventListener('mousedown', e => { if (e.target.closest('button[data-cmd]')) e.preventDefault(); });
$('.tb').addEventListener('click', e => {
  const b = e.target.closest('button[data-cmd]'); if (!b) return;
  restore();
  const c = b.dataset.cmd;
  if (c === 'link') return linkDialog();
  document.execCommand(c, false, null); changed();
});
$('#blockFmt').addEventListener('change', e => { restore(); document.execCommand('formatBlock', false, e.target.value); changed(); });

// paste: keep simple formatting only
const KEEP = new Set(['P', 'H2', 'H3', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'A', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'BR']);
function cleanPaste(html) {
  const d = new DOMParser().parseFromString(html, 'text/html').body;
  const walk = el => {
    [...el.childNodes].forEach(n => {
      if (n.nodeType === 3) return;
      if (n.nodeType !== 1) return n.remove();
      walk(n);
      if (/^H[1]$/.test(n.tagName)) { const h = document.createElement('h2'); h.append(...n.childNodes); return n.replaceWith(h); }
      if (/^H[4-6]$/.test(n.tagName)) { const h = document.createElement('h3'); h.append(...n.childNodes); return n.replaceWith(h); }
      if (n.tagName === 'DIV') { const p = document.createElement('p'); p.append(...n.childNodes); return n.replaceWith(p); }
      if (!KEEP.has(n.tagName)) return n.replaceWith(...n.childNodes);
      const href = n.tagName === 'A' && n.getAttribute('href');
      [...n.attributes].forEach(a => n.removeAttribute(a.name));
      if (href && /^(https?:|mailto:|\/)/.test(href)) n.setAttribute('href', href);
    });
  };
  walk(d); return d.innerHTML;
}
vis.addEventListener('paste', e => {
  const html = e.clipboardData.getData('text/html'), text = e.clipboardData.getData('text/plain');
  e.preventDefault();
  if (html) document.execCommand('insertHTML', false, cleanPaste(html));
  else document.execCommand('insertHTML', false, text.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join(''));
  changed();
});
vis.addEventListener('input', () => changed());
vis.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); linkDialog(); }
});

// block toolbar
let sel = null;
function pickBlock(el) {
  if (sel) sel.classList.remove('lr-sel');
  sel = el; const bar = $('#blockbar');
  if (!el) return (bar.hidden = true);
  el.classList.add('lr-sel');
  $('#bbName').textContent = blockName(el);
  const size = bar.querySelector('[data-b=size]');
  size.hidden = !el.matches('figure');
  if (el.matches('figure')) size.value = ['wide', 'left', 'right'].find(c => el.classList.contains(c)) || '';
  bar.querySelector('[data-b=edit]').hidden = el.matches('hr');
  bar.hidden = false;
  const top = el.offsetTop - bar.offsetHeight - 8;
  bar.style.top = Math.max(0, top) + 'px'; bar.style.left = Math.max(8, el.offsetLeft) + 'px';
}
vis.addEventListener('click', e => {
  if (e.target.closest('a') && (e.ctrlKey || e.metaKey)) return window.open(e.target.closest('a').href, '_blank', 'noopener');
  const b = e.target.closest(BLOCKS); pickBlock(b && vis.contains(b) ? (topBlock(b) || b) : null);
});
vis.addEventListener('dblclick', e => { const b = e.target.closest(BLOCKS); if (b) editBlock(topBlock(b) || b); });
$('#blockbar').addEventListener('mousedown', e => { if (e.target.tagName === 'BUTTON') e.preventDefault(); });
$('#blockbar').addEventListener('click', e => {
  const a = e.target.dataset.b; if (!a || !sel) return;
  if (a === 'up' && sel.previousElementSibling) sel.previousElementSibling.before(sel);
  if (a === 'down' && sel.nextElementSibling) sel.nextElementSibling.after(sel);
  if (a === 'remove') { const s = sel; pickBlock(null); s.remove(); }
  if (a === 'edit') return editBlock(sel);
  changed(); if (sel) pickBlock(sel);
});
$('#blockbar [data-b=size]').addEventListener('change', e => { sel.classList.remove('wide', 'left', 'right'); if (e.target.value) sel.classList.add(e.target.value); changed(); pickBlock(sel); });

// ---------- dialogs ----------
function dialog(title, body, acts) {
  return new Promise(resolve => {
    const d = $('#dlg');
    $('#dlgTitle').textContent = title; $('#dlgBody').innerHTML = body; $('#dlgMsg').textContent = ''; $('#dlgMsg').className = 'msg';
    $('#dlgActs').innerHTML = acts.map((a, i) => `<button class="ed-btn${a.ghost ? ' ghost' : ''}${a.bad ? ' bad' : ''}" value="${i}" ${a.default ? 'data-default' : ''}>${esc(a.label)}</button>`).join('');
    const done = async e => {
      const b = e.target.closest('button[value]'); if (!b) return;
      e.preventDefault();
      const act = acts[+b.value];
      if (act.run) { try { const r = await act.run(d); if (r === false) return; resolve(r === undefined ? act.value ?? true : r); } catch (err) { $('#dlgMsg').textContent = err.message; $('#dlgMsg').className = 'msg bad'; return; } }
      else resolve(act.value ?? null);
      d.close(); $('#dlgActs').removeEventListener('click', done);
    };
    $('#dlgActs').addEventListener('click', done);
    // a close event from the previous dialog can arrive after this one opened: ignore it while open
    d.onclose = () => { if (d.open) return; resolve(null); $('#dlgActs').removeEventListener('click', done); };
    d.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); const def = d.querySelector('[data-default]'); if (def) def.click(); } };
    d.showModal();
    const f = $('#dlgBody').querySelector('input,textarea,select'); if (f) f.focus();
  });
}
const val = id => ($('#dlgBody').querySelector('#' + id) || {}).value || '';

async function linkDialog() {
  const s = getSelection(); const a = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentNode).closest('a');
  const r = range;
  const url = await dialog('Link', `<label>Address<input id="lnk" value="${esc(a ? a.getAttribute('href') : '')}" placeholder="https://… or /schools/…"></label><label class="check"><input type="checkbox" id="lnkNew" ${a && a.target === '_blank' ? 'checked' : ''}> Open in a new tab</label>`,
    [{ label: 'Cancel', ghost: true }, { label: 'Add link', default: true, run: () => { const v = val('lnk').trim(); if (!/^(https?:\/\/|\/|mailto:|#)/.test(v)) throw new Error('Start the address with https://, / or mailto:'); return { v, nw: $('#lnkNew').checked }; } }]);
  if (!url) return;
  range = r; restore();
  if (a) { a.href = url.v; } else if (s.isCollapsed) document.execCommand('insertHTML', false, `<a href="${esc(url.v)}">${esc(url.v)}</a>`); else document.execCommand('createLink', false, url.v);
  const link = getSelection().anchorNode && (getSelection().anchorNode.parentNode || {}).closest && getSelection().anchorNode.parentNode.closest('a');
  const target = a || link; if (target) { if (url.nw) { target.target = '_blank'; target.rel = 'noopener'; } else { target.removeAttribute('target'); target.removeAttribute('rel'); } }
  changed();
}

// ---------- photos ----------
const credits = () => { try { return JSON.parse(store.get('lr-ed-credits') || '[]'); } catch { return []; } };
const rememberCredit = c => { if (!c) return; const l = [c, ...credits().filter(x => x !== c)].slice(0, 12); store.set('lr-ed-credits', JSON.stringify(l)); $('#credits').innerHTML = l.map(x => `<option value="${esc(x)}">`).join(''); };
const toWebp = (img, w) => new Promise(res => {
  const scale = Math.min(1, w / img.naturalWidth), c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
  c.toBlob(b => { const r = new FileReader(); r.onload = () => res({ data: r.result, w: c.width, h: c.height, type: b.type }); r.readAsDataURL(b); }, 'image/webp', 0.82);
});
async function upload(file, meta = {}) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`Couldn't read ${file.name}.`)); i.src = url; });
  const big = await toWebp(img, 1600), small = await toWebp(img, 800);
  URL.revokeObjectURL(url);
  if (big.type !== 'image/webp') throw new Error("This browser can't make WebP photos. Try Chrome, Edge or Firefox.");
  return api('/api/admin/media', 'POST', { big: big.data, small: small.data, w: big.w, h: big.h, name: file.name, alt: meta.alt || '', credit: meta.credit || '', articleId: cur && cur.id });
}
const pickFiles = multiple => new Promise(res => { const f = $('#fileIn'); f.multiple = multiple; f.value = ''; f.onchange = () => res([...f.files]); f.click(); });
// Choose photos: upload new ones or pick from the library. Resolves to [{src, small, alt, credit}]
async function choosePhotos(multiple, title = 'Choose a photo') {
  let lib = []; try { lib = (await api('/api/admin/media')).media; } catch {}
  const picked = new Set();
  const body = `<p class="muted">Upload from your device (resized and converted to WebP in your browser) or pick from photos already uploaded.</p>
    <button type="button" class="ed-btn" id="upBtn">Upload ${multiple ? 'photos' : 'a photo'}</button> <span class="muted" id="upNote"></span>
    <label>Photographer for new uploads<input id="upCredit" list="credits" value="${esc(credits()[0] || '')}"></label>
    ${lib.length ? `<h3 style="margin-top:20px">Library</h3><div class="lib">${lib.map(m => `<button type="button" data-id="${m.id}" aria-pressed="false" title="${esc(m.alt || m.name)}"><img src="${m.small}" alt="${esc(m.alt)}" loading="lazy"></button>`).join('')}</div>` : ''}`;
  let uploaded = [];
  const p = dialog(title, body, [{ label: 'Cancel', ghost: true }, { label: multiple ? 'Use selected' : 'Use photo', default: true, run: () => { const out = [...uploaded, ...lib.filter(m => picked.has(m.id))]; if (!out.length) throw new Error('Upload or pick a photo first.'); return out; } }]);
  const libEl = $('#dlgBody .lib');
  if (libEl) libEl.addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (!b) return; const id = +b.dataset.id; if (!multiple) { picked.clear(); libEl.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', 'false')); } picked.has(id) ? picked.delete(id) : picked.add(id); b.setAttribute('aria-pressed', picked.has(id)); });
  $('#upBtn').addEventListener('click', async () => {
    const files = await pickFiles(multiple); if (!files.length) return;
    const credit = $('#upCredit').value.trim(); rememberCredit(credit);
    for (const [i, f] of files.entries()) {
      $('#upNote').textContent = `Uploading ${i + 1} of ${files.length}…`;
      try { const r = await upload(f, { credit }); uploaded.push({ ...r, alt: '', credit }); } catch (err) { $('#dlgMsg').textContent = err.message; $('#dlgMsg').className = 'msg bad'; }
    }
    $('#upNote').textContent = `${uploaded.length} uploaded. ${multiple ? 'Pick more or click Use selected.' : ''}`;
    if (!multiple && uploaded.length) $('#dlgActs [data-default]').click();
  });
  const out = await p;
  return out ? out.map(m => ({ src: m.src, small: m.small, alt: m.alt || '', credit: m.credit || credits()[0] || '' })) : null;
}
const figureHtml = (m, o = {}) => `<figure class="photo${o.size ? ' ' + o.size : ''}"><img src="${esc(m.src)}" srcset="${esc(m.small)} 800w, ${esc(m.src)} 1600w" sizes="(max-width: 760px) 100vw, 980px" alt="${esc(o.alt ?? m.alt)}" loading="lazy" decoding="async">${o.caption || o.credit ? `<figcaption>${esc(o.caption || '')}${o.credit ? ` <span class="credit">Photo: ${esc(o.credit)}</span>` : ''}</figcaption>` : ''}</figure>`;
async function photoDetails(m, o = {}) {
  return dialog('Photo details', `<img src="${esc(m.small || m.src)}" alt="" style="width:100%;max-height:240px;object-fit:contain;background:#000">
    <label>Describe the photo (for screen readers and search)<input id="pAlt" value="${esc(o.alt ?? m.alt ?? '')}" placeholder="#7 Max Renfro breaks a tackle along the sideline"></label>
    <label>Caption<input id="pCap" value="${esc(o.caption || '')}"></label>
    <label>Photographer<input id="pCredit" list="credits" value="${esc(o.credit ?? m.credit ?? '')}"></label>
    <label>Size<select id="pSize"><option value="">Column width</option><option value="wide" ${o.size === 'wide' ? 'selected' : ''}>Wide</option><option value="left" ${o.size === 'left' ? 'selected' : ''}>Left, text wraps</option><option value="right" ${o.size === 'right' ? 'selected' : ''}>Right, text wraps</option></select></label>`,
    [{ label: 'Cancel', ghost: true }, { label: 'Done', default: true, run: () => { rememberCredit(val('pCredit').trim()); return { alt: val('pAlt').trim(), caption: val('pCap').trim(), credit: val('pCredit').trim(), size: val('pSize') }; } }]);
}

// ---------- blocks ----------
function linescoreHtml(a, b) {
  const g = gameNow(); const n = Math.max(a.length, b.length, 4);
  const team = id => { const s = byId.get(id); return s ? `<span class="tn"><img src="/logos/schools/${esc(s.logo)}" alt="">${esc(s.n)}</span>` : ''; };
  const tot = q => q.reduce((t, x) => t + (parseInt(x, 10) || 0), 0);
  const ta = g ? team(g.teams[0]) : '[Team]', tb = g ? team(g.teams[1]) : '[Team]';
  const sa = g && g.scores ? g.scores[0] : tot(a), sb = g && g.scores ? g.scores[1] : tot(b);
  return `<table class="linescore" data-a="${esc(a.join(','))}" data-b="${esc(b.join(','))}"><thead><tr><th>Team</th>${Array.from({ length: n }, (_, i) => `<th>${i < 4 ? 'Q' + (i + 1) : i === 4 ? 'OT' : 'OT' + (i - 3)}</th>`).join('')}<th>T</th></tr></thead><tbody><tr><td>${ta}</td>${Array.from({ length: n }, (_, i) => `<td>${esc(a[i] ?? '')}</td>`).join('')}<td>${sa}</td></tr><tr><td>${tb}</td>${Array.from({ length: n }, (_, i) => `<td>${esc(b[i] ?? '')}</td>`).join('')}<td>${sb}</td></tr></tbody></table>`;
}
async function linescoreDialog(el) {
  const a = el ? (el.dataset.a || '').split(',') : ['', '', '', ''], b = el ? (el.dataset.b || '').split(',') : ['', '', '', ''];
  const g = gameNow();
  if (!g) toast('Set the two teams under Details → Game so the line score shows their names and logos.');
  const row = (k, q, name) => `<div class="qgrid"><b style="padding-bottom:12px">${esc(name)}</b>${[0, 1, 2, 3, 4].map(i => `<label>${i < 4 ? 'Q' + (i + 1) : 'OT'}<input id="${k}${i}" inputmode="numeric" maxlength="3" value="${esc(q[i] || '')}"></label>`).join('')}</div>`;
  const r = await dialog('Line score', row('qa', a, g ? fullName(g.teams[0]) : 'First team') + row('qb', b, g ? fullName(g.teams[1]) : 'Second team') + '<p class="muted">Leave OT empty if there was no overtime. Totals come from the game score under Details.</p>',
    [{ label: 'Cancel', ghost: true }, { label: el ? 'Update' : 'Insert', default: true, run: () => { const qa = [0, 1, 2, 3, 4].map(i => val('qa' + i).trim()), qb = [0, 1, 2, 3, 4].map(i => val('qb' + i).trim()); const ot = qa[4] || qb[4]; return { a: ot ? qa : qa.slice(0, 4), b: ot ? qb : qb.slice(0, 4) }; } }]);
  if (!r) return;
  if (el) { el.outerHTML = linescoreHtml(r.a, r.b); changed(); } else insertBlock(linescoreHtml(r.a, r.b));
}
async function statsDialog(el) {
  const items = el ? [...el.querySelectorAll('.stat')].map(s => [s.querySelector('b')?.textContent || '', s.querySelector('span')?.textContent || '']) : [['', ''], ['', ''], ['', '']];
  while (items.length < 6) items.push(['', '']);
  const r = await dialog('Stat boxes', `<p class="muted">Big number and a label. Leave rows empty to skip them.</p>${items.map((it, i) => `<div class="grid2" style="grid-template-columns:1fr 2fr"><label>Number<input id="sn${i}" value="${esc(it[0])}" placeholder="312"></label><label>Label<input id="sl${i}" value="${esc(it[1])}" placeholder="Rushing yards"></label></div>`).join('')}`,
    [{ label: 'Cancel', ghost: true }, { label: el ? 'Update' : 'Insert', default: true, run: () => items.map((_, i) => [val('sn' + i).trim(), val('sl' + i).trim()]).filter(x => x[0] || x[1]) }]);
  if (!r || !r.length) return;
  const html = `<div class="stats">${r.map(([n, l]) => `<div class="stat"><b>${esc(n)}</b><span>${esc(l)}</span></div>`).join('')}</div>`;
  if (el) { el.outerHTML = html; changed(); } else insertBlock(html);
}
async function quoteDialog(el) {
  const q = el ? el.childNodes[0]?.textContent || '' : '', by = el ? el.querySelector('cite')?.textContent || '' : '';
  const r = await dialog('Pull quote', `<label>Quote<textarea id="qq" rows="3">${esc(q)}</textarea></label><label>Who said it<input id="qb" value="${esc(by)}" placeholder="Name, role"></label>`,
    [{ label: 'Cancel', ghost: true }, { label: el ? 'Update' : 'Insert', default: true, run: () => { if (!val('qq').trim()) throw new Error('Add the quote.'); return { q: val('qq').trim(), by: val('qb').trim() }; } }]);
  if (!r) return;
  const html = `<blockquote class="pullquote">${esc(r.q)}${r.by ? `<cite>${esc(r.by)}</cite>` : ''}</blockquote>`;
  if (el) { el.outerHTML = html; changed(); } else insertBlock(html);
}
async function calloutDialog(el) {
  const t = el ? el.querySelector('b')?.textContent || '' : '', body = el ? [...el.children].filter(c => c.tagName !== 'B').map(c => c.textContent).join('\n\n') : '';
  const r = await dialog('Callout box', `<label>Title<input id="ct" value="${esc(t)}" placeholder="Up next"></label><label>Text<textarea id="cb" rows="4">${esc(body)}</textarea></label>`,
    [{ label: 'Cancel', ghost: true }, { label: el ? 'Update' : 'Insert', default: true, run: () => ({ t: val('ct').trim(), b: val('cb').trim() }) }]);
  if (!r) return;
  const html = `<div class="callout">${r.t ? `<b>${esc(r.t)}</b>` : ''}${r.b.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</div>`;
  if (el) { el.outerHTML = html; changed(); } else insertBlock(html);
}
async function tableDialog(el) {
  const t = el && (el.matches('table') ? el : el.querySelector('table'));
  const rows = t ? [...t.rows].map(r => [...r.cells].map(c => c.textContent.trim()).join(' | ')).join('\n') : 'Player | Pos. | Class\nName | QB | Sr.';
  const r = await dialog('Table', `<p class="muted">One row per line, cells split with |. The first line is the header.</p><textarea id="tt" class="code" style="min-height:200px">${esc(rows)}</textarea>`,
    [{ label: 'Cancel', ghost: true }, { label: el ? 'Update' : 'Insert', default: true, run: () => val('tt').split('\n').map(l => l.split('|').map(c => c.trim())).filter(r => r.some(Boolean)) }]);
  if (!r || !r.length) return;
  const html = `<div class="table-wrap"><table><thead><tr>${r[0].map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.slice(1).map(row => `<tr>${row.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  if (el) { el.outerHTML = html; changed(); } else insertBlock(html);
}
const embedUrl = u => {
  u = u.trim(); let m;
  if ((m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/))([\w-]{11})/))) { const t = (u.match(/[?&]t=(\d+)/) || [])[1]; return `https://www.youtube-nocookie.com/embed/${m[1]}${t ? '?start=' + t : ''}`; }
  if ((m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/))) return `https://player.vimeo.com/video/${m[1]}`;
  if ((m = u.match(/open\.spotify\.com\/(?:embed\/)?(track|episode|show|playlist|album)\/(\w+)/))) return `https://open.spotify.com/embed/${m[1]}/${m[2]}`;
  if (/^https:\/\/www\.hudl\.com\/embed/.test(u) || /^https:\/\/www\.google\.com\/maps\/embed/.test(u) || /^https:\/\/w\.soundcloud\.com\/player/.test(u)) return u;
  if ((m = u.match(/src="([^"]+)"/))) return embedUrl(m[1]);
  return null;
};
async function videoDialog(el) {
  const cur0 = el ? el.querySelector('iframe')?.src || '' : '';
  const r = await dialog('Video or map', `<label>Link or embed code<input id="vu" value="${esc(cur0)}" placeholder="https://youtu.be/…"></label><p class="muted">Works with YouTube, Vimeo, Hudl embeds, Spotify, SoundCloud and Google Maps embeds (Share → Embed a map → copy HTML).</p>`,
    [{ label: 'Cancel', ghost: true }, { label: el ? 'Update' : 'Insert', default: true, run: () => { const u = embedUrl(val('vu')); if (!u) throw new Error("That link isn't one of the supported players."); return u; } }]);
  if (!r) return;
  const html = `<div class="embed"><iframe src="${esc(r)}" loading="lazy" allowfullscreen title="Embedded video"></iframe></div>`;
  if (el) { el.outerHTML = html; changed(); } else insertBlock(html);
}
async function buttonDialog(el) {
  const a = el && el.querySelector('a');
  const r = await dialog('Button link', `<label>Button text<input id="bt" value="${esc(a ? a.textContent : '')}" placeholder="Full schedule"></label><label>Address<input id="bu" value="${esc(a ? a.getAttribute('href') : '')}" placeholder="https://… or /schools/…"></label>`,
    [{ label: 'Cancel', ghost: true }, { label: el ? 'Update' : 'Insert', default: true, run: () => { if (!val('bt').trim() || !/^(https?:\/\/|\/)/.test(val('bu').trim())) throw new Error('Add the text and an address starting with https:// or /.'); return { t: val('bt').trim(), u: val('bu').trim() }; } }]);
  if (!r) return;
  const html = `<p class="btn-link-wrap"><a class="btn-link" href="${esc(r.u)}">${esc(r.t)}</a></p>`;
  if (el) { el.outerHTML = html; changed(); } else insertBlock(html);
}
async function htmlDialog(el) {
  const r = await dialog('HTML snippet', `<p class="muted">Any HTML. Scripts and outside embeds are removed when saved; use the CSS tab for styles.</p><textarea id="hs" class="code" style="min-height:220px">${esc(el ? el.innerHTML : '')}</textarea>`,
    [{ label: 'Cancel', ghost: true }, { label: el ? 'Update' : 'Insert', default: true, run: () => val('hs') }]);
  if (r == null) return;
  const html = `<div data-html>${r}</div>`;
  if (el) { el.outerHTML = html; changed(); } else insertBlock(html);
}
async function galleryDialog(el) {
  const items = el ? [...el.querySelectorAll('a.g-item')].map(a => ({ src: a.getAttribute('href'), small: a.querySelector('img').getAttribute('src'), alt: a.querySelector('img').alt })) : [];
  const credEl = el && el.nextElementSibling && el.nextElementSibling.matches('.gallery-credit') ? el.nextElementSibling : null;
  let credit = credEl ? credEl.textContent.replace(/^Photos:\s*/, '') : credits()[0] || '';
  if (!el) { const ph = await choosePhotos(true, 'Photos for the gallery'); if (!ph) return; items.push(...ph); credit = ph[0].credit || credit; }
  for (;;) {
    let more = false;
    const body = () => `<p class="muted">Describe each photo; use the arrows to reorder.</p><button type="button" class="ed-btn ghost" id="gAdd">Add photos</button>
      <div id="gList">${items.map((m, i) => `<div class="grid2" style="grid-template-columns:90px 1fr auto;align-items:center;gap:10px;margin-top:8px"><img src="${esc(m.small)}" alt="" style="width:90px;aspect-ratio:1;object-fit:cover"><input id="ga${i}" value="${esc(m.alt)}" placeholder="What it shows" aria-label="Photo ${i + 1} description"><span><button type="button" class="ed-btn ghost" data-mv="${i}" title="Move up" aria-label="Move photo ${i + 1} up">&uarr;</button> <button type="button" class="ed-btn ghost" data-rm="${i}" title="Remove" aria-label="Remove photo ${i + 1}">&times;</button></span></div>`).join('')}</div>
      <label>Photographer<input id="gc" list="credits" value="${esc(credit)}"></label>`;
    const grab = () => { items.forEach((m, i) => { const f = $('#ga' + i); if (f) m.alt = f.value; }); const c = $('#gc'); if (c) credit = c.value.trim(); };
    const p = dialog('Photo gallery', body(), [{ label: 'Cancel', ghost: true }, { label: el ? 'Update' : 'Insert', default: true, run: () => { grab(); if (!items.length) throw new Error('Add some photos.'); return true; } }]);
    const wire = () => {
      $('#gAdd').onclick = () => { grab(); more = true; $('#dlg').close(); };
      $('#gList').onclick = e => { const mv = e.target.closest('[data-mv]'), rm = e.target.closest('[data-rm]'); if (!mv && !rm) return; grab(); if (mv && +mv.dataset.mv > 0) { const i = +mv.dataset.mv; [items[i - 1], items[i]] = [items[i], items[i - 1]]; } if (rm) items.splice(+rm.dataset.rm, 1); $('#dlgBody').innerHTML = body(); wire(); };
    };
    wire();
    const r = await p;
    if (more) { const ph = await choosePhotos(true, 'More photos'); if (ph) items.push(...ph); continue; }
    if (!r) return;
    rememberCredit(credit);
    const html = galleryHtml(items, credit);
    if (el) { if (credEl) credEl.remove(); el.outerHTML = html; changed(); } else insertBlock(html);
    return;
  }
}
const galleryHtml = (items, credit) => `<div class="gallery">${items.map(m => `<a href="${esc(m.src)}" class="g-item"><img src="${esc(m.small)}" alt="${esc(m.alt)}" loading="lazy" decoding="async"></a>`).join('')}</div>${credit ? `<p class="gallery-credit">Photos: ${esc(credit)}</p>` : ''}`;
async function photoInsert() {
  const ph = await choosePhotos(false); if (!ph) return;
  const o = await photoDetails(ph[0], { credit: ph[0].credit }); if (!o) return;
  insertBlock(figureHtml(ph[0], o));
}
async function editPhoto(fig) {
  const img = fig.querySelector('img'); const cap = fig.querySelector('figcaption');
  const credit = cap && cap.querySelector('.credit') ? cap.querySelector('.credit').textContent.replace(/^Photo:\s*/, '') : '';
  const caption = cap ? [...cap.childNodes].filter(n => !(n.classList && n.classList.contains('credit'))).map(n => n.textContent).join('').trim() : '';
  const m = { src: img.getAttribute('src'), small: (img.getAttribute('srcset') || '').split(' ')[0] || img.getAttribute('src'), alt: img.alt };
  const o = await photoDetails(m, { alt: img.alt, caption, credit, size: ['wide', 'left', 'right'].find(c => fig.classList.contains(c)) || '' });
  if (!o) return; fig.outerHTML = figureHtml(m, o); changed();
}
function editBlock(el) {
  if (el.matches('figure')) return editPhoto(el);
  if (el.matches('.gallery')) return galleryDialog(el);
  if (el.matches('.stats')) return statsDialog(el);
  if (el.matches('.pullquote')) return quoteDialog(el);
  if (el.matches('.callout')) return calloutDialog(el);
  if (el.matches('.linescore')) return linescoreDialog(el);
  if (el.matches('table, .table-wrap')) return tableDialog(el);
  if (el.matches('.embed')) return videoDialog(el);
  if (el.matches('.btn-link-wrap')) return buttonDialog(el);
  if (el.matches('[data-html]')) return htmlDialog(el);
}
const INSERT = { photo: photoInsert, gallery: () => galleryDialog(null), stats: () => statsDialog(null), pullquote: () => quoteDialog(null), linescore: () => linescoreDialog(null), callout: () => calloutDialog(null), table: () => tableDialog(null), video: () => videoDialog(null), button: () => buttonDialog(null), divider: () => insertBlock('<hr>'), html: () => htmlDialog(null) };

// popup menus
function menu(btn, pop) {
  btn.addEventListener('click', e => { e.stopPropagation(); const open = pop.hidden; $$('.ed-pop').forEach(p => (p.hidden = true)); $$('[aria-haspopup]').forEach(b => b.setAttribute('aria-expanded', 'false')); pop.hidden = !open; btn.setAttribute('aria-expanded', open); });
}
menu($('#insBtn'), $('#insPop')); menu($('#moreBtn'), $('#morePop'));
document.addEventListener('click', () => { $$('.ed-pop').forEach(p => (p.hidden = true)); $$('[aria-haspopup]').forEach(b => b.setAttribute('aria-expanded', 'false')); });
$('#insBtn').addEventListener('mousedown', e => e.preventDefault());
$('#insPop').addEventListener('mousedown', e => e.preventDefault());
$('#insPop').addEventListener('click', e => { const b = e.target.closest('[data-ins]'); if (b) INSERT[b.dataset.ins](); });

// ---------- tabs ----------
let tab = 'write';
function showTab(t) {
  if (tab === 'html' && t !== 'html') { vis.innerHTML = toVis($('#htmlSrc').value); }
  if (t === 'html') $('#htmlSrc').value = pretty(fromVis());
  tab = t;
  $$('.ed-tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  $$('.tabp').forEach(p => (p.hidden = p.dataset.p !== t));
  $('#shell').classList.toggle('show-prev', t === 'preview');
  if (t === 'preview') preview(true);
  if (t === 'look') { teamColorOptions(); pageColorOptions(); }
}
$$('.ed-tabs [data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
const pretty = h => h.replace(/>\s*(<(p|h2|h3|ul|ol|li|figure|div|blockquote|table|thead|tbody|tr|hr|figcaption)\b)/g, '>\n$1').replace(/(<\/(p|h2|h3|ul|ol|figure|div|blockquote|table)>)(?!\n)/g, '$1\n').replace(/\n{2,}/g, '\n').trim();
$('#htmlSrc').addEventListener('input', () => changed());
$('#cssSrc').addEventListener('input', () => changed());
$$('.snips [data-css]').forEach(b => b.addEventListener('click', () => { const t = $('#cssSrc'); t.value = (t.value.trim() ? t.value.trim() + '\n' : '') + b.dataset.css; changed(); }));
$$('#htmlSrc, #cssSrc').forEach(t => t.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); const s = t.selectionStart; t.setRangeText('  ', s, t.selectionEnd, 'end'); changed(); } }));

// ---------- sport, season, week, round (mirrors src/story-paths.js) ----------
const SPAN = ['basketball', 'soccer'], FALL = ['football', 'volleyball'];
function defaultSeason(sport) {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth() + 1;
  if (SPAN.includes(sport)) { const st = m >= 7 ? y : y - 1; return `${st}-${String((st + 1) % 100).padStart(2, '0')}`; }
  return String(FALL.includes(sport) && m <= 2 ? y - 1 : y);
}
const seasonNow = () => (/^\d{4}(-\d{2})?$/.test($('#season').value.trim()) ? $('#season').value.trim() : defaultSeason($('#sport').value));
const storyPath = () => `/${$('#sport').value}/${seasonNow()}/${$('#slug').value || (cur && cur.slug)}/`;
const drawBase = () => { $('#slugBase').textContent = `pines.loveridden.com/${$('#sport').value}/${seasonNow()}/`; };
$('#week').insertAdjacentHTML('beforeend', Array.from({ length: 16 }, (_, i) => `<option value="${i}">Week ${i}</option>`).join(''));
$('#sport').addEventListener('change', () => { if (!cur || !cur.published_at) $('#season').value = defaultSeason($('#sport').value); drawBase(); changed(); });
$('#season').addEventListener('input', () => { drawBase(); changed(); });
$('#week').addEventListener('change', () => { if ($('#week').value) $('#round').value = ''; changed(); });
$('#round').addEventListener('change', () => { if ($('#round').value) $('#week').value = ''; changed(); });

// ---------- details ----------
let teams = [];
function drawTeams() {
  $('#teamChips').innerHTML = teams.map(id => { const s = byId.get(id); return s ? `<span class="chip"><img src="/logos/schools/${esc(s.logo)}" alt="">${esc(s.n)} ${esc(s.m)}<button type="button" data-rm="${esc(id)}" aria-label="Remove ${esc(s.n)}">&times;</button></span>` : ''; }).join('') || '<span class="muted">No schools tagged.</span>';
}
$('#teamChips').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { teams = teams.filter(t => t !== b.dataset.rm); drawTeams(); changed(); } });
$('#teamFind').addEventListener('change', e => { const s = schoolFrom(e.target.value); if (s && !teams.includes(s.id)) { teams.push(s.id); drawTeams(); changed(); } if (!s && e.target.value) toast(`No school matches "${e.target.value.trim()}". Pick one from the list.`); else e.target.value = ''; });
const gameNow = () => {
  if (!$('#hasGame').checked) return null;
  const a = schoolFrom($('#gA').value), b = schoolFrom($('#gB').value);
  if (!a || !b) return null;
  const sa = parseInt($('#sA').value, 10), sb = parseInt($('#sB').value, 10);
  return { teams: [a.id, b.id], scores: $('#noScore').checked || isNaN(sa) || isNaN(sb) ? null : [sa, sb], status: $('#gStatus').value.trim() || ($('#noScore').checked ? '' : 'Final') };
};
$('#hasGame').addEventListener('change', () => { $('#gameBox').hidden = !$('#hasGame').checked; changed(); });
$('#noScore').addEventListener('change', () => { $('#sA').disabled = $('#sB').disabled = $('#noScore').checked; changed(); });
['#gA', '#gB'].forEach(s => $(s).addEventListener('change', () => {
  const sc = schoolFrom($(s).value);
  if (sc) { $(s).value = `${sc.n} ${sc.m}`; if (!teams.includes(sc.id)) { teams.push(sc.id); drawTeams(); } }
  else if ($(s).value.trim()) toast(`No school matches "${$(s).value.trim()}". Pick one from the list.`);
  changed();
}));
['#label', '#district', '#author', '#seoTitle', '#sA', '#sB', '#gStatus', '#leadAlt', '#leadCap', '#leadCredit', '#leadFocus', '#stWidth', '#stHead', '#stPhoto', '#stAccent'].forEach(s => $(s).addEventListener('input', () => changed()));
['#featured', '#hideDate', '#stDrop', '#stAccentOn'].forEach(s => $(s).addEventListener('change', () => changed()));
$('#stAccent').addEventListener('input', () => { $('#stAccentOn').checked = true; });
$('#title').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); vis.focus(); } });
$('#title').addEventListener('input', () => { fit($('#title')); $('#title').value = $('#title').value.replace(/\n/g, ' '); changed(); if (cur && !cur.published_at && cur.autoSlug) $('#slug').value = slugify($('#title').value); });
$('#slug').addEventListener('input', () => { cur.autoSlug = false; changed(); });
$('#summary').addEventListener('input', () => { fit($('#summary')); changed(); });
const fit = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
const slugify = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
// Page colors: the whole story page takes a team's basic color (same 11 colors as PINES school pages)
const PAGE_COLORS = { red: 'red', maroon: 'maroon', orange: 'orange', gold: 'gold', green: 'green', teal: 'teal', lightblue: 'light blue', royal: 'royal blue', navy: 'navy', purple: 'purple', black: 'black' };
function colorOf(s) {
  if (!s) return '';
  const hsl = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; if (mx === mn) return [0, 0, l]; const d = mx - mn, sat = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, sat, l]; };
  const neutral = c => { const [, sa, l] = hsl(c); return sa < .2 || l > .9 || l < .1; };
  const c = s.p && !neutral(s.p) ? s.p : s.s && !neutral(s.s) ? s.s : null; if (!c) return 'black';
  const [h, , l] = hsl(c);
  if (h >= 345 || h < 15) return l < .33 ? 'maroon' : 'red'; if (h < 40) return l < .3 ? 'maroon' : 'orange'; if (h < 68) return 'gold'; if (h < 165) return 'green'; if (h < 192) return 'teal';
  if (h < 250) return l < .28 ? 'navy' : (l > .55 || (h < 205 && l > .4)) ? 'lightblue' : 'royal'; if (h < 320) return 'purple'; return l > .6 ? 'purple' : l < .45 ? 'maroon' : 'red';
}
function pageColorOptions(keep) {
  const ids = [...new Set([...teams, ...((gameNow() || { teams: [] }).teams)])];
  const v = keep ?? $('#stTeam').value;
  const first = byId.get(teams[0] || (gameNow() || { teams: [] }).teams[0]);
  $('#stTeam').innerHTML = `<option value="">Automatic: ${first ? `${esc(first.n)} (${PAGE_COLORS[colorOf(first)]})` : 'PINES green until a team is tagged'}</option><option value="none">PINES green</option>` +
    ids.map(id => { const s = byId.get(id); return s ? `<option value="${esc(id)}">${esc(s.n)} (${PAGE_COLORS[colorOf(s)]})</option>` : ''; }).join('');
  $('#stTeam').value = [...$('#stTeam').options].some(o => o.value === v) ? v : '';
}
$('#stTeam').addEventListener('change', () => changed());

function teamColorOptions() {
  const ids = [...new Set([...(gameNow() || { teams: [] }).teams, ...teams])];
  $('#stTeamColor').innerHTML = '<option value="">Pick a tagged team\'s color</option>' + ids.flatMap(id => { const s = byId.get(id); if (!s) return []; const hex = c => '#' + c.map(x => x.toString(16).padStart(2, '0')).join(''); return [s.p && `<option value="${hex(s.p)}">${esc(s.n)}: main</option>`, s.s && `<option value="${hex(s.s)}">${esc(s.n)}: second</option>`].filter(Boolean); }).join('');
}
$('#stTeamColor').addEventListener('change', e => { if (e.target.value) { $('#stAccent').value = e.target.value; $('#stAccentOn').checked = true; changed(); } });

let lead = null;
let medium = ''; // the hand-edited Medium copy; empty means it's rebuilt from the story each time
function drawLead() {
  $('#leadImg').hidden = !lead; $('#leadClear').hidden = !lead;
  if (lead) { $('#leadImg').src = lead.src.startsWith('/images/') ? 'https://pines.loveridden.com' + lead.src : lead.src.replace('.webp', '-800.webp'); }
  $('#leadPick').textContent = lead ? 'Change photo' : 'Choose photo';
}
$('#leadPick').addEventListener('click', async () => { const ph = await choosePhotos(false, 'Lead photo'); if (!ph) return; lead = { src: ph[0].src }; if (!$('#leadCredit').value) $('#leadCredit').value = ph[0].credit; if (!$('#leadAlt').value && ph[0].alt) $('#leadAlt').value = ph[0].alt; drawLead(); changed(); });
$('#leadClear').addEventListener('click', () => { lead = null; drawLead(); changed(); });

// gather everything the server stores
function gather() {
  const html = tab === 'html' ? $('#htmlSrc').value : fromVis();
  return {
    title: $('#title').value.trim(), slug: $('#slug').value.trim(), html, css: $('#cssSrc').value,
    data: {
      label: $('#label').value.trim(), district: $('#district').value.trim(), summary: $('#summary').value.trim(), author: $('#author').value.trim(), seoTitle: $('#seoTitle').value.trim(),
      sport: $('#sport').value, season: seasonNow(), week: $('#week').value === '' ? null : +$('#week').value, round: $('#round').value,
      teams, featured: $('#featured').checked, hideDate: $('#hideDate').checked, game: gameNow(), template: cur ? cur.data.template || '' : '',
      image: lead ? { src: lead.src, alt: $('#leadAlt').value.trim(), caption: $('#leadCap').value.trim(), credit: $('#leadCredit').value.trim(), focus: $('#leadFocus').value } : null,
      theme: $('#stTeam').value, medium,
      style: { width: $('#stWidth').value, headline: $('#stHead').value, photo: $('#stPhoto').value, dropcap: $('#stDrop').checked, accent: $('#stAccentOn').checked ? $('#stAccent').value : '' },
    },
  };
}
function fill(a) {
  cur = a; const d = a.data || {};
  $('#title').value = a.title === 'Untitled story' ? '' : a.title; $('#summary').value = d.summary || ''; setTimeout(() => { fit($('#summary')); fit($('#title')); });
  $('#slug').value = a.slug; $('#slug').disabled = !!a.published_at;
  $('#slugNote').textContent = a.published_at ? "Sport, season and address are fixed now that it's been published, so links keep working." : 'Follows the headline until you change it.';
  cur.autoSlug = !a.published_at && a.slug === slugify(a.title);
  $('#sport').value = d.sport || 'football'; $('#season').value = d.season || defaultSeason($('#sport').value); $('#week').value = d.week == null ? '' : String(d.week); $('#round').value = d.round || '';
  $('#sport').disabled = $('#season').disabled = !!a.published_at; drawBase();
  $('#label').value = d.label || ''; $('#district').value = d.district || ''; $('#author').value = d.author || ''; $('#seoTitle').value = d.seoTitle || '';
  $('#featured').checked = !!d.featured; $('#hideDate').checked = !!d.hideDate;
  teams = [...(d.teams || [])]; drawTeams(); medium = d.medium || '';
  const g = d.game; $('#hasGame').checked = !!g; $('#gameBox').hidden = !g;
  $('#gA').value = g ? fullName(g.teams[0]) : ''; $('#gB').value = g ? fullName(g.teams[1]) : '';
  $('#sA').value = g && g.scores ? g.scores[0] : ''; $('#sB').value = g && g.scores ? g.scores[1] : '';
  $('#noScore').checked = !!g && !g.scores; $('#sA').disabled = $('#sB').disabled = $('#noScore').checked; $('#gStatus').value = g ? g.status || '' : '';
  lead = d.image ? { src: d.image.src } : null; $('#leadAlt').value = d.image ? d.image.alt : ''; $('#leadCap').value = d.image ? d.image.caption : ''; $('#leadCredit').value = d.image ? d.image.credit : ''; $('#leadFocus').value = d.image ? d.image.focus || '' : ''; drawLead();
  pageColorOptions(d.theme || '');
  const st = d.style || {}; $('#stWidth').value = st.width || 'normal'; $('#stHead').value = st.headline || 'standard'; $('#stPhoto').value = st.photo || 'standard'; $('#stDrop').checked = !!st.dropcap; $('#stAccentOn').checked = !!st.accent; $('#stAccent').value = st.accent || '#1f4231';
  vis.innerHTML = toVis(a.html); $('#cssSrc').value = a.css || ''; $('#htmlSrc').value = pretty(a.html || '');
  pickBlock(null);
  $('#empty').hidden = true; $('#editor').hidden = false; $('#prev').hidden = false;
  dirty = false; drawState(); count(); drawList();
  history.replaceState(null, '', '?id=' + a.id + location.hash);
}

// ---------- saving ----------
let saveT, prevT;
function changed() {
  if (!cur) return;
  dirty = true; drawState(); count();
  clearTimeout(saveT); saveT = setTimeout(save, 2500);
  clearTimeout(prevT); prevT = setTimeout(preview, 700);
  store.set('lr-ed-backup-' + cur.id, JSON.stringify({ at: Date.now(), ...gather() }));
}
async function save(note) {
  if (!cur) return;
  if (saving) { await saving; if (!dirty && !note) return; }
  clearTimeout(saveT);
  const body = gather();
  if (cur.published_at && body.slug !== cur.slug) body.slug = cur.slug;
  if (note || Date.now() - lastRev > 10 * 60 * 1000) { body.revision = note || 'Autosave'; lastRev = Date.now(); }
  dirty = false; drawState('Saving…');
  saving = api(`/api/admin/articles/${cur.id}`, 'PUT', body).then(r => {
    const keep = cur.autoSlug; Object.assign(cur, r.article); cur.autoSlug = keep;
    if (statusOf(cur) === 'published' && cur.hasPending && !note) $('#prevNote').textContent = 'Readers still see the live version until you click Update.';
    if ($('#slug').value !== cur.slug && document.activeElement !== $('#slug')) $('#slug').value = cur.slug;
    store.set('lr-ed-backup-' + cur.id, null);
    const i = list.findIndex(x => x.id === cur.id); if (i >= 0) Object.assign(list[i], { title: cur.title, updated_at: cur.updated_at, slug: cur.slug }); drawList();
    drawState();
  }).catch(err => { dirty = true; drawState(); toast(err.message); }).finally(() => { saving = null; });
  return saving;
}
function drawState(t) {
  if (!cur) return ($('#state').textContent = '');
  const st = statusOf(cur);
  const s = { published: cur.hasPending ? '<span class="live">Live</span> · <span class="sched">changes not public yet</span>' : '<span class="live">Live</span>', scheduled: `<span class="sched">Scheduled for ${when(cur.publish_at)}</span>`, draft: 'Draft', unpublished: 'Taken down' }[st];
  $('#state').innerHTML = `${s} · ${t || (dirty ? 'Unsaved changes' : 'Saved')}`;
  $('#pubBtn').textContent = st === 'published' ? 'Update' : st === 'scheduled' ? 'Scheduled' : 'Publish';
  $('#pubBtn').disabled = st === 'published' && !cur.hasPending && !dirty;
  $('#morePop [data-act=discard]').hidden = !(st === 'published' && cur.hasPending);
  $('#morePop [data-act=unpublish]').hidden = !(st === 'published' || st === 'scheduled');
  $('#morePop [data-act=open]').hidden = st !== 'published';
}
const count = () => { const w = (vis.innerText || '').split(/\s+/).filter(Boolean).length; $('#count').textContent = `${w} words · ${Math.max(1, Math.round(w / 212))} min read`; };
$('#saveBtn').addEventListener('click', () => save().then(() => toast('Saved.')));
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save().then(() => toast('Saved.')); } });
addEventListener('beforeunload', e => { if (dirty) { save(); e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('visibilitychange', () => { if (document.hidden && dirty) save(); });

// ---------- preview ----------
let prevBusy = false, prevAgain = false, theme = store.get('lr-ed-theme') || 'light';
async function preview(force) {
  if (!cur || $('#prev').hidden && !force) return;
  if (getComputedStyle($('#prev')).display === 'none' && !force) return;
  if (prevBusy) return (prevAgain = true);
  prevBusy = true; $('#prevNote').textContent = 'Updating…';
  try {
    const g = gather();
    let html = await api('/api/admin/articles/render', 'POST', { ...g, id: cur.id, publishAt: cur.publish_at });
    html = html.replace('<html', `<html data-theme="${theme}"`);
    const f = $('#pv');
    f.srcdoc = html; // sandboxed, so its scroll position can't be read or kept between updates
    $('#prevNote').textContent = 'Preview: links open in a new tab';
  } catch (err) { $('#prevNote').textContent = err.message; }
  prevBusy = false; if (prevAgain) { prevAgain = false; preview(); }
}
$('#prevBack').addEventListener('click', () => showTab('write'));
$$('.prev-bar [data-w]').forEach(b => b.addEventListener('click', () => { $$('.prev-bar [data-w]').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#prevFrame').classList.toggle('phone', b.dataset.w === 'phone'); store.set('lr-ed-pw', b.dataset.w); }));
$$('.prev-bar [data-th]').forEach(b => b.addEventListener('click', () => { theme = b.dataset.th; store.set('lr-ed-theme', theme); $$('.prev-bar [data-th]').forEach(x => x.setAttribute('aria-pressed', x === b)); preview(true); }));

// ---------- new / templates ----------
async function newStory() {
  if (dirty) await save();
  let saved = []; try { saved = (await api('/api/admin/article-templates')).templates; } catch {}
  const all = [...window.LR_TEMPLATES.map(t => ({ ...t, builtIn: true })), ...saved.map(t => ({ id: 'saved-' + t.id, sid: t.id, name: t.name, blurb: 'Saved template', data: t.data, title: '', summary: t.data.summary || '', html: t.html, css: t.css }))];
  const body = `<p class="muted">Pick a starting point. Everything in it can be changed.</p><div class="tpl">${all.map(t => `<button type="button" data-t="${esc(t.id)}"><b>${esc(t.name)}</b><span>${esc(t.blurb)}</span></button>`).join('')}</div>`;
  let pick = null;
  const p = dialog('New story', body, [{ label: 'Cancel', ghost: true }]);
  $('#dlgBody .tpl').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; pick = all.find(t => t.id === b.dataset.t); $('#dlg').close(); });
  $('#dlgBody .tpl').addEventListener('contextmenu', async e => { const b = e.target.closest('[data-t^="saved-"]'); if (!b) return; e.preventDefault(); const t = all.find(x => x.id === b.dataset.t); if (confirm(`Delete the template "${t.name}"?`)) { await api(`/api/admin/article-templates/${t.sid}`, 'DELETE'); b.remove(); toast('Template deleted.'); } });
  await p;
  if (!pick) return;
  const data = JSON.parse(JSON.stringify(pick.data || {}));
  data.template = pick.id; data.summary = pick.summary || data.summary || '';
  if (data.game && !data.game.teams.length) data.game = null; // set the teams in Details
  data.author = data.author || store.get('lr-ed-author') || '';
  const r = await api('/api/admin/articles', 'POST', { title: pick.title || 'Untitled story', data, html: pick.html, css: pick.css || '' });
  list.unshift({ ...r.article, by_name: '' });
  fill(r.article);
  if (pick.data && pick.data.game) { $('#hasGame').checked = true; $('#gameBox').hidden = false; $('#gStatus').value = pick.data.game.status || ''; $('#noScore').checked = !pick.data.game.scores; showTab('details'); toast('Pick the two teams for the matchup banner.'); $('#gA').focus(); }
  else { showTab('write'); $('#title').focus(); $('#title').select(); }
}
$('#newBtn').addEventListener('click', newStory); $('#emptyNew').addEventListener('click', newStory);

async function open(id) {
  if (dirty) await save();
  try {
    const r = await api(`/api/admin/articles/${id}`);
    nowSkew = r.now - Date.now() / 1000;
    fill(r.article);
    const b = store.get('lr-ed-backup-' + id);
    if (b) { try { const k = JSON.parse(b); if (k.at > r.article.updated_at * 1000 + 2000 && confirm('This browser has unsaved changes to this story from ' + new Date(k.at).toLocaleString() + '. Bring them back?')) { fill({ ...r.article, title: k.title, html: k.html, css: k.css, data: k.data }); changed(); } else store.set('lr-ed-backup-' + id, null); } catch {} }
    showTab(tab === 'preview' ? 'write' : tab); preview(true);
  } catch (err) { toast(err.message); }
}

// ---------- publish ----------
function checks(g) {
  const out = [], warn = t => out.push(['warn', t]), good = t => out.push(['good', t]);
  g.title ? good('Headline') : warn('Add a headline.');
  g.data.summary ? good('Summary') : warn('No summary. Search results and the front page will use the first lines of the story.');
  if (/\[[^\]]{2,}\]/.test(g.title + g.data.summary + g.html.replace(/<[^>]+>/g, ''))) warn('Some [bracketed] template prompts are still in the story.');
  g.data.teams.length ? good(`${g.data.teams.length} school${g.data.teams.length > 1 ? 's' : ''} tagged`) : warn('No schools tagged, so it won\'t show on school pages or in tickers.');
  if (g.data.image) { g.data.image.alt ? good('Lead photo described') : warn('Describe the lead photo.'); g.data.image.credit || warn('The lead photo has no photographer credit.'); } else warn('No lead photo. Shares and the front page look better with one.');
  const d = document.createElement('div'); d.innerHTML = g.html;
  const noAlt = [...d.querySelectorAll('img:not(.linescore img)')].filter(i => !i.alt.trim()).length; if (noAlt) warn(`${noAlt} photo${noAlt > 1 ? 's' : ''} in the story need${noAlt > 1 ? '' : 's'} a description.`);
  const noCred = [...d.querySelectorAll('figure')].filter(f => !f.querySelector('.credit')).length; if (noCred) warn(`${noCred} photo${noCred > 1 ? 's have' : ' has'} no photographer credit.`);
  if ($('#hasGame').checked && !g.data.game) warn("The game is switched on but both teams aren't picked, so there's no matchup banner.");
  if (g.data.game && !g.data.game.scores && /final/i.test(g.data.game.status)) warn('The game says Final but has no score.');
  return out;
}
async function publish() {
  if (!cur) return;
  await save();
  const g = gather(), st = statusOf(cur), list0 = checks(g);
  const local = d => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const schedAt = st === 'scheduled' ? new Date(cur.publish_at * 1000) : new Date(Date.now() + 3600000);
  const body = `<ul class="checks">${list0.map(([k, t]) => `<li class="${k}">${esc(t)}</li>`).join('')}</ul>
    <p class="muted">It goes live at <b>pines.loveridden.com${esc(storyPath())}</b> and shows on the PINES front page${g.data.teams.includes('san-augustine-wolves') ? ', The Wolf Den' : ''} and in tickers right away. The next build saves it into the site.</p>
    ${st === 'published' ? '' : `<label class="check"><input type="checkbox" id="pLater" ${st === 'scheduled' ? 'checked' : ''}> Publish later</label><label id="pWhenL" ${st === 'scheduled' ? '' : 'hidden'}>Date and time<input type="datetime-local" id="pWhen" value="${local(schedAt)}"></label>`}`;
  const p = dialog(st === 'published' ? 'Update the live story' : 'Publish', (st === 'published' ? '<p>Your changes replace what readers see now. The story keeps its original date.</p>' : '') + body, [{ label: 'Cancel', ghost: true }, { label: st === 'published' ? 'Update' : 'Publish', default: true, run: async () => {
    const later = $('#pLater') && $('#pLater').checked;
    let at = null;
    if (later) { const v = $('#pWhen').value; if (!v) throw new Error('Pick a date and time.'); at = new Date(v).toISOString(); if (new Date(v) < new Date()) throw new Error('That time has passed.'); }
    return api(`/api/admin/articles/${cur.id}/publish`, 'POST', at ? { at } : {});
  } }]);
  const lt = $('#pLater'); if (lt) lt.addEventListener('change', () => { $('#pWhenL').hidden = !lt.checked; $('#dlgActs [data-default]').textContent = lt.checked ? 'Schedule' : 'Publish'; });
  const r = await p; if (!r) return;
  if (r.article) { nowSkew = Math.min(nowSkew, 0); Object.assign(cur, r.article); const i = list.findIndex(x => x.id === cur.id); if (i >= 0) Object.assign(list[i], r.article); }
  if (g.data.author) store.set('lr-ed-author', g.data.author);
  $('#slug').disabled = !!cur.published_at;
  drawState(); drawList();
  toast(r.scheduled ? `Scheduled for ${when(cur.publish_at)}.` : st === 'published' ? 'The live story is updated.' : 'Published. It\'s live on PINES.');
  // a first publish goes to the accounts set to share new stories automatically (Admin → Sharing)
  if (!r.scheduled && st !== 'published') api('/api/admin/share', 'POST', { kind: 'story', id: cur.id, auto: true }).then(s => {
    const ok = s.results.filter(x => x.status === 'posted'), bad = s.results.filter(x => x.status === 'failed');
    if (ok.length || bad.length) toast(`${ok.length ? 'Shared to ' + ok.map(x => x.platform).join(', ') + '.' : ''}${bad.length ? ' Sharing failed on ' + bad.map(x => x.platform).join(', ') + ' (see Admin → Sharing).' : ''}`);
  }).catch(() => {});
  preview(true);
}
$('#pubBtn').addEventListener('click', publish);


// ---------- Medium version ----------
// Medium can't take posts from PINES automatically, so this builds a clean copy shaped for Medium's editor
// (title, subtitle, two heading sizes, photos with captions, quotes, lists) to paste in, with a link back to PINES.
const PINES = 'https://pines.loveridden.com';
const absUrl = u => (!u ? '' : /^(https?:|mailto:)/.test(u) ? u : u.startsWith('/') ? PINES + u : u.startsWith('#') ? '' : u);
function mediumClean(html, own) { // own: a saved Medium copy, whose title and subtitle stay h1 and h2
  const src = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body.firstChild;
  const out = document.createElement('div');
  const KEEP = { P: 'p', BLOCKQUOTE: 'blockquote', UL: 'ul', OL: 'ol', LI: 'li', STRONG: 'strong', B: 'strong', EM: 'em', I: 'em', A: 'a', BR: 'br', HR: 'hr', FIGURE: 'figure', FIGCAPTION: 'figcaption', IMG: 'img', H1: 'h3', H2: 'h3', H3: 'h4', H4: 'h4', H5: 'h4', H6: 'h4', PRE: 'pre', CODE: 'code' };
  if (own) Object.assign(KEEP, { H1: 'h1', H2: 'h2', H3: 'h3' });
  const INLINE = new Set(['strong', 'em', 'a', 'br', 'code']);
  const DROP = /^(SCRIPT|STYLE|IFRAME|SVG|BUTTON|INPUT|SELECT|TEXTAREA|VIDEO|AUDIO|NOSCRIPT|TEMPLATE|FORM|NAV|CANVAS|OBJECT|EMBED)$/;
  const open = new WeakMap(); // the paragraph loose text is going into, per container
  const para = to => { let p = open.get(to); if (!p) { p = document.createElement('p'); to.append(p); open.set(to, p); } return p; };
  const walk = (from, to, block) => {
    for (const n of [...from.childNodes]) {
      if (n.nodeType === 3) { if (block && !n.textContent.trim()) continue; (block ? para(to) : to).append(n.textContent.replace(/\s+/g, ' ')); continue; }
      if (n.nodeType !== 1 || DROP.test(n.tagName)) continue;
      const t = n.tagName;
      if (t === 'TABLE') { open.delete(to); for (const tr of n.querySelectorAll('tr')) { const p = document.createElement('p'); p.textContent = [...tr.children].map(c => c.textContent.trim()).filter(Boolean).join(' — '); if (p.textContent) to.append(p); } continue; }
      if (t === 'PICTURE') { const i = n.querySelector('img'); if (i) walk({ childNodes: [i] }, to, block); continue; }
      const k = KEEP[t];
      if (!k) { if (/^(SPAN|FONT|SMALL|U|S|SUB|SUP|MARK|ABBR|TIME|LABEL|CITE|Q)$/.test(t)) walk(n, block ? para(to) : to, false); else { open.delete(to); walk(n, to, block); open.delete(to); } continue; }
      const e = document.createElement(k);
      if (k === 'a') { const h = absUrl(n.getAttribute('href') || ''); if (!h) { walk(n, block ? para(to) : to, false); continue; } e.href = h; }
      if (k === 'img') {
        const s = absUrl(n.getAttribute('src') || ''); if (!s) continue;
        e.src = s; e.alt = n.getAttribute('alt') || '';
        if (block) { open.delete(to); const f = document.createElement('figure'); f.append(e); to.append(f); continue; }
        to.append(e); continue;
      }
      if (INLINE.has(k)) { (block ? para(to) : to).append(e); walk(n, e, false); continue; }
      open.delete(to); to.append(e);
      if (k !== 'hr') walk(n, e, k === 'blockquote');
      if (k === 'ul' || k === 'ol') [...e.childNodes].forEach(c => { if (c.nodeName !== 'LI') c.remove(); });
    }
  };
  walk(src, out, true);
  out.querySelectorAll('p,h1,h2,h3,h4,li,blockquote,figcaption,strong,em').forEach(x => { if (!x.textContent.trim() && !x.querySelector('img')) x.remove(); });
  return out.innerHTML;
}
function mediumBuild() {
  const g = gather(), d = g.data, url = PINES + storyPath();
  let h = `<h1>${esc(g.title)}</h1>` + (d.summary ? `<h2>${esc(d.summary)}</h2>` : '');
  if (d.image) {
    const cap = [d.image.caption, d.image.credit && `Photo: ${d.image.credit}`].filter(Boolean).join(' ');
    h += `<figure><img src="${esc(absUrl(d.image.src))}" alt="${esc(d.image.alt || '')}">${cap ? `<figcaption>${esc(cap)}</figcaption>` : ''}</figure>`;
  }
  if (d.game && d.game.scores) {
    const [a, b] = d.game.teams.map(id => byId.get(id) || { n: id });
    h += `<p><strong>${esc(d.game.status || 'Final')}: ${esc(a.n)} ${d.game.scores[0]}, ${esc(b.n)} ${d.game.scores[1]}</strong></p>`;
  }
  h += mediumClean(g.html);
  const links = d.teams.map(id => byId.get(id)).filter(Boolean).map(s => `<a href="${PINES}/schools/${s.id}/">${esc(`${s.n} ${s.m}`.trim())}</a>`);
  h += `<hr><p><em>This story was first published on <a href="${url}">PINES Network</a>, covering high school sports across Deep East Texas.</em></p>`;
  if (links.length) h += `<p>More on ${links.length > 1 ? 'these teams' : 'this team'} at PINES: ${links.join(', ')}</p>`;
  return h;
}
function mediumTopics() {
  const sp = $('#sport').selectedOptions[0] ? $('#sport').selectedOptions[0].textContent.trim() : 'Sports';
  const team = teams.map(id => byId.get(id)).filter(Boolean)[0];
  return [`High School ${sp}`, 'Texas', 'East Texas', sp === 'News' ? 'Sports' : sp, team && team.n].filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 5);
}
async function copyRich(html, text) {
  try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]); return true; }
  catch { // older browsers: copy the selection instead
    const box = $('#mdBody'); const r = document.createRange(); r.selectNodeContents(box); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    const ok = document.execCommand('copy'); s.removeAllRanges(); return ok;
  }
}
async function copyText(t) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } }

// ---------- more menu ----------
const MORE = {
  new: newStory,
  async share() {
    if (statusOf(cur) !== 'published') return toast('Publish the story first, then share it.');
    await save();
    let info, pv;
    try { [info, pv] = await Promise.all([api('/api/admin/share'), api('/api/admin/share/preview', 'POST', { kind: 'story', id: cur.id })]); } catch (err) { return toast(err.message); }
    const on = info.platforms.filter(p => p.connected && !p.needsImage);
    if (!on.length) return dialog('No accounts connected', '<p>Connect PINES\' social accounts in Admin → Sharing first.</p>', [{ label: 'OK' }]);
    const done = new Set(info.recent.filter(r => r.kind === 'story' && r.ref === String(cur.id) && r.status === 'posted').map(r => r.platform));
    const body = `<p class="muted">Edit the text for each account. Readers see the link as a preview card where the platform supports it.</p>` + on.map(p => `<label class="check"><input type="checkbox" data-sp="${p.id}" ${done.has(p.id) ? '' : 'checked'}> ${esc(p.label)}${done.has(p.id) ? ' <span class="muted">(already shared)</span>' : ''}</label><textarea data-st="${p.id}" rows="4">${esc(pv.texts[p.id])}</textarea>`).join('');
    const r = await dialog('Share to social', body, [{ label: 'Cancel', ghost: true }, { label: 'Post', default: true, run: async () => {
      const platforms = [...$('#dlgBody').querySelectorAll('[data-sp]:checked')].map(i => i.dataset.sp);
      if (!platforms.length) throw new Error('Pick at least one account.');
      const texts = Object.fromEntries([...$('#dlgBody').querySelectorAll('[data-st]')].map(t => [t.dataset.st, t.value]));
      return api('/api/admin/share', 'POST', { kind: 'story', id: cur.id, platforms, texts, again: true });
    } }]);
    if (r && r.results) toast(r.results.map(x => `${x.platform}: ${x.status === 'posted' ? 'posted' : x.error || x.status}`).join(' · '));
  },
  async medium() {
    if (dirty) await save();
    const url = PINES + storyPath(), live = statusOf(cur) === 'published', topics = mediumTopics();
    const body = `${live ? '' : '<p class="msg bad">This story isn\'t published yet. Publish it on PINES first so Medium can point back to it.</p>'}
<ol class="md-steps">
<li>Edit the copy below if you want Medium readers to get a different version. Your changes are saved with the story.</li>
<li><b>Copy story</b>, then <b>Open Medium</b> and paste into the new story. The first line becomes the title and the second the subtitle.</li>
<li>Check the photos came through. If one didn't, add it with Medium's + button.</li>
<li>Before publishing: <b>···</b> → <b>More settings</b> → <b>Advanced Settings</b> → <b>Customize canonical link</b>, and paste the original link (<b>Copy original link</b>). This tells Google the story is PINES', so PINES keeps the search credit.</li>
<li>Publish, and add up to five topics (<b>Copy topics</b>).</li>
</ol>
<div class="md-tools"><button type="button" class="ed-btn" data-m="copy">Copy story</button><button type="button" class="ed-btn ghost" data-m="link">Copy original link</button><button type="button" class="ed-btn ghost" data-m="topics">Copy topics</button><button type="button" class="ed-btn ghost" data-m="open">Open Medium</button><button type="button" class="ed-btn ghost" data-m="reset">Rebuild from story</button></div>
<p class="md-state muted" id="mdState"></p>
<div class="md-body" id="mdBody" contenteditable="true" spellcheck="true" aria-label="Medium version of the story"></div>
<p class="muted" style="margin-top:8px">Topics: ${esc(topics.join(', '))}</p>`;
    const p = dialog('Medium version', body, [{ label: 'Done', default: true }]);
    const box = $('#mdBody'), st = $('#mdState');
    const draw = () => { box.innerHTML = medium ? mediumClean(medium, true) : mediumBuild(); st.textContent = medium ? 'Edited for Medium. Changes to the story won\'t show here unless you rebuild it.' : 'Built from the story. It follows your story edits until you change it here.'; };
    draw();
    box.addEventListener('input', () => { medium = box.innerHTML; st.textContent = 'Edited for Medium. Changes to the story won\'t show here unless you rebuild it.'; changed(); });
    $('#dlgBody .md-tools').addEventListener('click', async e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      const m = b.dataset.m;
      if (m === 'copy') toast(await copyRich(mediumClean(box.innerHTML, true), box.innerText) ? 'Story copied. Paste it into Medium.' : 'Couldn\'t copy. Select the text and copy by hand.');
      if (m === 'link') toast(await copyText(url) ? 'Original link copied.' : url);
      if (m === 'topics') toast(await copyText(topics.join(', ')) ? 'Topics copied.' : topics.join(', '));
      if (m === 'open') window.open('https://medium.com/new-story', '_blank', 'noopener');
      if (m === 'reset') { if (medium) { medium = ''; changed(); } draw(); toast('Rebuilt from the story.'); }
    });
    await p;
    if (dirty) await save();
  },
  async versions() {
    await save();
    const r = await api(`/api/admin/articles/${cur.id}`);
    if (!r.revisions.length) return dialog('Versions', '<p class="muted">No saved versions yet. A version is kept every 10 minutes while you edit, each time you publish, and when you choose Save a version now.</p>', [{ label: 'Close' }]);
    const body = `<p class="muted">Restoring loads that version into the editor; the current text is kept as a version first.</p><ul class="vers">${r.revisions.map(v => `<li><span>${when(v.created_at)} · ${esc(v.note || 'Saved')}${v.by_name ? ' · ' + esc(v.by_name) : ''}</span><button type="button" class="ed-btn ghost" data-v="${v.id}">Restore</button></li>`).join('')}</ul>`;
    let pick = null;
    const p = dialog('Versions', body, [{ label: 'Close', ghost: true }]);
    $('#dlgBody .vers').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { pick = +b.dataset.v; $('#dlg').close(); } });
    await p; if (!pick) return;
    await save('Before restoring an older version');
    const v = (await api(`/api/admin/articles/${cur.id}/revisions/${pick}`)).revision;
    fill({ ...cur, title: v.title, html: v.html, css: v.css, data: v.data }); changed(); preview(true);
    toast('Older version restored. It saves like any other change.');
  },
  async saveVersion() {
    const r = await dialog('Save a version', '<label>Note (optional)<input id="vn" maxlength="80" placeholder="Before the edit from coach"></label>', [{ label: 'Cancel', ghost: true }, { label: 'Save version', default: true, run: () => val('vn').trim() || 'Saved by hand' }]);
    if (r) { dirty = true; await save(r); toast('Version saved.'); }
  },
  async template() {
    const r = await dialog('Save as template', '<p class="muted">Saves the text, details and styles of this story as a starting point under New story. Teams, the game and the lead photo aren\'t kept.</p><label>Template name<input id="tn" maxlength="60"></label>',
      [{ label: 'Cancel', ghost: true }, { label: 'Save template', default: true, run: () => { if (!val('tn').trim()) throw new Error('Name it.'); return val('tn').trim(); } }]);
    if (!r) return;
    const g = gather(); const data = { ...g.data, teams: [], game: null, image: null };
    await api('/api/admin/article-templates', 'POST', { name: r, html: g.html, css: g.css, data });
    toast('Template saved. Find it under New story (right-click a saved template to delete it).');
  },
  async duplicate() { await save(); const r = await api(`/api/admin/articles/${cur.id}/duplicate`, 'POST', {}); list.unshift(r.article); fill(r.article); toast('Copy made as a new draft.'); },
  async discard() {
    const ok = await dialog('Discard changes?', '<p>Throws away the edits made since this story was last updated and goes back to what readers see now.</p>', [{ label: 'Keep editing', ghost: true }, { label: 'Discard changes', value: true, bad: true }]);
    if (!ok) return;
    clearTimeout(saveT); dirty = false;
    const r = await api(`/api/admin/articles/${cur.id}/discard`, 'POST', {}); store.set('lr-ed-backup-' + cur.id, null); fill(r.article); preview(true); toast('Back to the live version.');
  },
  open() { window.open(`https://pines.loveridden.com${storyPath()}`, '_blank', 'noopener'); },
  async unpublish() {
    const ok = await dialog('Take down', '<p>The story comes off PINES, The Wolf Den and tickers right away. It stays here as a draft you can publish again.</p>', [{ label: 'Cancel', ghost: true }, { label: 'Take down', value: true, bad: true }]);
    if (!ok) return;
    const r = await api(`/api/admin/articles/${cur.id}/unpublish`, 'POST', {}); Object.assign(cur, r.article); const i = list.findIndex(x => x.id === cur.id); if (i >= 0) Object.assign(list[i], r.article); drawState(); drawList(); toast('Taken down.');
  },
  async delete() {
    const ok = await dialog('Delete this story?', `<p>${cur.published_at ? 'It comes off PINES right away, and the next build removes its page from the site.' : 'This draft and its versions are deleted.'} This can't be undone from here.</p>`, [{ label: 'Cancel', ghost: true }, { label: 'Delete story', value: true, bad: true }]);
    if (!ok) return;
    await api(`/api/admin/articles/${cur.id}`, 'DELETE', {});
    list = list.filter(x => x.id !== cur.id); cur = null; dirty = false;
    $('#editor').hidden = true; $('#prev').hidden = true; $('#empty').hidden = false; drawList(); drawState(); history.replaceState(null, '', location.pathname);
    toast('Deleted.');
  },
};
$('#morePop').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return; if (!cur && b.dataset.act !== 'new') return toast('Open a story first.'); MORE[b.dataset.act]().catch(err => toast(err.message)); });

// ---------- start ----------
(async () => {
  rememberCredit(''); $('#credits').innerHTML = credits().map(x => `<option value="${esc(x)}">`).join('');
  if (store.get('lr-ed-pw') !== 'desk') $('#prevFrame').classList.add('phone'); else { $$('.prev-bar [data-w]').forEach(x => x.setAttribute('aria-pressed', x.dataset.w === 'desk')); }
  $$('.prev-bar [data-th]').forEach(x => x.setAttribute('aria-pressed', x.dataset.th === theme));
  try { await loadSchools(); await loadList(); } catch (err) { $('#empty').hidden = false; $('#empty p').textContent = err.message; return; }
  const id = +new URLSearchParams(location.search).get('id');
  if (id) await open(id);
  else if (new URLSearchParams(location.search).has('new')) { history.replaceState(null, '', location.pathname); $('#empty').hidden = false; await newStory(); }
  else { $('#empty').hidden = false; if (innerWidth > 1100) toggleSide(true); }
  if (!cur && list.length && innerWidth > 1100) toggleSide(true);
})();
})();
