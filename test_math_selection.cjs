const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ctx = vm.createContext({window:{}, grade:3, ordered:qs => [...qs].reverse()});
for (const name of ["bank","math-selection"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client",name + ".js"),"utf8"),ctx);
}
ctx.pool = () => ctx.window.BANK.filter(q => q.grade === ctx.grade);

test("each source resolves to one original paper per grade, including self-check questions", () => {
  for (let g = 1; g <= 8; g++) {
    ctx.grade = g;
    for (const paper of ctx.mathPapers()) {
      const matches = ctx.matchingMathQuestions({...paper,paper:paper.source},new Map());
      assert.ok(matches.length);
      assert.ok(matches.every(q => q.paper === paper.name && q.grade === g));
      assert.ok(matches.some(q => q.answer != null));
      assert.equal(new Set(matches.map(q => q.num)).size,matches.length);
      assert.ok(matches.every(q => q.answer != null || q.answerImage));
    }
    for (const level of [3,4,5]) {
      assert.ok(ctx.pool().some(q => q.answer != null && q.difficulty === level));
    }
  }
});

test("completion, favorites, topic, level and year compose without including manual items", () => {
  ctx.grade = 3;
  const [q, active] = ctx.pool().filter(q => q.answer != null);
  const history = new Map([[q.id,{done:true}], [active.id,{wrong:1}]]);
  ctx.mathFavorite = id => id === q.id;
  const [year,series] = q.source.split(" ");
  const filter = {year,series,level:String(q.difficulty),topic:q.topic,favorite:"yes",progress:"done"};
  assert.equal(ctx.matchingMathQuestions(filter,history)[0],q);
  assert.equal(ctx.matchingMathQuestions({...filter,year:"2000"},history).length,0);
  assert.equal(ctx.matchingMathQuestions({progress:"active"},history)[0],active);
  const manual = ctx.matchingMathQuestions({progress:"manual"},history);
  assert.ok(manual.length && manual.every(item => item.answer == null));
});

test("custom sets honor topic coverage, level, previous mistakes and unseen priority", () => {
  ctx.grade = 3;
  const options = {...ctx.defaultTopicOptions(),level:"2",count:5,shuffle:false,includeWrong:false};
  const eligible = ctx.topicCandidates(options,new Map());
  const [seen,missed] = eligible;
  const history = new Map([[seen.id,{done:true}], [missed.id,{wrong:1}]]);
  options.names = [...new Set(eligible.slice(2).map(q => q.topic))].slice(0,3);
  const set = ctx.topicQuestions(options,history);
  assert.equal(set.length,5);
  assert.equal(new Set(set.map(q => q.id)).size,5);
  assert.ok(set.every(q => q.answer != null && q.difficulty === 2 && !history.has(q.id)));
  assert.deepEqual(new Set(set.map(q => q.topic)),new Set(options.names));
  const all = {...options,names:[],count:1000};
  assert.equal(ctx.topicQuestions(all,history).length,eligible.length-1);
  assert.equal(ctx.topicQuestions(all,history).at(-1),seen);
  assert.equal(ctx.topicQuestions({...all,unseen:false,includeWrong:true},history)[1],missed);
});

test("challenge recommendations need sufficient practice and mastery", () => {
  assert.equal(ctx.mathChallengeLevel([{practiced:2,mastery:null}]),3);
  assert.equal(ctx.mathChallengeLevel([{practiced:9,mastery:100}]),3);
  assert.equal(ctx.mathChallengeLevel([{practiced:30,mastery:72}]),4);
  assert.equal(ctx.mathChallengeLevel([{practiced:20,mastery:90},{practiced:10,mastery:75}]),5);
});
