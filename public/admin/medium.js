// Medium versions of PINES stories. Medium can't take posts automatically anymore, so this builds a clean copy shaped
// for Medium's editor (title, subtitle, two heading sizes, photos with captions, quotes, lists) to paste in, with
// links back to PINES. Used by the story editor and by admin mode on any story page (editor-made or built from files).
(() => {
'use strict';
if (window.LRMedium) return;
const PINES = 'https://pines.loveridden.com';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const absUrl = u => (!u ? '' : /^(https?:|mailto:)/.test(u) ? u : u.startsWith('/') ? PINES + u : u.startsWith('#') ? '' : u);
const isImg = u => /\.(webp|jpe?g|png|gif|avif)(\?|$)/i.test(u || '');

// story HTML → Medium-friendly HTML. own: a saved Medium copy, whose title and subtitle stay h1 and h2
function clean(html, own) {
  const src = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body.firstChild;
  const out = document.createElement('div');
  const KEEP = { P: 'p', BLOCKQUOTE: 'blockquote', UL: 'ul', OL: 'ol', LI: 'li', STRONG: 'strong', B: 'strong', EM: 'em', I: 'em', A: 'a', BR: 'br', HR: 'hr', FIGURE: 'figure', FIGCAPTION: 'figcaption', IMG: 'img', H1: 'h3', H2: 'h3', H3: 'h4', H4: 'h4', H5: 'h4', H6: 'h4', PRE: 'pre', CODE: 'code' };
  if (own) Object.assign(KEEP, { H1: 'h1', H2: 'h2', H3: 'h3' });
  const INLINE = new Set(['strong', 'em', 'a', 'br', 'code']);
  const DROP = /^(SCRIPT|STYLE|IFRAME|SVG|BUTTON|INPUT|SELECT|TEXTAREA|VIDEO|AUDIO|NOSCRIPT|TEMPLATE|FORM|NAV|CANVAS|OBJECT|EMBED)$/;
  const open = new WeakMap(); // the paragraph loose text is going into, per container
  const para = to => { let p = open.get(to); if (!p) { p = document.createElement('p'); to.append(p); open.set(to, p); } return p; };
  const figure = (to, s, alt, cap) => { open.delete(to); const f = document.createElement('figure'); const i = document.createElement('img'); i.src = s; i.alt = alt || ''; f.append(i); if (cap) { const c = document.createElement('figcaption'); c.textContent = cap; f.append(c); } to.append(f); };
  const walk = (from, to, block) => {
    for (const n of [...from.childNodes]) {
      if (n.nodeType === 3) { if (block && !n.textContent.trim()) continue; (block ? para(to) : to).append(n.textContent.replace(/\s+/g, ' ')); continue; }
      if (n.nodeType !== 1 || DROP.test(n.tagName) || /(^|\s)lra-/.test(n.className || '')) continue;
      const t = n.tagName;
      if (t === 'TABLE') { open.delete(to); for (const tr of n.querySelectorAll('tr')) { const p = document.createElement('p'); p.textContent = [...tr.children].map(c => c.textContent.trim()).filter(Boolean).join(' — '); if (p.textContent) to.append(p); } continue; }
      if (t === 'PICTURE') { const i = n.querySelector('img'); if (i) walk({ childNodes: [i] }, to, block); continue; }
      if (n.classList.contains('stat')) { open.delete(to); const b = n.querySelector('b'), l = n.querySelector('span'); const p = document.createElement('p'); p.innerHTML = `<strong>${esc(b ? b.textContent.trim() : '')}</strong> ${esc(l ? l.textContent.trim() : n.textContent.trim())}`; to.append(p); continue; }
      // a photo wrapped in a link (galleries): use the full-size picture the link points to
      if (t === 'A' && n.children.length === 1 && n.firstElementChild.tagName === 'IMG' && !n.textContent.trim()) {
        const i = n.firstElementChild, h = n.getAttribute('href');
        figure(to, absUrl(isImg(h) ? h : i.getAttribute('src')), i.getAttribute('alt'), i.getAttribute('alt')); continue;
      }
      if (t === 'CITE') { (block ? para(to) : to).append(' — ' + n.textContent.trim()); continue; }
      const k = KEEP[t];
      if (!k) { if (/^(SPAN|FONT|SMALL|U|S|SUB|SUP|MARK|ABBR|TIME|LABEL|Q)$/.test(t)) walk(n, block ? para(to) : to, false); else { open.delete(to); walk(n, to, block); open.delete(to); } continue; }
      const e = document.createElement(k);
      if (k === 'a') { const h = absUrl(n.getAttribute('href') || ''); if (!h) { walk(n, block ? para(to) : to, false); continue; } e.href = h; }
      if (k === 'img') {
        // the 800-wide copies are for phones; Medium gets the full-size photo
        const s = absUrl((n.getAttribute('src') || '').replace(/-800(\.\w+)$/, '$1')); if (!s) continue;
        if (block) { figure(to, s, n.getAttribute('alt')); continue; }
        e.src = s; e.alt = n.getAttribute('alt') || ''; to.append(e); continue;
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

// parts → the full Medium copy
function compose(p) {
  let h = `<h1>${esc(p.title)}</h1>` + (p.summary ? `<h2>${esc(p.summary)}</h2>` : '');
  if (p.image && p.image.src) h += `<figure><img src="${esc(absUrl(p.image.src))}" alt="${esc(p.image.alt || '')}">${p.image.caption ? `<figcaption>${esc(p.image.caption)}</figcaption>` : ''}</figure>`;
  if (p.score) h += `<p><strong>${esc(p.score)}</strong></p>`;
  h += clean(p.body || '');
  h += `<hr><p><em>This story was first published on <a href="${esc(p.url)}">PINES Network</a>, covering high school sports across Deep East Texas.</em></p>`;
  const t = (p.teams || []).filter(x => x && x.url);
  if (t.length) h += `<p>More on ${t.length > 1 ? 'these teams' : 'this team'} at PINES: ${t.map(x => `<a href="${esc(absUrl(x.url))}">${esc(x.name)}</a>`).join(', ')}</p>`;
  return h;
}

function topics(sport, team) {
  sport = sport || 'Sports';
  return [`High School ${sport}`, 'Texas', 'East Texas', sport === 'News' ? 'Sports' : sport, team].filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 5);
}

// ---------- SEO title and description (Medium: ··· → More settings → SEO settings) ----------
// title: 40–50 characters is best, over 60 gets cut off. description: 140–156 characters.
// m: { title, summary, seoTitle, sport, stage, game: { a, b, sa, sb } }
const cap1 = x => x.charAt(0).toUpperCase() + x.slice(1);
function stageWords(label) { // 'Region final' → 'the region final', 'Bi-district' → 'the bi-district round', 'Week 7' → 'Week 7'
  if (!label) return '';
  if (/^week \d+/i.test(label)) return cap1(label.toLowerCase());
  const l = label.toLowerCase(); return /final$/.test(l) ? `the ${l}` : `the ${l} round`;
}
function seo(m) {
  const sp = m.sport && !/^(news|sports)$/i.test(m.sport) ? m.sport.toLowerCase() : '';
  const stage = stageWords(m.stage);
  const cands = [];
  if (m.seoTitle) cands.push({ t: m.seoTitle, mine: true });
  const g = m.game;
  if (g && g.sa != null && g.sb != null && g.a && g.b) {
    const tie = g.sa === g.sb, [W, L, ws, ls] = g.sa >= g.sb ? [g.a, g.b, g.sa, g.sb] : [g.b, g.a, g.sb, g.sa];
    const core = `${W} ${tie ? 'ties' : 'beats'} ${L} ${ws}-${ls}`;
    if (stage) cands.push({ t: `${core} in ${stage}`, stage: 1 }, { t: `${core}, ${stage}`, stage: 1 });
    if (sp) cands.push({ t: `${core} | Texas HS ${sp}` }, { t: `${core} | HS ${sp}` }, { t: `${core} in high school ${sp}` });
    cands.push({ t: core });
  }
  cands.push({ t: m.title || '' });
  const len = n => (n >= 40 && n <= 50 ? 0 : n > 50 && n <= 60 ? 0.4 : n < 40 ? 1 + (40 - n) / 40 : 3);
  const best = cands.filter(c => c.t).map(c => ({ ...c, score: (c.mine && c.t.length <= 60 ? -2 : 0) + len(c.t.length) - (c.stage ? 0.5 : 0) })).sort((a, b) => a.score - b.score)[0] || { t: '' };
  let title = best.t;
  if (title.length > 60) title = title.slice(0, 60).replace(/\s+\S*$/, '').replace(/[\s,;:|–-]+$/, '');

  let d = String(m.summary || '').replace(/\s+/g, ' ').trim();
  if (d.length > 156) {
    const sent = d.slice(0, 156).match(/^.*[.!?](?=\s|$)/);
    d = sent && sent[0].length >= 140 ? sent[0] : d.slice(0, 155).replace(/\s+\S*$/, '').replace(/[\s,;:–-]+$/, '') + '…';
  }
  const tails = [sp ? `Texas high school ${sp} coverage from PINES Network.` : 'Deep East Texas sports coverage from PINES Network.', sp ? `${cap1(sp)} recap from PINES.` : 'From PINES Network.', 'PINES Network.'];
  if (d.length < 140) {
    if (d && !/[.!?…]$/.test(d)) d += '.';
    for (const t of tails) { const next = (d ? d + ' ' : '') + t; if (next.length <= 156) { d = next; if (d.length >= 140) break; } }
  }
  return { title, description: d };
}

// the photos in a Medium copy, in order, with their captions
function photos(html) {
  const box = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body.firstChild;
  return [...box.querySelectorAll('img')].map((i, n) => { const f = i.closest('figure'), c = f && f.querySelector('figcaption'); return { n: n + 1, src: i.getAttribute('src'), alt: i.getAttribute('alt') || '', caption: c ? c.textContent.trim() : '' }; });
}
// what gets pasted: Medium can't bring photos in from a paste, so each one becomes a marker saying which photo goes there
function forPaste(html) {
  const box = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body.firstChild;
  let n = 0;
  box.querySelectorAll('figure, img').forEach(el => {
    if (!el.isConnected || (el.tagName === 'IMG' && el.closest('figure'))) return;
    n++;
    const c = el.tagName === 'FIGURE' && el.querySelector('figcaption');
    const p = document.createElement('p'); p.innerHTML = `<strong>[Photo ${n} goes here]</strong>${c && c.textContent.trim() ? ' Caption: ' + esc(c.textContent.trim()) : ''}`;
    el.replaceWith(p);
  });
  return box.innerHTML;
}
// download a photo as a JPEG (Medium takes JPEG; the site's photos are WebP)
async function saveJpeg(src, name) {
  const r = await fetch(src, { mode: 'cors' }); if (!r.ok) throw new Error(`Couldn't load photo (${r.status}).`);
  const bmp = await createImageBitmap(await r.blob());
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0);
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.9));
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// the story on the page being viewed (same layout for built and editor-made stories)
function fromPage(doc = document) {
  const art = doc.querySelector('article'); if (!art) return null;
  const q = s => art.querySelector(s);
  const lead = q('.lead-photo img'), cap = q('.lead-photo figcaption');
  const m = q('.match');
  let score = '';
  if (m && m.querySelector('.score')) {
    const names = [...m.querySelectorAll('.tm b')].map(b => b.textContent.trim());
    const sc = m.querySelector('.score').cloneNode(true); const st = sc.querySelector('small'); const status = st ? st.textContent.trim() : 'Final'; if (st) st.remove();
    const nums = sc.textContent.split('-').map(x => x.trim());
    if (names.length === 2 && nums.length === 2 && nums.every(x => /^\d+$/.test(x))) score = `${status.charAt(0) + status.slice(1).toLowerCase()}: ${names[0]} ${nums[0]}, ${names[1]} ${nums[1]}`;
  }
  const crumbs = [...art.querySelectorAll('.story-crumbs a')];
  let game = null;
  if (m) { const names = [...m.querySelectorAll('.tm b')].map(b => b.textContent.trim()); const sc = m.querySelector('.score'); const nums = sc ? (sc.firstChild ? sc.textContent.match(/\d+/g) || [] : []) : []; if (names.length === 2 && nums.length >= 2) game = { a: names[0], b: names[1], sa: +nums[0], sb: +nums[1] }; }
  const stage = crumbs.length > 3 ? crumbs[crumbs.length - 1].textContent.trim() : '';
  const teams = [...art.querySelectorAll('.story-schools a')].map(a => ({ name: a.textContent.trim(), url: a.getAttribute('href') }));
  const canon = doc.querySelector('link[rel=canonical]');
  const url = canon ? canon.href : PINES + location.pathname;
  const parts = {
    title: (q('h1') || {}).textContent || doc.title, summary: (q('.dek') || {}).textContent || '',
    image: lead ? { src: (lead.getAttribute('src') || '').replace(/-800(\.\w+)$/, '$1'), alt: lead.getAttribute('alt'), caption: cap ? cap.textContent.replace(/\s+/g, ' ').trim() : '' } : null,
    score, body: (q('.prose') || {}).innerHTML || '', url, teams,
  };
  const meta = { title: parts.title, summary: parts.summary || (doc.querySelector('meta[name=description]') || {}).content || '', sport: crumbs[1] && crumbs[1].textContent.trim(), stage, game };
  return { parts, url, meta, slug: location.pathname.split('/').filter(Boolean).pop() || 'story', topics: topics(crumbs[1] && crumbs[1].textContent.trim(), teams[0] && teams[0].name) };
}

async function copyRich(html, box) {
  const text = box ? box.innerText : new DOMParser().parseFromString(html, 'text/html').body.innerText || html.replace(/<[^>]+>/g, ' ');
  try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]); return true; }
  catch { // older browsers: copy the selection instead
    if (!box) { box = document.createElement('div'); box.innerHTML = html; box.style.cssText = 'position:fixed;left:-9999px'; document.body.append(box); setTimeout(() => box.remove(), 1000); }
    const r = document.createRange(); r.selectNodeContents(box); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    const ok = document.execCommand('copy'); s.removeAllRanges(); return ok;
  }
}
async function copyText(t) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } }

