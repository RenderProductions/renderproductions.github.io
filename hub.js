// The Community Hub: the site's navigation, in a panel you can drag anywhere (from the old Varandia fandom wiki).
// Loaded on every public page by rv.js. It replaces the top bar: style.css hides .nav and wiki.css hides .topbar,
// and the hub carries the same links, the notification bell, your profile and (on the wiki) the wiki search. Nothing else.
// Drag it by the header; click the header to fold it; double-click to send it back to its corner.
// Where it sits and whether it's folded are remembered in this browser (localStorage "rp_hub").
// Takes each page's colors (--bright on the site, --accent on the wiki).
// Other scripts can add to it: window.RPHub.add(html) puts a row in a "For you" box.
// Settings on the profile page can pick "Top bar" (rp_prefs.nav = 'bar'): the old bar comes back with the links,
// bell, profile and search, and the hub only shows up for its "For you" rows (the wiki's editing tools).
(function () {
  'use strict';
  if (window.RPHub || !document.body) return;
  var path = location.pathname;
  if (/^\/(backstage|console|redirect|varandia)\//.test(path)) return;   // Varandia keeps its own book look
  if (/^\/activity\//.test(path) && /[?&]frame_id=/.test(location.search)) return;   // the Play Hub inside Discord: no site menu there

  var NAV = [
    ['Home', '/'], ['Play', '/activity/'],
    ['Rend-Conomy', '/rend-conomy/', [['Market', '/rend-conomy/'], ['Exchange', '/rend-conomy/exchange/'], ['City map', '/rend-conomy/map/'],
      ['Museum', '/museum/'], ['The bot', '/bot/'], ['Players', '/profile/']]],
    ['Varandia', '/varandia/'], ['Games', '/games/'], ['Music', '/music/'], ['Wiki', '/wiki/'], ['Updates', '/patch-notes/']
  ];
  var RC = /^\/(rend-conomy|museum|bot|profile)\//;
  var store = {
    get: function () { try { return JSON.parse(localStorage.getItem('rp_hub')) || {}; } catch (e) { return {}; } },
    set: function (v) { try { localStorage.setItem('rp_hub', JSON.stringify(v)); } catch (e) {} }
  };
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var small = window.innerWidth < 700;
  var phone = function () { return window.innerWidth < 700; };   // folded, the hub is just a small square button here
  // full-screen games (<body data-hub="corner">): folded to start with, in the bottom-right corner, out of the way
  var corner = /^corner/.test(document.body.getAttribute('data-hub') || '');
  var leftCorner = document.body.getAttribute('data-hub') === 'corner-left';   // the Play Hub: its command line is bottom-right
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

  var B = 'var(--bright,var(--accent,#ffe600))';
  var css = document.createElement('style');
  css.textContent =
    '#rpHub{position:fixed;z-index:40;width:250px;max-width:calc(100vw - 16px);text-align:left;line-height:1.4;letter-spacing:0;' +
      'background:var(--panel,var(--card,#090e1a));border:1px solid var(--line-strong,var(--line-2,rgba(255,230,0,.45)));color:var(--grey,#8a93ab);' +
      'font-family:var(--mono,monospace);font-size:12px;box-shadow:0 10px 30px rgba(0,0,0,.55);transition:box-shadow .25s ease,border-color .25s ease;' +
      (still ? '' : 'animation:hubIn .35s ease-out;') + '}' +
    '#rpHub:before,#rpHub:after{content:"";position:absolute;width:10px;height:10px;border:0 solid ' + B + ';pointer-events:none;z-index:2}' +
    '#rpHub:before{top:-1px;left:-1px;border-width:2px 0 0 2px}' +
    '#rpHub:after{bottom:-1px;right:-1px;border-width:0 2px 2px 0}' +
    '#rpHub.hot{border-color:' + B + ';box-shadow:0 10px 30px rgba(0,0,0,.55),0 0 14px rgba(var(--accent-rgb,255,230,0),.35)}' +
    '#rpHub.drag{transition:none}' +
    '#rpHub .hub-head{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;position:relative;overflow:hidden;padding:5px 10px;cursor:grab;' +
      'background:var(--panel-2,var(--card-2,#0d1322));border-bottom:1px solid var(--line,rgba(255,230,0,.2));color:' + B + ';font-family:var(--display,monospace);font-size:19px;letter-spacing:1px;white-space:nowrap;' +
      'user-select:none;-webkit-user-select:none;touch-action:none}' +
    '#rpHub.drag .hub-head{cursor:grabbing}' +
    '#rpHub .hub-head:focus-visible{outline:1px solid ' + B + ';outline-offset:-3px}' +
    '#rpHub .hub-shine{position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,transparent 0%,rgba(var(--accent-rgb,255,230,0),.10) 50%,transparent 100%);background-size:200% 100%;' +
      (still ? '' : 'animation:hubShimmer 4s linear infinite') + '}' +
    '#rpHub .hub-head span{position:relative;z-index:1}' +
    '#rpHub .hub-fold{margin-left:auto;font-family:var(--mono,monospace);font-size:10px;color:var(--grey,#8a93ab);transition:transform .2s ease}' +
    '#rpHub.closed .hub-head{border-bottom-color:transparent}' +
    '#rpHub.closed .hub-fold{transform:rotate(-90deg)}' +
    '#rpHub.closed .hub-body{display:none}' +
    // on a phone the folded hub is a small square button with the bracket corners, so it doesn't sit on headings and controls
    '#rpHub.mini{width:auto}' +
    '#rpHub.mini .hub-label,#rpHub.mini .hub-fold,#rpHub.mini .hub-shine{display:none}' +
    '#rpHub.mini .hub-head{justify-content:center;min-width:44px;min-height:44px;padding:0 12px;font-size:22px;letter-spacing:0}' +
    '@media (pointer:coarse){#rpHub nav a{padding:7px 6px}#rpHub nav .sub a{padding:5px 8px}#rpHub .hub-head{min-height:40px}}' +
    '#rpHub .hub-acct{display:flex;align-items:center;justify-content:flex-end;gap:4px;margin:0;padding:0;list-style:none}' +
    '#rpHub .hub-acct li{position:relative;list-style:none;margin:0;padding:0}' +
    '#rpHub .hub-acct li:before{content:none}' +
    '#rpHub .hub-acct a{display:inline-flex;align-items:center;padding:0;color:var(--grey,#8a93ab);border:0;background:none}' +
    '#rpHub .hub-acct a:hover{color:' + B + '}' +
    '#rpHub .hub-acct a.rv-bell{position:relative;margin-right:12px}' +   // room for its red count
    '#rpHub .hub-acct .rv-epop{position:fixed;z-index:60;right:auto;top:0;left:0}' +   // placed by placePop(), outside the hub's scroll box
    '#rpHub .hub-search{padding:6px 10px;border-bottom:1px dotted var(--line,rgba(255,230,0,.2))}' +
    '#rpHub .hub-search .topsearch input{width:100%;max-width:none;box-sizing:border-box;font-size:12px}' +
    '#rpHub .hub-content{max-height:calc(100vh - 140px);overflow-y:auto;padding:8px 10px;scrollbar-color:var(--dim,#a08c00) transparent;scrollbar-width:thin}' +
    '#rpHub nav{display:grid;grid-template-columns:1fr 1fr;gap:2px 8px}' +
    '#rpHub .hub-you{margin-top:8px;padding-top:6px;border-top:1px dotted var(--line,rgba(255,230,0,.2))}' +
    '#rpHub nav a{display:block;padding:3px 6px;color:var(--grey,#8a93ab);text-decoration:none;border-left:2px solid transparent;background:none}' +
    '#rpHub nav a:hover{color:' + B + ';background:rgba(var(--accent-rgb,255,230,0),.07)}' +
    '#rpHub nav a[aria-current]{color:' + B + ';border-left-color:' + B + ';background:rgba(var(--accent-rgb,255,230,0),.08)}' +
    '#rpHub nav .sub{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:3px;margin:1px 0 3px 8px;padding-left:6px;border-left:1px dotted var(--line,rgba(255,230,0,.2))}' +
    '#rpHub nav .sub a{padding:1px 6px;font-size:11px;border:1px solid var(--line,rgba(255,230,0,.2))}' +
    '#rpHub nav .sub a[aria-current]{border-color:' + B + '}' +
    '#rpHub ul.hub-list{margin:0 0 10px;padding:0;list-style:none}' +
    '#rpHub ul.hub-list:last-child{margin-bottom:0}' +
    '#rpHub ul.hub-list li{margin:2px 0;padding-left:12px;position:relative}' +
    '#rpHub ul.hub-list li:before{content:"\\25B8";position:absolute;left:0;color:' + B + '}' +
    '#rpHub ul.hub-list a{color:' + B + ';text-decoration:none;background:none}' +
    '#rpHub ul.hub-list a:hover{text-decoration:underline}' +
    '#rpHub .hub-you[hidden]{display:none}' +
    '#rpHub[hidden]{display:none}' +
    '#rpHub.barmode nav,#rpHub.barmode .hub-search{display:none}' +
    '#rpHub.barmode .hub-you{margin-top:0;padding-top:0;border-top:0}' +
    '@keyframes hubIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}' +
    '@keyframes hubShimmer{from{background-position:200% 0}to{background-position:-200% 0}}' +
    '@media print{#rpHub{display:none}}';
  document.head.appendChild(css);

  // ---- the links ----
  function here(href) {
    if (href === '/') return path === '/' || path === '/index.html';
    return path.indexOf(href) === 0;
  }
  var cur = function (on) { return on ? ' aria-current="page"' : ''; };
  var navHtml = NAV.map(function (n) {
    if (!n[2]) return '<a href="' + n[1] + '"' + cur(here(n[1])) + '>' + esc(n[0]) + '</a>';
    var subs = n[2].map(function (s) {
      // Market is the Rend-Conomy front page and the five company pages
      var on = s[1] === '/rend-conomy/' ? /^\/rend-conomy\/((rrm|nach|blu|bnw|bstg)\/)?(index\.html)?$/.test(path) : here(s[1]);
      return '<a href="' + s[1] + '"' + cur(on) + '>' + esc(s[0]) + '</a>';
    }).join('');
    return '<a href="' + n[1] + '"' + cur(RC.test(path)) + '>' + esc(n[0]) + '</a><ul class="hub-acct"></ul><div class="sub">' + subs + '</div>';
  }).join('');

  var hub = document.createElement('aside');
  hub.id = 'rpHub';
  hub.setAttribute('aria-label', 'Community Hub');
  hub.innerHTML =
    '<button type="button" class="hub-head" aria-label="Community Hub" aria-expanded="true" aria-controls="rpHubBody">' +
      '<div class="hub-shine"></div><span>&#9776;<span class="hub-label"> COMMUNITY HUB</span></span><span class="hub-fold" aria-hidden="true">&#9662;</span></button>' +
    '<div class="hub-body" id="rpHubBody">' +
      '<div class="hub-content">' +
        '<nav aria-label="Main">' + navHtml + '</nav>' +
        '<div class="hub-you" hidden><ul class="hub-list"></ul></div>' +
      '</div>' +
    '</div>';
  document.body.appendChild(hub);
  var head = hub.querySelector('.hub-head');
  var you = hub.querySelector('.hub-you');
  var topBar = function () { try { return (JSON.parse(localStorage.getItem('rp_prefs') || '{}')).nav === 'bar'; } catch (e) { return false; } };
  var bar = topBar();

  // ---- the bell and your profile (rv.js puts them in the old top bar; they move here) ----
  var acct = hub.querySelector('.hub-acct');
  function grabAccount() {
    if (bar) return;
    ['.rv-bell', '.rv-me'].forEach(function (sel) {
      var a = document.querySelector('.nav ' + sel + ', .topbar ' + sel);
      if (a) acct.appendChild(a.closest('li') || a);
    });
  }
  grabAccount();
  // The bell's inbox pops out of the hub, next to the bell, and stays on screen
  function placePop() {
    var pop = acct.querySelector('.rv-epop'), bell = acct.querySelector('.rv-bell');
    if (!pop || !bell) return;
    var b = bell.getBoundingClientRect(), w = Math.min(360, window.innerWidth - 16);
    pop.style.width = w + 'px';
    var x = Math.max(8, Math.min(b.right - w, window.innerWidth - w - 8));
    var h = pop.offsetHeight, y = b.bottom + 8;
    if (y + h > window.innerHeight - 8) y = Math.max(8, b.top - h - 8);   // not enough room below: open upward
    pop.style.left = x + 'px'; pop.style.top = y + 'px';
  }
  if (window.MutationObserver) new MutationObserver(placePop).observe(acct, { childList: true, subtree: true });
  window.addEventListener('resize', placePop);
  // rv.js may add them after this runs (the bell waits for a login check)
  var oldNav = document.querySelector('.nav ul');
  if (oldNav && window.MutationObserver) new MutationObserver(grabAccount).observe(oldNav, { childList: true });

  // ---- the wiki's search moves in too ----
  var ts = document.querySelector('.topbar .topsearch'), tsHome = ts && ts.parentNode, box = null;
  if (ts) {
    box = document.createElement('div'); box.className = 'hub-search';
    hub.querySelector('.hub-content').insertAdjacentElement('beforebegin', box);
  }

  // ---- Community Hub or the old top bar (Settings), switched live when Settings changes ----
  function mode() {
    bar = topBar();
    document.documentElement.classList.toggle('rp-topbar', bar);
    hub.classList.toggle('barmode', bar);
    if (bar) {
      var navUl = document.querySelector('.nav ul');
      if (navUl) Array.prototype.slice.call(acct.children).forEach(function (li) { navUl.appendChild(li); });
      if (ts && tsHome) tsHome.appendChild(ts);
    } else {
      grabAccount();
      if (ts && box) box.appendChild(ts);
    }
    hub.hidden = bar && you.hidden;   // in top-bar mode the hub only shows for its "For you" rows
    if (saved && !hub.hidden) settle();   // (not on the first run: placing comes further down)
  }
  mode();
  document.addEventListener('rp:prefs', function () { mode(); });
  window.addEventListener('storage', function (e) { if (e.key === 'rp_prefs') mode(); });

  // ---- where it sits ----
  var saved = store.get();
  function place(x, y) {
    var w = hub.offsetWidth;
    x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    y = Math.max(8, Math.min(y, window.innerHeight - 44));
    hub.style.left = x + 'px';
    hub.style.top = y + 'px';
  }
  function home() {
    var y = document.querySelector('.rp-lights') ? 40 : 16;
    if (bar) {   // under the top bar, not on top of it
      var tb = document.querySelector('.nav:not(.nav-keep), .topbar, #rp-bar');
      if (tb) y = Math.max(y, tb.getBoundingClientRect().bottom + 8);
    }
    if (corner) y = window.innerHeight - hub.offsetHeight - 16 - (parseInt(getComputedStyle(document.body).getPropertyValue('--hub-gap'), 10) || 0);
    place(leftCorner ? 16 : window.innerWidth - hub.offsetWidth - 16, y);
  }
  function settle() { if (saved.x != null) place(saved.x, saved.y); else home(); }

  // ---- folding ----
  function fold(closed, keep) {
    var r0 = hub.style.left ? hub.getBoundingClientRect() : null;
    hub.classList.toggle('closed', closed);
    hub.classList.toggle('mini', closed && phone());
    head.setAttribute('aria-expanded', String(!closed));
    if (keep) { saved.closed = closed; store.set(saved); }
    if (r0) {   // grow and shrink from the side of the screen it sits on, so it stays in view
      var x = r0.left + r0.width / 2 > window.innerWidth / 2 ? r0.right - hub.offsetWidth : r0.left;
      var y = r0.top + r0.height / 2 > window.innerHeight / 2 ? r0.bottom - hub.offsetHeight : r0.top;
      place(x, y);
      if (saved.x != null) { var r = hub.getBoundingClientRect(); saved.x = r.left; saved.y = r.top; store.set(saved); }
    }
  }
  fold(saved.closed != null ? saved.closed : small || corner, false);
  settle();

  // ---- dragging (a press that doesn't move is a click, which folds it) ----
  var drag = null;
  head.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    var r = hub.getBoundingClientRect();
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false };
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    if (!drag.moved) { drag.moved = true; hub.classList.add('drag'); }
    place(drag.ox + dx, drag.oy + dy);
  });
  function drop(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var moved = drag.moved;
    drag = null;
    hub.classList.remove('drag');
    if (!moved) return;
    var r = hub.getBoundingClientRect();
    saved.x = r.left; saved.y = r.top; store.set(saved);
    head._dropped = Date.now();
    if (!still && hub.animate) hub.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], { duration: 200, easing: 'ease-out' });
  }
  head.addEventListener('pointerup', drop);
  head.addEventListener('pointercancel', drop);
  head.addEventListener('click', function () {
    if (Date.now() - (head._dropped || 0) < 300) return;
    fold(!hub.classList.contains('closed'), true);
  });
  head.addEventListener('dblclick', function () { delete saved.x; delete saved.y; store.set(saved); home(); });
  head.addEventListener('mouseenter', function () { hub.classList.add('hot'); });
  head.addEventListener('mouseleave', function () { hub.classList.remove('hot'); });
  window.addEventListener('resize', function () {
    hub.classList.toggle('mini', hub.classList.contains('closed') && phone());
    settle();
  });

  // ---- for other scripts ----
  window.RPHub = {
    /** Adds a row to "For you". Returns the <li> so it can be changed or removed. */
    add: function (html) {
      var row = document.createElement('li'); row.innerHTML = html;
      you.querySelector('ul').appendChild(row); you.hidden = false;
      if (hub.hidden) { hub.hidden = false; settle(); }
      return row;
    },
    open: function () { fold(false, true); }
  };
  document.dispatchEvent(new Event('rphub'));
})();
