const growthLabels = {originals:"累计答对原题",basic:"累计答对基础题",practiceStars:"答题获得星数",points:"累计获得积分",days:"练习打卡天数"};
function questionById(id) {
  const known = byId.get(id);
  if (known) return known;
  const generated = basicQuestion(id);
  if (generated) byId.set(id,generated);
  return generated;
}
function walletFor(records, exchanged) {
  const ids = new Set(), days = new Set();
  const facts = {points:0,originals:0,basic:0,practiceStars:0,days:0};
  for (const entry of records) {
    days.add(entry.day);
    if (!entry.ok || ids.has(entry.id)) continue;
    const q = questionById(entry.id);
    if (!q) continue;
    ids.add(q.id);
    facts[q.basic ? "basic" : "originals"]++;
    facts.practiceStars += q.difficulty;
    facts.points += q.basic ? 1 : 10;
  }
  facts.days = days.size;
  const bonus = Object.values(growthRules).flat().filter(([,metric,n]) => facts[metric] >= n).length * 5;
  const redeemed = Math.min(exchanged || 0,Math.floor(facts.points / 5));
  return {...facts, bonus, redeemed, available:facts.points - redeemed*5, stars:facts.practiceStars + bonus + redeemed};
}
function activeTitle(s) {
  return growthRules["称号"].filter(([,metric,n])=>s[metric]>=n).at(-1)?.[0] || "见习探索者";
}
function growthPanel(s) {
  const sections = Object.entries(growthRules).map(([group,rules]) =>
    '<div class="sectionhead"><h2>'+group+'</h2><span class="chip">'+
    rules.filter(([,m,n])=>s[m]>=n).length+' / '+rules.length+'</span></div><div class="topicgrid">'+
    rules.map(([name,m,n])=>'<section class="topic"><h3>'+name+'</h3><p class="meta">'+growthLabels[m]+' '+n+
    '</p><span class="chip">'+(s[m]>=n?'已解锁 · 已获 5 星':Math.min(n,s[m])+' / '+n+' · 奖励 5 星')+'</span></section>').join("")+'</div>');
  return '<section class="card sectiongap"><div class="cardtop"><h2>积分换星</h2><span class="chip">'+activeTitle(s)+'</span></div>'+
    '<p>可用 '+s.available+' 积分 · 已兑换 '+s.redeemed+' 星 · 成就奖励 '+s.bonus+' 星</p>'+
    '<button class="primary sectiongap" id="exchange-one" '+(s.available<5?'disabled':'')+'>5 积分兑换 1 星</button></section>'+sections.join("");
}
async function exchangeOne() {
  const level = grade, expected = stats().redeemed;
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
function basicSlots(today = dayKey()) {
  return new Map(state.logs.filter(a=>a.day===today && a.basicSlot).map(a=>[a.basicSlot,a.id]));
}
function basicPlan() {
  const today=dayKey(), slots=basicSlots(today), ids=[];
  for (let slot=1;slot<=BASIC_LIMIT;slot++) {
    const id="basic-"+today+"-"+grade+"-"+slot;
    if (!slots.has(slot) || slots.get(slot)===id) ids.push(id);
  }
  return {key:"basic-"+today+"-"+grade,ids,title:"基础练习"};
}
function basicSlotFor(q) {
  const slots=basicSlots();
  for (const [slot,id] of slots) if(id===q.id) return slot;
  if (q.day===dayKey()) return slots.has(q.num) ? 0 : q.num;
  for(let slot=1;slot<=BASIC_LIMIT;slot++) if(!slots.has(slot)) return slot;
  return 0;
}
function foundationPage() {
  const plan=basicPlan(), count=basicSlots().size, done=plan.ids.filter(id=>answered(plan,id)).length;
  main.innerHTML=head("基础练习",cn[grade]+"年级 · 运算、应用题和比较大小")+
    '<section class="card"><div class="cardtop"><h2>今日基础题</h2><span class="chip">难度 0 星</span></div>'+
    '<p>每题首次答对得 1 积分。每天最多练习 20 道不同基础题，各年级共用额度。</p>'+
    '<p class="meta sectiongap">今日已练 '+count+' / 20 道 · 当前年级已完成 '+done+' 道</p>'+
    '<button class="primary sectiongap" id="start-basic" '+(!plan.ids.length?'disabled':'')+'>'+
    (plan.ids.length && done===plan.ids.length?'查看本组成果':done?'继续基础练习':'开始基础练习')+'</button></section>';
  $("start-basic").onclick=()=>{session=basicPlan();render();};
}
