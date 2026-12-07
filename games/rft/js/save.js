// Render's File Tycoon: saving: the browser save (rft_save_v1), save slots, save files you can download and load,
// and the setup earning while you're away.
/* ── SAVE SYSTEM ── */
const SAVE_KEY='rft_save_v1';
let noSave=false;
/** The whole game as plain data: what a save, a save slot and a save file all hold. */
function serialize(){
  return {
    v:1,money:G.money,totalEarned:G.totalEarned,soldCount:G.soldCount,nextId:G.nextId,
    rate:G.steady||0,at:awaySince||Date.now(),
    HW:Object.assign({},HW),claimed:CLAIMED,
    nodes:Object.values(G.nodes).map(n=>({id:n.id,defId:n.defId,x:n.x,y:n.y,upgLevels:n.upgLevels||{},seeds:n.seeds||undefined,trapped:n._trapped||undefined})),
    wires:G.wires.map(w=>({fromNode:w.fromNode,fromPort:w.fromPort,toNode:w.toNode,toPort:w.toPort})),
    vp:{x:vp.x,y:vp.y,zoom:vp.zoom}
  };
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
  if(!d||d.v!==1)return false;
  try{
    Object.keys(G.nodes).forEach(id=>document.getElementById('node_'+id)?.remove());
    G.nodes={};G.wires=[];G.incomeLog=[];G.incomePs=0;
    Object.keys(HW).forEach(k=>{HW[k]=0;});
    G.money=+d.money||0;G.totalEarned=+d.totalEarned||0;G.soldCount=+d.soldCount||0;G.nextId=+d.nextId||1;
    G.steady=Math.max(0,+d.rate||0);savedAt=+d.at||0;
    CLAIMED=d.claimed||{};
    Object.keys(HW).forEach(k=>{
      const i=d.HW&&d.HW[k];
      if(Number.isInteger(i)&&i>=0&&i<HW_SLOTS[k].tiers.length)HW[k]=i;
    });
    (d.nodes||[]).forEach(s=>{
      if(!MODULE_DEFS.find(m=>m.id===s.defId))return;
      G.nodes[s.id]={id:s.id,defId:s.defId,x:s.x,y:s.y,progress:0,queue:[],state:'idle',
        upgLevels:s.upgLevels||{},_sellTimer:0,_slots:[],_bwOut:0,seeds:Array.isArray(s.seeds)?s.seeds.slice(0,500):undefined,_trapped:s.trapped};
    });
    // seeds copied into several Seeders before a file could seed in only one: each file keeps its first copy
    const seen=new Set();
    Object.values(G.nodes).forEach(n=>{if(!n.seeds)return;n.seeds=n.seeds.filter(sd=>{const k=sd.type+':'+sd.val;if(seen.has(k))return false;seen.add(k);return true;});});
    G.wires=(d.wires||[]).filter(w=>G.nodes[w.fromNode]&&G.nodes[w.toNode]).map(w=>({
      fromNode:w.fromNode,fromPort:w.fromPort,toNode:w.toNode,toPort:w.toPort,_active:false}));
    Object.keys(G.nodes).forEach(renderNode);
    renderAllWires();
    if(d.vp&&isFinite(d.vp.zoom)){vp={x:+d.vp.x||0,y:+d.vp.y||0,zoom:d.vp.zoom};applyViewport();}
    updateStats();
    return true;
  }catch(e){console.error('[RFT] Save could not be loaded:',e);return false;}
}
function resetSave(){
  if(!confirm('Delete your saved progress and start over?'))return;
  noSave=true;
  try{localStorage.removeItem(SAVE_KEY);}catch(e){}
  location.reload();
}
/* ── SAVE SLOTS AND SAVE FILES (the recode, Dec 2026): three named slots in this browser, and .json files you can
   download, keep, move to another computer and load again. A save file is { game:'rft', v:1, name, at, save }. ── */
const SLOTS=3;
const slotKey=i=>'rft_slot_'+i;
function slotInfo(i){try{const s=JSON.parse(localStorage.getItem(slotKey(i)));return s&&s.save&&s.save.v===1?s:null;}catch(e){return null;}}
function saveToSlot(i,name){
  const wrap={game:'rft',v:1,name:String(name||'Slot '+i).slice(0,40),at:Date.now(),earned:G.totalEarned,modules:Object.keys(G.nodes).length,save:serialize()};
  try{localStorage.setItem(slotKey(i),JSON.stringify(wrap));log('Saved to slot '+i+': '+wrap.name+'.','ok');return true;}
  catch(e){log('Could not save (browser storage is blocked or full).','err');return false;}
}
function loadFromSlot(i){const s=slotInfo(i);if(!s||!applySave(s.save))return false;saveGame();log('Loaded '+s.name+'.','ok');return true;}
function deleteSlot(i){try{localStorage.removeItem(slotKey(i));}catch(e){}}
function downloadSave(name){
  const wrap={game:'rft',v:1,name:String(name||'My factory').slice(0,40),at:Date.now(),save:serialize()};
  const blob=new Blob([JSON.stringify(wrap,null,1)],{type:'application/json'});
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
      const save=w&&w.game==='rft'?w.save:w&&w.v===1&&w.nodes?w:null;   // a bare save works too
      if(!save||!applySave(save))return no(new Error('That isn\'t a File Tycoon save.'));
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
/* ── AWAY: the setup keeps earning while the tab is in the background or closed (browsers pause the game, so
   it's worked out when you come back: your steady income rate × the time away, up to 12 hours) ── */
const AWAY={capMs:12*3600*1000,minMs:10*1000};
var awaySince=0,savedAt=0;
function fmtAway(ms){const m=Math.round(ms/60000);return m<60?m+' min':Math.floor(m/60)+'h '+String(m%60).padStart(2,'0')+'m';}
function comeBack(ms){
  if(!(ms>=AWAY.minMs)||!(G.steady>0))return;
  const t=Math.min(ms,AWAY.capMs),gain=G.steady*t/1000;
  if(gain<1)return;
  G.money+=gain;G.totalEarned+=gain;
  log(`🌙 While you were away (${fmtAway(t)}${ms>AWAY.capMs?', the most it counts':''}), your setup kept running: +${fmtMoney(gain)}`,'ok');
  updateStats();saveGame();
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){awaySince=Date.now();saveGame();return;}
  const ms=awaySince?Date.now()-awaySince:0;awaySince=0;lastTick=0;
  comeBack(ms);
});
