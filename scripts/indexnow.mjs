// Tells search engines (Bing, Yandex, Seznam, Naver… through IndexNow) which pages are new or changed.
// Run after deploying (deploy.cmd does it). Compares both sitemaps with the last run (.indexnow.json, not committed)
// and sends only the pages whose <lastmod> changed or that are new. Google doesn't use IndexNow; it reads the sitemaps.
//   node scripts/indexnow.mjs           send changes
//   node scripts/indexnow.mjs --dry-run show what would be sent
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const KEY = '31320f08d57c56f87611e3ec6bf69417'; // public by design: also served as /31320f08d57c56f87611e3ec6bf69417.txt on both sites
const STATE = join(ROOT, '.indexnow.json');
const dry = process.argv.includes('--dry-run');
const SITES = [
  { host: 'loveridden.com', sitemap: 'public/sitemap.xml' },
  { host: 'pines.loveridden.com', sitemap: 'public/pines/sitemap.xml' },
];

const last = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
const next = {};
for (const s of SITES) {
  const file = join(ROOT, s.sitemap);
  if (!existsSync(file)) { console.log(`IndexNow: ${s.sitemap} not found; run build.cmd first.`); continue; }
  const xml = readFileSync(file, 'utf8');
  const urls = [...xml.matchAll(/<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?/g)].map(m => [m[1], m[2] || '']);
  const changed = urls.filter(([u, lm]) => last[u] === undefined || last[u] !== lm).map(([u]) => u).filter(u => new URL(u).hostname === s.host);
  urls.forEach(([u, lm]) => (next[u] = lm));
  if (!changed.length) { console.log(`IndexNow: nothing new on ${s.host}.`); continue; }
  if (dry) { console.log(`IndexNow: would send ${changed.length} page(s) on ${s.host}, e.g. ${changed.slice(0, 3).join(', ')}`); continue; }
  try {
    for (let i = 0; i < changed.length; i += 10000) {
      const res = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ host: s.host, key: KEY, keyLocation: `https://${s.host}/${KEY}.txt`, urlList: changed.slice(i, i + 10000) }) });
      if (!res.ok && res.status !== 202) throw new Error(`answered ${res.status}`);
    }
    console.log(`IndexNow: sent ${changed.length} page(s) on ${s.host}.`);
  } catch (e) {
    console.log(`IndexNow: couldn't reach it for ${s.host} (${e.message}). It'll try these again next deploy.`);
    for (const u of changed) next[u] = last[u]; // keep them pending
  }
}
if (!dry) writeFileSync(STATE, JSON.stringify(next));
