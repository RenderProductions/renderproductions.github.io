// Render's File Tycoon: the simulation: the PC's resources, the HUD, and the game loop that moves files through
// the pipeline every frame.
/* ── PC RESOURCE HELPERS ── */
function calcPCResources(){
  const cpuTier=hwGet('cpu');
  const ramTier=hwGet('ram');
  const diskTier=hwGet('storage');
  const coolerTier=hwGet('cooler');

  let cpuUsed=0;
  let ramUsedMB=0;
  let diskUsedMB=0;
  let heatGenerated=0;

  Object.values(G.nodes).forEach(n=>{
    const def=MODULE_DEFS.find(d=>d.id===n.defId);
    if(!def)return;

    // CPU & heat from processing nodes (only when active)
    if(def.procType&&n._proc&&!n._blocked){
      cpuUsed+=PROC_CPU[def.procType]||0;
      if(!PC_LOCK.thermal)heatGenerated+=PROC_HEAT[def.procType]||0;
    }

    // RAM from active downloaders
    if(def.fileType&&n.state==='active'){
      const fd=FILE_DEFS[def.fileType];
      const slots=nodeStat(n,'slots')||1;
      const activeSlots=(n._slots||[]).filter(s=>s).length;
      ramUsedMB+=fd.ramMB*activeSlots;
    }

    // RAM for RAM disk
    if(def.isRAMDisk){
      ramUsedMB+=8*1024; // 8 GB reserved
    }

    // Disk usage: files currently in all queues
    if(n.queue&&n.queue.length){
      n.queue.forEach(f=>diskUsedMB+=f.sizeMB||0);
    }
    // Also count files being processed
    if(n._proc)diskUsedMB+=(n._proc.sizeMB||0);
    // Files in upload threads
    if(n._threads)n._threads.forEach(t=>t&&(diskUsedMB+=t.file.sizeMB||0));
  });

  // Temperature: baseline 35°C, rises with heat, falls toward ambient
  const targetTemp=35+heatGenerated;
  PC.tempC=PC.tempC+(targetTemp-PC.tempC)*0.05;
  PC.tempC=Math.max(35,PC.tempC);

  return{
    cpuUsed,
    cpuCap:cpuTier.cpuCap,
    ramUsedGB:ramUsedMB/1024,
    ramCapGB:ramTier.ramGB,
    diskUsedGB:diskUsedMB/1024,
    diskCapGB:diskTier.capGB,
    tempC:PC.tempC,
    throttleC:coolerTier.throttleC,
    maxTempC:coolerTier.maxTempC,
  };
}

function barClass(pct){
  if(pct>90)return'crit';
  if(pct>70)return'warn';
  return'ok';
}

