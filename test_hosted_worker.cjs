"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const path=require("node:path");
const {DatabaseSync}=require("node:sqlite");
const origin="https://fixture.local";
const root=path.join(__dirname,"dist","client");
const asset=name=>readFileSync(path.join(root,name),"utf8");
const bank=JSON.parse(asset("bank.js").trim().replace(/^window\.BANK=/,"").replace(/;$/,""));
const questions=bank.filter(q=>q.grade===3 && q.difficulty===5 && q.answer!=null);
const cardIds=JSON.parse(asset("stickers/catalog.json")).slice(0,2).map(c=>c.id);
const day=new Date().toISOString().slice(0,10);

async function fixture(t){
  const worker=(await import("./dist/server/index.js")).default;
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(readFileSync(path.join(__dirname,"drizzle","0000_progress.sql"),"utf8"));
  // Exercise the Worker's D1 statement/batch contract using real SQLite SQL and transactions.
  const DB={
    prepare(sql){
      const statement=db.prepare(sql);
      return {bind(...args){
        return {all:()=>({results:statement.all(...args)}),first:()=>statement.get(...args),run:()=>statement.run(...args)};
      }};
    },
    batch(statements){
      db.exec("BEGIN IMMEDIATE");
      try{const result=statements.map(s=>s.all());db.exec("COMMIT");return result;}
      catch(error){db.exec("ROLLBACK");throw error;}
    }
  };
  const ASSETS={async fetch(request){
    const name=new URL(request.url).pathname;
    assert.ok(["/bank.js","/stickers/catalog.json","/growth-data.js"].includes(name));
    return new Response(asset(name.slice(1)));
  }};
  async function post(route,body,owner="student"){
    return worker.fetch(new Request(origin+route,{method:"POST",headers:{"Origin":origin,"Content-Type":"application/json",
      "oai-authenticated-user-id":owner},body:JSON.stringify({owner,...body})}),{ASSETS,DB});
  }
  const read=()=>db.prepare("SELECT name,value FROM progress WHERE name NOT LIKE 'account-rewards:%' ORDER BY name")
    .all().map(r=>({...r,value:JSON.parse(r.value)}));
  const snapshot=async (owner="student")=>(await worker.fetch(new Request(origin+"/api/progress",{
    headers:{"oai-authenticated-user-id":owner}}),{ASSETS,DB})).json();
  const send=rows=>post("/api/progress",{rows});
  const draw=(slot,choice=cardIds[0],extra={})=>post("/api/draw",{grade:3,slot,choice,...extra});
  return {send,draw,read,post,db,snapshot,handle:request=>worker.fetch(request,{ASSETS,DB})};
}
function record(q,overrides={}){
  const key="daily-3-"+day;
  const value={grade:3,id:q.id,day,key,tryNo:1,input:q.answer,ok:true,...overrides};
  return {name:"attempt:"+key+":"+q.id,stamp:"2025-01-01T00:00:00Z",value};
}

test("老账号合并保留赠星与真实换星，换年级共享余额与消费上限",async t=>{
  const {db,post,draw,snapshot}=await fixture(t);
  const insert=db.prepare("INSERT INTO progress VALUES(?,?,?,?)");
  const q4=bank.find(q=>q.grade===4 && q.answer!=null && q.difficulty===5);
  for (const q of [questions[0],q4]) {
    const r=record(q,{grade:q.grade});
    insert.run("student",r.name,r.stamp,JSON.stringify(r.value));
  }
  insert.run("student","exchange:3:9","0","9"); // Legacy highest sequence, only two affordable.
  const first=(await snapshot()).wallet;
  assert.deepEqual([first.earnedPoints,first.points,first.redeemed,first.earnedStars],[20,10,2,32]);
  assert.equal(first.facts.days,1);
  assert.equal(first.bonusOffsets["第一束星光"],1);
  assert.equal(first.bonusOffsets["积分小袋"],-1);
  const exchange=(grade,slot)=>post("/api/exchange",{grade,slot});
  assert.equal((await exchange(7,1)).status,200);
  const competing=await Promise.all([exchange(4,1),exchange(8,1)]);
  assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);
  assert.equal((await exchange(7,1)).status,200);
  assert.equal((await exchange(3,11)).status,409);
  assert.equal((await snapshot()).wallet.points,0);
  assert.equal((await snapshot("sibling")).wallet.points,0);
  const shop=await Promise.all([draw(1,cardIds[0],{grade:1}),draw(1,cardIds[0],{grade:2}),
    draw(1,cardIds[0],{grade:4}),draw(1,cardIds[0],{grade:5})]);
  assert.deepEqual(shop.map(r=>r.status).sort(),[200,200,200,422]);
  const final=(await snapshot()).wallet;
  assert.equal(final.stars,4);assert.deepEqual(final.bonusOffsets,first.bonusOffsets);
});

