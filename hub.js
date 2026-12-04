// The Community Hub: the floating panel from the old Varandia fandom wiki, brought to the site.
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

  var font = document.createElement('link');
  font.rel = 'stylesheet';
  font.href = 'https://fonts.googleapis.com/css2?family=Courier+Prime:wght@400;700&display=swap';
  document.head.appendChild(font);

  var css = document.createElement('style');
  css.textContent =
    '#rpHub{position:fixed;z-index:998;width:320px;max-width:calc(100vw - 16px);color:#fff;border:3px solid #D9B55D;border-radius:18px;overflow:hidden;' +
      'background:linear-gradient(145deg,rgba(10,26,47,.95) 0%,rgba(15,35,60,.92) 50%,rgba(10,26,47,.95) 100%);' +
      '-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);font-family:"Courier Prime",var(--mono,monospace);' +
      'box-shadow:0 0 12px #D9B55D;transition:box-shadow .25s ease,border-color .25s ease;' +
      (still ? '' : 'animation:hubFadeIn .6s ease-out,hubBorderGlow 4s ease-in-out .6s infinite;') + '}' +
    '#rpHub.hot{box-shadow:0 0 18px 4px #FFF2B0;border-color:#FFF2B0;animation:none}' +
    '#rpHub.drag{transition:none;opacity:.97}' +
    '#rpHub .hub-head{all:unset;box-sizing:border-box;display:block;width:100%;position:relative;overflow:hidden;padding:14px;text-align:center;cursor:grab;' +
      'background:linear-gradient(135deg,rgba(217,181,93,.25) 0%,rgba(217,181,93,.08) 100%);border-bottom:2px solid #D9B55D;' +
      'color:#FFF2B0;font-family:inherit;font-weight:700;font-size:16px;letter-spacing:.5px;user-select:none;-webkit-user-select:none;touch-action:none}' +
    '#rpHub.drag .hub-head{cursor:grabbing}' +
    '#rpHub .hub-head:focus-visible{outline:2px solid #FFF2B0;outline-offset:-4px}' +
    '#rpHub .hub-shine{position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,transparent 0%,rgba(255,242,176,.15) 50%,transparent 100%);background-size:200% 100%;' +
      (still ? '' : 'animation:hubShimmer 3s linear infinite') + '}' +
    '#rpHub .hub-head span{position:relative;z-index:1}' +
    '#rpHub .hub-fold{position:absolute;right:14px;top:50%;transform:translateY(-50%);font-size:12px;opacity:.7;transition:transform .25s ease}' +
    '#rpHub.closed .hub-head{border-bottom-color:transparent}' +
    '#rpHub.closed .hub-fold{transform:translateY(-50%) rotate(-90deg)}' +
    '#rpHub.closed .hub-body{display:none}' +
    '#rpHub .hub-time{text-align:center;font-weight:700;color:#FFF2B0;margin:12px 0;font-size:14px;letter-spacing:.5px;text-shadow:0 2px 4px rgba(0,0,0,.5);' +
      (still ? '' : 'animation:hubStatPulse 3s ease-in-out infinite') + '}' +
    '#rpHub .hub-content{max-height:280px;overflow-y:auto;padding:12px 16px;scrollbar-color:#D9B55D rgba(0,51,68,.4);scrollbar-width:thin}' +
    '#rpHub .hub-stats{background:linear-gradient(135deg,rgba(217,181,93,.12),rgba(217,181,93,.05));border-left:3px solid #D9B55D;padding:10px 12px;margin-bottom:14px;border-radius:8px;box-shadow:inset 0 1px 3px rgba(0,0,0,.3)}' +
    '#rpHub .hub-stats p{margin:6px 0;color:#FFF2B0;font-size:14px;line-height:1.6}' +
    '#rpHub .hub-stats b{color:#FFF2B0}' +
    '#rpHub .hub-stats i{font-style:normal;color:#D9B55D;display:inline-block;width:1.6em}' +
    '#rpHub h4{color:#D9B55D;font-family:inherit;font-weight:700;font-size:15px;margin:0 0 8px;padding-bottom:6px;border-bottom:2px solid rgba(217,181,93,.3);letter-spacing:0;text-transform:none}' +
    '#rpHub ul{margin:8px 0 14px;padding-left:20px;list-style:none}' +
    '#rpHub li{margin:6px 0;color:#E8E8E8;font-size:14px;padding-left:18px;position:relative}' +
    '#rpHub li:before{content:"\\25B8";position:absolute;left:0;color:#D9B55D}' +
    '#rpHub a{color:#FFF2B0;text-decoration:none;border-bottom:1px dotted rgba(255,242,176,.4)}' +
    '#rpHub a:hover{color:#fff;border-bottom-color:#fff}' +
    '@keyframes hubFadeIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}' +
    '@keyframes hubBorderGlow{0%,100%{box-shadow:0 0 12px #D9B55D}50%{box-shadow:0 0 20px 2px rgba(217,181,93,.85)}}' +
    '@keyframes hubShimmer{from{background-position:200% 0}to{background-position:-200% 0}}' +
    '@keyframes hubStatPulse{0%,100%{opacity:1}50%{opacity:.75}}' +
    '@media print{#rpHub{display:none}}';
  document.head.appendChild(css);

  var hub = document.createElement('aside');
  hub.id = 'rpHub';
  hub.setAttribute('aria-label', 'Community Hub');
  hub.innerHTML =
    '<button type="button" class="hub-head" aria-expanded="true" aria-controls="rpHubBody">' +
      '<div class="hub-shine"></div><span>&#9776; Community Hub</span><span class="hub-fold" aria-hidden="true">&#9662;</span></button>' +
    '<div class="hub-body" id="rpHubBody">' +
      '<p class="hub-time" aria-live="off">Loading...</p>' +
      '<div class="hub-content">' +
        '<div class="hub-stats">' +
          '<p><i>&#128196;</i><b data-k="pages">…</b> <a href="/wiki/">wiki pages</a></p>' +
          '<p><i>&#128240;</i><b data-k="updates">…</b> <a href="/patch-notes/">updates</a></p>' +
          '<p><i>&#127760;</i><b data-k="servers">…</b> <a href="/bot/">servers</a></p>' +
          '<p><i>&#128101;</i><b data-k="players">…</b> <a href="/profile/">players</a></p>' +
        '</div>' +
        '<h4>&#128296; Got an idea?</h4>' +
        '<ul><li><a href="/discord/">Join The Render Room</a></li><li>Post it in the suggestions forum!</li></ul>' +
        '<h4>&#128279; Helpful Links:</h4>' +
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
  function home() { place(window.innerWidth - hub.offsetWidth - 24, window.innerHeight - hub.offsetHeight - 24); }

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
