// The Wolf Den header: theme switch, account button and phone menu, shared by every Wolf Den page.
// Each page carries the header markup itself (so it shows instantly); this script wires it up.
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var ICON = {
    light: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    dark: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
    amoled: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>'
  };
  var NAMES = { light: 'Light', dark: 'Dark', amoled: 'True black' };

  // Theme: light, dark, true black. Same setting as the rest of Love Ridden.
  var cycle = ['light', 'dark', 'amoled'], btn = $('#theme'), icon = $('#themeIcon');
  function apply(t) {
    document.body.classList.remove('dark', 'amoled');
    if (t !== 'light') document.body.classList.add(t);
    if (icon) icon.innerHTML = ICON[t] || ICON.dark;
    if (btn) btn.setAttribute('aria-label', 'Theme: ' + NAMES[t] + '. Switch theme');
    try { localStorage.setItem('theme', t); } catch (e) {}
  }
  apply(cycle.indexOf(document.documentElement.dataset.theme) >= 0 ? document.documentElement.dataset.theme : 'light');
  if (btn) btn.addEventListener('click', function () {
    var cur = cycle.find(function (c) { return document.body.classList.contains(c); }) || 'light';
    apply(cycle[(cycle.indexOf(cur) + 1) % 3]);
  });

  // Current page in the nav
  var here = location.pathname.replace(/index\.html$/, '');
  document.querySelectorAll('.wdh-nav a, .wdh-menu a').forEach(function (a) {
    var p = a.getAttribute('href');
    if (p && p.charAt(0) === '/' && p === here) a.setAttribute('aria-current', 'page');
  });

  // Account: your initial once signed in, otherwise a sign-in link that brings you back here
  var acct = $('#wdAcct');
  if (acct) {
    acct.href = '/account/?next=' + encodeURIComponent(location.pathname + location.search);
    fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      var u = d && d.user;
      if (!u) return;
      acct.href = '/account/';
      acct.setAttribute('aria-label', 'Your account');
      acct.classList.add('in');
      var s = document.createElement('span'); s.className = 'ini'; s.textContent = String(u.name || u.email).trim().charAt(0).toUpperCase();
      acct.appendChild(s);
    }).catch(function () {});
  }

  // Phone menu
  var menuBtn = $('#wdMenu'), dlg = $('#wdMenuDlg');
  if (menuBtn && dlg && dlg.showModal) {
    menuBtn.addEventListener('click', function () { dlg.showModal(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg || e.target.closest('a') || e.target.closest('[data-close]')) dlg.close(); });
  }
})();
