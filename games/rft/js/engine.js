// Render's File Tycoon: the engine (the logic recode, Dec 2026). Every rule of the game lives here and nowhere else:
// no page code, so the game runs it in the browser and the RendConomy bot runs the very same file to check
// cash-outs. Time moves in fixed steps (pace.step seconds), so a board earns the same on any screen, and the random
// numbers come from a seed kept in the game, so the bot gets the same answer the game does.
//
// The world (what a save holds):
//   { v:2, money, totalEarned, soldCount, nextId, clock, seed, temp,
//     hw:{cpu,ram,storage,nic,cooler},                     tier indices
//     nodes:{ id:{ id, defId, upgLevels:{stat:level}, x, y, ...runtime } },
//     wires:[ {fromNode, fromPort, toNode, toPort} ] }
// An input can take any number of wires (they merge); an output can feed any number of modules (files take turns
// between the ones with room; bandwidth is shared between the ones that want it).
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.RFTE = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VERSION = 2;
  const VALUE_KINDS = ['scanner', 'metadata', 'decoder', 'encryptor'];   // each adds its bonus once per file

  /* ── DATA ── data/rft.json, made ready once */
  function prepare(raw) {
    const D = { raw, pace: raw.pace, files: raw.files, hw: raw.hardware, procCpu: raw.procCpu, procHeat: raw.procHeat,
      modules: raw.modules, byId: {}, index: {}, market: raw.market, retired: raw.retired || {} };
    raw.modules.forEach((m, i) => { D.byId[m.id] = m; D.index[m.id] = i; });
    D.typeTicker = {};
    Object.keys(raw.market.tickers).forEach(t => raw.market.tickers[t].types.forEach(ty => { D.typeTicker[ty] = t; }));
    D.hwKeys = ['cpu', 'ram', 'storage', 'nic', 'cooler'];
    return D;
  }

  /** A module's stat at its upgrade level (or the module's own value, or the fallback). */
  function stat(D, n, name, fallback) {
    const def = D.byId[n.defId];
    const u = def && def.upgrades && def.upgrades.find(x => x.stat === name);
    if (u) { const l = (n.upgLevels && n.upgLevels[name]) | 0; return l <= 0 ? u.base : u.levels[Math.min(l, u.levels.length) - 1]; }
    if (def && def[name] != null) return def[name];
    return fallback;
  }
  /** The heat a processor gives off while it runs. Speed upgrades overclock it: it runs hotter, by
   *  (its base time ÷ its time now) to the power pace.overclockHeat (0 = no extra heat). */
  function heatOf(D, n) {
    const def = D.byId[n.defId], h = (def && D.procHeat[def.procType]) || 0;
    if (!h || !D.pace.overclockHeat || !def.procTime) return h;
    return h * Math.pow(def.procTime / stat(D, n, 'procTime', def.procTime), D.pace.overclockHeat);
  }
  const tier = (D, W, k) => D.hw[k].tiers[(W.hw && W.hw[k]) | 0];
  /** Sales go over your connection: a faster network card sells faster (WiFi 5 = 1×). */
  const netFactor = (D, W) => Math.max(1, Math.sqrt(tier(D, W, 'nic').maxBwMBs / 62));

  /* ── RANDOM: mulberry32, its state kept in the world ── */
  function rand(W) {
    let t = (W.seed = (W.seed + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /* ── PRICES ── */
  /** What a new copy of a module costs: the first `free` copies cost nothing, every copy after the first costs
   *  `growth` times more than the one before. */
  function priceOf(D, defId, owned) {
    const def = D.byId[defId]; if (!def) return Infinity;
    const free = def.free | 0;
    if (owned < free) return 0;
    return Math.round((def.cost || 0) * Math.pow(D.pace.growth, owned - free));
  }
  function countOf(W, defId) { let c = 0; for (const id in W.nodes) if (W.nodes[id].defId === defId) c++; return c; }
  /** What a module's upgrades cost so far. */
  function upgradesSpent(D, n) {
    const def = D.byId[n.defId]; let s = 0;
    (def && def.upgrades || []).forEach(u => { const l = Math.min((n.upgLevels && n.upgLevels[u.stat]) | 0, u.levels.length); for (let i = 0; i < l; i++) s += u.costs[i]; });
    return s;
  }
  /** Everything on the board and in the case, at what it cost to buy in order. */
  function cost(D, W) {
    let s = 0; const seen = {};
    D.hwKeys.forEach(k => { const t = (W.hw && W.hw[k]) | 0; for (let i = 0; i <= t; i++) s += D.hw[k].tiers[i].cost; });
    Object.keys(W.nodes).sort(byNum).forEach(id => {
      const n = W.nodes[id]; seen[n.defId] = (seen[n.defId] || 0);
      s += priceOf(D, n.defId, seen[n.defId]++) + upgradesSpent(D, n);
    });
    return s;
  }
  const byNum = (a, b) => (parseInt(a.slice(1), 10) || 0) - (parseInt(b.slice(1), 10) || 0) || (a < b ? -1 : a > b ? 1 : 0);

  /* ── PORTS ── */
  const insOf = (D, n) => (D.byId[n.defId] || {}).inputs || [];
  const outsOf = (D, n) => (D.byId[n.defId] || {}).outputs || [];
  /** Can this wire exist? (both ends, matching kinds, not into itself) */
  function wireOk(D, W, w) {
    const a = W.nodes[w.fromNode], b = W.nodes[w.toNode];
    if (!a || !b || a === b) return false;
    const o = outsOf(D, a)[w.fromPort], i = insOf(D, b)[w.toPort];
    return !!o && o === i;
  }

  /* ── TOPOLOGY: who feeds whom, worked out again whenever the wiring changes ── */
  function topo(D, W) {
    const T = W._topo;
    let count = 0; for (const k in W.nodes) count++;   // eslint-disable-line no-unused-vars
    if (T && T.wires === W.wires && T.wlen === W.wires.length && T.count === count && T.ids.every(id => W.nodes[id])) return T;
    let sig = '';
    for (const w of W.wires) sig += w.fromNode + '.' + w.fromPort + '>' + w.toNode + '.' + w.toPort + ';';
    sig += '|' + count;
    if (T && T.sig === sig && T.ids.every(id => W.nodes[id])) { T.wires = W.wires; T.wlen = W.wires.length; return T; }
    const ids = Object.keys(W.nodes).sort(byNum);
    const out = {}, inn = {};
    ids.forEach(id => { out[id] = []; inn[id] = []; });
    W.wires.forEach(w => {
      if (!wireOk(D, W, w)) return;
      (out[w.fromNode][w.fromPort] = out[w.fromNode][w.fromPort] || []).push(w);
      (inn[w.toNode][w.toPort] = inn[w.toNode][w.toPort] || []).push(w);
    });
    const nt = { sig, ids, out, inn, wires: W.wires, wlen: W.wires.length, count };
    Object.defineProperty(W, '_topo', { value: nt, writable: true, configurable: true, enumerable: false });
    return nt;
  }

  /* ── FILES ── */
  function capOf(D, n) {
    const k = (D.byId[n.defId] || {}).kind;
    if (k === 'buffer') return stat(D, n, 'bufSize', 8);
    return D.pace.queueCap;
  }
  const hasRoom = (D, n) => (n.queue ? n.queue.length : 0) < capOf(D, n);
  /** Hands a file on through one output: to the next module wired there that has room, taking turns.
   *  False if none has room (or nothing is wired): the file stays where it is. */
  function emit(D, W, T, id, port, file) {
    const ws = T.out[id][port];
    if (!ws || !ws.length) return false;
    const n = W.nodes[id]; n.rr = n.rr || [];
    const start = (n.rr[port] | 0) % ws.length;
    for (let k = 0; k < ws.length; k++) {
      const w = ws[(start + k) % ws.length], to = W.nodes[w.toNode];
      if (!hasRoom(D, to)) continue;
      (to.queue = to.queue || []).push(file);
      n.rr[port] = (start + k + 1) % ws.length;
      w._active = true;
      return true;
    }
    return false;
  }
  const wired = (T, id, port) => !!(T.out[id][port] && T.out[id][port].length);
  /** Would at least one module wired to this output take a file now? */
  function canEmit(D, W, T, id, port) {
    const ws = T.out[id][port]; if (!ws) return false;
    for (const w of ws) if (hasRoom(D, W.nodes[w.toNode])) return true;
    return false;
  }
  const fileMB = f => (f && f.sizeMB) || 0;

  /** Max-min fair share: everyone gets up to what they ask for; what's left is split among those wanting more. */
  function fairShare(total, demands) {
    const out = demands.map(() => 0), order = demands.map((d, i) => i).sort((a, b) => demands[a] - demands[b]);
    let left = Math.max(0, total), n = order.length;
    for (const i of order) { const g = Math.min(demands[i], left / n); out[i] = g; left -= g; n--; }
    return out;
  }

  /* ── A NEW WORLD ── */
  function world(D, seed) {
    return { v: VERSION, money: D.pace.startMoney, totalEarned: 0, soldCount: 0, nextId: 1, clock: 0,
      seed: (seed == null ? 20261209 : seed) | 0, temp: D.pace.ambientC, hw: { cpu: 0, ram: 0, storage: 0, nic: 0, cooler: 0 }, nodes: {}, wires: [] };
  }
  /** Puts a module on the board (no paying: the caller does that). */
  function addNode(W, defId, x, y) {
    const id = 'n' + (W.nextId++);
    W.nodes[id] = { id, defId, x: x || 0, y: y || 0, upgLevels: {}, queue: [] };
    return id;
  }

  /* ── THE STEP: everything that happens in `dt` seconds. ctx (all optional):
       market(type, defId) → price multiplier for a sale;  onSale(file, paid, node);  onBounty(file, paid, node)
     Returns what was earned in the step. ── */
  function step(D, W, dt, ctx) {
    ctx = ctx || {};
    const P = D.pace, T = topo(D, W), ids = T.ids, N = W.nodes;
    const mkt = ctx.market || (() => 1);
    let earned = 0;
    const pay = (v) => { W.money += v; W.totalEarned += v; earned += v; };
    W.clock += dt;

    // ---- the PC: what's in use at the start of the step
    const cpuCap = tier(D, W, 'cpu').cpuCap, ramCap = tier(D, W, 'ram').ramGB * 1024, diskCap = tier(D, W, 'storage').capGB * 1024;
    const diskRW = tier(D, W, 'storage').rwMBs, nic = tier(D, W, 'nic').maxBwMBs;
    let cpu = 0, heat = 0, ram = 0, disk = 0;
    for (const id of ids) {
      const n = N[id], def = D.byId[n.defId]; if (!def) continue;
      if (n.queue) for (const f of n.queue) disk += fileMB(f);
      if (def.kind === 'processor' && n.job) { disk += fileMB(n.job); if (n.progress < 1) { cpu += D.procCpu[def.procType] || 0; heat += heatOf(D, n); } }
      if (def.kind === 'downloader' && n.slots) { const fd = D.files[def.fileType]; for (const s of n.slots) if (s) { ram += fd.ramMB; disk += s.done ? fd.sizeMB : s.mb; } }
      if (def.kind === 'uploader' && n.threads) for (const t of n.threads) if (t) disk += fileMB(t.file);
      if (n.held) disk += fileMB(n.held);
    }
    // heat: the temperature heads for ambient + heat × the cooler's factor; above throttleC processors slow down
    const cool = tier(D, W, 'cooler').cool;
    const target = P.ambientC + heat * cool;
    W.temp = (W.temp == null ? P.ambientC : W.temp) + (target - (W.temp == null ? P.ambientC : W.temp)) * (1 - Math.exp(-dt / P.heatTau));
    const throttle = W.temp <= P.throttleC ? 1 : Math.max(0.2, 1 - 0.8 * (W.temp - P.throttleC) / (P.maxC - P.throttleC));

    // ---- bandwidth: links → downloaders (download) and → uploaders (upload), shared by who wants it
    const want = id => {
      const n = N[id], def = D.byId[n.defId];
      if (def.kind === 'downloader') {
        const sl = stat(D, n, 'slots', 1), s = n.slots || [], fd = D.files[def.fileType];
        const roomForMore = ramCap - ram >= fd.ramMB && diskCap - disk >= fd.sizeMB;
        for (let i = 0; i < sl; i++) if (s[i] ? !s[i].done : roomForMore) return Infinity;
        return 0;
      }
      if (def.kind === 'uploader') return (n.threads && n.threads.some(t => t && t.p < 1)) || (n.queue && n.queue.length) ? Infinity : 0;
      return 0;
    };
    const dlIn = {}, ulIn = {};
    for (const id of ids) {
      const n = N[id], def = D.byId[n.defId]; if (!def || def.kind !== 'link') continue;
      const dl = stat(D, n, 'dlSpeed', 10), ul = stat(D, n, 'ulSpeed', 1);
      n.dlUse = 0; n.ulUse = 0;
      [[0, dl, dlIn], [1, ul, ulIn]].forEach(([port, total, into]) => {
        const ws = T.out[id][port] || [];
        if (!ws.length) return;
        const share = fairShare(total, ws.map(w => want(w.toNode)));
        ws.forEach((w, i) => { if (share[i] > 0) { into[w.toNode] = (into[w.toNode] || 0) + share[i]; w._active = true; } });
      });
    }
    // uploaders: their line is what's wired in, capped by their threads
    const upLine = {};
    for (const id of ids) {
      const n = N[id], def = D.byId[n.defId]; if (!def || def.kind !== 'uploader') continue;
      upLine[id] = Math.min(ulIn[id] || 0, stat(D, n, 'threads', 1) * P.threadCap);
    }
    // the network card caps downloading and uploading; the disk's read/write speed is shared by both
    let dlSum = 0, ulSum = 0;
    for (const k in dlIn) dlSum += dlIn[k];
    for (const k in upLine) ulSum += upLine[k];
    let dlScale = dlSum > nic ? nic / dlSum : 1, ulScale = ulSum > nic ? nic / ulSum : 1;
    const both = dlSum * dlScale + ulSum * ulScale;
    if (both > diskRW) { dlScale *= diskRW / both; ulScale *= diskRW / both; }

    // ---- downloaders
    let ramLeft = ramCap - ram, diskLeft = diskCap - disk;
    for (const id of ids) {
      const n = N[id], def = D.byId[n.defId]; if (!def || def.kind !== 'downloader') continue;
      const fd = D.files[def.fileType], sl = stat(D, n, 'slots', 1);
      n.slots = (n.slots || []).slice(0, sl); while (n.slots.length < sl) n.slots.push(null);
      const bw = (dlIn[id] || 0) * dlScale;
      n.speed = bw; n.why = '';
      // hand finished files on first (they free their slot)
      for (let i = 0; i < sl; i++) { const s = n.slots[i]; if (s && s.done) { if (emit(D, W, T, id, 0, s.file)) { n.slots[i] = null; ramLeft += fd.ramMB; diskLeft += fd.sizeMB; } } }
      if (bw <= 0) { n.st = n.slots.some(s => s) ? 'waiting' : 'idle'; n.why = n.slots.some(s => s && s.done) ? 'Next module full' : 'No bandwidth'; continue; }
      let t = dt, guard = 0;
      while (t > 1e-9 && guard++ < 400) {
        // start every free slot there's RAM and disk for
        for (let i = 0; i < sl; i++) if (!n.slots[i]) {
          if (ramLeft < fd.ramMB) { n.why = 'RAM full'; break; }
          if (diskLeft < fd.sizeMB) { n.why = 'Disk full'; break; }
          n.slots[i] = { mb: 0 }; ramLeft -= fd.ramMB;
        }
        const busy = n.slots.filter(s => s && !s.done);
        if (!busy.length) break;
        const per = bw / busy.length;
        // run until the first slot finishes (or the step ends)
        let first = Infinity; for (const s of busy) first = Math.min(first, (fd.sizeMB - s.mb) / per);
        const run = Math.min(t, first);
        for (const s of busy) { s.mb = Math.min(fd.sizeMB, s.mb + per * run); diskLeft -= per * run; if (s.mb >= fd.sizeMB - 1e-9) { s.done = true; s.file = makeFile(D, W, def); } }
        t -= run;
        let handed = false;
        for (let i = 0; i < sl; i++) { const s = n.slots[i]; if (s && s.done) { if (emit(D, W, T, id, 0, s.file)) { n.slots[i] = null; ramLeft += fd.ramMB; diskLeft += fd.sizeMB; handed = true; } } }
        if (!handed && n.slots.every(s => s && s.done)) { n.why = 'Next module full'; break; }
      }
      const done = n.slots.filter(s => s && s.done).length, any = n.slots.some(s => s);
      n.st = done && done === n.slots.filter(Boolean).length ? 'waiting' : any ? 'active' : n.why ? 'waiting' : 'idle';
    }

    // ---- processors: a job starts only with CPU room for it; heat slows every job down
    for (const id of ids) {
      const n = N[id], def = D.byId[n.defId]; if (!def || def.kind !== 'processor') continue;
      n.queue = n.queue || []; n.why = '';
      const need = D.procCpu[def.procType] || 0, pt = stat(D, n, 'procTime', 1) / throttle;
      if (n.job && n.progress < 1) cpu -= need;   // counted again below while it runs
      let t = dt, guard = 0;
      while (guard++ < 400) {
        if (!n.job) {
          if (!n.queue.length) break;
          if (cpu + need > cpuCap) { n.why = 'CPU full'; break; }
          n.job = n.queue.shift(); n.progress = 0;
        }
        if (n.progress < 1) {
          if (t <= 1e-9) break;
          const left = (1 - n.progress) * pt;
          if (t >= left) { t -= left; n.progress = 1; } else { n.progress += t / pt; t = 0; }
        }
        if (n.progress >= 1) {
          if (!n.jobDone) { finishJob(D, n, def); n.jobDone = true; }
          if (emit(D, W, T, id, 0, n.job)) { n.job = null; n.jobDone = false; n.progress = 0; }
          else { n.why = 'Next module full'; break; }
        }
      }
      if (n.job && n.progress < 1) cpu += need;
      n.st = n.job ? (n.progress >= 1 ? 'waiting' : 'active') : n.why ? 'waiting' : n.queue.length ? 'active' : 'idle';
      if (throttle < 1 && n.st === 'active') n.why = 'Too hot: slowed down';
    }

    // ---- the modules that route and hold files
    for (const id of ids) {
      const n = N[id], def = D.byId[n.defId]; if (!def) continue;
      const k = def.kind; n.queue = n.queue || [];
      if (k === 'buffer' || k === 'priority') {
        if (k === 'priority' && n.queue.length > 1) n.queue.sort((a, b) => b.value - a.value);
        while (n.queue.length && emit(D, W, T, id, 0, n.queue[0])) n.queue.shift();
        n.st = !n.queue.length ? 'idle' : n.queue.length >= capOf(D, n) ? 'waiting' : 'active';
        n.why = n.queue.length && !canEmit(D, W, T, id, 0) ? 'Next module full' : '';
      } else if (k === 'scheduler') {
        // while the CPU is busier than the threshold, files take the bypass (output 2)
        const busy = cpu / cpuCap * 100 >= stat(D, n, 'schedThresh', 90);
        n.bypass = busy;
        while (n.queue.length) {
          const pref = busy ? 1 : 0, alt = 1 - pref;
          if (emit(D, W, T, id, pref, n.queue[0]) || (!wired(T, id, pref) && emit(D, W, T, id, alt, n.queue[0]))) n.queue.shift(); else break;
        }
        n.st = n.queue.length ? 'waiting' : 'idle';
      } else if (k === 'sorter' || k === 'honeypot' || k === 'backup') {
        // one file at a time, each taking its own time
        const each = k === 'sorter' ? stat(D, n, 'sortTime', 0.4) : k === 'honeypot' ? stat(D, n, 'trapTime', 0.5) : stat(D, n, 'recoverTime', 2);
        n.timer = (n.timer || 0) + dt; n.why = '';
        let guard = 0;
        while (n.queue.length && n.timer >= each && guard++ < 400) {
          const f = n.queue[0];
          if (k === 'honeypot' && f.corrupt) {
            n.queue.shift(); n.timer -= each;
            const v = Math.round(f.value * stat(D, n, 'bounty', 0.4) * 100) / 100;
            pay(v); n.trapped = (n.trapped || 0) + 1; n.lastBounty = v;
            if (ctx.onBounty) ctx.onBounty(f, v, n);
            continue;
          }
          if (k === 'backup') f.corrupt = false;
          let port = 0;
          if (k === 'sorter') { const big = f.sizeMB >= stat(D, n, 'cutoffMB', 5) ? 1 : 0; port = wired(T, id, big) ? big : 1 - big; n.lastPort = port; }
          if (emit(D, W, T, id, port, f)) { n.queue.shift(); n.timer -= each; } else { n.why = 'Next module full'; break; }
        }
        if (!n.queue.length) n.timer = Math.min(n.timer, each);
        n.st = n.queue.length ? (n.why ? 'waiting' : 'active') : 'idle';
      } else if (k === 'mirror') {
        // copies each file to both outputs (once per file: a copy isn't mirrored again)
        const mm = stat(D, n, 'mirrorMult', 0.6);
        while (n.queue.length) {
          const f = n.queue[0];
          if ((f.tags || []).includes('mirror')) { if (emit(D, W, T, id, 0, f) || emit(D, W, T, id, 1, f)) { n.queue.shift(); continue; } break; }
          const ports = [0, 1].filter(p => wired(T, id, p));
          if (!ports.length || !ports.every(p => canEmit(D, W, T, id, p))) break;
          n.queue.shift();
          ports.forEach(p => emit(D, W, T, id, p, { ...f, value: f.value * mm, tags: (f.tags || []).concat('mirror') }));
        }
        n.st = n.queue.length ? 'waiting' : 'idle';
      } else if (k === 'seeder') {
        // keeps a copy of each file it passes (once per file) and earns from it for seedLife seconds
        n.seeds = n.seeds || [];
        const slots = stat(D, n, 'seedSlots', 10);
        while (n.queue.length) {
          let f = n.queue[0];
          if (!f.corrupt && !(f.tags || []).includes('seeded')) {
            n.seeds.push({ type: f.type, val: f.value, at: W.clock });
            f = { ...f, tags: (f.tags || []).concat('seeded') };
          }
          if (!wired(T, id, 0) || emit(D, W, T, id, 0, f)) n.queue.shift(); else { n.queue[0] = f; break; }
        }
        while (n.seeds.length > slots) n.seeds.shift();
        while (n.seeds.length && W.clock - n.seeds[0].at > P.seedLife) n.seeds.shift();
        const rate = stat(D, n, 'seedRate', 1) / 100 / 60;   // seedRate: % of the file's value a minute
        let ps = 0; for (const sd of n.seeds) ps += sd.val * rate * mkt(sd.type, n.defId);
        n.seedPs = ps; n.seedAcc = (n.seedAcc || 0) + ps * dt;
        if (n.seedAcc >= 0.01) { const v = Math.floor(n.seedAcc * 100) / 100; n.seedAcc -= v; pay(v); }
        n.st = n.seeds.length ? 'active' : 'idle';
      }
    }

    // ---- uploaders: their line is shared by their threads; a thread pushes at most threadCap
    for (const id of ids) {
      const n = N[id], def = D.byId[n.defId]; if (!def || def.kind !== 'uploader') continue;
      const th = stat(D, n, 'threads', 1);
      n.threads = (n.threads || []).slice(0, th); while (n.threads.length < th) n.threads.push(null);
      const line = (upLine[id] || 0) * ulScale;
      n.why = ''; let used = 0, t = dt, guard = 0;
      for (let i = 0; i < th; i++) { const x = n.threads[i]; if (x && x.p >= 1 && emit(D, W, T, id, 0, x.file)) n.threads[i] = null; }
      while (t > 1e-9 && guard++ < 400) {
        for (let i = 0; i < th; i++) if (!n.threads[i] && n.queue.length) n.threads[i] = { file: n.queue.shift(), p: 0 };
        const busy = n.threads.filter(x => x && x.p < 1);
        if (!busy.length) break;
        if (line <= 0) { n.why = 'No upload bandwidth'; break; }
        const per = Math.min(P.threadCap, line / busy.length);
        let first = Infinity; for (const x of busy) first = Math.min(first, (1 - x.p) * Math.max(1e-6, x.file.sizeMB) / per);
        const run = Math.min(t, first);
        for (const x of busy) { x.p = Math.min(1, x.p + per * run / Math.max(1e-6, x.file.sizeMB)); if (x.p > 1 - 1e-9) x.p = 1; }
        used += per * busy.length * run; t -= run;
        let handed = false;
        for (let i = 0; i < th; i++) { const x = n.threads[i]; if (x && x.p >= 1) { if (emit(D, W, T, id, 0, x.file)) { n.threads[i] = null; handed = true; } } }
        if (!handed && n.threads.every(x => !x || x.p >= 1) && n.threads.some(x => x)) { n.why = 'Next module full'; break; }
      }
      n.speed = used / dt;
      const any = n.threads.some(x => x);
      n.st = any ? (n.threads.some(x => x && x.p < 1) && line > 0 ? 'uploading' : 'waiting') : n.queue.length ? 'waiting' : 'idle';
    }

    // ---- sellers
    const net = netFactor(D, W);
    for (const id of ids) {
      const n = N[id], def = D.byId[n.defId]; if (!def || def.kind !== 'seller') continue;
      n.queue = n.queue || [];
      const delay = stat(D, n, 'sellDelay', 1.5) / net;
      n.timer = (n.timer || 0) + dt;
      let guard = 0;
      while (n.queue.length && n.timer >= delay && guard++ < 1000) {
        n.timer -= delay;
        const f = n.queue.shift();
        let v = f.value * stat(D, n, 'sellMult', 1) * mkt(f.type, n.defId);
        if (f.corrupt) v *= P.corruptValue;
        v *= 1 - stat(D, n, 'commission', 20) / 100;
        v = Math.round(v * 100) / 100;
        pay(v); W.soldCount++; n.lastSell = v;
        if (ctx.onSale) ctx.onSale(f, v, n);
      }
      if (!n.queue.length) n.timer = Math.min(n.timer, delay);
      n.delay = delay;
      n.st = n.queue.length ? 'active' : 'idle';
    }

    W.pc = { cpu, cpuCap, ram: (ramCap - ramLeft) / 1024, ramCap: ramCap / 1024, disk: Math.max(0, diskCap - diskLeft) / 1024, diskCap: diskCap / 1024,
      temp: W.temp, throttle, dl: dlSum * dlScale, ul: ulSum * ulScale, nic, diskRW };
    return earned;
  }

  function makeFile(D, W, def) {
    const fd = D.files[def.fileType];
    return { type: def.fileType, sizeMB: fd.sizeMB, value: Math.round(fd.baseVal * (0.85 + rand(W) * 0.3) * 100) / 100,
      corrupt: rand(W) < D.pace.corrupt, tags: [] };
  }
  function finishJob(D, n, def) {
    const f = n.job, kind = def.procType;
    f.tags = f.tags || [];
    if (VALUE_KINDS.includes(kind) && !f.tags.includes(kind)) f.value = f.value * (1 + stat(D, n, 'valBonus', 0) / 100);
    if (kind === 'antivirus') f.corrupt = false;
    if (kind === 'compressor') f.sizeMB = f.sizeMB * (1 - stat(D, n, 'compRatio', 50) / 100);
    if (!f.tags.includes(kind)) f.tags.push(kind);
  }

  /* ── WHAT A BOARD EARNS: runs a copy of the board from empty and measures its income. The game uses it for time
     away, the bot to check a cash-out. opts: warm (s), measure (s), market(type, defId), seed ── */
  function rate(D, W, opts) {
    opts = opts || {};
    const S = layoutOf(W);
    S.seed = opts.seed == null ? 7 : opts.seed;
    const dt = D.pace.step, warm = opts.warm == null ? 120 : opts.warm, measure = opts.measure == null ? 480 : opts.measure;
    const ctx = { market: opts.market };
    for (let t = 0; t < warm; t += dt) step(D, S, dt, ctx);
    const e0 = S.totalEarned;
    for (let t = 0; t < measure; t += dt) step(D, S, dt, ctx);
    return (S.totalEarned - e0) / measure;
  }
  /** Just the board: modules, upgrades, wires and hardware, with nothing running. */
  function layoutOf(W) {
    const S = { v: VERSION, money: 0, totalEarned: 0, soldCount: 0, nextId: W.nextId || 1, clock: 0, seed: 1, temp: null,
      hw: Object.assign({ cpu: 0, ram: 0, storage: 0, nic: 0, cooler: 0 }, W.hw), nodes: {}, wires: [] };
    for (const id in W.nodes) { const n = W.nodes[id]; S.nodes[id] = { id, defId: n.defId, upgLevels: Object.assign({}, n.upgLevels), queue: [] }; }
    S.wires = W.wires.map(w => ({ fromNode: w.fromNode, fromPort: w.fromPort, toNode: w.toNode, toPort: w.toPort }));
    return S;
  }

  /* ── THE BOARD AS A SHORT STRING (what a cash-out sends; the bot reads it back with unpack)
       h=<5 tier digits>;m=<module index>:<upgrade levels as digits>,...;w=<from#>.<port>.<to#>.<port>,...
     Modules are numbered in board order. ── */
  function pack(D, W) {
    const ids = Object.keys(W.nodes).sort(byNum), num = {};
    ids.forEach((id, i) => { num[id] = i; });
    const m = ids.map(id => { const n = W.nodes[id], def = D.byId[n.defId]; return D.index[n.defId].toString(36) + ':' + (def.upgrades || []).map(u => Math.min(9, (n.upgLevels[u.stat] | 0))).join(''); });
    const w = W.wires.filter(x => num[x.fromNode] != null && num[x.toNode] != null).map(x => num[x.fromNode].toString(36) + '.' + x.fromPort + '.' + num[x.toNode].toString(36) + '.' + x.toPort);
    return 'h=' + D.hwKeys.map(k => (W.hw[k] | 0)).join('') + ';m=' + m.join(',') + ';w=' + w.join(',');
  }
  /** A packed board as a world, or null if it isn't one the game could have made. */
  function unpack(D, s) {
    if (typeof s !== 'string' || s.length > 20000) return null;
    const part = {}; s.split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) part[p.slice(0, i)] = p.slice(i + 1); });
    const W = world(D, 1);
    const h = String(part.h || '');
    if (!/^\d{5}$/.test(h)) return null;
    for (let i = 0; i < 5; i++) { const k = D.hwKeys[i], t = +h[i]; if (t >= D.hw[k].tiers.length) return null; W.hw[k] = t; }
    const mods = part.m ? part.m.split(',') : [];
    if (mods.length > 600) return null;
    for (const x of mods) {
      const [di, lv = ''] = x.split(':'); const def = D.modules[parseInt(di, 36)];
      if (!def || !/^\d*$/.test(lv)) return null;
      const id = addNode(W, def.id);
      const ups = def.upgrades || [];
      if (lv.length > ups.length) return null;
      for (let i = 0; i < lv.length; i++) { const l = +lv[i]; if (l > ups[i].levels.length) return null; if (l) W.nodes[id].upgLevels[ups[i].stat] = l; }
    }
    const wires = part.w ? part.w.split(',') : [];
    if (wires.length > 2000) return null;
    const seen = new Set();
    for (const x of wires) {
      const p = x.split('.'); if (p.length !== 4) return null;
      const w = { fromNode: 'n' + (parseInt(p[0], 36) + 1), fromPort: +p[1], toNode: 'n' + (parseInt(p[2], 36) + 1), toPort: +p[3] };
      if (!wireOk(D, W, w)) return null;
      const key = x; if (seen.has(key)) continue; seen.add(key);
      W.wires.push(w);
    }
    return W;
  }

  /* ── OLD SAVES (v1, before the recode): removed modules are wired around and refunded ── */
  function migrate(D, d) {
    if (!d || d.v !== 1) return d;
    const W = world(D, (Date.now() & 0x7fffffff));
    W.money = +d.money || 0; W.totalEarned = +d.totalEarned || 0; W.soldCount = +d.soldCount || 0; W.nextId = +d.nextId || 1;
    D.hwKeys.forEach(k => { const t = d.HW && d.HW[k]; if (Number.isInteger(t) && t >= 0 && t < D.hw[k].tiers.length) W.hw[k] = t; });
    const old = {}; (d.nodes || []).forEach(n => { old[n.id] = n; });
    const wires = (d.wires || []).filter(w => old[w.fromNode] && old[w.toNode]).map(w => ({ ...w }));
    let refund = 0; const gone = [];
    // the Network Binder fed an Uploader: its files and its upload go straight to that Uploader now
    Object.values(old).filter(n => n.defId === 'network_binder').forEach(b => {
      const ups = wires.filter(w => w.fromNode === b.id).map(w => w.toNode);
      wires.filter(w => w.toNode === b.id).forEach(w => ups.forEach(u => wires.push({ fromNode: w.fromNode, fromPort: w.fromPort, toNode: u, toPort: w.toPort === 1 ? 1 : 0 })));
    });
    // the rest pass what came in straight on to what they fed
    const bypass = { link_aggregator: 1, bandwidth_amp: 1, splitter: 1, ssd_cache: 1, ram_disk: 1 };
    Object.values(old).filter(n => bypass[n.defId]).forEach(x => {
      const ins = wires.filter(w => w.toNode === x.id), outs = wires.filter(w => w.fromNode === x.id);
      ins.forEach(i => outs.forEach(o => {
        // an aggregator's upload went out of its second output
        if (x.defId === 'link_aggregator') { wires.push({ fromNode: i.fromNode, fromPort: o.fromPort, toNode: o.toNode, toPort: o.toPort }); return; }
        wires.push({ fromNode: i.fromNode, fromPort: i.fromPort, toNode: o.toNode, toPort: o.toPort });
      }));
    });
    Object.values(old).forEach(n => {
      const r = D.retired[n.defId];
      if (r) {
        refund += r.cost || 0;
        Object.keys(n.upgLevels || {}).forEach(st => { const c = (r.upgrades || {})[st] || []; for (let i = 0; i < Math.min(n.upgLevels[st] | 0, c.length); i++) refund += c[i]; });
        gone.push(n.defId); return;
      }
      if (!D.byId[n.defId]) return;
      W.nodes[n.id] = { id: n.id, defId: n.defId, x: n.x, y: n.y, upgLevels: Object.assign({}, n.upgLevels), queue: [] };
      if (Array.isArray(n.seeds)) W.nodes[n.id].seeds = n.seeds.slice(-200).map(s => ({ type: s.type, val: +s.val || 0, at: 0 }));
    });
    const seen = new Set();
    W.wires = wires.filter(w => {
      if (!W.nodes[w.fromNode] || !W.nodes[w.toNode]) return false;
      const key = w.fromNode + '.' + w.fromPort + '>' + w.toNode + '.' + w.toPort;
      if (seen.has(key) || !wireOk(D, W, w)) return false;
      seen.add(key); return true;
    }).map(w => ({ fromNode: w.fromNode, fromPort: w.fromPort, toNode: w.toNode, toPort: w.toPort }));
    W.money += refund;
    W.claimed = d.claimed || {};
    W.vp = d.vp;
    W.migrated = { refund, gone };
    W.rate = +d.rate || 0; W.at = +d.at || 0;
    return W;
  }

  /* ── SAVING: the world as plain data (files in flight included), and back ── */
  const KEEP = ['id', 'defId', 'x', 'y', 'upgLevels', 'queue', 'slots', 'threads', 'job', 'jobDone', 'progress', 'timer', 'seeds', 'seedAcc', 'rr', 'trapped'];
  function save(W) {
    const nodes = Object.keys(W.nodes).map(id => { const n = W.nodes[id], o = {}; KEEP.forEach(k => { if (n[k] != null) o[k] = n[k]; }); return o; });
    return { v: VERSION, money: W.money, totalEarned: W.totalEarned, soldCount: W.soldCount, nextId: W.nextId, clock: W.clock, seed: W.seed, temp: W.temp,
      hw: Object.assign({}, W.hw), nodes, wires: W.wires.map(w => ({ fromNode: w.fromNode, fromPort: w.fromPort, toNode: w.toNode, toPort: w.toPort })) };
  }
  /** A save (v2, or v1 migrated) as a world, or null if it isn't one. */
  function load(D, d) {
    if (d && d.v === 1) return migrate(D, d);
    if (!d || d.v !== VERSION || typeof d.nodes !== 'object') return null;
    const W = world(D, d.seed | 0);
    ['money', 'totalEarned', 'soldCount', 'nextId', 'clock'].forEach(k => { const v = +d[k]; if (isFinite(v) && v >= 0) W[k] = v; });
    W.nextId = Math.max(1, Math.floor(W.nextId));
    if (isFinite(+d.temp)) W.temp = +d.temp;
    D.hwKeys.forEach(k => { const t = d.hw && d.hw[k]; if (Number.isInteger(t) && t >= 0 && t < D.hw[k].tiers.length) W.hw[k] = t; });
    (Array.isArray(d.nodes) ? d.nodes : []).forEach(s => {
      if (!s || !D.byId[s.defId] || typeof s.id !== 'string') return;
      const n = { queue: [] }; KEEP.forEach(k => { if (s[k] != null) n[k] = s[k]; });
      n.upgLevels = Object.assign({}, s.upgLevels); n.queue = Array.isArray(s.queue) ? s.queue.slice(0, 500) : [];
      W.nodes[s.id] = n;
    });
    W.wires = (Array.isArray(d.wires) ? d.wires : []).filter(w => w && wireOk(D, W, w)).map(w => ({ fromNode: w.fromNode, fromPort: +w.fromPort, toNode: w.toNode, toPort: +w.toPort }));
    return W;
  }

  /* ── MARKET: a company's price against its starting price, on a soft curve ── */
  function marketMult(D, prices, type, defId) {
    const M = D.market;
    let tk = D.typeTicker[type], base = tk && M.tickers[tk].base;
    if (M.backstage && defId === M.backstage.module) { tk = M.backstage.ticker; base = M.backstage.base; }
    if (!prices || !tk || !(prices[tk] > 0)) return 1;
    return Math.min(M.max, Math.max(M.min, Math.sqrt(prices[tk] / base)));
  }

  return { VERSION, prepare, stat, heatOf, tier, netFactor, priceOf, countOf, upgradesSpent, cost, wireOk, topo, capOf, world, addNode,
    step, rate, layoutOf, pack, unpack, migrate, save, load, marketMult, fairShare };
});
