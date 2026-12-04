// The Community Hub: the panel from the old Varandia fandom wiki, now a menu in the site's top bar.
// Loaded on every public page by rv.js. It joins the main nav (.nav ul) or the wiki's top bar (.topbar nav);
// pages without either (full-screen games, Varandia, the backstage) don't get it.
// Takes each page's colors from style.css (--bright, --panel, --line...).
// Other scripts can add to it: window.RPHub.add(html) puts a row in the "For you" box (the wiki uses this).
(function () {
  'use strict';
  if (window.RPHub || !document.body) return;
  var path = location.pathname;
  if (/^\/(backstage|activity|face|console)\//.test(path)) return;
  var mainNav = document.querySelector('.nav ul');
  var wikiNav = !mainNav && document.querySelector('.topbar nav');
  if (!mainNav && !wikiNav) return;

  var DATA = 'https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io/data/player-companies.json';

  var css = document.createElement('style');
  css.textContent =
    '.rp-hubli{position:relative;list-style:none}' +
    '.rp-hubbtn{all:unset;cursor:pointer;color:var(--grey,#8a93ab);padding:2px 4px;white-space:nowrap;font:inherit}' +
    '.rp-hubbtn:hover,.rp-hubbtn[aria-expanded="true"]{color:var(--bright,#ffe600)}' +
    '.rp-hubbtn:focus-visible{outline:1px solid var(--bright,#ffe600);outline-offset:2px}' +
    '.rp-hubbtn:after{content:" \\25BE";font-size:10px}' +
    '.rp-hubbtn i{font-style:normal;display:inline-block;min-width:16px;margin-left:4px;padding:0 4px;font-size:10px;line-height:15px;text-align:center;color:var(--on-accent,#050810);background:var(--bright,#ffe600)}' +
    '#rpHub{position:absolute;top:calc(100% + 8px);right:-8px;z-index:70;width:290px;max-width:calc(100vw - 24px);text-align:left;' +
      'background:var(--panel,#090e1a);border:1px solid var(--line-strong,rgba(255,230,0,.45));color:var(--grey,#8a93ab);' +
      'font-family:var(--mono,monospace);font-size:12px;letter-spacing:0;box-shadow:0 12px 34px rgba(0,0,0,.55)}' +
    '#rpHub[hidden]{display:none}' +
    '#rpHub:before,#rpHub:after{content:"";position:absolute;width:10px;height:10px;border:0 solid var(--bright,#ffe600);pointer-events:none}' +
    '#rpHub:before{top:-1px;left:-1px;border-width:2px 0 0 2px}' +
    '#rpHub:after{bottom:-1px;right:-1px;border-width:0 2px 2px 0}' +
    '#rpHub .hub-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:8px 12px 6px;border-bottom:1px solid var(--line,rgba(255,230,0,.2));background:var(--panel-2,#0d1322)}' +
    '#rpHub .hub-head b{color:var(--bright,#ffe600);font-family:var(--display,monospace);font-weight:400;font-size:20px;letter-spacing:1px;white-space:nowrap}' +
    '#rpHub .hub-time{font-size:10px;color:var(--lime,#d4bc00);white-space:nowrap}' +
    '#rpHub .hub-content{padding:10px 12px;max-height:min(70vh,460px);overflow-y:auto;scrollbar-width:thin}' +
    '#rpHub .hub-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-bottom:12px}' +
    '#rpHub .hub-stats a{display:block;padding:5px 4px;border:1px solid var(--line,rgba(255,230,0,.2));text-align:center;color:var(--grey,#8a93ab);font-size:9px;letter-spacing:.5px;text-transform:uppercase;text-decoration:none}' +
    '#rpHub .hub-stats a:hover{border-color:var(--bright,#ffe600);color:var(--bright,#ffe600)}' +
    '#rpHub .hub-stats b{display:block;color:var(--bright,#ffe600);font-family:var(--display,monospace);font-weight:400;font-size:21px;line-height:1}' +
    '#rpHub h4{margin:0 0 4px;color:var(--grey,#8a93ab);font-family:inherit;font-weight:500;font-size:10px;letter-spacing:1px;text-transform:uppercase}' +
    '#rpHub ul{margin:0 0 12px;padding:0;list-style:none;display:block}' +
    '#rpHub ul:last-child{margin-bottom:0}' +
    '#rpHub li{margin:3px 0;padding-left:12px;position:relative;line-height:1.45}' +
    '#rpHub li:before{content:"\\25B8";position:absolute;left:0;color:var(--bright,#ffe600)}' +
    '#rpHub a{color:var(--bright,#ffe600);text-decoration:none;padding:0;white-space:normal;border:0}' +
    '#rpHub li a:hover{text-decoration:underline}' +
    '#rpHub .hub-you[hidden]{display:none}' +
    '@media (max-width:640px){#rpHub{position:fixed;top:auto;left:12px;right:12px;width:auto;max-width:none;margin-top:8px}}' +
    '@media print{#rpHub,.rp-hubli{display:none}}';
  document.head.appendChild(css);

  // ---- the button in the top bar ----
  var li = document.createElement(mainNav ? 'li' : 'span');
  li.className = 'rp-hubli';
  li.innerHTML = '<button type="button" class="rp-hubbtn" aria-expanded="false" aria-controls="rpHub">Hub</button>';
  var btn = li.firstChild;

  var hub = document.createElement('div');
  hub.id = 'rpHub';
  hub.hidden = true;
  hub.setAttribute('role', 'dialog');
  hub.setAttribute('aria-label', 'Community Hub');
  hub.innerHTML =
    '<div class="hub-head"><b>COMMUNITY HUB</b><span class="hub-time"></span></div>' +
    '<div class="hub-content">' +
      '<div class="hub-stats">' +
        '<a href="/wiki/"><b data-k="pages">…</b>Wiki</a>' +
        '<a href="/patch-notes/"><b data-k="updates">…</b>Updates</a>' +
        '<a href="/bot/"><b data-k="servers">…</b>Servers</a>' +
        '<a href="/profile/"><b data-k="players">…</b>Players</a>' +
      '</div>' +
      '<div class="hub-you" hidden><h4>For you</h4><ul></ul></div>' +
      '<h4>Got an idea?</h4>' +
      '<ul><li><a href="/discord/">Join The Render Room</a></li><li>Post it in the suggestions forum!</li></ul>' +
      '<h4>Helpful links</h4>' +
      '<ul><li><a href="/wiki/first-day/">Your first day</a></li><li><a href="/patch-notes/">Patch Notes</a></li>' +
        '<li><a href="/wiki/" data-random>Random Page</a></li></ul>' +
    '</div>';
  li.appendChild(hub);

  if (mainNav) {
    var bell = mainNav.querySelector('.rv-bell, .rv-me');
    mainNav.insertBefore(li, bell ? bell.closest('li') : null);
  } else {
    wikiNav.insertBefore(li, wikiNav.querySelector('.topsearch'));
  }

  // ---- opening and closing ----
  var loaded = false, timer = null;
  function open(yes) {
    hub.hidden = !yes;
    btn.setAttribute('aria-expanded', String(yes));
    if (yes) {
      tick(); timer = setInterval(tick, 1000);
      if (!loaded) { loaded = true; loadStats(); }
    } else clearInterval(timer);
  }
  btn.addEventListener('click', function (e) { e.stopPropagation(); open(hub.hidden); });
  document.addEventListener('click', function (e) { if (!hub.hidden && !li.contains(e.target)) open(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !hub.hidden) { open(false); btn.focus(); } });

  // ---- the clock ----
  var clock = hub.querySelector('.hub-time');
  function tick() { clock.textContent = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' }); }

  // ---- the numbers (fetched the first time it opens) ----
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
    /** A small count on the Hub button (0 hides it), e.g. edits waiting for review. */
    badge: function (n) {
      var i = btn.querySelector('i');
      if (!n) { if (i) i.remove(); return; }
      if (!i) { i = document.createElement('i'); btn.appendChild(i); }
      i.textContent = n > 99 ? '99+' : String(n);
    },
    open: function () { open(true); }
  };
  document.dispatchEvent(new Event('rphub'));
})();
