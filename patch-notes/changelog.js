// The changelog's reading tools (Loose Ends): a filter for updates and patches, a search, a timeline down the side,
// counts on every entry, and older entries folded into cards. The notes themselves stay plain HTML in index.html
// (the bot reads them from there), so everything here is added on top and the page still reads without it.
// Dec 2026: the latest entry glows on top with how long ago it was, chips show only what was added, changed,
// fixed or removed, the months become big dividers, and the timeline lights the entry you're reading.
(function () {
  var arts = [].slice.call(document.querySelectorAll('article.log.release'));
  if (!arts.length) return;
  var OPEN = 6;
  var KINDS = ['added', 'changed', 'fixed', 'removed'];
  var TAGK = { NEW: 'added', CHANGED: 'changed', FIXED: 'fixed', REMOVED: 'removed' };
  var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var isPatch = function (t) { return /\bpatch\b/i.test(t); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  // "2026-12-09-patch-2" -> 9 December 2026
  var dateOf = function (id) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(id); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
  var ago = function (d) {
    var now = new Date(); now.setHours(0, 0, 0, 0);
    var n = Math.round((now - d) / 864e5);
    return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? n + ' days ago' : n < 60 ? Math.round(n / 7) + ' weeks ago' : Math.round(n / 30) + ' months ago';
  };
  var entries = arts.map(function (a, i) {
    var h = a.querySelector('h2'), title = h ? h.textContent.trim() : a.id;
    var month = (a.querySelector('.label span:not(.tag)') || {}).textContent || '';
    var count = {};
    [].forEach.call(a.querySelectorAll('h3'), function (h3) {
      var ul = h3.nextElementSibling; if (!ul || ul.tagName !== 'UL') return;
      var k = h3.textContent.trim().toLowerCase();
      if (KINDS.indexOf(k) >= 0) { h3.setAttribute('data-k', k); ul.setAttribute('data-k', k); }
      count[k] = ul.children.length;
    });
    if (!Object.keys(count).length) {   // older notes tag each line instead
      [].forEach.call(a.querySelectorAll('li > .tag'), function (t) { var k = TAGK[t.textContent.trim()]; if (k) { count[k] = (count[k] || 0) + 1; t.parentNode.setAttribute('data-k', k); } });
    }
    var kind = a.querySelector('.tag.quick') ? 'patch' : isPatch(title) ? 'patch' : 'update';
    a.classList.add(kind === 'update' ? 'is-update' : 'is-patch');
    if (i === 0) {
      a.classList.add('latest');
      var d = dateOf(a.id), lbl = a.querySelector('.label');
      if (d && lbl) lbl.insertAdjacentHTML('beforeend', '<span class="ago">' + ago(d) + '</span>');
    }
    // the counts, under the title
    var chips = KINDS.filter(function (k) { return count[k]; }).map(function (k) { return '<span class="cnt ' + k + '">' + count[k] + ' ' + k + '</span>'; }).join('');
    var badge = '<span class="kind ' + kind + '">' + (kind === 'update' ? 'UPDATE' : 'PATCH') + '</span>';
    if (h) h.insertAdjacentHTML('afterend', '<div class="counts">' + badge + chips + '</div>');
    // everything after the counts goes in a body that folds
    var body = document.createElement('div'); body.className = 'logbody';
    var n = h ? h.nextElementSibling.nextElementSibling : null;
    while (n) { var next = n.nextElementSibling; body.appendChild(n); n = next; }
    a.appendChild(body);
    if (i >= OPEN) {
      a.classList.add('folded');
      var b = document.createElement('button'); b.type = 'button'; b.className = 'unfold'; b.textContent = 'Read the notes';
      b.setAttribute('aria-expanded', 'false');
      b.addEventListener('click', function () { var f = a.classList.toggle('folded'); b.setAttribute('aria-expanded', String(!f)); b.textContent = f ? 'Read the notes' : 'Fold'; });
      a.appendChild(b);
    }
    return { a: a, title: title, month: month.trim(), kind: kind, text: a.textContent.toLowerCase(), has: count };
  });

  // the toolbar: the sliding switch, the search, how many, and the kind chips
  var first = arts[0];
  var ups = entries.filter(function (e) { return e.kind === 'update'; }).length;
  var bar = document.createElement('div'); bar.className = 'logbar';
  bar.innerHTML = '<div class="tabs" role="group" aria-label="Show"><span class="tpill" aria-hidden="true"></span>' + ['All', 'Updates', 'Patches'].map(function (t, i) { return '<button type="button" aria-pressed="' + (i === 0) + '">' + t + '</button>'; }).join('') + '</div>'
    + '<label class="sr" for="logq">Search the notes</label><input id="logq" type="search" placeholder="Search every note: pets, poker, File Tycoon…" autocomplete="off">'
    + '<span class="logn">' + ups + ' updates · ' + (entries.length - ups) + ' patches</span>'
    + '<div class="kinds" role="group" aria-label="Only show what was">' + KINDS.map(function (k) { return '<button type="button" data-k="' + k + '" aria-pressed="false">' + k.charAt(0).toUpperCase() + k.slice(1) + '</button>'; }).join('') + '<button type="button" class="kclear" hidden>Show everything</button></div>';
  first.parentNode.insertBefore(bar, first);

  // the timeline down the side
  var side = document.createElement('nav'); side.className = 'timeline'; side.setAttribute('aria-label', 'Every update');
  var last = '';
  side.innerHTML = '<div class="tl-h">TIMELINE</div>' + entries.map(function (e) {
    var m = e.month !== last ? '<div class="tl-m">' + esc(e.month) + '</div>' : ''; last = e.month;
    return m + '<a href="#' + e.a.id + '" class="tl-' + e.kind + '">' + esc(e.title) + '</a>';
  }).join('');
  var shell = document.createElement('div'); shell.className = 'logshell';
  var col = document.createElement('div'); col.className = 'logcol';
  first.parentNode.insertBefore(shell, bar);
  shell.appendChild(side); shell.appendChild(col); col.appendChild(bar);
  // each month gets a big divider with how many notes are in it
  last = '';
  var heads = [];
  entries.forEach(function (e) {
    if (e.month && e.month !== last) {
      last = e.month;
      var n = entries.filter(function (x) { return x.month === e.month; }).length;
      var mh = document.createElement('div'); mh.className = 'mhead';
      mh.innerHTML = '<b>' + esc(e.month) + '</b><span>' + n + (n === 1 ? ' note' : ' notes') + '</span>';
      col.appendChild(mh); heads.push({ el: mh, month: e.month });
    }
    col.appendChild(e.a);
  });
  side.addEventListener('click', function (e) { var l = e.target.closest('a'); if (!l) return; var a = document.querySelector(l.getAttribute('href')); if (a && a.classList.contains('folded')) a.querySelector('.unfold').click(); });

  // the switch's lit pill
  var tabsEl = bar.querySelector('.tabs'), tpill = bar.querySelector('.tpill');
  var placePill = function () { var b = tabsEl.querySelector('[aria-pressed="true"]'); if (b && b.offsetWidth) { tpill.style.left = b.offsetLeft + 'px'; tpill.style.width = b.offsetWidth + 'px'; } };
  requestAnimationFrame(placePill);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(placePill);
  addEventListener('resize', placePill);

  var tab = 'All', q = '', only = {};
  var draw = function () {
    var words = q.toLowerCase().split(/\s+/).filter(Boolean), shown = 0, picked = KINDS.filter(function (k) { return only[k]; });
    entries.forEach(function (e) {
      // with kind chips on, each entry shows only those groups (or tagged lines), and drops out if it has none
      [].forEach.call(e.a.querySelectorAll('[data-k]'), function (el) { el.hidden = picked.length > 0 && !only[el.getAttribute('data-k')]; });
      var hasKind = !picked.length || picked.some(function (k) { return e.has[k]; });
      var ok = hasKind && (tab === 'All' || (tab === 'Updates') === (e.kind === 'update')) && words.every(function (w) { return e.text.indexOf(w) >= 0; });
      e.a.hidden = !ok; if (ok) shown++;
      var l = side.querySelector('a[href="#' + e.a.id + '"]'); if (l) l.classList.toggle('off', !ok);
      // a search or a kind chip opens what it finds
      if (ok && (words.length || picked.length) && e.a.classList.contains('folded')) e.a.querySelector('.unfold').click();
    });
    heads.forEach(function (h) { h.el.hidden = !entries.some(function (e) { return e.month === h.month && !e.a.hidden; }); });
    bar.querySelector('.kclear').hidden = !picked.length;
    bar.querySelector('.logn').textContent = words.length || tab !== 'All' || picked.length ? shown + ' of ' + entries.length : ups + ' updates · ' + (entries.length - ups) + ' patches';
  };
  [].forEach.call(tabsEl.querySelectorAll('button'), function (b) { b.addEventListener('click', function () { tab = b.textContent; [].forEach.call(tabsEl.querySelectorAll('button'), function (x) { x.setAttribute('aria-pressed', String(x === b)); }); placePill(); draw(); }); });
  [].forEach.call(bar.querySelectorAll('.kinds [data-k]'), function (b) {
    b.addEventListener('click', function () { var k = b.getAttribute('data-k'); only[k] = !only[k]; b.setAttribute('aria-pressed', String(!!only[k])); draw(); });
  });
  bar.querySelector('.kclear').addEventListener('click', function () { only = {}; [].forEach.call(bar.querySelectorAll('.kinds [data-k]'), function (b) { b.setAttribute('aria-pressed', 'false'); }); draw(); });
  bar.querySelector('input').addEventListener('input', function (e) { q = e.target.value; draw(); });

  // the timeline lights the entry you're reading
  if ('IntersectionObserver' in window) {
    var seen = {}, lit = null;
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (x) { seen[x.target.id] = x.isIntersecting; });
      var cur = entries.find(function (e) { return seen[e.a.id] && !e.a.hidden; });
      if (!cur) return;
      var l = side.querySelector('a[href="#' + cur.a.id + '"]');
      if (l === lit) return;
      if (lit) lit.classList.remove('on');
      lit = l; if (!l) return;
      l.classList.add('on');
      var r = l.offsetTop - side.clientHeight / 2;
      if (side.scrollHeight > side.clientHeight) side.scrollTo({ top: r, behavior: calm ? 'auto' : 'smooth' });
    }, { rootMargin: '-80px 0px -60% 0px' });
    entries.forEach(function (e) { io.observe(e.a); });
  }

  // a link to a folded entry opens it
  var hash = location.hash && document.getElementById(location.hash.slice(1));
  if (hash && hash.classList.contains('folded')) { hash.querySelector('.unfold').click(); hash.scrollIntoView(); }
})();
