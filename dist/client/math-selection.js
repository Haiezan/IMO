"use strict";

function mathOptions(items, selected) {
  return items.map(([value, label]) =>
    `<option value="${escapeHtml(value)}" ${String(selected) === String(value) ? "selected" : ""}>${escapeHtml(label)}</option>`
  ).join("");
}
function mathGradeControl() {
  return `<label>年级<select id="math-grade" ${lan ? 'disabled title="年级由家长在账号管理中调整"' : ""}>
    ${$("grade").innerHTML}</select></label>`;
}
function bindMathGrade() {
  const select = $("math-grade");
  select.value = grade;
  select.onchange = () => {
    $("grade").value = select.value;
    $("grade").dispatchEvent(new Event("change"));
  };
}
function mathLevelControl(level) {
  const stars = [1,2,3,4,5].map(n => [n, n + " 星"]);
  return `<label>难度<select name="level">${mathOptions([["","全部难度"], ...stars], level)}</select></label>`;
}

function defaultTopicOptions() {
  const count=typeof studentProfile!=="undefined" ? studentProfile.preferences?.quantity||5 : 5;
  return {grade, names:[], level:"", count, shuffle:true, unseen:true, includeWrong:true};
}
let topicOptions, previousTopicDefault;

function topicCandidates(options, history) {
  return pool().filter(q => q.answer != null &&
    (!options.level || q.difficulty === Number(options.level)) &&
    (options.includeWrong || !history.get(q.id)?.wrong));
}

function topicQuestions(options, history, seed) {
  const eligible = topicCandidates(options, history)
    .filter(q => !options.names.length || options.names.includes(q.topic));
  const list = options.shuffle ? ordered(eligible, seed) : eligible;
  if (options.unseen) list.sort((a,b) => Number(history.has(a.id)) - Number(history.has(b.id)));
  if (options.names.length > 1) {
    // Give each selected topic a place before filling the remaining slots.
    const first = new Map();
    for (const q of list) if (!first.has(q.topic)) first.set(q.topic, q);
    const picked = new Set(first.values());
    for (const q of list) {
      if (picked.size >= options.count) break;
      picked.add(q);
    }
    return list.filter(q => picked.has(q)).slice(0, options.count);
  }
  return list.slice(0, options.count);
}

function special(topic) {
  const form = $("math-topic-form");
  if (form && !form.reportValidity()) return;
  const options = {...(form ? topicOptions : defaultTopicOptions())};
  if (topic) options.names = [topic];
  const key = "topic-" + uniqueId();
  const questions = topicQuestions(options, mathAnalysis.student().items, key);
  if (!questions.length) return;
  const names = options.names.filter(name => questions.some(q => q.topic === name));
  mathStart("topics", {
    ids:questions.map(q => q.id), key, title:names.length ? names.join("、") + "专项" : "综合专项练习"
  });
}

function mathTopicCard(t) {
  const i = topics.indexOf(t.name), name = escapeHtml(t.name);
  return `<article class="card math-topic-choice">
    <label>${tile(ice[i], colors[i % colors.length])}<b>${name}</b>
      <input type="checkbox" name="topic" value="${name}" ${topicOptions.names.includes(t.name) ? "checked" : ""}>
    </label>
    <div class="math-spread"><span>已练 ${t.practiced} / ${t.count} 题</span>
      ${t.weak ? '<b class="math-weak">建议强化</b>' : ""}</div>
    <div class="track"><i style="width:${100 * t.practiced / Math.max(1,t.count)}%"></i></div>
    ${t.rate == null ? "" : `<p class="meta">首答正确率 ${t.rate}% ·
      ${t.mastery == null ? "掌握度待评估" : "掌握度 " + t.mastery + "%"}</p>`}
    <div class="math-spread"><span class="meta">${t.last ? "最近 " + escapeHtml(t.last) : "尚未练习"}</span>
      <button type="button" class="textbtn" data-topic="${name}" aria-label="只练${name}">只练这项</button></div>
  </article>`;
}

