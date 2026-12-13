// Render's File Tycoon: the menu (the recode, Dec 2026): Continue, New game, Save and Load (three slots in this
// browser, or a .json file), Settings, How to play. It opens over the board when the game starts and with Esc or the
// Menu button, and the game waits while it's open.
const SETTINGS_KEY='rft_settings';
const SETTINGS={tips:true,toasts:true,flow:true,autosave:10,starter:true};
try{Object.assign(SETTINGS,JSON.parse(localStorage.getItem(SETTINGS_KEY))||{});if(localStorage.getItem('rft_tips_off')==='1')SETTINGS.tips=false;}catch(e){}
function keepSettings(){try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(SETTINGS));}catch(e){}}
function applySettings(){
  setAutosave(SETTINGS.autosave);
  document.body.classList.toggle('no-flow',!SETTINGS.flow);
  toast.off=!SETTINGS.toasts;
  const tip=document.getElementById('tip');if(tip)tip.hidden=!SETTINGS.tips;
  if(SETTINGS.tips){try{localStorage.removeItem('rft_tips_off');}catch(e){}}
}

const MENU=(function(){
  const el=()=>document.getElementById('menu');
  const body=()=>document.getElementById('menu-body');
  const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  let started=false,pausedAt=0;
  const hasSave=()=>{try{return !!localStorage.getItem(SAVE_KEY);}catch(e){return false;}};
  const ago=t=>{const m=Math.round((Date.now()-t)/60000);return m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':Math.round(m/1440)+' days ago';};

  function open(view){
    if(!el().hidden&&!view&&body().innerHTML)return;
    paused=true;pausedAt=pausedAt||Date.now();
    el().hidden=false;document.body.classList.add('menu-open');
    const sub=document.getElementById('menu-sub');if(sub&&/Loading/.test(sub.textContent))sub.hidden=true;
    (VIEWS[view||'home']||VIEWS.home)();
  }
  function close(){
    if(!started)return;
    el().hidden=true;document.body.classList.remove('menu-open');
    paused=false;
    // time in the menu counts as time away, like a tab in the background
    if(pausedAt){const ms=Date.now()-pausedAt;pausedAt=0;if(ms>AWAY.minMs)comeBack(ms);}
  }
  const btn=(id,label,sub,cls)=>`<button type="button" class="mbtn ${cls||''}" data-go="${id}"><b>${label}</b>${sub?'<small>'+sub+'</small>':''}</button>`;
  function wire(map){body().querySelectorAll('[data-go]').forEach(b=>{b.onclick=()=>map[b.dataset.go]&&map[b.dataset.go](b);});}
  function frame(title,html,back){
    body().innerHTML=(back?'<button type="button" class="mback" data-go="back">← Back</button>':'')+(title?'<h2>'+title+'</h2>':'')+html;
  }

  const VIEWS={
    home(){
      const save=hasSave();
      body().innerHTML=
        (started?btn('resume','Resume','Back to your board','primary'):save?btn('continue','Continue','Pick up where you left off: '+fmtMoney(G.totalEarned)+' earned','primary'):'')+
        btn('new','New game',save||started?'Start over with a fresh board':'Start your first pipeline',save||started?'':'primary')+
        btn('load','Load','From a save slot or a file')+
        (started||save?btn('save','Save','To a save slot or a file'):'')+
        btn('settings','Settings')+
        btn('how','How to play')+
        '<a class="mbtn ghost" href="/games/"><b>Back to the games</b></a>';
      wire({resume:close,continue:()=>{started=true;close();},new:()=>VIEWS.newgame(),load:()=>VIEWS.load(),save:()=>VIEWS.save(),settings:()=>VIEWS.settings(),how:()=>VIEWS.how()});
    },
    newgame(){
      frame('New game',`<p>${hasSave()?'This replaces the game in this browser. Save it to a slot or a file first if you want to keep it.':'A fresh board and ⬡'+PACE.startMoney+'.'}</p>
        <label class="mcheck"><input type="checkbox" id="m-starter" ${SETTINGS.starter?'checked':''}> Start with the starter pipeline already wired (WiFi Modem → Doc Downloader → Uploader → Basic Market)</label>
        <div class="mrow">${btn('go','Start','','primary')}${hasSave()?btn('savefirst','Save first'):''}</div>`,true);
      wire({back:VIEWS.home,savefirst:()=>VIEWS.save(),go:()=>{
        SETTINGS.starter=document.getElementById('m-starter').checked;keepSettings();
        newGame(SETTINGS.starter);started=true;close();
      }});
    },
    save(){
      frame('Save',`<div class="slots">${[1,2,3].map(i=>{const s=slotInfo(i);return `<div class="slot"><div><b>${s?esc(s.name):'Empty slot '+i}</b><small>${s?fmtMoney(s.earned||0)+' earned · '+(s.modules||0)+' modules · '+ago(s.at):'Nothing saved here yet'}</small></div><button type="button" class="tbtn" data-go="slot" data-i="${i}">${s?'Save over':'Save here'}</button></div>`;}).join('')}</div>
        <div class="mrow"><input id="m-name" class="mfield" maxlength="40" placeholder="Name this save (optional)">${btn('file','Download a save file','A .json file you can keep or move to another computer')}</div>`,true);
      wire({back:VIEWS.home,file:()=>downloadSave(document.getElementById('m-name').value||'My factory'),slot:b=>{
        const i=+b.dataset.i,s=slotInfo(i);
        if(s&&!confirm('Save over "'+s.name+'"?'))return;
        saveToSlot(i,document.getElementById('m-name').value||('Save '+new Date().toLocaleDateString()));VIEWS.save();
      }});
    },
    load(){
      frame('Load',`<div class="slots">${[1,2,3].map(i=>{const s=slotInfo(i);return `<div class="slot${s?'':' empty'}"><div><b>${s?esc(s.name):'Empty slot '+i}</b><small>${s?fmtMoney(s.earned||0)+' earned · '+(s.modules||0)+' modules · '+ago(s.at):'—'}</small></div>${s?`<span><button type="button" class="tbtn" data-go="slot" data-i="${i}">Load</button> <button type="button" class="tbtn danger" data-go="del" data-i="${i}" aria-label="Delete this save">✕</button></span>`:''}</div>`;}).join('')}</div>
        <label class="mbtn"><b>Load a save file</b><small>A .json file you downloaded from the game</small><input type="file" id="m-file" accept=".json,application/json" hidden></label>
        <p class="mnote" id="m-msg"></p>`,true);
      const msg=t=>{document.getElementById('m-msg').textContent=t;};
      wire({back:VIEWS.home,slot:b=>{if(started&&!confirm('Load this save? The game on the board now is replaced (save it first if you want it).'))return;if(loadFromSlot(+b.dataset.i)){started=true;close();}else msg('That save couldn\'t be loaded.');},
        del:b=>{const s=slotInfo(+b.dataset.i);if(s&&confirm('Delete "'+s.name+'"?')){deleteSlot(+b.dataset.i);VIEWS.load();}}});
      document.getElementById('m-file').onchange=e=>{
        const f=e.target.files[0];e.target.value='';
        if(started&&!confirm('Load this file? The game on the board now is replaced.'))return;
        loadSaveFile(f).then(name=>{log('Loaded '+name+'.','ok');started=true;close();}).catch(err=>msg(err.message));
      };
    },
    settings(){
      const row=(k,label,sub)=>`<label class="mcheck"><input type="checkbox" data-k="${k}" ${SETTINGS[k]?'checked':''}> <span><b>${label}</b>${sub?'<small>'+sub+'</small>':''}</span></label>`;
      frame('Settings',row('tips','Tips','One at a time, in a corner of the board')+row('toasts','Pop-up messages','Short messages over the board (they always go to the Log too)')+row('flow','Moving wires','Dots flow along the wires that are busy')+
        `<label class="mcheck"><span><b>Autosave</b><small>Your game always saves when you leave the page</small></span><select id="m-auto" class="mfield">${[[10,'Every 10 seconds'],[30,'Every 30 seconds'],[60,'Every minute'],[0,'Off']].map(o=>`<option value="${o[0]}" ${SETTINGS.autosave===o[0]?'selected':''}>${o[1]}</option>`).join('')}</select></label>
        <div class="mrow">${btn('reset','Delete this browser\'s game','The slots and your files stay','danger')}</div>`,true);
      body().querySelectorAll('[data-k]').forEach(c=>{c.onchange=()=>{SETTINGS[c.dataset.k]=c.checked;keepSettings();applySettings();};});
      document.getElementById('m-auto').onchange=e=>{SETTINGS.autosave=+e.target.value;keepSettings();applySettings();};
      wire({back:VIEWS.home,reset:()=>resetSave()});
    },
    how(){
      frame('How to play',`<ol class="mhow">
        <li><b>Wire a pipeline.</b> Drag modules onto the board from the Build tab (or search for one), then drag from an output port (right) to an input port (left). Ports only take their own kind: <span class="pt bandwidth">bandwidth</span> <span class="pt upload">upload</span> <span class="pt file">files</span> <span class="pt sold">sales</span>. An input can take several wires, and an output can feed several modules (they take turns).</li>
        <li><b>The basic line:</b> a modem's bandwidth feeds a downloader, the files and the modem's upload go into an Uploader, and the Uploader feeds a market.</li>
        <li><b>Make files worth more</b> with processors (each kind adds its bonus once per file), and sell them where they pay best. Each file type sells to one RendConomy company, at its live price.</li>
        <li><b>Your PC is the limit.</b> CPU, RAM, disk and heat are shared by everything on the board, and the network card caps all your downloading and uploading. Upgrade them in the Hardware tab. A module that has to wait says why. Speed upgrades make processors run hotter, so a bigger board needs a better cooler.</li>
        <li><b>Move around:</b> drag the empty board to pan, scroll (or pinch) to zoom. Click a module to select it, Shift or Ctrl+click to select more, or Shift+drag a box around them; drag any selected module to move them all (hold Alt to snap to the grid). Ctrl+A selects everything, arrow keys nudge.</li>
        <li><b>Upgrade a module:</b> double-click it (or point at it and press U). <b>Remove:</b> Delete removes what's selected, D the module under the pointer; half its price comes back. Each extra copy of a module costs a little more.</li>
        <li><b>Arrange</b> lays the board out along its wires; Ctrl+Z puts it back.</li>
        <li><b>Cash out</b> in the Wallet tab into your RendConomy wallet, with no cap: RendConomy runs your board to check what it could have earned.</li>
        <li>Your board keeps earning while you're away, for up to 12 hours.</li>
      </ol>`,true);
      wire({back:VIEWS.home});
    }
  };
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||connectStart)return;
    if(document.getElementById('upg-modal').classList.contains('open')||document.getElementById('term-modal').classList.contains('open'))return;
    if(el().hidden)open();else close();
  });
  return {open,close,started:()=>started};
})();

/** A fresh board. With the starter pipeline, the five starter modules are placed and wired, free. */
function newGame(starter){
  applySave(Object.assign(RFTE.save(RFTE.world(RD,(Date.now()&0x7fffffff))),{claimed:CLAIMED,at:Date.now(),vp:{x:0,y:0,zoom:1}}));
  if(starter){
    // the starter pipeline is a gift
    const at=(defId,x,y)=>RFTE.addNode(G,defId,x,y);
    const m=at('wifi_onboard',120,200),d=at('dl_document',380,110),u=at('uploader',660,200),k=at('market_basic',940,200);
    G.wires=[[m,0,d,0],[d,0,u,0],[m,1,u,1],[u,0,k,0]].map(([f,fp,t,tp])=>({fromNode:f,fromPort:fp,toNode:t,toPort:tp}));
    Object.keys(G.nodes).forEach(renderNode);renderAllWires();renderSidebar();
    log('The starter pipeline is wired up. Watch the files flow, then add to it from the Build tab.','info');
  }else log('A fresh board. Start with a modem from the Build tab.','info');
  updateStats();saveGame();
}
