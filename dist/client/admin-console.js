"use strict";

function setupAdminRail(){
  const icons={chinese:"book",english:"globe","reward-rules":"star"};
  for(const a of document.querySelectorAll(".admin-rail nav a")){
    const key=a.hash.slice(1);
    a.prepend(adminIcon(icons[key]||key));
  }
  document.querySelector(".rail-tools a").prepend(adminIcon("headphones"));
  document.querySelector("#logout").prepend(adminIcon("logout"));
  document.querySelector(".skip-main").onclick=e=>{
    e.preventDefault();
    document.querySelector("main").focus();
    window.scrollTo(0,0);
  };
}

function dashboardStats(data,practice){
  const list=node("div",null,"day-stats");
  const cards=[
    ["题库练习人数",data.students,"人","accounts",practice],
    ["题库作答",data.attempts,"次","edit",practice],
    ["英语教材作答",data.english,"次","book",routeUrl("english",{tab:"activity",days:1})],
    ["模型调用",data.usage.calls,"次","usage",routeUrl("usage",{days:1,tab:"calls"})]
  ];
  for(const [label,count,unit,icon,url] of cards){
    const card=link("",url),stamp=node("span",null,"stat-icon"),value=node("div");
    stamp.append(adminIcon(icon));
    value.append(node("strong",fmt.format(count)),node("small",unit));
    card.append(stamp,node("span",label),value,adminIcon("chevron"));
    list.append(card);
  }
  return list;
}

const reviewTypes=[
  ["checkins","打卡审核","family",owner=>routeUrl("family",{owner,review:"checkins"})],
  ["homework","作业评分","report",id=>routeUrl("account",{id,tab:"homework",status:"pending"})],
  ["ink","手写复核","edit",id=>routeUrl("account",{id,tab:"history",ink:"pending"})],
  ["redemptions","奖励兑现","shop",owner=>routeUrl("family",{owner,redemptionScope:"pending"})]
];
let reviewFilter="";
function dashboardReviews(reviews){
  const box=panel(),top=node("div",null,"board-top"),title=node("h2","家庭待办"),count=node("span",null,"review-count");
  const choose=node("select"),list=node("div",null,"review-list");
  choose.setAttribute("aria-label","筛选待办类型");
  choose.add(new Option("全部类型",""));
  for(const [key,label] of reviewTypes)choose.add(new Option(label,key));
  choose.value=reviewFilter;
  count.setAttribute("role","status");
  title.append(count);top.append(title,choose);box.append(top,list);
  function show(){
    reviewFilter=choose.value;
    list.replaceChildren();
    let total=0;
    for(const student of reviews){
      for(const [key,label,icon,destination] of reviewTypes){
        if((reviewFilter&&key!==reviewFilter)||!student[key])continue;
        const row=link("",destination(student.id)),text=node("span"),stamp=node("span",null,"review-icon "+key);
        stamp.append(adminIcon(icon));
        text.append(node("strong",label),node("small",parentStudentLabel(student)+" · "+student.grade+" 年级"));
        row.append(stamp,text,node("span",student[key]+(key==="homework"?" 份":" 项")),adminIcon("chevron"));
        list.append(row);total+=student[key];
      }
    }
    count.textContent=total+" 项";
    count.classList.toggle("clear",!total);
    if(!total){
      const empty=node("div",null,"board-empty");
      empty.append(adminIcon("check"),node("strong",reviewFilter?"这类待办已处理完":"暂无待处理事项"));
      if(reviewFilter)empty.append(action("查看全部类型",()=>{choose.value="";show();}));
      else empty.append(node("small","孩子提交打卡、作业、手写或兑换申请后，需要你确认的内容会显示在这里。"));
      list.append(empty);
    }
  }
  choose.onchange=show;show();return box;
}

function dashboardRecent(data,practice){
  const box=panel(),top=node("div",null,"board-top"),list=node("div",null,"recent-list");
  top.append(node("h2","今日题库练习"),link("查看全部",practice));
  box.append(top,list);
  for(const a of data.recent){
    const row=link("",routeUrl("account",{id:a.id,tab:"history",from:data.today,to:data.today}));
    const avatar=node("span",Array.from(a.studentName||a.name)[0],"admin-initial");
    avatar.setAttribute("aria-hidden","true");
    const student=node("span",parentStudentLabel(a));
    student.append(node("small",a.grade+" 年级"));
    row.append(avatar,student,node("span",fmt.format(a.todayAttempts)+" 次"),adminIcon("chevron"));
    list.append(row);
  }
  if(!data.recent.length)list.append(node("p","今天还没有账号提交题库作答。","muted"));
  return box;
}

