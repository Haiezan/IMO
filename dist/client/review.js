const TRY_LIMIT = 3;
const REVIEW_INTERVALS = [1, 3, 7];

function attemptsFor(s, id) {
  return logs().filter(a => a.key === s.key && a.id === id);
}

function answered(s, id) {
  const tries = attemptsFor(s, id);
  // Older versions closed the question on its first submission.
  return tries.find(a => a.ok || !a.tryNo || a.tryNo >= TRY_LIMIT);
}

function attemptName(a) {
  if(a.basicSlot) return "attempt:basic-slot:"+a.day+":"+a.basicSlot+":try"+a.tryNo;
  const base = "attempt:" + a.key + ":" + a.id;
  return a.tryNo > 1 ? base + ":try" + a.tryNo : base;
}

function nextReviewDay(day, interval) {
  const [year, month, date] = day.split("-").map(Number);
  return dayKey(new Date(year, month - 1, date + interval, 12));
}

// Replay the same immutable submissions locally and after account sync.
function mistakeBook() {
  const entries = new Map();
  for (const a of logs()) {
    if (!questionById(a.id)) continue;
    if (!a.ok) {
      entries.set(a.id, {id:a.id, passed:0, due:nextReviewDay(a.day, REVIEW_INTERVALS[0])});
      continue;
    }
    const entry = entries.get(a.id);
    if (!entry || a.tryNo !== 1 || a.day < entry.due) continue;
    entry.passed++;
    if (entry.passed === REVIEW_INTERVALS.length) entries.delete(a.id);
    else entry.due = nextReviewDay(a.day, REVIEW_INTERVALS[entry.passed]);
  }
  return [...entries.values()].sort((a,b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
}

function reviewPlan() {
  const today = dayKey(), key = "review-" + grade + "-" + today;
  const unfinished = logs().filter(a => a.key === key && !answered({key}, a.id)).map(a => a.id);
  const due = mistakeBook().filter(entry => entry.due <= today && (!questionById(entry.id).basic || basicSlotFor(questionById(entry.id)))).map(entry => entry.id);
  const ids = [...new Set([...unfinished, ...due])].filter(id => !answered({key}, id));
  return {key, ids, title:"错题复习"};
}

function mistakePage() {
  const entries = mistakeBook(), plan = reviewPlan(), today = dayKey();
  main.innerHTML = head("错题集", cn[grade] + "年级 · 共 " + entries.length + " 道待巩固原题") +
    '<section class="card"><div class="cardtop"><h2>今日复习</h2><button class="primary" id="start-review" ' +
    (plan.ids.length ? "" : "disabled") + '>开始复习（' + plan.ids.length + ' 题）</button></div>' +
    '<p class="meta">答错后次日复习。到期首答正确后，间隔 3 天、7 天再练。连续通过三轮即移出，再答错则重新计轮。</p></section>' +
    '<section class="card sectiongap"><h2>待巩固原题</h2>' +
    (entries.map(entry => {
      const q = questionById(entry.id);
      return '<div class="topicrow"><div><b>' + q.topic + '</b> ' + difficulty(q) +
        '<small>' + source(q) + '</small></div><div class="end"><b>' +
        (entry.due <= today ? "已到期" : entry.due + " 复习") + '</b><small>已通过 ' +
        entry.passed + ' / 3 轮</small></div></div>';
    }).join("") || '<p class="empty">目前没有待巩固的错题。</p>') + '</section>';
  $("start-review").onclick = () => {session = reviewPlan(); render();};
}
