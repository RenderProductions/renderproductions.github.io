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

/* ── ARRANGE: lays the board out along its wires. Each pipeline (modules wired together) gets its own band, left to
   right in the order files flow; inside a column, modules sit next to what feeds them, so wires cross less.
   Modules wired to nothing go in a row underneath. Ctrl+Z puts everything back. ── */
let arrangeUndo=null;
function autoLayout(){
  const ids=Object.keys(G.nodes);if(!ids.length)return;
  arrangeUndo={};ids.forEach(id=>{arrangeUndo[id]={x:G.nodes[id].x,y:G.nodes[id].y};});
  const ins={},outs={};ids.forEach(id=>{ins[id]=[];outs[id]=[];});
  G.wires.forEach(w=>{if(G.nodes[w.fromNode]&&G.nodes[w.toNode]&&w.fromNode!==w.toNode){outs[w.fromNode].push(w.toNode);ins[w.toNode].push(w.fromNode);}});
  const size=id=>{const el=document.getElementById('node_'+id);return{w:el?el.offsetWidth:170,h:el?el.offsetHeight:110};};
  // pipelines: modules joined by wires
  const group={},groups=[];
  ids.forEach(id=>{
    if(group[id]!=null)return;
    const g=[],st=[id];group[id]=groups.length;
    while(st.length){const x=st.pop();g.push(x);ins[x].concat(outs[x]).forEach(y=>{if(group[y]==null){group[y]=groups.length;st.push(y);}});}
    groups.push(g);
  });
  const lone=groups.filter(g=>g.length===1).map(g=>g[0]);
  const bands=groups.filter(g=>g.length>1).sort((a,b)=>b.length-a.length);
  // column: the longest run of wires leading into a module (a loop is cut where it closes)
  const col={};
  function depth(id,path){
    if(col[id]!=null)return col[id];
    if(path.has(id))return 0;
    path.add(id);let d=0;ins[id].forEach(p=>{d=Math.max(d,depth(p,path)+1);});path.delete(id);
    return col[id]=d;
  }
  ids.forEach(id=>depth(id,new Set()));
  // a module with nothing wired in (a modem) sits just left of the first thing it feeds
  ids.forEach(id=>{if(!ins[id].length&&outs[id].length)col[id]=Math.max(0,Math.min(...outs[id].map(o=>col[o]))-1);});
  const minX=Math.min(...ids.map(id=>G.nodes[id].x)),minY=Math.min(...ids.map(id=>G.nodes[id].y));
  const GAPX=90,GAPY=28,BAND=70;
  let y0=minY;
  bands.forEach(g=>{
    // a wire that skips columns gets a lane in each column it crosses (a hidden stop), so it doesn't run through
    // the modules in between
    const P={},S={},H={},W={},C={};let dn=0;
    g.forEach(id=>{P[id]=[];S[id]=[];const z=size(id);H[id]=z.h;W[id]=z.w;C[id]=col[id];});
    g.forEach(a=>outs[a].forEach(b=>{
      if(C[b]<=C[a]){S[a].push(b);P[b].push(a);return;}   // a loop or a same-column wire: no lanes
      let prev=a;
      for(let c=C[a]+1;c<C[b];c++){const d='~'+(dn++);P[d]=[prev];S[d]=[];H[d]=14;W[d]=0;C[d]=c;S[prev].push(d);prev=d;}
      S[prev].push(b);P[b].push(prev);
    }));
    const all=Object.keys(C),cols=[];
    all.forEach(id=>{(cols[C[id]]=cols[C[id]]||[]).push(id);});
    for(let c=0;c<cols.length;c++)cols[c]=cols[c]||[];
    // order inside each column by where the neighbours sit (a few sweeps each way)
    const pos={};cols.forEach(c=>c.forEach((id,i)=>{pos[id]=i;}));
    const bary=(id,nb)=>nb[id].length?nb[id].reduce((a,x)=>a+pos[x],0)/nb[id].length:pos[id];
    for(let it=0;it<6;it++){
      for(let c=1;c<cols.length;c++){cols[c].sort((a,b)=>bary(a,P)-bary(b,P));cols[c].forEach((id,i)=>{pos[id]=i;});}
      for(let c=cols.length-2;c>=0;c--){cols[c].sort((a,b)=>bary(a,S)-bary(b,S));cols[c].forEach((id,i)=>{pos[id]=i;});}
    }
    // heights: each module level with the middle of what it's wired to, without overlapping its column
    const Y={},mid=id=>Y[id]+H[id]/2;
    cols.forEach(c=>{let y=0;c.forEach(id=>{Y[id]=y;y+=H[id]+GAPY;});});
    const place=(c,nb,only)=>{
      const want={};c.forEach(id=>{if(nb[id].length&&(!only||only(id)))want[id]=nb[id].reduce((a,x)=>a+mid(x),0)/nb[id].length-H[id]/2;});
      let bottom=-Infinity;
      c.forEach(id=>{Y[id]=Math.max(want[id]!=null?want[id]:Y[id],bottom);bottom=Y[id]+H[id]+GAPY;});
      // pull the column back up as far as it was pushed down on average
      const ks=Object.keys(want);if(!ks.length)return;
      const off=ks.reduce((a,id)=>a+(Y[id]-want[id]),0)/ks.length;
      c.forEach(id=>{Y[id]-=off;});
    };
    for(let it=0;it<3;it++){
      for(let c=1;c<cols.length;c++)place(cols[c],P);
      for(let c=cols.length-2;c>=0;c--)place(cols[c],S,id=>!P[id].length);   // modems line up with what they feed
    }
    const top=Math.min(...all.map(id=>Y[id])),bot=Math.max(...all.map(id=>Y[id]+H[id]));
    let x=minX;
    cols.forEach(c=>{
      c.forEach(id=>{const n=G.nodes[id];if(n){n.x=Math.round(x);n.y=Math.round(y0+Y[id]-top);}});
      const w=Math.max(0,...c.map(id=>W[id]));if(w)x+=w+GAPX;
    });
    y0+=bot-top+BAND;
  });
  // loose modules: a row underneath, in the Build tab's order
  const order=id=>MODULE_DEFS.findIndex(d=>d.id===G.nodes[id].defId);
  let lx=minX,rowH=0;
  lone.sort((a,b)=>order(a)-order(b)).forEach((id,i)=>{
    if(i&&i%8===0){lx=minX;y0+=rowH+GAPY;rowH=0;}
    const n=G.nodes[id],sz=size(id);n.x=Math.round(lx);n.y=Math.round(y0);lx+=sz.w+GAPY;rowH=Math.max(rowH,sz.h);
  });
  ids.forEach(renderNode);renderAllWires();
  fitView();
  log('Arranged along the wires. Ctrl+Z puts it back.','info');
  saveGame();
}
/** Zooms and pans so the whole board fits on screen. */
function fitView(){
  const ids=Object.keys(G.nodes);if(!ids.length)return;
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  ids.forEach(id=>{const n=G.nodes[id],el=document.getElementById('node_'+id);x0=Math.min(x0,n.x);y0=Math.min(y0,n.y);x1=Math.max(x1,n.x+(el?el.offsetWidth:170));y1=Math.max(y1,n.y+(el?el.offsetHeight:110));});
  const r=canvasWrap.getBoundingClientRect(),pad=40;
  const z=Math.max(0.25,Math.min(1,(r.width-pad*2)/(x1-x0),(r.height-pad*2)/(y1-y0)));
  vp={zoom:z,x:(r.width-(x1-x0)*z)/2-x0*z,y:(r.height-(y1-y0)*z)/2-y0*z};
  applyViewport();forgetPorts();renderAllWires();
}
document.addEventListener('keydown',e=>{
  if(!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='z'||!arrangeUndo||e.target.matches('input,textarea'))return;
  e.preventDefault();
  Object.keys(arrangeUndo).forEach(id=>{const n=G.nodes[id];if(n){n.x=arrangeUndo[id].x;n.y=arrangeUndo[id].y;renderNode(id);}});
  arrangeUndo=null;renderAllWires();log('Arrange undone.','info');saveGame();
});

