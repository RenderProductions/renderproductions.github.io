// Render's File Tycoon: saving: the browser save, save slots, save files you can download and load, and what the
// board earns while you're away. A save holds the whole world, files in flight included (engine.js: save/load);
// saves from before the recode are moved over (removed modules are wired around and refunded).
/* ── SAVE SYSTEM ── */
const SAVE_KEY='rft_save_v1';   // the key stays: an old save in it is moved over when it loads
let noSave=false;
/** The whole game as plain data: what a save, a save slot and a save file all hold. */
function serialize(){
  return Object.assign(RFTE.save(G),{claimed:CLAIMED,at:awaySince||Date.now(),vp:{x:vp.x,y:vp.y,zoom:vp.zoom}});
}
function saveGame(manual){
  if(noSave)return;
  try{
    localStorage.setItem(SAVE_KEY,JSON.stringify(serialize()));
    if(manual===true)log('Game saved.','ok');
  }catch(e){if(manual===true)log('Could not save (browser storage is blocked).','err');}
}
function loadGame(){
  let d;
  try{d=JSON.parse(localStorage.getItem(SAVE_KEY));}catch(e){d=null;}
  return applySave(d);
}
/** Puts a saved game on the board (the board is cleared first). False if it isn't a save this game can read. */
function applySave(d){
  let W;
  try{W=RFTE.load(RD,d);}catch(e){console.error('[RFT] Save could not be read:',e);W=null;}
  if(!W)return false;
  try{
    Object.keys(G.nodes).forEach(id=>document.getElementById('node_'+id)?.remove());
    svgLayer.innerHTML='';wireEls.clear();
    G=Object.assign(W,uiState());G.startClock=G.clock;
    CLAIMED=d.claimed||W.claimed||{};
    savedAt=+d.at||0;
    Object.keys(G.nodes).forEach(renderNode);
    renderAllWires();renderSidebar();
    const v=d.vp||W.vp;
    if(v&&isFinite(v.zoom)){vp={x:+v.x||0,y:+v.y||0,zoom:v.zoom};applyViewport();}
    if(W.migrated){
      const m=W.migrated;
      log('Your factory was moved over to the new File Tycoon.'+(m.gone.length?' Modules that are gone ('+[...new Set(m.gone)].map(id=>(RD.retired[id]&&RD.retired[id].name)||id.replace(/_/g,' ')).join(', ')+') were wired around and refunded: +'+fmtMoney(m.refund)+'.':''),'ok');
    }
    updateStats();updateHUD();
    return true;
  }catch(e){console.error('[RFT] Save could not be loaded:',e);return false;}
}
function resetSave(){
  if(!confirm('Delete your saved progress and start over?'))return;
  noSave=true;
  try{localStorage.removeItem(SAVE_KEY);}catch(e){}
  location.reload();
}
/* ── SAVE SLOTS AND SAVE FILES: three named slots in this browser, and .json files you can download, keep, move to
   another computer and load again. A save file is { game:'rft', v, name, at, save }. ── */
const SLOTS=3;
const slotKey=i=>'rft_slot_'+i;
const isSave=s=>s&&(s.v===1||s.v===RFTE.VERSION)&&s.nodes;
function slotInfo(i){try{const s=JSON.parse(localStorage.getItem(slotKey(i)));return s&&isSave(s.save)?s:null;}catch(e){return null;}}
function saveToSlot(i,name){
  const wrap={game:'rft',v:RFTE.VERSION,name:String(name||'Slot '+i).slice(0,40),at:Date.now(),earned:G.totalEarned,modules:Object.keys(G.nodes).length,save:serialize()};
  try{localStorage.setItem(slotKey(i),JSON.stringify(wrap));log('Saved to slot '+i+': '+wrap.name+'.','ok');return true;}
  catch(e){log('Could not save (browser storage is blocked or full).','err');return false;}
}
function loadFromSlot(i){const s=slotInfo(i);if(!s||!applySave(s.save))return false;saveGame();log('Loaded '+s.name+'.','ok');return true;}
function deleteSlot(i){try{localStorage.removeItem(slotKey(i));}catch(e){}}
function downloadSave(name){
  const wrap={game:'rft',v:RFTE.VERSION,name:String(name||'My factory').slice(0,40),at:Date.now(),save:serialize()};
  const blob=new Blob([JSON.stringify(wrap)],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download='file-tycoon-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  log('Save file downloaded.','ok');
}
/** Reads a save file the player picked. Resolves to its name, or rejects with what's wrong with it. */
function loadSaveFile(file){
  return new Promise((ok,no)=>{
    if(!file)return no(new Error('No file picked.'));
    if(file.size>5e6)return no(new Error('That file is too big to be a save.'));
    const r=new FileReader();
    r.onerror=()=>no(new Error('That file could not be read.'));
    r.onload=()=>{
      let w;try{w=JSON.parse(r.result);}catch(e){return no(new Error('That isn\'t a save file (it isn\'t JSON).'));}
      const save=w&&w.game==='rft'?w.save:isSave(w)?w:null;   // a bare save works too
      if(!save||!applySave(save))return no(new Error('That isn\'t a File Tycoon save.'));
      savedAt=0;   // a file's own date doesn't count as time away
      saveGame();ok(w.name||file.name);
    };
    r.readAsText(file);
  });
}
// autosave, every 10 seconds unless Settings says otherwise
let autosaveTimer=null;
function setAutosave(sec){clearInterval(autosaveTimer);autosaveTimer=sec>0?setInterval(saveGame,sec*1000):null;}
setAutosave(10);
window.addEventListener('beforeunload',()=>saveGame());
/* ── AWAY: browsers pause a page in the background, so what the board earns while you're away (tab hidden, page
   closed, menu open) is worked out when you come back: the engine runs a copy of your board to measure what it
   earns a second, times the time away, up to awayCapH hours. ── */
const AWAY={capMs:PACE.awayCapH*3600*1000,minMs:10*1000};
var awaySince=0,savedAt=0;
let rateCache={key:'',rate:0};
function boardRate(){
  const key=RFTE.pack(RD,G)+'|'+Object.keys(MARKET.prices||{}).map(k=>MARKET.prices[k]).join(',');
  if(rateCache.key!==key)rateCache={key,rate:RFTE.rate(RD,G,{warm:60,measure:240,market:marketMult})};
  return rateCache.rate;
}
function fmtAway(ms){const m=Math.round(ms/60000);return m<60?m+' min':Math.floor(m/60)+'h '+String(m%60).padStart(2,'0')+'m';}
function comeBack(ms){
  if(!(ms>=AWAY.minMs)||!Object.keys(G.nodes).length)return;
  const t=Math.min(ms,AWAY.capMs),gain=Math.floor(boardRate()*t/1000);
  if(gain<1)return;
  G.money+=gain;G.totalEarned+=gain;
  log(`🌙 While you were away (${fmtAway(t)}${ms>AWAY.capMs?', the most it counts':''}), your board kept running: +${fmtMoney(gain)}`,'ok');
  updateStats();saveGame();
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){awaySince=Date.now();saveGame();return;}
  const ms=awaySince?Date.now()-awaySince:0;awaySince=0;lastTick=null;
  if(!paused)comeBack(ms);
});
