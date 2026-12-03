"use strict";

globalThis.GrowthJourney = (() => {
  const mounts = new WeakMap();
  const periods = {week:"周",month:"月",semester:"学期",year:"年"};
  const sections = {profile:"成长档案",goals:"自选挑战",book:"时光成长册",badges:"成就勋章"};

  function el(tag, value, className) {
    const item = document.createElement(tag);
    if (value != null) item.textContent = value;
    if (className) item.className = className;
    return item;
  }
  function button(label, action, className="outline") {
    const b = el("button",label,className);
    b.type = "button";
    b.addEventListener("click",action);
    return b;
  }
  function select(options, selected) {
    const s = el("select");
    for (const [value,label] of Object.entries(options)) s.add(new Option(label,value));
    s.value = selected;
    return s;
  }
  function field(name, control) {
    const label = el("label",name);
    label.append(control);
    return label;
  }
  function examples(list, label="查看记录") {
    const details = el("details");
    details.append(el("summary",label+"（"+list.length+"）"));
    const ul = el("ul");
    for (const x of list) ul.append(el("li",x.day+"　"+x.label+" · "+x.source));
    details.append(ul);
    return details;
  }

  function mount(host,studentId=typeof owner==="string"?owner:"",parent=false,onReady=null) {
    if (!host || !studentId) return;
    const instance = {};
    mounts.set(host,instance);
    const active = () => host.isConnected && mounts.get(host)===instance;
    const base = parent?"/api/admin/growth/journey":"/api/growth/journey";
    let tab = "profile", period = "week", day = "", sequence = 0, snapshot, saving = false;
    let forecast = null, forecastBusy = false, awards = null, awardsBusy = false;
    const pending = new Map();
    const shell = el("section",null,"growth-journey");
    const heading = el("h2","我的成长档案");
    if (parent) heading.textContent = "孩子的成长档案";
    const nav = el("nav",null,"gj-nav");
    nav.setAttribute("aria-label","成长档案分区");
    const status = el("p","","gj-message");
    status.setAttribute("role","status");
    const body = el("div");
    shell.append(heading,nav,status,body);
    host.replaceChildren(shell);

    async function load(message="") {
      const token = ++sequence;
      status.textContent = "正在读取成长记录…";
      try {
        const params = new URLSearchParams({owner:studentId,period});
        if (day) params.set("day",day);
        const response = await fetch(base+"?"+params,{cache:"no-store"});
        const json = await response.json();
        if (!response.ok) throw Error(json.error || "暂时无法读取成长记录。");
        if (!active() || sequence!==token) return;
        snapshot = json;
        day = day || json.today;
        status.textContent = message;
        render();
        if(onReady)onReady(json,section=>{
          if(!active())return;
          tab=section;render();
          nav.querySelector('[aria-current="page"]')?.focus();
        });
      } catch (error) {
        if (!active() || sequence!==token) return;
        status.textContent = error.message || "读取失败。";
        status.append(button("重新读取",()=>load()));
      }
    }
    async function write(payload,message) {
      if (saving) return;
      saving = true;
      shell.setAttribute("aria-busy","true");
      const key = JSON.stringify(payload);
      if (!pending.has(key)) pending.set(key,typeof uniqueId==="function"?uniqueId():
        Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,"0")).join(""));
      try {
        const response = await fetch(base,{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({...payload,owner:studentId,requestId:pending.get(key)})});
        const json = await response.json();
        if (!response.ok) {
          if (response.status>=400 && response.status<500) pending.delete(key);
          throw Error(json.error || "提交未完成。");
        }
        pending.delete(key);
        if (active()) await load(message);
      } catch (error) {
        if (active()) {
          status.textContent = error.message || "连接失败，保留了填写内容。";
          status.append(button("重新读取",()=>load()));
        }
      } finally {
        saving = false;
        shell.removeAttribute("aria-busy");
      }
    }
    function cardGrid(cards,compare) {
      const grid = el("div",null,"gj-grid");
      for (const c of cards) {
        const tile = el("article",null,"gj-card");
        tile.append(el("h4",c.title),el("strong",c.count+" "+c.unit));
        if (compare) tile.append(el("small","前 28 天　"+c.previous+" "+c.unit));
        tile.append(el("p",c.caption));
        if (c.examples.length) tile.append(examples(c.examples,"最近例子"));
        grid.append(tile);
      }
      return grid;
    }
    function goals() {
      const g = snapshot.goal;
      const area = el("section",null,"gj-panel");
      area.append(el("h3","自选挑战"),el("p","按有记录的日期累计，休息后可以接着做。"));
      if (snapshot.trial) area.append(el("small","每周首次选择 2–7 天的挑战可预约阶段奖。完成跨日的两次主机核实行动，再首次写下当周的新回顾，可按预约周获 5 分和 5 经验。"));
      if (g) {
        area.append(el("h4",g.title+" · "+(g.state==="paused"?"已暂停":"进行中")),
          el("p",g.started+" 开始 · "+g.done+" / "+g.target+" 个有效日"));
        const meter = el("progress");
        meter.max = g.target; meter.value = g.done; meter.setAttribute("aria-label",g.title);
        area.append(meter);
        if (g.days.length) area.append(el("small","已记录　"+g.days.join("、")));
        if (!parent) {
          const controls = el("div",null,"gj-actions");
          function change(action,text) { return write({action,id:g.id,version:g.version},text); }
          if (g.done>=g.target) controls.append(button("完成挑战",()=>change("finish","已记入挑战经历。"),"primary"));
          controls.append(g.state==="paused"?button("继续挑战",()=>change("resume","已恢复挑战。")):
            button("暂停",()=>change("pause","已暂停，今天的记录保留。")));
          controls.append(button("结束并保留记录",()=>{
            if (confirm("结束这次挑战？已记录的学习和生活成果会保留。")) change("close","已结束本次挑战。");
          }));
          area.append(controls);
        }
      } else if (parent) {
        area.append(el("p","孩子还没有进行中的自选挑战。"));
      } else {
        const type = select(snapshot.goalTypes,"math");
        const count = select({"1":"1 天","3":"3 天","5":"5 天","7":"7 天","14":"14 天"},"3");
        const controls = el("div",null,"gj-actions");
        controls.append(field("我想试试",type),field("累计有效日",count),button("开始挑战",
          ()=>write({action:"selectGoal",kind:type.value,target:Number(count.value)},"挑战已开始。"),"primary"));
        area.append(controls,el("small","从选定当天起计。暂停日保留，之后到恢复前的日期不计入。"));
      }
      if (snapshot.history.length) {
        const ul = el("ul");
        for (const h of snapshot.history) ul.append(el("li",snapshot.goalTypes[h.kind]+" · "+
          h.started+" 至 "+h.ended+" · "+(h.state==="complete"?"达成":"已结束")));
        area.append(el("h4","最近挑战经历"),ul);
      }
      return area;
    }
    function book() {
      const s = snapshot;
      const area = el("section",null,"gj-panel");
      const controls = el("div",null,"gj-actions");
      const p = select(periods,period);
      const d = el("input"); d.type = "date"; d.min = "2000-01-01"; d.max = s.today; d.value = day;
      controls.append(field("回顾周期",p),field("选择其中一天",d),button("查看",()=>{
        if (!d.value || !d.reportValidity()) return;
        period=p.value; day=d.value; load();
      }));
      area.append(el("h3","时光成长册"),controls,el("h4",s.start+" 至 "+s.end));
      if (period==="semester") area.append(el("small","学期按 2–7 月、8 月至次年 1 月归档。"));
      area.append(el("p","已记录 "+s.report.activeDays+" 个成长日，教材新掌握 "+s.report.mastered+
        " 个知识点，口语结课 "+s.report.oral+" 次。"));
      if (s.report.oralExamples.length) area.append(examples(s.report.oralExamples,"口语课堂"));
      if (s.report.activeDays) area.append(cardGrid(s.report.cards,false));
      const other = parent?"student":"parent", own = parent?"parent":"student";
      if (s.notes[other]?.note) area.append(el("h4",parent?"孩子的回顾":"家长的观察"),el("p",s.notes[other].note));
      const editor = el("textarea"); editor.rows=2; editor.maxLength=240;
      editor.value=s.notes[own]?.note || "";
      editor.placeholder=parent?"记录你看到的一次具体变化":"哪件事最值得记住？";
      area.append(field(parent?"家长的观察":"我的一句话",editor),button("保存这页",
        ()=>write({action:"savePage",period:s.period,day:s.start,note:editor.value,version:s.notes[own]?.version || 0},"已保存成长册。")));
      return area;
    }
    function badges() {
      const area = el("section",null,"gj-panel");
      const all = [...snapshot.badges,...(awards?.awards || [])];
      const earned = all.filter(b=>b.unlockedOn).length;
      area.append(el("h3","成就勋章"),el("p","已达成 "+earned+" / "+all.length+" 枚"));
      const grid = el("div",null,"gj-grid");
      for (const badge of all) {
        const tile = el("article",null,"gj-card");
        tile.append(el("h4",badge.title),el("p",badge.condition),el("small",badge.unlockedOn?
          "达成于 "+badge.unlockedOn:badge.corrected?"原记录已更正":"已完成 "+badge.progress+" / "+badge.target));
        if (badge.rarity) tile.append(el("small",[badge.rarity,"账号徽章",badge.period].filter(Boolean).join(" · ")));
        if (badge.firstEarned && badge.firstEarned!==badge.unlockedOn) tile.append(el("small","首次获得　"+badge.firstEarned));
        if (badge.retained) tile.append(el("small","已继承原获章记录，当时的完整学习证据待核对。"));
        if (badge.source) tile.append(el("small","依据　"+badge.source));
        if (badge.origins?.length) {
          const history=el("details"),list=el("ul");
          for (const o of badge.origins)
            list.append(el("li",o.grade+" 年级 · "+o.firstEarned+" 首次获得 · "+(o.wasActive?"原记录已达成":"原记录已更正")+" · "+o.witness));
          history.append(el("summary","历史获章记录"),list);tile.append(history);
        }
        grid.append(tile);
      }
      area.append(grid);
      if (awards?.gameKeepsakes.length) {
        const ul=el("ul");
        for (const k of awards.gameKeepsakes) ul.append(el("li",k.title+" · "+k.grade+"年级 · "+k.source+
          (k.unlockedOn?" · "+k.unlockedOn:"")));
        area.append(el("h4","游戏纪念"),ul);
      }
      return area;
    }
    async function refreshAwards() {
      if (awardsBusy) return;
      awardsBusy=true;
      try {
        const response=await fetch(base,{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({owner:studentId,action:"syncAwards"})});
        const json=await response.json();
        if (!response.ok) throw Error(json.error || "成长勋章暂时无法读取。");
        if (active()) {awards=json; if (tab==="badges") render();}
      } catch (error) {
        if (active() && tab==="badges") {
          status.textContent=error.message;
          status.append(button("重新核对",refreshAwards));
        }
      } finally { awardsBusy=false; }
    }
    async function refreshForecast() {
      if (forecastBusy) return;
      forecastBusy=true;
      status.textContent="正在核对最近四个完整周的来源记录…";
      try {
        const response=await fetch(base+"?"+new URLSearchParams({owner:studentId,view:"preview"}),{cache:"no-store"});
        const json=await response.json();
        if (!response.ok) throw Error(json.error || "预演读取失败。");
        if (!active()) return;
        forecast=json;
        if (tab==="preview") {status.textContent="";render();}
      } catch (error) {
        if (active() && tab==="preview") status.textContent=error.message;
      } finally {
        forecastBusy=false;
      }
    }
    function preview() {
      const area=el("section",null,"gj-panel");
      area.append(el("h3","四周收益预演"),el("p","对照近期活动，帮助家长判断是否适合按小目标计奖。此次试算不会改变余额。"));
      area.append(button(forecast?"重新核算":"读取四周记录",refreshForecast));
      if (!forecast) return area;
      const f=forecast;
      area.append(el("h4",f.start+" 至 "+f.end));
      const grid=el("div",null,"gj-grid");
      for (const w of f.weeks) {
        const tile=el("article",null,"gj-card");
        tile.append(el("h4",w.start+" 起的一周"),el("strong","A 档实得 "+w.actualP+" 分"),
          el("p","经验 "+w.actualXp+" · 题库 "+w.practiceP+" 分 · 账本净获 "+w.ledgerP+" 分"),
          el("p","B 档可估部分　0–"+w.candidateP+" 分 / 0–"+w.candidateXp+" 经验"),
          el("small","最多 "+w.studySlots+" 个学习目标，生活等任务最多 "+w.taskMax+
            " 分，首次教材掌握最多 "+w.breakthroughDays+" 个有效日。"),
          el("small","未映射　基础题 "+w.legacyBasic+" 笔旧奖、需另核归属的家庭打卡 "+w.unmappedTasks+" 项。"));
        grid.append(tile);
      }
      area.append(grid,el("h4","怎样读这组数字"),
        el("p","A 档按各年级题库旧规则重放和账本净获分核算，包含奖励更正。题库取作答日，账本取入账日。"),
        el("p","历史记录没有当时的 B 档预约。区间从 0 起，上端假设家长提前安排了有证据的活动。新学和复习每天各至多一个，"+
          "每个为 5 分、4 经验；已确认的家务、习惯、运动、乐器和艺术任务按默认五档组合，每天不超过 15。"+
          "教材首次掌握按每天最多 3 经验估算，跨教材同义词仍需核对。"),
        el("p","难题独立性、迁移、口语复述和阶段回顾缺少当时的核实记录，未纳入区间。未收录的基础题、其他家庭任务及特殊定价需单独核对。"),
        el("p","仍有 "+f.pendingTasks+" 项待审核任务，按原价合计 "+f.pendingPrice+" 分；有 "+f.recurringTasks+
          " 项未归档日常计划。旧承诺须按原约处理，将来改档需单独确认。"));
      if (!f.standardEnglish) area.append(el("p","当前英语分值或上限使用了家庭设置，此次 B 档估算跳过教材收入。"));
      return area;
    }
    function render() {
      nav.replaceChildren();
      const entries={...sections};
      if (document.documentElement.dataset.growthPreview==="1" && globalThis.GrowthLearning) entries.learning="学习小目标";
      if (parent) entries.preview="规则预演";
      for (const [key,label] of Object.entries(entries)) {
        const b = button(label,()=>{
          tab=key; render();
          if (key==="badges" && !awards) refreshAwards();
        });
        if (key===tab) b.setAttribute("aria-current","page");
        nav.append(b);
      }
      body.replaceChildren();
      if (tab==="profile") {
        const l=snapshot.level;
        if(l){
          const level=el("section",null,"gj-card"),meter=el("progress");
          meter.value=l.xp-l.start;meter.max=l.end-l.start;meter.setAttribute("aria-label","本级成长经验");
          level.append(el("h3","Lv. "+l.level+"　"+l.title),meter,el("p","累计 "+l.xp+" 经验，距离下一级还差 "+(l.end-l.xp)+"。"));
          if(l.level>=100)level.append(el("p","成长册第一卷完成 · "+l.rings+" 枚年轮"));
          if(!parent && Object.keys(l.options).length>1){
            const title=select(l.options,String(l.stage));
            level.append(field("已解锁称号",title),button("佩戴称号",()=>write({action:"wearTitle",stage:Number(title.value)},"已更新展示称号。")));
          }
          body.append(level);
        }
        body.append(el("h3","近 28 天的成长足迹"),cardGrid(snapshot.cards,true));
      } else if (tab==="goals") body.append(goals());
      else if (tab==="book") body.append(book());
      else if (tab==="preview") body.append(preview());
      else if (tab==="learning") {
        const target=el("section",null,"gj-panel");
        body.append(target);globalThis.GrowthLearning.mount(target,studentId,parent);
      }
      else body.append(badges());
    }
    return load();
  }
  return {mount};
})();
