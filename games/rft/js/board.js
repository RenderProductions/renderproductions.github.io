// Render's File Tycoon: the board: the canvas, panning and zooming, the module list, hardware, nodes, wires and
// connecting them, and upgrades.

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

/* ── POINTER: moving around and picking modules (the logic recode, Dec 2026)
   Drag the empty board to pan (mouse, pen or one finger); two fingers pinch to zoom. Shift+drag the empty board to
   draw a selection box. Click a module to select it, Shift/Ctrl+click to add or remove it; dragging any selected
   module moves the whole selection (hold Alt to snap to the grid). Double-click a module for its upgrades.
   Keys: Delete removes the selection, Ctrl+A selects everything, Esc clears it, arrows nudge it, U upgrades and D
   removes the module under the pointer. ── */
const SEL=new Set();
function select(ids,add){
  if(!add)SEL.clear();
  ids.forEach(id=>{if(G.nodes[id])SEL.add(id);});
  paintSelection();
}
function paintSelection(){
  [...SEL].forEach(id=>{if(!G.nodes[id])SEL.delete(id);});
  const rm=document.getElementById('rm-btn');if(rm)rm.hidden=!SEL.size;   // touch screens: a button to remove what's selected
  document.querySelectorAll('#node-layer .node').forEach(el=>el.classList.toggle('selected',SEL.has(el.id.slice(5))));
}
const ptrs=new Map();   // pointers down on the board: id → {x,y}
let gesture=null;       // {kind:'pan'|'box'|'move'|'pinch', ...}
let lastClick={};
const DRAG_START=4;     // px: less than this is a click, not a drag
const boardXY=e=>{const r=canvasWrap.getBoundingClientRect();return screenToWorld(e.clientX-r.left,e.clientY-r.top);};
function marquee(){let m=document.getElementById('marquee');if(!m){m=document.createElement('div');m.id='marquee';document.getElementById('viewport').appendChild(m);}return m;}

