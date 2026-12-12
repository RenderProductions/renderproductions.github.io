// Hatty's Grand Adventure: the movement test room.
// Hatty moves with the user's Scratch engine (Hattys Grand Engine Remake), ported 1:1 the same way Hatty-Hunt's
// Hattians are: same numbers, same 30 ticks a second, same quirks (sub-stepped moves, step-ups, slips, wall slides,
// wall jumps). The red machine is the Open Beta's "Enemy" sprite. World units are Scratch pixels and y points up.
// Sizes match the Scratch projects: the Player sprite is at 70% and the Enemy at 80%, and the camera shows
// 640 × 360 of the world, the height of the Scratch stage, so speeds and jumps look the way they do in Scratch.
'use strict';
(() => {
  const DT = 1 / 30, G = -0.9;
  const VW = 640, VH = 360;                 // the camera's view, in world units (drawn 1.5× on a 960 × 540 canvas)
  const HS = 0.7, RS = 0.8;                 // the Player and Enemy sprites' Scratch sizes
  const $ = (id) => document.getElementById(id);
  const stage = $('stage'), cv = $('game'), cx = cv.getContext('2d');

  // ---------------------------------------------------------------- art
  // [rotation centre x, y] from the Scratch costumes: the sprite's position is this point
  const RC = { walk1: [43.24, 50.07], walk2: [45.93, 47.85], walk3: [47.47, 45.35], walk4: [43.24, 50.07], walk5: [45.93, 47.85], walk6: [47.47, 45.35],
    idle: [28.85, 44.07], wall: [61.51, 57.98], jump: [24.29, 70.49], fall: [32.64, 59.07], die: [49.62, 42.52],
    red1: [20.59, 17.5], red2: [20.59, 17.8], red3: [20.59, 17.88], red4: [20.59, 18.12], red5: [20.59, 17.85], red6: [20.59, 17.17], redDead: [30.7, 7.74],
    checkpoint: [23.4, 26] };
  const IMG = {};
  for (const k in RC) { const i = new Image(); i.src = 'sprites/' + k + '.svg'; IMG[k] = i; }
  function sprite(k, X, Y, flip, alpha = 1, s = 1) {
    const img = IMG[k], rc = RC[k];
    if (!img.complete || !img.naturalWidth) return;
    cx.save(); cx.globalAlpha = alpha; cx.translate(X, Y); cx.scale(flip ? -s : s, s);
    cx.drawImage(img, -rc[0], -rc[1]); cx.restore();
  }
  // outlines are never black: a darker shade of the thing's own colour (the Hatty-Hunt rule)
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f > 1 ? v + (255 - v) * (f - 1) : v * f))));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  // ---------------------------------------------------------------- the scenes (x, y = bottom-left, y up)
  // The user's Scratch Level costumes, 480 × 360 each like the stage: Scratch's x = costume x - 240 and y = 180 - costume y,
  // so here a scene's own x runs 0 to 480 and y runs -180 (stage bottom) to 180 (stage top).
  // A room is one or more scenes side by side that the camera scrolls across; walking off a room's open side is a
  // scene switch to the next room. Collision is the scenes' filled shapes only: the outlines drawn over their edges
  // don't count, as in the original engine, so Hatty's feet sit inside the outline.
  const B = (x, y, w, h, paint) => ({ x, y, w, h, paint });
  const GROUND = -28;                                         // costume y 208, the top of the grass in every scene
  const ROOMS = [
    { name: 'Scene 1 to 1.2', w: 1440, h: 360,
      art: [['scene1', 0, 208], ['scene1-1', 480, 208], ['scene1-2', 960, 208]],   // [file, room x, costume top of the file]
      solids: [B(-200, -193, 1840, GROUND + 193, 'ground'), B(-60, -400, 60, 900)],
      exitR: 1 },
    { name: 'Scene 2', w: 480, h: 360,
      art: [['scene2', 0, -7]],
      solids: [B(-200, -193, 880, GROUND + 193, 'ground'),
        B(419.5, 87, 80, 100, 'metal'),                          // the block hanging from the top right (costume y -7 to 93)
        B(480, -400, 300, 900, 'metal')],                        // the stage's right edge: no scene past it yet
      exitL: 0 }
  ];
  const SCN = {};
  for (const r of ROOMS) for (const [k] of r.art) { const i = new Image(); i.src = 'scenes/' + k + '.svg'; SCN[k] = i; }
  // the room in play: these are swapped on a scene switch
  let ROOM = ROOMS[0], SOLIDS = [], ONEWAY = [], SPIKES = [], REDS = [];
  const FLAGS = [{ room: 0, x: 30, y: GROUND }];

  const overlaps = (x0, x1, y0, y1, r) => x1 > r.x && x0 < r.x + r.w && y1 > r.y && y0 < r.y + r.h;
  // A one-way platform only counts as solid when the feet started this step on or above its top.
  function solidBox(x0, x1, y0, y1, foot) {
    for (const r of SOLIDS) if (overlaps(x0, x1, y0, y1, r)) return r;
    if (foot !== undefined) for (const r of ONEWAY) if (r.y + r.h <= foot + 0.001 && overlaps(x0, x1, y0, y1, r)) return r;
    return null;
  }
  // The engine's "Hitbox" costume isn't a box: it's a six-sided shape, widest at the head and narrowing to one point
  // under the feet, so Hatty stands on that point and slips off a ledge once it's past the edge. These are its
  // corners from the costume (rotation centre 23.71, 42.83), at the sprite's 70%, y up.
  const HB = [[9.94208, 71.56194], [0, 15.28368], [24.04495, 0], [47.41942, 15.28368], [39.00115, 71.08575], [23.63829, 83.13336]]
    .map(([x, y]) => [(x - 23.7097) * HS, (42.83315 - y) * HS]);
  const FOOT = -Math.min(...HB.map((p) => p[1])), HEAD = Math.max(...HB.map((p) => p[1]));
  const HBX = Math.max(...HB.map((p) => Math.abs(p[0])));
  const AXES = HB.map((p, i) => { const q = HB[(i + 1) % HB.length]; return [p[1] - q[1], q[0] - p[0]]; });
  // does the hitbox at (x, y) overlap rectangle r? (separating axes: the box's two, then the shape's six edges)
  function polyHits(x, y, r) {
    if (!(x + HBX > r.x && x - HBX < r.x + r.w && y + HEAD > r.y && y - FOOT < r.y + r.h)) return false;
    const cs = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]];
    for (const [ax, ay] of AXES) {
      let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
      for (const [px, py] of HB) { const d = (x + px) * ax + (y + py) * ay; p0 = Math.min(p0, d); p1 = Math.max(p1, d); }
      for (const [qx, qy] of cs) { const d = qx * ax + qy * ay; q0 = Math.min(q0, d); q1 = Math.max(q1, d); }
      if (p1 <= q0 || q1 <= p0) return false;
    }
    return true;
  }
  function solid(h) {
    for (const r of SOLIDS) if (polyHits(h.x, h.y, r)) return r;
    for (const r of ONEWAY) if (r.y + r.h <= h.foot + 0.001 && polyHits(h.x, h.y, r)) return r;
    return null;
  }

  // ---------------------------------------------------------------- the engine (Player sprite, 1:1)
  function checkWall(h) {
    if (h.fall < 2) { h.wall = 0; return; }
    h.wall = solidBox(h.x - 31.06 * HS, h.x + 31.06 * HS, h.y - 3.21 * HS, h.y + 3.21 * HS) ? 1 : 0;   // "Hitbox Wallslide"
  }
  function slip(h) {
    h.foot = h.y - FOOT;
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
  // The engine steps its walk frame by 1 a tick with a key held and 0.5 while sliding to a stop. Here the step follows
  // Hatty's speed instead (1 a tick at full speed, 6.8), so the legs speed up as he speeds up and slow down as he slows.
  const RUN = 6.8;
  const stride = (h) => Math.min(1, Math.abs(h.sx) / RUN);
  function physics(h) {
    // _ControlUpDown
    if (h.jump) {
      if (h.wall > 0 && h.jumping === 0) { h.jumping = 1; h.fall = 3; h.wall = 0; h.dir = -h.dir; h.sx = h.dir * 7; h.longjump = 12; }
      if (h.fall < 5 && h.jumping === 0) { h.jumping = 1; h.fall = 3; }
      if (h.jumping > 0 && h.jumping < 6) { h.jumping++; h.sy = 12; }
    } else h.jumping = 0;
    h.sy += G;
    if (h.wall > 0) { checkWall(h); if (h.sy < 0) h.sy *= 0.7; }
    // _ControlLeftRight
    if (h.longjump > 0) h.longjump--;
    else if (h.keyX === 0) {
      if (h.fall > 2 && h.wall < 1) h.sx *= 0.98;
      else { if (Math.abs(h.sx) < 1) { h.frame = 0; h.sx = 0; } else { h.sx *= 0.8; h.frame += stride(h); } }
    } else { h.sx += h.keyX * 1.7; h.dir = h.keyX > 0 ? 1 : -1; h.sx *= 0.8; h.frame += stride(h); }
    // _Move: Scratch's "repeat" rounds its count, the step size doesn't
    const steps = Math.abs(h.sx) + Math.abs(h.sy), n = Math.round(steps);
    h.fall++;
    for (let i = 0; i < n; i++) {
      let last = h.x; h.foot = h.y - FOOT; h.x += h.sx / steps; if (solid(h)) collideX(h, last);
      last = h.y; h.foot = h.y - FOOT; h.y += h.sy / steps; if (solid(h)) collideY(h, last);
    }
  }

  // ---------------------------------------------------------------- the red machine (the Open Beta's Enemy, 1:1)
  // Hitbox costume: 30.8 × 61.8, centre (15.3, 31.2), at the sprite's 80%. Moves 2 steps a tick, climbs up to 4, turns at walls.
  // In the Open Beta it turned at Deadzones; here it also turns at ledges.
  const RBOX = { x0: -15.3 * RS, x1: 15.5 * RS, y0: -30.6 * RS, y1: 31.2 * RS };
  const redHit = (r) => solidBox(r.x + RBOX.x0, r.x + RBOX.x1, r.y + RBOX.y0, r.y + RBOX.y1, r.y + RBOX.y0);
  function redTick(r) {
    if (r.dead) { r.deadT += DT; if (r.deadT > 3) Object.assign(r, { x: r.hx, y: r.hy, dir: r.hdir, dead: false, sy: 0 }); return; }
    // fall, then rise out of the floor (its "Gravity" block)
    r.sy -= 1; r.y += r.sy;
    while (redHit(r)) { r.y += 1; r.sy = 0; }
    // its "Walk" block
    const x0 = r.x; r.x += 2 * r.dir;
    let ok = !redHit(r);
    for (let i = 0; i < 4 && !ok; i++) { r.y += 1; ok = !redHit(r); }
    if (!ok) { r.y -= 4; r.x = x0; r.dir = -r.dir; }
    else if (r.sy === 0 && !solidBox(r.x + r.dir * 14 - 2, r.x + r.dir * 14 + 2, r.y + RBOX.y0 - 8, r.y + RBOX.y0, r.y + RBOX.y0)) { r.x = x0; r.dir = -r.dir; }
    r.frame += 0.5;
  }

  // ---------------------------------------------------------------- state
  const S = { room: 0, mode: 'title', paused: false, debug: false, boxes: false, t: 0, fadeT: 0, flag: 0, pops: [] };
  let P, reds, cam = { x: 0, y: 0 };
  const flagSpot = (i) => ({ x: FLAGS[i].x + 30, y: FLAGS[i].y + FOOT + 1 });
  function loadRoom(i) {
    S.room = i; ROOM = ROOMS[i];
    SOLIDS = ROOM.solids; ONEWAY = ROOM.oneway || []; SPIKES = ROOM.spikes || []; REDS = ROOM.reds || [];
    reds = REDS.map((r) => ({ x: r.x, y: r.y, dir: r.dir || 1, hx: r.x, hy: r.y, hdir: r.dir || 1, sy: 0, frame: 0, dead: false, deadT: 0 }));
  }
  function newHatty(at) {
    return { x: at.x, y: at.y, px: at.x, py: at.y, sx: 0, sy: 0, dir: 1, fall: 0, wall: 0, jumping: 0, longjump: 0, frame: 0,
      keyX: 0, jump: false, hp: 3, hurtT: 0, dead: false, foot: at.y - FOOT };
  }
  function reset() {
    S.flag = 0; S.t = 0; S.fadeT = 0; S.pops = [];
    loadRoom(FLAGS[0].room);
    P = newHatty(flagSpot(0));
    cam.x = P.x - VW / 2; cam.y = P.y - VH / 2; clampCam();
  }
  function respawn() {
    const at = flagSpot(S.flag), keep = P.dir;
    if (FLAGS[S.flag].room !== S.room) loadRoom(FLAGS[S.flag].room);
    P = newHatty(at); P.dir = keep; snapCam();
  }
  function die() { if (P.dead) return; P.dead = true; P.sx = 0; P.sy = 8; S.fadeT = 0; }
  function hurt(from) {
    if (P.hurtT > 0 || P.dead) return;
    P.hp--; P.hurtT = 1.2;
    if (P.hp <= 0) { die(); return; }
    P.sx = P.x < from.x ? -8 : 8; P.sy = 8; P.fall = 3; P.longjump = 8; P.jumping = 6;
  }
  const pop = (x, y, text) => S.pops.push({ x, y, text, t: 0 });

  // ---------------------------------------------------------------- input
  const keys = new Set(), touch = new Set();
  const KEY = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', KeyZ: 'jump', Space: 'jump', ArrowUp: 'jump', KeyW: 'jump' };
  addEventListener('keydown', (e) => {
    if (e.code === 'F3') { e.preventDefault(); toggleDebug(); return; }
    if (e.code === 'F4' || e.code === 'KeyH') { e.preventDefault(); toggleBoxes(); return; }
    if (e.code === 'Escape' || e.code === 'KeyP') { if (S.mode === 'play') setPause(!S.paused); return; }
    if ((e.code === 'Enter' || e.code === 'Space') && S.mode === 'title') { e.preventDefault(); start(); return; }
    if (KEY[e.code]) { keys.add(KEY[e.code]); e.preventDefault(); }
  });
  addEventListener('keyup', (e) => { if (KEY[e.code]) keys.delete(KEY[e.code]); });
  addEventListener('blur', () => { keys.clear(); touch.clear(); });
  for (const b of document.querySelectorAll('.pad button')) {
    const k = b.dataset.k;
    const on = (e) => { e.preventDefault(); touch.add(k); b.classList.add('down'); };
    const off = (e) => { e.preventDefault(); touch.delete(k); b.classList.remove('down'); };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  if (matchMedia('(pointer: coarse)').matches) stage.classList.add('touch');
  addEventListener('touchstart', () => stage.classList.add('touch'), { once: true, passive: true });
  function pad() {
    const out = { x: 0, jump: false, start: false };
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const g of gps) {
      if (!g) continue;
      const ax = g.axes[0] || 0;
      if (Math.abs(ax) > 0.3) out.x = ax > 0 ? 1 : -1;
      if (g.buttons[14] && g.buttons[14].pressed) out.x = -1;
      if (g.buttons[15] && g.buttons[15].pressed) out.x = 1;
      if (g.buttons[0] && g.buttons[0].pressed) out.jump = true;
      if (g.buttons[9] && g.buttons[9].pressed) out.start = true;
    }
    return out;
  }
  let padStart = false;
  function readInput() {
    const g = pad();
    if (g.start && !padStart) { if (S.mode === 'title') start(); else setPause(!S.paused); }
    padStart = g.start;
    if (S.mode === 'title' && g.jump) start();
    const has = (k) => keys.has(k) || touch.has(k);
    let x = (has('right') ? 1 : 0) - (has('left') ? 1 : 0);
    if (!x) x = g.x;
    P.keyX = x; P.jump = has('jump') || g.jump;
  }

  // ---------------------------------------------------------------- tick (30 a second)
  function tick() {
    S.t += DT;
    for (const p of S.pops) p.t += DT; S.pops = S.pops.filter((p) => p.t < 1.2);
    P.px = P.x; P.py = P.y;
    for (const r of reds) { r.px = r.x; r.py = r.y; }
    if (P.dead) {
      P.sy += G; P.y += P.sy; S.fadeT += DT;
      if (S.fadeT > 1.1) respawn();
      return;
    }
    readInput();
    if (P.hurtT > 0) P.hurtT -= DT;
    physics(P);
    for (const r of reds) redTick(r);
    // hits: the hitbox shape; spikes count a little inside their points so a graze doesn't
    for (const s of SPIKES) if (polyHits(P.x, P.y, { x: s.x + 4, y: s.y, w: s.w - 8, h: s.h - 8 })) { P.hp = 0; die(); }
    if (P.y < -600) { P.hp = 0; die(); }
    for (const r of reds) {
      if (r.dead || !polyHits(P.x, P.y, { x: r.x + RBOX.x0, y: r.y + RBOX.y0, w: RBOX.x1 - RBOX.x0, h: RBOX.y1 - RBOX.y0 })) continue;
      if (P.sy < -3) {                          // the stomp: falling faster than 3 breaks it and bounces Hatty
        r.dead = true; r.deadT = 0; P.sy = 10; P.fall = 3; P.jumping = 6; pop(r.x, r.y + 32, 'STOMP');
      } else hurt(r);
    }
    for (let i = 0; i < FLAGS.length; i++) {
      const f = FLAGS[i];
      if (f.room === S.room && i !== S.flag && Math.abs(P.x - f.x) < 30 && P.y - FOOT < f.y + 50 && P.y + HEAD > f.y) {
        S.flag = i; P.hp = 3; pop(f.x, f.y + 64, 'SAVED');
      }
    }
    if (S.flag === 0 && S.room === FLAGS[0].room && Math.abs(P.x - FLAGS[0].x) < 30 && P.hp < 3) P.hp = 3;
    // the scene switch: past the room's open side, into the next room's matching side (speed and height kept)
    if (ROOM.exitR !== undefined && P.x > ROOM.w) { const dx = -ROOM.w; loadRoom(ROOM.exitR); P.x += dx; P.px += dx; snapCam(); }
    else if (ROOM.exitL !== undefined && P.x < 0) { loadRoom(ROOM.exitL); P.x += ROOM.w; P.px += ROOM.w; snapCam(); }
  }

  // ---------------------------------------------------------------- camera
  // a room narrower than the view is centred; the rooms so far are one stage tall, so the camera shows the whole stage height
  function clampCam() {
    cam.x = ROOM.w <= VW ? (ROOM.w - VW) / 2 : Math.max(0, Math.min(ROOM.w - VW, cam.x));
    cam.y = Math.max(-180, Math.min(-180 + ROOM.h - VH, cam.y));
  }
  function snapCam() { cam.x = P.x - VW / 2 + P.dir * 60; cam.y = P.y - VH * 0.42; clampCam(); }
  function moveCam(x, y) {
    const tx = x - VW / 2 + P.dir * 60, ty = y - VH * 0.42;
    cam.x += (tx - cam.x) * 0.12; cam.y += (ty - cam.y) * 0.12; clampCam();
  }

  // ---------------------------------------------------------------- drawing
  const WALK = ['walk1', 'walk2', 'walk3', 'idle', 'walk4', 'walk5', 'walk6', 'idle'];
  function costume(h) {
    if (h.dead) return 'die';
    if (h.wall > 0) return 'wall';
    if (h.fall > 1) return h.sy > 0 ? 'jump' : 'fall';
    if (h.frame > 0) return WALK[Math.floor(h.frame) % 8];
    return 'idle';
  }
  const SX = (x) => x - cam.x, SY = (y) => VH - (y - cam.y);
  const STONE = '#7d7062', MOSS = '#6f9a3e', PLANK = '#b07a3c', SPIKE = '#e8141c';
  function drawBack() {
    const g = cx.createLinearGradient(0, 0, 0, VH);
    g.addColorStop(0, '#2a1c4a'); g.addColorStop(0.6, '#5a3550'); g.addColorStop(1, '#8a4a3c');
    cx.fillStyle = g; cx.fillRect(0, 0, VW, VH);
    // Kranks' tower far off, and broken pillars nearer (two parallax layers)
    cx.fillStyle = '#1d1533';
    const tx = 410 - cam.x * 0.06;
    cx.fillRect(tx, 26 + cam.y * 0.04, 60, VH); cx.fillRect(tx - 14, 26 + cam.y * 0.04, 88, 16);
    cx.fillStyle = '#ffe600'; for (let i = 0; i < 6; i++) cx.fillRect(tx + 13 + (i % 2) * 24, 60 + i * 40 + cam.y * 0.04, 10, 14);
    cx.fillStyle = '#33223f';
    for (let i = -1; i < 9; i++) {
      const x = i * 280 - (cam.x * 0.3) % 280, h = 110 + ((i * 97 + 1000) % 5) * 26;
      cx.fillRect(x, VH - h + cam.y * 0.15, 40, h + 200); cx.fillRect(x - 7, VH - h + cam.y * 0.15, 54, 11);
    }
  }
  function block(r, fill) {
    const x = SX(r.x), y = SY(r.y + r.h);
    if (x > VW || x + r.w < 0 || y > VH || y + r.h < 0) return;
    cx.fillStyle = fill; cx.fillRect(x, y, r.w, r.h);
    // brick lines
    cx.strokeStyle = shade(fill, 0.82); cx.lineWidth = 1.5; cx.beginPath();
    for (let by = 30; by < r.h; by += 30) {
      cx.moveTo(x, y + by); cx.lineTo(x + r.w, y + by);
      for (let bx = ((by / 30) % 2) * 30 + 30; bx < r.w; bx += 60) { cx.moveTo(x + bx, y + by - 30); cx.lineTo(x + bx, y + by); }
    }
    cx.stroke();
    cx.fillStyle = MOSS; cx.fillRect(x, y, r.w, Math.min(8, r.h));
    cx.strokeStyle = shade(fill, 0.55); cx.lineWidth = 3; cx.strokeRect(x + 1.5, y + 1.5, r.w - 3, r.h - 3);
  }
  // a room: its solids painted in the scenes' colours (this shows past the edges of the art), the user's scene art
  // over them, then the outlines along every solid's edge, half outside it
  const PAINT = { ground: ['#1fe52a', '#be5e1b'], metal: ['#6e86bf'] };
  const LINE = { ground: shade('#1fe52a', 0.42), metal: shade('#6e86bf', 0.45) };
  function drawRoom() {
    for (const r of SOLIDS) {
      if (!r.paint) continue;
      const x = SX(r.x), y = SY(r.y + r.h), p = PAINT[r.paint];
      cx.fillStyle = p[0]; cx.fillRect(x, y, r.w, r.h);
      if (p[1]) { cx.fillStyle = p[1]; cx.fillRect(x, y + 95, r.w, r.h - 95); }   // the dirt under the grass
    }
    for (const [k, rx, top] of ROOM.art) {
      const img = SCN[k];
      if (img.complete && img.naturalWidth) cx.drawImage(img, SX(rx - 12.5), SY(180 - top));
    }
    cx.lineWidth = 7; cx.lineJoin = 'round';
    for (const r of SOLIDS) if (r.paint) { cx.strokeStyle = LINE[r.paint]; cx.strokeRect(SX(r.x), SY(r.y + r.h), r.w, r.h); }
  }
  function plank(r) {
    const x = SX(r.x), y = SY(r.y + r.h);
    cx.fillStyle = PLANK; cx.fillRect(x, y, r.w, r.h);
    cx.strokeStyle = shade(PLANK, 0.55); cx.lineWidth = 3; cx.strokeRect(x + 1.5, y + 1.5, r.w - 3, r.h - 3);
    cx.fillStyle = shade(PLANK, 0.55);
    for (let i = 20; i < r.w; i += 40) cx.fillRect(x + i, y + r.h, 4, 10);
  }
  function spikes(s) {
    const x = SX(s.x), y = SY(s.y), n = Math.round(s.w / 20), w = s.w / n;
    cx.fillStyle = SPIKE; cx.strokeStyle = shade(SPIKE, 0.5); cx.lineWidth = 2;
    cx.beginPath();
    for (let i = 0; i < n; i++) { cx.moveTo(x + i * w, y); cx.lineTo(x + i * w + w / 2, y - s.h); cx.lineTo(x + (i + 1) * w, y); }
    cx.closePath(); cx.fill(); cx.stroke();
  }
  function draw(a) {
    const k = cv.width / VW;
    cx.setTransform(k, 0, 0, k, 0, 0);
    const x = P.px + (P.x - P.px) * a, y = P.py + (P.y - P.py) * a;
    if (!P.dead) moveCam(x, y);
    drawBack();
    for (const s of SPIKES) spikes(s);
    drawRoom();
    for (const r of ONEWAY) plank(r);
    FLAGS.forEach((f, i) => {
      if (f.room !== S.room) return;
      const lit = i === S.flag;
      sprite('checkpoint', SX(f.x), SY(f.y + 26), false, lit ? 1 : 0.55);
      if (lit) { cx.fillStyle = 'rgba(255,230,0,.25)'; cx.beginPath(); cx.arc(SX(f.x), SY(f.y + 26), 34 + Math.sin(S.t * 4) * 3, 0, Math.PI * 2); cx.fill(); }
    });
    for (const r of reds) {
      const rx = r.px + (r.x - r.px) * a, ry = r.py + (r.y - r.py) * a;
      if (r.dead) { if (r.deadT < 0.6) sprite('redDead', SX(rx), SY(ry - 22 * RS), r.dir < 0, 1 - r.deadT / 0.6, RS); continue; }
      sprite('red' + (1 + Math.floor(r.frame) % 6), SX(rx), SY(ry), r.dir < 0, 1, RS);
    }
    // Hatty: blinks while hurt
    if (!(P.hurtT > 0 && Math.floor(P.hurtT * 12) % 2)) {
      const k = costume(P);
      if (k === 'wall') {
        // the slide pose faces the wall it's on, hands against it (the hitbox's head is what touches the wall,
        // and the pose's hands sit 2.5 short of it, so the art is nudged over)
        const side = solidBox(P.x, P.x + 31.06 * HS, P.y - 3.21 * HS, P.y + 3.21 * HS) ? 1 : -1;
        sprite(k, SX(x + side * 2.5), SY(y), side < 0, 1, HS);
      } else sprite(k, SX(x), SY(y), P.dir < 0, 1, HS);
    }
    cx.font = '20px VT323, monospace'; cx.textAlign = 'center';
    for (const p of S.pops) {
      cx.globalAlpha = Math.max(0, 1 - p.t / 1.2); cx.fillStyle = '#000'; cx.fillText(p.text, SX(p.x) + 2, SY(p.y + p.t * 40) + 2);
      cx.fillStyle = '#ffe600'; cx.fillText(p.text, SX(p.x), SY(p.y + p.t * 40)); cx.globalAlpha = 1;
    }
    if (S.boxes) drawBoxes(x, y);
    if (P.dead) { cx.fillStyle = `rgba(7,11,21,${Math.min(1, S.fadeT / 0.9)})`; cx.fillRect(0, 0, VW, VH); }
    cx.setTransform(cv.width / 960, 0, 0, cv.width / 960, 0, 0);   // the HUD is laid out on 960 × 540
    hud();
  }
  // the hitboxes, in the purple of Scratch's hitbox costumes: Hatty's shape, his wall-slide bar (bright while it
  // touches a wall), the machines' boxes, and the part of each spike strip that kills
  function drawBoxes(x, y) {
    cx.save(); cx.lineWidth = 1.5;
    const box = (r, stroke, fill) => { cx.fillStyle = fill; cx.strokeStyle = stroke; cx.fillRect(SX(r.x), SY(r.y + r.h), r.w, r.h); cx.strokeRect(SX(r.x), SY(r.y + r.h), r.w, r.h); };
    for (const r of SOLIDS) { cx.strokeStyle = 'rgba(255,255,255,.5)'; cx.strokeRect(SX(r.x), SY(r.y + r.h), r.w, r.h); }
    for (const r of ONEWAY) { cx.strokeStyle = '#7cf'; cx.beginPath(); cx.moveTo(SX(r.x), SY(r.y + r.h)); cx.lineTo(SX(r.x + r.w), SY(r.y + r.h)); cx.stroke(); }
    for (const s of SPIKES) box({ x: s.x + 4, y: s.y, w: s.w - 8, h: s.h - 8 }, '#ff4d4d', 'rgba(255,77,77,.25)');
    for (const r of reds) if (!r.dead) {
      box({ x: r.x + RBOX.x0, y: r.y + RBOX.y0, w: RBOX.x1 - RBOX.x0, h: RBOX.y1 - RBOX.y0 }, '#9966ff', 'rgba(153,102,255,.3)');
    }
    if (!P.dead) {
      cx.beginPath(); HB.forEach(([px, py], i) => (i ? cx.lineTo : cx.moveTo).call(cx, SX(x + px), SY(y + py))); cx.closePath();
      cx.fillStyle = 'rgba(153,102,255,.35)'; cx.fill(); cx.strokeStyle = '#9966ff'; cx.stroke();
      const wx = 31.06 * HS, wy = 3.21 * HS;
      box({ x: x - wx, y: y - wy, w: wx * 2, h: wy * 2 }, P.wall ? '#ffe600' : 'rgba(255,230,0,.5)', P.wall ? 'rgba(255,230,0,.45)' : 'rgba(255,230,0,.1)');
      cx.fillStyle = '#fff'; cx.fillRect(SX(x) - 1.5, SY(y) - 1.5, 3, 3);   // the sprite's position
    }
    cx.restore();
  }
  function hud() {
    // health pips, Central Command style
    cx.textAlign = 'left';
    cx.fillStyle = 'rgba(7,11,21,.6)'; cx.fillRect(14, 14, 150, 40);
    cx.strokeStyle = '#ffe600'; cx.lineWidth = 2; cx.strokeRect(14, 14, 150, 40);
    cx.font = '22px VT323, monospace'; cx.fillStyle = '#ffe600'; cx.fillText('HP', 24, 41);
    for (let i = 0; i < 3; i++) {
      cx.fillStyle = i < P.hp ? '#e8141c' : 'rgba(255,255,255,.12)';
      cx.strokeStyle = i < P.hp ? shade('#e8141c', 0.5) : 'rgba(255,255,255,.3)';
      cx.beginPath(); cx.arc(70 + i * 30, 34, 10, 0, Math.PI * 2); cx.fill(); cx.stroke();
    }
    cx.textAlign = 'right'; cx.font = '22px VT323, monospace'; cx.fillStyle = 'rgba(255,230,0,.8)';
    cx.fillText('TEST ROOM', 960 - 18, 36);
    if (S.debug) {
      cx.textAlign = 'left'; cx.font = '15px "IBM Plex Mono", monospace';
      const lines = [`x ${P.x.toFixed(1)}  y ${P.y.toFixed(1)}`, `SpeedX ${P.sx.toFixed(2)}  SpeedY ${P.sy.toFixed(2)}`,
        `_Fall ${P.fall}  _Wall ${P.wall}  ${ROOM.name}`, `_Jumping ${P.jumping}  _Longjump ${P.longjump}`, `KeyX ${P.keyX}  ${costume(P)}`];
      cx.fillStyle = 'rgba(7,11,21,.75)'; cx.fillRect(14, 62, 300, lines.length * 20 + 12);
      cx.fillStyle = '#e8ecff'; lines.forEach((l, i) => cx.fillText(l, 24, 84 + i * 20));
    }
  }

  // ---------------------------------------------------------------- loop
  function fit() {
    const r = stage.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(r.width * d); cv.height = Math.round(r.width * d * VH / VW);
  }
  addEventListener('resize', fit); fit();
  let acc = 0, last = performance.now();
  function frame(now) {
    acc += Math.min(0.25, (now - last) / 1000); last = now;
    if (S.mode === 'play' && !S.paused) while (acc >= DT) { tick(); acc -= DT; } else acc = 0;
    draw(S.mode === 'play' ? acc / DT : 1);
    requestAnimationFrame(frame);
  }
  function start() { $('title').hidden = true; S.mode = 'play'; setPause(false); }
  function setPause(p) { S.paused = p; $('pause').hidden = !p; keys.clear(); }
  function toggleDebug() { S.debug = !S.debug; $('dbg').classList.toggle('on', S.debug); }
  function toggleBoxes() { S.boxes = !S.boxes; $('boxes').classList.toggle('on', S.boxes); }
  $('play').onclick = start; $('resume').onclick = () => setPause(false);
  $('dbg').onclick = (e) => { e.currentTarget.blur(); toggleDebug(); };
  $('boxes').onclick = (e) => { e.currentTarget.blur(); toggleBoxes(); };
  $('restart').onclick = (e) => { e.currentTarget.blur(); reset(); };
  reset();
  requestAnimationFrame(frame);
  window.HGA = { get P() { return P; }, get reds() { return reds; }, S, tick, reset, start, keys };
})();
