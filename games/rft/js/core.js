// Render's File Tycoon: what the page's parts share: the game's numbers (data/rft.json, made ready by the engine),
// the hardware, module and file definitions, and number formats. The rules themselves are in engine.js.
const RD=RFTE.prepare(RFT_DATA);   // the bot reads the same data and runs the same engine to check cash-outs
const CELL=44;
let hoveredNodeId=null;

const PACE=RD.pace;
const HW_SLOTS=RD.hw;
const FILE_DEFS=RD.files;
const PROC_CPU=RD.procCpu;
const PROC_HEAT=RD.procHeat;
const MODULE_DEFS=RD.modules;
const TYPE_TICKER=RD.typeTicker;

// the game: the engine's world, plus what the page keeps while you drag and look
const uiState=()=>({upgModal:null,incomeLog:[],incomePs:0});
let G=Object.assign(RFTE.world(RD,(Date.now()&0x7fffffff)),uiState());
let CLAIMED={};   // one-time rewards already given (flags, terminal codes)

/** The hardware tier installed in a slot. */
function hwGet(slot){return HW_SLOTS[slot].tiers[G.hw[slot]|0];}
/** A module's stat at its upgrade level. */
function nodeStat(n,stat){return RFTE.stat(RD,n,stat,null);}
function defOf(n){return n&&RD.byId[n.defId];}
/** What the next copy of a module costs (copies after the first cost more; some modules' first copy is free). */
function priceNext(defId){return RFTE.priceOf(RD,defId,RFTE.countOf(G,defId));}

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
  if(!isFinite(s))return '—';
  if(s<10)return s.toFixed(1)+'s';
  if(s<60)return Math.round(s)+'s';
  const m=Math.floor(s/60);return m+'m '+Math.round(s%60)+'s';
}
function fmtMoney(n){return Math.round(n).toLocaleString()+' ⬡'}

// downloaders describe the files they fetch
(function(){
  const names={Document:'Documents',Image:'Images',Audio:'Audio',Video:'Videos',Software:'Software',Archive:'Archives',Database:'Databases',Ebook:'Ebooks'};
  MODULE_DEFS.forEach(d=>{if(d.fileType){const fd=FILE_DEFS[d.fileType];d.desc=names[d.fileType]+' ('+fd.sizeLabel+') · '+fd.ramMB+' MB RAM a slot';}});
})();