canvasWrap.addEventListener('pointerdown',e=>{
  if(e.target.closest('.port')||connectStart)return;   // ports make wires (their own handlers)
  // only the board itself: the toolbar, the tips and anything else floating over it keep their own clicks
  if(e.target!==canvasWrap&&!e.target.closest('#viewport'))return;
  if(e.button===2)return;
  ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY});
  canvasWrap.setPointerCapture(e.pointerId);
  // a second finger: pinch to zoom (and pan with the middle of the two)
  if(ptrs.size===2){
    const [a,b]=[...ptrs.values()];
    gesture={kind:'pinch',dist:Math.hypot(a.x-b.x,a.y-b.y)||1,mid:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},vp:{...vp}};
    return;
  }
  if(ptrs.size>2)return;
  const nodeEl=e.target.closest('.node');
  const start={x:e.clientX,y:e.clientY};
  if(nodeEl&&e.button===0){
    const id=nodeEl.id.slice(5);
    if(e.shiftKey||e.ctrlKey||e.metaKey){
      if(SEL.has(id))SEL.delete(id);else SEL.add(id);
      paintSelection();gesture={kind:'none'};return;
    }
    if(!SEL.has(id))select([id]);
    const p=boardXY(e);
    gesture={kind:'move',start,started:false,from:p,orig:[...SEL].map(k=>({id:k,x:G.nodes[k].x,y:G.nodes[k].y}))};
    e.preventDefault();
    return;
  }
  if(e.button===0&&e.shiftKey){gesture={kind:'box',start,from:boardXY(e),add:true};e.preventDefault();return;}
  gesture={kind:'pan',start,started:false,vp:{...vp}};
  e.preventDefault();
});
canvasWrap.addEventListener('pointermove',e=>{
  if(!ptrs.has(e.pointerId)||!gesture)return;
  ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY});
  const g=gesture;
  if(g.kind==='pinch'&&ptrs.size>=2){
    const [a,b]=[...ptrs.values()],r=canvasWrap.getBoundingClientRect();
    const dist=Math.hypot(a.x-b.x,a.y-b.y)||1,mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    const z=Math.min(3,Math.max(0.2,g.vp.zoom*dist/g.dist));
    const mx=g.mid.x-r.left,my=g.mid.y-r.top;
    vp.zoom=z;vp.x=mx-(mx-g.vp.x)*(z/g.vp.zoom)+(mid.x-g.mid.x);vp.y=my-(my-g.vp.y)*(z/g.vp.zoom)+(mid.y-g.mid.y);
    applyViewport();return;
  }
  const moved=Math.hypot(e.clientX-g.start.x,e.clientY-g.start.y)>=DRAG_START;
  if(g.kind==='pan'){
    if(!g.started&&!moved)return;
    g.started=true;canvasWrap.classList.add('panning');
    vp.x=g.vp.x+(e.clientX-g.start.x);vp.y=g.vp.y+(e.clientY-g.start.y);applyViewport();
  }else if(g.kind==='move'){
    if(!g.started&&!moved)return;
    g.started=true;arrangeUndo=null;
    const p=boardXY(e),dx=p.x-g.from.x,dy=p.y-g.from.y;
    const lead=g.orig[0],snap=e.altKey;
    // snapping moves the first module onto the grid, and the rest keep their places around it
    const sx=snap?Math.round((lead.x+dx)/CELL)*CELL-lead.x:dx,sy=snap?Math.round((lead.y+dy)/CELL)*CELL-lead.y:dy;
    g.orig.forEach(o=>{const n=G.nodes[o.id];if(!n)return;n.x=Math.round(o.x+sx);n.y=Math.round(o.y+sy);renderNode(o.id);});
    renderAllWires();
  }else if(g.kind==='box'){
    const p=boardXY(e),m=marquee();
    const x=Math.min(p.x,g.from.x),y=Math.min(p.y,g.from.y),w=Math.abs(p.x-g.from.x),h=Math.abs(p.y-g.from.y);
    Object.assign(m.style,{display:'block',left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
    g.rect={x,y,w,h};
  }
});
function endPointer(e){
  if(!ptrs.has(e.pointerId))return;
  ptrs.delete(e.pointerId);
  const g=gesture;
  if(ptrs.size){if(g&&g.kind==='pinch'){const [a]=[...ptrs.values()];gesture={kind:'pan',start:a,started:true,vp:{...vp}};}return;}
  gesture=null;canvasWrap.classList.remove('panning');
  if(!g)return;
  if(g.kind==='pan'&&!g.started&&e.type==='pointerup')select([]);   // a click on the empty board clears the selection
  if(g.kind==='move'&&g.started)saveGame();
  // two clicks on the same module, close together: its upgrades (the module's insides are redrawn all the time, so
  // the browser's own double-click can't be relied on)
  if(g.kind==='move'&&!g.started&&e.type==='pointerup'){
    const id=g.orig.length===1?g.orig[0].id:[...SEL].find(k=>{const el=document.getElementById('node_'+k);return el&&el.contains(document.elementFromPoint(e.clientX,e.clientY));});
    const now=performance.now();
    if(id&&lastClick.id===id&&now-lastClick.at<400){lastClick={};openUpgrade(id);}
    else lastClick={id,at:now};
  }
  if(g.kind==='box'){
    marquee().style.display='none';
    const r=g.rect;
    if(r)select(Object.keys(G.nodes).filter(id=>{const n=G.nodes[id],el=document.getElementById('node_'+id);const w=el?el.offsetWidth:170,h=el?el.offsetHeight:110;return n.x<r.x+r.w&&n.x+w>r.x&&n.y<r.y+r.h&&n.y+h>r.y;}),true);
  }
}
canvasWrap.addEventListener('pointerup',endPointer);
canvasWrap.addEventListener('pointercancel',endPointer);
canvasWrap.addEventListener('contextmenu',e=>{if(e.target.closest('.node')||e.target===canvasWrap)e.preventDefault();});


