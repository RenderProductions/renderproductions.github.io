// Render's File Tycoon: starting the game (boot.js loads this last).
/* ── INIT ── */
toast.quiet=true;   // the welcome lines go to the Log (and the tips), not the toast
initCanvas();renderSidebar();
const restored=loadGame();
if(!restored)newGame(true);   // a first visit gets the starter pipeline under the menu
renderMarket();loadMarket();
updateStats();
if(restored){
  log('Save restored. Welcome back to Render\'s File Tycoon.','info');
}else{
  log('Welcome to Render\'s File Tycoon!','info');
  log('💡 Start: WiFi Modem → Doc Downloader → Network Binder → Uploader → Basic Market','info');
}
log('📈 Each file type sells to one Rend-Conomy company. Check Market demand in the top bar.','info');
log('🖥️ Open the Hardware tab to boost CPU, RAM, Storage & NIC — they affect real bottlenecks!');
log('📏 Speeds are real: time = size ÷ MB/s, and a link, a downloader and an uploader share their speed between everything using it.');
log('⚠ Limits are hard: no CPU headroom, a full next node, no free RAM/disk, or overheating makes a node wait (amber) until it clears.');
applyFlags();
toast.quiet=false;
if(savedAt)comeBack(Date.now()-savedAt);   // the page was closed: catch up
applySettings();
requestAnimationFrame(gameTick);
MENU.open();   // the game starts at its menu

document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&connectStart){
    if(connectStart.detached)G.wires.push({...connectStart.detached,_active:false});
    finishConnectUI();
  }
});
