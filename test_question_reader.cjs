"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

function reader(){
  const spoken=[], timers=new Map();
  const synth={getVoices:()=>[],cancel(){},speak:u=>spoken.push(u)};
  const context=vm.createContext({
    window:{speechSynthesis:synth,SpeechSynthesisUtterance:class {constructor(text){this.text=text;}},addEventListener(){}},
    setTimeout:(callback,ms)=>{timers.set(callback,ms);return callback;},
    clearTimeout:id=>timers.delete(id),cacheKey:"student",localStorage:{getItem:()=>null}
  });
  for(const name of ["narration","question-reader","curriculum","basic-questions"]){
    vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client",name+".js"),"utf8"),context);
  }
  return {run:code=>vm.runInContext(code,context),spoken,timers};
}

test("result and operand blanks become questions while symbol choices keep their meaning",()=>{
  const {run}=reader();
  const ask=text=>run("questionReader.prompt("+JSON.stringify({text})+")[0].text");
  assert.equal(ask("计算：8 + 3 = □。"),"8加3等于多少？");
  assert.equal(ask("8 ＋ （　） ＝ 11"),"8加几等于11？");
  assert.equal(ask("如果□+10+15=31，那么□=________。"),"几加10加15等于31？");
  assert.match(ask("8　□　12。在方框中填入 >、< 或 =。"),/填入/);
  assert.doesNotMatch(ask("8 □ 3 = 11。"),/几/);
  const live=run('Array.from({length:20},(_,i)=>basicQuestion("basic-2026-11-28-2-"+(i+1))).find(q=>q.topic==="基础运算")');
  assert.match(ask(live.text),/等于多少？$/);
});

test("English fill cues follow the sentence boundary and preserve the surrounding speech",()=>{
  const {run}=reader();
  const read=text=>Array.from(run("questionReader.prompt("+JSON.stringify({text,subject:"en"})+")"),c=>c.text??c.pauseMs);
  assert.deepEqual(read("I read a ___ after dinner."),["听句子，停顿处需要填词。","I read a",500,"after dinner."]);
  assert.deepEqual(read("I am thirsty. May I have some ___?"),["听句子，最后一个词需要你来填。","I am thirsty. May I have some?",500]);
  assert.deepEqual(read("We missed the first bus. ___, another one came soon."),["听句子，句首的停顿处需要填词。","We missed the first bus.",500,"another one came soon."]);
  assert.deepEqual(read("Where is my pencil?"),["Where is my pencil?"]);
  assert.ok(run('curriculumRows(3,"en").filter(row=>row[1].includes("___")).every(row=>questionReader.prompt({subject:"en",text:row[1]}).some(c=>c.pauseMs===500))'));
  assert.ok(run('!questionReader.prompt({subject:"en",kind:"gap",text:"书本　b＿＿k"}).some(c=>c.pauseMs)'));
});

test("the next phrase waits 500 ms, and stopping during the gap cancels it",()=>{
  const {run,spoken,timers}=reader();
  const play=()=>run('questionReader.play(questionReader.prompt({subject:"en",text:"I read a ___ after dinner."}),()=>{})');
  play();
  spoken.at(-1).onend();
  assert.equal(spoken.at(-1).text,"I read a");
  spoken.at(-1).onend();
  const [[resume,ms]]=timers;
  assert.equal(ms,500);
  assert.equal(spoken.length,2);
  resume();
  assert.equal(spoken.at(-1).text,"after dinner.");
  play();
  spoken.at(-1).onend();
  spoken.at(-1).onend();
  const [late]=timers.keys();
  run("questionReader.leave()");
  assert.equal(timers.size,0);
  const count=spoken.length;
  late();
  assert.equal(spoken.length,count);
});