function removeSelected(){
  const ids=[...SEL];if(!ids.length)return;
  if(ids.length>3&&!confirm('Remove '+ids.length+' modules? Half of what they cost comes back.'))return;
  ids.forEach(id=>deleteNode(id));SEL.clear();
}
window.addEventListener('keydown',e=>{
  if(e.target.matches('input,textarea,select')||document.body.classList.contains('menu-open'))return;
  if(document.getElementById('upg-modal').classList.contains('open')||document.getElementById('term-modal').classList.contains('open'))return;
  const key=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
  if(mod&&key==='a'){e.preventDefault();select(Object.keys(G.nodes));return;}
  if(key==='delete'||key==='backspace'){if(SEL.size){e.preventDefault();removeSelected();}return;}
  if(key==='escape'&&SEL.size&&!connectStart){select([]);e.stopImmediatePropagation();return;}
  const arrows={arrowleft:[-1,0],arrowright:[1,0],arrowup:[0,-1],arrowdown:[0,1]};
  if(arrows[key]&&SEL.size){
    e.preventDefault();const step=e.shiftKey?CELL:4;
    SEL.forEach(id=>{const n=G.nodes[id];if(n){n.x+=arrows[key][0]*step;n.y+=arrows[key][1]*step;renderNode(id);}});
    renderAllWires();arrangeUndo=null;return;
  }
  if(mod)return;
  if(hoveredNodeId!==null){
    if(key==='u')openUpgrade(hoveredNodeId);
    else if(key==='d'){const id=hoveredNodeId;hoveredNodeId=null;SEL.delete(id);deleteNode(id);}
  }
},true);

