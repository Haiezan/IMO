"use strict";

const mathRoutes = new Map([
  ["math", "学习首页"], ["daily", "每日练习"], ["topics", "专项练习"],
  ["mistakes", "错题集"], ["library", "原题题库"], ["math-report", "学习报告"],
]);

function navSection(route) {
  if (mathRoutes.has(route) || route === "daily-history") return "math";
  if (route === "all-mistakes") return "basic";
  return lan && route === "oral" ? "english" : route;
}

function mathNavigation() {
  if (navSection(page) !== "math") return "";
  const current = page === "daily-history" ? "daily" : page;
  return '<nav class="math-nav" aria-label="奥数练习">' + [...mathRoutes].map(([key, name]) =>
    `<button data-go="${key}" ${current === key ? 'aria-current="page"' : ""}>${name}</button>`
  ).join("") + '</nav>';
}

function mathDone(s) {
  return s.ids.filter(id => answered(s, id)).length;
}

function mathStart(route, s) {
  if (!s.ids.length) return;
  if (s.key.startsWith("review-")) {
    const saved = savedMathSession(s.key);
    if (saved) s = {...saved, ...s, ids:[...new Set([...s.ids, ...saved.ids])], index:s.index ?? 0};
  }
  if (s.mode === "challenge" && !s.deadline) s.deadline = Date.now() + s.limitMs;
  if (!s.mode && (!s.ids[s.index] || answered(s, s.ids[s.index]))) {
    s.index = s.ids.findIndex(id => !answered(s, id));
  }
  go(route, false, s);
}

function mathWeakest() {
  return mathTopics().filter(t => t.weak).sort((a,b) => a.mastery-b.mastery)[0];
}

// Only fill missing slots. Previously assigned and attempted questions stay in the plan.
function mathDailyCandidates(seed) {
  const records = mathLogs();
  const seen = new Set(records.map(a => a.id));
  const first = records.filter(a => !a.tryNo || a.tryNo === 1).slice(-20);
  const rate = first.filter(a => a.ok).length / first.length;
  const level = first.length < 5 ? 2 : rate >= 0.85 ? 4 : rate >= 0.6 ? 3 : 2;
  const questions = ordered(pool().filter(q => q.answer != null), seed);
  questions.sort((a,b) => Number(seen.has(a.id)) - Number(seen.has(b.id)) ||
    Math.abs(a.difficulty-level) - Math.abs(b.difficulty-level));
  const weak = mathWeakest();
  const focus = weak && questions.find(q => q.topic === weak.name);
  const due = mistakeBook().filter(e => e.due <= dayKey() && !questionById(e.id).basic);
  return [...due.map(e => e.id), ...(focus ? [focus.id] : []), ...questions.map(q => q.id)];
}

function mathDailySession(plan, keepPosition = false) {
  const saved = savedMathSession(plan.key);
  const s = {...saved, ...plan};
  // Targets may shrink or grow. Preserve the position by question ID.
  const id = saved?.ids[saved.index];
  s.index = id && s.ids.includes(id) && (keepPosition || !answered(s,id))
    ? s.ids.indexOf(id) : s.ids.findIndex(item => !answered(s,item));
  for (const field of ["drafts","times"]) {
    if (s[field]) s[field] = Object.fromEntries(Object.entries(s[field]).filter(([id]) => s.ids.includes(id)));
  }
  return s;
}

function mathDailyPlans(level=grade) {
  const prefix = level+"-";
  return Object.entries(state.plans).filter(([key,ids]) => key.startsWith(prefix) && ids.length)
    .sort(([a],[b]) => b.localeCompare(a))
    .map(([key,ids]) => ({key:"daily-"+key, ids, title:"每日练习", date:key.slice(2)}));
}

function openMathDay(plan) {
  const {date,...s} = plan;
  mathStart("daily", mathDailySession(s));
}