test("旧离线累计换星与新年级兑换并发，积分只足够一方时保留一方",async t=>{
  const {send,post,snapshot}=await fixture(t);
  await send([record(questions[0])]);
  const legacy={name:"exchange:4:2",stamp:"0",value:2};
  const [old,fresh]=await Promise.all([send([legacy]),post("/api/exchange",{grade:7,slot:1})]);
  const skipped=(await old.json()).skippedExchanges, wallet=(await snapshot()).wallet;
  assert.ok((skipped===0 && fresh.status===409 && wallet.redeemed===2) ||
    (skipped===1 && fresh.status===200 && wallet.redeemed===1));
  assert.ok(wallet.points>=0);
  if (!skipped) {
    assert.equal((await (await send([legacy])).json()).skippedExchanges,0);
    assert.equal((await snapshot()).wallet.redeemed,2);
  }
});

test("从托管学生页切换年级、换星并重新加载", {skip:!process.env.IMO_WALLET_BROWSER},async t=>{
  const {chromium}=require("playwright");
  const {db,handle}=await fixture(t);
  const q=questions[0], attempt=record(q);
  db.prepare("INSERT INTO progress VALUES(?,?,?,?)").run("student",attempt.name,attempt.stamp,JSON.stringify(attempt.value));
  const browser=await chromium.launch({channel:process.env.IMO_WALLET_BROWSER});
  t.after(()=>browser.close());
  const page=await browser.newPage({serviceWorkers:"block"});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
    const r=route.request(),url=new URL(r.url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname.startsWith("/api/")) {
      const headers={...r.headers(),"oai-authenticated-user-id":"student"};
      const res=await handle(new Request(url,{method:r.method(),headers,body:r.postData()||undefined}));
      return route.fulfill({status:res.status,contentType:"application/json",body:await res.text()});
    }
    const filename=path.resolve(root,"."+(url.pathname==="/" ? "/index.html":url.pathname));
    if(!filename.startsWith(root+path.sep)) return route.abort();
    try {
      await route.fulfill({path:filename});
    } catch {
      await route.fulfill({status:404,body:""});
    }
  });
  await page.goto(origin+"/#rewards");
  await page.waitForFunction(()=>mounted && state.confirmedWallet?.accountScope);
  assert.equal(await page.locator("#header-points").textContent(),"10");
  await page.locator("#grade").selectOption("4");
  assert.deepEqual(await page.evaluate(()=>[stats().n,stats().originals,stats().available]),[0,1,10]);
  await page.waitForFunction(()=>!syncing && pendingRows().length===0);
  await page.locator("#exchange-one").click();
  await page.waitForFunction(()=>state.confirmedWallet?.redeemed===1);
  await page.reload();
  await page.waitForFunction(()=>mounted);
  assert.deepEqual(await page.evaluate(()=>[grade,stats().available,stats().redeemed]),[4,5,1]);
  assert.deepEqual(errors,[]);
});

