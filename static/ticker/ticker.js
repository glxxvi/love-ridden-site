// Love Ridden ticker. Add to any page:
//   <link rel="stylesheet" href="/ticker/ticker.css"><script src="/ticker/ticker.js" data-site="main|pines|wolfden" defer></script>
// A page can give it a home with <div data-lr-ticker-slot></div> (used when the viewer picks "top").
(() => {
  if (window.LRTicker) return;
  const script = document.currentScript;
  const SITE = (script && script.dataset.site) || 'main';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = v => { v = String(v || ''); return (v.startsWith('/') && !v.startsWith('//')) || /^https?:\/\//i.test(v) ? v : ''; };
  const logo = id => id ? `<img src="/logos/schools/${esc(id)}.png" alt="" loading="lazy" onerror="this.remove()">` : '';
  const icon = { gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>', x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>' };
  const SEG_INFO = {
    news: ['Love Ridden news', 'Announcements and pinned messages'],
    live: ['Live scores', 'Games being scored right now'],
    headlines: ['PINES headlines', 'New stories, your teams first'],
    finals: ['Final scores', 'Latest results for teams you follow'],
    history: ['On this day', 'Past games on this date and rivalry records'],
    stats: ['By the numbers', 'Streaks, milestones, records and standings'],
  };
  const SPEED = s => 14 + s * 13; // px per second
  const SITE_NAMES = [['main', 'loveridden.com'], ['pines', 'PINES'], ['wolfden', 'The Wolf Den']];

  let data = null, prefs = null, bar = null, track = null, x = 0, v = 0, target = 0, last = 0, hover = false, timer = null, prevScores = new Map();

  async function api(path, method = 'GET', body) {
    const r = await fetch(path, { method, credentials: 'include', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
    return j;
  }

  // ---------- rendering ----------
  function itemHtml(it, showLogos) {
    const L = id => (showLogos ? logo(id) : '');
    const href = safeUrl(it.link);
    const open = href ? `<a class="lrt-item" href="${esc(href)}"` : '<span class="lrt-item"';
    const close = href ? '</a>' : '</span>';
    if (it.a && it.b) {
      const aw = it.a.score > it.b.score, bw = it.b.score > it.a.score;
      const live = it.live ? `<span class="lrt-live">${esc(it.period || 'LIVE')}${it.clock ? ' ' + esc(it.clock) : ''}</span>` : (it.seg === 'live' ? '<span class="lrt-tag">Final</span>' : '');
      const key = it.id ? ` data-key="${esc(it.id)}"` : '';
      return `${open}${key}>${live}${L(it.a.id)}<span class="${bw ? 'lose' : ''}">${esc(it.a.name)} <b>${esc(it.a.score)}</b></span>${L(it.b.id)}<span class="${aw ? 'lose' : ''}">${esc(it.b.name)} <b>${esc(it.b.score)}</b></span>${it.tag ? `<span class="lrt-tag">${esc(it.tag)}</span>` : ''}${close}`;
    }
    const logos = (it.logos || []).slice(0, 2).map(L).join('');
    return `${open}>${it.pinned ? '<span class="lrt-pin">Pinned</span>' : ''}${logos}<span>${esc(it.text)}</span>${it.tag ? `<span class="lrt-tag">${esc(it.tag)}</span>` : ''}${close}`;
  }

  function contentHtml() {
    return data.segments.map(s => `<span class="lrt-seg"><span class="lrt-label${s.id === 'live' && s.items.some(i => i.live) ? ' live' : ''}">${esc(s.name)}</span>${s.items.map(i => itemHtml(i, prefs.logos)).join('')}</span>`).join('');
  }

  function place() {
    const slot = document.querySelector('[data-lr-ticker-slot]');
    bar.classList.remove('pos-top', 'pos-bottom', 'in-slot');
    document.body.style.paddingBottom = '';
    if (prefs.position === 'bottom') {
      bar.classList.add('pos-bottom');
      document.body.appendChild(bar);
      requestAnimationFrame(() => { document.body.style.paddingBottom = bar.offsetHeight + 'px'; });
      if (slot) slot.hidden = true;
    } else if (slot) {
      slot.hidden = false; bar.classList.add('in-slot'); slot.appendChild(bar);
    } else {
      bar.classList.add('pos-top');
      const header = document.querySelector('body > header, header.top, [data-lr-ticker-after]');
      if (header && header.parentNode) {
        header.after(bar);
        const sticky = getComputedStyle(header).position === 'sticky' || getComputedStyle(header).position === 'fixed';
        bar.style.setProperty('--lrt-top', sticky ? header.offsetHeight + 'px' : '0px');
      } else document.body.prepend(bar);
    }
  }

  function render() {
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'lrt';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', 'Scores and news ticker');
      bar.innerHTML = '<div class="lrt-view"><div class="lrt-track"></div></div><div class="lrt-ctl"></div>';
      track = bar.querySelector('.lrt-track');
      bar.addEventListener('pointerenter', () => { hover = true; target = prefs.pauseOnHover ? SPEED(prefs.speed) * .12 : SPEED(prefs.speed); });
      bar.addEventListener('pointerleave', () => { hover = false; target = SPEED(prefs.speed); });
    }
    bar.dataset.size = prefs.size; bar.dataset.theme = prefs.theme;
    if (data.teamColor) bar.style.setProperty('--team', `rgb(${data.teamColor.join(' ')})`);
    const alert = data.admin && data.admin.pendingScores ? `<a class="lrt-alert" href="/admin/#scores" title="Games need final scores">${data.admin.pendingScores} score${data.admin.pendingScores === 1 ? '' : 's'} to enter</a>` : '';
    bar.querySelector('.lrt-ctl').innerHTML = `${alert}<button type="button" data-a="settings" aria-label="Customize the ticker">${icon.gear}</button><button type="button" data-a="hide" aria-label="Hide the ticker">${icon.x}</button>`;
    bar.querySelector('[data-a=settings]').onclick = openSettings;
    bar.querySelector('[data-a=hide]').onclick = hide;
    const html = contentHtml();
    track.innerHTML = html + (reduce ? '' : html);
    // Flash live scores that changed since the last refresh
    if (prefs.scoreAlerts) track.querySelectorAll('[data-key]').forEach(el => {
      const k = el.dataset.key, s = el.textContent;
      if (prevScores.has(k) && prevScores.get(k) !== s) el.classList.add('flash');
    });
    prevScores = new Map([...track.querySelectorAll('[data-key]')].map(el => [el.dataset.key, el.textContent]));
    place();
    target = hover && prefs.pauseOnHover ? SPEED(prefs.speed) * .12 : SPEED(prefs.speed);
    if (!v) v = target;
  }

  function loop(t) {
    const dt = Math.min(.05, (t - last) / 1000 || 0); last = t;
    if (track && !reduce) {
      v += (target - v) * (1 - Math.exp(-dt / .25));
      x -= v * dt;
      const half = track.scrollWidth / 2;
      if (half > 0 && -x >= half) x += half;
      track.style.transform = `translateX(${x}px)`;
    }
    requestAnimationFrame(loop);
  }

  function hide() {
    try { sessionStorage.setItem('lrt-hidden', '1'); } catch {}
    if (bar) bar.remove();
    document.body.style.paddingBottom = '';
    const slot = document.querySelector('[data-lr-ticker-slot]'); if (slot) slot.hidden = true;
    if (document.querySelector('.lrt-restore')) return;
    const b = document.createElement('button');
    b.className = 'lrt-restore'; b.type = 'button'; b.textContent = 'Show ticker';
    b.onclick = () => { try { sessionStorage.removeItem('lrt-hidden'); } catch {} b.remove(); load(); };
    document.body.appendChild(b);
  }

  async function load() {
    try { data = await api(`/api/ticker?site=${encodeURIComponent(SITE)}`); } catch { return; }
    prefs = data.prefs;
    clearTimeout(timer);
    if (data.off || !data.segments.length) { if (bar) bar.remove(); return; }
    let hidden = false; try { hidden = sessionStorage.getItem('lrt-hidden') === '1'; } catch {}
    if (hidden) { hide(); return; }
    render();
    timer = setTimeout(load, (data.refresh || 120) * 1000);
  }

  // ---------- settings ----------
  let teams = null;
  async function teamIndex() {
    if (!teams) { try { teams = (await api('/api/ticker/teams')).teams; } catch { teams = []; } }
    return teams;
  }
  const districtLabel = k => { const [d, c, div] = k.split('-'); return `District ${d}-${c.toUpperCase()}${div ? (div === '1' ? '-I' : '-II') : ''}`; };

  async function openSettings() {
    const dlg = document.createElement('dialog');
    dlg.className = 'lrt-dlg';
    document.body.appendChild(dlg);
    dlg.addEventListener('close', () => dlg.remove());
    if (!data || !data.signedIn) {
      const next = encodeURIComponent(location.pathname + location.search);
      const home = location.hostname.startsWith('pines.') ? 'https://loveridden.com' : '';
      dlg.innerHTML = `<form method="dialog"><header><h2>Make the ticker yours</h2><p>Sign in to pick your teams, what the ticker shows, its speed, size, colors and where it sits. Your setup follows you to any device.</p></header><footer><a class="lrt-btn solid" href="${home}/account/?next=${next}">Sign in</a><button class="lrt-btn quiet">Not now</button></footer></form>`;
      dlg.showModal();
      return;
    }
    const all = await teamIndex();
    const byId = new Map(all.map(t => [t[0], t]));
    const districts = [...new Set(all.map(t => `${t[4]}-${String(t[3]).toLowerCase()}`))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const p = JSON.parse(JSON.stringify(prefs));
    let tab = 'lineup', lineSite = SITE;

    const sw = (k, on) => `<label class="lrt-sw"><input type="checkbox" data-k="${k}" ${on ? 'checked' : ''}><span></span></label>`;
    const segBtns = (k, opts) => `<div class="lrt-seg-btns" role="group">${opts.map(([v, l]) => `<button type="button" data-set="${k}" data-v="${v}" aria-pressed="${p[k] === v}">${l}</button>`).join('')}</div>`;
    const panes = {
      lineup: () => `<div class="lrt-field"><span class="lab">Lineup for</span><div class="lrt-seg-btns" role="group">${SITE_NAMES.map(([k, l]) => `<button type="button" data-site="${k}" aria-pressed="${lineSite === k}">${l}${k === SITE ? ' (this site)' : ''}</button>`).join('')}</div>
          ${lineSite === 'wolfden' ? `<div class="lrt-row"><div class="grow"><b>Keep The Wolf Den on San Augustine</b><small>Turn off to see your own teams there too</small></div>${sw('focus:wolfden', p.focus ? p.focus.wolfden !== false : true)}</div>` : ''}</div>` +
        p.lineups[lineSite].map((s, i, arr) => `<div class="lrt-row"><div class="grow"><b>${SEG_INFO[s.id][0]}</b><small>${SEG_INFO[s.id][1]}</small></div>
        <button type="button" class="mv" data-mv="${i}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Move up">↑</button><button type="button" class="mv" data-mv="${i}" data-d="1" ${i < arr.length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button>${sw('seg:' + s.id, s.on)}</div>`).join(''),
      teams: () => `<div class="lrt-field"><label for="lrt-q">Follow a team</label><input id="lrt-q" type="search" placeholder="Search 1,105 Texas programs" autocomplete="off"><ul class="lrt-results" id="lrt-res"></ul>
          <div class="lrt-chips">${p.follow.teams.map(id => { const t = byId.get(id); return t ? `<span class="lrt-chip">${logo(id)}${esc(t[1])} ${esc(t[2])}<button type="button" data-rm-team="${esc(id)}" aria-label="Stop following ${esc(t[1])}">×</button></span>` : ''; }).join('') || '<p>No teams yet.</p>'}</div></div>
        <div class="lrt-field"><label for="lrt-d">Follow a whole district</label><select id="lrt-d"><option value="">Pick a district…</option>${districts.map(d => `<option value="${d}">${districtLabel(d)}</option>`).join('')}</select>
          <div class="lrt-chips">${p.follow.districts.map(d => `<span class="lrt-chip">${districtLabel(d)}<button type="button" data-rm-dist="${d}" aria-label="Stop following ${districtLabel(d)}">×</button></span>`).join('')}</div></div>`,
      look: () => `<div class="lrt-field"><span class="lab">Size</span>${segBtns('size', [['compact', 'Compact'], ['regular', 'Regular'], ['large', 'Large']])}</div>
        <div class="lrt-field"><label for="lrt-speed">Speed: <span id="lrt-sv">${p.speed}</span></label><input id="lrt-speed" type="range" min="1" max="10" value="${p.speed}"></div>
        <div class="lrt-field"><span class="lab">Position</span>${segBtns('position', [['top', 'Top'], ['bottom', 'Bottom']])}</div>
        <div class="lrt-field"><span class="lab">Colors</span>${segBtns('theme', [['dark', 'Dark'], ['light', 'Light'], ['pines', 'PINES green'], ['team', 'My team\'s color']])}</div>
        <div class="lrt-row"><div class="grow"><b>Team logos</b></div>${sw('logos', p.logos)}</div>
        <div class="lrt-row"><div class="grow"><b>Slow down when I point at it</b></div>${sw('pauseOnHover', p.pauseOnHover)}</div>
        <div class="lrt-row"><div class="grow"><b>Flash live score changes</b></div>${sw('scoreAlerts', p.scoreAlerts)}</div>`,
      where: () => `<div class="lrt-row"><div class="grow"><b>Show the ticker</b><small>Turn it off everywhere</small></div>${sw('enabled', p.enabled)}</div>
        <div class="lrt-row"><div class="grow"><b>loveridden.com</b></div>${sw('site:main', p.sites.main)}</div>
        <div class="lrt-row"><div class="grow"><b>PINES</b></div>${sw('site:pines', p.sites.pines)}</div>
        <div class="lrt-row"><div class="grow"><b>The Wolf Den</b></div>${sw('site:wolfden', p.sites.wolfden)}</div>`,
    };
    const tabs = [['lineup', 'What it shows'], ['teams', 'Teams'], ['look', 'Look'], ['where', 'Where']];

    function draw() {
      dlg.innerHTML = `<form method="dialog"><header><h2>Your ticker</h2><p>Changes preview right away. Save to keep them on every device.</p></header>
        <div class="lrt-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${tab === k}">${l}</button>`).join('')}</div>
        <div class="lrt-body">${panes[tab]()}</div>
        <footer><button type="button" class="lrt-btn quiet" data-a="reset">Reset to default</button><span><button class="lrt-btn quiet" value="cancel">Cancel</button> <button type="button" class="lrt-btn solid" data-a="save">Save</button></span><span class="msg" id="lrt-msg" aria-live="polite"></span></footer></form>`;
      bind();
    }
    function preview() { const keep = prefs; prefs = p; bar && render(); prefs = keep; }
    function bind() {
      dlg.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; draw(); });
      dlg.querySelectorAll('input[data-k]').forEach(inp => inp.onchange = () => {
        const k = inp.dataset.k;
        if (k.startsWith('seg:')) p.lineups[lineSite].find(s => s.id === k.slice(4)).on = inp.checked;
        else if (k.startsWith('site:')) p.sites[k.slice(5)] = inp.checked;
        else if (k.startsWith('focus:')) { p.focus = p.focus || {}; p.focus[k.slice(6)] = inp.checked; }
        else p[k] = inp.checked;
        preview();
      });
      dlg.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const L = p.lineups[lineSite], i = +b.dataset.mv, j = i + +b.dataset.d; [L[i], L[j]] = [L[j], L[i]]; draw(); });
      dlg.querySelectorAll('[data-site]').forEach(b => b.onclick = () => { lineSite = b.dataset.site; draw(); });
      dlg.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { p[b.dataset.set] = b.dataset.v; draw(); preview(); });
      const sp = dlg.querySelector('#lrt-speed');
      if (sp) sp.oninput = () => { p.speed = +sp.value; dlg.querySelector('#lrt-sv').textContent = sp.value; target = SPEED(p.speed); };
      const q = dlg.querySelector('#lrt-q'), res = dlg.querySelector('#lrt-res');
      if (q) q.oninput = () => {
        const t = q.value.trim().toLowerCase();
        res.innerHTML = t.length < 2 ? '' : all.filter(s => `${s[1]} ${s[2]}`.toLowerCase().includes(t)).slice(0, 12).map(s => `<li><button type="button" data-add="${esc(s[0])}">${logo(s[0])}${esc(s[1])} ${esc(s[2])} <small style="color:#888">${esc(districtLabel(`${s[4]}-${String(s[3]).toLowerCase()}`))}</small></button></li>`).join('');
        res.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { if (!p.follow.teams.includes(b.dataset.add)) p.follow.teams.push(b.dataset.add); draw(); dlg.querySelector('#lrt-q').focus(); });
      };
      const ds = dlg.querySelector('#lrt-d');
      if (ds) ds.onchange = () => { if (ds.value && !p.follow.districts.includes(ds.value)) p.follow.districts.push(ds.value); draw(); };
      dlg.querySelectorAll('[data-rm-team]').forEach(b => b.onclick = () => { p.follow.teams = p.follow.teams.filter(t => t !== b.dataset.rmTeam); draw(); });
      dlg.querySelectorAll('[data-rm-dist]').forEach(b => b.onclick = () => { p.follow.districts = p.follow.districts.filter(t => t !== b.dataset.rmDist); draw(); });
      dlg.querySelector('[data-a=save]').onclick = async () => {
        const msg = dlg.querySelector('#lrt-msg');
        try { await api('/api/ticker/prefs', 'PUT', { prefs: p }); msg.textContent = 'Saved.'; dlg.close(); load(); }
        catch (e) { msg.style.color = '#ff8a80'; msg.textContent = e.message; }
      };
      dlg.querySelector('[data-a=reset]').onclick = async () => {
        try { await api('/api/ticker/prefs', 'DELETE'); dlg.close(); load(); } catch (e) { dlg.querySelector('#lrt-msg').textContent = e.message; }
      };
      dlg.querySelector('[value=cancel]').onclick = () => { if (bar && data) render(); };
    }
    draw();
    dlg.showModal();
  }

  window.LRTicker = { open: openSettings, reload: load };
  const start = () => { load(); if (!reduce) requestAnimationFrame(loop); };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
})();
