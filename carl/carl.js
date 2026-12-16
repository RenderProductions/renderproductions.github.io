// Cardboard Carl in 3D: his Blockbench model (carl.json: groups, cubes and their texture corners, made from the
// .bbmodel) built into three.js.
//   · Drag to turn him around. He looks about on his own (head, neck and pupils), and at your pointer when it's near.
//   · All of him idles: weight shifting from foot to foot, breathing, shoulders, elbows, wrists, every finger, a toe
//     tap now and then, and Tiny Carl hugging on and kicking his feet.
//   · His lid flaps swing on springs (they're physics bones on the avatar too).
//   · Click him and he's shoved over like a cardboard ragdoll (cannon-es, loaded on the first shove). His joints only
//     bend as far as a body should and his parts bump into each other, so he never folds through himself; Tiny
//     Carl hangs on. Once he stops, he gets himself up: rolls onto his front if he landed on his back, pushes up on
//     those long arms, gets his knees under him and stands, right where he landed.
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

  /* ── POSING HELPERS ── every pose is an offset from where the part rests */
  const turnTo = (g, x, y, z) => { if (!g) return; const r = g.userData.rest; g.rotation.set(r.x + x, r.y + y, r.z + z, 'ZYX'); };
  const moveTo = (g, x, y, z) => { if (!g) return; const h = g.userData.home; g.position.set(h.x + x, h.y + y, h.z + z); };
  const FINGERS = ['pointer', 'middle', 'pinky'];

  /* ── LOOKING ABOUT ── a gaze point (−1…1 across and up): your pointer when it's over him, otherwise wherever
     catches his eye, now and then. His pupils get there first and his head follows. */
  const pointer = { x: 0, y: 0, on: false };
  const gaze = { x: 0, y: 0, tx: 0, ty: 0, next: 0, eyeX: 0, eyeY: 0 };
  let dragging = null;
  function think(t) {
    if (pointer.on && !dragging) { gaze.tx = pointer.x; gaze.ty = pointer.y; gaze.next = t + 1.5; }
    else if (t > gaze.next) {
      if (Math.random() < 0.35) { gaze.tx = 0; gaze.ty = 0; }                                        // back to you
      else { gaze.tx = (Math.random() * 2 - 1) * 0.9; gaze.ty = (Math.random() * 2 - 1) * 0.5; }    // something over there
      gaze.next = t + 1.2 + Math.random() * 3;
    }
    gaze.eyeX += (gaze.tx - gaze.eyeX) * 0.35; gaze.eyeY += (gaze.ty - gaze.eyeY) * 0.35;
    gaze.x += (gaze.tx - gaze.x) * 0.06; gaze.y += (gaze.ty - gaze.y) * 0.06;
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
      if (n === 'lid_flap_front') turnTo(groups[n], -f.a, 0, 0);
      else if (n === 'lid_flap_back') turnTo(groups[n], f.a, 0, 0);
      else if (n === 'lid_flap_left') turnTo(groups[n], 0, 0, f.a);
      else turnTo(groups[n], 0, 0, -f.a);
    });
  }

  /* ── INPUT: drag to turn him (mouse, pen or finger); a click on him is a shove ── */
  let yaw = 0.45, pitch = 0.08, spin = 0, lastMove = -1e9;
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    dragging = { x: e.clientX, y: e.clientY, yaw, pitch, moved: false };
    stage.setPointerCapture(e.pointerId); stage.classList.add('drag');
  });
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1; pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1; pointer.on = true;
    if (!dragging) return;
    const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
    if (Math.hypot(dx, dy) > 4) dragging.moved = true;
    yaw = dragging.yaw + dx * 0.01;
    pitch = clamp(dragging.pitch + dy * 0.004, -0.35, 0.6);
    lastMove = performance.now();
  });
  stage.addEventListener('pointerup', (e) => { if (!dragging) return; if (!dragging.moved) poke(e); dragging = null; stage.classList.remove('drag'); });
  stage.addEventListener('pointercancel', () => { dragging = null; stage.classList.remove('drag'); });
  stage.addEventListener('pointerleave', () => { pointer.on = false; });
  document.querySelectorAll('.coats button').forEach((b) => b.addEventListener('click', () => {
    mats[0].map = COATS[b.dataset.coat]; mats[0].needsUpdate = true;
    document.querySelectorAll('.coats button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));

  const ray = new THREE.Raycaster();
  function poke(e) {
    const r = stage.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(RAG ? RAG.parts.map((p) => p.g) : [carl], true)[0];
    if (hit) shove(hit.point, ray.ray.direction.clone(), hit.object);
  }

  /* ── THE RAGDOLL ── each body part is a box (its own cubes' bounds), joined to the part it hangs from */
  const PARTS = ['hip', 'spine', 'chest', 'head', 'arm.r', 'lower.arm.r', 'hand.r', 'arm.l', 'lower.arm.l', 'hand.l', 'leg.l', 'lower.leg.l', 'foot.l', 'leg.r', 'lower.leg.r', 'foot.r', 'tiny_carl'];
  // how far each joint swings and twists (radians); knees bend back only, elbows forward only
  const JOINT = { spine: [0.2, 0.08], chest: [0.2, 0.08], head: [0.45, 0.25], 'arm.r': [1.3, 0.3], 'arm.l': [1.3, 0.3], 'leg.l': [0.7, 0.12], 'leg.r': [0.7, 0.12],
    'lower.arm.r': [0.65, 0.1, -1], 'lower.arm.l': [0.65, 0.1, -1], 'lower.leg.l': [0.6, 0.08, 1], 'lower.leg.r': [0.6, 0.08, 1], tiny_carl: [0.45, 0.2],
    'hand.r': [0.75, 0.35], 'hand.l': [0.75, 0.35], 'foot.l': [0.5, 0.12], 'foot.r': [0.5, 0.12] };
  // which parts may bump into each other: anything in a different set
  const SETS = { hip: 4, spine: 4, chest: 4, head: 4, 'arm.l': 8, 'lower.arm.l': 8, 'arm.r': 16, 'lower.arm.r': 16, 'leg.l': 32, 'lower.leg.l': 32, 'leg.r': 64, 'lower.leg.r': 64, tiny_carl: 128,
    'hand.l': 8, 'hand.r': 16, 'foot.l': 32, 'foot.r': 64 };
  const G_SCALE = 320;   // gravity in model units (Carl is 64 tall, about 2 m)
  let RAG = null, CANNON = null, loading = null, MODE = 'idle', GET = null;
  const partOf = (o) => { for (let x = o; x; x = x.parent) if (x.userData.part) return x; return null; };
  function ownMeshes(g) { const out = []; g.traverse((m) => { if (m.isMesh && partOf(m) === g) out.push(m); }); return out; }
  function startRag(C) {
    scene.updateMatrixWorld(true);
    PARTS.forEach((n) => { if (groups[n]) groups[n].userData.part = n; });
    const world = new C.World({ gravity: new C.Vec3(0, -G_SCALE, 0) });
    world.solver.iterations = 25;
    const floor = new C.Body({ mass: 0, shape: new C.Plane(), collisionFilterGroup: 1, collisionFilterMask: 0xffff });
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
      const set = SETS[n] || 4;
      const body = new C.Body({ mass: Math.max(0.08, size.x * size.y * size.z / 400), position: new C.Vec3(wp.x, wp.y, wp.z), quaternion: new C.Quaternion(wq.x, wq.y, wq.z, wq.w),
        collisionFilterGroup: set, collisionFilterMask: 0xffff & ~set, linearDamping: 0.05, angularDamping: 0.3 });
      body.addShape(new C.Box(new C.Vec3(Math.max(0.5, size.x * 0.45), Math.max(0.5, size.y * 0.45), Math.max(0.5, size.z * 0.45))), new C.Vec3(mid.x, mid.y, mid.z));
      world.addBody(body);
      worldBoxes[n] = wbox.expandByScalar(-0.4);
      const p = { name: n, g, body, mid, home: { parent: g.parent, pos: g.position.clone(), quat: g.quaternion.clone() } };
      parts.push(p); byName[n] = p;
    });
    // parts that already touch where he stands (an arm by his side) don't push each other apart
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i], b = parts[j];
      if (SETS[a.name] === SETS[b.name] || !worldBoxes[a.name].intersectsBox(worldBoxes[b.name])) continue;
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
      world.addConstraint(new C.ConeTwistConstraint(parent.body, p.body, {
        pivotA: parent.body.pointToLocalFrame(pivot), pivotB: new C.Vec3(0, 0, 0),
        axisA: parent.body.vectorToLocalFrame(new C.Vec3(cone.x, cone.y, cone.z)), axisB: p.body.vectorToLocalFrame(new C.Vec3(bone.x, bone.y, bone.z)),
        angle, twistAngle: twist, collideConnected: false }));
    });
    parts.forEach((p) => scene.attach(p.g));   // every part on its own now (the world transform is kept)
    RAG = { C, world, parts, byName, t: 0, still: 0 };
    MODE = 'fly';
  }
  async function shove(point, dir, obj) {
    if (MODE === 'getup') return;
    if (!CANNON) { try { CANNON = await (loading = loading || import('/games/vendor/cannon-es.min.js')); } catch (e) { return; } }
    if (MODE === 'getup') return;
    const C = CANNON, fresh = !RAG;
    if (fresh) startRag(C);
    const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
    const push = new C.Vec3(flat.x * 330, 160 + Math.random() * 60, flat.z * 330);
    // he's shoved as a whole, the part you hit most of all, and he tumbles
    if (fresh) RAG.parts.forEach((p) => { p.body.velocity.set(push.x * 0.55, push.y * 0.55, push.z * 0.55); });
    const p = RAG.parts.find((x) => x.g === partOf(obj)) || RAG.byName.chest;
    p.body.applyImpulse(push.scale(p.body.mass * 0.9), new C.Vec3(point.x, point.y, point.z));
    RAG.t = 0; RAG.still = 0;
  }
  function stepRag(dt, t) {
    const R = RAG;
    R.t += dt;
    R.world.step(1 / 120, dt, 8);
    R.parts.forEach((p) => { p.g.position.copy(p.body.position); p.g.quaternion.copy(p.body.quaternion); });
    // the little things keep going as he flies: pupils dazed, fingers splayed, Tiny Carl flailing
    ['l', 'r'].forEach((s, i) => {
      moveTo(groups['pupil.eye.' + s], Math.sin(t * 9 + i) * 0.8, Math.cos(t * 9 + i) * 0.2, 0);
      // fingers splay and flap, toes curl
      FINGERS.forEach((fn, j) => { turnTo(groups[fn + '.' + s], 0.15 + Math.sin(t * 17 + j + i) * 0.25, 0, 0); turnTo(groups['tip.' + fn + '.' + s], -Math.max(0, Math.sin(t * 17 + j + i)) * 0.3, 0, 0); });
      turnTo(groups['thumb.' + s], 0, 0, (s === 'r' ? 1 : -1) * -0.3); turnTo(groups['toe.foot.' + s], -0.4, 0, 0);
      turnTo(groups['tiny_arm.' + s], Math.sin(t * 11 + i * 2) * 0.6, 0, 0);
      turnTo(groups['tiny_leg.' + s], Math.sin(t * 13 + i * 3) * 0.6, 0, 0);
    });
    const fastest = Math.max(...R.parts.map((p) => p.body.velocity.length()));
    R.still = fastest < 10 ? R.still + dt : 0;
    if (R.still > 0.8 || R.t > 8) getUp();
  }

  /* ── GETTING UP ── keyframes for a body lying on its front, in degrees: P lean from upright, H hip height,
     L thigh, K knee, A shoulder, E elbow, F ankle, W wrist (hands flat on the floor), T toes; C finger curl (radians).
     With arms this long, his hands meet the floor well ahead of him. */
  const KEY = {
    flat:   { P: 90, H: 3.5, L: 0, K: 0, A: 0, E: 0, F: 0, W: 0, T: 0, C: 0.6 },
    push:   { P: 76, H: 8, L: 4, K: 0, A: 146, E: 6, F: 30, W: 14, T: -45, C: 0.05 },
    knees:  { P: 70, H: 15, L: 70, K: -95, A: 133, E: 8, F: 20, W: 19, T: -55, C: 0.05 },
    crouch: { P: 35, H: 20, L: 95, K: -112, A: 76, E: 12, F: 50, W: 37, T: -10, C: 0.15 },
    stand:  { P: 0, H: 32.1667, L: 0, K: 0, A: 0, E: 0, F: 0, W: 0, T: 0, C: 0.45 }
  };
  function getUp() {
    const R = RAG, hip = R.byName.hip.g, chest = R.byName.chest.g, head = R.byName.head.g;
    // which way up is he (his front is −Z in the model), and which way does his head point?
    // (measured now, while every part is still on its own in the world)
    const faceUp = new THREE.Vector3(0, 0, -1).applyQuaternion(chest.quaternion).y > 0;
    const at = hip.position.clone();
    const d = head.position.clone().sub(at); d.y = 0;
    if (d.lengthSq() < 1) d.set(0, 1, 0).applyQuaternion(chest.quaternion).setY(0);
    d.normalize();
    // how the ragdoll lies right now, to blend from
    R.parts.forEach((p) => { p.from = { p: p.g.position.clone(), q: p.g.quaternion.clone() }; });
    // back into one body, where he landed, with his front (model −Z) turned the way his head points
    R.parts.slice().reverse().forEach((p) => { p.home.parent.add(p.g); p.g.position.copy(p.home.pos); p.g.quaternion.copy(p.home.quat); });
    carl.position.set(at.x, 0, at.z);
    carl.rotation.y = Math.atan2(-d.x, -d.z);
    // (R is a roll about his own spine: on his back, he rolls over first)
    const times = faceUp ? [['flat', 0, 180], ['flat', 0.55, 0], ['push', 1.0], ['knees', 1.5], ['crouch', 2.05], ['stand', 2.75]]
      : [['flat', 0, 0], ['push', 0.45], ['knees', 0.95], ['crouch', 1.5], ['stand', 2.2]];
    GET = { t: 0, times, parts: R.parts };
    RAG = null; MODE = 'getup';
    stepGetUp(0, performance.now() / 1000);   // this frame already shows him as he lay
  }
  const qx = new THREE.Quaternion(), qy = new THREE.Quaternion(), AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0);
  function poseAt(t, now) {
    const T = GET.times;
    let i = 0; while (i < T.length - 2 && t > T[i + 1][1]) i++;
    const a = T[i], b = T[i + 1], k = ease(clamp((t - a[1]) / (b[1] - a[1]), 0, 1));
    const A = KEY[a[0]], B = KEY[b[0]], v = (f) => A[f] + (B[f] - A[f]) * k;
    const roll = (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * k;
    const hip = groups.hip;
    hip.position.set(hip.userData.home.x, v('H'), hip.userData.home.z);
    // leaning forward tips his top toward −Z (his front); then the roll about his own spine
    hip.quaternion.copy(qx.setFromAxisAngle(AX, -D(v('P')))).multiply(qy.setFromAxisAngle(AY, D(roll)));
    ['spine', 'chest', 'neck'].forEach((n) => turnTo(groups[n], 0, 0, 0));
    turnTo(groups.head, D(v('P')) * 0.55, 0, 0);   // keeps an eye on where he's going
    ['l', 'r'].forEach((s) => {
      turnTo(groups['leg.' + s], D(v('L')), 0, 0);
      turnTo(groups['lower.leg.' + s], D(v('K')), 0, 0);
      turnTo(groups['foot.' + s], D(v('F')), 0, 0);
      turnTo(groups['arm.' + s], D(v('A')), 0, 0);
      turnTo(groups['lower.arm.' + s], D(v('E')), 0, 0);
      turnTo(groups['hand.' + s], D(v('W')), 0, 0);
      turnTo(groups['toe.foot.' + s], D(v('T')), 0, 0);
      FINGERS.forEach((fn) => { turnTo(groups[fn + '.' + s], -v('C'), 0, 0); turnTo(groups['tip.' + fn + '.' + s], -v('C') * 1.2, 0, 0); });
      turnTo(groups['thumb.' + s], 0, 0, (s === 'r' ? 1 : -1) * v('C') * 0.6);
      moveTo(groups['pupil.eye.' + s], 0, -0.2, 0);
    });
    tinyIdle(now, 1);
    return t >= T[T.length - 1][1];
  }
  const tmpM = new THREE.Matrix4(), tmpI = new THREE.Matrix4(), tmpP = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), tmpS = new THREE.Vector3();
  function stepGetUp(dt, now) {
    GET.t += dt;
    const done = poseAt(GET.t, now);
    // for the first moments, blend from how the ragdoll lay into the animation (parents first, so children follow)
    const b = ease(clamp(GET.t / 0.45, 0, 1));
    if (b < 1) {
      carl.updateMatrixWorld(true);
      const want = GET.parts.map((p) => { p.g.getWorldPosition(tmpP); p.g.getWorldQuaternion(tmpQ); return { p: p.from.p.clone().lerp(tmpP, b), q: p.from.q.clone().slerp(tmpQ, b) }; });
      GET.parts.forEach((p, i) => {
        p.g.parent.updateMatrixWorld(true);
        tmpM.compose(want[i].p, want[i].q, ONE).premultiply(tmpI.copy(p.g.parent.matrixWorld).invert());
        tmpM.decompose(p.g.position, p.g.quaternion, tmpS);
        p.g.updateMatrixWorld(true);
      });
    }
    if (done) { MODE = 'idle'; GET = null; nextFidget = now + 3; }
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
    think(t);
    if (MODE === 'fly') stepRag(dt, t);
    else if (MODE === 'getup') stepGetUp(dt, t);
    else {
      const toCam = Math.atan2(camera.position.x - carl.position.x, camera.position.z - carl.position.z) - carl.rotation.y;
      const faceYaw = Math.atan2(Math.sin(toCam), Math.cos(toCam));
      idle(t, faceYaw, Math.max(0, Math.cos(faceYaw)));
    }
    stepFlaps(y, dt);
    // the camera keeps him in view wherever he ends up
    (groups.hip || carl).getWorldPosition(hipW);
    aim.lerp(aimTo.set(hipW.x, clamp(hipW.y + 1, 18, 33), hipW.z), MODE === 'fly' ? 0.12 : 0.06);
    shadow.position.set(hipW.x, 0.05, hipW.z);
    camera.position.set(aim.x + Math.sin(y) * 150 * Math.cos(pitch), aim.y + 1 + Math.sin(pitch) * 150, aim.z + Math.cos(y) * 150 * Math.cos(pitch));
    camera.lookAt(aim);
    renderer.render(scene, camera);
  }
  window.CARL = { flaps: FLAPS, get mode() { return MODE; }, groups, camera, carl, stage };   // for poking at from the console

  fetch('carl.json').then((r) => r.json()).then((m) => {
    carl.add(build(m.tree, [0, 0, 0], m.res));
    relax();
    document.getElementById('load').remove();
    resize(); requestAnimationFrame(frame);
  }).catch(() => { document.getElementById('load').textContent = 'Carl is still in the box. Try reloading.'; });
})();
