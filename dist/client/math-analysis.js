"use strict";

// Reports replay the same immutable attempts as the wallet. A first answer and
// the completion of its question can occur on different days.
const mathAnalysis = (() => {
  const modes = new Map(Object.entries({
    daily:"每日练习", topic:"专项练习", single:"单题练习", review:"到期复习",
    retry:"错题重练", paper:"整卷练习", random:"随机练习", challenge:"挑战模式"
  }));
  const mode = key => modes.get(key?.split("-")[0]) || "原题练习";
  const percent = (n, d) => d ? Math.round(100*n/d) : null;
  const rate = n => n == null ? "—" : n+"%";
  const empty = () => ({done:0, first:0, correct:0, points:0, stars:0, ms:0, timed:0, attempts:0, change:0, reviewed:0, passed:0});
  const measures = Object.keys(empty());
  function add(total, values) {
    for (const key of measures) total[key] += values[key];
    total.rate = percent(total.correct,total.first);
  }
  function shift(day,n) {
    const date = new Date(day+"T00:00:00Z");
    date.setUTCDate(date.getUTCDate()+n);
    return date.toISOString().slice(0,10);
  }
  function monday(day) {
    return shift(day,-((new Date(day+"T00:00:00Z").getUTCDay()+6)%7));
  }
  function periods(data,span) {
    const buckets = new Map();
    let outstanding = 0;
    for (const [date,day] of data.days) {
      const key = span==="week" ? monday(date) : span==="month" ? date.slice(0,7) : date;
      if (!buckets.has(key)) buckets.set(key,{...empty(),date:key});
      const row = buckets.get(key);
      add(row,day);
      outstanding += day.change;
      row.outstanding = outstanding;
    }
    return [...buckets.values()];
  }
  function topicScores(catalog, items, today) {
    const names = new Map();
    for (const q of catalog) {
      if (q.basic || q.answer == null) continue;
      if (!names.has(q.topic)) names.set(q.topic,{
        name:q.topic,count:0,practiced:0,first:0,correct:0,solved:0,last:"",score:0,weight:0
      });
      names.get(q.topic).count++;
    }
    const since = shift(today,-29);
    for (const item of items.values()) {
      const t = names.get(item.q.topic);
      if (!t || !item.first) continue;
      t.practiced++;
      t.first += item.first;
      t.correct += item.correct;
      if (item.correct) t.solved++;
      if (item.last.day>t.last) t.last=item.last.day;
      // Limit the influence of repeated submissions to one weighted score
      // per distinct question. Outstanding reviews cap provisional mastery.
      const score = 0.6*Number(item.latest.ok)+0.4*item.correct/item.first;
      const cap = item.review ? 0.5+0.15*item.review.passed : 1;
      const weight = (1+(item.q.difficulty-1)*0.1)*(item.latest.day>=since ? 1.5 : 1);
      t.weight += weight;
      t.score += weight*Math.min(cap,score);
    }
    return [...names.values()].map(t => {
      const mastery = t.practiced >= 3 ? percent(t.score,t.weight) : null;
      return {...t,rate:percent(t.correct,t.first),mastery,weak:mastery!==null && mastery<70};
    });
  }
  function analyze(records,catalog,today) {
    const calendar = new Map(), items = new Map(), groups = new Map();
    const everMastered = new Set();
    records = records.filter(a=>/^\d{4}-\d{2}-\d{2}$/.test(a.day) && Number.isFinite(Date.parse(a.day)));
    for (const a of records) {
      if (!calendar.has(a.day)) calendar.set(a.day,empty());
      if (!groups.has(a.key)) groups.set(a.key,{...empty(),ids:new Set(),finished:new Set()});
      if (!items.has(a.id)) items.set(a.id,{
        id:a.id,q:byId.get(a.id),first:0,correct:0,right:0,wrong:0,history:new Map(),sources:new Set()
      });
      const day=calendar.get(a.day), group=groups.get(a.key), item=items.get(a.id);
      const first = (a.tryNo || 1)===1;
      if (practiceFinished(a) && !group.finished.has(a.id)) {
        item.done = true;
        day.done++;
        group.done++;
        group.finished.add(a.id);
      }
      group.ids.add(a.id);
      group.last = a;
      item.history.set(a.key,a);
      item.last = a;
      if (first) {
        item.latest = a;
        item.first++;
        if (a.ok) item.correct++;
      }
      if (a.ok) item.right++;
      else {
        item.firstWrong ||= a;
        item.lastWrong = a;
        item.sources.add(mode(a.key));
        item.wrong++;
      }
      for (const row of [day,group]) {
        row.attempts++;
        if (first) {
          row.first++;
          if (a.ok) row.correct++;
        }
        row.points += Number(a.gain) || 0;
        row.stars += Number(a.stars) || 0;
        if (Number.isFinite(a.durationMs)) {row.ms += a.durationMs; row.timed++;}
      }
    }
    const pending = replayPractice(records,undefined,(a,prev,next) => {
      const day = calendar.get(a.day);
      day.change += Number(!!next)-Number(!!prev);
      if (prev && a.day>=prev.due) {
        day.reviewed++;
        if (a.ok) day.passed++;
      }
      if (prev && !next) everMastered.add(a.id);
    });
    for (const [id,review] of pending) items.get(id).review = review;
    const days = new Map([...calendar].sort(([a],[b]) => a.localeCompare(b)));
    const total = {...empty(),rate:null}, week = {...empty(),rate:null};
    const weekStart = monday(today), yesterday = shift(today,-1);
    let streak=0, longest=0, run=0, previous;
    for (const [date,day] of days) {
      add(total,day);
      if (date>=weekStart && date<=today) add(week,day);
      day.rate = percent(day.correct,day.first);
      run = previous===shift(date,-1) ? run+1 : 1;
      if (date===yesterday || date===today) streak=run;
      longest = Math.max(longest,run);
      previous = date;
    }
    const mistakes = [...items.values()].filter(item => item.wrong);
    const summary = {
      total, today:days.get(today) || {...empty(),rate:null}, week, streak, longest,
      open:pending.size, due:[...pending.values()].filter(r=>r.due<=today).length,
      mastered:mistakes.length-pending.size, everMastered:everMastered.size,
      originals:[...items.values()].filter(item=>item.right).length
    };
    return {records,today,days,groups,items,mistakes,summary,topics:topicScores(catalog,items,today)};
  }

  let cache;
  function student() {
    const date=dayKey();
    if (!cache || cache.logs!==state.logs || cache.size!==state.logs.length || cache.grade!==grade || cache.data.today!==date) {
      const questions=pool(), ids=new Set(questions.map(q=>q.id));
      const records=logs().filter(a=>ids.has(a.id));
      cache={logs:state.logs,size:state.logs.length,grade,data:analyze(records,questions,date)};
    }
    return cache.data;
  }
  function plan() {
    const data=student();
    if (!data.plan) {
      const s=reviewPlan("math");
      data.plan={...s,ids:s.ids.filter(id=>data.items.has(id))};
    }
    return {...data.plan,ids:[...data.plan.ids]};
  }

  return {student,analyze,plan,periods,mode,percent,rate,shift,monday};
})();

