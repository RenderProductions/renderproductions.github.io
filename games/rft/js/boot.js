// Render's File Tycoon: loads the game's numbers (data/rft.json, the same file the bot reads to check cash-outs),
// then the game's parts in order. Each part is a plain script; they share one global scope.
(function () {
  var PARTS = ['engine', 'core', 'board', 'sim', 'world', 'save', 'ui', 'menu', 'main'];
  var V = '?v=10';
  function load(i) {
    if (i >= PARTS.length) return;
    var s = document.createElement('script');
    s.src = 'js/' + PARTS[i] + '.js' + V;
    s.onload = function () { load(i + 1); };
    s.onerror = function () { fail('A part of the game (' + PARTS[i] + ') didn\'t load.'); };
    document.body.appendChild(s);
  }
  function fail(msg) {
    var m = document.getElementById('menu-sub');
    if (m) m.textContent = msg + ' Refresh to try again.';
  }
  fetch('data/rft.json' + V).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) { window.RFT_DATA = d; load(0); })
    .catch(function () { fail('The game\'s data didn\'t load.'); });
})();
