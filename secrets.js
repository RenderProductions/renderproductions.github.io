// Backstage achievements: the site's secrets, kept on your Discord account like Render's File Tycoon's and
// Hatty-Hunt's. Found here first (so the pop-up shows at once, logged in or not), saved in this browser
// (localStorage "rp_secrets"), then sent to RendConomy (`__secret achieve <id>`) whenever you're logged in on a
// page that has /rv.js. What your account already holds comes back with `__secret status`.
//
// Loaded by /rv.js, /inventory.js and /face/popup.js (and on its own on TODD's void). From other scripts:
//   RPSecrets.find('bs_cheat_code')      unlock one (does nothing if it's already found)
//   RPSecrets.has('bs_cheat_code')       true / false
// A script that may run before this file has loaded can queue one instead:
//   (window.RPSecretsQ = window.RPSecretsQ || []).push('bs_cheat_code')
//
// Most are worked out from what the site already remembers (the drawer's rp_items_had, rp_flags, the page you're
// on), so they also unlock for anyone who found them before these existed.
//
// Round Trip is the one the bot checks itself (it needs Soon, Friend from r!404), so it only unlocks when
// RendConomy says yes, and only while you're logged in.
(function () {
  'use strict';
  if (window.RPSecrets) return;

  // id: [name, rarity]. Hints and descriptions live in the bot (rendconomy/src/achievements/list.ts).
  var LIST = {
    bs_wrong_turn: ['Wrong Turn', 'common'],
    bs_off_the_map: ['Off the Map', 'rare'],
    bs_knock_knock: ['Knock Knock', 'common'],
    bs_tuning_in: ['Tuning In', 'common'],
    bs_station_to_station: ['Station to Station', 'epic'],
    bs_who_told_you: ['Who Told You?', 'rare'],
    bs_round_trip: ['Round Trip', 'rare'],
    bs_cheat_code: ['Cheat Code', 'common'],
    bs_pest_control: ['Pest Control', 'rare'],
    bs_dont_poke: ["Don't Poke the Face", 'rare'],
    bs_come_back: ['Come Back!', 'common'],
    bs_junk_drawer: ['Junk Drawer', 'common'],
    bs_pack_rat: ['Pack Rat', 'epic'],
    bs_lights_on: ['Lights On', 'rare'],
    bs_tinkerer: ['Tinkerer', 'rare'],
    bs_skeleton_key: ['Skeleton Key', 'rare'],
    bs_whats_in_a_name: ["What's in a Name", 'epic'],
    bs_pleased: ['Pleased to Meet You', 'common'],
    bs_last_straw: ['Last Straw', 'rare'],
    bs_self_defense: ['Self Defense', 'legendary'],
    bs_rewind: ['Rewind', 'epic'],
    bs_root_access: ['Root Access', 'epic'],
    bs_lights_out: ['Lights Out', 'rare']
  };
  var BOT_CHECKED = { bs_round_trip: true };
  var ALL_ITEMS = ['bright_bulb', 'cedars_gun', 'clear_polaroid', 'dead_bulb', 'dubbed_tape', 'hill_marker', 'pail',
    'polaroid', 'popup_shard', 'rusted_key', 'static_cassette', 'tiny_tombstone', 'todd_floppy'];

  function load(k) { try { var v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var GOT = load('rp_secrets'), SENT = load('rp_secrets_sent');
  var keep = function () { save('rp_secrets', GOT); save('rp_secrets_sent', SENT); };

  // ---------------------------------------------------------------- the pop-up
  var RAR = { common: '#9aa4b8', rare: '#4da3ff', epic: '#c49bff', legendary: '#ffb648', mythic: '#ff4f8a' };
  function popup(id) {
    var a = LIST[id];
    if (window.LF && LF.achievement) return LF.achievement({ id: id, name: a[0], rarity: a[1], secret: true });
    // pages without life.js (most of backstage): a small card of our own in the same style
    var box = document.getElementById('rps-toasts');
    if (!box) {
      var st = document.createElement('style');
      st.textContent = '#rps-toasts{position:fixed;right:14px;bottom:14px;z-index:2147483000;display:flex;flex-direction:column;gap:8px;pointer-events:none}' +
        '.rps-t{pointer-events:auto;min-width:220px;max-width:320px;padding:10px 14px;background:#0b0f1a;color:#e9edf6;border:2px solid var(--c);' +
        'box-shadow:0 0 18px color-mix(in srgb,var(--c) 45%,transparent);font:15px/1.3 "Courier New",monospace;animation:rpsIn .35s ease-out;cursor:pointer}' +
        '.rps-t small{display:block;color:var(--c);font-size:11px;letter-spacing:1px;text-transform:uppercase}.rps-t b{font-size:17px}' +
        '.rps-t.out{opacity:0;transform:translateY(10px);transition:.5s}@keyframes rpsIn{from{opacity:0;transform:translateY(14px)}}' +
        '@media (prefers-reduced-motion:reduce){.rps-t{animation:none}}';
      document.head.appendChild(st);
      box = document.createElement('div'); box.id = 'rps-toasts'; box.setAttribute('aria-live', 'polite');
      document.body.appendChild(box);
    }
    var t = document.createElement('div');
    t.className = 'rps-t'; t.style.setProperty('--c', RAR[a[1]] || '#ffe600');
    t.innerHTML = '<small>Secret achievement · ' + a[1] + '</small><b></b>';
    t.querySelector('b').textContent = a[0];
    t.onclick = function () { t.remove(); };
    box.appendChild(t);
    setTimeout(function () { t.classList.add('out'); setTimeout(function () { t.remove(); }, 500); }, 6500);
  }

  // ---------------------------------------------------------------- talking to RendConomy
  function loggedIn() { return !!(window.RV && RV.me && RV.me() && RV.token && RV.token()); }
  function withGuild() {
    if (RV.guild()) return Promise.resolve(RV.guild());
    return RV.servers().then(function (l) { if (!l.length) throw new Error('play in a server with the bot first'); RV.setGuild(l[0].id); return l[0].id; });
  }
  var sending = false;
  function send() {
    if (sending || !loggedIn()) return;
    var todo = Object.keys(GOT).filter(function (id) { return !SENT[id] && LIST[id] && !BOT_CHECKED[id]; });
    if (!todo.length) return;
    sending = true;
    (function next() {
      var id = todo.shift();
      if (!id) { sending = false; keep(); return; }
      withGuild().then(function () { return RV.run('__secret achieve ' + id); })
        .then(function () { SENT[id] = Date.now(); next(); })
        .catch(function () { sending = false; keep(); });
    })();
  }
  var merged = false;
  function merge() {
    if (merged || !loggedIn()) return;
    merged = true;
    withGuild().then(function () { return RV.run('__secret status'); }).then(function (r) {
      var ids = (r && r.secrets && r.secrets.achievements) || [];
      ids.forEach(function (id) { if (LIST[id]) { if (!GOT[id]) GOT[id] = Date.now(); SENT[id] = SENT[id] || Date.now(); } });
      keep(); send();
    }).catch(function () { merged = false; });
  }

  // ---------------------------------------------------------------- finding one
  function find(id) {
    if (!LIST[id] || GOT[id]) return false;
    if (BOT_CHECKED[id]) {
      if (!loggedIn()) return false;
      withGuild().then(function () { return RV.run('__secret achieve ' + id); }).then(function (r) {
        var text = String((r && r.content) || '');
        if (GOT[id] || !/^\*\*Achievement unlocked|^Already unlocked/.test(text)) return;
        GOT[id] = SENT[id] = Date.now(); keep();
        if (/^\*\*Achievement/.test(text)) popup(id);
      }).catch(function () {});
      return true;
    }
    GOT[id] = Date.now(); keep();
    popup(id);
    send();
    return true;
  }

  // what the site already remembers
  function derive() {
    var had = load('rp_items_had'), now = load('rp_items'), flags = load('rp_flags');
    var ever = function (i) { return !!(had[i] || now[i]); };
    var p = location.pathname;
    if (flags.sent_backstage) find('bs_wrong_turn');
    if (/^\/backstage\/toddguts\//.test(p)) find('bs_off_the_map');
    if (/^\/backstage\/marquez\//.test(p)) find('bs_knock_knock');
    if (ALL_ITEMS.some(ever)) find('bs_junk_drawer');
    if (ALL_ITEMS.every(ever)) find('bs_pack_rat');
    if (ever('tiny_tombstone')) find('bs_pest_control');
    if (ever('bright_bulb')) find('bs_lights_on');
    if (ever('clear_polaroid') && ever('dubbed_tape') && ever('hill_marker')) find('bs_tinkerer');
    if (ever('cedars_gun')) find('bs_self_defense');
    if (flags.wonder_unlocked) find('bs_skeleton_key');
    if (flags.marquez_cedar) find('bs_whats_in_a_name');
    if (flags.todd_dead) find('bs_rewind');
  }

  window.RPSecrets = {
    find: find,
    has: function (id) { return !!GOT[id]; },
    list: function () { return Object.keys(GOT).filter(function (id) { return LIST[id]; }); },
    all: function () { return Object.keys(LIST); }
  };

  function start() {
    var q = window.RPSecretsQ || [];
    window.RPSecretsQ = { push: function (id) { find(id); } };
    q.forEach(find);
    derive();
    document.addEventListener('rp:items', derive);
    window.addEventListener('storage', function (e) { if (e.key === 'rp_flags' || e.key === 'rp_items_had' || e.key === 'rp_items') derive(); });
    // RV may arrive after this file (or not at all): sync when it does
    var tries = 0;
    (function waitRV() {
      if (window.RV && RV.me) { merge(); send(); document.addEventListener('rv:guild', function () { merged = false; merge(); }); return; }
      if (++tries < 40) setTimeout(waitRV, 250);
    })();
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