function mathDailyHistory() {
  daily();
  const plans = mathDailyPlans(), summary = mathSummary();
  main.innerHTML = head("每日练习记录", cn[grade]+"年级 · 连续学习 "+summary.streak+" 天") +
    '<section class="card"><div class="cardtop"><h2>已安排的任务</h2>'+editTarget+'</div>' +
    '<p class="meta">补做记在实际作答日，原日期的任务进度会一同更新。</p><div id="math-days"></div>' +
    '<button class="outline sectiongap" id="more-days">更早的任务</button></section>';
  let offset = 0;
  function loadDays() {
    for (const plan of plans.slice(offset,offset+20)) {
      const done = mathDone(plan), complete = done === plan.ids.length;
      const row = document.createElement("div");
      row.className = "atlas-line";
      row.innerHTML = `<div><b>${escapeHtml(plan.date)}${plan.date === dayKey() ? " · 今天" : ""}</b>
        <small>已完成 ${done} / ${plan.ids.length} 题</small></div>
        <button class="outline">${complete ? "查看总结" : done ? "继续练习" : "开始练习"}</button>`;
      row.querySelector("button").onclick = () => openMathDay(plan);
      $("math-days").append(row);
    }
    offset += 20;
    $("more-days").hidden = offset >= plans.length;
  }
  $("more-days").onclick = loadDays;
  loadDays();
}

function mathWeek(summary) {
  const days = new Set(mathLogs().map(a => a.day));
  const date = new Date();
  date.setDate(date.getDate()-(date.getDay()+6)%7);
  const goal = dailyTarget()*7;
  const cells = [..."一二三四五六日"].map(label => {
    const key = dayKey(date), active = days.has(key);
    const cell = `<div aria-label="${key} ${active ? "已练习" : "暂无作答"}"><small>${label}</small>
      <span class="${active ? "studied" : ""}" ${key===dayKey() ? 'aria-current="date"' : ""}>
      ${active ? "✓" : date.getDate()}</span></div>`;
    date.setDate(date.getDate()+1);
    return cell;
  });
  return `<section class="atlas-panel math-week"><div class="atlas-section"><h2>本周目标</h2>
    <button class="textbtn" data-target aria-label="调整每日题量">每日 ${dailyTarget()} 题 · 调整</button></div>
    <p><strong>${summary.week.done}</strong> / ${goal} 题</p>
    <progress aria-label="本周完成题数" value="${summary.week.done}" max="${goal}"></progress>
    <div class="math-calendar">${cells.join("")}</div></section>`;
}

