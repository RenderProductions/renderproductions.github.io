// Hatty-Hunt: shoot the Hattians before they get away.
// The Hattians move with the user's Scratch engine (Hattys_Grand_Engine_Remake.sb3), ported 1:1: same
// numbers, same 30 ticks a second, same quirks (sub-stepped moves, step-ups, slips, wall slides, wall jumps).
// Their AI only "presses the keys". World units are Scratch pixels, y points up, the world is 1600 × 900.
'use strict';
(() => {
  const W = 1600, H = 900, DT = 1 / 30, G = -0.9;
  const $ = (id) => document.getElementById(id);
  const cv = $('game'), cx = cv.getContext('2d');

  // ---------------------------------------------------------------- art
  // [rotation centre x, y] from the Scratch costumes: the sprite's position is this point
  const RC = { walk1: [43.24, 50.07], walk2: [45.93, 47.85], walk3: [47.47, 45.35], walk4: [43.24, 50.07], walk5: [45.93, 47.85], walk6: [47.47, 45.35],
    idle: [28.85, 44.07], wall: [61.51, 57.98], jump: [24.29, 70.49], fall: [32.64, 59.07],
    panic1: [48.31, 42.94], panic2: [49.28, 42.38], panic3: [49.54, 43.18], panic4: [48.31, 42.94], panic5: [49.28, 42.38], panic6: [49.54, 43.18],
    jumpPanic: [49.65, 51.43], idlePanic: [33.34, 43.02], fallPanic: [36.61, 51.86], notice: [35.67, 43.02], taunt1: [35.67, 43.02], taunt2: [37.6, 41.13], die: [49.62, 42.52] };
  const IMG = {};
  for (const k in RC) { const i = new Image(); i.src = 'sprites/' + k + '.svg'; IMG[k] = i; }
  const FAR = new Image(); FAR.src = 'bg/far.svg';
  const MID = new Image(); MID.src = 'bg/mid.svg';
  // ?bg=new: the proposed parallax (bg/proposal/), not the default until it's approved. Each layer is
  // 2000 wide (200 to spare each side); farther layers slide more, so the playfield stays put.
  const NEWBG = /[?&]bg=new\b/.test(location.search) ? [['1-sky', 60], ['2-mountains', 48], ['3-city', 36], ['4-hills', 26], ['5-forest', 16], ['6-cliffs', 6]].map(([n, k]) => {
    const i = new Image(); i.src = 'bg/proposal/' + n + '.svg'; return { i, k, tall: n === '1-sky' };
  }) : null;

  // ---------------------------------------------------------------- the level (x, y = bottom-left, y up)
  const GROUND = 90;
  const SOLIDS = [{ x: 0, y: 0, w: W, h: GROUND }];
  const side = [{ x: 0, y: GROUND, w: 330, h: 110 }, { x: 0, y: 200, w: 210, h: 120 },
    { x: 40, y: 430, w: 250, h: 22 }, { x: 0, y: 560, w: 190, h: 22 }, { x: 70, y: 690, w: 220, h: 22 }];
  for (const r of side) { SOLIDS.push(r); SOLIDS.push({ x: W - r.x - r.w, y: r.y, w: r.w, h: r.h }); }
  SOLIDS.push({ x: 690, y: 320, w: 220, h: 22 });
  const BOUNDS = [{ x: -60, y: -100, w: 60, h: 1400 }, { x: W, y: -100, w: 60, h: 1400 }, { x: -60, y: H + 260, w: W + 120, h: 60 }];
  const ALL = SOLIDS.concat(BOUNDS);
  // cover: drawn in front of the Hattians, and shots into it hit the leaves
  const BUSHES = [{ x: 500, y: GROUND, w: 170, h: 78 }, { x: 1100, y: GROUND, w: 170, h: 78 }, { x: 800, y: GROUND, w: 130, h: 60 }];

  const overlaps = (x0, x1, y0, y1, r) => x1 > r.x && x0 < r.x + r.w && y1 > r.y && y0 < r.y + r.h;
  const solidBox = (x0, x1, y0, y1) => { for (const r of ALL) if (overlaps(x0, x1, y0, y1, r)) return r; return null; };
  // the engine's "Hitbox" costume: 47.4 × 83.1, centre at (23.7, 42.8) from its top-left
  const solid = (h) => solidBox(h.x - 23.7, h.x + 23.7, h.y - 40.3, h.y + 42.8);

  // ---------------------------------------------------------------- the engine (Player sprite, 1:1)
  function checkWall(h) {
    if (h.fall < 2) { h.wall = 0; return; }
    h.wall = solidBox(h.x - 31.06, h.x + 31.06, h.y - 3.2, h.y + 3.2) ? 1 : 0;   // "Hitbox Wallslide"
  }
  function slip(h) {
    h.y -= 2; h.x += 1;
    if (!solid(h)) { h.fall = 9; h.sx += 1; return; }
    h.x -= 2;
    if (!solid(h)) { h.fall = 9; h.sx -= 1; return; }
    h.y += 2; h.x += 1;
  }
  function collideX(h, last) {
    checkWall(h);
    h.y += 1;
    if (solid(h)) {
      h.y += 1;
      if (solid(h)) { h.y -= 2; h.x = last; h.sx = 0; return; }
      h.sx *= 0.7;
    }
    h.sx *= 0.9;
    slip(h);
  }
  function collideY(h, last) {
    h.y = last;
    if (h.sy > 0) { h.sy = 0; return; }
    if (h.fall > 0) { h.fall = 0; slip(h); }
    h.sy *= 0.5;
  }
  function physics(h) {
    // _ControlUpDown
    if (h.jump) {
      if (h.wall > 0 && h.jumping === 0) { h.jumping = 1; h.fall = 3; h.wall = 0; h.dir = -h.dir; h.sx = h.dir * 7; h.longjump = 12; }
      if (h.fall < 5 && h.jumping === 0) { h.jumping = 1; h.fall = 3; }
      if (h.jumping > 0 && h.jumping < 6) { h.jumping++; h.sy = 12; }
    } else h.jumping = 0;
    h.sy += G;
    if (h.wall > 0) { checkWall(h); if (h.sy < 0) h.sy *= 0.7; }
    // _ControlLeftRight (keyX may be analog here: the AI walks at 0.55 and panics at 1.25)
    if (h.longjump > 0) h.longjump--;
    else if (h.keyX === 0) {
      if (h.fall > 2 && h.wall < 1) h.sx *= 0.98;
      else { if (Math.abs(h.sx) < 1) { h.frame = 0; h.sx = 0; } else h.frame += 0.5; h.sx *= 0.8; }
    } else { h.sx += h.keyX * 1.7; h.dir = h.keyX > 0 ? 1 : -1; h.frame += Math.min(1, Math.abs(h.keyX)); h.sx *= 0.8; }
    // _Move: Scratch's "repeat" rounds its count, the step size doesn't
    const steps = Math.abs(h.sx) + Math.abs(h.sy), n = Math.round(steps);
    h.fall++;
    for (let i = 0; i < n; i++) {
      let last = h.x; h.x += h.sx / steps; if (solid(h)) collideX(h, last);
      last = h.y; h.y += h.sy / steps; if (solid(h)) collideY(h, last);
    }
  }

  // ---------------------------------------------------------------- game state
  const S = { mode: 'title', round: 0, score: 0, best: 0, shells: 0, hits: 0, spawned: 0, quota: 0, total: 8, time: 0, streak: 0, spawnT: 0, endT: 0 };
  try { S.best = +localStorage.getItem('hatty_best') || 0; } catch (e) {}
  let hats = [], parts = [], pops = [], flash = 0, shake = 0;
  // ---------------------------------------------------------------- settings (kept in this browser)
  const DEF = { blood: '#930d14', amount: 1, cross: '#ffe600', vol: 0.8, shake: true, flash: true };
  const SET = Object.assign({}, DEF);
  try { Object.assign(SET, JSON.parse(localStorage.getItem('hatty_settings')) || {}); } catch (e) {}
  const saveSet = () => { try { localStorage.setItem('hatty_settings', JSON.stringify(SET)); } catch (e) {} };
  // four shades of the chosen blood colour (or any hue at all, for Rainbow)
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f > 1 ? v + (255 - v) * (f - 1) : v * f))));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  }
  const bloodColor = (i) => SET.blood === 'rainbow' ? `hsl(${Math.floor(Math.random() * 360)},85%,${45 + (i % 3) * 7}%)` : shade(SET.blood, [0.82, 1, 0.64, 1.15][i % 4]);
  const mouse = { x: W / 2, y: H / 2, lx: W / 2, ly: H / 2, vx: 0, vy: 0, on: false, px: W / 2, py: H / 2 };
  const rnd = (a, b) => a + Math.random() * (b - a);

  function params() {
    const r = S.round;
    return { react: Math.max(0.12, 0.5 - 0.04 * (r - 1)), lead: Math.min(0.3, 0.05 * (r - 1)), R: 200 + 12 * r,
      field: Math.min(5, 2 + Math.floor(r / 2)), boost: Math.min(1.8, 1.45 + 0.03 * r) };
  }
  let P = params();

  function spawn() {
    const x = rnd(120, W - 120);
    hats.push({ x, y: H + 60, px: x, py: H + 60, sx: 0, sy: 0, fall: 9, jumping: 0, wall: 0, longjump: 0, frame: 0, dir: Math.random() < 0.5 ? 1 : -1,
      keyX: 0, jump: false, state: 'wander', t: 0, next: rnd(0.5, 1.5), sense: 0, react: P.react * rnd(0.8, 1.25), threat: null, bang: 0, dead: false, deadT: 0, until: 0, bush: null, gold: false });
    S.spawned++;
  }

  function setState(h, s, dur) { h.state = s; h.t = 0; h.until = dur || 0; if (s !== 'hide') h.bush = null; }
  function scare(h, x, y, quick) {
    h.threat = { x, y };
    if (h.state === 'flee') { h.until = Math.max(h.until, h.t + 1); return; }
    if (quick) setState(h, 'flee', rnd(1.4, 2.4)); else { setState(h, 'notice', 0.22); h.bang = 0.6; }
    if (quick) h.bang = 0.6;
  }

  // ---------------------------------------------------------------- the Hattian AI: it only presses keys
  const onGround = (h) => h.fall < 2;
  function blockedAhead(h, d) { const reach = 54 + Math.abs(h.sx) * 5, p = h.x + d * 24, q = h.x + d * reach; return !!solidBox(Math.min(p, q), Math.max(p, q), h.y - 38, h.y + 30); }
  function ai(h) {
    h.t += DT; h.jump = false; h.bang = Math.max(0, h.bang - DT);
    if (h.dead) { h.keyX = 0; h.deadT += DT; return; }
    // what it sees: where the crosshair is heading, not just where it is
    if (mouse.on && S.mode === 'play') {
      const tx = mouse.x + mouse.vx * P.lead, ty = mouse.y + mouse.vy * P.lead;
      const near = Math.hypot(tx - h.x, ty - h.y) < P.R;
      if (near && (h.state === 'wander' || h.state === 'taunt')) {
        h.sense += DT;
        if (h.sense >= h.react) { h.sense = 0; scare(h, tx, ty, false); }
      } else if (!near) h.sense = 0;
      if (near && h.state === 'flee') { h.threat = { x: tx, y: ty }; h.until = Math.max(h.until, h.t + 0.5); }
      if (near && h.state === 'hide' && Math.hypot(tx - h.x, ty - h.y) < P.R * 0.45) scare(h, tx, ty, true);
    }
    switch (h.state) {
      case 'wander': {
        if (h.t > h.next) {
          h.t = 0; h.next = rnd(0.8, 2.6);
          const r = Math.random();
          h.keyX = r < 0.35 ? 0 : (Math.random() < 0.5 ? -1 : 1) * 0.55;
          if (r > 0.9 && onGround(h)) h.hop = 6;
        }
        if (h.keyX && onGround(h) && blockedAhead(h, Math.sign(h.keyX))) { if (Math.random() < 0.5) h.hop = 6; else h.keyX = -h.keyX; }
        if (h.hop > 0) { h.jump = true; h.hop--; }
        break;
      }
      case 'notice': h.keyX = 0; if (h.t > h.until) setState(h, 'flee', rnd(1.4, 2.4)); break;
      case 'flee': {
        const th = h.threat || { x: h.x, y: h.y };
        let d = Math.sign(h.x - th.x) || h.dir;
        // nearby cover in the way it's running: go hide in it
        if (!h.bush && onGround(h) && Math.abs(h.y - 40.3 - GROUND) < 4) {
          const b = BUSHES.find((b) => Math.sign(b.x - h.x) === d && Math.abs(b.x - h.x) < 320 && Math.abs(b.x - th.x) > 120);
          if (b) h.bush = b;
        }
        if (h.bush) {
          d = Math.sign(h.bush.x - h.x) || d;
          if (Math.abs(h.bush.x - h.x) < 18) { const b = h.bush; setState(h, 'hide', rnd(1.5, 3.2)); h.bush = b; h.keyX = 0; break; }
        }
        h.keyX = d * P.boost;
        if (onGround(h) && blockedAhead(h, d)) h.hop = 6;
        if (h.wall > 0 && Math.random() < 0.5) h.hop = 4;            // wall jump off it
        if (onGround(h) && Math.random() < 0.025) h.hop = 6;          // panic hops
        if (h.hop > 0) { h.jump = true; h.hop--; }
        if (h.t > h.until) setState(h, 'wander');
        break;
      }
      case 'hide': h.keyX = 0; if (h.t > h.until) setState(h, 'wander'); break;
      case 'taunt': h.keyX = 0; if (h.t > h.until) setState(h, 'wander'); break;
    }
  }

  const WALK = ['walk1', 'walk2', 'walk3', 'idle', 'walk4', 'walk5', 'walk6', 'idle'];
  const PANIC = ['panic1', 'panic2', 'panic3', 'idlePanic', 'panic4', 'panic5', 'panic6', 'idlePanic'];
  function costume(h) {
    if (h.dead) return 'die';
    const panic = h.state === 'flee' || h.state === 'hide';
    if (h.wall > 0 && h.sy <= 0) return 'wall';   // rising past a ledge's side isn't a wall slide
    if (h.fall > 1) return h.sy > 0 ? (panic ? 'jumpPanic' : 'jump') : (panic ? 'fallPanic' : 'fall');
    if (h.state === 'notice') return 'notice';
    if (h.state === 'taunt') return Math.floor(h.t * 6) % 2 ? 'taunt2' : 'taunt1';
    // the stride from the engine and the TODD fight: three frames, the feet-down Idle, three more, Idle again
    if (h.frame > 0) return (panic ? PANIC : WALK)[Math.floor(h.frame) % 8];
    return panic ? 'idlePanic' : 'idle';
  }

  // ---------------------------------------------------------------- shooting
  function inBush(x, y) {
    return BUSHES.find((b) => { const dx = (x - b.x) / (b.w / 2), dy = (y - b.y) / b.h; return dy >= 0 && dx * dx + dy * dy <= 1; });
  }
  function shoot(x, y) {
    if (S.paused || S.mode !== 'play' || S.shells <= 0) return;
    S.shells--; sfx.shot(); if (SET.flash) flash = 0.06; if (SET.shake) shake = 6;
    const bush = inBush(x, y);
    let hit = null, best = 1e9;
    if (!bush) for (const h of hats) {
      if (h.dead) continue;
      if (x > h.x - 27 && x < h.x + 27 && y > h.y - 44 && y < h.y + 47) { const d = Math.hypot(x - h.x, y - h.y); if (d < best) { best = d; hit = h; } }
    }
    if (hit) kill(hit, x, y);
    else {
      S.streak = 0;
      if (bush) { bush.rustle = 0.4; leaves(x, y); }
      pops.push({ x, y, text: 'MISS', t: 0, c: '#ffffff' });
      // the ones that saw it laugh at you
      let laughed = false;
      for (const h of hats) if (!h.dead && h.state !== 'flee' && h.state !== 'hide' && onGround(h) && Math.random() < 0.6) { setState(h, 'taunt', 1.3); laughed = true; }
      if (laughed) sfx.laugh();
    }
    for (const h of hats) if (!h.dead && Math.hypot(h.x - x, h.y - y) < P.R * 1.3) scare(h, x, y, !mouse.on);
    hud();
    if (S.shells <= 0 && S.hits < S.quota) S.endT = 0.9;
  }
  function kill(h, x, y) {
    const air = h.fall > 1;
    h.dead = true; h.deadT = 0; h.state = 'dead'; h.dieStep = 0; h.wall = 0;
    const pts = Math.round(100 * (1 + 0.25 * S.streak)) + (air ? 50 : 0);
    S.score += pts; S.hits++; S.streak++;
    pops.push({ x: h.x, y: h.y + 60, text: (air ? 'AIR SHOT +' : '+') + pts, t: 0, c: air ? '#ffe600' : '#ffffff' });
    blood(x, y, h.x >= x ? 1 : -1);
    sfx.play('oops'); sfx.play('wah'); if (SET.shake) shake = 12;
  }

  // ---------------------------------------------------------------- blood: each drop is a ray through the scene
  // Drops fly under gravity; each tick the segment they travel is marched against the level, and where it
  // first enters a ledge or wall the drop is painted onto that surface (clipped to it) on a stain layer that
  // stays for the whole run.
  const stain = document.createElement('canvas'); stain.width = W; stain.height = H;
  const sx = stain.getContext('2d');
  function blood(x, y, away) {
    for (let i = 0, n = Math.round(70 * SET.amount); i < n; i++) {
      const a = rnd(0, Math.PI * 2), sp = rnd(3, 15);
      parts.push({ x, y, vx: Math.cos(a) * sp + away * 2.5, vy: Math.sin(a) * sp + 4, r: rnd(1.5, 4.5), c: bloodColor(i), life: 3, leaf: false });
    }
    // a puff where it lands
    if (SET.amount > 0) parts.push({ x, y, vx: 0, vy: 0, r: 26, c: bloodColor(1), life: 0.12, puff: true });
  }
  function leaves(x, y) {
    for (let i = 0; i < 12; i++) { const a = rnd(0, Math.PI * 2), sp = rnd(2, 6); parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 3, r: rnd(2, 4), c: '#217632', life: 1.2, leaf: true }); }
  }
  function splat(p, hx, hy, r) {
    const X = hx, Y = H - hy;
    sx.save();
    sx.beginPath(); sx.rect(r.x, H - r.y - r.h, r.w, r.h); sx.clip();
    sx.fillStyle = p.c;
    sx.beginPath(); sx.arc(X, Y, p.r * 1.4, 0, Math.PI * 2); sx.fill();
    // a streak along the way it was flying
    const len = Math.min(18, Math.hypot(p.vx, p.vy) * 1.2), ang = Math.atan2(-p.vy, p.vx);
    sx.translate(X, Y); sx.rotate(ang);
    sx.beginPath(); sx.ellipse(len / 2, 0, len / 2 + p.r, p.r * 0.7, 0, 0, Math.PI * 2); sx.fill();
    sx.restore();
    // drips under a ledge's underside
    if (hy <= r.y + 2 && Math.random() < 0.5) {
      sx.save(); sx.fillStyle = p.c; sx.fillRect(X - 1, Y, 2, rnd(4, 14)); sx.restore();
    }
  }
  function stepParts() {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= DT;
      if (p.puff) { p.r += 3; if (p.life <= 0) parts.splice(i, 1); continue; }
      p.vy -= p.leaf ? 0.25 : 0.7; p.vx *= p.leaf ? 0.95 : 0.99;
      const nx = p.x + p.vx, ny = p.y + p.vy, d = Math.hypot(p.vx, p.vy), n = Math.max(1, Math.ceil(d / 2));
      let landed = false;
      if (!p.leaf) for (let k = 1; k <= n; k++) {
        const qx = p.x + (p.vx * k) / n, qy = p.y + (p.vy * k) / n;
        for (const r of SOLIDS) if (qx >= r.x && qx <= r.x + r.w && qy >= r.y && qy <= r.y + r.h) { splat(p, qx, qy, r); landed = true; break; }
        if (landed) break;
      }
      p.x = nx; p.y = ny;
      if (landed || p.life <= 0 || p.y < -40 || p.x < -40 || p.x > W + 40) parts.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------- rounds
  function newGame() {
    S.round = 0; S.score = 0; S.streak = 0; hats = []; parts = []; pops = [];
    sx.clearRect(0, 0, W, H);
    nextRound();
  }
  function nextRound() {
    S.round++; P = params();
    S.total = 8; S.quota = Math.min(7, 3 + Math.ceil(S.round / 2)); S.shells = S.total + 4;
    S.hits = 0; S.spawned = 0; S.time = 35; S.spawnT = 1.2; S.endT = 0;
    hats = hats.filter((h) => h.dead);
    S.mode = 'intro'; S.introT = 1.8;
    banner(`ROUND ${S.round}`, `Hit ${S.quota} of ${S.total}`);
    hud();
  }
  function endRound() {
    const pass = S.hits >= S.quota;
    for (const h of hats) if (!h.dead) setState(h, 'taunt', 99);
    if (pass) {
      const bonus = S.shells * 50 + Math.floor(S.time) * 10;
      S.score += bonus;
      S.mode = 'clear'; S.clearT = 2.4;
      banner('ROUND CLEAR', `+${bonus} bonus · ${S.shells} shells, ${Math.floor(S.time)}s left`);
    } else {
      S.mode = 'over';
      if (S.score > S.best) { S.best = S.score; try { localStorage.setItem('hatty_best', S.best); } catch (e) {} }
      over();
    }
    hud();
  }

  function tick() {
    if (S.paused) return;
    // the crosshair's speed (the Hattians lead it)
    mouse.vx = mouse.vx * 0.5 + ((mouse.x - mouse.lx) / DT) * 0.5; mouse.vy = mouse.vy * 0.5 + ((mouse.y - mouse.ly) / DT) * 0.5;
    mouse.lx = mouse.x; mouse.ly = mouse.y;
    if (S.mode === 'intro') { S.introT -= DT; if (S.introT <= 0) { S.mode = 'play'; banner(); } }
    if (S.mode === 'clear') { S.clearT -= DT; if (S.clearT <= 0) nextRound(); }
    if (S.mode === 'play') {
      S.time -= DT;
      const alive = hats.filter((h) => !h.dead).length;
      S.spawnT -= DT;
      if (S.spawned < S.total && alive < P.field && S.spawnT <= 0) { spawn(); S.spawnT = rnd(0.5, 1.1); }
      if (S.endT > 0) { S.endT -= DT; if (S.endT <= 0) endRound(); }
      else if (S.time <= 0 || (S.spawned >= S.total && alive === 0)) endRound();
      if (Math.floor(S.time * 30) % 15 === 0) hud();
    }
    for (const h of hats) { h.px = h.x; h.py = h.y; if (h.dead) { h.dieStep++; continue; } ai(h); physics(h); }
    hats = hats.filter((h) => !(h.dead && h.dieStep > 11));
    stepParts();
    for (const p of pops) p.t += DT;
    pops = pops.filter((p) => p.t < 1);
    for (const b of BUSHES) b.rustle = Math.max(0, (b.rustle || 0) - DT);
    flash = Math.max(0, flash - DT); shake *= 0.8;
  }

  // ---------------------------------------------------------------- drawing
  let scale = 1;
  function resize() {
    const box = cv.parentElement.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(box.width * dpr); cv.height = Math.round(box.height * dpr);
    scale = cv.width / W;
  }
  addEventListener('resize', resize);

  function layer(img, k, sc, baseY, gap, haze) {
    if (!img.complete || !img.naturalWidth) return;
    const w = img.naturalWidth * sc, h = img.naturalHeight * sc, off = -((mouse.px - W / 2) / (W / 2)) * k, offY = ((mouse.py - H / 2) / (H / 2)) * k * 0.3;
    for (let x = -w + (off % (w + gap)) - (w + gap); x < W + w; x += w + gap) cx.drawImage(img, x, baseY - h + offY, w, h);
    if (haze) { cx.fillStyle = haze; cx.fillRect(0, 0, W, H); }
  }
  function drawLedge(r) {
    const X = r.x, Y = H - r.y - r.h;
    cx.fillStyle = '#7e6023'; cx.strokeStyle = '#453413'; cx.lineWidth = 2;
    cx.fillRect(X, Y, r.w, r.h); cx.strokeRect(X + 1, Y + 1, r.w - 2, r.h - 2);
    // grass on top, jagged underneath like the trees
    const gh = Math.min(16, r.h * 0.7);
    cx.fillStyle = '#217632'; cx.strokeStyle = '#13451d';
    cx.beginPath(); cx.moveTo(X, Y); cx.lineTo(X + r.w, Y); cx.lineTo(X + r.w, Y + gh);
    for (let x = X + r.w, i = 0; x > X; x -= 18, i++) cx.lineTo(Math.max(X, x - 9), Y + gh + (i % 2 ? 2 : 7));
    cx.lineTo(X, Y + gh); cx.closePath(); cx.fill(); cx.stroke();
  }
  function drawBush(b) {
    const X = b.x + (b.rustle ? Math.sin(b.rustle * 60) * 3 : 0), Y = H - b.y, w = b.w, h = b.h;
    cx.fillStyle = '#217632'; cx.strokeStyle = '#13451d'; cx.lineWidth = 2; cx.lineJoin = 'miter';
    const blob = (ox, sw, sh) => {
      cx.beginPath(); cx.moveTo(X + ox - sw / 2, Y);
      cx.lineTo(X + ox - sw / 2 + sw * 0.08, Y - sh * 0.55); cx.lineTo(X + ox - sw * 0.22, Y - sh * 0.8); cx.lineTo(X + ox - sw * 0.05, Y - sh * 0.7);
      cx.lineTo(X + ox + sw * 0.08, Y - sh); cx.lineTo(X + ox + sw * 0.28, Y - sh * 0.72); cx.lineTo(X + ox + sw / 2 - sw * 0.06, Y - sh * 0.5);
      cx.lineTo(X + ox + sw / 2, Y); cx.closePath(); cx.fill(); cx.stroke();
    };
    blob(-w * 0.25, w * 0.55, h * 0.8); blob(w * 0.25, w * 0.55, h * 0.75); blob(0, w * 0.6, h);
  }
  // the run bounces: airborne stride frames are lifted, the feet-down frames sit on the floor
  const BOB = [5, 10, 5, 0, 5, 10, 5, 0];
  function drawHat(h, a) {
    const k = costume(h), img = IMG[k], rc = RC[k];
    if (!img.complete || !img.naturalWidth) return;
    const x = h.px + (h.x - h.px) * a, y = h.py + (h.y - h.py) * a, X = x, Y = H - y;
    if (h.dead) { drawDying(h, img, rc, X, Y); return; }
    let lift = 0, lean = 0;
    if (h.fall < 2 && h.frame > 0 && /^(walk|panic|idle)/.test(k)) {
      const panic = h.state === 'flee';
      lift = BOB[Math.floor(h.frame) % 8] * (panic ? 1.2 : 0.4);
      lean = panic ? 0.12 : 0;
    }
    cx.save();
    cx.translate(X, Y - lift); if (h.dir < 0) cx.scale(-1, 1);
    if (lean) cx.rotate(lean);
    cx.drawImage(img, -rc[0], -rc[1]);
    cx.restore();
    // fear particles: the "!" when it notices you, sweat while it runs
    if (!h.dead && h.bang > 0) {
      cx.save(); cx.fillStyle = '#e8141c'; cx.strokeStyle = '#000'; cx.lineWidth = 2;
      const bx = X + 18, by = Y - 70 - (0.6 - h.bang) * 20;
      cx.beginPath(); cx.moveTo(bx - 6, by - 22); cx.lineTo(bx + 6, by - 22); cx.lineTo(bx + 2, by); cx.lineTo(bx - 2, by); cx.closePath(); cx.fill(); cx.stroke();
      cx.beginPath(); cx.arc(bx, by + 8, 4, 0, Math.PI * 2); cx.fill(); cx.stroke(); cx.restore();
    }
    if (!h.dead && (h.state === 'flee' || h.state === 'hide') && Math.floor(h.t * 8) % 3 === 0) {
      cx.save(); cx.fillStyle = '#5fd8f0'; cx.strokeStyle = '#1a7e93'; cx.lineWidth = 1.5;
      const sx2 = X - h.dir * 22, sy2 = Y - 40 + ((h.t * 60) % 14);
      cx.beginPath(); cx.moveTo(sx2, sy2 - 7); cx.quadraticCurveTo(sx2 + 5, sy2 + 2, sx2, sy2 + 4); cx.quadraticCurveTo(sx2 - 5, sy2 + 2, sx2, sy2 - 7); cx.fill(); cx.stroke(); cx.restore();
    }
  }
  // Scratch's "Lol ur ded": each frame brightness -10, ghost +10, whirl +10, ten times, then gone
  const DIE = document.createElement('canvas'), dx = DIE.getContext('2d', { willReadFrequently: true });
  function drawDying(h, img, rc, X, Y) {
    const n = Math.min(10, h.dieStep), w = Math.ceil(img.naturalWidth), hh = Math.ceil(img.naturalHeight);
    if (n >= 10) return;
    DIE.width = w; DIE.height = hh;
    dx.save(); if (h.dir < 0) { dx.translate(w, 0); dx.scale(-1, 1); } dx.drawImage(img, 0, 0); dx.restore();
    const src = dx.getImageData(0, 0, w, hh), out = dx.createImageData(w, hh), sd = src.data, od = out.data;
    const whirl = (n * 10 * Math.PI) / 180, bright = -n / 10, alpha = 1 - n / 10, half = Math.max(w, hh) / 2;
    for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
      const ox = i - w / 2, oy = j - hh / 2, f = Math.max(1 - Math.hypot(ox, oy) / half, 0), ang = whirl * f * f;
      const c = Math.cos(ang), s2 = Math.sin(ang), si = Math.round(w / 2 + ox * c - oy * s2), sj = Math.round(hh / 2 + ox * s2 + oy * c);
      if (si < 0 || sj < 0 || si >= w || sj >= hh) continue;
      const a = (sj * w + si) * 4, b = (j * w + i) * 4;
      od[b] = Math.max(0, sd[a] + bright * 255); od[b + 1] = Math.max(0, sd[a + 1] + bright * 255); od[b + 2] = Math.max(0, sd[a + 2] + bright * 255); od[b + 3] = sd[a + 3] * alpha;
    }
    dx.putImageData(out, 0, 0);
    const rx = h.dir < 0 ? w - rc[0] : rc[0];
    cx.drawImage(DIE, X - rx, Y - rc[1]);
  }
  function drawCross() {
    if (!mouse.on) return;
    const X = mouse.x, Y = H - mouse.y;
    cx.save(); cx.lineWidth = 6; cx.strokeStyle = 'rgba(0,0,0,.65)';
    const ring = () => { cx.beginPath(); cx.arc(X, Y, 22, 0, Math.PI * 2); cx.moveTo(X - 36, Y); cx.lineTo(X - 10, Y); cx.moveTo(X + 10, Y); cx.lineTo(X + 36, Y); cx.moveTo(X, Y - 36); cx.lineTo(X, Y - 10); cx.moveTo(X, Y + 10); cx.lineTo(X, Y + 36); cx.stroke(); };
    ring(); cx.lineWidth = 2.5; cx.strokeStyle = SET.cross; ring();
    cx.fillStyle = SET.cross; cx.fillRect(X - 2, Y - 2, 4, 4);
    cx.restore();
  }
  function draw(a) {
    // ease the parallax toward the aim
    mouse.px += (mouse.x - mouse.px) * 0.08; mouse.py += (mouse.y - mouse.py) * 0.08;
    cx.setTransform(scale, 0, 0, scale, 0, 0);
    if (shake > 0.3) cx.translate(rnd(-shake, shake), rnd(-shake, shake));
    if (NEWBG) {
      const ax = (mouse.px - W / 2) / (W / 2), ay = (mouse.py - H / 2) / (H / 2);
      cx.fillStyle = '#7fbde6'; cx.fillRect(-20, -20, W + 40, H + 40);
      for (const L of NEWBG) if (L.i.complete && L.i.naturalWidth) cx.drawImage(L.i, -200 - ax * L.k, (L.tall ? -150 : 0) + ay * L.k * 0.3, 2000, L.tall ? 1200 : 900);
    } else {
      const sky = cx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#8ec8ec'); sky.addColorStop(1, '#dcf0fa');
      cx.fillStyle = sky; cx.fillRect(-20, -20, W + 40, H + 40);
      layer(FAR, 18, 1.45, H - GROUND + 30, 60, 'rgba(200,228,245,.35)');
      layer(MID, 45, 1.2, H - GROUND + 26, -40, null);
    }
    for (const r of SOLIDS) drawLedge(r);
    cx.drawImage(stain, 0, 0);
    for (const h of hats) if (h.dead) drawHat(h, a);
    for (const h of hats) if (!h.dead) drawHat(h, a);
    for (const b of BUSHES) drawBush(b);
    for (const p of parts) {
      cx.fillStyle = p.c; cx.globalAlpha = p.puff ? Math.max(0, p.life / 0.12) * 0.6 : 1;
      cx.beginPath(); cx.arc(p.x, H - p.y, p.r, 0, Math.PI * 2); cx.fill();
    }
    cx.globalAlpha = 1;
    cx.font = '28px VT323, monospace'; cx.textAlign = 'center';
    for (const p of pops) { cx.globalAlpha = 1 - p.t; cx.fillStyle = '#000'; cx.fillText(p.text, p.x + 2, H - p.y - p.t * 40 + 2); cx.fillStyle = p.c; cx.fillText(p.text, p.x, H - p.y - p.t * 40); }
    cx.globalAlpha = 1;
    drawCross();
    if (flash > 0) { cx.fillStyle = `rgba(255,255,255,${flash * 3})`; cx.fillRect(0, 0, W, H); }
  }

  // ---------------------------------------------------------------- HUD and screens
  function hud() {
    $('h-round').textContent = S.round || '–';
    $('h-score').textContent = S.score.toLocaleString();
    $('h-best').textContent = S.best.toLocaleString();
    $('h-time').textContent = Math.max(0, Math.ceil(S.time));
    $('h-shells').innerHTML = '<i></i>'.repeat(Math.max(0, S.shells));
    let q = '';
    for (let i = 0; i < S.total; i++) q += `<b class="${i < S.hits ? 'got' : ''}${i === S.quota - 1 ? ' line' : ''}"></b>`;
    $('h-quota').innerHTML = q;
  }
  function banner(big, small) {
    const b = $('banner');
    if (!big) { b.hidden = true; return; }
    b.hidden = false; b.innerHTML = `<b>${big}</b><span>${small || ''}</span>`;
  }
  function over() {
    banner();
    $('over').hidden = false;
    $('o-score').textContent = S.score.toLocaleString();
    $('o-round').textContent = S.round;
    $('o-best').textContent = S.best.toLocaleString();
  }
  function start() { $('title').hidden = true; $('over').hidden = true; sfx.init(); newGame(); }
  $('play').onclick = start; $('again').onclick = start;

  // ---------------------------------------------------------------- the settings panel
  function openSet(open) {
    $('settings').hidden = !open; S.paused = open;
    if (!open) return;
    for (const b of document.querySelectorAll('[data-blood]')) b.classList.toggle('on', b.dataset.blood === SET.blood);
    for (const b of document.querySelectorAll('[data-cross]')) b.classList.toggle('on', b.dataset.cross === SET.cross);
    for (const b of document.querySelectorAll('[data-amount]')) b.classList.toggle('on', +b.dataset.amount === SET.amount);
    $('s-vol').value = Math.round(SET.vol * 100); $('s-shake').checked = SET.shake; $('s-flash').checked = SET.flash;
    if (SET.blood !== 'rainbow') $('s-blood').value = SET.blood;
    $('s-cross').value = SET.cross;
    swatch();
  }
  function swatch() {
    const b = $('s-preview'); b.innerHTML = '';
    for (let i = 0; i < 12; i++) { const d = document.createElement('i'); d.style.background = bloodColor(i); d.style.width = d.style.height = 6 + (i * 7) % 11 + 'px'; b.appendChild(d); }
  }
  const set = (k, v) => { SET[k] = v; saveSet(); openSet(true); };
  $('gear').onclick = () => openSet(true); $('gear2').onclick = () => openSet(true);
  $('s-close').onclick = () => openSet(false);
  $('s-reset').onclick = () => { Object.assign(SET, DEF); saveSet(); sfx.volume(SET.vol); openSet(true); };
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-blood],[data-cross],[data-amount]'); if (!t) return;
    if (t.dataset.blood) set('blood', t.dataset.blood); else if (t.dataset.cross) set('cross', t.dataset.cross); else set('amount', +t.dataset.amount);
  });
  $('s-blood').oninput = (e) => set('blood', e.target.value);
  $('s-cross').oninput = (e) => set('cross', e.target.value);
  $('s-vol').oninput = (e) => { SET.vol = e.target.value / 100; saveSet(); sfx.init(); sfx.volume(SET.vol); };
  $('s-vol').onchange = () => sfx.shot();
  $('s-shake').onchange = (e) => { SET.shake = e.target.checked; saveSet(); };
  $('s-flash').onchange = (e) => { SET.flash = e.target.checked; saveSet(); };
  addEventListener('keydown', (e) => { if (e.key === 'Escape') openSet($('settings').hidden); });

  // ---------------------------------------------------------------- input: mouse aims and shoots; a tap just shoots
  function toWorld(e) { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, H - ((e.clientY - r.top) / r.height) * H]; }
  cv.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; mouse.on = true; [mouse.x, mouse.y] = toWorld(e); });
  cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') mouse.on = false; });
  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const [x, y] = toWorld(e);
    if (e.pointerType === 'mouse') { mouse.on = true; mouse.x = x; mouse.y = y; } else { mouse.on = false; mouse.x = x; mouse.y = y; mouse.lx = x; mouse.ly = y; }
    shoot(x, y);
  });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------------------------------------------------------------- sound
  const sfx = {
    ctx: null, buf: {}, laughUntil: 0, out: null,
    init() {
      if (this.ctx) return;
      try {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.out = this.ctx.createGain(); this.out.gain.value = SET.vol; this.out.connect(this.ctx.destination);
        for (const n of ['pop', 'oops', 'wah', 'laugh', 'gunshot'])
          fetch(n + '.wav').then((r) => r.arrayBuffer()).then((b) => this.ctx.decodeAudioData(b)).then((b) => { this.buf[n] = b; }).catch(() => {});
      } catch (e) { this.ctx = null; }
    },
    play(n, vol = 0.8, rate = 1) {
      const c = this.ctx, b = this.buf[n]; if (!c || !b) return 0;
      const s = c.createBufferSource(), g = c.createGain(); g.gain.value = vol; s.buffer = b; s.playbackRate.value = rate;
      s.connect(g).connect(this.out); s.start(); return b.duration / rate;
    },
    // one laugh at a time, a little higher or lower each time
    laugh() { const c = this.ctx; if (!c || c.currentTime < this.laughUntil) return; this.laughUntil = c.currentTime + this.play('laugh', 0.7, 0.92 + Math.random() * 0.2); },
    shot() { this.play('gunshot', 0.6, 0.97 + Math.random() * 0.06); },
    volume(v) { if (this.out) this.out.gain.value = v; }
  };

  // ---------------------------------------------------------------- loop: fixed 30 ticks a second, drawn smoothly
  let acc = 0, last = performance.now();
  function frame(now) {
    acc += Math.min(250, now - last); last = now;
    while (acc >= 1000 * DT) { tick(); acc -= 1000 * DT; }
    draw(acc / (1000 * DT));
    requestAnimationFrame(frame);
  }
  resize(); hud();
  // a few Hattians wander the title screen
  for (let i = 0; i < 3; i++) spawn();
  S.spawned = 0;
  requestAnimationFrame(frame);
  window.HATTY = { costume, ai, physics,  S, get hats() { return hats; }, get parts() { return parts; }, params };
})();
