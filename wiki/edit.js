// Editing the wiki: for players with the Wiki Contributor role in The Render Room (loaded by wk.js when logged in).
// Adds rows to the Community Hub: "Edit this page" (on article pages), "Write a new page", and the review queue.
// In edit mode, click any outlined text to rewrite it, or "+ add a section here" to add something new.
// Changes stay in this browser (localStorage "wk_draft:<page>") until they're sent; the Wiki Owner approves them
// on /wiki/review/ before anyone else sees them.
(function () {
  'use strict';
  var WK = window.WK;
  if (!WK || !WK.token()) return;
  var P = WK.page;
  var whenHub = function (fn) { if (window.RPHub) fn(); else document.addEventListener('rphub', fn, { once: true }); };

  WK.api('/api/wiki/me').then(function (me) {
    WK.me = me;
    document.dispatchEvent(new Event('wkme'));
    if (!me.contributor) return;
    whenHub(function () {
      if (P) RPHub.add('<a href="#" data-wk-edit>&#9998; Edit this page</a>').querySelector('a').addEventListener('click', function (e) { e.preventDefault(); enter(); });
      RPHub.add('<a href="/wiki/community/?new">+ Write a new page</a>');
      RPHub.add(me.owner
        ? '<a href="/wiki/review/">Review queue' + (me.waiting ? ' (' + me.waiting + ' waiting)' : '') + '</a>'
        : '<a href="/wiki/review/">Your edits' + (me.mine ? ' (' + me.mine + ' waiting)' : '') + '</a>');
    });
    if (P && /[?&]edit\b/.test(location.search)) enter();
  }).catch(function (e) {   // not logged in any more, or the bot is away: no editing this time
    WK.me = { contributor: false, owner: false, error: e.message };
    document.dispatchEvent(new Event('wkme'));
    // say why in the hub, so it isn't a mystery
    whenHub(function () {
      var row = RPHub.add('');
      row.textContent = /log in/i.test(e.message) ? '' : 'Wiki editing: ' + e.message;
      if (/log in/i.test(e.message)) {
        row.innerHTML = '<a href="#">Log in again to edit the wiki</a>';
        row.querySelector('a').addEventListener('click', function (ev) { ev.preventDefault(); if (window.RV && RV.login) RV.login(); else location.href = '/profile/'; });
      }
    });
  });

  if (!P) return;

  // ---------------------------------------------------------------- edit mode
  var DRAFT = 'wk_draft:' + P.slug;
  var changes = {};
  try { changes = JSON.parse(localStorage.getItem(DRAFT)) || {}; } catch (e) {}
  var saveDraft = function () { try { if (Object.keys(changes).length) localStorage.setItem(DRAFT, JSON.stringify(changes)); else localStorage.removeItem(DRAFT); } catch (e) {} };
  var before = {};   // each block as it was when edit mode opened, for "put it back"
  var on = false, bar, ed;
  var NAMES = { P: 'paragraph', H2: 'heading', H3: 'heading', H4: 'heading', LI: 'list item', TD: 'table cell', TH: 'table heading', DT: 'term', DD: 'definition', BLOCKQUOTE: 'quote', SPAN: 'box text' };

  function textOf(k) {
    if (changes[k] !== undefined) return changes[k];
    if (P.live[k] !== undefined) return P.live[k];
    return k.charAt(0) === 'b' ? WK.toMd(P.map[k]) || '' : '';
  }
  /** What a block says now, before this browser's changes: the approved text, or the page's own. */
  function base(k) {
    if (P.live[k] !== undefined) return P.live[k];
    if (k.charAt(0) === 'a') return '';
    var t = P.map[k].cloneNode(false); t.innerHTML = before[k]; return WK.toMd(t);
  }
  function boxOf(k) { var a = P.map[k], n = a && a.nextElementSibling; return n && n.classList.contains('wk-ins') && n.getAttribute('data-wk') === k ? n : null; }
  function mark(k) {
    if (k.charAt(0) === 'b') {
      var el = P.map[k];
      if (P.live[k] === undefined && WK.toMd(el) === null) return;   // holds something the editor can't keep (an icon list, a badge)
      el.classList.add('wk-ed'); el.setAttribute('data-wk-key', k);
      el.classList.toggle('wk-changed', changes[k] !== undefined);
    } else {
      var box = boxOf(k), after = box || P.map[k];
      if (box) { box.classList.add('wk-ed'); box.setAttribute('data-wk-key', k); box.classList.toggle('wk-changed', changes[k] !== undefined); }
      var plus = after.nextElementSibling;
      if (!plus || !plus.classList.contains('wk-plus')) {
        plus = document.createElement('button'); plus.type = 'button'; plus.className = 'wk-plus'; plus.setAttribute('data-k', k);
        plus.textContent = box ? '+ edit the added section above' : '+ add a section here';
        after.insertAdjacentElement('afterend', plus);
      }
    }
  }
  function show(k, text) {
    WK.put(P.map, k, text);
    mark(k);
    WK.fill(k.charAt(0) === 'b' ? P.map[k] : boxOf(k) || P.article);
  }
  function count() {
    var n = Object.keys(changes).length;
    bar.querySelector('[data-n]').textContent = n + (n === 1 ? ' change' : ' changes');
    bar.querySelector('[data-send]').disabled = !n;
  }

  function enter() {
    if (on) return;
    on = true;
    document.body.classList.add('wk-editing');
    Object.keys(P.map).forEach(function (k) { if (k.charAt(0) === 'b') before[k] = P.map[k].innerHTML; });
    Object.keys(P.map).forEach(mark);
    Object.keys(changes).forEach(function (k) { if (P.map[k]) show(k, changes[k]); else delete changes[k]; });
    bar = document.createElement('div'); bar.id = 'wkBar';
    bar.innerHTML = '<b>EDITING</b><span data-n></span>' +
      '<input data-sum maxlength="200" placeholder="What did you change? (optional)" aria-label="What did you change?">' +
      '<button class="wk-btn go" data-send>Send for review</button><button class="wk-btn no" data-discard>Discard</button><button class="wk-btn" data-done>Done</button>' +
      '<span class="msg">Click any outlined text to rewrite it. Your changes are saved in this browser until you send them.</span>';
    document.body.appendChild(bar);
    document.body.style.paddingBottom = '120px';
    count();
    bar.querySelector('[data-send]').addEventListener('click', send);
    bar.querySelector('[data-discard]').addEventListener('click', function () { changes = {}; saveDraft(); location.reload(); });
    bar.querySelector('[data-done]').addEventListener('click', function () { saveDraft(); location.href = location.pathname; });
    P.article.addEventListener('click', pick, true);
  }

  function pick(e) {
    if (!on) return;
    var plus = e.target.closest('.wk-plus'), el = e.target.closest('.wk-ed');
    if (!plus && !el) return;
    e.preventDefault(); e.stopPropagation();
    open(plus ? plus.getAttribute('data-k') : el.getAttribute('data-wk-key'));
  }

  // ---------------------------------------------------------------- the editor
  function open(k) {
    if (ed) ed.remove();
    var add = k.charAt(0) === 'a', el = P.map[k];
    var what = add ? (boxOf(k) ? 'Editing an added section' : 'Adding a new section here') : 'Rewriting a ' + (NAMES[el.tagName] || 'block');
    ed = document.createElement('div'); ed.id = 'wkEd';
    ed.innerHTML = '<div class="wk-ed-head"><b>' + what + '</b><span>' + (add ? 'Headings, lists, tip boxes, tables, charts and emojis work here.' : 'One line: bold, italics, code, links, emojis and live numbers.') + '</span>' +
      '<button class="wk-btn x" data-x aria-label="Close">&#10005;</button></div>' +
      '<div class="wk-panes"><div><textarea aria-label="Text"></textarea></div><div class="wk-prev"></div></div>' +
      '<p class="wk-hint">**bold** · *italic* · `code` · [text](/wiki/page) · :fish: for an emoji · {{economy.daily}} is a live number that keeps itself up to date</p>' +
      '<div class="wk-foot"><button class="wk-btn go" data-keep>Keep this change</button>' +
      (changes[k] !== undefined ? '<button class="wk-btn" data-undo>Undo my change</button>' : '') +
      '<button class="wk-btn no" data-remove>' + (add ? 'Remove this section' : 'Remove this text') + '</button>' +
      '<button class="wk-btn" data-x>Cancel</button></div>';
    document.body.appendChild(ed);
    var ta = ed.querySelector('textarea'), prev = ed.querySelector('.wk-prev');
    ta.value = textOf(k);
    var draw = function () { prev.innerHTML = add ? WK.md(ta.value) : WK.inline(ta.value.replace(/\s*\n\s*/g, ' ')); WK.fill(prev); };
    WK.toolbar(ta, add, draw);
    ta.addEventListener('input', draw);
    draw(); ta.focus();
    var close = function () { ed.remove(); ed = null; };
    var keep = function (v) {
      if (!add) v = v.replace(/\s*\n\s*/g, ' ').trim();
      changes[k] = v;
      if (v === base(k)) delete changes[k];   // back to what's there now: not a change
      saveDraft(); show(k, v); count(); close();
    };
    Array.prototype.forEach.call(ed.querySelectorAll('[data-x]'), function (b) { b.addEventListener('click', close); });
    ed.querySelector('[data-keep]').addEventListener('click', function () { keep(ta.value); });
    ed.querySelector('[data-remove]').addEventListener('click', function () { keep(''); });
    var undo = ed.querySelector('[data-undo]');
    if (undo) undo.addEventListener('click', function () {
      delete changes[k]; saveDraft();
      if (add) { WK.put(P.map, k, P.live[k] !== undefined ? P.live[k] : ''); mark(k); }
      else { P.map[k].innerHTML = before[k]; P.map[k].hidden = P.live[k] === '' && !/^(TD|TH)$/.test(P.map[k].tagName); mark(k); }
      count(); close();
    });
    ed.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) keep(ta.value); });
  }

  // ---------------------------------------------------------------- sending
  function send() {
    var btn = bar.querySelector('[data-send]'), msg = bar.querySelector('.msg');
    btn.disabled = true; msg.textContent = 'Sending…';
    WK.api('/api/wiki/submit', { kind: 'blocks', slug: P.slug, changes: changes, summary: bar.querySelector('[data-sum]').value })
      .then(function () {
        changes = {}; saveDraft(); count();
        msg.innerHTML = 'Sent! It goes live once the Wiki Owner approves it. Follow it on <a href="/wiki/review/">your edits</a>.';
      })
      .catch(function (e) { btn.disabled = false; msg.textContent = e.message; });
  }
})();
