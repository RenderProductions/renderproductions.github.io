// VS CEDAR: the record room. His study, dark and warm, and the turntable you fight on is a giant record on its
// platter: grooves, a red label under his boots, a brass tonearm parked by the rim and a gramophone horn in the back.
// Bookshelves all the way round, candelabras, the wreck of the desk he threw at you, dust in the lamp's light.
// fight.js builds the record itself with the textures made here (vinyl, platter, label) and calls tick() each frame.
//
// Anything tall stands further out than the camera's orbit (it circles at about 23.5), so nothing ever comes
// between you and him; what's nearer is kept low enough to stay under the line of sight.
import * as THREE from '../toddguts/vendor/three-gltf.min.js';

const FLOOR = -1.5;          // the platter's plinth stands on the floor; the record's top is y = 0
const ROOM = 34;             // the walls
const WAINSCOT = 3;          // dark panelling up to here, shelves above
const coarse = matchMedia('(hover: none) and (pointer: coarse)').matches;

// ---------------- textures, drawn here ----------------
function tex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  return t;
}
// a seeded random, so the shelves and the floor come out the same on every visit
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// the record: fine grooves, six bands of tracks (one a phase) with a shinier gap between each, a run-out groove
export function vinylTexture() {
  return tex(1024, 1024, (g, W) => {
    const c = W / 2, R = rng(7);
    g.fillStyle = '#09090b'; g.fillRect(0, 0, W, W);
    const inner = 0.16 * c, outer = 0.985 * c;
    const gaps = [0.3, 0.42, 0.54, 0.66, 0.78, 0.9].map((k) => inner + (outer - inner) * k);
    for (let r = inner; r < outer; r += 1.6) {
      const inGap = gaps.some((q) => Math.abs(r - q) < 5);
      g.strokeStyle = inGap ? 'rgba(70,70,82,.55)' : (R() < 0.5 ? 'rgba(28,28,34,.9)' : 'rgba(16,16,20,.9)');
      g.lineWidth = inGap ? 1.4 : 0.8;
      g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke();
    }
    // the lead-in at the edge and a soft sheen across two opposite wedges (the light catching the grooves)
    g.strokeStyle = 'rgba(80,80,90,.5)'; g.lineWidth = 3; g.beginPath(); g.arc(c, c, outer - 2, 0, Math.PI * 2); g.stroke();
    for (const a0 of [0.5, 0.5 + Math.PI]) {
      const grd = g.createRadialGradient(c, c, inner, c, c, outer);
      grd.addColorStop(0, 'rgba(160,160,180,0)'); grd.addColorStop(0.6, 'rgba(160,160,180,.07)'); grd.addColorStop(1, 'rgba(160,160,180,.02)');
      g.fillStyle = grd; g.beginPath(); g.moveTo(c, c); g.arc(c, c, outer, a0 - 0.32, a0 + 0.32); g.closePath(); g.fill();
    }
    // dust and the odd scratch
    for (let i = 0; i < 500; i++) { g.fillStyle = 'rgba(200,200,210,' + (R() * 0.12) + ')'; g.fillRect(R() * W, R() * W, 1.2, 1.2); }
    for (let i = 0; i < 14; i++) {
      const a = R() * 6.28, r = inner + R() * (outer - inner), L = 20 + R() * 60;
      g.strokeStyle = 'rgba(120,120,130,.18)'; g.lineWidth = 0.7;
      g.beginPath(); g.arc(c, c, r, a, a + L / r); g.stroke();
    }
  });
}
// the platter's side: brushed dark metal with a ring of strobe dots
export function platterTexture() {
  const t = tex(1024, 64, (g, W, H) => {
    const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#3a3a3e'); grd.addColorStop(0.5, '#1d1d20'); grd.addColorStop(1, '#0c0c0e');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 2) { g.fillStyle = 'rgba(255,255,255,' + (Math.random() * 0.04) + ')'; g.fillRect(x, 0, 1, H); }
    for (let x = 4; x < W; x += 16) { g.fillStyle = '#9a8a5c'; g.fillRect(x, 18, 8, 8); g.fillStyle = '#6a5c38'; g.fillRect(x, 36, 8, 8); }
  });
  t.wrapS = THREE.RepeatWrapping; t.repeat.set(6, 1);
  return t;
}
// the label under his boots: oxblood, gold lettering round the edge, a little Varandia on it
export function labelTexture() {
  return tex(512, 512, (g, W) => {
    const c = W / 2;
    g.fillStyle = '#5a0e0e'; g.fillRect(0, 0, W, W);
    const grd = g.createRadialGradient(c, c, 10, c, c, c); grd.addColorStop(0, '#7a1616'); grd.addColorStop(1, '#3e0808');
    g.fillStyle = grd; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#c9a24a'; g.lineWidth = 3;
    for (const r of [c - 6, c - 50, 124]) { g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke(); }
    // lettering round the rim
    const text = 'VARANDIA RECORDS  ✦  SIDE A  ✦  THE MAIN CHARACTER  ✦  ';
    g.fillStyle = '#e6c46e'; g.font = 'bold 26px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const step = (Math.PI * 2) / text.length;
    for (let i = 0; i < text.length; i++) {
      g.save(); g.translate(c, c); g.rotate(i * step); g.translate(0, -(c - 28)); g.fillText(text[i], 0, 0); g.restore();
    }
    g.font = 'bold 44px Georgia, serif'; g.fillText('CEDAR', c, c - 164);
    g.font = 'italic 19px Georgia, serif'; g.fillText('six movements for flintlock', c, c + 164);
  });
}

