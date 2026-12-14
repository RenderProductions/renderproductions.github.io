// Draws the live parts of a company page from the market's prices (the bot publishes them to the data branch).
// The page says which company it is with <body data-ticker="BLU">.
// Player companies (the Exchange) use the same page: <body data-player> and ?t=TICKER in the address. Their data
// comes from player-companies.json, shaped like a house company's, and the goal's place shows the company itself
// (treasury, worth, share value, shares, staff, level).
// Live parts go into <div id="co-top"> (header, chart, stats, goal) and
// <div id="co-bottom"> (news, other companies, trading). Everything else on the
// page, like the Overview / History / Key people writing, is plain HTML and is never touched.
(function () {
  'use strict';

  var PLAYER = document.body.hasAttribute('data-player');
  var PC_URL = 'https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io/data/player-companies.json';
  var REFRESH_MS = 60 * 1000;
  var TZ = 'America/Detroit';
  var OPEN_HOUR = 3, CLOSE_HOUR = 21;
  var RANGES = [['1H', 1], ['6H', 6], ['12H', 12], ['24H', 24]].concat(PLAYER ? [] : [['7D', 168]]);   // no week of history for player companies
  // Hourly prices for the past week, published by the bot (Heists & Schemes)
  var WEEK_URL = 'https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io/data/history-7d.json';
  var week = null;
  var ticker = PLAYER ? (new URLSearchParams(location.search).get('t') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
    : (document.body.getAttribute('data-ticker') || '').toUpperCase();
  var top = document.getElementById('co-top');
  var bottom = document.getElementById('co-bottom');
  if (!top) return;

  // What each kind of news looks like. tone: up / down / warn / muted (or decided by the move).
  var KIND = {
    goal:      ['NEW GOAL', 'muted'],
    success:   ['GOAL HIT', 'up'],
    fail:      ['GOAL MISSED', 'down'],
    mixed:     ['MIXED RESULT', 'warn'],
    good:      ['BREAKING', 'up'],
    bad:       ['BREAKING', 'down'],
    rumor:     ['RUMOR', 'muted'],
    confirmed: ['CONFIRMED', null],
    denied:    ['DENIED', null],
    market:    ['MARKET-WIDE', null],
    crossover: ['CROSSOVER', null],
    dividend:  ['DIVIDEND', null],
    crash:     ['MARKET CRASH', 'down'],
    boom:      ['MARKET BOOM', 'up'],
    halt:      ['TRADING HALTED', 'warn'],
    brink:     ['ON THE BRINK', 'warn'],
    bankrupt:  ['BANKRUPT', 'down'],
    // player companies
    founded:   ['NEW COMPANY', 'muted'],
    announce:  ['📣 ANNOUNCEMENT', 'muted'],
    invest:    ['CEO INVESTS', 'up'],
    withdraw:  ['CEO CASHES OUT', 'down'],
    upgrade:   ['LEVEL UP', 'up'],
    ipo:       ['IPO', 'up'],
    salary:    ['CEO SALARY', 'down'],
    missed:    ['MISSED UPKEEP', 'down'],
    sold:      ['SOLD', 'muted'],
    takeover:  ['TAKEOVER', 'warn'],
    shield:    ['POISON PILL', 'warn'],
    merger:    ['MERGER', 'warn'],
    closed:    ['CLOSED', 'down'],
    appeal:    ['BAILOUT APPEAL', 'muted'],
    appealDenied: ['APPEAL DENIED', 'down'],
    bailout:   ['TODD BAILOUT', 'up'],
    recovered: ['OUT OF BANKRUPTCY', 'up']
  };
  function kindOf(n) {
    var k = KIND[n.ceo || n.type] || ['NEWS', null];   // house companies tag CEO moves with ceo: 'invest' | 'withdraw'
    var tone = k[1] || (typeof n.move === 'number' ? (n.move >= 0 ? 'up' : 'down')
      : n.type === 'dividend' ? (n.dividend === 'cut' || n.dividend === 'suspended' ? 'down' : 'up') : 'muted');
    return { label: k[0] + (n.big ? ' 🔥' : ''), tone: tone };
  }

  // ---------- Helpers ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function money(v) { return Number(v).toFixed(2); }
  function price(v) { return '⬡ ' + money(v); } // ⬡ = a price in Polygons
  function pct(v) { return (v >= 0 ? '▲ +' : '▼ ') + v.toFixed(2) + '%'; }
  // Percent change that still makes sense when a price touches or crosses zero.
  function pctOf(now, then) { return then ? ((now - then) / Math.abs(then)) * 100 : 0; }
  var clockFmt = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
  var dayFmt = new Intl.DateTimeFormat([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  var fullFmt = new Intl.DateTimeFormat([], { dateStyle: 'medium', timeStyle: 'short' });
  var hourInTZ = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' });
  function isNight(sec) {
    var h = Number(hourInTZ.format(new Date(sec * 1000)));
    return h < OPEN_HOUR || h >= CLOSE_HOUR;
  }
  function ago(iso) {
    var ms = Date.now() - Date.parse(iso);
    if (isNaN(ms)) return '';
    var m = Math.round(ms / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + 'm ago';
    var h = Math.floor(m / 60);
    if (h < 24) return h + 'h ' + (m % 60) + 'm ago';
    return Math.floor(h / 24) + 'd ago';
  }
  function countdown(ms) {
    if (ms <= 0) return '00:00:00';
    var s = Math.floor(ms / 1000);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  // ---------- Build the page once ----------
  top.innerHTML =
    '<header class="hero co-head">' +
      '<div class="co-top-row"><span class="co-badge"></span><div class="co-chips"></div></div>' +
      '<h1 class="page-title co-name"></h1>' +
      '<p class="co-desc"></p>' +
      '<div class="co-quote"><span class="co-price"><span class="co-num">--</span><small>⬡ Polygons</small></span><span class="co-pill"></span></div>' +
      '<div class="co-sub"></div>' +
    '</header>' +
    '<section aria-label="Price chart">' +
      '<div class="section-head"><h2>' + (PLAYER ? 'Share price' : 'Price') + '</h2><span>Hover the chart · diamonds are news' + (PLAYER ? ' · dashed line: what a share is really worth' : '') + '</span></div>' +
      '<div class="co-chart-wrap"><div class="co-tabs" role="group" aria-label="Chart range"></div>' +
        '<div class="chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
          '<g class="nights"></g><g class="grids"></g><line class="base" x1="0" x2="100"/>' +
          '<polygon class="area"/><polyline class="line"/><line class="fair" x1="0" x2="100" style="display:none"/></svg>' +
          '<div class="labels"></div><div class="evts"></div>' +
          '<div class="cross" hidden></div><div class="dot" hidden></div><div class="tip" hidden></div>' +
        '</div></div>' +
      '<div class="stats"></div>' +
      '<p class="empty co-note">Loading prices...</p>' +
    '</section>' +
    (PLAYER
      ? '<section class="co-section" aria-label="The company">' +
          '<div class="section-head"><h2>The company</h2><span class="co-founded"></span></div>' +
          '<div class="prose co-blurb" hidden></div>' +
          '<div class="stats co-facts"></div>' +
          '<div class="section-head"><h2>Level</h2><span class="co-lvl-side"></span></div>' +
          '<div class="co-ladder"></div><div class="co-next"></div>' +
        '</section>' +
        '<section class="co-section co-edit" aria-label="Edit your page" hidden></section>'
      : '<section class="co-section co-treasury" aria-label="Treasury" hidden>' +
          '<div class="section-head"><h2>Treasury</h2><span class="tr-side"></span></div>' +
          '<div class="tr-chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon class="area"/><polyline class="line"/></svg><div class="tr-marks"></div></div>' +
          '<p class="empty tr-note">What the company has to pay dividends and buy shares back. Sales flow in, buybacks and dividends flow out, and the CEO steps in now and then.</p>' +
        '</section>' +
        '<section class="co-section" aria-label="Current goal">' +
          '<div class="section-head"><h2>Current goal</h2><span class="goal-side"></span></div>' +
          '<div class="goal-card idle"><div class="goal-text">Loading...</div></div>' +
        '</section>');

  if (bottom) {
    bottom.innerHTML =
      '<section class="co-section" aria-label="Company news">' +
        '<div class="section-head"><h2>Company news</h2><span class="news-count"></span></div>' +
        '<div class="tl"><p class="empty">Loading...</p></div>' +
      '</section>' +
      '<section class="co-section" aria-label="Other companies">' +
        '<div class="section-head"><h2>Other companies</h2></div><div class="peers"></div>' +
      '</section>' +
      '<section class="co-section co-trade" aria-label="Trade">' +
        '<div class="section-head"><h2>Trade ' + ticker + '</h2><span>' + (PLAYER ? 'as you, in your server' : 'in The Render Room') + '</span></div>' +
        '<div class="panel prose trade-panel"><div class="tp"></div><p>Or in Discord with the <a href="/bot/">Rend-Conomy bot</a>' + (PLAYER ? '.' : ', 3 AM to 9 PM Eastern, every day.') + '</p>' +
        '<div class="cmds"></div></div>' +
      '</section>' +
      (PLAYER ? '<section class="co-section co-private" aria-label="Not public yet" hidden>' +
        '<div class="section-head"><h2>Not public yet</h2></div>' +
        '<div class="panel prose"><p>This company is private, so its shares can\'t be bought yet. Once it reaches <strong>Firm</strong> level its owner can list it with <code>r!ipo</code>.</p>' +
        '<p>You can still work here: <code>r!apply ' + ticker + '</code></p></div></section>' : '');
    var cmds = [
      ['r!buy ' + ticker + ' 5', 'Buy 5 shares'],
      ['r!sell ' + ticker + ' all', 'Sell every share you own'],
      PLAYER ? ['r!company ' + ticker, 'Its details, in Discord'] : ['r!chart ' + ticker, 'This chart, in Discord'],
      ['r!dividends', 'Collect what your shares have earned']
    ];
    var box = bottom.querySelector('.cmds');
    cmds.forEach(function (c) {
      var row = el('div', 'cmd');
      row.appendChild(el('code', null, c[0]));
      row.appendChild(el('span', null, c[1]));
      var b = el('button', null, 'COPY');
      b.type = 'button';
      b.addEventListener('click', function () {
        var done = function () { b.textContent = 'COPIED'; setTimeout(function () { b.textContent = 'COPY'; }, 1200); };
        if (navigator.clipboard) navigator.clipboard.writeText(c[0]).then(done, function () {});
      });
      row.appendChild(b);
      box.appendChild(row);
    });
  }

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var chart = $('.chart', top);
  var range = 24;
  var tabs = $('.co-tabs', top);
  RANGES.forEach(function (r) {
    var b = el('button', null, r[0]);
    b.type = 'button';
    b.setAttribute('aria-pressed', r[1] === range ? 'true' : 'false');
    b.addEventListener('click', function () {
      range = r[1];
      tabs.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      if (last) drawChart(last.c);
    });
    tabs.appendChild(b);
  });
  var rangeLabel = el('span', 'co-range');
  tabs.appendChild(rangeLabel);

  var last = null;      // { c, data }
  var view = null;      // what the chart currently shows, for hovering
  var lastPrice = null;

  // ---------- Chart ----------
  function windowOf(c) {
    var h = c.history || [], t = c.times || [];
    if (t.length !== h.length || !t.length) return { h: h, t: h.map(function (_, i) { return i; }) };
    // 7D: the hourly week before the 24 hours of 5-minute prices
    if (range > 24 && week && week.hourly && week.hourly[c.id]) {
      var older = week.hourly[c.id].filter(function (p) { return p[0] / 1000 < t[0]; });
      h = older.map(function (p) { return p[1]; }).concat(h);
      t = older.map(function (p) { return p[0] / 1000; }).concat(t);
    }
    var cut = t[t.length - 1] - range * 3600, i = 0;
    while (i < t.length - 2 && t[i] < cut) i++;
    return { h: h.slice(i), t: t.slice(i) };
  }

  function drawChart(c) {
    var w = windowOf(c);
    var h = w.h, t = w.t;
    if (h.length < 2) return;
    var fair = PLAYER && typeof c.fair === 'number' && c.fair > 0 ? c.fair : null;   // what a share is really worth
    var vals = fair ? h.concat([fair]) : h;
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    var pad = (max - min) * 0.1 || max * 0.02 || 1;
    var lo = Math.max(0, min - pad), hi = max + pad;
    var t0 = t[0], t1 = t[t.length - 1], span = t1 - t0 || 1;
    var X = function (sec) { return ((sec - t0) / span) * 100; };
    var Y = function (v) { return 100 - ((v - lo) / (hi - lo)) * 100; };
    var up = h[h.length - 1] >= h[0];
    view = { h: h, t: t, X: X, Y: Y };

    var pts = h.map(function (v, i) { return X(t[i]).toFixed(2) + ',' + Y(v).toFixed(2); }).join(' ');
    $('.line', chart).setAttribute('points', pts);
    $('.area', chart).setAttribute('points', '0,100 ' + pts + ' 100,100');
    var base = $('.base', chart);
    base.setAttribute('y1', Y(h[0]).toFixed(2));
    base.setAttribute('y2', Y(h[0]).toFixed(2));
    chart.classList.toggle('down', !up);

    // After-hours stretches are shaded.
    var nights = $('.nights', chart);
    nights.innerHTML = '';
    var start = null;
    for (var i = 0; i <= t.length; i++) {
      var night = i < t.length && isNight(t[i]);
      if (night && start === null) start = i;
      if (!night && start !== null) {
        var r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        r.setAttribute('class', 'night');
        r.setAttribute('x', X(t[start]).toFixed(2));
        r.setAttribute('width', Math.max(0.2, X(t[Math.min(i, t.length - 1)]) - X(t[start])).toFixed(2));
        r.setAttribute('y', 0);
        r.setAttribute('height', 100);
        nights.appendChild(r);
        start = null;
      }
    }

    // Grid lines and labels
    var grids = $('.grids', chart), labels = $('.labels', chart);
    grids.innerHTML = '';
    labels.innerHTML = '';
    for (var g = 0; g <= 3; g++) {
      var v = lo + ((hi - lo) * g) / 3, y = Y(v);
      var ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      ln.setAttribute('class', 'grid');
      ln.setAttribute('x1', 0); ln.setAttribute('x2', 100);
      ln.setAttribute('y1', y.toFixed(2)); ln.setAttribute('y2', y.toFixed(2));
      grids.appendChild(ln);
      var yl = el('span', 'ylab', money(v));
      yl.style.top = y + '%';
      labels.appendChild(yl);
    }
    var narrow = chart.clientWidth < 480;
    var multiDay = span > 20 * 3600 && !narrow;
    for (var k = 0; k <= 4; k += narrow ? 2 : 1) {
      var sec = t0 + (span * k) / 4;
      var xl = el('span', 'xlab', (multiDay && k < 4 ? dayFmt : clockFmt).format(new Date(sec * 1000)));
      xl.style.left = (k * 25) + '%';
      if (k === 0) xl.style.transform = 'none';
      if (k === 4) xl.style.transform = 'translateX(-100%)';
      labels.appendChild(xl);
    }

    // News markers along the bottom
    var evts = $('.evts', chart);
    evts.innerHTML = '';
    (c.newsLog || []).forEach(function (n) {
      var sec = Date.parse(n.time) / 1000;
      if (isNaN(sec) || sec < t0 || sec > t1 + 300) return;
      var kd = kindOf(n);
      var b = el('button', 'evt ' + kd.tone);
      b.type = 'button';
      b.style.left = Math.min(100, X(sec)) + '%';
      b.setAttribute('aria-label', kd.label + ': ' + n.headline);
      var showTip = function () {
        hideEvtTip();
        var tip = el('div', 'evt-tip');
        tip.appendChild(el('b', null, kd.label + (typeof n.move === 'number' ? ' · ' + pct(n.move) : '')));
        tip.appendChild(document.createTextNode(n.headline || ''));
        var x = Math.min(100, X(sec));
        tip.style.left = Math.max(15, Math.min(85, x)) + '%';
        evts.appendChild(tip);
      };
      b.addEventListener('mouseenter', showTip);
      b.addEventListener('focus', showTip);
      b.addEventListener('mouseleave', hideEvtTip);
      b.addEventListener('blur', hideEvtTip);
      evts.appendChild(b);
    });

    var change = pctOf(h[h.length - 1], h[0]);
    rangeLabel.textContent = 'H ' + price(max) + ' · L ' + price(min) + ' · ';
    var ch = el('span', up ? 'up' : 'down', pct(change));
    rangeLabel.appendChild(ch);
    // player companies: a dashed line at what a share is really worth (the price drifts toward it)
    var fl = $('.fair', chart);
    if (fl) {
      fl.style.display = fair ? '' : 'none';
      if (fair) {
        fl.setAttribute('y1', Y(fair).toFixed(2)); fl.setAttribute('y2', Y(fair).toFixed(2));
        var lab = el('span', 'ylab fair-lab', 'worth ' + money(fair));
        lab.style.top = Y(fair) + '%';
        $('.labels', chart).appendChild(lab);
      }
    }
  }
  function hideEvtTip() { var t = $('.evt-tip', chart); if (t) t.remove(); }

  function hover(e) {
    if (!view || e.target.classList.contains('evt')) return;
    var box = chart.getBoundingClientRect();
    var f = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    var t = view.t, sec = t[0] + f * (t[t.length - 1] - t[0]);
    var i = 0, best = Infinity;
    for (var k = 0; k < t.length; k++) { var d = Math.abs(t[k] - sec); if (d < best) { best = d; i = k; } }
    var x = view.X(t[i]), y = view.Y(view.h[i]);
    var cross = $('.cross', chart), dot = $('.dot', chart), tip = $('.tip', chart);
    cross.style.left = x + '%'; cross.hidden = false;
    dot.style.left = x + '%'; dot.style.top = y + '%'; dot.hidden = false;
    tip.innerHTML = '';
    tip.appendChild(document.createTextNode(price(view.h[i])));
    tip.appendChild(el('span', 't', (t[i] > 1e9 ? fullFmt.format(new Date(t[i] * 1000)) : '')));
    tip.style.left = Math.max(12, Math.min(88, x)) + '%';
    tip.hidden = false;
  }
  function unhover() {
    ['.cross', '.dot', '.tip'].forEach(function (s) { $(s, chart).hidden = true; });
  }
  chart.addEventListener('pointermove', hover);
  chart.addEventListener('pointerdown', hover);
  chart.addEventListener('pointerleave', unhover);

  // ---------- Stats ----------
  // Volatility is measured from the last 24 hours of the chart (nothing hidden):
  // the typical size of a 5-minute move, scaled up to a day.
  function volatility(h) {
    var r = [];
    // Under 3.00 prices move in Polygons (and can cross zero), so measure those moves against 3.00.
    for (var i = 1; i < h.length; i++) {
      r.push(h[i - 1] >= 3 && h[i] > 0 ? Math.log(h[i] / h[i - 1]) : (h[i] - h[i - 1]) / Math.max(3, Math.abs(h[i - 1])));
    }
    if (r.length < 2) return 0;
    var mean = r.reduce(function (a, b) { return a + b; }, 0) / r.length;
    var v = r.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / (r.length - 1);
    return Math.sqrt(v * 216) * 100;
  }
  function volLabel(v) {
    return v < 4 ? ['CALM', 1] : v < 8 ? ['STEADY', 2] : v < 14 ? ['LIVELY', 3] : v < 25 ? ['WILD', 4] : ['EXTREME', 5];
  }

  function stat(k, v, s, extra) {
    var d = el('div', 'stat');
    d.appendChild(el('div', 'k', k));
    var vv = el('div', 'v', v);
    d.appendChild(vv);
    if (extra) d.appendChild(extra);
    if (s) d.appendChild(el('div', 's', s));
    return d;
  }

  function drawStats(c, data) {
    var box = $('.stats', top);
    box.innerHTML = '';
    var h = c.history || [c.price];
    var v = volatility(h), vl = volLabel(v);
    var meter = el('div', 'meter' + (vl[1] >= 4 ? ' hot' : ''));
    for (var i = 1; i <= 5; i++) meter.appendChild(el('i', i <= vl[1] ? 'on' : ''));
    box.appendChild(stat('24H HIGH', price(Math.max.apply(null, h))));
    box.appendChild(stat('24H LOW', price(Math.min.apply(null, h))));
    box.appendChild(stat('VOLATILITY', vl[0], '≈' + v.toFixed(1) + '% a day', meter));
    var y = c.yield || 0;
    var rate = typeof c.divRate === 'number' ? c.divRate : (c.divSuspendedUntil ? 0 : 1);
    var eff = y * rate;
    var divLine = c.status === 'bankrupt' ? 'None · the company is bankrupt'
      : !y ? 'No dividend'
      : rate === 0 ? 'Suspended · board review ' + (c.divReviewAt ? clockFmt.format(new Date(c.divReviewAt)) : 'soon')
      : price(c.price * eff) + ' per share per day' +
        (rate > 1.25 ? ' · boosted to ' + Math.round(rate * 100) + '%' + (c.divBoostUntil ? ' until ' + clockFmt.format(new Date(c.divBoostUntil)) : '')
          : rate !== 1 ? ' · ' + (rate < 1 ? 'cut' : 'raised') + ' to ' + Math.round(rate * 100) + '%' : '');
    box.appendChild(stat('DIVIDEND', y ? (eff * 100).toFixed(2).replace(/\.?0+$/, '') + '%' : '--', divLine));
    // the company's own treasury: what pays the dividend (free money, after dividends already owed)
    if (!PLAYER && typeof c.treasury === 'number') box.appendChild(stat('TREASURY', '⬡' + Math.max(0, Math.round(c.treasury)).toLocaleString('en-US'), c.treasury < 0 ? 'Owes more than it holds' : 'Pays the dividend'));
  }

  // ---------- Goal ----------
  var goalTimer = null;
  function drawGoal(c) {
    var card = $('.goal-card', top), side = $('.goal-side', top);
    clearInterval(goalTimer);
    card.innerHTML = '';
    if (c.status === 'bankrupt' && c.bankrupt) {
      // Bankrupt: no goals. Show the bailout appeal (or the next one) and the climb back to the surface.
      var b = c.bankrupt;
      card.className = 'goal-card bankrupt';
      card.appendChild(el('div', 'goal-text', c.name + ' is bankrupt. Every share was wiped. No goals until it is rescued or climbs back above 1.00.'));
      var bclock = el('div', 'goal-clock');
      card.appendChild(bclock);
      var label = el('div', 'goal-meta');
      label.appendChild(el('span', null, b.verdictAt ? 'TODD is ruling on bailout appeal #' + b.appeals : 'Next bailout appeal to TODD'));
      label.appendChild(el('span', null, 'Bankrupt since ' + fullFmt.format(new Date(b.since))));
      card.appendChild(label);
      var sbar = el('div', 'goal-bar'), sfill = el('span');
      sfill.style.width = Math.min(100, ((b.swim || 0) / 12) * 100) + '%';
      sbar.appendChild(sfill);
      card.appendChild(sbar);
      card.appendChild(el('div', 'goal-meta', b.swim ? 'Above 1.00 for ' + (b.swim * 5) + ' of 60 minutes. Stay up there and it is free.' : 'Climb above 1.00 and hold it for an hour to escape on its own.'));
      var target = Date.parse(b.verdictAt || b.nextAppealAt);
      var tickB = function () {
        var left = target - Date.now();
        bclock.textContent = left > 0 ? countdown(left) : (b.verdictAt ? 'VERDICT SOON' : 'APPEAL SOON');
      };
      tickB();
      goalTimer = setInterval(tickB, 1000);
      side.textContent = 'Bailout approved: trading restarts · Denied: it sinks deeper';
      return;
    }
    if (c.goal && c.goal.text) {
      card.className = 'goal-card';
      card.appendChild(el('div', 'goal-text', c.goal.text));
      var clock = el('div', 'goal-clock');
      var bar = el('div', 'goal-bar'), fill = el('span');
      bar.appendChild(fill);
      var meta = el('div', 'goal-meta');
      var dl = Date.parse(c.goal.deadline);
      var ann = (c.newsLog || []).filter(function (n) { return n.type === 'goal' && n.headline === c.goal.text; })[0];
      var t0 = ann ? Date.parse(ann.time) : dl - 12 * 3600000;
      meta.appendChild(el('span', null, 'Announced ' + (ann ? ago(ann.time) : '')));
      meta.appendChild(el('span', null, 'Deadline ' + fullFmt.format(new Date(dl))));
      card.appendChild(clock);
      card.appendChild(bar);
      card.appendChild(meta);
      var tickClock = function () {
        var left = dl - Date.now();
        clock.textContent = left > 0 ? countdown(left) : 'RESULT SOON';
        fill.style.width = Math.max(0, Math.min(100, ((Date.now() - t0) / (dl - t0)) * 100)) + '%';
      };
      tickClock();
      goalTimer = setInterval(tickClock, 1000);
      side.textContent = 'Hit it: stock jumps · Miss it: stock drops';
    } else {
      card.className = 'goal-card idle';
      card.appendChild(el('div', 'goal-text', 'No active goal.'));
      if (c.nextGoalAt) card.appendChild(el('div', 'goal-meta', 'Next announcement expected around ' + fullFmt.format(new Date(c.nextGoalAt)) + '.'));
      side.textContent = '';
    }
  }

  // ---------- News ----------
  function drawNews(c, data) {
    if (!bottom) return;
    var tl = $('.tl', bottom);
    var list = Array.isArray(c.newsLog) ? c.newsLog : (data.news || []).filter(function (n) { return n.id === ticker; });
    tl.innerHTML = '';
    $('.news-count', bottom).textContent = list.length ? list.length + ' latest' : '';
    if (!list.length) { tl.appendChild(el('p', 'empty', PLAYER ? 'No news yet. Investments, upgrades and big moments will show up here.' : 'No news yet. Goals, rumors and breaking stories will show up here.')); return; }
    list.forEach(function (n) {
      var kd = kindOf(n);
      var item = el('div', 'tl-item ' + kd.tone);
      var head = el('div', 'tl-head');
      head.appendChild(el('span', 'tl-kind', kd.label));
      var when = el('span', null, ago(n.time));
      when.title = fullFmt.format(new Date(n.time));
      head.appendChild(when);
      item.appendChild(head);
      item.appendChild(el('div', 'tl-text', n.headline || ''));
      if (typeof n.move === 'number') {
        item.appendChild(el('div', 'tl-move ' + (n.move >= 0 ? 'up' : 'down'), pct(n.move) + (n.type === 'rumor' ? ' on the whispers' : ' on the news')));
      } else if (n.deadline) {
        item.appendChild(el('div', 'tl-move muted', 'Deadline ' + fullFmt.format(new Date(n.deadline))));
      }
      var r = typeof n.divRate === 'number' ? Math.round(n.divRate * 100) + '%' : '';
      var DIV = {
        bonus: ['up', '🎉 Bonus dividend paid'],
        boosted: ['up', '🎉 Bonus dividend paid, dividend boosted to ' + r],
        restored: ['up', n.type === 'success' ? '🎉 Bonus dividend paid, dividend back to 100%' : '💸 Dividend back to 100%'],
        special: ['up', '💰 Special dividend: ' + n.divDays + ' day' + (n.divDays > 1 ? 's' : '') + "' worth"],
        cut: ['down', '✂️ Dividend cut to ' + r],
        suspended: ['down', n.divRate === undefined ? '💸 Dividend suspended for 24 hours' : '💸 Dividend suspended']
      };
      if (n.type !== 'dividend' && DIV[n.dividend]) item.appendChild(el('div', 'tl-move ' + DIV[n.dividend][0], DIV[n.dividend][1]));
      if (n.type === 'dividend' && typeof n.from === 'number') {
        item.appendChild(el('div', 'tl-move ' + (n.divRate > n.from ? 'up' : 'down'), Math.round(n.from * 100) + '% → ' + r));
      }
      tl.appendChild(item);
    });
  }

  function drawPeers(data) {
    if (!bottom) return;
    var box = $('.peers', bottom);
    box.innerHTML = '';
    data.companies.forEach(function (o) {
      if (o.id === ticker) return;
      var a = el('a', 'peer');
      a.href = PLAYER ? '/rend-conomy/exchange/co/?t=' + encodeURIComponent(o.id) : '/rend-conomy/' + String(o.id).toLowerCase() + '/';
      var tt = el('div', 'pt');
      tt.appendChild(el('span', null, o.id));
      tt.appendChild(el('span', o.change >= 0 ? 'up' : 'down', pct(o.change)));
      a.appendChild(tt);
      a.appendChild(el('div', 'pn', o.name));
      a.appendChild(el('div', 'pp', price(o.price)));
      var h = o.history || [];
      var min = Math.min.apply(null, h), max = Math.max.apply(null, h), r = max - min || 1;
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'spark' + (o.change >= 0 ? '' : ' down'));
      svg.setAttribute('viewBox', '0 0 100 26');
      svg.setAttribute('preserveAspectRatio', 'none');
      var pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      pl.setAttribute('points', h.map(function (v, i) { return (i / Math.max(1, h.length - 1) * 100).toFixed(1) + ',' + (24 - (v - min) / r * 22).toFixed(1); }).join(' '));
      svg.appendChild(pl);
      a.appendChild(svg);
      box.appendChild(a);
    });
  }

  // ---------- Header ----------
  function drawHead(c, data) {
    var head = $('.co-head', top);
    var up = c.change >= 0;
    head.classList.toggle('is-down', !up);
    document.title = c.name + ' (' + c.id + ') | Rend-Conomy';
    $('.co-badge', top).textContent = c.id;
    $('.co-name', top).textContent = c.name;
    $('.co-desc', top).textContent = c.description || '';
    $('.co-desc', top).hidden = !c.description;
    var num = $('.co-num', top);
    num.textContent = money(c.price); // the label beside it carries the ⬡
    if (lastPrice !== null && lastPrice !== c.price) {
      num.classList.remove('co-tick'); void num.offsetWidth; num.classList.add('co-tick');
    }
    lastPrice = c.price;
    var pill = $('.co-pill', top);
    pill.textContent = pct(c.change) + ' 24h';
    pill.className = 'co-pill ' + (up ? 'up' : 'down');

    var chips = $('.co-chips', top);
    chips.innerHTML = '';
    if (PLAYER) { playerHead(c, data, chips); return; }
    var m = data.market || { status: 'open' };
    var st = el('span', 'tag' + (m.status === 'open' ? ' live' : m.status === 'closed' ? ' off' : ''),
      m.status === 'after-hours' ? 'AFTER HOURS' : m.status === 'closed' ? 'CLOSED' : 'MARKET OPEN');
    chips.appendChild(st);
    if (m.halted) chips.appendChild(el('span', 'tag bk', 'TRADING HALTED'));
    if (data.crash && data.crash.phase === 'crash') chips.appendChild(el('span', 'tag bk', 'MARKET CRASH'));
    if (c.status === 'bankrupt') chips.appendChild(el('span', 'tag bk', 'BANKRUPT'));
    else if (c.status === 'distressed') chips.appendChild(el('span', 'tag brink', 'DISTRESSED'));
    head.classList.toggle('is-bankrupt', c.status === 'bankrupt');
    if (c.goal && c.goal.text) chips.appendChild(el('span', 'tag', 'GOAL ACTIVE'));
    var dr = typeof c.divRate === 'number' ? c.divRate : (c.divSuspendedUntil ? 0 : 1);
    if (c.yield && dr === 0) chips.appendChild(el('span', 'tag off', 'DIVIDEND SUSPENDED'));
    else if (c.yield && dr < 1) chips.appendChild(el('span', 'tag off', 'DIVIDEND CUT ' + Math.round(dr * 100) + '%'));
    else if (c.yield && dr > 1.25) chips.appendChild(el('span', 'tag live', 'DIVIDEND BOOSTED'));

    $('.co-sub', top).textContent = data.updated ? 'Updated ' + ago(data.updated) + ' · prices are fictional' : '';
  }

  function show(data) {
    var c = (data.companies || []).filter(function (x) { return x.id === ticker; })[0];
    if (!c) {
      $('.co-note', top).textContent = PLAYER ? '' : 'This company is not on the market right now.';
      if (PLAYER) gone(data);
      return;
    }
    last = { c: c, data: data };
    drawHead(c, data);
    var trading = !PLAYER || c.status === 'public';
    $('.co-chart-wrap', top).hidden = !trading;
    $('[aria-label="Price chart"] .section-head', top).hidden = !trading;
    $('.stats', top).hidden = !trading;
    if (trading) { drawChart(c); drawStats(c, data); }
    if (PLAYER) { drawFacts(c, data); ownerEditor(c, data); } else { drawGoal(c); drawTreasury(c); }
    drawNews(c, data);
    drawPeers(data);
    if (PLAYER) {
      $('.co-trade', bottom).hidden = !trading;
      $('.co-private', bottom).hidden = trading;
      $('.co-note', top).textContent = c.raw.strikes > 0
        ? (trading ? 'This company missed its upkeep. Each missed day knocks the share price down, and a share price of zero closes it.' : 'This company missed its upkeep. Three missed days in a row and it closes.')
        : trading ? 'Shaded stretches are after hours (9 PM to 3 AM Eastern), when prices only drift.' : '';
    } else $('.co-note', top).textContent = 'Shaded stretches are after hours (9 PM to 3 AM Eastern), when prices only drift.';
  }

  // ---------- House treasuries: the last day of the treasury, with the CEO's moves marked ----------
  function drawTreasury(c) {
    var sec = $('.co-treasury', top);
    if (!sec) return;
    var th = Array.isArray(c.treasuryHistory) ? c.treasuryHistory : [];
    sec.hidden = th.length < 2;
    if (th.length < 2) return;
    var times = (c.times || []).slice(-th.length);
    var lo = Math.min.apply(null, th), hi = Math.max.apply(null, th);
    var pad = (hi - lo) * 0.12 || hi * 0.05 || 1;
    lo = Math.max(0, lo - pad); hi += pad;
    var X = function (i) { return (i / (th.length - 1)) * 100; };
    var Y = function (v) { return 100 - ((v - lo) / (hi - lo)) * 100; };
    var pts = th.map(function (v, i) { return X(i).toFixed(2) + ',' + Y(v).toFixed(2); });
    $('.tr-chart .line', sec).setAttribute('points', pts.join(' '));
    $('.tr-chart .area', sec).setAttribute('points', '0,100 ' + pts.join(' ') + ' 100,100');
    var first = th[0], now = th[th.length - 1], ch = first ? (now - first) / first * 100 : 0;
    var side = $('.tr-side', sec);
    side.textContent = amt(now) + ' ';
    side.appendChild(el('span', ch >= 0 ? 'up' : 'down', pct(ch) + ' today'));
    var marks = $('.tr-marks', sec);
    marks.innerHTML = '';
    if (times.length !== th.length) return;
    var t0 = times[0], t1 = times[times.length - 1];
    (c.newsLog || []).forEach(function (n) {
      if (!n.ceo) return;
      var t = Date.parse(n.time) / 1000;
      if (!(t >= t0 && t <= t1)) return;
      var i = 0;
      while (i < times.length - 1 && times[i + 1] <= t) i++;
      var m = el('span', 'tr-mark ' + (n.ceo === 'invest' ? 'up' : 'down'), n.ceo === 'invest' ? '▲' : '▼');
      m.style.left = X(i) + '%';
      m.style.top = Y(th[Math.min(th.length - 1, i + 1)]) + '%';
      m.title = n.headline;
      marks.appendChild(m);
    });
  }

  // ---------- Player companies (the Exchange) ----------
  var LEVELS = [];
  var amt = function (n) { return '⬡ ' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var day = function (iso) { return iso ? new Date(iso).toLocaleDateString([], { dateStyle: 'medium' }) : '--'; };
  var escHtml = function (x) { return String(x).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); };

  /** player-companies.json, shaped like the market's prices so the rest of the page draws it the same way */
  function shape(d) {
    LEVELS = d.levels || LEVELS;
    var updated = typeof d.updated === 'number' ? d.updated : Date.parse(d.updated) || Date.now();
    var end = Math.floor(updated / 1000);
    return {
      updated: new Date(updated).toISOString(),
      closed: d.closed || [], rules: d.rules || {},
      companies: (d.companies || []).map(function (c) {
        var h = (c.fullHistory && c.fullHistory.length ? c.fullHistory : c.history) || [];
        return {
          id: c.ticker, name: c.name, status: c.status === 'public' ? 'public' : 'private',
          price: c.price || 0, change: c.change || 0, history: h,
          times: h.map(function (_, i) { return end - (h.length - 1 - i) * 300; }),   // a price every 5 minutes, the newest just now
          yield: c.divRate || 0, divRate: c.divRate ? 1 : 0, fair: c.fair, treasury: c.treasury,
          newsLog: (c.news || []).map(function (n) { return { type: n.kind, headline: n.headline, time: n.time, move: typeof n.move === 'number' ? n.move : undefined }; }),
          raw: c
        };
      }).filter(function (c) { return c.status === 'public' || c.id === ticker; })   // other companies: the public ones
    };
  }

  function playerHead(c, data, chips) {
    var raw = c.raw, pub = c.status === 'public';
    document.title = c.name + ' (' + c.id + ') | The Exchange | Render Productions';
    var desc = $('.co-desc', top);
    desc.hidden = false; desc.innerHTML = '';
    desc.appendChild(document.createTextNode('Run by '));
    if (raw.ownerId) { var a = el('a', null, raw.owner); a.href = '/profile/?id=' + encodeURIComponent(raw.ownerId); desc.appendChild(a); }
    else desc.appendChild(document.createTextNode(raw.owner));
    desc.appendChild(document.createTextNode(' · a ' + raw.levelName));
    $('.co-quote', top).hidden = !pub;
    chips.appendChild(el('span', 'tag' + (pub ? ' live' : ''), pub ? 'PUBLIC' : 'PRIVATE'));
    chips.appendChild(el('span', 'tag', String(raw.levelName).toUpperCase()));
    if (raw.strikes > 0) chips.appendChild(el('span', 'tag bk', 'BEHIND ON UPKEEP (' + raw.strikes + ')'));
    if (raw.debt > 0) chips.appendChild(el('span', 'tag bk', 'IN DEBT TO THE BANK'));
    if (raw.offeringLeft > 0) chips.appendChild(el('span', 'tag', 'IPO SHARES LEFT: ' + raw.offeringLeft));
    if (c.yield) chips.appendChild(el('span', 'tag live', 'PAYS DIVIDENDS'));
    $('.co-sub', top).textContent = 'Updated ' + ago(data.updated) + (pub ? ' · the price is live' : '');
  }

  /** The owner's description: everything escaped first, then **bold**, *italic*, `code`, paragraphs and - lists. */
  function blurbHtml(text) {
    var inl = function (t) {
      return escHtml(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>');
    };
    return String(text).split(/\n{2,}/).map(function (para) {
      var out = '', text = [], items = [];
      var flush = function () {
        if (text.length) out += '<p>' + text.map(inl).join('<br>') + '</p>';
        if (items.length) out += '<ul>' + items.map(function (l) { return '<li>' + inl(l) + '</li>'; }).join('') + '</ul>';
        text = []; items = [];
      };
      para.split('\n').forEach(function (l) {
        if (/^- /.test(l)) { if (text.length) { out += '<p>' + text.map(inl).join('<br>') + '</p>'; text = []; } items.push(l.slice(2)); }
        else { if (items.length) flush(); text.push(l); }
      });
      flush();
      return out;
    }).join('');
  }

  /** The owner's page color (the bot only accepts readable ones; checked again here). */
  function applyColor(hex) {
    var root = document.documentElement.style;
    if (!/^#[0-9a-f]{6}$/i.test(hex || '')) { ['--bright', '--accent-rgb', '--lime', '--dim'].forEach(function (k) { root.removeProperty(k); }); return; }
    var rgb = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); });
    var mix = function (f) { return 'rgb(' + rgb.map(function (v) { return Math.round(v * f); }).join(', ') + ')'; };
    root.setProperty('--bright', hex);
    root.setProperty('--accent-rgb', rgb.join(', '));
    root.setProperty('--lime', mix(0.85));
    root.setProperty('--dim', mix(0.55));
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', hex);
  }

  function drawFacts(c) {
    var raw = c.raw, pub = c.status === 'public';
    applyColor(raw.color);
    var bl = $('.co-blurb', top);
    bl.hidden = !raw.blurb;
    bl.innerHTML = raw.blurb ? blurbHtml(raw.blurb) : '';
    $('.co-founded', top).textContent = 'Founded ' + day(raw.founded) + (raw.ipo ? ' · public since ' + day(raw.ipo) : '');
    var box = $('.co-facts', top);
    box.innerHTML = '';
    box.appendChild(stat('TREASURY', amt(raw.treasury), 'Upkeep ' + amt(raw.upkeep) + ' a day'));
    box.appendChild(stat('WORTH', amt(raw.worth != null ? raw.worth : raw.treasury), 'Treasury + ' + amt(raw.levelValue || 0) + ' for its level'));
    if (raw.debt > 0) box.appendChild(stat('OWES THE BANK', amt(raw.debt), 'Half of its revenue goes to the debt until it is paid'));
    if (pub) {
      box.appendChild(stat('SHARE VALUE', raw.fair != null ? amt(raw.fair) : '--', 'Worth ÷ ' + (raw.totalShares || 1000) + ' shares; the price drifts toward it'));
      box.appendChild(stat('PUBLIC SHARES', (raw.available != null ? raw.available : '--') + ' / ' + (raw.float || 400), 'still available to buy'));
      var dr = Math.round((raw.divRate || 0) * 10000) / 100;
      box.appendChild(stat('DIVIDEND', dr ? dr + '% a day' : 'None', dr ? amt((c.price || 0) * dr / 100) + ' a share, every day the market is open' : 'The CEO sets it'));
    }
    box.appendChild(stat('STAFF', String(raw.employees), 'Pay ×' + (raw.payMult || 1).toFixed(2) + ' per shift'));
    if (raw.flavor && FLAVORS[raw.flavor]) box.appendChild(stat('SHIFTS', FLAVORS[raw.flavor][0], FLAVORS[raw.flavor][1]));
    var lad = $('.co-ladder', top);
    lad.innerHTML = '';
    LEVELS.forEach(function (l, i) { lad.appendChild(el('div', i + 1 < raw.level ? 'done' : i + 1 === raw.level ? 'here' : '', l.name)); });
    $('.co-lvl-side', top).textContent = 'Level ' + raw.level + ' of ' + (LEVELS.length || 5);
    var nx = $('.co-next', top);
    nx.innerHTML = '';
    if (raw.next) {
      var p = Math.max(0, Math.min(100, (raw.treasury / raw.next.cost) * 100));
      var bar = el('div', 'co-bar'), fill = el('i');
      fill.style.width = p.toFixed(1) + '%'; bar.appendChild(fill); nx.appendChild(bar);
      nx.appendChild(el('p', 'empty', 'Next: ' + raw.next.name + ' for ' + amt(raw.next.cost) + ' from the treasury (' + Math.floor(p) + '% there).'));
    } else nx.appendChild(el('p', 'empty', 'Top level. It doesn\u2019t get bigger than this.'));
  }

  // what a player company's staff do on a shift (the owner picks; the bot has the same list)
  var FLAVORS = { moderation: ['Moderation', 'mod queues, raids and ban appeals'], kitchen: ['Kitchen', 'orders, plating and rush hour'],
    construction: ['Construction', 'build steps, bricks and measuring'], accounting: ['Accounting', 'sums, audits and fraud'],
    playtesting: ['Playtesting', 'glitches, patch notes and speedruns'], mix: ['A bit of everything', 'a different kind of task every shift'] };

  /**
   * The owner, logged in, gets their tools here (the bot checks it's really them on every action): Edit page opens
   * the editor (it isn't always open), and Invest, Pay yourself, Dividend, Staff, Upgrade and Go public run the same
   * commands as the buttons on r!company in Discord.
   */
  var toolsBuilt = false, rules = {};
  function ownerEditor(c, data) {
    var sec = $('.co-edit', top), raw = c.raw;
    if (data && data.rules) rules = data.rules;
    var me = window.RV && RV.me && RV.me();
    if (!sec || !me || !raw.ownerId || String(me.id) !== String(raw.ownerId)) { if (sec) sec.hidden = true; return; }
    sec.hidden = false;
    if (toolsBuilt) return;   // keep what they're typing through the page's refreshes
    toolsBuilt = true;
    var pub = c.status === 'public';
    var tools = [['edit', '📝 Edit page'], ['invest', '💰 Invest'], ['salary', '💸 Pay yourself']];
    if (pub) tools.push(['div', '📈 Dividend']);
    tools.push(['announce', '📣 Announce']);
    tools.push(['staff', '👷 Staff']);
    if (raw.next) tools.push(['upgrade', '⬆️ Upgrade (' + amt(raw.next.cost) + ')']);
    if (!pub && raw.level >= (rules.ipoLevel || 3)) tools.push(['ipo', '🔔 Go public']);
    sec.innerHTML = '<div class="section-head"><h2>Run your company</h2><span>only you see this</span></div>' +
      '<div class="ot-row" role="toolbar" aria-label="Company tools">' + tools.map(function (t) { return '<button type="button" class="rv-b ot-b" data-tool="' + t[0] + '" aria-expanded="false">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="ce-row"><span class="tp-pick"></span></div>' +
      '<div class="ot-panel" hidden></div><div class="ot-out"></div>';
    if (RV.token()) RV.picker($('.tp-pick', sec));
    var panel = $('.ot-panel', sec), out = $('.ot-out', sec), open = null;
    var run = function (line, after) {
      if (!RV.token()) { RV.login(); return; }
      out.innerHTML = '<span class="rv-dim">Working…</span>';
      RV.run(line).then(function (r) { out.innerHTML = ''; var box = document.createElement('div'); out.appendChild(box); RV.show(box, line, r); if (after) after(); })
        .catch(function (e) { out.innerHTML = e.message === 'login' ? 'Your login ran out. <a href="#" onclick="RV.login();return false">Log in again</a>.' : escHtml(e.message); });
    };
    var close = function () {
      open = null; panel.hidden = true; panel.innerHTML = '';
      Array.prototype.forEach.call(sec.querySelectorAll('.ot-b'), function (b) { b.setAttribute('aria-expanded', 'false'); b.classList.remove('on'); });
    };
    var amountTool = function (label, hint, line) {
      panel.innerHTML = '<label class="ce-lbl" for="ot-amt">' + label + '</label><div class="ce-row"><input id="ot-amt" class="ce-hex" inputmode="decimal" placeholder="1,000" style="width:10rem"><button type="button" class="rv-b success ot-go">Go</button><span class="rv-dim">' + hint + '</span></div>';
      var inp = $('#ot-amt', panel); inp.focus();
      var go = function () { var v = inp.value.trim(); if (v) run(line + ' ' + v); };
      $('.ot-go', panel).onclick = go;
      inp.onkeydown = function (e) { if (e.key === 'Enter') go(); };
    };
    var confirmTool = function (text, label, line) {
      panel.innerHTML = '<p>' + text + '</p><div class="ce-row"><button type="button" class="rv-b success ot-go">' + label + '</button><button type="button" class="rv-b ot-no">Cancel</button></div>';
      $('.ot-go', panel).onclick = function () { run(line, close); };
      $('.ot-no', panel).onclick = close;
    };
    var show = {
      edit: function () { buildEditor(panel, c, close); },
      invest: function () { amountTool('How much from your wallet?', 'The treasury has ' + amt(raw.treasury) + '.', 'invest'); },
      salary: function () { amountTool('How much to pay yourself? (or max)', 'Up to 10% of the treasury a day.', 'salary'); },
      div: function () {
        var held = (raw.float || 400) - (raw.available || 0), price = c.price || raw.price || 0, now = Math.round((raw.divRate || 0) * 10000) / 100;
        var opts = [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3].map(function (p) {
          var perDay = held * price * p / 100, days = perDay ? Math.floor(raw.treasury / perDay) : 0;
          var txt = p === 0 ? 'None' : p + '% a day: ' + amt(price * p / 100) + ' a share, ' + amt(perDay) + ' a day' + (perDay > raw.treasury ? ' (more than the treasury holds)' : ', about ' + days + ' days from the treasury');
          return '<option value="' + p + '"' + (p === now ? ' selected' : '') + '>' + txt + '</option>';
        }).join('');
        panel.innerHTML = '<label class="ce-lbl" for="ot-div">Paid to shareholders every day</label><div class="ce-row"><select id="ot-div" class="ce-hex" style="width:auto">' + opts + '</select><button type="button" class="rv-b success ot-go">Set it</button></div>' +
          '<p class="rv-dim">A share of the price, from the treasury, while the market is open. If the treasury can\u2019t cover a day, dividends pause. Right now: ' + (now ? now + '% a day' : 'none') + '.</p>';
        $('.ot-go', panel).onclick = function () { run('payout ' + $('#ot-div', panel).value); };
      },
      staff: function () {
        panel.innerHTML = '<div class="ce-row"><button type="button" class="rv-b success ot-hire">Hire someone</button><button type="button" class="rv-b ot-list">See your staff</button></div>' +
          '<label class="ce-lbl" for="ot-wage">Everyone\u2019s daily wage</label><div class="ce-row"><input id="ot-wage" class="ce-hex" inputmode="decimal" placeholder="50" style="width:8rem"><button type="button" class="rv-b ot-wage">Set wages</button><span class="rv-dim">Underpaid workers strike, then quit.</span></div>';
        $('.ot-hire', panel).onclick = function () { run('company hire'); };
        $('.ot-list', panel).onclick = function () { run('company staff'); };
        $('.ot-wage', panel).onclick = function () { var v = $('#ot-wage', panel).value.trim(); if (v) run('company wage all ' + v); };
        run('company staff');
      },
      announce: function () {
        panel.innerHTML = '<label class="ce-lbl" for="ot-ann">Your announcement</label><textarea id="ot-ann" class="ot-ann" maxlength="280" rows="3" placeholder="' + escHtml(c.name) + ' is hiring! Shifts pay 1.5x this week."></textarea>' +
          '<div class="ce-row"><button type="button" class="rv-b success ot-go">Announce it</button><span class="rv-dim ot-count">0 / 280 · goes on this page, to the market news and to your shareholders, one every 4 hours</span></div>';
        var ta = $('#ot-ann', panel); ta.focus();
        ta.oninput = function () { $('.ot-count', panel).textContent = ta.value.length + ' / 280 · goes on this page, to the market news and to your shareholders, one every 4 hours'; };
        $('.ot-go', panel).onclick = function () { var v = ta.value.trim().replace(/\s*\n+\s*/g, ' '); if (v) run('company announce ' + v, close); };
      },
      upgrade: function () { confirmTool('Upgrade to <b>' + escHtml(raw.next.name) + '</b> for <b>' + amt(raw.next.cost) + '</b> from the treasury (it has ' + amt(raw.treasury) + ')?', 'Yes, upgrade', 'upgrade'); },
      ipo: function () { confirmTool('Take ' + escHtml(c.name) + ' public for <b>' + amt(rules.listingFee || 0) + '</b>? Anyone can buy its shares after, and you can pay dividends.', 'Yes, go public', 'ipo'); }
    };
    Array.prototype.forEach.call(sec.querySelectorAll('.ot-b'), function (b) {
      b.onclick = function () {
        var t = b.getAttribute('data-tool');
        if (open === t) { close(); return; }   // pressing it again closes it
        close(); open = t; panel.hidden = false; out.innerHTML = '';
        b.setAttribute('aria-expanded', 'true'); b.classList.add('on');
        show[t]();
      };
    });
  }

  /** The page editor: description, color and shift flavor, with a live preview. */
  function buildEditor(sec, c, done) {
    var raw = c.raw;
    var start = raw.color || '#3ddc84';
    sec.innerHTML = '<div class="ce-grid"><div><label class="ce-lbl" for="ce-text">Description</label>' +
      '<textarea id="ce-text" maxlength="500" rows="7" placeholder="What does ' + escHtml(c.name) + ' do? **bold**, *italic*, `code`, a blank line for a new paragraph, - for a list."></textarea>' +
      '<div class="ce-row"><span class="ce-count"></span></div>' +
      '<label class="ce-lbl">Page color</label><div class="ce-row"><input type="color" class="ce-pick"><input type="text" class="ce-hex" maxlength="7" spellcheck="false"><button type="button" class="rv-b ce-reset">Exchange green</button><span class="ce-warn"></span></div>' +
      '<label class="ce-lbl" for="ce-flavor">Shifts</label><div class="ce-row"><select id="ce-flavor" class="ce-hex" style="width:auto"><option value="">(not picked)</option>' +
        Object.keys(FLAVORS).map(function (k) { return '<option value="' + k + '">' + FLAVORS[k][0] + ': ' + FLAVORS[k][1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="ce-row"><button type="button" class="rv-b success ce-save">Save</button><button type="button" class="rv-b ce-cancel">Cancel</button></div><div class="ce-out"></div></div>' +
      '<div><span class="ce-lbl">Preview</span><div class="prose ce-prev"></div></div></div>';
    var ta = $('#ce-text', sec), pick = $('.ce-pick', sec), hex = $('.ce-hex', sec), prev = $('.ce-prev', sec), warn = $('.ce-warn', sec), out = $('.ce-out', sec);
    ta.value = raw.blurb || '';
    var fl = $('#ce-flavor', sec); fl.value = raw.flavor || '';
    pick.value = start; hex.value = raw.color || '';
    // the same readability test as the bot: contrast of at least 4.5 on the darkest page background
    var lum = function (h) { return [1, 3, 5].map(function (i) { var v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce(function (s, v, i) { return s + v * [0.2126, 0.7152, 0.0722][i]; }, 0); };
    var readable = function (h) { return (lum(h) + 0.05) / (lum('#05070b') + 0.05) >= 4.5; };
    var colorNow = function () { var v = hex.value.trim().toLowerCase(); if (/^[0-9a-f]{6}$/.test(v)) v = '#' + v; return /^#[0-9a-f]{6}$/.test(v) ? v : ''; };
    var draw = function () {
      prev.innerHTML = ta.value.trim() ? blurbHtml(ta.value.trim()) : '<p class="empty">No description.</p>';
      $('.ce-count', sec).textContent = ta.value.length + ' / 500';
      var col = colorNow();
      warn.textContent = col && !readable(col) ? 'Too dark to read: pick a lighter shade.' : hex.value && !col ? 'Use a hex color like #ff9f1c.' : '';
      applyColor(col && readable(col) ? col : raw.color);
    };
    ta.oninput = draw;
    pick.oninput = function () { hex.value = pick.value; draw(); };
    hex.oninput = function () { var col = colorNow(); if (col) pick.value = col; draw(); };
    $('.ce-reset', sec).onclick = function () { hex.value = ''; pick.value = '#3ddc84'; draw(); };
    $('.ce-cancel', sec).onclick = function () { applyColor(raw.color); done(); };
    $('.ce-save', sec).onclick = function () {
      if (!RV.token()) { RV.login(); return; }
      var col = colorNow();
      if (hex.value && (!col || !readable(col))) { out.textContent = warn.textContent; return; }
      var text = ta.value.trim();
      var jobs = [];
      if (text !== (raw.blurb || '')) jobs.push('company describe ' + (text || 'reset'));
      if ((col || '') !== (raw.color || '')) jobs.push('company color ' + (col || 'reset'));
      if (fl.value && fl.value !== (raw.flavor || '')) jobs.push('company flavor ' + fl.value);
      if (!jobs.length) { out.textContent = 'Nothing changed.'; return; }
      out.innerHTML = '<span class="rv-dim">Saving…</span>';
      var run = function (i) {
        if (i >= jobs.length) { out.insertAdjacentHTML('beforeend', '<p class="rv-dim">Saved. The page shows it for everyone within a few minutes.</p>'); raw.blurb = text || null; raw.color = col || null; raw.flavor = fl.value || raw.flavor; return; }
        RV.run(jobs[i]).then(function (r) {
          if (i === 0) out.innerHTML = '';
          var box = document.createElement('div'); out.appendChild(box); RV.show(box, jobs[i], r);
          run(i + 1);
        }).catch(function (e) { out.innerHTML = e.message === 'login' ? 'Your login ran out. <a href="#" onclick="RV.login();return false">Log in again</a>.' : escHtml(e.message); });
      };
      run(0);
    };
    draw();
  }

  /** A ticker that isn't open: closed recently, or never existed. */
  function gone(data) {
    var dead = (data.closed || []).filter(function (x) { return x.ticker === ticker; })[0];
    $('.co-name', top).textContent = !ticker ? 'No company picked' : dead ? dead.name : 'Not on the Exchange';
    $('.co-badge', top).textContent = ticker || '--';
    $('.co-quote', top).hidden = true;
    var chartSec = top.querySelector('[aria-label="Price chart"]'); if (chartSec) chartSec.hidden = true;
    var desc = $('.co-desc', top);
    desc.hidden = false;
    desc.innerHTML = !ticker ? 'Pick one from <a href="/rend-conomy/exchange/">the Exchange</a>.'
      : dead ? 'Closed ' + day(dead.died) + '. ' + (dead.cause ? escHtml(dead.cause) : '')
      : 'No open company has the ticker ' + ticker + '. It may have closed or never existed.';
    if (dead) $('.co-chips', top).innerHTML = '<span class="tag off">CLOSED</span>';
    var sec = top.querySelector('[aria-label="The company"]'); if (sec) sec.hidden = true;
    if (bottom) bottom.hidden = true;
  }

  // ---- Trading from the page (Connections pt. 2): through RendConomy, as you, in your server ----
  function tradePanel() {
    var box = bottom && bottom.querySelector('.tp');
    if (!box || !window.RV) return;
    var css = document.createElement('style');
    css.textContent = '.tp{margin-bottom:1rem}.tp-row{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;margin:.4rem 0}.tp input{width:90px;font:inherit;color:var(--bright);background:var(--bg);border:1px solid var(--line-strong);padding:.4rem .5rem}.tp-out{margin-top:.7rem}.tp-live{color:var(--grey);font-size:.9em}.tp-live b{color:var(--bright)}';
    document.head.appendChild(css);
    if (!RV.me() || !RV.token()) {
      box.innerHTML = '<p>Trade ' + ticker + ' right here: log in with Discord and pick your server.</p><button type="button" class="btn">Log in to trade</button>';
      box.querySelector('button').onclick = RV.login;
      return;
    }
    box.innerHTML = '<div class="tp-row"><span class="tp-pick"></span><span class="tp-live">Live: ⬡<b class="tp-px">--</b></span></div>' +
      '<div class="tp-row"><label>Shares <input class="tp-q" type="number" min="1" value="5"></label>' +
      '<button type="button" class="rv-b success" data-a="buy">Buy</button><button type="button" class="rv-b danger" data-a="sell">Sell</button><button type="button" class="rv-b" data-a="all">Sell all</button><button type="button" class="rv-b" data-a="mine">My shares</button></div>' +
      '<div class="tp-out"></div>';
    RV.picker(box.querySelector('.tp-pick'));
    var out = box.querySelector('.tp-out');
    box.querySelectorAll('[data-a]').forEach(function (b) {
      b.onclick = function () {
        var q = Math.max(1, Math.floor(Number(box.querySelector('.tp-q').value) || 1)), a = b.dataset.a;
        var line = a === 'all' ? 'sell ' + ticker + ' all' : a === 'mine' ? 'balance' : a + ' ' + ticker + ' ' + q;
        out.innerHTML = '<span class="rv-dim">…</span>';
        RV.run(line).then(function (r) { RV.show(out, line, r); }).catch(function (e) { out.innerHTML = e.message === 'login' ? 'Your login ran out. <a href="#" onclick="RV.login();return false">Log in again</a>.' : RV.esc(e.message); });
      };
    });
  }
  // The live feed (every 20 seconds): the price at the top and in the trade box follow it
  function liveFeed() {
    if (!window.RV) return;
    RV.live(function (f) {
      var pl = PLAYER && f.players && f.players[ticker];
      var p = PLAYER ? (pl && pl.price) : f.prices && f.prices[ticker];
      if (p == null) return;
      if (PLAYER) { f = { changes: {} }; f.changes[ticker] = pl.change || 0; }
      var px = bottom && bottom.querySelector('.tp-px');
      if (px) px.textContent = Number(p).toFixed(2);
      var num = $('.co-num', top);
      if (num && last && Math.abs(Number(p) - last.c.price) > 1e-9) {
        num.textContent = money(Number(p));
        num.classList.remove('co-tick'); void num.offsetWidth; num.classList.add('co-tick');
        var ch = Number((f.changes || {})[ticker] || 0), pill = $('.co-pill', top);
        if (pill) { pill.textContent = pct(ch) + ' 24h'; pill.className = 'co-pill ' + (ch >= 0 ? 'up' : 'down'); }
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { tradePanel(); liveFeed(); });
  else setTimeout(function () { tradePanel(); liveFeed(); }, 0);

  // The bot publishes the market (and the Exchange) to the data branch.
  function fetchJson(url) {
    return fetch(url + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  function newestPrices() {
    return PLAYER ? fetchJson(PC_URL).then(shape)
      : fetchJson('https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io/data/prices.json');
  }

  function loadWeek() {
    return fetch(WEEK_URL + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (w) { if (w) { week = w; if (range > 24 && last) drawChart(last.c); } })
      .catch(function () {});
  }

  function load() {
    if (!PLAYER) loadWeek();
    newestPrices()
      .then(show)
      .catch(function () { $('.co-note', top).textContent = 'Live prices could not be loaded right now.'; })
      .then(function () { setTimeout(load, REFRESH_MS); });
  }
  load();
})();
