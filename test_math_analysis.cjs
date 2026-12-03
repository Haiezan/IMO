"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const path=require("node:path");

function setup() {
  const env=vm.createContext({});
  for (const name of ["practice-rewards","growth","review","math-analysis"]) {
    const filename=path.join(__dirname,"dist/client",name+".js");
    vm.runInContext(fs.readFileSync(filename,"utf8"),env,{filename});
  }
  return vm.runInContext(`
    const state={logs:[]}, grade=3, dayKey=()=>"2026-12-02";
    const catalog=[1,2,3,4].map(n=>({id:"q"+n,topic:"计算巧解",difficulty:n,grade,answer:n===4?null:"2"}));
    const pool=()=>catalog, logs=()=>state.logs.filter(a=>a.grade===grade);
    const byId=new Map([...catalog,{id:"basic",grade,basic:true},{id:"other",grade:4}].map(q=>[q.id,q]));
    const saved=[], mathSessions=()=>saved, mathDailyPlans=()=>[];
    function submit(id,day,key,ok,tryNo=1,durationMs) {
      state.logs.push({id,day,key,ok,tryNo,grade:byId.get(id).grade,durationMs});
      scoreAttempts(state.logs);
    }
    ({mathAnalysis,mathSummary,mathTopics,mathReviewPlan,submit,saved,mathHistoryRows,mathAchievementCounts});
  `,env);
}

test("retries count once on completion day, while first-answer accuracy stays on submission day",()=>{
  const {submit,mathSummary,mathAnalysis:m,mathTopics}=setup();
  submit("basic","2026-12-02","basic-1",true);
  submit("other","2026-12-02","single-1",true);
  submit("q1","2026-11-29","daily-1",false,1,100);
  submit("q1","2026-11-30","daily-1",true,2,200);
  submit("q2","2026-12-01","single-1",false,null); // legacy, no retries
  const stats=mathSummary();
  assert.equal(stats.total.done,2);
  assert.equal(stats.total.points,10);
  assert.equal(stats.total.rate,0);
  assert.equal(stats.total.ms,300);
  assert.equal(stats.total.timed,2);
  assert.equal(stats.today.rate,null);
  assert.equal(stats.streak,3);
  assert.equal(stats.week.first,1);
  assert.equal(stats.week.done,2);
  assert.equal(m.periods(m.student(),"month")[0].done,1);
  assert.equal(m.periods(m.student(),"week")[1].date,"2026-11-30");
  assert.equal(mathTopics()[0].mastery,null);
  assert.equal(mathTopics()[0].count,3);
  submit("q3","2026-12-02","topic-1",true);
  assert.equal(mathTopics()[0].weak,true);
  assert.equal(mathTopics()[0].mastery,36);
  assert.equal(mathTopics()[0].last,"2026-12-02");
});

test("reviews merge wrong answers, track mastery, reopen after a later miss and exclude basics",()=>{
  const {submit,mathSummary,mathAnalysis:m,mathReviewPlan}=setup();
  submit("basic","2026-11-16","basic-test",false);
  submit("q1","2026-11-16","topic-a",false);
  submit("q1","2026-11-16","topic-a",false,2);
  submit("q1","2026-11-17","review-a",true);
  submit("q1","2026-11-20","daily-b",true);
  submit("q1","2026-11-27","review-c",true);
  const s=mathSummary();
  assert.equal(s.mastered,1);
  assert.equal(s.due,0);
  assert.equal(s.total.reviewed,3);
  assert.equal(s.total.passed,3);
  assert.equal(s.total.points,30);
  submit("q1","2026-12-01","paper-a",false);
  assert.equal(mathSummary().mastered,0);
  assert.equal(mathSummary().everMastered,1);
  assert.deepEqual(Array.from(mathReviewPlan().ids),["q1"]);
  const item=m.student().mistakes[0];
  assert.equal(item.wrong,3);
  assert.equal(item.right,3);
  assert.equal(item.review.passed,0);
  assert.equal(item.firstWrong.day,"2026-11-16");
  assert.equal(item.lastWrong.day,"2026-12-01");
  assert.equal(item.sources.size,2);
  assert.equal(m.periods(m.student(),"month")[0].outstanding,0);
  submit("q1","2026-12-02","review-3-2026-12-02",false);
  assert.equal(mathSummary().due,1); // unfinished today
  assert.equal(m.student().summary.due,0); // next round tomorrow
});

test("partial and blank papers appear in history without awarding completion honours",()=>{
  const {submit,saved,mathAnalysis:m,mathHistoryRows,mathAchievementCounts}=setup();
  const paper={key:"paper-a",ids:["q1","q2"],mode:"paper",submitted:true};
  saved.push({page:"library",session:paper},{page:"library",session:{...paper,key:"paper-b"}});
  submit("q1","2026-12-01","paper-a",false);
  const check=()=>mathAchievementCounts(m.student(),mathHistoryRows(m.student()));
  assert.equal(check().paper,0);
  assert.equal(check().done,1);
  assert.equal(mathHistoryRows(m.student()).length,2);
  submit("q2","2026-12-01","paper-a",true);
  assert.equal(check().paper,1);
  assert.equal(check().done,2);
});
