const lan = document.documentElement.dataset.lan === "1";
const cloud = lan || location.protocol === "https:" && !["localhost","127.0.0.1"].includes(location.hostname);
let owner = "", syncing = false, syncTimer, mounted = false;
let cacheKey = cloud ? "" : "atlas-v1";
const practiceKey = () => cacheKey + ":practice";
const pendingPrefix = () => cacheKey + ":pending:";
const uniqueId = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,"0")).join("");
let lastStampMs = 0;
const stamp = () => {
  lastStampMs = Math.max(Date.now(), lastStampMs + 1);
  return new Date(lastStampMs).toISOString() + ":" + uniqueId();
};
const statusText = message => { $("sync-status").textContent = message; };

function queueRow(name, value, time = stamp()) {
  if (!owner) return;
  localStorage.setItem(pendingPrefix() + name, JSON.stringify({name, value, stamp:time}));
  statusText("正在同步…");
  clearTimeout(syncTimer);
  syncTimer = setTimeout(synchronize, name.startsWith("math-session:") && !value.session.submitted ? 650 : 150);
}
function pendingRows() {
  return Object.keys(localStorage).filter(k => k.startsWith(pendingPrefix()))
    .map(k => JSON.parse(localStorage.getItem(k))).filter(Boolean)
    .sort((a,b) => Number(a.name.startsWith("exchange:"))-Number(b.name.startsWith("exchange:")) ||
      (a.value?.tryNo || 1) - (b.value?.tryNo || 1) || a.stamp.localeCompare(b.stamp));
}
function importHistory(old) {
  (old.logs || []).forEach((a,i) => {
    if (/^(paper|challenge)-/.test(a.key)) return; // Imported atomically below.
    queueRow(attemptName(a), a, (a.at || a.day + "T00:00:00.000Z") + ":" + String(i).padStart(10,"0"));
  });
  for (const key of Object.keys(localStorage).filter(k => k.startsWith("atlas-v1:math-"))) {
    const row = JSON.parse(localStorage.getItem(key));
    queueRow(row.name, row.value, row.stamp);
  }
  const opening=old.rewardOpening || rewardOpening(old.logs || [],questionById,growthRules,old.exchanges,old.familyPoints);
  for (const [level,last] of Object.entries(old.exchanges || {})) {
    const paid=(opening.paidByGrade?.[level] || 0)+Math.max(0,last-(opening.exchangeSlots[level]||0));
    if (paid>0) queueRow("exchange:"+level+":"+paid,paid,"0");
  }
  for (const [k,v] of Object.entries(old.dailyTargets || {})) queueRow("target:"+k,v,"0");
  for (const [k,v] of Object.entries(old.plans || {})) queueRow("plan:"+k,v,"0");
  if (!lan && old.grade) queueRow("grade",old.grade,"0");
}
function applyRows(remote, accountGrade, homework, oralStars, familyPoints, englishStudy, wallet, chineseStudy) {
  const rows = new Map(remote.map(r => [r.name,r]));
  const confirmed = new Set(rows.keys());
  for (const r of pendingRows()) {
    const prev = rows.get(r.name);
    if (prev?.value?.session?.submitted) continue;
    if (r.name.startsWith("math-session:") && r.value.session.submitted) {
      // A student may finish an exam while an earlier GET is still in flight.
      // Keep their optimistic answers visible until the atomic submission returns.
      rows.set(r.name,r);
      const s = r.value.session;
      s.ids.forEach((id,i) => {
        const input = s.drafts?.[id];
        if (!input?.trim()) return;
        const value = {grade:r.value.grade, day:s.day, at:s.at, key:s.key, id, input,
          tryNo:1, durationMs:s.times?.[id] || 0, ok:matches(input,byId.get(id).answer)};
        const name = attemptName(value);
        rows.set(name, {name,value,stamp:r.stamp+":"+String(i).padStart(4,"0")});
      });
    } else if (!prev || (!r.name.startsWith("attempt:") && r.stamp > prev.stamp)) rows.set(r.name,r);
  }
  const cached = read();
  const next = {draws:{...cached.draws, ...state.draws},logs:[],plans:{},dailyTargets:{},reports:cached.reports || {}};
  let mathChanged = false;
  const slotOwners = new Map();
  next.exchanges = {};
  if (lan && familyPoints) next.familyPoints = familyPoints;
  if (wallet) next.confirmedWallet = wallet;
  if (lan && englishStudy) next.englishStudy = englishStudy;
  if (lan && chineseStudy) next.chineseStudy = chineseStudy;
  if (lan && homework) next.homework = homework;
  if (lan && oralStars) next.oralStars = oralStars;
  next.gameSpent = {};
  next.revivalSpent = {};
  next.flightEarned = {};
  next.drawBatches = {...cached.drawBatches,...state.drawBatches};
  next.drawTimes = {...state.drawTimes};
  for (const {name,value:v,stamp:time} of [...rows.values()].sort((a,b) => a.stamp.localeCompare(b.stamp) || a.name.localeCompare(b.name))) {
    if (name.startsWith("math-")) {
      if (cacheMathRow({name,value:v,stamp:time})) mathChanged = true;
    } else if (name.startsWith("attempt:") && questionById(v.id)) {
      const q=questionById(v.id);
      if(q.basic && !(v.key?.startsWith('review-') && !v.basicSlot)) {
        const key=subjectOf(q)+":"+v.day+":"+v.basicSlot;
        if(!Number.isInteger(v.basicSlot) || v.basicSlot<1 || v.basicSlot>20 || (slotOwners.has(key) && slotOwners.get(key)!==v.id)) continue;
        slotOwners.set(key,v.id);
      }
      const log={...v};
      for (const key of Object.keys(log)) if (key.startsWith("growth")) delete log[key];
      const receipt=lan && rows.get("growth-math:"+name)?.value;
      if (receipt) Object.assign(log,receipt);
      else if (lan && !confirmed.has(name) && (wallet?.policy==="B" || wallet?.customPractice)) log.growthPolicy="pending";
      next.logs.push(log);
    } else if (name.startsWith("flightstar:")) {
      const level = name.split(":")[1];
      next.flightEarned[level] = (next.flightEarned[level] || 0) + Number(v);
    } else if (name.startsWith("flightrevive:")) {
      const level = name.split(":")[1];
      next.revivalSpent[level] = (next.revivalSpent[level] || 0) + Number(v);
    } else if (name.startsWith("gamecost:")) {
      const level = name.split(":")[1];
      next.gameSpent[level] = (next.gameSpent[level] || 0) + Number(v);
    } else if (/^exchange:[1-8]:[1-9]\d*$/.test(name)) {
      const [,level,slot] = name.split(":");
      next.exchanges[level] = Math.max(next.exchanges[level] || 0, Number(slot));
    } else if (name.startsWith("drawbatch:")) {next.drawBatches[name]=v;}
    else if (name.startsWith("draw:")) {next.draws[name] = v; next.drawTimes[name] = time;}
    else if (name.startsWith("plan:")) next.plans[name.slice(5)] = v;
    else if (name.startsWith("target:")) next.dailyTargets[name.slice(7)] = v;
    else if (name === "avatar" && typeof v === "string") next.avatar = v;
    else if (name === "grade" && !lan) next.grade = v;
    else if (name === "resume") next.resume = {...v, updated:time.slice(0,24)};
  }
  scoreAttempts(next.logs);
  next.reviewRewards = true;
  if (lan) next.grade = accountGrade;
  const changed = JSON.stringify(next) !== JSON.stringify(state);
  state = next;
  save();
  return changed || mathChanged;
}