const STEPS = `<ol class="md-steps">
<li>Edit the copy below if you want Medium readers to get a different version.</li>
<li><b>Copy story</b>, then <b>Open Medium</b> and paste into the new story. The first line becomes the title and the second the subtitle.</li>
<li>Medium doesn't bring photos in from a paste, so each one is marked <b>[Photo 1 goes here]</b>. <b>Download photos</b> saves them as numbered JPEGs. Click a marker line, add the photo with Medium's + button, paste its caption under it, and delete the marker.</li>
<li>Under <b>···</b> → <b>More settings</b> → <b>SEO settings</b>, paste the <b>SEO title</b> and <b>SEO description</b> from below.</li>
<li>Before publishing: <b>···</b> → <b>More settings</b> → <b>Advanced Settings</b> → <b>Customize canonical link</b>, and paste the original link (<b>Copy original link</b>). This tells Google the story is PINES', so PINES keeps the search credit.</li>
<li>Publish, and add up to five topics (<b>Copy topics</b>).</li></ol>`;
const TOOLS = `<div class="md-tools"><button type="button" class="md-b solid" data-m="copy">Copy story</button><button type="button" class="md-b" data-m="photos">Download photos</button><button type="button" class="md-b" data-m="link">Copy original link</button><button type="button" class="md-b" data-m="topics">Copy topics</button><button type="button" class="md-b" data-m="open">Open Medium</button><button type="button" class="md-b" data-m="reset">Rebuild from story</button></div>`;
const EDITED = 'Edited for Medium. Changes to the story won\'t show here unless you rebuild it.';
const SEO = `<div class="md-seo"><label>SEO title <span class="md-n" id="mdTn"></span><span class="md-row"><input id="mdT" maxlength="100"><button type="button" class="md-b" data-m="seoT">Copy</button></span></label>
<label>SEO description <span class="md-n" id="mdDn"></span><span class="md-row"><textarea id="mdD" rows="3" maxlength="300"></textarea><button type="button" class="md-b" data-m="seoD">Copy</button></span></label></div>`;
const FRESH = 'Built from the story. It follows story changes until you edit it here.';

