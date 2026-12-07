// The changelog's reading tools (Loose Ends): a filter for updates and patches, a search, a timeline down the side,
// counts on every entry, and older entries folded into cards. The notes themselves stay plain HTML in index.html
// (the bot reads them from there), so everything here is added on top and the page still reads without it.
(function () {
  var arts = [].slice.call(document.querySelectorAll('article.log.release'));
  if (!arts.length) return;
  var OPEN = 6;
  var isPatch = function (t) { return /\bpatch\b/i.test(t); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var entries = arts.map(function (a, i) {
    var h = a.querySelector('h2'), title = h ? h.textContent.trim() : a.id;
    var month = (a.querySelector('.label span:not(.tag)') || {}).textContent || '';
    var count = {};
    [].forEach.call(a.querySelectorAll('h3'), function (h3) {
      var ul = h3.nextElementSibling; if (!ul || ul.tagName !== 'UL') return;
      count[h3.textContent.trim().toLowerCase()] = ul.children.length;
    });
    if (!Object.keys(count).length) {   // older notes tag each line instead
      [].forEach.call(a.querySelectorAll('li > .tag'), function (t) { var k = { NEW: 'added', CHANGED: 'changed', FIXED: 'fixed', REMOVED: 'removed' }[t.textContent.trim()]; if (k) count[k] = (count[k] || 0) + 1; });
    }
    var kind = a.querySelector('.tag.quick') ? 'patch' : isPatch(title) ? 'patch' : 'update';
    a.classList.add(kind === 'update' ? 'is-update' : 'is-patch');
    // the counts, under the title
    var chips = ['added', 'changed', 'fixed', 'removed'].filter(function (k) { return count[k]; }).map(function (k) { return '<span class="cnt ' + k + '">' + count[k] + ' ' + k + '</span>'; }).join('');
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
    return { a: a, title: title, month: month.trim(), kind: kind, text: a.textContent.toLowerCase() };
  });

  // the toolbar: filter, search, how many
  var first = arts[0];
  var ups = entries.filter(function (e) { return e.kind === 'update'; }).length;
  var bar = document.createElement('div'); bar.className = 'logbar';
  bar.innerHTML = '<div class="tabs" role="group" aria-label="Show">' + ['All', 'Updates', 'Patches'].map(function (t, i) { return '<button type="button" aria-pressed="' + (i === 0) + '">' + t + '</button>'; }).join('') + '</div>'
    + '<label class="sr" for="logq">Search the notes</label><input id="logq" type="search" placeholder="Search every note: pets, poker, File Tycoon…" autocomplete="off">'
    + '<span class="logn">' + ups + ' updates · ' + (entries.length - ups) + ' patches</span>';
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
  arts.forEach(function (a) { col.appendChild(a); });
  side.addEventListener('click', function (e) { var l = e.target.closest('a'); if (!l) return; var a = document.querySelector(l.getAttribute('href')); if (a && a.classList.contains('folded')) a.querySelector('.unfold').click(); });

  var tab = 'All', q = '';
  var draw = function () {
    var words = q.toLowerCase().split(/\s+/).filter(Boolean), shown = 0;
    entries.forEach(function (e) {
      var ok = (tab === 'All' || (tab === 'Updates') === (e.kind === 'update')) && words.every(function (w) { return e.text.indexOf(w) >= 0; });
      e.a.hidden = !ok; if (ok) shown++;
      var l = side.querySelector('a[href="#' + e.a.id + '"]'); if (l) l.classList.toggle('off', !ok);
      // a search opens what it finds
      if (ok && words.length && e.a.classList.contains('folded')) e.a.querySelector('.unfold').click();
    });
    bar.querySelector('.logn').textContent = words.length || tab !== 'All' ? shown + ' of ' + entries.length : ups + ' updates · ' + (entries.length - ups) + ' patches';
  };
  [].forEach.call(bar.querySelectorAll('.tabs button'), function (b) { b.addEventListener('click', function () { tab = b.textContent; [].forEach.call(bar.querySelectorAll('.tabs button'), function (x) { x.setAttribute('aria-pressed', String(x === b)); }); draw(); }); });
  bar.querySelector('input').addEventListener('input', function (e) { q = e.target.value; draw(); });
  // a link to a folded entry opens it
  var hash = location.hash && document.getElementById(location.hash.slice(1));
  if (hash && hash.classList.contains('folded')) { hash.querySelector('.unfold').click(); hash.scrollIntoView(); }
})();
