"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");

function fixture(fetch, lan=true) {
  const context = vm.createContext({
    crypto, TextEncoder, fetch, setTimeout:()=>1, clearTimeout:()=>{}, $:()=>({}),
    document:{documentElement:{dataset:{lan:lan?"1":"0"}}, querySelector:()=>null},
    localStorage:{
      getItem(key) { return this[key] ?? null; },
      setItem(key, value) { this[key] = value; },
      removeItem(key) { delete this[key]; }
    },
    location:{protocol:"https:",hostname:"host.test"},
    read:()=>({}),scoreAttempts:()=>{},save:()=>{},state:{},grade:3
  });
  const run = js => vm.runInContext(js,context);
  run(readFileSync(__dirname+"/dist/client/sync.js","utf8"));
  run('owner="a";cacheKey="atlas-account:"+owner');
  return run;
}
const reply=(response,status=200)=>({status,ok:status===200,json:async()=>response});

test("同一题首次和后续作答跨批次边界仍作为一组，整卷只有一条",()=>{
  const run=fixture();
  const batches=run('Array.from(progressBatches([...Array(49)].map((_,n)=>({name:"plan:"+n})).concat(['+
    '{name:"attempt:daily:x"},{name:"math-session:3:paper-test"},{name:"attempt:daily:x:try2"}])))');
  assert.deepEqual(Array.from(batches,b=>b.length),[49,3]);
  assert.deepEqual(Array.from(batches[1],r=>r.name),["attempt:daily:x","attempt:daily:x:try2","math-session:3:paper-test"]);
});

for (const indexed of [true,false]) test("仅隔离被拒的整组记录，重试保留原始内容及其他设备的新编辑 "+indexed,async()=>{
  const saved=[];
  const run=fixture(async(_,options)=>{
    const rows=JSON.parse(options.body).rows;
    const invalidRow=rows.findIndex(r=>r.name.endsWith(":try2"));
    if (invalidRow>=0) return reply(indexed?{invalidRow}:{},400);
    saved.push(...rows.map(r=>r.name));
    return reply({owner:"a"});
  });
  run('queueRow("target:1",1);queueRow("attempt:x:y",{tryNo:1});queueRow("attempt:x:y:try2",{tryNo:2});'+
    'queueRow("math-session:3:paper-exam",{session:{submitted:true}}); const batch=pendingRows();');
  await run("sendProgress(batch)");
  run('queueRow("target:1",3);acknowledgeRows(batch)');
  assert.deepEqual(saved,["target:1","math-session:3:paper-exam"]);
  assert.equal(run("syncIssues()[0].records.length"),2);
  assert.equal(run("pendingRows()[0].value"),3);
  run('queueRow("attempt:x:y:try3",{tryNo:3});pendingRows()');
  assert.equal(run("pendingRows().length"),1);
  run('retrySyncIssues()');
  assert.equal(run('pendingRows().map(r=>r.value.tryNo||0).join()'),"1,0,2,3");
  assert.equal(run("syncIssues().length"),0);
});

test("通信故障保持队列，损坏的原始 JSON 可以导出且按账号隔离",async()=>{
  const run=fixture(async()=>reply({},503));
  run('queueRow("target:3",2);localStorage.setItem(pendingPrefix()+"target:1","{bad")');
  await assert.rejects(run("sendProgress(pendingRows())"),/network/);
  assert.equal(run("pendingRows().length"),1);
  assert.equal(run("syncIssues()[0].records[0].raw"),"{bad");
  assert.equal(run('cacheKey="atlas-account:b";syncIssues().length'),0);
});

test("备份空间不足时留下原队列和可导出的副本",async()=>{
  const run=fixture(async()=>reply({invalidRow:0},400));
  run('queueRow("target:3",0); localStorage.setItem=()=>{throw Error("quota")}');
  await assert.rejects(run("sendProgress(pendingRows())"),/quota/);
  assert.equal(run("pendingRows().length"),1);
  assert.equal(run("syncIssues()[0].records[0].name"),"target:3");
});

test("增量可以合并新增、修改、删除和钱包，版本不同会回退全量",async()=>{
  const responses = [
    {sync:"delta",version:"v2",base:"v1",rows:[{name:"target:3",value:4}],removed:["math-favorite:x"],wallet:{points:5}},
    {sync:"unchanged",version:"v3"},
    {sync:"delta",base:"other",version:"v4",rows:[],removed:[]},
    {sync:"full",version:"v5",rows:[]}
  ];
  const headers=[];
  const run=fixture(async(_,op)=>{
    headers.push(op.headers["X-Progress-Version"]);
    return reply({owner:"a",...responses.shift()});
  });
  run('var latest = {owner:"a",version:"v1",rows:[{name:"target:3",value:2},{name:"math-favorite:x",value:true}]};'+
      'localStorage.setItem(cacheKey+":math-favorite:x","{}");');
  await run('fetchProgress(latest).then(({snapshot,removed})=>{latest=snapshot;'+
    'applyRows(snapshot.rows,3,null,null,null,null,snapshot.wallet,null,removed)})');
  assert.equal(run("state.dailyTargets[3]"),4);
  assert.equal(run("state.confirmedWallet.points"),5);
  assert.equal(run('localStorage.getItem(cacheKey+":math-favorite:x")'),null);
  const idle=await run('fetchProgress(latest).then(result=>{latest=result.snapshot;return result})');
  assert.equal(idle.unchanged,true);
  const full=await run("fetchProgress(latest)");
  assert.equal(full.snapshot.rows.length,0);
  assert.equal(full.removed[0],"target:3");
  assert.deepEqual(headers,["v1","v2","v3",undefined]);
});

test("托管版保持原有请求，跨账号快照不得合并",async()=>{
  const run=fixture(async(_,op)=>{
    assert.equal(op.headers["X-Progress-Sync"],undefined);
    return reply({owner:"other",rows:[]});
  },false);
  await assert.rejects(run("fetchProgress()"),/account/);
});
