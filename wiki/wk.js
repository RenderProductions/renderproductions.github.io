// The wiki's community layer, shared by every wiki page, /wiki/community/ and /wiki/review/.
//   WK.md(text)        simple formatting -> safe HTML (paragraphs, ## headings, - lists, 1. lists, > notes)
//   WK.inline(text)    one line of it: **bold**, *italic*, `code`, [text](/link), ![alt](/image.png), {{live.number}}, :emoji:
//   Blocks also take tables (| a | b | rows) and charts:  ```chart bar Title  /  Label: 10  /  ```   (bar or line)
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
  WK.API = API;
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
    // the bot's pixel emojis: :fish: is /bot/emojis/rc_fish.png (unknown names stay as text)
    s = s.replace(/:([a-z][a-z0-9_]{1,39}):/g, function (m, n) {
      return hold('<img class="px wk-emo" src="/bot/emojis/rc_' + n + '.png" alt=":' + n + ':" title=":' + n + ':" onerror="this.replaceWith(this.alt)">');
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
  // ---- charts: one series, drawn as SVG in the page's own colors (bars across, or a line with points)
  function num(v) { var m = /-?[\d,]*\.?\d+/.exec(String(v).replace(/\s/g, '')); return m ? parseFloat(m[0].replace(/,/g, '')) : null; }
  function chart(kind, title, rows) {
    var pts = rows.map(function (l) { var i = l.lastIndexOf(':'); return i < 1 ? null : { label: l.slice(0, i).trim(), raw: l.slice(i + 1).trim(), v: num(l.slice(i + 1)) }; })
      .filter(function (p) { return p && p.label && p.v !== null; }).slice(0, 30);
    if (!pts.length) return '<p class="note warn"><b>CHART</b><span>No numbers to draw. Write one per line, like <code>The pier: 40</code>.</span></p>';
    var pre = /^⬡/.test(pts[0].raw) ? '⬡' : '', post = /%$/.test(pts[0].raw) ? '%' : '';
    var fmt = function (v) { return pre + Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }) + post; };
    var max = Math.max.apply(null, pts.map(function (p) { return Math.max(0, p.v); })) || 1;
    var W = 760, svg;
    if (kind === 'line') {
      var H = 240, L = 56, R = 16, T = 14, B = 34, step = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / step) * step || 1;
      var x = function (i) { return L + (pts.length === 1 ? (W - L - R) / 2 : i * (W - L - R) / (pts.length - 1)); };
      var y = function (v) { return T + (H - T - B) * (1 - Math.max(0, v) / top); };
      var grid = [0, 0.5, 1].map(function (f) { var v = top * f; return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="g"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end" class="ax">' + esc(fmt(v)) + '</text>'; }).join('');
      var every = Math.ceil(pts.length / 8);
      var labels = pts.map(function (p, i) { return i % every && i !== pts.length - 1 ? '' : '<text x="' + x(i) + '" y="' + (H - 10) + '" text-anchor="middle" class="ax">' + esc(p.label.slice(0, 14)) + '</text>'; }).join('');
      var line = '<polyline class="ln" points="' + pts.map(function (p, i) { return x(i) + ',' + y(p.v); }).join(' ') + '"/>';
      var dots = pts.map(function (p, i) { return '<g class="pt"><circle cx="' + x(i) + '" cy="' + y(p.v) + '" r="10" class="hit"/><circle cx="' + x(i) + '" cy="' + y(p.v) + '" r="4"/><title>' + esc(p.label + ': ' + fmt(p.v)) + '</title></g>'; }).join('');
      svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(title || 'Line chart') + '">' + grid + labels + line + dots + '</svg>';
    } else {
      var rowH = 30, lw = Math.min(220, Math.max.apply(null, pts.map(function (p) { return p.label.length; })) * 7.6 + 12), vw = 70, bw = W - lw - vw;
      var H2 = pts.length * rowH + 6;
      svg = '<svg viewBox="0 0 ' + W + ' ' + H2 + '" width="' + W + '" height="' + H2 + '" role="img" aria-label="' + esc(title || 'Bar chart') + '">' + pts.map(function (p, i) {
        var yy = 4 + i * rowH, w = Math.max(2, bw * Math.max(0, p.v) / max);
        return '<g class="bar"><rect class="hit" x="0" y="' + yy + '" width="' + W + '" height="' + rowH + '"/>' +
          '<text x="' + (lw - 10) + '" y="' + (yy + 19) + '" text-anchor="end" class="lb">' + esc(p.label.length > 28 ? p.label.slice(0, 27) + '…' : p.label) + '</text>' +
          '<rect class="b" x="' + lw + '" y="' + (yy + 6) + '" width="' + w + '" height="16" rx="4"/><rect class="b" x="' + lw + '" y="' + (yy + 6) + '" width="' + Math.min(w, 4) + '" height="16"/>' +
          '<text x="' + (lw + w + 8) + '" y="' + (yy + 19) + '" class="vl">' + esc(fmt(p.v)) + '</text><title>' + esc(p.label + ': ' + fmt(p.v)) + '</title></g>';
      }).join('') + '</svg>';
    }
    var data = '<details><summary>The numbers</summary><table><tbody>' + pts.map(function (p) { return '<tr><td>' + esc(p.label) + '</td><td class="n">' + esc(fmt(p.v)) + '</td></tr>'; }).join('') + '</tbody></table></details>';
    return '<figure class="wk-chart">' + (title ? '<figcaption>' + inline(title) + '</figcaption>' : '') + svg + data + '</figure>';
  }
  // ---- tables: | a | b | rows; a |---| row under the first makes it the heading
  function table(rows) {
    // split on | between cells, but not inside {{live.number|pct}} or `code`, and not \| (a real bar)
    var cells = function (l) {
      var out = [], cur = '', curly = 0, tick = false;
      l = l.replace(/^\|/, '').replace(/\|\s*$/, '');
      for (var i = 0; i < l.length; i++) {
        var ch = l.charAt(i), two = l.substr(i, 2);
        if (two === '\\|') { cur += '|'; i++; continue; }
        if (!tick && two === '{{') { curly++; cur += two; i++; continue; }
        if (!tick && two === '}}' && curly) { curly--; cur += two; i++; continue; }
        if (ch === '`') tick = !tick;
        if (ch === '|' && !curly && !tick) { out.push(cur.trim()); cur = ''; continue; }
        cur += ch;
      }
      out.push(cur.trim());
      return out;
    };
    var head = rows.length > 1 && /^\|?\s*:?-{2,}/.test(rows[1]) ? cells(rows[0]) : null;
    var body = rows.slice(head ? 2 : 0).map(cells);
    var isNum = function (c) { return /^[⬡$-]?[\d,.]+%?$/.test(c); };
    var td = function (c, tag, n) { return '<' + tag + (n ? ' class="n"' : '') + (tag === 'th' ? ' scope="col"' : '') + '>' + inline(c) + '</' + tag + '>'; };
    // a heading lines up with its column when every cell under it is a number
    var numCol = function (i) { return body.length && body.every(function (r) { return r[i] === undefined || r[i] === '' || isNum(r[i]); }); };
    return '<div class="tbl"><table>' + (head ? '<thead><tr>' + head.map(function (c, i) { return td(c, 'th', numCol(i)); }).join('') + '</tr></thead>' : '') +
      '<tbody>' + body.map(function (r) { return '<tr>' + r.map(function (c) { return td(c, 'td', isNum(c)); }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  function md(src) {
    var out = [], para = [], list = null, fence = null, rows = null, quote = null, code = null;
    var flushP = function () { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } };
    var flushL = function () { if (list) { out.push('<' + list.t + '>' + list.items.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</' + list.t + '>'); list = null; } };
    var flushT = function () { if (rows) { out.push(table(rows)); rows = null; } };
    // a quote: > lines in a row; a last line starting with — or -- says who said it
    var flushQ = function () {
      if (!quote) return;
      var who = quote.length > 1 && /^(—|--)\s*/.exec(quote[quote.length - 1]) ? quote.pop().replace(/^(—|--)\s*/, '') : '';
      out.push('<blockquote class="wk-quote"><p>' + quote.map(inline).join('<br>') + '</p>' + (who ? '<cite>' + inline(who) + '</cite>' : '') + '</blockquote>');
      quote = null;
    };
    String(src == null ? '' : src).replace(/\r/g, '').split('\n').forEach(function (raw) {
      var l = raw.trim(), m;
      // a code block shows text exactly as typed: ``` or ~~~ on their own lines (use ~~~ to show a chart's ```)
      if (code) { if (l === code.mark) { out.push('<pre class="wk-code"><code>' + esc(code.lines.join('\n')) + '</code></pre>'); code = null; } else code.lines.push(raw.replace(/\s+$/, '')); return; }
      if (fence) { if (/^```/.test(l)) { out.push(chart(fence.kind, fence.title, fence.rows)); fence = null; } else if (l) fence.rows.push(l); return; }
      if ((m = /^(```|~~~)\s*(text|code)?$/i.exec(l))) { flushP(); flushL(); flushT(); flushQ(); code = { mark: m[1], lines: [] }; return; }
      if ((m = /^```\s*chart\s*(bar|line)?\s*(.*)$/i.exec(l))) { flushP(); flushL(); flushT(); fence = { kind: (m[1] || 'bar').toLowerCase(), title: m[2].replace(/^["']|["']$/g, ''), rows: [] }; return; }
      if (/^\|/.test(l)) { flushP(); flushL(); flushQ(); (rows = rows || []).push(l); return; }
      flushT();
      if ((m = /^>\s?(.*)$/.exec(l)) && !/^(TIP|WARNING|NOTE):/i.test(m[1])) { flushP(); flushL(); (quote = quote || []).push(m[1]); return; }
      flushQ();
      // a whole line in quotation marks is a quote too:  "We don't do refunds." — Marquez
      if ((m = /^["“]([^"“”]+)["”]\s*(?:(?:—|--|-)\s*(.+))?$/.exec(l))) {
        flushP(); flushL();
        out.push('<blockquote class="wk-quote"><p>' + inline(m[1]) + '</p>' + (m[2] ? '<cite>' + inline(m[2]) + '</cite>' : '') + '</blockquote>');
        return;
      }
      if (!l) { flushP(); flushL(); return; }
      if ((m = /^(#{2,4})\s+(.+)$/.exec(l))) { flushP(); flushL(); var n = m[1].length; out.push('<h' + n + ' id="' + slugify(m[2]) + '">' + inline(m[2]) + '</h' + n + '>'); return; }
      if ((m = /^[-*]\s+(.+)$/.exec(l))) { flushP(); if (!list || list.t !== 'ul') { flushL(); list = { t: 'ul', items: [] }; } list.items.push(m[1]); return; }
      if ((m = /^\d+[.)]\s+(.+)$/.exec(l))) { flushP(); if (!list || list.t !== 'ol') { flushL(); list = { t: 'ol', items: [] }; } list.items.push(m[1]); return; }
      if ((m = /^>\s?(.*)$/.exec(l))) {
        flushP(); flushL();
        var kind = /^(TIP|WARNING|NOTE):\s*/i.exec(m[1]), label = kind[1].toUpperCase(), text = m[1].slice(kind[0].length);
        out.push('<div class="note' + (label === 'TIP' ? ' tip' : label === 'WARNING' ? ' warn' : '') + '"><b>' + label + '</b><span>' + inline(text) + '</span></div>');
        return;
      }
      flushL(); para.push(l);
    });
    if (fence) out.push(chart(fence.kind, fence.title, fence.rows));   // forgot the closing ```
    if (code) out.push('<pre class="wk-code"><code>' + esc(code.lines.join('\n')) + '</code></pre>');
    flushP(); flushL(); flushT(); flushQ();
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
        var px = /^\/bot\/emojis\/rc_([a-z][a-z0-9_]{1,39})\.png$/.exec(n.getAttribute('src') || '');
        if (px) return ':' + px[1] + ':';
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
  // {{economy.daily}} comes from /wiki/data.json (the game's settings, updated every release);
  // {{live.prices.BSTG}}, {{live.dividends.BSTG.pct|pct}} ... come from the bot's live feed (updated every 30 seconds).
  var data = null, liveFeed = null;
  function fill(root) {
    var els = (root || document).querySelectorAll('[data-v]');
    if (!els.length) return Promise.resolve();
    var needLive = Array.prototype.some.call(els, function (el) { return /^live\./.test(el.getAttribute('data-v')); });
    data = data || fetch('/wiki/data.json').then(function (r) { return r.json(); }).catch(function () { return {}; });
    if (needLive) liveFeed = liveFeed || fetch(API + '/api/live', { cache: 'no-store' }).then(function (r) { return r.json(); }).catch(function () { return {}; });
    return Promise.all([data, needLive ? liveFeed : null]).then(function (both) {
      var D = both[0], L = both[1] || {};
      var poly = function (n) { return n == null ? 'varies' : '⬡' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }); };
      var pct = function (x) { return (Math.round(x * 10000) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%'; };
      Array.prototype.forEach.call(els, function (el) {
        var path = el.getAttribute('data-v'), live = /^live\./.test(path);
        var v = (live ? path.slice(5) : path).split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, live ? L : D), f = el.getAttribute('data-f');
        if (v === undefined || v === null) { el.textContent = '?'; el.title = 'No ' + (live ? 'live ' : '') + 'number called ' + path; return; }
        el.textContent = f === 'list' ? [].concat(v).join(', ') : f === 'pct' ? pct(v) : f === 'num' ? Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }) : f === 'raw' ? v : poly(v);
      });
    });
  }
  WK.fill = fill;

  // ------------------------------------------------------------------ the formatting buttons
  /** Buttons above a textarea. block: headings, lists and notes too (not just one line). */
  WK.toolbar = function (ta, block, changed) {
    var bar = document.createElement('div'); bar.className = 'wk-tools';
    var B = [['B', '**', '**', 'Bold'], ['I', '*', '*', 'Italic'], ['</>', '`', '`', 'Code, like a command'], ['Link', '[', '](/wiki/)', 'Link: [text](/wiki/page)'], ['{{ }}', '{{', '}}', 'A live number from the bot, like {{economy.daily}}']];
    if (block) B = B.concat([['H2', '## ', '', 'Heading'], ['H3', '### ', '', 'Small heading'], ['• List', '- ', '', 'List'], ['1. List', '1. ', '', 'Numbered list'], ['Code', '```\n', '\n```\n', 'A code block: shows text exactly as typed (use ~~~ instead of ``` to show a chart)'], ['Quote', '> ', '', 'A quote: > on each line, and a last line like > — Marquez says who said it'], ['Tip', '> TIP: ', '', 'A tip box (or > WARNING: / > NOTE:)'],
      ['Table', '| Name | Value |\n|---|---|\n| First | 10 |\n| Second | 20 |', '\n', 'A table: | between cells, the |---| row makes the first row the heading'],
      ['Chart', '```chart bar Your title\nFirst: 10\nSecond: 20\n', '```\n', 'A bar chart, one "label: number" per line (write chart line for a line chart)']]);
    B.forEach(function (b) {
      var btn = document.createElement('button'); btn.type = 'button'; btn.textContent = b[0]; btn.title = b[3];
      btn.addEventListener('click', function () {
        var a = ta.selectionStart, z = ta.selectionEnd, v = ta.value, sel = v.slice(a, z);
        var line = block && /^(##|###|- |1\. |> |\| |```|~~~)/.test(b[1]);
        var pre = line && a > 0 && v.charAt(a - 1) !== '\n' ? '\n' + b[1] : b[1];
        ta.value = v.slice(0, a) + pre + sel + b[2] + v.slice(z);
        var at = a + pre.length + sel.length;
        if (b[0] === 'Link') ta.setSelectionRange(at + 2, at + b[2].length - 1); else ta.setSelectionRange(a + pre.length, at);
        ta.focus(); if (changed) changed();
      });
      bar.appendChild(btn);
    });
    // the emoji picker: every pixel emoji the bot has
    var eb = document.createElement('button'); eb.type = 'button'; eb.textContent = ':) Emoji'; eb.title = 'The bot\'s pixel emojis, written :name:';
    bar.appendChild(eb);
    var pick = null;
    eb.addEventListener('click', function () {
      if (pick) { pick.remove(); pick = null; return; }
      pick = document.createElement('div'); pick.className = 'wk-pick';
      pick.innerHTML = '<input class="wk-field" placeholder="Find an emoji: fish, polygon, chuck…" aria-label="Find an emoji"><div class="wk-emos">Loading…</div>';
      bar.insertAdjacentElement('afterend', pick);
      var box = pick.querySelector('.wk-emos'), find = pick.querySelector('input');
      emojiList().then(function (names) {
        var draw = function () {
          var q = find.value.toLowerCase().replace(/[^a-z0-9_]/g, '');
          box.innerHTML = names.filter(function (n) { return !q || n.indexOf(q) >= 0; }).slice(0, 160).map(function (n) {
            return '<button type="button" data-n="' + n + '" title=":' + n + ':"><img class="px" src="/bot/emojis/rc_' + n + '.png" alt="" loading="lazy"></button>';
          }).join('') || '<span>No emoji by that name.</span>';
        };
        find.addEventListener('input', draw); draw(); find.focus();
      });
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-n]'); if (!b) return;
        var a = ta.selectionStart, t = ':' + b.getAttribute('data-n') + ':';
        ta.value = ta.value.slice(0, a) + t + ta.value.slice(ta.selectionEnd);
        ta.setSelectionRange(a + t.length, a + t.length); ta.focus(); if (changed) changed();
      });
    });
    ta.parentNode.insertBefore(bar, ta);
    return bar;
  };

  var emojis = null;
  function emojiList() {
    return emojis || (emojis = fetch('/wiki/data.json').then(function (r) { return r.json(); }).then(function (D) { return (D.emojis || []).slice().sort(); }).catch(function () { return []; }));
  }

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
        if (WK.page.article.querySelector('[data-v^="live."]')) fill(WK.page.article);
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
    var s = document.createElement('script'); s.src = '/wiki/edit.js?v=4'; s.defer = true; document.head.appendChild(s);
  } else {
    var offer = function () {
      RPHub.add('<a href="#">Log in to edit the wiki</a>').querySelector('a').addEventListener('click', function (e) {
        e.preventDefault(); if (window.RV && RV.login) RV.login(); else location.href = '/profile/';
      });
    };
    if (window.RPHub) offer(); else document.addEventListener('rphub', offer, { once: true });
  }
})();