function topicPage() {
  const defaults=defaultTopicOptions();
  if (topicOptions?.grade !== grade) topicOptions=defaults;
  else if (previousTopicDefault!==defaults.count && topicOptions.count===previousTopicDefault) topicOptions.count=defaults.count;
  previousTopicDefault=defaults.count;
  const o = topicOptions;
  main.innerHTML = head("专项练习", "勾选知识点组合练习，也可以直接开始综合练习。") +
    `<form id="math-topic-form">
      <section class="card math-picker">
        <div class="math-spread"><h2>组题设置</h2><button type="reset" class="textbtn">恢复默认</button></div>
        <div class="math-fields">${mathGradeControl()}${mathLevelControl(o.level)}
          <label>题量<input name="count" type="number" min="1" max="${pool().length}" required value="${o.count}"></label>
        </div>
        <div class="math-actions">
          <label><input type="checkbox" name="shuffle" ${o.shuffle ? "checked" : ""}>随机排序</label>
          <label><input type="checkbox" name="unseen" ${o.unseen ? "checked" : ""}>新题优先</label>
          <label title="允许抽到曾经答错的题"><input type="checkbox" name="includeWrong" ${o.includeWrong ? "checked" : ""}>包含错题</label>
        </div>
      </section>
      <div class="math-topic-grid sectiongap">${mathTopics().map(mathTopicCard).join("")}</div>
      <p class="meta sectiongap">每个知识点练满 3 道不同的题后，结合近期首答、难度与复习进度评估掌握度。</p>
      <div class="card math-spread sectiongap" id="math-topic-actions">
        <span class="meta" id="math-topic-count" role="status"></span>
        <button class="primary" id="math-topic-start"></button>
      </div>
    </form>`;
  bindMathGrade();
  const form = $("math-topic-form");
  const history = mathAnalysis.student().items;
  function update() {
    const fields = form.elements;
    o.names = new FormData(form).getAll("topic");
    o.level = fields.level.value;
    o.count = fields.count.valueAsNumber || 0;
    for (const name of ["shuffle","unseen","includeWrong"]) o[name] = fields[name].checked;
    const eligible = topicCandidates(o, history);
    const available = new Set(eligible.map(q => q.topic));
    for (const btn of form.querySelectorAll("[data-topic]")) {
      btn.disabled = !available.has(btn.dataset.topic);
      btn.textContent = btn.disabled ? "无匹配题目" : "只练这项";
    }
    const total = eligible.filter(q => !o.names.length || o.names.includes(q.topic)).length;
    const label = o.names.length ? "已选 " + o.names.length + " 项" : "综合";
    const selected = o.names.filter(name => available.has(name)).length;
    const covered = Math.min(o.count,selected);
    const coverage = covered && covered < o.names.length ? ` · 本组覆盖 ${covered} 项` : "";
    $("math-topic-count").textContent = total
      ? label + " · 可练 " + total + " 题" + coverage
      : "没有符合条件的题目，请调整难度或知识点。";
    $("math-topic-start").disabled = !total;
    $("math-topic-start").textContent = total && fields.count.validity.valid
      ? "开始练习 · " + Math.min(total,o.count) + " 题" : "开始练习";
  }
  form.oninput = update;
  form.onsubmit = e => { e.preventDefault(); update(); special(); };
  form.onreset = e => { e.preventDefault(); topicOptions = null; topicPage(); };
  update();
}

const mathBankPageSize = 12;
let mathBankView;
const mathStatusLabels = {new:"未练过", active:"作答中", done:"已完成", manual:"原卷自查"};
function mathQuestionStatus(q, history) {
  if (q.answer == null) return "manual";
  if (!history.has(q.id)) return "new";
  return history.get(q.id).done ? "done" : "active";
}

// import_bank.py stores the year and competition in the source, e.g. 2025 IHC 冬令营.
function mathPapers() {
  const papers = new Map();
  for (const q of pool()) {
    const [year, series] = q.source.split(" ");
    papers.set(q.source, {year,series,source:q.source,name:q.paper});
  }
  return [...papers.values()];
}
function matchingMathPapers(view) {
  return mathPapers().filter(p =>
    (!view.year || view.year === p.year) && (!view.series || view.series === p.series));
}
function matchingMathQuestions(view, history) {
  const sources = new Set(matchingMathPapers(view).map(p => p.source));
  return pool().filter(q => sources.has(q.source) &&
    (!view.paper || q.source === view.paper) &&
    (!view.topic || q.topic === view.topic) &&
    (!view.level || q.difficulty === Number(view.level)) &&
    (!view.progress || view.progress === mathQuestionStatus(q, history)) &&
    (!view.favorite || mathFavorite(q.id) === (view.favorite === "yes")));
}
function mathPaperOptions(papers, selected) {
  return mathOptions(papers.map(p => [p.source, `${p.source} · ${p.name}`]), selected);
}

