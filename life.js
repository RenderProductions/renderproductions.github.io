// The site comes alive (Dec 2026). Loaded on every page by rv.js. Each part can be switched off in Settings on the
// profile page (rp_prefs), and everything that moves respects "reduce motion".
//   LF.flash(el, up)                    a value that just changed glows green (up) or red (down)
//   LF.count(el, from, to, fmt)         a number that ticks to its new value
//   LF.state(el, 'loading'|'offline', text)   Render Vision, peeking in while something loads or asleep when the bot is down
// On its own it also: shows an achievement pop-up when you unlock one, walks your pet along the bottom of the page,
// lights tiles and cases under the pointer, and shows hover previews of items, fish, pets and achievements in the
// wiki and the patch notes.
(function () {
  'use strict';
  if (window.LF) return;
  var LF = window.LF = {};
  var prefs = function () { try { return JSON.parse(localStorage.getItem('rp_prefs') || '{}') || {}; } catch (e) { return {}; } };
  var on = function (k) { return prefs()[k] !== false; };
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches || !on('motion');
  var ls = { get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var art = function (name, emoji, cls) { return '<img class="' + (cls || '') + '" src="/bot/emojis/rc_' + esc(name) + '.png" alt="" onerror="this.outerHTML=\'<span class=lf-em>' + esc(emoji || '') + '</span>\'">'; };

  var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/life.css?v=1'; document.head.appendChild(css);

  // ---------------------------------------------------------------- values that change
  LF.flash = function (el, up) {
    if (!el) return;
    el.classList.remove('lf-up', 'lf-down'); void el.offsetWidth;
    el.classList.add(up ? 'lf-up' : 'lf-down');
  };
  LF.count = function (el, from, to, fmt) {
    if (!el) return;
    if (still || !isFinite(from) || from === to) { el.textContent = fmt(to); return; }
    var t0 = performance.now(), d = 700;
    (function step(t) {
      var k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  };

  // ---------------------------------------------------------------- Render Vision, waiting or asleep
  LF.state = function (el, kind, text) {
    if (!el) return;
    el.innerHTML = '<div class="lf-rv ' + (kind === 'offline' ? 'asleep' : 'peek') + '"><div class="lf-face" aria-hidden="true"><i class="ant"></i><div class="eyes"><b></b><b></b></div><div class="mouth"></div>' +
      (kind === 'offline' ? '<span class="zz">z<span>z</span><span>z</span></span>' : '') + '</div><p>' + esc(text || (kind === 'offline' ? 'The bot\'s asleep right now. Try again in a bit.' : 'Loading…')) + '</p></div>';
  };

  // ---------------------------------------------------------------- the live feed: pop-ups and your pet
  function whenRV(fn) { if (window.RV && RV.live) fn(); else setTimeout(function () { whenRV(fn); }, 250); }
  whenRV(function () {
    RV.live(function (f) { toasts(f); pet(f); });
  });

  // achievements you just unlocked
  var RAR = { common: '#9aa4b8', rare: '#4da3ff', epic: '#c49bff', legendary: '#ffb648', mythic: '#ff4f8a' };
  function toasts(f) {
    var me = RV.me && RV.me();
    if (!me || !on('toasts') || !f.unlocks) return;
    var seen = ls.get('lf_toasted') || 0, newest = seen;
    var shown = ls.get('lf_shown') || {};
    f.unlocks.filter(function (u) { return u.u === me.id && u.at > seen && !(shown[u.id] && u.at - shown[u.id] < 10 * 60000); }).reverse().forEach(function (u, i) {
      newest = Math.max(newest, u.at);
      if (!seen) return;   // the first visit only sets the mark: no pile of old pop-ups
      setTimeout(function () { toast(u); }, i * 900);
    });
    if (newest !== seen || !seen) ls.set('lf_toasted', newest || Date.now());
  }
  // A game on the site shows its own unlock straight away (LF.achievement({ id, name, rarity })); the live feed then
  // skips that one when the bot's copy of it comes through.
  LF.achievement = function (u) {
    var shown = ls.get('lf_shown') || {}, now = Date.now();
    for (var k in shown) if (now - shown[k] > 10 * 60000) delete shown[k];
    shown[u.id] = now; ls.set('lf_shown', shown);
    if (on('toasts')) toast(u);
  };
  function toast(u) {
    var box = document.getElementById('lf-toasts');
    if (!box) { box = document.createElement('div'); box.id = 'lf-toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    var c = RAR[u.rarity] || '#ffe600';
    var t = document.createElement('div');
    t.className = 'lf-toast'; t.style.setProperty('--c', c);
    t.innerHTML = art('rarity_' + u.rarity, '🏆') + '<div><small>' + (u.secret ? 'Secret achievement' : 'Achievement unlocked') + ' · ' + esc(u.rarity) + '</small><b>' + esc(u.name) + '</b></div>';
    t.onclick = function () { t.remove(); };
    box.appendChild(t);
    setTimeout(function () { t.classList.add('out'); setTimeout(function () { t.remove(); }, 500); }, 6500);
  }

  // your pet, walking along the bottom of the page
  var PETNAMES = { petrock: 'Pet Rock', hamster: 'Hamster', dog: 'Dog', cat: 'Cat', parrot: 'Parrot', raccoon: 'Raccoon', polarbear: 'Polar Bear', catgirl: 'Catgirl' };
  var PETEMOJI = { petrock: '🪨', hamster: '🐹', dog: '🐕', cat: '🐈', parrot: '🦜', raccoon: '🦝', polarbear: '🐻‍❄️', catgirl: '😺' };
  var walker = null;
  function pet(f) {
    var me = RV.me && RV.me();
    var noRoom = /^\/(games\/(rft|chess|hatty-hunt)|varandia|backstage|activity)/.test(location.pathname);
    var mine = me && f.pets && f.pets[me.id];
    if (!mine || !mine.length || !on('pet') || noRoom) { if (walker) { walker.el.remove(); walker = null; } return; }
    var g = RV.guild && RV.guild();
    var p = mine.filter(function (x) { return x.g === g; })[0] || mine[0];
    if (!walker) walker = makeWalker();
    walker.p = p;
    walker.img.src = '/bot/emojis/rc_' + p.kind + '.png';
    walker.el.classList.toggle('sleepy', Math.min(p.full, p.mood) < 25 && p.kind !== 'petrock');
    walker.el.setAttribute('aria-label', p.name + ', your ' + (PETNAMES[p.kind] || 'pet'));
  }
  function makeWalker() {
    var el = document.createElement('button');
    el.type = 'button'; el.id = 'lf-pet';
    el.innerHTML = '<img alt=""><span class="zz" aria-hidden="true">z<span>z</span></span>';
    document.body.appendChild(el);
    var w = { el: el, img: el.querySelector('img'), x: 24 + Math.random() * 200, dir: 1, wait: 0, p: null, hop: 0 };
    var bubble = null;
    el.onclick = function () {
      if (bubble) { bubble.remove(); bubble = null; return; }
      var p = w.p; if (!p) return;
      w.hop = 1; el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop');
      var bar = function (n) { var k = Math.round(Math.max(0, Math.min(100, n)) / 10); return '▰'.repeat(k) + '▱'.repeat(10 - k); };
      bubble = document.createElement('div'); bubble.className = 'lf-pet-card';
      bubble.innerHTML = '<b>' + esc(p.name) + '</b><small>' + esc(PETNAMES[p.kind] || 'Pet') + ' · level ' + p.level + '</small>' +
        (p.kind === 'petrock' ? '<p>Doesn\'t need anything. Ever.</p>' : '<p><span>🍖 Fed</span><code>' + bar(p.full) + '</code></p><p><span>💕 Happy</span><code>' + bar(p.mood) + '</code></p>') +
        '<a href="/activity/#pets">Feed and play in the Play Hub →</a><button type="button" class="lf-hide">Hide my pet</button>';
      bubble.style.left = Math.max(8, Math.min(innerWidth - 248, w.x - 90)) + 'px';
      document.body.appendChild(bubble);
      bubble.querySelector('.lf-hide').onclick = function () { var q = prefs(); q.pet = false; try { localStorage.setItem('rp_prefs', JSON.stringify(q)); } catch (e) {} bubble.remove(); el.remove(); walker = null; };
    };
    var last = performance.now();
    (function step(t) {
      if (!document.body.contains(el)) return;
      var dt = Math.min(0.1, (t - last) / 1000); last = t;
      var sleepy = el.classList.contains('sleepy'), rock = w.p && w.p.kind === 'petrock';
      if (still || rock) { el.style.transform = 'translateX(' + w.x + 'px)'; requestAnimationFrame(step); return; }
      if (w.wait > 0) { w.wait -= dt; el.classList.add('sit'); }
      else {
        el.classList.remove('sit');
        w.x += w.dir * (sleepy ? 14 : 46) * dt;
        if (w.x < 8) { w.x = 8; w.dir = 1; }
        if (w.x > innerWidth - 64) { w.x = innerWidth - 64; w.dir = -1; }
        if (Math.random() < dt * (sleepy ? 0.5 : 0.25)) { w.wait = sleepy ? 6 + Math.random() * 8 : 1.5 + Math.random() * 4; if (Math.random() < 0.4) w.dir *= -1; }
      }
      el.style.transform = 'translateX(' + w.x.toFixed(1) + 'px)';
      w.img.style.transform = 'scaleX(' + (w.dir < 0 ? -1 : 1) + ')';
      requestAnimationFrame(step);
    })(last);
    return w;
  }

  // ---------------------------------------------------------------- light and tilt under the pointer
  var LIT = '.tile, .case, .card, .dcard, .plaque, .how > div, .play3 a, .project, .hall';
  if (on('light') && !matchMedia('(hover: none)').matches) {
    document.addEventListener('pointermove', function (e) {
      var el = e.target.closest && e.target.closest(LIT);
      if (!el) return;
      var r = el.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--lx', (x * 100).toFixed(1) + '%');
      el.style.setProperty('--ly', (y * 100).toFixed(1) + '%');
      el.style.setProperty('--tx', (x - 0.5).toFixed(3));
      el.style.setProperty('--ty', (y - 0.5).toFixed(3));
      if (!el.classList.contains('lf-lit')) {
        el.classList.add('lf-lit');
        if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
        if (!el.querySelector(':scope > .lf-glow')) { var g = document.createElement('i'); g.className = 'lf-glow'; g.setAttribute('aria-hidden', 'true'); el.appendChild(g); }
        el.addEventListener('pointerleave', function () { el.classList.remove('lf-lit'); el.style.setProperty('--tx', 0); el.style.setProperty('--ty', 0); }, { once: true });
      }
    }, { passive: true });
  }

  // ---------------------------------------------------------------- hover previews in the wiki and the patch notes
  if (on('previews') && /^\/(wiki|patch-notes)\//.test(location.pathname)) {
    fetch('/wiki/data.json').then(function (r) { return r.json(); }).then(previews).catch(function () {});
  }
  function previews(D) {
    var poly = function (n) { return n == null ? '' : '⬡' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }); };
    var pix = function (e) { return e && D.pix ? D.pix[String(e).replace(/️/g, '')] : null; };
    var idx = {};
    var add = function (name, card) { if (name && name.length > 3 && !idx[name]) idx[name] = card; };
    (D.items || []).forEach(function (i) { add(i.name, { a: i.id, e: i.emoji, t: 'Item · ' + (i.shelf || ''), f: [['Price', i.price == null ? 'varies' : poly(i.price)]], d: i.desc }); });
    (D.collectibles || []).forEach(function (i) { add(i.name, { a: i.id, e: i.emoji, t: 'Collectible', f: [['Price', poly(i.price)]], d: i.desc }); });
    var where = {}; ((D.fishing && D.fishing.places) || []).forEach(function (p) { where[p.id] = p.name; });
    ((D.fishing && D.fishing.catch) || []).forEach(function (c) { add(c.name, { a: 'fish_' + c.id, a2: c.id, e: c.emoji, t: 'Fish · ' + c.size, f: [['Where', c.place === 'any' ? 'anywhere' : where[c.place] || c.place], ['Worth', poly(c.value)]] }); });
    ((D.pets && D.pets.kinds) || []).forEach(function (k) { add(k.name, { a: k.id, e: k.emoji, t: 'Pet', f: [['Adopt', poly(k.cost)], ['Food', k.food ? poly(k.food) : 'never eats']], d: k.blurb }); });
    (D.achievements || []).forEach(function (a) { if (!a.secret) add(a.name, { a: 'rarity_' + a.rarity, e: '🏆', t: 'Achievement · ' + a.rarity, f: [['Pays', D.rarity && D.rarity[a.rarity] ? poly(D.rarity[a.rarity].pay) : '']], d: a.desc }); });
    var names = Object.keys(idx).sort(function (a, b) { return b.length - a.length; });
    if (!names.length) return;
    var re = new RegExp('(^|[^A-Za-z0-9])(' + names.map(function (n) { return n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')(?![A-Za-z0-9])', 'g');
    var roots = document.querySelectorAll('article');
    var SKIP = /^(A|CODE|H1|H2|H3|H4|BUTTON|SCRIPT|STYLE|SELECT|OPTION|INPUT|TEXTAREA|TH)$/;
    [].forEach.call(roots, function (root) {
      var walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: function (n) {
        for (var p = n.parentNode; p && p !== root; p = p.parentNode) if (SKIP.test(p.nodeName) || (p.classList && (p.classList.contains('lf-ref') || p.hasAttribute('data-table') || p.classList.contains('counts') || p.classList.contains('label')))) return NodeFilter.FILTER_REJECT;
        return re.test(n.nodeValue) ? (re.lastIndex = 0, NodeFilter.FILTER_ACCEPT) : NodeFilter.FILTER_SKIP;
      } });
      var hits = []; while (walk.nextNode()) hits.push(walk.currentNode);
      hits.forEach(function (n) {
        var html = esc(n.nodeValue).replace(re, function (m, pre, name) { return pre + '<span class="lf-ref" tabindex="0" data-k="' + esc(name) + '">' + name + '</span>'; });
        var span = document.createElement('span'); span.innerHTML = html;
        n.parentNode.replaceChild(span, n);
      });
    });
    var card = document.createElement('div'); card.id = 'lf-card'; card.hidden = true; document.body.appendChild(card);
    var show = function (el) {
      var c = idx[el.getAttribute('data-k')]; if (!c) return;
      var img = c.a ? '<img src="/bot/emojis/rc_' + esc(c.a) + '.png" alt="" onerror="' + (c.a2 ? 'if(!this.dataset.t){this.dataset.t=1;this.src=\'/bot/emojis/rc_' + esc(c.a2) + '.png\'}else ' : '') + (pix(c.e) ? 'this.src=\'/bot/emojis/rc_' + esc(pix(c.e)) + '.png\';this.onerror=null' : 'this.remove()') + '">' : '';
      card.innerHTML = '<div class="h">' + img + '<div><b>' + esc(el.getAttribute('data-k')) + '</b><small>' + esc(c.t) + '</small></div></div>' +
        (c.f || []).filter(function (x) { return x[1]; }).map(function (x) { return '<p><span>' + esc(x[0]) + '</span><span>' + esc(x[1]) + '</span></p>'; }).join('') + (c.d ? '<p class="d">' + esc(c.d) + '</p>' : '');
      card.hidden = false;
      var r = el.getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight;
      card.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
      card.style.top = (r.top - h - 10 > 8 ? r.top - h - 10 : r.bottom + 10) + 'px';
    };
    var hide = function () { card.hidden = true; };
    document.addEventListener('mouseover', function (e) { var el = e.target.closest && e.target.closest('.lf-ref'); if (el) show(el); });
    document.addEventListener('mouseout', function (e) { if (e.target.closest && e.target.closest('.lf-ref')) hide(); });
    document.addEventListener('focusin', function (e) { if (e.target.classList && e.target.classList.contains('lf-ref')) show(e.target); });
    document.addEventListener('focusout', hide);
    addEventListener('scroll', hide, { passive: true });
  }
})();