function clearAll(){
  if(!confirm('Remove all nodes and wires?'))return;
  Object.keys(G.nodes).forEach(id=>document.getElementById('node_'+id)?.remove());
  G.nodes={};G.wires=[];svgLayer.innerHTML='';wireEls.clear();
  log('Canvas cleared...','info');
  saveGame();
}

/* ── RENDER PRODUCTIONS: MARKET LINK ──
   Each file type sells to one RendConomy company (data/rft.json: market). A sale pays more when that company's
   price is above where it started, on a soft curve (the square root of price ÷ start, between ×0.5 and ×2). The
   Backstage Market pays at Backstage's price, whatever the file. */
const MARKET_URL='https://raw.githubusercontent.com/RenderProductions/renderproductions.github.io/data/prices.json';   // the bot publishes the market here
const MARKET_REFRESH_MS=60*1000;
const MARKET={prices:null,online:false};
function tickerRow(tk,types,mult){
  const cls=mult>1.005?'up':mult<0.995?'down':'';
  const arrow=mult>1.005?' ▲':mult<0.995?' ▼':'';
  return `<div class="mkt-row" title="${types} sell to ${tk}"><span class="tk">${tk}</span><span class="ty">${types}</span><span class="mx ${cls}">×${mult.toFixed(2)}${arrow}</span></div>`;
}
function renderMarket(){
  const rows=document.getElementById('mkt-rows'),st=document.getElementById('mkt-status');
  if(!rows||!st)return;
  st.textContent=MARKET.online?'LIVE':'OFFLINE ×1.00';
  st.className=MARKET.online?'':'off';
  const M=RD.market;
  rows.innerHTML=Object.keys(M.tickers).map(tk=>tickerRow(tk,M.tickers[tk].types.join(', '),marketMult(M.tickers[tk].types[0])) ).join('')+
    (M.backstage&&hasFlag(RD.byId[M.backstage.module].locked)?tickerRow(M.backstage.ticker,'Backstage Market',marketMult('',M.backstage.module)):'');
}
function loadMarket(){
  fetch(MARKET_URL+'?t='+Date.now(),{cache:'no-store'}).then(r=>r.ok?r.json():null)
    .then(d=>{if(!d||!d.prices)throw new Error('no prices');MARKET.prices=d.prices;MARKET.online=true;renderMarket();})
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
  if(entry.sha256){if(window.RPSecrets)RPSecrets.find('bs_root_access');else(window.RPSecretsQ=window.RPSecretsQ||[]).push('bs_root_access');}   // Root Access (Backstage achievement, /secrets.js)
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
    if(e.key==='Escape'&&termEls().modal.classList.contains('open')){closeTerminal();e.stopImmediatePropagation();}
  });
  termEls().modal.addEventListener('mousedown',e=>{if(e.target===termEls().modal)closeTerminal();});
})();

