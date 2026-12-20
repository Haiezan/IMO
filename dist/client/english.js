"use strict";
const englishPractice = (() => {
  const kinds = {word:"单词",phrase:"短语",sentence:"句式",text:"课文"};
  const titles = {word:"单词乐园",phrase:"短语练习",sentence:"句式练习",text:"课文听读"};
  const modes = {
    mixed:"混合题型",card:"记忆卡片",en_zh:"选中文",zh_en:"选英文",listen:"听音选择",picture:"看图选择",
    sort:"拼图排序",spell:"中译英",dictation:"听写",pair:"中英配对",cloze:"填空",
    shadow:"跟读",reader:"听读与背诵",quiz:"理解问答",substitute:"句型替换",dialog:"情景对话"
  };
  const games = {
    pair:["单词消消乐","pair","word","grid"],link:["看图连连看","picture","word","shape"],
    puzzle:["字母拼图","sort","word","pen"],listen:["听力小侦探","listen","","target"],
    balloon:["单词气球","zh_en","word","star"],train:["句子小火车","sort","sentence","book"],
    treasure:["英语寻宝","mixed","","compass"],guard:["单词守卫战","mixed","word","fire"],
    challenge:["单元闯关","mixed","","award"]
  };
  const self = {good:"记住了", hard:"再练练", again:"需要帮助"};
  const esc = value => escapeHtml(value);
  const btn = (action,label,value="",style="outline",attrs="") =>
    `<button type="button" class="${style}" data-en="${action}" data-val="${esc(value)}" ${attrs}>${label}</button>`;
  const track = (label,n,m) => `<progress class="atlas-track" aria-label="${esc(label)}" value="${n}" max="${Math.max(1,m)}"></progress>`;
  const options = (names,selected) => Object.entries(names).map(([k,v]) =>
    `<option value="${esc(k)}" ${k===selected?"selected":""}>${esc(v)}</option>`).join("");
  const count = unit => Object.values(unit.counts).reduce((a,b)=>a+b,0);
  const date = t => t ? new Date(t*1000).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"}) : "暂无";
  const duration = ms => `${Math.floor(ms/60000)}分${Math.floor(ms/1000)%60}秒`;
  const accuracy = s => s.graded ? Math.round(100*s.correct/s.graded)+"%" : "—";
  const badges = list => list.map(a=>`<span class="eng-badge">${icon("award")}${esc(a.title)}</span>`).join("");
  let active, goalSession;

  function leave() {
    if(!active) return;
    active.close();
    active = null;
    synchronize();
  }

  function open(entry) {
    if(active?.live()) return;
    leave();
    main.innerHTML = '<div class="eng"></div>';
    const root = main.firstChild, account = owner, currentGrade = grade;
    const controller = new AbortController(), on = {}, media = englishMedia.create(account);
    const $ = s => root.querySelector(s);
    let home, dueTimer, busy = false;
    const live = () => page==="english" && account===owner && currentGrade===grade && root.isConnected && !controller.signal.aborted;
    const status = msg => { if(live()) $(".eng-note").textContent = msg; };
    active = {live, close() { clearTimeout(dueTimer); controller.abort(); media.close(); attemptClock.leave(); }};
    function screen(body) {
      on.stopPaper?.();
      media.reset();
      clearTimeout(dueTimer);
      attemptClock.leave();
      root.onkeydown = null;
      root.innerHTML = `<div class="eng-note" role="status" aria-live="polite"></div>${body}`;
      root.tabIndex = -1;
      root.focus({preventScroll:true});
      window.scrollTo(0,0);
    }
    async function task(fn) {
      if(busy || !live()) return;
      busy = true;
      root.setAttribute("aria-busy","true");
      status("");
      try { await fn(); }
      catch(e) { status(e.message || "请检查网络后再试一次。"); }
      finally { busy=false; root.removeAttribute("aria-busy"); }
    }
    root.onclick = event => {
      const b = event.target.closest("[data-en]");
      if(b && !b.disabled) task(()=>on[b.dataset.en](b.dataset.val,b));
    };
    async function api(action,data={}) {
      const request = new AbortController(), stop = () => request.abort();
      controller.signal.addEventListener("abort",stop);
      const background=action==="paperAI"||action==="paperAIStatus";
      const timer=setTimeout(stop,action==="paperSubmit"?120000:18000);
      const loading=background?null:setTimeout(()=>status(action==="paperSubmit"?"正在上传照片…":"正在连接学习空间…"),500);
      try {
        const r = await fetch("/api/english",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({owner:account,action,book:home?.book?.id,...data}),signal:request.signal});
        if(!live()) throw Error();
        const result = await r.json();
        if(!live()) throw Error();
        if(!r.ok) throw Error(result.error||"请刷新页面后再试。");
        if(!background) status("");
        return result;
      } catch(e) {
        if(e.name==="AbortError" || e instanceof TypeError || e instanceof SyntaxError)
          throw Error("连接中断了，请检查网络后再点一次。已提交的题目不会重复计分。");
        throw e;
      } finally {
        clearTimeout(timer);
        clearTimeout(loading);
        controller.signal.removeEventListener("abort",stop);
      }
    }
    const selected = () => home.book.units.filter(u=>!home.units.length || home.units.includes(u.id));
    const enabled = id => !home.settings.disabled.includes(id);
    const available = (mode,kind="") => enabled(mode) && selected().some(u =>
      (kind?[kind]:Object.keys(kinds)).some(k=>u.selectedModes[k].some(m=>enabled(m)&&(mode==="mixed"||mode===m))));
    const gradeName = n => (cn[n]||n)+"年级";
    const name = b => gradeName(b.grade)+b.volume;
    const allUnits = () => home.settings.locked?"全部允许的单元":"整本书";
    const scope = () => {
      const list=selected(), size=list.length;
      const label=home.rangeMode==="all"?`${allUnits()} · ${size} 个单元`:
        size===1?`单元 ${list[0].number} · ${list[0].title}`:
        size<=4?"单元 "+list.map(u=>u.number).join("、"):`已选 ${size} 个单元`;
      return `${name(home.book)} · ${label}${home.lessons.length?" · 已选 "+home.lessons.length+" 个课时":""}`;
    };
    const head = (title,more="",back=true) => `<div class="eng-row eng-top">
      ${back?btn("home","‹ 返回","","textbtn"):""}<h1>${esc(title)}</h1>${more}</div>`;
    const bookButton = () => btn("books",icon("book")+" 我的教材");
    const rangeButton = kind => btn("map",icon("grid")+" 学习范围",kind);
    const timeControl = () => `<label>预计分钟 <input class="eng-min" type="number" min="1" max="60" required value="${home.settings.minutes}"></label>
      ${[3,5,10].map(v=>btn("time",v+"分",v)).join("")}`;
    on.time = v => { $(".eng-min").value = v; };
    const minutes = () => {
      const el = $(".eng-min");
      if(!el) return home.settings.minutes;
      if(!el.reportValidity()) throw Error("选一个学习时长吧。");
      return el.valueAsNumber;
    };
    let retry;
    async function start(config) {
      const data = {book:home.book.id,units:home.rangeMode==="all"?[]:home.units,lessons:home.lessons,minutes:minutes(),...config}, key = JSON.stringify(data);
      if(retry?.key!==key) retry = {key,id:uniqueId()};
      const result = await api("start",{requestId:config.requestId||retry.id,...data});
      retry = null;
      study(result);
      return result.id;
    }
    const ui={root,$,on,entry,api,screen,status,media,task,btn,esc,head,track,date,duration,accuracy,badges,modes,games,enabled,
      kinds,available,selected,scope,rangeButton,start,signal:controller.signal};
    const dictation=englishDictation(ui);
    const study=englishStudy({...ui,dictation});
    on.dictation=async()=>{
      home=await api("home");
      if(!home.book) return drawHome(home);
      return dictation.show(home);
    };
    on.home = async () => {
      if(home && entry?.run && StudyRun.matches(entry)) return go("overview");
      on.stopPaper?.();
      media.stop();
      drawHome(await api("home"));
    };
    on.resume = async id => study(await api("resume",{id}));
    on.daily = () => start({filter:"daily"});
    on.due = () => start({filter:"due"});
    const route = (action,title,detail,sym,color,value="") =>
      btn(action,`${tile(sym,color)}<span><b>${esc(title)}</b><small>${esc(detail)}</small></span><span aria-hidden="true">›</span>`,value,"eng-route");
    const oral = () => `<button class="eng-route" data-go="oral"><span class="tileicon plum">
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5a3 3 0 1 1 6 0v6a3 3 0 0 1-6 0z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v4 M9 22h6"/></svg>
      </span><span><b>英语口语</b><small>和口语老师对话</small></span><span aria-hidden="true">›</span></button>`;
    function remind(today) {
      if(!today.nextDue) return;
      const delay=today.nextDue*1000-Date.now();
      if(delay>86400000||delay < -60000) return;
      dueTimer=setTimeout(()=>{
        if(!busy && live()) $(".eng-note").innerHTML="有内容到复习时间啦　"+btn("review","去复习");
      },Math.max(1500,delay+500));
    }
    function primary(t,style) {
      if(studentProfile.preferences?.review==="due" && t.due && available("mixed"))return btn("due","开始今日复习 →","",style);
      if(t.recommended&&t.done<home.settings.goal) return btn("daily","开始今日学习 →","",style);
      if(t.due&&available("mixed")) return btn("due","开始今日复习 →","",style);
      return available("mixed") ? btn("config","自主练习 →","",style) : btn("books","选其他单元 →","",style);
    }
    function emptyBook() {
      const {match,books}=home;
      const canPick=match.source!=="locked"&&books.length>0;
      const message=match.source==="locked"?"家长指定的学习范围暂时不可用。请家长检查教材和单元。":
        !books.length?"暂时还没有已发布的教材。请家长在管理台审核并发布教材。":
        match.source==="manual"?"之前选的教材暂时不可用。你可以重新选书，学习记录会保留。":
        `${gradeName(home.grade)}教材尚未发布。你可以先练口语，或自己选其他年级的教材。`;
      screen(head("英语练习",btn("report","学习报告 ›","","textbtn"),false)+
        `<section class="eng-hero"><div><h2>准备出发</h2><p>${esc(message)}</p><div class="eng-row">
        ${canPick?btn("books",match.source==="manual"?"重新选书 →":"选其他年级教材 →","","atlas-start"):""}
        <button class="${canPick?"eng-ghost":"atlas-start"}" data-go="oral">先练英语口语 →</button>
        </div></div></section><div class="eng-row">${btn("home","刷新书架")}
        ${match.source==="manual"?btn("auto","恢复自动匹配"):""}</div>`);
    }
    function drawHome(result) {
      home = result;
      const {today:t,active:session,settings:s} = home, a=session?.outside?null:session;
      media.allowOnline?.(s.onlineVoice);
      if(!home.book) { emptyBook(); return; }
      const done=t.done>=s.goal, noTask=!t.recommended&&!t.due;
      const progress=session?.paper?(session.index<session.total?`纸笔听写 · 第 ${session.index+1} / ${session.total} 题`:"纸笔听写 · 待上传照片"):
        session?`已完成 ${session.index} / ${session.total} 题`:"";
      screen(head("英语练习",bookButton(),false)+`<div class="eng-dashboard">
        <section class="eng-hero"><div>
          <p>${icon("compass")} ${esc(scope())}</p>
          <h2>${a?"继续上次练习":done?"今日目标已完成":noTask?"自由探索":"今日学习"}</h2>
          <p>${a?progress:noTask?"这个范围暂无新任务":`可学新词 ${t.new} 个　待复习 ${t.due} 项`}</p>
          <div class="eng-row">${a?btn("resume","继续学习 →",a.id,"atlas-start"):primary(t,"atlas-start")}
            ${a?primary(t,"eng-ghost"):btn("review",done||noTask?"复习安排":"约 "+(t.minutes||s.minutes)+" 分钟 · 调整","","eng-ghost")}</div>
        </div></section>
        <section class="atlas-panel eng-goal"><div class="atlas-section"><h2>今日足迹</h2>${btn("report","学习报告 ›","","textbtn")}</div>
          <p><strong>${t.done}</strong> / ${s.goal} 题</p>${track("今日目标",t.done,s.goal)}
          <p>今日 +${t.points} 练习分${t.goalPoints||t.goalXp?` · 学习目标 +${t.goalPoints} 积分、+${t.goalXp} 经验`:""} · 掌握 ${t.masteredWords} 个单词</p>
          ${home.achievements.length?badges(home.achievements.slice(0,1)):""}</section></div>
        ${session?.outside?`<div class="eng-row">${btn("resume","继续之前范围的练习 ›",session.id,"textbtn")}
          <small>${progress}</small></div>`:""}
        <div class="eng-row"><h2>跟着教材练</h2>
          ${enabled("dictation")||home.papers?.length?btn("dictation",icon("pen")+" 听写"):""}
          ${rangeButton()}</div><div class="eng-routes">
        ${Object.keys(kinds).map((k,i)=>{
          const n=selected().reduce((sum,u)=>sum+u.selectedCounts[k],0);
          return route(n?"config":"find",titles[k],n?`当前范围 · ${n} 项`:"换个范围找找",["grid","pen","chat","book"][i],["mint","amber","plum","sky"][i],k);
        }).join("")}</div>
        <h2>更多练法</h2><div class="eng-routes">
        ${route("review","智能复习",`待复习 ${t.due} 项`,"calendar","mint")}
        ${route("config","综合闯关","组合练习与小游戏","compass","amber")}
        ${route("list","我的错题","专项强化和生词本","target","sky","wrong")}${oral()}</div>`);
      remind(t);
    }

    const cover = b => englishMedia.url(b.cover) ?
      `<img loading="lazy" src="${esc(b.cover)}" alt="">` : `<span class="eng-cover">English<b>${esc(b.grade)}</b></span>`;
    function shelf() {
      const {book,books,match,grade:studentGrade}=home;
      const expected=gradeName(studentGrade)+match.volume;
      const list=rows=>`<div class="eng-shelf">${rows.map(b=>btn("book",
        `${cover(b)}<span><b>${esc(name(b))}</b><small>${esc(b.title)}</small><small>${esc(b.edition)}</small>
          ${b.id===match.defaultBook?"<small>按年级推荐</small>":""}</span>`,b.id,
        "eng-route",`aria-pressed="${book?.id===b.id}"`)).join("")}</div>`;
      if(match.source==="locked") return '<p>家长已指定教材和学习范围。</p>'+list(books);
      const own=books.filter(b=>b.grade===studentGrade), others=books.filter(b=>b.grade!==studentGrade);
      const automatic=match.source==="auto";
      const change=automatic?(book?btn("pin","固定使用这本"):""):btn("auto","恢复自动匹配");
      const recommended=own.find(b=>b.id===match.defaultBook);
      const help=!recommended?`暂时没有${gradeName(studentGrade)}教材。`:
        recommended.volume===match.volume?`本学期推荐${expected}。`:
        `${expected}尚未发布，暂推荐${name(recommended)}。`;
      return `<div class="eng-row"><b>${automatic?"按年级和学期自动匹配":"已手选教材"}</b>${change}</div>
        <p class="meta">${esc(help)}手选后不自动换册，学习记录会保留。</p>
        ${own.length?list(own):""}
        ${others.length?`<details data-other ${!own.length||book&&book.grade!==studentGrade?"open":""}>
          <summary>其他年级 · 自己选书</summary>${list(others)}</details>`:""}`;
    }
    on.auto = async () => {
      home=await api("auto");
      if(home.book) on.books();
      else drawHome(home);
    };
    on.book = async id => {
      if(id===home.book?.id) return;
      home=await api("select",{book:id});
      on.books();
    };
    on.find = k => { on.map(k); status(`当前范围没有${kinds[k]}。试试其他单元或教材。`); };
    on.books = () => unitMap(head("我的教材")+shelf());
    on.map = kind => unitMap(head("学习范围",bookButton()),kind);
    function unitMap(top,kind) {
      const {book} = home;
      if(!book) return screen(top);
      const checks = key => Array.from(root.querySelectorAll(`input[name=${key}]:checked`), el=>el.value);
      const ranges={single:"单个单元",multi:"多个单元",all:allUnits()};
      const forDictation=kind==="dictation";
      let range=home.rangeMode;
      screen(top+`
        <div class="eng-row"><h2>单元地图</h2>
          <small>${esc(book.title)} · ${esc(name(book))} · ${esc(book.publisher)}${home.settings.locked?" · 家长已划定范围":""}</small></div>
        <div class="eng-range" role="group" aria-label="练习范围">
          ${Object.entries(ranges).map(([k,label],i)=>btn("range",icon(["target","grid","book"][i])+label,k)).join("")}
        </div>
        <div class="eng-row"><p class="meta" data-range-help></p>
          ${btn("range","清空选择","none","textbtn")}
          ${home.lastUnits.length?btn("range","最近"+home.lastUnits.length+"个单元","recent","textbtn"):""}
        </div>
        <details class="atlas-panel eng-filter"><summary></summary><div class="eng-row" data-lessons></div>
          ${btn("resetLessons","恢复全部课时")}</details>
        <div class="eng-map">${book.units.map(u=>`<section class="atlas-panel">
          <label><input name="unit" type="checkbox" value="${esc(u.id)}">
          <b>${esc(u.title)}</b><span class="eng-pin" aria-label="单元 ${u.number}">${u.number}</span></label>
          <p class="meta">${Object.entries(kinds).map(([k,v])=>v+" "+u.counts[k]).join(" · ")}</p>
          ${track("已学习",u.learned,count(u))}
          <div class="eng-row"><small>学过 ${u.learned} · 掌握 ${u.mastered}</small>
          <span class="eng-stars" aria-label="${u.stars} 星">${"★".repeat(u.stars)+"☆".repeat(3-u.stars)}</span>
          ${enabled("reader")&&u.counts.text?btn("unitRead","▶ 单元连读",u.id):""}
          ${btn("single","练本单元 ›",u.id,"textbtn")}</div>
        </section>`).join("")}</div>
        <div class="eng-row eng-stick"><b data-units aria-live="polite"></b>
          ${btn("select","保存范围")}${forDictation?btn("configure","设置听写","","primary"):
            btn("configure","选题型")+btn("quick",kind?"练"+kinds[kind]:"开始练习","","primary")}</div>`);
      $('.eng-shelf [aria-pressed=true]')?.scrollIntoView({block:"nearest",inline:"nearest"});
      const inputs=root.querySelectorAll("input[name=unit]"), filter=$(".eng-filter");
      function update(mode,ids,previous=[]) {
        range=mode;
        const whole=mode==="all", single=mode==="single";
        const units=book.units.filter(u=>whole||ids.includes(u.id));
        for(const c of inputs) c.type=single?"radio":"checkbox";
        for(const c of inputs) c.checked=whole||ids.includes(c.value);
        for(const b of $(".eng-range").children)b.setAttribute("aria-pressed",b.dataset.val===mode);
        $("[data-range-help]").textContent=whole?"从全部课时分组出题。取消一个单元即可改成多选。":
          single?"点选要练的单元。":"勾选要一起练的单元。";
        $("[data-en=range][data-val=none]").hidden=mode!=="multi";
        const lessons=[...new Set(units.flatMap(u=>u.lessons))];
        filter.hidden=whole||!lessons.length;
        filter.open=!!previous.length;
        $("[data-lessons]").innerHTML=whole?"":lessons.map(x=>
          `<label><input type="checkbox" name="lesson" value="${esc(x)}" ${previous.includes(x)?"checked":""}>${esc(x)}</label>`).join("");
        function summary(){
          const activeLessons=checks("lesson");
          const total=units.reduce((n,u)=>n+(activeLessons.length?
            u.lessons.reduce((sum,k)=>sum+(activeLessons.includes(k)?u.lessonCounts[k]:0),0):count(u)),0);
          $(".eng-filter summary").textContent="课时筛选 · "+(activeLessons.length?"已选 "+activeLessons.length+" 个":"全部课时");
          $("[data-units]").textContent=units.length?`已选 ${units.length} 个单元 · ${total} 项内容`:"请至少选一个单元";
          for(const b of root.querySelectorAll(".eng-stick button")) b.disabled=!total;
          $("[data-en=resetLessons]").hidden=!activeLessons.length;
        }
        filter.onchange=summary;
        summary();
      }
      update(range,home.units,home.lessons);
      $(".eng-map").onchange=()=>update(range==="all"?"multi":range,checks("unit"));
      on.resetLessons=()=>update(range,checks("unit"));
      on.range = v => {
        if(v===range)return;
        if(v==="recent")return update(home.lastUnits.length>1?"multi":"single",home.lastUnits);
        if(v==="none")return update("multi",[]);
        const checked=checks("unit");
        update(v,v==="single"?[checked[0]||book.units[0].id]:checked);
      };
      async function select(single,pin=false) {
        const rangeMode=single?"single":range;
        const units=single?[single]:rangeMode==="all"?[]:checks("unit");
        if(rangeMode!=="all"&&!units.length) throw Error("请选至少一个单元。");
        home=await api("select",{book:book.id,rangeMode,units,lessons:single?[]:checks("lesson"),
          auto:!pin&&home.match.source==="auto"});
      }
      on.pin = async () => {await select(null,true);on.books();};
      on.select = async () => {await select(); drawHome(home);};
      const configure=()=>forDictation?dictation.show(home):on.config(kind);
      on.configure = async () => {await select(); return configure();};
      on.single = async id => {await select(id); return configure();};
      on.quick = async () => {
        await select();
        if(!available("mixed",kind)) return on.config(kind);
        await start({mode:kind==="text"&&available("reader",kind)?"reader":"mixed",kinds:kind?[kind]:Object.keys(kinds),count:10});
      };
    }

    on.config = kind => {
      if(!available("mixed",kind)){
        screen(head(titles[kind]||"综合闯关")+`<section class="atlas-panel eng-stack">
          <p>这里暂时没有可练的题型。可以换个单元，或请家长检查练习设置。</p>
          <div>${bookButton()}</div></section>`);
        return;
      }
      const buttons = v=>Object.keys(modes).filter(m=>available(m,v)).map(m=>
        btn("mode",esc(modes[m]),m,"outline",`aria-pressed="false"`)).join("");
      const gamesHere = Object.entries(games).filter(([, [,m,k]])=>enabled("games") && (!k||!kind||kind===k) && available(m,k||kind));
      screen(head(titles[kind]||"综合闯关",bookButton())+
        `<section class="atlas-panel eng-stack"><div class="eng-row"><h2>${esc(scope())}</h2>${rangeButton(kind)}</div>
        ${kind==="text"&&enabled("reader")?`<div class="eng-row">${selected().filter(u=>u.counts.text)
          .map(u=>btn("unitRead","▶ 单元 "+u.number+" 连读",u.id)).join("")}</div>`:""}
        <div class="eng-row" data-modes>${buttons(kind)}</div>
        ${dictation.options()}
        <details><summary>调整题量、顺序和范围</summary>
        ${!kind?`<div class="eng-row" data-kinds>${Object.keys(kinds).filter(k=>available("mixed",k)).map(k=>
          `<label><input type="checkbox" name="kind" checked value="${k}">${kinds[k]}</label>`).join("")}</div>`:""}
        <div class="eng-row"><label>题量 <input name="amount" type="number" required min="1" max="50" value="10"></label>
          <label>范围 <select name="range">${options({all:"全部",weak:"未掌握",wrong:"错题",due:"待复习",saved:"生词本"})}</select></label>
          <label><input name="shuffle" type="checkbox" checked>乱序</label></div>
        <div class="eng-row">${timeControl()}</div>
        <p class="meta">题量是上限。按可用内容和预计时长缩短题组，答题不限时。</p></details>
        <div class="eng-row">${btn("begin","开始练习 →","","primary")}
          ${btn("browse",kind?"挑选"+kinds[kind]:"挑选内容",kind)}
          ${!kind?btn("ten","随机十题")+btn("exam","考前综合练习"):""}</div></section>
        ${gamesHere.length?`<h2>小游戏</h2><div class="eng-routes">
          ${gamesHere.map(([key,[label,m,k,s]],i)=>route("game",label,key==="challenge"?"选择难度":modes[m]+" · 不限时",s,["mint","plum","amber","sky"][i%4],key)).join("")}</div>`:""}`);
      let mode;
      const chosen = () => kind?[kind]:Array.from(root.querySelectorAll("input[name=kind]:checked"),c=>c.value);
      on.mode = id => {
        mode=id;
        $("[data-dictation]").hidden=id!=="dictation";
        root.querySelectorAll("[data-en=mode]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.val===id));
      };
      function update() {
        const keys=chosen();
        root.querySelectorAll("[data-en=mode]").forEach(b=>b.hidden=!keys.some(k=>available(b.dataset.val,k)));
        root.querySelectorAll("[data-en=game]").forEach(b=>{
          const [,method,target]=games[b.dataset.val];
          b.hidden=!keys.some(k=>(!target||k===target)&&available(method,k));
        });
        if(!keys.some(k=>available(mode,k))) on.mode($("[data-en=mode]:not([hidden])")?.dataset.val);
      }
      if(!kind) $("[data-kinds]").onchange=update;
      on.mode(kind==="text"?"reader":kind==="word"?"card":"mixed");
      update();
      const config = () => {
        if(!chosen().length || !mode) throw Error("请选可用的内容，或换一个学习范围。");
        const amount=$("[name=amount]");
        if(!amount.reportValidity()) throw Error("请检查题量。");
        return {filter:$("[name=range]").value,count:amount.valueAsNumber,shuffle:$("[name=shuffle]").checked,kinds:chosen(),mode};
      };
      on.begin = () => start(mode==="dictation"?dictation.configure(config()):config());
      on.game = game => {
        if(game==="challenge") return challenge({...config(),minutes:minutes(),game},kind);
        const [,m,k] = games[game];
        return start({...config(),game,mode:m,kinds:k?[k]:chosen()});
      };
      on.ten = () => start({count:10,minutes:undefined,mode:"mixed",shuffle:true,filter:"all"});
      on.exam = () => start({count:30,minutes:undefined,mode:"mixed",shuffle:true,filter:"all"});
      on.browse = k => list("all",k);
    };

    function challenge(config,kind){
      const stages=[
        ["入门",["en_zh","zh_en","picture","pair"]],
        ["进阶",["sort","listen","dialog","quiz"]],
        ["挑战",["spell","cloze","dictation","substitute"]]
      ];
      const stagesHere=stages.map(([name,list],i)=>{
        const mode=list.find(m=>config.kinds.some(k=>available(m,k)));
        return mode?btn("stage",`<span class="eng-stars">${"★".repeat(i+1)}</span>
          <span><b>${name}</b><small>${modes[mode]}</small></span><span aria-hidden="true">›</span>`,mode,"eng-route"):"";
      }).join("");
      screen(head("单元闯关",btn("config","重新设置",kind||""))+
        `<section class="atlas-panel eng-stack"><h2>${esc(scope())}</h2>
          <p>选一关开始，答对点亮星星。每组最多 ${config.count} 题，不限时。</p>
          ${stagesHere?`<div class="eng-levels">${stagesHere}</div>`:""}
          <div>${btn("stage","综合挑战 · 混合题型 →","mixed","primary")}</div>
          <small>关卡随教材和允许的题型变化。星星表示本组进度，不影响奖励星星。</small></section>`);
      on.stage=mode=>start({...config,mode});
    }

    on.review = async () => {
      home=await api("home");
      if(!home.book) return drawHome(home);
      const t=home.today;
      screen(head("智能复习",bookButton())+`<section class="atlas-panel eng-stack"><h2>${esc(scope())}</h2>
        <p>今日已复习 ${t.reviewed} 项 · 还有 ${t.due} 项到期 · 推荐新词 ${t.new} 个</p>
        <div class="eng-row">${timeControl()}</div>
        <p class="meta">按预计时长分批练习，不用赶时间。</p>
        ${t.nextDue?`<p>下次复习　${date(t.nextDue)}</p>`:""}
        <div class="eng-row">${t.due?btn("due","开始今日复习 →","","primary"):""}
          ${t.recommended?btn("daily","开始今日学习","",t.due?"outline":"primary"):!t.due?primary(t,"primary"):""}</div>
        </section><div class="eng-routes">${route("list","复习清单",`即将到期 ${t.soon} 项`,"calendar","mint","due")}
        ${route("list","我的错题",`重点强化 ${t.weak} 项`,"target","sky","wrong")}
        ${route("report","学习报告","查看未来安排","chart","plum")}</div>`);
      remind(t);
    };

    on.list = v => list(v);
    async function list(filter,kind="") {
      const wrong = ["wrong","history"].includes(filter);
      const names={wrong:"我的错题",history:"历史错题",saved:"生词本",due:"待复习",all:"知识点"};
      const {items}=await api("list",{filter:wrong?"wrong":filter,history:filter==="history"});
      const categories={all:"全部",...kinds,...(wrong?{listen:"听力",shadow:"跟读"}:{})};
      screen(head(names[filter],bookButton())+`<div class="eng-row">
        ${Object.entries(names).map(([id,label])=>btn("list",label,id,"outline",`aria-pressed="${filter===id}"`)).join("")}</div>
        <section class="atlas-panel"><div class="eng-row">
          <label>类别 <select data-kind>${options(categories,kind)}</select></label>
          <label><input type="checkbox" data-selected ${kind||filter==="due"?"checked":""}>只看已选范围</label>
          <label>查找 <input data-search type="search" placeholder="英文或中文"></label>
          ${btn("listStart","开始练习","","primary")}</div>
          <div data-result></div><div class="eng-row">${btn("more","显示更多")}</div></section>`);
      let results,limit=20;
      const answer = a=>["card","reader","shadow"].includes(a.mode)?self[a.answer]:a.answer;
      function draw() {
        const k=$("[data-kind]").value,search=$("[data-search]").value.trim().toLowerCase();
        results=items.filter(x=>(!$("[data-selected]").checked||
          (!home.units.length||home.units.includes(x.unitId))&&(!home.lessons.length||home.lessons.includes(x.lesson)))&&
          (k==="all"||k===x.kind||k===x.weakMode||k===x.lastWrong?.mode||k==="listen"&&x.lastWrong?.mode==="dictation")&&
          (!search||(x.en+" "+x.zh).toLowerCase().includes(search)));
        $("[data-en=more]").hidden=results.length<=limit;
        $("[data-en=listStart]").hidden=!results.length;
        $("[data-result]").innerHTML=results.slice(0,limit).map(x=>{
          const a=x.lastWrong;
          return `<article class="eng-item"><h3 lang="en">${esc(x.en)}</h3>
          <p>${esc(x.zh)} <small>${x.zhSource==="教材"?"":esc(x.zhSource)}</small></p>
          ${["card","reader","shadow"].includes(x.weakMode)?`<p>${modes[x.weakMode]}自评 · 需要帮助</p>`:""}
          <p class="meta">${esc(x.unit)} · ${esc(x.lesson)} · PDF 第 ${esc(x.page)} 页 · ${esc(x.level)}${x.due?" · 复习 "+date(x.due):""}</p>
          ${a&&wrong?`<p>错过 ${x.wrong} 次 · ${date(a.at)} · ${modes[a.mode]} · ${x.weak?"待强化":"已巩固"}</p>
          <p>${a.prompt?"题目　"+esc(a.prompt)+"<br>":""}我的答案　${esc(answer(a))}<br>参考答案　${esc(a.expected)}</p>`:""}
          <div class="eng-row">${btn("one","练一练",x.id)}${btn("history","成长记录",x.id,"textbtn")}
          ${x.kind==="word"?btn("save",x.saved?"移出生词本":"加入生词本",x.id,"textbtn"):""}</div>
          <div data-history hidden></div></article>`;
        }).join("")||'<p class="meta eng-empty">这个范围暂时没有内容。可以换个类别或单元。</p>';
      }
      on.save=async id=>{
        const x=items.find(v=>v.id===id);
        await api("save",{item:id,saved:!x.saved});
        x.saved=!x.saved;
        if(filter==="saved"&&!x.saved) items.splice(items.indexOf(x),1);
        draw();
      };
      on.history=async(id,b)=>{
        const el=b.closest("article").querySelector("[data-history]");
        if(!el.hidden){el.hidden=true;return;}
        const {answers}=await api("history",{item:id});
        const skills={recognition:"认读",listening:"听力",spelling:"拼写",ordering:"排序",comprehension:"理解",
          speaking:"跟读",reading:"听读",memory:"记忆卡片"};
        const performance=Object.entries(items.find(i=>i.id===id).skills).map(([key,s])=>
          skills[key]+(["speaking","reading","memory"].includes(key)?"自评 "+s.count+" 次":"独立答对 "+s.independent+"/"+s.count));
        el.innerHTML=answers.length?`<p>${performance.join(" · ")}</p>`+
          answers.map(x=>`<p>${date(x.at)} · ${modes[x.mode]} · ${x.correct==null?"自评":x.correct?"答对":"再练练"}
            · ${esc(x.level)} · ${esc(answer(x))}${x.correct===false?" → "+esc(x.expected):""}</p>`).join(""):"还没有答题记录";
        el.hidden=false;
      };
      on.one=id=>{
        const x=items.find(v=>v.id===id);
        return start({items:[id],units:[x.unitId],lessons:[],mode:x.kind==="text"&&enabled("reader")?"reader":"mixed",count:1});
      };
      on.listStart=()=>start({items:results.slice(0,50).map(v=>v.id),units:[...new Set(results.map(x=>x.unitId))],lessons:[],count:10,mode:"mixed"});
      on.more=()=>{limit+=20;draw();};
      $("[data-selected]").onchange=$("[data-kind]").onchange=$("[data-search]").oninput=()=>{limit=20;draw();};
      draw();
    }
    on.report = async () => {
      const r=await api("report");
      const chart=(points,field)=>{
        const max=Math.max(...points.map(p=>p[field]),1);
        return `<div class="eng-chart"><div class="atlas-chart">${points.map(p=>`<div title="${esc(p.day)} · ${p[field]}">
          <b>${p[field]}</b><i style="--height:${100*p[field]/max}%"></i><small>${Number(p.day.slice(-2))}日</small></div>`).join("")}</div></div>`;
      };
      const total=Object.values(r.levels).reduce((a,b)=>a+b,0);
      screen(head("学习报告",home.book?btn("list","查看知识点","all"):"")+
        `<section class="atlas-panel eng-stack"><div class="eng-row"><h2>全部教材</h2>
          <label>期间 <select data-period><option value="7">近七天</option><option value="30">近三十天</option></select></label>
          <label>趋势 <select data-stat>${options({done:"完成题数",reviewed:"到期参与次数",mastered:"新掌握单词",points:"练习分",goalPoints:"学习目标积分",goalXp:"目标与突破经验"})}</select></label></div>
          <div data-days></div><p class="meta">口语课堂累计完成 ${r.oral.done} 次 · ${r.oral.stars} 星</p></section>
        ${home.book?`<h2>当前教材 · ${esc(home.book.title)}</h2>
        <div class="eng-columns"><section class="atlas-panel"><h2>未来七天复习量</h2>${chart(r.future,"count")}
          <p class="meta">掌握度与复习时间为模型估计，不能直接测量记忆力。</p></section>
        <section class="atlas-panel"><h2>单词掌握分布</h2>${Object.entries(r.levels).map(([k,n])=>
          `<p>${esc(k)} · ${n} 个</p>${track(k,n,total)}`).join("")}</section></div>
        <details class="atlas-panel"><summary>各单元掌握情况</summary>${r.units.map(u=>
          `<p>${esc(u.title)} · ${u.mastered} / ${count(u)} 项</p>${track("掌握",u.mastered,count(u))}`).join("")}</details>`:""}
        <section class="atlas-panel"><h2>成长徽章</h2>${badges(r.achievements)||"完成首次练习，开启徽章之旅。"}</section>
        <details class="atlas-panel"><summary>怎么获得练习分？</summary>
          ${home.growthTrial?"<p>新开的试点练习可以在答题前预约新学或到期巩固目标，每组达成可获得 5 积分与 4 经验。全天首次符合条件的掌握突破可获得 3 经验。试点开始前已开的练习仍按原约定结算。</p>":
            `<p>独立答对才有机会得分。首次答对 ${home.settings.firstPoints} 分，到期复习答对 ${home.settings.reviewPoints} 分，同一项每天最多领取一次。首次达到基本掌握可得 ${home.settings.masterPoints} 分。${home.settings.unlimitedPoints?"教材练习积分无每日上限。":`教材练习每天最多 ${home.settings.cap} 分。`}</p>`}
          <p>多练几种题型，在不同时间独立答对，掌握度就会提高。</p></details>
        ${home.book?`<section class="atlas-panel"><div class="eng-row">${btn("coach","给我学习建议")}<small>仅在学习主机生成</small></div>
          <p data-advice role="status"></p></section>`:""}`);
      on.coach=async(_,b)=>{
        const {source,message}=await api("coach");
        $("[data-advice]").textContent=message+" · "+source;
        b.disabled=true;
      };
      function update(){
        const days=r.days.slice(-Number($("[data-period]").value)),sum=k=>days.reduce((a,b)=>a+b[k],0);
        $("[data-days]").innerHTML=chart(days,$("[data-stat]").value)+
          `<p>${sum("done")} 题 · 客观题正确率 ${accuracy({graded:sum("graded"),correct:sum("correct")})} · ${duration(sum("ms"))} · +${sum("points")} 练习分${sum("goalPoints") || sum("goalXp") ? " · 学习目标与突破 +"+sum("goalPoints")+" 积分、+"+sum("goalXp")+" 经验":""}</p>
          <p class="meta">${Object.entries({...kinds,listen:"听力",shadow:"跟读",game:"游戏"}).map(([k,v])=>v+" "+sum(k)).join(" · ")}</p>`;
      }
      $("[data-period]").onchange=$("[data-stat]").onchange=update;
      update();
    };
    screen(head("英语练习","",false)+btn("home","刷新教材"));
    const reserved=goalSession;
    goalSession=null;
    const reviewCount=entry==="review" && globalThis.StudyPlan?.takeCount("english");
    task(async()=>{
      if(entry==="review" && !reviewCount && !reserved) return on.review();
      await on.home();
      if(!live()) return;
      if(reserved) return on.resume(reserved);
      if(entry?.run) {
        if(!StudyRun.matches(entry))return;
        if(!home.book || (entry.book && entry.book!==home.book.id) || !available("mixed"))
          return StudyRun.unavailable("教材范围已变化");
        if(entry.sid)return on.resume(entry.sid);
        const n=entry.mode==="due"?home.today.due:home.today.recommended;
        if(!n)return StudyRun.unavailable("这组练习已经更新");
        return start({filter:entry.mode,count:Math.min(n,entry.count),requestId:entry.run});
      }
      if(reviewCount && home.book && home.today.due && available("mixed")) {
        await start({filter:"due",count:reviewCount});
      }
    });
  }
  function openGoal(id) {goalSession=id;go("english");}
  return {open,leave,openGoal};
})();
