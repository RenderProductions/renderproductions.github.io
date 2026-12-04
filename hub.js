// The Community Hub: the site's navigation, in a panel you can drag anywhere (from the old Varandia fandom wiki).
// Loaded on every public page by rv.js. It replaces the top bar: style.css hides .nav and wiki.css hides .topbar,
// and the hub carries the same links, the notification bell, your profile and (on the wiki) the wiki search.
// Drag it by the header; click the header to fold it; double-click to send it back to its corner.
// Where it sits and whether it's folded are remembered in this browser (localStorage "rp_hub").
// Takes each page's colors (--bright on the site, --accent on the wiki).
// Other scripts can add to it: window.RPHub.add(html) puts a row in a "For you" box.
(function () {
  'use strict';
  if (window.RPHub || !document.body) return;
  var path = location.pathname;
  if (/^\/(backstage|activity|console|redirect)\//.test(path)) return;

  var DATA = 'https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io/data/player-companies.json';
  var NAV = [
    ['Home', '/'], ['Play', '/play/'],
    ['Rend-Conomy', '/rend-conomy/', [['Market', '/rend-conomy/'], ['Exchange', '/rend-conomy/exchange/'], ['City map', '/rend-conomy/map/'],
      ['Museum', '/museum/'], ['The bot', '/bot/'], ['Players', '/profile/']]],
    ['Varandia', '/varandia/'], ['Games', '/games/'], ['Wiki', '/wiki/'], ['Updates', '/patch-notes/']
  ];
  var RC = /^\/(rend-conomy|museum|bot|profile)\//;
  var store = {
    get: function () { try { return JSON.parse(localStorage.getItem('rp_hub')) || {}; } catch (e) { return {}; } },
    set: function (v) { try { localStorage.setItem('rp_hub', JSON.stringify(v)); } catch (e) {} }
  };
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var small = window.innerWidth < 700;
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

  var B = 'var(--bright,var(--accent,#ffe600))';
  var css = document.createElement('style');
  css.textContent =
    '#rpHub{position:fixed;z-index:9000;width:250px;max-width:calc(100vw - 16px);text-align:left;line-height:1.4;letter-spacing:0;' +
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
    '#rpHub .hub-bar{display:flex;align-items:center;gap:6px;padding:5px 10px;border-bottom:1px dotted var(--line,rgba(255,230,0,.2))}' +
    '#rpHub .hub-time{font-size:10px;color:var(--lime,var(--accent,#d4bc00));margin-right:auto;white-space:nowrap}' +
    '#rpHub .hub-acct{display:flex;align-items:center;gap:2px;margin:0;padding:0;list-style:none}' +
    '#rpHub .hub-acct li{position:relative;list-style:none;margin:0;padding:0}' +
    '#rpHub .hub-acct li:before{content:none}' +
    '#rpHub .hub-acct a{display:inline-flex;align-items:center;padding:0;color:var(--grey,#8a93ab);border:0;background:none}' +
    '#rpHub .hub-acct a:hover{color:' + B + '}' +
    '#rpHub .hub-acct .rv-epop{right:0;left:auto;top:1.9rem}' +
    '#rpHub .hub-search{padding:6px 10px;border-bottom:1px dotted var(--line,rgba(255,230,0,.2))}' +
    '#rpHub .hub-search .topsearch input{width:100%;max-width:none;box-sizing:border-box;font-size:12px}' +
    '#rpHub .hub-content{max-height:calc(100vh - 140px);overflow-y:auto;padding:8px 10px;scrollbar-color:var(--dim,#a08c00) transparent;scrollbar-width:thin}' +
    '#rpHub nav{display:grid;grid-template-columns:1fr 1fr;gap:2px 8px;margin-bottom:10px}' +
    '#rpHub nav a{display:block;padding:3px 6px;color:var(--grey,#8a93ab);text-decoration:none;border-left:2px solid transparent;background:none}' +
    '#rpHub nav a:hover{color:' + B + ';background:rgba(var(--accent-rgb,255,230,0),.07)}' +
    '#rpHub nav a[aria-current]{color:' + B + ';border-left-color:' + B + ';background:rgba(var(--accent-rgb,255,230,0),.08)}' +
    '#rpHub nav .sub{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:3px;margin:1px 0 3px 8px;padding-left:6px;border-left:1px dotted var(--line,rgba(255,230,0,.2))}' +
    '#rpHub nav .sub a{padding:1px 6px;font-size:11px;border:1px solid var(--line,rgba(255,230,0,.2))}' +
    '#rpHub nav .sub a[aria-current]{border-color:' + B + '}' +
    '#rpHub .hub-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:3px;margin-bottom:10px}' +
    '#rpHub .hub-stats a{display:block;padding:4px 2px;border:1px solid var(--line,rgba(255,230,0,.2));text-align:center;color:var(--grey,#8a93ab);font-size:8.5px;letter-spacing:.4px;text-transform:uppercase;text-decoration:none;background:none}' +
    '#rpHub .hub-stats a:hover{border-color:' + B + ';color:' + B + '}' +
    '#rpHub .hub-stats b{display:block;color:' + B + ';font-family:var(--display,monospace);font-weight:400;font-size:19px;line-height:1}' +
    '#rpHub h4{margin:0 0 3px;color:var(--grey,#8a93ab);font-family:inherit;font-weight:500;font-size:10px;letter-spacing:1px;text-transform:uppercase}' +
    '#rpHub ul.hub-list{margin:0 0 10px;padding:0;list-style:none}' +
    '#rpHub ul.hub-list:last-child{margin-bottom:0}' +
    '#rpHub ul.hub-list li{margin:2px 0;padding-left:12px;position:relative}' +
    '#rpHub ul.hub-list li:before{content:"\\25B8";position:absolute;left:0;color:' + B + '}' +
    '#rpHub ul.hub-list a{color:' + B + ';text-decoration:none;background:none}' +
    '#rpHub ul.hub-list a:hover{text-decoration:underline}' +
    '#rpHub .hub-you[hidden]{display:none}' +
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
    return '<a href="' + n[1] + '"' + cur(RC.test(path)) + '>' + esc(n[0]) + '</a><span></span><div class="sub">' + subs + '</div>';
  }).join('');

  var hub = document.createElement('aside');
  hub.id = 'rpHub';
  hub.setAttribute('aria-label', 'Community Hub');
  hub.innerHTML =
    '<button type="button" class="hub-head" aria-expanded="true" aria-controls="rpHubBody">' +
      '<div class="hub-shine"></div><span>&#9776; COMMUNITY HUB</span><span class="hub-fold" aria-hidden="true">&#9662;</span></button>' +
    '<div class="hub-body" id="rpHubBody">' +
      '<div class="hub-bar"><span class="hub-time"></span><ul class="hub-acct"></ul></div>' +
      '<div class="hub-content">' +
        '<nav aria-label="Main">' + navHtml + '</nav>' +
        '<div class="hub-stats">' +
          '<a href="/wiki/"><b data-k="pages">…</b>Wiki</a>' +
          '<a href="/patch-notes/"><b data-k="updates">…</b>Updates</a>' +
          '<a href="/bot/"><b data-k="servers">…</b>Servers</a>' +
          '<a href="/profile/"><b data-k="players">…</b>Players</a>' +
        '</div>' +
        '<div class="hub-you" hidden><h4>For you</h4><ul class="hub-list"></ul></div>' +
        '<h4>Community</h4>' +
        '<ul class="hub-list"><li><a href="/discord/">Join The Render Room</a></li><li>Ideas go in the suggestions forum!</li>' +
          '<li><a href="/wiki/first-day/">Your first day</a></li><li><a href="/wiki/" data-random>Random wiki page</a></li></ul>' +
      '</div>' +
    '</div>';
  document.body.appendChild(hub);
  var head = hub.querySelector('.hub-head');

  // ---- the bell and your profile (rv.js puts them in the old top bar; they move here) ----
  var acct = hub.querySelector('.hub-acct');
  function grabAccount() {
    ['.rv-bell', '.rv-me'].forEach(function (sel) {
      var a = document.querySelector('.nav ' + sel + ', .topbar ' + sel);
      if (a) acct.appendChild(a.closest('li') || a);
    });
  }
  grabAccount();
  // rv.js may add them after this runs (the bell waits for a login check)
  var oldNav = document.querySelector('.nav ul');
  if (oldNav && window.MutationObserver) new MutationObserver(grabAccount).observe(oldNav, { childList: true });

  // ---- the wiki's search moves in too ----
  var ts = document.querySelector('.topbar .topsearch');
  if (ts) {
    var box = document.createElement('div'); box.className = 'hub-search'; box.appendChild(ts);
    hub.querySelector('.hub-bar').insertAdjacentElement('afterend', box);
  }

  // ---- where it sits ----
  var saved = store.get();
  function place(x, y) {
    var w = hub.offsetWidth;
    x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    y = Math.max(8, Math.min(y, window.innerHeight - 44));
    hub.style.left = x + 'px';
    hub.style.top = y + 'px';
  }
  function home() { place(window.innerWidth - hub.offsetWidth - 16, document.querySelector('.rp-lights') ? 40 : 16); }

  // ---- folding ----
  var stats = false;
  function fold(closed, keep) {
    hub.classList.toggle('closed', closed);
    head.setAttribute('aria-expanded', String(!closed));
    if (!closed && !stats) { stats = true; loadStats(); }
    if (keep) { saved.closed = closed; store.set(saved); }
  }
  fold(saved.closed != null ? saved.closed : small, false);
  if (saved.x != null) place(saved.x, saved.y); else home();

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
  window.addEventListener('resize', function () { if (saved.x != null) place(saved.x, saved.y); else home(); });

  // ---- the clock ----
  var clock = hub.querySelector('.hub-time');
  function tick() { if (!hub.classList.contains('closed')) clock.textContent = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' }); }
  tick();
  setInterval(tick, 1000);

  // ---- the numbers (fetched the first time it's open) ----
  var search = null;
  function getSearch() {
    if (!search) search = fetch('/wiki/search.json').then(function (r) { return r.json(); }).catch(function () { return []; });
    return search;
  }
  function set(k, v) { var e = hub.querySelector('[data-k="' + k + '"]'); if (e) e.textContent = v == null ? '?' : Number(v).toLocaleString(); }
  function loadStats() {
    getSearch().then(function (l) {
      var seen = {};
      l.forEach(function (p) { seen[String(p.url).split('#')[0]] = 1; });
      set('pages', Object.keys(seen).length || null);
    });
    fetch('/patch-notes/').then(function (r) { return r.text(); })
      .then(function (t) { set('updates', (t.match(/<article class="log release"/g) || []).length || null); })
      .catch(function () { set('updates', null); });
    fetch(DATA + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (d) { var b = (d && d.bot) || {}; set('servers', b.servers); set('players', b.players); })
      .catch(function () { set('servers', null); set('players', null); });
  }

  // ---- random page ----
  hub.querySelector('[data-random]').addEventListener('click', function (e) {
    e.preventDefault();
    getSearch().then(function (l) {
      var urls = {};
      l.forEach(function (p) { var u = String(p.url).split('#')[0]; if (u !== path) urls[u] = 1; });
      var k = Object.keys(urls);
      location.href = k.length ? k[Math.floor(Math.random() * k.length)] : '/wiki/';
    });
  });

  // ---- for other scripts ----
  var you = hub.querySelector('.hub-you');
  window.RPHub = {
    /** Adds a row to "For you". Returns the <li> so it can be changed or removed. */
    add: function (html) {
      var row = document.createElement('li'); row.innerHTML = html;
      you.querySelector('ul').appendChild(row); you.hidden = false;
      return row;
    },
    open: function () { fold(false, true); }
  };
  document.dispatchEvent(new Event('rphub'));
})();
