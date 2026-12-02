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
  const read=()=>db.prepare("SELECT name,value FROM progress ORDER BY name").all().map(r=>({...r,value:JSON.parse(r.value)}));
  const send=rows=>post("/api/progress",{rows});
  const draw=(slot,choice=cardIds[0],extra={})=>post("/api/draw",{grade:3,slot,choice,...extra});
  return {send,draw,read,post,db};
}
function record(q,overrides={}){
  const key="daily-3-"+day;
  const value={grade:3,id:q.id,day,key,tryNo:1,input:q.answer,ok:true,...overrides};
  return {name:"attempt:"+key+":"+q.id,stamp:"2025-01-01T00:00:00Z",value};
}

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
