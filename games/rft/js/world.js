// Render's File Tycoon: the world outside the board: the log, arranging and clearing, the live market, frequency
// flags from the backstage, the terminal, and RendConomy (cashing out, achievements).
const logEl=document.getElementById('log-bar');
function log(msg,cls='',pop=true){
  const d=document.createElement('div');
  d.className='log-line'+(cls?' '+cls:'');
  d.textContent=msg;
  logEl.prepend(d);
  while(logEl.children.length>60)logEl.lastChild.remove();
  if(pop)toast(msg,cls);   // sales happen all the time: they only go to the Log
}

function autoLayout(){
  const cats=['Network','Downloads','Processing','Storage','Upload & Sell','Utilities'];
  const byId={};
  Object.entries(G.nodes).forEach(([id,n])=>{
    const def=MODULE_DEFS.find(d=>d.id===n.defId);
    const cat=def?def.cat:'Utilities';
    if(!byId[cat])byId[cat]=[];
    byId[cat].push(id);
  });
  let cx=40;
  cats.forEach(cat=>{
    const ids=byId[cat]||[];
    ids.forEach((id,i)=>{G.nodes[id].x=cx;G.nodes[id].y=40+i*180;renderNode(id);});
    if(ids.length)cx+=190;
  });
  renderAllWires();
  vp={x:20,y:20,zoom:1};applyViewport();
}

function clearAll(){
  if(!confirm('Remove all nodes and wires?'))return;
  Object.keys(G.nodes).forEach(id=>document.getElementById('node_'+id)?.remove());
  G.nodes={};G.wires=[];svgLayer.innerHTML='';wireEls.clear();
  log('Canvas cleared...','info');
  saveGame();
}

// ─── PLACE STEP 3 KEYBOARD LISTENER HERE ───
window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

  const key = e.key.toLowerCase();

  if (hoveredNodeId !== null) {
    if (key === 'u') {
      if (typeof openUpgrade === 'function') openUpgrade(hoveredNodeId);
    } 
    else if (key === 'd') {
      if (typeof deleteNode === 'function') {
        const targetId = hoveredNodeId;
        hoveredNodeId = null; // Clear tracking state immediately
        deleteNode(targetId);
      }
    }
  }
});

/* ── RENDER PRODUCTIONS: MARKET LINK ──
   Reads /prices.json (updated by the GitHub Action). Each file type is bought
   by one company; payouts scale with that company's price vs. its starting price.
   Keep `base` in sync with the `start` values in .github/scripts/tick.js. */
const MARKET_URL='https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io/data/prices.json';   // the bot publishes the market here
const MARKET_REFRESH_MS=60*1000;
const TICKERS={
  BNW: {base:12.80, types:['Document','Database']},
  BLU: {base:78.25, types:['Software','Archive']},
  RRM: {base:120.00,types:['Video','Audio']},
  NACH:{base:45.50, types:['Image','Ebook']}
};
const TYPE_TICKER={};
Object.keys(TICKERS).forEach(t=>TICKERS[t].types.forEach(ty=>{TYPE_TICKER[ty]=t;}));
const MARKET={prices:null,online:false};

function tickerMult(tk){
  if(!MARKET.prices||!MARKET.prices[tk])return 1;
  return Math.min(1.75,Math.max(0.5,MARKET.prices[tk]/TICKERS[tk].base));
}
function marketMult(type){return tickerMult(TYPE_TICKER[type]);}

