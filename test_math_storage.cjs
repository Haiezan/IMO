"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");

function fixture() {
  const context = vm.createContext({
    crypto, TextEncoder,
    setTimeout:()=>0, clearTimeout:()=>{}, $:()=>({}),
    localStorage:{
      getItem(key) { return this[key] ?? null; },
      setItem(key, value) { this[key] = value; }
    },
    location:{protocol:"http:"}, document:{documentElement:{dataset:{}}, querySelector:()=>null},
    byId:new Map([["q",{grade:3,answer:"2"}],["basic",{grade:3,answer:"2",basic:true}]]),
    state:{}, grade:3, page:"library", session:null,
    matches:(a,b)=>a===b, read:()=>({}), save:()=>{}, scoreAttempts:()=>{}
  });
  const run = js => vm.runInContext(js,context);
  for (const name of ["sync","math-storage","review"]) run(readFileSync(__dirname+"/dist/client/"+name+".js","utf8"));
  run('function questionById(id) { return byId.get(id); }');
  return run;
}

test("会话以账号年级隔离，逐行保存草稿，旧奥数续练在覆盖前保留",()=>{
  const run = fixture();
  run(`state.resume = {grade,page,session:{title:"原题",key:"single-old",ids:["q"]}};
       preserveMathResume();
       state.resume.session.ids = ["basic"];
       preserveMathResume();
       session = {title:"原题",key:"single-new",ids:["q"],drafts:{q:"1/"}};
       saveMathSession(page,session);
       toggleMathFavorite("q");
       setMathReason("q","计算错误");`);
  assert.equal(run("mathSessions().length"),2);
  const original = run("mathSessions()[0].updated");
  assert.equal(run("saveMathSession(page,session); mathSessions()[0].updated"),original);
  assert.equal(run('session.drafts.q = "1/2"; mathSessions()[0].session.drafts.q'),"1/");
  assert.equal(run("saveMathSession(page,session); mathSessions()[0].session.drafts.q"),"1/2");
  assert.equal(run("grade=4; mathSessions().length"),0);
  assert.equal(run('grade=3; cacheKey="another"; mathSessions().length'),0);
  assert.equal(run('mathFavorite("q")'),false);
  assert.equal(run('mathReason("q")'),"");
});

test("在同步过程中交卷，离线答案保留至服务器确认，其他设备的首次交卷优先",()=>{
  const run = fixture();
  run(`owner="student"; cacheKey="atlas-account:"+owner;
       session = {key:"paper-1", mode:"paper", ids:["q"],title:"整卷",drafts:{q:"2"}};
       saveMathSession(page,session);
       const started = pendingRows()[0];
       Object.assign(session,{submitted:true,day:"2025-01-01",at:"2025-01-01T00:00:00.000Z"});
       saveMathSession(page,session);
       applyRows([started]);`);
  assert.equal(run("state.logs[0].ok"),true);
  assert.equal(run("pendingRows().length"),1);
  run(`const winner = pendingRows()[0];
       winner.value.session.drafts = {};
       applyRows([winner]);`);
  assert.equal(run("state.logs.length"),0);
  assert.equal(run("refreshMathSession()"),true);
  assert.equal(run("session.submitted"),true);
  assert.equal(run("session.drafts.q"),undefined);
  run("saveMathSession(page,started.value.session)");
  assert.equal(run("mathSessions()[0].session.submitted"),true);
});

test("待同步大批次按记录条数与 UTF-8 字节数拆分",()=>{
  const run = fixture();
  assert.equal(run('Array.from(progressBatches(Array(75).fill({})),a=>a.length).join()'), "50,25");
  assert.equal(run('Array.from(progressBatches(Array(40).fill("题".repeat(50000))),a=>a.length).join()'),"19,19,2");
});