function mathLogs() {return mathAnalysis.student().records;}
function mathTopics() {return mathAnalysis.student().topics.slice();}
function mathReviewPlan() {return mathAnalysis.plan();}
function mathSummary() {return {...mathAnalysis.student().summary,due:mathReviewPlan().ids.length};}

function mathPaged(host,rows,renderPage,size=10) {
  const last = Math.ceil(rows.length/size)-1;
  function show(index) {
    const content=document.createElement("div");
    host.replaceChildren(content);
    renderPage(content,rows.slice(index*size,(index+1)*size));
    if (last<=0) return;
    const bar=document.createElement("div");
    bar.className="ma-pager";
    bar.innerHTML='<button class="outline">上一页</button><span>'+ (index+1)+" / "+ (last+1)+'</span><button class="outline">下一页</button>';
    host.append(bar);
    const step=n=>{
      show(index+n);
      host.scrollIntoView({block:"start"});
      host.tabIndex=-1;
      host.focus({preventScroll:true});
    };
    bar.firstChild.disabled=index===0;
    bar.lastChild.disabled=index===last;
    bar.firstChild.onclick=()=>step(-1);
    bar.lastChild.onclick=()=>step(1);
  }
  show(0);
}

// Older submissions only have a date. Keep that date instead of implying a time.
function mathWhen(a) {
  const at=new Date(a.at);
  return a.at && Number.isFinite(+at) ? at.toLocaleString("zh-CN",{hour12:false}) : a.day;
}