function mathHome() {
  const d = daily(), done = mathDone(d);
  const summary = mathSummary(), today = summary.today, weak = mathWeakest();
  const latest = mathSessions().find(({session:s}) => s.ids.length &&
    (s.mode ? !s.submitted : mathDone(s) < s.ids.length));
  const past = mathDailyPlans().find(p => p.date < dayKey() && mathDone(p) < p.ids.length);
  const actions = [];
  if (latest) {
    const s = latest.session;
    const label = s.key.startsWith("daily-") && s.key !== d.key ? s.key.slice(-10)+" · "+s.title : s.title;
    const expired = s.deadline && Date.now() >= s.deadline;
    actions.push({label, type:expired ? "时间已到" : "上次练习", action:expired ? "查看成绩" : "接着练",
      note:s.mode ? "已填写 "+Object.values(s.drafts || {}).filter(v=>v.trim()).length+" / "+s.ids.length+" 题"
        : "已完成 "+mathDone(s)+" / "+s.ids.length+" 题",
      run:() => mathStart(latest.page, s.key === d.key ? mathDailySession(d) : s)});
  }
  if (done < d.ids.length && latest?.session.key !== d.key) actions.push({
    label:"今日练习", type:"今天的任务", action:done ? "继续练习" : "开始练习",
    note:"还有 "+(d.ids.length-done)+" 道精选原题", run:()=>go("daily")
  });
  if (summary.due && latest?.session.key !== mathReviewPlan().key) actions.push({
    label:"复习到期错题", type:"今天的任务", action:"开始复习",
    note:summary.due+" 题待复习", run:()=>mathStart("mistakes", mathReviewPlan())
  });
  if (weak) actions.push({label:"巩固"+weak.name, type:"专项推荐", action:"开始强化",
    note:"掌握度 "+weak.mastery+"%", run:()=>special(weak.name)});
  if (past && latest?.session.key !== past.key) actions.push({
    label:"补做每日练习", type:"历史任务", action:"继续练习",
    note:past.date+" · 还剩 "+(past.ids.length-mathDone(past))+" 题", run:()=>openMathDay(past)
  });
  actions.push({label:"限时挑战", type:"进阶练习", action:"查看挑战", note:"按最近表现选题", run:mathChallenge});
  const task = actions[0];
  const stats = [
    ["今日完成",today.done,"题"], ["首答正确率",today.rate ?? "—",today.rate == null ? "" : "%"],
    ["连续学习",summary.streak,"天"], ["到期错题",summary.due,"题"], ["今日积分",today.points,"分"],
  ];
  const practiced = mathTopics().filter(t=>t.practiced).length;
  const cards = [
    ["daily","calendar","mint","今天完成 "+done+" / "+d.ids.length+" 题"],
    ["topics","target","sky",weak ? "建议强化"+weak.name : "已练 "+practiced+" / "+mathTopics().length+" 个知识点"],
    ["mistakes","pen","amber",summary.open+" 题待巩固"],
    ["library","book","plum",new Set(pool().map(q=>q.paper)).size+" 套卷 · "+pool().length+" 题"],
  ];
  main.innerHTML = head("奥数练习",cn[grade]+"年级") +
    `<div class="math-overview">${stats.map(([label,value,unit]) =>
      `<div><small>${label}</small><strong>${value}</strong> ${unit}</div>`).join("")}</div>
    <div class="math-focus"><section class="atlas-hero math-hero"><div>
      <p>${icon("compass")}${task.type}</p><h2>${escapeHtml(task.label)}</h2><p>${task.note}</p>
      <button class="atlas-start" data-math-task="0">${task.action} <span aria-hidden="true">→</span></button>
    </div></section>${mathWeek(summary)}</div>
    <div class="math-entries">${cards.map(([key,sym,color,note])=>
      `<button class="atlas-panel" data-go="${key}">${tile(sym,color)}<b>${mathRoutes.get(key)}</b><small>${note}</small></button>`).join("")}</div>
    <section class="math-next">${actions.slice(1).map((a,i)=>`<button class="textbtn" data-math-task="${i+1}">${escapeHtml(a.label)} · ${a.note} →</button>`).join("")}
    <div>${icon("star")} ${state.confirmedWallet?.policy==="B"?"每道原题首次答对可得难度星，每个账号每天最多 5 星。预约学习小目标可获得积分。":"原题首次答对可得 10 积分，星数与难度相同。"}
      ${navbutton("成长奖励","rewards")}</div></section>`;
  main.querySelectorAll("[data-math-task]").forEach(b => b.onclick = actions[b.dataset.mathTask].run);
}

function mathAnswer(value) {
  const fraction = /^(-?\d+)\/(\d+)$/.exec(value);
  return fraction ? `<math><mfrac><mn>${fraction[1]}</mn><mn>${fraction[2]}</mn></mfrac></math>` : escapeHtml(value);
}

function mathLetters(q) {
  // Some scans lack a complete text layer. Keep the full letter keypad in that case.
  return q.answer !== "E" && /D[．.、]/.test(q.text) && !q.text.includes("E") ? "ABCD" : "ABCDE";
}

function mathExplanation(q) {
  if (q.basic) return "";
  const key = q.answerImage ? `<details class="question-hint"><summary>原卷参考答案</summary>
    <img loading="lazy" class="questionimg" src="${escapeHtml(q.answerImage)}" alt="原卷参考答案"></details>` : "";
  const ai = lan || localServer ? `<details class="question-hint" data-explain="${escapeHtml(q.id)}">
    <summary>AI 讲解这道题</summary><div class="solution-body"></div></details>` : "";
  return key + `<details class="question-hint"><summary>解题思路</summary><p>${escapeHtml(q.explanation || q.hint || questionHint(q))}</p></details>` + ai;
}

function bindMathExplanation(root) {
  root.querySelectorAll("[data-explain]").forEach(solutionCards.bind);
}