/* ── RENDCONOMY: CASH OUT AND ACHIEVEMENTS ──
   Logged in with Discord (the site's login, /rv.js), what you earn here cashes out into your RendConomy wallet. A
   cash-out sends your real board (engine.js: pack); the bot runs that board with the same engine to see what it
   earns a second, and pays at most that rate for the time since your last cash-out. These achievements unlock in
   the bot too (sent once each). */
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
    if(G.soldCount>0)unlock('rft_first_byte');
    if(G.totalEarned>=100000)unlock('rft_six_figures');
    if(Object.keys(G.nodes).length>=50)unlock('rft_contractor');
  }
  function status(){
    if(!loggedIn())return;
    guild().then(()=>RV.run('__rft status')).then(r=>{bot=r&&r.rft;draw();}).catch(()=>{});
  }
  // what the bot needs to check the claim: the total earned and the board itself, packed short
  function cashoutReport(){
    return {e:Math.floor(G.totalEarned),p:RFTE.pack(RD,G)};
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
      body.innerHTML='Log in with Discord to cash out what you earn here into your RendConomy wallet and unlock these in the bot. There\'s no cap: RendConomy runs your board to check what it could have earned.<br><button id="wal-login">Log in</button>';
    }else{
      const base=bot&&Math.floor(G.totalEarned)>=bot.credited?bot.credited:0;   // a total below what was cashed out is a new save: the bot counts it from zero
      const ready=bot?Math.floor(Math.max(0,Math.floor(G.totalEarned)-base)/1000)*bot.perThousand:null;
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