const mathWrongReasons=["概念理解错误","计算错误","审题错误","解题方法错误","粗心失误","不会解答"];

function mathMistakeRow(item,due) {
  const {q,id,review,firstWrong,lastWrong}=item;
  const when=review ? (due ? "今天复习" : review.due+" 复习")+" · 已通过 "+review.passed+"/3 轮" : "已掌握";
  const selected=mathReason(id);
  return `<article class="ma-mistake">
    <div class="ma-line"><h3>${escapeHtml(q.topic)} ${difficulty(q)}</h3><b class="ma-state">${when}</b></div>
    <p class="meta">${source(q)}</p>
    <p>${escapeHtml(q.text.slice(0,95) || "题目见原卷")}</p>
    <div class="ma-line">
      <label>我的错因 <select data-reason="${escapeHtml(id)}">
        <option value="">暂不记录</option>
        ${mathWrongReasons.map(s=>'<option '+(s===selected?"selected":"")+'>'+s+'</option>').join("")}
      </select></label>
      <button type="button" class="outline" data-redo="${escapeHtml(id)}">${due ? "复习此题" : "重练此题"}</button>
    </div>
    ${lan ? '<div data-coach-drill="'+escapeHtml(id)+'"><button type="button" class="textbtn">分析错因并练同类题</button></div>' : ""}
    <details class="ma-record"><summary>作答记录 · 答错 ${item.wrong} 次 · 答对 ${item.right} 次</summary>
      <p>首次答错 ${escapeHtml(mathWhen(firstWrong))} · ${mathAnalysis.mode(firstWrong.key)}<br>
        最近答错 ${escapeHtml(mathWhen(lastWrong))} · ${mathAnalysis.mode(lastWrong.key)}</p>
      <div></div>
    </details>
    ${lan || localServer ? '<details class="question-hint" data-explain="'+escapeHtml(id)+'"><summary>AI 讲解这道题</summary><div class="solution-body"></div></details>' : ""}
  </article>`;
}

