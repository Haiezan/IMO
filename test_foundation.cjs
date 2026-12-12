"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const {createHash}=require("node:crypto");
const context=vm.createContext({});
for(const name of ["basic-questions","handwriting-samples","handwriting","curriculum","expand-math","expand-en","expand-zh","expand-zh-skills","expand-life","subjects","practice-rewards","growth","review"]){
  const file=path.join(__dirname,"dist","client",name+".js");
  vm.runInContext(fs.readFileSync(file,"utf8"),context,{filename:file});
}
const run=script=>vm.runInContext(script,context);
// Exercise the production daily shuffle without bootstrapping the browser UI.
const app=fs.readFileSync(path.join(__dirname,"dist","client","app.js"),"utf8");
run(app.match(/function ordered\(list, seed\) \{[\s\S]*?\n\}/)[0]);
run(`const byId=new Map(), state={logs:[]};
     let grade=3;
     const logs=()=>state.logs.filter(a=>a.grade===grade);
     let today="2026-11-26";
     const dayKey=()=>today;`);

test("core recommendations preserve the full catalog for reviews and resumed answers",()=>{
  const result=run(`
    (()=>{
      globalThis.document={documentElement:{dataset:{basicCatalog:"core"}}};
      const original=basicSubject;
      try {
        basicSubject="math";
        const math=basicPool();
        basicSubject="en";
        const english=basicPool();
        return [math.length,english.some(q=>q.id==="basic-en-3-gap19"),
          english.some(q=>q.id==="basic-en-3-gap20"),!!questionById("basic-en-3-gap20"),
          !!questionById("basic-math-3-more1")];
      }finally{basicSubject=original;delete globalThis.document;}
    })()
  `);
  assert.deepEqual(Array.from(result),[20,true,false,true,true]);
});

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

test("trial feedback keeps the host's capped stars and leaves offline replies pending",()=>{
  const result=run(`(()=>{
    const a="test-regular",b="test-capped",c="test-pending";
    for (const id of [a,b,c]) byId.set(id,{id,grade:3,difficulty:4});
    const rows=[{id:a,growthPolicy:"A"},{id:b,growthPolicy:"B",growthFirst:true,growthStars:1,
      growthDay:"2026-11-26",growthVerified:true},{id:c,growthPolicy:"pending"}]
      .map(row=>({day:"2026-11-26",ok:true,...row}));
    scoreAttempts(rows);
    return rows.map(row=>[row.gain,row.stars]);
  })()`);
  assert.deepEqual(Array.from(result,r=>Array.from(r)),[[10,4],[0,1],[0,0]]);
});