function shelfTexture() {
  const t = tex(1024, 1024, (g, W, H) => {
    const R = rng(31);
    g.fillStyle = '#0c0704'; g.fillRect(0, 0, W, H);
    const BOOKS = ['#4a1414', '#5c2a12', '#1c3424', '#1a2238', '#3b2a10', '#5a4a1c', '#2a1c2a', '#3a1a10', '#22281c', '#4e3a26'];
    const ROWS = 7, rowH = H / ROWS;
    for (let r = 0; r < ROWS; r++) {
      const top = r * rowH, base = top + rowH - 14;
      g.fillStyle = '#100905'; g.fillRect(0, top, W, rowH);
      let x = 6;
      while (x < W - 6) {
        if (R() < 0.07) { x += 24 + R() * 50; continue; }                   // a gap
        const w = 10 + R() * 18, h = rowH * (0.5 + R() * 0.38), col = BOOKS[Math.floor(R() * BOOKS.length)];
        const lean = R() < 0.06 ? (R() - 0.5) * 0.35 : 0;
        g.save(); g.translate(x + w / 2, base); g.rotate(lean);
        g.fillStyle = col; g.fillRect(-w / 2, -h, w, h);
        g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(w / 2 - 2, -h, 2, h);           // spine shade
        g.fillStyle = 'rgba(255,240,210,.06)'; g.fillRect(-w / 2, -h, 2, h);
        if (R() < 0.7) { g.fillStyle = 'rgba(201,162,74,.55)'; g.fillRect(-w / 2 + 1, -h + 8, w - 2, 2); g.fillRect(-w / 2 + 1, -h * 0.25, w - 2, 2); }
        g.restore();
        x += w + (R() < 0.2 ? 2 : 0.5);
      }
      // the shelf board
      g.fillStyle = '#3b2210'; g.fillRect(0, base, W, 14); g.fillStyle = '#5a3519'; g.fillRect(0, base, W, 2); g.fillStyle = '#1a0d05'; g.fillRect(0, base + 12, W, 2);
    }
    // uprights
    for (let x = 0; x < W; x += 256) { g.fillStyle = '#2e1a0c'; g.fillRect(x, 0, 16, H); g.fillStyle = '#45281a'; g.fillRect(x, 0, 3, H); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function wainscotTexture() {
  const t = tex(512, 128, (g, W, H) => {
    g.fillStyle = '#1e1008'; g.fillRect(0, 0, W, H);
    for (let x = 8; x < W; x += 128) {
      g.fillStyle = '#2a170b'; g.fillRect(x, 16, 112, H - 30);
      g.strokeStyle = '#3e2412'; g.lineWidth = 3; g.strokeRect(x + 6, 22, 100, H - 42);
      g.strokeStyle = '#0e0703'; g.lineWidth = 2; g.strokeRect(x + 2, 18, 108, H - 34);
    }
    g.fillStyle = '#4a2c16'; g.fillRect(0, 0, W, 8); g.fillStyle = '#100803'; g.fillRect(0, H - 8, W, 8);
  });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
function floorTexture() {
  const t = tex(512, 512, (g, W, H) => {
    const R = rng(3);
    for (let y = 0; y < H; y += 32) {
      let x = -R() * 200;
      while (x < W) {
        const L = 120 + R() * 180, v = 30 + R() * 14;
        g.fillStyle = 'rgb(' + (v + 18) + ',' + (v * 0.6 + 6) + ',' + (v * 0.3) + ')'; g.fillRect(x, y, L, 31);
        for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(0,0,0,' + (R() * 0.18) + ')'; g.fillRect(x, y + R() * 30, L, 1); }
        g.fillStyle = '#0a0503'; g.fillRect(x + L - 1, y, 2, 31);
        x += L;
      }
      g.fillStyle = '#0a0503'; g.fillRect(0, y + 31, W, 1);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 9);
  return t;
}
function rugTexture() {
  return tex(1024, 1024, (g, W) => {
    const c = W / 2;
    g.fillStyle = '#3a0c0c'; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();
    const rings = [[0.99, '#1c1a34'], [0.93, '#b08a3a'], [0.91, '#1c1a34'], [0.83, '#b08a3a'], [0.815, '#3a0c0c']];
    rings.forEach(([k, col]) => { g.fillStyle = col; g.beginPath(); g.arc(c, c, c * k, 0, Math.PI * 2); g.fill(); });
    // a running pattern in the border
    g.fillStyle = '#b08a3a';
    for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2, r = c * 0.87; g.save(); g.translate(c + r * Math.cos(a), c + r * Math.sin(a)); g.rotate(a); g.fillRect(-6, -6, 12, 12); g.restore(); }
    // a worn medallion pattern in the field
    for (let k = 0; k < 3; k++) {
      g.strokeStyle = 'rgba(176,138,58,' + (0.35 - k * 0.08) + ')'; g.lineWidth = 6;
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; g.beginPath(); g.ellipse(c + Math.cos(a) * c * (0.62 - k * 0.1), c + Math.sin(a) * c * (0.62 - k * 0.1), 26, 12, a, 0, Math.PI * 2); g.stroke(); }
    }
    for (let i = 0; i < 4000; i++) { g.fillStyle = 'rgba(0,0,0,' + (Math.random() * 0.2) + ')'; g.fillRect(Math.random() * W, Math.random() * W, 2, 2); }
  });
}
function glowTexture(inner, outer) {
  return tex(64, 64, (g, W) => {
    const grd = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2);
    grd.addColorStop(0, inner); grd.addColorStop(0.35, outer); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, W, W);
  });
}

// ---------------- materials ----------------
const MAHOGANY = () => new THREE.MeshStandardMaterial({ color: 0x4a2312, roughness: 0.55, metalness: 0.05 });
const BRASS = () => new THREE.MeshStandardMaterial({ color: 0xb8892e, roughness: 0.32, metalness: 0.85 });
const shadowy = (m, cast = true, recv = true) => { m.castShadow = cast && !coarse; m.receiveShadow = recv; return m; };

export function buildStudy(scene, opts) {
  const { DISC } = opts;
  const room = new THREE.Group(); scene.add(room);
  const at = (a, r, y = 0) => new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a));

  // the floor, the rug, and the plinth the platter turns on
  const floor = new THREE.Mesh(new THREE.CircleGeometry(ROOM + 1, 64), new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.8 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR; floor.receiveShadow = true; room.add(floor);
  const rug = new THREE.Mesh(new THREE.CircleGeometry(DISC + 7, 96), new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }));
  rug.rotation.x = -Math.PI / 2; rug.position.y = FLOOR + 0.01; rug.receiveShadow = true; room.add(rug);
  const plinth = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(DISC + 1.0, DISC + 1.25, 0.9, 96), MAHOGANY()), false, true);
  plinth.position.y = FLOOR + 0.45; room.add(plinth);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(DISC + 1.0, 0.07, 8, 128), BRASS());
  trim.rotation.x = Math.PI / 2; trim.position.y = FLOOR + 0.9; room.add(trim);

  // the walls: panelling, then shelves to the dark
  const shelves = shelfTexture(); shelves.repeat.set(28, 4);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(ROOM, ROOM, 30, 96, 1, true), new THREE.MeshStandardMaterial({ map: shelves, roughness: 1, side: THREE.BackSide }));
  wall.position.y = FLOOR + WAINSCOT + 15; room.add(wall);
  const wains = wainscotTexture(); wains.repeat.set(40, 1);
  const panel = new THREE.Mesh(new THREE.CylinderGeometry(ROOM - 0.05, ROOM - 0.05, WAINSCOT, 96, 1, true), new THREE.MeshStandardMaterial({ map: wains, roughness: 0.9, side: THREE.BackSide }));
  panel.position.y = FLOOR + WAINSCOT / 2; room.add(panel);

  // the lamp: a green shade over the bulb, and the light that throws his shadow across the record
  const shade = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.1, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x1f4a2a, roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide }));
  shade.position.set(0, 11.05, 0); room.add(shade);
  const lamp = new THREE.SpotLight(0xffd8a0, 2.4, 42, 1.0, 0.6, 1.2);
  lamp.position.set(0, 10.4, 0); lamp.target.position.set(0, 0, 0); room.add(lamp, lamp.target);
  if (!coarse) { lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.camera.near = 2; lamp.shadow.camera.far = 30; lamp.shadow.bias = -0.0008; }
  // the light pool on the rug round the plinth
  const pool = new THREE.Mesh(new THREE.CircleGeometry(DISC + 6, 64), new THREE.MeshBasicMaterial({ map: glowTexture('rgba(255,214,150,.22)', 'rgba(255,214,150,.09)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = FLOOR + 0.03; room.add(pool);

  // the gramophone, in the back: a cabinet and a great brass horn leaning over the room
  const HORN_A = 2.55;   // its bell leans in over the room, but stays above and behind the camera's path
  {
    const g = new THREE.Group(); g.position.copy(at(HORN_A, 30, FLOOR)); g.lookAt(0, FLOOR, 0); room.add(g);
    const cab = shadowy(new THREE.Mesh(new THREE.BoxGeometry(4, 3.4, 4), MAHOGANY())); cab.position.y = 1.7; g.add(cab);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.25, 4.3), MAHOGANY()); lid.position.y = 3.5; g.add(lid);
    const crank = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.4, 8), BRASS()); crank.rotation.z = Math.PI / 2; crank.position.set(2.6, 2, 0); g.add(crank);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.6, 10), new THREE.MeshStandardMaterial({ color: 0x1a0d05 })); knob.position.set(3.3, 2.4, 0); g.add(knob);
    const pts = []; for (let i = 0; i <= 24; i++) { const k = i / 24; pts.push(new THREE.Vector2(0.28 + 3.6 * Math.pow(k, 3.2), k * 8)); }
    const horn = new THREE.Mesh(new THREE.LatheGeometry(pts, 48), new THREE.MeshStandardMaterial({ color: 0xc9973a, roughness: 0.28, metalness: 0.9, side: THREE.DoubleSide }));
    horn.rotation.x = 0.5; horn.position.set(0, 3.7, -0.6); g.add(horn);
    // its petals' seams and its lip
    const lip = new THREE.Mesh(new THREE.TorusGeometry(3.88, 0.1, 8, 64), BRASS());
    const lipAt = new THREE.Vector3(0, 8, 0).applyEuler(horn.rotation).add(horn.position);
    lip.position.copy(lipAt); lip.rotation.x = horn.rotation.x + Math.PI / 2; g.add(lip);
  }

  // the tonearm, parked beside the rim on its rest
  {
    const a = -0.85, base = at(a, DISC + 1.9, FLOOR);
    const g = new THREE.Group(); g.position.copy(base); g.lookAt(0, FLOOR, 0); room.add(g);
    const post = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 1.75, 20), BRASS())); post.position.y = 0.88; g.add(post);
    const gimbal = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), BRASS()); gimbal.position.y = 1.85; g.add(gimbal);
    const arm = new THREE.Group(); arm.position.y = 1.85; arm.rotation.y = 1.45; g.add(arm);
    const tube = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 6.5, 10), BRASS())); tube.rotation.x = Math.PI / 2; tube.position.z = 3.2; arm.add(tube);
    const head = shadowy(new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.22, 0.9), new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.4, metalness: 0.6 }))); head.position.set(0, -0.08, 6.5); arm.add(head);
    const weight = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.7, 20), new THREE.MeshStandardMaterial({ color: 0x2b2b30, roughness: 0.3, metalness: 0.8 })); weight.rotation.x = Math.PI / 2; weight.position.z = -0.75; arm.add(weight);
    const rest = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.65, 8), BRASS());
    const restAt = new THREE.Vector3(0, 0, 6.0).applyAxisAngle(new THREE.Vector3(0, 1, 0), 1.45); rest.position.set(restAt.x, 0.83, restAt.z); g.add(rest);
  }

  // what's left of the desk he threw at you, and his papers everywhere
  {
    const R = rng(11);
    const wreck = (a, r) => {
      const g = new THREE.Group(); g.position.copy(at(a, r, FLOOR)); g.rotation.y = a + 0.4; room.add(g);
      const top = shadowy(new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.28, 2.4), MAHOGANY())); top.position.set(0, 0.75, 0); top.rotation.z = 0.28; top.rotation.x = 0.08; g.add(top);
      const leg = shadowy(new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.3, 0.3), MAHOGANY())); leg.position.set(2.1, 0.65, 0.8); g.add(leg);
      const leg2 = shadowy(new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.5, 0.3), MAHOGANY())); leg2.position.set(-1.2, 0.18, 1.6); leg2.rotation.z = Math.PI / 2 - 0.2; g.add(leg2);
      const drawer = shadowy(new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.6, 1.2), MAHOGANY())); drawer.position.set(-2.7, 0.3, -1.2); drawer.rotation.y = 0.7; g.add(drawer);
      const pull = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), BRASS()); pull.position.set(-2.7 + 0.5, 0.3, -1.2 + 0.55); g.add(pull);
    };
    wreck(1.15, 16.5); wreck(4.1, 17.5);
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xd9cfb8, roughness: 1, side: THREE.DoubleSide });
    for (let i = 0; i < 26; i++) {
      const a = (R() < 0.5 ? 1.15 : 4.1) + (R() - 0.5) * 1.3, r = DISC + 2 + R() * 7;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.75), paperMat);
      p.position.copy(at(a, r, FLOOR + 0.02 + i * 0.001)); p.rotation.set(-Math.PI / 2 + (R() - 0.5) * 0.2, 0, R() * 6.28); p.receiveShadow = true; room.add(p);
    }
  }

  // candelabras round the room, past the camera's path; three of them throw real light
  const flameTex = glowTexture('rgba(255,250,220,1)', 'rgba(255,170,60,.8)'), haloTex = glowTexture('rgba(255,190,110,.5)', 'rgba(255,150,60,.15)');
  const flames = [], candleLights = [];
  [0.55, 1.75, 3.35, 4.55, 5.55].forEach((a, n) => {
    const g = new THREE.Group(); g.position.copy(at(a, 29, FLOOR)); room.add(g);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.7, 0.4, 16), BRASS()); foot.position.y = 0.2; g.add(foot);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 4.6, 10), BRASS()); stem.position.y = 2.7; g.add(stem);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 8), BRASS()); bar.rotation.z = Math.PI / 2; bar.position.y = 5; g.add(bar);
    [-1.25, 0, 1.25].forEach((x) => {
      const h = x ? 0.9 : 1.2;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.1, 0.15, 10), BRASS()); cup.position.set(x, 5.1, 0); g.add(cup);
      const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, h, 10), new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.9, emissive: 0x3a2a10 }));
      candle.position.set(x, 5.15 + h / 2, 0); g.add(candle);
      const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      f.position.set(x, 5.15 + h + 0.22, 0); f.scale.set(0.32, 0.6, 1); g.add(f);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.position.copy(f.position); halo.scale.setScalar(2.4); g.add(halo);
      flames.push({ f, halo, seed: Math.random() * 100 });
    });
    if (n % 2 === 0) { const L = new THREE.PointLight(0xffa860, 1.3, 16, 2); L.position.set(0, 6.6, 0); g.add(L); candleLights.push({ L, seed: Math.random() * 100 }); }
  });

  // dust drifting in the lamp's cone
  const DUST = coarse ? 140 : 320;
  const dustPos = new Float32Array(DUST * 3), dustSeed = [];
  for (let i = 0; i < DUST; i++) {
    const r = Math.sqrt(Math.random()) * 8, a = Math.random() * 6.28, y = 0.5 + Math.random() * 9.5;
    dustSeed.push({ r, a, y, s: Math.random() * 6.28, v: 0.05 + Math.random() * 0.12 });
  }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xffe2b0, size: 0.06, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  dust.frustumCulled = false; room.add(dust);

  // sparks: off a parry, off his coat when your round lands, off the rim when a round bounces
  const SPK = 240, spkPos = new Float32Array(SPK * 3).fill(-100), spkCol = new Float32Array(SPK * 3), spk = [];
  for (let i = 0; i < SPK; i++) spk.push({ v: new THREE.Vector3(), life: 0, max: 1, c: new THREE.Color() });
  const spkGeo = new THREE.BufferGeometry();
  spkGeo.setAttribute('position', new THREE.BufferAttribute(spkPos, 3)); spkGeo.setAttribute('color', new THREE.BufferAttribute(spkCol, 3));
  const sparkPts = new THREE.Points(spkGeo, new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparkPts.frustumCulled = false; room.add(sparkPts);
  let spkNext = 0;
  function sparks(p, color = 0xffc870, n = 14, speed = 7) {
    for (let k = 0; k < n; k++) {
      const s = spk[spkNext]; spkNext = (spkNext + 1) % SPK;
      s.p = p.clone(); s.v.set(Math.random() - 0.5, Math.random() * 0.9 - 0.1, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      s.max = s.life = 0.25 + Math.random() * 0.35; s.c.setHex(color);
    }
  }

  // ---------------- each frame ----------------
  let blue = 0, blueWant = 0;
  const warmF = new THREE.Color(0xffa860), blueF = new THREE.Color(0x4fc6ff), lampWarm = new THREE.Color(0xffd8a0), lampCold = new THREE.Color(0xbfe6ff);
  function tick(dt, clock) {
    // the bulb hums, and now and then it dips
    const dip = Math.sin(clock * 0.7) > 0.985 ? 0.55 + 0.45 * Math.random() : 1;
    lamp.intensity = 2.4 * dip * (0.97 + 0.03 * Math.sin(clock * 50));
    blue += (blueWant - blue) * Math.min(1, dt * 1.5);
    lamp.color.copy(lampWarm).lerp(lampCold, blue * 0.35);
    for (const fl of flames) {
      const w = 0.85 + 0.15 * Math.sin(clock * 11 + fl.seed) * Math.sin(clock * 7.3 + fl.seed * 2);
      fl.f.scale.set(0.3 * w, 0.62 * (0.8 + 0.25 * w), 1); fl.halo.material.opacity = 0.7 * w;
      fl.f.material.color.copy(warmF).lerp(blueF, blue).offsetHSL(0, 0, 0.25); fl.halo.material.color.copy(warmF).lerp(blueF, blue);
    }
    for (const c of candleLights) { c.L.intensity = 1.3 * (0.8 + 0.2 * Math.sin(clock * 13 + c.seed) * Math.sin(clock * 5.1 + c.seed)); c.L.color.copy(warmF).lerp(blueF, blue); }
    for (let i = 0; i < DUST; i++) {
      const d = dustSeed[i]; d.y += d.v * dt * 0.3; if (d.y > 10) d.y = 0.5;
      const a = d.a + clock * 0.02;
      dustPos[i * 3] = d.r * Math.sin(a) + 0.3 * Math.sin(clock * 0.3 + d.s);
      dustPos[i * 3 + 1] = d.y + 0.2 * Math.sin(clock * 0.5 + d.s);
      dustPos[i * 3 + 2] = d.r * Math.cos(a) + 0.3 * Math.cos(clock * 0.27 + d.s);
    }
    dustGeo.attributes.position.needsUpdate = true;
    for (let i = 0; i < SPK; i++) {
      const s = spk[i];
      if (s.life <= 0) { spkPos[i * 3 + 1] = -100; continue; }
      s.life -= dt; s.v.y -= 14 * dt; s.p.addScaledVector(s.v, dt);
      if (s.p.y < 0.02 && Math.hypot(s.p.x, s.p.z) < DISC) { s.p.y = 0.02; s.v.y *= -0.35; s.v.x *= 0.6; s.v.z *= 0.6; }
      const k = Math.max(0, s.life / s.max);
      spkPos[i * 3] = s.p.x; spkPos[i * 3 + 1] = s.p.y; spkPos[i * 3 + 2] = s.p.z;
      spkCol[i * 3] = s.c.r * k; spkCol[i * 3 + 1] = s.c.g * k; spkCol[i * 3 + 2] = s.c.b * k;
    }
    spkGeo.attributes.position.needsUpdate = true; spkGeo.attributes.color.needsUpdate = true;
  }
  // phase 6: the room goes cold, the candles burn the blue of his runes
  function phase(n) { blueWant = n >= 6 ? 1 : 0; }
  return { tick, sparks, phase, lamp };
}