function mathMistakes() {
  const data=mathAnalysis.student(), plan=mathReviewPlan(), due=new Set(plan.ids);
  const items=data.mistakes.slice().sort((a,b)=>
    Number(due.has(b.id))-Number(due.has(a.id)) ||
    (a.review?.due || "9999").localeCompare(b.review?.due || "9999") ||
    b.lastWrong.day.localeCompare(a.lastWrong.day));
  const options=values=>[...new Set(values)].map(v=>"<option>"+escapeHtml(v)+"</option>").join("");
  main.innerHTML=head("奥数错题集",cn[grade]+"年级 · 待巩固 "+data.summary.open+" 题 · 已掌握 "+data.summary.mastered+" 题")+
    `<div class="ma-view"><section class="card">
      <div class="ma-line"><h2>今日复习</h2><button id="start-review" class="primary" ${due.size?"":"disabled"}>开始复习（${due.size} 题）</button></div>
      <p class="meta">答错后次日复习。到期首答正确，通过一轮，再隔 3 天、7 天复习。通过三轮即掌握，再次答错从第一轮开始。</p>
    </section><section class="card">
      <div class="ma-line"><h2>错题记录</h2>${navbutton("全部科目错题与讲解","all-mistakes")}</div>
      <form id="ma-filter">
        <div class="ma-filters">
          <label>掌握状态<select name="status">
            <option value="open">待巩固</option><option value="due">今天复习</option>
            <option value="mastered">已掌握</option><option value="all">全部错题</option>
          </select></label>
          <label>知识点<select name="topic"><option value="">全部知识点</option>${options(items.map(i=>i.q.topic))}</select></label>
          <label>练习来源<select name="origin"><option value="">全部来源</option>${options(items.flatMap(i=>[...i.sources]))}</select></label>
          <label>难度<select name="difficulty"><option value="">全部难度</option>${[1,2,3,4,5].map(n=>'<option value="'+n+'">'+n+' 星</option>').join("")}</select></label>
        </div>
        <details><summary>按次数和时间筛选</summary>
          <div class="ma-filters">
            <label>最少答错次数<input type="number" name="min" min="1" step="1" value="1"></label>
            <label>最近答错日期（从）<input type="date" name="from"></label>
            <label>最近答错日期（至）<input type="date" name="to"></label>
          </div>
        </details>
        <div class="ma-line"><span role="status" id="ma-found"></span>
          <button class="textbtn" type="reset">重置筛选</button></div>
      </form>
      <div id="ma-items"></div>
    </section></div>`;
  $("start-review").onclick=()=>mathStart("mistakes",plan);
  const form=$("ma-filter"), list=$("ma-items");
  function update() {
    const f=Object.fromEntries(new FormData(form));
    const found=items.filter(i=>
      ({all:true,due:due.has(i.id),open:!!i.review,mastered:!i.review})[f.status] &&
      (!f.topic || i.q.topic===f.topic) && (!f.origin || i.sources.has(f.origin)) &&
      (!f.difficulty || i.q.difficulty===Number(f.difficulty)) && i.wrong>=Number(f.min) &&
      (!f.from || i.lastWrong.day>=f.from) && (!f.to || i.lastWrong.day<=f.to));
    $("ma-found").textContent=found.length ? "共 "+found.length+" 道题" :
      items.length ? "当前条件下没有错题" : "还没有奥数错题";
    mathPaged(list,found,(host,rows)=>{
      solutionCards.stop();
      host.innerHTML=rows.map(i=>mathMistakeRow(i,due.has(i.id))).join("");
      bindMathExplanation(host);
      host.querySelectorAll(".ma-record").forEach((record,index)=>{
        record.ontoggle=()=>{
          if (!record.open) return;
          record.ontoggle=null;
          const item=rows[index];
          mathPaged(record.querySelector("div"),[...item.history.values()].reverse(),(body,history)=>{
            body.innerHTML=history.map(a=>'<div class="ma-line"><span>'+escapeHtml(mathWhen(a))+
              ' · '+mathAnalysis.mode(a.key)+'</span>'+historyButton(a.key,a.id)+'</div>').join("");
          });
        };
      });
    });
  }
  list.onchange=e=>{
    if (e.target.dataset.reason) setMathReason(e.target.dataset.reason,e.target.value);
  };
  list.onclick=e=>{
    const id=e.target.closest("button")?.dataset.redo;
    if (!id) return;
    mathStart("mistakes",due.has(id) ? {...plan,ids:[id]} :
      {key:"retry-"+uniqueId(),title:"错题重练",ids:[id]});
  };
  form.onchange=update;
  form.onreset=()=>setTimeout(update,0);
  form.onsubmit=e=>{e.preventDefault();update();};
  update();
}

