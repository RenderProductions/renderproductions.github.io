// Story of Varandia: shared code for every /varandia/ page.
//   - dresses each <section class="page"> as old paper (creases, grain, stains, a ragged edge) and adds the spine
//   - Tome.data()        the rules (varandia/data.json), loaded once
//   - Tome.stat(c, key)  a character's full stat: d6 roll + points spent + race modifier
//   - Tome.derive(c, d)  Defense, max HP, max Stamina, Initiative, Movement, attack bonus
//   - Tome.chars         characters saved in this browser (list, get, save, remove)
//   - Tome.roll(bonus)   a d20 roll: { die, bonus, total }
(function () {
  'use strict';
  var Tome = window.Tome = window.Tome || {};

  // ---------------------------------------------------------------- paper
  var NS = 'http://www.w3.org/2000/svg';
  var FX = '<svg class="tome-fx" aria-hidden="true" focusable="false"><defs>' +
    '<filter id="tome-rough"><feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="3.4"/></filter>' +
    '<filter id="tome-edge" x="-3%" y="-3%" width="106%" height="106%"><feTurbulence type="fractalNoise" baseFrequency="0.022" numOctaves="3" seed="4"/><feDisplacementMap in="SourceGraphic" scale="14"/></filter>' +
    '<filter id="tome-crease-a" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.011 0.016" numOctaves="5" seed="23"/><feDiffuseLighting surfaceScale="3.2" lighting-color="#fff4dc"><feDistantLight azimuth="235" elevation="48"/></feDiffuseLighting></filter>' +
    '<filter id="tome-crease-b" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.014 0.01" numOctaves="5" seed="61"/><feDiffuseLighting surfaceScale="3.2" lighting-color="#fff4dc"><feDistantLight azimuth="220" elevation="48"/></feDiffuseLighting></filter>' +
    '<filter id="tome-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="2"/><feColorMatrix values="0 0 0 0 0.25  0 0 0 0 0.16  0 0 0 0 0.08  0 0 0 -1.6 0.95"/></filter>' +
    '</defs></svg>';

  function layer(cls, filter) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    s.setAttribute('preserveAspectRatio', 'none');
    var r = document.createElementNS(NS, 'rect');
    r.setAttribute('width', '100%'); r.setAttribute('height', '100%'); r.setAttribute('filter', 'url(#' + filter + ')');
    s.appendChild(r);
    return s;
  }
  function dress() {
    if (!document.getElementById('tome-rough')) document.body.insertAdjacentHTML('afterbegin', FX);
    document.querySelectorAll('.spread').forEach(function (sp) {
      if (sp.querySelector(':scope > .spine')) return;
      var spine = document.createElement('div'); spine.className = 'spine'; spine.setAttribute('aria-hidden', 'true');
      sp.appendChild(spine);
    });
    document.querySelectorAll('.page').forEach(function (p, i) {
      if (p.querySelector(':scope > .paper')) return;
      var stains = document.createElement('div'); stains.className = 'stains'; stains.setAttribute('aria-hidden', 'true');
      var paper = document.createElement('div'); paper.className = 'paper'; paper.setAttribute('aria-hidden', 'true');
      p.insertBefore(stains, p.firstChild);
      p.insertBefore(layer('grain', 'tome-grain'), p.firstChild);
      p.insertBefore(layer('crease', i % 2 ? 'tome-crease-b' : 'tome-crease-a'), p.firstChild);
      p.insertBefore(paper, p.firstChild);
    });
    // a dog-eared corner on the outside of each page: hover lifts it, a click turns the page
    document.querySelectorAll('.page.left, .page.right').forEach(function (p) {
      if (p.querySelector(':scope > .dogear')) return;
      var right = p.classList.contains('right'), b = document.createElement('button');
      b.type = 'button'; b.className = 'dogear'; b.tabIndex = -1;   // the ← → keys do this for keyboards
      b.setAttribute('aria-label', right ? 'Turn to the next page' : 'Turn back a page');
      b.title = right ? 'next page (→)' : 'previous page (←)';
      b.addEventListener('click', function () { if (Tome.turnChapter) Tome.turnChapter(right ? 'next' : 'prev'); });
      p.appendChild(b);
    });
    var bar = document.querySelector('.desk-bar');
    if (bar && !bar.querySelector('.tome-sound')) {
      var sb = document.createElement('button');
      sb.type = 'button'; sb.className = 'tome-sound';
      var paint = function () { var on = soundOn(); sb.setAttribute('aria-pressed', String(on)); sb.textContent = on ? '🔈 page sounds on' : '🔇 page sounds off'; };
      sb.addEventListener('click', function () { try { localStorage.setItem('tome-sound', soundOn() ? '0' : '1'); } catch (e) {} paint(); if (soundOn()) rustle(); });
      paint(); bar.appendChild(sb);
    }
    makeCover(bar);
    var bookEl = document.querySelector('main.book');
    if (bookEl && !document.querySelector('.tome-foot')) {   // the book is Grahnt Falzey's; the site is ours
      var ft = document.createElement('footer'); ft.className = 'tome-foot';
      ft.innerHTML = '<a href="/">Render Productions</a>';
      bookEl.after(ft);
    }
  }

  // ---------------------------------------------------------------- closing the book onto its cover (and opening it again)
  // a real book: the left board swings over the spine onto the right page, then the closed book slides to the middle
  var EASE = 'cubic-bezier(.45,.05,.25,1)';
  function still() { return !document.body.animate || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function boxAt(el, r, cls, inner) {
    var d = document.createElement('div'); d.className = cls; d.innerHTML = inner || '';
    d.style.left = r.left + 'px'; d.style.top = r.top + 'px'; d.style.width = r.width + 'px'; d.style.height = r.height + 'px';
    document.body.appendChild(d); return d;
  }
  function slide(el, from, to, ms) {   // move el (sitting at "to") so it starts at "from"
    var dx = from.left - to.left, dy = from.top - to.top, sx = from.width / to.width, sy = from.height / to.height;
    return el.animate([{ transformOrigin: '0 0', transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')' }, { transformOrigin: '0 0', transform: 'none' }], { duration: ms, easing: EASE });
  }
  function coverHTML() { var c = document.querySelector('.cover'); return c ? c.innerHTML : ''; }
  function closeAnim(go, done) {
    var L = document.querySelector('.page.left'), Rp = document.querySelector('.page.right'), cover = document.querySelector('.cover');
    if (still() || !L || !Rp) { go(); done(); return; }
    var l = L.getBoundingClientRect(), r = Rp.getBoundingClientRect();
    if (Math.abs(l.top - r.top) > 4) {   // pages stacked on a phone: just fold away
      go(); cover.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: EASE }); done(); return;
    }
    var flap = boxAt(null, l, 'tome-flap', '<div class="flap-paper"></div><div class="flap-cover cover-look">' + coverHTML() + '</div>');
    document.body.classList.add('folding'); rustle();
    var a = flap.animate([{ transform: 'perspective(2600px) rotateY(0deg)' }, { transform: 'perspective(2600px) rotateY(-180deg)' }], { duration: 760, easing: EASE, fill: 'forwards' });
    a.onfinish = function () {
      document.body.classList.remove('folding'); go();
      var c = cover.getBoundingClientRect();
      flap.remove();
      slide(cover, r, c, 420).onfinish = done;
    };
  }
  function openAnim(go, done) {
    var cover = document.querySelector('.cover');
    if (still() || !cover) { go(); done(); return; }
    var c = cover.getBoundingClientRect();
    go();   // the spread is back; work out where its pages sit
    var L = document.querySelector('.page.left'), Rp = document.querySelector('.page.right');
    var l = L.getBoundingClientRect(), r = Rp.getBoundingClientRect();
    if (Math.abs(l.top - r.top) > 4) { document.querySelector('.spread').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }); done(); return; }
    document.body.classList.add('folding');
    var ghost = boxAt(null, r, 'tome-ghost cover-look', coverHTML());
    slide(ghost, c, r, 380).onfinish = function () {
      ghost.remove(); rustle();
      var flap = boxAt(null, l, 'tome-flap', '<div class="flap-paper"></div><div class="flap-cover cover-look">' + coverHTML() + '</div>');
      var a = flap.animate([{ transform: 'perspective(2600px) rotateY(-180deg)' }, { transform: 'perspective(2600px) rotateY(0deg)' }], { duration: 760, easing: EASE, fill: 'forwards' });
      a.onfinish = function () { document.body.classList.remove('folding'); flap.remove(); L.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 220 }); done(); };
    };
  }
  function isContents() { return location.pathname.replace(/index\.html$/, '') === '/varandia/'; }
  function makeCover(bar) {
    var book = document.querySelector('main.book');
    if (!book || !bar || bar.querySelector('.tome-close')) return;
    var cb = document.createElement('button');
    cb.type = 'button'; cb.className = 'tome-close';
    bar.appendChild(cb);
    var paint = function () { var shut = document.body.classList.contains('closed'); cb.textContent = shut ? 'open the book' : 'close the book'; cb.setAttribute('aria-pressed', String(shut)); };
    if (!isContents()) {   // anywhere else, closing takes you back to the front of the book
      cb.addEventListener('click', function () { location.href = '/varandia/#closed'; });
      paint(); return;
    }
    var cover = document.createElement('div');
    cover.className = 'cover cover-look'; cover.setAttribute('role', 'button'); cover.tabIndex = 0; cover.setAttribute('aria-label', 'Open the book');
    cover.innerHTML = '<div class="cv-frame"><span class="cv-the">The</span><span class="cv-title">Story of Varandia</span>' +
      '<svg class="cv-rune" viewBox="0 0 280 280" aria-hidden="true" fill="none"><circle cx="140" cy="140" r="128" stroke-width="2.5"/><circle cx="140" cy="140" r="112" stroke-width="1.2"/><circle cx="140" cy="140" r="62" stroke-width="2"/><path d="M140 28 L237 196 L43 196 Z" stroke-width="1.8"/><path d="M140 252 L43 84 L237 84 Z" stroke-width="1.2"/><path d="M140 12v16M140 252v16M12 140h16M252 140h16M49 49l11 11M220 220l11 11M231 49l-11 11M60 220l-11 11" stroke-width="2"/></svg>' +
      '<span class="cv-by">Grahnt Falzey</span></div>';
    book.insertBefore(cover, book.firstChild);
    var moving = false;
    var setShut = function (shut, animate) {
      var go = function () { document.body.classList.toggle('closed', shut); paint(); };
      if (animate && !moving) { moving = true; (shut ? closeAnim : openAnim)(go, function () { moving = false; }); } else if (!moving) go();
      try { history.replaceState(null, '', location.pathname + location.search + (shut ? '#closed' : '')); } catch (e) {}
      if (!shut) setTimeout(function () { var h = document.querySelector('.page.left h1'); if (h) h.setAttribute('tabindex', '-1'); }, 0);
    };
    cb.addEventListener('click', function () { setShut(!document.body.classList.contains('closed'), true); });
    cover.addEventListener('click', function () { setShut(false, true); });
    cover.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShut(false, true); } });
    // on the Contents page, ← from the title page closes the book and → opens it again
    Tome.pager = Tome.pager || {
      prev: function () { if (!document.body.classList.contains('closed')) setShut(true, true); return true; },
      next: function () { if (document.body.classList.contains('closed')) { setShut(false, true); return true; } return false; }
    };
    setShut(location.hash === '#closed', false);
    window.addEventListener('hashchange', function () { var want = location.hash === '#closed'; if (want !== document.body.classList.contains('closed')) setShut(want, true); });
  }

  // ---------------------------------------------------------------- the sound of paper (made on the spot, no files)
  function soundOn() { try { return localStorage.getItem('tome-sound') === '1'; } catch (e) { return false; } }
  var actx = null;
  function rustle(delay) {
    if (!soundOn()) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      var t0 = actx.currentTime + (delay || 0);
      [[0, 0.32, 1800, 4200, 0.22], [0.34, 0.24, 2600, 1500, 0.15]].forEach(function (s) {   // the lift, then the page settling
        var len = Math.floor(actx.sampleRate * s[1]), buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (0.55 + 0.45 * Math.random());
        var src = actx.createBufferSource(); src.buffer = buf;
        var bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
        bp.frequency.setValueAtTime(s[2], t0 + s[0]); bp.frequency.linearRampToValueAtTime(s[3], t0 + s[0] + s[1]);
        var g = actx.createGain(); g.gain.setValueAtTime(0.0001, t0 + s[0]);
        g.gain.exponentialRampToValueAtTime(s[4], t0 + s[0] + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t0 + s[0] + s[1]);
        src.connect(bp); bp.connect(g); g.connect(actx.destination); src.start(t0 + s[0]); src.stop(t0 + s[0] + s[1] + 0.02);
      });
    } catch (e) {}
  }
  Tome.rustle = rustle;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', dress); else dress();
  Tome.dress = dress;

  // ---------------------------------------------------------------- page turns
  // Going from chapter to chapter (and between spreads on one page) turns the page: the right-hand
  // page lifts and folds over the spine, and the new left-hand page lands. Two-page layouts only;
  // nothing moves for people who ask for less motion, or in browsers without view transitions.
  var ORDER = ['', 'races', 'classes', 'stats', 'magic', 'elements', 'spells', 'items', 'characters', 'builder', 'campaigns', 'campaign', 'bestiary', 'sheet'];
  function chapterOf(url) { var m = String(url || '').match(/\/varandia\/([^\/?#]*)/); return m ? ORDER.indexOf(m[1]) : -1; }
  function turnable() { return window.matchMedia && matchMedia('(min-width: 1021px)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function nameSpread(on) {
    document.querySelectorAll('.page').forEach(function (p) { p.style.viewTransitionName = ''; });
    if (!on) return;
    var sp = Array.prototype.filter.call(document.querySelectorAll('.spread'), function (x) { return x.getClientRects().length; })[0];
    if (!sp) return;
    var l = sp.querySelector('.page.left'), r = sp.querySelector('.page.right');
    if (l) l.style.viewTransitionName = 'tome-left';
    if (r) r.style.viewTransitionName = 'tome-right';
  }
  function setTurn(dir) { if (dir) document.documentElement.dataset.turn = dir; else delete document.documentElement.dataset.turn; }
  /** Turn the page while update() changes what's showing. back = turn towards the front of the book. */
  Tome.flip = function (update, back) {
    if (!document.startViewTransition || !turnable()) { update(); return; }
    nameSpread(true); setTurn(back ? 'back' : 'fwd');
    document.documentElement.dataset.pace = 'quick';   // turning within a page is quicker than between chapters
    rustle();
    var vt = document.startViewTransition(function () { nameSpread(false); update(); nameSpread(true); });
    vt.ready.catch(function () {});
    vt.finished.then(function () { nameSpread(false); setTurn(null); delete document.documentElement.dataset.pace; }, function () { nameSpread(false); setTurn(null); delete document.documentElement.dataset.pace; });
  };
  // between pages: the old page names its spread, the new page decides which way the leaf turns
  // ← → (and a swipe on phones) turn the pages. A page can handle the turn itself first:
  // Tome.pager = { prev: fn, next: fn }, each returning true if it turned (the sheet's tabs, the builder's steps).
  var CHAPTERS = ['/varandia/', '/varandia/races/', '/varandia/classes/', '/varandia/stats/', '/varandia/magic/', '/varandia/spells/', '/varandia/items/', '/varandia/characters/', '/varandia/builder/', '/varandia/campaigns/', '/varandia/bestiary/'];
  function turnChapter(dir) {
    if (Tome.pager && Tome.pager[dir] && Tome.pager[dir]()) return;
    var here = location.pathname.replace(/index\.html$/, '');
    if (here === '/varandia/sheet/') { if (dir === 'prev') location.href = '/varandia/characters/'; return; }   // a sheet belongs to Your characters
    var i = CHAPTERS.indexOf(here); if (i < 0) return;
    var j = i + (dir === 'next' ? 1 : -1);
    if (j >= 0 && j < CHAPTERS.length) location.href = CHAPTERS[j];
  }
  function busy(t) {   // typing, picking, or arrow keys that already mean something there
    return !t || !t.closest ? false : !!t.closest('input, textarea, select, [contenteditable], [role=radiogroup], [role=tablist], [role=listbox], [role=slider], dialog, details[open] summary');
  }
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (busy(e.target)) return;
    e.preventDefault();
    turnChapter(e.key === 'ArrowRight' ? 'next' : 'prev');
  });
  var sw = null;
  document.addEventListener('touchstart', function (e) {
    sw = e.touches.length === 1 && !busy(e.target) && !(e.target.closest && e.target.closest('.party, .order, .chips, .tabs, table, pre')) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
  }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (!sw || !e.changedTouches.length) return;
    var dx = e.changedTouches[0].clientX - sw.x, dy = e.changedTouches[0].clientY - sw.y, fast = Date.now() - sw.t < 600;
    sw = null;
    if (fast && Math.abs(dx) > 90 && Math.abs(dy) < Math.abs(dx) * 0.4) turnChapter(dx < 0 ? 'next' : 'prev');
  }, { passive: true });
  Tome.turnChapter = turnChapter;

  window.addEventListener('pageswap', function (e) {
    if (!e.viewTransition) return;
    if (!turnable()) { e.viewTransition.skipTransition(); return; }
    var to = e.activation && e.activation.entry ? e.activation.entry.url : '';
    var back = e.activation && e.activation.navigationType === 'traverse' ? chapterOf(to) < chapterOf(location.href) : chapterOf(to) < chapterOf(location.href);
    try { sessionStorage.setItem('tome-turn', back ? 'back' : 'fwd'); } catch (er) {}
    nameSpread(true);
  });
  window.addEventListener('pagereveal', function (e) {
    if (!e.viewTransition) return;
    if (!turnable()) { e.viewTransition.skipTransition(); return; }
    var dir = 'fwd'; try { dir = sessionStorage.getItem('tome-turn') || 'fwd'; } catch (er) {}
    if (document.readyState === 'loading') dress();
    setTurn(dir); nameSpread(true); rustle();
    e.viewTransition.finished.then(function () { nameSpread(false); setTurn(null); }, function () { nameSpread(false); setTurn(null); });
  });

  // ---------------------------------------------------------------- helpers
  Tome.esc = function (t) {
    return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  Tome.sign = function (n) { return n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '+0'; };
  Tome.modText = function (n) { return n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '—'; };
  /** Half a stat, rounded down (so −3 gives −2). This is what goes on a d20 roll. */
  Tome.half = function (v) { return Math.floor(v / 2); };
  Tome.$ = function (sel, root) { return (root || document).querySelector(sel); };
  Tome.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var dataP = null;
  Tome.data = function () {
    if (!dataP) dataP = fetch('/varandia/data.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('data.json: ' + r.status);
      return r.json();
    });
    return dataP;
  };
  var spellsP = null;
  /** All spells as one list: Varandia's Evil spells first (element "evil", own: true), then the SRD ones. */
  Tome.spells = function () {
    if (!spellsP) spellsP = fetch('/varandia/spells.json').then(function (r) {
      if (!r.ok) throw new Error('spells.json: ' + r.status);
      return r.json();
    }).then(function (s) {
      s.all = s.evil.map(function (e) { var x = Object.assign({}, e); x.element = 'evil'; x.own = true; return x; })
        .concat((s.varandia || []).map(function (e) { var x = Object.assign({}, e); x.varandia = true; x.element = x.element || 'tbd'; return x; }), s.srd);
      s.byKey = {}; s.all.forEach(function (x) { s.byKey[x.key] = x; });
      return s;
    });
    return spellsP;
  };
  /** What a spell costs in Varandia: { stamina, blood, need, fail, chaotic, favored }. Evil spells carry their own numbers.
      With a character c, the Need is theirs: Chaotic spells get easier with level, and spells on their class's list are easier. */
  Tome.spellCost = function (sp, d, c, castAt) {
    var out;
    if (sp.own) out = { stamina: sp.stamina, blood: sp.blood, need: sp.need, fail: sp.fail };
    else {
      var r = d.spells, lv = sp.level, ch = sp.element === 'chaotic';
      var need = r.needBase + lv;
      if (ch) need = r.chaotic.needBase + lv - (c ? Math.floor(Math.max(0, (c.level || 1) - 1) / (r.chaotic.easierEvery || 1)) * r.chaotic.easierPerLevel : 0);
      // cast at a higher level: more Stamina for each level above the spell's own, no harder to cast
      var at = lv > 0 ? Math.max(lv, Math.min(castAt || lv, Tome.maxCastLevel(c, sp))) : 0;
      out = {
        stamina: (sp.stamina != null ? sp.stamina : lv === 0 ? r.cantripStamina : r.staminaPerLevel * lv) + (at - lv) * (r.upcastStamina || 2), blood: 0,
        need: Math.max(r.needBase + lv, need), chaotic: ch,
        fail: sp.fail || (lv === 0 ? r.failCantrip : lv + r.failDie),
        at: at, dice: Tome.spellDice(sp, at, c)
      };
    }
    if (c && c.cls && sp.classes && sp.classes.indexOf(c.cls) >= 0) { out.need -= (d.classRules || {}).classListNeed || 0; out.favored = true; }
    if (sp.need != null && !sp.own) { out.need = sp.need; out.favored = false; }   // a fixed Need: no class or level discounts
    if (sp.failDamage) { out.fail = sp.failDamage; out.failAlways = true; }       // any miss backfires, not just a natural 1
    if (sp.minLevel) out.minLevel = sp.minLevel;
    if (sp.staminaLeaves != null) {   // costs everything but what it leaves you with ("will reduce Stamina to 1")
      out.leaves = sp.staminaLeaves;
      out.stamina = c ? Math.max(1, (c.sta == null ? 0 : c.sta) - sp.staminaLeaves) : 'All but ' + sp.staminaLeaves;
    }
    if (sp.noRoll) { out.need = '—'; out.noRoll = true; out.chaotic = false; }   // always works: no d20 at all
    if (c && Tome.hasCrystal(c, d)) { out.stamina = 0; delete out.leaves; out.crystal = true; }   // the Magic Crystal: magic costs nothing (blood still does)
    return out;
  };
  /** The highest level a spell can be cast at: the caster's own level (at least the spell's). */
  Tome.maxCastLevel = function (c, sp) { return sp.minLevel || sp.need != null ? sp.level : sp.level > 0 ? Math.max(sp.level, Math.min(20, (c && c.level) || sp.level)) : 0; };
  /** A spell's dice at a cast level: { expr: "4d6", what: "Fire", heal: false } (null if it has none we can read).
      The dice added per level come from "scale", or D&D's "increases by 1d6 for each spell slot level above 1". */
  Tome.spellDice = function (sp, at, c) {
    var src = sp.heal || sp.damage;
    // dice that grow with the caster's own level: "byLevel": [[5, "3d4"], [12, "6d4"]]
    if (sp.byLevel) sp.byLevel.forEach(function (b) { if (((c && c.level) || 1) >= b[0]) src = b[1]; });
    var m = src && String(src).match(/^(\d+)d(\d+)\s*([+-]\s*\d+)?\s*(.*)$/);
    if (!m) return null;
    var n = +m[1], sides = +m[2], mod = (m[3] || '').replace(/\s/g, ''), what = sp.heal ? (sp.healWhat || 'Health') : m[4];
    var per = sp.scale || ((String(sp.higher || '').match(/increases by (\d+d\d+) for each (?:spell slot )?level above/i) || [])[1]), extra = '';
    var up = Math.max(0, (at || sp.level) - sp.level);
    if (per && up) {
      var p = per.match(/^(\d+)d(\d+)$/);
      if (p && +p[2] === sides) n += +p[1] * up; else if (p) extra = '+' + (+p[1] * up) + 'd' + p[2];
    }
    return { expr: n + 'd' + sides + extra + mod, what: what, heal: !!sp.heal };
  };
  Tome.cls = function (d, key) { return (d.classes || []).filter(function (x) { return x.key === key; })[0] || null; };
  /** Proficiency bonus for a character level (D&D's table: +2 at 1, +3 at 5, ... +6 at 17). */
  Tome.prof = function (d, level) {
    var b = 0; (d.proficiency ? d.proficiency.byLevel : []).forEach(function (r) { if ((level || 1) >= r[0]) b = r[1]; });
    return b;
  };
  /** Rolls dice written like "3d4", "1d20+5" or "2"; null if it isn't dice. */
  Tome.dice = function (expr) {
    var m = String(expr).replace(/\s/g, '').match(/^(\d*)d(\d+)([+-]\d+)?$|^(\d+)$/);
    if (!m) return null;
    if (m[4]) return +m[4];
    var n = +(m[1] || 1), sides = +m[2], t = +(m[3] || 0);
    for (var i = 0; i < n; i++) t += 1 + Math.floor(Math.random() * sides);
    return t;
  };
  var itemsP = null;
  /** Items: { weapons, armor, gear, relics, gems, david, masks, all, byKey, byName }. */
  Tome.items = function () {
    if (!itemsP) itemsP = fetch('/varandia/items.json').then(function (r) {
      if (!r.ok) throw new Error('items.json: ' + r.status);
      return r.json();
    }).then(function (x) {
      x.relics.forEach(function (r) { r.group = 'relic'; if (r.weapon) { r.dice = r.weapon.dice; r.type = r.weapon.type; } });
      x.masks.forEach(function (m) { m.group = 'mask'; });
      x.gems = x.gems || []; x.gems.forEach(function (g) { g.group = 'gem'; });
      // Father David's kit (from Hatty-Hunt): his shotgun fights like any weapon on the sheet
      x.david = x.david || []; x.david.forEach(function (g) { g.group = 'david'; if (g.weapon) { g.dice = g.weapon.dice; g.type = g.weapon.type; g.ranged = !!g.weapon.ranged; g.range = g.weapon.range; } });
      x.healing.forEach(function (h) { h.group = 'healing'; });
      x.all = [].concat(x.weapons, x.armor, x.healing, x.magic, x.gear, x.relics, x.gems, x.david, x.masks);
      x.byKey = {}; x.byName = {};
      x.all.forEach(function (i) { x.byKey[i.key] = i; if (!x.byName[i.name.toLowerCase()]) x.byName[i.name.toLowerCase()] = i; });
      /** Finds an item by what's written in a Satchel: "Longsword", or "+1 Longsword" for a magic version. */
      x.find = function (text) {
        var t = String(text || '').trim().toLowerCase(), it = x.byName[t];
        if (it) return it;
        var m = t.match(/^\+([1-3])\s+(.+)$/) || t.match(/^(.+?),?\s+\+([1-3])$/);
        if (!m) return null;
        var n = /^\d$/.test(m[1]) ? +m[1] : +m[2], base = x.byName[/^\d$/.test(m[1]) ? m[2] : m[1]];
        if (!base || !(base.group === 'weapon' || base.group === 'armor')) return null;
        var c2 = Object.assign({}, base); c2.plus = n; c2.name = '+' + n + ' ' + base.name;
        if (base.group === 'armor') c2.defense = base.defense + n;
        return c2;
      };
      return x;
    });
    return itemsP;
  };
  /** The attack bonus for a weapon: half Strength (melee), half Speed (ranged), the better of the two for Finesse. */
  Tome.weaponBonus = function (c, d, w) {
    var str = Tome.half(Tome.stat(c, d.weapons.melee, d)), spd = Tome.half(Tome.stat(c, d.weapons.ranged, d));
    if (w.props && w.props.indexOf('Finesse') >= 0) return Math.max(str, spd);
    return w.ranged ? spd : str;
  };
  Tome.levelName = function (lv) { return lv === 0 ? 'Cantrip' : 'Level ' + lv; };

  Tome.race = function (d, key) { return d.races.filter(function (r) { return r.key === key; })[0] || null; };

  // ---------------------------------------------------------------- the framework: a campaign's own rules
  // A campaign can swap Varandia's stats, checks and races for its GM's own. Nothing from Varandia's world
  // comes with them: no Varandian races, Evil or Varandian spells, relics, masks or Bestiary creatures.
  // `uses` says which stat each worked-out number comes from (a key, or '' for none).
  Tome.USES = [
    { key: 'defense', name: 'Defense', what: 'half of it, plus 10' },
    { key: 'health', name: 'Health', what: 'added to Health, and half of it every level' },
    { key: 'stamina', name: 'Stamina pool', what: 'twice it, plus 5: what spells cost' },
    { key: 'speed', name: 'Initiative, movement and actions', what: 'half of it to Initiative' },
    { key: 'attack', name: 'Melee attacks', what: 'half of it to hit' },
    { key: 'aim', name: 'Ranged attacks', what: 'half of it to hit' },
    { key: 'sense', name: 'Death saves', what: 'its save, rolled at 0 Health' },
    { key: 'mind', name: 'Infusing runes', what: 'half of it to infuse' }
  ];
  var VAR_USES = { defense: 'dur', health: 'dur', stamina: 'sta', speed: 'spd', attack: 'str', aim: 'spd', sense: 'per', mind: 'int' };
  var LORE_ITEMS = { relic: 1, mask: 1, gem: 1, david: 1 };
  /** A fresh set of rules for a GM to start from: six plain stats, the eighteen usual checks, one race. */
  Tome.starterRules = function () {
    var st = [['str', 'Strength', 'STR'], ['dex', 'Dexterity', 'DEX'], ['con', 'Constitution', 'CON'], ['int', 'Intelligence', 'INT'], ['wis', 'Wisdom', 'WIS'], ['cha', 'Charisma', 'CHA']];
    var ck = [['athletics', 'Athletics', 'str'], ['acrobatics', 'Acrobatics', 'dex'], ['sleight', 'Sleight of Hand', 'dex'], ['stealth', 'Stealth', 'dex'], ['arcana', 'Arcana', 'int'], ['history', 'History', 'int'], ['investigation', 'Investigation', 'int'], ['nature', 'Nature', 'int'], ['religion', 'Religion', 'int'], ['animals', 'Animal Handling', 'wis'], ['insight', 'Insight', 'wis'], ['medicine', 'Medicine', 'wis'], ['perception', 'Perception', 'wis'], ['survival', 'Survival', 'wis'], ['deception', 'Deception', 'cha'], ['intimidation', 'Intimidation', 'cha'], ['performance', 'Performance', 'cha'], ['persuasion', 'Persuasion', 'cha']];
    return {
      name: 'House rules',
      stats: st.map(function (s) { return { key: s[0], name: s[1], short: s[2], hint: '' }; }),
      checks: ck.map(function (x) { return { key: x[0], name: x[1], stat: x[2] }; }),
      races: [{ key: 'human', name: 'Human', color: '#5a4632', text: '', mods: {} }],
      uses: { defense: 'dex', health: 'con', stamina: 'con', speed: 'dex', attack: 'str', aim: 'dex', sense: 'wis', mind: 'int' },
      die: 6, points: 20, classes: true
    };
  };
  /** The rules a page should play by: Varandia's (rules null), or a campaign's own laid over the shared parts. */
  Tome.withRules = function (d, rules) {
    var o = Object.assign({}, d);
    o.labels = { hp: 'Health', sta: 'Stamina', def: 'Defense' }; o.conds = Tome.CONDS.slice();
    if (!rules || !Array.isArray(rules.stats) || !rules.stats.length) { o.uses = Object.assign({}, VAR_USES); o.framework = false; o.bookName = 'Story of Varandia'; return o; }
    Object.keys(o.labels).forEach(function (k) { if (rules.labels && rules.labels[k]) o.labels[k] = rules.labels[k]; });
    (rules.conds || []).forEach(function (n) { if (o.conds.indexOf(n) < 0) o.conds.push(n); });
    o.framework = true; o.rules = rules; o.bookName = rules.name || 'House rules';
    o.stats = rules.stats.map(function (s) { return { key: s.key, name: s.name, short: s.short || s.name.slice(0, 3).toUpperCase(), hint: s.hint || '', text: s.text || '' }; });
    var keys = o.stats.map(function (s) { return s.key; }), has = function (k) { return keys.indexOf(k) >= 0; };
    o.checks = { list: (rules.checks || []).filter(function (x) { return has(x.stat); }).map(function (x) { return { key: x.key, name: x.name, stat: x.stat }; }) };
    o.races = (rules.races || []).map(function (r) { return { key: r.key, name: r.name, color: r.color || '#5a4632', text: r.text || '', height: r.height || '', mods: r.mods || {}, ability: '' }; });
    if (!o.races.length) o.races = [{ key: 'person', name: 'Person', color: '#5a4632', text: '', height: '', mods: {}, ability: '' }];
    var u = {}; Tome.USES.forEach(function (x) { var k = rules.uses && rules.uses[x.key]; u[x.key] = has(k) ? k : ''; });
    o.uses = u;
    var dv = JSON.parse(JSON.stringify(d.derived));
    dv.defense.halfOf = u.defense; dv.hp.plusStat = dv.hp.perLevelHalfOf = u.health;
    dv.stamina.stat = dv.stamina.perLevelHalfOf = u.stamina; dv.initiative.halfOf = dv.movement.stat = u.speed; dv.attack.halfOf = u.attack;
    o.derived = dv;
    o.actions = Object.assign({}, d.actions, { stat: u.speed });
    o.weapons = Object.assign({}, d.weapons, { melee: u.attack, ranged: u.aim });
    o.creation = Object.assign({}, d.creation, { startingDie: Math.max(1, Math.min(20, +rules.die || 6)), points: Math.max(0, Math.min(200, rules.points == null ? 20 : +rules.points)) });
    o.elements = d.elements.filter(function (e) { return e.key !== 'evil'; });
    o.classes = rules.classes === false ? []
      : rules.classes === 'own' ? (rules.myClasses || []).map(function (k) { return { key: 'h-' + k.key, name: k.name, text: k.text || '', hpPerLevel: k.hpPerLevel || 0, leans: (k.leans || []).filter(has), saves: (k.saves || []).filter(has), caster: false, custom: true }; })
      : d.classes.map(function (k) { return Object.assign({}, k, { leans: (k.leans || []).filter(has), saves: null }); });
    o.death = Object.assign({}, d.death);
    return o;
  };
  /** Spells and items for these rules: a campaign's own rules leave out Varandia's Evil and Varandian spells, and its lore items. */
  Tome.spellsFor = function (S, d) {
    if (!d || !d.framework) return S;
    var els = {}; (d.elements || []).forEach(function (e) { els[e.key] = 1; });
    var mine = ((d.rules && d.rules.spells) || []).map(function (x) { return Object.assign({ classes: [], school: 'Homebrew', time: 'Action', range: '', duration: '' }, x, { key: 'h-' + x.key, custom: true, element: els[x.element] ? x.element : 'chaotic' }); });
    var o = Object.assign({}, S); o.all = mine.concat(S.all.filter(function (x) { return !x.own && !x.varandia; }));
    o.byKey = {}; o.all.forEach(function (x) { o.byKey[x.key] = x; }); return o;
  };
  Tome.itemsFor = function (X, d) {
    if (!d || !d.framework) return X;
    var GROUP = { weapon: 'weapon', armor: 'armor', potion: 'healing', gear: 'gear' };
    var mine = ((d.rules && d.rules.items) || []).map(function (x) {
      var i = { key: 'h-' + x.key, name: x.name, group: GROUP[x.kind] || 'gear', kind: x.kind === 'potion' ? 'Potion' : 'Homebrew', text: x.text || '', custom: true };
      if (x.kind === 'weapon') { i.dice = x.dice; i.type = x.type; i.ranged = !!x.ranged; i.props = []; }
      if (x.kind === 'armor') i.defense = x.defense || 0;
      if (x.kind === 'potion') { i.heal = String(x.heal || '1d4').replace(/\s+[A-Za-z].*$/, ''); i.rules = ['Drink it to regain ' + x.heal + ' ' + d.labels.hp + '.']; }
      return i;
    });
    var o = Object.assign({}, X); o.all = mine.concat(X.all.filter(function (i) { return !LORE_ITEMS[i.group]; }));
    o.byKey = {}; o.byName = {}; o.all.forEach(function (i) { o.byKey[i.key] = i; if (!o.byName[i.name.toLowerCase()]) o.byName[i.name.toLowerCase()] = i; });
    o.find = function (text) { var it = o.byName[String(text || '').trim().toLowerCase()]; if (it) return it; it = X.find(text); return it && !LORE_ITEMS[it.group] ? it : null; };
    return o;
  };
  /** The GM's own creatures, in the Bestiary's shape (they only reach the GM). */
  Tome.homebrewBeasts = function (d) {
    return ((d && d.framework && d.rules && d.rules.creatures) || []).map(function (x) {
      return { key: 'h-' + x.key, name: x.name, kind: x.kind || 'Homebrew', custom: true, srd: true, health: x.health, stamina: x.stamina, defense: x.defense, init: x.init || 0, speed: x.speed, text: x.text,
        traits: [], stats: {}, attacks: (x.attacks || []).map(function (a) { return { name: a.name, dice: a.dice || '', hit: a.hit, noHit: a.hit == null, text: a.text || (a.hit != null ? T_SIGN(a.hit) + ' to hit' : '') }; }) };
    });
  };
  function T_SIGN(n) { return n > 0 ? '+' + n : n < 0 ? '\u2212' + Math.abs(n) : '+0'; }
  /** Swaps Health, Stamina and Defense for a campaign's own words in what's shown inside root (text, labels, tooltips). */
  function relabelFn(labels) {
    var pairs = [['Health', labels.hp], ['Stamina', labels.sta], ['Defense', labels.def]].filter(function (p) { return p[1] && p[1] !== p[0]; });
    if (!pairs.length) return null;
    var re = new RegExp('\\b(' + pairs.map(function (p) { return p[0]; }).join('|') + '|' + pairs.map(function (p) { return p[0].toLowerCase(); }).join('|') + ')\\b', 'g');
    var to = {}; pairs.forEach(function (p) { to[p[0]] = p[1]; to[p[0].toLowerCase()] = p[1].toLowerCase(); });
    return function (t) { return String(t).replace(re, function (m) { return to[m]; }); };
  }
  Tome.relabelText = function (t, labels) { var f = labels && relabelFn(labels); return f ? f(t) : t; };
  Tome.relabel = function (roots, labels) {
    var pairs = [['Health', labels.hp], ['Stamina', labels.sta], ['Defense', labels.def]].filter(function (p) { return p[1] && p[1] !== p[0]; });
    if (!pairs.length) return function () {};
    var re = new RegExp('\\b(' + pairs.map(function (p) { return p[0]; }).join('|') + '|' + pairs.map(function (p) { return p[0].toLowerCase(); }).join('|') + ')\\b', 'g');
    var to = {}; pairs.forEach(function (p) { to[p[0]] = p[1]; to[p[0].toLowerCase()] = p[1].toLowerCase(); });
    var fix = function (t) { return t.replace(re, function (m) { return to[m]; }); };
    var busy = false;
    function walk(n) {
      if (n.nodeType === 3) { var v = fix(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; return; }
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE|TEXTAREA|INPUT|SELECT)$/.test(n.tagName) || (n.closest && n.closest('[data-norelabel]'))) return;
      ['title', 'aria-label', 'placeholder'].forEach(function (a) { var v = n.getAttribute(a); if (v) { var w = fix(v); if (w !== v) n.setAttribute(a, w); } });
      for (var c = n.firstChild; c; c = c.nextSibling) walk(c);
    }
    var list = (Array.isArray(roots) ? roots : [roots]).filter(Boolean);
    var mo = new MutationObserver(function (ms) { if (busy) return; busy = true; ms.forEach(function (m) { if (m.type === 'characterData') walk(m.target); else m.addedNodes.forEach(walk); }); busy = false; });
    list.forEach(function (r) { walk(r); mo.observe(r, { childList: true, subtree: true, characterData: true }); });
    return function () { mo.disconnect(); };
  };
  /** The stat a worked-out number comes from ('' if these rules leave it out). */
  Tome.uses = function (d, what) { return (d.uses || VAR_USES)[what] || ''; };

  // ---------------------------------------------------------------- rules
  /** The Magic Crystal: carried in the Satchel, it makes its bearer something close to a God (Varandia only). */
  Tome.hasCrystal = function (c, d) { return !(d && d.framework) && (c.items || []).some(function (t) { return /^\s*magic crystal\b/i.test(String(t)); }); };
  Tome.stat = function (c, key, d) {
    if (!key) return 0;
    var race = d && Tome.race(d, c.race);
    return ((c.d6 && c.d6[key]) || 0) + ((c.pts && c.pts[key]) || 0) + ((race && race.mods[key]) || 0) + ((c.grow && c.grow[key]) || 0) + (Tome.hasCrystal(c, d) ? 20 : 0);
  };
  Tome.derive = function (c, d) {
    var r = d.derived, s = function (k) { return Tome.stat(c, k, d); }, lv = Math.max(1, c.level || 1), h = Tome.half;
    var o = {
      defense: r.defense.base + h(s(r.defense.halfOf)) + (c.worn || []).reduce(function (n, w) { return n + (w.defense || 0); }, 0),
      hp: Math.max(1, r.hp.base + s(r.hp.plusStat) + (lv - 1) * (r.hp.perLevel + h(s(r.hp.perLevelHalfOf))) + lv * ((Tome.cls(d, c.cls) || {}).hpPerLevel || 0)),
      stamina: Math.max(0, r.stamina.base + s(r.stamina.stat) * r.stamina.statTimes + (lv - 1) * (r.stamina.perLevel + h(s(r.stamina.perLevelHalfOf)))),
      initiative: h(s(r.initiative.halfOf)),
      movement: Math.max(0, r.movement.baseFeet + r.movement.feetPerTwo * Math.floor(Math.max(0, s(r.movement.stat)) / 2)),
      attack: h(s(r.attack.halfOf))
    };
    if (Tome.hasCrystal(c, d)) { o.hp = Math.floor(o.hp * 4.5); o.stamina = o.stamina * 3; o.crystal = true; }
    return o;
  };
  // ---------------------------------------------------------------- Bestiary creatures on the GM screen
  var beastP = null;
  Tome.bestiary = function () {
    if (!beastP) beastP = Promise.all([fetch('/varandia/bestiary.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }), Tome.data()]).then(function (res) {
      var b = res[0]; Tome.withUnarmed(b, res[0] && res[1]);
      b.byKey = {}; b.creatures.forEach(function (c) { b.byKey[c.key] = c; }); return b;
    });
    return beastP;
  };
  /** Creatures marked "unarmed": true get the whole unarmed strike: Strike, and the contested Grapple, Push, Trip and Disarm. */
  Tome.withUnarmed = function (b, d) {
    var U = d && d.unarmed; if (!U) return b;
    b.creatures.forEach(function (c) {
      if (!c.unarmed || c.unarmedDone) return;
      c.unarmedDone = true;
      U.moves.forEach(function (m) {
        c.attacks.push(m.key === 'strike'
          ? { name: 'Unarmed ' + m.name, dice: U.dice + ' ' + U.type, text: 'Melee attack, reach 5 ft. d20 + half Strength to hit.', unarmed: true }
          : { name: m.name, dice: '', contest: m.what, text: 'd20 + half Strength ' + m.what + '; the target resists with Athletics or Acrobatics, their choice. ' + m.note.charAt(0).toUpperCase() + m.note.slice(1) + '.', unarmed: true });
      });
    });
    return b;
  };
  // "38–59" rolls somewhere in the range; "12" is just 12
  Tome.inRange = function (v) {
    var m = String(v == null ? '' : v).match(/^\s*(-?\d+)\s*(?:[–—-]\s*(-?\d+))?\s*$/);
    if (!m) return null;
    var a = +m[1], b = m[2] == null ? a : +m[2];
    if (b < a) { var t = a; a = b; b = t; }
    return a + Math.floor(Math.random() * (b - a + 1));
  };
  // one creature, ready to track: Health, Stamina and its stats rolled within their ranges, named so it doesn't clash
  Tome.spawnBeast = function (cr, taken, many) {
    var st = cr.stats || {}, num = function (k) { var n = Tome.inRange(st[k]); return n == null ? 1 : n; };
    var hp = Tome.inRange(cr.health), sta = Tome.inRange(cr.stamina), spd = num('spd');
    var base = cr.name.replace(/^The /, ''), name = base, i = 1;
    var used = function (n) { return (taken || []).some(function (x) { return String(x).toLowerCase() === n.toLowerCase(); }); };
    if (many) { i = 1; name = base + ' 1'; while (used(name)) { i++; name = base + ' ' + i; } }   // a pack: Hattian 1, Hattian 2…
    else if (used(name)) { do { i++; name = base + ' ' + i; } while (used(name)); }
    var x = { name: name, hp: hp, maxHp: hp, sta: sta, maxSta: sta, ini: cr.custom ? cr.init || 0 : Tome.half(spd), beast: cr.key, str: num('str'), spd: spd, def: Tome.inRange(cr.defense) };
    if (cr.custom) x.spd = cr.init || 0;
    return x;
  };
  // one of its attacks: mode 'hit' rolls to hit (d20 + half Strength, or half Speed for ranged); mode 'dmg' rolls its damage
  Tome.beastAttack = function (npc, atk, mode) {
    var text = String(atk.text || ''), dice = String(atk.dice || '');
    var dm = dice.match(/^(\d*d\d+(?:\s*[+-]\s*\d+)?)\s*(.*)$/), save = /\bsave\b/i.test(dice + ' ' + text) && !/to hit/i.test(text);
    if (atk.noHit) save = false;
    var wantDmg = mode !== 'hit' && (mode === 'dmg' || !dm || save || atk.noHit);
    var dmg = dm && wantDmg ? Tome.rollExpr(dm[1]) : null, out = { name: atk.name, dmg: dmg ? dmg.total : null, dmgType: dm ? dm[2] : '', dmgSaid: dmg ? dmg.said : '' };
    if (mode === 'dmg') return out;
    if (atk.contest) { out.hit = Tome.roll(Tome.half(npc.str || 1)); out.hitWith = 'Strength'; out.what = atk.contest; out.note = 'they resist with Athletics or Acrobatics'; return out; }
    if (atk.hit != null && dm) { out.hit = Tome.roll(atk.hit); out.hitWith = 'its bonus'; if (!dm) out.note = dice; return out; }
    if (!save && dm && !atk.noHit) {
      var ranged = /^ranged|speed to hit/i.test(text), bonus = Tome.half(ranged ? (npc.spd || 1) : (npc.str || 1));
      out.hit = Tome.roll(bonus); out.hitWith = ranged ? 'Speed' : 'Strength';
    }
    if (!dm) out.note = dice || text.slice(0, 80);
    if (save) out.save = true;
    return out;
  };
  Tome.CONDS = ['Blinded', 'Charmed', 'Frightened', 'Grappled', 'Paralysed', 'Poisoned', 'Prone', 'Restrained', 'Stunned', 'Unconscious'];
  Tome.roll = function (bonus, sides) {
    var die = 1 + Math.floor(Math.random() * (sides || 20));
    return { die: die, bonus: bonus || 0, total: die + (bonus || 0) };
  };

  // ---------------------------------------------------------------- characters (this browser)
  var KEY = 'varandia_chars';
  function readAll() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
  function writeAll(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; } }
  Tome.chars = {
    list: function () { var me = Tome.cloud && Tome.cloud.me(); return readAll().filter(function (c) { return !c.foreign && !(c.owner && me && c.owner !== me.id); }).sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); }); },
    get: function (id) { return readAll().filter(function (c) { return c.id === id; })[0] || null; },
    save: function (c) {
      var all = readAll().filter(function (x) { return x.id !== c.id; });
      c.updated = Date.now();
      c.dirty = true;   // not on the server yet; cleared when the push lands
      all.push(c);
      var ok = writeAll(all);
      if (Tome.cloud) Tome.cloud.push(c);
      return ok;
    },
    remove: function (id) {
      if (Tome.cloud && Tome.cloud.token()) Tome.cloud.call('DELETE', 'chars/' + id).catch(function () {});
      return writeAll(readAll().filter(function (c) { return c.id !== id; }));
    },
    newId: function () { return 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  };

  // ---------------------------------------------------------------- the cloud (characters on your Discord account)
  // Uses the site's Discord login (rv.js: RV.me, RV.token, RV.login) and the Rend-Conomy Worker's /api/v/ routes.
  var RELAY = 'https://rend-conomy.lowrendergaming.workers.dev';
  var rvReady = new Promise(function (res) {
    if (window.RV && window.RV.token) return res();
    if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(res, 0);
    document.addEventListener('DOMContentLoaded', function () { res(); });
  });
  var pushTimers = {}, retryTimers = {}, pending = {};
  function leaving() { return document.visibilityState === 'hidden'; }
  // ---- keeping a character the same everywhere (the player's devices and the GM's)
  // seen[id] is the copy the server last gave us or took from us: the common ground for a three-way merge.
  // Kept in localStorage, so a reload still knows which edits were made here (without it, the server's copy won
  // and an edit that never got up was wiped).
  var SEEN_KEY = 'varandia_seen', seen = {};
  try { seen = JSON.parse(localStorage.getItem(SEEN_KEY)) || {}; } catch (e) { seen = {}; }
  function setSeen(id, data) { seen[id] = JSON.parse(JSON.stringify(data)); try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (e) {} }
  var LOCAL_ONLY = { foreign: 1, portrait: 1, picUp: 1, synced: 1, updated: 1, owner: 1, ownerName: 1, id: 1, dirty: 1 };
  function strip(c) { var d = Object.assign({}, c); Object.keys(LOCAL_ONLY).forEach(function (k) { if (k !== 'id' && k !== 'updated') delete d[k]; }); return d; }
  // the sheet fills in blanks when it opens (an empty rune list, no exhaustion, nothing worn); those aren't real changes
  function blank(v) {
    if (v == null || v === '' || v === false) return true;
    if (Array.isArray(v)) return v.every(blank);
    if (typeof v === 'object') return Object.keys(v).every(function (k) { return blank(v[k]); });
    return false;
  }
  var ZERO_IS_BLANK = { exhaustion: 1, taint: 1, bodies: 1, gold: 1 };
  function same(a, b, k) {
    if (k && ZERO_IS_BLANK[k]) { a = a || null; b = b || null; }
    if (blank(a) && blank(b)) return true;
    return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
  }
  /** Folds the server's copy (row) into c, in place. Whatever changed here since we last synced wins; the rest takes theirs. */
  function mergeInto(c, row) {
    var server = row.data || {}, base = seen[c.id] || null, mine = false;
    var keys = {}; Object.keys(c).concat(Object.keys(server)).forEach(function (k) { if (!LOCAL_ONLY[k]) keys[k] = 1; });
    // things that only make sense together move together: the Satchel lines and the runes, home-made gear
    // and worn armor that sit beside them (mixing two versions would put runes on the wrong items)
    var GROUPS = [['items', 'cardinal', 'runes', 'forge', 'worn', 'nick']], inGroup = {};
    GROUPS.forEach(function (g) { g.forEach(function (k) { inGroup[k] = g; delete keys[k]; }); keys[g[0] + '\u0000group'] = g; });
    Object.keys(keys).forEach(function (k) {
      var ks = Array.isArray(keys[k]) ? keys[k] : [k];
      var changedHere = base ? ks.some(function (x) { return !same(c[x], base[x], x); }) : false;
      if (changedHere) { if (ks.some(function (x) { return !same(c[x], server[x], x); })) mine = true; return; }
      ks.forEach(function (x) { if (server[x] === undefined) delete c[x]; else c[x] = server[x]; });
    });
    c.synced = row.updated;
    if (row.owner) c.owner = row.owner;
    if (row.ownerName) c.ownerName = row.ownerName;
    setSeen(c.id, server);
    return mine;   // true if c still has changes the server hasn't got
  }
  function keepLocal(c) { var l = Tome.chars.get(c.id); if (l && l.portrait && !c.portrait && l.pic === c.pic) c.portrait = l.portrait; writeOne(c); }

  Tome.cloud = {
    ready: rvReady,
    token: function () { return window.RV && RV.token ? RV.token() : null; },
    me: function () { return window.RV && RV.me ? RV.me() : null; },
    login: function () { if (window.RV && RV.login) RV.login(); },
    call: function (method, path, body, keepalive) {
      var t = Tome.cloud.token();
      if (!t) return Promise.reject({ status: 401, error: 'not logged in' });
      var text = body ? JSON.stringify(body) : undefined;
      return fetch(RELAY + '/api/v/' + path, {
        method: method, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
        body: text, keepalive: !!keepalive && (!text || text.length < 60000)   // browsers cap keepalive bodies at 64 KB
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { j.status = r.status; throw j; } return j; });
      });
    },
    /** Sends a character up (a moment after the last change). Only when logged in. */
    push: function (c, now) {
      if (!Tome.cloud.token() || !c || !c.id) return;
      clearTimeout(pushTimers[c.id]); clearTimeout(retryTimers[c.id]);
      var go = function () {
        delete pushTimers[c.id]; delete pending[c.id];
        // the portrait travels on its own, only when it changes
        var data = strip(c), sentAt = c.updated;
        Tome.cloud.call('PUT', 'chars/' + c.id, { data: data, base: c.synced || undefined }, leaving()).then(function (row) {
          setSeen(c.id, data); c.synced = row.updated;
          if (c.updated === sentAt) c.dirty = false;
          var pic = null;
          if (c.portrait && c.pic && c.picUp !== c.pic) pic = Tome.cloud.call('PUT', 'pic/' + c.id, { img: c.portrait });
          else if (!c.pic && c.picUp) pic = Tome.cloud.call('DELETE', 'pic/' + c.id);
          return Promise.resolve(pic).then(function () { return row; });
        }).then(function (row) {
          c.picUp = c.pic || null;
          var l = Tome.chars.get(c.id);
          if (l) { l.owner = row.owner; l.synced = row.updated; if (l.pic === c.pic) l.picUp = c.picUp; if (l.updated === sentAt) l.dirty = false; writeOne(l); }
          document.dispatchEvent(new CustomEvent('tome-synced', { detail: row }));
        }, function (e) {
          if (e && e.status === 409 && e.current) {
            // someone else saved first: fold their changes in, keep ours, and send the result
            mergeInto(c, e.current); keepLocal(c);
            document.dispatchEvent(new CustomEvent('tome-remote', { detail: { id: c.id } }));
            Tome.cloud.push(c, true);
            return;
          }
          if (e && (e.status === 403 || e.status === 404 || e.status === 400)) {
            // the server won't ever take this one (not ours any more, gone, or too big): stop trying
            var l2 = Tome.chars.get(c.id); if (l2) { l2.dirty = false; writeOne(l2); } c.dirty = false;
          } else retryTimers[c.id] = setTimeout(function () { Tome.cloud.flush(); }, 15000);
          document.dispatchEvent(new CustomEvent('tome-sync-failed', { detail: e }));
        });
      };
      // a page being closed or hidden gets no second chance: send it now, and let the request outlive the page
      if (now || leaving()) go(); else { pending[c.id] = go; pushTimers[c.id] = setTimeout(go, 1500); }
    },
    /** Sends up every character with edits the server hasn't got (left over from a closed tab, a dropped connection). */
    flush: function () {
      if (!Tome.cloud.token()) return;
      Object.keys(pending).forEach(function (id) { clearTimeout(pushTimers[id]); pending[id](); });
      readAll().forEach(function (c) { if (c.dirty && !pushTimers[c.id]) Tome.cloud.push(c, true); });
    },
    /** Fetches the newest copy of c and folds it in (in place). Resolves true if anything changed. */
    pull: function (c) {
      if (!Tome.cloud.token() || !c || !c.id) return Promise.resolve(false);
      return Tome.cloud.call('GET', 'chars/' + encodeURIComponent(c.id)).then(function (row) {
        if (!row || !row.updated) return false;
        if (row.ownerName) c.ownerName = row.ownerName;
        if (!seen[c.id] && c.synced && row.updated <= c.synced) setSeen(c.id, row.data);
        if (row.updated <= (c.synced || 0)) { if (c.dirty && !pushTimers[c.id]) Tome.cloud.push(c, true); return false; }
        var before = JSON.stringify(strip(c)), pending = !!pushTimers[c.id];
        var mine = mergeInto(c, row);
        keepLocal(c);
        if (mine && !pending) Tome.cloud.push(c, true);
        return JSON.stringify(strip(c)) !== before;
      }, function () { return false; });
    },
    /** A character fresh from the server (the GM opening a player's sheet). */
    adopt: function (row) {
      // the GM opening a player's sheet: if this browser holds GM edits that never got up, keep them on top
      var l = Tome.chars.get(row.id), d;
      if (l && l.dirty) { d = l; mergeInto(d, row); Tome.cloud.push(d, true); return d; }
      d = row.data; d.id = row.id; d.owner = row.owner; d.ownerName = row.ownerName; d.synced = row.updated; setSeen(row.id, row.data); return d;
    },
    pending: function (id) { return !!pushTimers[id]; },
    /** Brings this account's characters into the browser, and sends up the ones only this browser has. */
    sync: function () {
      if (!Tome.cloud.token()) return Promise.resolve(null);
      return Tome.cloud.call('GET', 'chars').then(function (res) {
        var me = Tome.cloud.me(), byId = {};
        res.chars.forEach(function (r) {
          byId[r.id] = r;
          var local = Tome.chars.get(r.id);
          if (local && local.dirty) {   // edits here the server never got: fold the server's in and send ours up
            if (r.updated > (local.synced || 0)) mergeInto(local, r);
            keepLocal(local); Tome.cloud.push(local, true);
            return;
          }
          if (!local || (r.updated > (local.synced || 0) && r.updated > (local.updated || 0) - 2000)) {
            var d = r.data; d.id = r.id; d.owner = r.owner; d.synced = r.updated; d.updated = r.updated;
            if (local && local.portrait && local.pic === d.pic) { d.portrait = local.portrait; d.picUp = d.pic; }
            else if (d.pic) d.picUp = d.pic;   // the server already has this one
            writeOne(d); setSeen(r.id, r.data);
          }
        });
        readAll().forEach(function (c) {
          if (c.foreign || byId[c.id]) return;
          if (c.owner && me && c.owner !== me.id) return;   // someone else's, left from another login
          Tome.cloud.push(c, true);
        });
        return res.chars;
      });
    }
  };
  // Any Varandia page: send what's waiting when it's hidden or closed, and send leftovers when it opens or comes back online.
  document.addEventListener('visibilitychange', function () { if (document.hidden) Tome.cloud.flush(); else if (Tome.cloud.token()) Tome.cloud.flush(); });
  window.addEventListener('pagehide', function () { Tome.cloud.flush(); });
  window.addEventListener('online', function () { Tome.cloud.flush(); });
  // once: edits stuck on this device from before Nov 29 (saved after their last upload) get sent up too
  try {
    if (!localStorage.getItem('varandia_dirty_v1')) {
      var olds = readAll();
      olds.forEach(function (c) { if (c.synced && (c.updated || 0) > c.synced + 3000) c.dirty = true; });
      writeAll(olds); localStorage.setItem('varandia_dirty_v1', '1');
    }
  } catch (e) {}
  rvReady.then(function () { setTimeout(function () { Tome.cloud.flush(); }, 0); });

  /** Rolls a dice expression like "d20+4", "2d8 + 3" or "3d6-1". null if it can't be read. */
  Tome.rollExpr = function (expr) {
    var src = String(expr || '').toLowerCase().replace(/\s+/g, '');
    if (!src || !/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(src)) return null;
    var total = 0, parts = [], groups = [], dice = 0, mod = 0, single = null, re = /([+-]?)(?:(\d*)d(\d+)|(\d+))/g, m;
    while ((m = re.exec(src))) {
      var sign = m[1] === '-' ? -1 : 1;
      if (m[3]) {
        var n = Math.min(+(m[2] || 1), 50), sides = Math.min(+m[3], 1000), vals = [];
        if (!(n > 0 && sides > 0)) return null;
        for (var i = 0; i < n; i++) vals.push(1 + Math.floor(Math.random() * sides));
        var sum = vals.reduce(function (a, b) { return a + b; }, 0);
        total += sign * sum; dice += n;
        parts.push((sign < 0 ? '− ' : parts.length ? '+ ' : '') + n + 'd' + sides + ' (' + vals.join(', ') + ')');
        groups.push((sign < 0 ? '− ' : groups.length ? '+ ' : '') + (n > 1 ? n : '') + 'd' + sides + ' rolled ' + vals.join(', '));
        if (n === 1) single = { die: vals[0], sides: sides };
      } else { total += sign * +m[4]; mod += sign * +m[4]; parts.push((sign < 0 ? '− ' : '+ ') + m[4]); }
    }
    var one = dice === 1 && single ? single : null;
    // the same shape as a player's roll: "d20 rolled 12 + 3"
    var said = groups.join(' ') + (mod ? (mod < 0 ? ' − ' + Math.abs(mod) : ' + ' + mod) : '');
    return { total: total, text: parts.join(' '), said: said || String(total), die: one ? one.die : null, sides: one ? one.sides : null, bonus: mod };
  };
  /** A character's portrait, from this browser or from the account. '' if none. */
  Tome.portrait = function (c) { return (c && (c.portrait || (c.pic ? RELAY + '/api/v/pic/' + encodeURIComponent(c.id) + '?v=' + c.pic : ''))) || ''; };
  /** Turns a picture file into a small portrait (240x300 JPEG, cropped to fill). */
  Tome.makePortrait = function (file) {
    return new Promise(function (res, rej) {
      if (!file || !/^image\//.test(file.type)) return rej('that isn\u2019t a picture');
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var W = 240, H = 300, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        var s = Math.max(W / img.width, H / img.height), w = img.width * s, h = img.height * s, x = cv.getContext('2d');
        x.fillStyle = '#efe2c4'; x.fillRect(0, 0, W, H);
        x.drawImage(img, (W - w) / 2, (H - h) / 2.6, w, h);   // a bit above centre, where faces usually are
        URL.revokeObjectURL(url);
        var q = 0.85, out = cv.toDataURL('image/jpeg', q);
        while (out.length > 110000 && q > 0.4) { q -= 0.1; out = cv.toDataURL('image/jpeg', q); }
        res(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej('couldn\u2019t read that picture'); };
      img.src = url;
    });
  };
  function writeOne(c) { var all = readAll().filter(function (x) { return x.id !== c.id; }); all.push(c); writeAll(all); }

  /** Draws a body-count style tally (groups of five) into el. */
  Tome.tally = function (el, n) {
    var html = '', left = Math.max(0, n | 0);
    while (left > 0) {
      var full = left >= 5, c = full ? 4 : left;
      html += '<span class="g' + (full ? ' full' : '') + '">' + new Array(c + 1).join('<i></i>') + '</span>';
      left -= full ? 5 : left;
    }
    el.innerHTML = html || '<span class="pencil">none yet</span>';
    el.setAttribute('aria-label', String(n | 0));
  };
})();