function renderMarket(){
  const rows=document.getElementById('mkt-rows');
  const st=document.getElementById('mkt-status');
  if(!rows||!st)return;
  st.textContent=MARKET.online?'LIVE':'OFFLINE ×1.00';
  st.className=MARKET.online?'':'off';
  rows.innerHTML=Object.keys(TICKERS).map(tk=>{
    const m=tickerMult(tk);
    const cls=m>1.005?'up':m<0.995?'down':'';
    const arrow=m>1.005?' ▲':m<0.995?' ▼':'';
    return `<div class="mkt-row" title="${TICKERS[tk].types.join(', ')} sell to ${tk}"><span class="tk">${tk}</span><span class="ty">${TICKERS[tk].types.join(', ')}</span><span class="mx ${cls}">×${m.toFixed(2)}${arrow}</span></div>`;
  }).join('');
}
function loadMarket(){
  // newest of the site's copy and the bot's copy (the bot may be running the market)
  Promise.all([MARKET_URL,'https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io/data/prices.json']
    .map(u=>fetch(u+'?t='+Date.now(),{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null)))
    .then(([a,b])=>{const d=!b?a:!a?b:Date.parse(b.updated)>Date.parse(a.updated)?b:a;if(!d)throw new Error('no prices');return d;})
    .then(d=>{
      if(!d||!d.prices)throw new Error('bad data');
      MARKET.prices=d.prices;MARKET.online=true;renderMarket();
    })
    .catch(()=>{MARKET.online=false;renderMarket();})
    .then(()=>setTimeout(loadMarket,MARKET_REFRESH_MS));
}

/* ── RENDER PRODUCTIONS: FREQUENCY FLAGS ──
   The frequency scanner writes flags to localStorage 'rp_flags'.
   This game reads them and unlocks things. It also sets flags of its own
   (rft_sold_100, rft_sold_1000) that the scanner can look for. */
const FLAG_KEY='rp_flags';
function getFlags(){try{return JSON.parse(localStorage.getItem(FLAG_KEY))||{};}catch(e){return{};}}
function hasFlag(name){return !!getFlags()[name];}
function setFlag(name){
  try{
    const f=getFlags();
    if(!f[name]){f[name]=Date.now();localStorage.setItem(FLAG_KEY,JSON.stringify(f));}
  }catch(e){}
}
// What the frequency scanner's (and the Terminal's) flags unlock in this game.
const FLAG_REWARDS={
  rft_bonus:{cash:2500,msg:'Backstage signal accepted: +2,500 ⬡ transferred.'},
  rft_backstage_market:{module:true,msg:'Backstage Market unlocked. Check Upload & Sell.'},
  rft_honeypot:{module:true,msg:'Honeypot unlocked. Check Utilities.'}
};
let seenFlags={};
function applyFlags(){
  const flags=getFlags();
  let changed=false;
  Object.keys(FLAG_REWARDS).forEach(name=>{
    if(!flags[name])return;
    const r=FLAG_REWARDS[name];
    if(r.cash&&!CLAIMED[name]){G.money+=r.cash;CLAIMED[name]=true;log(r.msg,'ok');changed=true;}
    if(r.module&&!seenFlags[name]){
      seenFlags[name]=true;changed=true;
      if(!CLAIMED[name]){CLAIMED[name]=true;log(r.msg,'ok');}
      RFTBOT.unlock('rft_backdoor');
    }
  });
  if(changed){renderSidebar();updateStats();saveGame();}
}
window.addEventListener('storage',e=>{if(e.key===FLAG_KEY)applyFlags();});
window.addEventListener('focus',applyFlags);

/* ── TERMINAL ──
   Codes live in terminal.json (next to this page). An entry has either a plain
   "code" or a "sha256" of the code (UPPERCASE, trimmed). Normalisation matches
   the frequency scanner: trim + uppercase. Rewards: cash, flag/flags. */
const TERMINAL_URL='terminal.json';
const TERM={codes:null,loading:null,greeted:false};

function termEls(){
  return{modal:document.getElementById('term-modal'),out:document.getElementById('term-out'),
         form:document.getElementById('term-form'),input:document.getElementById('term-input')};
}
function termPrint(text,cls){
  const{out}=termEls();
  const d=document.createElement('div');
  d.className='tl'+(cls?' '+cls:'');
  d.textContent=text;
  out.appendChild(d);
  out.scrollTop=out.scrollHeight;
}
function openTerminal(){
  const{modal,input}=termEls();
  modal.classList.add('open');
  if(!TERM.greeted){
    TERM.greeted=true;
    termPrint('RENDER TERMINAL // ONLINE','ok');
    termPrint('Enter a code to redeem it. Type HELP for commands.','dim');
  }
  setTimeout(()=>input.focus(),30);
}
function closeTerminal(){termEls().modal.classList.remove('open');}

function termLoad(){
  if(!TERM.loading){
    TERM.loading=fetch(TERMINAL_URL,{cache:'no-store'})
      .then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json();})
      .then(d=>{
        if(!d||!Array.isArray(d.codes))throw new Error('bad format');
        TERM.codes=d.codes;return d.codes;
      })
      .catch(e=>{TERM.loading=null;throw e;});
  }
  return TERM.loading;
}
function termNorm(s){return String(s).trim().toUpperCase();}
async function sha256Hex(s){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,'0')).join('');
}