function mathTrend(host,data,span) {
  const history=mathAnalysis.periods(data,span);
  const rows=history.slice(-14), rate=mathAnalysis.rate;
  if (!rows.length) {
    host.innerHTML='<p class="ma-note">开始练习后，可以查看题数和首答正确率的变化。</p>';
    return;
  }
  const max=Math.max(1,...rows.map(row=>row.done));
  const step=420/rows.length, width=Math.min(28,step/1.6);
  const points=rows.map((row,i)=>({...row,x:step*(i+.5),height:126*row.done/max,y:132-row.rate*1.26}));
  const marked=points.filter(p=>p.rate!==null);
  const periodLabel={day:"日",week:"周",month:"月"}[span];
  host.innerHTML=`<p class="ma-note">最近 ${rows.length} 个练习${periodLabel}${span==="week"?" · 周一开始":""}</p>
    <div class="ma-legend"><span>完成题数</span><span>首答正确率</span></div>
    <div class="ma-chart"><div><span>${max} 题</span><span>0</span></div>
    <svg viewBox="0 0 420 138" role="img" aria-label="完成题数和首答正确率趋势，数值见明细">
      <path d="M0 132h420M0 69h420M0 6h420"/>
      ${points.map(p=>`<rect x="${p.x-width/2}" y="${132-p.height}" width="${width}" height="${p.height}" rx="3"><title>${p.date} · 完成 ${p.done} 题</title></rect>`).join("")}
      <polyline points="${marked.map(p=>p.x+","+p.y).join(" ")}"/>
      ${marked.map(p=>`<circle cx="${p.x}" cy="${p.y}" r="4"><title>${p.date} · 首答正确率 ${rate(p.rate)}</title></circle>`).join("")}
    </svg><div><span>100%</span><span>0%</span></div></div>
    <div class="ma-dates">${rows[0].date}${rows.length>1?"<span>"+rows.at(-1).date+"</span>":""}</div>
    <details><summary>查看各${periodLabel}明细</summary><div></div></details>`;
  mathPaged(host.querySelector("details>div"),history.reverse(),(body,chunk)=>{
    body.innerHTML=`<div class="ma-scroll" tabindex="0"><table>
      <thead><tr><th>日期</th><th>完成</th><th>首答正确</th><th>正确率</th><th>待巩固</th><th>积分</th></tr></thead>
      <tbody>${chunk.map(r=>`<tr><td>${r.date}</td><td>${r.done}</td><td>${r.correct} / ${r.first}</td>
        <td>${rate(r.rate)}</td><td>${r.outstanding}（${r.change>0?"+":""}${r.change}）</td><td>${r.points}</td></tr>`).join("")}</tbody>
    </table></div><p class="ma-note">待巩固为期末题数，括号内为本期增减。</p>`;
  });
}

function mathHeatMap(data) {
  const {shift,monday}=mathAnalysis;
  const first=shift(monday(data.today),-77);
  const squares=Array.from({length:84},(_,i)=>{
    const date=shift(first,i);
    if (date>data.today) return "";
    const d=data.days.get(date);
    const level=d ? d.done>=10 ? 3 : d.done>=5 ? 2 : 1 : 0;
    return '<span data-level="'+level+'" title="'+date+' · 作答 '+(d?.attempts||0)+' 次 · 完成 '+(d?.done||0)+' 题"></span>';
  });
  return '<div class="ma-heat" role="img" aria-label="近十二周学习日历，完成越多颜色越深，数值见趋势明细">'+
    Array.from("一二三四五六日",label=>"<small>周"+label+"</small>").join("")+squares.join("")+"</div>"+
    '<div class="ma-dates">'+first+'<span>'+data.today+'</span></div>';
}

function mathDuration(ms) {
  const seconds=Math.floor(ms/1000), minutes=Math.floor(seconds/60);
  return minutes>=60 ? Math.floor(minutes/60)+"时"+minutes%60+"分" :
    (minutes ? minutes+"分" : "")+seconds%60+"秒";
}

