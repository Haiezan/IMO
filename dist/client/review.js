// Sync replaces the log array. Within a snapshot submissions only append.
let indexedLogs, indexedGrade, indexedCount = 0;
const triesBySession = new Map();
function attemptsFor(s, id) {
  if (indexedLogs !== state.logs || indexedGrade !== grade || indexedCount > state.logs.length) {
    indexedLogs = state.logs;
    indexedGrade = grade;
    indexedCount = 0;
    triesBySession.clear();
  }
  while (indexedCount < indexedLogs.length) {
    const a = indexedLogs[indexedCount++];
    if (a.grade !== grade) continue;
    if (!triesBySession.has(a.key)) triesBySession.set(a.key, new Map());
    const items = triesBySession.get(a.key);
    if (!items.has(a.id)) items.set(a.id, []);
    items.get(a.id).push(a);
  }
  return triesBySession.get(s.key)?.get(id) || [];
}

function answered(s, id) {
  const tries = attemptsFor(s, id);
  // Older versions closed the question on its first submission.
  return tries.find(practiceFinished);
}

function attemptName(a) {
  if(a.basicSlot){
    // Keep the original row key when importing pre-subject account history.
    const scope=a.basicSubject ? a.basicSubject+":" : "";
    return "attempt:basic-slot:"+scope+a.day+":"+a.basicSlot+":try"+a.tryNo;
  }
  const base = "attempt:" + a.key + ":" + a.id;
  return a.tryNo > 1 ? base + ":try" + a.tryNo : base;
}

// Replay the same immutable submissions locally and after account sync.
function mistakeBook() {
  const entries = replayPractice(logs().filter(a => questionById(a.id)));
  return [...entries.values()].sort((a,b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
}

let reviewSubject='';
function reviewPlan(subject='') {
  const today = dayKey(), key = "review-" + grade + "-" + today;
  const unfinished = logs().filter(a => a.key === key && !answered({key}, a.id)).map(a => a.id);
  const due = mistakeBook().filter(entry => entry.due <= today).map(entry => entry.id);
  const ids = [...new Set([...unfinished, ...due])].filter(id => !answered({key}, id) && (!subject || subjectOf(questionById(id))===subject));
  return {key, ids, title:"错题复习"};
}

function mistakePage() {
  solutionCards.stop();
  const entries = mistakeBook().filter(e=>!reviewSubject || subjectOf(questionById(e.id))===reviewSubject), plan = reviewPlan(reviewSubject), today = dayKey();
  main.innerHTML = head("错题集", cn[grade] + "年级 · 共 " + entries.length + " 道待巩固题目") +
    '<label>科目 <select id="review-subject"><option value="">全部科目</option>'+Object.entries(subjectNames).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join("")+'</select></label><section class="card"><div class="cardtop"><h2>今日复习</h2><button class="primary" id="start-review" ' +
    (plan.ids.length ? "" : "disabled") + '>开始复习（' + plan.ids.length + ' 题）</button></div>' +
    '<p class="meta">答错后次日复习。到期复习时，在本轮内答对即可获得该题奖励。首答正确才通过本轮，之后间隔 3 天、7 天再练。连续通过三轮即移出，再答错则重新计轮。</p></section>' +
    '<section class="card sectiongap"><h2>待巩固题目</h2>' +
    (entries.map(entry => {
      const q = questionById(entry.id);
      const cloudSolution = !q.basic && (q.difficulty >= explanationPolicy.codexMinStars || explanationPolicy.codexItems.includes(q.id));
      return '<div class="topicrow"><div><b>' + q.topic + '</b> ' + difficulty(q) +
        '<small>' + source(q) + '</small></div><div class="end"><b>' +
        (entry.due <= today ? "已到期" : entry.due + " 复习") + '</b><small>已通过 ' +
        entry.passed + ' / 3 轮</small></div></div>' +
        ((lan || localServer) ? '<details class="question-hint" data-explain="' + escapeHtml(q.id) + '"><summary>AI 讲解这道题 · ' + (cloudSolution ? "Codex 云端" : "本地 4B 优先") + '</summary>' +
        '<div class="solution-body"></div></details>' : '');
    }).join("") || '<p class="empty">目前没有待巩固的错题。</p>') + '</section>';
  main.insertAdjacentHTML("beforeend", '<section class="card sectiongap" id="saved-lessons" hidden></section>');
  if(lan && (!reviewSubject || reviewSubject==="zh")) chinesePractice.summary(true);
  if(lan || localServer) solutionCards.archive($("saved-lessons"),new Set(entries.map(e=>e.id)),reviewSubject);
  main.querySelectorAll("[data-explain]").forEach(solutionCards.bind);
  $("review-subject").value=reviewSubject; $("review-subject").onchange=e=>{reviewSubject=e.target.value;mistakePage();};
  $("start-review").onclick = () => {session = plan; render();};
}
