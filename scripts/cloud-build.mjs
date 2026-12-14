// Helper for the cloud build (.github/workflows/site-build.yml). Not needed for builds on your computer.
//   node scripts/cloud-build.mjs active                 prints the Worker version that's live now
//   node scripts/cloud-build.mjs rollback <version>     puts that Worker version back live
//   node scripts/cloud-build.mjs report <status> [--error "..."] [--version v] [--prev v] [--commit sha]
//                                                     tells the site how the build went (Admin → Site updates)
// Uses CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, BUILD_KEY, BUILD_ID, RUN_URL, KIND from the environment.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SITE = process.env.SITE_URL || 'https://loveridden.com';
const SCRIPT = (readFileSync(ROOT + 'wrangler.jsonc', 'utf8').match(/"name"\s*:\s*"([^"]+)"/) || [])[1] || 'love-ridden-site';
const [cmd, ...rest] = process.argv.slice(2);
const opt = k => { const i = rest.indexOf('--' + k); return i >= 0 ? rest[i + 1] : undefined; };

async function cf(path, init = {}) {
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: acct } = process.env;
  if (!token || !acct) throw new Error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed.');
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/workers/scripts/${SCRIPT}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers || {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || b.success === false) throw new Error(`Cloudflare: ${(b.errors || []).map(e => e.message).join('; ') || r.status}`);
  return b.result;
}

async function active() {
  const res = await cf('/deployments');
  const list = (res && res.deployments) || [];
  const latest = list.sort((a, b) => String(b.created_on).localeCompare(String(a.created_on)))[0];
  if (!latest) return '';
  const v = (latest.versions || []).sort((a, b) => b.percentage - a.percentage)[0];
  return v ? v.version_id : '';
}

try {
  if (cmd === 'active') console.log(await active());
  else if (cmd === 'rollback') {
    const version = rest[0];
    if (!/^[0-9a-f-]{20,}$/i.test(version || '')) throw new Error('Give the version to go back to.');
    // force: allowed even if secrets changed since that version (they stay as they are now)
    await cf('/deployments?force=true', { method: 'POST', body: JSON.stringify({ strategy: 'percentage', versions: [{ version_id: version, percentage: 100 }], annotations: { 'workers/message': `Rollback from Admin (update ${process.env.BUILD_ID || ''})` } }) });
    const now = await active();
    if (now !== version) throw new Error(`Rollback sent, but ${now || 'nothing'} is live instead of ${version}.`);
    console.log(`Live version is now ${version}.`);
  } else if (cmd === 'report') {
    const status = rest[0];
    if (!process.env.BUILD_KEY) { console.log('No BUILD_KEY; not reporting.'); process.exit(0); }
    const body = { id: process.env.BUILD_ID || null, kind: process.env.KIND || 'update', status, run_url: process.env.RUN_URL, commit: opt('commit'), version: opt('version'), prev_version: opt('prev'), error: opt('error'), changed: opt('changed') };
    const r = await fetch(`${SITE}/api/build/report`, { method: 'POST', headers: { authorization: `Bearer ${process.env.BUILD_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`The site didn't take the report: ${b.error || r.status}`);
    console.log(`Reported "${status}" for update ${b.id}.`);
    if (!process.env.BUILD_ID && b.id) console.log(`::notice::Recorded as update ${b.id}`);
    if (process.env.GITHUB_ENV && b.id && !process.env.BUILD_ID) { const { appendFileSync } = await import('node:fs'); appendFileSync(process.env.GITHUB_ENV, `BUILD_ID=${b.id}\n`); }
  } else {
    console.log('Usage: node scripts/cloud-build.mjs active | rollback <version> | report <status>');
    process.exit(1);
  }
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