// wires the tools in a container holding STEPS/TOOLS, #mdState and #mdBody.
// o: { url, topics, build() → html, saved, onSave(html|''), say(msg) }
function wire(root, o) {
  const box = root.querySelector('#mdBody'), st = root.querySelector('#mdState');
  let saved = o.saved || '';
  const draw = () => { box.innerHTML = saved ? clean(saved, true) : o.build(); st.textContent = saved ? EDITED : FRESH; };
  draw();
  const T = root.querySelector('#mdT'), D = root.querySelector('#mdD');
  if (T && o.seo) {
    const count = () => {
      const t = T.value.length, d = D.value.length;
      root.querySelector('#mdTn').textContent = `${t} of 60${t > 60 ? ' (too long: gets cut off)' : t >= 40 && t <= 50 ? ' (best length)' : ''}`;
      root.querySelector('#mdDn').textContent = `${d} of 156${d > 156 ? ' (too long)' : d >= 140 ? ' (good length)' : ' (aim for 140 to 156)'}`;
    };
    T.value = o.seo.title; D.value = o.seo.description; count();
    T.addEventListener('input', count); D.addEventListener('input', count);
  }
  box.addEventListener('input', () => { saved = box.innerHTML; st.textContent = EDITED; o.onSave(saved); });
  root.querySelector('.md-tools').addEventListener('click', async e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    const m = b.dataset.m;
    if (m === 'copy') o.say(await copyRich(forPaste(clean(box.innerHTML, true)), null) ? 'Story copied. Paste it into Medium.' : 'Couldn\'t copy. Select the text and copy by hand.');
    if (m === 'seoT') o.say(await copyText(T.value) ? 'SEO title copied.' : T.value);
    if (m === 'seoD') o.say(await copyText(D.value) ? 'SEO description copied.' : D.value);
    if (m === 'photos') {
      const list = photos(clean(box.innerHTML, true));
      if (!list.length) return o.say('This story has no photos.');
      b.disabled = true; let done = 0;
      for (const p of list) {
        try { o.say(`Saving photo ${p.n} of ${list.length}…`); await saveJpeg(p.src, `${o.slug || 'story'}-photo-${String(p.n).padStart(2, '0')}.jpg`); done++; await new Promise(r => setTimeout(r, 350)); }
        catch (err) { o.say(`Photo ${p.n}: ${err.message} Open it here and save it by hand: ${p.src}`); }
      }
      b.disabled = false;
      if (done === list.length) o.say(`Saved ${done} photo${done === 1 ? '' : 's'} to your downloads, numbered in story order. If your browser asks, allow it to download several files.`);
      return;
    }
    if (m === 'link') o.say(await copyText(o.url) ? 'Original link copied.' : o.url);
    if (m === 'topics') o.say(await copyText(o.topics.join(', ')) ? 'Topics copied.' : o.topics.join(', '));
    if (m === 'open') window.open('https://medium.com/new-story', '_blank', 'noopener');
    if (m === 'reset') { if (saved) { saved = ''; o.onSave(''); } draw(); o.say('Rebuilt from the story.'); }
  });
}

