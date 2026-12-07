// Render's File Tycoon: the board: the canvas, panning and zooming, the module list, hardware, nodes, wires and
// connecting them, and upgrades.
let CLAIMED={};
let G={money:PACE.startMoney,totalEarned:0,soldCount:0,nodes:{},wires:[],nextId:1,
  draggingNode:null,draggingOffset:{x:0,y:0},connectingPort:null,incomeLog:[],clock:0,
  incomePs:0,upgModal:null};

const canvasWrap=document.getElementById('canvas-wrap');
const nodeLayer=document.getElementById('node-layer');
const svgLayer=document.getElementById('svg-layer');
const tempWireSvg=document.getElementById('temp-wire');
const gridCanvas=document.getElementById('grid-canvas');

/* ── Viewport / Pan / Zoom ── */
const WORLD=4000;
let vp={x:0,y:0,zoom:1};
const viewport=document.getElementById('viewport');

function applyViewport(){
  viewport.style.transform=`translate(${vp.x}px,${vp.y}px) scale(${vp.zoom})`;
  document.getElementById('zoom-hud').textContent=Math.round(vp.zoom*100)+'%';
  // the grid is drawn by CSS and follows the view, so the board has no edges
  const cw=document.getElementById('canvas-wrap');
  if(cw){const c=CELL*vp.zoom,b=c*5;
    cw.style.backgroundSize=`${b}px ${b}px,${b}px ${b}px,${c}px ${c}px,${c}px ${c}px`;
    cw.style.backgroundPosition=`${vp.x}px ${vp.y}px`;}
}
function screenToWorld(sx,sy){return{x:(sx-vp.x)/vp.zoom,y:(sy-vp.y)/vp.zoom};}

