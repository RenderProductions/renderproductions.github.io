// Render's File Tycoon: the layout: the drawer's tabs, folding, the More menu, tips and toasts.
/* ── LAYOUT: the drawer's tabs, folding it, the More menu, tips and toasts ── */
function showTab(name){
  document.querySelectorAll('#tabs [role=tab]').forEach(t=>t.setAttribute('aria-selected',String(t.dataset.tab===name)));
  document.querySelectorAll('.tab-panel').forEach(p=>{p.hidden=p.dataset.panel!==name;});
  if(name==='hw'&&!document.getElementById('hw-content').childElementCount)openHardware();
  foldDrawer(false);
  try{localStorage.setItem('rft_tab',name);}catch(e){}
}
function foldDrawer(fold){
  document.getElementById('app').classList.toggle('drawer-folded',fold);
  document.getElementById('drawer-fold').setAttribute('aria-expanded',String(!fold));
  document.getElementById('drawer-open').hidden=!fold;
  try{localStorage.setItem('rft_fold',fold?'1':'0');}catch(e){}
}
document.querySelectorAll('#tabs [role=tab]').forEach(t=>t.addEventListener('click',()=>{
  // tapping the open tab on a phone folds the sheet
  if(t.getAttribute('aria-selected')==='true'&&window.matchMedia('(max-width:760px)').matches&&!document.getElementById('app').classList.contains('drawer-folded')){foldDrawer(true);return;}
  showTab(t.dataset.tab);
}));
document.getElementById('drawer-fold').onclick=()=>foldDrawer(true);
document.getElementById('drawer-open').onclick=()=>foldDrawer(false);
// the hardware tab keeps up with your money while it's open (what you can afford lights up)
setInterval(()=>{const p=document.querySelector('.tab-panel[data-panel=hw]');if(p&&!p.hidden&&!document.getElementById('app').classList.contains('drawer-folded'))openHardwareQuiet();},1500);
function openHardwareQuiet(){const sc=document.querySelector('.tab-panel[data-panel=hw]').scrollTop;openHardware.quiet=true;openHardware();openHardware.quiet=false;document.querySelector('.tab-panel[data-panel=hw]').scrollTop=sc;}
// More: save, clear, reset
(function(){
  const btn=document.getElementById('more-btn'),list=document.getElementById('more-list');
  btn.onclick=e=>{e.stopPropagation();list.hidden=!list.hidden;btn.setAttribute('aria-expanded',String(!list.hidden));};
  document.addEventListener('click',()=>{list.hidden=true;btn.setAttribute('aria-expanded','false');});
})();
// one tip at a time, in a corner of the board; closing it hides tips for good (they're in the Log too)
const TIPS=[
  '💡 Start here: WiFi Modem → Doc Downloader → Uploader (and the modem\'s upload into it too) → Basic Market. Drag them from Build, then wire output to input.',
  '🔎 The search box in Build finds a module by name. Press Enter to drop the first match.',
  '📈 Each file type sells to one Rend-Conomy company. The top bar shows which ones are paying more right now.',
  '🖥️ The Hardware tab raises your CPU, RAM, storage and cooling. They\'re real bottlenecks: watch the meters in the top bar.',
  '📏 Speeds are real: time = size ÷ MB/s, and a link, a downloader and an uploader share their speed between everything using it.',
  '⚠ A module turns amber when it has to wait, and says why: CPU full, RAM full, disk full, too hot, or the next module is full.',
  '🪙 Log in from the Wallet tab to cash out what you earn here into the Rend-Conomy bot.'
];
(function(){
  const tip=document.getElementById('tip'),text=document.getElementById('tip-text');
  let i=0;try{i=Number(localStorage.getItem('rft_tip')||0);}catch(e){}
  const off=()=>{try{if(localStorage.getItem('rft_tips_off')==='1')return true;}catch(e){}return typeof SETTINGS!=='undefined'&&!SETTINGS.tips;};
  const draw=()=>{text.textContent=TIPS[i%TIPS.length];tip.hidden=off();};
  document.getElementById('tip-next').onclick=()=>{i++;try{localStorage.setItem('rft_tip',String(i));}catch(e){}draw();};
  document.getElementById('tip-close').onclick=()=>{tip.hidden=true;if(typeof SETTINGS!=='undefined'){SETTINGS.tips=false;keepSettings();}};
  draw();
})();
var toastTimer=null;
function toast(msg,cls){
  const t=document.getElementById('toast');if(!t||toast.quiet||toast.off)return;
  t.textContent=msg;t.className='show'+(cls?' '+cls:'');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.className='';},3500);
}
(function(){
  let tab='build',fold=window.matchMedia('(max-width:760px)').matches;
  try{tab=localStorage.getItem('rft_tab')||'build';const f=localStorage.getItem('rft_fold');if(f!==null&&!window.matchMedia('(max-width:760px)').matches)fold=f==='1';}catch(e){}
  showTab(['build','hw','wallet','log'].includes(tab)?tab:'build');
  foldDrawer(fold);
})();
