"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

test("local redemption saves the chosen sticker and a receipt for exactly ten stars",async()=>{
  const store=new Map(), shown=[];
  const context=vm.createContext({
    localStorage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)},
    navigator:{}, cloud:false, grade:3,page:"rewards",cacheKey:"student",drawingSticker:false,
    duelAudio:{unlock(){}},paintRewards(){},updateHeaderWallet(){},ownedStickers:()=>({}),
    localDrawKey:()=>"book",localDrawBook:()=>JSON.parse(store.get("book")||"{}"),
    stickerWallet:()=>({count:0,balance:10}),revealStickers:items=>shown.push(items),$:()=>null
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/sticker-draw.js"),"utf8"),context);
  await vm.runInContext('openSticker([{id:"otter",name:"伙伴",tier:"N"}],3,1,1,"basic","otter")',context);
  const book=JSON.parse(store.get("book"));
  assert.equal(book["draw:3:1"],"otter");
  assert.equal(book["drawbatch:3:1"].extra,0);
  assert.equal(shown[0][0].id,"otter");
});

test("collection counts all grade costs and finds the last account receipt after promotion",()=>{
  const book={"draw:2:1":"a","draw:2:2":"a","draw:3:1":"b",
    "drawbatch:2:1":{cards:["a","a"],extra:20},"drawbatch:3:1":{cards:["b"],extra:0}};
  const state={flightEarned:{2:11,3:3},revivalSpent:{2:2,3:1},drawBatches:book,
    draws:{"draw:2:1":"a","draw:2:2":"a","draw:3:1":"b"},
    drawTimes:{"draw:2:1":"2026-05-01T12:00:00Z","draw:3:1":"1700000000000000000"}};
  const context=vm.createContext({cloud:true,lan:true,state,accountWalletFrom:()=>({stars:80}),addEventListener(){}});
  for (const file of ["stickers.js","sticker-draw.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client",file),"utf8"),context);
  }
  const evaluate=script=>vm.runInContext(script,context);
  assert.equal(evaluate("stickerWallet(ownedStickers(),4).balance"),41);
  assert.equal(evaluate("stickerWallet(ownedStickers(),4).count"),0);
  assert.equal(evaluate("latestStickerBatch().level"),2);
  state.confirmedWallet={accountScope:true,stars:39};
  assert.equal(evaluate("stickerWallet(ownedStickers(),4).balance"),39);
});