function initCanvas(){
  const W=WORLD,H=WORLD;
  gridCanvas.width=W;gridCanvas.height=H;
  svgLayer.setAttribute('width',W);svgLayer.setAttribute('height',H);
  tempWireSvg.setAttribute('width',W);tempWireSvg.setAttribute('height',H);
  const ctx=gridCanvas.getContext('2d');
  ctx.clearRect(0,0,W,H);
  ctx.strokeStyle='rgba(99,130,180,0.06)';ctx.lineWidth=0.5;
  for(let x=0;x<=W;x+=CELL){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
  for(let y=0;y<=H;y+=CELL){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
  ctx.strokeStyle='rgba(99,130,180,0.12)';ctx.lineWidth=0.5;
  for(let x=0;x<=W;x+=CELL*5){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
  for(let y=0;y<=H;y+=CELL*5){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
  applyViewport();
}
function resetView(){vp={x:0,y:0,zoom:1};applyViewport();}

canvasWrap.addEventListener('wheel',e=>{
  e.preventDefault();
  const r=canvasWrap.getBoundingClientRect();
  const mx=e.clientX-r.left,my=e.clientY-r.top;
  const zf=e.deltaY<0?1.1:1/1.1;
  const nz=Math.min(3,Math.max(0.2,vp.zoom*zf));
  vp.x=mx-(mx-vp.x)*(nz/vp.zoom);vp.y=my-(my-vp.y)*(nz/vp.zoom);vp.zoom=nz;
  applyViewport();
},{passive:false});

window.addEventListener('keydown', e => {
  // If the user is typing in an input field (e.g. rename box), don't trigger game actions
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

  // Make it case-insensitive
  const key = e.key.toLowerCase();

  if (hoveredNodeId !== null) {
    if (key === 'u') {
      // Open the upgrades modal for the active module
      if (typeof openUpgrade === 'function') {
        openUpgrade(hoveredNodeId);
      }
    } 
    else if (key === 'd') {
      // Delete the active module immediately
      if (typeof deleteNode === 'function') {
        deleteNode(hoveredNodeId);
        hoveredNodeId = null; // Clear hover tracking since node is destroyed
      }
    }
  }
});

let isPanning=false,panStart={x:0,y:0},panOrigin={x:0,y:0};
let spaceDown=false;
document.addEventListener('keydown',e=>{if(e.code==='Space'&&!e.target.matches('input,textarea')){spaceDown=true;canvasWrap.classList.add('panning');e.preventDefault();}});
document.addEventListener('keyup',e=>{if(e.code==='Space'){spaceDown=false;canvasWrap.classList.remove('panning');}});
canvasWrap.addEventListener('mousedown',e=>{
  // CRITICAL FIX: If you click on a module node or any of its inner buttons, 
  // do not let the canvas background handle or block the click!
  if (e.target.closest('.node') || e.target.closest('.port')) {
    return;
  }

  if(e.button===1||(e.button===0&&spaceDown)){
    isPanning=true;
    panStart={x:e.clientX,y:e.clientY};
    panOrigin={x:vp.x,y:vp.y};
    e.preventDefault();
  }
});

/* ── SIDEBAR ── */
function renderSidebar(){
  const ml=document.getElementById('module-list');
  const cats=[...new Set(MODULE_DEFS.map(m=>m.cat))];
  ml.innerHTML=cats.map(cat=>`
    <div class="cat-label">${cat}</div>
    ${MODULE_DEFS.filter(m=>m.cat===cat&&(!m.locked||hasFlag(m.locked))).map(m=>`
      <div class="mod-card${m.locked?' is-secret':''}" draggable="true" data-def="${m.id}">
        <div class="mod-card-name"><i class="ti ${m.icon}" style="font-size:10px;margin-right:2px"></i>${m.name}</div>
        <div class="mod-card-desc">${m.desc}</div>
        <div class="mod-card-cost">${m.cost===0?'Free':m.cost.toLocaleString()+' ⬡'}${m.upgrades&&m.upgrades.length?' · upgradable':''}</div>
      </div>`).join('')}
  `).join('');
  ml.querySelectorAll('.mod-card').forEach(c=>{
    c.addEventListener('dragstart',e=>e.dataTransfer.setData('defId',c.dataset.def));
    c.addEventListener('click',()=>{
      const r=canvasWrap.getBoundingClientRect();
      const{x,y}=screenToWorld(r.width/2+(Math.random()*80-40),r.height/2+(Math.random()*80-40));
      spawnNode(c.dataset.def,x-60,y-30);
      if(window.matchMedia('(max-width:760px)').matches)foldDrawer(true);   // on a phone, get the sheet out of the way
    });
  });
}

/* ── HARDWARE PANEL ── */
function openHardware(){
  const content=document.getElementById('hw-content');
  content.innerHTML=Object.entries(HW_SLOTS).map(([key,slot])=>{
    const cur=HW[key];
    return`<div class="hw-slot">
      <div class="hw-slot-head">
        <i class="ti ${slot.icon} hw-slot-icon" style="color:var(--accent)"></i>
        <span class="hw-slot-name">${slot.label}</span>
        <span class="hw-slot-cur">${slot.tiers[cur].name}</span>
      </div>
      <div class="hw-slot-desc">${slot.desc}</div>
      <div class="hw-upgrades">
        ${slot.tiers.map((t,i)=>{
          const owned=i<=cur;
          const isCur=i===cur;
          const canBuy=i===cur+1&&G.money>=t.cost;
          const disabled=i>cur+1||(i===cur+1&&G.money<t.cost);
          return`<div class="hw-upg-btn${isCur?' current':''}" 
            ${!isCur&&i===cur+1?`onclick="buyHardware('${key}',${i})"`:''}
            ${disabled?'style="opacity:.4;cursor:not-allowed"':''}>
            <div>
              <div class="hw-upg-label">${t.name} ${isCur?'✓':''}</div>
              <div class="hw-upg-stats">${t.sub}</div>
            </div>
            <div class="hw-upg-price ${owned?'owned':''}">
              ${owned?'Owned':t.cost===0?'Free':t.cost.toLocaleString()+' ⬡'}
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }).join('');
  showTab('hw');
}

function buyHardware(key,tierIdx){
  const tier=HW_SLOTS[key].tiers[tierIdx];
  if(G.money<tier.cost){log('Not enough money for '+tier.name,'err');return;}
  G.money-=tier.cost;
  HW[key]=tierIdx;
  log('Installed: '+tier.name,'info');
  if(key==='cpu'&&tierIdx===HW_SLOTS.cpu.tiers.length-1)RFTBOT.unlock('rft_gregulator');
  if(Object.keys(HW).every(k=>HW[k]>=1))RFTBOT.unlock('rft_fresh_install');
  updateStats();
  updateHUD();
  openHardware(); // refresh panel
}

function closeHardware(){showTab('build');}

/* ── Node stat helpers ── */
function nodeStat(n,stat){
  const def=MODULE_DEFS.find(d=>d.id===n.defId);
  if(!def||!def.upgrades)return null;
  const upg=def.upgrades.find(u=>u.stat===stat);
  if(!upg)return null;
  const lvl=n.upgLevels?.[stat]||0;
  return lvl===0?upg.base:upg.levels[lvl-1];
}

function spawnNode(defId,x,y){
  const def=MODULE_DEFS.find(d=>d.id===defId);
  if(!def)return;
  if(def.locked&&!hasFlag(def.locked))return;
  if(def.cost>0&&G.money<def.cost){log('Not enough money for '+def.name,'err');return;}
  if(def.cost>0)G.money-=def.cost;
  const id='n'+(G.nextId++);
  const sx=Math.round(x),sy=Math.round(y);   // free placement (hold Shift while dragging to snap)
  G.nodes[id]={id,defId,x:sx,y:sy,progress:0,queue:[],state:'idle',
    upgLevels:{},_sellTimer:0,_slots:[],_bwOut:0};
  renderNode(id);
  log('Placed '+def.name+(def.cost>0?' (-'+def.cost.toLocaleString()+' ⬡)':''),'info');
  updateStats();
}

function getAggregatorPorts(n){
  const ports=nodeStat(n,'aggPorts')||2;
  const inputs=[];
  for(let i=0;i<ports;i++)inputs.push('bandwidth');
  return inputs;
}

function getBinderPorts(n){
  const extra=Math.max(0,(nodeStat(n,'fileInputs')||1)-1);
  const ports=['file','upload'];
  for(let i=0;i<extra;i++)ports.push('file');
  return ports;
}
function portLabelIn(n,def,i,p){
  if(def.isAggregator)return p+' '+(i+1);
  if(n.defId==='network_binder'&&p==='file'&&(nodeStat(n,'fileInputs')||1)>1)return 'file '+(i===0?1:i);
  return p;
}
function getEffectiveInputs(n,def){
  if(def.isAggregator)return getAggregatorPorts(n);
  if(n.defId==='network_binder')return getBinderPorts(n);
  return def.inputs||[];
}
function getEffectiveOutputs(n,def){return def.outputs||[];}

// Where a wire meets a port: the middle of the port's own dot, measured on the page and turned back into board
// coordinates (so wires leave and land exactly on the dots, whatever the module's layout).
function getPortPos(nodeId,portType,portIdx){
  const n=G.nodes[nodeId];
  const el=document.getElementById('node_'+nodeId);
  if(!el||!n)return{x:0,y:0};
  // offsets of each dot from the module's corner, measured once after the module last changed
  if(!el._ports){
    el._ports={};
    const nr=el.getBoundingClientRect();
    el.querySelectorAll('.port').forEach(d=>{const pr=d.getBoundingClientRect();el._ports[d.dataset.type+d.dataset.idx]={x:(pr.left+pr.width/2-nr.left)/vp.zoom,y:(pr.top+pr.height/2-nr.top)/vp.zoom};});
  }
  const o=el._ports[portType+portIdx];
  if(o)return{x:n.x+o.x,y:n.y+o.y};
  return portType==='in'?{x:n.x,y:n.y+el.offsetHeight/2}:{x:n.x+el.offsetWidth,y:n.y+el.offsetHeight/2};
}
/** Zooming changes how big a dot measures on screen: measure them all again. */
function forgetPorts(){Object.keys(G.nodes).forEach(id=>{const el=document.getElementById('node_'+id);if(el)el._ports=null;});}

const wireEls=new Map();
function renderAllWires(){
  const now=performance.now(),seen=new Set(),z=vp.zoom;
  G.wires.forEach(w=>{
    if(w._active){w._activeAt=now;w._active=false;}
    const active=now-(w._activeAt||-1e9)<400;
    const key=w.fromNode+':'+w.fromPort+'>'+w.toNode+':'+w.toPort;seen.add(key);
    const p1=getPortPos(w.fromNode,'out',w.fromPort),p2=getPortPos(w.toNode,'in',w.toPort);
    const sig=Math.round(p1.x)+','+Math.round(p1.y)+','+Math.round(p2.x)+','+Math.round(p2.y)+','+active+','+z;
    let g=wireEls.get(key);
    if(g&&g._sig===sig)return;
    if(!g){g=document.createElementNS('http://www.w3.org/2000/svg','g');svgLayer.appendChild(g);wireEls.set(key,g);}
    g._sig=sig;g.innerHTML='';
    const fn=G.nodes[w.fromNode],fdef=fn&&MODULE_DEFS.find(d=>d.id===fn.defId);
    drawWireSVG(g,p1,p2,active,fdef?getEffectiveOutputs(fn,fdef)[w.fromPort]:'file');
  });
  for(const [k,g] of wireEls)if(!seen.has(k)){g.remove();wireEls.delete(k);}
}

// The recode's wires: each kind of link has its own color (the same as its ports), a soft glow under it, and
// dots that flow along it while it's carrying something (Settings can turn the flow off).
const WIRE_COLOR={bandwidth:'#4da3ff',upload:'#c49bff',file:'#ffd84d',upload_queue:'#ff9e5e',sold:'#3dd68c'};
function drawWireSVG(svg,p1,p2,active,type){
  const dx=Math.max(40,Math.abs(p2.x-p1.x)*0.5);
  const d=`M${p1.x},${p1.y} C${p1.x+dx},${p1.y} ${p2.x-dx},${p2.y} ${p2.x},${p2.y}`;
  const col=WIRE_COLOR[type]||'#8a93ab',sw=2/vp.zoom;
  const mk=(cls,width,color)=>{const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',d);p.setAttribute('fill','none');p.setAttribute('stroke',color);p.setAttribute('stroke-width',width);p.setAttribute('class',cls);p.setAttribute('stroke-linecap','round');svg.appendChild(p);return p;};
  mk('wire-glow',sw*4,col).setAttribute('opacity',active?0.22:0.07);
  mk('wire'+(active?' busy':''),sw,col).setAttribute('opacity',active?1:0.45);
  if(active){const f=mk('wire-flow',sw*1.6,'#fff');f.setAttribute('stroke-dasharray',`${2/vp.zoom},${12/vp.zoom}`);f.setAttribute('opacity',0.85);}
}

/* Progress bars: every node that does timed work shows one, always present
   (an empty track), so node height doesn't jump when work starts. */
function progBar(frac,color){
  const p=Math.max(0,Math.min(1,frac||0));
  return `<div class="node-progress"><div class="node-progress-bar" data-w="${Math.round(p*1000)/10}" style="background:${color}"></div></div>`;
}
function fillColor(frac,base){return frac>=0.9?'var(--red)':frac>=0.7?'var(--amber)':base;}

function renderNode(id){
  const n=G.nodes[id];
  const def=MODULE_DEFS.find(d=>d.id===n.defId);
  let el=document.getElementById('node_'+id);
  if(!el){
    el=document.createElement('div');
    el.id='node_'+id;
    nodeLayer.appendChild(el);
    el.addEventListener('mousedown',e=>startDragNode(e,id));

    // ─── VISUAL INDICATOR STATE HOOKS ───
    el.addEventListener('mouseenter', () => { 
      hoveredNodeId = id; 
      el.classList.add('hovered');
    });
    el.addEventListener('mouseleave', () => { 
      if(hoveredNodeId === id) hoveredNodeId = null; 
      el.classList.remove('hovered');
    });
  }
  
  const cls='node cat-'+def.cat.replace(/[^A-Za-z]/g,'').toLowerCase()+(n.state==='active'?' active':n.state==='error'?' error':n.state==='waiting'?' waiting':n.state==='uploading'?' uploading':'')+(hoveredNodeId===id?' hovered':'');
  if(el.className!==cls)el.className=cls;
  if(el._x!==n.x){el.style.left=n.x+'px';el._x=n.x;}
  if(el._y!==n.y){el.style.top=n.y+'px';el._y=n.y;}

  // Re-apply hover highlight if this node is currently target tracker
  if(hoveredNodeId === id) el.classList.add('hovered');

  const inPorts=getEffectiveInputs(n,def).map((p,i)=>`
    <div class="port-row">
      <div class="port pt-${p}${isPortConnected(id,'in',i)?' connected':''}${isCutTarget(id,i)?' cut':''}" id="port_${id}_in_${i}" data-node="${id}" data-type="in" data-idx="${i}"></div>
      <span class="port-label">${portLabelIn(n,def,i,p)}</span>
    </div>`).join('');
  const outPorts=getEffectiveOutputs(n,def).map((p,i)=>`
    <div class="port-row" style="justify-content:flex-end">
      <span class="port-label">${def.outLabels?def.outLabels[i]:p+(def.outputs.length>1?' '+(i+1):'')}</span>
      <div class="port out pt-${p}${isPortConnected(id,'out',i)?' connected':''}" id="port_${id}_out_${i}" data-node="${id}" data-type="out" data-idx="${i}"></div>
    </div>`).join('');

  let body='';
  if(def.isLink){
    const dl=nodeStat(n,'dlSpeed')||(def.upgrades.find(u=>u.stat==='dlSpeed')?.base||10);
    const ul=nodeStat(n,'ulSpeed')||(def.upgrades.find(u=>u.stat==='ulSpeed')?.base||1);
    const nicMax=hwGet('nic').maxBwMBs;
    const effDl=Math.min(dl,nicMax);
    body=`<div class="node-stat">DL: ${fmtSpeed(effDl)} · UL: ${fmtSpeed(ul)}</div>`;
    const wiredDl=G.wires.filter(w=>w.fromNode===id&&w.fromPort===0).length;
    if(wiredDl)body+=`<div class="node-stat hi">↗ feeding ${wiredDl} node${wiredDl>1?'s':''}</div>`;
    if(dl>nicMax)body+=`<div class="node-stat warn">⚠ NIC cap: ${fmtSpeed(nicMax)}</div>`;
  }
  if(def.isAggregator){
    const ports=nodeStat(n,'aggPorts')||2;
    const eff=nodeStat(n,'aggEff')||90;
    body=`<div class="node-stat">Ports: ${ports} · Eff: ${eff}%</div>`;
    if(n._dlSpeed!=null)body+=`<div class="node-stat hi">Bonded DL: ${fmtSpeed(n._dlSpeed||0)}</div>`;
  }
  if(def.fileType){
    const fd=FILE_DEFS[def.fileType];
    const slots=nodeStat(n,'slots')||1;
    const activeSlots=(n._slots||[]).filter(s=>s).length;
    const ramPerSlot=fd.ramMB/1024;
    body=`<div class="node-stat">${fd.sizeLabel}</div>`;
    body+=`<div class="node-stat">Slots: ${activeSlots}/${slots} · ${(ramPerSlot*slots).toFixed(1)} GB RAM</div>`;
    if(n._speeds&&n._speeds.length){
      const spd=n._speeds.reduce((a,b)=>a+b,0);
      body+=`<div class="node-stat hi">${fmtSpeed(spd)} · ~${fmtTime(fd.sizeMB/(spd/n._speeds.length))}/file</div>`;
    }
    for(let si=0;si<Math.min(slots,4);si++){
      const s=(n._slots||[])[si];
      body+=progBar(s&&s.total?s.progress/s.total:0,def.color);
    }
  }
  if(def.procType){
    const pt=nodeStat(n,'procTime')||def.procTime;
    const vb=nodeStat(n,'valBonus')||def.valBonus||0;
    const cpu=PROC_CPU[def.procType]||0;
    body=`<div class="node-stat">Time: ${pt.toFixed(2)}s · +${vb}% · ${cpu}% CPU</div>`;
    body+=`<div class="node-stat">Queue: ${(n.queue||[]).length}</div>`;
    body+=progBar(n.progress,def.color);
  }
  if(n.defId==='network_binder'){
    const qs=capOf(n);
    const q=(n.queue||[]).length;
    if(q>=qs*0.8)body=`<div class="node-stat warn">Queue: ${q}/${qs} ⚠</div>`;
    else body=`<div class="node-stat">Queue: ${q}/${qs}</div>`;
    const fi=nodeStat(n,'fileInputs')||1;
    if(fi>1){
      const wiredIn=G.wires.filter(w=>w.toNode===id&&w.toPort!==1).length;
      body+=`<div class="node-stat">File inputs: ${wiredIn}/${fi}</div>`;
    }
    body+=progBar(q/qs,fillColor(q/qs,'var(--accent)'));
  }
  if(n.defId==='uploader'){
    const thr=nodeStat(n,'threads')||1;
    const diskRW=hwGet('storage').rwMBs;
    const nicBW=hwGet('nic').maxBwMBs;
    const effUL=Math.min(diskRW,nicBW);
    body=`<div class="node-stat">Threads: ${thr} · ${fmtSpeed(PACE.threadCap)} each, shared line</div>`;
    if(n._ulSpeed)body+=`<div class="node-stat hi">${fmtSpeed(n._ulSpeed)} uploading</div>`;
    body+=progBar(n.progress,'var(--purple)');;
  }
  if(def.isSorter){
    body=`<div class="node-stat">Large ≥ ${nodeStat(n,'cutoffMB')||5} MB → out 2</div><div class="node-stat">Queue: ${(n.queue||[]).length}</div>`;
  }
  if(def.isHoneypot){
    body=`<div class="node-stat">Bounty ${(nodeStat(n,'bounty')||0.4).toFixed(1)}× value</div><div class="node-stat hi">Trapped: ${n._trapped||0}${n._lastBounty?' · last '+fmtMoney(n._lastBounty):''}</div>`;
  }
  if(def.isMirror){
    const mm=nodeStat(n,'mirrorMult')||0.6;
    body=`<div class="node-stat">${mm.toFixed(1)}× per copy · ${(mm*2).toFixed(1)}× total</div><div class="node-stat">Queue: ${(n.queue||[]).length}</div>`;
  }
  if(def.isSeeder){
    const sl=nodeStat(n,'seedSlots')||10;
    body=`<div class="node-stat">Seeding ${(n.seeds||[]).length}/${sl} files</div><div class="node-stat hi">+${fmtMoney(n._seedPs||0)}/s</div>`;
  }
  if(def.isSeller){
    const comm=nodeStat(n,'commission')??def.commission??20;
    const sm=nodeStat(n,'sellMult')||def.sellMult||1;
    body=`<div class="node-stat">${sm.toFixed(1)}× value · ${comm}% fee</div>`;
    if(n._lastSell)body+=`<div class="node-stat hi">Last: ${fmtMoney(n._lastSell)}</div>`;
    const sDelay=(nodeStat(n,'sellDelay')||def.sellDelay||1.5)/sellNetFactor();
    body+=`<div class="node-stat">1 sale / ${fmtTime(sDelay)}${sellNetFactor()>1?' · NIC ×'+sellNetFactor().toFixed(1):''}</div>`;
    body+=progBar((n.queue||[]).length?(n._sellTimer||0)/sDelay:0,def.color);
  }
  if(def.isBuffer||def.isPriority||def.isSSDCache||def.isRAMDisk||def.isBackup||def.isScheduler){
    const cap=nodeStat(n,'bufSize')||nodeStat(n,'cacheSize')||nodeStat(n,'rdSize')||8;
    body=`<div class="node-stat">Queue: ${(n.queue||[]).length}${cap?'/'+cap:''}</div>`;
    if(def.isRAMDisk)body+=`<div class="node-stat warn">8 GB RAM reserved</div>`;
    const qf=(n.queue||[]).length/cap;
    body+=progBar(qf,fillColor(qf,'var(--accent)'));
  }

  // ─── UPDATED: CLEAN INNERHTML HEAD TEMPLATE (NO BUTTONS AT ALL) ───
  if(el._c!==def.color){el.style.setProperty('--c',def.color);el._c=def.color;}
  const html=`
    <div class="node-head">
      <i class="ti ${def.icon} node-icon"></i>
      <span class="node-title">${def.name}</span>
      <span class="node-led" title="${n.state==='active'?'Working':n.state==='waiting'?'Waiting':n.state==='error'?'Stuck':'Idle'}"></span>
    </div>
    <div class="node-ports"><div class="port-section">${inPorts}</div><div class="port-section">${outPorts}</div></div>
    <div class="node-body">${body}</div>`;
  // the recode's speed-up: a module's HTML is only rebuilt when it changed (most frames it hasn't)
  // progress bars move every frame: they're set on their own, so the rest of the module isn't rebuilt for them
  const key=html.replace(/ data-w="[^"]*"/g,'');
  if(el._html===key){setBars(el,html);return;}
  // the numbers on a module (speeds, queues) are redrawn at most 4 times a second; its bars keep moving
  const now=performance.now();
  if(el._html&&renderNode.loop&&now-(el._at||0)<250){setBars(el,html);return;}
  el._at=now;el._html=key;el.innerHTML=html;
  // inputs and outputs sit side by side under the title, so the dots only move when the ports themselves change
  const pk=getEffectiveInputs(n,def).length+'|'+getEffectiveOutputs(n,def).length;
  if(el._pk!==pk){el._pk=pk;el._ports=null;}   // port positions are measured again when next needed
  setBars(el,html);
  el.querySelectorAll('.port').forEach(p=>{
    p.addEventListener('mousedown',e=>{e.stopPropagation();startConnect(e,id,p.dataset.type,+p.dataset.idx);});
    p.addEventListener('mouseup',e=>{e.stopPropagation();endConnect(id,p.dataset.type,+p.dataset.idx);});
  });
}

function setBars(el,html){
  const w=[...html.matchAll(/data-w="([^"]*)"/g)].map(m=>m[1]);
  if(!w.length)return;
  const bars=el._bars&&el._bars[0]&&el._bars[0].isConnected?el._bars:(el._bars=el.querySelectorAll('.node-progress-bar'));
  bars.forEach((b,i)=>{const v=w[i]+'%';if(b._w!==v){b.style.width=v;b._w=v;}});
}

function createBinaryExplosion(startX, startY) {
  const particleCount = 25; // More particles for high density cinematic look
  
  for (let i = 0; i < particleCount; i++) {
    const p = document.createElement('div');
    p.className = 'binary-particle';
    p.textContent = Math.random() > 0.5 ? '1' : '0';
    
    // Vary size slightly for fake 3D depth field
    const scale = 0.6 + Math.random() * 0.8;
    p.style.left = startX + 'px';
    p.style.top = startY + 'px';
    p.style.transform = `scale(${scale})`;
    
    nodeLayer.appendChild(p);

    // Physics vectors
    const angle = Math.random() * Math.PI * 2;
    const speed = 2 + Math.random() * 5;
    let vx = Math.cos(angle) * speed;
    let vy = Math.sin(angle) * speed - 1; // Slight upward bias
    
    let curX = startX;
    let curY = startY;
    let opacity = 1;
    let rotation = Math.random() * 360;
    const rotationSpeed = (Math.random() - 0.5) * 10;

    // Smooth frame-by-frame animation loop
    function updateParticle() {
      curX += vx;
      curY += vy;
      
      // Simulate light atmosphere drift drag
      vx *= 0.96;
      vy *= 0.96;
      vy += 0.05; // Tiny gravity pull downward
      
      opacity -= 0.025; // Fade out curve
      rotation += rotationSpeed;

      p.style.left = curX + 'px';
      p.style.top = curY + 'px';
      p.style.transform = `scale(${scale}) rotate(${rotation}deg)`;
      p.style.opacity = opacity;

      if (opacity > 0) {
        requestAnimationFrame(updateParticle);
      } else {
        p.remove();
      }
    }
    
    requestAnimationFrame(updateParticle);
  }
}

function isPortConnected(nodeId,type,idx){
  return G.wires.some(w=>type==='out'?(w.fromNode===nodeId&&w.fromPort===idx):(w.toNode===nodeId&&w.toPort===idx));
}
function deleteNode(id) {
  if (!G.nodes[id]) return;

  const n = G.nodes[id];
  if (n) {
    // Spawns the coordinates near the structural center of the module
    createBinaryExplosion(n.x + 85, n.y + 65);
  }

  G.wires = G.wires.filter(w => w.fromNode !== id && w.toNode !== id);
  document.getElementById('node_' + id)?.remove();
  delete G.nodes[id];
  
  renderAllWires();
  updateStats();
  log('Module decoupled into raw matrix bits.', 'info');
}

function startDragNode(e,id){
  if(spaceDown)return;
  
  // If we clicked a button or port, kill the event and DO NOT start dragging!
  if (e.target.closest('.port') || e.target.closest('.node-del') || e.target.closest('.node-lvl')) {
    e.stopPropagation();
    return;
  }
  
  G.draggingNode=id;
  const n=G.nodes[id];
  const r=canvasWrap.getBoundingClientRect();
  const{x:wx,y:wy}=screenToWorld(e.clientX-r.left,e.clientY-r.top);
  G.draggingOffset={x:wx-n.x,y:wy-n.y};
  e.preventDefault();
}

let connectStart=null;
function nodeName(id){
  const n=G.nodes[id];const d=n&&MODULE_DEFS.find(x=>x.id===n.defId);
  return d?d.name:'node';
}
// Highlights the input ports that dragging from the current output would disconnect
function isCutTarget(nodeId,idx){
  if(!connectStart||connectStart.type!=='out')return false;
  return G.wires.some(w=>w.fromNode===connectStart.nodeId&&w.fromPort===connectStart.idx&&w.toNode===nodeId&&w.toPort===idx);
}
function finishConnectUI(){
  connectStart=null;tempWireSvg.innerHTML='';
  document.body.classList.remove('connecting');delete document.body.dataset.wire;
  Object.keys(G.nodes).forEach(renderNode);
  renderAllWires();
}
function logCut(w){log('Disconnected: '+nodeName(w.fromNode)+' ✕ '+nodeName(w.toNode),'info');}

/* Drag from an output port to start a wire.
   Drag from an input port that already has a wire to pull that wire off:
   drop it on another input to move it, or anywhere else to disconnect it. */
function startConnect(e,nodeId,type,idx){
  e.preventDefault();
  if(type==='in'){
    const w=G.wires.find(x=>x.toNode===nodeId&&x.toPort===idx);
    if(!w)return;
    G.wires=G.wires.filter(x=>x!==w);
    connectStart={nodeId:w.fromNode,type:'out',idx:w.fromPort,detached:{fromNode:w.fromNode,fromPort:w.fromPort,toNode:w.toNode,toPort:w.toPort}};
    document.body.classList.add('connecting');
    markTargets();
    renderAllWires();
    return;
  }
  connectStart={nodeId,type,idx};
  document.body.classList.add('connecting');
  markTargets();
}
// while a wire is being dragged, the ports it can plug into light up (the recode)
function markTargets(){
  const cs=connectStart;if(!cs)return;
  const n=G.nodes[cs.nodeId],def=n&&MODULE_DEFS.find(d=>d.id===n.defId);
  const kind=def?getEffectiveOutputs(n,def)[cs.idx]:null;
  document.body.dataset.wire=kind||'';
}
function endConnect(nodeId,type,idx){
  const cs=connectStart;
  const det=cs&&cs.detached;
  const restore=()=>{if(det)G.wires.push({...det,_active:false});};
  if(!cs||type!=='in'){
    // dropped on an output port or nothing: a pulled-off wire stays disconnected
    if(det)logCut(det);
    finishConnectUI();return;
  }
  const fromNode=cs.nodeId,fromPort=cs.idx;
  const toNode=nodeId,toPort=idx;
  if(fromNode===toNode){restore();finishConnectUI();return;}
  // dropped back on the port it was pulled from: nothing changes
  if(det&&det.toNode===toNode&&det.toPort===toPort){restore();finishConnectUI();return;}
  const def=MODULE_DEFS.find(d=>d.id===G.nodes[fromNode].defId);
  const tdef=MODULE_DEFS.find(d=>d.id===G.nodes[toNode].defId);
  const outType=getEffectiveOutputs(G.nodes[fromNode],def)[fromPort];
  const inType=getEffectiveInputs(G.nodes[toNode],tdef)[toPort];
  if(outType!==inType){
    restore();
    log(`Type mismatch: "${outType}" → "${inType}"`,'err');
    finishConnectUI();return;
  }
  // dragging between two nodes that are already connected disconnects them
  const existing=G.wires.find(w=>w.fromNode===fromNode&&w.fromPort===fromPort&&w.toNode===toNode&&w.toPort===toPort);
  if(existing&&!det){
    G.wires=G.wires.filter(w=>w!==existing);
    logCut(existing);
    finishConnectUI();return;
  }
  G.wires=G.wires.filter(w=>!(w.toNode===toNode&&w.toPort===toPort));
  G.wires.push({fromNode,fromPort,toNode,toPort,_active:false});
  log((det?'Moved: ':'')+def.name+' → '+tdef.name,'info');
  finishConnectUI();
}

document.addEventListener('mousemove',e=>{
  const r=canvasWrap.getBoundingClientRect();
  const sx=e.clientX-r.left,sy=e.clientY-r.top;
  if(isPanning){
    vp.x=panOrigin.x+(e.clientX-panStart.x);vp.y=panOrigin.y+(e.clientY-panStart.y);
    applyViewport();return;
  }
  const{x:wx,y:wy}=screenToWorld(sx,sy);
  if(G.draggingNode){
    const n=G.nodes[G.draggingNode];
    const gx=wx-G.draggingOffset.x,gy=wy-G.draggingOffset.y;
    n.x=Math.round(e.shiftKey?Math.round(gx/CELL)*CELL:gx);   // free by default, Shift snaps to the grid
    n.y=Math.round(e.shiftKey?Math.round(gy/CELL)*CELL:gy);
    renderNode(G.draggingNode);renderAllWires();
  }
  if(connectStart){
    const p1=getPortPos(connectStart.nodeId,'out',connectStart.idx);
    const{x:wmx,y:wmy}=screenToWorld(sx,sy);
    const cx=(p1.x+wmx)/2;
    tempWireSvg.innerHTML=`<path d="M${p1.x},${p1.y} C${cx},${p1.y} ${cx},${wmy} ${wmx},${wmy}" stroke="${WIRE_COLOR[document.body.dataset.wire]||"#4f9eff"}" stroke-width="${2/vp.zoom}" fill="none" stroke-dasharray="${5/vp.zoom},${3/vp.zoom}"/>`;
  }
});
document.addEventListener('mouseup',e=>{
  document.body.classList.remove('connecting');
  if(isPanning){isPanning=false;return;}
  if(G.draggingNode){G.draggingNode=null;renderAllWires();}
  if(connectStart){
    if(connectStart.detached)logCut(connectStart.detached);
    finishConnectUI();
  }
});
canvasWrap.addEventListener('dragover',e=>e.preventDefault());
canvasWrap.addEventListener('drop',e=>{
  e.preventDefault();
  const defId=e.dataTransfer.getData('defId');
  if(!defId)return;
  const r=canvasWrap.getBoundingClientRect();
  const{x,y}=screenToWorld(e.clientX-r.left,e.clientY-r.top);
  spawnNode(defId,x,y);
});

function openUpgrade(id, event) {
  if (event) event.stopPropagation(); // ◄ CRITICAL: Prevents click passing through to the node!
  
  const n = G.nodes[id];
  if (!n) return;
  const def = MODULE_DEFS.find(d => d.id === n.defId);
  if (!def || !def.upgrades) return;

  // Track the node we are editing
  window.currentUpgradeNodeId = id;

  document.getElementById('upg-title').textContent = `Upgrade ${def.name}`;
  
  // Render each individual upgrade type defined for this module
  const html = def.upgrades.map(upg => {
    const curLvl = n.upgLevels?.[upg.stat] || 0;
    const maxLvl = upg.levels.length;
    const isMaxed = curLvl >= maxLvl;
    
    const currentVal = curLvl === 0 ? upg.base : upg.levels[curLvl - 1];
    const nextVal = isMaxed ? null : upg.levels[curLvl];
    const cost = isMaxed ? null : upg.costs[curLvl];

    return `
      <div class="upg-row">
        <div>
          <strong>${upg.label}</strong> (Lvl ${curLvl}/${maxLvl})
          <div class="upg-stat">Current: ${currentVal}${upg.unit} ${!isMaxed ? `➔ Next: ${nextVal}${upg.unit}` : ''}</div>
        </div>
        <div>
          ${isMaxed ? 
            `<span class="upg-maxed">MAX</span>` : 
            `<button class="upg-btn" ${G.money < cost ? 'disabled' : ''} onclick="buyNodeUpgrade('${id}', '${upg.stat}', ${cost})">
              ${cost.toLocaleString()} ⬡
             </button>`
          }
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('upg-content').innerHTML = html;
  document.getElementById('upg-modal').classList.add('open');
}

function buyNodeUpgrade(nodeId, statKey, cost) {
  if (G.money < cost) return;
  
  const n = G.nodes[nodeId];
  if (!n) return;

  G.money -= cost;
  if (!n.upgLevels) n.upgLevels = {};
  n.upgLevels[statKey] = (n.upgLevels[statKey] || 0) + 1;

  log(`Upgraded module stat: ${statKey}`, 'info');
  
  updateStats();
  renderNode(nodeId);
  openUpgrade(nodeId); 
}

function closeUpgrade() {
  document.getElementById('upg-modal').classList.remove('open');
  window.currentUpgradeNodeId = null;
}

function doUpgrade(id,stat){
  const n=G.nodes[id];
  const def=MODULE_DEFS.find(d=>d.id===n.defId);
  const upg=def.upgrades.find(u=>u.stat===stat);
  if(!upg)return;
  const lvl=n.upgLevels?.[stat]||0;
  if(lvl>=upg.levels.length)return;
  const cost=upg.costs[lvl];
  if(G.money<cost){log('Not enough money','err');return;}
  G.money-=cost;
  if(!n.upgLevels)n.upgLevels={};
  n.upgLevels[stat]=(n.upgLevels[stat]||0)+1;
  log(def.name+' — '+upg.label+' upgraded to level '+(lvl+1),'info');
  openUpgrade(id,{stopPropagation:()=>{}});
  updateStats();
}
function closeUpgrade(){document.getElementById('upg-modal').classList.remove('open');G.upgModal=null;}
