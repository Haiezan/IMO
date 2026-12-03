"use strict";
const parkResources = new Map();
const parkFiles = ["game-hub.css","games.js"];
const parkAppFiles = {
  duel:["duel-effects.js"],
  expedition:["duel-effects.js","expedition-story.js","expedition-effects.js","expedition-preview.js","expedition-field.js","expedition.js"],
  flight:["paper-flight.css","paper-flight.js"],
  skyline:["skyline.css","skyline-scenery.js","skyline-art.js","skyline-voyage.js","skyline-map.js","skyline.js"]
};
const readyParkApps = new Set();
function parkResource(file) {
  if (!parkResources.has(file)) {
    parkResources.set(file, new Promise((resolve, reject) => {
      const css = file.endsWith(".css");
      const tag = document.createElement(css ? "link" : "script");
      if (css) { tag.rel = "stylesheet"; tag.href = file; }
      else { tag.async = false; tag.src = file==="games.js" || file==="paper-flight.js" ? file+"?v=20261203-account1" : file; }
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