// the top bar is redrawn 10 times a second; the numbers the simulation needs are worked out every frame
const HUD_SINK={style:{},set textContent(v){},set className(v){},classList:{toggle(){},add(){},remove(){}}};
function updateHUD(){
  const r=calcPCResources();
  const now=performance.now(),drawHud=now-(updateHUD.at||0)>=100;
  if(drawHud)updateHUD.at=now;
  const $h=id=>drawHud?document.getElementById(id):HUD_SINK;

  // CPU
  const cpuPct=Math.min(100,Math.round(r.cpuUsed/r.cpuCap*100));
  $h('hud-cpu-val').textContent=Math.round(r.cpuUsed)+'%';
  $h('hud-cpu-pct').textContent=cpuPct+'%';
  $h('hud-cpu-sub').textContent=hwGet('cpu').name;
  const cpuBar=$h('hud-cpu-bar');
  cpuBar.style.width=cpuPct+'%';
  cpuBar.className='hud-bar-fill '+barClass(cpuPct);

  // RAM
  const ramPct=Math.min(100,Math.round(r.ramUsedGB/r.ramCapGB*100));
  $h('hud-ram-val').textContent=r.ramUsedGB.toFixed(1)+' / '+r.ramCapGB+' GB';
  $h('hud-ram-sub').textContent=hwGet('ram').sub;
  const ramBar=$h('hud-ram-bar');
  ramBar.style.width=ramPct+'%';
  ramBar.className='hud-bar-fill '+barClass(ramPct);

  // Disk
  const diskPct=Math.min(100,Math.round(r.diskUsedGB/r.diskCapGB*100));
  $h('hud-disk-val').textContent=r.diskUsedGB.toFixed(0)+' / '+r.diskCapGB+' GB';
  $h('hud-disk-sub').textContent=hwGet('storage').name.split(' ').slice(-2).join(' ');
  const diskBar=$h('hud-disk-bar');
  diskBar.style.width=diskPct+'%';
  diskBar.className='hud-bar-fill '+barClass(diskPct);

  // Temperature
  const tempPct=Math.min(100,Math.round((r.tempC-35)/(r.maxTempC-35)*100));
  $h('hud-temp-val').textContent=Math.round(r.tempC)+'°C';
  const cooler=hwGet('cooler');
  const isThrottling=r.tempC>=r.throttleC;
  $h('hud-temp-sub').textContent=PC_LOCK.thermal?'⚠ Overheated · processors paused':cooler.name;
  const tempBar=$h('hud-temp-bar');
  tempBar.style.width=Math.max(0,tempPct)+'%';
  tempBar.className='hud-bar-fill '+(r.tempC>=r.throttleC?'crit':r.tempC>=(r.throttleC-10)?'warn':'ok');

  // CPU over cap warning
  const cpuOverCap=r.cpuUsed>r.cpuCap;
  const diskFull=r.diskUsedGB>=r.diskCapGB*0.95;
  const ramFull=r.ramUsedGB>=r.ramCapGB*0.95;

  // These conditions are checked each game tick for throttling logic
  G._pcState={cpuOverCap,isThrottling,diskFull,ramFull,r};
}

/* ── GAME LOOP ── */
let lastTick=null;
// Rotates the starting node each tick so no input is always served first
function rotatedNodes(){
  const e=Object.entries(G.nodes);
  if(e.length<2)return e;
  const k=(G._rot=(G._rot||0)+1)%e.length;
  return e.slice(k).concat(e.slice(0,k));
}

