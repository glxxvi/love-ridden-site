// Writes stories published from the online editor (Admin -> Editor) into the PINES site as regular pages.
//
// build.cmd runs this after sync-edits. For each story published or changed since the last build it:
//   - downloads its photos from pines.loveridden.com/media/ into pines/static/images/stories/<slug>/
//   - writes pines/content/stories/<slug>.html (front matter + the article HTML, photo links pointed at the copies)
// and removes the page for stories that were unpublished or deleted. Then it marks them as synced.
// It also deletes the files of hand-written stories deleted in admin mode (hidden_pages with remove = 1).
//
//   node scripts/sync-articles.mjs            normal run (needs Wrangler signed in, like deploy)
//   node scripts/sync-articles.mjs --dry-run  show what would change, write nothing
//   node scripts/sync-articles.mjs --offline  skip
// If the database or a photo can't be reached, that story is left for the next build and nothing breaks.

import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { scopeCss, styleAttrs } from '../src/articles.js';
import { storyPath, cleanSport, cleanSeason, defaultSeason } from '../src/story-paths.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STORIES = join(ROOT, 'pines/content/stories');
const IMAGES = join(ROOT, 'pines/static/images/stories');
const SITE = 'https://pines.loveridden.com';
const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const fromFile = args.includes('--from') ? args[args.indexOf('--from') + 1] : null;      // testing: JSON rows
const mediaDir = args.includes('--media') ? args[args.indexOf('--media') + 1] : null;     // testing: folder of photos

if (args.includes('--offline')) { console.log('Editor stories: skipped (--offline).'); process.exit(0); }

function wrangler(sql) {
  const out = execSync(`npx wrangler d1 execute love-ridden --remote --json --command "${sql.replace(/"/g, '\\"')}"`, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out.slice(out.indexOf('[')));
}

// One line in Admin -> Activity (skipped quietly if that table isn't set up yet)
function buildLog(summary) {
  try { wrangler(`INSERT INTO activity (at, user_name, kind, action, summary, target) VALUES (unixepoch(), 'Build', 'build', 'build.stories', '${String(summary).replace(/'/g, "''")}', 'build')`); } catch {}
}

// Stories deleted in admin mode: remove their files, then mark the request done (remove = 2).
// The row stays so the page keeps answering "not available" until the deploy that drops it.
async function removeDeleted() {
  let gone;
  try { gone = fromFile ? (args.includes('--removed') ? JSON.parse(readFileSync(args[args.indexOf('--removed') + 1], 'utf8')) : []) : wrangler('SELECT path FROM hidden_pages WHERE remove = 1')[0].results || []; }
  catch { return; } // table not set up yet or offline: the articles step reports it
  const done = [];
  for (const { path } of gone) {
    // /pines/<sport>/<season>/<slug>/ (or an old one-part /pines/<slug>/)
    const m = path.match(/^\/pines\/(?:[a-z]+\/\d{4}(?:-\d{2})?\/)?([a-z0-9-]+)\/$/);
    if (!m) continue;
    const slug = m[1];
    const file = readdirSync(STORIES).filter(f => /\.(md|html)$/.test(f)).find(f => {
      if (f.replace(/\.\w+$/, '') === slug) return true;
      const head = readFileSync(join(STORIES, f), 'utf8').slice(0, 2000);
      return new RegExp(`^slug:\\s*["']?${slug}["']?\\s*$`, 'm').test(head);
    });
    if (file) { if (!dry) unlinkSync(join(STORIES, file)); console.log(`  deleted story ${file} (removed in admin mode)`); }
    else console.log(`  ${slug}: no story file found to delete`);
    done.push(path);
  }
  if (done.length && !dry && !fromFile) {
    buildLog(`Build deleted ${done.length} story file${done.length === 1 ? '' : 's'} removed in admin mode`);
    try { wrangler(`UPDATE hidden_pages SET remove = 2 WHERE remove = 1 AND path IN (${done.map(p => `'${p.replace(/'/g, "''")}'`).join(',')})`); } catch {}
  }
}
await removeDeleted();

let rows;
try {
  rows = fromFile ? JSON.parse(readFileSync(fromFile, 'utf8')) : wrangler(`SELECT * FROM articles WHERE (status = 'published' AND (publish_at IS NULL OR publish_at <= unixepoch()) AND (synced_at IS NULL OR updated_at > synced_at)) OR (status IN ('unpublished', 'deleted') AND synced_at IS NOT NULL AND updated_at > synced_at) ORDER BY id`)[0].results || [];
} catch (e) {
  const msg = String(e.stderr || e.message || e).split('\n').find(l => l.trim()) || 'unknown error';
  if (/no such table/i.test(msg)) console.log('Editor stories: the articles table isn\'t set up yet. Run: npx wrangler d1 migrations apply love-ridden --remote');
  else console.log(`Editor stories: couldn't reach the database (${msg.trim()}), so no stories were written.`);
  process.exit(0);
}
if (!rows.length) { console.log('Editor stories: nothing new to write.'); process.exit(0); }

