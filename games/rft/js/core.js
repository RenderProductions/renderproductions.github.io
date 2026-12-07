// Render's File Tycoon: the rules every part shares: hardware, pacing, capacity and bandwidth, file and module
// definitions (loaded from data/rft.json by boot.js), and number formats.
const CELL=44;

let hoveredNodeId = null;

/* ── PC HARDWARE CONFIG ── */
const HW_SLOTS = RFT_DATA.hardware;

// current HW tier indices
const HW = {cpu:0, ram:0, storage:0, nic:0, cooler:0};

function hwGet(slot){ return HW_SLOTS[slot].tiers[HW[slot]]; }

/* ── PACING & LIMITS (tune the whole game's speed here) ──
   THE PER-SECOND RULE: every speed is in MB/s and every time follows from it.
     time = size / speed. A link's speed is shared between everything it feeds,
     a downloader's speed is shared between its slots, and an uploader's speed is
     shared between its threads. Nothing gets bandwidth for free.
   proc:       slows every processor's job time (applied once to the numbers shown)
   sell:       slows every seller's delay between sales (applied once to the numbers shown)
   threadCap:  the most one upload thread can push (MB/s); more threads use more of the line
   queueCap:   how many files an ordinary node holds before it blocks the node feeding it
   Hard limits: a node that can't hand its file on, can't start a job, or has no
   RAM/disk/CPU/cooling headroom simply stops and waits until room frees up. */
const PACE = RFT_DATA.pace;
const PC_LOCK={thermal:false};

function capOf(n){
  const def=MODULE_DEFS.find(d=>d.id===n.defId);
  if(!def)return PACE.queueCap;
  if(n.defId==='network_binder')return (nodeStat(n,'queueSize')||5)*Math.max(1,nodeStat(n,'fileInputs')||1);
  if(def.isBuffer)return nodeStat(n,'bufSize')||8;
  if(def.isSSDCache)return nodeStat(n,'cacheSize')||20;
  return PACE.queueCap;
}
function roomIn(id,fromId){
  const n=G.nodes[id];if(!n)return true;
  const q=n.queue||[],cap=capOf(n);
  if(q.length>=cap)return false;
  // binder: every wired input gets an equal slice, so one fast downloader can't fill the whole queue
  if(n.defId==='network_binder'&&fromId){
    const srcs=new Set(G.wires.filter(w=>w.toNode===id&&w.toPort!==1).map(w=>w.fromNode));
    if(srcs.size>1){
      const slice=Math.ceil(cap/srcs.size);
      if(q.filter(f=>f._src===fromId).length>=slice)return false;
    }
  }
  return true;
}
// true when the node fed by (id, port) has room (or nothing is wired)
function outRoom(id,port,all){
  const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===port);
  if(!outs.length)return true;
  return all?outs.every(w=>roomIn(w.toNode,id)):roomIn(outs[0].toNode,id);
}

/* ── BANDWIDTH SHARING ──
   fairShare: everyone gets what they ask for, and anything left over is split
   equally among those who want more (max-min fairness). */
function fairShare(total,demands){
  const out=new Array(demands.length).fill(0);
  const order=demands.map((d,i)=>i).sort((a,b)=>demands[a]<demands[b]?-1:demands[a]>demands[b]?1:0);
  let left=Math.max(0,total),n=order.length;
  order.forEach(i=>{
    const give=Math.min(demands[i],left/n);
    out[i]=give;left-=give;n--;
  });
  return out;
}
// How much download bandwidth a node can actually use
function bwDemand(toNode){
  const n=G.nodes[toNode];if(!n)return 0;
  const def=MODULE_DEFS.find(d=>d.id===n.defId);
  return Infinity;   // a download takes whatever the link gives it
}
// Splits `total` MB/s across every wire leaving (fromId, port)
function distribute(fromId,port,total,map,byDemand){
  const outs=G.wires.filter(w=>w.fromNode===fromId&&w.fromPort===port);
  if(!outs.length||!(total>0))return;
  const shares=fairShare(total,outs.map(w=>byDemand?bwDemand(w.toNode):Infinity));
  outs.forEach((w,i)=>{const k=w.toNode+'_'+w.toPort;map[k]=(map[k]||0)+shares[i];});
}

/* ── PC RESOURCE STATE ── */
const PC = {
  cpuUsed: 0,       // % consumed by processors this tick
  ramUsedGB: 0,     // GB consumed by active downloads/buffers
  diskUsedGB: 0,    // GB of files currently "on disk" (in pipeline)
  tempC: 35,        // current temperature
};

/* ── FILE TYPES ── */
const FILE_DEFS = RFT_DATA.files;

// CPU load per processor type (%)
const PROC_CPU = RFT_DATA.procCpu;
// Heat added per active processor
const PROC_HEAT = RFT_DATA.procHeat;

function fmtSize(mb){
  if(mb<0.001)return Math.round(mb*1000000)+'B';
  if(mb<1)return Math.round(mb*1000)+'KB';
  if(mb<1000)return mb.toFixed(mb<10?1:0)+'MB';
  return (mb/1000).toFixed(2)+'GB';
}
function fmtSpeed(mbps){
  if(mbps<1)return Math.round(mbps*1000)+'KB/s';
  if(mbps<1000)return mbps.toFixed(mbps<10?1:0)+'MB/s';
  return (mbps/1000).toFixed(2)+'GB/s';
}
function fmtTime(s){
  if(s<10)return s.toFixed(1)+'s';
  if(s<60)return Math.round(s)+'s';
  const m=Math.floor(s/60);return m+'m '+Math.round(s%60)+'s';
}
function fmtMoney(n){return Math.round(n).toLocaleString()+' ⬡'}

/* ── MODULE DEFINITIONS ── */
const MODULE_DEFS = RFT_DATA.modules;   // data/rft.json: the bot reads the same file to check earnings

/* Apply the pacing multipliers once, to the definitions themselves, so the numbers
   on screen (node stats, upgrade screens, sidebar) are the numbers the game uses. */
(function bakePacing(){
  const r3=v=>Math.round(v*1000)/1000;
  const names={Document:'Documents',Image:'Images',Audio:'Audio',Video:'Videos',Software:'Software',Archive:'Archives',Database:'Databases',Ebook:'Ebooks'};
  MODULE_DEFS.forEach(d=>{
    if(d.procTime!=null)d.procTime=r3(d.procTime*PACE.proc);
    if(d.isSeller)d.sellDelay=r3((d.sellDelay||0.5)*PACE.sell);
    (d.upgrades||[]).forEach(u=>{
      const k=u.stat==='procTime'?PACE.proc:u.stat==='sellDelay'?PACE.sell:0;
      if(k){u.base=r3(u.base*k);u.levels=u.levels.map(v=>r3(v*k));}
    });
    if(d.fileType){
      const fd=FILE_DEFS[d.fileType];
      d.desc=names[d.fileType]+' ('+fd.sizeLabel+') · '+fd.ramMB+' MB RAM';
    }
    if(d.id==='uploader')d.desc='Uploads queued files. Line speed = min(link UL, NIC, disk), shared by all threads (max '+fmtSpeed(PACE.threadCap)+' each)';
  });
})();
