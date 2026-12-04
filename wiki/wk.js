// The wiki's community layer, shared by every wiki page, /wiki/community/ and /wiki/review/.
//   WK.md(text)        simple formatting -> safe HTML (paragraphs, ## headings, - lists, 1. lists, > notes)
//   WK.inline(text)    one line of it: **bold**, *italic*, `code`, [text](/link), ![alt](/image.png), {{live.number}}
//   WK.keys(article)   names every block a contributor can rewrite or add after: { key: element }.
//                      Keys hash the official text, so an approved rewrite drops off by itself when that text changes.
//   WK.toMd(el)        a block's HTML as simple formatting (null if it holds something the editor can't keep)
//   WK.bundle          promise: everything approved, { pages: { slug: {title, md, by, updated} }, blocks: { slug: { key: md } } }
//   WK.ready           resolves once this page's approved changes are in place (wiki.js fills the numbers after it)
//   WK.fill(root)      fills {{live numbers}} inside root from data.json
//   WK.api(path, body) calls the Worker as the logged-in player
// Nothing here trusts what contributors write: every character is escaped first, and only the patterns above
// become HTML. Links go to this site (/...), an anchor (#...) or http(s); images must be this site's own files.
(function () {
  'use strict';
  var API = 'https://rend-conomy.lowrendergaming.workers.dev';
  var WK = window.WK = window.WK || {};
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  WK.esc = esc;

  // ------------------------------------------------------------------ formatting
  function inline(src) {
    var keep = [];
    var hold = function (h) { keep.push(h); return '\u0001' + (keep.length - 1) + '\u0002'; };
    var s = esc(String(src == null ? '' : src).replace(/[\u0001\u0002]/g, ''));
    s = s.replace(/`([^`]+)`/g, function (m, c) { return hold('<code>' + c + '</code>'); });
    s = s.replace(/\{\{([A-Za-z0-9_.]{1,80})(?:\|(raw|num|pct|list|poly))?\}\}/g, function (m, p, f) {
      return hold('<span data-v="' + p + '"' + (f ? ' data-f="' + f + '"' : '') + '>…</span>');
    });
    s = s.replace(/!\[([^\]\u0001\u0002]*)\]\((\/(?!\/)[A-Za-z0-9_\-.\/]+\.(?:png|jpe?g|gif|svg|webp))\)/g, function (m, a, u) {
      return hold('<img src="' + u + '" alt="' + a + '" loading="lazy">');
    });
    s = s.replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/(?!\/)|#)[^\s()*\u0001\u0002]*)\)/g, function (m, t, u) {
      return '<a href="' + u + '"' + (/^https?:/.test(u) ? ' target="_blank" rel="nofollow noopener"' : '') + '>' + t + '</a>';
    });
    s = s.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>').replace(/\*([^*\s](?:[^*]*?[^*\s])?)\*/g, '<em>$1</em>');
    return s.replace(/\u0001(\d+)\u0002/g, function (m, i) { return keep[+i]; });
  }
  var slugify = function (t) { return 'c-' + String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40); };
  function md(src) {
    var out = [], para = [], list = null;
    var flushP = function () { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } };
    var flushL = function () { if (list) { out.push('<' + list.t + '>' + list.items.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</' + list.t + '>'); list = null; } };
    String(src == null ? '' : src).replace(/\r/g, '').split('\n').forEach(function (raw) {
      var l = raw.trim(), m;
      if (!l) { flushP(); flushL(); return; }
      if ((m = /^(#{2,4})\s+(.+)$/.exec(l))) { flushP(); flushL(); var n = m[1].length; out.push('<h' + n + ' id="' + slugify(m[2]) + '">' + inline(m[2]) + '</h' + n + '>'); return; }
      if ((m = /^[-*]\s+(.+)$/.exec(l))) { flushP(); if (!list || list.t !== 'ul') { flushL(); list = { t: 'ul', items: [] }; } list.items.push(m[1]); return; }
      if ((m = /^\d+[.)]\s+(.+)$/.exec(l))) { flushP(); if (!list || list.t !== 'ol') { flushL(); list = { t: 'ol', items: [] }; } list.items.push(m[1]); return; }
      if ((m = /^>\s?(.*)$/.exec(l))) {
        flushP(); flushL();
        var kind = /^(TIP|WARNING|NOTE):\s*/i.exec(m[1]), label = kind ? kind[1].toUpperCase() : 'NOTE', text = kind ? m[1].slice(kind[0].length) : m[1];
        out.push('<div class="note' + (label === 'TIP' ? ' tip' : label === 'WARNING' ? ' warn' : '') + '"><b>' + label + '</b><span>' + inline(text) + '</span></div>');
        return;
      }
      flushL(); para.push(l);
    });
    flushP(); flushL();
    return out.join('\n');
  }
  WK.inline = inline;
  WK.md = md;

  // ------------------------------------------------------------------ blocks and their keys
  function norm(el, outer) {
    var c = el.cloneNode(true);
    Array.prototype.forEach.call(c.querySelectorAll('[data-v]'), function (s) { s.textContent = ''; });
    Array.prototype.forEach.call(c.querySelectorAll('img.hi'), function (i) { i.remove(); });
    Array.prototype.forEach.call(c.querySelectorAll('[data-table]'), function (t) { t.innerHTML = ''; });
    if (c.hasAttribute && c.hasAttribute('data-table')) c.innerHTML = '';
    return (outer ? c.outerHTML : c.innerHTML).replace(/\s+/g, ' ').trim();
  }
  function hash(s) {
    var a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x5bd1e995) >>> 0; }
    return (a.toString(36) + b.toString(36)).slice(0, 14);
  }
  var BLOCKS = 'p, h2, h3, h4, li, td, th, dt, dd, blockquote, .note > span, .glance > div > span';
  function keys(article) {
    var map = {}, seen = {};
    var add = function (prefix, el, text) {
      var k = prefix + ':' + hash(text);
      seen[k] = (seen[k] || 0) + 1;
      if (seen[k] > 1) k += '-' + seen[k];
      map[k] = el;
    };
    Array.prototype.forEach.call(article.children, function (el) {
      if (el.matches('.pager, .wk-ins, .wk-plus, script')) return;
      add('a', el, el.tagName + '|' + norm(el, true));
    });
    Array.prototype.forEach.call(article.querySelectorAll(BLOCKS), function (el) {
      if (el.hasAttribute('data-v') || el.closest('[data-table], .pager, .wk-ins')) return;
      if (el.querySelector('p, ul, ol, div, table, li, h2, h3, h4, blockquote')) return;
      add('b', el, el.tagName + '|' + norm(el));
    });
    return map;
  }
  WK.keys = keys;

  function toMd(el) {
    var bad = false;
    var walk = function (n) {
      if (n.nodeType === 3) return n.nodeValue.replace(/\s+/g, ' ');
      if (n.nodeType !== 1) return '';
      var t = n.tagName, inner = function () { return Array.prototype.map.call(n.childNodes, walk).join(''); };
      if (n.hasAttribute('data-v')) return '{{' + n.getAttribute('data-v') + (n.getAttribute('data-f') ? '|' + n.getAttribute('data-f') : '') + '}}';
      if (t === 'STRONG' || t === 'B') return '**' + inner() + '**';
      if (t === 'EM' || t === 'I') return '*' + inner() + '*';
      if (t === 'CODE' || t === 'KBD') return '`' + n.textContent + '`';
      if (t === 'A') { var h = n.getAttribute('href') || ''; if (/^(https?:\/\/|\/(?!\/)|#)/.test(h)) return '[' + inner() + '](' + h + ')'; bad = true; return ''; }
      if (t === 'BR') return ' ';
      if (t === 'IMG') {
        if (n.classList.contains('hi')) return '';
        var s = n.getAttribute('src') || '';
        if (/^\/(?!\/)[A-Za-z0-9_\-.\/]+\.(png|jpe?g|gif|svg|webp)$/.test(s)) return '![' + (n.getAttribute('alt') || '') + '](' + s + ')';
      }
      bad = true; return '';
    };
    var s = Array.prototype.map.call(el.childNodes, walk).join('').replace(/\s+/g, ' ').trim();
    return bad ? null : s;
  }
  WK.toMd = toMd;

  /** Puts approved (or previewed) text into the page. */
  function put(map, key, text) {
    if (key.charAt(0) === 'b') {
      var el = map[key];
      if (!el) return;
      var icon = el.querySelector(':scope > img.hi');
      var empty = !String(text).trim();
      el.innerHTML = (icon ? icon.outerHTML : '') + (empty ? '' : inline(text));
      el.hidden = empty && !/^(TD|TH)$/.test(el.tagName);
      el.classList.add('wk-live');
    } else {
      var at = map[key];
      if (!at) return;
      var box = at.nextElementSibling && at.nextElementSibling.classList.contains('wk-ins') && at.nextElementSibling.getAttribute('data-wk') === key ? at.nextElementSibling : null;
      if (!String(text).trim()) { if (box) box.remove(); return; }
      if (!box) { box = document.createElement('div'); box.className = 'wk-ins'; box.setAttribute('data-wk', key); at.insertAdjacentElement('afterend', box); }
      box.innerHTML = md(text);
    }
  }
  WK.put = put;

  // ------------------------------------------------------------------ live numbers
  var data = null;
  function fill(root) {
    var els = (root || document).querySelectorAll('[data-v]');
    if (!els.length) return Promise.resolve();
    data = data || fetch('/wiki/data.json').then(function (r) { return r.json(); }).catch(function () { return {}; });
    return data.then(function (D) {
      var poly = function (n) { return n == null ? 'varies' : '⬡' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }); };
      var pct = function (x) { return (Math.round(x * 1000) / 10).toFixed(x * 100 % 1 ? 1 : 0).replace(/\.0$/, '') + '%'; };
      Array.prototype.forEach.call(els, function (el) {
        var v = el.getAttribute('data-v').split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, D), f = el.getAttribute('data-f');
        if (v === undefined) { el.textContent = '?'; el.title = 'No live number called ' + el.getAttribute('data-v'); return; }
        el.textContent = f === 'list' ? [].concat(v).join(', ') : f === 'pct' ? pct(v) : f === 'num' ? Number(v).toLocaleString('en-US') : f === 'raw' ? v : poly(v);
      });
    });
  }
  WK.fill = fill;

  // ------------------------------------------------------------------ the formatting buttons
  /** Buttons above a textarea. block: headings, lists and notes too (not just one line). */
  WK.toolbar = function (ta, block, changed) {
    var bar = document.createElement('div'); bar.className = 'wk-tools';
    var B = [['B', '**', '**', 'Bold'], ['I', '*', '*', 'Italic'], ['</>', '`', '`', 'Code, like a command'], ['Link', '[', '](/wiki/)', 'Link: [text](/wiki/page)'], ['{{ }}', '{{', '}}', 'A live number from the bot, like {{economy.daily}}']];
    if (block) B = B.concat([['H2', '## ', '', 'Heading'], ['H3', '### ', '', 'Small heading'], ['• List', '- ', '', 'List'], ['1. List', '1. ', '', 'Numbered list'], ['Tip', '> TIP: ', '', 'A tip box (or > WARNING: / > NOTE:)']]);
    B.forEach(function (b) {
      var btn = document.createElement('button'); btn.type = 'button'; btn.textContent = b[0]; btn.title = b[3];
      btn.addEventListener('click', function () {
        var a = ta.selectionStart, z = ta.selectionEnd, v = ta.value, sel = v.slice(a, z);
        var line = block && /^(##|###|- |1\. |> )/.test(b[1]);
        var pre = line && a > 0 && v.charAt(a - 1) !== '\n' ? '\n' + b[1] : b[1];
        ta.value = v.slice(0, a) + pre + sel + b[2] + v.slice(z);
        var at = a + pre.length + sel.length;
        if (b[0] === 'Link') ta.setSelectionRange(at + 2, at + b[2].length - 1); else ta.setSelectionRange(a + pre.length, at);
        ta.focus(); if (changed) changed();
      });
      bar.appendChild(btn);
    });
    ta.parentNode.insertBefore(bar, ta);
    return bar;
  };

  // ------------------------------------------------------------------ talking to the Worker
  WK.token = function () {
    try { if (!localStorage.getItem('rv_token') && sessionStorage.getItem('rv_token')) localStorage.setItem('rv_token', sessionStorage.getItem('rv_token')); } catch (e) {}
    try { var t = JSON.parse(localStorage.getItem('rv_token')); return t && t.until > Date.now() + 60000 ? t.t : null; } catch (e) { return null; }
  };
  WK.api = function (path, body) {
    var t = WK.token();
    if (!t) return Promise.reject(new Error('Log in with Discord first.'));
    return fetch(API + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + t }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 401) { try { localStorage.removeItem('rv_token'); } catch (e) {} }
          if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
          return j;
        });
      });
  };
  WK.bundle = new Promise(function (resolve) {
    var done = false, finish = function (b) { if (!done) { done = true; resolve(b && b.pages ? b : { pages: {}, blocks: {} }); } };
    setTimeout(finish, 4000);   // never hold the page up for long
    fetch(API + '/api/wiki').then(function (r) { return r.json(); }).then(finish).catch(function () { finish(null); });
  });

  // ------------------------------------------------------------------ this page
  var m = /^\/wiki\/([a-z0-9-]+)\/$/.exec(location.pathname);
  var slug = m && !/^(community|review)$/.test(m[1]) ? m[1] : null;
  var article = slug && document.querySelector('.layout > article');
  WK.page = article ? { slug: slug, article: article, map: keys(article), live: {} } : null;
  WK.ready = WK.page
    ? WK.bundle.then(function (b) {
        var live = (b.blocks && b.blocks[slug]) || {};
        WK.page.live = live;
        Object.keys(live).forEach(function (k) { put(WK.page.map, k, live[k]); });
      })
    : Promise.resolve();

  // the wiki home's Community area: the newest community pages
  var home = document.getElementById('wk-community');
  if (home) WK.bundle.then(function (b) {
    var pages = b.pages || {}, slugs = Object.keys(pages).sort(function (x, y) { return pages[y].updated - pages[x].updated; }).slice(0, 5);
    home.insertAdjacentHTML('afterbegin', slugs.map(function (sl) {
      return '<a class="card" href="/wiki/community/?p=' + sl + '"><span><b>' + esc(pages[sl].title) + '</b><small>by ' + esc(pages[sl].by || 'someone') + '</small></span></a>';
    }).join(''));
  });

  // contributors get the editor (it checks their role first); logged out, the hub offers a login
  if (WK.token()) {
    var s = document.createElement('script'); s.src = '/wiki/edit.js?v=2'; s.defer = true; document.head.appendChild(s);
  } else {
    var offer = function () {
      RPHub.add('<a href="#">Log in to edit the wiki</a>').querySelector('a').addEventListener('click', function (e) {
        e.preventDefault(); if (window.RV && RV.login) RV.login(); else location.href = '/profile/';
      });
    };
    if (window.RPHub) offer(); else document.addEventListener('rphub', offer, { once: true });
  }
})();