function library() {
  if (mathBankView?.grade !== grade) mathBankView = {grade, index:0};
  const view = mathBankView, papers = mathPapers();
  function choices(name, label, items) {
    return `<label>${label}<select name="${name}">${mathOptions([["","全部"], ...items], view[name])}</select></label>`;
  }
  function values(key) {
    return [...new Set(papers.map(p => p[key]))].map(value => [value,value]);
  }
  main.innerHTML = head("原题题库", cn[grade] + "年级 · " + papers.length + " 套题 · " + pool().length + " 道原题") +
    `<form class="card math-picker" id="math-bank-filters">
      <div class="math-spread"><h2>筛选原题</h2><button type="reset" class="textbtn">重置筛选</button></div>
      <div class="math-fields">
        ${mathGradeControl()}${choices("series","竞赛",values("series"))}${choices("year","年份",values("year"))}
        <label>试卷<select name="paper" id="paper"></select></label>
        ${choices("topic","知识点",topics.map(t => [t,t]))}${mathLevelControl(view.level)}
        ${choices("progress","练习状态",Object.entries(mathStatusLabels))}
        ${choices("favorite","收藏状态",[["yes","已收藏"],["no","未收藏"]])}
      </div>
      <div class="math-actions" id="math-bank-actions">
        <button type="button" class="primary" id="math-paper">整卷练习</button>
        <button type="button" class="outline" id="math-random"></button>
        <button type="button" class="outline" id="math-challenge">限时挑战</button>
      </div>
      <p class="meta">整卷按原题号出题。随机练习和挑战从筛选结果中抽取可判题，挑战难度为 3 星及以上。</p>
    </form>
    <section class="card sectiongap" id="math-bank-results" tabindex="-1">
      <p id="math-bank-count" role="status"></p>
      <div id="math-bank-list"></div>
      <nav aria-label="题库分页" class="math-actions" id="math-bank-pages"></nav>
    </section>`;
  bindMathGrade();
  function setPapers() {
    const options = matchingMathPapers(view);
    $("paper").innerHTML = '<option value="">全部试卷</option>' + mathPaperOptions(options, view.paper);
    view.paper = $("paper").value;
    $("math-paper").disabled = !options.length;
    $("math-paper").onclick = () => showMathPaper(options, view.paper);
  }
  $("math-bank-filters").onchange = ({target}) => {
    if (!target.name) return;
    view[target.name] = target.value;
    view.index = 0;
    if (target.name === "series" || target.name === "year") setPapers();
    renderMathBank();
  };
  $("math-bank-filters").onreset = e => { e.preventDefault(); mathBankView = null; library(); };
  setPapers();
  renderMathBank();
}

function favoriteControl(q) {
  const saved = mathFavorite(q.id);
  return `<button type="button" data-bank-favorite="${escapeHtml(q.id)}" class="textbtn"
    aria-pressed="${saved}" aria-label="收藏${escapeHtml(q.source)}第 ${q.num} 题">
    ${icon("star")}${saved ? "已收藏" : "收藏"}</button>`;
}
function mathBankRow(q, history) {
  return `<article class="math-bank-row">
    <button type="button" data-id="${escapeHtml(q.id)}">
      <span class="chip">${escapeHtml(q.topic)}</span> ${difficulty(q)}
      <span class="meta">${mathStatusLabels[mathQuestionStatus(q, history)]}</span>
      <span class="bankexcerpt">第 ${q.num} 题　${escapeHtml(q.text.slice(0,85) || "查看原卷题面")}</span>
    </button>
    ${favoriteControl(q)}
    ${source(q)}
  </article>`;
}
function renderMathBank() {
  const view = mathBankView, history = mathAnalysis.student().items;
  const matches = matchingMathQuestions(view, history);
  const available = matches.filter(q => q.answer != null);
  const hard = available.filter(q => q.difficulty >= 3);
  const size = Math.min(5,available.length);
  $("math-random").textContent = size ? "随机 " + size + " 题" : "随机练习";
  $("math-random").disabled = !size;
  $("math-random").onclick = () => {
    const key = "random-" + uniqueId();
    mathStart("library", {ids:ordered(available,key).slice(0,size).map(q => q.id),key,title:"原题随机练习"});
  };
  $("math-challenge").disabled = !hard.length;
  $("math-challenge").onclick = () => showMathChallenge(hard);
  const pages = Math.max(1,Math.ceil(matches.length / mathBankPageSize));
  view.index = Math.min(pages - 1,view.index);
  const start = view.index * mathBankPageSize;
  $("math-bank-count").textContent = matches.length
    ? `找到 ${matches.length} 题 · ${available.length} 题可判 · ${matches.length - available.length} 题原卷自查`
    : "没有符合条件的题目，请调整筛选。";
  const list = $("math-bank-list");
  list.innerHTML = matches.slice(start,start + mathBankPageSize).map(q => mathBankRow(q,history)).join("");
  list.onclick = e => {
    const id = e.target.closest("[data-bank-favorite]")?.dataset.bankFavorite;
    if (!id) return;
    toggleMathFavorite(id);
    renderMathBank();
    (list.querySelector(`[data-bank-favorite="${id}"]`) || $("math-bank-results")).focus({preventScroll:true});
  };
  const nav = $("math-bank-pages");
  nav.hidden = pages <= 1;
  if (nav.hidden) return;
  const numbers = Array.from({length:pages},(_,i) => [i, `${i + 1} / ${pages}`]);
  nav.innerHTML = `<button class="outline" ${view.index === 0 ? "disabled" : ""}>上一页</button>
    <select aria-label="页码">${mathOptions(numbers,view.index)}</select>
    <button class="outline" ${view.index === pages - 1 ? "disabled" : ""}>下一页</button>`;
  function move(index) {
    view.index = index;
    renderMathBank();
    $("math-bank-results").focus({preventScroll:true});
    $("math-bank-results").scrollIntoView({block:"start"});
  }
  nav.firstElementChild.onclick = () => move(view.index - 1);
  nav.lastElementChild.onclick = () => move(view.index + 1);
  nav.querySelector("select").onchange = e => move(Number(e.target.value));
}

