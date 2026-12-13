// PINES header: menu, search with suggestions (schools, districts, stories), account and appearance.
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MAIN = location.protocol + '//loveridden.com';
  var pops = [['#menuBtn', '#menu'], ['#findBtn', '#find'], ['#acctBtn', '#acct']];
  function close(except) { pops.forEach(function (p) { if (p[1] !== except) { $(p[1]).hidden = true; $(p[0]).setAttribute('aria-expanded', 'false'); } }); }
  pops.forEach(function (p) {
    $(p[0]).addEventListener('click', function (e) {
      e.stopPropagation(); var el = $(p[1]), open = el.hidden; close(p[1]); el.hidden = !open; this.setAttribute('aria-expanded', open);
      if (open && p[1] === '#find') { load(); $('#findQ').focus(); }
    });
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.pop')) close(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') close();
    if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('#findBtn').click(); }
  });

  // appearance: light, dark, or follow the device
  var root = document.documentElement;
  function setTheme(t) {
    try { t === 'auto' ? localStorage.removeItem('pines-theme') : localStorage.setItem('pines-theme', t); } catch (e) {}
    root.dataset.theme = t === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t;
    [].forEach.call(document.querySelectorAll('.seg [data-th]'), function (b) { b.setAttribute('aria-pressed', b.dataset.th === t); });
  }
  var saved = null; try { saved = localStorage.getItem('pines-theme'); } catch (e) {}
  setTheme(saved || 'auto');
  [].forEach.call(document.querySelectorAll('.seg [data-th]'), function (b) { b.addEventListener('click', function () { setTheme(b.dataset.th); }); });
  $('#tickerSet').addEventListener('click', function () { close(); if (window.LRTicker) window.LRTicker.open(); });

  // account
  fetch('/api/me', { credentials: 'include' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    var u = d && d.user; if (!u) return;
    var ini = $('#acctBtn b'); ini.textContent = (u.name || u.email || '?').trim()[0].toUpperCase(); ini.hidden = false; $('#acctBtn svg').style.display = 'none';
    $('#acctWho').textContent = 'Signed in as ' + (u.name || u.email);
    $('#acctLinks').innerHTML = '<a href="' + MAIN + '/account/">Account settings</a>' + (u.role === 'admin' ? '<a href="' + MAIN + '/admin/">Admin</a><a href="' + MAIN + '/admin/editor/">Stories editor</a>' : '') + '<button type="button" id="signOut">Sign out</button>';
    $('#signOut').addEventListener('click', function () { fetch('/api/logout', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: '{}' }).then(function () { location.reload(); }); });
  }).catch(function () {});

  // search
  var IDX = null, hits = [], sel = 0, inp = $('#findQ'), list = $('#findRes');
  var norm = function (s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); };
  var div = function (cl) { var p = cl.split('-'); return p[0] + (p[1] ? ' Division ' + (p[1] === '1' ? 'I' : 'II') : ''); };
  function load() {
    if (IDX) return;
    IDX = [];
    Promise.all([fetch('/search.json').then(function (r) { return r.json(); }), fetch('/feeds/stories.json').then(function (r) { return r.json(); }).catch(function () { return { stories: [] }; })]).then(function (r) {
      var seen = {};
      r[0].forEach(function (s) {
        IDX.push({ k: 's', t: norm([s[1], s[2], s[3], s[4], s[7], s[1] + ' ' + s[2]].join(' ')), title: s[1] + ' ' + s[2], sub: s[3] + (s[3] ? ', ' : '') + 'District ' + s[6] + '-' + div(s[5]), url: '/schools/' + s[0] + '/', logo: s[0] });
        var dk = s[6] + '-' + s[5].toLowerCase();
        if (!seen[dk]) { seen[dk] = 1; IDX.push({ k: 'd', t: norm('district ' + s[6] + ' ' + s[6] + '-' + s[5] + ' ' + div(s[5])), title: 'District ' + s[6] + '-' + div(s[5]), sub: 'District standings and schools', url: '/districts/' + dk + '/' }); }
      });
      (r[1].stories || []).forEach(function (s) { IDX.push({ k: 't', t: norm(s.title + ' ' + (s.label || '')), title: s.title, sub: (s.label ? s.label + ' · ' : '') + s.date, url: s.url }); });
      if (inp.value) draw();
    });
  }
  var score = function (t, words) { var s = 0; for (var i = 0; i < words.length; i++) { var at = t.indexOf(words[i]); if (at < 0) return -1; s += at === 0 ? 3 : t.indexOf(' ' + words[i]) >= 0 ? 2 : 1; } return s; };
  function draw() {
    var words = norm(inp.value).split(' ').filter(Boolean);
    if (!words.length || !IDX) { list.innerHTML = ''; inp.setAttribute('aria-expanded', 'false'); return; }
    hits = IDX.map(function (x) { return { x: x, s: score(x.t, words) + (x.k === 's' ? 0.5 : 0) }; }).filter(function (h) { return h.s >= 0; })
      .sort(function (a, b) { return b.s - a.s || a.x.title.localeCompare(b.x.title); }).slice(0, 8);
    sel = 0;
    list.innerHTML = hits.length ? hits.map(function (h, i) {
      var x = h.x, pic = x.k === 's' ? '<img src="/logos/schools/' + esc(x.logo) + '.png" alt="" loading="lazy">' : '<i class="ic">' + (x.k === 'd' ? 'D' : '&para;') + '</i>';
      return '<li role="option" data-i="' + i + '"' + (i === 0 ? ' class="on" aria-selected="true"' : '') + '>' + pic + '<div><b>' + esc(x.title) + '</b><span>' + esc(x.sub) + '</span></div></li>';
    }).join('') : '<li class="none">Nothing matches that. Try a school, mascot or city.</li>';
    inp.setAttribute('aria-expanded', 'true');
  }
  function go(i) { var h = hits[i]; if (h) location.href = h.x.url; }
  inp.addEventListener('input', draw);
  inp.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (!hits.length) return;
      sel = (sel + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
      [].forEach.call(list.children, function (li, i) { li.classList.toggle('on', i === sel); li.setAttribute('aria-selected', i === sel); });
    } else if (e.key === 'Enter') { e.preventDefault(); if (hits.length) go(sel); else if (inp.value.trim()) location.href = '/schools/?q=' + encodeURIComponent(inp.value.trim()); }
  });
  list.addEventListener('click', function (e) { var li = e.target.closest('li[data-i]'); if (li) go(+li.dataset.i); });
})();
