"use strict";
const $ = (id) => document.getElementById(id);
const main = $("main");
const bank = window.BANK || [];
const byId = new Map(bank.map((q) => [q.id, q]));
const cn = "零一二三四五六七八";
const topics = [
  "计算巧解",
  "几何图形",
  "计数与组合",
  "数论规律",
  "逻辑推理",
  "应用问题",
];
const symbols = {
  home: "M3 10 12 3l9 7v10h-6v-6H9v6H3z",
  book: "M3 4q5-2 9 1 5-3 9-1v15q-5-2-9 1-5-3-9-1z M12 5v15",
  target: "M20 10a8 8 0 1 1-6-6 M16 10a4 4 0 1 1-3-2 M12 12l9-9 M17 3h4v4",
  chart: "M3 3v17h18 M7 15v-4 M12 15V7 M17 15V9",
  award:
    "M6 3h12v5a6 6 0 0 1-12 0z M6 5H3v3q0 4 5 4 M18 5h3v3q0 4-5 4 M12 14v5 M8 21h8",
  star: "m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
  fire: "M13 2q2 6-2 8 4 0 5-4 8 10 1 15-8 5-12-3-2-5 3-10 0 5 3 5 3-5 2-11z",
  calendar: "M3 6h18v15H3z M7 3v6 M17 3v6 M3 11h18",
  pen: "m4 15 12-12 5 5L9 20l-6 1z M13 6l5 5",
  calc: "M5 2h14v20H5z M8 6h8 M8 11h2 M14 11h2 M8 15h2 M14 15h2",
  shape: "m12 3 10 17H2z M12 3v17",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  compass: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M15 8l-2 6-5 2 2-6z",
};
const icon = (name) =>
  '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><path d="' +
  symbols[name] +
  '"/></svg>';
const tile = (name, color) =>
  '<span class="tileicon ' + color + '">' + icon(name) + "</span>";
const navs = [
  ["overview", "home", "学习总览"],
  ["basic", "calc", "基础练习"],
  ["daily", "pen", "每日练习"],
  ["topics", "target", "专项练习"],
  ["mistakes", "book", "错题集"],
  ["library", "book", "原题题库"],
  ["report", "chart", "学习报告"],
  ["rewards", "award", "成长奖励"],
];
const ice = ["calc", "shape", "grid", "compass", "target", "book"],
  colors = ["mint", "sky", "amber", "plum"];
