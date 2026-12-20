"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
require("./dist/client/study-planner.js");
const {collect,fit,pace,caps,available}=globalThis.StudyPlanner;
const speed={math:90,basic:60};
const task={id:5,day:"today",category:"reading",title:"阅读",minutes:8,status:"open"};
const input={
  speed,preferred:"chinese",daily:{ids:["a","b","c","d"],key:"daily"},
  reviews:[{subject:"basic",title:"基础错题",items:["x","y","z"].map(id=>({id,overdue:1}))}],
  data:{english:{due:6,limit:10,seconds:40,weak:1},chinese:{goal:4,done:0,seconds:75}},
  tasks:{today:"today",tasks:[task]}
};

test("the four budgets preserve the original plan and leave time for transitions",()=>{
  const groups=collect(input), original=structuredClone(groups);
  for(const [m,total] of [[5,3],[10,7],[20,18],[30,26]]){
    const result=fit(groups,available(m),caps[m]);
    assert.equal(result.reduce((n,g)=>n+g.seconds*g.count,0),total*60);
    assert.equal(result.length,caps[m]);
  }
  assert.deepEqual(groups,original);
  assert.deepEqual(fit(groups.slice(3),240,1)[0].ids,["a","b"]);
});

test("a reservation, daily worksheet and due queue share questions only once",()=>{
  const groups=collect({...input,goals:[{id:"one",domain:"original",session:"goal",items:[{item:"a"}]}],
    tasks:{today:"today",tasks:[{...task,linkedGoal:"one"},{...task,status:"pending"}]},
    reviews:[{subject:"math",items:[{id:"a"},{id:"b"},{id:"e"}]}]});
  assert.equal(groups[0].goal,"one");
  assert.deepEqual(groups.flatMap(g=>g.ids||[]).sort(),["a","b","c","d","e"]);
  assert.ok(!groups.some(g=>g.kind==="task"));
  assert.match(groups.find(g=>g.key==="daily").why,/含 1 道/);
});

test("no silent splitting of family tasks and no substitute outside textbook scope",()=>{
  const groups=collect({...input,data:null,daily:{ids:[]},reviews:[]});
  assert.deepEqual(groups.map(g=>g.kind),["task"]);
  assert.deepEqual(fit(groups,479,3),[]);
  assert.equal(fit(groups,480,3)[0].key,"task-5");
});

test("resume and daily English never compete; only allowed Chinese daily quantity is used",()=>{
  const data={english:{...input.data.english,active:{id:"existing",cursor:3,total:8}},
    chinese:{goal:4,done:3,seconds:25}};
  const groups=collect({...input,data});
  assert.equal(groups[0].sid,"existing");
  assert.equal(groups[0].count,5);
  assert.equal(groups.filter(g=>g.kind==="english").length,1);
  assert.equal(groups.find(g=>g.kind==="chinese").count,1);
});

test("personal speed excludes retries and pending ink, with bounded cold-start defaults",()=>{
  const sample=Array.from({length:5},(_,i)=>({id:"basic-"+i,durationMs:20000+i*1000}));
  assert.equal(pace(sample.slice(0,4)).basic,30);
  assert.equal(pace([...sample,{id:"basic-x",durationMs:120000,tryNo:2},
    {id:"basic-y",durationMs:120000,inkPending:true}]).basic,22);
  assert.equal(pace(sample).math,90);
});