function termRedeem(entry){
  const key='t:'+(entry.id||entry.sha256||termNorm(entry.code));
  if(entry.once!==false&&CLAIMED[key]){termPrint('Already redeemed.','warn');return;}
  const got=[];
  const cash=Number(entry.cash);
  if(isFinite(cash)&&cash!==0){
    G.money=Math.max(0,G.money+cash);   // a negative amount takes Polygons away (never below 0)
    got.push((cash>0?'+':'-')+Math.abs(Math.round(cash)).toLocaleString()+' ⬡');
  }
  const flags=[].concat(entry.flags||[],entry.flag?[entry.flag]:[]).filter(f=>typeof f==='string'&&f);
  flags.forEach(setFlag);
  CLAIMED[key]=true;
  termPrint(entry.message||'Code accepted.','ok');
  if(got.length)termPrint(got.join('  '),'ok');
  updateStats();
  applyFlags();   // unlocks anything tied to the flags just set
  saveGame();
}

async function termSubmit(raw){
  const code=termNorm(raw);
  if(!code)return;
  termPrint('> '+code,'cmd');
  if(code==='HELP'){
    termPrint('Enter a code to redeem it. Codes are not case-sensitive.');
    termPrint('Commands: HELP, CLEAR, EXIT','dim');return;
  }
  if(code==='CLEAR'){termEls().out.innerHTML='';return;}
  if(code==='EXIT'){closeTerminal();return;}
  let list;
  try{list=await termLoad();}
  catch(e){termPrint('Terminal offline. Could not load terminal.json.','err');return;}
  let hash=null;
  for(const entry of list){
    if(!entry)continue;
    if(entry.code&&termNorm(entry.code)===code){termRedeem(entry);return;}
    if(entry.sha256){
      if(!(window.crypto&&crypto.subtle)){continue;}
      if(hash===null)hash=await sha256Hex(code);
      if(hash===String(entry.sha256).toLowerCase()){termRedeem(entry);return;}
    }
  }
  termPrint('UNKNOWN CODE','err');
}
(function(){
  const{form,input}=termEls();
  form.addEventListener('submit',e=>{
    e.preventDefault();
    const v=input.value;input.value='';
    termSubmit(v);
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&termEls().modal.classList.contains('open'))closeTerminal();
  });
  termEls().modal.addEventListener('mousedown',e=>{if(e.target===termEls().modal)closeTerminal();});
})();

/* ── RENDCONOMY: CASH OUT AND ACHIEVEMENTS ──
   Logged in with Discord (the site's login, /rv.js), what you earn here cashes out into your RendConomy wallet:
   ⬡5 for every ⬡1,000, from an allowance that refills ⬡1,000 a day (up to ⬡2,000). The bot checks and remembers what it already paid. These achievements
   unlock in the bot too (sent once each). */