function inspect(q) {
  if (!q || q.grade !== grade) return;
  $("inside").innerHTML = `<div class="math-spread"><h2>第 ${q.num} 题</h2>
    <span id="math-preview-favorite">${favoriteControl(q)}</span></div>
    <span class="chip">${escapeHtml(q.topic)}</span> ${difficulty(q)}
    <p class="meta">${source(q)}</p>${images(q)}` +
    (q.answer == null && session?.submitted && session.selfCheck
      ? '<p class="math-manual">我的答案　'+escapeHtml(mathDraft(session,q.id).trim() || "未填写")+'</p>' : "") +
    (q.answer != null
      ? '<button class="primary" id="tryone">练习此题</button>'
      : q.answerImage
        ? `<details class="question-hint" ${session?.submitted ? "open" : ""}><summary>查看原卷参考答案</summary>
           <img class="questionimg" loading="lazy" src="${escapeHtml(q.answerImage)}" alt="原卷参考答案"></details>`
        : '<p class="meta">请打开原卷核对答案。</p>') + '<div id="math-preview-draft"></div>';
  mountDraft($("math-preview-draft"),q.id);
  const favorite = $("math-preview-favorite");
  let changed = false;
  favorite.onclick = () => {
    toggleMathFavorite(q.id);
    changed = true;
    favorite.innerHTML = favoriteControl(q);
    favorite.firstElementChild.focus();
  };
  $("dialog").addEventListener("close", () => {
    if (!changed || !$("math-bank-list")) return;
    renderMathBank();
    (main.querySelector(`[data-id="${q.id}"]`) || $("math-bank-results")).focus({preventScroll:true});
  }, {once:true});
  if ($("tryone")) $("tryone").onclick = () => {
    $("dialog").close();
    mathStart("library", {ids:[q.id],key:"single-" + uniqueId(),title:"原题练习"});
  };
  $("dialog").showModal();
}

function mathPaperQuestions(name) {
  return pool().filter(q => q.paper === name).sort((a,b) => a.num - b.num);
}

function newMathPaper(paper) {
  const questions = mathPaperQuestions(paper.name);
  const ids = questions.filter(q => q.answer != null).map(q => q.id);
  // Only graded questions belong in the service's immutable submission list.
  const s = {ids,key:"paper-" + uniqueId(),title:paper.source + "整卷练习",mode:"paper"};
  if (ids.length < questions.length) s.selfCheck = {drafts:{},times:{}};
  return s;
}

