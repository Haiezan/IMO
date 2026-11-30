"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const context=vm.createContext({});
for(const name of ["basic-questions","handwriting-samples","handwriting","curriculum","subjects","practice-rewards","growth","review"]){
  const file=path.join(__dirname,"dist","client",name+".js");
  vm.runInContext(fs.readFileSync(file,"utf8"),context,{filename:file});
}
const run=script=>vm.runInContext(script,context);
run(`const byId=new Map(), state={logs:[]};
     let grade=3;
     const logs=()=>state.logs.filter(a=>a.grade===grade);
     const dayKey=()=>"2026-11-26";
     const ordered=items=>items.slice();`);

test("scheduled reviews pay on success, including retries, once per question and day",()=>{
  const result=run(`(()=>{
    const id="2025-ihc-1-17";
    byId.set(id,{id,grade:1,difficulty:5});
    const records=[
      ["26","daily",1,false],["26","daily",2,true],
      ["28","daily",1,false],["28","daily",2,true],["28","review",1,true],
      ["29","review",1,true],["30","daily",1,true]
    ].map(([d,mode,tryNo,ok])=>({id,grade:1,day:"2026-11-"+d,key:mode+"-1-2026-11-"+d,tryNo,ok,gain:0,stars:0}));
    scoreAttempts(records);
    scoreAttempts(records);
    return records.map(a=>[a.gain,a.stars]);
  })()`);
  assert.deepEqual(Array.from(result,r=>Array.from(r)),[[0,0],[10,5],[0,0],[10,5],[0,0],[10,5],[0,0]]);
});

test("every grade has at least 20 distinct resolvable items and three topics per subject",()=>{
  for(let grade=1; grade<=8; grade++)for(const subject of ["en","zh","life"]){
    const questions=run(`subjectBank(${grade},"${subject}")`);
    assert.ok(questions.length>=20);
    assert.ok(new Set(questions.map(q=>q.topic)).size>=3);
    assert.equal(new Set(questions.map(q=>q.id)).size,questions.length);
    for(const q of questions){
      assert.equal(run(`questionById(${JSON.stringify(q.id)})`),q);
      if(q.options){
        assert.equal(q.options.filter(x=>x===q.answer).length,1);
        assert.equal(new Set(q.options).size,3);
        assert.ok(q.explanation && q.text);
      }
    }
  }
  assert.ok(run('questionById("basic-2026-11-26-8-20").basic'));
});
test("quotas span grades within a subject, while different subjects can reuse slots",()=>{
  run(`state.logs=Array.from({length:19},(_,i)=>({grade:4,day:dayKey(),
    basicSlot:i+1,id:"basic-"+dayKey()+"-4-"+(i+1),ok:true}));
    basicSubject="math"; basicTopic="";`);
  assert.equal(run("basicPlan().ids.length"),1);
  run(`const first=questionById(basicPlan().ids[0]);
    state.logs.push({grade,day:dayKey(),key:basicPlan().key,id:first.id,basicSlot:basicSlotFor(first),tryNo:1,ok:false});`);
  assert.equal(run("basicPlan().ids[0]"),run("first.id"));
  run('state.logs.at(-1).ok=true;');
  assert.equal(run("basicPlan().ids.length"),0);
  for(const subject of ["en","zh","life"]){
    run(`basicSubject="${subject}";`);
    assert.equal(run("basicPlan().ids.length"),5);
    for(let i=0;i<20;i++){
      run(`{const q=questionById(basicPlan().ids[0]);state.logs.push({grade,day:dayKey(),key:basicPlan().key,
        id:q.id,basicSlot:basicSlotFor(q),basicSubject,tryNo:1,ok:true});}`);
    }
    assert.equal(run("basicPlan().ids.length"),0);
    assert.equal(run("basicSlots(basicSubject).size"),20);
  }
  assert.equal(run("new Set(state.logs.map(attemptName)).size"),80);
  run(`state.logs.push({grade,day:"2026-11-20",key:"prior",id:"basic-life-3-choice0",ok:false,tryNo:1});`);
  assert.ok(run('reviewPlan("life").ids.includes("basic-life-3-choice0")'));
});
test("stroke comparison covers the pilot exemplars and flags an ambiguous mark",()=>{
  assert.ok(run("handwritingCharacters.every(([c,,lines])=>inspectInk(lines).candidate===c)"));
  assert.equal(run("inspectInk([[[48,50],[50,50]]]).candidate"),"");
});
test("all eight exemplars distinguish order, reversed strokes, missing/extra strokes and placement",()=>{
  for(const [char,,lines] of run("handwritingCharacters")){
    const check=strokes=>run(`strokeOrder(${JSON.stringify(strokes)},${JSON.stringify(char)})`);
    assert.match(check(lines),/基本一致/);
    const backwards=lines.map((line,i)=>i===0?[...line].reverse():line);
    assert.match(check(backwards),/差异较大/);
    if(lines.length>1){
      assert.match(check([lines[1],lines[0],...lines.slice(2)]),/差异较大/);
      assert.match(check(lines.slice(1)),/漏笔/);
    }
    assert.match(check([...lines,lines[0]]),/多笔/);
    const small=lines.map(line=>line.map(p=>p.map(n=>Math.round(50+(n-50)*.45))));
    assert.match(run(`inspectInk(${JSON.stringify(small)}).advice`),/写大/);
  }
});