test("托管原题按提交答案复核，保留首次提交和旧基础题槽位键",async t=>{
  const {send,read}=await fixture(t);
  const wrong=record(questions[0],{input:"错误答案",gain:10,stars:5});
  const right=record(questions[1],{ok:false});
  assert.equal((await send([wrong,right])).status,200);
  assert.equal((await send([record(questions[0])])).status,200);
  const records=new Map(read().map(r=>[r.name,r.value]));
  assert.deepEqual([records.get(wrong.name).ok,records.get(wrong.name).stars,records.get(wrong.name).gain],[false,0,0]);
  assert.equal(records.get(right.name).ok,true);
  const math={grade:3,id:"basic-"+day+"-3-1",key:"basic-"+day+"-3",day,input:"1",ok:true,basicSlot:1,tryNo:1};
  assert.equal((await send([{name:"attempt:basic-slot:"+day+":1:try1",stamp:"0",value:math},
    {name:"attempt:basic-slot:math:"+day+":2:try1",stamp:"0",value:{...math,basicSlot:2,basicSubject:"math"}}])).status,200);
  const expanded=id=>({name:"attempt:basic-slot:math:"+day+":3:try1",stamp:"0",
    value:{...math,basicSlot:3,basicSubject:"math",id}});
  assert.equal((await send([expanded("basic-math-3-more1801")])).status,400);
  assert.equal((await send([expanded("basic-math-3-more1800")])).status,200);
});

test("托管写入校验日期、题目、年级、键和归属，整批原子拒绝",async t=>{
  const {send,read,post}=await fixture(t);
  const q=questions[0],valid=record(q);
  for(const broken of [
    {...valid,name:"plan:garbage"},record(q,{day:"2025-02-30"}),record(q,{grade:1}),record(q,{id:"unknown"}),
    record(q,{input:[]}),record(q,{tryNo:2}),record(q,{ok:"true"}),{name:"exchange:3:2",stamp:"0",value:1},
    {name:"plan:3-"+day,stamp:"0",value:["missing"]},{name:"avatar",stamp:"0",value:[]},
    {name:"target:3",stamp:"0",value:0},{name:"resume",stamp:"0",value:{}}
  ]){
    assert.equal((await send([valid,broken])).status,400);
    assert.equal(read().length,0);
  }
  assert.equal((await post("/api/progress",{owner:"other",rows:[valid]})).status,409);
  assert.equal((await send([{name:"grade",value:3,stamp:"0"},{name:"target:3",value:1,stamp:"0"},
    {name:"plan:3-"+day,value:[q.id],stamp:"0"}])).status,200);
  assert.equal(read().length,3);
});

test("整卷与限时挑战按完整提交结算，空题和截止时间不可被另一设备改写",async t=>{
  const {send,read,post,db}=await fixture(t);
  const selected=bank.filter(q=>q.grade===3 && q.answer!=null).slice(0,60);
  const drafts=Object.fromEntries(selected.slice(0,-1).map(q=>[q.id,q.answer]));
  const session={key:"challenge-test",title:"挑战",mode:"challenge",limitMs:60000,deadline:Date.now()+60000,
    ids:selected.map(q=>q.id),drafts};
  const row={name:"math-session:3:challenge-test",stamp:"1",value:{session,grade:3,page:"library"}};
  const favorite={name:"math-favorite:"+bank.find(q=>q.answer==null).id,value:true,stamp:"1"};
  const reason={name:"math-reason:"+selected[0].id,value:"计算错误",stamp:"1"};
  assert.equal((await send([row,favorite,reason])).status,200);
  Object.assign(session,{submitted:true,day,at:new Date().toISOString()});
  session.deadline++;
  row.stamp="2";
  assert.equal((await send([row])).status,200);
  assert.equal(read().length,3);
  session.deadline--;
  assert.equal((await send([row,{...reason,value:42}])).status,400);
  assert.equal(read().length,3);
  assert.equal((await send([row])).status,200);
  assert.equal((await send([row])).status,200);
  drafts[selected.at(-1).id]="late";
  row.stamp="3";
  assert.equal((await send([row])).status,200);
  const attempts=read().filter(r=>r.name.startsWith("attempt:"));
  assert.equal(attempts.length,59);
  assert.ok(attempts.every(r=>r.value.ok && r.value.tryNo===1 && r.value.at===session.at));
  const injected={...record(selected.at(-1)),name:"attempt:"+session.key+":"+selected.at(-1).id};
  injected.value.key=session.key;
  assert.equal((await send([injected])).status,400);
  assert.equal((await post("/api/progress",{rows:[row]},"sibling")).status,200);
  const attemptsByOwner=owner=>db.prepare("SELECT count(*) AS n FROM progress WHERE name LIKE 'attempt:%' AND owner=?").get(owner).n;
  assert.equal(attemptsByOwner("student"),59);
  assert.equal(attemptsByOwner("sibling"),60);
});

