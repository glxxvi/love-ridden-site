// search.js — school search box for Wolf Den pages. Uses the same school list and
// matching as the scorer's team picker. Each result links to that school's page.
import { loadSchools, searchSchools, norm } from '/tools/football/schools.js';

export const schoolsReady = loadSchools();

// Programs that aren't in the active school list (closed, merged, now six-man, not added yet).
// They come from former-programs.json, are only fetched once someone searches, and only list 11-man seasons.
let formerPromise = null;
export function loadFormer() {
  formerPromise ||= fetch('/wolf-den/former-programs.json').then((r) => (r.ok ? r.json() : [])).then((list) => list.map((o) => {
    const name = `${o.name} ${o.mascot}`.trim();
    return {
      id: o.id, name, city: o.name, mascot: o.mascot, former: o, logo: null,
      shortName: o.name.split(/[\s-]+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase(),
      primary: '#5b6270', primaryFg: '#fff', brand: {},
      matches: [norm(o.name), norm(name)], _school: norm(o.name), _name: norm(name), _town: '', _mascot: norm(o.mascot),
    };
  })).catch(() => []);
  return formerPromise;
}
export function formerLine(o) {
  const span = o.first ? (o.first === o.last ? `${o.first}` : `${o.first}–${o.last}`) : '';
  if (o.status === 'six-man') return `Now six-man · 11-man ${span}`;
  if (o.status === 'active-not-listed') return `11-man since ${o.first}`;
  return `Former program · ${span}`;
}

export const schoolUrl = (id) => `/wolf-den/schools/?team=${encodeURIComponent(id)}`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function logoHtml(t, cls) {
  return t.logo
    ? `<img class="${cls}" src="${esc(t.logo)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'${cls} ini',textContent:${JSON.stringify(t.shortName)}}))">`
    : `<span class="${cls} ini" style="background:${t.primary};color:${t.primaryFg}">${esc(t.shortName)}</span>`;
}

export function attachSearch(form) {
  const input = form.querySelector('input');
  const list = form.querySelector('[role="listbox"]');
  let themes = [], former = [], results = [], active = -1;

  schoolsReady.then((t) => { themes = t; if (input.value) update(); })
    .catch(() => { input.placeholder = 'School search is unavailable right now'; input.disabled = true; });

  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
  const highlight = (i) => {
    active = i;
    list.querySelectorAll('[role="option"]').forEach((el, n) => el.setAttribute('aria-selected', n === i ? 'true' : 'false'));
    const el = list.children[i];
    if (el) { el.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', el.id); }
  };

  function update() {
    if (!former.length && input.value.trim()) loadFormer().then((f) => { if (f.length) { former = f; update(); } });
    const now = searchSchools(themes, input.value, 12), old = searchSchools(former, input.value, 12);
    results = [...now.slice(0, old.length ? 9 : 12), ...old].slice(0, 12);
    if (!input.value.trim()) { close(); return; }
    list.innerHTML = results.length
      ? results.map((t, i) => `<a role="option" id="sr-${i}" aria-selected="false" href="${schoolUrl(t.id)}">
          ${logoHtml(t, 'sr-logo')}
          <span class="sr-txt"><b>${esc(t.name)}</b><small>${esc(t.former ? formerLine(t.former) : [t.town && `${t.town}, TX`, t.classification, t.district && `District ${t.district}`].filter(Boolean).join(' · '))}</small></span>
        </a>`).join('')
      : `<p class="sr-none">No schools match “${esc(input.value.trim())}”.</p>`;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    active = -1;
  }

  input.addEventListener('input', update);
  input.addEventListener('focus', () => { if (input.value.trim()) update(); });
  input.addEventListener('keydown', (e) => {
    if (list.hidden || !results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); highlight((active + 1) % results.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); highlight((active - 1 + results.length) % results.length); }
    else if (e.key === 'Escape') { close(); }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const pick = results[active >= 0 ? active : 0];
    if (pick) location.href = schoolUrl(pick.id);
  });
  document.addEventListener('pointerdown', (e) => { if (!form.contains(e.target)) close(); });
}
