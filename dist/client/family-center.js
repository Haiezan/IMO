"use strict";
const AtlasCenter = (function () {
  const category = {chinese:"语文", math:"数学", english:"英语", reading:"阅读", sport:"运动", music:"乐器", art:"艺术", chore:"家务", habit:"生活习惯", custom:"自定义"};
  const labels = {open:"待完成", pending:"待家长审核", approved:"已完成", rejected:"已退回", undone:"已撤销", fulfilled:"已兑现", cancelled:"已取消"};
  const periods = {today:"今天",week:"本周",month:"本月"};
  const rewardKinds = {custom:"自定义",family:"家庭选择",experience:"体验",physical:"实物",decoration:"纪念装饰"};
  const cache = new Map();
  let taskCategory="", taskOrder="date", taskPage=1;
  let visibleData="", refreshing=false;
  const taskPageSize=15;
  let period = "today", redemptionPage = 1, ledgerPage = 1, badgeGroup = "", notice = "";
  let wishPage = 1;
  const esc = value => escapeHtml(value);
  const sectionHead = (title, action = "") => `<div class="atlas-section"><h2>${title}</h2>${action}</div>`;
  const button = (title, action, style="outline") => `<button type="button" class="${style}" data-family-action="${action}">${title}</button>`;

  async function getData(range="today", ledger=1) {
    const forecast=page==="rewards" && rewardView.section==="奖励商店"?"1":"0";
    const key = [owner, dayKey(), range, ledger, redemptionPage, wishPage, forecast].join("/");
    const entry = cache.get(key);
    if (entry && Date.now() - entry.time < 12000) return entry.promise;
    const query = new URLSearchParams({period:range,ledgerPage:ledger,redemptionPage,wishPage,wishEstimate:forecast});
    const promise = fetch("/api/family?"+query, {cache:"no-store"}).then(async r => {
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
    const keys = lan ? ["overview","math","tasks","games"] : ["overview","basic","math","profile"];
    const current = navSection(page);
    const items = navs.filter(([key]) => keys.includes(key)).sort((a,b)=>keys.indexOf(a[0])-keys.indexOf(b[0]));
    $("mobile-nav").innerHTML = items.map(([key,sym,name]) => `<button data-go="${key}" ${current===key?'aria-current="page"':""}>${icon(sym)}<span>${name}</span></button>`).join("") +
      `<button id="atlas-more" ${keys.includes(current)?"":'aria-current="page"'}>${icon("grid")}<span>更多</span></button>`;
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
    // A sync redraw must keep the open coach, its result and any in-flight request.
    const previousCoach=lan && main.querySelector("[data-daily-coach]");
    const previousPlan=lan && main.querySelector("[data-study-plan]");
    const expanded=previousPlan?.querySelector?.("details")?.open ?? previousPlan?.dataset?.expanded==="1";
    const d=daily(), s=stats(), done=d.ids.filter(id=>answered(d,id)).length;
    const entries=mistakeBook(), plan=reviewPlan("",entries), due=plan.ids.length;
    const today=new Date(), date=today.toLocaleDateString("zh-CN",{month:"long",day:"numeric",weekday:"long"});
    const points=Array.from({length:7},(_,i)=>{
      const t=new Date(today); t.setDate(t.getDate()-6+i);
      const day=dayKey(t);
      return {day,count:logs().filter(a=>a.day===day).length+(state.englishStudy?.week?.[day]||0)+(state.chineseStudy?.week?.[day]||0)};
    });
    const student=$("account-name").textContent;
    const preferred=lan && studentProfile.preferences?.subject;
    const firstSubject=({english:"英语",chinese:"语文"})[preferred];
    main.innerHTML = `<div class="atlas-intro"><div><p>${esc(date)} <span>·</span> ${cn[grade]}年级</p><h1 data-profile-greeting>${student?esc(student)+"，你好！":"我的成长中心"}</h1></div></div>
      ${lan?`<section class="atlas-hero" data-run-hero><div><p>${icon("compass")} AI 私人学习管家</p><h2>正在整理今天的练习…</h2></div></section>
      <section class="atlas-panel run-panel" data-run-panel aria-label="本次学习"></section>`:""}
      <section class="${lan?"run-direct":"atlas-hero"}"><div><p>${icon("compass")} 今日探索</p><h2>${firstSubject?"教材"+firstSubject:"每日奥数挑战"}</h2><p>${firstSubject?"进入教材学习与复习":"今天已完成 "+done+" / "+d.ids.length+" 道精选真题"}</p><button class="atlas-start" data-go="${firstSubject?preferred:"daily"}">${firstSubject?"进入"+firstSubject+"练习":done===d.ids.length?"查看今日成果":done?"继续练习":"开始今日练习"} <span aria-hidden="true">→</span></button></div></section>
      ${lan?`<section class="atlas-panel study-plan" data-study-plan aria-label="今日学习计划" aria-busy="true" ${due?"data-review-queued":""}><p class="meta">正在整理今日学习计划…</p></section><div data-daily-coach></div>`:""}
      <div data-study-reminder class="atlas-panel" hidden></div><div class="atlas-homegrid"><section class="atlas-panel">${sectionHead("今天的安排",editTarget)}
      ${routeRow("shape","奥数练习",`每日任务已完成 ${done} / ${d.ids.length} 题`,"math")}
      ${lan?routeRow("calc","基础练习","按科目选择练习","basic")+routeRow("book","语文练习","读课文、认生字、练词语","chinese","amber"):""}
      ${lan?routeRow("chat","英语练习","学教材、复习单词或练口语","english","sky"):""}
      ${due?routeRow("book","全科错题复习",`${due} 道题可以再试一次`,"all-mistakes","amber"):""}
      ${lan?'<div id="atlas-family-today" role="status">正在读取家庭任务…</div>':routeRow("calc","基础练习","按科目选择今天的内容","basic","sky")}
      </section><section class="atlas-panel">${sectionHead("近七天练习",navbutton("学习报告","report"))}
      <p class="atlas-number">${points.reduce((n,p)=>n+p.count,0)} <small>次练习${lan?"（含语文、英语教材）":""}</small></p>${chart(points,"次练习")}</section></div>
      <div class="atlas-homegrid"><section class="atlas-panel">${sectionHead("我的成长",navbutton("查看档案","profile"))}
      ${lan?'<div id="atlas-summary">正在读取家庭成长记录…</div>':`<strong>${activeTitle(s)}</strong><p class="meta">累计学习 ${s.days} 天 · 已获得 ${s.points} 练习积分</p>`}
      </section><section class="atlas-panel">${sectionHead("自由探索")}${lan?routeRow("compass","游戏乐园","查看游戏和个人纪录","games","sky"):""}${routeRow("award","成长奖励",lan?"兑换奖励，查看徽章和角色收藏":"查看角色、里程碑与称号","rewards","amber")}</section></div>`;
    if (!lan) return;
    profileJournal.reminder();
    const journey = document.createElement("section");
    journey.id = "growth-journey";
    main.append(journey);
    const hero=main.querySelector(".run-direct"),originalHero=hero.innerHTML;
    globalThis.GrowthJourney?.mount(journey,owner,false,(data,open)=>{
      const g=data.goal,trial=data.trial && document.documentElement.dataset.familyGrowth==="1";
      hero.innerHTML=originalHero;
      if(!g && !trial)return;
      hero.querySelector("h2").textContent=g?g.title:"今天的学习小目标";
      hero.querySelector("h2 + p").textContent=g?(g.state==="paused"?"挑战已暂停，之前的记录保留。":
        "已完成 "+g.done+" / "+g.target+" 个有效日。"):"选择今天想尝试的新题或已到期的巩固题组。";
      const start=hero.querySelector("button");
      start.removeAttribute("data-go");start.textContent=g?"查看我的挑战 →":"查看学习小目标 →";
      start.onclick=()=>open(g?"goals":"learning");
    });
    const host=$("atlas-family-today"), summary=$("atlas-summary");
    const family=getData();
    const planHost=main.querySelector("[data-study-plan]");
    if(expanded)planHost.dataset.expanded="1";
    globalThis.StudyPlan?.mount(planHost,{done,goal:d.ids.length,preferred,daily:{key:d.key,ids:d.ids.filter(id=>!answered(d,id))}},family,plan,entries);
    const coach=main.querySelector("[data-daily-coach]");
    const scope=JSON.stringify([owner,grade,dayKey()]);
    if(previousCoach?.coachScope===scope) coach.replaceWith(previousCoach);
    else {
      coach.coachScope=scope;
      globalThis.DailyCoach?.mount(coach);
    }
    family.then(data=>{
      if (!host.isConnected) return;
      const chores=data.tasks.filter(t=>t.category==="chore"&&t.day===data.today), other=data.tasks.filter(t=>t.category!=="chore"&&t.day===data.today);
      const describe = list => list.length?`已完成 ${list.filter(t=>t.status==="approved").length} / ${list.length} 项`:"今天暂无安排";
      host.innerHTML=routeRow("calendar","学习与习惯打卡",describe(other),"tasks","sky")+routeRow("home","家务劳动",describe(chores),"tasks","amber");
      const a=data.summary, latest=data.achievements.filter(x=>x.unlockedOn).sort((a,b)=>b.unlockedOn.localeCompare(a.unlockedOn))[0];
      summary.innerHTML=`<div class="atlas-info"><b>Lv. ${a.level}</b><span>${a.xp} XP · 账号成长经验</span></div>${track("当前等级经验",a.xp-a.levelStart,a.nextLevel-a.levelStart)}
      <p class="meta">账号可用 ${a.points} 分 · 连续完成任务 ${a.streak} 天</p>${latest?`<p>${icon("award")} 最近解锁 · ${esc(latest.title)}</p>`:""}
      ${wishProgress(data.wish)}${navbutton(data.wish?"查看我的心愿":"选择一个心愿","shop")} <button class="textbtn" type="button" data-open-wallet>查看账号账本</button>`;
      summary.querySelector("[data-open-wallet]").onclick = () => globalThis.GrowthWallet?.open();
    }).catch(()=>{if(host.isConnected){failure(host);summary.textContent="家庭成长数据暂不可用";}});
  }
  function checkinMedia(task) {
    if (!task.mediaType) return "";
    const params = new URLSearchParams({task:task.id, day:task.day, version:task.version});
    const url = esc("/api/family/media?" + params);
    return task.mediaType.startsWith("video/")
      ? `<video class="atlas-evidence" src="${url}" aria-label="打卡视频" preload="none" controls playsinline></video>`
      : `<img class="atlas-evidence" src="${url}" alt="打卡照片" loading="lazy">`;
  }
  function checkinScores(task) {
    function result(label, assessment) {
      const verdict = {pass:"达标", fail:"未达标", uncertain:"无法判定"}[assessment.verdict];
      const score = assessment.score == null ? "" : ` · ${esc(assessment.score)} 分`;
      return `<b>${label}${score} · ${verdict}</b>${assessment.feedback ? `<p>${esc(assessment.feedback)}</p>` : ""}`;
    }
    return [["家长修正",task.parent],["AI 评分",task.ai]].map(([label, assessment])=>{
      if (!assessment) return "";
      return `<div class="atlas-assessment">${result(label,assessment)}
        ${assessment.writing ? result("书写",assessment.writing) : ""}</div>`;
    }).join("");
  }
  function taskRows(data) {
    if (!data.tasks.length) return '<p class="atlas-empty">这个时段暂无家庭任务。家长可以在管理后台分配任务。</p>';
    let list=data.tasks.filter(t=>!taskCategory||taskCategory===t.category);
    const focus=globalThis.StudyRun?.task();
    if(focus)list.sort((a,b)=>Number(b.id===focus)-Number(a.id===focus));
    if(taskOrder==="minutes")list.sort((a,b)=>a.minutes-b.minutes || a.day.localeCompare(b.day));
    const pages=Math.max(1,Math.ceil(list.length/taskPageSize));
    taskPage=Math.min(taskPage,pages);
    const inputs=`<div class="atlas-filters"><label>类别 <select id="atlas-task-category"><option value="">全部</option>${Object.entries(category).map(([k,v])=>`<option value="${k}" ${taskCategory===k?"selected":""}>${v}</option>`).join("")}</select></label>
      <label>排序 <select id="atlas-task-order"><option value="date">按日期</option><option value="minutes" ${taskOrder==="minutes"?"selected":""}>用时从短到长</option></select></label></div>`;
    const rows=list.slice((taskPage-1)*taskPageSize,taskPage*taskPageSize).map(t=>{
      const day=t.day===data.today, check=day&&!t.linkedGoal&&["open","undone","rejected"].includes(t.status), undo=day&&!t.linkedGoal&&["pending","approved"].includes(t.status);
      const amount=t.growthPolicy==="B1"&&["subject","record"].includes(t.settlementSource)?(t.settlementSource==="subject"?"学科内结算，这里记录完成":"只记录成长足迹"):
        activityRewardText(t);
      return `<article class="atlas-task" data-task="${t.id}" data-day="${esc(t.day)}"><div class="atlas-task-main"><small>${esc(t.day)} · ${category[t.category]||"任务"} · 难度 ${t.difficulty}</small><h3>${esc(t.title)}</h3><p>${esc(t.condition)}</p><small>约 ${t.minutes} 分钟 · ${amount} · ${t.review?"家长审核":"AI 达标自动确认"}</small>
        ${t.separateWork?`<p>独立作品 · ${esc(t.separateWork)}</p>`:""}${t.linkedGoal?"<p>已关联学习目标，达成后自动记录。</p>":""}
        ${t.note?`<p class="atlas-note">我的记录 · ${esc(t.note)}</p>`:""}${checkinMedia(t)}${checkinScores(t)}</div>
        <div class="atlas-actions"><span class="atlas-status" data-status="${t.status}">${labels[t.status]||"待完成"}</span>
        ${day&&["english","chinese","math"].includes(t.category)?navbutton("去练"+category[t.category],t.category):""}
        ${check?button("打卡","checkin","primary"):""}${undo?button("撤销","undo","textbtn"):""}</div></article>`;
    }).join("");
    return inputs+(rows||'<p class="atlas-empty">这个类别还没有任务。</p>')+(pages>1?`<div class="atlas-pager">${taskPage>1?button("上一页任务","prevTask"):""}第 ${taskPage} / ${pages} 页${taskPage<pages?button("下一页任务","nextTask"):""}</div>`:"");
  }
  function tasks(data) {
    return `<div class="atlas-tabs" aria-label="查看时段">${Object.entries(periods).map(([k,v])=>`<button data-period="${k}" aria-pressed="${k===period}">${v}</button>`).join("")}</div>
      <section class="atlas-panel">${sectionHead(periods[period]+"的任务")} ${taskRows(data)}</section>
      <section class="atlas-panel">${sectionHead("任务完成趋势")}<p class="meta">${data.trend[0]?.day||""} 至 ${data.trend.at(-1)?.day||""} · 按已完成的任务计数</p>${chart(data.trend.map(p=>({day:p.day,count:p.completed})),"项")}</section>`;
  }
  function wishProgress(wish) {
    if (!wish) return "";
    const weeks = wish.etaWeeks;
    const estimate = weeks ? "按近四周估算约 "+(weeks[0]===weeks[1]?weeks[0]:weeks.join("–"))+" 周，休息和其他支出会改变时间。" : "";
    return `<div class="atlas-wish"><b>${esc(wish.title)}</b>
      ${track(wish.currency==="stars"?"心愿星星进度":"心愿积分进度",wish.points,wish.cost)}<small>${wish.points} / ${wish.cost} ${wish.currency==="stars"?"星":"分"} ·
      ${wish.archived?"奖励已下架，可另选心愿":wish.remaining?"还差 "+wish.remaining+(wish.currency==="stars"?" 星":" 分"):"已攒够"}</small>
      ${estimate?"<p class='meta'>"+estimate+"</p>":""}</div>`;
  }
  function shop(data) {
    const funds=data.shopPoints;
    const catalog=data.rewards.map(r=>{
      const wish=data.wish?.reward===r.id;
      const funds=r.currency==="stars"?data.shopStars:data.shopPoints;
      const reason=r.pending?"等待确认":r.owned?"已收藏":r.stock===0?"暂时售罄":r.weeklyLimit!=null&&r.usedThisWeek>=r.weeklyLimit?"本周名额已用完":funds<r.cost?"余额不足":"";
      const terms=[rewardKinds[r.kind],r.cost+(r.currency==="stars"?" 星":" 积分"),r.stock==null?"":"余 "+r.stock+" 件",r.weeklyLimit==null?"":"每人每周限兑 "+r.weeklyLimit+" 次"].filter(Boolean);
      return `<div class="atlas-line"><div>${r.hasImage?`<img loading="lazy" width="100" style="max-height:100px;object-fit:contain;display:block" alt="" src="/api/family/reward-image?reward=${r.id}&amp;v=${r.version}">`:""}<b>${esc(r.title)}</b>${r.description?"<p>"+esc(r.description)+"</p>":""}<small>${terms.join(" · ")}</small>${r.instructions?"<small>"+esc(r.instructions)+"</small>":""}</div>
        <div><button class="textbtn" data-wish="${r.id}" ${wish||r.owned?"disabled":""}>${wish?"当前心愿":"设为心愿"}</button>
        <button class="outline" data-reward="${r.id}" ${reason?"disabled":""}>${reason||"申请兑换"}</button></div></div>`;
    }).join("");
    const orders=data.redemptions.map(r=>{
      const pending=r.status==="pending", agreed=pending&&r.approvedOn;
      const status=r.correction?"兑现记录已更正":agreed?(r.cancelAskedOn?"已申请取消":"已同意 · 待兑现"):labels[r.status];
      const button=agreed&&!r.cancelAskedOn?`<button class="textbtn" data-ask-cancel="${r.id}">申请取消</button>`:
        pending&&!agreed?`<button class="textbtn" data-cancel-reward="${r.id}">取消申请</button>`:"";
      return `<div class="atlas-line"><div><b>${esc(r.title)}</b><small>${esc(r.day)} · ${r.cost} ${r.currency==="stars"?"星":"积分"} · ${esc(status)}${r.dueDay?" · 约定 "+esc(r.dueDay):""}</small>
        ${r.instructions?"<small>"+esc(r.instructions)+"</small>":""}${r.feedback?"<small>家长留言 · "+esc(r.feedback)+"</small>":""}
        ${r.correction?"<small>"+esc(r.correction)+(r.refunded?" · 已退款":"")+"</small>":""}</div>${button}</div>`;
    }).join("");
    return `<div class="atlas-balance"><div><strong>${funds} <small>可用积分 · ${data.shopStars} 可用星星</small></strong></div><span>累计经验 ${data.summary.xp} XP</span></div>
      <section class="atlas-panel">${sectionHead("我的心愿")}${data.wish?wishProgress(data.wish)+button("移除心愿","clearWish","textbtn"):'<p class="atlas-empty">选一件期待的奖励，查看目标和余额。</p>'}</section>
      <section class="atlas-panel">${sectionHead("家庭奖励")}${catalog||'<p class="atlas-empty">商店还没有奖励。家长可以在后台添加一次家庭活动或其他约定。</p>'}</section>
      <section class="atlas-panel">${sectionHead("兑换记录")}${orders||'<p class="atlas-empty">还没有兑换记录。</p>'}<div class="atlas-pager">${redemptionPage>1?button('上一页兑换','earlierRewards'):''}${redemptionPage*25<data.redemptionTotal?button('下一页兑换','moreRewards'):''}</div></section>
      ${data.pastWishes.length?`<section class="atlas-panel">${sectionHead("已实现的心愿")}${data.pastWishes.map(w=>`<div class="atlas-line"><b>${esc(w.title)}</b><small>${esc(w.endedOn)}${w.correction?" · 兑现已更正":""}</small></div>`).join("")}
        <div class="atlas-pager">${wishPage>1?button("上一页心愿","prevWishes"):""}${wishPage*25<data.pastWishTotal?button("下一页心愿","nextWishes"):""}</div></section>`:""}
      <section class="atlas-panel">${sectionHead("家庭任务与兑换流水",button("查看账号账本","wallet","textbtn"))}
        ${data.ledger.map(l=>`<div class="atlas-line"><div><b>${esc(l.title)}</b><small>${esc(l.day)} · ${esc(l.reason)}</small></div><strong>${activityRewardText(l)}</strong></div>`).join("")||'<p class="atlas-empty">这里会显示任务奖励和兑换记录。</p>'}
        <div class="atlas-pager">${ledgerPage>1?button("上一页","previous"):""}${data.ledgerTotal?"第 "+ledgerPage+" 页 · 共 "+data.ledgerTotal+" 条":""}${ledgerPage*25<data.ledgerTotal?button("下一页","next"):""}</div></section>`;
  }
  function badges(data) {
    const groups=[...new Set(data.achievements.map(a=>a.category))], shown=data.achievements.filter(a=>!badgeGroup||a.category===badgeGroup);
    return `<div class="atlas-section"><p>已解锁 ${data.achievements.filter(a=>a.unlockedOn).length} / ${data.achievements.length} 枚</p><label>分类 <select id="atlas-badge-filter"><option value="">全部</option>${groups.map(g=>`<option value="${esc(g)}"${g===badgeGroup?" selected":""}>${esc(category[g]||g)}</option>`).join("")}</select></label></div><div class="atlas-badges">${shown.map(a=>`<article class="atlas-panel"><span class="atlas-medal ${a.unlockedOn?"earned":""}">${icon("award")}</span><h2>${esc(a.title)}</h2><p>${esc(a.condition)}</p>${track(a.title,a.progress,a.target)}<small>${a.unlockedOn?"获得于 "+esc(a.unlockedOn):`${Math.min(a.progress,a.target)} / ${a.target}`}</small></article>`).join("")}</div>`;
  }
  async function familyPage() {
    if(page==="tasks"&&globalThis.StudyRun?.task()){period="today";taskPage=1;taskCategory="";taskOrder="date";}
    const current=page==="tasks"?"tasks":rewardView.section==="奖励商店"?"shop":"badges";
    const parent=current==="tasks"?main:$("family-reward-section");
    if (!parent) return;
    parent.innerHTML=(current==="tasks"?head("家庭打卡","按约定完成学习、家务和生活小事。"):"")+
      '<p id="atlas-feedback" class="atlas-feedback" role="status"></p><div class="atlas-family" aria-busy="true"><p>正在读取…</p></div>';
    const host=parent.querySelector(".atlas-family");
    $("atlas-feedback").textContent=notice; notice="";
    try {
      const data=await getData(current==="tasks"?period:"today",current==="shop"?ledgerPage:1);
      if(!host.isConnected) return;
      visibleData=JSON.stringify(data);
      host.innerHTML= current==="tasks"?tasks(data):current==="shop"?shop(data):badges(data);
      if(current==="tasks")globalThis.StudyRun?.family(data,host);
      host.onclick=e=>handleAction(e,data,host);
      if($("atlas-task-category")) $("atlas-task-category").onchange=e=>{taskCategory=e.target.value;taskPage=1;familyPage();};
      if($("atlas-task-order")) $("atlas-task-order").onchange=e=>{taskOrder=e.target.value;taskPage=1;familyPage();};
      if($("atlas-badge-filter")) $("atlas-badge-filter").onchange=e=>{badgeGroup=e.target.value;familyPage();};
    } catch { if(host.isConnected) failure(host); }
    finally { host.removeAttribute("aria-busy"); }
  }
  async function mutate(body, trigger, message, attachment) {
    const dialog = trigger.closest("dialog"), origin = page;
    const status = dialog ? dialog.querySelector("[role=alert]") : $("atlas-feedback");
    const slot=cacheKey+":family-mutation:"+JSON.stringify([body.action,body.task||body.reward||body.redemption,body.day||""]);
    trigger.disabled=true;
    try {
      const previous = JSON.parse(sessionStorage.getItem(slot)||"null");
      const payload = JSON.stringify(body) + (attachment?.id || "");
      const requestId = previous?.payload === payload ? previous.id : uniqueId();
      sessionStorage.setItem(slot,JSON.stringify({payload,id:requestId}));
      const json = JSON.stringify({...body, requestId, kind:attachment?.kind});
      const r = attachment
        ? await fetch("/api/family/media", {
          method:"POST", body:new Blob([json, "\n", attachment.blob], {type:"application/octet-stream"})
        })
        : await fetch("/api/family",{method:"POST",headers:{"Content-Type":"application/json"},body:json});
      if (!r.ok) {
        if (r.status<500) sessionStorage.removeItem(slot);
        const result = await r.json().catch(()=>({}));
        throw Error(result.error || (r.status===413?"文件过大，请换一个较小的文件。":"操作失败，请重试。"));
      }
      if (!(await r.json()).ok) throw Error("未收到操作结果，请重试。");
      sessionStorage.removeItem(slot);
      if(dialog?.open && dialog.contains(trigger))dialog.close();
      cache.clear();
      await synchronize();
      if(page===origin){notice=message;await familyPage();}
    } catch(e) {
      if(status?.isConnected)status.textContent=e instanceof TypeError || e instanceof SyntaxError
        ? "连接中断。请重试刚才的操作以确认结果。" : e.message;
    }
    finally { trigger.disabled=false; }
  }

  async function prepareAttachment(file) {
    if (!file.size) throw Error("这个文件是空的，请重新选择。");
    const video = /\.(mp4|mov|webm)$/i.test(file.name) || /^video\/(mp4|quicktime|webm)$/.test(file.type);
    if (video) {
      if (file.size > 50 * 1024 * 1024) throw Error("视频不能超过 50 MB，请缩短视频后重试。");
      return {kind:"video", blob:file, id:uniqueId()};
    }
    if (file.type.startsWith("video/")) throw Error("请选择 MP4、MOV 或 WebM 视频。");
    const jpeg = await compressDraft(file);
    const blob = await (await fetch(jpeg)).blob();
    return {kind:"photo", blob, id:uniqueId()};
  }

  function checkinForm(task, check) {
    const dialog = $("dialog");
    $("inside").innerHTML = `<form id="atlas-note-form">
      <h2>打卡 · ${esc(task.title)}</h2>
      <p>${esc(task.condition)}</p>
      <fieldset>
        <label>做了什么？<textarea name="note" rows="3" maxlength="300" placeholder="写下完成情况，也可以只传照片或视频。"></textarea></label>
        <div class="atlas-media-tools">${attachmentPickers()}</div>
        <p class="meta">文字、照片、视频至少选一种。每次可传一张照片或一段视频。视频支持 MP4、MOV、WebM，最大 50 MB。</p>
        <p class="meta">本地 AI 会根据文字、照片或视频截图评分。请拍清楚完成的内容和字迹。${task.review ? "打卡后由家长确认。" : "任务达标（60 分及以上）自动确认，其余交给家长审核。"}</p>
        <div class="atlas-preview" hidden></div>
        <button type="submit" class="primary">保存并打卡</button>
      </fieldset>
      <p role="alert"></p>
    </form>`;
    const form = $("atlas-note-form"), controls = form.querySelector("fieldset");
    const save = form.querySelector("[type=submit]"), preview = form.querySelector(".atlas-preview");
    const error = form.querySelector("[role=alert]");
    let attachment;
    function clearAttachment() {
      if (attachment) URL.revokeObjectURL(attachment.url);
      attachment = null;
      preview.replaceChildren();
      preview.hidden = true;
      error.textContent = "";
    }
    dialog.addEventListener("close",clearAttachment,{once:true});
    bindPhotoPickers(form.querySelector(".atlas-media-tools"), async ([file]) => {
      if (controls.disabled) return;
      clearAttachment();
      controls.disabled = true;
      save.textContent = "正在读取…";
      try {
        const selected = await prepareAttachment(file);
        if (!dialog.open || !form.isConnected) return;
        selected.url = URL.createObjectURL(selected.blob);
        attachment = selected;
        preview.innerHTML = (selected.kind==="photo"
          ? '<img class="atlas-evidence" alt="待提交的打卡照片">'
          : '<video class="atlas-evidence" aria-label="待提交的打卡视频" controls playsinline preload="metadata"></video>') +
          '<button type="button" class="textbtn">移除附件</button>';
        preview.firstElementChild.src = selected.url;
        preview.querySelector("button").onclick = clearAttachment;
        preview.hidden = false;
      } catch (err) {
        error.textContent = err.message;
      } finally {
        controls.disabled = false;
        save.textContent = "保存并打卡";
      }
    });
    form.elements.note.oninput = () => { error.textContent = ""; };
    form.onsubmit = async event => {
      event.preventDefault();
      if (controls.disabled) return;
      error.textContent = "";
      const text = form.elements.note.value.trim();
      const visible = /[\p{L}\p{N}\p{P}\p{S}]/u.test(text.replace(/[\u115F\u1160\u3164\uFFA0\u2800]/g,""));
      if (!visible && !attachment) {
        error.textContent = "请填写文字记录，或添加一张照片或一段视频。";
        return;
      }
      const close = dialog.querySelector(".close");
      const preventCancel = event => event.preventDefault();
      close.disabled = true;
      dialog.addEventListener("cancel",preventCancel);
      save.textContent = "正在提交并等待 AI 评分…";
      try {
        await mutate({...check, owner, note:visible?text:""}, controls, "打卡已提交，请查看任务状态和评分。", attachment);
      } finally {
        save.textContent = "保存并打卡";
        close.disabled = false;
        dialog.removeEventListener("cancel",preventCancel);
      }
    };
    dialog.showModal();
  }
  function handleAction(event,data,host) {
    const b=event.target.closest("button");
    if(!b||b.disabled||!host.contains(b))return;
    if(b.dataset.period){period=b.dataset.period;taskPage=1;return familyPage();}
    const action=b.dataset.familyAction;
    if(action==="wallet")return globalThis.GrowthWallet?.open();
    if(action==="nextWishes"||action==="prevWishes"){wishPage+=action==="nextWishes"?1:-1;return familyPage();}
    if(action==="clearWish" && data.wish)return mutate({action:"clearWish",previousWish:data.wish.id},b,"已移除心愿。");
    if(b.dataset.wish){
      const reward=data.rewards.find(r=>r.id===Number(b.dataset.wish));
      if(reward)mutate({action:"selectWish",reward:reward.id,rewardVersion:reward.version,
        previousWish:data.wish?.id||0},b,"心愿已保存。");
      return;
    }
    if(action==="moreRewards"||action==="earlierRewards"){redemptionPage+=action==="moreRewards"?1:-1;return familyPage();}
    if(action==="nextTask"||action==="prevTask"){taskPage+=action==="nextTask"?1:-1;return familyPage();}
    if(action==="previous"||action==="next"){ledgerPage+=action==="next"?1:-1;return familyPage();}
    if(b.dataset.reward){
      const r=data.rewards.find(r=>r.id===Number(b.dataset.reward));
      if(r&&confirm(`申请「${r.title}」将从账号扣除 ${r.cost} ${r.currency==="stars"?"星":"积分"}，剩余 ${(r.currency==="stars"?data.shopStars:data.shopPoints)-r.cost}。继续吗？`))
        mutate({action:"redeem",currency:r.currency,reward:r.id,rewardVersion:r.version,
          wish:data.wish?.reward===r.id?data.wish.id:0},b,"已扣积分，等待家长确认。");
      return;
    }
    if(b.dataset.cancelReward || b.dataset.askCancel){
      const ask=!!b.dataset.askCancel, order=data.redemptions.find(r=>r.id===Number(b.dataset.cancelReward||b.dataset.askCancel));
      if(order&&confirm(ask?"向家长申请取消这笔待兑现订单？":"取消这次兑换并按原币种退回？"))
        mutate({action:ask?"requestCancellation":"cancelReward",redemption:order.id,version:order.version},b,ask?"取消请求已送达。":"已取消申请，原支付金额已退回。");
      return;
    }
    const row=b.closest("[data-task]"); if(!row)return;
    const t=data.tasks.find(t=>t.id===Number(row.dataset.task)&&t.day===row.dataset.day);
    if(!t)return;
    const check={action:"checkin",task:t.id,day:t.day,version:t.version};
    if(action==="checkin")checkinForm(t,check);
    if(action==="undo"&&confirm("撤销后会清除本次文字和附件，并扣回已发放的奖励。确定撤销吗？"))mutate({...check,action:"undo"},b,"已撤销这次打卡。");
  }
  function profile() {
    if (lan && studentProfile.editing && $("profile-card")) return;
    const s=stats();
    main.innerHTML=head("我的档案",(lan ? "" : esc($("account-name").textContent||"本机学习空间")+" · ")+cn[grade]+"年级")+
      (lan ? '<section class="atlas-panel profile-card" id="profile-card" aria-label="个人名片"></section>' : "") +
      `<section class="atlas-panel">${sectionHead("学习足迹")}<div class="atlas-info"><b>${activeTitle(s)}</b><span>${s.days} 天学习记录</span></div>${week()}
      ${routeRow("award","成长奖励",`累计 ${s.points} 积分 · 可用 ${s.available} 分`,"rewards","amber")}${routeRow("chart","学习报告","查看学科分布、正确率与投入时间","report","sky")}
      </section>
      <section class="atlas-panel"><h2>显示偏好</h2><div class="atlas-line"><label for="atlas-theme">网站外观</label><select id="atlas-theme"><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></div>
      <div class="atlas-line"><label for="atlas-motion">界面动画</label><select id="atlas-motion"><option value="system">跟随系统</option><option value="reduce">减少动态效果</option></select></div></section>`;
    if (lan) studentProfile.mount();
    for(const k of ["theme","motion"]){const el=$("atlas-"+k);el.value=atlasPreferences.get(k,"system");el.onchange=()=>atlasPreferences.set(k,el.value);}
  }
  async function refreshVisible() {
    const active=page;
    if(!lan || !owner || document.hidden || refreshing || !(active==="tasks" || $("family-reward-section")) || $("dialog").open || main.querySelector("select:focus,textarea:focus")) return;
    refreshing=true;
    try {
      const fresh=await getData(active==="tasks"?period:"today",active==="rewards" && rewardView.section==="奖励商店"?ledgerPage:1);
      if(active===page && !document.hidden && !$("dialog").open && visibleData!==JSON.stringify(fresh)) familyPage();
    } catch { /* Keep the last successful view. The next visible-page refresh retries. */ }
    finally {refreshing=false;}
  }
  document.addEventListener("visibilitychange",refreshVisible);
  window.addEventListener("online",refreshVisible);
  window.setInterval(refreshVisible,30000);
  return {home, mobileNav, familyPage, profile, clearCache:()=>cache.clear()};
})();