const CSS = `
.md-steps{margin:0 0 12px;padding-left:20px;line-height:1.5}.md-steps li{margin-bottom:4px}
.md-tools{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.md-state{font-size:13px;margin:0 0 8px;opacity:.75}
.md-body{background:#fff;color:#242424;font:20px/1.55 Georgia,'Times New Roman',serif;padding:22px 24px;border:1px solid #444;max-height:46vh;overflow:auto;outline:none;text-align:left}
.md-body:focus{box-shadow:0 0 0 2px #7aa7ff}
.md-body h1{font:700 30px/1.2 system-ui,sans-serif;margin:0 0 6px;color:#242424}
.md-body h2{font:400 21px/1.35 system-ui,sans-serif;color:#6b6b6b;margin:0 0 18px}
.md-body h3{font:700 24px/1.25 system-ui,sans-serif;margin:26px 0 6px;color:#242424}
.md-body h4{font:700 19px/1.3 system-ui,sans-serif;margin:20px 0 4px;color:#242424}
.md-body p{margin:0 0 16px}
.md-body img{max-width:100%;height:auto;display:block;margin:0 auto}
.md-body figure{margin:18px 0}
.md-body figcaption{font:14px/1.4 system-ui,sans-serif;color:#6b6b6b;text-align:center;margin-top:6px}
.md-body blockquote{border-left:3px solid #242424;margin:0 0 16px;padding-left:18px;font-style:italic}
.md-body a{color:inherit;text-decoration:underline}
.md-body hr{border:0;text-align:center;margin:24px 0}.md-body hr::before{content:'. . .';letter-spacing:.6em;color:#6b6b6b}
.md-dlg{background:#0e0e0e;color:#ede9e2;border:1px solid #333;padding:22px;width:min(680px,94vw);max-height:90vh;font:15px/1.4 Archivo,Inter,system-ui,sans-serif}
.md-dlg::backdrop{background:#000b}
.md-dlg h2.md-t{font:700 26px/1.2 inherit;margin:0 0 12px;color:#fff}
.md-dlg .md-note{font-size:13px;color:#9a968e;margin:8px 0 0}
.md-dlg .md-say{min-height:18px;font-size:13px;color:#9fd19a;margin-top:8px}
.md-b{display:inline-flex;align-items:center;min-height:34px;padding:0 12px;border:1px solid #444;background:none;color:#ede9e2;font:600 13px inherit;cursor:pointer;border-radius:2px}
.md-b.solid{background:#ede9e2;color:#111;border-color:#ede9e2}
.md-acts{display:flex;justify-content:flex-end;margin-top:14px}
.md-seo{display:grid;gap:8px;margin:0 0 12px}.md-seo label{display:block;font-size:14px;font-weight:700}
.md-row{display:flex;gap:6px;align-items:flex-start;margin-top:4px}.md-row input,.md-row textarea{flex:1;font:15px/1.4 system-ui,sans-serif;padding:8px;background:#fff;color:#242424;border:1px solid #444;resize:vertical}
.md-n{font-weight:400;font-size:13px;opacity:.75;margin-left:6px}`;
function style() { if (document.getElementById('md-css')) return; const s = document.createElement('style'); s.id = 'md-css'; s.textContent = CSS; document.head.append(s); }

