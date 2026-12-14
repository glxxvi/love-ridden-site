// PINES articles from the online editor: storage, cleaning, rendering and the public pages.
//
// Published articles show on pines.loveridden.com/<slug>/ right away: the Worker drops them into a page frame the
// PINES build makes (/online-shell/, with lr-head and lr-main spots), so they look exactly like built stories. They also show at once on the PINES
// front page, The Wolf Den and the ticker. The next build (scripts/sync-articles.mjs) writes them into
// pines/content/stories/ as regular pages, photos included.

import { teamColor, storyTeam, PALETTE } from './team-theme.js';
import { SPORTS, ROUNDS, storyPath, STORY_PATH, cleanSport, cleanSeason, cleanWeek, cleanRound, defaultSeason } from './story-paths.js';

const SITE = 'https://pines.loveridden.com';
const RESERVED = new Set(['schools', 'districts', 'map', 'stories', 'feeds', 'images', 'icons', 'brand', 'online-shell', 'media', 'api', 'account', 'admin', 'home', 'logos', 'ticker']);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const parse = s => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

// ---------- cleaning ----------
// Admins can write HTML and CSS. Scripts, event handlers and outside embeds (other than known video/map players)
// are taken out so a stolen admin session can't turn an article into an attack on readers.
const EMBEDS = /^https:\/\/(www\.)?(youtube(-nocookie)?\.com\/embed\/|player\.vimeo\.com\/video\/|www\.hudl\.com\/embed|open\.spotify\.com\/embed|www\.google\.com\/maps\/embed|w\.soundcloud\.com\/player)/i;
export function cleanHtml(html) {
  let s = String(html || '').slice(0, 400000).replace(/[\u0001\u0002]/g, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(script|style|noscript|template|object|applet|frameset|form)\b[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<\/?(script|style|link|meta|base|object|embed|applet|frame|frameset|form|input|button|textarea|select)\b[^>]*>/gi, '');
  s = s.replace(/<iframe\b([^>]*)>([\s\S]*?)<\/iframe\s*>/gi, (m, attrs) => {
    const src = (attrs.match(/\ssrc\s*=\s*("([^"]*)"|'([^']*)')/i) || [])[2] || '';
    return EMBEDS.test(src) ? `\u0001${esc(src)}\u0002` : '';
  });
  s = s.replace(/<\/?iframe\b[^>]*>/gi, '');
  s = s.replace(/\s(on[a-z]+|srcdoc|formaction)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/\s(href|src|xlink:href|action|poster|background)\s*=\s*("|')\s*(javascript|vbscript|data:(?!image\/(png|jpe?g|gif|webp|avif)))[^"']*\2/gi, ' $1="#"');
  s = s.replace(/\u0001([^\u0002]*)\u0002/g, '<div class="embed"><iframe src="$1" loading="lazy" allowfullscreen allow="encrypted-media; picture-in-picture; fullscreen" title="Embedded video"></iframe></div>');
  return s.trim();
}

// Scope an article's CSS so it only styles that article: every selector gets [data-article="ID"] in front.
export function scopeCss(css, id) {
  const scope = `[data-article="${id}"]`;
  let s = String(css || '').slice(0, 60000).replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;?/gi, '').replace(/<\/?style/gi, '');
  const scoped = sel => sel.split(/,(?![^(]*\))/).map(x => x.trim()).filter(Boolean).map(x => {
    if (/^(html|body|:root)\b/i.test(x)) return x.replace(/^(html|body|:root)/i, scope);
    if (x.startsWith(scope)) return x;
    return `${scope} ${x}`;
  }).join(', ');
  function walk(src) {
    let out = '', i = 0;
    while (i < src.length) {
      const open = src.indexOf('{', i);
      if (open < 0) break;
      const head = src.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < src.length && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
      const body = src.slice(open + 1, j - 1);
      if (/^@(media|supports|container|layer)\b/i.test(head)) out += `${head}{${walk(body)}}`;
      else if (/^@/.test(head)) out += `${head}{${body}}`; // @keyframes, @font-face: as written
      else if (head) out += `${scoped(head)}{${body}}`;
      i = j;
    }
    return out;
  }
  return walk(s);
}

export const slugify = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'story';

// Look options from the editor's Style panel, turned into classes and an accent color on the article
const LOOKS = { width: ['normal', 'wide'], dropcap: [false, true], headline: ['standard', 'big', 'serif'], photo: ['standard', 'full'] };
function styleOf(s) {
  s = s && typeof s === 'object' ? s : {};
  const out = {};
  for (const [k, opts] of Object.entries(LOOKS)) out[k] = opts.includes(s[k]) ? s[k] : opts[0];
  out.accent = /^#[0-9a-f]{6}$/i.test(s.accent || '') ? s.accent.toLowerCase() : '';
  return out;
}
export function styleAttrs(st) {
  st = styleOf(st);
  const cls = [st.width === 'wide' && 'a-wide', st.dropcap && 'a-dropcap', st.headline !== 'standard' && `a-head-${st.headline}`, st.photo === 'full' && 'a-photo-full'].filter(Boolean).join(' ');
  return { cls, accent: st.accent };
}
const cleanText = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
function cleanData(d, has) {
  d = d && typeof d === 'object' ? d : {};
  const teams = (Array.isArray(d.teams) ? d.teams : []).map(String).filter(has).slice(0, 12);
  let game = null;
  if (d.game && Array.isArray(d.game.teams) && d.game.teams.length === 2 && d.game.teams.every(has)) {
    const sc = (d.game.scores || []).map(n => parseInt(n, 10));
    game = { teams: d.game.teams.map(String), scores: sc.length === 2 && sc.every(n => n >= 0 && n < 256) ? sc : null, status: cleanText(d.game.status || 'Final', 30) };
  }
  const img = d.image && typeof d.image === 'object' && /^(\/media\/\d+\.webp|\/images\/[\w/.-]+|https:\/\/[\w./%-]+)$/.test(d.image.src || '')
    ? { src: d.image.src, alt: cleanText(d.image.alt, 300), caption: cleanText(d.image.caption, 400), credit: cleanText(d.image.credit, 120), focus: cleanText(d.image.focus, 20) } : null;
  return {
    label: cleanText(d.label, 40), district: cleanText(d.district, 80), summary: cleanText(d.summary, 400), author: cleanText(d.author, 80),
    sport: cleanSport(d.sport), season: cleanSeason(d.season) || defaultSeason(cleanSport(d.sport)), week: cleanWeek(d.week), round: cleanRound(d.round),
    teams, featured: !!d.featured, game, image: img, template: cleanText(d.template, 40), seoTitle: cleanText(d.seoTitle, 90), hideDate: !!d.hideDate,
    style: styleOf(d.style),
    theme: d.theme === 'none' ? 'none' : has(String(d.theme || '')) ? String(d.theme) : '',
    // the hand-edited Medium copy (Story editor → More → Medium version); never shown on PINES
    medium: typeof d.medium === 'string' ? d.medium.slice(0, 200000) : '',
  };
}

// A story's address; stories saved before seasons were recorded take the season of their publish date
export const pathOf = a => storyPath(a.slug, a.data || {}, ((a.published_at || a.publish_at || a.created_at || Date.now() / 1000)) * 1000);

// ---------- rendering ----------
// PINES › Football › 2026 › Region final (same as pines/layouts/page.html)
function crumbs(d) {
  const sp = cleanSport(d.sport), se = cleanSeason(d.season) || defaultSeason(sp), base = `/${sp}/${se}/`;
  const last = d.round ? ` › <a href="${base}playoffs/#${d.round}">${ROUNDS[d.round]}</a>` : d.week != null ? ` › <a href="${base}week-${d.week}/">Week ${d.week}</a>` : '';
  return `<nav class="crumbs story-crumbs" aria-label="Breadcrumb"><a href="/">PINES</a> › <a href="/${sp}/">${SPORTS[sp].label}</a> › <a href="${base}">${se}</a>${last}</nav>`;
}
const words = html => String(html).replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
const longDate = t => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(t * 1000));
const rgb = c => (Array.isArray(c) && c.length >= 3 ? `rgb(${c[0]} ${c[1]} ${c[2]})` : 'rgb(31 66 49)');

function matchup(game, byId) {
  const [a, b] = game.teams.map(id => byId.get(id));
  const tm = s => (s ? `<img src="/logos/schools/${esc(s.logo)}" alt=""><b>${esc(s.n)}</b>` : '');
  const sc = game.scores ? `${game.scores[0]}<span class="dim">-${game.scores[1]}</span>` : '<span class="dim">vs</span>';
  return `<div class="match"><div class="glow l" style="background:${rgb(a && a.p)}"></div><div class="glow r" style="background:${rgb(b && b.p)}"></div>
  <div class="tm">${tm(a)}</div><div class="score">${sc}<small>${esc(String(game.status || 'Final').toUpperCase())}</small></div><div class="tm">${tm(b)}</div></div>`;
}
const smallOf = src => (/^\/media\/\d+\.webp$/.test(src) ? src.replace('.webp', '-800.webp') : '');

// The article's head tags and main markup (same structure as PINES' page layout)
export function renderArticle(a, byId, { preview = false } = {}) {
  const d = a.data, id = a.id || 'preview', when = a.publish_at || a.updated_at || Math.floor(Date.now() / 1000);
  const url = SITE + pathOf(a);
  const desc = d.summary || String(a.html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  const img = d.image ? (d.image.src.startsWith('http') ? d.image.src : SITE + d.image.src) : 'https://loveridden.com/home/courthouse.jpg';
  const title = `${d.seoTitle || a.title} | PINES Network`;
  const ld = { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: a.title, description: desc, datePublished: new Date(when * 1000).toISOString(), dateModified: new Date((a.updated_at || when) * 1000).toISOString(), author: { '@type': d.author ? 'Person' : 'Organization', name: d.author || 'PINES staff' }, publisher: { '@type': 'Organization', name: 'PINES Network', url: SITE + '/' }, mainEntityOfPage: url, image: [img] };
  const head = `<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${preview ? `<base href="${SITE}/" target="_blank"><meta name="robots" content="noindex">` : `<link rel="canonical" href="${esc(url)}">`}
<meta property="og:site_name" content="PINES Network"><meta property="og:type" content="article"><meta property="og:title" content="${esc(a.title)}">
<meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(a.title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(img)}">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`;
  const look = styleAttrs(d.style);
  const kick = [d.label, d.district].filter(Boolean).map(esc).join(' · ');
  const mins = Math.max(1, Math.round(words(a.html) / 212));
  const lead = d.image ? `<figure class="photo lead-photo"><img src="${esc(d.image.src)}"${smallOf(d.image.src) ? ` srcset="${smallOf(d.image.src)} 800w, ${esc(d.image.src)} 1600w" sizes="(max-width: 760px) 100vw, 980px"` : ''} alt="${esc(d.image.alt)}"${d.image.focus ? ` style="object-position:${esc(d.image.focus)}"` : ''} fetchpriority="high">${d.image.caption || d.image.credit ? `<figcaption>${esc(d.image.caption)}${d.image.credit ? ` <span class="credit">Photo: ${esc(d.image.credit)}</span>` : ''}</figcaption>` : ''}</figure>` : '';
  const css = a.css ? `<style>${scopeCss(a.css, id)}</style>` : '';
  const main = `${preview ? '<div class="preview-bar" style="position:sticky;top:0;z-index:30;background:#e7c25b;color:#1b1408;text-align:center;font:700 14px Inter,system-ui,sans-serif;padding:8px">Preview: only admins can see this</div>' : ''}<article data-article="${esc(id)}"${look.cls ? ` class="${look.cls}"` : ''}${look.accent ? ` style="--accent:${look.accent}"` : ''}>
  ${d.game ? `<div class="story-hero"><div class="wrap story-wrap">${matchup(d.game, byId)}</div></div>` : ''}
  <div class="wrap story-wrap story-head">${crumbs(d)}${kick ? `<p class="kick">${kick}</p>` : ''}<h1>${esc(a.title || 'Untitled')}</h1>${d.summary ? `<p class="dek">${esc(d.summary)}</p>` : ''}
    <p class="by">${esc(d.author || 'PINES staff')}${d.hideDate ? '' : ` · ${esc(longDate(when))}`} · ${mins} min read</p>
    ${(d.teams || []).length ? `<p class="story-schools">${d.teams.map(id => byId.get(id)).filter(Boolean).map(s => `<a href="/schools/${esc(s.id)}/"><img src="/logos/schools/${esc(s.logo)}" alt="" width="22" height="22">${esc(s.n)}</a>`).join('')}</p>` : ''}</div>
  ${lead}
  <div class="prose">${a.html}</div>
</article>${css}`;
  return { head, main };
}

async function assetText(env, path) {
  try { const r = await env.ASSETS.fetch(new Request('https://assets.invalid' + path)); return r.ok ? await r.text() : null; } catch { return null; }
}
let schoolsCache = null;
export async function schoolMap(env) {
  if (schoolsCache && Date.now() - schoolsCache.at < 3600000) return schoolsCache.map;
  let list = []; try { list = JSON.parse((await assetText(env, '/tools/football/schools.json')) || '[]'); } catch {}
  schoolsCache = { at: Date.now(), map: new Map(list.map(s => [s.id, s])) };
  return schoolsCache.map;
}
export async function pageFor(env, a, opts) {
  const byId = await schoolMap(env);
  const shell = await assetText(env, '/pines/online-shell/index.html');
  const { head, main } = renderArticle(a, byId, opts);
  // page colors from the story's team, the same way built stories get them (pines/layouts/_partials/team-theme.html)
  const d = a.data || {}, tt = (() => { const id = storyTeam(d.theme, d.teams, d.game); return id && byId.get(id) ? teamColor(byId.get(id)) : ''; })();
  const html = shell
    ? shell.replace('<html lang="en"', `<html lang="en"${tt ? ` data-tt="${tt}"` : ''}`).replace(/(<meta name="?theme-color"? content=")[^"]*/, `$1${tt ? PALETTE[tt].band : '#1f4231'}`).replace(/<meta name="?lr-head-start"?>[\s\S]*?<meta name="?lr-head-end"?>/, head).replace(/<div id="?lr-main"?><\/div>/, main)
    : `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}</head><body><main>${main}</main></body></html>`;
  // Previews show in a sandboxed frame: scripts can't run there, and the stylesheet's integrity check can't either
  const out = opts && opts.preview ? html.replace(/\sintegrity="[^"]*"/g, '').replace(/\scrossorigin(="[^"]*")?/g, '').replace(/<script\b[\s\S]*?<\/script>/gi, '') : html;
  return new Response(out, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': opts && opts.preview ? 'private, no-store' : 'public, max-age=60' } });
}

const rowOf = r => ({ ...r, data: parse(r.data) });
const visible = (r, now) => r.status === 'published' && (r.publish_at || 0) <= now;

// ---------- public ----------
// pines.loveridden.com/<slug>/ for editor articles; null = let the static site answer
export async function articlePage(req, env, path) {
  if (!env.DB || req.method !== 'GET') return null;
  const m = path.match(STORY_PATH), old = !m && path.match(/^\/([a-z0-9][a-z0-9-]{1,89})\/?$/);
  if (!m && !(old && !RESERVED.has(old[1]))) return null;
  const slug = m ? m[3] : old[1];
  let row = null;
  try { row = await env.DB.prepare('SELECT * FROM articles WHERE slug = ?').bind(slug).first(); } catch { return null; }
  if (!row) return null;
  const a = rowOf(row), want = pathOf(a);
  const now = Math.floor(Date.now() / 1000);
  // an old one-part address (or a season/sport that changed): send readers to the story's address
  if (path !== want && (old || path.replace(/\/?$/, '/') !== want)) {
    if (!visible(row, now) && !row.published_at) return null;
    return new Response(null, { status: 301, headers: { location: want, 'cache-control': 'public, max-age=3600' } });
  }
  if (!visible(row, now)) {
    if (!row.published_at) return null; // never public: leave the path to the static site
    return new Response('<!DOCTYPE html><title>Not found | PINES</title><meta name="robots" content="noindex"><p style="font:18px system-ui;padding:40px">This story isn\'t available. <a href="/">PINES front page</a></p>', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60' } });
  }
  const changed = !row.synced_at || row.updated_at > row.synced_at;
  if (!changed) {
    const r = await env.ASSETS.fetch(new Request(new URL(`/pines${want}`, req.url)));
    if (r.ok) return null; // the built page is current
  }
  return pageFor(env, a);
}

// /media/<id>.webp and /media/<id>-800.webp
export async function mediaFile(env, path) {
  const m = path.match(/^\/media\/(\d+)(-800)?\.webp$/);
  if (!m || !env.DB) return null;
  const r = await env.DB.prepare(`SELECT ${m[2] ? 'COALESCE(small, big)' : 'big'} AS b FROM media WHERE id = ?`).bind(+m[1]).first();
  if (!r || !r.b) return new Response('Not found', { status: 404 });
  return new Response(r.b, { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*' } });
}

// Published articles for the front page, The Wolf Den and the ticker (newest first)
export async function recentArticles(env, { unsyncedOnly = false, limit = 20 } = {}) {
  if (!env.DB) return [];
  const now = Math.floor(Date.now() / 1000);
  let rows = [];
  try { rows = (await env.DB.prepare(`SELECT id, slug, title, data, publish_at, updated_at, synced_at FROM articles WHERE status = 'published' AND (publish_at IS NULL OR publish_at <= ?) ORDER BY publish_at DESC LIMIT ?`).bind(now, limit).all()).results || []; } catch { return []; }
  const byId = await schoolMap(env);
  return rows.filter(r => !unsyncedOnly || !r.synced_at || r.updated_at > r.synced_at).map(r => {
    const d = parse(r.data);
    const teams = d.game ? d.game.teams : d.teams || [];
    return { id: r.id, title: r.title, url: SITE + pathOf({ ...r, data: d }), path: pathOf({ ...r, data: d }), date: new Date((r.publish_at || r.updated_at) * 1000).toISOString().slice(0, 10), label: d.label || '', excerpt: d.summary || '', image: d.image ? (d.image.src.startsWith('http') ? d.image.src : SITE + d.image.src) : '', credit: d.image ? d.image.credit : '', game: d.game, teams, logos: teams.slice(0, 2).map(id => (byId.get(id) || {}).logo).filter(Boolean) };
  });
}

// ---------- admin API ----------
export async function articlesApi(path, m, req, env, ctx) {
  const { user, json, fail, body, now } = ctx;
  if (!path.startsWith('/api/admin/articles') && !path.startsWith('/api/admin/media') && !path.startsWith('/api/admin/article-templates')) return null;
  const byId = await schoolMap(env);
  const has = id => byId.has(id);
  const uniqueSlug = async (base, selfId) => {
    let s = slugify(base), n = 1;
    while (RESERVED.has(s) || await env.DB.prepare('SELECT id FROM articles WHERE slug = ? AND id != ?').bind(s, selfId || 0).first()) s = `${slugify(base)}-${++n}`;
    return s;
  };
  const revision = (a, note) => env.DB.prepare('INSERT INTO article_revisions (article_id, title, data, html, css, note, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(a.id, a.title, typeof a.data === 'string' ? a.data : JSON.stringify(a.data), a.html, a.css, note, now(), user.id).run();
  const get = async id => { const r = await env.DB.prepare('SELECT * FROM articles WHERE id = ?').bind(id).first(); return r ? rowOf(r) : null; };
  // What the editor works on: a live story's held edits if there are any, otherwise the story itself
  const editing = a => { const p = a.pending ? parse(a.pending) : null; const { pending, ...rest } = a; return p ? { ...rest, ...p, hasPending: true } : { ...rest, hasPending: false }; };
  const applyPending = async a => {
    if (!a.pending) return;
    const p = parse(a.pending);
    await env.DB.prepare('UPDATE articles SET title = ?, data = ?, html = ?, css = ?, pending = NULL WHERE id = ?').bind(p.title, JSON.stringify(p.data), p.html, p.css, a.id).run();
  };

  if (path === '/api/admin/articles' && m === 'GET') {
    const { results } = await env.DB.prepare(`SELECT a.id, a.slug, a.status, a.title, a.data, a.publish_at, a.published_at, a.updated_at, a.synced_at, u.name AS by_name FROM articles a LEFT JOIN users u ON u.id = a.updated_by WHERE a.status != 'deleted' ORDER BY a.updated_at DESC LIMIT 300`).all();
    return json({ articles: (results || []).map(r => { const d = parse(r.data); return { ...r, data: undefined, label: d.label, teams: d.game ? d.game.teams : d.teams, image: d.image ? d.image.src : '' }; }), now: now() });
  }

  if (path === '/api/admin/articles' && m === 'POST') {
    const b = await body(req);
    const title = cleanText(b.title || 'Untitled story', 160);
    const data = cleanData(b.data, has);
    const slug = await uniqueSlug(b.slug || title);
    const t = now();
    const r = await env.DB.prepare('INSERT INTO articles (slug, status, title, data, html, css, created_at, updated_at, created_by, updated_by) VALUES (?, \'draft\', ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(slug, title, JSON.stringify(data), cleanHtml(b.html), String(b.css || '').slice(0, 60000), t, t, user.id, user.id).run();
    return json({ ok: true, article: editing(await get(r.meta.last_row_id)) }, 201);
  }

  // live preview of unsaved work: POST the editor's state, get the page back
  if (path === '/api/admin/articles/render' && m === 'POST') {
    const b = await body(req);
    const a = { id: b.id || 'preview', slug: slugify(b.slug || b.title), title: cleanText(b.title, 160), data: cleanData(b.data, has), html: cleanHtml(b.html), css: String(b.css || ''), publish_at: b.publishAt || now(), updated_at: now() };
    return pageFor(env, a, { preview: true });
  }

  const am = path.match(/^\/api\/admin\/articles\/(\d+)(\/[a-z]+)?(\/(\d+))?$/);
  if (am) {
    const a = await get(+am[1]);
    if (!a || a.status === 'deleted') return fail(404, 'No such article.');
    const sub = am[2] || '';
    if (!sub && m === 'GET') {
      const { results } = await env.DB.prepare('SELECT r.id, r.note, r.created_at, u.name AS by_name FROM article_revisions r LEFT JOIN users u ON u.id = r.created_by WHERE r.article_id = ? ORDER BY r.id DESC LIMIT 50').bind(a.id).all();
      return json({ article: editing(a), revisions: results || [], now: now() });
    }
    if (!sub && m === 'PUT') {
      const b = await body(req);
      const e = editing(a);
      const title = cleanText(b.title ?? e.title, 160);
      let slug = a.slug;
      if (b.slug !== undefined && slugify(b.slug) !== a.slug) {
        if (a.published_at) return fail(400, 'The web address is fixed once a story has been published, so existing links keep working.');
        slug = await uniqueSlug(b.slug, a.id);
      }
      const data = cleanData(b.data ?? e.data, has), html = cleanHtml(b.html ?? e.html), css = String(b.css ?? e.css).slice(0, 60000);
      if (a.published_at) { data.sport = cleanSport(e.data.sport); data.season = cleanSeason(e.data.season) || data.season; } // its address stays put once published
      if (b.revision) await revision(e, String(b.revision).slice(0, 80));
      if (a.status === 'published' && (a.publish_at || 0) <= now()) {
        // Live stories: hold the edits until "Update" so half-finished changes never show to readers
        await env.DB.prepare('UPDATE articles SET pending = ?, updated_by = ? WHERE id = ?').bind(JSON.stringify({ title, data, html, css }), user.id, a.id).run();
      } else {
        await env.DB.prepare('UPDATE articles SET slug = ?, title = ?, data = ?, html = ?, css = ?, updated_at = ?, updated_by = ? WHERE id = ?')
          .bind(slug, title, JSON.stringify(data), html, css, now(), user.id, a.id).run();
      }
      return json({ ok: true, article: editing(await get(a.id)) });
    }
    if (sub === '/publish' && m === 'POST') {
      const b = await body(req);
      const e = editing(a);
      if (!e.title || e.title === 'Untitled story') return fail(400, 'Give the story a headline before publishing.');
      const live = a.status === 'published' && (a.publish_at || 0) <= now();
      let at = live && a.publish_at ? a.publish_at : now();   // updating a live story keeps its date
      if (b.at) { at = Math.floor(new Date(b.at).getTime() / 1000); if (!(at > 0)) return fail(400, 'Couldn\'t read that publish time.'); }
      await revision(e, live ? 'Updated live story' : at > now() ? 'Scheduled' : 'Published');
      await applyPending(a);
      await env.DB.prepare('UPDATE articles SET status = \'published\', publish_at = ?, published_at = COALESCE(published_at, ?), updated_at = ?, updated_by = ? WHERE id = ?').bind(at, at, now(), user.id, a.id).run();
      return json({ ok: true, article: editing(await get(a.id)), url: SITE + pathOf(a), scheduled: at > now(), updated: live });
    }
    if (sub === '/discard' && m === 'POST') {
      await env.DB.prepare('UPDATE articles SET pending = NULL WHERE id = ?').bind(a.id).run();
      return json({ ok: true, article: editing(await get(a.id)) });
    }
    if (sub === '/unpublish' && m === 'POST') {
      await applyPending(a);
      await env.DB.prepare('UPDATE articles SET status = \'unpublished\', updated_at = ?, updated_by = ? WHERE id = ?').bind(now(), user.id, a.id).run();
      return json({ ok: true, article: editing(await get(a.id)) });
    }
    if (sub === '/preview' && m === 'GET') return pageFor(env, editing(a), { preview: true });
    if (sub === '/revisions' && am[4] && m === 'GET') {
      const r = await env.DB.prepare('SELECT * FROM article_revisions WHERE id = ? AND article_id = ?').bind(+am[4], a.id).first();
      return r ? json({ revision: { ...r, data: parse(r.data) } }) : fail(404, 'No such version.');
    }
    if (sub === '/duplicate' && m === 'POST') {
      const t = now(), slug = await uniqueSlug(a.slug + '-copy');
      const r = await env.DB.prepare('INSERT INTO articles (slug, status, title, data, html, css, created_at, updated_at, created_by, updated_by) VALUES (?, \'draft\', ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(slug, editing(a).title + ' (copy)', JSON.stringify(editing(a).data), editing(a).html, editing(a).css, t, t, user.id, user.id).run();
      return json({ ok: true, article: editing(await get(r.meta.last_row_id)) }, 201);
    }
    if (!sub && m === 'DELETE') {
      if (!a.published_at && !a.synced_at) {
        await env.DB.prepare('DELETE FROM articles WHERE id = ?').bind(a.id).run();
        await env.DB.prepare('DELETE FROM article_revisions WHERE article_id = ?').bind(a.id).run();
      } else {
        await env.DB.prepare('UPDATE articles SET status = \'deleted\', updated_at = ?, updated_by = ? WHERE id = ?').bind(now(), user.id, a.id).run();
      }
      return json({ ok: true });
    }
    return fail(404, 'Not found.');
  }

  // photos
  if (path === '/api/admin/media' && m === 'POST') {
    const b = await body(req, 3_500_000);
    const dec = s => { try { const bin = atob(String(s || '').replace(/^data:[^,]+,/, '')); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; } catch { return null; } };
    const big = dec(b.big), small = b.small ? dec(b.small) : null;
    const webp = u => u && u.length > 12 && u[0] === 0x52 && u[1] === 0x49 && u[8] === 0x57 && u[9] === 0x45; // RIFF....WEBP
    if (!webp(big) || (small && !webp(small))) return fail(400, 'Photos are converted to WebP in your browser before upload. Try a different photo or browser.');
    if (big.length > 1_800_000 || (small && small.length > 700_000)) return fail(400, 'That photo is too large even after resizing.');
    const r = await env.DB.prepare('INSERT INTO media (article_id, name, alt, credit, w, h, big, small, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(parseInt(b.articleId, 10) || null, cleanText(b.name, 120), cleanText(b.alt, 300), cleanText(b.credit, 120), parseInt(b.w, 10) || null, parseInt(b.h, 10) || null, big, small, now(), user.id).run();
    const id = r.meta.last_row_id;
    return json({ ok: true, id, src: `/media/${id}.webp`, small: `/media/${id}-800.webp` }, 201);
  }
  if (path === '/api/admin/media' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT id, article_id, name, alt, credit, w, h, created_at FROM media ORDER BY id DESC LIMIT 200').all();
    return json({ media: (results || []).map(x => ({ ...x, src: `/media/${x.id}.webp`, small: `/media/${x.id}-800.webp` })) });
  }

  // saved templates
  if (path === '/api/admin/article-templates' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM article_templates ORDER BY name').all();
    return json({ templates: (results || []).map(t => ({ ...t, data: parse(t.data) })) });
  }
  if (path === '/api/admin/article-templates' && m === 'POST') {
    const b = await body(req);
    const name = cleanText(b.name, 60);
    if (!name) return fail(400, 'Name the template.');
    const r = await env.DB.prepare('INSERT INTO article_templates (name, data, html, css, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(name, JSON.stringify(cleanData(b.data, has)), cleanHtml(b.html), String(b.css || '').slice(0, 60000), now(), user.id).run();
    return json({ ok: true, id: r.meta.last_row_id }, 201);
  }
  const tm = path.match(/^\/api\/admin\/article-templates\/(\d+)$/);
  if (tm && m === 'DELETE') { await env.DB.prepare('DELETE FROM article_templates WHERE id = ?').bind(+tm[1]).run(); return json({ ok: true }); }

  return fail(404, 'Not found.');
}