const yaml = v => JSON.stringify(v); // JSON values are valid YAML
const done = [];
for (const r of rows) {
  const file = join(STORIES, `${r.slug}.html`);
  if (r.status !== 'published') {
    if (existsSync(file) && readFileSync(file, 'utf8').includes(`online_id: ${r.id}\n`)) { if (!dry) unlinkSync(file); console.log(`  removed ${r.slug}`); }
    done.push(r.id); continue;
  }
  if (existsSync(join(STORIES, `${r.slug}.md`))) { console.log(`  skipped ${r.slug}: a hand-written story already uses that address`); continue; }
  const d = typeof r.data === 'string' ? JSON.parse(r.data || '{}') : r.data || {};
  let html = r.html || '';
  // Photos: copy every /media/ photo the story uses into the repo
  const ids = new Set([...String(html).matchAll(/\/media\/(\d+)(?:-800)?\.webp/g)].map(m => m[1]));
  if (d.image && /^\/media\/(\d+)\.webp$/.test(d.image.src)) ids.add(d.image.src.match(/\d+/)[0]);
  let ok = true;
  const dir = join(IMAGES, r.slug);
  for (const id of ids) {
    for (const suffix of ['', '-800']) {
      const name = `m${id}${suffix}.webp`, dest = join(dir, name);
      if (existsSync(dest)) continue;
      try {
        let buf;
        if (mediaDir) buf = readFileSync(join(mediaDir, `${id}${suffix}.webp`));
        else { const res = await fetch(`${SITE}/media/${id}${suffix}.webp`); if (!res.ok) throw new Error(res.status); buf = Buffer.from(await res.arrayBuffer()); }
        if (!dry) { mkdirSync(dir, { recursive: true }); writeFileSync(dest, buf); }
      } catch (e) { console.log(`  ${r.slug}: couldn't download photo ${id}${suffix} (${e.message}); this story waits for the next build.`); ok = false; }
    }
  }
  if (!ok) continue;
  const local = (s, id, small) => `/images/stories/${r.slug}/m${id}${small || ''}.webp`;
  html = html.replace(/\/media\/(\d+)(-800)?\.webp/g, local);
  const image = d.image ? { ...d.image, src: d.image.src.replace(/^\/media\/(\d+)(-800)?\.webp$/, local) } : null;
  const fm = ['---',
    `title: ${yaml(r.title)}`,
    `date: ${yaml(new Date((r.publish_at || r.updated_at) * 1000).toISOString())}`,
    `lastmod: ${yaml(new Date(r.updated_at * 1000).toISOString())}`,
    'draft: false',
    `slug: ${yaml(r.slug)}`,
    `url: ${yaml(storyPath(r.slug, d, (r.published_at || r.publish_at || r.updated_at) * 1000))}`,
    `sport: ${yaml(cleanSport(d.sport))}`,
    `season: ${yaml(cleanSeason(d.season) || defaultSeason(cleanSport(d.sport), (r.published_at || r.publish_at || r.updated_at) * 1000))}`,
    d.week != null ? `week: ${+d.week}` : '',
    d.round ? `round: ${yaml(d.round)}` : '',
    `online_id: ${r.id}`,
    d.label ? `label: ${yaml(d.label)}` : '',
    d.district ? `district: ${yaml(d.district)}` : '',
    d.summary ? `summary: ${yaml(d.summary)}` : '',
    d.author ? `author: ${yaml(d.author)}` : '',
    d.featured ? 'featured: true' : '',
    `teams: ${yaml(d.teams || [])}`,
    image ? `image: ${yaml(image.src)}\nimage_alt: ${yaml(image.alt || '')}\nimage_caption: ${yaml(image.caption || '')}\nimage_credit: ${yaml(image.credit || '')}` : '',
    d.game && d.game.scores ? `game:\n  teams: ${yaml(d.game.teams)}\n  scores: ${yaml(d.game.scores)}\n  status: ${yaml(d.game.status || 'Final')}` : '',
    r.css ? `css: ${yaml(scopeCss(r.css, r.id))}` : '',
    d.theme ? `theme: ${yaml(d.theme)}` : '',
    styleAttrs(d.style).cls ? `article_class: ${yaml(styleAttrs(d.style).cls)}` : '',
    styleAttrs(d.style).accent ? `accent: ${yaml(styleAttrs(d.style).accent)}` : '',
    '---', ''].filter(l => l !== '').join('\n');
  if (!dry) { mkdirSync(STORIES, { recursive: true }); writeFileSync(file, fm + '\n' + html + '\n'); }
  console.log(`  ${existsSync(file) ? 'wrote' : 'would write'} ${r.slug} (${ids.size} photo${ids.size === 1 ? '' : 's'})`);
  done.push(r.id);
}
if (dry) { console.log(`Editor stories: ${done.length} would be written (dry run).`); process.exit(0); }
if (done.length && !fromFile) {
  const note = `Build saved ${done.length} stor${done.length === 1 ? 'y' : 'ies'} from the editor into the PINES site files`;
  try { wrangler(`UPDATE articles SET synced_at = unixepoch() WHERE id IN (${done.join(',')})`); buildLog(note); }
  catch { console.log('Editor stories: pages written, but marking them as synced failed. That\'s fine; the next build will finish it.'); }
}
console.log(`Editor stories: ${done.length} written into the PINES site.`);