// a story page: standalone window. Edits to a built story's copy are kept in this browser.
function openFromPage() {
  const pg = fromPage(); if (!pg) return false;
  style();
  const key = 'lr-medium:' + location.pathname;
  const get = () => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
  const put = v => { try { v ? localStorage.setItem(key, v) : localStorage.removeItem(key); } catch {} };
  const d = document.createElement('dialog'); d.className = 'md-dlg';
  d.innerHTML = `<h2 class="md-t">Medium version</h2>${STEPS}${TOOLS}${SEO}<p class="md-state" id="mdState"></p><div class="md-body" id="mdBody" contenteditable="true" spellcheck="true" aria-label="Medium version of the story"></div>
<p class="md-note">Topics: ${esc(pg.topics.join(', '))}. Your edits here are kept in this browser.</p><div class="md-say" aria-live="polite"></div><div class="md-acts"><button type="button" class="md-b solid" data-close>Done</button></div>`;
  document.body.append(d);
  const sayEl = d.querySelector('.md-say');
  wire(d, { url: pg.url, topics: pg.topics, slug: pg.slug, seo: seo(pg.meta), build: () => compose(pg.parts), saved: get(), onSave: put, say: m => { sayEl.textContent = m; } });
  d.querySelector('[data-close]').onclick = () => d.close();
  d.addEventListener('close', () => d.remove());
  d.showModal();
  return true;
}

window.LRMedium = { SEO, seo, photos, forPaste, style, clean, compose, topics, fromPage, wire, openFromPage, STEPS, TOOLS, absUrl, PINES };
})();
