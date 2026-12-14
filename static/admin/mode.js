// Admin mode: page tools for signed-in admins on loveridden.com, The Wolf Den and PINES.
// Loaded by /ticker/ticker.js only when the lr_admin hint cookie is set; every action is checked by the server.
(() => {
'use strict';
if (window.__lrAdmin || /^\/admin(\/|$)/.test(location.pathname)) return;
window.__lrAdmin = true;

const MAIN = /(^|\.)loveridden\.com$/.test(location.hostname) ? location.protocol + '//loveridden.com' : '';
const onPines = location.hostname.startsWith('pines.');
const served = p => (onPines ? '/pines' : '') + p;              // path as the server sees it (locks, hidden pages)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const api = async (path, method = 'GET', data) => {
  const r = await fetch(path, { method, credentials: 'include', headers: data ? { 'content-type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined });
  const b = (r.headers.get('content-type') || '').includes('json') ? await r.json() : {};
  if (!r.ok) throw new Error(b.error || `Something went wrong (${r.status}).`);
  return b;
};

const css = `
.lra-pill{position:fixed;left:14px;bottom:14px;z-index:2147483000;font:600 14px/1.2 Archivo,Inter,system-ui,sans-serif;color:#ede9e2}
.lra-pill>button{display:flex;align-items:center;gap:8px;background:#111;color:#ede9e2;border:1px solid #3a3a3a;border-radius:999px;padding:9px 14px;cursor:pointer;box-shadow:0 6px 22px #0006;font:inherit}
.lra-pill>button i{width:8px;height:8px;border-radius:50%;background:#7c7c7c}.lra-on>button i{background:#9fd19a}
.lra-panel{position:absolute;left:0;bottom:calc(100% + 8px);width:min(330px,calc(100vw - 28px));max-height:min(70vh,560px);overflow:auto;background:#0e0e0e;border:1px solid #333;padding:14px;box-shadow:0 14px 40px #000a}
.lra-panel h4{margin:0 0 2px;font:700 16px/1.3 inherit;color:#fff}
.lra-panel p{margin:0 0 10px;font-weight:400;color:#9a968e;font-size:13px;line-height:1.4}
.lra-sec{border-top:1px solid #262626;padding-top:12px;margin-top:12px}
.lra-sec:first-child{border:0;margin:0;padding:0}
.lra-row{display:flex;flex-wrap:wrap;gap:6px}
.lra-b{display:inline-flex;align-items:center;min-height:34px;padding:0 12px;border:1px solid #444;background:none;color:#ede9e2;font:600 13px inherit;cursor:pointer;text-decoration:none;border-radius:2px}
.lra-b:hover{border-color:#ede9e2}.lra-b.bad{color:#ff8a80;border-color:#5a2a27}.lra-b.bad:hover{border-color:#ff8a80}
.lra-b.solid{background:#ede9e2;color:#000;border-color:#ede9e2}
.lra-sw{display:flex;align-items:center;justify-content:space-between;gap:10px;font-weight:500;font-size:14px;cursor:pointer}
.lra-sw input{width:18px;height:18px;margin:0}
.lra-msg{font-size:13px;margin-top:8px;color:#9fd19a;min-height:1em}.lra-msg.bad{color:#ff8a80}
.lra-banner{position:sticky;top:0;z-index:2147482999;background:#e7c25b;color:#1b1408;font:600 14px/1.3 Archivo,Inter,system-ui,sans-serif;padding:9px 14px;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap}
.lra-banner button{background:#1b1408;color:#e7c25b;border:0;padding:6px 12px;font:inherit;cursor:pointer}
.lra-tools{position:absolute;top:6px;right:6px;z-index:5;display:flex;gap:4px}
.lra-tools button,.lra-tools a{background:#111d;color:#fff;border:0;border-radius:4px;font:600 12px/1 Archivo,Inter,system-ui,sans-serif;padding:6px 8px;cursor:pointer;text-decoration:none;backdrop-filter:blur(6px)}
.lra-tools .bad{color:#ffb0a8}
.lra-host{position:relative}
.lra-gone{opacity:.45}
.lra-tag{display:inline-block;background:#e7c25b;color:#1b1408;font:700 11px/1 Archivo,system-ui,sans-serif;padding:3px 6px;border-radius:3px;margin-left:6px;vertical-align:middle}
.lra-dlg{border:1px solid #333;background:#0e0e0e;color:#ede9e2;padding:20px;max-width:min(420px,92vw);font:15px/1.5 Archivo,Inter,system-ui,sans-serif}
.lra-dlg::backdrop{background:#000a}
.lra-dlg h3{margin:0 0 8px;font-size:20px}.lra-dlg p{color:#bdb8ae;margin:0 0 14px}
.lra-dlg .lra-row{justify-content:flex-end}
body.lra-off .lra-tools{display:none}
@media (prefers-reduced-motion:no-preference){.lra-panel{animation:lra-in .14s ease-out}@keyframes lra-in{from{opacity:0;transform:translateY(6px)}}}
@media print{.lra-pill,.lra-banner,.lra-tools{display:none}}`;

function ask(title, text, yes, bad) {
  return new Promise(res => {
    const d = document.createElement('dialog'); d.className = 'lra-dlg';
    d.innerHTML = `<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="lra-row"><button class="lra-b" value="">Cancel</button><button class="lra-b ${bad ? 'bad' : 'solid'}" value="y">${esc(yes)}</button></div>`;
    d.addEventListener('click', e => { if (e.target.tagName === 'BUTTON') { d.close(e.target.value); } });
    d.addEventListener('close', () => { res(d.returnValue === 'y'); d.remove(); });
    document.body.appendChild(d); d.showModal();
  });
}

// ---------- what's on this page ----------
function context() {
  const p = location.pathname, art = document.querySelector('article[data-article]'); let m0;
  const c = { path: p, served: served(p) };
  if (art && /^\d+$/.test(art.dataset.article)) c.articleId = +art.dataset.article;
  else if (onPines && document.querySelector('.story-crumbs') && (m0 = p.match(/^\/[a-z]+\/\d{4}(?:-\d{2})?\/([a-z0-9-]+)\/$/))) c.repoStory = m0[1];
  let m;
  if (onPines && (m = p.match(/^\/schools\/([a-z0-9-]+)\/$/))) c.school = m[1];
  if (!onPines && p.startsWith('/wolf-den')) c.school = 'san-augustine-wolves';
  if (onPines && (m = p.match(/^\/districts\/([a-z0-9-]+)\/$/))) c.district = m[1];
  c.title = (document.querySelector('h1') || {}).textContent || document.title;
  return c;
}

let me, ctx, articles = [], hidden = [], locks = [], recent = [], on = store.get('lr-admin-mode') !== 'off';
const bySlug = () => new Map(articles.map(a => [a.slug, a]));
const hiddenSet = () => new Set(hidden.map(h => h.path));
// a story link: /<sport>/<season>/<slug>/ → { slug, path }
const slugOf = href => { try { const u = new URL(href, location.href); if (!u.hostname.startsWith('pines.')) return null; const m = u.pathname.match(/^\/[a-z]+\/\d{4}(?:-\d{2})?\/([a-z0-9-]+)\/$/); return m && !/^(playoffs|week-\d+)$/.test(m[1]) ? { slug: m[1], path: u.pathname } : null; } catch { return null; } };

async function load() {
  const r = await Promise.all([api('/api/admin/articles').catch(() => ({ articles: [] })), api('/api/admin/hidden').catch(() => ({ hidden: [] })), api('/api/admin/locks').catch(() => ({ locks: [] }))]);
  articles = r[0].articles || []; hidden = r[1].hidden || []; locks = r[2].locks || [];
  // the activity log entries about this page
  const targets = [ctx.served.endsWith('/') ? ctx.served : ctx.served + '/', ctx.articleId && `article:${ctx.articleId}`, ctx.school && `school:${ctx.school}`].filter(Boolean);
  try { recent = (await api('/api/admin/activity?limit=5&target=' + encodeURIComponent(targets.join(',')))).entries || []; } catch { recent = []; }
}

// ---------- panel ----------
let pill, panel, msgEl;
const say = (t, bad) => { if (msgEl) { msgEl.textContent = t; msgEl.className = 'lra-msg' + (bad ? ' bad' : ''); } };
const run = fn => async () => { try { say('Working…'); await fn(); } catch (e) { say(e.message, true); } };

function sections() {
  const out = [];
  const edit = id => `${MAIN}/admin/editor/?id=${id}`;
  // story on this page
  if (ctx.articleId) {
    const a = articles.find(x => x.id === ctx.articleId);
    const st = a ? (a.status === 'published' && a.publish_at > Date.now() / 1000 ? 'Scheduled' : { published: 'Live', draft: 'Draft', unpublished: 'Taken down' }[a.status] || a.status) : '';
    out.push(`<div class="lra-sec"><h4>This story</h4><p>From the story editor${st ? ' · ' + st : ''}</p><div class="lra-row">
      <a class="lra-b solid" href="${edit(ctx.articleId)}">Edit</a>
      ${a && a.status === 'published' ? `<a class="lra-b" href="${edit(ctx.articleId)}&medium=1">Medium version</a>` : ''}
      ${a && a.status === 'published' ? '<button class="lra-b" data-a="takedown">Take down</button>' : ''}
      <button class="lra-b bad" data-a="delete-article">Delete</button></div></div>`);
  } else if (ctx.repoStory) {
    const h = hidden.find(x => x.path === ctx.served);
    out.push(`<div class="lra-sec"><h4>This story</h4><p>${h ? (h.remove ? 'Deleted: its file comes out of the site at the next build.' : 'Hidden from visitors.') : "Written in the site files, so it's changed there. You can hide or delete it here."}</p><div class="lra-row">
      ${h ? '<button class="lra-b solid" data-a="unhide">Bring it back</button>' : '<button class="lra-b" data-a="medium">Medium version</button><button class="lra-b" data-a="hide">Hide</button><button class="lra-b bad" data-a="delete-repo">Delete</button>'}</div></div>`);
  }
  if (!ctx.articleId && !ctx.repoStory && document.querySelector('.lra-tools')) out.push('<div class="lra-sec"><h4>Stories on this page</h4><p>Each story has Edit, Take down or Hide buttons in its corner. Hidden stories stay here, faded, so you can bring them back.</p></div>');
  if (ctx.school) out.push(`<div class="lra-sec"><h4>${esc(ctx.school === 'san-augustine-wolves' && !onPines ? 'San Augustine' : 'This school')}</h4><p>Add, fix or remove games in its history. Changes go in a batch you submit from Admin.</p><div class="lra-row"><a class="lra-b" href="${MAIN}/admin/#history:${esc(ctx.school)}">Edit game history</a>${onPines ? '' : `<a class="lra-b" href="${location.protocol}//pines.loveridden.com/schools/${esc(ctx.school)}/">PINES page</a>`}</div></div>`);
  // lock: same matching as the Worker (strictest level, then the longest path); a section root locks everything under it, so it isn't offered here
  const lk = lockOf(), own = lk && lk.path === lockPath();
  const root = ['/', '/pines', '/wolf-den'].includes(lockPath());
  if (!root || lk) out.push(`<div class="lra-sec"><h4>Who can see this page</h4><p>${lk ? (lk.level === 'admin' ? 'Admins only' : 'Signed-in members only') + (own ? '' : `, because all of ${esc(lk.path)} is locked. Change that under Admin → Locked pages.`) : 'Everyone'}</p><div class="lra-row">
    ${own ? '<button class="lra-b" data-a="unlock">Open to everyone</button>' : lk ? '' : '<button class="lra-b" data-a="lock-member">Members only</button><button class="lra-b" data-a="lock-admin">Admins only</button>'}</div></div>`);
  if (recent.length) out.push(`<div class="lra-sec"><h4>Recent changes here</h4>${recent.map(e => `<p style="margin:0 0 6px;color:#d9d5cd">${esc(e.summary)}<br><span style="color:#8d8981">${esc(e.user_name || 'Someone')} · ${new Date(e.at * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></p>`).join('')}<a class="lra-b" href="${MAIN}/admin/#activity" style="margin-top:4px">All activity</a></div>`);
  out.push(`<div class="lra-sec"><div class="lra-row"><a class="lra-b" href="${MAIN}/admin/editor/?new=1">New story</a><a class="lra-b" href="${MAIN}/admin/editor/">Stories</a><a class="lra-b" href="${MAIN}/admin/#ticker">Ticker</a><a class="lra-b" href="${MAIN}/admin/">Admin</a></div></div>`);
  out.push(`<div class="lra-sec"><label class="lra-sw">Show admin tools on pages<input type="checkbox" id="lraOn" ${on ? 'checked' : ''}></label><p style="margin-top:6px">Signed in as ${esc(me.name || me.email)}. Visitors never see any of this.</p><div class="lra-msg" id="lraMsg"></div></div>`);
  return out.join('');
}

const lockPath = () => { let s = ctx.served.toLowerCase().replace(/\/index\.html?$/, '').replace(/\.html?$/, ''); if (s.length > 1) s = s.replace(/\/+$/, ''); return s || '/'; };
function lockOf() {
  const p = lockPath(); let best = null;
  const rank = l => (l.level === 'admin' ? 2 : 1);
  for (const l of locks) { if (!(l.path === '/' || p === l.path || p.startsWith(l.path + '/'))) continue; if (!best || rank(l) > rank(best) || (rank(l) === rank(best) && l.path.length > best.path.length)) best = l; }
  return best;
}

const ACTIONS = {
  async takedown() { if (!await ask('Take down this story?', 'It comes off PINES, The Wolf Den and tickers right away. It stays in the editor as a draft.', 'Take down')) return; await api(`/api/admin/articles/${ctx.articleId}/unpublish`, 'POST', {}); location.href = `${MAIN}/admin/editor/?id=${ctx.articleId}`; },
  async 'delete-article'() { if (!await ask('Delete this story?', "It comes off the site right away and the next build removes its page. This can't be undone here.", 'Delete', true)) return; await api(`/api/admin/articles/${ctx.articleId}`, 'DELETE', {}); location.href = '/'; },
  // the Medium copy of a story built from the site files (editor stories open it in the editor, where edits save with the story)
  async medium() {
    if (!window.LRMedium) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/admin/medium.js'; s.onload = ok; s.onerror = () => no(new Error('Couldn\'t load the Medium tool.')); document.head.append(s); });
    say(LRMedium.openFromPage() ? '' : 'No story found on this page.');
  },
  async hide() { await api('/api/admin/hidden', 'POST', { path: ctx.served, note: ctx.title }); location.reload(); },
  async 'delete-repo'() { if (!await ask('Delete this story?', 'Visitors stop seeing it right away. The next build deletes its file from the site (git keeps a copy). Until then you can bring it back.', 'Delete', true)) return; await api('/api/admin/hidden', 'POST', { path: ctx.served, note: ctx.title, remove: true }); location.reload(); },
  async unhide() { await api('/api/admin/hidden', 'DELETE', { path: ctx.served }); location.reload(); },
  async 'lock-member'() { await api('/api/admin/locks', 'POST', { path: ctx.served, level: 'member', note: ctx.title.slice(0, 80) }); await refresh(); say('Members only now.'); },
  async 'lock-admin'() { if (!await ask('Admins only?', 'Everyone else is sent to sign in, or told the page is for admins.', 'Lock it')) return; await api('/api/admin/locks', 'POST', { path: ctx.served, level: 'admin', note: ctx.title.slice(0, 80) }); await refresh(); say('Admins only now.'); },
  async unlock() { await api('/api/admin/locks', 'DELETE', { path: lockPath() }); await refresh(); say('Open to everyone.'); },
};

function draw() {
  panel.innerHTML = sections(); msgEl = panel.querySelector('#lraMsg');
  panel.querySelectorAll('[data-a]').forEach(b => b.addEventListener('click', run(() => ACTIONS[b.dataset.a]())));
  panel.querySelector('#lraOn').addEventListener('change', e => { on = e.target.checked; store.set('lr-admin-mode', on ? 'on' : 'off'); apply(); });
}
async function refresh() { await load(); draw(); decorate(); }
function apply() { pill.classList.toggle('lra-on', on); document.body.classList.toggle('lra-off', !on); pill.querySelector('span').textContent = on ? 'Admin mode' : 'Admin'; }

// ---------- inline tools on story links (front page, lists) ----------
function decorate() {
  document.querySelectorAll('.lra-tools').forEach(t => t.remove());
  document.querySelectorAll('.lra-gone').forEach(t => t.classList.remove('lra-gone'));
  if (!onPines) return;
  const map = bySlug(), hid = hiddenSet();
  document.querySelectorAll('.rows li, a.lead, .sc, .story-card, .stories li').forEach(el => {
    const a = el.matches('a') ? el : el.querySelector('a[href]'); if (!a) return;
    const sl = slugOf(a.href); if (!sl) return;
    const slug = sl.slug, hidPath = '/pines' + sl.path;
    const art = map.get(slug), isHid = hid.has(hidPath);
    const host = el.matches('a') ? el : el; host.classList.add('lra-host');
    if (isHid) host.classList.add('lra-gone');
    const t = document.createElement('span'); t.className = 'lra-tools';
    t.innerHTML = art ? `<button data-x="edit">Edit</button>${art.status === 'published' ? '<button class="bad" data-x="down">Take down</button>' : ''}`
      : isHid ? '<button data-x="unhide">Bring back</button>' : '<button class="bad" data-x="hide">Hide</button>';
    t.addEventListener('click', async e => {
      const x = e.target.dataset.x; if (!x) return;
      e.preventDefault(); e.stopPropagation();
      if (x === 'edit') return (location.href = `${MAIN}/admin/editor/?id=${art.id}`);
      try {
        if (x === 'down') { if (!await ask('Take down this story?', 'It comes off the site right away and stays in the editor as a draft.', 'Take down')) return; await api(`/api/admin/articles/${art.id}/unpublish`, 'POST', {}); el.remove(); return; }
        if (x === 'hide') await api('/api/admin/hidden', 'POST', { path: hidPath, note: (el.querySelector('h2,h3') || a).textContent.trim().slice(0, 200) });
        if (x === 'unhide') await api('/api/admin/hidden', 'DELETE', { path: hidPath });
        await refresh();
      } catch (err) { alert(err.message); }
    });
    host.appendChild(t);
  });
}

// ---------- start ----------
async function start() {
  try { me = (await api('/api/me')).user; } catch { return; }
  if (!me || me.role !== 'admin') return;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  ctx = context();
  await load();
  pill = document.createElement('div'); pill.className = 'lra-pill';
  pill.innerHTML = '<button type="button" aria-expanded="false" aria-controls="lraPanel"><i></i><span>Admin mode</span></button><div class="lra-panel" id="lraPanel" role="dialog" aria-label="Admin tools" hidden></div>';
  document.body.appendChild(pill);
  panel = pill.querySelector('.lra-panel');
  const btn = pill.querySelector('button');
  btn.addEventListener('click', () => { const open = panel.hidden; panel.hidden = !open; btn.setAttribute('aria-expanded', open); if (open) draw(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.focus(); } });
  document.addEventListener('click', e => { if (!pill.contains(e.target) && !e.target.closest('.lra-dlg')) { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  apply();
  // banner when an admin is looking at something visitors can't see
  const h = hidden.find(x => x.path === ctx.served);
  const art = ctx.articleId && articles.find(a => a.id === ctx.articleId);
  const note = h ? (h.remove ? 'Deleted: visitors can\'t see this page, and its file comes out at the next build.' : 'Hidden: visitors can\'t see this page.') : art && art.status !== 'published' ? 'Not public: this story isn\'t published.' : '';
  if (note) {
    const b = document.createElement('div'); b.className = 'lra-banner';
    b.innerHTML = `<span>${esc(note)}</span>${h ? '<button type="button">Bring it back</button>' : ''}`;
    const bb = b.querySelector('button'); if (bb) bb.addEventListener('click', run(ACTIONS.unhide));
    document.body.prepend(b);
  }
  decorate();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
