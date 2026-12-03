globalThis.TRY_LIMIT = 3;
globalThis.practiceFinished = function (a) {
  // Legacy questions and timed papers close on the first submission.
  return a.ok || a.inkPending || !a.tryNo || a.tryNo >= TRY_LIMIT || /^(paper|challenge)-/.test(a.key);
};

// Attempts arrive in submission order. A review keeps its eligibility through retries.
globalThis.replayPractice = function (records, onReward, onReview) {
  const intervals = [1, 3, 7];
  const reviews = new Map(), pending = new Set(), lastReward = new Map();
  function schedule(id, day, passed) {
    const date = new Date(day + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + intervals[passed]);
    if (Number.isFinite(date.getTime())) {
      reviews.set(id, {id, passed, due:date.toISOString().slice(0,10)});
    }
  }
  for (const a of records) {
    if (a.inkPending) continue;
    const {id, day, key, tryNo} = a;
    const review = reviews.get(id);
    const due = review && day >= review.due;
    const attempt = key + "/" + id;
    if (due && (tryNo === 1 || !tryNo) && /^(daily|review)-/.test(key)) pending.add(attempt);
    if (!a.ok) {
      schedule(id, day, 0);
      onReview?.(a, review, reviews.get(id));
      continue;
    }
    const first = !lastReward.has(id);
    const scheduled = pending.delete(attempt);
    if (first || (scheduled && lastReward.get(id) !== day)) {
      onReward?.(a, first);
      lastReward.set(id, day);
    }
    if (due && tryNo === 1) {
      const passed = review.passed + 1;
      if (passed === intervals.length) reviews.delete(id);
      else schedule(id, day, passed);
      onReview?.(a, review, reviews.get(id));
    }
  }
  return reviews;
};

// Custom rates and trial rewards are fixed by the family host at settlement.
globalThis.eachPracticeReward = function(records, lookup, accept) {
  replayPractice(records.filter(a=>!a.growthManaged && (!a.growthPolicy || a.growthPolicy==="A")),(a,first)=>{
    const q=lookup(a.id,a.grade);
    if (q) accept(a,q,first,q.basic?1:10,q.difficulty || 0);
  });
  for (const a of records) {
    if (!(a.growthManaged && a.growthAwarded) && !(a.growthPolicy==="B" && a.growthFirst)) continue;
    const q=lookup(a.id,a.grade);
    if (q) accept(a,q,a.growthFirst,a.growthPoints || 0,a.growthStars);
  }
};

// Shared by the browser and hosted D1 worker. A grade remains provenance for study and receipts.
globalThis.accountPracticeFacts = function(records, lookup, family={}) {
  const facts={originals:0,basic:0,practiceStars:0,points:0,days:0};
  const days=new Set();
  eachPracticeReward(records,lookup,(a,q,first,points,stars)=>{
    if (first) facts[q.basic?"basic":"originals"]++;
    facts.points+=points; facts.practiceStars+=stars;
  });
  for (const a of records)
    if (!a.growthPolicy || a.growthPolicy==="A" || a.growthVerified) days.add(a.growthDay || a.day);
  facts.days=days.size;
  const net=facts.points+(family.net || 0);
  facts.points+=family.earned || 0;
  return {...facts,net};
};

globalThis.rewardOpening = function(records,lookup,rules,exchanges={},family={}) {
  const facts=accountPracticeFacts(records,lookup,{earned:Object.values(family).reduce((n,f)=>n+(f.earned||0),0)});
  const perGrade=Array.from({length:8},(_,i)=>accountPracticeFacts(records.filter(a=>a.grade===i+1),lookup,family[i+1]));
  const bonusOffsets={};
  for (const [name,metric,threshold] of Object.values(rules).flat()) {
    const old=perGrade.filter(f=>f[metric]>=threshold).length;
    const offset=old-Number(facts[metric]>=threshold);
    if (offset) bonusOffsets[name]=offset;
  }
  const paidByGrade={};
  for(const [i,f] of perGrade.entries()) {
    const paid=Math.min(exchanges[i+1]||0,Math.max(0,Math.floor(f.net/5)));
    if(paid) paidByGrade[i+1]=paid;
  }
  const redeemed=Object.values(paidByGrade).reduce((n,paid)=>n+paid,0);
  return {bonusOffsets,exchangeSlots:{...exchanges},paidByGrade,redeemed};
};

globalThis.accountRewardTotals = function(facts,rules,opening,exchanges={}) {
  const offsets=opening.bonusOffsets;
  const bonus=Object.values(rules).flat().reduce((n,[name,metric,threshold])=>
    n+5*Math.max(0,Number(facts[metric]>=threshold)+(offsets[name]||0)),0);
  const redeemed=Object.entries(exchanges).reduce((n,[g,slot])=>
    n+Math.max(0,slot-(opening.exchangeSlots[g]||0)),opening.redeemed);
  return {bonus,redeemed,stars:facts.practiceStars+bonus+redeemed,available:facts.net-redeemed*5};
};
