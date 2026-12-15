// The music page. The SoundCloud player in the deck's strip does the playing; the deck, the cartridges and the
// track lists are the site's own and drive it through SoundCloud's Widget API (https://w.soundcloud.com/player/api.js).
// Track lists are read from SoundCloud each visit, so a new upload shows up on its own (as a single, or inside its album).
// A new album needs one line in ALBUMS below: its SoundCloud link and a title. The track names listed here are only
// shown until SoundCloud answers (or if it can't be reached).
(function () {
  'use strict';
  var USER = 'https://soundcloud.com/renderproductions';
  var ALBUMS = [
    { url: USER + '/sets/hattyhunt', title: 'Hatty Hunt', note: 'Original soundtrack',
      tracks: ['Hatty Hunt OST: Main Menu', 'Hatty Hunt OST: Hellborn', 'Hatty Hunt OST: Round Clear', 'Hatty Hunt OST: Game Over'] },
    { url: USER + '/sets/vstodd', title: 'VERSUS TODD', note: 'Boss fight soundtrack',
      tracks: ['VERSUS TODD - Fallen Gods (Intro)', 'VERSUS TODD - DIE! (Phase 1)', 'VERSUS TODD - BACKUP! (Phase 2)',
        'VERSUS TODD - MERCY! SPARE ME! (Phase 3)', 'VERSUS TODD - Defeated', 'VERSUS TODD - Death'] }
  ];
  var SINGLES = ['VERSUS TODD'];   // shown until SoundCloud answers
  var OPTS = { color: '#ff6a2b', auto_play: false, show_user: true };
  var ICON = 'icon.svg';   // relative: the page is /music/

  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var clock = function (ms) { var s = Math.max(0, Math.round((ms || 0) / 1000)); return pad(Math.floor(s / 60)) + ':' + pad(s % 60); };
  var short = function (ms) { var s = Math.round((ms || 0) / 1000); return Math.floor(s / 60) + ':' + pad(s % 60); };
  var art = function (s) {
    var u = s && (s.artwork_url || (s.user && s.user.avatar_url));
    return u ? u.replace('-large.', '-t300x300.') : ICON;
  };
  // the album's name is already on its cartridge, so "Hatty Hunt OST: Hellborn" lists as "Hellborn"
  var trim = function (title, album) {
    var t = String(title || '');
    var m = t.match(/^(.*?)(?:\s+OST)?\s*[:\-–]\s+(.+)$/);
    if (album && m && m[1].toLowerCase().replace(/\W/g, '') === album.toLowerCase().replace(/\W/g, '')) return m[2];
    return t;
  };

  // sources: what the player can have loaded. 'all' is every upload; each album is its own.
  var SRC = { all: { key: 'all', url: USER, title: 'All tracks', sounds: [] } };
  ALBUMS.forEach(function (a, i) {
    SRC['a' + i] = { key: 'a' + i, url: a.url, title: a.title, note: a.note, album: true,
      sounds: a.tracks.map(function (t) { return { title: t }; }) };
  });
  SRC.all.sounds = SINGLES.map(function (t) { return { title: t }; });
  var live = false;   // true once SoundCloud has given us the real lists

  // ---------------------------------------------------------------- drawing
  function trackList(src, list, album) {
    var ul = el('ul', 'tracks');
    list.forEach(function (it, n) {
      var li = el('li');
      var b = el('button');
      b.type = 'button';
      b.dataset.src = src.key; b.dataset.idx = it.idx; if (it.s.id) b.dataset.id = it.s.id;
      var num = el('span', 'n'); num.appendChild(el('span', null, pad(n + 1)));
      b.appendChild(num);
      b.appendChild(el('span', 't', trim(it.s.title, album)));
      b.appendChild(el('span', 'd', it.s.duration ? short(it.s.duration) : ''));
      b.setAttribute('aria-label', 'Play ' + it.s.title);
      li.appendChild(b); ul.appendChild(li);
    });
    return ul;
  }
  function cartHead(img, title, note, label, src, idx) {
    var head = el('div', 'cart-head');
    var pic = el('img'); pic.src = img; pic.alt = ''; pic.loading = 'lazy';
    var box = el('div');
    box.appendChild(el('h3', null, title));
    box.appendChild(el('p', null, note));
    var go = el('button', 'play-all', label); go.type = 'button';
    go.dataset.src = src; go.dataset.idx = idx;
    box.appendChild(go);
    head.appendChild(pic); head.appendChild(box);
    return head;
  }
  function draw() {
    var albums = $('albums'), singles = $('singles');
    albums.textContent = ''; singles.textContent = '';
    var inAlbum = {};
    ALBUMS.forEach(function (a, i) {
      var src = SRC['a' + i];
      var total = 0, list = src.sounds.map(function (s, j) { total += s.duration || 0; if (s.id) inAlbum[s.id] = 1; return { s: s, idx: j }; });
      var cart = el('article', 'cart'); cart.dataset.src = src.key;
      var note = (src.note ? src.note.toUpperCase() + ' · ' : '') + list.length + ' TRACKS' + (total ? ' · ' + short(total) : '');
      cart.appendChild(cartHead(art(src.sounds[0]), src.title, note, '▶ Play album', src.key, 0));
      cart.appendChild(trackList(src, list, src.title));
      albums.appendChild(cart);
    });
    // singles: every upload that isn't on an album, played from the full list so next/previous keep going
    SRC.all.sounds.forEach(function (s, j) {
      if (s.id && inAlbum[s.id]) return;
      if (!s.id && live) return;
      var cart = el('article', 'cart single'); cart.dataset.src = 'all';
      cart.appendChild(cartHead(art(s), s.title, 'SINGLE' + (s.duration ? ' · ' + short(s.duration) : ''), '▶ Play', 'all', j));
      cart.querySelector('.play-all').dataset.id = s.id || '';
      singles.appendChild(cart);
    });
    if (!singles.children.length) singles.appendChild(el('p', 'none', 'Every track is on an album right now.'));
    mark();
  }

  // the seek bar's blocks: heights seeded from the track, so each track has its own shape
  var BLOCKS = window.innerWidth < 640 ? 36 : 72;
  function shape(seed) {
    var w = $('wave'); w.textContent = '';
    var x = (seed || 7) % 2147483647;
    for (var i = 0; i < BLOCKS; i++) {
      x = (x * 16807) % 2147483647;
      var edge = Math.min(1, Math.min(i, BLOCKS - 1 - i) / 6);   // softer at the ends
      var h = (30 + (x % 70)) * (0.45 + 0.55 * edge);
      var b = el('i'); b.style.height = Math.round(h) + '%'; w.appendChild(b);
    }
  }
  function light(frac) {
    var bs = $('wave').children, n = Math.round(frac * bs.length);
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('lit', i < n);
    $('wave').setAttribute('aria-valuenow', Math.round(frac * 100));
  }

  // ---------------------------------------------------------------- the player
  var main, cur = { src: 'all', id: null, dur: 0 }, playing = false, started = false, waitHint = 0;

  function onAir(on) {
    playing = on;
    document.documentElement.classList.toggle('on-air', on);
    $('lamp-text').textContent = on ? 'ON AIR' : 'OFF AIR';
    $('k-play').innerHTML = on ? '&#10074;&#10074;' : '&#9654;';
    $('k-play').setAttribute('aria-label', on ? 'Pause' : 'Play');
  }
  function mark() {
    document.querySelectorAll('.tracks button').forEach(function (b) {
      if (cur.id && b.dataset.id == cur.id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    document.querySelectorAll('.cart').forEach(function (c) {
      var on = false;
      if (cur.id) {
        if (c.querySelector('[data-id="' + cur.id + '"]')) on = true;
      }
      c.classList.toggle('playing', on);
    });
  }
  function show(s, i) {
    if (!s) return;
    var src = SRC[cur.src];
    cur.id = s.id; cur.dur = s.duration || 0;
    $('d-title').textContent = src.album ? trim(s.title, src.title) : s.title;
    var n = src.sounds.length;
    var single = !src.album && s.id && document.querySelector('#singles [data-id="' + s.id + '"]');
    $('d-src').textContent = single ? 'SINGLE' : (src.album ? 'ALBUM // ' + src.title.toUpperCase() : 'ALL TRACKS') + (n ? ' · ' + pad(i + 1) + '/' + pad(n) : '');
    $('d-dur').textContent = clock(cur.dur);
    $('d-art').src = art(s);
    shape(s.id);
    mark();
  }
  function current() {
    main.getCurrentSoundIndex(function (i) { main.getCurrentSound(function (s) { show(s, i); }); });
  }
  function bindAll() {
    var E = SC.Widget.Events;
    [E.PLAY, E.PAUSE, E.FINISH, E.PLAY_PROGRESS].forEach(function (e) { main.unbind(e); });
    main.bind(E.PLAY, function () { started = true; clearTimeout(waitHint); $('hint').hidden = true; onAir(true); current(); });
    main.bind(E.PAUSE, function () { onAir(false); });
    main.bind(E.FINISH, function () { onAir(false); });
    main.bind(E.PLAY_PROGRESS, function (e) {
      $('d-pos').textContent = clock(e.currentPosition);
      light(e.relativePosition || (cur.dur ? e.currentPosition / cur.dur : 0));
    });
    main.setVolume(vol());
  }
  // some phones only start sound from a press on SoundCloud's own player: if nothing starts, say so
  function expectPlay() {
    clearTimeout(waitHint);
    waitHint = setTimeout(function () { if (!playing) $('hint').hidden = false; }, 2500);
  }
  function playIn(key, idx) {
    if (!main) { window.open(SRC[key].url, '_blank', 'noopener'); return; }
    expectPlay();
    if (cur.src === key) { main.skip(idx); return; }
    var opts = {}; for (var k in OPTS) opts[k] = OPTS[k];
    opts.callback = function () { cur.src = key; bindAll(); main.skip(idx); };
    main.load(SRC[key].url, opts);
  }
  function vol() { var v = parseInt(localStorage.getItem('rp_music_vol'), 10); return isNaN(v) ? 80 : v; }

  // ---------------------------------------------------------------- reading the lists from SoundCloud
  function sounds(w, done, tries) {
    tries = tries || 0;
    w.getSounds(function (list) {
      list = list || [];
      var partial = list.some(function (s) { return !s || !s.title; });
      if (partial && tries < 8) return setTimeout(function () { sounds(w, done, tries + 1); }, 700);
      done(list.filter(function (s) { return s && s.title; }));
    });
  }
  function readAlbums() {
    var frame = $('sc-read'), i = 0, reader = null;
    var opts = { auto_play: false, callback: null };
    function next() {
      if (i >= ALBUMS.length) { frame.remove(); return; }
      var key = 'a' + i, url = ALBUMS[i].url;
      i++;
      var got = function () { sounds(reader, function (list) { if (list.length) { SRC[key].sounds = list; draw(); } next(); }); };
      if (!reader) {
        frame.src = 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(url) + '&auto_play=false';
        reader = SC.Widget(frame);
        reader.bind(SC.Widget.Events.READY, function () { reader.unbind(SC.Widget.Events.READY); got(); });
      } else {
        opts.callback = got;
        reader.load(url, opts);
      }
    }
    next();
  }

  // ---------------------------------------------------------------- start
  function wire() {
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-src][data-idx]');
      if (b && b.tagName === 'BUTTON') playIn(b.dataset.src, parseInt(b.dataset.idx, 10) || 0);
    });
    $('k-play').addEventListener('click', function () {
      if (!main) { window.open(USER, '_blank', 'noopener'); return; }
      if (!started && !playing) { expectPlay(); main.play(); return; }
      main.toggle();
    });
    $('k-prev').addEventListener('click', function () { if (main) { expectPlay(); main.prev(); } });
    $('k-next').addEventListener('click', function () { if (main) { expectPlay(); main.next(); } });
    var v = $('k-vol'); v.value = vol();
    v.addEventListener('input', function () { try { localStorage.setItem('rp_music_vol', v.value); } catch (e) {} if (main) main.setVolume(+v.value); });
    var wave = $('wave');
    function seekAt(x) {
      if (!main || !cur.dur) return;
      var r = wave.getBoundingClientRect(), f = Math.min(1, Math.max(0, (x - r.left) / r.width));
      main.seekTo(f * cur.dur); light(f);
    }
    wave.addEventListener('pointerdown', function (e) { seekAt(e.clientX); });
    wave.addEventListener('keydown', function (e) {
      if (!main || !cur.dur) return;
      var step = e.key === 'ArrowRight' ? 5000 : e.key === 'ArrowLeft' ? -5000 : 0;
      if (!step) return;
      e.preventDefault();
      main.getPosition(function (p) { main.seekTo(Math.min(cur.dur, Math.max(0, p + step))); });
    });
  }

  shape(7); light(0); draw(); wire();
  if (!window.SC || !SC.Widget) {
    $('albums-note').textContent = "Couldn't reach SoundCloud, so these open there instead.";
    return;
  }
  main = SC.Widget($('sc'));
  main.bind(SC.Widget.Events.READY, function () {
    main.unbind(SC.Widget.Events.READY);
    bindAll();
    sounds(main, function (list) {
      if (list.length) { SRC.all.sounds = list; live = true; draw(); }
      $('albums-note').textContent = 'Live from SoundCloud';
      readAlbums();
    });
  });
})();
