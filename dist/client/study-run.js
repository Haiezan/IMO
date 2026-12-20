"use strict";
globalThis.StudyRun = (() => {
  const planner=StudyPlanner, esc=value=>escapeHtml(String(value));
  function duration(seconds) {
    const m=Math.floor(seconds/60), s=Math.ceil(seconds%60);
    if(s===60)return (m+1)+" 分钟";
    return (m?m+" 分":"")+(s||!m?s+" 秒":"钟");
  }
  const cost=groups=>groups.reduce((n,g)=>n+g.seconds*Math.max(0,g.count-(g.done||0)),0);
  const action=(key,text,style="outline")=>`<button type="button" class="${style}" data-run="${key}">${esc(text)}</button>`;
  const details=g=>g.kind==="task"?"家庭打卡":g.count+(g.kind==="english"?" 项":" 题");
  const scope=()=>[cacheKey,"study-run",grade,dayKey()].join(":");
  let run, storage, active, clock, panel, choices=[], minutes=10, entering=false, memoryOnly=false;
  let automatic=false, advanceTimer, refreshTimer;
  function save() {
    if(storage!==scope()) return;
    try {
      if(run) localStorage.setItem(storage,JSON.stringify(run));
      else localStorage.removeItem(storage);
      memoryOnly=false;
    } catch { memoryOnly=true; }
  }
  function load() {
    if(storage===scope()) return;
    storage=scope(); active=null; clock=null; run=null; minutes=10;
    try {
      for(const k of Object.keys(localStorage)) if(k.startsWith(cacheKey+":study-run:") && k!==storage) localStorage.removeItem(k);
      const saved=JSON.parse(localStorage.getItem(storage));
      if(saved?.v===1 && planner.caps[saved.minutes] && Array.isArray(saved.queue) && Array.isArray(saved.history)
          && [...saved.queue,...saved.history].every(g=>g?.count>=0 && g.seconds>0 && typeof g.key==="string")) {
        run=saved; minutes=run.minutes; automatic=run.automatic;
      }
    } catch { memoryOnly=true; }
  }
  function tick() {
    if(!active || storage!==scope()) return;
    const now=performance.now();
    if(clock!=null) {
      const elapsed=Math.max(0,(now-clock)/1000);
      run.used+=elapsed;
      run.remaining=Math.max(0,run.remaining-elapsed);
    }
    clock=document.hidden||active.finished?null:now;
    save();
  }
  function leave() {
    if(entering) return;
    if(active)sessionStorage.removeItem(cacheKey+":run-page");
    clearTimeout(advanceTimer);
    clearInterval(refreshTimer);
    tick();
    active=null; clock=null;
    document.getElementById("run-strip")?.remove();
  }
  function clear() { leave(); run=null; save(); }
  window.addEventListener("pagehide",()=>{tick();clock=null;});
  document.addEventListener("visibilitychange",()=>{
    tick();
    if(document.hidden && active?.finished)bar("已暂停自动衔接，请手动继续。");
  });
  function route(...args) {
    entering=true;
    sessionStorage.setItem(cacheKey+":run-page",args[0]);
    try { go(...args); } finally { entering=false; }
  }
  function home() { go("overview"); }
  function finish(g,status) {
    if(run.queue[0]!==g) return;
    tick();
    g.finished=true;
    clearInterval(refreshTimer);
    clock=null;
    run.queue.shift();
    run.history.push({...g,status});
    if(!run.queue.length) run.ended=true;
    save();
  }
  function summary(g) {
    const n=g.done||0;
    return g.status || (g.pending?"待审核":g.skips?"作答 "+(n-g.skips)+" 项，跳过 "+g.skips+" 项":
      g.kind==="task"?"已完成":(n===g.count?"已练完":"已练 "+n+" / "+g.count)+(g.miss?" · "+g.miss+" 题需巩固":""));
  }
  function rows(groups,past=false) {
    return groups.map((g,i)=>`<div class="run-row">
      <span class="run-num">${past?icon("book"):i+1}</span>
      <div><strong>${esc(g.title)}</strong> · ${details(g)}
      <small>${esc(g.why)}</small></div>
      <b>${past?esc(summary(g)):((g.done||0)?"已做 "+g.done+" · ":"")+"约 "+duration(cost([g]))}</b>
      </div>`).join("");
  }
  function begin() {
    run={v:1,minutes,automatic,queue:planner.fit(choices,planner.available(minutes),planner.caps[minutes]),
      history:[],remaining:minutes*60,used:0};
    save();
  }
  function replan(m) {
    minutes=m;
    if(!run) return;
    const pinned=run.queue[0]?.started?run.queue.slice(0,1):[];
    const current=pinned[0];
    if(current&&!current.whole) {
      // Shorten the local stopping point only. Never resize the actual daily sheet.
      current.originalCount??=current.count;
      const cap=Math.max(1,Math.floor(planner.available(m)/current.seconds));
      current.count=Math.min(current.originalCount,(current.done||0)+cap);
      if(current.ids) {
        current.originalIds??=current.ids;
        current.ids=current.originalIds.slice(0,current.count);
        if(current.reviewIds)current.why=planner.dailyReason(current);
      }
    }
    const seen=new Set([...run.history,...pinned].map(g=>g.key));
    const covered=new Set([...run.history,...pinned].flatMap(g=>g.ids||[]));
    const candidates=choices.filter(g=>!seen.has(g.key)&&!g.ids?.some(id=>covered.has(id)));
    run.minutes=m; run.remaining=m*60;
    run.queue=pinned.concat(planner.fit(candidates,planner.available(m)-cost(pinned),planner.caps[m]-pinned.length));
    run.adjusted=true;
    save();
  }
  function end() {
    const g=run.queue[0];
    if(g?.started) finish(g,g.done?undefined:"已暂停");
    run.ended=true;run.queue=[];save();home();
  }
  function postpone() {
    const g=run.queue[0];
    finish(g,g.done?"已练 "+g.done+" / "+g.count+"，稍后继续":"稍后继续");
    home();
  }
  function draw(note="") {
    if(!panel?.isConnected || storage!==scope()) return;
    const hero=main.querySelector(".atlas-hero");
    if(!hero) return;
    const queue=run?run.queue:planner.fit(choices,planner.available(minutes),planner.caps[minutes]);
    const first=queue[0], history=run?.history||[], ended=run?.ended;
    const rest=choices.filter(c=>!queue.some(g=>g.key===c.key));
    const done=history.filter(g=>!g.status&&!g.pending&&!g.skips&&g.done>=g.count).length;
    const pending=history.filter(g=>g.pending).length;
    const incomplete=history.length-done-pending;
    const headline=ended?"这次学习结束啦":first?(first.started?"接着练":"先练")+" · "+first.title:"暂时没有合适的练习";
    const subtitle=ended?`练完 ${done} 组 ${incomplete?"· "+incomplete+" 组未做完 ":""}· 活动用时 ${duration(run.used)}${pending?" · "+pending+" 项待审核":""}`:
      first?`${details(first)}起步 · 本次${run?"剩余":"共"} ${queue.length} 组 · 预计 ${duration(cost(queue))}`:
      choices.length?"可以多留一点时间，或直接进入学科。":"可以看看今天的全部安排。";
    hero.innerHTML=`<div><p>${icon("compass")} AI 私人学习管家</p><h2>${esc(headline)}</h2>
      <p>${esc(subtitle)}</p>${ended?action("new","再安排一次 →","atlas-start"):first?
        action("go",first.started?"继续这一组 →":"开始学习 →","atlas-start"):
        action("all","查看今日安排 →","atlas-start")}</div>`;
    panel.innerHTML=`${ended?"":`<div class="atlas-section"><h2>${run?"还剩多长时间？":"这次有多长时间？"}</h2>
      <div class="run-times">${Object.keys(planner.caps).map(m=>`<button type="button" data-minutes="${m}" aria-pressed="${+m===minutes}">${m} 分钟</button>`).join("")}</div></div>`}
      ${!ended&&first?.started&&cost([first])>planner.available(minutes)?'<p class="meta">这一组需要更多时间，可以先放下，稍后继续。</p>':""}
      <div role="status" class="run-note">${esc(note||panel.dataset.notice||"")}</div>
      ${memoryOnly?'<p role="alert">浏览器空间不足，本次安排只能在当前页面保留。</p>':""}
      ${history.length?`<h3>本次记录</h3>${rows(history,true)}`:""}
      ${!ended&&queue.length?`<div class="run-list">${rows(queue)}</div>
      <div class="run-actions"><label><input type="checkbox" data-run-auto ${automatic?"checked":""}> 完成后自动衔接</label>
      ${action("coach","学习教练建议","textbtn")}
      ${queue.length>1&&!first.started?action("rotate","换个顺序","textbtn"):""}
      ${run?action("later","稍后再练这组","textbtn"):""}</div>`:""}
      ${run&&!ended?`<div class="run-actions"><small>本机续练 · 已用 ${duration(run.used)}</small>${action("end","结束本次")}</div>`:""}
      ${rest.length?`<p class="meta">今天还可以做 · ${rest.slice(0,4).map(g=>esc(g.title)).join("、")}</p>`:""}
      ${ended?'<p class="meta">今日目标以各科记录为准，待审核任务请等家长查看。</p>':""}`;
    const handler=e=>{
      const b=e.target.closest("button");
      if(!b || !panel.isConnected || storage!==scope()) return;
      if(b.dataset.minutes) {
        replan(+b.dataset.minutes);
        draw(run?"已保留本次记录，重新安排剩余时间。":"");
        panel.querySelector('[data-minutes="'+minutes+'"]').focus({preventScroll:true});
        return;
      }
      switch(b.dataset.run) {
        case "go": if(!run)begin(); launch();break;
        case "all": main.querySelector("[data-study-plan] details").open=true;main.querySelector("[data-study-plan]").scrollIntoView();break;
        case "coach": {
          const coach=main.querySelector("[data-daily-coach] details");
          if(coach){coach.open=true;coach.scrollIntoView({block:"center"});coach.querySelector("button")?.focus({preventScroll:true});}
          break;
        }
        case "new": clear();draw();break;
        case "end": end();break;
        case "later": postpone();break;
        case "rotate":
          if(!run)begin();
          run.queue.push(run.queue.shift());save();draw();break;
      }
    };
    hero.onclick=panel.onclick=handler;
    panel.onchange=e=>{
      if(!e.target.matches("[data-run-auto]"))return;
      automatic=e.target.checked;
      if(run){run.automatic=automatic;save();}
    };
  }
  async function reservations() {
    const res=await fetch("/api/growth/learning?"+new URLSearchParams({owner}),{cache:"no-store"});
    if(!res.ok) throw Error();
    const data=await res.json();
    if(data.grade!==grade||data.day!==dayKey())throw Error();
    return data.goals;
  }
  async function mount(host,context) {
    if(!host) return;
    load();
    const key=storage;
    let goals=[],note="";
    if(document.documentElement.dataset.familyGrowth==="1") {
      try {
        goals=await reservations();
      } catch { note="预约目标暂未读取，请在成长目标中核对。"; }
    }
    if(!host.isConnected||key!==scope())return;
    panel=host;
    const {tasks,data}=context;
    if((data&&data.day!==dayKey())||(tasks&&tasks.today!==dayKey())) {
      main.querySelector("[data-run-hero]").hidden=true;
      panel.textContent="设备日期与家庭日期不同，请核对时间后刷新。";
      return;
    }
    main.querySelector("[data-run-hero]").hidden=false;
    if(!tasks||!data)note="部分进度暂未读取，仅展示可用练习。";
    panel.dataset.notice=note;
    choices=planner.collect({...context,goals,speed:planner.pace(logs())});
    if(run) {
      for(const g of run.history.filter(g=>g.task)) {
        const t=tasks?.tasks.find(t=>t.day===tasks.today&&t.id===g.task);
        if(t&&g.pending&&t.status!=="pending") {
          g.pending=false;
          if(t.status!=="approved")g.status="请重新打卡";
        }
      }
      save();
    }
    draw();
  }
  function bar(message="") {
    const g=active;
    if(!g || storage!==scope()) return;
    let el=document.getElementById("run-strip");
    if(!el) {
      el=document.createElement("aside");el.id="run-strip";el.setAttribute("aria-label","学习管家");main.before(el);
    }
    const next=run.queue[0], done=g.finished;
    const left=Math.max(0,run.remaining-Math.ceil(run.minutes/10)*60);
    const shorter=done&&next&&cost(run.queue)>left;
    const suggestion=shorter?planner.fit(run.queue,left,run.queue.length):[];
    const label=done?summary(g):"第 "+(run.history.length+1)+" / "+(run.history.length+run.queue.length)+" 组";
    const text=done?(next?(shorter?"时间不多了，可缩短后续练习":"下一组 · "+next.title):"本次安排已结束"):
      (g.kind==="task"?"按原要求提交打卡":run.remaining>0?"还剩约 "+duration(run.remaining):"时间到了，可以先休息");
    el.innerHTML=`<div><strong>${esc(g.title)} · ${esc(label)}</strong><small role="status">${esc(message||text)}</small></div>
      <div class="run-actions">${done?
        (next?`${suggestion.length?action("short","缩至 "+duration(cost(suggestion)),"primary"):""}
          ${action("next",(shorter?"仍然继续":"继续")+" · "+next.title,shorter?"outline":"primary")}`:action("report","查看本次总结","primary")):
        action("pause","暂停")}
        ${next?action("adjust","调整时间","outline")+action("end","结束本次","textbtn"):""}
      </div>`;
    if(!done&&!message&&g.kind!=="task"){
      const hint=el.querySelector("small");
      hint.setAttribute("data-time","");
      if(g.miss>=2) {
        hint.removeAttribute("data-time");
        hint.textContent="有几题需要巩固，可以先看讲解或暂停一下。";
      }
      el.querySelector("strong").append(" · "+(g.done||0)+" / "+g.count);
    }
    el.onclick=e=>{
      const key=e.target.closest("button")?.dataset.run;
      if(!key || active!==g)return;
      clearTimeout(advanceTimer);
      if(key==="end")return end();
      if(key==="short"){run.queue=suggestion;run.adjusted=true;save();}
      if(key==="next"||key==="short") {leave();launch();return;}
      home();
    };
    clearTimeout(advanceTimer);
    if(done&&next&&!shorter&&run.automatic&&!message&&!document.hidden&&
      g.kind!=="task"&&next.kind!=="task"&&!g.skips&&!g.miss&&!g.pending) {
      el.querySelector("small").textContent+=" · 5 秒后继续";
      el.querySelector(".run-actions").insertAdjacentHTML("beforeend",action("cancel","取消自动继续","textbtn"));
      const cancel=()=>{clearTimeout(advanceTimer);bar("已停止自动衔接，请手动继续。");};
      el.querySelector('[data-run="cancel"]').onclick=e=>{e.stopPropagation();cancel();};
      advanceTimer=setTimeout(()=>{
        if(active===g&&!document.hidden&&!$("dialog").open&&![...document.querySelectorAll("audio,video")].some(a=>!a.paused)&&
          !main.querySelector("textarea:focus,input:focus,details[open]")){leave();launch();}
        else if(active===g)cancel();
      },5000);
    }
  }
  function unavailable(msg) {
    if(!active)return;
    bar(msg+" · 可暂停后换一组");
  }
  async function launch() {
    const g=run?.queue[0];
    if(!g||active||storage!==scope())return;
    active=g;
    if(g.goal){
      try {
        const current=(await reservations()).find(item=>item.id===g.goal && item.session===g.sid);
        if(active!==g||storage!==scope())return;
        if(!current||current.state==="earned")return invalid();
      } catch {
        if(active===g){leave();home();}
        return;
      }
    }
    clock=performance.now();
    refreshTimer=setInterval(()=>{
      if(!active||active.finished||document.hidden)return;
      if(storage!==scope()){leave();home();return;}
      tick();
      const small=document.querySelector("#run-strip small[data-time]");
      if(small)small.textContent=run.remaining>0?"还剩约 "+duration(run.remaining):"时间到了，可以先休息";
    },10000);
    g.started=true;g.request??=uniqueId();save();
    const entry={run:g.request,book:g.book,sid:g.sid,count:g.count,mode:g.mode};
    if(g.kind==="english"||g.kind==="chinese") {
      if(page==="english" && g.kind==="english")englishPractice.leave();
      route(g.kind,false,null,entry);
    } else if(g.kind==="task") {
      AtlasCenter.clearCache();
      route("tasks",false,null,entry);
    } else {
      let target,where;
      if(g.goal) {
        if(!g.ids.every(id=>questionById(id)?.grade===grade))return invalid();
        if(g.kind==="basic")basicSubject=subjectOf(questionById(g.ids[0]));
        g.baseline??=g.ids.length-g.count;
        where=g.kind==="basic"?"basic":"library";
        target={key:g.sid,ids:g.ids,title:g.title};
      } else if(g.key==="daily") {
        where="daily";target=mathDailySession(daily());
        g.ids=g.ids.filter(id=>target.ids.includes(id));
      } else {
        const current=reviewPlan(), allowed=new Set(current.ids);
        g.ids=g.ids.filter(id=>allowed.has(id)||answered(current,id));
        where="all-mistakes";
        target={key:current.key,ids:g.ids,title:g.title};
      }
      const todo=g.ids.find(id=>!answered(target,id));
      if(!todo)return invalid();
      target.index=target.ids.indexOf(todo);
      g.sid=target.key;
      if(!g.goal)g.count=g.ids.length;
      route(where,false,target);
    }
    bar();
    function invalid() {
      finish(g,"进度已变化");home();
    }
  }
  function math(s) {
    const g=active;
    if(!g||g.sid!==s.key||!g.ids||g.finished)return;
    const results=g.ids.map(id=>answered(s,id)).filter(Boolean);
    g.done=Math.min(g.count,Math.max(0,results.length-(g.baseline||0)));
    g.miss=g.ids.filter(id=>attemptsFor(s,id).some(a=>!a.ok&&!a.inkPending)).length;
    g.pending=results.some(a=>a.inkPending);
    if(results.length===g.ids.length)finish(g);
    tick();bar();
  }
  function stopAt(s) {
    const g=active;
    if(!g||s.key!==g.sid||!g.ids)return false;
    if(g.finished){if(run.queue.length){leave();launch();}else home();return true;}
    const next=g.ids.find(id=>!answered(s,id));
    if(!next)return false;
    s.index=s.ids.indexOf(next);practice();return true;
  }
  function matches(entry) { return Boolean(entry?.run&&active&&entry.run===active.request&&storage===scope()); }
  function subject(entry,s,feedback) {
    if(!matches(entry))return false;
    const g=active;
    if(g.sid&&s.id!==g.sid)return false;
    if(g.finished)return true;
    g.sid=s.id;
    const pos=s.cursor??s.index;
    g.start??=pos;
    g.count=Math.min(g.count,s.total-g.start);
    g.done=Math.max(0,pos-g.start);
    if(s.summary) {
      g.initialDone??=s.summary.done;
      g.initialMiss??=s.summary.graded-s.summary.correct;
      g.skips=Math.max(0,g.done-(s.summary.done-g.initialDone));
      g.miss=Math.max(0,s.summary.graded-s.summary.correct-g.initialMiss);
    }
    if(feedback && feedback.correct===false && g.lastMiss!==pos) {
      g.lastMiss=pos;
      g.miss=(g.miss||0)+1;
    }
    if(g.done>=g.count)finish(g,g.count?undefined:"进度已变化");
    tick();bar();
    return Boolean(g.finished);
  }
  function family(data,host) {
    const g=active;
    if(!g?.task||g.finished)return;
    const t=data.tasks.find(t=>t.day===data.today&&t.id===g.task);
    if(!t)return unavailable("任务已变化");
    if(["pending","approved"].includes(t.status)) {
      g.done=1;g.pending=t.status==="pending";finish(g);bar();return;
    }
    const row=host.querySelector('[data-task="'+g.task+'"]');
    if(row)row.classList.add("run-task");
  }
  return {mount,leave,clear,math,stopAt,subject,matches,unavailable,family,
    task:()=>active?.task, resume:()=>{load();return !!run;}};
})();