function mathPaperPage() {
  const papers = mathPapers();
  const sessions = mathSessions().map(r => r.session).filter(s => s.mode === "paper");
  main.innerHTML = head("整卷练习",cn[grade]+"年级 · "+papers.length+" 套原卷") +
    `<div class="math-spread"><p class="meta">按原题号作答，不限时。答题卡可跳题、检查漏答，交卷后统一评分。</p>
      <div class="math-actions">${mathGradeControl()}</div></div>
    <div class="math-paper-list"></div>`;
  bindMathGrade();
  for (const paper of papers) {
    const questions = mathPaperQuestions(paper.name);
    const count = questions.length, manual = questions.filter(q => q.answer == null).length;
    const records = sessions.filter(s => byId.get(s.ids[0])?.paper === paper.name);
    const open = records.find(s => !s.submitted && (!manual || s.selfCheck));
    const last = records.find(s => s.submitted);
    const filled = open ? mathFilled(open) : 0;
    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `<div class="math-spread"><h2>${escapeHtml(paper.source)}</h2><span class="chip">${count} 题</span></div>
      <p class="meta">${escapeHtml(paper.name)}</p>
      <p>${count-manual} 题自动评分${manual ? " · "+manual+" 题对照答案图自查，不计分" : ""}</p>
      ${open ? `<div>已填 ${filled} / ${count} 题</div><div class="track"><i style="width:${100*filled/count}%"></i></div>` : ""}
      <div class="math-actions"><button class="primary">${open ? "继续作答" : last ? "再练一遍" : "开始整卷练习"}</button>
      ${last ? `<button class="textbtn">上次成绩 · ${Math.round(100*last.ids.filter(id=>answered(last,id)?.ok).length/last.ids.length)} 分</button>` : ""}</div>`;
    card.querySelector(".primary").onclick = () => mathStart("library",open || newMathPaper(paper));
    if (last) card.querySelector(".textbtn").onclick = () => mathStart("library",last);
    main.querySelector(".math-paper-list").append(card);
  }
}

function showMathPaper(papers, selected) {
  $("inside").innerHTML = `<div class="math-picker">
    <h2>整卷练习</h2>
    <div class="math-fields"><label>试卷<select id="exam-paper">${mathPaperOptions(papers, selected)}</select></label></div>
    <p id="math-paper-count" role="status"></p>
    <p class="meta">按原题号练习完整试卷，计时不限时。交卷前可修改答案，交卷后统一评分，计分题留空得 0 分。</p>
    <div><button class="primary" id="math-paper-start">开始整卷练习</button></div>
  </div>`;
  function selectPaper() {
    const paper = papers.find(p => p.source === $("exam-paper").value);
    const questions = mathPaperQuestions(paper.name);
    const manual = questions.filter(q => q.answer == null).length;
    $("math-paper-count").textContent = `原卷共 ${questions.length} 题，${questions.length-manual} 题计分。` +
      (manual ? `另有 ${manual} 题可填写，交卷后对照答案图自查。` : "");
    $("math-paper-start").disabled = manual === questions.length;
    $("math-paper-start").onclick = () => {
      $("dialog").close();
      mathStart("library", newMathPaper(paper));
    };
  }
  $("exam-paper").onchange = selectPaper;
  selectPaper();
  $("dialog").showModal();
}

// Raise the recommendation only after enough distinct questions have been tried.
function mathChallengeLevel(scores) {
  let count = 0, total = 0;
  for (const t of scores) {
    if (t.mastery == null) continue;
    count += t.practiced;
    total += t.mastery * t.practiced;
  }
  if (count >= 30 && total / count >= 85) return 5;
  if (count >= 10 && total / count >= 70) return 4;
  return 3;
}
function mathChallenge() {
  const level = mathChallengeLevel(mathTopics());
  showMathChallenge(pool().filter(q => q.answer != null && q.difficulty === level), true);
}
function showMathChallenge(questions, recommended = false) {
  if (!questions.length) return;
  const key = "challenge-" + uniqueId();
  const list = ordered(questions, key);
  if (recommended) {
    const history = mathAnalysis.student().items;
    list.sort((a,b) => Number(history.has(a.id)) - Number(history.has(b.id)));
  }
  const selected = list.slice(0,5), minutes = selected.length * 3;
  const levels = [...new Set(selected.map(q => q.difficulty))].sort().join("、");
  $("inside").innerHTML = `<div class="math-picker">
    <h2>限时挑战</h2>
    <p>${recommended ? "推荐" : "难度"} ${levels} 星 · ${selected.length} 题 · 限时 ${minutes} 分钟</p>
    <p class="meta">开始后倒计时，交卷前可修改答案。时间到自动交卷，空题按 0 分计算。离开期间继续计时，超时后重新打开会按已保存的答案交卷。</p>
    <div><button class="primary" id="math-challenge-start">开始挑战</button></div>
  </div>`;
  $("math-challenge-start").onclick = () => {
    $("dialog").close();
    mathStart("library", {
      ids:selected.map(q => q.id),key,title:"限时挑战",mode:"challenge",limitMs:minutes * 60000
    });
  };
  $("dialog").showModal();
}