const RFTBOT=(function(){
  const KEY='rft_bot';
  const ACH=[
    {id:'rft_first_byte',name:'First Byte',how:'Sell your first file'},
    {id:'rft_six_figures',name:'Six Figures',how:'Earn ⬡100,000'},
    {id:'rft_gregulator',name:'The Gregulator',how:'Install The Gregulator'},
    {id:'rft_fresh_install',name:'Fresh Install',how:'Upgrade every piece of hardware'},
    {id:'rft_contractor',name:'Contractor',how:'Run 50 modules at once'},
    {id:'rft_backdoor',name:'???',how:'A secret',secret:'Backdoor'}
  ];
  let S; try{S=JSON.parse(localStorage.getItem(KEY))||{};}catch(e){S={};}
  S.ach=S.ach||{};S.sent=S.sent||{};
  const keep=()=>{try{localStorage.setItem(KEY,JSON.stringify(S));}catch(e){}};
  const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const loggedIn=()=>!!(window.RV&&RV.me&&RV.me()&&RV.token&&RV.token());
  let bot=null,msg='',sending=false;
  function guild(){
    if(RV.guild())return Promise.resolve(RV.guild());
    return RV.servers().then(l=>{if(!l.length)throw new Error('play in a server with the bot first');RV.setGuild(l[0].id);return l[0].id;});
  }
  function send(){
    if(!loggedIn()||sending)return;
    const todo=Object.keys(S.ach).filter(id=>!S.sent[id]);
    if(!todo.length)return;
    sending=true;
    const next=()=>{const id=todo.shift();if(!id){sending=false;keep();return;}
      guild().then(()=>RV.run('__rft achieve '+id)).then(()=>{S.sent[id]=Date.now();next();}).catch(()=>{sending=false;});};
    next();
  }
  function unlock(id){
    if(S.ach[id])return;
    S.ach[id]=Date.now();keep();
    const a=ACH.find(x=>x.id===id);
    if(typeof log==='function')log('Achievement: '+(a.secret||a.name)+'.','ok');
    send();draw();
  }
  function check(){
    if(G.soldCount>0||G.totalEarned>0)unlock('rft_first_byte');
    if(G.totalEarned>=100000)unlock('rft_six_figures');
    if(Object.keys(G.nodes).length>=50)unlock('rft_contractor');
  }
  function status(){
    if(!loggedIn())return;
    guild().then(()=>RV.run('__rft status')).then(r=>{bot=r&&r.rft;draw();}).catch(()=>{});
  }
  // what the bot needs to check the claim: the total earned, the hardware, and how many of each module are on the
  // board (it works out the most that board could have earned since the last cash-out)
  function cashoutReport(){
    // compact, so it fits the site's request limit: hardware as five digits, the board as "module index.count"
    const count={};Object.values(G.nodes).forEach(n=>{const i=MODULE_DEFS.findIndex(d=>d.id===n.defId);if(i>=0)count[i]=(count[i]||0)+1;});
    return {e:Math.floor(G.totalEarned),h:['cpu','ram','storage','nic','cooler'].map(k=>HW[k]).join(''),b:Object.keys(count).map(i=>i+'.'+count[i]).join(',')};
  }
  function cashOut(){
    if(!loggedIn()){RV.login();return;}
    msg='Talking to RendConomy…';draw();
    guild().then(()=>RV.run('__rft cashout '+JSON.stringify(cashoutReport()))).then(r=>{msg=String(r.content||'Done.');status();})
      .catch(e=>{msg=e.message==='login'?'Your login ran out. Log in again.':'Couldn’t reach the bot: '+e.message;draw();});
  }
  function draw(){
    const body=document.getElementById('wal-body'),ach=document.getElementById('wal-ach');
    if(!body)return;
    if(!loggedIn()){
      body.innerHTML='Log in with Discord to cash out what you earn here (⬡5 for every ⬡1,000) and unlock these in the bot. There\'s no cap: RendConomy checks what your setup could have earned.<br><button id="wal-login">Log in</button>';
    }else{
      const ready=bot?Math.floor(Math.max(0,Math.floor(G.totalEarned)-bot.credited)/1000)*bot.perThousand:null;
      body.innerHTML=(bot?'Ready to cash out: about <b>⬡'+Math.max(0,ready).toLocaleString()+'</b> (⬡'+bot.perThousand+' for every ⬡1,000 earned here)':'Earned here: <b>'+fmtMoney(G.totalEarned)+'</b>')+
        '<br><button id="wal-cash">Cash out</button><span id="wal-msg">'+esc(msg)+'</span>';
    }
    ach.innerHTML=ACH.map(a=>'<span class="'+(S.ach[a.id]?'got':'')+'" title="'+esc(S.ach[a.id]||!a.secret?a.how:'A secret')+'">'+esc(S.ach[a.id]&&a.secret?a.secret:a.name)+'</span>').join('');
    const c=document.getElementById('wal-cash'),l=document.getElementById('wal-login');
    if(c)c.onclick=cashOut;if(l)l.onclick=()=>RV.login();
  }
  setInterval(draw,5000);
  setTimeout(()=>{draw();status();send();},1500);
  return {unlock,check,draw};
})();
