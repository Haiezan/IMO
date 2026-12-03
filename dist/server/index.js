import "../client/practice-rewards.js";
import {examAttempts, questionBank, subject, validDay, validateRow} from "./progress-validation.js";

const json = (value, status = 200) => Response.json(value, {
  status, headers: { "Cache-Control": "private, no-store" }
});

async function draw(request, env, owner) {
  const url = new URL(request.url);
  if (request.method !== "POST") return json({}, 405);
  if (request.headers.get("Origin") !== url.origin) return json({}, 403);
  const data = await request.json().catch(() => null);
  if (data?.owner !== owner) return json({}, 409);
  const {grade, slot, box="basic", count=1, choice=null} = data;
  if (!["basic","middle","advanced"].includes(box) || ![1,10].includes(count)) return json({},400);
  if (!Number.isInteger(grade) || grade < 1 || grade > 8 || !Number.isSafeInteger(slot) || slot < 1) return json({}, 400);
  const prefix = `draw:${grade}:`;
  const receipt = 'drawbatch:'+grade+':'+slot;
  const lookup = env.DB.prepare("SELECT value FROM progress WHERE owner=? AND name=?").bind(owner,receipt);
  function replay(row) {
    const result=JSON.parse(row.value);
    return result.box===box && result.cards.length===count && (result.choice??null)===choice ? json(result) : json({},409);
  }
  const previous=await lookup.first();
  if(previous) return replay(previous);
  if (box!=="basic" || count!==1 || typeof choice!=="string") return json({error:"请选择要兑换的角色。"},422);
  const asset = path => env.ASSETS.fetch(new Request(new URL(path, url)));
  let bank, catalog, rules;
  try {
    const assets=await Promise.all([questionBank(env.ASSETS,url),asset("/stickers/catalog.json").then(r=>r.json()),
      asset("/growth-data.js").then(r=>r.text())]);
    [bank,catalog]=assets;
    rules=JSON.parse(assets[2].slice(assets[2].indexOf("=")+1).trim().replace(/;$/,""));
  } catch { return json({error:"暂时无法读取题库或兑换目录，请稍后重试。"},503); }
  if (!catalog.some(c=>c.id===choice)) return json({error:"请选择要兑换的角色。"},422);
  const {results}=await env.DB.prepare("SELECT name,value FROM progress WHERE owner=? AND (name LIKE 'attempt:%' OR name LIKE 'exchange:%') ORDER BY stamp,name").bind(owner).all();
  const logs=results.filter(r=>r.name.startsWith("attempt:")).map(r=>JSON.parse(r.value))
    .filter(a=>a?.grade===grade && typeof a.ok==="boolean" && typeof a.key==="string" && validDay(a.day) && subject(a.id,grade,bank));
  const facts={basic:0,originals:0,points:0,days:new Set(logs.map(a=>a.day)).size,practiceStars:0};
  globalThis.replayPractice(logs, (entry, first) => {
    const q=bank.get(entry.id);
    if (first) facts[q ? "originals" : "basic"]++;
    facts.points += q ? 10 : 1;
    facts.practiceStars += q?.difficulty || 0;
  });
  const exchanged=results.filter(r=>r.name.startsWith(`exchange:${grade}:`)).reduce((n,r)=>Math.max(n,Number(r.name.split(":")[2])),0);
  const earned=facts.practiceStars+Math.min(exchanged,Math.floor(facts.points/5))+Object.values(rules).flat().filter(([,m,n])=>facts[m]>=n).length*5;
  const cards=[choice], price=10;
  const result={box,cards,card:choice,extra:0,choice};
  const token=crypto.randomUUID(), time=new Date().toISOString();
  const statements=[env.DB.prepare(`INSERT OR IGNORE INTO progress(owner,name,stamp,value)
    SELECT ?,?,?,? WHERE (SELECT count(*) FROM progress WHERE owner=? AND name LIKE ?)=?
    AND ? >= (SELECT coalesce(sum(json_extract(value,'$.extra')),0) FROM progress WHERE owner=? AND name LIKE ?)`)
    .bind(owner,receipt,token,JSON.stringify(result),owner,prefix+"%",slot-1,
          earned-(slot-1)*10-price*count,owner,'drawbatch:'+grade+':%')];
  for(const [i,card] of cards.entries()) {
    statements.push(env.DB.prepare(`INSERT INTO progress(owner,name,stamp,value)
      SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM progress WHERE owner=? AND name=? AND stamp=?)`)
      .bind(owner,prefix+(slot+i),time,JSON.stringify(card),owner,receipt,token));
  }
  const batch=await env.DB.batch([...statements,lookup]);
  const row=batch.at(-1).results[0];
  return row ? replay(row) : json({},422);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!["/api/progress", "/api/draw", "/api/draft"].includes(url.pathname)) return env.ASSETS.fetch(request);
    const owner = request.headers.get("oai-authenticated-user-id");
    if (!owner) return json({}, 401);
    if (url.pathname === "/api/draw") return draw(request, env, owner);
    if (request.method === "POST") {
      if (request.headers.get("Origin") !== url.origin) return json({}, 403);
      const body = await request.json().catch(() => null);
      if (body?.owner !== owner) return json({}, 409);
      if (url.pathname === "/api/draft") {
        if (typeof body.question !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(body.question)) return json({},400);
        const key = "draft:" + body.question;
        if (!("photo" in body)) {
          const row = await env.DB.prepare("SELECT value FROM progress WHERE owner=? AND name=?").bind(owner,key).first();
          return json({photo:row?.value ?? null});
        }
        if (typeof body.photo !== "string" || body.photo.length > 1600000 ||
            !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(body.photo)) return json({},400);
        await env.DB.prepare("INSERT INTO progress(owner,name,stamp,value) VALUES(?,?,'',?) ON CONFLICT(owner,name) DO UPDATE SET value=excluded.value")
          .bind(owner,key,body.photo).run();
        return json({});
      }
      if (!Array.isArray(body.rows) || body.rows.length > 50) return json({}, 400);
      let bank;
      if (body.rows.length) {
        try { bank=await questionBank(env.ASSETS,url); }
        catch { return json({error:"暂时无法读取题库，请稍后重试。"},503); }
      }
      const statements = [], retries = [];
      for (const row of body.rows) {
        let value;
        try { value=validateRow(row,bank); }
        catch { return json({error:"练习记录格式有误，请核对日期、题目和作答。"},400); }
        const encoded = JSON.stringify(value);
        if (row.name.startsWith("attempt:") && value.tryNo > 1 && bank.has(value.id)) {
          const first = row.name.slice(0,row.name.lastIndexOf(":"));
          const statement = env.DB.prepare(`INSERT OR IGNORE INTO progress SELECT ?,?,?,? WHERE NOT EXISTS (
            SELECT 1 FROM progress WHERE owner=? AND name IN (?,?)
            AND (json_extract(value,'$.ok')=1 OR json_extract(value,'$.tryNo') IS NULL))`)
            .bind(owner,row.name,row.stamp,encoded,owner,first,first+":try2");
          retries.push({number:value.tryNo, statement});
          continue;
        }
        const exam = row.name.startsWith("math-session:") && value.session.mode;
        const conflict = exam ? `DO UPDATE SET stamp=excluded.stamp,value=excluded.value
          WHERE coalesce(json_extract(progress.value,'$.session.submitted'),0)=0
          AND json_extract(progress.value,'$.session.ids')=json_extract(excluded.value,'$.session.ids')
          AND json_extract(progress.value,'$.session.deadline') IS json_extract(excluded.value,'$.session.deadline')
          AND json_extract(progress.value,'$.session.limitMs') IS json_extract(excluded.value,'$.session.limitMs')
          AND (excluded.stamp>progress.stamp OR json_extract(excluded.value,'$.session.submitted')=1)` :
          row.name.startsWith("attempt:") ? "DO NOTHING" :
          "DO UPDATE SET stamp=excluded.stamp, value=excluded.value WHERE excluded.stamp > progress.stamp";
        statements.push(env.DB.prepare("INSERT INTO progress(owner,name,stamp,value) VALUES(?,?,?,?) ON CONFLICT(owner,name) " + conflict)
          .bind(owner,row.name,row.stamp,encoded));
        if (exam && value.session.submitted) {
          // Include all answers in this transaction, only for the winning submission.
          statements.push(env.DB.prepare(`INSERT OR IGNORE INTO progress(owner,name,stamp,value)
            SELECT ?,json_extract(value,'$.name'),json_extract(value,'$.stamp'),json_extract(value,'$.value')
            FROM json_each(?) WHERE EXISTS (SELECT 1 FROM progress WHERE owner=? AND name=? AND stamp=? AND value=?)`)
            .bind(owner,JSON.stringify(examAttempts(value,bank,row.stamp)),owner,row.name,row.stamp,encoded));
        }
      }
      for (const retry of retries.sort((a,b) => a.number-b.number)) statements.push(retry.statement);
      if (statements.length) await env.DB.batch(statements);
      return json({owner});
    }
    if (url.pathname !== "/api/progress" || request.method !== "GET") return json({},405);
    const {results} = await env.DB.prepare("SELECT name,stamp,value FROM progress WHERE owner=? AND name NOT LIKE 'draft:%' ORDER BY stamp,name").bind(owner).all();
    return json({owner, rows: results.map(row => ({...row,value:JSON.parse(row.value)}))});
  }
};
