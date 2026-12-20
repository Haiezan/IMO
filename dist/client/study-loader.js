"use strict";
// Keep the index objects alive. History, review plans and the wallet share their identity.
const StudyLoader = (() => {
  const resources = new Map(), ready = new Set(), jobs = new Map();
  function loadFile(file) {
    if (!resources.has(file)) {
      resources.set(file,new Promise((resolve,reject)=>{
        const style=file.endsWith(".css");
        const el=document.createElement(style?"link":"script");
        const url=file+"?v="+(["chinese.js","english.js","english-study.js"].includes(file)?"20261220-planner1":file==="english-dictation.js"?"20261216-paper1":file==="english-media.js"?"20261213-voice1":
          file.startsWith("english")?"20261216-endict1":file.startsWith("chinese")?"20261212-zhdict2":"20261212-study1");
        if (style) {el.rel="stylesheet";el.href=url;}
        else {el.async=false;el.src=url;}
        el.onload=resolve;
        el.onerror=()=>{resources.delete(file);el.remove();reject(Error(file));};
        document.head.append(el);
      }));
    }
    return resources.get(file);
  }
  const groups={
    math:["bank.js"],
    rewards:["sticker-reveal.css","sticker-reveal.js","sticker-draw.js"],
    profile:["profile-collection.js"],
    english:["english.css","english-media.js","english-study.js","english-dictation.js","english.js"],
    oral:["english.css","english-media.js"],
    chaseSpeech:["english-media.js"],
    chinese:["english.css","chinese.css","chinese-actions.js","chinese-media.js","chinese-assessment.js","chinese-reader.js",
      "chinese-dictation.js","chinese-ink.js","chinese-charts.js","chinese-studio.js","chinese-question-reader.js",
      "chinese-dictation-progress.js","chinese-mixed-dictation.js","chinese-dictation-shelf.js","chinese-units.js","chinese.js"]
  };
  function load(group) {
    if (!jobs.has(group)) {
      const job=Promise.all(groups[group].map(loadFile)).then(()=>{
        if(group==="math") {
          const full=window.BANK;
          if (!Array.isArray(full) || full===bank || bank.length!==full.length ||
              full.some(q=>!q || !Array.isArray(q.images) || typeof q.text!=="string") || bank.some((q,i)=>q.id!==full[i].id || q.grade!==full[i].grade ||
              q.answer!==full[i].answer || q.topic!==full[i].topic || q.difficulty!==full[i].difficulty))
            throw Error("题库版本不同，请刷新后重试。");
          bank.forEach((q,i)=>Object.assign(q,full[i]));
          window.BANK=bank;
        }
        ready.add(group);
      }).catch(err=>{jobs.delete(group);throw err;});
      jobs.set(group,job);
    }
    return jobs.get(group);
  }
  function prepare(route) {
    const needs=[];
    if (navSection(route)==="math" || ["all-mistakes","report"].includes(route)) needs.push("math");
    if (lan && route==="chinese") needs.push("chinese");
    if (["english","oral","rewards","profile"].includes(route)) needs.push(route);
    if (needs.every(key=>ready.has(key))) return true;
    const message=document.createElement("section");
    message.className="card";message.setAttribute("role","status");
    message.textContent="正在准备学习内容…";main.replaceChildren(message);
    Promise.all(needs.map(load)).then(()=>{
      if (page===route && message.isConnected) render();
    }).catch(err=>{
      if(!message.isConnected)return;
      message.textContent=err.message.startsWith("题库版本")?err.message:"学习资源加载失败，请检查网络。";
      const retry=document.createElement("button");
      retry.className="outline";retry.textContent="重新加载";
      retry.onclick=()=>err.message.startsWith("题库版本")?location.reload():render();
      message.append(retry);
    });
    return false;
  }
  return {prepare,load};
})();