test("every grade has 600+ resolvable tasks per subject and unambiguous option keys",t=>{
  const resolve=run("questionById"), identity=run("basicIdentity");
  const bank={math:[],en:[],zh:[],life:[]}, legacy=[];
  const oldCount={math:Array(8).fill(0),en:[21,21,81,21,21,21,21,21],
    zh:[45,45,26,26,26,21,21,21],life:[21,21,26,26,26,21,21,21]};
  for(let grade=1; grade<=8; grade++)for(const subject of ["math","en","zh","life"]){
    const questions=run(`subjectBank(${grade},"${subject}")`);
    bank[subject].push(questions);
    legacy.push(...questions.slice(0,oldCount[subject][grade-1]));
    assert.ok(new Set(questions.map(identity)).size>=600);
    const topics=new Set(questions.map(q=>q.topic));
    assert.ok(topics.size>=3);
    for(const name of topics){
      const items=questions.filter(q=>q.topic===name);
      if(items[0].kind==="ink")continue; // Eight characters with validated stroke paths.
      assert.ok(items.length>=20,grade+" "+subject+" "+name);
    }
    assert.equal(new Set(questions.map(q=>q.id)).size,questions.length);
    if(subject==="math")for(const topic of ["基础运算","应用题","比较大小"]){
      assert.ok(questions.filter(q=>q.topic===topic).length>=600);
    }
    for(const q of questions){
      assert.equal(resolve(q.id),q);
      assert.match(q.id,/^basic-(math|en|zh|life)-[1-8]-[a-z]{1,12}\d{1,4}$/);
      assert.ok(q.answer.trim() && q.text.trim() && q.hint);
      assert.doesNotMatch([q.text,q.answer,q.explanation,...(q.options||[])].join(" "),/undefined|NaN/);
      if(q.kind==="gap"){
        const clue=q.text.split("　").at(-1);
        assert.equal(clue.replace(/＿+/,q.answer),q.word);
      }
      if(q.options){
        assert.equal(q.options.filter(x=>x===q.answer).length,1);
        assert.equal(new Set(q.options.map(x=>x.trim().toLowerCase())).size,3,q.id);
        assert.ok(q.options.every(x=>x.trim()));
        assert.ok(q.explanation && q.text);
        assert.ok(q.text.split("\n\n").length<=2,q.id);
        if(q.topic==="看图选词")assert.equal(q.text.split("　").length,2,q.id);
      }
    }
  }
  // IDs in the original 642 records must still refer to the same tasks.
  const digest=createHash("sha256").update(JSON.stringify(legacy.map(q=>[q.id,q.text,q.answer,q.word]))).digest("hex");
  assert.equal(digest,"1de7b57c6031652512daee02da8330fae9a69fb14b80c317f7aa3154114895bd");
  for(const [s,grades] of Object.entries(bank)){
    const seen=new Set(legacy.filter(q=>q.subject===s).map(identity));
    for(const [i,items] of grades.entries())for(const q of items.slice(oldCount[s][i])){
      const content=identity(q);
      assert.ok(!seen.has(content),"Duplicate: "+q.id+" "+content);
      seen.add(content);
    }
    t.diagnostic(s+" grades 1–8: "+grades.map(items=>items.length).join(", ")+" | unique "+seen.size);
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
test("30 days of 20 attempted tasks, no repeated prompts across any of the 32 tracks",()=>{
  const simulate=run(`(g,s)=>{
    grade=g;basicSubject=s;basicTopic="";state.logs=[];
    const seen=new Set();
    for(let day=0;day<30;day++){
      today=new Date(Date.UTC(2026,11,2+day)).toISOString().slice(0,10);
      for(let group=0;group<4;group++){
        const {ids,key}=basicPlan();
        if(ids.length!==5)throw Error("Short group: "+g+" "+s+" "+today);
        for(const id of ids){
          const q=questionById(id), identity=basicIdentity(q);
          if(seen.has(identity))throw Error("Repeat on "+today+" "+id+" "+identity);
          seen.add(identity);
          state.logs.push({day:today,grade,id,key,basicSubject,basicSlot:basicSlotFor(q),ok:true,tryNo:1});
        }
      }
      if(basicSlots(s).size!==20)throw Error("Bad quota: "+s);
    }
    return seen.size;
  }`);
  for(let g=1;g<=8;g++)for(const s of ["math","en","zh","life"])assert.equal(simulate(g,s),600);
});
test("an exhausted small topic rotates oldest first, using other grades, reviews and failures",()=>{
  run(`grade=2;today="2026-12-02";basicSubject="zh";basicTopic="描红";
    state.logs=subjectBank(1,"zh").filter(q=>q.topic===basicTopic).map((q,i)=>({
      grade:1,id:q.id,day:"2026-11-"+(20+i),tryNo:1,ok:i!==2
    }));
    state.logs.push({grade:1,id:"basic-zh-1-trace0",day:today,key:"review-1-"+today,ok:true});
    state.logs.reverse();`);
  assert.equal(run("basicPlan().unseen"),0);
  assert.equal(run('basicSlotFor(questionById("basic-zh-2-trace0"))'),0);
  assert.deepEqual(Array.from(run("basicPlan().ids")),[1,2,3,4,5].map(i=>"basic-zh-2-trace"+i));
  run('state.logs=state.logs.filter(a=>a.id!=="basic-zh-1-trace7")');
  assert.equal(run("basicPlan().ids[0]"),"basic-zh-2-trace7");
  assert.equal(run("basicPlan().unseen"),1);
});
test("resume legacy math even after the quota fills, and preserve spelling progression",()=>{
  run(`grade=3;basicSubject="math";basicTopic="";state.logs=Array.from({length:20},(_,i)=>({
    id:"basic-"+today+"-3-"+(i+1),day:today,key:"basic-"+today+"-3",grade,basicSlot:i+1,ok:i!==4,tryNo:1
  }));`);
  assert.deepEqual(Array.from(run("basicPlan().ids")),["basic-2026-12-02-3-5"]);
  run(`basicSubject="en";state.logs=[{grade,id:"basic-en-3-gap2",day:today,ok:true}];`);
  assert.equal(run("basicPlan().ids[0]"),"basic-en-3-spell2");
  run('basicTopic="听音写词"');
  assert.ok(run("basicPlan().unseen")>=140);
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