async function homeView(view){
  view.classList.add("admin-home");
  const top=node("div",null,"home-heading"),intro=node("div"),date=node("small"),buttons=node("div");
  const refresh=action("刷新",renderRoute),add=action("新增学生",()=>addStudent("")),plan=link("安排任务",routeUrl("family",{batch:1}));
  refresh.prepend(adminIcon("refresh"));add.prepend(adminIcon("accounts"));plan.prepend(adminIcon("plus"));
  plan.className="primary";buttons.append(refresh,add,plan);
  intro.append(node("h1","工作台"),date);top.append(intro,buttons);
  const stats=node("div"),layout=node("div",null,"board-columns"),side=node("div",null,"board-side");
  const weekly=panel("家庭学习周报");weekly.classList.add("family-week");
  layout.append(weekly,side);view.append(top,stats,layout);
  const week=FamilyWeek.render(weekly);
  try{
    const data=await query("dashboard"),practice=routeUrl("accounts",{active:1,role:"all"});
    const day=new Date(data.today+"T00:00:00+08:00");
    date.textContent=day.toLocaleDateString("zh-CN",{timeZone:"Asia/Shanghai",month:"long",day:"numeric",weekday:"long"}).replace("星期"," 星期")+" · 北京时间";
    stats.append(dashboardStats(data,practice));
    side.append(dashboardReviews(data.reviews),dashboardRecent(data,practice));
    const failures=panel(),heading=node("div",null,"board-top");
    failures.classList.add("model-failures");
    heading.append(node("h2","今日失败调用 · "+data.usage.failed+" 次"),
      link("查看调用明细",routeUrl("usage",{days:1,status:"failed",tab:"calls"})));
    failures.append(heading);
    if(data.failures.length)failures.append(table(callHeaders,detailRows(data.failures)));
    view.append(failures);
  }catch(e){
    errorAt(stats,e);stats.append(action("重试",renderRoute));
  }
  await week;
}
async function settingsView(view,p){
  view.append(node("h1","系统设置"));
  const park=panel("游戏娱乐模式"),models=panel("AI 服务机器"),audit=panel("管理操作记录");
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
  const config=await query("config");
  const machines=node("div"),personal=node("div");
  models.append(machines,action("刷新服务机器",refreshHosts),personal);
  function ownerPanel(){
    const select=node("select"),result=node("div"),label=node("label","订阅讲解 · 选择题库原题 ");
    select.style.maxWidth="100%";
    for(const q of byId.values())select.add(new Option(q.id+" · "+(q.text||q.topic||"").slice(0,42),q.id));
    label.append(select);
    result.style.whiteSpace="pre-wrap";
    personal.append(node("h3","本人使用 Codex 订阅"),label,
      node("p","仅发送选中的题库原题和题图给 Codex，使用个人订阅额度。学生的作答和照片不会随题发送。","muted"),
      action("生成订阅讲解",async()=>{
        const id=select.value;
        if(!id||!confirm("使用本人的 Codex 订阅讲解 "+id+"？"))return;
        result.textContent=id+" · 正在生成，请稍候…";
        try{const r=await api("/api/admin/ai-lesson",{id});result.textContent=id+" · "+r.model+"\n"+r.text;}
        catch(e){result.textContent=e.message;}
      }),result);
  }
  async function refreshHosts(){
    const r=await api("/api/admin/ai-nodes");
    if(!r.nodes.length){machines.replaceChildren(node("p","单机模式 · "+config.local));return;}
    const rows=r.nodes.map(n=>[n.name,"Ollama",!n.online?"离线":n.failures?"复查中":n.busy?"工作中":"在线",
      n.online?n.models.map(m=>m+(n.cooling.includes(m)?"（暂缓）":"")).join("、")||"未安装模型":"—",
      n.lastSeen?localTime(n.lastSeen):"尚未连接"]);
    for(const n of r.speech||[])rows.push([n.name,"语音合成",!n.online?"离线":n.busy?"工作中":n.cooling?"稍后重试":"在线",
      !n.online?"—":n.voices.join("、")||"旧版语音服务",n.lastSuccess?localTime(n.lastSuccess):"暂无合成记录"]);
    const c=r.subscription;
    if(c){
      rows.push([c.name,"Codex",!c.online?"离线":!c.installed?"未安装":c.busy?"工作中":"已连接",config.codex,c.online?localTime(Date.now()/1000):"—"]);
      if(!personal.hasChildNodes())ownerPanel();
    }
    machines.replaceChildren(table(["服务机器","服务","状态","模型或音色","最近连接或合成"],rows));
    if(r.speech?.length)machines.append(node("p","朗读会自动尝试其他语音主机。全部不可用时，临时使用服务器的离线音色。","muted"));
    if(r.last)machines.append(node("p","最近一次 Ollama 响应来自 "+r.last.name+" · "+r.last.model+" · "+localTime(r.last.at)));
    machines.append(link("查看每次调用的服务机器",routeUrl("usage",{tab:"calls"})));
  }
  await refreshHosts().catch(e=>errorAt(machines,e));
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
setupAdminRail();
window.addEventListener("hashchange",renderRoute);
renderRoute();

