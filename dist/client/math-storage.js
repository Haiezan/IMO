"use strict";

// Keep drafts separate from the full activity history. Each edit is durable
// immediately, while queueRow coalesces network writes for the same session.
function mathRow(name) {
  return JSON.parse(localStorage.getItem(cacheKey + ":" + name));
}

function cacheMathRow(row) {
  const key = cacheKey + ":" + row.name;
  const encoded = JSON.stringify({name:row.name, value:row.value, stamp:row.stamp});
  if (localStorage.getItem(key) === encoded) return false;
  localStorage.setItem(key, encoded);
  return true;
}

function writeMathRow(name, value) {
  const previous = mathRow(name);
  if (previous?.value?.session?.submitted || JSON.stringify(previous?.value) === JSON.stringify(value)) return;
  const time = stamp();
  queueRow(name, value, time);
  cacheMathRow({name, value, stamp:time});
}

function mathFavorite(id) {
  return mathRow("math-favorite:" + id)?.value === true;
}
function toggleMathFavorite(id) {
  const selected = !mathFavorite(id);
  writeMathRow("math-favorite:" + id, selected);
  return selected;
}
function mathReason(id) {
  return mathRow("math-reason:" + id)?.value || "";
}
function setMathReason(id, reason) {
  writeMathRow("math-reason:" + id, reason);
}

function mathSessionName(key, level = grade) {
  return "math-session:" + level + ":" + key;
}

function savedMathSession(key) {
  const row = mathRow(mathSessionName(key));
  if (row) return row.value.session;
  const old = legacyMathResume();
  if (old?.grade === grade && old.session.key === key) return JSON.parse(JSON.stringify(old.session));
}

function legacyMathResume() {
  const old = state.resume;
  if (!old || !["daily","topics","library","mistakes"].includes(old.page) ||
      !old.session?.ids?.length || !old.session.ids.every(id => {
        const q = byId.get(id);
        return q?.grade === old.grade && !q.basic && q.answer != null;
      })) return null;
  return old;
}

function preserveMathResume() {
  const old = legacyMathResume();
  if (!old) return;
  const name = mathSessionName(old.session.key, old.grade);
  if (!mathRow(name)) writeMathRow(name, {grade:old.grade, page:old.page, session:old.session});
}

function mathSessions(level=grade) {
  const prefix = cacheKey + ":" + mathSessionName("",level);
  const records = Object.keys(localStorage).filter(k => k.startsWith(prefix))
    .map(k => JSON.parse(localStorage.getItem(k)))
    .sort((a,b) => b.stamp.localeCompare(a.stamp))
    .map(row => ({...row.value, updated:row.stamp.slice(0,24)}));
  const old = legacyMathResume();
  if (old?.grade === level && !records.some(r => r.session.key === old.session.key)) {
    records.push({...old, session:JSON.parse(JSON.stringify(old.session)), updated:old.updated || ""});
  }
  return records;
}

// A passive repaint must not write an older tab's unedited session back.
const mathSessionCopies = new WeakMap();
function saveMathSession(page, s) {
  if (!s.ids.length) return;
  const copy = JSON.stringify(s);
  if (copy === mathSessionCopies.get(s)) return;
  writeMathRow(mathSessionName(s.key), {grade, page, session:s});
  mathSessionCopies.set(s, copy);
}

function refreshMathSession() {
  if (!session || !["daily","topics","library","mistakes"].includes(page)) return false;
  const saved = mathRow(mathSessionName(session.key))?.value.session;
  if (!saved || (!saved.submitted && document.querySelector("#answerform :focus, dialog[open]"))) return false;
  const copy = JSON.stringify(saved);
  if (copy === mathSessionCopies.get(session) || copy === JSON.stringify(session)) return false;
  if (saved.submitted && $("dialog").open && $("math-confirm")) $("dialog").close();
  session = saved;
  mathSessionCopies.set(session, copy);
  return true;
}