// Shared read-only analytics for the student and the authenticated parent view.
function mathPanels(host,data,student) {
  const {summary:s}=data, {total:t}=s;
  const {percent,rate}=mathAnalysis;
  const progress=percent(t.reviewed,t.reviewed+s.due);
  const figures=[
    ["累计完成",t.done+" 题"],["首答正确率",rate(t.rate)],
    ["累计作答用时",t.timed?mathDuration(t.ms):"—"],["奥数所得积分",t.points+" 分"]
  ];
  const order=data.topics.slice().sort((a,b)=>(a.mastery??101)-(b.mastery??101) || b.practiced-a.practiced);
  host.innerHTML=`<div class="ma-stats">${figures.map(([label,value])=>'<div>'+label+'<strong>'+value+'</strong></div>').join("")}</div>
    <div class="ma-line"><p class="ma-note">同组同题只计一次完成。正确率只计首答。用时来自 ${t.timed} / ${t.attempts} 次作答。</p>
    ${student?'<button class="textbtn" id="ma-jump">查找历史练习 ↓</button>':""}</div>
    <div class="ma-grid">
      <section class="ma-box">
        <div class="ma-line"><h2>学习趋势</h2>
          <select aria-label="趋势周期"><option value="day">按日</option><option value="week">按周</option><option value="month">按月</option></select></div>
        <div data-trend></div>
      </section>
      <section class="ma-box">
        <div class="ma-line"><h2>学习日历</h2><b>连续 ${s.streak} 天</b></div>
        <p class="ma-note">近 12 周 · 绿色为作答日，完成越多颜色越深。</p>${mathHeatMap(data)}
      </section>
      <section class="ma-box">
        <div class="ma-line"><h2>知识点掌握度</h2>${student?navbutton("专项练习","topics"):""}</div>
        ${order.map(topic=>`<div class="ma-topic">
          <div class="ma-line"><b>${topic.name}${topic.weak?" · 建议强化":""}</b>
          <span>${topic.mastery==null?"待评估":rate(topic.mastery)}</span></div>
          <progress aria-label="${topic.name}掌握度" max="100" value="${topic.mastery||0}"></progress>
          <small>练过 ${topic.practiced} / ${topic.count} 题 · 首答正确率 ${rate(topic.rate)}</small>
        </div>`).join("")}
        <details><summary>如何估算掌握度</summary><p>练过 3 道不同原题后开始评估。每题最近一次首答占 60%，历次首答均值占 40%。待巩固题通过 0、1、2 轮时，该题得分上限分别为 50%、65%、80%。难度每升一星，权重增加 10%，近 30 天练习的题再乘以 1.5。低于 70% 的知识点建议强化。</p></details>
      </section>
      <section class="ma-box">
        <div class="ma-line"><h2>错题复习</h2>${student?navbutton("错题集","mistakes"):""}</div>
        <p class="ma-note">待巩固 ${s.open} 题 · 已掌握 ${s.mastered} 题</p>
        <div class="ma-line"><b>到期复习完成率</b><span>${rate(progress)}</span></div>
        <progress aria-label="到期复习完成率" max="100" value="${progress||0}"></progress>
        <p class="ma-note">累计已练 ${t.reviewed} 轮，首答通过 ${t.passed} 轮。还有 ${s.due} 轮到期。到期后的作答计为一次复习。</p>
        <h3>各类练习</h3><div data-kinds></div>
      </section>
    </div>`;
  const kinds=new Map();
  for (const [key,g] of data.groups) {
    const name=mathAnalysis.mode(key);
    if (!kinds.has(name)) kinds.set(name,{done:0,correct:0,first:0});
    const row=kinds.get(name);
    row.done+=g.done; row.correct+=g.correct; row.first+=g.first;
  }
  host.querySelector("[data-kinds]").innerHTML=kinds.size ?
    [...kinds].map(([name,r])=>'<div class="ma-line ma-kind"><b>'+name+'</b><span>完成 '+r.done+
      ' 题 · 首答 '+rate(percent(r.correct,r.first))+'</span></div>').join("") : '<p class="ma-note">暂无作答</p>';
  const span=host.querySelector("select");
  span.onchange=()=>mathTrend(host.querySelector("[data-trend]"),data,span.value);
  span.onchange();
}

function mathHistoryRows(data,level=grade) {
  const saved=new Map(mathSessions(level).map(s=>[s.session.key,s]));
  for (const plan of mathDailyPlans(level)) {
    if (data.groups.has(plan.key) || saved.has(plan.key)) {
      const row=saved.get(plan.key);
      saved.set(plan.key,{...row,page:"daily",session:{...row?.session,...plan}});
    }
  }
  const keys=new Set([...saved.keys(),...data.groups.keys()]);
  return Array.from(keys,key=>{
    const record=saved.get(key), s=record?.session, g=data.groups.get(key);
    const ids=[...new Set([...(s?.ids||[]),...(g?.ids||[])])];
    const full=g?.done===ids.length;
    const complete=!!s && (s.mode ? !!s.submitted : full);
    const date=g?.last.day || (record?.updated ? dayKey(new Date(record.updated)) : "");
    return {key,date,ids,record,g,full,complete};
  }).sort((a,b)=>b.date.localeCompare(a.date) ||
    (b.g?.last.at || b.record?.updated || "").localeCompare(a.g?.last.at || a.record?.updated || ""));
}