// Respect both the 50-row limit and the LAN host's 3 MB JSON limit.
function* progressBatches(pending) {
  let rows = [], bytes = 0;
  const encoder = new TextEncoder();
  for (const row of pending) {
    const size = encoder.encode(JSON.stringify(row)).length + 1;
    if (rows.length && (rows.length === 50 || bytes + size > 2900000)) {
      yield rows;
      rows = [];
      bytes = 0;
    }
    rows.push(row);
    bytes += size;
  }
  if (rows.length) yield rows;
}
async function progressRequest(options) {
  const res = await fetch("/api/progress",{cache:"no-store",...options});
  if (res.status === 401 || res.status === 409) throw Error("account");
  if (!res.ok) throw Error("network");
  return res.json();
}
function reloadPracticeRules() {
  // A failed deferred script does not block subsequent scripts from running.
  return new Promise(resolve => {
    const script = document.createElement("script");
    script.src = "practice-rewards.js?v=20261203-rule1";
    script.onload = script.onerror = () => {
      script.remove();
      resolve(typeof globalThis.replayPractice === "function");
    };
    document.head.append(script);
  });
}
async function synchronize() {
  if (syncing || !cloud) return;
  clearTimeout(syncTimer);
  syncing = true;
  try {
    if (typeof globalThis.replayPractice !== "function" && !await reloadPracticeRules()) {
      statusText("练习规则加载失败 · 点击重试");
      if (!mounted) main.textContent = "请检查网络，再点击上方的重试按钮加载练习规则。";
      return;
    }
    let snapshot;
    if (!owner) {
      snapshot = await progressRequest();
      owner = snapshot.owner;
      $("account-name").textContent = snapshot.username || "";
      $("account-name").title = snapshot.username || "";
      if (lan) {
        const logout = document.createElement("button");
        logout.type = "button";
        logout.className = "textbtn";
        logout.textContent = "退出";
        logout.title = "退出账号 " + snapshot.username;
        logout.onclick = async () => {
          checkpointMathTime();
          await synchronize();
          if (pendingRows().length) { statusText("请在同步完成后退出"); return; }
          if (studentProfile.editing && !studentProfile.leave()) return;
          if (page==="profile") AtlasCenter.profile();
          try {
            const response = await fetch("/api/logout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
            if (response.ok || response.status === 401) {
              leaveMathQuestion();
              location.replace("/");
            } else statusText("退出失败，请重试");
          } catch { statusText("退出失败，请检查网络"); }
        };
        $("header-wallet").after(logout);
      }
      cacheKey = "atlas-account:" + owner;
      const legacy = localStorage.getItem("atlas-v1");
      if (legacy && !localStorage.getItem("atlas-migrated") &&
          confirm("此浏览器有旧版学习记录。要将它们合并到当前登录账号吗？")) {
        importHistory(JSON.parse(legacy));
        localStorage.setItem("atlas-migrated",owner);
      }
    }
    const pending = pendingRows();
    let skippedExchanges=0;
    for (const rows of progressBatches(pending)) {
      const result=await progressRequest({method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({owner,rows})});
      skippedExchanges+=result?.skippedExchanges || 0;
    }
    // Once the account is known, POST already verifies the owner. Fetch a
    // single authoritative snapshot after writing, including for draft edits.
    if (pending.length || !snapshot) {
      snapshot = await progressRequest();
      if (snapshot.owner !== owner) throw Error("account");
      for (const r of pending) {
        const key = pendingPrefix() + r.name;
        if (localStorage.getItem(key) === JSON.stringify(r)) localStorage.removeItem(key);
      }
    }
    if (lan) studentProfile.accept(snapshot.identity,snapshot.profilePresets);
    const changed = applyRows(snapshot.rows, snapshot.grade, snapshot.homework, snapshot.oralStars, snapshot.familyPoints,snapshot.englishStudy,snapshot.wallet,snapshot.chineseStudy);
    if (changed && lan) AtlasCenter.clearCache();
    if (mounted && lan && grade !== snapshot.grade) { location.reload(); return; }
    if (!mounted) {
      grade = Number(state.grade) || 3;
      $("grade").disabled = lan;
      if (lan) $("grade").title = "所在年级由管理员修改";
      startApp();
      mounted = true;
    } else {
      const editing = reportBusy || $("dialog").open || document.querySelector(
        "#answerform :focus, #answerform input:checked, #ink-pad[data-started], .voice-dialog[open], " +
        "main .sky-game, main .flight-stage, main form :focus, main select:focus, main textarea:focus");
      if (refreshMathSession() || (changed && !editing)) {
        if (page === "daily" && session?.key === "daily-"+grade+"-"+dayKey()) session = mathDailySession(daily(),true);
        render();
      }
    }
    dailyCelebration();
    // startApp/render can queue a plan and arm another timer during this sync.
    clearTimeout(syncTimer);
    if (pendingRows().length) syncTimer = setTimeout(synchronize, 200);
    else statusText(skippedExchanges?"已同步 · 离线换星超过主机可用积分，未兑换":"已同步");
  } catch (err) {
    console.error("学习进度或首页加载失败", err);
    if (err.message === "account" && (mounted || lan)) { location.reload(); return; }
    statusText(owner && mounted ? "待同步 · 点击重试" : "连接账号失败 · 点击重试");
    if (!mounted) main.textContent = "连接账号后即可继续练习。请检查网络和登录状态，再点击重试。";
  } finally { syncing = false; }
}
function launch() {
  if (!cloud) {
    if (!state.rewardOpening) {
      state.rewardOpening=rewardOpening(state.logs,questionById,growthRules,state.exchanges,state.familyPoints);
      localStorage.setItem(cacheKey,JSON.stringify(state));
    }
    startApp(); dailyCelebration(); return;
  }
  $("sync-status").hidden = false;
  $("sync-status").onclick = synchronize;
  $("grade").disabled = true;
  statusText("正在读取进度…");
  synchronize();
  addEventListener("online",synchronize);
  document.addEventListener("visibilitychange",() => { if (!document.hidden) synchronize(); });
  setInterval(() => { if (!document.hidden) synchronize(); },30000);
}
