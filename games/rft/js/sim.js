// Render's File Tycoon: running the game: the engine steps in fixed slices of time (so the speed of the screen
// changes nothing), then the top bar, the modules and the wires are drawn.

/* ── TOP BAR ── */
function barClass(pct){return pct>90?'crit':pct>70?'warn':'ok';}
function updateHUD(){
  const r=G.pc;if(!r)return;
  const set=(id,v)=>{const e=document.getElementById(id);if(e&&e.textContent!==v)e.textContent=v;};
  const bar=(id,pct,cls)=>{const e=document.getElementById(id);if(!e)return;e.style.width=Math.max(0,Math.min(100,pct))+'%';e.className='hud-bar-fill '+(cls||barClass(pct));};
  const cpuPct=Math.round(r.cpu/r.cpuCap*100);
  set('hud-cpu-val',Math.round(r.cpu)+'%');set('hud-cpu-pct',cpuPct+'%');set('hud-cpu-sub',hwGet('cpu').name);bar('hud-cpu-bar',cpuPct);
  const ramPct=Math.round(r.ram/r.ramCap*100);
  set('hud-ram-val',r.ram.toFixed(1)+' / '+r.ramCap+' GB');set('hud-ram-sub',hwGet('ram').sub);bar('hud-ram-bar',ramPct);
  const diskPct=Math.round(r.disk/r.diskCap*100);
  set('hud-disk-val',(r.disk<10?r.disk.toFixed(1):Math.round(r.disk))+' / '+r.diskCap+' GB');set('hud-disk-sub',hwGet('storage').name.split(' ').slice(-2).join(' '));bar('hud-disk-bar',diskPct);
  const tempPct=Math.round((r.temp-PACE.ambientC)/(PACE.maxC-PACE.ambientC)*100);
  set('hud-temp-val',Math.round(r.temp)+'°C');
  set('hud-temp-sub',r.throttle<1?'⚠ Too hot · processors at '+Math.round(r.throttle*100)+'%':hwGet('cooler').name);
  bar('hud-temp-bar',tempPct,r.temp>=PACE.throttleC?'crit':r.temp>=PACE.throttleC-10?'warn':'ok');
}

/* ── THE MARKET'S EFFECT ON A SALE (world.js keeps the prices) ── */
function marketMult(type,defId){return RFTE.marketMult(RD,MARKET.prices,type,defId);}

/* ── GAME LOOP ── */
let lastTick=null,acc=0,paused=false;   // the menu pauses the game (the time is caught up as time away when it closes)
let lastSaleLog=0;
const SIM={
  market:marketMult,
  onSale(f,paid,n){
    if(G.soldCount===100)setFlag('rft_sold_100');
    if(G.soldCount===1000)setFlag('rft_sold_1000');
    // sales can come many times a second: the Log gets at most one a second
    if(G.clock-lastSaleLog<1)return;lastSaleLog=G.clock;
    log(`Sold ${f.type} (${fmtSize(f.sizeMB)}) → ${fmtMoney(paid)} · ${TYPE_TICKER[f.type]} ×${marketMult(f.type,n.defId).toFixed(2)}${f.tags.length?' ['+f.tags.join(',')+']':''}${f.corrupt?' ⚠CORRUPT':''}`,f.corrupt?'err':'ok',false);
  },
  onBounty(f,paid){log('Honeypot trapped a corrupt '+f.type+' → '+fmtMoney(paid),'info',false);}
};
// the next frame is asked for first, so one error can never stop the game (it's reported once a minute instead)
function gameTick(ts){
  requestAnimationFrame(gameTick);
  try{tick(ts);}catch(e){if(!(gameTick.err>ts-60000)){gameTick.err=ts;console.error('[RFT]',e);}}
}
function tick(ts){
  if(paused){lastTick=null;return;}
  if(lastTick==null)lastTick=ts;
  acc+=Math.min((ts-lastTick)/1000,0.5);lastTick=ts;
  let steps=0;const e0=G.totalEarned;
  while(acc>=PACE.step&&steps<10){
    RFTE.step(RD,G,PACE.step,SIM);acc-=PACE.step;steps++;
  }
  if(G.totalEarned>e0)G.incomeLog.push({t:G.clock,v:G.totalEarned-e0});
  // drawing is the slow part: at most 30 times a second
  if(ts-(gameTick.drawn||0)>=33){
    gameTick.drawn=ts;
    renderNode.loop=true;Object.keys(G.nodes).forEach(renderNode);renderNode.loop=false;renderAllWires();
    if(ts-(gameTick.hud||0)>=100){gameTick.hud=ts;updateHUD();updateStats();}
  }
  // income per second: what was earned in the last 15 game-seconds
  while(G.incomeLog.length&&G.incomeLog[0].t<G.clock-15)G.incomeLog.shift();
  G.incomePs=G.incomeLog.reduce((a,e)=>a+e.v,0)/Math.max(1,Math.min(15,G.clock-(G.startClock||0)));
}

function updateStats(){
  document.getElementById('st-money').textContent=fmtMoney(G.money);
  document.getElementById('st-ips').textContent=(G.incomePs<10?G.incomePs.toFixed(1):Math.round(G.incomePs).toLocaleString())+' ⬡/s';
  document.getElementById('st-sold').textContent=G.soldCount.toLocaleString();
  document.getElementById('st-total').textContent=fmtMoney(G.totalEarned);
  RFTBOT.check();
}
