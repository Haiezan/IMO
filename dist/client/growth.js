const growthLabels = {originals:"累计答对原题",basic:"累计答对基础题",practiceStars:"答题获得星数",points:"累计获得积分",days:"练习打卡天数"};
function questionById(id) {
  const known = byId.get(id);
  if (known) return known;
  const generated = basicQuestion(id) || subjectQuestion(id);
  if (generated) byId.set(id,generated);
  return generated;
}
function scoreAttempts(records) {
  for (const a of records) {
    a.gain = 0;
    a.stars = 0;
  }
  replayPractice(records, a => {
    const q = questionById(a.id);
    if (q) {
      a.gain = q.basic ? 1 : 10;
      a.stars = q.difficulty;
    }
  });
}
function walletFor(records, exchanged, homeworkStars = 0, oralStars = 0, familyPoints = {}) {
  const facts = {points:0,originals:0,basic:0,practiceStars:0,days:0};
  replayPractice(records, (entry, first) => {
    const q = questionById(entry.id);
    if (!q) return;
    if (first) facts[q.basic ? "basic" : "originals"]++;
    facts.practiceStars += q.difficulty;
    facts.points += q.basic ? 1 : 10;
  });
  facts.days = new Set(records.map(a => a.day)).size;
  const pointBalance = facts.points + (familyPoints.net || 0);
  facts.points += familyPoints.earned || 0;
  const bonus = Object.values(growthRules).flat().filter(([,metric,n]) => facts[metric] >= n).length * 5;
  const redeemed = Math.min(exchanged || 0,Math.floor(pointBalance / 5));
  return {...facts, bonus, redeemed, homeworkStars, oralStars, available:pointBalance - redeemed*5, stars:facts.practiceStars + bonus + redeemed + homeworkStars + oralStars};
}
function activeTitle(s) {
  return growthRules["称号"].filter(([,metric,n])=>s[metric]>=n).pop()?.[0] || "见习探索者";
}
function growthPanel(s) {
  return '<section class="card sectiongap"><div class="cardtop"><h2>积分换星</h2><span class="chip">'+activeTitle(s)+'</span></div>'+
    '<p>可用 '+s.available+' 积分 · 已兑换 '+s.redeemed+' 星 · 成就奖励 '+s.bonus+' 星'+(s.oralStars?' · 英语口语 '+s.oralStars+' 星':'')+(s.homeworkStars?' · 作业打卡 '+s.homeworkStars+' 星':'')+'</p>'+
    '<button class="primary sectiongap" id="exchange-one" '+(s.available<5?'disabled':'')+'>5 积分兑换 1 星</button></section>';
}
async function exchangeOne() {
  const level = grade, expected = stats().redeemed;
  if (lan) {
    try {
      const res = await fetch("/api/exchange",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({owner,grade:level,slot:expected+1})});
      if (!res.ok) statusText((await res.json()).error || "兑换失败");
      await synchronize();
    } catch {statusText("连接失败，请重试");}
    return;
  }
  const commit = () => {
    state = read();
    if (grade !== level) return;
    const wallet = stats();
    if (wallet.available >= 5 && wallet.redeemed === expected) {
      const slot = expected + 1;
      (state.exchanges ||= {})[level] = slot;
      queueRow("exchange:"+level+":"+slot,slot);
      save();
    }
    if (page === "rewards") rewardPage();
  };
  if(navigator.locks) await navigator.locks.request("atlas-answer",commit);
  else commit();
}

const BASIC_LIMIT = 20;
function basicSlots(subject, today = dayKey()) {
  return new Map(state.logs.filter(a=>a.day===today && a.basicSlot && subjectOf(questionById(a.id))===subject).map(a=>[a.basicSlot,a.id]));
}
let basicSubject="math", basicTopic="";
function subjectOf(q){return q?.subject || "math";}
function basicPool() {
  if(basicSubject!=="math")return subjectBank(grade,basicSubject);
  return Array.from({length:BASIC_LIMIT},(_,i)=>questionById("basic-"+dayKey()+"-"+grade+"-"+(i+1)));
}
function basicPlan() {
  const today=dayKey(), slots=basicSlots(basicSubject,today), used=new Set(slots.values());
  const key="basic-"+today+"-"+grade+(basicSubject==="math"?"":"-"+basicSubject);
  const pool=basicPool().filter(q=>!basicTopic || q.topic===basicTopic);
  const open=pool.filter(q=>used.has(q.id) && !answered({key},q.id));
  const fresh=pool.filter(q=>!used.has(q.id));
  const candidates=basicSubject==="math"?fresh:ordered(fresh,today+grade+basicSubject);
  if(basicSubject==="en" && !basicTopic){
    const mastered=new Set(logs().filter(a=>a.ok).map(a=>a.id));
    const ready=q=>q.kind==="spell" && !mastered.has(q.id) && mastered.has(q.id.replace("-spell","-gap"));
    candidates.sort((a,b)=>Number(ready(b))-Number(ready(a)));
  }
  const ids=open.concat(candidates.slice(0,BASIC_LIMIT-slots.size)).slice(0,5).map(q=>q.id);
  return {key,ids,title:subjectNames[basicSubject]+"基础练习"};
}
function basicSlotFor(q) {
  const slots=basicSlots(subjectOf(q));
  for(const [slot,id] of slots)if(id===q.id)return slot;
  if(q.num<=BASIC_LIMIT && !slots.has(q.num))return q.num;
  for(let slot=1;slot<=BASIC_LIMIT;slot++)if(!slots.has(slot))return slot;
  return 0;
}
const subjectIcons={math:"🧮",en:"🔤",zh:"🖌️",life:"🌍"};
function subjectTile(subject){
  const count=basicSlots(subject).size;
  return `<button type="button" data-subject="${subject}" aria-pressed="${subject===basicSubject}">
    <span class="subject-icon" aria-hidden="true">${subjectIcons[subject]}</span>
    <strong>${subjectNames[subject]}</strong><small>今日 ${count} / ${BASIC_LIMIT} 题</small>
  </button>`;
}
function foundationPage() {
  const available=Object.keys(subjectNames).filter(s=>s==="math" || subjectBank(grade,s).length);
  if(!available.includes(basicSubject))basicSubject="math";
  const topics=[...new Set(basicPool().map(q=>q.topic))];
  if(!topics.includes(basicTopic))basicTopic="";
  const plan=basicPlan();
  main.innerHTML=head("基础练习",cn[grade]+"年级")+
    '<section class="card"><div class="cardtop"><h2>选择科目</h2></div>'+
    '<div class="subject-tabs">'+available.map(subjectTile).join("")+'</div>'+
    '<label>练习内容 <select id="basic-topic"><option value="">综合练习</option>'+topics.map(t=>'<option>'+t+'</option>').join("")+'</select></label>'+
    '<p class="meta sectiongap">每科每天可练 20 道，同一科目跨年级共用额度。每题首次答对得 1 积分，错题复习不占新题额度。</p>'+
    '<button id="start-basic" class="primary" '+(!plan.ids.length?'disabled':'')+'>'+(plan.ids.length?'开始 '+plan.ids.length+' 题':'今日此项已练完')+'</button></section>';
  main.querySelectorAll("[data-subject]").forEach(b=>b.onclick=()=>{basicSubject=b.dataset.subject;basicTopic="";foundationPage();});
  $("basic-topic").value=basicTopic;
  $("basic-topic").onchange=e=>{basicTopic=e.target.value;foundationPage();};
  $("start-basic").onclick=()=>{session=basicPlan();render();};
  if(lan && state.homework) mountHomework();
}
