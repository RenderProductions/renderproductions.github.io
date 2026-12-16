// Cardboard Carl in 3D: his Blockbench model (carl.json: groups, cubes and their texture corners, made from the
// .bbmodel) built into three.js. Drag to turn him; his head follows the pointer. His lid flaps swing on springs
// (they're physics bones on the avatar too): they lag behind his head when it turns. Click him and he's shoved over
// like a cardboard ragdoll (cannon-es, loaded on the first shove): he goes flying, Tiny Carl falls off his back, and
// once everything stops he pulls himself back together.
(function () {
  'use strict';
  const stage = document.getElementById('stage');
  if (!window.THREE || !stage) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  stage.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 1000);
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x2a2440, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 0.75); sun.position.set(40, 90, -70); scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc9d6ff, 0.3); fill.position.set(-60, 30, 60); scene.add(fill);

  // the floor: a soft shadow under his feet
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(16, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.05; scene.add(shadow);

  const loader = new THREE.TextureLoader();
  const tex = (src) => { const t = loader.load(src); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; return t; };
  const COATS = { brown: tex('coat-brown.png'), white: tex('coat-white.png') };
  const mats = [
    new THREE.MeshLambertMaterial({ map: COATS.brown, alphaTest: 0.5, side: THREE.DoubleSide }),
    new THREE.MeshLambertMaterial({ map: tex('decals.png'), alphaTest: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 })
  ];

  // Blockbench's faces: the four corners of each, seen from outside with the texture upright (TL, TR, BL, BR)
  const CORNERS = {
    north: (a, b) => [[b[0], b[1], a[2]], [a[0], b[1], a[2]], [b[0], a[1], a[2]], [a[0], a[1], a[2]]],
    south: (a, b) => [[a[0], b[1], b[2]], [b[0], b[1], b[2]], [a[0], a[1], b[2]], [b[0], a[1], b[2]]],
    east: (a, b) => [[b[0], b[1], b[2]], [b[0], b[1], a[2]], [b[0], a[1], b[2]], [b[0], a[1], a[2]]],
    west: (a, b) => [[a[0], b[1], a[2]], [a[0], b[1], b[2]], [a[0], a[1], a[2]], [a[0], a[1], b[2]]],
    up: (a, b) => [[a[0], b[1], a[2]], [b[0], b[1], a[2]], [a[0], b[1], b[2]], [b[0], b[1], b[2]]],
    down: (a, b) => [[a[0], a[1], b[2]], [b[0], a[1], b[2]], [a[0], a[1], a[2]], [b[0], a[1], a[2]]]
  };
  const D = THREE.MathUtils.degToRad;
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
  function build(items, parentOrigin, res) {
    const holder = new THREE.Group();
    items.forEach((it) => {
      if (it.c) {   // a group: placed at its pivot, relative to its parent's
        const g = new THREE.Group();
        g.position.set(it.o[0] - parentOrigin[0], it.o[1] - parentOrigin[1], it.o[2] - parentOrigin[2]);
        if (it.r) g.rotation.copy(euler(it.r));
        g.userData.rest = g.rotation.clone();
        build(it.c, it.o, res).children.slice().forEach((ch) => g.add(ch));
        groups[it.n] = g; holder.add(g);
      } else {      // a cube: turned about its own pivot if it has one
        const pivot = it.o || parentOrigin, mesh = cubeMesh(it, pivot, res);
        mesh.position.set(pivot[0] - parentOrigin[0], pivot[1] - parentOrigin[1], pivot[2] - parentOrigin[2]);
        if (it.r) mesh.rotation.copy(euler(it.r));
        holder.add(mesh);
      }
    });
    return holder;
  }

  // the model rests in a T-pose (for VRChat); here his long arms hang down
  const HANG = { 'arm.r': [0, 0, 5], 'arm.l': [0, 0, -5] };
  function relax() { Object.keys(HANG).forEach((n) => { const g = groups[n]; if (g) { g.rotation.copy(euler(HANG[n])); g.userData.rest = g.rotation.clone(); } }); }

  const carl = new THREE.Group();
  scene.add(carl);
  carl.rotation.y = Math.PI;   // Blockbench's front is -Z: turn him to face the camera

  // turning him around: drag (mouse, pen or finger); he settles back to a slow turn when left alone
  let yaw = 0.45, pitch = 0.08, spin = 0, dragging = null, lastMove = -1e9;
  const pointer = { x: 0, y: 0, on: false };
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
    pitch = Math.max(-0.35, Math.min(0.6, dragging.pitch + dy * 0.004));
    lastMove = performance.now();
  });
  const drop = (e) => {
    if (!dragging) return;
    if (!dragging.moved) poke(e);
    dragging = null; stage.classList.remove('drag');
  };
  stage.addEventListener('pointerup', drop);
  stage.addEventListener('pointercancel', () => { dragging = null; stage.classList.remove('drag'); });
  stage.addEventListener('pointerleave', () => { pointer.on = false; });

  // the lid flaps: each is a damped spring about its hinge (angle a, speed v, both away from where it rests;
  // positive = flapping outward). Tapping his head knocks them all.
  const FLAPS = { lid_flap_front: { a: 0, v: 0 }, lid_flap_back: { a: 0, v: 0 }, lid_flap_left: { a: 0, v: 0 }, lid_flap_right: { a: 0, v: 0 } };
  const ray = new THREE.Raycaster();
  window.CARL = { flaps: FLAPS, get rag() { return RAG && { phase: RAG.phase, t: +RAG.t.toFixed(2) }; } };   // for poking at from the console
  function poke(e) {
    const r = stage.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(RAG ? RAG.parts.map((p) => p.g) : [carl], true)[0];
    if (!hit) return;
    Object.values(FLAPS).forEach((f) => { f.v += 6 + Math.random() * 4; });
    shove(hit.point, ray.ray.direction.clone(), hit.object);
  }

  /* ── THE RAGDOLL ── each body part becomes a box (its own cubes' bounds), joined to the part it hangs from */
  const PARTS = ['hip', 'spine', 'chest', 'head', 'arm.r', 'lower.arm.r', 'arm.l', 'lower.arm.l', 'leg.l', 'lower.leg.l', 'leg.r', 'lower.leg.r', 'tiny_carl'];
  const G_SCALE = 320;   // gravity in model units (Carl is 64 tall, about 2 m)
  let RAG = null, CANNON = null, loading = null;
  const partOf = (o) => { for (let x = o; x; x = x.parent) if (x.userData.part) return x; return null; };
  function startRag(C) {
    scene.updateMatrixWorld(true);
    PARTS.forEach((n) => { if (groups[n]) groups[n].userData.part = n; });
    const world = new C.World({ gravity: new C.Vec3(0, -G_SCALE, 0) });
    world.solver.iterations = 20;
    const floor = new C.Body({ mass: 0, shape: new C.Plane(), collisionFilterGroup: 1, collisionFilterMask: 2 });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(floor);
    const parts = [], byName = {};
    PARTS.forEach((n) => {
      const g = groups[n]; if (!g) return;
      // its own cubes (not the parts hanging off it), measured in its own frame
      const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), box = new THREE.Box3(), tmp = new THREE.Box3();
      g.traverse((m) => {
        if (!m.isMesh || partOf(m) !== g) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        tmp.copy(m.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
        box.union(tmp);
      });
      if (box.isEmpty()) return;
      const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
      const wp = g.getWorldPosition(new THREE.Vector3()), wq = g.getWorldQuaternion(new THREE.Quaternion());
      const body = new C.Body({ mass: Math.max(0.05, size.x * size.y * size.z / 400), position: new C.Vec3(wp.x, wp.y, wp.z), quaternion: new C.Quaternion(wq.x, wq.y, wq.z, wq.w),
        collisionFilterGroup: 2, collisionFilterMask: 1, linearDamping: 0.04, angularDamping: 0.12 });
      body.addShape(new C.Box(new C.Vec3(Math.max(0.4, size.x / 2), Math.max(0.4, size.y / 2), Math.max(0.4, size.z / 2))), new C.Vec3(mid.x, mid.y, mid.z));
      world.addBody(body);
      const p = { name: n, g, body, mid, home: { parent: g.parent, pos: g.position.clone(), quat: g.quaternion.clone() }, rest: { p: wp.clone(), q: wq.clone() } };
      parts.push(p); byName[n] = p;
    });
    // joints: at each part's pivot, to the part it hangs from; a cone it can swing in, and a little twist
    let tiny = null;
    parts.forEach((p) => {
      let up = p.home.parent; while (up && !up.userData.part) up = up.parent;
      const parent = up && byName[up.userData.part]; if (!parent) return;
      const pivot = p.body.position.clone();
      const axisW = p.body.quaternion.vmult(new C.Vec3(p.mid.x, p.mid.y, p.mid.z)); axisW.normalize();
      const c = p.name === 'tiny_carl'
        ? new C.PointToPointConstraint(parent.body, parent.body.pointToLocalFrame(pivot), p.body, new C.Vec3(0, 0, 0))
        : new C.ConeTwistConstraint(parent.body, p.body, { pivotA: parent.body.pointToLocalFrame(pivot), pivotB: new C.Vec3(0, 0, 0),
          axisA: parent.body.vectorToLocalFrame(axisW), axisB: p.body.vectorToLocalFrame(axisW), angle: p.name.startsWith('lower') ? 1.1 : 0.85, twistAngle: 0.4, collideConnected: false });
      world.addConstraint(c);
      if (p.name === 'tiny_carl') tiny = c;
    });
    parts.forEach((p) => scene.attach(p.g));   // every part on its own now (the world transform is kept)
    RAG = { C, world, parts, byName, tiny, phase: 'fly', t: 0, still: 0 };
  }
  async function shove(point, dir, obj) {
    if (RAG && RAG.phase === 'back') return;
    if (!CANNON) { try { CANNON = await (loading = loading || import('/games/vendor/cannon-es.min.js')); } catch (e) { return; } }
    const C = CANNON, fresh = !RAG;
    if (fresh) startRag(C);
    if (RAG.tiny) { RAG.world.removeConstraint(RAG.tiny); RAG.tiny = null; }   // Tiny Carl lets go
    const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
    const push = new C.Vec3(flat.x * 330, 160 + Math.random() * 60, flat.z * 330);
    // everyone moves (he's shoved as a whole), the part you hit most of all, and he tumbles
    if (fresh) RAG.parts.forEach((p) => { p.body.velocity.set(push.x * 0.55, push.y * 0.55, push.z * 0.55); });
    const p = RAG.parts.find((x) => x.g === partOf(obj)) || RAG.byName.chest;
    p.body.applyImpulse(push.scale(p.body.mass * 0.9), new C.Vec3(point.x, point.y, point.z));
    RAG.phase = 'fly'; RAG.t = 0; RAG.still = 0;
  }
  function stepRag(dt) {
    const R = RAG;
    R.t += dt;
    if (R.phase === 'fly') {
      R.world.step(1 / 120, dt, 8);
      R.parts.forEach((p) => { p.g.position.copy(p.body.position); p.g.quaternion.copy(p.body.quaternion); });
      const fastest = Math.max(...R.parts.map((p) => p.body.velocity.length()));
      R.still = fastest < 8 ? R.still + dt : 0;
      // once everything has stopped (or after a while), he pulls himself back together
      if (R.still > 1.2 || R.t > 9) { R.phase = 'back'; R.t = 0; R.parts.forEach((p) => { p.from = { p: p.g.position.clone(), q: p.g.quaternion.clone() }; }); }
    } else {
      const k = Math.min(1, R.t / 1.3), e = k * k * (3 - 2 * k);
      R.parts.forEach((p) => { p.g.position.lerpVectors(p.from.p, p.rest.p, e); p.g.quaternion.slerpQuaternions(p.from.q, p.rest.q, e); });
      if (k >= 1) {
        // back in the hierarchy, children first, exactly as he was
        R.parts.slice().reverse().forEach((p) => { p.home.parent.add(p.g); p.g.position.copy(p.home.pos); p.g.quaternion.copy(p.home.quat); });
        RAG = null;
      }
    }
  }

  document.querySelectorAll('.coats button').forEach((b) => b.addEventListener('click', () => {
    mats[0].map = COATS[b.dataset.coat]; mats[0].needsUpdate = true;
    document.querySelectorAll('.coats button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);

  // how his head moved since the last frame drives the flaps: nodding swings the front and back ones, turning and
  // swaying swing the sides (and spinning flings them all outward a little)
  let prevHead = null, lastT = 0, prevYaw = null;
  function stepFlaps(turn, headPart) {
    const h = groups.head; if (!h) return;
    const now = performance.now() / 1000, dt = Math.min(0.05, lastT ? now - lastT : 0.016); lastT = now;
    const roll = groups.spine ? groups.spine.rotation.z : 0;
    const cur = { x: h.rotation.x, y: h.rotation.y, z: roll };
    const vel = prevHead && dt > 0 ? { x: (cur.x - prevHead.x) / dt, y: (cur.y - prevHead.y) / dt, z: (cur.z - prevHead.z) / dt } : { x: 0, y: 0, z: 0 };
    prevHead = cur;
    if (headPart) {   // flying: the head's own tumble, in its own frame
      const w = headPart.body.vectorToLocalFrame(headPart.body.angularVelocity);
      vel.x = w.x * 0.6; vel.y = w.y * 0.6; vel.z = w.z * 0.6;
    }
    // spinning him around (the camera orbits, but to the eye it's Carl turning) counts as turning too
    const spinV = prevYaw == null || dt <= 0 ? 0 : (turn - prevYaw) / dt; prevYaw = turn;
    vel.y += spinV;
    const push = { lid_flap_front: -vel.x, lid_flap_back: vel.x, lid_flap_left: vel.z - vel.y * 0.3, lid_flap_right: -vel.z + vel.y * 0.3 };
    const fling = Math.min(3, Math.abs(vel.y) * 0.2);
    Object.keys(FLAPS).forEach((n) => {
      const f = FLAPS[n];
      const acc = -90 * f.a - 7 * f.v + (push[n] + fling) * 90;   // spring, damping, how hard the head shoved it
      f.v += acc * dt; f.a += f.v * dt;
      f.a = Math.max(-0.3, Math.min(1.6, f.a));   // a flap can't fold into the box, or past flat open
      if (f.a === -0.3 || f.a === 1.6) f.v *= -0.3;
      const g = groups[n]; if (!g) return;
      // which way is "outward" about each hinge (the rest pose already leans each flap 15° out)
      if (n === 'lid_flap_front') turnTo(g, -f.a, 0, 0);
      else if (n === 'lid_flap_back') turnTo(g, f.a, 0, 0);
      else if (n === 'lid_flap_left') turnTo(g, 0, 0, f.a);
      else turnTo(g, 0, 0, -f.a);
    });
  }
  const turnTo = (g, x, y, z) => { if (!g) return; const r = g.userData.rest; g.rotation.set(r.x + x, r.y + y, r.z + z, 'ZYX'); };
  let look = { x: 0, y: 0 };
  const aim = new THREE.Vector3(0, 33, 0);
  let prevFrame = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const t = now / 1000, dt = Math.min(0.05, prevFrame ? (now - prevFrame) / 1000 : 0.016); prevFrame = now;
    if (RAG) stepRag(dt);
    if (!dragging && now - lastMove > 2500 && !reduce && !RAG) spin += 0.0025;
    const y = yaw + spin;
    // the camera follows him while he's flying
    const hip = RAG && RAG.byName.hip;
    const want = hip ? new THREE.Vector3(hip.g.position.x, Math.max(18, hip.g.position.y), hip.g.position.z) : new THREE.Vector3(0, 33, 0);
    aim.lerp(want, hip ? 0.12 : 0.08);
    shadow.position.set(hip ? hip.g.position.x : aim.x, 0.05, hip ? hip.g.position.z : aim.z);
    camera.position.set(aim.x + Math.sin(y) * 150 * Math.cos(pitch), aim.y + 1 + Math.sin(pitch) * 150, aim.z + Math.cos(y) * 150 * Math.cos(pitch));
    camera.lookAt(aim);
    if (RAG) { stepFlaps(y, RAG.byName.head); renderer.render(scene, camera); return; }
    // his head turns toward the pointer (as far as a box's neck goes)
    const gaze = pointer.on && !dragging ? { x: pointer.x, y: pointer.y } : { x: 0, y: 0 };
    look.x += (gaze.x - look.x) * 0.08; look.y += (gaze.y - look.y) * 0.08;
    const toCam = Math.atan2(camera.position.x, camera.position.z) - carl.rotation.y;
    const faceYaw = Math.atan2(Math.sin(toCam), Math.cos(toCam));
    const k = Math.max(0, Math.cos(faceYaw));   // only follow when he's facing your way
    turnTo(groups.head, -look.y * 0.35 * k, Math.max(-0.6, Math.min(0.6, faceYaw * 0.5 + look.x * 0.5)) * k, 0);
    if (!reduce) {
      // idling: a slow sway, a breath, Tiny Carl bobbing along
      turnTo(groups.spine, 0, 0, Math.sin(t * 0.9) * 0.025);
      turnTo(groups.chest, Math.sin(t * 1.8) * 0.015, 0, 0);
      turnTo(groups['arm.r'], 0, 0, Math.sin(t * 0.9 + 0.6) * 0.04);
      turnTo(groups['arm.l'], 0, 0, Math.sin(t * 0.9 + 0.6) * 0.04);
      turnTo(groups.tiny_carl, Math.sin(t * 2.4) * 0.06, 0, 0);
    }
    stepFlaps(y);
    renderer.render(scene, camera);
  }

  fetch('carl.json').then((r) => r.json()).then((m) => {
    carl.add(build(m.tree, [0, 0, 0], m.res));
    relax();
    document.getElementById('load').remove();
    resize(); requestAnimationFrame(frame);
  }).catch(() => { document.getElementById('load').textContent = 'Carl is still in the box. Try reloading.'; });
})();
