const growthLabels = {originals:"累计答对原题",basic:"累计答对基础题",practiceStars:"答题获得星数",points:"累计获得积分",days:"练习打卡天数"};
function activityRewardText(value){
  return [["points","积分"],["xp","经验"],["stars","颗星"]].filter(([k])=>value?.[k])
    .map(([k,unit])=>value[k]+" "+unit).join(" · ")||"仅记录";
}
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
  eachPracticeReward(records, questionById, (a,q,first,points,stars) => {
    a.gain = points;
    a.stars = stars;
  });
}
function walletFor(records, exchanged, homeworkStars = 0, oralStars = 0, familyPoints = {}) {
  const facts=accountPracticeFacts(records,questionById,familyPoints);
  const opening={bonusOffsets:{},exchangeSlots:{},redeemed:0};
  const exchangeCount=Math.min(exchanged || 0,Math.max(0,Math.floor(facts.net/5)));
  const totals=accountRewardTotals(facts,growthRules,opening,{1:exchangeCount});
  return {...facts,...totals,homeworkStars,oralStars,stars:totals.stars+homeworkStars+oralStars};
}
function accountWalletFrom(saved) {
  const records=saved.logs || [];
  const sum=values=>Object.values(values || {}).reduce((n,v)=>n+v,0);
  const family=Object.values(saved.familyPoints || {}).reduce((f,x)=>
    ({net:f.net+(x.net||0),earned:f.earned+(x.earned||0)}),{net:0,earned:0});
  const confirmed=saved.confirmedWallet;
  const homeworkStars=sum(saved.homework?.totals), oralStars=sum(saved.oralStars);
  const flight=sum(saved.flightEarned);
  if (confirmed?.accountScope) {
    return {...confirmed.facts, ...Object.fromEntries(["originals","basic","practiceStars","days"].map(key=>
      [key,confirmed.facts?.[key] ?? confirmed[key] ?? 0])),points:confirmed.earnedPoints,
      available:confirmed.points,bonus:confirmed.bonus,redeemed:confirmed.redeemed,
      stars:confirmed.earnedStars-flight-(confirmed.shopStarSpent||0),bonusOffsets:confirmed.bonusOffsets,
      homeworkStars:confirmed.homeworkStars ?? homeworkStars,oralStars:confirmed.oralStars ?? oralStars};
  }
  const facts=accountPracticeFacts(records,questionById,family);
  const opening=saved.rewardOpening || {bonusOffsets:{},exchangeSlots:{},redeemed:0};
  const totals=accountRewardTotals(facts,growthRules,opening,saved.exchanges);
  return {...facts,...totals,homeworkStars,oralStars,bonusOffsets:opening.bonusOffsets,
    available:totals.available-sum(saved.gameSpent),stars:totals.stars+homeworkStars+oralStars};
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
  const level = grade, expected = state.confirmedWallet?.exchangeSlots?.[grade] ?? state.exchanges?.[grade] ?? 0;
  if (cloud) {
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
    if (wallet.available >= 5 && (state.exchanges?.[level] || 0) === expected) {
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
function basicPool(today=dayKey()) {
  // Keep every ID in subjectBank for restored sessions, the wallet and reviews.
  const all=subjectBank(grade,basicSubject);
  const bank=globalThis.document?.documentElement?.dataset?.basicCatalog==="core"
    ? all.filter(q=>!/-((more|skill)\d+|(gap|spell|listen)([2-9]\d|\d{3,}))$/.test(q.id)):all;
  if(basicSubject!=="math")return bank;
  const daily=Array.from({length:BASIC_LIMIT},(_,i)=>questionById("basic-"+today+"-"+grade+"-"+(i+1)));
  return daily.concat(bank);
}
// IDs differ across grades and, for legacy math, across dates. Listening
// prompts are identical on screen, but the recorded word is part of the task.
const basicIdentities=new WeakMap();
function basicIdentity(q) {
  if(!basicIdentities.has(q)){
    const prompt=q.text.normalize("NFC").trim().replace(/\s+/g," ");
    basicIdentities.set(q,prompt+(q.kind==="listen"?"\n"+q.word:""));
  }
  return basicIdentities.get(q);
}
// A second, softer preference spreads different questions about one word,
// passage or arithmetic template throughout the day.
function basicFocus(q){
  if(q.subject==="math")return "template"+Math.floor((q.num-1)/150);
  if(q.word)return q.word;
  if(q.kind==="ink")return q.answer;
  const end=q.text.indexOf("\n\n");
  return end>=0?q.text.slice(0,end):q.answer;
}
function basicPlan() {
  const today=dayKey(), slots=basicSlots(basicSubject,today);
  const key="basic-"+today+"-"+grade+(basicSubject==="math"?"":"-"+basicSubject);
  const last=new Map(), mastered=new Set(), topics=new Map(), focus=new Map(), ids=[];
  function topicFor(q){
    if(!topics.has(q.topic))topics.set(q.topic,{seen:0,total:0,today:0});
    return topics.get(q.topic);
  }
  function selected(q){
    topicFor(q).today++;
    const f=basicFocus(q);
    focus.set(f,(focus.get(f)||0)+1);
  }
  const inTopic=q=>!basicTopic || q.topic===basicTopic;
  for(const a of state.logs){
    if(!a.id.startsWith("basic-") || a.day>today)continue;
    const q=questionById(a.id);
    if(!q || subjectOf(q)!==basicSubject)continue;
    const identity=basicIdentity(q);
    if(!last.has(identity) || a.day>last.get(identity))last.set(identity,a.day);
    if(a.ok && q.grade===grade)mastered.add(q.id);
  }
  // Resume unfinished attempts, even if all 20 slots are occupied.
  for(const id of slots.values()){
    const q=questionById(id);
    if(!q || q.grade!==grade || !inTopic(q))continue;
    selected(q);
    if(ids.length<5 && !answered({key},id))ids.push(id);
  }
  const pool=new Map();
  for(const q of basicPool(today)){
    if(!inTopic(q))continue;
    const identity=basicIdentity(q);
    if(!pool.has(identity))pool.set(identity,q);
  }
  let unseen=0;
  const candidates=ordered(Array.from(pool.values()),today+grade+basicSubject).map(q=>{
    const day=last.get(basicIdentity(q))||"", topic=topicFor(q);
    topic.total++;
    if(day)topic.seen++;
    else unseen++;
    return {q,day,topic,focus:basicFocus(q),
      ready:!basicTopic && q.kind==="spell" && !mastered.has(q.id) && mastered.has(q.id.replace("-spell","-gap"))};
  });
  // Unseen first, then least recently attempted. Break ties by spelling
  // progression, topic coverage and a daily seeded shuffle.
  function prefer(a,b){
    if(a.day!==b.day)return a.day<b.day;
    if(a.ready!==b.ready)return a.ready;
    // Balance progress through differently sized topics so small ones like
    // handwriting do not run out in the first few days.
    if(!a.day && a.topic!==b.topic && basicSubject!=="math"){
      const diff=(a.topic.seen+0.5)*b.topic.total-(b.topic.seen+0.5)*a.topic.total;
      if(diff)return diff<0;
    }
    const n=a.topic.today, m=b.topic.today;
    if(n!==m)return n<m;
    // Keep the original daily math types in rotation alongside new templates.
    if(basicSubject==="math" && !!a.q.day!==!!b.q.day)return !!a.q.day===(n%3===0);
    return (focus.get(a.focus)||0)<(focus.get(b.focus)||0);
  }
  for(let left=BASIC_LIMIT-slots.size;left>0 && ids.length<5;left--){
    let best;
    for(const item of candidates){
      if(item.day===today)continue;
      if(!best || prefer(item,best))best=item;
    }
    if(!best)break;
    ids.push(best.q.id);
    if(!best.day)best.topic.seen++;
    best.day=today;
    selected(best.q);
  }
  return {key,ids,title:subjectNames[basicSubject]+"基础练习",total:pool.size,unseen};
}
function basicSlotFor(q) {
  const slots=basicSlots(subjectOf(q));
  for(const [slot,id] of slots)if(id===q.id)return slot;
  // A session may predate an attempt from another tab/grade or a review.
  const today=dayKey(), identity=basicIdentity(q);
  if(state.logs.some(a=>{
    if(a.day!==today || !a.id.startsWith("basic-"))return false;
    const prior=questionById(a.id);
    return prior && subjectOf(prior)===subjectOf(q) && basicIdentity(prior)===identity;
  }))return 0;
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
  const available=Object.keys(subjectNames);
  if(!available.includes(basicSubject))basicSubject="math";
  const topics=[...new Set(basicPool().map(q=>q.topic))];
  if(!topics.includes(basicTopic))basicTopic="";
  const plan=basicPlan();
  main.innerHTML=head("基础练习",cn[grade]+"年级")+
    '<section class="card"><div class="cardtop"><h2>选择科目</h2>'+navbutton("全科错题集","all-mistakes")+'</div>'+
    '<div class="subject-tabs">'+available.map(subjectTile).join("")+'</div>'+
    '<label>练习内容 <select id="basic-topic"><option value="">综合练习</option>'+topics.map(t=>'<option>'+t+'</option>').join("")+'</select></label>'+
    '<p class="meta sectiongap">当前范围共 '+plan.total+' 题，未练 '+plan.unseen+' 题。优先练新题，练完后从最久没练的题开始。'+(basicSubject==="math"?'数学题量含每日生成题。':'')+'</p>'+
    '<p class="meta sectiongap">每科每天可练 20 道，同一科目跨年级共用额度。'+(state.confirmedWallet?.policy==="B"?"预约学习小目标可获得积分。":"每题首次答对得 1 积分。")+'错题复习不占新题额度。</p>'+
    '<button id="start-basic" class="primary" '+(!plan.ids.length?'disabled':'')+'>'+(plan.ids.length?'开始 '+plan.ids.length+' 题':'今日此项已练完')+'</button></section>';
  main.querySelectorAll("[data-subject]").forEach(b=>b.onclick=()=>{basicSubject=b.dataset.subject;basicTopic="";foundationPage();});
  $("basic-topic").value=basicTopic;
  $("basic-topic").onchange=e=>{basicTopic=e.target.value;foundationPage();};
  $("start-basic").onclick=()=>{session=basicPlan();render();};
  if(lan && state.homework) mountHomework();
}
