// The Community Hub: the floating panel from the old Varandia fandom wiki, brought to the site in its style.
// Loaded on every public page by rv.js. Drag it by the header; click the header to fold it.
// Where it sits and whether it's folded are remembered in this browser (localStorage "rp_hub").
// Left off full-screen pages (games, the map, the Activity, Render Face, the sheet) and the backstage.
(function () {
  'use strict';
  if (window.__rpHub || !document.body) return;
  window.__rpHub = true;
  var path = location.pathname;
  var SKIP = ['/activity/', '/backstage/', '/face/', '/console/', '/games/chess/', '/games/rft/', '/play/',
    '/rend-conomy/map/', '/varandia/sheet/', '/varandia/builder/', '/redirect/'];
  for (var i = 0; i < SKIP.length; i++) if (path.indexOf(SKIP[i]) === 0) return;

  var DATA = 'https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io/data/player-companies.json';
  var store = {
    get: function () { try { return JSON.parse(localStorage.getItem('rp_hub')) || {}; } catch (e) { return {}; } },
    set: function (v) { try { localStorage.setItem('rp_hub', JSON.stringify(v)); } catch (e) {} }
  };
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var small = window.innerWidth < 700;

  // Looks like the site's own panels and takes each page's accent (var(--bright) and friends from style.css).
  var css = document.createElement('style');
  css.textContent =
    '#rpHub{--hb:var(--bright,#ffe600);--hl:var(--line-strong,rgba(255,230,0,.45));position:fixed;z-index:998;width:240px;max-width:calc(100vw - 16px);' +
      'background:var(--panel,#090e1a);border:1px solid var(--hl);color:var(--grey,#8a93ab);font-family:var(--mono,monospace);font-size:12px;' +
      'box-shadow:0 10px 30px rgba(0,0,0,.55);transition:box-shadow .25s ease,border-color .25s ease;' +
      (still ? '' : 'animation:hubIn .4s ease-out;') + '}' +
    '#rpHub:before,#rpHub:after{content:"";position:absolute;width:10px;height:10px;border:0 solid var(--hb);pointer-events:none;z-index:2}' +
    '#rpHub:before{top:-1px;left:-1px;border-width:2px 0 0 2px}' +
    '#rpHub:after{bottom:-1px;right:-1px;border-width:0 2px 2px 0}' +
    '#rpHub.hot{border-color:var(--hb);box-shadow:0 10px 30px rgba(0,0,0,.55),0 0 14px rgba(var(--accent-rgb,255,230,0),.35)}' +
    '#rpHub.drag{transition:none}' +
    '#rpHub .hub-head{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;position:relative;overflow:hidden;padding:5px 10px;cursor:grab;' +
      'background:var(--panel-2,#0d1322);border-bottom:1px solid var(--line,rgba(255,230,0,.2));color:var(--hb);font-family:var(--display,monospace);font-size:19px;letter-spacing:1px;' +
      'user-select:none;-webkit-user-select:none;touch-action:none}' +
    '#rpHub.drag .hub-head{cursor:grabbing}' +
    '#rpHub .hub-head:focus-visible{outline:1px solid var(--hb);outline-offset:-3px}' +
    '#rpHub .hub-shine{position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,transparent 0%,rgba(var(--accent-rgb,255,230,0),.10) 50%,transparent 100%);background-size:200% 100%;' +
      (still ? '' : 'animation:hubShimmer 4s linear infinite') + '}' +
    '#rpHub .hub-head span{position:relative;z-index:1}' +
    '#rpHub .hub-fold{margin-left:auto;font-family:var(--mono,monospace);font-size:10px;color:var(--grey,#8a93ab);transition:transform .2s ease}' +
    '#rpHub.closed .hub-head{border-bottom-color:transparent}' +
    '#rpHub.closed .hub-fold{transform:rotate(-90deg)}' +
    '#rpHub.closed .hub-body{display:none}' +
    '#rpHub .hub-time{margin:0;padding:6px 10px;font-size:11px;color:var(--lime,#d4bc00);border-bottom:1px dotted var(--line,rgba(255,230,0,.2));letter-spacing:.3px}' +
    '#rpHub .hub-content{max-height:240px;overflow-y:auto;padding:8px 10px;scrollbar-color:var(--dim,#a08c00) transparent;scrollbar-width:thin}' +
    '#rpHub .hub-stats{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:10px}' +
    '#rpHub .hub-stats p{margin:0;padding:4px 6px;border:1px solid var(--line,rgba(255,230,0,.2));line-height:1.25}' +
    '#rpHub .hub-stats b{display:block;color:var(--hb);font-family:var(--display,monospace);font-weight:400;font-size:20px;line-height:1}' +
    '#rpHub .hub-stats a{font-size:10px;letter-spacing:.5px;text-transform:uppercase}' +
    '#rpHub h4{margin:0 0 4px;color:var(--grey,#8a93ab);font-family:inherit;font-weight:500;font-size:10px;letter-spacing:1px;text-transform:uppercase}' +
    '#rpHub ul{margin:0 0 10px;padding:0;list-style:none}' +
    '#rpHub ul:last-child{margin-bottom:0}' +
    '#rpHub li{margin:3px 0;padding-left:12px;position:relative;line-height:1.4}' +
    '#rpHub li:before{content:"\\25B8";position:absolute;left:0;color:var(--hb)}' +
    '#rpHub a{color:var(--hb);text-decoration:none}' +
    '#rpHub a:hover{text-decoration:underline}' +
    '#rpHub .hub-stats a{color:var(--grey,#8a93ab)}' +
    '#rpHub .hub-stats a:hover{color:var(--hb)}' +
    '@keyframes hubIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}' +
    '@keyframes hubShimmer{from{background-position:200% 0}to{background-position:-200% 0}}' +
    '@media print{#rpHub{display:none}}';
  document.head.appendChild(css);

  var hub = document.createElement('aside');
  hub.id = 'rpHub';
  hub.setAttribute('aria-label', 'Community Hub');
  hub.innerHTML =
    '<button type="button" class="hub-head" aria-expanded="true" aria-controls="rpHubBody">' +
      '<div class="hub-shine"></div><span>&#9776; COMMUNITY HUB</span><span class="hub-fold" aria-hidden="true">&#9662;</span></button>' +
    '<div class="hub-body" id="rpHubBody">' +
      '<p class="hub-time" aria-live="off">Loading...</p>' +
      '<div class="hub-content">' +
        '<div class="hub-stats">' +
          '<p><b data-k="pages">…</b><a href="/wiki/">Wiki pages</a></p>' +
          '<p><b data-k="updates">…</b><a href="/patch-notes/">Updates</a></p>' +
          '<p><b data-k="servers">…</b><a href="/bot/">Servers</a></p>' +
          '<p><b data-k="players">…</b><a href="/profile/">Players</a></p>' +
        '</div>' +
        '<h4>Got an idea?</h4>' +
        '<ul><li><a href="/discord/">Join The Render Room</a></li><li>Post it in the suggestions forum!</li></ul>' +
        '<h4>Helpful links</h4>' +
        '<ul><li><a href="/wiki/first-day/">Your first day</a></li><li><a href="/patch-notes/">Patch Notes</a></li>' +
          '<li><a href="/wiki/" data-random>Random Page</a></li></ul>' +
      '</div>' +
    '</div>';
  document.body.appendChild(hub);

  var head = hub.querySelector('.hub-head');
  var saved = store.get();

  // ---- where it sits ----
  function place(x, y) {
    var w = hub.offsetWidth, h = hub.offsetHeight;
    x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    y = Math.max(8, Math.min(y, window.innerHeight - Math.min(h, 60) - 8));
    hub.style.left = x + 'px';
    hub.style.top = y + 'px';
    return { x: x, y: y };
  }
  function home() { place(window.innerWidth - hub.offsetWidth - 16, window.innerHeight - hub.offsetHeight - 16); }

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
    if (moved) {
      var r = hub.getBoundingClientRect();
      saved.x = r.left; saved.y = r.top; store.set(saved);
      if (!still && hub.animate) hub.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], { duration: 200, easing: 'ease-out' });
      head._dropped = Date.now();
    }
  }
  head.addEventListener('pointerup', drop);
  head.addEventListener('pointercancel', drop);
  head.addEventListener('click', function () {
    if (Date.now() - (head._dropped || 0) < 300) return;
    fold(!hub.classList.contains('closed'), true);
    if (saved.x != null) place(saved.x, saved.y); else home();
  });
  head.addEventListener('mouseenter', function () { hub.classList.add('hot'); });
  head.addEventListener('mouseleave', function () { hub.classList.remove('hot'); });
  window.addEventListener('resize', function () {
    var r = hub.getBoundingClientRect();
    if (saved.x != null) place(r.left, r.top); else home();
  });

  // ---- the clock ----
  var clock = hub.querySelector('.hub-time');
  function tick() { clock.textContent = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'long' }); }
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
})();
