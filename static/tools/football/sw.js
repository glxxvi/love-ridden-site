// sw.js — stale-while-revalidate, HTTP-cache-safe.
const VERSION = 'v51';
const CACHE = `safb-${VERSION}`;
// School logos never change, so they live in their own cache that app updates don't wipe.
// (They used to be cleared with every update, which is how an opponent's logo went blank offline.)
const LOGOS = 'safb-logos';
const isLogo = url => /\/logos\//.test(url.pathname) && /\.(png|svg|webp|jpe?g)$/i.test(url.pathname);
async function cacheLogo(href) {
  const cache = await caches.open(LOGOS);
  if (await cache.match(href)) return;
  try { const res = await fetch(href, { cache: 'no-store' }); if (res.ok) await cache.put(href, await cleanResponse(res)); } catch {}
}
const SHELL = [
  './', './index.html', './app.js', './storage.js', './roster.js',
  './game-state.js', './schools.js', './schools.json', './drive.html', './drive.js', './broadcast.js',
  './engine/engine.js', './engine/config.js', './engine/field.js',
  './engine/stats.js', './engine/prose.js', './engine/test-teams.js',
  './manifest.webmanifest', './vendor/fflate.min.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png', './install.js',
  './logos/san-augustine-wolves.png', './logos/joaquin-rams.png', './logos/garrison-bulldogs.png',
  './logos/hemphill-hornets.png', './logos/shelbyville-dragons.png', './logos/timpson-bears.png',
  './fonts/GeistMono-VariableFont_wght.ttf',
  './fonts/GeistMono-Italic-VariableFont_wght.ttf',
  './fonts/Oswald-VariableFont_wght.ttf',
];

// Cloudflare serves pages at pretty URLs: /x/drive.html redirects to /x/drive and /x/index.html to /x/.
// Safari will not show a navigation answered from the service worker with a redirected response
// ("Response served by service worker has redirections"), so every response is stored un-redirected,
// under both the URL asked for and the URL it landed on, and pages are looked up by every alias.
async function cleanResponse(res) {
  if (!res.redirected) return res;
  const body = await res.clone().blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}
function aliases(pathname) {
  const out = [pathname];
  if (pathname.endsWith('/index.html')) out.push(pathname.slice(0, -'index.html'.length));
  else if (pathname.endsWith('.html')) out.push(pathname.slice(0, -'.html'.length));
  else if (pathname.endsWith('/')) out.push(pathname + 'index.html');
  else if (!/\.[a-z0-9]+$/i.test(pathname)) out.push(pathname + '.html');
  return out;
}
async function putClean(cache, keyUrl, res) {
  const clean = await cleanResponse(res);
  const urls = new Set([new URL(keyUrl, self.location.href).href.split('?')[0]]);
  if (res.url) urls.add(res.url.split('?')[0]);
  for (const u of urls) await cache.put(u, clean.clone());
}
async function matchPage(url) {
  const cache = await caches.open(CACHE);
  for (const p of aliases(url.pathname)) {
    const hit = await cache.match(new URL(p, url.origin).href, { ignoreSearch: true });
    if (hit) return hit;
  }
  return null;
}

// Precache with no-store so we don't inherit stale browser HTTP cache entries.
async function precache(url) {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (res.ok) await putClean(await caches.open(CACHE), url, res);
  } catch {}
}

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(() => Promise.allSettled(SHELL.map(precache)))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== LOGOS).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The game screen sends its two team logos so they are saved before the phone goes offline.
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type === 'cache-logos' && Array.isArray(d.urls)) {
    e.waitUntil(Promise.all(d.urls.filter(Boolean).map(u => cacheLogo(new URL(u, self.location.href).href))));
  }
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (isLogo(url)) {
    // cache-first from the permanent logo cache
    e.respondWith((async () => {
      const cache = await caches.open(LOGOS);
      const hit = await cache.match(url.href, { ignoreSearch: true });
      if (hit) return hit;
      try {
        const res = await fetch(url.href, { cache: 'no-store' });
        if (res.ok) { const clean = await cleanResponse(res); await cache.put(url.href, clean.clone()); return clean; }
        return res;
      } catch { return new Response('', { status: 504 }); }
    })());
    return;
  }
  const isPage = e.request.mode === 'navigate';

  // A navigation Request can't be re-fetched with options, so pages are fetched by URL (following redirects).
  const networkPromise = (isPage ? fetch(url.href, { cache: 'no-store', credentials: 'same-origin' }) : fetch(e.request, { cache: 'no-store' }))
    .then(async res => {
      if (res && res.status === 200) {
        try { await putClean(await caches.open(CACHE), e.request.url, res.clone()); } catch {}
        return isPage ? cleanResponse(res) : res;
      }
      return res;
    })
    .catch(() => null);

  e.waitUntil(networkPromise);

  e.respondWith((async () => {
    const cached = isPage ? await matchPage(url) : await caches.match(e.request);
    if (cached && cached.status === 200) return cleanResponse(cached);
    const res = await networkPromise;
    if (res) return res;
    if (isPage) {
      // offline and never cached at this address: fall back to the matching page of the app
      const shell = await matchPage(new URL(/drive/.test(url.pathname) ? './drive.html' : './index.html', self.location.href));
      if (shell) return cleanResponse(shell);
    }
    return new Response('Offline and not cached yet', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  })());
});