let paused=false;   // the menu pauses the game (the time is caught up as time away when it closes)
function gameTick(ts){
  if(paused){lastTick=null;requestAnimationFrame(gameTick);return;}
  if(!lastTick)lastTick=ts;
  const dt=Math.min((ts-lastTick)/1000,0.1);
  lastTick=ts;
  let incomeNow=0;
  G.clock+=dt;

  const bwMap={};
  const ulMap={};

  // Update PC state first
  updateHUD();
  const pcState=G._pcState||{};

  /* PASS 1a: Network links. The NIC is the ceiling for ALL downloading together;
     each link's speed is then shared between the wires it feeds. */
  const links=[];
  Object.entries(G.nodes).forEach(([id,n])=>{
    const def=MODULE_DEFS.find(d=>d.id===n.defId);
    if(!def||!def.isLink)return;
    links.push({id,n,def,
      dl:nodeStat(n,'dlSpeed')||(def.upgrades.find(u=>u.stat==='dlSpeed')?.base||10),
      ul:nodeStat(n,'ulSpeed')||(def.upgrades.find(u=>u.stat==='ulSpeed')?.base||1)});
  });
  const nicMax=hwGet('nic').maxBwMBs;
  const dlSum=links.reduce((s,l)=>s+l.dl,0);
  const nicScale=dlSum>nicMax?nicMax/dlSum:1;
  links.forEach(l=>{
    const dl=l.dl*nicScale;
    l.n._dlSpeed=dl;l.n._ulSpeed=l.ul;
    distribute(l.id,0,dl,bwMap,true);
    distribute(l.id,1,l.ul,ulMap,false);
    l.n.state='active';
  });

  /* PASS 1b: Link aggregator */
  Object.entries(G.nodes).forEach(([id,n])=>{
    const def=MODULE_DEFS.find(d=>d.id===n.defId);
    if(!def||!def.isAggregator)return;
    const activePorts=nodeStat(n,'aggPorts')||2;
    const eff=(nodeStat(n,'aggEff')||90)/100;
    let totalDl=0,totalUl=0,anyIn=false;
    for(let pi=0;pi<activePorts;pi++){
      totalDl+=bwMap[id+'_'+pi]||0;totalUl+=ulMap[id+'_'+pi]||0;
      if(bwMap[id+'_'+pi]||ulMap[id+'_'+pi])anyIn=true;
    }
    totalDl*=eff;totalUl*=eff;
    n._dlSpeed=totalDl;n._ulSpeed=totalUl;
    distribute(id,0,totalDl,bwMap,true);
    distribute(id,1,totalUl,ulMap,false);
    n.state=anyIn?'active':'idle';
  });

  /* PASS 2: BW amplifier */
  Object.entries(G.nodes).forEach(([id,n])=>{
    if(n.defId!=='bandwidth_amp')return;
    const inBw=bwMap[id+'_0']||0;
    const mult=nodeStat(n,'bwMult')||1.5;
    distribute(id,0,Math.min(inBw*mult,hwGet('nic').maxBwMBs*2),bwMap,true);
    n.state=inBw>0?'active':'idle';
  });

  /* PASS 3: Downloaders — disk full or RAM full blocks downloads */
  rotatedNodes().forEach(([id,n])=>{
    const def=MODULE_DEFS.find(d=>d.id===n.defId);
    if(!def||!def.fileType)return;
    const fd=FILE_DEFS[def.fileType];
    const bw=bwMap[id+'_0']||0;
    const slots=nodeStat(n,'slots')||1;
    if(!n._slots||n._slots.length!==slots)n._slots=Array(slots).fill(null);
    n._speeds=[];

    if(bw<=0){n.state='idle';return;}
    if(pcState.diskFull){n.state='error';return;}

    // RAM check: each slot needs ramMB of RAM
    const ramTier=hwGet('ram');
    const ramCapMB=ramTier.ramGB*1024;
    const r=calcPCResources();
    const ramAvailMB=(ramTier.ramGB-r.ramUsedGB)*1024;

    let ramLeftMB=ramAvailMB;
    n._blocked=false;
    // start a download in every free slot that has RAM for it
    n._slots.forEach((slot,si)=>{
      if(!slot&&ramLeftMB>fd.ramMB){
        ramLeftMB-=fd.ramMB;
        n._slots[si]={progress:0,total:fd.sizeMB};   // MB downloaded / file size
      }
    });
    // this node's share of the link is split between the files it is downloading;
    const occ=n._slots.filter(s=>s&&s.progress<s.total).length;
    const rate=occ?bw/occ:0;   // time = size ÷ this slot's share of the link
    n._slots.forEach((slot,si)=>{
      if(!slot)return;
      if(slot.progress<slot.total){
        slot.progress=Math.min(slot.total,slot.progress+rate*dt);
        n._speeds.push(rate);
      }
      if(slot.progress>=slot.total){
        // Hard limit: the next node is full, so this file waits here
        if(!outRoom(id,0)){slot.progress=slot.total;n._blocked=true;return;}
        n._slots[si]=null;
        const corrupt=Math.random()<0.07;
        const file={id:'f'+(G.nextId++),type:def.fileType,sizeMB:fd.sizeMB,
          value:fd.baseVal*(0.85+Math.random()*0.3),corrupt,tags:[]};
        const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0);
        if(outs.length){pushToNode(outs[0].toNode,file,id);outs[0]._active=true;}
        n.state='active';
      }
    });
    n.state=n._blocked?'waiting':n._slots.some(s=>s)?'active':'idle';
  });

  /* PASS 4: Processing — slowed by CPU over-cap or thermal throttle */
  // Hard limits: overheating pauses every processor until it cools down;
  // a job only starts if there is CPU headroom for it.
  const rNow=pcState.r;
  if(rNow){
    if(rNow.tempC>=rNow.throttleC)PC_LOCK.thermal=true;
    else if(rNow.tempC<=rNow.throttleC-PACE.thermalResume)PC_LOCK.thermal=false;
  }
  let cpuRun=0;
  Object.values(G.nodes).forEach(pn=>{
    const pd=MODULE_DEFS.find(d=>d.id===pn.defId);
    if(pd&&pd.procType&&pn._proc&&!pn._blocked)cpuRun+=PROC_CPU[pd.procType]||0;
  });
  const cpuCapNow=hwGet('cpu').cpuCap;
  rotatedNodes().forEach(([id,n])=>{
    const def=MODULE_DEFS.find(d=>d.id===n.defId);
    if(!def||!def.procType)return;
    n.queue=n.queue||[];
    n._blocked=false;
    n._waitCpu=false;
    if(!n._proc&&n.queue.length){
      const need=PROC_CPU[def.procType]||0;
      if(!PC_LOCK.thermal&&cpuRun+need<=cpuCapNow){
        n._proc=n.queue.shift();n.progress=0;cpuRun+=need;
      } else n._waitCpu=true;
    }
    if(n._proc){
      const pt=nodeStat(n,'procTime')||def.procTime||1;
      if(!PC_LOCK.thermal&&n.progress<1)n.progress+=dt/pt;
      if(n.progress>=1){
        if(!outRoom(id,0)){n.progress=1;n._blocked=true;n.state='waiting';return;}
        let f={...n._proc};
        const vb=nodeStat(n,'valBonus')||def.valBonus||0;
        // each kind of processing adds its value once per file (the recode: so a chain of the same processor can't
        // multiply a file's worth without end, and the bot can work out the most a setup could earn)
        if(['scanner','metadata','decoder','encryptor'].includes(def.procType)&&!(f.tags||[]).includes(def.procType))f.value=f.value*(1+vb/100);
        if(def.procType==='antivirus')f.corrupt=false;
        if(def.procType==='compressor'){const cr=nodeStat(n,'compRatio')||50;f.sizeMB=f.sizeMB*(1-cr/100);}
        f.tags=[...(f.tags||[]),def.procType];
        n._proc=null;n.progress=0;
        const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0);
        if(outs.length){pushToNode(outs[0].toNode,f,id);outs[0]._active=true;}
        n.state='active';
      } else n.state=PC_LOCK.thermal?'waiting':'active';
    } else n.state=n._waitCpu?'waiting':n.queue.length?'active':'idle';
  });

  /* PASS 5: Utilities */
  Object.entries(G.nodes).forEach(([id,n])=>{
    const def=MODULE_DEFS.find(d=>d.id===n.defId);
    if(!def)return;
    n.queue=n.queue||[];

    if(def.isBuffer){
      const cap=nodeStat(n,'bufSize')||8;
      n._rTimer=(n._rTimer||0)+dt;
      if(n._rTimer>=0.05&&n.queue.length&&outRoom(id,0)){
        n._rTimer=0;
        const f=n.queue.shift();
        const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0);
        if(outs.length){pushToNode(outs[0].toNode,f,id);outs[0]._active=true;}
      }
      n.state=n.queue.length>=(cap*0.9)?'error':n.queue.length?'active':'idle';
    }

    if(def.isSSDCache){
      const cap=nodeStat(n,'cacheSize')||20;
      n._rTimer=(n._rTimer||0)+dt;
      if(n._rTimer>=0.02&&n.queue.length&&outRoom(id,0)){ // faster throughput
        n._rTimer=0;
        const f=n.queue.shift();
        const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0);
        if(outs.length){pushToNode(outs[0].toNode,f,id);outs[0]._active=true;}
      }
      n.state=n.queue.length>=(cap*0.9)?'error':n.queue.length?'active':'idle';
    }

    if(def.isRAMDisk){
      // Ultra-fast — near-instant pass through
      n._rTimer=(n._rTimer||0)+dt;
      if(n._rTimer>=0.01&&n.queue.length&&outRoom(id,0)){
        n._rTimer=0;
        const f=n.queue.shift();
        const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0);
        if(outs.length){pushToNode(outs[0].toNode,f,id);outs[0]._active=true;}
      }
      n.state=n.queue.length?'active':'idle';
    }

    if(def.isBackup&&n.queue.length){
      const rt=nodeStat(n,'recoverTime')||2;
      n._rTimer=(n._rTimer||0)+dt;
      if(n._rTimer>=rt&&outRoom(id,0)){
        n._rTimer=0;
        const f=n.queue.shift();
        if(f.corrupt)f.corrupt=false; // backup recovers corrupt
        const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0);
        if(outs.length){pushToNode(outs[0].toNode,f,id);outs[0]._active=true;}
      }
      n.state='active';
    }

    if(def.isScheduler){
      // Task scheduler: drops low-value files when CPU overloaded
      const thresh=nodeStat(n,'schedThresh')||90;
      n._rTimer=(n._rTimer||0)+dt;
      if(n._rTimer>=0.05&&n.queue.length&&outRoom(id,0)){
        n._rTimer=0;
        // Sort so highest value goes first
        n.queue.sort((a,b)=>b.value-a.value);
        const r2=calcPCResources();
        const cpuPct=r2.cpuUsed/r2.cpuCap*100;
        let f;
        if(cpuPct>thresh){
          // Drop lowest value files — only pass top half
          f=n.queue.shift();
        } else {
          f=n.queue.shift();
        }
        const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0);
        if(outs.length){pushToNode(outs[0].toNode,f,id);outs[0]._active=true;}
      }
      n.state=n.queue.length?'active':'idle';
    }

    if(def.isSorter&&n.queue.length){
      n._rTimer=(n._rTimer||0)+dt;
      if(n._rTimer>=(nodeStat(n,'sortTime')||0.4)){
        const f=n.queue[0];
        const cut=nodeStat(n,'cutoffMB')||5;
        const want=f.sizeMB>=cut?1:0;
        const wired=pi=>G.wires.some(w=>w.fromNode===id&&w.fromPort===pi);
        // if the chosen output isn't wired, use the other one so nothing jams
        const port=wired(want)?want:wired(1-want)?1-want:want;
        if(outRoom(id,port)){
          n._rTimer=0;n.queue.shift();
          const o=G.wires.find(w=>w.fromNode===id&&w.fromPort===port);
          if(o){pushToNode(o.toNode,f,id);o._active=true;}
          n._lastPort=port;
        }
      }
      n.state='active';
    } else if(def.isSorter)n.state='idle';

    if(def.isHoneypot&&n.queue.length){
      n._rTimer=(n._rTimer||0)+dt;
      if(n._rTimer>=(nodeStat(n,'trapTime')||0.5)){
        const f=n.queue[0];
        if(f.corrupt){
          n._rTimer=0;n.queue.shift();
          const pay=Math.round(f.value*(nodeStat(n,'bounty')||0.4));
          G.money+=pay;G.totalEarned+=pay;incomeNow+=pay;G.incomeLog.push({t:G.clock,v:pay});
          n._trapped=(n._trapped||0)+1;n._lastBounty=pay;
          log('Honeypot trapped a corrupt '+f.type+' → '+fmtMoney(pay),'info',false);
        } else if(outRoom(id,0)){
          n._rTimer=0;n.queue.shift();
          const o=G.wires.find(w=>w.fromNode===id&&w.fromPort===0);
          if(o){pushToNode(o.toNode,f,id);o._active=true;}
        }
      }
      n.state='active';
    } else if(def.isHoneypot)n.state='idle';

    if(def.isMirror&&n.queue.length&&outRoom(id,0,true)&&outRoom(id,1,true)){
      const f=n.queue.shift();
      const mm=nodeStat(n,'mirrorMult')||0.6;
      [0,1].forEach(pi=>{
        G.wires.filter(w=>w.fromNode===id&&w.fromPort===pi).forEach(w=>{
          pushToNode(w.toNode,{...f,id:'f'+(G.nextId++),value:f.value*mm},id);w._active=true;});
      });
      n.state='active';
    } else if(def.isMirror)n.state='idle';

    if(def.isSeeder){
      n.seeds=n.seeds||[];
      const slots=nodeStat(n,'seedSlots')||10;
      n._rTimer=(n._rTimer||0)+dt;
      if(n.queue.length&&n._rTimer>=0.1&&outRoom(id,0)){
        n._rTimer=0;
        const f=n.queue.shift();
        // a file seeds in one Seeder only: the first it reaches keeps it, later ones just pass it on (and so do
        // copies a Mirror makes of it)
        let out=f;
        if(!f.corrupt&&!(f.tags||[]).includes('seeded')){
          n.seeds.push({type:f.type,val:f.value});while(n.seeds.length>slots)n.seeds.shift();
          out={...f,tags:[...(f.tags||[]),'seeded']};
        }
        const o=G.wires.find(w=>w.fromNode===id&&w.fromPort===0);
        if(o){pushToNode(o.toNode,out,id);o._active=true;}
      }
      // each seed earns a % of its value every second; a faster NIC seeds better
      const rate=(nodeStat(n,'seedRate')||1)/100*sellNetFactor();
      let inc=0;n.seeds.forEach(sd=>{inc+=sd.val*rate*marketMult(sd.type)*dt;});
      n._seedAcc=(n._seedAcc||0)+inc;
      n._seedPs=n.seeds.reduce((a,sd)=>a+sd.val*rate*marketMult(sd.type),0);
      if(n._seedAcc>=1){
        const pay=Math.floor(n._seedAcc);n._seedAcc-=pay;
        G.money+=pay;G.totalEarned+=pay;incomeNow+=pay;G.incomeLog.push({t:G.clock,v:pay});
      }
      n.state=n.seeds.length?'active':'idle';
    }

    if(def.isSplit&&n.queue.length&&outRoom(id,0,true)&&outRoom(id,1,true)){
      const f=n.queue.shift();
      [0,1].forEach(pi=>{
        const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===pi);
        outs.forEach(w=>{pushToNode(w.toNode,{...f,id:'f'+(G.nextId++)});w._active=true;});
      });
      n.state='active';
    }
    if(def.isPriority){
      n.queue.sort((a,b)=>b.value-a.value);
      if(n.queue.length&&outRoom(id,0)){
        const f=n.queue.shift();
        const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0);
        if(outs.length){pushToNode(outs[0].toNode,f,id);outs[0]._active=true;}
        n.state='active';
      } else n.state='idle';
    }
  });

  /* PASS 6: Network binder */
  Object.entries(G.nodes).forEach(([id,n])=>{
    if(n.defId!=='network_binder')return;
    const qs=nodeStat(n,'queueSize')||5;
    const ul=ulMap[id+'_1']||0;
    n.queue=n.queue||[];
    const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0);
    n._rTimer=(n._rTimer||0)+dt;
    if(n._rTimer>=0.1&&n.queue.length&&ul>0&&outs.length&&outRoom(id,0)){
      n._rTimer=0;
      const f=n.queue.shift();
      f._boundUl=ul;
      pushToNode(outs[0].toNode,f,id);outs[0]._active=true;
    }
    n.state=ul<=0?'error':n.queue.length?'active':'idle';
  });

  /* PASS 7: Uploader. The line (min of link UL, NIC and disk) is shared by every
     active thread; one thread can't push more than PACE.threadCap. Time = size / speed. */
  const upl=[];
  Object.entries(G.nodes).forEach(([id,n])=>{
    if(n.defId!=='uploader')return;
    n.queue=n.queue||[];
    const threads=nodeStat(n,'threads')||1;
    if(!n._threads)n._threads=Array(threads).fill(null);
    if(n._threads.length!==threads)n._threads=n._threads.slice(0,threads).concat(Array(Math.max(0,threads-n._threads.length)).fill(null));
    n._threads.forEach((t,ti)=>{
      if(!t&&n.queue.length)n._threads[ti]={file:n.queue.shift(),progress:0};
    });
    const act=n._threads.filter(t=>t&&t.progress<1);
    let line=Math.min(hwGet('storage').rwMBs,hwGet('nic').maxBwMBs);
    act.forEach(t=>{if(t.file._boundUl)line=Math.min(line,t.file._boundUl);});
    upl.push({id,n,threads,count:act.length,per:act.length?Math.min(PACE.threadCap,line/act.length):0});
  });
  // all uploaders together can't exceed the disk or the NIC
  const upHw=Math.min(hwGet('storage').rwMBs,hwGet('nic').maxBwMBs);
  const upWant=upl.reduce((s,u)=>s+u.per*u.count,0);
  const upScale=upWant>upHw?upHw/upWant:1;
  upl.forEach(({id,n,threads,per})=>{
    const rate=per*upScale;
    let used=0;
    n._threads.forEach((t,ti)=>{
      if(!t)return;
      if(t.progress<1){
        t.progress=Math.min(1,t.progress+rate*dt/Math.max(1e-6,t.file.sizeMB));
        used+=rate;
      }
      if(t.progress>=1){
        if(!outRoom(id,0)){t.progress=1;return;}
        const sold=t.file;
        n._threads[ti]=null;
        const outs=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0);
        if(outs.length){pushToNode(outs[0].toNode,sold,id);outs[0]._active=true;}
        n.state='uploading';
      }
    });
    n._ulSpeed=used;
    n.progress=n._threads.filter(t=>t).length/threads;
    n.state=n._threads.some(t=>t)?'uploading':n.queue.length?'active':'idle';
  });

  /* PASS 8: Sellers */
  Object.entries(G.nodes).forEach(([id,n])=>{
    const def=MODULE_DEFS.find(d=>d.id===n.defId);
    if(!def||!def.isSeller)return;
    n.queue=n.queue||[];
    const delay=(nodeStat(n,'sellDelay')||def.sellDelay||1.5)/sellNetFactor();
    n._sellTimer=(n._sellTimer||0)+dt;
    if(n._sellTimer>=delay&&n.queue.length){
      n._sellTimer=0;
      const f=n.queue.shift();
      const sm=nodeStat(n,'sellMult')||def.sellMult||1;
      const comm=(nodeStat(n,'commission')??20)/100;
      const mm=marketMult(f.type);
      let val=f.value*sm*mm;
      if(f.corrupt)val*=0.1;
      val=val*(1-comm);
      val=Math.round(val);
      G.money+=val;G.totalEarned+=val;G.soldCount++;incomeNow+=val;G.incomeLog.push({t:G.clock,v:val});
      if(G.soldCount===100)setFlag('rft_sold_100');
      if(G.soldCount===1000)setFlag('rft_sold_1000');
      n._lastSell=val;
      n.state='active';
      log(`Sold ${f.type} (${fmtSize(f.sizeMB)}) → ${fmtMoney(val)} · ${TYPE_TICKER[f.type]} ×${mm.toFixed(2)}${f.tags.length?' ['+f.tags.join(',')+']':''}${f.corrupt?' ⚠CORRUPT':''}`,f.corrupt?'err':'ok',false);
    } else n.state=n.queue.length?'active':'idle';
  });

  // drawing is the slow part, so the board is drawn at most 30 times a second; the simulation runs every frame
  if(ts-(gameTick.drawn||0)>=33){gameTick.drawn=ts;renderNode.loop=true;Object.keys(G.nodes).forEach(renderNode);renderNode.loop=false;renderAllWires();gameTick.draw=true;}

  // income per second = what was earned in the last 15 game-seconds / those seconds
  while(G.incomeLog.length&&G.incomeLog[0].t<G.clock-15)G.incomeLog.shift();
  G.incomePs=G.incomeLog.reduce((a,e)=>a+e.v,0)/Math.max(1,Math.min(15,G.clock));
  // a steadier rate (about a minute's average) for what the setup earns while you're away
  if(G.clock>20)G.steady=(G.steady||0)+(G.incomePs-(G.steady||0))*Math.min(1,dt/60);
  if(gameTick.draw){gameTick.draw=false;updateStats();}
  requestAnimationFrame(gameTick);
}

// Selling goes over your connection: a faster NIC means faster sales (WiFi 5 = 1×)
function sellNetFactor(){return Math.max(1,Math.sqrt(hwGet('nic').maxBwMBs/62));}

function pushToNode(toId,file,fromId){
  const n=G.nodes[toId];if(!n)return;
  if(!n.queue)n.queue=[];
  if(fromId)file._src=fromId;   // lets a shared queue (the binder) keep one source from hogging it
  n.queue.push(file);
}

function updateStats(){
  document.getElementById('st-money').textContent=fmtMoney(G.money);
  document.getElementById('st-ips').textContent=(G.incomePs<10?G.incomePs.toFixed(1):Math.round(G.incomePs).toLocaleString())+' ⬡/s';
  document.getElementById('st-sold').textContent=G.soldCount;
  document.getElementById('st-total').textContent=fmtMoney(G.totalEarned);
  RFTBOT.check();
}
