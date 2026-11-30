"use strict";
const AtlasCenter = (function () {
  const category = {chinese:"语文", math:"数学", english:"英语", reading:"阅读", sport:"运动", music:"乐器", art:"艺术", chore:"家务", habit:"生活习惯", custom:"自定义"};
  const labels = {open:"待完成", pending:"待家长审核", approved:"已完成", rejected:"已退回", undone:"已撤销", fulfilled:"已兑现", cancelled:"已取消"};
  const periods = {today:"今天",week:"本周",month:"本月"};
  const cache = new Map();
  let taskCategory="", taskOrder="date", taskPage=1;
  let visibleData="", refreshing=false;
  const taskPageSize=15;
  let period = "today", redemptionPage = 1, ledgerPage = 1, badgeGroup = "", notice = "";
  const esc = value => escapeHtml(value);
  const sectionHead = (title, action = "") => `<div class="atlas-section"><h2>${title}</h2>${action}</div>`;
  const button = (title, action, style="outline") => `<button type="button" class="${style}" data-family-action="${action}">${title}</button>`;

  async function getData(range="today", ledger=1) {
    const key = [owner, dayKey(), range, ledger, redemptionPage].join("/");
    const entry = cache.get(key);
    if (entry && Date.now() - entry.time < 12000) return entry.promise;
    const promise = fetch(`/api/family?period=${range}&ledgerPage=${ledger}&redemptionPage=${redemptionPage}`, {cache:"no-store"}).then(async r => {
      if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || "家庭记录读取失败");
      return r.json();
    }).catch(error => { if (cache.get(key)?.promise === promise) cache.delete(key); throw error; });
    cache.set(key, {time:Date.now(), promise});
    return promise;
  }
  function failure(host) {
    host.innerHTML = `<p role="alert">暂时无法读取家庭记录。请检查与家庭主机的连接。</p>${button("重试","reload")}`;
    host.querySelector("button").onclick = () => { cache.clear(); render(); };
  }
  function mobileNav() {
    const keys = lan ? ["overview","tasks","games","profile"] : ["overview","basic","daily","profile"];
    const items = navs.filter(([key]) => keys.includes(key)).sort((a,b)=>keys.indexOf(a[0])-keys.indexOf(b[0]));
    $("mobile-nav").innerHTML = items.map(([key,sym,name]) => `<button data-go="${key}" ${page===key?'aria-current="page"':""}>${icon(sym)}<span>${name}</span></button>`).join("") +
      `<button id="atlas-more" ${keys.includes(page)?"":'aria-current="page"'}>${icon("grid")}<span>更多</span></button>`;
    $("atlas-more").onclick = () => {
      $("inside").innerHTML = `<h2>全部功能</h2><div class="atlas-menu">${navs.map(([key,sym,name]) => `<button class="outline" data-go="${key}">${icon(sym)} ${name}</button>`).join("")}</div>`;
      $("dialog").showModal();
    };
  }
  function track(label, value, max) {
    return `<progress class="atlas-track" aria-label="${esc(label)}" max="${Math.max(1,max)}" value="${Math.min(value,max)}"></progress>`;
  }
  function routeRow(sym, title, detail, target, color="mint") {
    return `<button class="atlas-route" data-go="${target}">${tile(sym,color)}<span><b>${esc(title)}</b><small>${esc(detail)}</small></span><span aria-hidden="true">›</span></button>`;
  }
  function chart(points, unit) {
    const max = Math.max(...points.map(p=>p.count),1);
    return `<div class="atlas-chart ${points.length>7?"long-chart":""}" role="list" aria-label="每日${unit}">${points.map((p,i) =>
      `<div role="listitem" aria-label="${esc(p.day)}，${p.count} ${unit}" title="${esc(p.day)} · ${p.count} ${unit}"><b>${p.count||""}</b><i style="--height:${100*p.count/max}%"></i><small>${points.length<=7||i%5===0?Number(p.day.slice(-2)):""}</small></div>`
    ).join("")}</div>`;
  }
  function home() {
    const d=daily(), s=stats(), done=d.ids.filter(id=>answered(d,id)).length, due=reviewPlan().ids.length;
    const today=new Date(), date=today.toLocaleDateString("zh-CN",{month:"long",day:"numeric",weekday:"long"});
    const points=Array.from({length:7},(_,i)=>{
      const t=new Date(today); t.setDate(t.getDate()-6+i);
      const day=dayKey(t); return {day,count:logs().filter(a=>a.day===day).length};
    });
    const student=$("account-name").textContent;
    main.innerHTML = `<div class="atlas-intro"><div><p>${esc(date)} <span>·</span> ${cn[grade]}年级</p><h1>${student?esc(student)+"，你好！":"我的成长中心"}</h1></div></div>
      <section class="atlas-hero"><div><p>${icon("compass")} 今日探索</p><h2>每日奥数挑战</h2><p>今天已完成 ${done} / ${d.ids.length} 道精选真题</p><button class="atlas-start" data-go="daily">${done===d.ids.length?"查看今日成果":done?"继续练习":"开始今日练习"} <span aria-hidden="true">→</span></button></div></section>
      <div class="atlas-homegrid"><section class="atlas-panel">${sectionHead("今天的安排",editTarget)}
      ${routeRow("pen","每日数学练习",`已完成 ${done} / ${d.ids.length} 题`,"daily")}
      ${due?routeRow("book","错题复习",`${due} 道题可以再试一次`,"mistakes","amber"):""}
      ${lan?'<div id="atlas-family-today" role="status">正在读取家庭任务…</div>':routeRow("calc","基础练习","按科目选择今天的内容","basic","sky")}
      </section><section class="atlas-panel">${sectionHead("近七天练习",navbutton("学习报告","report"))}
      <p class="atlas-number">${points.reduce((n,p)=>n+p.count,0)} <small>次作答</small></p>${chart(points,"次作答")}</section></div>
      <div class="atlas-homegrid"><section class="atlas-panel">${sectionHead("我的成长",navbutton("查看档案","profile"))}
      ${lan?'<div id="atlas-summary">正在读取家庭成长记录…</div>':`<strong>${activeTitle(s)}</strong><p class="meta">累计学习 ${s.days} 天 · 已获得 ${s.points} 练习积分</p>`}
      </section><section class="atlas-panel">${sectionHead("自由探索")}${lan?routeRow("compass","游戏乐园","查看游戏和个人纪录","games","sky"):""}${routeRow("award",lan?"家庭奖励商店":"成长奖励",lan?"看看可以用家庭积分兑换什么":"查看角色、里程碑与称号",lan?"shop":"rewards","amber")}</section></div>`;
    if (!lan) return;
    const host=$("atlas-family-today"), summary=$("atlas-summary");
    getData().then(data=>{
      if (!host.isConnected) return;
      const chores=data.tasks.filter(t=>t.category==="chore"&&t.day===data.today), other=data.tasks.filter(t=>t.category!=="chore"&&t.day===data.today);
      const describe = list => list.length?`已完成 ${list.filter(t=>t.status==="approved").length} / ${list.length} 项`:"今天暂无安排";
      host.innerHTML=routeRow("calendar","学习与习惯打卡",describe(other),"tasks","sky")+routeRow("home","家务劳动",describe(chores),"tasks","amber");
      const a=data.summary, latest=data.achievements.filter(x=>x.unlockedOn).sort((a,b)=>b.unlockedOn.localeCompare(a.unlockedOn))[0];
      summary.innerHTML=`<div class="atlas-info"><b>Lv. ${a.level}</b><span>${a.xp} XP · 家庭任务经验</span></div>${track("当前等级经验",a.xp-a.levelStart,a.nextLevel-a.levelStart)}
      <p class="meta">家庭积分 ${a.points} 分 · 连续完成任务 ${a.streak} 天</p>${latest?`<p>${icon("award")} 最近解锁 · ${esc(latest.title)}</p>`:""}`;
    }).catch(()=>{if(host.isConnected){failure(host);summary.textContent="家庭成长数据暂不可用";}});
  }
  function taskRows(data) {
    if (!data.tasks.length) return '<p class="atlas-empty">这个时段暂无家庭任务。家长可以在管理后台分配任务。</p>';
    let list=data.tasks.filter(t=>!taskCategory||taskCategory===t.category);
    if(taskOrder==="minutes")list.sort((a,b)=>a.minutes-b.minutes || a.day.localeCompare(b.day));
    const pages=Math.max(1,Math.ceil(list.length/taskPageSize));
    taskPage=Math.min(taskPage,pages);
    const inputs=`<div class="atlas-filters"><label>类别 <select id="atlas-task-category"><option value="">全部</option>${Object.entries(category).map(([k,v])=>`<option value="${k}" ${taskCategory===k?"selected":""}>${v}</option>`).join("")}</select></label>
      <label>排序 <select id="atlas-task-order"><option value="date">按日期</option><option value="minutes" ${taskOrder==="minutes"?"selected":""}>用时从短到长</option></select></label></div>`;
    const rows=list.slice((taskPage-1)*taskPageSize,taskPage*taskPageSize).map(t=>{
      const day=t.day===data.today, check=day&&["open","undone","rejected"].includes(t.status), undo=day&&["pending","approved"].includes(t.status);
      return `<article class="atlas-task" data-task="${t.id}" data-day="${esc(t.day)}"><div class="atlas-task-main"><small>${esc(t.day)} · ${category[t.category]||"任务"} · 难度 ${t.difficulty}</small><h3>${esc(t.title)}</h3><p>${esc(t.condition)}</p><small>约 ${t.minutes} 分钟 · ${t.points} 家庭积分${t.review?" · 家长审核":""}</small>${t.note?`<p class="atlas-note">我的记录 · ${esc(t.note)}</p>`:""}</div><div class="atlas-actions"><span class="atlas-status" data-status="${t.status}">${labels[t.status]||"待完成"}</span>
      ${check?`${button("打卡","checkin","primary")}${button("写记录","note","textbtn")}`:""}${undo?button("撤销","undo","textbtn"):""}</div></article>`;
    }).join("");
    return inputs+(rows||'<p class="atlas-empty">这个类别还没有任务。</p>')+(pages>1?`<div class="atlas-pager">${taskPage>1?button("上一页任务","prevTask"):""}第 ${taskPage} / ${pages} 页${taskPage<pages?button("下一页任务","nextTask"):""}</div>`:"");
  }
  function tasks(data) {
    return `<div class="atlas-tabs" aria-label="查看时段">${Object.entries(periods).map(([k,v])=>`<button data-period="${k}" aria-pressed="${k===period}">${v}</button>`).join("")}</div>
      <section class="atlas-panel">${sectionHead(periods[period]+"的任务")} ${taskRows(data)}</section>
      <section class="atlas-panel">${sectionHead("任务完成趋势")}<p class="meta">${data.trend[0]?.day||""} 至 ${data.trend.at(-1)?.day||""} · 按已完成的任务计数</p>${chart(data.trend.map(p=>({day:p.day,count:p.completed})),"项")}</section>`;
  }
  function shop(data) {
    const pending=new Set(data.redemptions.filter(r=>r.status==="pending").map(r=>r.reward));
    return `<div class="atlas-balance"><div><small>可兑换的家庭积分</small><strong>${data.summary.points} <small>分</small></strong></div><span>累计经验 ${data.summary.xp} XP</span></div>
      <section class="atlas-panel">${sectionHead("家庭奖励")}${data.rewards.map(r=>`<div class="atlas-line"><div><b>${esc(r.title)}</b><small>${r.cost} 家庭积分</small></div><button class="outline" data-reward="${r.id}" ${(data.summary.points<r.cost||pending.has(r.id))?"disabled":""}>${pending.has(r.id)?"等待确认":data.summary.points<r.cost?"积分不足":"申请兑换"}</button></div>`).join("")||'<p class="atlas-empty">商店还没有奖励。家长可以在后台添加一次家庭活动或其他约定。</p>'}</section>
      <section class="atlas-panel">${sectionHead("兑换记录")}${data.redemptions.map(r=>`<div class="atlas-line"><div><b>${esc(r.title)}</b><small>${esc(r.day)} · ${r.cost} 分 · ${labels[r.status]||esc(r.status)}</small></div>${r.status==="pending"?`<button class="textbtn" data-cancel-reward="${r.id}">取消申请</button>`:""}</div>`).join("")||'<p class="atlas-empty">还没有兑换记录。</p>'}<div class="atlas-pager">${redemptionPage>1?button('上一页兑换','earlierRewards'):''}${redemptionPage*25<data.redemptionTotal?button('下一页兑换','moreRewards'):''}</div></section>
      <section class="atlas-panel">${sectionHead("家庭积分流水")} ${data.ledger.map(l=>`<div class="atlas-line"><div><b>${esc(l.title)}</b><small>${esc(l.day)} · ${esc(l.reason)}</small></div><strong>${l.points>0?"+":""}${l.points} 分</strong></div>`).join("")||'<p class="atlas-empty">完成第一次家庭任务后，就能在这里查看积分。</p>'}
      <div class="atlas-pager">${ledgerPage>1?button("上一页","previous"):""}${data.ledgerTotal>0?`第 ${ledgerPage} 页 · 共 ${data.ledgerTotal} 条`:""}${data.ledger.length>0 && (ledgerPage-1)*(data.pageSize||25)+data.ledger.length<data.ledgerTotal?button("下一页","next"):""}</div></section>`;
  }
  function badges(data) {
    const groups=[...new Set(data.achievements.map(a=>a.category))], shown=data.achievements.filter(a=>!badgeGroup||a.category===badgeGroup);
    return `<div class="atlas-section"><p>已解锁 ${data.achievements.filter(a=>a.unlockedOn).length} / ${data.achievements.length} 枚</p><label>分类 <select id="atlas-badge-filter"><option value="">全部</option>${groups.map(g=>`<option value="${esc(g)}"${g===badgeGroup?" selected":""}>${esc(category[g]||g)}</option>`).join("")}</select></label></div><div class="atlas-badges">${shown.map(a=>`<article class="atlas-panel"><span class="atlas-medal ${a.unlockedOn?"earned":""}">${icon("award")}</span><h2>${esc(a.title)}</h2><p>${esc(a.condition)}</p>${track(a.title,a.progress,a.target)}<small>${a.unlockedOn?"获得于 "+esc(a.unlockedOn):`${Math.min(a.progress,a.target)} / ${a.target}`}</small></article>`).join("")}</div>${routeRow("award","练习成就与角色收藏","查看原题练习里程碑、称号和陈列柜","rewards")}`;
  }
  async function familyPage() {
    const current=page, titles={tasks:"家庭打卡",shop:"奖励商店",badges:"成长徽章"};
    main.innerHTML=head(titles[current],current==="tasks"?"按约定完成学习、家务和生活小事。":current==="shop"?"兑换由家长确认，进度可在兑换记录中查看。":"回顾每一次值得记住的进步。")+
      '<p id="atlas-feedback" class="atlas-feedback" role="status"></p><div class="atlas-family" aria-busy="true"><p>正在读取…</p></div>';
    const host=main.querySelector(".atlas-family");
    $("atlas-feedback").textContent=notice; notice="";
    try {
      const data=await getData(current==="tasks"?period:"today",current==="shop"?ledgerPage:1);
      if(!host.isConnected) return;
      visibleData=JSON.stringify(data);
      host.innerHTML= current==="tasks"?tasks(data):current==="shop"?shop(data):badges(data);
      host.onclick=e=>handleAction(e,data,host);
      if($("atlas-task-category")) $("atlas-task-category").onchange=e=>{taskCategory=e.target.value;taskPage=1;familyPage();};
      if($("atlas-task-order")) $("atlas-task-order").onchange=e=>{taskOrder=e.target.value;taskPage=1;familyPage();};
      if($("atlas-badge-filter")) $("atlas-badge-filter").onchange=e=>{badgeGroup=e.target.value;familyPage();};
    } catch { if(host.isConnected) failure(host); }
    finally { host.removeAttribute("aria-busy"); }
  }
  async function mutate(body, trigger, message) {
    const status=$("atlas-feedback"), origin=page;
    const slot=cacheKey+":family-mutation:"+JSON.stringify([body.action,body.task||body.reward||body.redemption,body.day||""]);
    const previous=JSON.parse(sessionStorage.getItem(slot)||"null"), payload=JSON.stringify(body);
    const requestId=previous?.payload===payload?previous.id:uniqueId();
    sessionStorage.setItem(slot,JSON.stringify({payload,id:requestId}));
    trigger.disabled=true;
    try {
      const r=await fetch("/api/family",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...body,requestId})});
      if (!r.ok) {
        if (r.status<500) sessionStorage.removeItem(slot);
        throw Error((await r.json()).error||"操作失败，请刷新后重试。");
      }
      sessionStorage.removeItem(slot);
      cache.clear();
      if(page===origin){notice=message;await familyPage();}
    } catch(e) {if(status?.isConnected)status.textContent=e instanceof TypeError?"连接中断。请重试刚才的操作以确认结果。":e.message; }
    finally { trigger.disabled=false; }
  }
  function handleAction(event,data,host) {
    const b=event.target.closest("button");
    if(!b||b.disabled||!host.contains(b))return;
    if(b.dataset.period){period=b.dataset.period;taskPage=1;return familyPage();}
    const action=b.dataset.familyAction;
    if(action==="moreRewards"||action==="earlierRewards"){redemptionPage+=action==="moreRewards"?1:-1;return familyPage();}
    if(action==="nextTask"||action==="prevTask"){taskPage+=action==="nextTask"?1:-1;return familyPage();}
    if(action==="previous"||action==="next"){ledgerPage+=action==="next"?1:-1;return familyPage();}
    if(b.dataset.reward){
      const r=data.rewards.find(r=>r.id===Number(b.dataset.reward));
      if(r&&confirm(`申请「${r.title}」将扣除 ${r.cost} 家庭积分，等待家长确认。继续吗？`))mutate({action:"redeem",reward:r.id},b,"已提交兑换申请。");
      return;
    }
    if(b.dataset.cancelReward){
      if(confirm("取消这次兑换并退回积分？"))mutate({action:"cancelReward",redemption:Number(b.dataset.cancelReward)},b,"已取消申请，积分已退回。");
      return;
    }
    const row=b.closest("[data-task]"); if(!row)return;
    const t=data.tasks.find(t=>t.id===Number(row.dataset.task)&&t.day===row.dataset.day);
    if(!t)return;
    const check={action:"checkin",task:t.id,day:t.day,version:t.version}, success=t.review?"打卡已提交，等待家长审核。":"打卡完成，家庭积分和经验已记录。";
    if(action==="checkin")mutate(check,b,success);
    if(action==="undo"&&confirm("撤销这次打卡并冲回对应奖励？"))mutate({...check,action:"undo"},b,"已撤销这次打卡。");
    if(action==="note"){
      $("inside").innerHTML=`<h2>记录任务成果</h2><form id="atlas-note-form"><label>做了什么？<textarea name="note" maxlength="240" rows="3" required></textarea></label><button class="primary">保存并打卡</button></form>`;
      $("atlas-note-form").onsubmit=e=>{e.preventDefault();const note=new FormData(e.target).get("note").trim();if(!note)return;$("dialog").close();mutate({...check,note},b,success);};
      $("dialog").showModal();
    }
  }
  function profile() {
    const s=stats();
    main.innerHTML=head("我的档案",($("account-name").textContent||"本机学习空间").replace(/[&<>"']/g,c=>esc(c))+" · "+cn[grade]+"年级")+
      `<section class="atlas-panel">${sectionHead("学习足迹")}<div class="atlas-info"><b>${activeTitle(s)}</b><span>${s.days} 天学习记录</span></div>${week()}
      ${routeRow("award","练习成长奖励",`累计 ${s.points} 练习积分 · 可用 ${s.available} 分`,"rewards","amber")}${routeRow("chart","学习报告","查看学科分布、正确率与投入时间","report","sky")}
      ${lan?routeRow("star","家庭成长徽章","查看家庭任务进度和获得日期","badges"):""}</section>
      <section class="atlas-panel"><h2>显示偏好</h2><div class="atlas-line"><label for="atlas-theme">网站外观</label><select id="atlas-theme"><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></div>
      <div class="atlas-line"><label for="atlas-motion">界面动画</label><select id="atlas-motion"><option value="system">跟随系统</option><option value="reduce">减少动态效果</option></select></div></section>`;
    for(const k of ["theme","motion"]){const el=$("atlas-"+k);el.value=atlasPreferences.get(k,"system");el.onchange=()=>atlasPreferences.set(k,el.value);}
  }
  async function refreshVisible() {
    const active=page;
    if(!lan || !owner || document.hidden || refreshing || !["tasks","shop","badges"].includes(active) || $("dialog").open || main.querySelector("select:focus,textarea:focus")) return;
    refreshing=true;
    try {
      const fresh=await getData(active==="tasks"?period:"today",active==="shop"?ledgerPage:1);
      if(active===page && !document.hidden && !$("dialog").open && visibleData!==JSON.stringify(fresh)) familyPage();
    } catch { /* Keep the last successful view. The next visible-page refresh retries. */ }
    finally {refreshing=false;}
  }
  document.addEventListener("visibilitychange",refreshVisible);
  window.addEventListener("online",refreshVisible);
  window.setInterval(refreshVisible,30000);
  return {home, mobileNav, familyPage, profile};
})();
