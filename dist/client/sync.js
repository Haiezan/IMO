const lan = document.documentElement.dataset.lan === "1";
const cloud = lan || location.protocol === "https:" && !["localhost","127.0.0.1"].includes(location.hostname);
let owner = "", syncing = false, syncTimer, mounted = false;
let cacheKey = cloud ? "" : "atlas-v1";
const practiceKey = () => cacheKey + ":practice";
const pendingPrefix = () => cacheKey + ":pending:";
const syncIssuePrefix = () => cacheKey + ":sync-issue:";
let remoteProgress, blockedBackup;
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
// Keep the exact serialized version so a response cannot clear a newer edit.
const queuedVersions = new WeakMap();
function acknowledgeRows(rows) {
  for (const row of rows) {
    const key = pendingPrefix() + row.name;
    if (localStorage.getItem(key) === queuedVersions.get(row)) localStorage.removeItem(key);
  }
}
function progressUnit(name) {
  // A paper/challenge is already one server-expanded, atomic session row.
  // Regular and basic retries must travel with their first attempt.
  return name.startsWith("attempt:") ? name.replace(/:try\d+$/, "") : name;
}
function syncIssues() {
  if (!owner) return [];
  const issues = Object.keys(localStorage).filter(k => k.startsWith(syncIssuePrefix())).map(key => {
    const raw = localStorage.getItem(key);
    try {
      const issue = JSON.parse(raw);
      if (Array.isArray(issue?.records) && issue.records.every(r=>typeof r?.name==="string" && typeof r.raw==="string"))
        return {...issue,key};
    } catch {}
    return {key, message:"备份格式无法读取，请导出后交给家长。", records:[], raw};
  });
  if (blockedBackup) issues.push(blockedBackup);
  return issues;
}
function holdProgress(records, message) {
  // Save the original bytes first. A failed write leaves the pending queue intact.
  const key = syncIssuePrefix() + uniqueId();
  const issue = {time:new Date().toISOString(), message, records};
  try { localStorage.setItem(key, JSON.stringify(issue)); }
  catch (error) {
    blockedBackup = {...issue, message:"本机空间不足，记录还在待同步队列里。请先导出备份。"};
    throw error;
  }
  for (const {name,raw} of records) {
    const pending = pendingPrefix() + name;
    if (localStorage.getItem(pending) === raw) localStorage.removeItem(pending);
  }
}
function pendingRows() {
  const result = [], damaged = new Map(), prefix = pendingPrefix();
  for (const key of Object.keys(localStorage).filter(k => k.startsWith(prefix))) {
    const raw = localStorage.getItem(key), name = key.slice(prefix.length);
    if (raw === null) continue;
    let row;
    try { row = JSON.parse(raw); } catch {}
    if (!row || row.name !== name || typeof row.stamp !== "string") {
      const unit = progressUnit(name);
      if (!damaged.has(unit)) damaged.set(unit,[]);
      damaged.get(unit).push({name,raw});
      continue;
    }
    queuedVersions.set(row,raw);
    result.push(row);
  }
  for (const [unit,records] of damaged) {
    for (const row of result) if (progressUnit(row.name)===unit)
      records.push({name:row.name,raw:queuedVersions.get(row)});
    holdProgress(records,"本机记录格式不完整，原始内容已保留。");
  }
  // A later retry can arrive after its first attempt was isolated. Keep it
  // with that answer until the student explicitly restores the group.
  const valid = result.filter(row=>!damaged.has(progressUnit(row.name)));
  if (valid.some(r=>r.name.startsWith("attempt:") && r.value?.tryNo>1)) {
    const held = new Set(syncIssues().flatMap(issue=>issue.records.map(r=>progressUnit(r.name))));
    for (const group of progressGroups(valid)) {
      const unit = progressUnit(group[0].name);
      if (!held.has(unit) || !group.every(r=>r.value?.tryNo>1)) continue;
      holdProgress(group.map(r=>({name:r.name,raw:queuedVersions.get(r)})),"请与待处理的首次作答一起重试。");
      damaged.set(unit,[]);
    }
  }
  return valid.filter(row=>!damaged.has(progressUnit(row.name)))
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
function applyRows(remote, accountGrade, homework, oralStars, familyPoints, englishStudy, wallet, chineseStudy, removed=[]) {
  const rows = new Map(remote.map(r => [r.name,r]));
  const confirmed = new Set(rows.keys());
  for (const r of pendingRows()) {
    const prev = rows.get(r.name);
    if (prev?.value?.session?.submitted) continue;
    if (r.name.startsWith("math-session:") && r.value?.session?.submitted) {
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
  for (const name of removed) {
    if (rows.has(name)) continue; // Preserve newer unsent edits.
    if (name.startsWith("math-") && localStorage.getItem(cacheKey + ":" + name)!==null) {
      localStorage.removeItem(cacheKey + ":" + name);
      mathChanged = true;
    }
    if (name.startsWith("draw:")) { delete next.draws[name]; delete next.drawTimes[name]; }
    if (name.startsWith("drawbatch:")) delete next.drawBatches[name];
  }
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

function progressGroups(pending) {
  const groups = new Map();
  for (const row of pending) {
    const key = typeof row?.name === "string" ? progressUnit(row.name) : Symbol();
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  return [...groups.values()];
}
// Respect both the 50-row limit and the LAN host's 3 MB JSON limit.
function* progressBatches(pending) {
  let rows = [], bytes = 0;
  const encoder = new TextEncoder();
  for (const group of progressGroups(pending)) {
    const size = encoder.encode(JSON.stringify(group)).length - 1;
    if (rows.length && (rows.length + group.length > 50 || bytes + size > 2900000)) {
      yield rows;
      rows = [];
      bytes = 0;
    }
    rows.push(...group);
    bytes += size;
  }
  if (rows.length) yield rows;
}
async function progressRequest(options) {
  const res = await fetch("/api/progress",{cache:"no-store",...options});
  if (res.status === 401 || res.status === 409) throw Error("account");
  if (lan && options?.method==="POST" && (res.status===400 || res.status===413)) {
    const detail = await res.json().catch(()=>({}));
    throw Object.assign(Error("rejected"), {status:res.status, index:detail?.invalidRow});
  }
  if (!res.ok) throw Error("network");
  return res.json();
}
async function sendProgress(rows) {
  try {
    const result = await progressRequest({method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({owner,rows})});
    if (result?.owner && result.owner!==owner) throw Error("account");
    return result?.skippedExchanges || 0;
  } catch (error) {
    if (error.message!=="rejected") throw error;
    // The server rejected this entire batch before any write. Retry only
    // independent groups. Older servers may omit the offending row index.
    const groups = progressGroups(rows);
    const invalid = Number.isInteger(error.index) && rows[error.index];
    if (!invalid && groups.length>1) {
      const tail = groups.splice(Math.ceil(groups.length/2));
      return await sendProgress(groups.flat()) + await sendProgress(tail.flat());
    }
    const failed = invalid ? groups.find(group=>group.includes(invalid)) : groups[0];
    holdProgress(failed.map(row=>({name:row.name,raw:queuedVersions.get(row)})),
      error.status===413 ? "这组记录过大，暂时无法上传。" : "主机未接受这组记录，请核对日期和作答。");
    const rest = rows.filter(row=>!failed.includes(row));
    return rest.length ? sendProgress(rest) : 0;
  }
}

async function fetchProgress(previous) {
  const headers = {};
  if (lan) {
    headers["X-Progress-Sync"] = "1";
    if (previous?.version) headers["X-Progress-Version"] = previous.version;
  }
  const data = await progressRequest({headers});
  if (!data.owner || (owner && data.owner!==owner)) throw Error("account");
  if (!lan || !data.sync || data.sync==="full") {
    if (!Array.isArray(data.rows)) throw Error("snapshot");
    if (!previous) return {snapshot:data};
    const names = new Set(data.rows.map(row=>row.name));
    return {snapshot:data,removed:previous?.rows.filter(row=>!names.has(row.name)).map(row=>row.name) || []};
  }
  if (!previous?.version || data.owner!==previous.owner || !data.version) throw Error("snapshot");
  if (data.sync==="unchanged") return {snapshot:{...previous,version:data.version}, unchanged:true};
  if (data.sync!=="delta" || data.base!==previous.version || !Array.isArray(data.rows) || !Array.isArray(data.removed))
    return fetchProgress({...previous,version:null}); // Never apply a patch to the wrong base.
  const rows = new Map(previous.rows.map(row=>[row.name,row]));
  for (const key of data.removed) rows.delete(key);
  for (const row of data.rows) rows.set(row.name,row);
  const {removed,base,sync,...metadata} = data;
  return {snapshot:{...metadata,rows:[...rows.values()]},removed};
}
function retrySyncIssues() {
  for (const issue of syncIssues()) {
    if (!issue.key) continue; // A quota failure left the original rows pending.
    const safe = issue.records.length && issue.records.every(({name,raw})=>{
      const current = localStorage.getItem(pendingPrefix()+name);
      return current===null || current===raw;
    });
    if (!safe) continue;
    for (const {name,raw} of issue.records) localStorage.setItem(pendingPrefix()+name,raw);
    localStorage.removeItem(issue.key);
  }
}
function showSyncIssues() {
  const issues = syncIssues();
  if (!issues.length) return synchronize();
  const dialog = document.createElement("dialog");
  dialog.id = "sync-issues";
  dialog.setAttribute("aria-labelledby","sync-issues-title");
  dialog.innerHTML = '<h2 id="sync-issues-title">有记录需要处理</h2>'+
    '<p>以下记录仅保存在当前浏览器里。其他练习仍可同步。请先导出备份，再请家长帮忙检查。清除浏览器数据会删除本机记录。</p>'+
    '<ul></ul><p class="meta" role="status"></p>'+
    '<button type="button" class="primary" data-sync="retry">重试同步</button> '+
    '<button type="button" class="outline" data-sync="export">导出备份</button> '+
    '<button type="button" class="textbtn" data-sync="close">关闭</button>';
  const list = dialog.querySelector("ul"), notice = dialog.querySelector('[role="status"]');
  for (const issue of issues) {
    const item = document.createElement("li"), first = issue.records[0]?.name || "";
    const kind = first.startsWith("attempt:") ? "作答" : first.startsWith("math-session:") ? "练习题单" : "学习记录";
    item.textContent = (issue.time ? new Date(issue.time).toLocaleString()+" · " : "") +
      kind + "（"+issue.records.length+" 条）"+issue.message;
    list.append(item);
  }
  dialog.querySelector('[data-sync="export"]').onclick = ()=>{
    const backup = {owner,exported:new Date().toISOString(),issues:syncIssues()};
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:"application/json"}));
    const link = document.createElement("a");
    link.href=url;
    link.download="学习记录备份-"+dayKey()+".json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    notice.textContent = "备份含作答内容，请交给家长妥善保管。";
  };
  dialog.querySelector('[data-sync="retry"]').onclick = ()=>{
    if (syncing) { notice.textContent="正在同步，请稍后再试。"; return; }
    try { retrySyncIssues(); }
    catch { notice.textContent="本机空间不足，请先导出备份。"; return; }
    dialog.close();
    statusText("正在同步…");
    synchronize();
  };
  dialog.querySelector('[data-sync="close"]').onclick = ()=>dialog.close();
  dialog.onclose = ()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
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
    blockedBackup = undefined;
    if (typeof globalThis.replayPractice !== "function" && !await reloadPracticeRules()) {
      statusText("练习规则加载失败 · 点击重试");
      if (!mounted) main.textContent = "请检查网络，再点击上方的重试按钮加载练习规则。";
      return;
    }
    let snapshot;
    if (!owner) {
      ({snapshot} = await fetchProgress());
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
          await window.magicFlush?.();
          checkpointMathTime();
          await synchronize();
          if (pendingRows().length) { statusText("请在同步完成后退出"); return; }
          if (studentProfile.editing && !studentProfile.leave()) return;
          if (page==="profile") AtlasCenter.profile();
          try {
            const response = await fetch("/api/logout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
            if (response.ok || response.status === 401) {
              globalThis.StudyRun?.clear();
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
    for (const rows of progressBatches(pending)) skippedExchanges+=await sendProgress(rows);
    // Once the account is known, POST already verifies the owner. Fetch a
    // single authoritative snapshot after writing, including for draft edits.
    let unchanged, removed;
    if (pending.length || !snapshot) {
      ({snapshot,unchanged,removed} = await fetchProgress(snapshot || remoteProgress));
      acknowledgeRows(pending);
    }
    // A rejected edit or ignored duplicate still needs the authoritative state.
    const idle = mounted && unchanged && !pending.length;
    if (!idle && lan) studentProfile.accept(snapshot.identity,snapshot.profilePresets);
    const changed = !idle && applyRows(snapshot.rows, snapshot.grade, snapshot.homework, snapshot.oralStars, snapshot.familyPoints,snapshot.englishStudy,snapshot.wallet,snapshot.chineseStudy,removed);
    if (lan) remoteProgress = snapshot;
    if (changed && lan) AtlasCenter.clearCache();
    if (mounted && lan && grade !== snapshot.grade) { await window.magicFlush?.(); location.reload(); return; }
    if (!mounted) {
      grade = Number(state.grade) || 3;
      $("grade").disabled = lan;
      if (lan) $("grade").title = "所在年级由管理员修改";
      startApp();
      mounted = true;
      if(lan && document.documentElement.dataset.magic) window.startMagicNotices?.();
    } else if (!idle) {
      const editing = reportBusy || $("dialog").open || document.querySelector(
        "#answerform :focus, #answerform input:checked, #ink-pad[data-started], .voice-dialog[open], " +
        "main .sky-game, main .flight-stage, main .magic-studio, main .guess-game, main .sc-game, main .mc-game, main form :focus, main select:focus, main textarea:focus");
      if (refreshMathSession() || (changed && !editing)) {
        if (page === "daily" && session?.key === "daily-"+grade+"-"+dayKey()) session = mathDailySession(daily(),true);
        render();
      }
    }
    dailyCelebration();
    // startApp/render can queue a plan and arm another timer during this sync.
    clearTimeout(syncTimer);
    if (pendingRows().length) syncTimer = setTimeout(synchronize, 200);
    else {
      const count = syncIssues().length;
      statusText(count ? count+" 组待处理 · 查看" : skippedExchanges?"已同步 · 离线换星超过主机可用积分，未兑换":"已同步");
    }
  } catch (err) {
    console.error("学习进度或首页加载失败", err);
    if (err.message === "account" && (mounted || lan)) { location.reload(); return; }
    statusText(blockedBackup ? "空间不足 · 导出备份" : owner && mounted ? "待同步 · 点击重试" : "连接账号失败 · 点击重试");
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
  $("sync-status").onclick = showSyncIssues;
  $("grade").disabled = true;
  statusText("正在读取进度…");
  synchronize();
  addEventListener("online",synchronize);
  document.addEventListener("visibilitychange",() => { if (!document.hidden) synchronize(); });
  setInterval(() => { if (!document.hidden) synchronize(); },30000);
}