function showMathSolution(q) {
  $("inside").innerHTML = '<h2>查看解析</h2>'+source(q)+images(q)+'<p>参考答案　'+mathAnswer(q.answer)+'</p>'+mathExplanation(q);
  bindMathExplanation($("inside"));
  $("dialog").showModal();
}

function mathGradePanel(s, items) {
  const n = s.ids.length, correct = items.filter(a=>a?.ok).length;
  const paper = byId.get(s.ids[0]).paper;
  const manual = s.mode === "paper" ? pool().filter(q=>q.paper === paper && q.answer == null) : [];
  const links = manual.map(q=>`<button class="textbtn" data-id="${escapeHtml(q.id)}">原卷第 ${q.num} 题</button>`).join(" ");
  return `<div class="feedback"><b>练习得分 ${Math.round(correct*100/n)} / 100</b>
    <p>各题等权，${n-items.filter(Boolean).length} 题未作答。可判题用时 ${formatDuration(Object.values(s.times || {}).reduce((a,b)=>a+b,0))}。</p>
    ${links ? '<details><summary>原卷自查 · '+manual.length+' 题，单独核对</summary>'+links+'</details>' : ""}</div>`;
}

function mathFilled(s) {
  return s.ids.filter(id => s.drafts?.[id]?.trim()).length;
}

function mathQuestionTools(s,q,progress) {
  const favorite = mathFavorite(q.id);
  const clock = s.mode === "challenge" ? "剩余时间" : "整卷用时";
  return `<div class="math-question-tools">
    <span>${s.mode ? "已填" : "已完成"} <b id="math-progress">${progress}</b> / ${s.ids.length}</span>
    ${s.mode ? '<span>'+clock+' <b id="exam-time"></b></span>' : ""}
    <button class="textbtn" id="math-fav" aria-pressed="${favorite}">${favorite ? "★ 已收藏" : "☆ 收藏"}</button>
    <button class="textbtn" id="math-zoom">放大题图</button></div>`;
}

let mathTimer, timedMath;
function checkpointMathTime() {
  if (!timedMath || timedMath.s !== session || session.submitted) return;
  const {s,id} = timedMath;
  if (answered(s,id)) return;
  // Hiding an idle tab must not replace another tab's newer answers with its old copy.
  const previous = mathSessionCopies.get(s);
  if (previous === JSON.stringify(s) && previous !== JSON.stringify(savedMathSession(s.key))) return;
  (s.times ||= {})[id] = Math.round(attemptClock.elapsed());
  saveMathSession(page,s);
}

function leaveMathQuestion() {
  clearInterval(mathTimer);
  timedMath = null;
}

window.addEventListener("pagehide",checkpointMathTime);
document.addEventListener("visibilitychange", () => { if (document.hidden) checkpointMathTime(); });

function bookmarkQuestion(button, id) {
  const selected = toggleMathFavorite(id);
  button.setAttribute("aria-pressed",selected);
  button.textContent = selected ? "★ 已收藏" : "☆ 收藏";
}