const escapeHtml = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function dayKey(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
function read() {
  try {
    return JSON.parse(localStorage.getItem(cacheKey)) || {};
  } catch {
    return {};
  }
}
let state = read(),
  grade = Number(state.grade) || 3,
  page = "overview",
  session = null,
  filter = "",
  reportBusy = false;
state.logs ||= [];
state.plans ||= {};
state.reports ||= {};
function save() {
  localStorage.setItem(cacheKey, JSON.stringify(state));
}
const pool = () => bank.filter((q) => q.grade === grade);
const logs = () => state.logs.filter((a) => a.grade === grade);
function stats() {
  const a = logs(),
    correct = a.filter((x) => x.ok),
    unique = new Set(correct.map((x) => x.id));
  return {
    n: a.length,
    rate: a.length ? Math.round((100 * correct.length) / a.length) : 0,
    ...walletFor(a, state.exchanges?.[grade]),
    unique: unique.size,
  };
}
function ranked() {
  return topics
    .map((name) => {
      const l = logs().filter(a => {
        const q=questionById(a.id);
        const topic=q?.basic && q.topic!=="应用题" ? "计算巧解" : q?.topic;
        return topic===name;
      });
      return { name, n: l.length, miss: l.filter((a) => !a.ok).length };
    })
    .sort(
      (a, b) => b.miss / (b.n || 1) - a.miss / (a.n || 1) || b.miss - a.miss,
    );
}
function ordered(list, seed) {
  let v = 2166136261;
  for (const ch of seed) v = Math.imul(v ^ ch.charCodeAt(0), 16777619);
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
    let j = v % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
function earnedStars(entry) {
  return entry?.stars ?? (entry?.gain > 0 ? questionById(entry.id)?.difficulty || 0 : 0);
}
function difficulty(q) {
  if(q.basic) return '<span class="difficulty">难度 0 星</span>';
  const n = q.difficulty;
  return '<span class="difficulty" title="同年级题目相对难度，按题干特征和竞赛题序估算">难度 ' +
    '<span aria-hidden="true">' + "★".repeat(n) + "☆".repeat(5-n) +
    '</span><span class="sr-only">' + n + ' 星，共 5 星</span></span>';
}
const dailyTarget = () => state.dailyTargets?.[grade] || 5;
const editTarget = '<button type="button" class="outline target-edit" data-target>调整每日题量</button>';
function daily() {
  const key = grade + "-" + dayKey(), sessionKey = "daily-" + key;
  const previous = state.plans[key] || [];
  const completed = logs().filter(a => a.key === sessionKey).map(a => a.id);
  const candidates = ordered(pool().filter(q => q.answer != null), key).map(q => q.id);
  const due = mistakeBook().filter(entry => entry.due <= dayKey() && !questionById(entry.id)?.basic).map(entry => entry.id);
  const sequence = [...new Set([...previous, ...completed, ...due, ...candidates])];
  const kept = new Set(completed);
  for (const id of sequence) {
    if (kept.size >= dailyTarget()) break;
    kept.add(id);
  }
  const ids = sequence.filter(id => kept.has(id));
  if (ids.length !== previous.length || ids.some((id,i) => id !== previous[i])) {
    state.plans[key] = ids;
    queueRow("plan:" + key, ids);
    save();
  }
  return {ids, key: sessionKey, title:"每日练习"};
}
function editDailyTarget() {
  const max = pool().filter(q => q.answer != null).length;
  $("inside").innerHTML = '<h2>调整每日题量</h2><p class="meta">按年级保存，今天已完成的题会保留。</p>' +
    '<form id="target-form"><label for="target-count">' + cn[grade] + '年级每日题数（1–' + max + '）</label>' +
    '<input id="target-count" type="number" required step="1" min="1" max="' + max + '" value="' +
    dailyTarget() + '"><button class="primary">保存题量</button></form>';
  $("dialog").showModal();
  $("target-form").onsubmit = e => {
    e.preventDefault();
    const value = $("target-count").valueAsNumber;
    state = read();
    state.dailyTargets ||= {};
    state.dailyTargets[grade] = value;
    queueRow("target:" + grade, value);
    save();
    $("dialog").close();
    go(page);
  };
}

function go(next) {
  page = next;
  session = null;
  filter = "";
  render();
  window.scrollTo(0, 0);
}
function head(title, sub = "") {
  return (
    '<div class="intro"><div><h1>' +
    title +
    '</h1><p class="meta">' +
    sub +
    '</p></div><span class="date">' +
    icon("calendar") +
    new Date().toLocaleDateString("zh-CN", {
      month: "long",
      day: "numeric",
      weekday: "long",
    }) +
    "</span></div>"
  );
}
function navbutton(label, target) {
  return (
    '<button class="textbtn" data-go="' + target + '">' + label + "</button>"
  );
}
function render() {
  updateProfileAvatar();
  if (!session && page !== "daily") {
    attemptClock.leave();
    sessionStorage.removeItem((cloud ? practiceKey() : "atlas-current-practice"));
  }
  $("nav").innerHTML = navs
    .map(
      ([key, sym, name]) =>
        '<button class="nav ' +
        (key === page ? "active" : "") +
        '" ' +
        (key === page ? 'aria-current="page"' : "") +
        ' data-go="' +
        key +
        '">' +
        icon(sym) +
        name +
        "</button>",
    )
    .join("");
  $("place").textContent = navs.find((n) => n[0] === page)[2];
  $("grade").value = grade;
  if (session) {
    practice();
    return;
  }
  if (page === "daily") {
    session = daily();
    practice();
    return;
  }
  if (page === "basic") foundationPage();
  if (page === "overview") overview();
  if (page === "topics") topicPage();
  if (page === "mistakes") mistakePage();
  if (page === "library") library();
  if (page === "report") reportPage();
  if (page === "rewards") rewardPage();
}
function statCards() {
  const s = stats();
  return (
    '<div class="stats">' +
    [
      ["star", "amber", "累计获星", s.stars, "星"],
      ["award", "mint", "累计积分", s.points, "分"],
      ["book", "mint", "完成练习", s.n, "题次"],
      ["target", "sky", "答题正确率", s.rate, "%"],
      ["fire", "plum", "学习天数", s.days, "天"],
    ]
      .map(
        ([i, c, l, v, u]) =>
          '<div class="stat"><div class="label">' +
          tile(i, c) +
          l +
          "</div><strong>" +
          v +
          "</strong><small>" +
          u +
          "</small></div>",
      )
      .join("") +
    "</div>"
  );
}
function topicRow(t) {
  const i = topics.indexOf(t.name);
  return (
    '<div class="topicrow">' +
    tile(ice[i], colors[i % 4]) +
    "<div><b>" +
    t.name +
    "</b><small>" +
    (t.n ? "已练 " + t.n + " 题次 · 答错 " + t.miss + " 次" : "尚未练习") +
    '</small></div><button class="textbtn end" data-topic="' +
    t.name +
    '">去练习</button></div>'
  );
}
function week() {
  const today = new Date(),
    m = new Date(today);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return (
    '<div class="week">' +
    Array.from({ length: 7 }, (_, i) => {
      const d = new Date(m);
      d.setDate(m.getDate() + i);
      let k = dayKey(d);
      return (
        "<div><small>周" +
        "一二三四五六日"[i] +
        '</small><span class="day ' +
        (k === dayKey() ? "today " : "") +
        (logs().some((a) => a.day === k) ? "done" : "") +
        '">' +
        d.getDate() +
        "</span></div>"
      );
    }).join("") +
    "</div>"
  );
}
function overview() {
  const s = stats(),
    d = daily(),
    done = d.ids.filter((id) => answered(d, id)).length,
    next = growthRules["称号"].find(([,m,n]) => s[m] < n);
  main.innerHTML =
    head("学习总览", cn[grade] + "年级 · 我的奥数练习室") +
    '<section class="hero"><canvas id="sky" aria-hidden="true"></canvas><div class="herocopy"><span class="eyebrow">DAILY CHALLENGE</span><h2>每日奥数挑战</h2><p>' +
    cn[grade] +
    "年级精选真题 · 每日 " +
    d.ids.length +
    ' 题 · 答对积星</p><button class="gold" data-go="daily">' +
    (done === d.ids.length && done
      ? "查看今日成果"
      : done
        ? "继续今日练习"
        : "开始今日练习") +
    '</button> ' + editTarget + '</div></section><div class="sectionhead"><h2>学习概况</h2><small class="muted">本年级累计</small></div>' +
    statCards() +
    '<div class="cols"><section class="card"><div class="cardtop"><h2>专项练习</h2>' +
    navbutton("全部专项", "topics") +
    "</div>" +
    ranked().slice(0, 3).map(topicRow).join("") +
    '</section><section class="card"><div class="cardtop"><h2>学习足迹</h2>' +
    icon("calendar") +
    "</div>" +
    week() +
    '<div class="row"><b>' +
    activeTitle(s) +
    '</b><span class="chip">' +
    s.points +
    ' 积分</span></div><div class="track"><i style="width:' +
    (next ? 100 * s[next[1]] / next[2] : 100) +
    '%"></i></div><small class="muted">' +
    (next
      ? growthLabels[next[1]] + "达到 " + next[2] + "，解锁「" + next[0] + "」"
      : "已解锁全部称号") +
    "</small></section></div>";
  const dueCount = reviewPlan().ids.length;
  if (dueCount) main.querySelector(".hero").insertAdjacentHTML("afterend",
    '<div class="card row sectiongap"><b>今日有 ' + dueCount + ' 道错题待复习</b>' + navbutton("查看错题集","mistakes") + '</div>');
  paintSky();
}
function topicPage() {
  main.innerHTML =
    head("专项练习", "根据本年级的答题记录，优先练习失分较多的知识点。") +
    '<div class="topicgrid">' +
    ranked()
      .map((t) => {
        const i = topics.indexOf(t.name),
          n = pool().filter(
            (q) => q.topic === t.name && q.answer != null,
          ).length;
        return (
          '<section class="topic">' +
          tile(ice[i], colors[i % 4]) +
          "<h2>" +
          t.name +
          '</h2><p class="meta">' +
          n +
          " 道可练原题 · " +
          (t.n
            ? "正确率 " + Math.round((1 - t.miss / t.n) * 100) + "%"
            : "尚未练习") +
          '</p><button class="soft" data-topic="' +
          t.name +
          '" ' +
          (!n ? "disabled" : "") +
          ">开始专项</button></section>"
        );
      })
      .join("") +
    "</div>";
}
function special(topic) {
  const history = new Map(logs().map((a) => [a.id, a.ok]));
  const list = ordered(
    pool().filter((q) => q.topic === topic && q.answer != null),
    String(Date.now()),
  );
  const priority = (q) =>
    history.get(q.id) === false ? 0 : history.has(q.id) ? 2 : 1;
  list.sort((a, b) => priority(a) - priority(b));
  page = "topics";
  session = {
    ids: list.slice(0, 5).map((q) => q.id),
    key: "topic-" + crypto.randomUUID(),
    title: topic + "专项",
  };
  render();
}
function images(q) {
  if(q.basic) return '<p class="sectiongap"><strong>' + escapeHtml(q.text) + '</strong></p>';
  return q.images
    .map(
      (src, i) =>
        '<img class="questionimg" src="' +
        escapeHtml(src) +
        '" alt="' +
        escapeHtml(i === 0 ? q.text || "原卷题面" : "题面续页") +
        '">',
    )
    .join("");
}
function source(q) {
  if(q.basic) return "基础练习 · "+cn[q.grade]+"年级 · "+q.day+" · 第 "+q.num+" 题";
  const href = "papers/" + encodeURIComponent(q.paper + ".pdf") + "#page=" + q.page;
  return '<a class="paper-link" href="' + escapeHtml(href) +
    '" target="_blank" rel="noopener" title="在新标签页打开原卷 PDF"><span class="source-label">题目来源</span> ' +
    escapeHtml(q.source) + " · " + cn[q.grade] + "年级 · " +
    escapeHtml(q.paper) + " · 原卷第 " + q.page + " 页，第 " + q.num + " 题</a>";
}
function historyButton(key, id, label = "回看作答") {
  return '<button type="button" class="textbtn" data-history-key="' + escapeHtml(key) +
    '" data-history-id="' + escapeHtml(id) + '">' + label + '</button>';
}
function showPastAnswers(key, id) {
  const q = questionById(id);
  const records = attemptsFor({key}, id).sort((a,b) => (a.tryNo || 1) - (b.tryNo || 1));
  if (!q || !records.length) return;
  const current = session;
  const activeId = current?.ids[current.index];
  const resumeClock = activeId && !answered(current, activeId);
  if (resumeClock) attemptClock.leave();
  $("inside").innerHTML = '<h2>回看作答</h2><p class="meta">' + source(q) + '</p>' +
    images(q) + '<h3>我的答案</h3><ol>' +
    records.map(a => '<li><b style="white-space:pre-wrap;overflow-wrap:anywhere">' +
      escapeHtml(a.input ?? "未记录") + '</b>　' + (a.ok ? "正确" : "错误") +
      ' · ' + formatDuration(a.durationMs) + '</li>').join("") + '</ol>' +
    (answered({key}, id) ? '<p>参考答案：' + escapeHtml(q.answer) + '</p>' : '');
  if (resumeClock) $("dialog").addEventListener("close", () => {
    if (session !== current || current.ids[current.index] !== activeId || answered(current, activeId)) return;
    const next = attemptsFor(current, activeId).length + 1;
    attemptClock.start(next === 1 ? current.key : current.key + ":try" + next, activeId);
  }, {once:true});
  $("dialog").showModal();
}
function groupHistory(s) {
  const buttons = s.ids.flatMap((id, i) => attemptsFor(s,id).length
    ? [historyButton(s.key, id, "第 " + (i + 1) + " 题")] : []);
  return buttons.length ? '<details class="sectiongap"><summary>回看已答题（' +
    buttons.length + '）</summary>' + buttons.join(" ") + '</details>' : '';
}
let lastPracticeKey;
function answerForm(q) {
  let control = '<input id="answer" name="answer" maxlength="150" aria-label="你的答案" placeholder="输入答案，分数可用 a/b" required autocomplete="off">';
  if ([">", "<", "="].includes(norm(q.answer))) {
    const choices = [[">","大于"], ["<","小于"], ["=","等于"]];
    control = '<fieldset class="symbol-choices"><legend>选择比较符号</legend>' +
      choices.map(([symbol, name]) => '<label><input type="radio" name="answer" required aria-label="' +
        name + '" value="' + escapeHtml(symbol) + '"><span>' + escapeHtml(symbol) + '</span></label>').join("") +
      '</fieldset>';
  }
  return '<form id="answerform">' + control + '<button class="primary">提交答案</button></form>';
}
function practice() {
  const s = session;
  const n = s.ids.length;
  if (owner && lastPracticeKey !== s.key) {
    lastPracticeKey = s.key;
    if (state.grade !== grade) { state.grade = grade; queueRow("grade",grade); }
    state.resume = {grade,page,session:{ids:s.ids,key:s.key,title:s.title}};
    queueRow("resume",state.resume);
    save();
  }
  sessionStorage.setItem((cloud ? practiceKey() : "atlas-current-practice"), JSON.stringify({grade, page, session:s}));
  const idx = s.index ?? s.ids.findIndex((id) => !answered(s, id));
  if (idx < 0 || idx >= n) {
    attemptClock.leave();
    const items = s.ids.map(id => {
      const result = answered(s, id);
      if (!result) return result;
      const timed = attemptsFor(s,id).filter(a => Number.isFinite(a.durationMs));
      return {...result, durationMs: timed.length ? timed.reduce((sum,a) => sum+a.durationMs,0) : undefined};
    });
    const timed = items.filter(a => Number.isFinite(a?.durationMs));
    const timeSummary = timed.length ? "已计时 " + timed.length + " 题，合计 " +
      formatDuration(timed.reduce((sum,a) => sum + a.durationMs, 0)) + "。" : "";
    main.innerHTML =
      head(escapeHtml(s.title)) +
      '<section class="card practice"><h2>' +
      (!n ? "暂无可练题目" : "本组练习已完成") +
      '</h2><p class="sectiongap">共 ' +
      n +
      " 题，答对 " +
      items.filter((a) => a?.ok).length +
      " 题，获得 " +
      items.reduce((sum, a) => sum + (a?.gain || 0), 0) +
      " 积分、" + items.reduce((sum, a) => sum + earnedStars(a), 0) + " 颗星。" + timeSummary + "</p>" +
      (page === "daily" ? editTarget : "") +
      items
        .map(
          (a, i) =>
            '<div class="topicrow"><b>第 ' +
            (i + 1) +
            " 题</b><span>" +
            questionById(s.ids[i]).topic + ' ' + difficulty(questionById(s.ids[i])) + '<small>' + source(questionById(s.ids[i])) + '</small>' +
            '</span><span class="end">' +
            (a?.ok ? "正确" : "待巩固") + historyButton(s.key,s.ids[i]) + "<small>用时 " + formatDuration(a?.durationMs) + "</small>" +
            "</span></div>",
        )
        .join("") +
      '<button class="primary sectiongap" data-go="report">查看学习报告</button></section>';
    return;
  }
  s.index = idx;
  const q = questionById(s.ids[idx]),
    a = answered(s, q.id);
  const tries = attemptsFor(s,q.id);
  const nextTry = tries.length + 1;
  main.innerHTML =
    head(escapeHtml(s.title), cn[grade] + "年级") +
    (page === "daily" ? editTarget : "") +
    '<article class="card practice"><div class="cardtop"><span class="chip">' +
    q.topic +
    "</span>" + difficulty(q) + "<b>第 " +
    (idx + 1) +
    " / " +
    n +
    ' 题</b></div><div class="track"><i style="width:' +
    (idx / n) * 100 +
    '%"></i></div><p class="meta">' +
    source(q) +
    "</p>" +
    '<div class="time-line">本次作答用时 <b id="attempt-time">' + formatDuration(a?.durationMs ?? (a ? undefined : 0)) + '</b></div>' +
    groupHistory(s) + images(q) +
    (!a ? '<p class="meta">第 ' + nextTry + ' / ' + TRY_LIMIT + ' 次作答</p>' : '') +
    (!a && tries.length ? '<div class="feedback wrong" role="status">上次填写「' +
      escapeHtml(tries.at(-1).input) + '」，还可以再试 ' + (TRY_LIMIT - tries.length) +
      ' 次。此题已加入错题集。</div>' : '') +
    (!a ? '<details class="question-hint"><summary>查看解题提示</summary><p>' +
      escapeHtml(q.hint || questionHint(q)) + '</p></details>' : '') +
    (a
      ? '<div role="status" class="feedback ' +
        (a.ok ? "" : "wrong") +
        '"><b>' +
        (a.ok ? "答对了！" : "这道题还可以再练练") +
        "</b><p>你的答案：" +
        escapeHtml(a.input) +
        (a.tryNo ? "　已作答 " + a.tryNo + " 次" : "") +
        "　参考答案：" +
        escapeHtml(q.answer) +
        "　+" +
        a.gain +
        ' 积分 · +' + earnedStars(a) + ' 颗星</p></div><button class="primary" id="next">' +
        (idx === n - 1 ? "查看本组成果" : "下一题") +
        "</button>"
      : answerForm(q)) +
    "</article>";
  if (a) attemptClock.leave();
  else attemptClock.start(nextTry === 1 ? s.key : s.key + ":try" + nextTry, q.id);
  if (a)
    $("next").onclick = () => {
      s.index++;
      practice();
    };
  else
    $("answerform").onsubmit = (e) => {
      e.preventDefault();
      submit(q, new FormData(e.currentTarget).get("answer"), nextTry);
    };
}
function norm(v) {
  return String(v)
    .normalize("NFKC")
    .trim()
    .replace(/\s/g, "")
    .replace(/[−–]/g, "-")
    .replace(/⁄/g, "/")
    .toUpperCase();
}
function fraction(v) {
  const parts = v.match(/^([+-]?)(\d+)(?:\.(\d+))?(?:\/(\d+)|(%))?$/);
  if (!parts || Number(parts[4]) === 0) return null;
  const decimals = parts[3] || "";
  return [
    BigInt(parts[2] + decimals) * (parts[1] === "-" ? -1n : 1n),
    10n ** BigInt(decimals.length) * BigInt(parts[4] || (parts[5] ? 100 : 1)),
  ];
}
function matches(a, b) {
  const x = norm(a),
    y = norm(b);
  if (x === y) return true;
  if (y.includes("或"))
    return (
      y.split("或").includes(x) ||
      x
        .split(/[或、,]/)
        .sort()
        .join("或") === y.split("或").sort().join("或")
    );
  const u = fraction(x),
    v = fraction(y);
  return Boolean(u && v && u[0] * v[1] === v[0] * u[1]);
}
async function submit(q, input, expectedTry) {
  if (!input.trim()) return;
  const active = session;
  const record = () => {
    if (session !== active) return;
    state = read();
    const tryNo = attemptsFor(session, q.id).length + 1;
    if (answered(session, q.id) || tryNo !== expectedTry || tryNo > TRY_LIMIT) return practice();
    const basicSlot = q.basic ? basicSlotFor(q) : 0;
    if (q.basic && (!basicSlot || (page==="basic" && q.day!==dayKey()))) return go("basic");
    const ok = matches(input, q.answer);
    const gain = ok && !logs().some((x) => x.id === q.id && x.ok) ? (q.basic ? 1 : 10) : 0;
    state.logs.push({
      id: q.id,
      tryNo,
      ...(q.basic ? {basicSlot} : {}),
      grade,
      day: dayKey(),
      key: session.key,
      ok,
      input,
      gain,
      stars: gain ? q.difficulty : 0,
      durationMs: attemptClock.finish(),
    });
    queueRow(attemptName(state.logs.at(-1)), state.logs.at(-1));
    save();
    practice();
  };
  if (navigator.locks) await navigator.locks.request("atlas-answer", record);
  else record();
}
function library() {
  const p = pool(),
    sources = [...new Set(p.map((q) => q.source))];
  main.innerHTML =
    head(
      "原题题库",
      cn[grade] +
        "年级 · " +
        sources.length +
        " 套题 · " +
        p.length +
        " 道原题",
    ) +
    '<section class="card"><div class="cardtop"><h2>按试卷浏览</h2><select id="paper" aria-label="筛选试卷"><option value="">全部试卷</option>' +
    sources.map((x) => "<option>" + escapeHtml(x) + "</option>").join("") +
    '</select></div><div class="banklist">' +
    p
      .filter((q) => !filter || q.source === filter)
      .map(
        (q) =>
          '<div class="bankrow">' + source(q) +
          '<button data-id="' + escapeHtml(q.id) + '"><span class="chip">' +
          q.topic + '</span> ' + difficulty(q) + '<small class="muted">　' +
          (q.answer == null ? "原卷自查" : "可判题") +
          '</small><span class="bankexcerpt">' +
          escapeHtml(q.text.slice(0, 85) || "查看题目") +
          "</span></button></div>",
      )
      .join("") +
    "</div></section>";
  $("paper").value = filter;
  $("paper").onchange = (e) => {
    filter = e.target.value;
    library();
  };
}
function inspect(q) {
  $("inside").innerHTML = difficulty(q) +
    '<p class="meta">' +
    source(q) +
    "</p>" +
    images(q) +
    (q.answer != null
      ? '<button class="primary" id="tryone">练习此题</button>'
      : q.answerImage
        ? '<details><summary>查看原卷参考答案</summary><img class="questionimg" src="' +
          escapeHtml(q.answerImage) +
          '" alt="原卷参考答案"></details>'
        : '<p class="meta">此题供原卷自查。</p>');
  $("dialog").showModal();
  if ($("tryone"))
    $("tryone").onclick = () => {
      $("dialog").close();
      session = {
        ids: [q.id],
        key: "single-" + crypto.randomUUID(),
        title: "原题练习",
      };
      render();
    };
}
function rewardPage() {
  const s = stats();
  main.innerHTML = head("成长奖励", "每解锁一个里程碑或称号，自动获得 5 颗星。") +
    '<div class="stats reward-totals" aria-label="当前年级学习统计">'+
    '<div class="stat"><small>当前积分</small><strong>'+s.available+'</strong><small>分</small></div>'+
    '<div class="stat"><small>可用星星</small><strong id="available-stars">'+stickerWallet(ownedStickers(),grade).balance+'</strong><small>颗</small></div>'+
    '<div class="stat"><small>学习天数</small><strong>'+s.days+'</strong><small>天</small></div></div>'+
    growthPanel(s) + '<section id="recent-stickers" class="card sectiongap" hidden></section>' +
    '<div id="reward-browser"></div>';
  $("exchange-one").onclick = exchangeOne;
  mountRewardBrowser();
}
const localServer = ["127.0.0.1", "localhost"].includes(location.hostname);
function reportPage() {
  const s = stats(),
    r = state.reports[grade],
    rank = ranked(),
    weak = rank.filter((t) => t.miss > 0);
  main.innerHTML =
    head("学习报告", "依据本年级的实际作答记录更新。") +
    statCards() +
    '<div class="cols"><section class="card"><div class="cardtop"><h2>AI 学习报告</h2><span class="chip">' +
    (r ? "已生成" : "待生成") +
    '</span></div><p class="report" id="reporttext"></p><p class="meta sectiongap" id="reportnote"></p><button class="primary sectiongap" id="generate" ' +
    (!s.n || reportBusy ? "disabled" : "") +
    ">" +
    (reportBusy ? "正在生成…" : r ? "更新 AI 报告" : "生成 AI 报告") +
    '</button></section><section class="card"><h2>建议巩固</h2>' +
    (weak.length
      ? weak.map(topicRow).join("")
      : '<p class="empty">' +
        (s.n
          ? "目前的记录中还没有错题。"
          : "完成练习后，这里会列出需要巩固的知识点。") +
        "</p>") +
    navbutton("进入专项练习", "topics") +
    "</section></div>";
  if (logs().length) {
    const rows = logs().slice().reverse().map(a => {
      const q = questionById(a.id);
      if (!q) return "";
      return '<div class="topicrow"><span>' + source(q) + '<small>' + escapeHtml(a.day) +
        ' · ' + (a.ok ? '答对' : '答错') + ' · 输入：' + escapeHtml(a.input ?? '未记录') +
        '</small>' + historyButton(a.key,a.id) + '</span><b class="end">' +
        formatDuration(a.durationMs) + '</b></div>';
    });
    main.insertAdjacentHTML("beforeend", '<details class="card sectiongap"><summary>作答与用时记录（' +
      rows.length + ' 次作答）</summary><div class="time-history">' + rows.join("") + '</div></details>');
  }
  $("reporttext").textContent =
    r?.text ||
    (s.n
      ? "已有 " + s.n + " 次作答可供分析。"
      : "先完成一道练习，即可根据答题记录生成报告。");
  $("reportnote").textContent =
    (r ? "报告基于 " + r.n + " 次作答。 " : "") +
    (localServer
      ? "使用本机 AI 服务生成。"
      : "使用浏览器 WebGPU 在本机生成，首次需要下载约 500 MB 的模型。");
  $("generate").onclick = generateReport;
}
let enginePromise;
async function generateReport() {
  if (reportBusy) return;
  const g = grade,
    s = stats(),
    data = ranked()
      .filter((t) => t.n)
      .map((t) => ({ topic: t.name, total: t.n, wrong: t.miss }));
  if (!data.length) return;
  reportBusy = true;
  reportPage();
  const status = (t) => {
    if (page === "report" && grade === g && $("reportnote"))
      $("reportnote").textContent = t;
  };
  try {
    let text;
    if (localServer) {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grade: g, topics: data }),
      });
      if (!res.ok)
        throw Error("本机 AI 服务未能生成报告，请检查 Codex 登录状态后重试。");
      text = (await res.json()).text;
    } else {
      if (!navigator.gpu)
        throw Error(
          "此浏览器未提供 WebGPU。可用支持 WebGPU 的浏览器，或打开项目的本机版生成报告。",
        );
      if (!enginePromise) {
        status("正在载入浏览器 AI 模型…");
        enginePromise = import("https://esm.run/@mlc-ai/web-llm@0.2.80")
          .then((m) =>
            m.CreateMLCEngine("Qwen2.5-0.5B-Instruct-q4f32_1-MLC", {
              initProgressCallback: (p) =>
                status("正在加载模型 · " + Math.round(p.progress * 100) + "%"),
            }),
          )
          .catch((e) => {
            enginePromise = null;
            throw e;
          });
      }
      const engine = await enginePromise;
      status("正在分析答题记录…");
      const result = await engine.chat.completions.create({
        messages: [
          {
            role: "system",
            content:
              "你是一名中文奥数老师。只根据给出的年级、知识点作答次数和错题次数，写一段简短的学习反馈，再给出两步具体练习方法。不要推测学生的性格或错因。用简体中文。",
          },
          { role: "user", content: JSON.stringify({ grade: g, topics: data }) },
        ],
        max_tokens: 380,
        temperature: 0.3,
      });
      text = result.choices[0].message.content;
    }
    if (!text?.trim()) throw Error("模型返回了空报告，请重试。");
    state.reports[g] = { text, n: s.n };
    save();
    reportBusy = false;
    if (page === "report") reportPage();
  } catch (e) {
    reportBusy = false;
    if (page === "report") {
      reportPage();
      status(e.message || "生成失败，请重试。");
    }
  }
}
$("grade").innerHTML = Array.from(
  { length: 8 },
  (_, i) => '<option value="' + (i + 1) + '">' + cn[i + 1] + "年级</option>",
).join("");
$("grade").onchange = (e) => {
  grade = Number(e.target.value);
  state.grade = grade;
  queueRow("grade",grade);
  save();
  go(page);
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.hasAttribute("data-target")) editDailyTarget();
  if (b.dataset.go) go(b.dataset.go);
  if (b.dataset.topic) special(b.dataset.topic);
  if (b.dataset.historyKey) showPastAnswers(b.dataset.historyKey,b.dataset.historyId);
  if (b.dataset.id) inspect(questionById(b.dataset.id));
  if (b.classList.contains("close")) $("dialog").close();
});
window.addEventListener("storage", (e) => {
  if (cacheKey && e.key === cacheKey) {
    state = read();
    if (page === "daily") session = null;
    render();
  }
});
// Resume the open practice after a reload, including topic sets and individual questions.
function startApp() {
const savedPractice = JSON.parse(sessionStorage.getItem((cloud ? practiceKey() : "atlas-current-practice")) || "null");
const continuation = cloud ? state.resume || savedPractice : savedPractice;
if (continuation?.grade === grade && continuation.session?.ids.every(id => questionById(id))) {
  page = continuation.page;
  session = {...continuation.session};
  lastPracticeKey = session.key;
  if (page === "daily") session = daily();
  if (page === "basic" && session.key!==basicPlan().key) session=basicPlan();
}
render();
}
launch();
