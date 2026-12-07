// The games page's live bits: the latest update's name, the market ticker, Render Face watching the pointer, and the
// dice that picks a game for you.
(function () {
  var $ = function (id) { return document.getElementById(id); };

  // the latest update, read from the patch notes page itself
  fetch('/patch-notes/', { cache: 'no-cache' }).then(function (r) { return r.text(); }).then(function (html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var a = doc.querySelector('article.log.release');
    if (!a) return;
    var h = a.querySelector('h2'), m = a.querySelector('.label span:not(.tag)');
    if (h) $('news-title').textContent = h.textContent.trim();
    $('news-date').textContent = (m ? m.textContent.trim() + ' · ' : '') + 'Read the notes →';
    $('news-title').closest('a').href = '/patch-notes/#' + a.id;
  }).catch(function () {});

  // the market, live from the bot (the five house companies)
  var hist = {};
  function spark(v) {
    if (v.length < 2) return '';
    var lo = Math.min.apply(null, v), hi = Math.max.apply(null, v), w = 100, h = 18;
    var pts = v.map(function (x, i) { return (i / (v.length - 1) * w).toFixed(1) + ',' + (hi === lo ? h / 2 : h - (x - lo) / (hi - lo) * (h - 2) - 1).toFixed(1); }).join(' ');
    return '<svg class="spark" viewBox="0 0 100 18" preserveAspectRatio="none"><polyline points="' + pts + '" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>';
  }
  function show(f) {
    if (!f || !f.prices) return;
    var ids = ['RRM', 'NACH', 'BLU', 'BNW', 'BSTG'].filter(function (k) { return f.prices[k] != null; });
    if (!ids.length) return;
    var st = f.market && f.market.status;
    if ($('rc-status')) { $('rc-status').textContent = f.market && f.market.open === false ? 'Market closed' : 'Market open'; }
    var dot = document.querySelector('.t-rc .dot'); if (dot) dot.classList.toggle('off', !!(f.market && f.market.open === false));
    var moved = {};
    $('tick').innerHTML = ids.map(function (k) {
      var p = Number(f.prices[k]), c = Number((f.changes || {})[k]) || 0;
      var prev = hist[k] && hist[k][hist[k].length - 1];
      if (prev != null && prev !== p) moved[k] = p > prev;
      (hist[k] = hist[k] || []).push(p); if (hist[k].length > 30) hist[k].shift();
      var cls = c > 0.0005 ? 'up' : c < -0.0005 ? 'down' : 'flat';
      return '<li data-k="' + k + '"><span class="sym">' + k + '</span><span class="' + cls + '">' + spark(hist[k]) + '</span><span class="chg ' + cls + '">' + (c > 0 ? '▲' : c < 0 ? '▼' : '') + (Math.abs(c * 100)).toFixed(1) + '%</span></li>';
    }).join('');
    if (window.LF) Object.keys(moved).forEach(function (k) { LF.flash(document.querySelector('#tick li[data-k="' + k + '"]'), moved[k]); });
    void st;
  }
  setTimeout(function () { if (!Object.keys(hist).length) { if (window.LF) LF.state($('tick'), 'offline', 'The bot\'s asleep. The market page has the last prices.'); else $('tick').innerHTML = '<li class="dim">The bot isn\'t answering right now.</li>'; } }, 12000);
  function start() { if (window.RV && RV.live) RV.live(show); else setTimeout(start, 300); }
  start();

  // Render Face's eyes follow the pointer
  var eyes = document.querySelector('.t-face .eyes'), face = document.querySelector('.t-face .face');
  if (eyes && face && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    window.addEventListener('pointermove', function (e) {
      var r = face.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      var d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 400);
      eyes.style.transform = 'translate(' + (dx / d * 9 * k).toFixed(1) + 'px,' + (dy / d * 7 * k).toFixed(1) + 'px)';
    }, { passive: true });
  }

  // roll for a game
  var roll = $('roll');
  if (roll) roll.addEventListener('click', function () {
    var games = [].slice.call(document.querySelectorAll('.bento a.tile[href^="/"]')).filter(function (a) { return !/patch-notes|rend-conomy\/$/.test(a.getAttribute('href')); });
    var pick = games[Math.floor(Math.random() * games.length)];
    roll.classList.add('rolling');
    roll.querySelector('b').textContent = '…';
    setTimeout(function () { roll.querySelector('b').textContent = pick.querySelector('h3').textContent + '!'; pick.focus(); }, 550);
    setTimeout(function () { location.href = pick.getAttribute('href'); }, 1300);
  });
})();
