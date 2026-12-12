"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

const context=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/study-plan.js"),"utf8"),context);
const {batches}=context.StudyPlan;

test("short plans reserve time across subjects, respect caps and use the student's pace",()=>{
  const local=[
    {subject:"math",priority:8,limit:5,due:5,items:Array.from({length:5},()=>({seconds:90}))},
    {subject:"basic",priority:5,limit:4,due:4,items:Array.from({length:4},()=>({seconds:25}))}
  ];
  const data={chinese:{due:4,limit:2,seconds:60,weak:1},english:{due:9,limit:3,seconds:35,overdue:4,weak:2}};
  const short=batches(local,data,5), long=batches(local,data,20);
  assert.deepEqual(Array.from(short,g=>g.subject),["english","math","basic","chinese"]);
  assert.ok(short.every(g=>g.count>0 && g.count<=g.limit));
  assert.ok(short.reduce((n,g)=>n+g.cost,0)<=300);
  assert.ok(long.every(g=>g.count===g.limit));
  assert.equal("count" in local[0],false);
});

test("no unavailable textbook or empty batch is offered",()=>{
  assert.equal(batches([],{chinese:{due:0,limit:1},english:{due:2,limit:0}},5).length,0);
  const one=batches([{subject:"basic",priority:4,limit:2,due:1,items:[{seconds:45}]}],null,5);
  assert.equal(one.length,1);
  assert.equal(one[0].count,1);
  assert.equal(one[0].cost,45);
});