test("并发交两份不同答案只接受整份，关闭的普通练习拒绝后续重试",async t=>{
  const {send,read}=await fixture(t);
  const pair=questions.slice(0,2);
  function submission(q) {
    const session={key:"paper-race",mode:"paper",title:"整卷",ids:pair.map(x=>x.id),drafts:{[q.id]:q.answer},
      submitted:true,day,at:new Date().toISOString()};
    return send([{name:"math-session:3:paper-race",stamp:"1",value:{grade:3,page:"library",session}}]);
  }
  const responses=await Promise.all(pair.map(submission));
  assert.ok(responses.every(r=>r.ok));
  assert.equal(read().length,2);
  const winner=Object.keys(read()[1].value.session.drafts)[0];
  assert.equal(read()[0].name,"attempt:paper-race:"+winner);
  function retry(q,n,input){
    const r=record(q,{input,tryNo:n,gain:10,stars:5});
    return {...r,name:r.name+":try"+n};
  }
  const q=pair[0];
  assert.ok((await send([retry(q,3,"wrong"),retry(q,2,q.answer),record(q,{input:"wrong"})])).ok);
  assert.ok((await send([retry(q,3,q.answer),retry(q,2,"wrong")])).ok);
  const daily=read().filter(r=>r.name.startsWith("attempt:daily"));
  assert.deepEqual(daily.map(r=>r.value.ok),[false,true]);
  const old=record(pair[1],{input:"wrong"});
  delete old.value.tryNo;
  assert.ok((await send([old,retry(pair[1],2,pair[1].answer)])).ok);
  assert.equal(read().filter(r=>r.name.startsWith(old.name)).length,1);
});

test("兑换已知贴图每张 10 星；并发、重试、余额不足及旧回执",async t=>{
  const {send,draw,read,db}=await fixture(t);
  assert.equal((await draw(1)).status,422);
  assert.equal((await send([record(questions[0])])).status,200);
  assert.equal((await draw(1,"missing-card")).status,422);
  assert.equal((await draw(1,null,{box:"advanced",count:10})).status,422);
  const results=await Promise.all([draw(1),draw(1)]);
  assert.deepEqual(results.map(r=>r.status),[200,200]);
  const expected={box:"basic",cards:[cardIds[0]],card:cardIds[0],extra:0,choice:cardIds[0]};
  for(const response of results) assert.deepEqual(await response.json(),expected);
  assert.equal(read().filter(r=>r.name.startsWith("draw:")).length,1);
  assert.equal((await draw(1,cardIds[1])).status,409);
  assert.equal((await draw(2)).status,422);
  const historic={box:"middle",cards:[cardIds[1]],card:cardIds[1],extra:10,choice:null};
  db.prepare("INSERT INTO progress VALUES(?,?,?,?)").run("student","drawbatch:3:2","old",JSON.stringify(historic));
  const replay=await draw(2,null,{box:"middle"});
  assert.equal(replay.status,200);
  assert.deepEqual(await replay.json(),historic);
});
