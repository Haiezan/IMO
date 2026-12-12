async function homeView(view){
  view.append(node("h1","工作台"));
  const weekly=panel("家庭学习周报");
  weekly.classList.add("family-week");
  view.append(weekly);
  FamilyWeek.render(weekly);
  const data=await query("dashboard"),practice=routeUrl("accounts",{active:1,role:"all"});
  view.append(node("p","今日概况 · "+data.today+"（北京时间）","muted"),metrics([
    ["练习人数",data.students,practice],["作答次数",data.attempts,practice],["模型调用",data.usage.calls,routeUrl("usage",{days:1,tab:"calls"})],
    ["失败调用",data.usage.failed,routeUrl("usage",{days:1,status:"failed",tab:"calls"})]]));
  view.append(link("英语教材学习 "+data.english+" 次 · 查看英语日报",routeUrl("english",{tab:"activity",days:1})));
  const active=panel("今日练习账号");active.append(table(["账号","年级","最近练习日期"],data.recent.map(a=>[
    link(a.name,routeUrl("account",{id:a.id,tab:"history",from:data.today,to:data.today})),a.grade,a.lastDay])));view.append(active);
  const failures=panel("今日失败调用");failures.append(data.failures.length?table(callHeaders,detailRows(data.failures)):node("p","今天暂无失败调用","muted"));view.append(failures);
}
async function settingsView(view,p){
  view.append(node("h1","系统设置"));
  const park=panel("游戏娱乐模式"),models=panel("主机模型"),audit=panel("管理操作记录");
  const appearance=panel("界面外观");
  const theme=field(appearance,"网站外观","theme",[["system","跟随系统"],["light","浅色"],["dark","深色"]],atlasPreferences.get("theme","system"));
  theme.onchange=()=>atlasPreferences.set("theme",theme.value);
  view.append(park,appearance,models,audit);
  park.append(node("p","开启后，所有学生均可直接入园，免费游玩并借用皮卡丘。"));
  async function loadPark(){
    const r=await api("/api/admin/entertainment");
    const toggle=action(r.enabled?"关闭娱乐模式":"开启娱乐模式",async()=>{
      if(!confirm("对所有学生"+(r.enabled?"关闭":"开启")+"娱乐模式？"))return;
      await api("/api/admin/entertainment",{enabled:!r.enabled});await renderRoute();});
    park.append(node("strong",r.enabled?"已开启　":"已关闭　"),toggle);
  }
  const config=await query("config");models.append(node("p","订阅讲解　"+config.codex+"　 ·　本地模型　"+config.local));
  const output=node("p","额度由使用同一订阅的应用共享。","muted");
  models.append(action("查询 Codex 订阅额度",async()=>{
    output.textContent="正在查询…";
    try{const r=await api("/api/admin/subscription");output.textContent=r.windows.map(w=>{
      const m=w.windowDurationMins,label=m?(m%1440===0?m/1440+" 天":m/60+" 小时"):"订阅";
      return label+"剩余 "+(100-w.usedPercent)+"%"+(w.resetsAt?"，重置于 "+localTime(w.resetsAt):"");}).join("；")+" · 查询于 "+localTime(Date.now()/1000);}
    catch(e){output.textContent=e.message;}
  }),output);
  await Promise.all([loadPark().catch(e=>errorAt(park,e)),query("audit",p).then(r=>{
    audit.append(table(["北京时间","操作者","动作","对象","结果"],r.items.map(a=>[localTime(a.stamp),a.actor,a.action,a.target||"全站",a.detail])),pager("settings",p,r.total));
  }).catch(e=>errorAt(audit,e))]);
}
document.querySelector("#logout").onclick=async()=>{try{await api("/api/admin/logout",{});location.replace("/admin");}catch(e){errorAt(document.querySelector("main"),e);}};
window.addEventListener("hashchange",renderRoute);
renderRoute();

