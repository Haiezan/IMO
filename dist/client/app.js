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
  chat: "M3 4h18v13H9l-6 4z M7 9h10 M7 12h7",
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
  ["overview", "home", "成长中心"],
  ...(lan ? [["tasks", "calendar", "家庭打卡"]] : []),
  ["basic", "calc", "基础练习"],
  ...(lan ? [["chinese", "book", "语文练习"]] : []),
  ...(lan ? [["english", "chat", "英语练习"]] : !cloud ? [["oral", "chat", "英语口语"]] : []),
  ["math", "shape", "奥数练习"],
  ["report", "chart", "学习报告"],
  ["rewards", "award", "成长奖励"],
  ...(lan ? [["games", "compass", "游戏乐园"]] : []),
  ["profile","chart","我的档案"],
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
    const saved = JSON.parse(localStorage.getItem(cacheKey)) || {};
    if (!saved.reviewRewards && saved.logs) {
      scoreAttempts(saved.logs);
      saved.reviewRewards = true;
    }
    return saved;
  } catch {
    return {};
  }
}
let state = read(),
  grade = Number(state.grade) || 3,
  page = "overview",
  session = null,
  reportBusy = false;
state.logs ||= [];
state.plans ||= {};
state.reports ||= {};
function save() {
  localStorage.setItem(cacheKey, JSON.stringify(state));
  updateHeaderWallet();
}
function updateHeaderWallet() {
  const s = stats();
  const confirmed = state.confirmedWallet?.accountScope ? state.confirmedWallet : null;
  $("header-points").textContent = confirmed?.points ?? s.available;
  $("header-stars").textContent = confirmed?.stars ?? stickerWallet(ownedStickers(),grade,s).balance;
  const extraDays = [...(state.englishStudy?.days || []), ...(state.chineseStudy?.days || [])];
  $("header-days").textContent = extraDays.length ? new Set([...state.logs.map(a=>a.day),...extraDays]).size : s.days;
  $("header-days").parentNode.title = "账号各年级练习天数（同日只算一次）";
  $("header-wallet").hidden = false;
}
const pool = () => bank.filter((q) => q.grade === grade);
const logs = () => state.logs.filter((a) => a.grade === grade);
function stats() {
  const a = logs(),
    correct = a.filter((x) => x.ok),
    unique = new Set(correct.map((x) => x.id)),
    wallet = accountWalletFrom(state);
  return {
    n: a.length,
    rate: Math.round(100 * correct.length / Math.max(1,a.filter(x=>!x.inkPending).length)),
    ...wallet,
    unique: unique.size,
  };
}
function reportTopic(q) {
  if (q?.subject) return subjectNames[q.subject]+' · '+q.topic;
  if (q?.basic) return q.topic === "应用题" ? "应用问题" : "计算巧解";
  return q?.topic;
}
function ranked() {
  return topics
    .map((name) => {
      const l = logs().filter(a => {
        const q=questionById(a.id);
        const topic=reportTopic(q);
        return topic===name;
      });
      return { name, n: l.filter(a=>!a.inkPending).length, miss: l.filter((a) => !a.ok && !a.inkPending).length };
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
const editTarget = '<button type="button" class="outline target-edit" data-target><svg class="action-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg#edit"/></svg>调整每日题量</button>';
function daily() {
  const key = grade + "-" + dayKey(), sessionKey = "daily-" + key;
  const previous = state.plans[key] || [];
  const completed = logs().filter(a => a.key === sessionKey).map(a => a.id);
  const extra = previous.length < dailyTarget() ? mathDailyCandidates(key) : [];
  const sequence = [...new Set([...previous, ...completed, ...extra])];
  const kept = new Set(completed);
  if (previous.length > dailyTarget()) {
    const drafts = savedMathSession(sessionKey)?.drafts;
    for (const id of previous) if (drafts?.[id]?.trim()) kept.add(id);
  }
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
  $("inside").innerHTML = '<h2>调整每日题量</h2><p class="meta">按年级保存，今天已提交或已填写答案的题会保留。</p>' +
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

const pageScroll = new Map();
function legacyRewardSection(route) {
  return lan && ({shop:"奖励商店", badges:"成长徽章"})[route];
}
let subjectEntry;
document.addEventListener("click",e=>{
  if(e.target.closest("[data-zh-park]"))sessionStorage.setItem("zh-open-games","yes");
},true);
function go(next, fromHistory = false, nextSession = null, subjectRequest = undefined) {
  const toReview=lan && ["chinese-review","english-review"].includes(next);
  if(toReview) next=next.split("-")[0];
  const section = legacyRewardSection(next);
  if (section) { rewardView.section = section; next = "rewards"; }
  if (!navs.some(([key]) => key === navSection(next))) return;
  if (lan && page==="profile" && studentProfile.editing && !studentProfile.leave()) {
    if (fromHistory) history.pushState(null,"","#profile");
    return;
  }
  checkpointMathTime();
  if ($("dialog").open) $("dialog").close();
  if(lan) globalThis.StudyRun?.leave();
  pageScroll.set(page, window.scrollY);
  if (page === "games" && next !== page) window.leaveGamePark?.();
  if (!fromHistory && location.hash !== "#" + next) history.pushState(null,"","#" + next);
  if (lan) {
    if (next==="games") sessionStorage.setItem(cacheKey+":park-page","1");
    else sessionStorage.removeItem(cacheKey+":park-page");
  }
  subjectEntry=toReview?"review":subjectRequest;
  page = next;
  session = nextSession;
  render();
  main.focus({preventScroll:true});
  window.scrollTo(0, fromHistory ? pageScroll.get(next) || 0 : 0);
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
    "</span></div>" + mathNavigation()
  );
}
function navbutton(label, target) {
  return (
    '<button class="textbtn" data-go="' + target + '">' + label + "</button>"
  );
}
function render() {
  leaveMathQuestion();
  if (page !== "oral") oralClass.leave();
  if (lan && page !== "english" && typeof englishPractice!=="undefined") englishPractice.leave();
  const section = navSection(page);
  narration.stop("voice-preview");
  solutionCards.stop();
  updateHeaderWallet();
  updateProfileAvatar();
  if (!session && page !== "daily") {
    questionReader.leave();
    if (page !== "english") attemptClock.leave();
    sessionStorage.removeItem((cloud ? practiceKey() : "atlas-current-practice"));
  }
  main.removeAttribute("aria-busy");
  $("nav").innerHTML = navs.filter(([key]) => key !== "profile")
    .map(
      ([key, sym, name]) =>
        '<button class="nav ' +
        (key === section ? "active" : "") +
        '" ' +
        (key === section ? 'aria-current="page"' : "") +
        ' data-go="' +
        key +
        '">' +
        icon(sym) +
        name +
        "</button>",
    )
    .join("");
  $("place").textContent = page === "all-mistakes" ? "全科错题集" : navs.find((n) => n[0] === section)[2];
  $("grade").value = grade;
  AtlasCenter.mobileNav();
  document.title = $("place").textContent + " · 数学习径";
  if (!StudyLoader.prepare(page)) return;
  if (session) {
    practice();
    return;
  }
  if (page === "daily") {
    session = mathDailySession(daily());
    practice();
    return;
  }
  if (page === "games") loadGamePark();
  if (page==="tasks") AtlasCenter.familyPage();
  if (page === "profile") AtlasCenter.profile();
  if (page === "basic") foundationPage();
  if (page === "oral") oralClass.open();
  if (page === "chinese" || page === "english") {
    const entry=subjectEntry;
    subjectEntry=undefined;
    (page==="chinese"?chinesePractice:englishPractice).open(entry);
  }
  if (page === "overview") overview();
  if (page === "math") mathHome();
  if (page === "daily-history") mathDailyHistory();
  if (page === "topics") topicPage();
  if (page === "mistakes") mathMistakes();
  if (page === "all-mistakes") mistakePage();
  if (page === "library") library();
  if (page === "papers") mathPaperPage();
  if (page === "math-report") mathReport();
  if (page === "report") reportPage();
  if (page === "rewards") rewardPage();
}
function statCards() {
  const s = stats();
  return (
    '<div class="stats">' +
    [
      ["star", "amber", "账号累计获星", s.stars+Object.values(state.flightEarned||{}).reduce((sum,n)=>sum+n,0), "星"],
      ["award", "mint", "账号累计积分", s.points, "分"],
      ["book", "mint", "本年级完成练习", s.n, "题次"],
      ["target", "sky", "本年级答题正确率", s.rate, "%"],
      ["fire", "plum", "账号练习天数", s.days, "天"],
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
  AtlasCenter.home();
}
function images(q) {
  if(q.basic){
    const [material,prompt]=q.text.split("\n\n");
    if(q.diagram==="street")return streetMap()+'<p><strong>'+escapeHtml(prompt)+'</strong></p>';
    if(prompt)return '<blockquote class="reading-material">'+escapeHtml(material)+'</blockquote><p><strong>'+escapeHtml(prompt)+'</strong></p>';
    if(q.topic==="看图选词"){
      const [picture,label]=q.text.split("　");
      return '<p class="word-picture">'+escapeHtml(picture)+'</p><p>'+escapeHtml(label)+'</p>';
    }
    return '<p class="sectiongap basic-prompt"><strong>'+escapeHtml(q.text)+'</strong></p>';
  }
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
  if(q.subject) return subjectNames[q.subject]+"基础练习 · "+cn[q.grade]+"年级 · "+q.topic;
  if(q.basic) return "基础练习 · "+cn[q.grade]+"年级 · "+q.day+" · 第 "+q.num+" 题";
  const href = "papers/" + encodeURIComponent(q.paper + ".pdf") + "#page=" + q.page;
  return '<a class="paper-link" href="' + escapeHtml(href) +
    '" target="_blank" rel="noopener" title="在新标签页打开原卷 PDF"><span class="source-label">题目来源</span> ' +
    escapeHtml(q.source) + " · " + cn[q.grade] + "年级 · " +
    escapeHtml(q.paper) + " · 原卷第 " + q.page + " 页，第 " + q.num + " 题</a>";
}
function historyButton(key, id, label = "回看作答") {
  return '<button type="button" class="textbtn" data-history-key="' + escapeHtml(key) +
    '" data-history-id="' + escapeHtml(id) + '">' + (label === "回看作答" ? '<svg class="action-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg#history"/></svg>' : "") + label + '</button>';
}
function showPastAnswers(key, id) {
  const q = questionById(id);
  const records = [...attemptsFor({key}, id)].sort((a,b) => (a.tryNo || 1) - (b.tryNo || 1));
  if (!q || !records.length) return;
  const current = session;
  const activeId = current?.ids[current.index];
  const resumeClock = activeId && !answered(current, activeId);
  if (resumeClock) attemptClock.leave();
  $("inside").innerHTML = '<h2>回看作答</h2><p class="meta">' + source(q) + '</p>' +
    images(q) + '<h3>我的答案</h3><ol>' +
    records.map(a => '<li><b style="white-space:pre-wrap;overflow-wrap:anywhere">' +
      escapeHtml(a.input ?? "未记录") + '</b>　' + (a.inkPending ? "待家长复核" : a.ok ? "正确" : "错误") +
      ' · ' + formatDuration(a.durationMs) + '</li>').join("") + '</ol>' +
    (answered({key}, id) ? '<p>参考答案：' + mathAnswer(q.answer) + '</p>' + mathExplanation(q) : '');
  bindMathExplanation($("inside"));
  if(q.kind==="ink")for(const a of records.filter(a=>a.ink)){
    const line=document.createElement("div");line.textContent="第 "+a.tryNo+" 次 · "+[inkRecordText(a),a.inkShape,a.inkOrder,a.inkAdvice].filter(Boolean).join(" ");
    for(const strokes of [a.firstDraft,a.ink].filter(Boolean)){
      const canvas=document.createElement("canvas");canvas.width=canvas.height=180;canvas.className="ink-history";
      line.append(canvas);inkCanvas(canvas,strokes);
    }
    $("inside").append(line);
  }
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
  if(q.kind==="ink")return '<form id="answerform">'+inkControls(q)+'</form>';
  if(q.options)return '<form id="answerform"><fieldset class="word-choices"><legend>选择答案</legend>'+q.options.map(x=>'<label><input type="radio" name="answer" value="'+escapeHtml(x)+'" required>'+escapeHtml(x)+'</label>').join("")+'</fieldset><button class="primary">提交答案</button></form>';
  if(q.subject==="en")return '<form id="answerform">'+(q.kind==="listen"?'<button type="button" id="word-audio">播放单词</button> <button type="button" id="word-meaning">改为看义默写</button><p id="word-clue" role="status"></p>':'')+'<input name="answer" id="answer" maxlength="50" required autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="英语答案" placeholder="'+(q.kind==="gap"?"填写缺少的字母":"填写完整单词")+'">'+(q.kind==="gap"?'<div class="ink-actions">'+ordered([...new Set((q.answer+"aeirst").split(""))],q.id).map(c=>'<button type="button" data-letter="'+c+'">'+c+'</button>').join("")+'<button type="button" id="letter-delete">退格</button></div>':'')+'<button class="primary">提交答案</button></form>';
  let control = '<input id="answer" name="answer" maxlength="150" aria-label="你的答案" placeholder="输入答案，分数可用 a/b" required autocomplete="off">';
  const letter = !q.basic && /^[A-E]$/.test(q.answer);
  if (letter || [">", "<", "="].includes(norm(q.answer))) {
    const choices = letter ? [...mathLetters(q)].map(x => [x,x]) : [[">","大于"], ["<","小于"], ["=","等于"]];
    control = '<fieldset class="symbol-choices"><legend>' + (letter ? "选择原题选项" : "选择比较符号") + '</legend>' +
      choices.map(([symbol, name]) => '<label><input type="radio" name="answer" required aria-label="' +
        name + '" value="' + escapeHtml(symbol) + '"><span>' + escapeHtml(symbol) + '</span></label>').join("") +
      '</fieldset>';
  }
  return '<form id="answerform">' + control + '<button class="primary">提交答案</button></form>';
}
function practice() {
  leaveMathQuestion();
  const s = session;
  if(lan) globalThis.StudyRun?.math(s);
  const math = navSection(page) === "math";
  const ids = math ? mathSheetIds(s) : s.ids;
  const n = ids.length;
  const exam = Boolean(math && s.mode);
  if (owner && !math && lastPracticeKey !== s.ids.join("|")+s.key) {
    preserveMathResume();
    lastPracticeKey = s.ids.join("|")+s.key;
    if (!lan && state.grade !== grade) { state.grade = grade; queueRow("grade",grade); }
    state.resume = {grade,page,session:{ids:s.ids,key:s.key,title:s.title}};
    queueRow("resume",state.resume);
    save();
  }
  let idx = s.index ?? s.ids.findIndex((id) => !answered(s, id));
  if (math && !exam && (idx < 0 || idx >= n)) idx = s.ids.findIndex(id => !answered(s,id));
  if (exam) idx = s.submitted ? -1 : Math.max(0, Math.min(idx, s.ids.length-1));
  s.index = idx;
  if (ids !== s.ids && !s.submitted) {
    const current = s.selfCheck.current || s.ids[idx];
    idx = Math.max(0,ids.indexOf(current));
  }
  if (math && !s.submitted) saveMathSession(page,s);
  sessionStorage.setItem((cloud ? practiceKey() : "atlas-current-practice"), JSON.stringify({grade, page, session:s}));
  const practiceHead = head(escapeHtml(s.title), cn[grade] + "年级" +
    (page === "daily" ? " · " + escapeHtml(s.key.slice(-10)) : "")) +
    (page === "daily" ? '<div class="math-tools">'+navbutton("历史每日练习","daily-history") +
      (s.key.endsWith(dayKey()) ? editTarget : navbutton("今日练习","daily"))+'</div>' : "");
  if (idx < 0 || idx >= n) {
    questionReader.leave();
    attemptClock.leave();
    const items = s.ids.map(id => {
      const result = answered(s, id);
      if (!result) return result;
      const timed = attemptsFor(s,id).filter(a => Number.isFinite(a.durationMs));
      return {...result, durationMs: timed.length ? timed.reduce((sum,a) => sum+a.durationMs,0) : undefined};
    });
    const missedTopics=[...new Set(s.ids.filter(id=>attemptsFor(s,id).some(a=>!a.ok&&!a.inkPending)).map(id=>questionById(id).topic))];
    const timed = items.filter(a => Number.isFinite(a?.durationMs));
    const timeSummary = timed.length ? "已计时 " + timed.length + " 题，合计 " +
      formatDuration(timed.reduce((sum,a) => sum + a.durationMs, 0)) + "。" : "";
    main.innerHTML =
      practiceHead +
      '<section class="card practice"><h2>' +
      (!n ? "暂无可练题目" : exam ? "已交卷" : "本组练习已完成") +
      '</h2><p class="sectiongap">共 ' +
      n + " 题，" + (ids !== s.ids ? "其中 "+s.ids.length+" 道计分题，" : "") + "答对 " +
      items.filter((a) => a?.ok).length +
      " 题，获得 " +
      items.reduce((sum, a) => sum + (a?.gain || 0), 0) +
      " 积分、" + items.reduce((sum, a) => sum + earnedStars(a), 0) + " 颗星" +
      (items.some(a=>a?.growthXp) ? "、"+items.reduce((sum,a)=>sum+(a?.growthXp||0),0)+" XP" : "") +
      "。" + (exam ? "" : timeSummary) + "</p>" +
      (exam ? mathGradePanel(s,items) : "") +
      (missedTopics.length?'<p><b>建议再练</b>　'+missedTopics.map(escapeHtml).join("、")+"</p>":"") +
      '<div id="practice-results"></div>' +
      (page==="basic"?navbutton("再选一组","basic"):"")+'<button class="primary sectiongap" data-go="'+(math?"math-report":"report")+'">查看学习报告</button></section>';
    mathPaged($("practice-results"), s.ids.map((id,i)=>({id,i})), (host,rows) => {
      host.innerHTML = rows.map(({id,i}) => {
        const a = items[i], q = questionById(id);
        const status = a?.inkPending ? "待家长复核" : a?.ok ? "正确" : a ? "待巩固" : "未作答";
        const action = a ? historyButton(s.key,id,exam ? "作答与解析" : "回看作答")
          : '<button class="textbtn" data-math-solution="'+escapeHtml(id)+'">查看解析</button>';
        return '<div class="topicrow"><b>第 '+(s.mode==="paper" ? q.num : i+1)+' 题</b><span>'+
          q.topic+' '+difficulty(q)+'<small>'+source(q)+'</small></span><span class="end">'+
          status+action+'<small>用时 '+formatDuration(a?.durationMs ?? s.times?.[id])+'</small></span></div>';
      }).join("");
    }, math ? 12 : Math.max(1,n));
    return;
  }
  const q = questionById(ids[idx]),
    a = answered(s, q.id);
  const tries = attemptsFor(s,q.id);
  const nextTry = tries.length + 1;
  const progress = exam ? mathFilled(s) : math ? mathDone(s) : idx;
  main.innerHTML =
    practiceHead +
    '<article class="card practice"><div class="cardtop"><span class="chip">' +
    q.topic +
    "</span>" + difficulty(q) + "<b>第 " +
    (idx + 1) +
    " / " +
    n +
    ' 题</b></div><div class="track"><i style="width:' +
    (progress / n) * 100 +
    '%"></i></div><p class="meta">' +
    source(q) +
    "</p>" +
    '<div class="time-line">本次作答用时 <b id="attempt-time">' + formatDuration(a?.durationMs ?? (a ? undefined : 0)) + '</b></div>' +
    (math ? mathQuestionTools(s,q,progress,n) : "") +
    (exam && q.answer == null ? '<p class="math-manual">自查题 · 可填写答案或解题思路，交卷后对照答案图，不计分。</p>' : "") +
    (exam ? "" : groupHistory(s)) + images(q) +
    (questionReader.eligible(q)?'<div id="question-audio" class="question-audio"></div>':"") +
    (!a && !exam ? '<p class="meta">第 ' + nextTry + ' / ' + TRY_LIMIT + ' 次作答</p>' : '') +
    (!a && tries.length ? '<div class="feedback wrong" role="status">上次填写「' +
      escapeHtml(tries.at(-1).input) + '」，还可以再试 ' + (TRY_LIMIT - tries.length) +
      ' 次。'+spellingFeedback(q,tries.at(-1).input)+'此题已加入错题集。</div>' : '') +
    (!a && !exam ? '<details class="question-hint"><summary>查看解题提示</summary><p>' +
      escapeHtml(q.hint || questionHint(q)) + '</p></details>' : '') +
    (a
      ? '<div role="status" class="feedback ' +
        (a.ok || a.inkPending ? "" : "wrong") +
        '"><b>' +
        (a.inkPending ? "书写已提交，等待家长复核" : a.ok ? "答对了！" : "这道题还可以再练练") +
        "</b><p>你的答案：" +
        escapeHtml(a.input) +
        (a.tryNo ? "　已作答 " + a.tryNo + " 次" : "") +
        "　参考答案：" +
        mathAnswer(q.answer) +
        (a.growthPolicy==="pending" ? "　等待家庭主机核对" : a.growthPolicy==="B"
          ? "　已记录"+(a.gain ? " · +"+a.gain+" 积分" : "")+(a.growthXp ? " · +"+a.growthXp+" XP" : "")+
            (a.growthStars ? " · +"+a.growthStars+" 颗首对星" : "")
          : "　+"+a.gain+" 积分 · +"+earnedStars(a)+" 颗星"+(a.growthXp?" · +"+a.growthXp+" XP":""))+'</p><p>'+escapeHtml(q.explanation || a.inkAdvice || (q.basic?q.hint:"") || "")+'</p></div>' +
        (math ? mathExplanation(q) : "")+'<button class="primary" id="next"' +
        (idx === n - 1 ? (math && progress < n ? ">继续未完成题目" : ">查看本组成果") : '>下一题 →') +
        "</button>"
      : answerForm(q)) +
    '<div id="practice-draft"></div></article>';
  if(q.kind==="ink"){
    const root=$("practice-draft");
    for(const t of tries.filter(t=>t.ink)){
      const label=document.createElement("p"), canvas=document.createElement("canvas");
      label.textContent="第 "+t.tryNo+" 次书写 · "+(inkRecordText(t)||t.inkAdvice);
      canvas.width=canvas.height=180;canvas.className="ink-history";
      root.append(label,canvas);inkCanvas(canvas,t.ink);
    }
    if(!a)mountInk(q,nextTry);
  }else mountDraft($("practice-draft"), q.id);
  if(!a && q.kind==="gap"){
    const field=$("answer");
    main.querySelectorAll("[data-letter]").forEach(button=>button.onclick=()=>{if(field.value.length<q.answer.length)field.value+=button.dataset.letter;});
    $("letter-delete").onclick=()=>{field.value=field.value.slice(0,-1);};
  }
  if(!a && q.kind==="listen"){
    const fallback=()=>{
      questionReader.stop();
      $("word-clue").textContent="看义默写："+q.meaning;
      $("answerform").dataset.mode="spell";
      $("word-audio").disabled=true;
    };
    $("word-meaning").onclick=fallback;
    $("word-audio").onclick=()=>{
      const form=$("answerform");
      questionReader.play([questionReader.listeningWord(q)],()=>{if(form===$("answerform"))fallback();});
    };
    if(!questionReader.supported() || tries.some(t=>t.actualMode==="spell"))fallback();
  }
  questionReader.mount(q,s.key,Boolean(a));
  if (a) attemptClock.leave();
  else attemptClock.start(nextTry === 1 ? s.key : s.key + ":try" + nextTry, q.id, (math ? mathResponse(s,q.id) : s).times?.[q.id]);
  if (a)
    $("next").onclick = () => {
      if(lan && globalThis.StudyRun?.stopAt(s))return;
      s.index++;
      practice();
    };
  else
    $("answerform").onsubmit = async (e) => {
      e.preventDefault();
      if (q.kind === "ink") return;
      const form = e.currentTarget;
      const button = form.querySelector("button.primary");
      if (button.disabled) return;
      button.disabled = true;
      try {
        await submit(q,new FormData(form).get("answer"),nextTry,
          q.kind==="listen"?{actualMode:form.dataset.mode || "listen"}:{});
      } finally {
        button.disabled = false;
      }
    };
  if (math) mountMathQuestion(s,q,a,ids,idx);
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
function spellingFeedback(q,input) {
  if(!["gap","spell","listen"].includes(q.kind))return "";
  const letters=input.trim().toLowerCase(), expected=q.answer;
  let pos=0;
  while(pos<letters.length && letters[pos]===expected[pos])pos++;
  if(pos===expected.length)return "末尾多写了字母。";
  return "请检查"+(q.kind==="gap"?"空格中":"单词中")+"第 "+(pos+1)+" 个字母。";
}
function buildAttempt(q, input, tryNo, durationMs, extra = {}) {
  const ok = q.kind==="ink"?extra.confirmed:subjectOf(q)==="math"?matches(input,q.answer):input.trim().toLowerCase()===q.answer.toLowerCase();
  return {id:q.id, tryNo, grade, day:dayKey(), at:new Date().toISOString(), key:session.key, ok, input, durationMs,
    ...(state.confirmedWallet?.policy==="B" || state.confirmedWallet?.customPractice?{growthPolicy:"pending"}:{}), ...extra};
}
async function submit(q, input, expectedTry, extra={}) {
  if (!input.trim()) return;
  duelAudio.unlock();
  const active = session;
  const record = () => {
    if (session !== active || active.mode || active.ids[active.index] !== q.id) return;
    state = {...state,...read()};
    const tryNo = attemptsFor(session, q.id).length + 1;
    if (answered(session, q.id) || tryNo !== expectedTry || tryNo > TRY_LIMIT) return practice();
    const basicSlot = q.basic && page==="basic" ? basicSlotFor(q) : 0;
    if (q.basic && page==="basic" && (!basicSlot || !session.key.startsWith("basic-"+dayKey()+"-"))) return go("basic");
    if (q.basic && page==="all-mistakes" && session.key !== "review-"+grade+"-"+dayKey()) return go("all-mistakes");
    questionReader.stop();
    const before = stats();
    if (basicSlot) extra = {...extra, basicSlot, basicSubject:subjectOf(q)};
    const entry = buildAttempt(q,input,tryNo,attemptClock.finish(),extra);
    const ok = entry.ok;
    delete active.drafts?.[q.id];
    delete active.times?.[q.id];
    state.logs.push(entry);
    scoreAttempts(state.logs.filter(a => a.id === q.id));
    const gain = entry.gain;
    queueRow(attemptName(entry), entry);
    save();
    if(!entry.inkPending)duelAudio.feedback(ok?"correct":"incorrect");
    practice();
    if (ok) celebrate("answer","答对了！",entry.growthPolicy==="pending" ? "等待家庭主机核对成长记录" :
      gain ? "+"+gain+" 积分 · +"+q.difficulty+" 星" : "再次答对");
    const after = stats();
    for (const [group,rules] of Object.entries(growthRules)) {
      const earned=rules.filter(([,metric,target])=>before[metric]<target && after[metric]>=target);
      if (earned.length) celebrate(group==="称号"?"title":"milestone",earned.map(([name])=>name).join(" · "),group+"解锁 · +"+earned.length*5+" 星");
    }
  };
  if (navigator.locks) await navigator.locks.request("atlas-answer", record);
  else record();
}
function rewardPage() {
  const s = stats();
  main.innerHTML = head("成长奖励", "每解锁一个里程碑或称号，自动获得 5 颗星。") +
    '<div class="stats reward-totals" aria-label="账号成长统计">'+
    '<div class="stat"><small>账号可用积分</small><strong>'+s.available+'</strong><small>分</small></div>'+
    '<div class="stat"><small>可用星星</small><strong id="available-stars">'+stickerWallet(ownedStickers(),grade).balance+'</strong><small>颗</small></div>'+
    '<div class="stat"><small>学习天数</small><strong>'+s.days+'</strong><small>天</small></div></div>'+
    growthPanel(s) + '<section id="recent-stickers" class="card sectiongap" hidden></section>' +
    '<div id="reward-browser"></div>';
  $("exchange-one").onclick = exchangeOne;
  mountRewardBrowser();
}
const localServer = !lan && ["127.0.0.1", "localhost"].includes(location.hostname);
function learningAssessment(records) {
  const daily = new Map(), latest = new Map();
  for (const a of records) {
    const topic = reportTopic(questionById(a.id));
    if (a.inkPending || !topics.includes(topic) || (a.tryNo || 1) !== 1) continue;
    const day = daily.get(a.day) || {day:a.day, correct:0, total:0};
    day.total++;
    if (a.ok) day.correct++;
    daily.set(a.day, day);
    latest.set(a.id, {topic, ok:a.ok});
  }
  const dimensions = topics.map(topic => ({topic, correct:0, total:0}));
  for (const {topic, ok} of latest.values()) {
    const dimension = dimensions.find(d => d.topic === topic);
    dimension.total++;
    if (ok) dimension.correct++;
  }
  const tested = dimensions.filter(d => d.total);
  const score = tested.length ? Math.round(100 * tested.reduce((sum,d) => sum+d.correct/d.total,0)/tested.length) : null;
  return {dimensions, score, coverage:tested.length, days:[...daily.values()].sort((a,b)=>a.day.localeCompare(b.day)).slice(-14)};
}
function learningCurve(days) {
  if (!days.length) return '<p class="empty">完成练习后，这里会显示各练习日的首答正确率。</p>';
  const points = days.map((d,i) => {
    const rate = Math.round(100*d.correct/d.total);
    return {...d,rate,x:days.length===1?274:40+468*i/(days.length-1),y:120-rate};
  });
  const grid = [0,50,100].map(n=>`<text x="32" y="${124-n}" text-anchor="end">${n}%</text><line x1="40" x2="508" y1="${120-n}" y2="${120-n}"/>`).join("");
  const dots = points.map(p=>`<circle cx="${p.x}" cy="${p.y}" r="4"><title>${escapeHtml(p.day)}：${p.correct}/${p.total}，${p.rate}%</title></circle>`).join("");
  const labels = points.filter((p,i)=>i===0 || i===points.length-1).map(p=>`<text x="${p.x}" y="143" text-anchor="middle">${escapeHtml(p.day.slice(5))}</text>`).join("");
  const rows = points.map(p=>`<tr><td>${escapeHtml(p.day)}</td><td>${p.correct} / ${p.total}</td><td>${p.rate}%</td></tr>`).join("");
  return `<p class="meta">最近 ${days.length} 个练习日 · 每日首答正确率</p><svg class="learning-curve" viewBox="0 0 540 150" role="img" aria-label="各练习日首答正确率，详细数值见下方明细">${grid}<polyline points="${points.map(p=>p.x+","+p.y).join(" ")}"/>${dots}${labels}</svg>
    <details><summary>查看每日明细</summary><table><thead><tr><th>日期</th><th>答对 / 首答</th><th>正确率</th></tr></thead><tbody>${rows}</tbody></table></details>`;
}
function assessmentPanel(records) {
  const {days,dimensions,coverage,score} = learningAssessment(records);
  const rows = dimensions.map(d=>{
    if (!d.total) return `<div class="ability-row"><b>${d.topic}</b><small>待练习</small></div>`;
    const rate = Math.round(100*d.correct/d.total);
    return `<div class="ability-row"><b>${d.topic}</b><span>${rate}%</span><progress aria-label="${d.topic}首答正确率" max="100" value="${rate}"></progress><small>${d.correct} / ${d.total} 题首答正确${d.total<3?" · 样本较少":""}</small></div>`;
  }).join("");
  return `<div class="cols assessment"><section class="card"><h2>学习曲线</h2>${learningCurve(days)}</section>
    <section class="card"><div class="cardtop"><h2>数学水平评估</h2><strong>综合评分 ${score===null?"待评估":score+" / 100"}</strong></div>
    <p class="meta">已测 ${coverage} / ${topics.length} 个维度。每题取最近一次练习的首答，各已测维度的正确率等权计分。</p>${rows}</section></div>`;
}
function subjectSummary(records) {
  const rows=Object.entries(subjectNames).flatMap(([key,label])=>{
    const first=records.filter(a=>!a.inkPending && (a.tryNo || 1)===1 && questionById(a.id)?.basic && subjectOf(questionById(a.id))===key);
    return first.length?['<div class="topicrow"><b>'+label+'</b><span>首答正确 '+first.filter(a=>a.ok).length+' / '+first.length+'</span></div>']:[];
  });
  return rows.length?'<section class="card"><h2>基础练习分科表现</h2>'+rows.join("")+'</section>':"";
}
function reportPage() {
  const s = stats(),
    r = state.reports[grade],
    rank = ranked(),
    weak = rank.filter((t) => t.miss > 0);
  main.innerHTML =
    head("学习报告", "依据本年级的实际作答记录更新。") +
    '<div class="math-tools">'+navbutton("奥数学习报告","math-report")+navbutton("全科错题集","all-mistakes")+'</div>' +
    statCards() + subjectSummary(logs()) + assessmentPanel(logs()) +
    '<div class="cols"><section class="card"><div class="cardtop"><h2>AI 数学学习报告</h2><span class="chip">' +
    (r ? "已生成" : "待生成") +
    '</span></div><p class="report" id="reporttext"></p><p class="meta sectiongap" id="reportnote"></p><button class="primary sectiongap" id="generate" ' +
    (!rank.some(t=>t.n) || reportBusy ? "disabled" : "") +
    ">" +
    '<svg class="action-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg#report"/></svg>' + (reportBusy ? "正在生成…" : r ? "更新 AI 报告" : "生成 AI 报告") +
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
        ' · ' + (a.inkPending ? '待家长复核' : a.ok ? '答对' : '答错') + ' · 输入：' + escapeHtml(a.input ?? '未记录') +
        '</small>' + historyButton(a.key,a.id) + '</span><b class="end">' +
        formatDuration(a.durationMs) + '</b></div>';
    });
    main.insertAdjacentHTML("beforeend", '<details class="card sectiongap"><summary>作答与用时记录（' +
      rows.length + ' 次作答）</summary><div class="time-history">' + rows.join("") + '</div></details>');
  }
  if (lan) {
    ChineseReport.summary(false);
    main.insertAdjacentHTML("beforeend",'<section class="card sectiongap"><h2>英语教材 · 近七天</h2><p id="english-week" role="status">正在读取…</p>'+navbutton("进入英语练习","english")+"</section>");
    const summary = $("english-week");
    fetch("/api/english",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({owner,action:"report"})})
      .then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{
        const sum=key=>data.days.slice(-7).reduce((v,row)=>v+row[key],0);
        summary.textContent=`全部教材 · 学习 ${sum("done")} 次 · 客观题答对 ${sum("correct")} / ${sum("graded")} · 复习 ${sum("reviewed")} 次 · 获得 ${sum("points")} 分`;
      }).catch(()=>{summary.textContent="暂时读不到记录，请检查主机连接。";});
  }
  $("reporttext").textContent =
    r?.text ||
    (rank.some(t=>t.n)
      ? "已有 " + rank.reduce((n,t)=>n+t.n,0) + " 次数学作答可供分析。"
      : "先完成一道数学练习，即可生成数学报告。");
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
  if (lan) { e.target.value = grade; return; }
  checkpointMathTime();
  session = null;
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
  if (b.dataset.mathSolution) showMathSolution(questionById(b.dataset.mathSolution));
  if (b.dataset.id) inspect(questionById(b.dataset.id));
  if (b.classList.contains("close")) $("dialog").close();
});
window.addEventListener("storage", (e) => {
  if (cacheKey && e.key === cacheKey) {
    state = read();
    if (page === "games" && document.querySelector("main .sky-stage, main .magic-studio, main .guess-game, main .sc-game, main .mc-game, main .fr-game")) {
      updateHeaderWallet();
      return;
    }
    if (session && navSection(page) === "math") {
      if (!refreshMathSession() && document.querySelector("#answerform :focus")) return;
    }
    render();
  }
});
// Resume the open practice after a reload, including topic sets and individual questions.
function startApp() {
const soundPreference = document.querySelector(".sound-preference");
if (!soundPreference.querySelector(".voice-settings")) soundPreference.prepend(narration.settings(["zh-CN","en-US"]));
if(lan && document.documentElement.dataset.magic && location.hash==="#magic"){
  sessionStorage.setItem(cacheKey+":park-app:"+grade,"magic_paintbrush");
  history.replaceState(null,"",location.pathname);
  go("games");
  return;
}
if (lan && ["#flag-race","#extreme-skiing","#metro","#flight","#skyline","#guess","#chase"].includes(location.hash)) {
  sessionStorage.setItem(cacheKey+":park-app:"+grade,location.hash==="#guess"?"draw_guess":location.hash.slice(1));
  history.replaceState(null,"",location.pathname);
  go("games");
  return;
}
const entry = location.hash.slice(1) || location.pathname.slice(1);
if(lan && globalThis.StudyRun?.resume() && sessionStorage.getItem(cacheKey+":run-page")===entry){
  sessionStorage.removeItem(cacheKey+":run-page");
  go("overview",true);
  return;
}
if (lan && ["oral","english"].includes(entry)) {
  go(entry, true);
  return;
}
const target = legacyRewardSection(entry) ? "rewards" : navs.some(([key]) => key === navSection(entry)) ? entry : null;
if (!target && lan && sessionStorage.getItem(cacheKey+":park-page")) {
  page="games";
  render();
  return;
}
const savedPractice = JSON.parse(sessionStorage.getItem((cloud ? practiceKey() : "atlas-current-practice")) || "null");
if (!target && !savedPractice && cloud && (mathSessions()[0]?.updated || "") > (state.resume?.updated || "")) {
  go("math", true);
  return;
}
const continuation = savedPractice || (cloud ? state.resume : null);
if (target) page = target;
if ((!target || savedPractice?.page === target) && continuation?.grade === grade && ["daily","basic","topics","mistakes","all-mistakes","library"].includes(continuation.page) && Array.isArray(continuation.session?.ids) && continuation.session.ids.every(id => questionById(id)?.grade === grade)) {
  page = continuation.page;
  session = {...continuation.session};
  lastPracticeKey = session.key;
  if (page === "mistakes" && session.ids.some(id => questionById(id).basic)) page = "all-mistakes";
  if (navSection(page) === "math") {
    session = savedMathSession(session.key) || session;
    if (page === "daily" && session.key === "daily-" + grade + "-" + dayKey()) session = mathDailySession(daily(), true);
  }
  if(page==="basic"){ basicSubject=subjectOf(questionById(session.ids[0])); if(!session.key.startsWith("basic-"+dayKey()+"-"))session=null; }
}
render();
}
window.addEventListener("popstate", () => {
  if (cloud && !mounted) return;
  go(location.hash.slice(1) || (lan && ["/oral","/english"].includes(location.pathname) ? location.pathname.slice(1) : "overview"), true);
});
launch();
