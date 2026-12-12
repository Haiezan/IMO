"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const client = "./dist/client/speed-chase/";

test("the route points to the first unfinished level and exposes only reached chapters", async () => {
  const {storyPanel,coursePanel} = await import(client+"ui.js");
  const state = {levels:{"1":2,"2":1,"3":3},lessons:{"1-1":2},stage:1};
  const html=storyPanel(state);
  assert.match(html,/进入第 4 关/);
  assert.match(html,/3 \/ 18 关 · 6 颗星/);
  assert.equal((html.match(/data-sc="chapter:/g)||[]).length,9);
  assert.match(html,/class="current" data-sc="chapter:3"/);
  assert.match(html,/data-sc="chapter:5"[^>]+disabled/);
  assert.match(html,/data-sc="level:5"[^>]+disabled/);
  const training=coursePanel(state,{},1,false);
  assert.match(training,/20 个字符/);
  assert.match(training,/data-sc="training:2"[^>]+disabled/);
  assert.match(training,/data-sc="lesson:1:1".*?aria-label="2 星"/);
});

test("period totals include earlier sessions while charts are bounded to the newest records", async () => {
  const {report, weakKeys} = await import(client+"records.js");
  const keys={b:{errors:5,correct:2,ms:2100},v:{errors:2,correct:5,ms:1400},f:{errors:0,correct:3,ms:300}};
  const s={keys,missed:{book:2},pairs:{},lessons:{},history:Array.from({length:200},()=>({
    day:"2026-12-12",mode:"training",map:"city",active:5,elapsed:10,correct:15,errors:0,accuracy:100,wpm:18,stars:2
  })),periods:{week:{since:"2026-12-07",runs:230,active:1200,elapsed:2300,correct:3450,errors:0}}};
  assert.deepEqual(weakKeys(keys),["b","v"]);
  const html=report(s);
  assert.match(html,/局数<b>230</);
  assert.match(html,/有效练习<b>20 分</);
  assert.equal((html.match(/<circle /g)||[]).length,64);
  assert.equal((html.match(/class="sc-history"/g)||[]).length,200);
  assert.match(html,/book × 2/);
});

test("textbook picker distinguishes volumes, scopes blind quizzes and respects disabled exercises", async () => {
  const {textbook,selection}=await import(client+"textbook.js");
  const data={books:["上册","下册"].map((volume,i)=>({id:"book"+i,grade:3,title:"英语",volume})),
    book:"book0",units:[{id:"a",title:"You & me"}],selected:["a"],disabled:[],
    items:[{unit:"a",id:"1",kind:"word",en:"cat",symbol:"🐈",available:["spell"]},
           {unit:"a",id:"2",kind:"word",en:"book",available:["spell"]},
           {unit:"b",id:"3",kind:"word",en:"apple",symbol:"🍎",available:["spell"]}]};
  assert.match(textbook(data),/英语 · 上册/);
  assert.match(textbook(data),/英语 · 下册/);
  assert.match(textbook(data),/You &amp; me/);
  const Original=globalThis.FormData;
  const count={},start={};
  const form={querySelectorAll:()=>[{value:"a"}],querySelector:q=>q===".sc-count"?count:start};
  try{
    globalThis.FormData=class { constructor(){return Object.entries({kind:"all",filter:"all",cue:"picture",duration:"0"});} };
    assert.deepEqual(selection(form,data).prompts.map(p=>p.text),["cat"]);
    assert.equal(start.disabled,false);
    data.disabled.push("picture");
    selection(form,data);
    assert.equal(start.disabled,true);
  }finally{globalThis.FormData=Original;}
});
