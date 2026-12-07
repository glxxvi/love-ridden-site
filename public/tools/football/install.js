// Install the scorer as an app. Android / desktop Chrome: our own "Install" button (the browser's prompt is
// held until tapped). iPhone Safari has no prompt at all, so it gets the Share → Add to Home Screen hint.
// Hidden once installed, when already running as the app, or after "Not now" (asks again in 30 days).
const KEY = 'safb:install-dismissed';
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const recentlyDismissed = () => { try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < 30 * 864e5; } catch { return false; } };
let bar = null, deferred = null;
function hide() { if (bar) { bar.remove(); bar = null; } }
function show(text, action) {
  if (standalone || recentlyDismissed() || bar) return;
  bar = document.createElement('div');
  bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Install the scorer');
  bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:100;display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:14px;background:#18181b;color:#f4f4f5;border:1px solid rgba(255,255,255,.14);box-shadow:0 10px 30px rgba(0,0,0,.5);font:14px/1.35 system-ui,sans-serif;max-width:560px;margin:0 auto';
  const p = document.createElement('div'); p.style.flex = '1'; p.textContent = text; bar.append(p);
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Install';
    b.style.cssText = 'font:inherit;font-weight:700;padding:8px 14px;border-radius:999px;border:0;background:#f4f4f5;color:#111;cursor:pointer';
    b.onclick = action; bar.append(b);
  }
  const x = document.createElement('button'); x.type = 'button'; x.textContent = 'Not now';
  x.style.cssText = 'font:inherit;padding:8px 6px;border:0;background:none;color:#a1a1aa;cursor:pointer';
  x.onclick = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch {} hide(); };
  bar.append(x);
  document.body.append(bar);
}
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferred = e;
  show('Install the scorer as an app: it opens full screen and keeps working with no signal.', async () => {
    if (!deferred) return;
    deferred.prompt(); await deferred.userChoice.catch(() => {}); deferred = null; hide();
  });
});
addEventListener('appinstalled', hide);
const iosSafari = /iP(hone|ad|od)/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
if (iosSafari) setTimeout(() => show('Use it as an app: tap Share, then "Add to Home Screen". It opens full screen and works with no signal.'), 1500);
