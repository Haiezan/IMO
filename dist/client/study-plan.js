"use strict";
globalThis.StudyPlan = (() => {
  const titles={daily:"每日奥数",english:"教材英语",chinese:"教材语文",tasks:"家庭任务"};
  let reserved, refreshTimer, minutes=10;

  // The subject modules can load asynchronously. Only the intended entry can
  // consume its one-shot count; never reuse a stale plan in another account.
  function takeCount(subject) {
    const value=reserved;
    reserved=null;
    if(value?.subject===subject && value.owner===owner && value.day===dayKey()) return value.count;
  }

  function localGroups(plan, mistakes) {
    if(!plan.ids.length) return [];
    const entries=new Map(mistakes.map(e=>[e.id,e]));
    const byId=new Map(plan.ids.map(id=>[id,{errors:0,ms:0,n:0}])), groups=[];
    for(const a of logs()) {
      const facts=byId.get(a.id);
      if(!facts || a.inkPending) continue;
      if(!a.ok) facts.errors++;
      if(a.durationMs>0) { facts.n++; facts.ms+=a.durationMs; }
    }
    const today=Date.parse(dayKey());
    for(const basic of [false,true]) {
      const items=[];
      for(const id of plan.ids) {
        if(!!questionById(id).basic!==basic) continue;
        const entry=entries.get(id), facts=byId.get(id);
        const overdue=entry ? Math.max(0,(today-Date.parse(entry.due))/86400000) : 0;
        const errors=facts.errors, passed=entry?.passed||0;
        const seconds=facts.n ? Math.ceil(facts.ms/1000/facts.n) : basic?30:90;
        items.push({id,overdue,errors,seconds:Math.min(180,Math.max(15,seconds)),
          priority:Math.min(14,overdue)+Math.min(5,errors)+2*(2-passed)});
      }
      if(!items.length) continue;
      items.sort((a,b)=>b.priority-a.priority);
      const first=items[0];
      groups.push({subject:basic?"basic":"math",title:basic?"基础错题":"奥数错题",items,
        due:items.length,limit:items.length,priority:first.priority,
        why:first.overdue?"首题已到期 "+first.overdue+" 天":"首题曾答错 "+first.errors+" 次"});
    }
    return groups;
  }

  function batches(local, data, budget) {
    const groups=local.map(g=>({...g}));
    for(const subject of ["chinese","english"]) {
      const item=data?.[subject];
      if(!item?.due || !item.limit) continue;
      const overdue=item.overdue||0, weak=item.weak||0;
      groups.push({...item,subject,title:titles[subject],priority:4+Math.min(14,overdue)+Math.min(5,weak),
        why:weak?weak+" 项需要加强":overdue?"最早到期于 "+overdue+" 天前":subject==="chinese"?"课内知识点与听写词":"当前教材范围"});
    }
    groups.sort((a,b)=>b.priority-a.priority);
    for(const g of groups) { g.count=0; g.cost=0; }
    // Reserve one item per subject before extending the higher-risk batches.
    let left=budget*60;
    for(let added=true; added;) {
      added=false;
      for(const g of groups) {
        if(g.count>=Math.min(g.limit,g.due)) continue;
        const seconds=g.items?.[g.count]?.seconds||g.seconds;
        if(seconds>left) continue;
        left-=seconds; g.cost+=seconds; g.count++; added=true;
      }
    }
    return groups.filter(g=>g.count);
  }

  function start(g) {
    if(!g.items) {
      reserved={subject:g.subject,count:g.count,owner,day:dayKey()};
      return go(g.subject+"-review");
    }
    const current=reviewPlan(), allowed=new Set(current.ids);
    const ids=g.items.slice(0,g.count).map(i=>i.id).filter(id=>allowed.has(id));
    if(!ids.length) return go("overview");
    go("all-mistakes",false,{...current,ids,title:g.title+"复习"});
  }

  function duration(seconds) {
    return seconds<60?seconds+" 秒":seconds%60?Math.floor(seconds/60)+" 分 "+(seconds%60)+" 秒":seconds/60+" 分钟";
  }

  async function mount(host,math,family,plan,entries) {
    const account=owner;
    clearTimeout(refreshTimer);
    reserved=null;
    const [data,tasks]=await Promise.all([
      fetch("/api/study-plan",{cache:"no-store"}).then(r=>r.ok?r.json():null).catch(()=>null),
      family.catch(()=>null)
    ]);
    if(!host.isConnected || account!==owner || (data && data.owner!==owner)) return;
    const goals=[{...math,route:"daily"}];
    for(const route of ["chinese","english"]) if(data?.[route]?.goal) goals.push({...data[route],route});
    if(tasks) {
      const today=tasks.tasks.filter(t=>t.day===tasks.today);
      if(today.length) goals.push({route:"tasks",done:today.filter(t=>t.status==="approved").length,
        pending:today.filter(t=>t.status==="pending").length,goal:today.length});
    }
    const local=localGroups(plan,entries), first=math.preferred==="math"?"daily":math.preferred;
    globalThis.StudyRun?.mount(main.querySelector("[data-run-panel]"),{
      daily:math.daily, preferred:math.preferred, reviews:local, data, tasks
    });
    const unfinished=goals.filter(g=>g.done<g.goal);
    const next=unfinished.find(g=>g.route===first)||unfinished.find(g=>g.done+(g.pending||0)<g.goal);
    const todayNotes=[data?.chinese?.todayWords?"语文已练 "+data.chinese.todayWords+" 个字词":"",
      data?.english?.reviewed?"英语已复习 "+data.english.reviewed+" 项":""].filter(Boolean);
    const expanded=host.querySelector("details")?.open ?? host.dataset.expanded==="1";
    host.innerHTML=`<details ${expanded?"open":""}><summary>今日学习计划 · 各科进度与智能复习</summary><div class="atlas-section"><h2>今日学习计划</h2>
      <small>已完成 ${goals.length-unfinished.length} / ${goals.length} 项</small></div>
      <div class="study-goals">${goals.map(g=>`<button type="button" data-study-go="${g.route}">
        <span>${titles[g.route]}</span><b>${g.done} / ${g.goal} ${g.route==="tasks"?"项":"题"}</b>
        <progress aria-label="${titles[g.route]}" max="${g.goal}" value="${Math.min(g.goal,g.done)}"></progress></button>`).join("")}</div>
      ${todayNotes.length?`<small>${todayNotes.join(" · ")}</small>`:""}
      ${!data?'<p class="meta">教材计划暂时无法读取。<button type="button" class="textbtn" data-study-retry>重新读取</button></p>':""}
      <div class="study-review"><div class="atlas-section"><h3>智能复习</h3>
        <label>可用时间 <select data-study-time>${[5,10,20].map(m=>`<option value="${m}" ${minutes===m?"selected":""}>${m} 分钟</option>`).join("")}</select></label></div>
        <div data-study-list aria-live="polite"></div></div></details>`;
    const list=host.querySelector("[data-study-list]"), select=host.querySelector("[data-study-time]");
    function draw() {
      const rows=batches(local,data,minutes);
      select.parentElement.hidden=!rows.length;
      if(!rows.length) {
        const status=next || !data || !tasks?"":unfinished.length?"家庭打卡等待家长审核。":"今天的计划已完成。";
        list.innerHTML=`<p class="meta">${data?"暂无到期内容。":"本年级的奥数和基础题暂无到期内容。"}${status}</p>
          <button type="button" class="outline" data-study-go="${next?.route||"report"}">${next?"接着做"+titles[next.route]:"查看学习报告"} →</button>`;
        return;
      }
      list.innerHTML=rows.map((g,i)=>`<div class="study-row">
        <div><strong>${g.title} · ${g.count} 项</strong><small>共 ${g.due} 项待练 · ${g.why}</small></div>
        <button type="button" class="${i?"outline":"primary"}" data-study-batch="${g.subject}" aria-label="复习${g.title} ${g.count} 项，约 ${duration(g.cost)}">${i?"复习":"先练"} · 约 ${duration(g.cost)}</button></div>`).join("");
      list.querySelectorAll("[data-study-batch]").forEach((b,i)=>{ b.onclick=()=>start(rows[i]); });
    }
    select.onchange=()=>{ minutes=Number(select.value); draw(); };
    host.onclick=e=>{
      const b=e.target.closest("button");
      if(b?.dataset.studyGo) go(b.dataset.studyGo);
      if(b?.hasAttribute("data-study-retry")) { b.disabled=true; mount(host,math,family,plan,entries); }
    };
    draw();
    host.removeAttribute("aria-busy");
    // A word may come due without any other device writing to the account.
    // Update this panel in place so a coach's expanded answer is preserved.
    if(data?.english?.nextIn>0) {
      refreshTimer=setTimeout(()=>{
        if(host.isConnected && account===owner) mount(host,math,family,plan,entries);
      },data.english.nextIn*1000+500);
    }
  }
  return {mount,takeCount,batches};
})();
