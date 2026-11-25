const cloud = location.protocol === "https:" && !["localhost","127.0.0.1"].includes(location.hostname);
let owner = "", syncing = false, syncTimer, mounted = false;
let cacheKey = cloud ? "" : "atlas-v1";
const practiceKey = () => cacheKey + ":practice";
const pendingPrefix = () => cacheKey + ":pending:";
const stamp = () => new Date().toISOString() + ":" + crypto.randomUUID();
const statusText = message => { $("sync-status").textContent = message; };

function queueRow(name, value, time = stamp()) {
  if (!owner) return;
  localStorage.setItem(pendingPrefix() + name, JSON.stringify({name, value, stamp:time}));
  statusText("正在同步…");
  clearTimeout(syncTimer);
  syncTimer = setTimeout(synchronize, 150);
}
function pendingRows() {
  return Object.keys(localStorage).filter(k => k.startsWith(pendingPrefix()))
    .map(k => JSON.parse(localStorage.getItem(k))).filter(Boolean);
}
function importHistory(old) {
  (old.logs || []).forEach((a,i) => {
    queueRow(attemptName(a), a, a.day + "T00:00:00.000Z:" + String(i).padStart(10,"0"));
  });
  for (const [k,n] of Object.entries(old.exchanges || {})) if(n>0) queueRow("exchange:"+k+":"+n,n,"0");
  for (const [k,v] of Object.entries(old.dailyTargets || {})) queueRow("target:"+k,v,"0");
  for (const [k,v] of Object.entries(old.plans || {})) queueRow("plan:"+k,v,"0");
  if (old.grade) queueRow("grade",old.grade,"0");
}
function applyRows(remote) {
  const rows = new Map(remote.map(r => [r.name,r]));
  for (const r of pendingRows()) {
    const prev = rows.get(r.name);
    if (!prev || (!r.name.startsWith("attempt:") && r.stamp > prev.stamp)) rows.set(r.name,r);
  }
  const next = {draws:{...read().draws,...state.draws},logs:[],plans:{},dailyTargets:{},reports:read().reports || {}};
  const awarded = new Set(), slotOwners = new Map();
  next.exchanges = {};
  next.drawTimes = {...state.drawTimes};
  for (const {name,value:v,stamp:time} of [...rows.values()].sort((a,b) => a.stamp.localeCompare(b.stamp) || a.name.localeCompare(b.name))) {
    if (name.startsWith("attempt:") && questionById(v.id)) {
      const q=questionById(v.id);
      if(q.basic) {
        const key=v.day+":"+v.basicSlot;
        if(!Number.isInteger(v.basicSlot) || v.basicSlot<1 || v.basicSlot>20 || (slotOwners.has(key) && slotOwners.get(key)!==v.id)) continue;
        slotOwners.set(key,v.id);
      }
      const gain = v.ok && !awarded.has(v.id) ? (q.basic ? 1 : 10) : 0;
      if (v.ok) awarded.add(v.id);
      next.logs.push({...v,gain,stars:gain ? q.difficulty : 0});
    } else if (/^exchange:[1-8]:[1-9]\d*$/.test(name)) {
      const [,level,slot] = name.split(":");
      next.exchanges[level] = Math.max(next.exchanges[level] || 0, Number(slot));
    } else if (name.startsWith("draw:")) {next.draws[name] = v; next.drawTimes[name] = time;}
    else if (name.startsWith("plan:")) next.plans[name.slice(5)] = v;
    else if (name.startsWith("target:")) next.dailyTargets[name.slice(7)] = v;
    else if (name === "avatar" && typeof v === "string") next.avatar = v;
    else if (name === "grade") next.grade = v;
    else if (name === "resume") next.resume = v;
  }
  const changed = JSON.stringify(next) !== JSON.stringify(state);
  state = next;
  save();
  return changed;
}
async function progressRequest(options) {
  const res = await fetch("/api/progress",{cache:"no-store",...options});
  if (res.status === 401 || res.status === 409) throw Error("account");
  if (!res.ok) throw Error("network");
  return res.json();
}
async function synchronize() {
  if (syncing || !cloud) return;
  syncing = true;
  try {
    let snapshot = await progressRequest();
    if (owner && owner !== snapshot.owner) throw Error("account");
    if (!owner) {
      owner = snapshot.owner;
      cacheKey = "atlas-account:" + owner;
      const legacy = localStorage.getItem("atlas-v1");
      if (legacy && !localStorage.getItem("atlas-migrated") &&
          confirm("此浏览器有旧版学习记录。要将它们合并到当前登录账号吗？")) {
        importHistory(JSON.parse(legacy));
        localStorage.setItem("atlas-migrated",owner);
      }
    }
    const pending = pendingRows();
    for (let i=0; i<pending.length; i+=50) {
      const rows = pending.slice(i,i+50);
      await progressRequest({method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({owner,rows})});
    }
    if (pending.length) {
      snapshot = await progressRequest();
      if (snapshot.owner !== owner) throw Error("account");
      for (const r of pending) {
        const key = pendingPrefix() + r.name;
        if (localStorage.getItem(key) === JSON.stringify(r)) localStorage.removeItem(key);
      }
    }
    const changed = applyRows(snapshot.rows);
    if (!mounted) {
      grade = Number(state.grade) || 3;
      mounted = true;
      $("grade").disabled = false;
      startApp();
    } else if (changed && !document.querySelector("#answerform :focus, #answerform input:checked") && !$("dialog").open && !reportBusy) {
      if (page === "daily" && session) session = {...daily(),index:session.index};
      render();
    }
    if (pendingRows().length) syncTimer = setTimeout(synchronize, 200);
    else statusText("已同步");
  } catch (err) {
    if (err.message === "account" && mounted) { location.reload(); return; }
    statusText(owner && mounted ? "待同步 · 点击重试" : "连接账号失败 · 点击重试");
    if (!mounted) main.textContent = "连接账号后即可继续练习。请检查网络和登录状态，再点击重试。";
  } finally { syncing = false; }
}
function launch() {
  if (!cloud) { startApp(); return; }
  $("sync-status").hidden = false;
  $("sync-status").onclick = synchronize;
  $("grade").disabled = true;
  statusText("正在读取进度…");
  synchronize();
  addEventListener("online",synchronize);
  document.addEventListener("visibilitychange",() => { if (!document.hidden) synchronize(); });
  setInterval(() => { if (!document.hidden) synchronize(); },30000);
}
