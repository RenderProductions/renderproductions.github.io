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
    jumpPanic: [49.65, 51.43], idlePanic: [33.34, 43.02], fallPanic: [36.61, 51.86], notice: [35.67, 43.02], taunt1: [35.67, 43.02], taunt2: [37.6, 41.13], die: [49.62, 42.52],
    frontRun1: [33.34, 43.02], frontRun2: [33.34, 43.02], frontRun3: [33.34, 43.02], frontRun4: [34.34, 43.02], frontRun5: [34.34, 43.02], frontRun6: [33.34, 43.02],
    summon1: [35.67, 38.99], summon2: [38.08, 34.95], lunge: [43.75, 31.8], lunge2: [43.75, 31.8] };
  const IMG = {};
  for (const k in RC) { const i = new Image(); i.src = 'sprites/' + k + '.svg'; IMG[k] = i; }
  // the user's particle sheet (sprites/particles.svg): [path, fill, stroke], drawn around a centre point
  const PX = {
    alert: { c: [38, 50], p: [['M18.33669,80.37443c0,-5.31574 4.30926,-9.625 9.625,-9.625c5.31574,0 9.625,4.30926 9.625,9.625c0,5.31574 -4.30926,9.625 -9.625,9.625c-5.31574,0 -9.625,-4.30926 -9.625,-9.625z', '#ff0000', '#cb0000'],
      ['M36.91331,68.75058l-4.25,-4l-7.5,0.5l-1.75,-51.75l19.75,-3.5l14.5,12.25z', '#ff0000', '#cb0000']] },
    sweat: { c: [163, 68], p: [['M153.59508,74.82199c0,-5.24671 9.5,-28.5 9.5,-28.5c0,0 9.5,23.25329 9.5,28.5c0,5.24671 -4.2533,9.5 -9.5,9.5c-5.2467,0 -9.5,-4.25329 -9.5,-9.5z', '#00fffb', '#00c9cc'],
      ['M168.3228,69.78907c0,0 1.44659,2.45412 1,4c-0.44659,1.54588 -3.6,5 -3.6,5', null, '#00c9cc']] },
    courage: { c: [375.7, 47.5], p: [['M385.05655,38.91517l-5.34382,8.01573l10.01966,6.0118', null, '#9b0000'], ['M386.39251,56.95056l-8.68371,-4.67584l-2.67191,8.01573', null, '#9b0000'],
      ['M367.02117,55.61461l4.67584,-7.34775l-6.67977,-2.00393', null, '#9b0000'], ['M365.68521,38.2472l7.34775,4.67584l2.67191,-7.34775', null, '#9b0000']] }
  };
  for (const k in PX) PX[k].p = PX[k].p.map(([d, f, st]) => [new Path2D(d), f, st]);
  function particle(k, X, Y, s = 1, a = 1) {
    const P2 = PX[k]; cx.save(); cx.globalAlpha = a; cx.translate(X, Y); cx.scale(s, s); cx.translate(-P2.c[0], -P2.c[1]);
    cx.lineWidth = 2; cx.lineCap = 'round'; cx.lineJoin = 'miter';
    for (const [p2, f, st] of P2.p) { if (f) { cx.fillStyle = f; cx.fill(p2); } if (st) { cx.strokeStyle = st; cx.stroke(p2); } }
    cx.restore();
  }
  // The Forest and the Town at Dusk: six parallax layers (bg/forest/, made by bg/forest/gen.py). Each layer is
  // 2000 wide (200 to spare each side); farther layers slide more, so the playfield stays put.
  const PARA = [['1-sky', 60], ['2-mountains', 48], ['3-city', 36], ['4-hills', 26], ['5-forest', 16], ['6-cliffs', 6]].map(([n, k], d) => {
    const i = new Image(); i.src = 'bg/forest/' + n + '.svg'; return { i, k, d, tall: n === '1-sky', dusk: null };
  });
  // Each layer is rendered from its SVG once into a plain image, and that is what's drawn every frame: on a GPU,
  // drawing the SVGs themselves each frame cost the Forest more than half its frame rate (the user's ?fps test).
  // World resolution (2000 wide) is plenty for scenery behind the action and keeps the memory down.
  // Chrome can wipe canvases when the GPU runs short of memory (the user's wave 14: the backgrounds went blank and
  // everything smeared). So: few canvases, the old stage's ones let go, and any wiped one is rebuilt.
  const lost = (c) => !c || (c._g && c._g.isContextLost && c._g.isContextLost());
  const drop = (c) => { if (c) { c.width = 0; c.height = 0; } return null; };
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; c._g = c.getContext('2d'); return c; }
  function flat(L) {
    if (!lost(L.flat)) return L.flat;
    const c = canvas(2000, L.tall ? 1200 : 900);
    c._g.drawImage(L.i, 0, 0, c.width, c.height);
    return (L.flat = c);
  }
  // dusk: the same layers washed purple, the farther ones more (cached once each)
  function duskOf(L) {
    if (!lost(L.dusk)) return L.dusk;
    const c = canvas(2000, 900), g = c._g;
    g.drawImage(L.i, 0, 0, 2000, 900);
    const t = L.d / 5;                                    // far: violet; near: a warmer, darker rose
    g.globalCompositeOperation = 'multiply'; g.fillStyle = `rgb(${150 + 40 * t | 0},${110 + 10 * t | 0},${190 - 50 * t | 0})`; g.fillRect(0, 0, 2000, 900);
    g.globalCompositeOperation = 'destination-in'; g.drawImage(L.i, 0, 0, 2000, 900);
    return (L.dusk = c);
  }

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
  const S = { mode: 'title', round: 0, score: 0, best: 0, shells: 0, hits: 0, spawned: 0, quota: 0, total: 8, time: 0, streak: 0, spawnT: 0, endT: 0,
    hp: 20, maxHp: 20, hurtT: 0, chargeT: 0, callT: 0, calls: 0, why: '' };
  try { S.best = +localStorage.getItem('hatty_best') || 0; S.bestE = +localStorage.getItem('hatty_best_endless') || 0; } catch (e) { S.bestE = 0; }
  const MAG = 8;   // Endless: shells in the gun, then a reload
  let hats = [], parts = [], pops = [], flash = 0, shake = 0;
  // ---------------------------------------------------------------- settings (kept in this browser)
  const DEF = { blood: '#930d14', amount: 1, cross: '#ffe600', vol: 0.8, music: 0.6, shake: true, flash: true, skin: '#ff1a1a', hair: '#ff8100', coat: '#290000', gun: '#2f00ff', stole: '#950000' };
  const SET = Object.assign({}, DEF);
  try { Object.assign(SET, JSON.parse(localStorage.getItem('hatty_settings')) || {}); } catch (e) {}
  if (SET.skin === '#ff0000') SET.skin = DEF.skin;   // the old default (skin and hair were one colour then)
  const saveSet = () => { try { localStorage.setItem('hatty_settings', JSON.stringify(SET)); } catch (e) {} };
  // four shades of the chosen blood colour (or any hue at all, for Rainbow)
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f > 1 ? v + (255 - v) * (f - 1) : v * f))));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  }
  // Outlines are never black (the user, Dec 9): a darker shade of the thing's own colour. `ink` takes #rgb or #rrggbb.
  const ink = (c, f = 0.3) => shade(c.length === 4 ? '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c, f);
  function hslHex(h, s2, l) {
    const k = (n) => (n + h / 30) % 12, a = s2 * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return '#' + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  }
  const bloodColor = (i) => SET.blood === 'rainbow' ? hslHex(Math.floor(Math.random() * 12) * 30, 0.85, (45 + (i % 3) * 7) / 100) : shade(SET.blood, [0.82, 1, 0.64, 1.15][i % 4]);
  // ---------------------------------------------------------------- the hunter (the user's player art), bottom left
  // Two layers from sprites/hunter.svg: the body, and the gun arm that turns at the shoulder toward the crosshair.
  // His red parts, coat and gun are recoloured from the settings: every shade in the art maps to a shade of the pick.
  // The rosary isn't in these layers: it's simulated bead by bead (stepRosary) from the end of the barrel.
  const HUNTER = { body: new Image(), arm: new Image(), faces: new Image(), src: {}, face: 0, faceT: 0, say: null, rot: -0.3, kick: 0, fade: 1, K: 1.6, W: 327.45859, H: 226.51308,
    pivot: [126.5, 86.03], muzzle: [313.5, 44.03], base: Math.atan2(44.03 - 86.03, 313.5 - 126.5), hang: [309.46, 45] };
  function hunterColours() {
    // skin: the face, the hand (#ff1a1a) and the neck (#d41515); hair: hair, beard and brows (#ff8100 in the art,
    // #ff0000 on the faces sheet). The bandolier's colours aren't in this list, so they never change.
    // Outlines are never black (the user, Dec 9): each is a darker shade of its own fill, so they follow the pick too.
    const m = { '#ff1a1a': SET.skin, '#d41515': shade(SET.skin, 0.83), '#a61111': shade(SET.skin, 0.65),
      '#ff8100': SET.hair, '#ff0000': SET.hair, '#a65300': shade(SET.hair, 0.65),
      '#2f00ff': SET.gun, '#2200bc': shade(SET.gun, 0.73), '#1f00a8': shade(SET.gun, 0.66), '#16007a': shade(SET.gun, 0.475),
      '#28006a': shade(SET.gun, 0.42), '#1c004a': shade(SET.gun, 0.294), '#030051': shade(SET.gun, 0.28), '#020037': shade(SET.gun, 0.19),
      '#290000': SET.coat, '#160000': shade(SET.coat, 0.54), '#950000': SET.stole, '#5c0000': shade(SET.stole, 0.62) };
    for (const part of ['body', 'arm', 'faces']) {
      const txt = HUNTER.src[part]; if (!txt) continue;
      const svg = txt.replace(/#[0-9a-f]{6}/gi, (h) => m[h.toLowerCase()] || h);
      const old = HUNTER[part].src; HUNTER[part].src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      if (old.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(old), 2000);
    }
  }
  // the faces sheet holds only his features (brows, eyes, nose, mouth) for each expression
  Promise.all(['body', 'arm', 'faces'].map((p2) => fetch('sprites/hunter-' + p2 + '.svg').then((r) => r.text())
    .then((t) => { HUNTER.src[p2] = t; }))).then(hunterColours).catch(() => {});
  // Father David, priest of Eternis, the God of Time (the user's lines). Faces from sprites/hunter-faces.svg:
  // 0 grim (his usual), 1 worried, 2 yelling, 3 pained, 4 snarling.
  const LINES = {
    start: ['Let the hunt begin.', "The Vatican hasn't approved this exorcism method.", 'To Hell with rules.', 'Demons! Everywhere!'],
    kill: ['Back to the abyss!', 'Die!', "By the Lord's name!", "Fockin' die!", 'Repent!'],
    miss: ['Twitchy little buggar.', 'Damn thing!', 'Curse you!', 'Forgive me.'],
    latched: ["It's on my face!", 'Get off!', 'Gah!', 'Demon on my face! Demon on my face!'],
    low: ['May my soul find peace.', 'Turn back the clock, Eternis!', 'I repent! Spare my soul!'],
    special: ['Eat this!', 'Sprinkle some water on ya!', 'I cast gun; prepare to meet God!', 'Smite!', 'I rebuke you!']   // for the holy powers, later
  };
  const FACE = { start: 4, kill: 2, latched: 2, low: 3, special: 2 };
  // each face's place on the faces sheet, relative to the first one (the head in the body art)
  const FACE_AT = [[0, 0], [98, 1], [197, 4], [294, 13], [0, 97]];
  let sayNext = 0;
  function speak(kind, chance = 1, force = false, line) {
    const now = performance.now();
    if (!force && (now < sayNext || Math.random() > chance)) return;
    const pool = LINES[kind], text = line || pool[Math.floor(Math.random() * pool.length)];
    HUNTER.say = { text, t: 0, dur: 1.4 + text.length * 0.035 };
    HUNTER.face = kind === 'miss' ? (text === 'Forgive me.' ? 1 : 4) : FACE[kind]; HUNTER.faceT = HUNTER.say.dur;
    sayNext = now + (HUNTER.say.dur + 1.2) * 1000;
  }
  function grimace(f, t) { if (!HUNTER.say) { HUNTER.face = f; HUNTER.faceT = t; } }
  const mouse = { x: W / 2, y: H / 2, lx: W / 2, ly: H / 2, vx: 0, vy: 0, on: false, px: W / 2, py: H / 2 };
  const rnd = (a, b) => a + Math.random() * (b - a);

  function params() {
    const r = S.round;
    return { react: Math.max(0.12, 0.5 - 0.04 * (r - 1)), lead: Math.min(0.3, 0.05 * (r - 1)), R: 200 + 12 * r,
      field: Math.min(S.endless ? 8 : 5, 2 + Math.floor(r / 2)), boost: Math.min(1.8, 1.45 + 0.03 * r),
      // the pack: how long a charge takes to reach you, how many at once, how many calls a round
      charge: Math.max(1.0, 1.8 - 0.07 * r), chargers: 1 + Math.floor(r / 4), calls: Math.min(3, Math.floor(r / 2)) };
  }
  let P = params();

  function spawn(at) {
    const x = at != null ? Math.max(120, Math.min(W - 120, at + rnd(-160, 160))) : rnd(120, W - 120);
    hats.push({ x, y: H + 60, px: x, py: H + 60, sx: 0, sy: 0, fall: 9, jumping: 0, wall: 0, longjump: 0, frame: 0, dir: Math.random() < 0.5 ? 1 : -1,
      keyX: 0, jump: false, state: 'wander', t: 0, next: rnd(0.5, 1.5), sense: 0, react: P.react * rnd(0.8, 1.25), threat: null, bang: 0, dead: false, deadT: 0, until: 0, bush: null, gold: false,
      mode: 'plane', courage: 0, hp: 1, sc: 1, ang: 0, side: 1, kind: null });
    // the rare one: a Golden Hattian (about 1 in 25): skittish, fast, never joins a pack, worth 1,000
    if ((S.mode === 'play' || S.mode === 'intro') && Math.random() < 0.04) {
      const h = hats[hats.length - 1]; h.kind = 'gold'; h.react *= 0.45;
      pops.push({ x: h.x, y: 760, text: 'A GOLDEN HATTIAN!', t: 0, c: '#ffe600' });
    }
    if (at == null) S.spawned++;
  }

  function setState(h, s, dur) { h.state = s; h.t = 0; h.until = dur || 0; if (s !== 'hide') h.bush = null; }
  function scare(h, x, y, quick) {
    if (h.mode !== 'plane' || h.state === 'call') return;
    h.courage = 0;                                  // a shot into the pack breaks its nerve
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
    // the hivemind: three or more together stop being prey
    let pack = 0;
    for (const o of hats) if (o !== h && !o.dead && o.mode === 'plane' && Math.hypot(o.x - h.x, o.y - h.y) < 300) pack++;
    h.pack = pack;
    h.courage = pack >= 2 && h.kind !== 'gold' ? Math.min(1, h.courage + DT / 1.2) : Math.max(0, h.courage - DT / 0.6);
    const brave = h.courage >= 1 && S.mode === 'play';
    if (brave && h.state !== 'call' && h.state !== 'stalk') setState(h, 'stalk');
    if (!brave && h.state === 'stalk') setState(h, 'wander');
    // Call of the Mind: a lone Hattian out in the open tells the others where it is
    if (S.mode === 'play' && h.state === 'wander' && pack === 0 && onGround(h) && S.calls < P.calls && S.callT <= 0 && !hats.some((o) => o.state === 'call') && Math.random() < 0.004) {
      setState(h, 'call', 3); S.calls++; S.callT = 6; h.keyX = 0; h.hurtAt = 1; sfx.call();
    }
    // the charge: a brave one leaves the scene and comes for you
    if (brave && onGround(h) && S.chargeT <= 0 && hats.filter((o) => !o.dead && o.mode !== 'plane').length < P.chargers) {
      startCharge(h); return;
    }
    // what it sees: where the crosshair is heading, not just where it is
    if (mouse.on && S.mode === 'play' && !brave && h.state !== 'call') {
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
        h.keyX = d * P.boost * (h.kind === 'gold' ? 1.25 : 1);
        if (onGround(h) && blockedAhead(h, d)) h.hop = 6;
        if (h.wall > 0 && Math.random() < 0.5) h.hop = 4;            // wall jump off it
        if (onGround(h) && Math.random() < 0.025) h.hop = 6;          // panic hops
        if (h.hop > 0) { h.jump = true; h.hop--; }
        if (h.t > h.until) setState(h, 'wander');
        break;
      }
      case 'hide': h.keyX = 0; if (h.t > h.until) setState(h, 'wander'); break;
      case 'taunt': h.keyX = 0; if (h.t > h.until) setState(h, 'wander'); break;
      case 'stalk': {
        // calm now: drift toward the middle, toward you
        const d = Math.sign(W / 2 - h.x);
        h.keyX = Math.abs(W / 2 - h.x) > 120 ? d * 0.45 : 0;
        if (h.keyX && onGround(h) && blockedAhead(h, d)) h.hop = 6;
        if (h.hop > 0) { h.jump = true; h.hop--; }
        break;
      }
      case 'call': {
        h.keyX = 0;
        // 1d4 Psychic: here, a point of Health each second it keeps calling
        if (h.t >= h.hurtAt) { hurt(1, 'Driven mad by the Call'); h.hurtAt++; }
        if (h.t >= h.until) {
          const n = Math.min(3, 1 + Math.floor(Math.random() * 3));
          for (let i = 0; i < n; i++) spawn(h.x);   // reinforcements: extra targets, not part of the round's count
          pops.push({ x: h.x, y: h.y + 80, text: `+${n} HATTIAN${n > 1 ? 'S' : ''}`, t: 0, c: '#c070ff' });
          setState(h, 'wander');
        }
        break;
      }
    }
  }

  // ---------------------------------------------------------------- the charge, the lunge, the bite
  // A charging Hattian leaves the 2D scene and runs at the screen (FrontRun), leaps sealed shut (lunge2),
  // and latches near an edge of the screen with its face split open (lunge), chewing: every frame it
  // flips between lunge and lunge2 at a new angle, leaning out toward its edge.
  function startCharge(h) {
    h.mode = 'charge'; h.ct = 0; h.x0 = h.x; h.y0 = h.y; h.sc = 1; h.ang = 0; h.hp = 1;
    h.side = h.x < W / 2 ? -1 : 1;
    h.tx = W / 2 + h.side * rnd(420, 560); h.ty = rnd(400, 560);          // where it will latch: out toward the edge
    S.chargeT = Math.max(1.4, rnd(3, 5) - S.round * 0.15);
    sfx.laugh(0.62);
  }
  function stepCharge(h) {
    h.px = h.x; h.py = h.y; h.ct += DT;
    if (h.mode === 'charge') {
      const k = Math.min(1, h.ct / P.charge), e = k * k;
      h.x = h.x0 + (h.tx - h.x0) * e * 0.35; h.y = h.y0 + (110 - h.y0) * e;   // toward the bottom of the screen: toward you
      h.sc = 1 + e * 1.8; h.frame += 1;
      if (k >= 1) { h.mode = 'leap'; h.ct = 0; h.lx = h.x; h.ly = h.y; }
    } else if (h.mode === 'leap') {
      const k = Math.min(1, h.ct / 0.35), e = k * k;
      h.x = h.lx + (h.tx - h.lx) * e; h.y = h.ly + (h.ty - h.ly) * e;
      h.sc = 2.8 + e * 4.6; h.ang = h.side * 0.22 * e;
      if (k >= 1) {                                                        // it lands on the glass
        h.mode = 'latched'; h.ct = 0; h.hp = 3; h.chew = 0; h.chewAt = 0; h.open = true;
        hurt(1 + Math.floor(Math.random() * 4), 'Eaten alive');            // Bite: 1d4 Piercing
        sfx.chomp(); if (SET.shake) shake = 18;
        speak('latched', 1, true);
      }
    } else if (h.mode === 'latched') {
      h.chew += DT;
      if (h.chew >= h.chewAt) {                                            // a new bite: new frame, new angle
        h.open = !h.open; h.chewAt = h.chew + rnd(0.12, 0.2);
        h.ang = h.side * rnd(0.12, 0.34) + rnd(-0.14, 0.14);
        h.jx = rnd(-14, 14); h.jy = rnd(-10, 10);
        if (!h.open) { sfx.chomp(); if (SET.shake) shake = Math.max(shake, 7); }
      }
      h.poisonAt = h.poisonAt || 1;
      if (h.ct >= h.poisonAt) { hurt(1, 'Eaten alive'); h.poisonAt += 1; }   // the poison, every turn
    }
  }
  // the hit area of an attacker that has left the scene: an ellipse the size it's drawn
  function hitsAttacker(h, x, y) {
    const k = h.mode === 'charge' ? frontKey(h) : (h.mode === 'latched' && h.open ? 'lunge' : 'lunge2');
    const img = IMG[k]; if (!img.naturalWidth) return false;
    const rx = img.naturalWidth * h.sc * 0.42, ry = img.naturalHeight * h.sc * 0.48;
    const cxp = h.x + (h.mode === 'charge' ? 0 : h.jx || 0), cyp = h.y + (h.mode === 'charge' ? 0 : -(h.jy || 0));
    return ((x - cxp) / rx) ** 2 + ((y - cyp) / ry) ** 2 <= 1;
  }
  const frontKey = (h) => 'frontRun' + (1 + Math.floor(h.frame / 2) % 6);
  function hurt(n, why) {
    if (S.mode !== 'play') return;
    S.hp = Math.max(0, S.hp - n); S.hurtT = 0.35; S.why = why;
    grimace(3, 0.5);
    if (S.hp > 0 && S.hp <= 6 && !S.lowSaid) { S.lowSaid = true; speak('low', 1, true); }
    pops.push({ x: W / 2, y: 120, text: '-' + n, t: 0, c: '#ff3b3b' });
    hud();
    if (S.hp <= 0) endRound(true);
  }

  const WALK = ['walk1', 'walk2', 'walk3', 'idle', 'walk4', 'walk5', 'walk6', 'idle'];
  const PANIC = ['panic1', 'panic2', 'panic3', 'idlePanic', 'panic4', 'panic5', 'panic6', 'idlePanic'];
  function costume(h) {
    if (h.dead) return 'die';
    const panic = h.state === 'flee' || h.state === 'hide';
    if (h.wall > 0 && h.sy <= 0) return 'wall';   // rising past a ledge's side isn't a wall slide
    if (h.fall > 1) return h.sy > 0 ? (panic ? 'jumpPanic' : 'jump') : (panic ? 'fallPanic' : 'fall');
    if (h.state === 'call') return h.t < 0.3 ? 'summon1' : (Math.floor(h.t * 5) % 2 ? 'summon2' : 'summon1');
    if (h.state === 'notice') return 'notice';
    if (h.state === 'taunt') return Math.floor(h.t * 6) % 2 ? 'taunt2' : 'taunt1';
    // the stride from the engine: three frames, the feet-down Idle, three more, Idle again
    if (h.frame > 0) return (panic ? PANIC : WALK)[Math.floor(h.frame) % 8];
    return panic ? 'idlePanic' : 'idle';
  }

  // ---------------------------------------------------------------- shooting
  function inBush(x, y) {
    return BUSHES.find((b) => { const dx = (x - b.x) / (b.w / 2), dy = (y - b.y) / b.h; return dy >= 0 && dx * dx + dy * dy <= 1; });
  }
  function shoot(x, y) {
    if (S.paused || S.mode !== 'play' || S.shells <= 0 || S.reloadT > 0) return;
    S.shells--; if (S.endless && S.shells === 0) setTimeout(reload, 250);
    sfx.shot(); HUNTER.kick = 1; if (SET.flash) flash = 0.06; if (SET.shake) shake = 6;
    const blessedShot = S.blessed > 0; if (blessedShot) { S.blessed--; pops.push({ x, y: y + 30, text: '✝', t: 0, c: '#ffe9a0' }); }
    // the call scrambles your aim
    const caller = hats.find((o) => !o.dead && o.state === 'call');
    if (caller) { x += Math.sin(performance.now() / 90) * 30; y += Math.cos(performance.now() / 70) * 24; }
    // attackers out of the scene are in front of everything: latched first, then leaping, then charging
    const order = { latched: 0, leap: 1, charge: 2 };
    const front = hats.filter((h) => !h.dead && h.mode !== 'plane').sort((a, b) => order[a.mode] - order[b.mode]).find((h) => hitsAttacker(h, x, y));
    if (front) { hitAttacker(front, x, y, blessedShot); hud(); if (S.shells <= 0 && S.hits < S.quota) S.endT = 0.9; return; }
    // Blessed Shells are 12 gauge (the green shells): buckshot that spreads over a circle and through the leaves,
    // where his usual slug hits one Hattian exactly where you aim
    if (blessedShot) {
      const R = BUCK;
      for (let i = 0; i < 9; i++) { const a = rnd(0, Math.PI * 2), d = Math.sqrt(Math.random()) * R; parts.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: 0, vy: 0, r: 7, c: '#fff3b0', life: 0.09, puff: true }); }
      rings2.push({ x, y, t: 0 });
      const got = hats.filter((h) => !h.dead && h.mode === 'plane' && Math.hypot(h.x - x, h.y - y) < R + 26);
      if (got.length) {
        scale2 = got.length > 1 ? 0.6 : 1;
        if (got.length === 1) kill(got[0], got[0].x, got[0].y);
        else { for (const h of got) kill(h, h.x, h.y, 'BUCKSHOT +'); sfx.play('oops'); sfx.play('wah'); grimace(2, 0.5); speak('kill', 0.5); if (SET.shake) shake = 14; }
        scale2 = 1;
        if (got.length >= 5) unlock('hatty_fockin');
        for (const h of hats) if (!h.dead && Math.hypot(h.x - x, h.y - y) < P.R * 1.3) scare(h, x, y, !mouse.on);
        hud(); if (S.shells <= 0 && S.hits < S.quota) S.endT = 0.9;
        return;
      }
    }
    const bush = blessedShot ? null : inBush(x, y);
    let hit = null, best = 1e9;
    if (!bush && !blessedShot) for (const h of hats) {
      if (h.mode !== 'plane') continue;
      if (h.dead) continue;
      if (x > h.x - 27 && x < h.x + 27 && y > h.y - 44 && y < h.y + 47) { const d = Math.hypot(x - h.x, y - h.y); if (d < best) { best = d; hit = h; } }
    }
    if (hit) kill(hit, x, y);
    else {
      S.streak = 0;
      if (bush) { bush.rustle = 0.4; leaves(x, y); }
      pops.push({ x, y, text: 'MISS', t: 0, c: '#ffffff' });
      grimace(4, 0.6); speak('miss', 0.4); faith(-4);
      // the ones that saw it laugh at you
      let laughed = false;
      for (const h of hats) if (!h.dead && h.mode === 'plane' && (h.state === 'wander' || h.state === 'stalk') && onGround(h) && Math.random() < 0.6) { if (h.state === 'wander') setState(h, 'taunt', 1.3); laughed = true; }
      if (laughed) sfx.laugh();
    }
    for (const h of hats) if (!h.dead && Math.hypot(h.x - x, h.y - y) < P.R * 1.3) scare(h, x, y, !mouse.on);
    hud();
    if (S.shells <= 0 && S.hits < S.quota) S.endT = 0.9;
  }
  function hitAttacker(h, x, y, blessedShot) {
    h.hp = blessedShot ? 0 : h.hp - 1;
    if (h.hp > 0) blood(x, y, h.x >= x ? 1 : -1);   // a wound sprays; a kill bursts into gibs that bleed
    if (h.hp > 0) { sfx.play('pop', 0.9, 0.7); pops.push({ x, y: y + 40, text: 'HIT', t: 0, c: '#ffe600' }); if (SET.shake) shake = 8; return; }
    const what = { charge: ['CLOSE CALL', 150], leap: ['MID-LEAP', 300], latched: ['PRIED OFF', 200] }[h.mode];
    if (h.mode === 'latched') { S.shells = S.endless ? Math.min(MAG, S.shells + 2) : S.shells + 2; pops.push({ x: h.x, y: h.y - 40, text: '+2 SHELLS', t: 0, c: '#ffffff' }); }   // what it was chewing on
    h.dead = true; h.deadT = 0; h.dieStep = 0; h.wall = 0;
    gibsAt(h.x, h.y, h.x >= x ? 1 : -1, Math.min(2.2, h.sc || 1));
    const pts = Math.round(what[1] * (1 + 0.25 * S.streak));
    S.score += pts; S.hits++; S.streak++; blessing(); faith(16);
    pops.push({ x: h.x, y: h.y + 60 * h.sc, text: `${what[0]} +${pts}`, t: 0, c: '#ffe600' });
    sfx.play('oops'); sfx.play('wah'); if (SET.shake) shake = 14;
    grimace(2, 0.5); speak('kill', 0.5);
  }
  // Endless: every fifth kill, Eternis gives a little back
  function blessing() {
    if (!S.endless || S.hits % 5 || S.hp >= S.maxHp) return;
    S.hp++; pops.push({ x: 300, y: 420, text: '+1 HEALTH', t: 0, c: '#7dff4a' });
  }
  // ---------------------------------------------------------------- Father David's holy powers (Faith)
  // Faith fills as he kills and drains a little when he misses. Each power costs some:
  //   1 Holy Water (30): a flask to where you aim; the splash burns every Hattian near it and breaks a pack's nerve
  //   2 Blessed Shells (25): the next 3 shots go through bushes, and one pries off a latched Hattian
  //   3 Rebuke (20): every Hattian that's Calling goes quiet, every one coming at you is thrown back into the scene
  //   4 Smite (100): Eternis stops time; when it starts again, light comes down on every Hattian there is
  const POWERS = [{ id: 'water', key: '1', cost: 30, name: 'Holy Water', short: 'WATER' }, { id: 'bless', key: '2', cost: 30, name: 'Blessed Shells', short: 'BLESS' },
    { id: 'rebuke', key: '3', cost: 20, name: 'Rebuke', short: 'REBUKE' }, { id: 'smite', key: '4', cost: 100, name: 'Smite', short: 'SMITE' }];
  let flasks = [], beams = [], rings = [], rings2 = [];
  const BUCK = 120;   // the buckshot's spread
  function faith(n) { S.faith = Math.max(0, Math.min(100, (S.faith || 0) + n)); }
  function usePower(id) {
    const P2 = POWERS.find((q) => q.id === id);
    if (!P2 || S.mode !== 'play' || S.paused || S.timeStop > 0) return;
    if ((S.faith || 0) < P2.cost) { sfx.deny(); pops.push({ x: 420, y: 330, text: 'NOT ENOUGH FAITH', t: 0, c: '#c9c9c9' }); return; }
    faith(-P2.cost); hud();
    if (id === 'water') {
      speak('special', 1, true, 'Sprinkle some water on ya!');
      flasks.push({ x0: 250, y0: 330, x1: mouse.x, y1: mouse.y, t: 0 });
    } else if (id === 'bless') {
      speak('special', 1, true, Math.random() < 0.5 ? 'Eat this!' : 'I cast gun; prepare to meet God!');
      S.blessed = 3; sfx.bell(0.5);
    } else if (id === 'rebuke') {
      speak('special', 1, true, 'I rebuke you!');
      rings.push({ t: 0 }); sfx.bell(0.7); if (SET.shake) shake = 10;
      for (const h of hats) {
        if (h.dead) continue;
        if (h.state === 'call') { setState(h, 'flee', 2); h.courage = 0; pops.push({ x: h.x, y: h.y + 80, text: 'SILENCED', t: 0, c: '#ffe9a0' }); }
        if (h.mode !== 'plane') {          // thrown back into the scene, from the top
          h.mode = 'plane'; h.x = rnd(160, W - 160); h.y = H + 80; h.px = h.x; h.py = h.y; h.sx = 0; h.sy = 0; h.fall = 9; h.sc = 1; h.ang = 0;
          h.courage = 0; setState(h, 'flee', 2);
        } else h.courage = 0;
      }
      S.chargeT = Math.max(S.chargeT, 4);
    } else if (id === 'smite') {
      speak('special', 1, true, 'Smite!');
      S.timeStop = 1.6; sfx.tick();
      const now = performance.now(); S.smites = (S.smites || []).filter((t) => now - t < 60000); S.smites.push(now);
      if (S.smites.length >= 3) unlock('hatty_unbeatable');
    }
  }
  function splash(x, y) {
    const R2 = 240; let n = 0;
    for (let i = 0; i < 40; i++) { const a = rnd(0, Math.PI * 2), sp = rnd(3, 12); parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 4, r: rnd(2, 5), c: i % 3 ? '#bfefff' : '#ffffff', life: 1, leaf: true }); }
    parts.push({ x, y, vx: 0, vy: 0, r: 60, c: '#bfefff', life: 0.18, puff: true });
    for (const h of hats) {
      if (h.dead) continue;
      const d = Math.hypot(h.x - x, h.y - y);
      if (h.mode === 'plane' && d < R2) { kill(h, h.x, h.y, 'BURNED +'); n++; }
      else if ((h.mode === 'charge' || h.mode === 'leap') && d < R2 * 1.4) { h.hp = 1; hitAttacker(h, h.x, h.y); n++; }
      else if (d < R2 * 2) scare(h, x, y, true);
    }
    sfx.play('oops'); if (n) sfx.play('wah', 0.8, 0.8); if (SET.shake) shake = 14;
    if (n >= 5) unlock('hatty_fockin');
  }
  function stepPowers() {
    for (const f of flasks) { f.t += DT / 0.45; if (f.t >= 1 && !f.done) { f.done = true; splash(f.x1, f.y1); } }
    flasks = flasks.filter((f) => !f.done);
    for (const b of beams) b.t += DT; beams = beams.filter((b) => b.t < 0.6);
    for (const r of rings) r.t += DT; rings = rings.filter((r) => r.t < 0.7);
    for (const r of rings2) r.t += DT; rings2 = rings2.filter((r) => r.t < 0.25);
    if (S.timeStop > 0) {
      S.timeStop -= DT;
      if (S.timeStop <= 0) {                // time starts again, and the light comes down
        S.timeStop = 0; sfx.bell(1); S.eternisOut = performance.now();
        for (const h of hats) {
          if (h.dead) continue;
          beams.push({ x: h.x, y: h.y, t: 0 });
          if (h.mode === 'plane') kill(h, h.x, h.y, 'SMITTEN +'); else { h.hp = 1; hitAttacker(h, h.x, h.y); }
        }
        sfx.play('wah'); flash = 0.15; if (SET.shake) shake = 20;
      }
    }
  }
  function drawPowers() {
    for (const f of flasks) {           // the flask arcs to where you aimed
      const k = Math.min(1, f.t), x = f.x0 + (f.x1 - f.x0) * k, y = f.y0 + (f.y1 - f.y0) * k + Math.sin(k * Math.PI) * 220;
      cx.save(); cx.translate(x, H - y); cx.rotate(k * 10);
      cx.fillStyle = '#bfefff'; cx.strokeStyle = '#7fa6b3'; cx.lineWidth = 3;
      cx.beginPath(); cx.ellipse(0, 6, 14, 16, 0, 0, Math.PI * 2); cx.fill(); cx.stroke();
      cx.fillStyle = '#7e6023'; cx.fillRect(-5, -18, 10, 10); cx.strokeRect(-5, -18, 10, 10);
      cx.fillStyle = '#fff'; cx.fillRect(-2, 0, 4, 12); cx.fillRect(-6, 4, 12, 4);
      cx.restore();
    }
    for (const b of beams) {             // Smite: a column of light on each of them
      const a = 1 - b.t / 0.6, g = cx.createLinearGradient(0, 0, 0, H - b.y);
      g.addColorStop(0, `rgba(255,250,210,${a * 0.2})`); g.addColorStop(1, `rgba(255,236,140,${a})`);
      cx.fillStyle = g; cx.fillRect(b.x - 34, 0, 68, H - b.y + 40);
      cx.fillStyle = `rgba(255,255,255,${a})`; cx.fillRect(b.x - 8, 0, 16, H - b.y + 40);
    }
    for (const r of rings2) {            // the buckshot's spread
      const k = r.t / 0.25; cx.save(); cx.strokeStyle = `rgba(255,243,176,${0.9 * (1 - k)})`; cx.lineWidth = 4;
      cx.beginPath(); cx.arc(r.x, H - r.y, BUCK * (0.7 + 0.3 * k), 0, Math.PI * 2); cx.stroke(); cx.restore();
    }
    for (const r of rings) {             // Rebuke: a ring of light out of Father David
      const k = r.t / 0.7; cx.save(); cx.strokeStyle = `rgba(255,236,160,${1 - k})`; cx.lineWidth = 18 * (1 - k) + 2;
      cx.beginPath(); cx.arc(150, H - 140, 80 + k * 1500, 0, Math.PI * 2); cx.stroke(); cx.restore();
    }
    // Smite: Eternis, the God of Time (the user's art), looks in. The world goes still and sepia while his hands
    // run backward; when time starts again he fades as the light comes down.
    const out = S.eternisOut ? (performance.now() - S.eternisOut) / 600 : 1;
    if (S.timeStop > 0 || out < 1) { cx.fillStyle = `rgba(150,110,40,${0.3 * (S.timeStop > 0 ? 1 : 1 - out)})`; cx.fillRect(0, 0, W, H); }
  }
  function eternisLayer() {             // in the sky, behind the Hattians
    const out = S.eternisOut ? (performance.now() - S.eternisOut) / 600 : 1;
    if (S.timeStop > 0 || out < 1) drawEternis(S.timeStop > 0 ? 1.6 - S.timeStop : 1.6, S.timeStop > 0 ? 0 : out);
  }
  const ETERNIS = new Image(); ETERNIS.src = 'sprites/eternis-head.svg';
  const E_HANDS = { min: new Path2D('M196.78454,57.3977l26.66261,18.51006l-4.33247,1.90747l-23.42201,-17.67172z'),
    hour: new Path2D('M194.65119,63.38825l10.87181,27.25222l-2.98216,3.67634l-10.82618,-30.5992z'),
    hub: new Path2D('M191.71938,52.18466l6.62411,1.3291l2.69269,3.68664l-0.72287,4.63951l-8.28837,5.5398l-4.85801,-3.13299l-0.74587,-6.6504z') };
  function drawEternis(el, out) {
    const into = Math.min(1, el / 0.3), ease = 1 - Math.pow(1 - into, 3), a = into * (1 - out);
    cx.save();
    const cxx = W / 2, cyy = H * 0.4 - (1 - ease) * 120 - out * 60, k = 3.4 + ease * 0.8 + out * 0.6;
    // his light behind him
    const g = cx.createRadialGradient(cxx, cyy, 60, cxx, cyy, 420 + Math.sin(el * 9) * 14);
    g.addColorStop(0, `rgba(255,243,176,${0.75 * a})`); g.addColorStop(1, 'rgba(255,236,140,0)');
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    cx.globalAlpha = a;
    cx.translate(cxx, cyy); cx.scale(k, k); cx.rotate(Math.sin(el * 2.2) * 0.05);
    cx.translate(-194.1, -59.1);
    if (ETERNIS.naturalWidth) cx.drawImage(ETERNIS, 138, 1.4, 112.2, 111.4);
    // the hands run backward, the long one fast, the short one slower
    const hand = (path, ang) => { cx.save(); cx.translate(194.1, 59.1); cx.rotate(ang); cx.translate(-194.1, -59.1); cx.fillStyle = '#05002f'; cx.strokeStyle = '#020011'; cx.lineWidth = 2; cx.fill(path); cx.stroke(path); cx.restore(); };
    hand(E_HANDS.hour, -el * 2.4); hand(E_HANDS.min, -el * 11);
    cx.fillStyle = '#05002f'; cx.strokeStyle = '#020011'; cx.lineWidth = 2; cx.fill(E_HANDS.hub); cx.stroke(E_HANDS.hub);
    cx.restore();
  }
  function kill(h, x, y, tag) {
    const air = h.fall > 1;
    h.dead = true; h.deadT = 0; h.state = 'dead'; h.dieStep = 0; h.wall = 0;
    const worth = h.kind === 'gold' ? 1000 : 100;
    const pts = Math.round(worth * (1 + 0.25 * S.streak)) + (air ? 50 : 0);
    S.score += pts; S.hits++; S.streak++; blessing(); faith((air ? 14 : 10) + (h.kind ? 20 : 0));
    const label = tag || (h.kind === 'gold' ? 'GOLDEN +' : air ? 'AIR SHOT +' : '+');
    pops.push({ x: h.x, y: h.y + 60, text: label + pts, t: 0, c: air || h.kind ? '#ffe600' : '#ffffff' });
    gibsAt(h.x, h.y, h.x >= x ? 1 : -1);     // no burst: the blood trails from the gibs (the user)
    if (tag) return;                       // the powers kill in bulk: one sound for all of them
    sfx.play('oops'); sfx.play('wah'); if (SET.shake) shake = 12;
    grimace(2, 0.5); speak('kill', 0.3);
  }

  // ---------------------------------------------------------------- blood: each drop is a ray through the scene
  // Drops fly under gravity; each tick the segment they travel is marched against the level, and where it
  // first enters a ledge or wall the drop is painted onto that surface (clipped to it) on a stain layer that
  // stays for the whole run.
  const stain = document.createElement('canvas'); stain.width = W; stain.height = H;
  const sx = stain.getContext('2d');
  let scale2 = 1;   // several kills from one shot share the blood
  function blood(x, y, away) {
    for (let i = 0, n = Math.round(42 * SET.amount * (scale2 || 1)); i < n; i++) {
      const a = rnd(0, Math.PI * 2), sp = rnd(3, 15);
      parts.push({ x, y, vx: Math.cos(a) * sp + away * 2.5, vy: Math.sin(a) * sp + 4, r: rnd(3, 7), c: bloodColor(i), life: 3, leaf: false, trail: [] });
    }
    // a puff where it lands
    if (SET.amount > 0) parts.push({ x, y, vx: 0, vy: 0, r: 26, c: bloodColor(1), life: 0.12, puff: true });
  }
  // ---------------------------------------------------------------- gibs (the user's art: sprites/gibs/)
  // Two legs, the torn body and the eye fly out of every kill, spin, land on the ledges and fade. Their flesh is
  // the blood colour (the user: the guts copy the blood): #cb2a2a is the blood itself, #4d0000 its depths, and
  // each is outlined in its own darker shade, as in the art. Each piece is drawn once per colour, then reused.
  const GIB = { leg: [48, 46], leg2: [44.75, 42.25], body: [61.75, 62], eye: [34.75, 25] }, GIB_SRC = {}, gibArt = new Map();
  let gibs = [];
  for (const k of Object.keys(GIB)) fetch('sprites/gibs/gib-' + k + '.svg').then((r) => r.text()).then((t) => { GIB_SRC[k] = t; }).catch(() => {});
  function gibImage(k, c) {
    const key = k + c; let g = gibArt.get(key);
    if (g) return g.ready ? g.c : null;
    if (!GIB_SRC[k]) return null;
    const m = { '#cb2a2a': c, '#911e1e': shade(c, 0.71), '#4d0000': shade(c, 0.38), '#2a0000': shade(c, 0.21) };
    const svg = GIB_SRC[k].replace(/#[0-9a-f]{6}/gi, (h) => m[h.toLowerCase()] || h);
    const [w, h] = GIB[k], img = new Image(), c2 = document.createElement('canvas');
    c2.width = Math.ceil(w * 2); c2.height = Math.ceil(h * 2);
    g = { ready: false, c: c2 }; gibArt.set(key, g);
    img.onload = () => { c2.getContext('2d').drawImage(img, 0, 0, c2.width, c2.height); g.ready = true; URL.revokeObjectURL(img.src); };
    img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    return null;
  }
  function gibsAt(x, y, away, big) {
    if (!(SET.amount > 0)) return;
    const c = SET.blood === 'rainbow' ? hslHex(Math.floor(Math.random() * 12) * 30, 0.85, 0.5) : SET.blood;
    for (const k of Object.keys(GIB)) {
      gibImage(k, c);
      gibs.push({ k, c, x: x + rnd(-12, 12), y: y + rnd(-10, 14), vx: away * rnd(2, 7) + rnd(-4, 4), vy: rnd(5, 12), a: rnd(0, 6.28), va: rnd(-0.35, 0.35), life: 6, sc: big || 1,
        bleed: Math.round((k === 'eye' ? 4 : 9) * SET.amount * (scale2 || 1)) });
    }
    if (gibs.length > 48) gibs.splice(0, gibs.length - 48);
  }
  function stepGibs() {
    for (let i = gibs.length - 1; i >= 0; i--) {
      const g = gibs[i], hh = GIB[g.k][1] * g.sc * 0.35;
      g.life -= DT;
      if (!g.rest) {
        // the blood trails out behind it while it flies, in its own colour, and lands where it lands
        if (g.bleed > 0 && Math.random() < 0.55) {
          g.bleed--;
          parts.push({ x: g.x + rnd(-4, 4), y: g.y + rnd(-4, 4), vx: g.vx * 0.25 + rnd(-1.2, 1.2), vy: g.vy * 0.25 + rnd(-0.5, 1.5), r: rnd(2.5, 5.5) * Math.min(1.6, g.sc),
            c: shade(g.c, [0.82, 1, 0.64, 1.15][g.bleed % 4]), life: 3, leaf: false, trail: [] });
        }
        g.vy -= 0.7; g.vx *= 0.99;
        const nx = g.x + g.vx, ny = g.y + g.vy;
        for (const r of SOLIDS) {
          const top = r.y + r.h;
          if (g.vy < 0 && nx >= r.x && nx <= r.x + r.w && g.y - hh >= top - 1 && ny - hh < top) {
            g.vy = -g.vy * 0.35; g.vx *= 0.6; g.va *= 0.5; g.y = top + hh;
            if (Math.abs(g.vy) < 2) { g.vy = 0; g.rest = r; }
            break;
          }
        }
        if (!g.rest || g.vy) { g.x = nx; g.y = g.vy ? ny : g.y; }
        g.a += g.va;
      } else {
        g.vx *= 0.8; g.x += g.vx;
        if (g.x < g.rest.x || g.x > g.rest.x + g.rest.w) g.rest = null;    // slid off the edge
      }
      if (g.life <= 0 || g.y < -80 || g.x < -80 || g.x > W + 80) gibs.splice(i, 1);
    }
  }
  function drawGibs() {
    for (const g of gibs) {
      const c = gibImage(g.k, g.c); if (!c) continue;
      const [w, h] = GIB[g.k];
      cx.save(); cx.globalAlpha = Math.min(1, g.life); cx.translate(g.x, H - g.y); cx.rotate(-g.a); cx.scale(g.sc, g.sc);
      cx.drawImage(c, -w / 2, -h / 2, w, h); cx.restore();
    }
  }
  function leaves(x, y) {
    for (let i = 0; i < 12; i++) { const a = rnd(0, Math.PI * 2), sp = rnd(2, 6); parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 3, r: rnd(2, 4), c: '#217632', life: 1.2, leaf: true }); }
  }
  // Landed drops are queued, then painted together after each tick: one clip per ledge and one fill per colour,
  // not a save, clip and restore for every drop.
  let splats = [];
  function splat(p, hx, hy, r) { splats.push({ p, X: hx, Y: H - hy, r, under: hy <= r.y + 2 }); }
  function flushSplats() {
    if (!splats.length) return;
    const byRect = new Map();
    for (const q of splats) { let l = byRect.get(q.r); if (!l) byRect.set(q.r, l = []); l.push(q); }
    for (const [r, list] of byRect) {
      sx.save(); sx.beginPath(); sx.rect(r.x, H - r.y - r.h, r.w, r.h); sx.clip();
      const byCol = new Map();
      for (const { p, X, Y } of list) {
        let path = byCol.get(p.c); if (!path) byCol.set(p.c, path = new Path2D());
        path.moveTo(X + p.r * 1.4, Y); path.arc(X, Y, p.r * 1.4, 0, Math.PI * 2);
        // a streak along the way it was flying
        const len = Math.min(18, Math.hypot(p.vx, p.vy) * 1.2), ang = Math.atan2(-p.vy, p.vx), cx2 = X + Math.cos(ang) * len / 2, cy2 = Y + Math.sin(ang) * len / 2;
        path.moveTo(cx2 + Math.cos(ang) * (len / 2 + p.r), cy2 + Math.sin(ang) * (len / 2 + p.r));
        path.ellipse(cx2, cy2, len / 2 + p.r, p.r * 0.7, ang, 0, Math.PI * 2);
      }
      for (const [c, path] of byCol) { sx.fillStyle = c; sx.fill(path); }
      sx.restore();
      // drips under a ledge's underside
      for (const { p, X, Y, under } of list) if (under && Math.random() < 0.5) { sx.fillStyle = p.c; sx.fillRect(X - 1, Y, 2, rnd(4, 14)); }
    }
    splats = [];
  }
  function stepParts() {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= DT;
      if (p.puff) { p.r += 3; if (p.life <= 0) parts.splice(i, 1); continue; }
      if (p.ember) { p.vx += rnd(-0.1, 0.1); } else { p.vy -= p.leaf ? 0.25 : 0.7; p.vx *= p.leaf ? 0.95 : 0.99; }
      const nx = p.x + p.vx, ny = p.y + p.vy, d = Math.hypot(p.vx, p.vy), n = Math.max(1, Math.ceil(d / 2));
      let landed = false;
      if (!p.leaf) for (let k = 1; k <= n; k++) {
        const qx = p.x + (p.vx * k) / n, qy = p.y + (p.vy * k) / n;
        for (const r of SOLIDS) if (qx >= r.x && qx <= r.x + r.w && qy >= r.y && qy <= r.y + r.h) { splat(p, qx, qy, r); landed = true; break; }
        if (landed) break;
      }
      if (p.trail) { p.trail.unshift([p.x, p.y]); if (p.trail.length > 3) p.trail.pop(); }
      p.x = nx; p.y = ny;
      if (landed || p.life <= 0 || p.y < -40 || p.x < -40 || p.x > W + 40) parts.splice(i, 1);
    }
    flushSplats();
  }

  // ---------------------------------------------------------------- rounds
  // ---------------------------------------------------------------- achievements (the user's)
  // On the Discord account, like Render's File Tycoon's: earned here first (so they show at once, logged in or not),
  // then each is sent to RendConomy (`__hatty achieve`) when you're logged in, and what the account already holds
  // comes back with `__hatty status`, so they follow you between devices.
  const ACH = [
    { id: 'hatty_goliath', name: 'David versus Goliath', tier: 'Rare', desc: 'Have three Hattians latch onto you at once, and survive. (Hunt)' },
    { id: 'hatty_crusade', name: "One Man's Crusade of Hell", tier: 'Legendary', desc: 'Reach wave 30. (Endless)' },
    { id: 'hatty_fockin', name: "Fockin' Die!", tier: 'Rare', desc: 'Splash five Hattians with one Holy Water, or kill five with one blessed shot.' },
    { id: 'hatty_unbeatable', name: 'Unbeatable', tier: 'Rare', desc: 'Find a way to gain infinite Faith.' },
    { id: 'hatty_gate', name: "At Hell's Gate", tier: 'Rare', desc: 'Reach the Gates of Hell. (Hunt)' },
    { id: 'hatty_repent', name: 'Repent', tier: 'Common', desc: 'Die.' }
  ];
  const TIER = { Common: '#c9c9c9', Rare: '#4aa3ff', Legendary: '#ffb000' };
  let GOT = {}, SENT = {};
  try { GOT = JSON.parse(localStorage.getItem('hatty_achievements')) || {}; SENT = JSON.parse(localStorage.getItem('hatty_achievements_sent')) || {}; } catch (e) {}
  for (const k of Object.keys(GOT)) if (!k.startsWith('hatty_')) { GOT['hatty_' + k] = GOT[k]; delete GOT[k]; }   // the first day's ids
  const keepAch = () => { try { localStorage.setItem('hatty_achievements', JSON.stringify(GOT)); localStorage.setItem('hatty_achievements_sent', JSON.stringify(SENT)); } catch (e) {} };
  keepAch();
  let toasts = [], sending = false;
  function unlock(id) {
    if (GOT[id]) return;
    GOT[id] = Date.now(); keepAch(); (S.newAch = S.newAch || []).push(ACH.find((q) => q.id === id).name);
    const a = ACH.find((q) => q.id === id);
    // the site's own achievement pop-up (life.js), like every other unlock; the canvas card only if that isn't loaded
    if (window.LF && LF.achievement) LF.achievement({ id, name: a.name, rarity: a.tier.toLowerCase(), secret: false });
    else toasts.push({ a, t: 0, t0: 0 });
    sfx.bell(1); achList(); sendAch();
  }
  // one at a time; anything that doesn't get through is tried again next time
  function sendAch() {
    if (sending || !loggedIn()) return;
    const todo = Object.keys(GOT).filter((id) => !SENT[id]);
    if (!todo.length) return;
    sending = true;
    const next = () => {
      const id = todo.shift(); if (!id) { sending = false; keepAch(); return; }
      withGuild().then(() => RV.run('__hatty achieve ' + id)).then(() => { SENT[id] = Date.now(); next(); }).catch(() => { sending = false; });
    };
    next();
  }
  // what the account already holds (from another device, say)
  function mergeAch(ids) {
    let changed = false;
    for (const id of ids || []) { if (!GOT[id]) { GOT[id] = Date.now(); changed = true; } if (!SENT[id]) { SENT[id] = Date.now(); changed = true; } }
    if (changed) { keepAch(); achList(); }
  }
  function drawToasts() {
    const now = performance.now();
    if (toasts[0] && !toasts[0].t0) toasts[0].t0 = now;   // each starts when it reaches the front
    if (toasts[0]) toasts[0].t = (now - toasts[0].t0) / 1000;
    toasts = toasts.filter((q) => q.t < 4.2);
    toasts.forEach((q, i) => {
      if (i) return;                                   // one at a time; the next waits its turn
      const k = Math.min(1, q.t * 4, (4.2 - q.t) * 3), w = 560, h = 74, x = W / 2 - w / 2, y = 150 - (1 - k) * 30, col = TIER[q.a.tier];
      cx.save(); cx.globalAlpha = Math.max(0, k);
      cx.fillStyle = 'rgba(7,11,21,.9)'; cx.fillRect(x, y, w, h); cx.lineWidth = 3; cx.strokeStyle = col; cx.strokeRect(x, y, w, h);
      cx.fillStyle = col; cx.fillRect(x, y, 8, h);
      cx.textAlign = 'left'; cx.textBaseline = 'middle';
      cx.font = '20px VT323, monospace'; cx.fillStyle = col; cx.fillText(`ACHIEVEMENT · ${q.a.tier.toUpperCase()}`, x + 24, y + 20);
      cx.font = '34px VT323, monospace'; cx.fillStyle = '#fff'; cx.fillText(q.a.name, x + 24, y + 50);
      cx.restore();
    });
  }
  function achList() {
    const n = ACH.filter((q) => GOT[q.id]).length; $('ach-open').textContent = `Achievements ${n}/${ACH.length}`;
    $('ach-note').innerHTML = loggedIn() ? 'Kept on your Discord account, like the rest of your RendConomy achievements.' : 'Earned here, in this browser. <a href="#" id="ach-login">Log in with Discord</a> to put them on your account and your profile.';
    const l = $('ach-login'); if (l) l.onclick = (e) => { e.preventDefault(); RV.login(); };
    $('ach-list').innerHTML = ACH.map((q) => `<div class="ach${GOT[q.id] ? ' got' : ''}" style="--t:${TIER[q.tier]}"><b>${q.name}</b><span class="tier">${q.tier}</span><p>${q.desc}</p><small>${GOT[q.id] ? 'Earned ' + new Date(GOT[q.id]).toLocaleDateString() : 'Locked'}</small></div>`).join('');
  }
  function newGame(endless) {
    S.stage = 0; ST = STAGES[0]; S.fadeT = 0;
    S.endless = !!endless; S.faith = 0; S.blessed = 0; S.timeStop = 0; S.eternisOut = 0; flasks = []; beams = []; rings = []; rings2 = [];
    S.round = 0; S.score = 0; S.streak = 0; hats = []; parts = []; pops = []; gibs = []; S.hp = S.maxHp; S.reloadT = 0; S.goliath = false; S.smites = []; S.newAch = [];
    sx.clearRect(0, 0, W, H);
    if (S.endless) startEndless(); else nextRound();
  }
  // ---------------------------------------------------------------- Endless: no quota, no clock; a new wave every 30 s
  function startEndless() {
    S.round = 1; P = params();
    S.total = Infinity; S.quota = 0; S.shells = MAG; S.hits = 0; S.spawned = 0; S.time = 0; S.waveT = 30;
    S.spawnT = 1.2; S.endT = 0; S.chargeT = 6; S.callT = 8; S.calls = 0; S.lowSaid = false;
    S.mode = 'intro'; S.introT = 1.8;
    setTimeout(() => speak('start', 1, true), 400);
    banner('ENDLESS', 'The Forest · survive. It gets worse every 30 seconds.');
    hud();
  }
  function nextWave() {
    S.round++; P = params(); S.waveT = 30; S.calls = 0; S.lowSaid = false;
    if (S.round >= 30) unlock('hatty_crusade');
    S.hp = Math.min(S.maxHp, S.hp + 3);
    const st = stageOf();
    if (st !== S.stage) { enterStage(st, true); banner(ST.name.toUpperCase(), `Wave ${S.round}`); setTimeout(() => { if (S.mode === 'play') banner(); }, 2200); }
    else pops.push({ x: W / 2, y: 640, text: `WAVE ${S.round}  +3 HEALTH`, t: 0, c: '#ffe600' });
    hud();
  }
  function reload() {
    if (!S.endless || S.mode !== 'play' || S.reloadT > 0 || S.shells >= MAG) return;
    S.reloadT = 1.3; sfx.reload(); hud();
  }
  function nextRound() {
    S.round++; P = params();
    S.total = 8; S.quota = Math.min(7, 3 + Math.ceil(S.round / 2)); S.shells = S.total + 6;
    S.hits = 0; S.spawned = 0; S.time = 35; S.spawnT = 1.2; S.endT = 0; S.chargeT = 4; S.callT = 5; S.calls = 0;
    S.hp = Math.min(S.maxHp, S.hp + 5);   // a breather between rounds
    hats = hats.filter((h) => h.dead);
    S.mode = 'intro'; S.introT = 1.8;
    if (S.round === 1) setTimeout(() => speak('start', 1, true), 400);
    S.lowSaid = false;
    const st = stageOf(), newStage = st !== (S.stage || 0) || S.round === 1;
    enterStage(st, st !== (S.stage || 0));
    banner(`ROUND ${S.round}`, newStage ? `${ST.name.toUpperCase()} · hit ${S.quota} of ${S.total}` : `Hit ${S.quota} of ${S.total}`);
    hud();
  }
  function endRound(dead) {
    const pass = !dead && S.hits >= S.quota;
    if (!dead) S.why = S.hits >= S.quota ? '' : 'Missed the quota';
    for (const h of hats) if (!h.dead) { if (h.mode === 'plane') setState(h, 'taunt', 99); else h.gone = true; }
    hats = hats.filter((h) => !h.gone);
    if (pass) {
      const bonus = S.shells * 50 + Math.floor(S.time) * 10;
      S.score += bonus;
      S.mode = 'clear'; S.clearT = 2.4; music.jingle('clear'); music.rate(1);
      banner('ROUND CLEAR', `+${bonus} bonus · ${S.shells} shells, ${Math.floor(S.time)}s left`);
    } else {
      S.mode = 'over'; music.rate(1); music.jingle('over', 'chapel');
      if (dead) unlock('hatty_repent');
      if (S.endless) { if (S.score > S.bestE) { S.bestE = S.score; try { localStorage.setItem('hatty_best_endless', S.bestE); } catch (e) {} } }
      else if (S.score > S.best) { S.best = S.score; try { localStorage.setItem('hatty_best', S.best); } catch (e) {} }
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
    if (S.timeStop > 0) { stepPowers(); for (const p of pops) p.t += DT; pops = pops.filter((p) => p.t < 1); stepParts(); HUNTER.kick *= 0.78; return; }
    if (S.mode === 'play' && S.endless) {
      S.time += DT; S.waveT -= DT;
      if (S.waveT <= 0) nextWave();
      if (S.reloadT > 0) { S.reloadT -= DT; if (S.reloadT <= 0) { S.shells = MAG; hud(); } }
      const alive = hats.filter((h) => !h.dead).length;
      S.spawnT -= DT;
      if (alive < P.field && S.spawnT <= 0) { spawn(); S.spawnT = rnd(0.4, 1.0); }
      if (Math.floor(S.time * 30) % 6 === 0) hud();
    } else if (S.mode === 'play') {
      S.time -= DT;
      const alive = hats.filter((h) => !h.dead).length;
      S.spawnT -= DT;
      if (S.spawned < S.total && alive < P.field && S.spawnT <= 0) { spawn(); S.spawnT = rnd(0.5, 1.1); }
      if (S.endT > 0) { S.endT -= DT; if (S.endT <= 0) endRound(); }
      else if (S.time <= 0 || (S.spawned >= S.total && alive === 0)) endRound();
      if (Math.floor(S.time * 30) % 6 === 0) { hud(); music.rate(S.time < 10 ? 1.06 : 1); }
    }
    if (S.mode === 'play') { S.chargeT -= DT; S.callT -= DT; }
    S.hurtT = Math.max(0, S.hurtT - DT);
    for (const h of hats) {
      if (h.dead) { h.px = h.x; h.py = h.y; h.dieStep++; continue; }
      if (h.mode !== 'plane') { if (S.mode === 'play') stepCharge(h); else { h.px = h.x; h.py = h.y; } continue; }
      h.px = h.x; h.py = h.y; ai(h); physics(h);
    }
    hats = hats.filter((h) => !(h.dead && h.dieStep > 11));
    if (!S.endless && S.mode === 'play') {
      const on = hats.filter((o) => !o.dead && o.mode === 'latched').length;
      if (on >= 3) S.goliath = true;
      else if (on === 0 && S.goliath && S.hp > 0) { S.goliath = false; unlock('hatty_goliath'); }
    }
    stepPowers();
    stepParts(); stepGibs();
    for (const p of pops) p.t += DT;
    pops = pops.filter((p) => p.t < 1);
    for (const b of BUSHES) b.rustle = Math.max(0, (b.rustle || 0) - DT);
    flash = Math.max(0, flash - DT); shake *= 0.8; S.fadeT = Math.max(0, (S.fadeT || 0) - DT); HUNTER.kick *= 0.78;
    HUNTER.faceT -= DT; if (HUNTER.faceT <= 0) HUNTER.face = 0;
    if (HUNTER.say) { HUNTER.say.t += DT; if (HUNTER.say.t > HUNTER.say.dur) HUNTER.say = null; }
  }

  // ---------------------------------------------------------------- drawing
  let scale = 1;
  function resize() {
    const box = cv.parentElement.getBoundingClientRect(), dpr = Math.min(1.5, window.devicePixelRatio || 1);   // 1.5, not 2: a sharp enough picture at about half the pixels
    cv.width = Math.round(box.width * dpr); cv.height = Math.round(box.height * dpr);
    scale = cv.width / W;
  }
  addEventListener('resize', resize);

  // ---------------------------------------------------------------- the descent: four stages, ever closer to hell
  // Hunt: a new stage every 3 rounds. Endless: every 4 waves. Stages 2-4 are drawn in code (stand-ins in the
  // placeholders' style) until the user draws their own.
  const STAGES = [
    { name: 'The Forest', sky: ['#8ec8ec', '#dcf0fa'], dirt: ['#7e6023', '#453413'], top: ['#217632', '#13451d'], bush: ['#217632', '#13451d'] },
    { name: 'The Town at Dusk', sky: ['#2e2150', '#f0915a'], dirt: ['#5d5a66', '#34323b'], top: ['#8b8796', '#4a4752'], bush: ['#2d4a33', '#16261a'] },
    { name: 'The Catacombs', sky: ['#120d09', '#2e241b'], dirt: ['#5a5046', '#2c2620'], top: ['#7d7264', '#3d362e'], bush: ['#d8cfb8', '#6e6655'] },
    { name: 'The Gates of Hell', sky: ['#1a0303', '#b3300a'], dirt: ['#1d1518', '#07050a'], top: ['#d9480f', '#6b1a03'], bush: ['#3d1712', '#150605'] }
  ];
  const stageOf = () => Math.min(3, Math.floor((S.round - 1) / (S.endless ? 4 : 3)));
  let ST = STAGES[0];
  function enterStage(i, fade) {
    if (STAGES[i] === ST && !fade) return;
    ST = STAGES[i]; S.stage = i;
    if (i === 3 && !S.endless && S.mode !== 'title') unlock('hatty_gate');
    // let go of the other stages' backgrounds
    for (const L of PARA) { if (i !== 0) L.flat = drop(L.flat); if (i !== 1) L.dusk = drop(L.dusk); }
    for (const j of [2, 3]) if (j !== i && BACK[j]) BACK[j] = drop(BACK[j]);
    if (fade) { S.fadeT = 0.9; setTimeout(() => { sx.clearRect(0, 0, W, H); gibs = []; }, 450); }   // a new place: the old blood and gibs stay behind
  }
  // the deep stages' backdrops, drawn once
  function backdrop(i) {
    const c = canvas(2000, H), g = c._g;
    g.lineWidth = 2; g.lineJoin = 'miter';
    const poly = (pts, f, st) => { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const q of pts.slice(1)) g.lineTo(q[0], q[1]); g.closePath(); g.fillStyle = f; g.fill(); if (st) { g.strokeStyle = st; g.stroke(); } };
    if (i === 2) {                       // catacombs: a block wall, three great arches, niches of skulls
      for (let y = 0; y < H; y += 46) for (let x = (y / 46) % 2 ? -40 : 0; x < 2000; x += 90) { g.fillStyle = (x * 7 + y) % 3 ? '#3a3129' : '#352d26'; g.fillRect(x, y, 88, 44); g.strokeStyle = '#211b16'; g.strokeRect(x + 1, y + 1, 87, 43); }
      for (const ax of [330, 1000, 1670]) {
        poly([[ax - 230, H], [ax - 230, 330], [ax - 150, 210], [ax, 160], [ax + 150, 210], [ax + 230, 330], [ax + 230, H]], '#140f0b', '#0a0806');
        for (let r = 0; r < 4; r++) for (let k = -2; k <= 2; k++) {
          const nx = ax + k * 80, ny = 300 + r * 110;
          g.fillStyle = '#0a0806'; g.fillRect(nx - 30, ny - 26, 60, 52);
          g.fillStyle = '#d8cfb8'; g.strokeStyle = '#6e6655'; g.beginPath(); g.arc(nx, ny + 2, 17, 0, Math.PI * 2); g.fill(); g.stroke();   // a skull (rather like a Hattian)
          g.fillStyle = '#0a0806'; g.beginPath(); g.arc(nx - 6, ny, 4.5, 0, Math.PI * 2); g.arc(nx + 6, ny, 4.5, 0, Math.PI * 2); g.fill();
        }
      }
    } else if (i === 3) {                // hell: jagged peaks, the gate, a lava sea
      let x = -40; const peaks = [[-40, H]];
      while (x < 2040) { peaks.push([x, 260 + Math.random() * 220]); x += 60 + Math.random() * 90; peaks.push([x, 420 + Math.random() * 160]); x += 40 + Math.random() * 60; }
      peaks.push([2040, H]); poly(peaks, '#1a0606', '#3d0c0c');
      const gx = 1000;                   // the gate
      poly([[gx - 260, H], [gx - 260, 300], [gx - 190, 300], [gx - 190, H]], '#0c0304', '#4a0f0b');
      poly([[gx + 190, H], [gx + 190, 300], [gx + 260, 300], [gx + 260, H]], '#0c0304', '#4a0f0b');
      poly([[gx - 270, 300], [gx, 120], [gx + 270, 300], [gx + 200, 320], [gx, 200], [gx - 200, 320]], '#0c0304', '#4a0f0b');
      const glow = g.createLinearGradient(0, 220, 0, H); glow.addColorStop(0, 'rgba(255,90,20,.15)'); glow.addColorStop(1, 'rgba(255,140,40,.85)');
      poly([[gx - 190, H], [gx - 190, 320], [gx, 210], [gx + 190, 320], [gx + 190, H]], glow, null);
      for (let k = -3; k <= 3; k++) { g.strokeStyle = '#0c0304'; g.lineWidth = 6; g.beginPath(); g.moveTo(gx + k * 50, 250 + Math.abs(k) * 20); g.lineTo(gx + k * 50, H); g.stroke(); }
      g.lineWidth = 2;
      const lava = g.createLinearGradient(0, H - 170, 0, H); lava.addColorStop(0, '#ff7a1a'); lava.addColorStop(1, '#8f1d04');
      g.fillStyle = lava; g.fillRect(0, H - 150, 2000, 150);
    }
    return c;
  }
  const BACK = {};
  function drawStageBack() {
    const ax = (mouse.px - W / 2) / (W / 2), ay = (mouse.py - H / 2) / (H / 2);
    const sky = cx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, ST.sky[0]); sky.addColorStop(1, ST.sky[1]);
    const i = S.stage || 0;
    cx.fillStyle = sky; cx.fillRect(-20, -20, W + 40, H + 40);   // always: a wiped layer then shows sky, not old frames
    if (i <= 1) {
      for (const L of PARA) {
        if (!L.i.complete || !L.i.naturalWidth) continue;
        if (i === 1 && L.tall) continue;                  // dusk keeps the stage's own sky
        if (i === 1) cx.drawImage(duskOf(L), -200 - ax * L.k, ay * L.k * 0.3);
        else cx.drawImage(flat(L), -200 - ax * L.k, (L.tall ? -150 : 0) + ay * L.k * 0.3);
      }
    } else {
      const c = !lost(BACK[i]) ? BACK[i] : (BACK[i] = backdrop(i));
      cx.drawImage(c, -200 - ax * 30, ay * 8);
      if (i === 2) for (const [x, y] of [[150, 260], [700, 260], [1500, 260], [1180, 260]]) {   // candles
        const f = 1 + Math.sin(performance.now() / 90 + x) * 0.15, X = x - ax * 30;
        const g = cx.createRadialGradient(X, y, 2, X, y, 90 * f); g.addColorStop(0, 'rgba(255,200,90,.5)'); g.addColorStop(1, 'rgba(255,200,90,0)');
        cx.fillStyle = g; cx.fillRect(X - 90, y - 90, 180, 180);
        cx.fillStyle = '#e8dcc0'; cx.fillRect(X - 5, y, 10, 26); cx.fillStyle = '#ffd34d'; cx.beginPath(); cx.ellipse(X, y - 6, 4, 9 * f, 0, 0, Math.PI * 2); cx.fill();
      }
      if (i === 3 && Math.random() < 0.5) parts.push({ x: rnd(0, W), y: -10, vx: rnd(-0.5, 0.5), vy: rnd(2, 4), r: rnd(1.5, 3.5), c: Math.random() < 0.5 ? '#ffb347' : '#ff6a1a', life: 4, leaf: true, ember: true });
    }
  }
  function drawLedge(r) {
    const X = r.x, Y = H - r.y - r.h;
    cx.fillStyle = ST.dirt[0]; cx.strokeStyle = ST.dirt[1]; cx.lineWidth = 2;
    cx.fillRect(X, Y, r.w, r.h); cx.strokeRect(X + 1, Y + 1, r.w - 2, r.h - 2);
    // grass on top, jagged underneath like the trees
    const gh = Math.min(16, r.h * 0.7);
    cx.fillStyle = ST.top[0]; cx.strokeStyle = ST.top[1];
    cx.beginPath(); cx.moveTo(X, Y); cx.lineTo(X + r.w, Y); cx.lineTo(X + r.w, Y + gh);
    for (let x = X + r.w, i = 0; x > X; x -= 18, i++) cx.lineTo(Math.max(X, x - 9), Y + gh + (i % 2 ? 2 : 7));
    cx.lineTo(X, Y + gh); cx.closePath(); cx.fill(); cx.stroke();
  }
  function drawBush(b) {
    const X = b.x + (b.rustle ? Math.sin(b.rustle * 60) * 3 : 0), Y = H - b.y, w = b.w, h = b.h;
    cx.fillStyle = ST.bush[0]; cx.strokeStyle = ST.bush[1]; cx.lineWidth = 2; cx.lineJoin = 'miter';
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
    // the Call: rings of sound rolling out of its open head
    if (h.state === 'call') {
      cx.save(); cx.lineWidth = 4;
      for (let i = 0; i < 4; i++) {
        const r = ((h.t * 140 + i * 60) % 240) + 20;
        cx.strokeStyle = `rgba(120,40,160,${Math.max(0, 1 - r / 260) * 0.8})`;
        cx.beginPath(); cx.arc(X, Y - 20, r, 0, Math.PI * 2); cx.stroke();
      }
      cx.restore();
    }
    let lift = 0, lean = 0;
    if (h.fall < 2 && h.frame > 0 && /^(walk|panic|idle)/.test(k)) {
      const panic = h.state === 'flee';
      lift = BOB[Math.floor(h.frame) % 8] * (panic ? 1.2 : 0.4);
      lean = panic ? 0.12 : 0;
    }
    if (h.kind === 'gold') {           // a glow behind it, and sparkles
      const g = cx.createRadialGradient(X, Y - lift, 5, X, Y - lift, 70); g.addColorStop(0, 'rgba(255,220,80,.55)'); g.addColorStop(1, 'rgba(255,220,80,0)');
      cx.fillStyle = g; cx.fillRect(X - 70, Y - lift - 70, 140, 140);
      if (Math.random() < 0.25) parts.push({ x: x + rnd(-30, 30), y: y + rnd(-30, 40), vx: 0, vy: 0.6, r: rnd(1.5, 3), c: '#fff3b0', life: 0.5, leaf: true });
    }
    cx.save();
    cx.translate(X, Y - lift); if (h.dir < 0) cx.scale(-1, 1);
    if (lean) cx.rotate(lean);
    cx.drawImage(h.kind === 'gold' ? goldOf(k, img) : img, -rc[0], -rc[1]);
    cx.restore();
    // the user's particles: Alert when it notices you, Sweat while it runs, Courage when the hivemind takes over
    if (h.bang > 0) particle('alert', X + 22, Y - 78 - (0.6 - h.bang) * 20, 0.55);
    if ((h.state === 'flee' || h.state === 'hide') && Math.floor(h.t * 8) % 3 === 0) particle('sweat', X - h.dir * 24, Y - 40 + ((h.t * 60) % 14), 0.6);
    if (h.courage > 0.05) particle('courage', X + 20, Y - 62, 1.2 + 0.15 * Math.sin(h.t * 10), Math.min(1, h.courage * 1.5));
  }
  // a gold copy of a costume: gold multiplied over it, kept to the costume's own shape (made once per costume)
  const GOLD = {};
  function goldOf(k, img) {
    if (GOLD[k]) return GOLD[k];
    const c = document.createElement('canvas'); c.width = Math.ceil(img.naturalWidth); c.height = Math.ceil(img.naturalHeight);
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0); g.globalCompositeOperation = 'multiply'; g.fillStyle = '#ffc61a'; g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'destination-in'; g.drawImage(img, 0, 0);
    return (GOLD[k] = c);
  }
  // an attacker out of the scene: charging (FrontRun), leaping (lunge2), latched (lunge / lunge2)
  function drawAttacker(h, a) {
    const k = h.mode === 'charge' ? frontKey(h) : (h.mode === 'latched' && h.open ? 'lunge' : 'lunge2');
    const img = IMG[k]; if (!img.naturalWidth) return;
    const x = h.px + (h.x - h.px) * a, y = h.py + (h.y - h.py) * a;
    const X = x + (h.mode === 'latched' ? h.jx || 0 : 0), Y = H - y + (h.mode === 'latched' ? h.jy || 0 : 0);
    if (h.dead) { drawDying(h, img, [img.naturalWidth / 2, img.naturalHeight / 2], X, Y, h.sc, h.ang); return; }
    const bob = h.mode === 'charge' ? [0, 6, 10, 6, 0, 6][Math.floor(h.frame / 2) % 6] * h.sc * 0.5 : 0;
    cx.save(); cx.translate(X, Y - bob); cx.rotate(h.ang); cx.scale(h.sc, h.sc);
    cx.drawImage(img, -img.naturalWidth / 2, h.mode === 'charge' ? -RC[k][1] : -img.naturalHeight / 2);
    cx.restore();
    if (h.mode === 'charge') particle('courage', X + 22 * h.sc, Y - 62 * h.sc, 0.9 * h.sc);
  }
  // Scratch's "Lol ur ded": each frame brightness -10, ghost +10, whirl +10, ten times, then gone
  const DIE = document.createElement('canvas'), dx = DIE.getContext('2d', { willReadFrequently: true });
  // Each dying Hattian keeps one small canvas, worked out again only when its step changes (once a tick, not every
  // frame), and it goes when the Hattian does. (A cache of every frame, facing and step filled the GPU's memory.)
  function drawDying(h, img, rc, X, Y, sc = 1, ang = 0) {
    const n = Math.min(10, h.dieStep), w = Math.ceil(img.naturalWidth), hh = Math.ceil(img.naturalHeight);
    if (n >= 10) { h.dieC = null; return; }
    const flip = h.dir < 0 && h.mode === 'plane' ? 1 : 0;
    if (!h.dieC || h.dieN !== n || h.dieImg !== img || lost(h.dieC)) { h.dieC = dieStep(img, n, w, hh, flip, h.dieC); h.dieN = n; h.dieImg = img; }
    const step = h.dieC;
    const rx = h.dir < 0 && sc === 1 ? w - rc[0] : rc[0];
    cx.save(); cx.translate(X, Y); cx.rotate(ang); cx.scale(sc, sc); cx.drawImage(step, -rx, -rc[1]); cx.restore();
  }
  function dieStep(img, n, w, hh, flip, c) {
    DIE.width = w; DIE.height = hh;
    dx.save(); if (flip) { dx.translate(w, 0); dx.scale(-1, 1); } dx.drawImage(img, 0, 0); dx.restore();
    const src = dx.getImageData(0, 0, w, hh), out = dx.createImageData(w, hh), sd = src.data, od = out.data;
    const whirl = (n * 10 * Math.PI) / 180, bright = -n / 10, alpha = 1 - n / 10, half = Math.max(w, hh) / 2;
    for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
      const ox = i - w / 2, oy = j - hh / 2, f = Math.max(1 - Math.hypot(ox, oy) / half, 0), ang = whirl * f * f;
      const c = Math.cos(ang), s2 = Math.sin(ang), si = Math.round(w / 2 + ox * c - oy * s2), sj = Math.round(hh / 2 + ox * s2 + oy * c);
      if (si < 0 || sj < 0 || si >= w || sj >= hh) continue;
      const a = (sj * w + si) * 4, b = (j * w + i) * 4;
      od[b] = Math.max(0, sd[a] + bright * 255); od[b + 1] = Math.max(0, sd[a + 1] + bright * 255); od[b + 2] = Math.max(0, sd[a + 2] + bright * 255); od[b + 3] = sd[a + 3] * alpha;
    }
    if (!c || c.width !== w || c.height !== hh) c = canvas(w, hh);
    c._g.putImageData(out, 0, 0);
    return c;
  }
  // Father David's SVG parts are rendered once into images at the screen's resolution, and again only when he's
  // recoloured (a new src) or the screen changes size; while a recolour loads, the last image is kept.
  function flatPart(img, w, h) {
    const b = img._flat;
    if (!img.complete || !img.naturalWidth) return b ? b.c : null;
    if (b && b.s === scale && b.src === img.src && !lost(b.c)) return b.c;
    if (b) drop(b.c);
    const c = canvas(Math.ceil(w * scale), Math.ceil(h * scale));
    c._g.drawImage(img, 0, 0, c.width, c.height);
    img._flat = { s: scale, src: img.src, c }; return c;
  }
  // the art's bead centres, top to bottom, then the top of the crucifix (in the hunter drawing's units)
  const ROSARY_ART = [[448, 77], [451.5, 85.98], [451, 94.48], [450.75, 102.73], [450.75, 111.73], [450.25, 119.48], [449.75, 128.48], [449.33, 132.48]];
  const ROSARY_LEN = ROSARY_ART.slice(1).map((q, i) => Math.hypot(q[0] - ROSARY_ART[i][0], q[1] - ROSARY_ART[i][1]));
  let rosary = null, rosaryT = 0;
  function stepRosary(ax, ay, K) {
    const now = performance.now(), dt = Math.min(0.04, rosaryT ? (now - rosaryT) / 1000 : 0.016); rosaryT = now;
    if (!rosary) rosary = ROSARY_ART.map((q) => ({ x: ax + (q[0] - 448) * K, y: ay + (q[1] - 77) * K, ox: ax + (q[0] - 448) * K, oy: ay + (q[1] - 77) * K }));
    const steps = 3, h = dt / steps, g = 2600 * h * h;
    for (let st = 0; st < steps; st++) {
      rosary[0].x = rosary[0].ox = ax; rosary[0].y = rosary[0].oy = ay;
      for (let i = 1; i < rosary.length; i++) {
        const q = rosary[i], vx = (q.x - q.ox) * 0.985, vy = (q.y - q.oy) * 0.985;
        q.ox = q.x; q.oy = q.y; q.x += vx; q.y += vy + g * (i === rosary.length - 1 ? 1.4 : 1);
      }
      for (let it = 0; it < 6; it++) for (let i = 1; i < rosary.length; i++) {
        const p0 = rosary[i - 1], p1 = rosary[i], dx = p1.x - p0.x, dy = p1.y - p0.y, d = Math.hypot(dx, dy) || 0.001;
        const diff = (d - ROSARY_LEN[i - 1] * K) / d;
        if (i === 1) { p1.x -= dx * diff; p1.y -= dy * diff; }
        else { p0.x += dx * diff * 0.5; p0.y += dy * diff * 0.5; p1.x -= dx * diff * 0.5; p1.y -= dy * diff * 0.5; }
      }
    }
  }
  function drawRosary(K) {
    if (!rosary) return;
    cx.save(); cx.lineCap = 'round'; cx.lineJoin = 'round';
    cx.beginPath(); rosary.forEach((q, i) => i ? cx.lineTo(q.x, q.y) : cx.moveTo(q.x, q.y));
    cx.strokeStyle = '#f5ff8c'; cx.lineWidth = 1.2 * K; cx.stroke();
    // the crucifix hangs along the last link
    const L = rosary[rosary.length - 1], P = rosary[rosary.length - 2];
    cx.save(); cx.translate(L.x, L.y); cx.rotate(Math.atan2(L.y - P.y, L.x - P.x) - Math.PI / 2); cx.scale(K, K); cx.translate(-449.33, -132.48);
    cx.fillStyle = '#a5ac5e'; cx.fill(CRUCIFIX); cx.lineWidth = 2; cx.strokeStyle = '#f5ff8c'; cx.stroke(CRUCIFIX); cx.restore();
    cx.beginPath();                      // all six beads in one path: one fill, one outline
    for (let i = 1; i < rosary.length - 1; i++) { const q = rosary[i]; cx.moveTo(q.x + 4.25 * K, q.y); cx.arc(q.x, q.y, 4.25 * K, 0, Math.PI * 2); }
    cx.fillStyle = '#a08bff'; cx.fill(); cx.lineWidth = 2 * K * 0.9; cx.strokeStyle = '#7263b4'; cx.stroke();
    cx.restore();
  }
  function drawHunter() {
    const Hn = HUNTER, K = Hn.K, w = Hn.W * K, h = Hn.H * K;
    const body = flatPart(Hn.body, w, h), arm = flatPart(Hn.arm, w, h);
    if (!body || !arm) return;
    // as in the user's mockup: the left edge of the screen cuts him at x 29 of his drawing, the bottom at y 171
    const BX = -29 * K, BY = H - 171.03 * K, px = BX + Hn.pivot[0] * K, py = BY + Hn.pivot[1] * K;
    // aim at the crosshair (or the last tap), from the shoulder
    const tx = mouse.x, ty = H - mouse.y;
    const want = Math.max(-1.05, Math.min(0.32, Math.atan2(ty - py, tx - px) - Hn.base));
    Hn.rot += (want - Hn.rot) * 0.3;
    // see through him when you aim over him
    const over = mouse.on && tx < BX + w * 0.8 && ty > BY;
    Hn.fade += ((over ? 0.35 : 1) - Hn.fade) * 0.2;
    const kick = Hn.kick, r = Hn.rot - kick * 0.24;
    cx.save(); cx.globalAlpha = Hn.fade;
    cx.save(); cx.translate(px - kick * 10 * Math.cos(r), py - kick * 10 * Math.sin(r)); cx.rotate(r); cx.translate(-px, -py);
    cx.drawImage(arm, BX, BY, w, h);
    if (kick > 0.55) {                                    // the muzzle flash
      const mx = BX + Hn.muzzle[0] * K, my = BY + Hn.muzzle[1] * K;
      cx.translate(mx, my); cx.rotate(Hn.base);
      cx.fillStyle = '#fff3a0'; cx.strokeStyle = '#ff9d00'; cx.lineWidth = 3; cx.beginPath();
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, rr = i % 2 ? 12 : 34 * kick; cx.lineTo(Math.cos(a) * rr + 18, Math.sin(a) * rr * 0.75); }
      cx.closePath(); cx.fill(); cx.stroke();
    }
    cx.restore();
    // the rosary: a chain hung from the end of the barrel. Every bead is its own point with gravity, held to
    // its neighbours at the spacing in the user's art, so it whips when he fires and sways as he aims.
    {
      const hx = BX + Hn.hang[0] * K - px, hy = BY + Hn.hang[1] * K - py, c = Math.cos(r), sn = Math.sin(r);
      const ax2 = px - kick * 10 * Math.cos(r) + hx * c - hy * sn, ay2 = py - kick * 10 * Math.sin(r) + hx * sn + hy * c;
      if (!NOROSARY) { stepRosary(ax2, ay2, K); drawRosary(K); }
    }
    cx.drawImage(body, BX, BY, w, h);
    // his expression: the matching head from the faces sheet, laid exactly over the one in the body art
    // (the body art has a bare face; every expression, his usual grim one too, is laid on from the sheet)
    const sheet = flatPart(Hn.faces, 385.50028 * K, 180.40097 * K);
    if (sheet) {
      const [ox, oy] = FACE_AT[Hn.face], fw = 95, fh = 86;
      const fs = K * scale;                                 // the rendered sheet's pixels per unit of the art
      cx.drawImage(sheet, (2 + ox) * fs, (0 + oy) * fs, fw * fs, fh * fs, BX + (2 + 42.89) * K, BY + 10.73 * K, fw * K, fh * K);
    }
    cx.restore();
    // what he says: a bubble out to the right of his head
    if (Hn.say) {
      const t = Hn.say.t, a = Math.min(1, t * 8, (Hn.say.dur - t) * 5);
      cx.save(); cx.globalAlpha = Math.max(0, a); cx.font = '34px VT323, monospace'; cx.textAlign = 'left'; cx.textBaseline = 'middle';
      const tw = cx.measureText(Hn.say.text).width, bx = BX + 150 * K, by = BY - 36 + (1 - Math.min(1, t * 8)) * 10, bw = tw + 28, bh = 46;
      cx.fillStyle = '#fff'; cx.strokeStyle = '#bababa'; cx.lineWidth = 3; cx.lineJoin = 'miter';
      cx.beginPath(); cx.moveTo(bx, by); cx.lineTo(bx + bw, by); cx.lineTo(bx + bw, by + bh); cx.lineTo(bx + 34, by + bh);
      cx.lineTo(bx + 6, by + bh + 22); cx.lineTo(bx + 16, by + bh); cx.lineTo(bx, by + bh); cx.closePath(); cx.fill(); cx.stroke();
      cx.fillStyle = '#000'; cx.fillText(Hn.say.text, bx + 14, by + bh / 2 + 1);
      cx.restore();
    }
  }
  function drawCross() {
    if (!mouse.on) return;
    const calling = hats.some((o) => !o.dead && o.state === 'call');
    const X = mouse.x + (calling ? Math.sin(performance.now() / 90) * 30 : 0), Y = H - mouse.y - (calling ? Math.cos(performance.now() / 70) * 24 : 0);
    cx.save(); cx.lineWidth = 6; cx.strokeStyle = ink(S.blessed > 0 ? '#fff3b0' : SET.cross, 0.35);
    const ring = () => { cx.beginPath(); cx.arc(X, Y, 22, 0, Math.PI * 2); cx.moveTo(X - 36, Y); cx.lineTo(X - 10, Y); cx.moveTo(X + 10, Y); cx.lineTo(X + 36, Y); cx.moveTo(X, Y - 36); cx.lineTo(X, Y - 10); cx.moveTo(X, Y + 10); cx.lineTo(X, Y + 36); cx.stroke(); };
    ring(); cx.lineWidth = 2.5; cx.strokeStyle = S.blessed > 0 ? '#fff3b0' : SET.cross; ring();
    if (S.blessed > 0) { cx.lineWidth = 2; cx.setLineDash([10, 8]); cx.strokeStyle = 'rgba(255,236,140,.75)'; cx.beginPath(); cx.arc(X, Y, BUCK + Math.sin(performance.now() / 120) * 3, 0, Math.PI * 2); cx.stroke(); cx.setLineDash([]); }
    cx.fillStyle = SET.cross; cx.fillRect(X - 2, Y - 2, 4, 4);
    cx.restore();
  }
  // ---------------------------------------------------------------- the HUD, in the scene (the user's mockup):
  // Health in the giant cross top left, Faith as a decade of rosary beads beside it with the powers under it,
  // the round, clock, score and quota top centre, the shells top right.
  const CROSS = new Path2D('M76.26412,54.04754v21.25h35.25l12.5,-13.5l17,20l-14.75,16.75l-14.25,-10.5l-36.18078,-0.19499v67l15.16666,15.16667l-22.16666,22.16666l-22,-22l14.66667,-15.66666v-66h-28l-13.5,16.14491l-17.5,-21.75l16.25,-20.75l14,13.5h28.25v-22.11659l-12.48588,-13.5l20,-18.88523l20,18.25z');
  const CRUCIFIX = new Path2D('M449.33334,132.47914l-4.66667,4l3.66667,3.33334l-0.33333,6.66666l-8,-1.33333l-5.66667,-3.66667l-4.33333,3.33334l4.33333,6.33334l4.33333,-1.33334l9,1l-4.66667,15.33334l-4.66667,4.66666l5.66667,3.33334l5.33333,-1.66667l-2.66667,-4l5,-16.66666l5.66667,0.66666l4,2.33334l4.66667,-2.66666l-2.66667,-4.33334l-3,2l-7.33333,-2v-6.66666l4.66667,-3.33334z');
  const CRACKS = [[[58, 60], [64, 72], [57, 84], [66, 96]], [[52, 130], [61, 142], [55, 156]], [[100, 80], [90, 86], [82, 81]], [[30, 78], [22, 86]]];
  let hudChips = [];
  function txt(t, x, y, size, col, align) {
    cx.font = size + 'px VT323, monospace'; cx.textAlign = align || 'center'; cx.textBaseline = 'middle';
    cx.lineWidth = Math.max(3, size / 7); cx.strokeStyle = ink(col); cx.lineJoin = 'round'; cx.strokeText(t, x, y); cx.fillStyle = col; cx.fillText(t, x, y);
  }
  function drawShell(x, y, s, gold, a) {     // the user's shell: red body, green base, each outlined in its own shade
    cx.save(); cx.globalAlpha *= a; cx.translate(x, y); cx.scale(s, s); cx.lineWidth = 2 / s * 1.2;
    cx.fillStyle = gold ? '#f2c94c' : '#aa1919'; cx.strokeStyle = gold ? '#a8862a' : '#8a1515'; cx.fillRect(-3.6, -13.5, 7.2, 13.5); cx.strokeRect(-3.6, -13.5, 7.2, 13.5);
    cx.fillStyle = gold ? '#fff3b0' : '#748930'; cx.strokeStyle = gold ? '#b8a75e' : '#4e5c20'; cx.fillRect(-3.6, -3.6, 7.2, 7.1); cx.strokeRect(-3.6, -3.6, 7.2, 7.1);
    cx.restore();
  }
  function drawHud() {
    hudChips = [];
    if (S.mode === 'title') return;
    const now = performance.now(), low = S.hp <= 6 && S.mode === 'play';
    // Health: the cross fills with red from the foot up
    const cs = 1.05, jig = S.hurtT > 0 ? S.hurtT * 30 : 0, pulse = low ? 1 + 0.04 * Math.sin(now / 110) : 1;
    cx.save(); cx.translate(20 + 72 * cs + rnd(-jig, jig), 6 + 106 * cs + rnd(-jig, jig)); cx.scale(cs * pulse, cs * pulse); cx.translate(-72, -106);
    cx.fillStyle = 'rgba(10,4,6,.55)'; cx.fill(CROSS);
    const f = Math.max(0, S.hp / S.maxHp), top = 21 + (192 - 21) * (1 - f);
    cx.save(); cx.clip(CROSS);
    cx.fillStyle = low ? `rgb(${200 + 55 * (0.5 + 0.5 * Math.sin(now / 110)) | 0},20,28)` : '#d0121b'; cx.fillRect(0, top, 150, 200);
    cx.fillStyle = 'rgba(255,255,255,.22)'; cx.fillRect(0, top, 150, 3);
    cx.restore();
    cx.lineWidth = 7; cx.strokeStyle = '#6e0a10'; cx.lineJoin = 'miter'; cx.stroke(CROSS);
    cx.lineWidth = 2.5; cx.strokeStyle = '#f5ff8c'; cx.stroke(CROSS);
    if (low) { cx.lineWidth = 2.5; cx.strokeStyle = '#4a060a'; for (const c of CRACKS) { cx.beginPath(); c.forEach(([x, y], i) => i ? cx.lineTo(x, y) : cx.moveTo(x, y)); cx.stroke(); } }
    cx.restore();
    txt(String(Math.max(0, Math.ceil(S.hp))), 20 + 68.7 * cs, 6 + 82 * cs, 46, '#fff');
    // Faith: ten beads (10 Faith each) draped from the cross's arm, ending in his crucifix; it shines when Smite is ready
    const faithN = Math.max(0, Math.min(100, S.faith || 0)), bx0 = 178, by0 = 52, gap = 31;
    cx.save(); cx.strokeStyle = '#a5ac5e'; cx.lineWidth = 5; cx.beginPath();
    for (let i = -0.6; i <= 10; i += 0.2) { const x = bx0 + i * gap, y = by0 + Math.sin(Math.max(0, i) / 10 * Math.PI) * 16; i === -0.6 ? cx.moveTo(x - 14, y - 6) : cx.lineTo(x, y); }
    cx.stroke(); cx.strokeStyle = '#f5ff8c'; cx.lineWidth = 1.6; cx.stroke(); cx.restore();
    for (let i = 0; i < 10; i++) {
      const x = bx0 + i * gap, y = by0 + Math.sin((i + 0.5) / 10 * Math.PI) * 16, fill = Math.max(0, Math.min(1, (faithN - i * 10) / 10));
      cx.beginPath(); cx.arc(x, y, 11, 0, Math.PI * 2); cx.fillStyle = '#2e2448'; cx.fill();
      if (fill > 0) {
        cx.save(); cx.clip(); cx.fillStyle = fill >= 1 ? '#a08bff' : '#6a58b8'; cx.fillRect(x - 12, y + 11 - 22 * fill, 24, 22 * fill);
        if (fill >= 1) { cx.fillStyle = 'rgba(255,255,255,.55)'; cx.beginPath(); cx.arc(x - 3.5, y - 4, 3.2, 0, Math.PI * 2); cx.fill(); }
        cx.restore();
      }
      cx.beginPath(); cx.arc(x, y, 11, 0, Math.PI * 2); cx.lineWidth = 2.5; cx.strokeStyle = fill >= 1 ? '#7263b4' : fill > 0 ? '#4a3d80' : '#1e1730'; cx.stroke();
    }
    const full = faithN >= 100, ex = bx0 + 10 * gap + 6, ey = by0;
    cx.save(); cx.translate(ex, ey); cx.rotate(Math.sin(now / 700) * 0.08); cx.scale(1.35, 1.35); cx.translate(-449.5, -133);
    if (full) { cx.shadowColor = '#fff3b0'; cx.shadowBlur = 18 + 8 * Math.sin(now / 150); }
    cx.fillStyle = full ? '#f5ff8c' : '#a5ac5e'; cx.fill(CRUCIFIX); cx.shadowBlur = 0; cx.lineWidth = 2; cx.strokeStyle = full ? '#fffde6' : '#f5ff8c'; cx.stroke(CRUCIFIX);
    cx.restore();
    // the powers: key, name, and their cost in beads; lit when there's Faith enough. Click or tap them, or press 1-4
    let px2 = 170;
    for (const P2 of POWERS) {
      const beads = P2.cost / 10, ready = faithN >= P2.cost && S.mode === 'play', label = P2.short;
      cx.font = '24px VT323, monospace'; const wv = Math.max(cx.measureText(label).width + 38, beads * 7 + 36), hgt = 44, y = 92;
      cx.fillStyle = ready ? 'rgba(40,28,8,.78)' : 'rgba(0,0,0,.5)'; cx.fillRect(px2, y, wv, hgt);
      cx.lineWidth = 2; cx.strokeStyle = ready ? '#ffd34d' : 'rgba(255,255,255,.25)'; cx.strokeRect(px2, y, wv, hgt);
      cx.fillStyle = ready ? '#ffd34d' : 'rgba(255,255,255,.35)'; cx.fillRect(px2, y, 22, hgt);
      cx.font = '24px VT323, monospace'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillStyle = '#000'; cx.fillText(P2.key, px2 + 11, y + hgt / 2 + 1);
      cx.textAlign = 'left'; cx.fillStyle = ready ? '#fff3b0' : 'rgba(255,255,255,.5)'; cx.fillText(label, px2 + 30, y + 15);
      for (let b = 0; b < beads; b++) { cx.beginPath(); cx.arc(px2 + 33 + b * 7, y + 33, 2.8, 0, Math.PI * 2); cx.fillStyle = ready ? '#a08bff' : 'rgba(160,139,255,.35)'; cx.fill(); }
      hudChips.push({ id: P2.id, x: px2, y, w: wv, h: hgt });
      px2 += wv + 6;
    }
    // top centre: round (or wave) and clock, then score and best, then the quota
    const clock = S.endless ? `${Math.floor(S.time / 60)}:${String(Math.floor(S.time % 60)).padStart(2, '0')}` : String(Math.max(0, Math.ceil(S.time)));
    txt(`${S.endless ? 'WAVE' : 'ROUND'} ${S.round || '-'}   ${clock}`, W / 2, 30, 40, '#ffe600');
    txt(`SCORE ${S.score.toLocaleString()}    BEST ${(S.endless ? S.bestE : S.best).toLocaleString()}`, W / 2, 62, 26, '#fff');
    if (!S.endless) {
      const n = Math.max(S.total, S.hits), sz = 20, g2 = 6, x0 = W / 2 - (n * (sz + g2) - g2) / 2;
      for (let i = 0; i < n; i++) {
        const x = x0 + i * (sz + g2); cx.fillStyle = i < S.hits ? '#fff' : 'rgba(0,0,0,.45)'; cx.fillRect(x, 82, sz, sz);
        cx.lineWidth = 2.5; cx.strokeStyle = i < S.hits ? '#bababa' : '#5e5e5e'; cx.strokeRect(x, 82, sz, sz);
        if (i === S.quota - 1) { cx.fillStyle = '#e8141c'; cx.fillRect(x + sz + 1, 76, 4, sz + 12); }
      }
    }
    // top right: the shells (gold while blessed); in Endless a reload slides them back in one by one
    const gold = S.blessed > 0, reloading = S.reloadT > 0;
    const shown = reloading ? Math.floor(MAG * (1 - S.reloadT / 1.3)) : Math.max(0, S.shells), cap = 16;
    const xr = W - 92;
    for (let i = 0; i < Math.min(shown, cap); i++) {
      const slide = reloading && i === shown - 1 ? 1 - ((MAG * (1 - S.reloadT / 1.3)) % 1) : 0;
      drawShell(xr - i * 22, 58 - slide * 20, 2.5, gold, 1 - slide * 0.6);
    }
    if (shown > cap) txt('+' + (shown - cap), xr - cap * 22 - 6, 42, 30, '#fff', 'right');
    if (reloading) txt('RELOADING', xr - 60, 92, 28, '#ffe600');
    else if (S.mode === 'play' && S.shells <= 0 && !S.endless) txt('OUT OF SHELLS', xr - 80, 42, 28, '#ff6b6b');
  }
  function draw(a) {
    // ease the parallax toward the aim
    mouse.px += (mouse.x - mouse.px) * 0.08; mouse.py += (mouse.y - mouse.py) * 0.08;
    cx.setTransform(scale, 0, 0, scale, 0, 0);
    if (shake > 0.3) cx.translate(rnd(-shake, shake), rnd(-shake, shake));
    drawStageBack();
    for (const r of SOLIDS) drawLedge(r);
    cx.drawImage(stain, 0, 0);
    eternisLayer();
    for (const h of hats) if (h.dead && h.mode === 'plane') drawHat(h, a);
    for (const h of hats) if (!h.dead && h.mode === 'plane') drawHat(h, a);
    for (const b of BUSHES) drawBush(b);
    // the ones coming for you are in front of everything; the latched ones nearest of all
    drawHunter();
    const rank = { charge: 0, leap: 1, latched: 2 };
    for (const h of hats.filter((o) => o.mode !== 'plane').sort((p, q) => rank[p.mode] - rank[q.mode])) drawAttacker(h, a);
    drawGibs();
    // blood, cartoon style: each drop is a teardrop pointing back the way it came, outlined in a darker shade of its own colour, with a shine.
    // All drops go into a few paths (one per colour), so a burst is a handful of draw calls, not hundreds.
    {
      const shine = new Path2D(), byCol = new Map();
      for (const p of parts) {
        if (!p.trail) continue;
        const X = p.x, Y = H - p.y, r = p.r, t = p.trail[p.trail.length - 1] || [p.x, p.y], tx = t[0], ty = H - t[1];
        const dx = tx - X, dy = ty - Y, d = Math.hypot(dx, dy), q = new Path2D();
        // the tail is at most a couple of drops long, so a fast fall stays a teardrop instead of a streak
        if (d > r) { const ang = Math.atan2(dy, dx), L = Math.min(d, r * 2.3); q.moveTo(X + Math.cos(ang) * L, Y + Math.sin(ang) * L); q.arc(X, Y, r, ang + Math.PI / 2, ang + Math.PI * 1.5); q.closePath(); }
        else q.arc(X, Y, r, 0, Math.PI * 2);
        let c = byCol.get(p.c); if (!c) byCol.set(p.c, c = new Path2D()); c.addPath(q);
        shine.moveTo(X - r * 0.3 + r * 0.32, Y - r * 0.35); shine.arc(X - r * 0.3, Y - r * 0.35, r * 0.32, 0, Math.PI * 2);
      }
      if (byCol.size) {
        cx.lineJoin = 'round'; cx.lineWidth = 3;
        for (const [c, q] of byCol) { cx.strokeStyle = ink(c, 0.55); cx.stroke(q); }
        for (const [c, q] of byCol) { cx.fillStyle = c; cx.fill(q); }
        cx.fillStyle = 'rgba(255,255,255,.55)'; cx.fill(shine); cx.lineJoin = 'miter';
      }
    }
    for (const p of parts) {
      if (p.trail) continue;
      cx.fillStyle = p.c; cx.globalAlpha = p.puff ? Math.max(0, p.life / 0.12) * 0.6 : 1;
      cx.beginPath(); cx.arc(p.x, H - p.y, p.r, 0, Math.PI * 2); cx.fill();
    }
    cx.globalAlpha = 1;
    cx.font = '28px VT323, monospace'; cx.textAlign = 'center';
    for (const p of pops) { cx.globalAlpha = 1 - p.t; cx.fillStyle = ink(p.c); cx.fillText(p.text, p.x + 2, H - p.y - p.t * 40 + 2); cx.fillStyle = p.c; cx.fillText(p.text, p.x, H - p.y - p.t * 40); }
    cx.globalAlpha = 1;
    drawPowers();
    // the Call warps the air; the poison creeps in while something chews on you; getting hurt flashes red
    if (hats.some((o) => !o.dead && o.state === 'call')) { cx.fillStyle = `rgba(110,30,150,${0.1 + 0.06 * Math.sin(performance.now() / 120)})`; cx.fillRect(0, 0, W, H); }
    const chewing = hats.filter((o) => !o.dead && o.mode === 'latched');
    if (chewing.length) { cx.fillStyle = `rgba(80,180,40,${Math.min(0.32, 0.12 + Math.max(...chewing.map((o) => o.ct)) * 0.05)})`; cx.fillRect(0, 0, W, H); }
    if (S.hurtT > 0) {
      const g = cx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.9);
      g.addColorStop(0, 'rgba(200,0,0,0)'); g.addColorStop(1, `rgba(200,0,0,${S.hurtT * 1.6})`); cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    }
    if (S.mode === 'play' && S.hp <= 6) {   // low Health: the edges pulse
      const g = cx.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, H);
      g.addColorStop(0, 'rgba(120,0,0,0)'); g.addColorStop(1, `rgba(120,0,0,${0.25 + 0.15 * Math.sin(performance.now() / 200)})`); cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    }
    drawHud();
    if (S.fadeT > 0) { cx.fillStyle = `rgba(0,0,0,${Math.min(1, (0.9 - Math.abs(S.fadeT - 0.45)) / 0.45)})`; cx.fillRect(0, 0, W, H); }
    drawToasts();
    drawCross();
    if (flash > 0) { cx.fillStyle = `rgba(255,255,255,${flash * 3})`; cx.fillRect(0, 0, W, H); }
  }

  // ---------------------------------------------------------------- HUD and screens
  function hud() {}   // the HUD is drawn in the scene each frame (drawHud)
  function banner(big, small) {
    const b = $('banner');
    if (!big) { b.hidden = true; return; }
    b.hidden = false; b.innerHTML = `<b>${big}</b><span>${small || ''}</span>`;
  }
  function over() {
    banner();
    $('over').hidden = false;
    $('o-score').textContent = S.score.toLocaleString();
    $('o-why').textContent = S.why || '';
    $('o-round').textContent = S.round; $('o-roundl').textContent = S.endless ? 'Wave' : 'Round';
    $('o-extra').textContent = S.endless ? `Survived ${Math.floor(S.time / 60)}:${String(Math.floor(S.time % 60)).padStart(2, '0')} · ${S.hits} Hattians` : '';
    $('o-best').textContent = (S.endless ? S.bestE : S.best).toLocaleString();
    $('o-ach').textContent = S.newAch && S.newAch.length ? '🏆 ' + S.newAch.join(' · ') : '';
    claim();
  }
  // Polygons for a Hunt: a ticket from the bot when it starts (if you're logged in), the rounds cleared when it ends
  const loggedIn = () => !!(window.RV && RV.me && RV.me() && RV.token && RV.token());
  function withGuild() {
    if (RV.guild()) return Promise.resolve(RV.guild());
    return RV.servers().then((l) => { if (!l.length) throw new Error('play in a server with the bot first'); RV.setGuild(l[0].id); return l[0].id; });
  }
  function payStatus() {
    const el = $('t-pay'); if (!el) return;
    if (!loggedIn()) { el.innerHTML = 'Hunt pays Polygons for every round you clear: <a href="#" id="t-login">log in with Discord</a> first.'; const l = $('t-login'); if (l) l.onclick = (e) => { e.preventDefault(); RV.login(); }; return; }
    withGuild().then(() => RV.run('__hatty status')).then((r) => { const d = r && r.hatty; if (d) { el.textContent = `Hunt pays Polygons for every round you clear: ⬡${d.paid} of ⬡${d.cap} earned today.`; mergeAch(d.achievements); sendAch(); } }).catch(() => { el.textContent = ''; });
  }
  function getTicket() {
    S.ticket = null;
    if (!loggedIn()) return;
    withGuild().then(() => RV.run('__hatty start')).then((r) => { S.ticket = r && r.hatty && r.hatty.ticket || null; }).catch(() => {});
  }
  function claim() {
    const box = $('o-pay'); box.textContent = '';
    if (S.endless) return;
    const rounds = Math.max(0, S.round - 1);
    if (!loggedIn()) { box.textContent = 'Log in with Discord before you start to earn Polygons for the rounds you clear.'; return; }
    if (!S.ticket) { box.textContent = 'This hunt started without a ticket from RendConomy, so it can\'t be paid.'; return; }
    box.textContent = 'Sending your hunt to RendConomy…';
    const id = S.ticket; S.ticket = null;   // one claim per ticket
    withGuild().then(() => RV.run('__hatty finish ' + JSON.stringify({ id, r: rounds }))).then((r) => { box.textContent = String(r.content || 'Hunt recorded.'); })
      .catch((e) => { box.textContent = e.message === 'login' ? 'Your login ran out, so this hunt wasn\'t sent.' : 'Couldn\'t reach the bot: ' + e.message; });
  }
  function start(endless) { $('title').hidden = true; $('over').hidden = true; sfx.init(); music.init(); music.play('hellborn'); newGame(endless); if (!endless) getTicket(); }
  $('play').onclick = () => start(false); $('endless').onclick = () => start(true); $('again').onclick = () => start(S.endless);
  addEventListener('keydown', (e) => {
    if (!$('settings').hidden) return;
    if (e.key === 'r' || e.key === 'R') reload();
    const pw = POWERS.find((q) => q.key === e.key); if (pw) usePower(pw.id);
  });
  // back to the title: the chapel, a few Hattians wandering about, nothing counted
  $('menu').onclick = () => {
    $('over').hidden = true; $('title').hidden = false; banner();
    enterStage(0, false);   // (lets go of the deep stages' backgrounds too)
    S.mode = 'title'; S.round = 0; S.score = 0; S.hp = S.maxHp; S.time = 0; S.shells = 0; S.hits = 0; S.endless = false; S.reloadT = 0;
    hats = []; parts = []; pops = []; gibs = []; sx.clearRect(0, 0, W, H);
    for (let i = 0; i < 3; i++) spawn();
    S.spawned = 0; HUNTER.say = null; music.play('chapel'); hud(); payStatus();
  };
  achList();
  setTimeout(() => { payStatus(); achList(); }, 1200);   // once rv.js (the login) has loaded

  // ---------------------------------------------------------------- the settings panel
  function openSet(open) {
    $('settings').hidden = !open; S.paused = open; music.duck(open);
    if (!open) return;
    for (const b of document.querySelectorAll('[data-blood]')) b.classList.toggle('on', b.dataset.blood === SET.blood);
    for (const b of document.querySelectorAll('[data-cross]')) b.classList.toggle('on', b.dataset.cross === SET.cross);
    for (const b of document.querySelectorAll('[data-amount]')) b.classList.toggle('on', +b.dataset.amount === SET.amount);
    for (const k of ['skin', 'hair', 'coat', 'gun', 'stole']) { for (const b of document.querySelectorAll(`[data-${k}]`)) b.classList.toggle('on', b.dataset[k] === SET[k]); $('s-' + k).value = SET[k]; }
    $('s-vol').value = Math.round(SET.vol * 100); $('s-music').value = Math.round(SET.music * 100); $('s-shake').checked = SET.shake; $('s-flash').checked = SET.flash;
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
  $('ach-open').onclick = () => { achList(); $('achievements').hidden = false; };
  $('ach-close').onclick = () => { $('achievements').hidden = true; };
  $('s-close').onclick = () => openSet(false);
  $('s-reset').onclick = () => { Object.assign(SET, DEF); saveSet(); sfx.volume(SET.vol); music.volume(SET.music); hunterColours(); openSet(true); };
  document.addEventListener('click', (e) => {
    const hc = e.target.closest('[data-skin],[data-hair],[data-coat],[data-gun],[data-stole]');
    if (hc) { const k = ['skin', 'hair', 'coat', 'gun', 'stole'].find((q) => hc.dataset[q]); SET[k] = hc.dataset[k]; saveSet(); hunterColours(); openSet(true); return; }
    const t = e.target.closest('[data-blood],[data-cross],[data-amount]'); if (!t) return;
    if (t.dataset.blood) set('blood', t.dataset.blood); else if (t.dataset.cross) set('cross', t.dataset.cross); else set('amount', +t.dataset.amount);
  });
  $('s-blood').oninput = (e) => set('blood', e.target.value);
  $('s-cross').oninput = (e) => set('cross', e.target.value);
  for (const k of ['skin', 'hair', 'coat', 'gun', 'stole']) $('s-' + k).oninput = (e) => { SET[k] = e.target.value; saveSet(); hunterColours(); openSet(true); };
  $('s-vol').oninput = (e) => { SET.vol = e.target.value / 100; saveSet(); sfx.init(); sfx.volume(SET.vol); };
  $('s-vol').onchange = () => sfx.shot();
  $('s-music').oninput = (e) => { SET.music = e.target.value / 100; saveSet(); sfx.init(); music.init(); music.volume(SET.music); };
  $('s-shake').onchange = (e) => { SET.shake = e.target.checked; saveSet(); };
  $('s-flash').onchange = (e) => { SET.flash = e.target.checked; saveSet(); };
  addEventListener('keydown', (e) => { if (e.key === 'Escape') openSet($('settings').hidden); });

  // ---------------------------------------------------------------- input: mouse aims and shoots; a tap just shoots
  function toWorld(e) { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, H - ((e.clientY - r.top) / r.height) * H]; }
  cv.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; mouse.on = true; [mouse.x, mouse.y] = toWorld(e); });
  cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') mouse.on = false; });
  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (e.button === 2) { reload(); return; }   // right-click reloads (Endless)
    const [x, y] = toWorld(e);
    const chip = hudChips.find((c) => x >= c.x && x <= c.x + c.w && H - y >= c.y && H - y <= c.y + c.h);
    if (chip) { usePower(chip.id); return; }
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
    laugh(rate) { const c = this.ctx; if (!c || c.currentTime < this.laughUntil) return; this.laughUntil = c.currentTime + this.play('laugh', 0.7, rate || 0.92 + Math.random() * 0.2); },
    // Call of the Mind: a warbling low drone for its three seconds
    call() {
      const c = this.ctx; if (!c) return;
      const o = c.createOscillator(), l = c.createOscillator(), lg = c.createGain(), g = c.createGain(), t = c.currentTime;
      o.type = 'sawtooth'; o.frequency.value = 110; l.frequency.value = 7; lg.gain.value = 40; l.connect(lg).connect(o.frequency);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.3); g.gain.setValueAtTime(0.18, t + 2.7); g.gain.linearRampToValueAtTime(0, t + 3);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
      o.connect(f).connect(g).connect(this.out); o.start(t); l.start(t); o.stop(t + 3.05); l.stop(t + 3.05);
    },
    bell(v = 1) {   // a church bell: inharmonic partials, long tail
      const c = this.ctx; if (!c) return; const t = c.currentTime;
      for (const [k, a, d] of [[1, 0.5, 2.5], [2.76, 0.25, 1.4], [5.4, 0.15, 0.8], [0.5, 0.3, 3]]) {
        const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 330 * k; g.gain.setValueAtTime(a * v * 0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g).connect(this.out); o.start(t); o.stop(t + d);
      }
    },
    tick() {   // the clock, stopped and ticking backward
      const c = this.ctx; if (!c) return;
      for (let i = 0; i < 6; i++) { const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.25; o.type = 'square'; o.frequency.value = i % 2 ? 1800 : 2200; g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04); o.connect(g).connect(this.out); o.start(t); o.stop(t + 0.05); }
    },
    deny() { const c = this.ctx; if (!c) return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.type = 'triangle'; o.frequency.value = 140; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18); o.connect(g).connect(this.out); o.start(t); o.stop(t + 0.2); },
    reload() {   // two clicks: shells in, the action racks
      const c = this.ctx; if (!c) return;
      for (const [at, f] of [[0, 1800], [0.18, 1400], [1.05, 900], [1.15, 600]]) {
        const n = Math.floor(c.sampleRate * 0.04), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
        const s2 = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); fl.type = 'bandpass'; fl.frequency.value = f; g.gain.value = 0.8;
        s2.buffer = b; s2.connect(fl).connect(g).connect(this.out); s2.start(c.currentTime + at);
      }
    },
    chomp() {
      const c = this.ctx; if (!c) return;
      const n = Math.floor(c.sampleRate * 0.12), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = 0.9;
      s.buffer = b; s.connect(f).connect(g).connect(this.out); s.start();
    },
    shot() { this.play('gunshot', 0.6, 0.97 + Math.random() * 0.06); },
    volume(v) { if (this.out) this.out.gain.value = v; }
  };

  // ---------------------------------------------------------------- music: the Chapel, Hellborn, and the two jingles
  // Loops are cut to their exact musical length; an MP3 starts with a few silent samples of encoder padding,
  // so each loop starts after them, and ends exactly one loop later.
  const music = {
    out: null, buf: {}, cur: null, want: null, duckT: 0,
    LEN: { hellborn: 52 * 4 * 60 / 168, chapel: 60 },
    init() {
      const c = sfx.ctx; if (!c || this.out) return;
      this.out = c.createGain(); this.out.gain.value = SET.music; this.out.connect(c.destination);
      for (const n of ['chapel', 'hellborn', 'clear', 'over'])
        fetch('music/' + n + '.mp3').then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b)).then((b) => {
          const d = b.getChannelData(0); let k = 0; while (k < 4000 && Math.abs(d[k]) < 1e-4) k++;   // skip the padding
          this.buf[n] = { b, start: k / b.sampleRate };
          if (this.want === n && (!this.cur || this.cur.name !== n)) this.play(n);
        }).catch(() => {});
    },
    volume(v) { if (this.out) this.out.gain.setTargetAtTime(v, sfx.ctx.currentTime, 0.05); },
    stop(fade = 0.6) {
      const c = sfx.ctx, cur = this.cur; if (!c || !cur) return; this.cur = null;
      cur.g.gain.setTargetAtTime(0, c.currentTime, fade / 4); try { cur.src.stop(c.currentTime + fade); } catch (e) {}
    },
    play(name) {
      this.want = name;
      const c = sfx.ctx, B = this.buf[name]; if (!c || !this.out) return;
      if (this.cur && this.cur.name === name) return;
      this.stop();
      if (!B) return;                         // it starts as soon as it has loaded
      const src = c.createBufferSource(), g = c.createGain();
      src.buffer = B.b; src.loop = true; src.loopStart = B.start; src.loopEnd = B.start + this.LEN[name];
      g.gain.setValueAtTime(0, c.currentTime); g.gain.setTargetAtTime(1, c.currentTime, 0.15);
      src.connect(g).connect(this.out); src.start(c.currentTime, B.start);
      this.cur = { name, src, g };
    },
    // a jingle over the top: the loop dips while it plays (or stops, then `after` starts)
    jingle(name, after) {
      const c = sfx.ctx, B = this.buf[name]; if (!c || !this.out || !B) { if (after) this.play(after); return; }
      if (after) this.stop(0.3); else if (this.cur) { const g = this.cur.g.gain; g.setTargetAtTime(0.25, c.currentTime, 0.1); g.setTargetAtTime(1, c.currentTime + B.b.duration - 0.6, 0.3); }
      const src = c.createBufferSource(); src.buffer = B.b; src.connect(this.out); src.start(c.currentTime + 0.05, B.start);
      if (after) { this.want = after; src.onended = () => { if (this.want === after) this.play(after); }; }
    },
    rate(r) { if (this.cur && sfx.ctx) this.cur.src.playbackRate.setTargetAtTime(r, sfx.ctx.currentTime, 0.4); },
    duck(on) { if (this.cur && sfx.ctx) this.cur.g.gain.setTargetAtTime(on ? 0.35 : 1, sfx.ctx.currentTime, 0.1); }
  };
  // browsers only allow sound after a click or a key: the first one starts the Chapel on the title screen
  const wake = () => { sfx.init(); music.init(); if (S.mode === 'title' || S.mode === 'over') music.play('chapel'); removeEventListener('pointerdown', wake); removeEventListener('keydown', wake); };
  addEventListener('pointerdown', wake); addEventListener('keydown', wake);

  // ---------------------------------------------------------------- loop: fixed 30 ticks a second, drawn smoothly
  let acc = 0, last = performance.now();
  // for testing on your own machine: ?fps shows the frame rate, ?norosary leaves the rosary off
  const QS = new URLSearchParams(location.search), NOROSARY = QS.has('norosary'), FPS = QS.has('fps') ? { n: 0, t: 0, fps: 0, ms: 0, worst: 0, w: 0 } : null;
  function fpsMeter(now, ms) {
    FPS.n++; FPS.ms += ms; FPS.w = Math.max(FPS.w, now - (FPS.last || now)); FPS.last = now;
    if (now - FPS.t > 1000) { FPS.fps = FPS.n * 1000 / (now - FPS.t); FPS.avg = FPS.ms / FPS.n; FPS.worst = FPS.w; FPS.n = 0; FPS.ms = 0; FPS.w = 0; FPS.t = now; }
    cx.save(); cx.setTransform(scale, 0, 0, scale, 0, 0); cx.font = '24px VT323, monospace'; cx.textAlign = 'left'; cx.textBaseline = 'top';
    const t = `${FPS.fps.toFixed(0)} fps · draw ${(FPS.avg || 0).toFixed(1)} ms · worst ${FPS.worst.toFixed(0)} ms${NOROSARY ? ' · no rosary' : ''}`;
    cx.fillStyle = 'rgba(0,0,0,.7)'; cx.fillRect(8, H - 40, cx.measureText(t).width + 16, 32); cx.fillStyle = '#7dff4a'; cx.fillText(t, 16, H - 36); cx.restore();
  }
  function frame(now) {
    acc += Math.min(250, now - last); last = now;
    while (acc >= 1000 * DT) { tick(); acc -= 1000 * DT; }
    const t1 = performance.now(); draw(acc / (1000 * DT));
    if (FPS) fpsMeter(now, performance.now() - t1);
    requestAnimationFrame(frame);
  }
  resize(); hud();
  // a few Hattians wander the title screen
  for (let i = 0; i < 3; i++) spawn();
  S.spawned = 0;
  requestAnimationFrame(frame);
  window.HATTY = { spawn, enterStage, STAGES, costume, ai, physics, startCharge, setState, music, speak, HUNTER, S, get hats() { return hats; }, get parts() { return parts; }, get gibs() { return gibs; }, gibsAt, params };
})();