/* ── SIDEBAR ── */
function renderSidebar(){
  const ml=document.getElementById('module-list');
  // the search box: every word has to match the module's name, description or category
  const words=(document.getElementById('mod-search')?.value||'').toLowerCase().split(/\s+/).filter(Boolean);
  const shown=m=>(!m.locked||hasFlag(m.locked))&&words.every(w=>(m.name+' '+m.desc+' '+m.cat+' '+(m.fileType||'')).toLowerCase().includes(w));
  const cats=[...new Set(MODULE_DEFS.filter(shown).map(m=>m.cat))];
  ml.innerHTML=(cats.length?'':'<div class="mod-empty">No module matches that.</div>')+cats.map(cat=>`
    <div class="cat-label">${cat}</div>
    ${MODULE_DEFS.filter(m=>m.cat===cat&&shown(m)).map(m=>`
      <div class="mod-card${m.locked?' is-secret':''}" draggable="true" data-def="${m.id}">
        <div class="mod-card-name"><i class="ti ${m.icon}" style="font-size:10px;margin-right:2px"></i>${m.name}</div>
        <div class="mod-card-desc">${m.desc}</div>
        <div class="mod-card-cost">${(p=>p===0?'Free':p.toLocaleString()+' ⬡')(priceNext(m.id))}${RFTE.countOf(G,m.id)?' · '+RFTE.countOf(G,m.id)+' placed':''}</div>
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

document.getElementById('mod-search').addEventListener('input',()=>renderSidebar());
document.getElementById('mod-search').addEventListener('keydown',e=>{
  // Enter drops the first match in the middle of the board; Esc clears the search
  if(e.key==='Enter'){const c=document.querySelector('#module-list .mod-card');if(c)c.click();}
  if(e.key==='Escape'){e.target.value='';renderSidebar();e.stopPropagation();}
});

/* ── HARDWARE PANEL ── */
function openHardware(){
  const content=document.getElementById('hw-content');
  content.innerHTML=Object.entries(HW_SLOTS).map(([key,slot])=>{
    const cur=G.hw[key];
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
  if(tierIdx!==G.hw[key]+1)return;
  G.hw[key]=tierIdx;
  log('Installed: '+tier.name,'info');
  if(key==='cpu'&&tierIdx===HW_SLOTS.cpu.tiers.length-1)RFTBOT.unlock('rft_gregulator');
  if(Object.keys(G.hw).every(k=>G.hw[k]>=1))RFTBOT.unlock('rft_fresh_install');
  updateStats();
  updateHUD();
  openHardware(); // refresh panel
}

function closeHardware(){showTab('build');}

function spawnNode(defId,x,y){
  const def=RD.byId[defId];
  if(!def)return;
  if(def.locked&&!hasFlag(def.locked))return;
  const price=priceNext(defId);
  if(G.money<price){log('Not enough money for '+def.name+' ('+fmtMoney(price)+')','err');return;}
  G.money-=price;
  const id=RFTE.addNode(G,defId,Math.round(x),Math.round(y));   // free placement (hold Shift while dragging to snap)
  renderNode(id);renderSidebar();
  log('Placed '+def.name+(price>0?' (-'+price.toLocaleString()+' ⬡)':''),'info');
  updateStats();
}

/* ── Ports ── */
function portLabelIn(n,def,i,p){return def.inLabels?def.inLabels[i]:p;}
function getEffectiveInputs(n,def){return def.inputs||[];}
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
  
  const st=n.st||'idle';
  const cls='node cat-'+def.cat.replace(/[^A-Za-z]/g,'').toLowerCase()+(st==='active'?' active':st==='error'?' error':st==='waiting'?' waiting':st==='uploading'?' uploading':'')+(hoveredNodeId===id?' hovered':'')+(SEL.has(id)?' selected':'');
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
  const q=(n.queue||[]).length,cap=RFTE.capOf(RD,n);
  const queueLine=()=>`<div class="node-stat">Queue: ${q}/${cap}</div>`;
  switch(def.kind){
    case 'link':{
      const dl=nodeStat(n,'dlSpeed'),ul=nodeStat(n,'ulSpeed'),nic=hwGet('nic').maxBwMBs;
      body=`<div class="node-stat">DL: ${fmtSpeed(Math.min(dl,nic))} · UL: ${fmtSpeed(Math.min(ul,nic))}</div>`;
      const feeds=G.wires.filter(w=>w.fromNode===id).length;
      if(feeds)body+=`<div class="node-stat hi">↗ feeding ${feeds} module${feeds>1?'s':''}</div>`;
      if(dl>nic)body+=`<div class="node-stat warn">⚠ Network card caps it at ${fmtSpeed(nic)}</div>`;
      break;}
    case 'downloader':{
      const fd=FILE_DEFS[def.fileType],slots=nodeStat(n,'slots')||1,s=n.slots||[],busy=s.filter(x=>x&&!x.done).length;
      body=`<div class="node-stat">${fd.sizeLabel} · ${s.filter(Boolean).length}/${slots} slots · ${(fd.ramMB*slots/1024).toFixed(1)} GB RAM</div>`;
      if(n.speed>0)body+=`<div class="node-stat hi">${fmtSpeed(n.speed)}${busy?' · ~'+fmtTime(fd.sizeMB/(n.speed/busy))+'/file':''}</div>`;
      for(let i=0;i<Math.min(slots,4);i++){const x=s[i];body+=progBar(x?(x.done?1:x.mb/fd.sizeMB):0,def.color);}
      break;}
    case 'processor':{
      const pt=nodeStat(n,'procTime'),vb=nodeStat(n,'valBonus');
      body=`<div class="node-stat">${fmtTime(pt)}/file${vb?' · +'+vb+'%':''}${def.procType==='compressor'?' · −'+nodeStat(n,'compRatio')+'% size':''} · ${PROC_CPU[def.procType]||0}% CPU · ${+RFTE.heatOf(RD,n).toFixed(1)} heat</div>`+queueLine();
      body+=progBar(n.job?n.progress:0,def.color);
      break;}
    case 'uploader':{
      const th=nodeStat(n,'threads')||1,t=n.threads||[];
      body=`<div class="node-stat">${th} thread${th>1?'s':''} · up to ${fmtSpeed(PACE.threadCap)} each</div>`+queueLine();
      if(n.speed>0)body+=`<div class="node-stat hi">${fmtSpeed(n.speed)} uploading</div>`;
      for(let i=0;i<Math.min(th,4);i++){const x=t[i];body+=progBar(x?x.p:0,'var(--purple)');}
      break;}
    case 'seller':{
      const comm=nodeStat(n,'commission')??20,sm=nodeStat(n,'sellMult')||1,delay=n.delay||nodeStat(n,'sellDelay')/RFTE.netFactor(RD,G);
      body=`<div class="node-stat">${sm.toFixed(1)}× value · ${comm}% fee · 1 sale/${fmtTime(delay)}</div>`+queueLine();
      if(n.lastSell)body+=`<div class="node-stat hi">Last: ${fmtMoney(n.lastSell)}</div>`;
      body+=progBar(q?(n.timer||0)/delay:0,def.color);
      break;}
    case 'seeder':{
      body=`<div class="node-stat">Seeding ${(n.seeds||[]).length}/${nodeStat(n,'seedSlots')} files · ${nodeStat(n,'seedRate')}%/min</div><div class="node-stat hi">+${(n.seedPs||0).toFixed((n.seedPs||0)<10?2:0)} ⬡/s</div>`;
      break;}
    case 'mirror':{
      const mm=nodeStat(n,'mirrorMult');
      body=`<div class="node-stat">${+mm.toFixed(2)}× per copy · ${+(mm*2).toFixed(2)}× total</div>`+queueLine();
      break;}
    case 'sorter':{
      body=`<div class="node-stat">≥ ${nodeStat(n,'cutoffMB')} MB → large · ${fmtTime(nodeStat(n,'sortTime'))}/file</div>`+queueLine();
      break;}
    case 'honeypot':{
      body=`<div class="node-stat">Bounty ${nodeStat(n,'bounty').toFixed(1)}× value</div><div class="node-stat hi">Trapped: ${n.trapped||0}${n.lastBounty?' · last '+fmtMoney(n.lastBounty):''}</div>`+queueLine();
      break;}
    case 'scheduler':{
      body=`<div class="node-stat">Bypass while CPU ≥ ${nodeStat(n,'schedThresh')}%</div><div class="node-stat${n.bypass?' warn':''}">${n.bypass?'CPU busy: bypassing':'Sending to process'}</div>`+queueLine();
      break;}
    default:{   // buffer, priority, backup
      body=queueLine();
      if(def.kind==='backup')body=`<div class="node-stat">${fmtTime(nodeStat(n,'recoverTime'))}/file · repairs corrupt files</div>`+body;
      body+=progBar(q/cap,fillColor(q/cap,'var(--accent)'));
    }
  }
  if(n.why&&(n.st==='waiting'||n.st==='idle'))body+=`<div class="node-stat warn">⚠ ${n.why}</div>`;

  // ─── UPDATED: CLEAN INNERHTML HEAD TEMPLATE (NO BUTTONS AT ALL) ───
  if(el._c!==def.color){el.style.setProperty('--c',def.color);el._c=def.color;}
  const html=`
    <div class="node-head">
      <i class="ti ${def.icon} node-icon"></i>
      <span class="node-title">${def.name}</span>
      <span class="node-led" title="${st==='active'||st==='uploading'?'Working':st==='waiting'?'Waiting'+(n.why?': '+n.why:''):'Idle'}"></span>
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
    // pointer events, so wires work with a finger as well as a mouse
    p.addEventListener('pointerdown',e=>{
      e.stopPropagation();
      if(e.pointerType==='mouse'&&e.button!==0)return;
      if(connectStart&&connectStart.tap){endConnect(id,p.dataset.type,+p.dataset.idx);connectStart=null;return;}   // second tap of tap-to-wire
      if(p.hasPointerCapture&&p.hasPointerCapture(e.pointerId))p.releasePointerCapture(e.pointerId);   // a finger lifts over the port it ends on
      startConnect(e,id,p.dataset.type,+p.dataset.idx);
      if(connectStart)connectStart.from={id,type:p.dataset.type,idx:+p.dataset.idx,x:e.clientX,y:e.clientY};
    });
    p.addEventListener('pointerup',e=>{
      e.stopPropagation();
      const cs=connectStart;if(!cs)return;
      // a tap (not a drag) on a port with a finger: the wire waits for a second tap on the port it should go to
      const f=cs.from;
      if(e.pointerType!=='mouse'&&f&&f.id===id&&f.type===p.dataset.type&&f.idx===+p.dataset.idx&&Math.hypot(e.clientX-f.x,e.clientY-f.y)<10){cs.tap=true;return;}
      endConnect(id,p.dataset.type,+p.dataset.idx);
    });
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
function deleteNode(id){
  const n=G.nodes[id];if(!n)return;
  createBinaryExplosion(n.x+85,n.y+65);
  // half back: of what the last copy of this module cost, and of its upgrades
  const back=Math.floor(PACE.refund*(RFTE.priceOf(RD,n.defId,RFTE.countOf(G,n.defId)-1)+RFTE.upgradesSpent(RD,n)));
  G.money+=back;
  G.wires=G.wires.filter(w=>w.fromNode!==id&&w.toNode!==id);
  document.getElementById('node_'+id)?.remove();
  delete G.nodes[id];
  renderAllWires();renderSidebar();updateStats();
  log('Removed '+(defOf(n)||{}).name+(back?' (+'+fmtMoney(back)+' back)':''),'info');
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
  // an input takes any number of wires (they merge), and an output can feed any number of modules
  G.wires.push({fromNode,fromPort,toNode,toPort,_active:false});
  log((det?'Moved: ':'')+def.name+' → '+tdef.name,'info');
  finishConnectUI();
}

document.addEventListener('pointermove',e=>{
  if(connectStart&&connectStart.tap)return;   // tap-to-wire: nothing follows the finger
  const r=canvasWrap.getBoundingClientRect();
  const sx=e.clientX-r.left,sy=e.clientY-r.top;
  if(connectStart){
    const p1=getPortPos(connectStart.nodeId,'out',connectStart.idx);
    const{x:wmx,y:wmy}=screenToWorld(sx,sy);
    const cx=(p1.x+wmx)/2;
    tempWireSvg.innerHTML=`<path d="M${p1.x},${p1.y} C${cx},${p1.y} ${cx},${wmy} ${wmx},${wmy}" stroke="${WIRE_COLOR[document.body.dataset.wire]||"#4f9eff"}" stroke-width="${2/vp.zoom}" fill="none" stroke-dasharray="${5/vp.zoom},${3/vp.zoom}"/>`;
  }
});
document.addEventListener('pointerup',e=>{
  if(!connectStart)return;
  document.body.classList.remove('connecting');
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
            `<button class="upg-btn" ${G.money < cost ? 'disabled' : ''} onclick="buyNodeUpgrade('${id}', '${upg.stat}')">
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

function buyNodeUpgrade(nodeId,statKey){
  const n=G.nodes[nodeId];if(!n)return;
  const u=(defOf(n).upgrades||[]).find(x=>x.stat===statKey);if(!u)return;
  const lvl=n.upgLevels[statKey]|0;
  if(lvl>=u.levels.length)return;
  const cost=u.costs[lvl];
  if(G.money<cost){log('Not enough money','err');return;}
  G.money-=cost;
  n.upgLevels[statKey]=lvl+1;
  log(defOf(n).name+': '+u.label+' → level '+(lvl+1),'info');
  updateStats();renderNode(nodeId);openUpgrade(nodeId);
}


function closeUpgrade(){document.getElementById('upg-modal').classList.remove('open');G.upgModal=null;}
