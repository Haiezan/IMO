import "../client/practice-rewards.js";
import {questionBank, subject, validDay} from "./progress-validation.js";

const openingKey="account-rewards:opening-v1";
const ruleCache=new WeakMap();

async function loadRules(assets,url) {
  if (!ruleCache.has(assets)) {
    const response=await assets.fetch(new Request(new URL("/growth-data.js",url)));
    if (!response.ok) throw Error("奖励规则读取失败");
    const script=await response.text();
    ruleCache.set(assets,JSON.parse(script.slice(script.indexOf("=")+1).trim().replace(/;$/,"")));
  }
  return ruleCache.get(assets);
}

export async function hostedWallet(env,owner,url,snapshotRows) {
  const [bank,rules,source]=await Promise.all([questionBank(env.ASSETS,url),loadRules(env.ASSETS,url),
    snapshotRows ? {results:snapshotRows} : env.DB.prepare(`SELECT name,value FROM progress WHERE owner=? AND (name LIKE 'attempt:%'
      OR name LIKE 'exchange:%' OR name LIKE 'draw:%' OR name LIKE 'drawbatch:%' OR name=?) ORDER BY stamp,name`).bind(owner,openingKey).all()]);
  const lookup=(id,grade)=>bank.get(id) || (subject(id,grade,bank)?{basic:true,difficulty:0}:null);
  const records=[],exchangeSlots={};
  let opening,stickerCost=0;
  for (const row of source.results) {
    if (row.name===openingKey) {opening=JSON.parse(row.value);continue;}
    if (row.name.startsWith("attempt:")) {
      const a=JSON.parse(row.value);
      if (a && typeof a.ok==="boolean" && typeof a.key==="string" && validDay(a.day) && subject(a.id,a.grade,bank)) {
        // The hosted worker has grade A contracts; prior uploads may contain extra client fields.
        records.push({id:a.id,grade:a.grade,key:a.key,day:a.day,ok:a.ok,tryNo:a.tryNo,inkPending:a.inkPending});
      }
    } else if (row.name.startsWith("exchange:")) {
      const [,grade,slot]=row.name.split(":");
      exchangeSlots[grade]=Math.max(exchangeSlots[grade] || 0,Number(slot));
    } else if (row.name.startsWith("draw:")) stickerCost+=10;
    else if (row.name.startsWith("drawbatch:")) stickerCost+=JSON.parse(row.value)?.extra || 0;
  }
  if (!opening) {
    const value=rewardOpening(records,lookup,rules,exchangeSlots);
    const batch=await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO progress VALUES(?,?,'',?)").bind(owner,openingKey,JSON.stringify(value)),
      env.DB.prepare("SELECT value FROM progress WHERE owner=? AND name=?").bind(owner,openingKey)
    ]);
    opening=JSON.parse(batch[1].results[0].value);
  }
  const facts=accountPracticeFacts(records,lookup);
  const totals=accountRewardTotals(facts,rules,opening,exchangeSlots);
  return {accountScope:true,scope:"account",facts,points:totals.available,earnedPoints:facts.points,
    earnedStars:totals.stars,stars:totals.stars-stickerCost,stickerCost,redeemed:totals.redeemed,
    exchangeSlots,bonus:totals.bonus,bonusOffsets:opening.bonusOffsets,homeworkStars:0,oralStars:0};
}

export async function exchange(env,owner,url,grade,slot,legacyImport=false) {
  const name="exchange:"+grade+":"+slot;
  const lookup=env.DB.prepare("SELECT value FROM progress WHERE owner=? AND name=?").bind(owner,name);
  if (await lookup.first()) return true;
  const w=await hostedWallet(env,owner,url);
  const previous=w.exchangeSlots[grade] || 0, delta=slot-previous;
  if (delta<1 || (!legacyImport && delta!==1) || w.points<delta*5) return false;
  const allSlots=Object.values(w.exchangeSlots).reduce((sum,n)=>sum+n,0);
  // Recheck both the source sequence and concurrent cross-grade spending in the write transaction.
  const test=env.DB.prepare(`INSERT OR IGNORE INTO progress(owner,name,stamp,value)
    SELECT ?,?,?,? WHERE (SELECT coalesce(max(CAST(substr(name,12) AS INTEGER)),0) FROM progress
    WHERE owner=? AND name LIKE ?)=? AND 5*(?+(SELECT coalesce(sum(last),0) FROM (
    SELECT max(CAST(substr(name,12) AS INTEGER)) last FROM progress WHERE owner=? AND name LIKE 'exchange:%'
    GROUP BY substr(name,10,1)))-?)<=?`).bind(owner,name,new Date().toISOString(),String(slot),
      owner,"exchange:"+grade+":%",previous,delta,owner,allSlots,w.points);
  const result=await env.DB.batch([test,lookup]);
  return result[1].results.length>0;
}

export async function ensureOpening(env,owner,url) {
  if (!await env.DB.prepare("SELECT 1 FROM progress WHERE owner=? AND name=?").bind(owner,openingKey).first())
    await hostedWallet(env,owner,url);
}