function mathHistory(host,rows) {
  if (!rows.length) {
    host.innerHTML='<p class="ma-note">开始练习后，可在这里继续和回看。</p>';
    return;
  }
  function renderPage(body,chunk) {
    if (!chunk.length) body.innerHTML='<p class="ma-note">当前条件下没有记录</p>';
    for (const {key,date,ids,record,g,complete} of chunk) {
      const row=document.createElement("div");
      row.className="ma-session";
      const title=record?.session.title || mathAnalysis.mode(key);
      const answeredCount=g?.done || 0;
      const status=record ? (complete ? "已完成" : "进行中") : "旧版作答";
      const detail=record ? answeredCount+" / "+ids.length : answeredCount;
      row.innerHTML=`<div class="ma-line">
        <div><strong>${escapeHtml(title)}</strong> · ${record?.session.submitted?"已交卷":status}
          <small>${escapeHtml(date || "日期未记录")} · 完成 ${detail} 题 · 首答正确 ${g?.correct||0} 题 · ${g?.points||0} 积分</small>
        </div>${record?'<button class="outline">'+(complete?"查看总结":"继续练习")+'</button>':""}</div>
        ${g ? '<details><summary>回看本组作答</summary><div></div></details>' : ""}`;
      if (record) row.querySelector("button").onclick=()=>{
        if (record.page==="daily") openMathDay(record.session);
        else mathStart(record.page,record.session);
      };
      if (g) {
        const details=row.querySelector("details");
        details.ontoggle=()=>{
          if (!details.open) return;
          details.ontoggle=null;
          const questions=ids.filter(id=>g.ids.has(id));
          mathPaged(details.querySelector("div"),questions,(container,entries)=>{
            container.innerHTML=entries.map(id=>'<div class="ma-line ma-kind"><div>'+source(byId.get(id))+
              '</div>'+historyButton(key,id)+'</div>').join("");
          });
        };
      }
      body.append(row);
    }
  }
  host.innerHTML=`<div class="ma-line">
    <label>练习种类 <select name="kind"><option value="">全部种类</option></select></label>
    <label>练习进度 <select name="status"><option value="">全部进度</option>
      <option value="open">进行中</option><option value="complete">已完成或交卷</option>
      <option value="legacy">旧版作答</option></select></label></div>
    <div class="ma-sessions"></div>`;
  const [kind,status]=host.querySelectorAll("select");
  for (const name of new Set(rows.map(r=>mathAnalysis.mode(r.key)))) kind.add(new Option(name,name));
  function update() {
    const found=rows.filter(r=>(!kind.value || kind.value===mathAnalysis.mode(r.key)) &&
      (!status.value || status.value===(!r.record?"legacy":r.complete?"complete":"open")));
    mathPaged(host.querySelector(".ma-sessions"),found,renderPage);
  }
  kind.onchange=status.onchange=update;
  update();
}

