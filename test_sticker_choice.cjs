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

