"use strict";
const parkResources = new Map();
const parkFiles = ["game-hub.css","games.js"];
const parkAppFiles = {
  "flag-race":["flag-race/style.css","flag-race/main.js"],
  draw_guess:["guess-game.css","guess-board.css","guess-board.js","guess-game.js"],
  magic_paintbrush:["magic-board.css","magic-studio.css","magic-board.js","magic-studio.js"],
  magic_life:["magic-life.css","magic-motion.js","magic-life.js"],
  magic_relief:["magic-relief.css","magic-relief.js","magic-relief-view.js"],
  duel:["duel-effects.js"],
  expedition:["duel-effects.js","expedition-story.js","expedition-effects.js","expedition-preview.js","expedition-field.js","expedition.js"],
  flight:["paper-flight.css","paper-flight-scenery.js","paper-flight-gates.js","paper-flight.js"],
  "extreme-skiing":["extreme-skiing/style.css","extreme-skiing/main.js"],
  metro:["metro/style.css","metro/main.js"],
  chase:["speed-chase/game.css","speed-chase/main.js"],
  skyline:["skyline.css","skyline-scenery.js","skyline-art.js","skyline-voyage.js","skyline-map.js","skyline.js"]
};
const readyParkApps = new Set();
function parkResource(file) {
  if (!parkResources.has(file)) {
    parkResources.set(file, new Promise((resolve, reject) => {
      const css = file.endsWith(".css");
      const tag = document.createElement(css ? "link" : "script");
      const url=parkAppFiles["flag-race"].includes(file) ? file+"?v=20261220-town1" :
        parkAppFiles["extreme-skiing"].includes(file) ? file+"?v=20261219-net1" :
        parkAppFiles.metro.includes(file) ? file+"?v=20261218-seat1" :
        parkAppFiles.skyline.includes(file) ? file+"?v=20261212-skyline2" :
        parkAppFiles.chase.includes(file) ? file+"?v=20261213-cast1" :
        parkAppFiles.flight.includes(file) ? file+"?v=20261212-flight1" : file;
      if (css) { tag.rel = "stylesheet"; tag.href = url; }
      else {
        if (file==="flag-race/main.js" || file==="extreme-skiing/main.js" || file==="speed-chase/main.js" || file==="metro/main.js") tag.type="module";
        tag.async = false;
        tag.src = file==="games.js" ? file+"?v=20261220-flag1" : file.startsWith("guess-") ? file+"?v=20261212-guess1" : file.startsWith("magic-") ? file+"?v=20261212-magic3" : url;
      }
      tag.onload = resolve;
      tag.onerror = () => { parkResources.delete(file); tag.remove(); reject(Error(file)); };
      document.head.append(tag);
    }));
  }
  return parkResources.get(file);
}
async function loadParkApp(app) {
  // Some scripts use earlier drawing and effect modules. Retry starts at the failed file.
  for (const file of parkAppFiles[app]) await parkResource(file);
  readyParkApps.add(app);
}
let parkLoadEpoch = 0;
async function openMagicShelf(trigger, tasks=false){
  trigger.disabled=true;
  try{
    await loadParkApp("magic_paintbrush");
    if(!trigger.isConnected)return;
    const modal=document.createElement("dialog");
    modal.className="magic-modal";modal.setAttribute("aria-label","我的魔法作品馆");
    document.body.append(modal);modal.showModal();
    const teardown=mountMagic(modal,{owner,live:()=>modal.open,shelf:true,tasks});
    modal.onclose=()=>{teardown();modal.remove();trigger.focus();};
  }catch{alert("作品馆暂时无法打开，请检查网络后重试。");}
  finally{trigger.disabled=false;}
}
// Poll only the unread counter outside of the learning synchronization path.
// A local edit can trigger several consecutive progress posts.
let magicNoticeTimer;
window.startMagicNotices=()=>{
  clearTimeout(magicNoticeTimer);
  const tick=async()=>{
    if(!document.hidden&&!syncing)await window.refreshMagicNotice();
    magicNoticeTimer=setTimeout(tick,syncing?1800:27000);
  };
  magicNoticeTimer=setTimeout(tick,1800);
};
window.refreshMagicNotice=async()=>{
  if(!owner||!document.documentElement.dataset.magic)return;
  try{
    const r=await fetch("/api/magic/notice?"+new URLSearchParams({owner}),{cache:"no-store"});
    if(!r.ok)return;
    const {unread}=await r.json();
    let n=document.getElementById("magic-notice");
    if(!unread){n?.remove();return;}
    if(!n){
      n=document.createElement("button");n.type="button";n.className="textbtn";n.id="magic-notice";
      n.onclick=()=>openMagicShelf(n,true);
      document.getElementById("header-wallet").after(n);
    }
    n.textContent="魔法消息 "+unread;
  }catch{/* Retry on the next notice poll. */}
};
async function loadGamePark() {
  const epoch = ++parkLoadEpoch;
  if (typeof gamePage === "function") { gamePage(); return; }
  main.innerHTML = head("游戏乐园") + '<p class="card" role="status">正在准备游戏…</p>';
  try {
    // Dependencies execute in insertion order. A failed dependency can be retried on a fresh route.
    for (const file of parkFiles) {
      await parkResource(file);
      if (page !== "games" || epoch !== parkLoadEpoch) return;
    }
    gamePage();
  } catch {
    if (epoch !== parkLoadEpoch || page !== "games") return;
    main.innerHTML = head("游戏乐园") + '<section class="card"><p role="alert">游戏资源加载失败。连接家庭网络后可以重试。</p><button class="outline" data-go="games">重新加载</button></section>';
  }
}