// Learning honours describe milestones from the existing history. Wallet
// bonuses are still determined exclusively by growthRules and walletFor.
const mathHonours=[
  ["初露锋芒","done",1,"完成 1 道奥数题"],
  ["日课达成","daily",1,"完成一组每日任务"],
  ["专项突破","topic",1,"完成一组专项练习"],
  ["学有所成","proficient",1,"一个知识点练过至少 8 道不同原题，当前掌握度达到 85%"],
  ["数学小达人","originals",100,"答对 100 道不同原题"],
  ["错题终结者","everMastered",50,"累计掌握 50 道不同错题"],
  ["计算大师","计算巧解",10,"首答答对 10 道不同计算题"],
  ["几何探索家","几何图形",10,"首答答对 10 道不同几何题"],
  ["真题挑战者","paper",1,"完成整卷所有可判题并交卷"],
  ["限时达人","challenge",1,"限时挑战得分达到 80%"],
  ["持之以恒","longest",30,"连续学习 30 天"],
  ["千题探索者","allGrades",1000,"各年级共答对 1000 道不同原题"]
];
function mathAchievementCounts(data,rows) {
  const allOriginals=state.logs.filter(a=>a.ok && byId.has(a.id) && !byId.get(a.id).basic);
  return {
    ...data.summary,done:data.summary.total.done,
    daily:rows.filter(r=>r.complete && r.key.startsWith("daily-")).length,
    topic:rows.filter(r=>r.complete && r.key.startsWith("topic-")).length,
    proficient:data.topics.filter(t=>t.practiced>=8 && t.mastery>=85).length,
    allGrades:new Set(allOriginals.map(a=>a.id)).size,
    paper:rows.filter(r=>r.complete && r.full && r.record.session.mode==="paper").length,
    challenge:rows.filter(r=>r.complete && r.record.session.mode==="challenge" && r.g?.correct>=r.ids.length*.8).length,
    ...Object.fromEntries(data.topics.map(t=>[t.name,t.solved]))
  };
}
function mathAchievements(data,rows) {
  const allQuestions=bank.filter(q=>q.answer!=null);
  const ids=new Set(allQuestions.map(q=>q.id));
  const records=state.logs.filter(a=>ids.has(a.id));
  const accountData=mathAnalysis.analyze(records,allQuestions,data.today);
  const accountRows=[],levelCounts=[];
  for (const level of new Set([grade,...records.map(a=>a.grade)])) {
    const study=level===grade?data:mathAnalysis.analyze(records.filter(a=>a.grade===level),
      allQuestions.filter(q=>q.grade===level),data.today);
    const sessions=level===grade?rows:mathHistoryRows(study,level);
    accountRows.push(...sessions);levelCounts.push(mathAchievementCounts(study,sessions));
  }
  const counts=mathAchievementCounts(accountData,accountRows);
  counts.proficient=Math.max(counts.proficient,...levelCounts.map(c=>c.proficient));
  const earned=mathHonours.filter(([,metric,threshold])=>counts[metric]>=threshold);
  const account=stats();
  const growth=Object.values(growthRules).flat().filter(([,metric,n])=>metric==="originals" && account.originals>=n);
  return `<section class="ma-box">
    <div class="ma-line"><h2>积分与成就</h2>${navbutton("成长奖励","rewards")}</div>
    <p class="ma-note">本年级答对 ${data.summary.originals} 道不同原题 · 本年级作答累计 ${data.summary.total.points} 分、${data.summary.total.stars} 星</p>
    <p>原题成长奖励 · ${growth.length?growth.map(([name])=>name).join("、"):"答对第一题可获得里程碑和称号"}</p>
    <details><summary>账号奥数学习荣誉 · 达成 ${earned.length} / ${mathHonours.length} 项</summary>
      <div class="ma-honours">${mathHonours.map(([name,metric,n,label])=>{
        const count=Math.min(n,counts[metric]||0);
        return `<article><strong>${name}</strong> · ${count===n?"已达成":count+" / "+n}
          <progress aria-label="${name}进度" max="${n}" value="${count}"></progress><small>${label}</small></article>`;
      }).join("")}</div>
    </details>
  </section>`;
}

function mathReport() {
  const data=mathAnalysis.student(), rows=mathHistoryRows(data);
  main.innerHTML=head("奥数学习报告",cn[grade]+"年级 · 累计学习 "+data.days.size+" 天")+
    '<div class="ma-view"><div id="ma-report"></div>'+mathAchievements(data,rows)+
    '<section class="ma-box"><div class="ma-line"><h2 tabindex="-1" id="ma-history-heading">历史练习</h2>'+navbutton("全部科目与 AI 报告","report")+
    '</div><div id="ma-history"></div></section></div>';
  mathPanels($("ma-report"),data,true);
  mathHistory($("ma-history"),rows);
  $("ma-jump").onclick=()=>{
    $("ma-history-heading").focus();
    $("ma-history-heading").scrollIntoView({block:"start"});
  };
}
