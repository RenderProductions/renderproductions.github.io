// Cardboard Carl in 3D: his Blockbench model (carl.json: groups, cubes and their texture corners, made from the
// .bbmodel) built into three.js.
//   · Drag to turn him around. He looks about on his own (head, neck and pupils), and at your pointer when it's near.
//   · All of him idles: weight shifting from foot to foot, breathing, shoulders, elbows, wrists, every finger, a toe
//     tap now and then, and Tiny Carl hugging on and kicking his feet.
//   · His lid flaps swing on springs (they're physics bones on the avatar too).
//   · Click him and he's shoved over like a cardboard ragdoll (cannon-es, loaded on the first shove). His joints only
//     bend as far as a body should and his parts bump into each other, so he never folds through himself; Tiny
//     Carl hangs on. Once he stops, he gets himself up, still a ragdoll: muscles at every joint and a sense of
//     balance haul him up by whatever reaches the floor, right where he landed.
(function () {
  'use strict';
  const stage = document.getElementById('stage');
  if (!window.THREE || !stage) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const D = THREE.MathUtils.degToRad;
  const ease = (k) => k * k * (3 - 2 * k);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ── THE SCENE ── */
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  stage.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 2000);
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x2a2440, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 0.75); sun.position.set(40, 90, -70); scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc9d6ff, 0.3); fill.position.set(-60, 30, 60); scene.add(fill);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(16, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.05; scene.add(shadow);

  const loader = new THREE.TextureLoader();
  const tex = (src) => { const t = loader.load(src); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; return t; };
  const COATS = { brown: tex('coat-brown.png'), white: tex('coat-white.png') };
  const mats = [
    new THREE.MeshLambertMaterial({ map: COATS.brown, alphaTest: 0.5, side: THREE.DoubleSide }),
    new THREE.MeshLambertMaterial({ map: tex('decals.png'), alphaTest: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 })
  ];

  /* ── BUILDING HIM ── Blockbench's faces: the four corners of each, seen from outside, texture upright (TL, TR, BL, BR) */
  const CORNERS = {
    north: (a, b) => [[b[0], b[1], a[2]], [a[0], b[1], a[2]], [b[0], a[1], a[2]], [a[0], a[1], a[2]]],
    south: (a, b) => [[a[0], b[1], b[2]], [b[0], b[1], b[2]], [a[0], a[1], b[2]], [b[0], a[1], b[2]]],
    east: (a, b) => [[b[0], b[1], b[2]], [b[0], b[1], a[2]], [b[0], a[1], b[2]], [b[0], a[1], a[2]]],
    west: (a, b) => [[a[0], b[1], a[2]], [a[0], b[1], b[2]], [a[0], a[1], a[2]], [a[0], a[1], b[2]]],
    up: (a, b) => [[a[0], b[1], a[2]], [b[0], b[1], a[2]], [a[0], b[1], b[2]], [b[0], b[1], b[2]]],
    down: (a, b) => [[a[0], a[1], b[2]], [b[0], a[1], b[2]], [a[0], a[1], a[2]], [b[0], a[1], a[2]]]
  };
  const euler = (r) => new THREE.Euler(D(r[0]), D(r[1]), D(r[2]), 'ZYX');   // Blockbench's order
  const groups = {};
  function cubeMesh(c, pivot, res) {
    const pos = [[], []], uv = [[], []], idx = [[], []];
    const a = c.f.map((v, i) => Math.min(v, c.t[i]) - pivot[i]), b = c.f.map((v, i) => Math.max(v, c.t[i]) - pivot[i]);
    Object.keys(c.faces).forEach((k) => {
      const [q, m] = c.faces[k], P = CORNERS[k](a, b), n = pos[m].length / 3;
      const R = res[m], u1 = q[0] / R[0], v1 = 1 - q[1] / R[1], u2 = q[2] / R[0], v2 = 1 - q[3] / R[1];   // each texture has its own UV size
      P.forEach((p) => pos[m].push(p[0], p[1], p[2]));
      uv[m].push(u1, v1, u2, v1, u1, v2, u2, v2);
      idx[m].push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    });
    const out = new THREE.Group();
    [0, 1].forEach((m) => {
      if (!idx[m].length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos[m], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv[m], 2));
      g.setIndex(idx[m]); g.computeVertexNormals();
      out.add(new THREE.Mesh(g, mats[m]));
    });
    return out;
  }
  const keepHome = (g) => { g.userData.rest = g.rotation.clone(); g.userData.home = g.position.clone(); };
  // Tiny Carl is one group of cubes; his arms and legs get pivots of their own here, so they can move
  function tinyLimb(it, parentOrigin) {
    const lo = it.f.map((v, i) => Math.min(v, it.t[i])), hi = it.f.map((v, i) => Math.max(v, it.t[i])), size = hi.map((v, i) => v - lo[i]);
    if (size[0] > size[2] && size[0] >= 4 && size[1] < 4) {   // an arm, sticking out sideways: pivot at the end nearest his body
      const right = lo[0] + hi[0] > 0;
      return { name: 'tiny_arm.' + (right ? 'r' : 'l'), o: [right ? lo[0] : hi[0], (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] };
    }
    if (size[2] > size[0] && size[2] >= 4 && lo[1] < parentOrigin[1] - 4) {   // a leg, wrapped round Carl: pivot at the hip end
      return { name: 'tiny_leg.' + (lo[0] + hi[0] > 0 ? 'r' : 'l'), o: [(lo[0] + hi[0]) / 2, hi[1], lo[2]] };
    }
    return null;
  }
  function build(items, parentOrigin, res, parentName) {
    const holder = new THREE.Group();
    items.forEach((it) => {
      if (it.c) {   // a group: placed at its pivot, relative to its parent's
        const g = new THREE.Group();
        g.name = it.n;
        g.position.set(it.o[0] - parentOrigin[0], it.o[1] - parentOrigin[1], it.o[2] - parentOrigin[2]);
        if (it.r) g.rotation.copy(euler(it.r));
        keepHome(g);
        build(it.c, it.o, res, it.n).children.slice().forEach((ch) => g.add(ch));
        groups[it.n] = g; holder.add(g);
        return;
      }
      const limb = parentName === 'tiny_carl' && tinyLimb(it, parentOrigin);
      if (limb) {
        const g = new THREE.Group();
        g.name = limb.name;
        g.position.set(limb.o[0] - parentOrigin[0], limb.o[1] - parentOrigin[1], limb.o[2] - parentOrigin[2]);
        keepHome(g);
        g.add(cubeMesh(it, limb.o, res));
        groups[limb.name] = g; holder.add(g);
        return;
      }
      // a cube: turned about its own pivot if it has one
      const pivot = it.o || parentOrigin, mesh = cubeMesh(it, pivot, res);
      mesh.position.set(pivot[0] - parentOrigin[0], pivot[1] - parentOrigin[1], pivot[2] - parentOrigin[2]);
      if (it.r) mesh.rotation.copy(euler(it.r));
      holder.add(mesh);
    });
    return holder;
  }
  // the model rests in a T-pose (for VRChat); here his long arms hang down
  const HANG = { 'arm.r': [0, 0, 5], 'arm.l': [0, 0, -5] };
  function relax() { Object.keys(HANG).forEach((n) => { const g = groups[n]; if (g) { g.rotation.copy(euler(HANG[n])); keepHome(g); } }); }

  const carl = new THREE.Group();
  scene.add(carl);
  carl.rotation.y = Math.PI;   // Blockbench's front is −Z: turn him to face the camera

  /* ── POSING HELPERS ── every pose is an offset from where the part rests. While he idles, a pose is only a
     target: each joint follows its target on a spring (stepSprings), so his arms and hands trail a beat behind,
     overshoot a touch and settle, and every change eases in instead of snapping. */
  const turnRaw = (g, x, y, z) => { if (!g) return; const r = g.userData.rest; g.rotation.set(r.x + x, r.y + y, r.z + z, 'ZYX'); };
  const moveRaw = (g, x, y, z) => { if (!g) return; const h = g.userData.home; g.position.set(h.x + x, h.y + y, h.z + z); };
  let SMOOTH = false;
  const springs = new Map();
  // how quick each joint is (rad/s): pupils dart, fingers are nimble, the trunk is steady, arms and hands trail
  const quickness = (n) => /pupil/.test(n) ? 30 : /pointer|middle|pinky|thumb|tip|toe/.test(n) ? 12 : /head|neck/.test(n) ? 7 : /arm|hand|tiny/.test(n) ? 5.5 : 8;
  function spring(g) {
    let s = springs.get(g);
    if (!s) { s = { g, w: quickness(g.name || ''), r: [0, 0, 0], rv: [0, 0, 0], tr: null, p: [0, 0, 0], pv: [0, 0, 0], tp: null }; springs.set(g, s); }
    return s;
  }
  const turnTo = (g, x, y, z) => { if (!g) return; if (SMOOTH) spring(g).tr = [x, y, z]; else turnRaw(g, x, y, z); };
  const moveTo = (g, x, y, z) => { if (!g) return; if (SMOOTH) spring(g).tp = [x, y, z]; else moveRaw(g, x, y, z); };
  function stepSprings(dt) {
    springs.forEach((s) => {
      const w = s.w, h = Math.min(dt, 1.2 / w);   // critically damped, and never a step too big to be stable
      const run = (val, vel, tgt) => { for (let i = 0; i < 3; i++) { for (let t = 0; t < dt - 1e-9; t += h) { const st = Math.min(h, dt - t); vel[i] += (w * w * (tgt[i] - val[i]) - 2 * w * vel[i]) * st; val[i] += vel[i] * st; } } };
      if (s.tr) { run(s.r, s.rv, s.tr); turnRaw(s.g, s.r[0], s.r[1], s.r[2]); }
      if (s.tp) { run(s.p, s.pv, s.tp); moveRaw(s.g, s.p[0], s.p[1], s.p[2]); }
    });
  }
  // straight onto the targets (when he's just been put back together, there's nothing to ease from)
  function snapSprings() { springs.forEach((s) => { if (s.tr) { s.r = s.tr.slice(); s.rv = [0, 0, 0]; } if (s.tp) { s.p = s.tp.slice(); s.pv = [0, 0, 0]; } }); }
  const FINGERS = ['pointer', 'middle', 'pinky'];

  /* ── LOOKING ABOUT ── a gaze point (−1…1 across and up): your pointer when it's over him, otherwise wherever
     catches his eye, now and then. His pupils get there first and his head follows. */
  const pointer = { x: 0, y: 0, on: false };
  const gaze = { x: 0, y: 0, tx: 0, ty: 0, next: 0, eyeX: 0, eyeY: 0 };
  let dragging = null;
  function think(t, dt) {
    if (pointer.on && !dragging) { gaze.tx = pointer.x; gaze.ty = pointer.y; gaze.next = t + 1.5; }
    else if (t > gaze.next) {
      if (Math.random() < 0.35) { gaze.tx = 0; gaze.ty = 0; }                                        // back to you
      else { gaze.tx = (Math.random() * 2 - 1) * 0.9; gaze.ty = (Math.random() * 2 - 1) * 0.5; }    // something over there
      gaze.next = t + 1.2 + Math.random() * 3;
    }
    const eye = 1 - Math.exp(-dt * 22), head = 1 - Math.exp(-dt * 3.5);   // by time, not by frame
    gaze.eyeX += (gaze.tx - gaze.eyeX) * eye; gaze.eyeY += (gaze.ty - gaze.eyeY) * eye;
    gaze.x += (gaze.tx - gaze.x) * head; gaze.y += (gaze.ty - gaze.y) * head;
  }

  /* ── IDLING: all of him ── plus the odd fidget: a toe tap, a shrug, a stretch, a good look round */
  let fidget = null, nextFidget = 4;
  const FIDGETS = { tap: 1.6, shrug: 1.1, stretch: 2.2, look: 2.4, flex: 1.8 };
  function idle(t, faceYaw, k) {
    if (!fidget && t > nextFidget && !reduce) { const ks = Object.keys(FIDGETS); fidget = { kind: ks[Math.floor(Math.random() * ks.length)], at: t }; }
    let f = 0, kind = '', age = 0;
    if (fidget) {
      age = (t - fidget.at) / FIDGETS[fidget.kind];
      if (age >= 1) { fidget = null; nextFidget = t + 4 + Math.random() * 6; }
      else { f = Math.sin(age * Math.PI); kind = fidget.kind; }
    }
    const m = reduce ? 0.3 : 1;
    // head and neck: toward the gaze (and toward you when you're pointing at him), as far as a box's neck goes
    const lookX = kind === 'look' ? Math.sin(age * Math.PI * 2) * 0.9 : gaze.x;
    const yawW = clamp((pointer.on ? faceYaw * 0.5 * k : 0) + lookX * 0.65, -0.8, 0.8), pitchW = -gaze.y * 0.35;
    turnTo(groups.neck, pitchW * 0.3, yawW * 0.3, 0);
    turnTo(groups.head, pitchW * 0.7, yawW * 0.7, Math.sin(t * 0.37) * 0.04 * m);
    const eyeX = kind === 'look' ? lookX : gaze.eyeX;
    ['l', 'r'].forEach((s) => moveTo(groups['pupil.eye.' + s], clamp(-eyeX, -1, 1) * 0.8, clamp(-gaze.eyeY, -1, 1) * 0.2, 0));
    // weight shifting from one foot to the other; the free leg's knee softens
    const w = Math.sin(t * 0.6) * m, wl = Math.max(0, w), wr = Math.max(0, -w);
    moveTo(groups.hip, w * 0.7, -Math.abs(w) * 0.25, 0);
    turnTo(groups.hip, 0, Math.sin(t * 0.3) * 0.04 * m, w * 0.035);
    // a toe tap
    const tap = kind === 'tap' ? Math.max(0, Math.sin(age * 22)) * f : 0;
    // the free foot comes up onto its toes (heel lifted, toes staying flat on the floor), feet turned out a touch;
    // a toe tap lifts the front of the foot
    turnTo(groups['leg.l'], wr * 0.14, 0, -w * 0.035); turnTo(groups['lower.leg.l'], -wr * 0.3, 0, 0);
    turnTo(groups['foot.l'], -wr * 0.45, 0.12, 0); turnTo(groups['toe.foot.l'], wr * 0.5, 0, 0);
    turnTo(groups['leg.r'], wl * 0.14, 0, -w * 0.035); turnTo(groups['lower.leg.r'], -wl * 0.3, 0, 0);
    turnTo(groups['foot.r'], -wl * 0.45 + tap * 0.35, -0.12, 0); turnTo(groups['toe.foot.r'], wl * 0.5 - tap * 0.35, 0, 0);
    // breathing, a slow sway, shoulders that rise with it (and shrug)
    const breath = Math.sin(t * 1.8) * m;
    turnTo(groups.spine, 0, Math.sin(t * 0.35) * 0.03 * m, Math.sin(t * 0.9) * 0.025 * m);
    const st = kind === 'stretch' ? f : 0, shrug = kind === 'shrug' ? f : 0;
    turnTo(groups.chest, breath * 0.015 - st * 0.12, 0, -w * 0.02);
    moveTo(groups['shoulder.l'], 0, breath * 0.08 + shrug * 1.4, 0); moveTo(groups['shoulder.r'], 0, breath * 0.08 + shrug * 1.4, 0);
    // arms hang and swing a little, elbows soft; a stretch lifts them out wide
    ['l', 'r'].forEach((s, i) => {
      const side = s === 'r' ? 1 : -1, ph = i * 1.7;
      turnTo(groups['arm.' + s], Math.sin(t * 0.7 + ph) * 0.05 * m, 0, side * (Math.sin(t * 0.9 + 0.6) * 0.035 * m + st * 1.2 + shrug * 0.08));
      turnTo(groups['lower.arm.' + s], 0.1 + Math.sin(t * 0.9 + ph) * 0.05 * m - st * 0.1, 0, 0);
      // wrists turn and tip; a flex clenches both fists and shakes them out
      const flex = kind === 'flex' ? f : 0;
      turnTo(groups['hand.' + s], Math.sin(t * 1.1 + ph) * 0.22 * m - flex * 0.25, Math.sin(t * 0.6 + ph) * 0.35 * m, side * (Math.sin(t * 0.8 + ph) * 0.15 * m + flex * Math.sin(age * 40) * 0.25));
      // fingers clench and open, one after another; a stretch spreads them. His palms face back (thumbs toward
      // his body), so a finger curls toward −x
      FINGERS.forEach((fn, j) => {
        const curl = clamp(0.45 + Math.sin(t * 0.9 + ph - j * 0.6) * 0.45 * m + flex * 0.9, 0, 1.4) * (1 - st);
        turnTo(groups[fn + '.' + s], -curl, 0, 0);
        turnTo(groups['tip.' + fn + '.' + s], -curl * 1.2, 0, 0);
      });
      const thumb = (0.25 + Math.sin(t * 0.9 + ph + 1) * 0.25 * m + flex * 0.5) * (1 - st);
      turnTo(groups['thumb.' + s], 0, 0, side * thumb);
      turnTo(groups['tip.thumb.' + s], 0, 0, side * thumb * 1.2);
    });
    tinyIdle(t, m);
  }
  // Tiny Carl: bobbing along, hugging on, kicking his feet
  function tinyIdle(t, m) {
    turnTo(groups.tiny_carl, Math.sin(t * 2.4) * 0.06 * m, Math.sin(t * 0.6) * 0.05 * m, 0);
    const hug = (Math.sin(t * 1.3) * 0.5 + 0.5) * m;
    turnTo(groups['tiny_arm.r'], 0, -0.2 - hug * 0.25, 0); turnTo(groups['tiny_arm.l'], 0, 0.2 + hug * 0.25, 0);
    turnTo(groups['tiny_leg.r'], Math.sin(t * 3.1) * 0.35 * m, 0, 0); turnTo(groups['tiny_leg.l'], Math.sin(t * 3.1 + Math.PI) * 0.35 * m, 0, 0);
  }

  /* ── THE LID FLAPS ── each a damped spring about its hinge (angle a, speed v, away from rest; + = outward),
     shoved by how his head moves: nodding swings front and back, turning and swaying the sides, spinning flings all */
  const FLAPS = { lid_flap_front: { a: 0, v: 0 }, lid_flap_back: { a: 0, v: 0 }, lid_flap_left: { a: 0, v: 0 }, lid_flap_right: { a: 0, v: 0 } };
  let prevHeadQ = null, prevYaw = null;
  const qa = new THREE.Quaternion(), qd = new THREE.Quaternion();
  function stepFlaps(turn, dt) {
    const h = groups.head; if (!h || dt <= 0) return;
    // the head's spin since last frame, in its own frame (works standing, flying and getting up)
    h.getWorldQuaternion(qa);
    const vel = { x: 0, y: 0, z: 0 };
    if (prevHeadQ) {
      qd.copy(prevHeadQ).invert().multiply(qa);
      if (qd.w < 0) qd.set(-qd.x, -qd.y, -qd.z, -qd.w);
      const ang = 2 * Math.acos(clamp(qd.w, -1, 1)), s = Math.sqrt(Math.max(1e-9, 1 - qd.w * qd.w));
      if (ang > 1e-5) { vel.x = qd.x / s * ang / dt; vel.y = qd.y / s * ang / dt; vel.z = qd.z / s * ang / dt; }
    }
    prevHeadQ = (prevHeadQ || new THREE.Quaternion()).copy(qa);
    // spinning him around (the camera orbits, but to the eye it's Carl turning) counts as turning too
    const spinV = prevYaw == null ? 0 : (turn - prevYaw) / dt; prevYaw = turn;
    if (MODE !== 'fly') vel.y += spinV;
    const push = { lid_flap_front: -vel.x, lid_flap_back: vel.x, lid_flap_left: vel.z - vel.y * 0.3, lid_flap_right: -vel.z + vel.y * 0.3 };
    const fling = Math.min(3, Math.abs(vel.y) * 0.2);
    Object.keys(FLAPS).forEach((n) => {
      const f = FLAPS[n];
      f.v += (-90 * f.a - 7 * f.v + clamp(push[n] + fling, -12, 12) * 90) * dt; f.a += f.v * dt;
      if (f.a < -0.3 || f.a > 1.6) { f.a = clamp(f.a, -0.3, 1.6); f.v *= -0.3; }   // can't fold into the box, or past flat open
      if (n === 'lid_flap_front') turnRaw(groups[n], -f.a, 0, 0);
      else if (n === 'lid_flap_back') turnRaw(groups[n], f.a, 0, 0);
      else if (n === 'lid_flap_left') turnRaw(groups[n], 0, 0, f.a);
      else turnRaw(groups[n], 0, 0, -f.a);
    });
  }

  /* ── INPUT: drag to turn him (mouse, pen or finger); a click on him is a shove ── */
  let yaw = 0.45, pitch = 0.08, spin = 0, lastMove = -1e9;
  const hitCarl = (e) => {
    const r = stage.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    return ray.intersectObjects(RAG ? RAG.parts.map((p) => p.g) : [carl], true)[0] || null;
  };
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const hit = MODE === 'settle' ? null : hitCarl(e);
    dragging = { x: e.clientX, y: e.clientY, yaw, pitch, moved: false, hit, dir: hit && ray.ray.direction.clone() };
    stage.setPointerCapture(e.pointerId); stage.classList.add('drag');
  });
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1; pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1; pointer.on = true;
    pointer.cx = e.clientX; pointer.cy = e.clientY;
    if (!dragging) { stage.classList.toggle('over', !!hitCarl(e)); return; }
    const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
    if (Math.hypot(dx, dy) > 4) dragging.moved = true;
    if (dragging.hit) { if (dragging.moved && !GRAB && !dragging.grabbing) { dragging.grabbing = true; grab(dragging.hit); } return; }   // the physics gun
    yaw = dragging.yaw + dx * 0.01;
    pitch = clamp(dragging.pitch + dy * 0.004, -0.35, 0.6);
    lastMove = performance.now();
  });
  stage.addEventListener('pointerup', () => {
    if (!dragging) return;
    if (dragging.hit && !dragging.moved) shove(dragging.hit.point, dragging.dir, dragging.hit.object);
    if (GRAB) release();
    dragging = null; stage.classList.remove('drag');
  });
  stage.addEventListener('pointercancel', () => { if (GRAB) release(); dragging = null; stage.classList.remove('drag'); });
  stage.addEventListener('pointerleave', () => { pointer.on = false; });
  document.querySelectorAll('.coats button').forEach((b) => b.addEventListener('click', () => {
    mats[0].map = COATS[b.dataset.coat]; mats[0].needsUpdate = true;
    document.querySelectorAll('.coats button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));


  /* ── THE PHYSICS GUN ── grab him anywhere and he hangs from that very spot: an invisible handle follows your
     pointer (across the plane facing you, at the depth you grabbed him) on a strong spring-like joint. Let go and he
     keeps whatever speed you gave him. A glowing beam shows the hold. */
  let GRAB = null;
  const beam = new THREE.Group();
  const beamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1, 6, 1, true), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
  const beamGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0x4fb8ff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  const beamTip = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8), new THREE.MeshBasicMaterial({ color: 0x8fd6ff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  beam.add(beamCore, beamGlow); scene.add(beam, beamTip); beam.visible = beamTip.visible = false;
  async function grab(hit) {
    if (!CANNON) { try { CANNON = await (loading = loading || import('/games/vendor/cannon-es.min.js')); } catch (e) { return; } }
    if (!dragging || MODE === 'settle') return;
    const C = CANNON;
    if (!RAG) startRag(C);
    const R = RAG;
    const part = R.parts.find((x) => x.g === partOf(hit.object)) || R.byName.chest;
    const at = new C.Vec3(hit.point.x, hit.point.y, hit.point.z);
    const local = part.body.pointToLocalFrame(at);
    const handle = new C.Body({ mass: 0, type: C.Body.KINEMATIC, position: at.clone(), collisionFilterGroup: 0, collisionFilterMask: 0 });
    R.world.addBody(handle);
    const joint = new C.PointToPointConstraint(part.body, local, handle, new C.Vec3(0, 0, 0), R.mass * G_SCALE * 10);
    R.world.addConstraint(joint);
    const facing = new THREE.Vector3(); camera.getWorldDirection(facing);
    GRAB = { part, local, handle, joint, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(facing, hit.point.clone()) };
    R.phase = 'down'; R.t = 0; R.still = 0; R_MAT.contact.friction = 0.65;
    beam.visible = beamTip.visible = true;
  }
  function release() {
    const R = RAG;
    if (R && GRAB) { R.world.removeConstraint(GRAB.joint); R.world.removeBody(GRAB.handle); R.t = 0; R.still = 0; }
    GRAB = null; beam.visible = beamTip.visible = false;
  }
  const gTarget = new THREE.Vector3(), gNdc = new THREE.Vector2(), gA = new THREE.Vector3(), gB = new THREE.Vector3(), gUp = new THREE.Vector3(0, 1, 0);
  function stepGrab(dt) {
    if (!GRAB || !RAG) return;
    const r = stage.getBoundingClientRect();
    gNdc.set(((pointer.cx - r.left) / r.width) * 2 - 1, -((pointer.cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(gNdc, camera);
    if (!ray.ray.intersectPlane(GRAB.plane, gTarget)) return;
    gTarget.y = Math.max(1, gTarget.y);
    const h = GRAB.handle, inv = 1 / Math.max(dt, 1 / 120);
    // the handle chases the pointer with a speed (so a fling carries through), never a teleport
    h.velocity.set(clamp((gTarget.x - h.position.x) * inv * 0.6, -900, 900), clamp((gTarget.y - h.position.y) * inv * 0.6, -900, 900), clamp((gTarget.z - h.position.z) * inv * 0.6, -900, 900));
    RAG.t = 0; RAG.still = 0; RAG.phase = 'down';
  }
  function drawBeam() {
    if (!GRAB || !RAG) return;
    const w = GRAB.part.body.pointToWorldFrame(GRAB.local);
    gB.set(w.x, w.y, w.z);
    gA.set(9, -20, -45).applyMatrix4(camera.matrixWorld);   // from low in the view, as if held (far enough out to stay a beam)
    const len = gA.distanceTo(gB);
    beam.position.copy(gA).add(gB).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(gUp, gB.clone().sub(gA).normalize());
    beam.scale.set(1, len, 1);
    beamTip.position.copy(gB);
    beamTip.scale.setScalar(1 + Math.sin(performance.now() / 70) * 0.12);
  }
  const ray = new THREE.Raycaster();

  /* ── THE RAGDOLL ── each body part is a box (its own cubes' bounds), joined to the part it hangs from */
  const PARTS = ['hip', 'spine', 'chest', 'head', 'arm.r', 'lower.arm.r', 'hand.r', 'arm.l', 'lower.arm.l', 'hand.l', 'leg.l', 'lower.leg.l', 'foot.l', 'leg.r', 'lower.leg.r', 'foot.r', 'tiny_carl'];
  // how far each joint swings and twists (radians); knees bend back only, elbows forward only
  const JOINT = { spine: [0.35, 0.12], chest: [0.35, 0.12], head: [0.55, 0.35], 'arm.r': [1.5, 0.4], 'arm.l': [1.5, 0.4], 'leg.l': [0.9, 0.15], 'leg.r': [0.9, 0.15],
    'lower.arm.r': [0.75, 0.12, -1], 'lower.arm.l': [0.75, 0.12, -1], 'lower.leg.l': [0.72, 0.1, 1], 'lower.leg.r': [0.72, 0.1, 1], tiny_carl: [0.45, 0.2],
    'hand.r': [0.75, 0.35], 'hand.l': [0.75, 0.35], 'foot.l': [0.5, 0.12], 'foot.r': [0.5, 0.12] };
  // every part collides with every other part (each has its own bit); the two parts a joint connects skip each other
  const BIT = {}; PARTS.forEach((n, i) => { BIT[n] = 2 << i; });
  const G_SCALE = 520;   // gravity in model units: heavy, like a Source ragdoll (GMod's 600 for a 72-unit player, scaled to Carl)
  let RAG = null, CANNON = null, loading = null, MODE = 'idle', GET = null;
  const R_MAT = {};
  const partOf = (o) => { for (let x = o; x; x = x.parent) if (x.userData.part) return x; return null; };
  function ownMeshes(g) { const out = []; g.traverse((m) => { if (m.isMesh && partOf(m) === g) out.push(m); }); return out; }
  function startRag(C) {
    scene.updateMatrixWorld(true);
    PARTS.forEach((n) => { if (groups[n]) groups[n].userData.part = n; });
    const world = new C.World({ gravity: new C.Vec3(0, -G_SCALE, 0) });
    world.solver.iterations = 30;
    R_MAT.body = new C.Material('carl'); R_MAT.floor = new C.Material('floor');
    R_MAT.contact = new C.ContactMaterial(R_MAT.body, R_MAT.floor, { friction: 0.65, restitution: 0.04 });   // drops like a dead weight: barely a bounce, no skating
    world.addContactMaterial(R_MAT.contact);
    world.addContactMaterial(new C.ContactMaterial(R_MAT.body, R_MAT.body, { friction: 0.3, restitution: 0.05 }));
    const floor = new C.Body({ mass: 0, shape: new C.Plane(), collisionFilterGroup: 1, collisionFilterMask: 0x7fffffff, material: R_MAT.floor });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(floor);
    const parts = [], byName = {}, worldBoxes = {};
    PARTS.forEach((n) => {
      const g = groups[n]; if (!g) return;
      const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), box = new THREE.Box3(), tmp = new THREE.Box3(), wbox = new THREE.Box3();
      ownMeshes(g).forEach((m) => {
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        box.union(tmp.copy(m.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
        wbox.union(tmp.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld));
      });
      if (box.isEmpty()) return;
      const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
      const wp = g.getWorldPosition(new THREE.Vector3()), wq = g.getWorldQuaternion(new THREE.Quaternion());
      // weights kept close to each other (a feather-light hand on a heavy arm makes joints stretch and jitter)
      const body = new C.Body({ mass: clamp(size.x * size.y * size.z / 400, 0.35, 1.6), position: new C.Vec3(wp.x, wp.y, wp.z), quaternion: new C.Quaternion(wq.x, wq.y, wq.z, wq.w),
        collisionFilterGroup: BIT[n], collisionFilterMask: 0x7fffffff & ~BIT[n], linearDamping: 0.01, angularDamping: 0.04, material: R_MAT.body });
      body.addShape(new C.Box(new C.Vec3(Math.max(0.5, size.x * 0.42), Math.max(0.5, size.y * 0.42), Math.max(0.5, size.z * 0.42))), new C.Vec3(mid.x, mid.y, mid.z));
      world.addBody(body);
      worldBoxes[n] = wbox.expandByScalar(-1.2);
      const big = Math.max(size.x, size.y, size.z);
      const p = { name: n, g, body, mid, I: Math.max(body.inertia.x, body.inertia.y, body.inertia.z), home: { parent: g.parent, pos: g.position.clone(), quat: g.quaternion.clone() } };
      parts.push(p); byName[n] = p;
    });
    // parts that already touch where he stands (an arm by his side) don't push each other apart
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i], b = parts[j];
      if (!worldBoxes[a.name].intersectsBox(worldBoxes[b.name])) continue;
      const c = new C.PointToPointConstraint(a.body, new C.Vec3(), b.body, new C.Vec3());
      c.collideConnected = false; c.disable(); world.addConstraint(c);
    }
    // joints: at each part's pivot, a cone it can swing in (a knee's tipped toward his back, an elbow's toward his
    // front, so the straight limb sits at the cone's edge) and a little twist
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(carl.quaternion);
    parts.forEach((p) => {
      let up = p.home.parent; while (up && !up.userData.part) up = up.parent;
      const parent = up && byName[up.userData.part]; if (!parent) return;
      const [angle, twist, bend] = JOINT[p.name] || [0.5, 0.2];
      const pivot = p.body.position.clone();
      const bone = new THREE.Vector3(p.mid.x, p.mid.y, p.mid.z).applyQuaternion(p.g.getWorldQuaternion(new THREE.Quaternion())).normalize();
      const cone = bend ? bone.clone().multiplyScalar(Math.cos(angle)).addScaledVector(back, bend * Math.sin(angle)).normalize() : bone;
      p.parentPart = parent;
      p.restRel = parent.body.quaternion.conjugate().mult(p.body.quaternion);   // the joint's turn when he stands
      world.addConstraint(new C.ConeTwistConstraint(parent.body, p.body, {
        pivotA: parent.body.pointToLocalFrame(pivot), pivotB: new C.Vec3(0, 0, 0),
        axisA: parent.body.vectorToLocalFrame(new C.Vec3(cone.x, cone.y, cone.z)), axisB: p.body.vectorToLocalFrame(new C.Vec3(bone.x, bone.y, bone.z)),
        angle, twistAngle: twist, collideConnected: false }));
    });
    parts.forEach((p) => scene.attach(p.g));   // every part on its own now (the world transform is kept)

    world.addEventListener('preStep', capSpeeds);
    world.addEventListener('preStep', muscles);
    RAG = { C, world, parts, byName, t: 0, still: 0, phase: 'down', rt: 0, up: 0, mass: parts.reduce((a, p) => a + p.body.mass, 0),
      crouch: 1, tmp: { qe: new C.Quaternion(), qt: new C.Quaternion(), inv: new C.Quaternion(), off: new C.Quaternion(), X: new C.Vec3(1, 0, 0), Y: new C.Vec3(0, 1, 0) } };
    MODE = 'fly';
  }
  async function shove(point, dir, obj) {
    if (MODE === 'settle') return;
    if (!CANNON) { try { CANNON = await (loading = loading || import('/games/vendor/cannon-es.min.js')); } catch (e) { return; } }
    if (MODE === 'settle') return;
    const C = CANNON, fresh = !RAG;
    if (fresh) startRag(C);
    const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
    const push = new C.Vec3(flat.x * 420, 200 + Math.random() * 80, flat.z * 420);
    // he's shoved as a whole, the part you hit most of all, and he tumbles
    if (fresh) RAG.parts.forEach((p) => { p.body.velocity.set(push.x * 0.55, push.y * 0.55, push.z * 0.55); });
    const p = RAG.parts.find((x) => x.g === partOf(obj)) || RAG.byName.chest;
    p.body.applyImpulse(push.scale(p.body.mass * 1.2), new C.Vec3(point.x, point.y, point.z));
    RAG.byName.chest.body.angularVelocity.vadd(new C.Vec3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8), RAG.byName.chest.body.angularVelocity);
    RAG.t = 0; RAG.still = 0; RAG.phase = 'down'; R_MAT.contact.friction = 0.65;   // a shove while he's getting up: limp again
  }
  function stepRag(dt, t) {
    const R = RAG;
    R.t += dt;
    if (R.phase === 'recover') R.rt += dt;
    R.world.step(1 / 120, dt, 8);
    // a safety net, only for physics that has truly broken (not a quick part moving fast): he's back on his feet
    if (R.parts.some((p) => !isFinite(p.body.position.x + p.body.position.y + p.body.position.z) || Math.abs(p.body.position.y) > 20000)) { console.warn('[carl] physics broke; standing him back up'); abandon(); return; }
    R.parts.forEach((p) => { p.g.position.copy(p.body.interpolatedPosition); p.g.quaternion.copy(p.body.interpolatedQuaternion); });
    const fastest = Math.max(...R.parts.map((p) => p.body.velocity.length()));
    R.lastX = R.byName.hip.body.position.x; R.lastZ = R.byName.hip.body.position.z;
    if (R.phase === 'down') {
      // the little things keep going as he flies: pupils dazed, fingers splayed, Tiny Carl flailing
      ['l', 'r'].forEach((s, i) => {
        moveTo(groups['pupil.eye.' + s], Math.sin(t * 9 + i) * 0.8, Math.cos(t * 9 + i) * 0.2, 0);
        FINGERS.forEach((fn, j) => { turnTo(groups[fn + '.' + s], 0.15 + Math.sin(t * 17 + j + i) * 0.25, 0, 0); turnTo(groups['tip.' + fn + '.' + s], -Math.max(0, Math.sin(t * 17 + j + i)) * 0.3, 0, 0); });
        turnTo(groups['thumb.' + s], 0, 0, (s === 'r' ? 1 : -1) * -0.3); turnTo(groups['toe.foot.' + s], -0.4, 0, 0);
        turnTo(groups['tiny_arm.' + s], Math.sin(t * 11 + i * 2) * 0.6, 0, 0);
        turnTo(groups['tiny_leg.' + s], Math.sin(t * 13 + i * 3) * 0.6, 0, 0);
      });
      R.still = fastest < 16 ? R.still + dt : 0;
      if ((R.still > 1.4 && R.t > 2) || R.t > 7) { R.phase = 'recover'; R.rt = 0; R.up = 0; R_MAT.contact.friction = 0.9; }   // always a moment on the floor first
    } else {
      // getting up: he looks about, his hands brace (fingers flat), Tiny Carl hangs on
      ['l', 'r'].forEach((s) => {
        moveTo(groups['pupil.eye.' + s], clamp(-gaze.eyeX, -1, 1) * 0.8, 0.15, 0);
        FINGERS.forEach((fn) => { turnTo(groups[fn + '.' + s], -0.1, 0, 0); turnTo(groups['tip.' + fn + '.' + s], -0.1, 0, 0); });
        turnTo(groups['toe.foot.' + s], 0, 0, 0);
      });
      tinyIdle(t, 1);
      // up: chest upright, hips high, nearly still, for a moment (or he's been at it a while) → back to idling
      const chest = R.byName.chest.body, hip = R.byName.hip.body;
      const upright = chest.quaternion.vmult(new R.C.Vec3(0, 1, 0)).y;
      R.up = upright > 0.94 && hip.position.y > 29 && fastest < 30 ? R.up + dt : 0;
      if (R.up > 0.35 || R.rt > 8) settle();
    }
  }

  /* ── GETTING UP (an active ragdoll) ── he stays a physics body the whole way up. Every joint gets a muscle: a
     spring pulling it toward his standing pose, bent into a crouch while his hips are low and straightening as
     they rise. A balancing force (it grows over a second) lifts his chest and hips over his feet and turns him
     upright, so he hauls himself up by whatever reaches the floor. A shove while he's at it and he goes limp again. */
  const CROUCH = { 'leg.l': 1.3, 'leg.r': 1.3, 'lower.leg.l': -1.9, 'lower.leg.r': -1.9, 'foot.l': 0.55, 'foot.r': 0.55, spine: -0.35, chest: -0.3,
    'arm.l': 1.0, 'arm.r': 1.0, 'lower.arm.l': 0.4, 'lower.arm.r': 0.4, 'hand.l': 0.3, 'hand.r': 0.3, head: 0.45 };
  function capSpeeds() {
    const R = RAG; if (!R) return;
    R.parts.forEach((p) => {
      const v = p.body.velocity, w = p.body.angularVelocity, sv = v.length(), sw = w.length();
      if (sv > 900) v.scale(900 / sv, v);
      if (sw > 60) w.scale(60 / sw, w);
    });
  }
  function muscles() {
    const R = RAG; if (!R || R.phase !== 'recover') return;
    const C = R.C, k = ease(clamp(R.rt / 1.1, 0, 1)), hip = R.byName.hip.body, chest = R.byName.chest.body;
    // how crouched to be follows his hip height smoothly (not every wobble of it)
    R.crouch += (clamp((27 - hip.position.y) / 15, 0, 1) - R.crouch) * 0.04;
    const crouch = R.crouch;
    const qe = R.tmp.qe, qt = R.tmp.qt, inv = R.tmp.inv, off = R.tmp.off, X = R.tmp.X;
    // muscles drive spin, not force: each step, every joint's spin moves part of the way toward "turn back to the
    // pose", shared between the two parts by how heavy they are (stable however stiff it gets)
    R.parts.forEach((p) => {
      if (!p.parentPart) return;
      const A = p.parentPart.body, B = p.body;
      off.setFromAxisAngle(X, (CROUCH[p.name] || 0) * crouch);
      A.quaternion.mult(p.restRel, qt); qt.mult(off, qt);
      B.quaternion.conjugate(inv); qt.mult(inv, qe);
      if (qe.w < 0) { qe.x = -qe.x; qe.y = -qe.y; qe.z = -qe.z; qe.w = -qe.w; }
      const sn = Math.sqrt(Math.max(1e-9, 1 - qe.w * qe.w)), ang = 2 * Math.acos(clamp(qe.w, -1, 1)), g = Math.min(ang, 1.2) * 9 / sn;
      const ex = qe.x * g - (B.angularVelocity.x - A.angularVelocity.x);
      const ey = qe.y * g - (B.angularVelocity.y - A.angularVelocity.y);
      const ez = qe.z * g - (B.angularVelocity.z - A.angularVelocity.z);
      const beta = 0.3 * k, wa = p.parentPart.I / (p.parentPart.I + p.I), wb = 1 - wa;
      B.angularVelocity.x += ex * beta * wa; B.angularVelocity.y += ey * beta * wa; B.angularVelocity.z += ez * beta * wa;
      A.angularVelocity.x -= ex * beta * wb; A.angularVelocity.y -= ey * beta * wb; A.angularVelocity.z -= ez * beta * wb;
    });
    // effort: his weight is partly carried while he gets up (not his feet: they need to press on the floor), so
    // his muscles can move his limbs
    R.parts.forEach((p) => { if (!p.name.startsWith('foot')) p.body.velocity.y += G_SCALE * 0.55 * k / 120; });
    // balance: his trunk turns upright and rises to standing height over his feet (again by nudging speed)
    const fl = R.byName['foot.l'].body.position, fr = R.byName['foot.r'].body.position;
    const fx = (fl.x + fr.x) / 2, fz = (fl.z + fr.z) / 2;
    [['hip', 32 - crouch * 12], ['spine', 38.5 - crouch * 13], ['chest', 41.5 - crouch * 14], ['head', 50 - crouch * 16]].forEach(([n, yT]) => {
      const b = R.byName[n].body, up = b.quaternion.vmult(R.tmp.Y), ax = up.cross(R.tmp.Y);
      const lean = n === 'hip' ? 1 : 1 - crouch * 0.5;   // crouched, his top half can lean forward
      b.angularVelocity.x += (ax.x * 6 * lean - b.angularVelocity.x) * 0.2 * k;
      b.angularVelocity.z += (ax.z * 6 * lean - b.angularVelocity.z) * 0.2 * k;
      b.angularVelocity.y *= 1 - 0.1 * k;
      b.velocity.y += (clamp((yT - b.position.y) * 5, -40, 70) - b.velocity.y) * 0.2 * k;
      b.velocity.x += (clamp((fx - b.position.x) * 3, -35, 35) - b.velocity.x) * 0.1 * k;
      b.velocity.z += (clamp((fz - b.position.z) * 3, -35, 35) - b.velocity.z) * 0.1 * k;
    });
  }
  // every part exactly back in its place in the skeleton (physics joints stretch a little, and nothing else would
  // ever put a part's position back); his idle poses him from here
  function resetPose() { Object.keys(groups).forEach((n) => { const g = groups[n]; g.position.copy(g.userData.home); g.rotation.copy(g.userData.rest); }); }
  function abandon() {
    release();
    const R = RAG;
    R.parts.slice().reverse().forEach((p) => { p.home.parent.add(p.g); p.g.position.copy(p.home.pos); p.g.quaternion.copy(p.home.quat); });
    if (isFinite(R.lastX)) carl.position.set(R.lastX, 0, R.lastZ);
    resetPose();
    RAG = null; MODE = 'idle';
  }
  // standing: back into one body where he stands, facing where he faces, and blend into idling
  function settle() {
    const R = RAG, hip = R.byName.hip.g;
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(hip.quaternion); d.y = 0;
    if (d.lengthSq() < 1e-4) d.set(0, 0, 1);
    d.normalize();
    const at = hip.position.clone();
    R.parts.forEach((p) => { p.from = { p: p.g.position.clone(), q: p.g.quaternion.clone() }; });
    R.parts.slice().reverse().forEach((p) => { p.home.parent.add(p.g); p.g.position.copy(p.home.pos); p.g.quaternion.copy(p.home.quat); });
    carl.position.set(at.x, 0, at.z);
    carl.rotation.y = Math.atan2(-d.x, -d.z);   // his front (model −Z) the way he's facing
    GET = { t: 0, parts: R.parts };
    RAG = null; MODE = 'settle';
    stepSettle(0, performance.now() / 1000);   // this frame already shows him as he stood
  }
  const tmpM = new THREE.Matrix4(), tmpI = new THREE.Matrix4(), tmpP = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), tmpS = new THREE.Vector3();
  function stepSettle(dt, now) {
    GET.t += dt;
    resetPose();     // pose him cleanly from his skeleton every frame of the blend, never from last frame's blend
    SMOOTH = true; idle(now, 0, 0); SMOOTH = false;
    snapSprings(); stepSprings(0);   // the idle pose exactly (the springs pick up from here)
    springs.forEach((sp) => { if (sp.tr) turnRaw(sp.g, sp.tr[0], sp.tr[1], sp.tr[2]); if (sp.tp) moveRaw(sp.g, sp.tp[0], sp.tp[1], sp.tp[2]); });
    // blend from how the physics left him into his idle pose (parents first, so children follow)
    const k = clamp(GET.t / 0.9, 0, 1), b = k * k * k * (k * (k * 6 - 15) + 10);   // a long, gentle blend
    if (b < 1) {
      carl.updateMatrixWorld(true);
      const want = GET.parts.map((p) => { p.g.getWorldPosition(tmpP); p.g.getWorldQuaternion(tmpQ); return { p: p.from.p.clone().lerp(tmpP, b), q: p.from.q.clone().slerp(tmpQ, b) }; });
      GET.parts.forEach((p, i) => {
        p.g.parent.updateMatrixWorld(true);
        tmpM.compose(want[i].p, want[i].q, ONE).premultiply(tmpI.copy(p.g.parent.matrixWorld).invert());
        tmpM.decompose(p.g.position, p.g.quaternion, tmpS);
        p.g.updateMatrixWorld(true);
      });
    } else { snapSprings(); MODE = 'idle'; GET = null; nextFidget = now + 3; }
  }

  /* ── EVERY FRAME ── */
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  const aim = new THREE.Vector3(0, 33, 0), hipW = new THREE.Vector3(), aimTo = new THREE.Vector3();
  let prevFrame = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const t = now / 1000, dt = Math.min(0.05, prevFrame ? (now - prevFrame) / 1000 : 0.016); prevFrame = now;
    if (!dragging && now - lastMove > 2500 && !reduce && MODE === 'idle') spin += 0.0025;
    const y = yaw + spin;
    think(t, dt);
    if (MODE === 'fly') { stepGrab(dt); stepRag(dt, t); }
    else if (MODE === 'settle') stepSettle(dt, t);
    else {
      const toCam = Math.atan2(camera.position.x - carl.position.x, camera.position.z - carl.position.z) - carl.rotation.y;
      const faceYaw = Math.atan2(Math.sin(toCam), Math.cos(toCam));
      SMOOTH = true; idle(t, faceYaw, Math.max(0, Math.cos(faceYaw))); SMOOTH = false;
      stepSprings(dt);
    }
    stepFlaps(y, dt);
    // the camera keeps him in view wherever he ends up
    (groups.hip || carl).getWorldPosition(hipW);
    aim.lerp(aimTo.set(hipW.x, clamp(hipW.y + 1, 18, GRAB ? 90 : 33), hipW.z), 1 - Math.exp(-dt * (MODE === 'fly' ? 7 : 3.5)));   // lifted up, the camera follows
    shadow.position.set(hipW.x, 0.05, hipW.z);
    camera.position.set(aim.x + Math.sin(y) * 150 * Math.cos(pitch), aim.y + 1 + Math.sin(pitch) * 150, aim.z + Math.cos(y) * 150 * Math.cos(pitch));
    camera.lookAt(aim);
    camera.updateMatrixWorld();
    drawBeam();
    renderer.render(scene, camera);
  }
  window.CARL = { flaps: FLAPS, get mode() { return MODE + (RAG ? ':' + RAG.phase : ''); }, get fastest() { return RAG ? Math.max(...RAG.parts.map((p) => p.body.velocity.length())) : 0; }, groups, camera, carl, stage };   // for poking at from the console

  fetch('carl.json').then((r) => r.json()).then((m) => {
    carl.add(build(m.tree, [0, 0, 0], m.res));
    relax();
    document.getElementById('load').remove();
    resize(); requestAnimationFrame(frame);
    setTimeout(() => { loading = loading || import('/games/vendor/cannon-es.min.js'); loading.then((m) => { CANNON = m; }, () => {}); }, 1500);
  }).catch(() => { document.getElementById('load').textContent = 'Carl is still in the box. Try reloading.'; });
})();