function mountMathQuestion(s,q,a) {
  bindMathExplanation(main);
  const exam = Boolean(s.mode), last = s.index === s.ids.length-1;
  $("math-fav").onclick = e => bookmarkQuestion(e.currentTarget,q.id);
  $("math-zoom").onclick = () => {
    $("inside").innerHTML = '<h2>放大题图</h2><div class="math-zoom" tabindex="0">'+images(q)+'</div>';
    $("dialog").showModal();
  };
  const bar = document.createElement("div");
  bar.className = "math-paging";
  bar.innerHTML = `<button class="outline" id="math-prev" ${s.index ? "" : "disabled"}>上一题</button>
    <select id="math-jump" aria-label="跳转到题目">${s.ids.map((id,i) => {
      const mark = answered(s,id) ? " ✓" : s.drafts?.[id]?.trim() ? " · 已填" : "";
      return `<option value="${i}" ${s.index===i ? "selected" : ""}>第 ${i+1} 题${mark}</option>`;
    }).join("")}</select>
    ${!a && !last ? '<button class="outline" id="math-forward">下一题</button>' : ""}
    ${exam ? '<button class="primary" id="math-handin">交卷</button>' : ""}`;
  $("practice-draft").before(bar);
  function move(index) {
    if (s !== session) return;
    checkpointMathTime();
    s.index = index;
    practice();
    main.querySelector(".practice").scrollIntoView({block:"start"});
  }
  $("math-prev").onclick = () => move(s.index-1);
  $("math-jump").onchange = e => move(Number(e.target.value));
  if ($("math-forward")) $("math-forward").onclick = () => move(s.index+1);
  if (a) {
    bar.append($("next"));
    $("next").onclick = () => move(s.index+1);
    return;
  }
  timedMath = {s,id:q.id};
  const form = $("answerform");
  const draft = s.drafts?.[q.id] || "";
  for (const field of form.querySelectorAll("[name=answer]")) {
    if (field.type==="radio") field.checked=field.value === draft;
    else field.value=draft;
  }
  form.oninput = () => {
    if (s.deadline && Date.now() >= s.deadline) return handInMath(s);
    const value = String(new FormData(form).get("answer") || "");
    (s.drafts ||= {})[q.id] = value;
    $("math-jump").selectedOptions[0].textContent = "第 "+(s.index+1)+" 题"+(value.trim()?" · 已填":"");
    checkpointMathTime();
    if (exam) {
      const filled = mathFilled(s);
      $("math-progress").textContent = filled;
      main.querySelector(".practice .track i").style.width = 100*filled/s.ids.length+"%";
    }
  };
  if (!exam) return;
  form.querySelector("button.primary").hidden = true;
  if (form.querySelector("[type=radio]")) {
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "textbtn";
    clear.textContent = "清除选择";
    clear.onclick = () => { form.reset(); form.oninput(); };
    form.append(clear);
  }
  form.onsubmit = e => {
    e.preventDefault();
    if (!last) move(s.index+1);
    else confirmMathHandIn(s);
  };
  $("math-handin").onclick = () => confirmMathHandIn(s);
  const otherMs = s.ids.reduce((total,id) => total+(id===q.id ? 0 : s.times?.[id] || 0),0);
  function tick() {
    if (s !== session) return;
    const ms = s.deadline ? s.deadline-Date.now() : otherMs+attemptClock.elapsed();
    $("exam-time").textContent = formatDuration(Math.max(0,ms));
    if (s.deadline && ms <= 0) handInMath(s);
  }
  mathTimer = setInterval(tick,500);
  tick();
}

function confirmMathHandIn(s) {
  const blank = s.ids.length - mathFilled(s);
  $("inside").innerHTML = '<h2>确认交卷？</h2><p class="sectiongap">' +
    (blank ? '还有 '+blank+' 道题未作答，空题按零分计算。' : '已填写全部题目。') +
    '交卷后可查看成绩和解析。</p><div class="math-tools"><button id="math-continue" class="outline">继续检查</button>' +
    '<button class="primary" id="math-confirm">确认交卷</button></div>';
  $("math-continue").onclick = () => $("dialog").close();
  $("math-confirm").onclick = () => handInMath(s);
  $("dialog").showModal();
}

async function handInMath(s) {
  const commit = () => {
    if (s !== session || s.submitted) return;
    if ($("dialog").open) $("dialog").close();
    state = {...state,...read()};
    if (refreshMathSession()) { render(); return; }
    checkpointMathTime();
    attemptClock.finish();
    s.submitted = true;
    s.day = dayKey();
    s.at = new Date().toISOString();
    s.index = -1;
    s.drafts ||= {};
    for (const id of s.ids) {
      const value = s.drafts[id]?.trim();
      if (!value || answered(s,id)) continue;
      s.drafts[id] = value;
      state.logs.push(buildAttempt(byId.get(id),value,1,s.times?.[id] || 0,{day:s.day,at:s.at}));
    }
    scoreAttempts(state.logs);
    // The service creates the matching immutable attempts in the same transaction.
    saveMathSession(page,s);
    save();
    render();
    main.scrollIntoView({block:"start"});
  };
  if (navigator.locks) await navigator.locks.request("atlas-answer",commit);
  else commit();
}
