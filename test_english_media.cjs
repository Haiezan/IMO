"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");
const source = readFileSync(require("node:path").join(__dirname,"dist/client/english-media.js"),"utf8");

test("dialogue voices stay consistent across turns and respect offline mode",()=>{
  const script=readFileSync(require("node:path").join(__dirname,"dist/client/narration.js"),"utf8");
  let names=["Jenny","Guy","Sonia"];
  const hostNarration={voices:()=>names.map(name=>({name,lang:"en-US",provider:"home"}))};
  const narration=vm.runInNewContext(script+";narration",{
    window:{hostNarration},cacheKey:"demo",localStorage:{getItem:()=>null}
  });
  const cast={Janet:"female",Jiamin:"male",Xiaoling:"female"};
  const choose=(name,online=true)=>narration.dialogueVoice(name,cast,online)?.voice.name;
  assert.equal(choose("Jiamin"),"Guy");
  assert.equal(choose("Janet"),"Jenny");
  assert.equal(choose("Xiaoling"),"Sonia");
  assert.equal(choose("Janet",false),undefined);
  names=["Guy"];
  assert.equal(choose("Janet"),"Guy");
  assert.equal(choose("Narrator"),undefined);
});

function setup({voices=[], audioFails=false, hostFails=false, fallback=false, getUserMedia, recorder}={}) {
  const calls=[], document=new EventTarget(), window=new EventTarget();
  const windowSpeech=window.speechSynthesis={
    getVoices:()=>voices,cancel(){},speak(s){calls.push(s.voice.name);s.onend();}
  };
  window.MediaRecorder=recorder;
  const english=vm.runInNewContext(source+";englishMedia",{
    window, document, URL, Blob, AbortController, setTimeout, clearTimeout,
    navigator:{mediaDevices:{getUserMedia}},MediaRecorder:recorder,
    SpeechSynthesisUtterance: class {constructor(text) {this.text=text;}},
    Audio: class {
      constructor(src) {calls.push(src.startsWith("blob:")?"cached":src);}
      async play(){if(audioFails)throw Error();this.onended();}
      pause(){}
    },
    fetch:async(path,opts)=>{
      calls.push([path,JSON.parse(opts.body)]);
      if(hostFails) throw Error("offline");
      return {ok:true,headers:{get:()=>fallback?"offline":null},blob:()=>new Blob(["sound"])};
    }
  });
  return {calls,document,windowSpeech,english,media:english.create("sample")};
}

test("temporary offline audio never replaces a saved voice in the player cache",async()=>{
  const {media,calls}=setup({fallback:true});
  const labels=[];
  for(let i=0;i<2;i++)await media.play({en:"test"},1,value=>labels.push(value));
  assert.equal(calls.filter(Array.isArray).length,2);
  assert.match(labels.at(-1),/离线音色/);
  media.close();
});

test("exact media path and textbook audio take precedence",async()=>{
  const {calls,english,media}=setup();
  const audio="/api/english/media/gz-1a/hello.mp3";
  assert.equal(english.url(audio),true);
  for(const p of ["https://host"+audio,"/api/english/media/../a.wav","data:image/svg+xml,test",audio+"?x=1"])
    assert.equal(english.url(p),false);
  assert.equal(await media.play({en:"hello",audio}),true);
  assert.deepEqual(calls,[audio]);
  media.close();
});

test("dictation reads English, Chinese or both; stopping cancels the second voice",async()=>{
  const {media,calls}=setup({voices:[{lang:"en-US",name:"English",localService:true},
    {lang:"zh-CN",name:"Chinese",localService:true}]});
  const item={en:"lake",zh:"湖",audio:"/api/english/media/gz-1a/word.mp3"};
  assert.equal(await media.playDictation(item,"zh"),true);
  assert.equal(await media.playDictation(item,"en"),true);
  assert.equal(await media.playDictation(item,"both"),true);
  const job=media.playDictation(item,"both");
  setTimeout(()=>media.stop(),20);
  assert.equal(await job,false);
  assert.deepEqual(calls,["Chinese",item.audio,item.audio,"Chinese",item.audio]);
  await assert.rejects(()=>media.playDictation({en:"lake"},"zh"),/中文释义/);
  media.close();
});

test("automatic dictation reads three complete rounds in each language mode",async()=>{
  const voices=[{lang:"en-US",name:"EN",localService:true},{lang:"zh-CN",name:"ZH",localService:true}];
  await Promise.all(["en","zh","both"].map(async lang=>{
    const {media,calls}=setup({voices}), labels=[];
    const cycle=lang==="both"?["EN","ZH"]:[lang.toUpperCase()];
    assert.equal(await media.playDictation({en:"lake",zh:"湖"},lang,.94,x=>labels.push(x),true),true);
    assert.deepEqual(calls,[...cycle,...cycle,...cycle]);
    assert.deepEqual(labels.map(x=>x.split(" · ")[0]),[1,2,3].flatMap(i=>cycle.map(()=>"第 "+i+" / 3 遍")));
    media.close();
  }));
});

test("manual replay between rounds cancels remaining automatic repetitions",async()=>{
  const {media,calls}=setup({voices:[{lang:"en-US",name:"EN",localService:true}]});
  const item={en:"lake"};
  const auto=media.playDictation(item,"en",.94,()=>{},true);
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(await media.playDictation(item,"en",.72),true);
  assert.equal(await auto,false);
  assert.deepEqual(calls,["EN","EN"]);
  media.close();
});

test("unplayable source can use an explicitly local English voice only",async()=>{
  const {calls,media}=setup({audioFails:true,voices:[
    {name:"online",localService:false,lang:"en-US"},
    {name:"Chinese",localService:true,lang:"zh-CN"},
    {name:"local",localService:true,lang:"en-GB"}]});
  const audio="/api/english/media/book/hello.ogg";
  const labels=[];
  assert.equal(await media.play({en:"Hello",audio},.9,l=>labels.push(l)),true);
  assert.deepEqual(calls,[audio,"local"]);
  assert.deepEqual(labels,["教材音频","设备离线合成"]);
  media.close();
});

test("no implicit default voice, use same-origin offline speech and cache on repeat",async()=>{
  const {calls,media}=setup({voices:[{name:"online",lang:"en-US"}]});
  await media.play({en:"Hello"});
  await media.play({en:"Hello"},.7);
  assert.deepEqual(calls,[["/api/english/speech",{owner:"sample",text:"Hello"}],"cached","cached"]);
  media.close();
});

test("failed speech and cancelled utterance do not advance a reading sequence",async()=>{
  const offline=setup({hostFails:true});
  await assert.rejects(offline.media.play({en:"Good morning"}),/暂时无法播放/);
  offline.media.close();
  const {media,windowSpeech,calls}=setup({voices:[{name:"local",lang:"en",localService:true}]});
  windowSpeech.speak=()=>{};
  const pending=media.play({en:"test"});
  media.close();
  assert.equal(await pending,false);
  assert.equal(calls.length,0);
});

test("denied or late microphone permission never leaves a live capture",async()=>{
  let resolve,stopped=0;
  const denied=setup({recorder:class {},getUserMedia:async()=>{throw Error();}});
  await assert.rejects(denied.media.record({},{},"word"),/检查权限/);
  denied.media.close();
  const {media,calls}=setup({recorder:class {},getUserMedia:()=>new Promise(r=>resolve=r)});
  const pending=media.record({},{},"hello");
  media.close();
  resolve({getTracks:()=>[{stop(){stopped++;}}]});
  await pending;
  assert.equal(stopped,1);
  assert.equal(calls.length,0);
});

test("stopping a recording creates a local replay without sending audio",async()=>{
  let stopped=0;
  const {media,calls}=setup({
    getUserMedia:async()=>({getTracks:()=>[{stop(){stopped++;}}]}),
    recorder:class {
      start(){this.state="recording";}
      stop(){this.state="inactive";this.ondataavailable({data:new Blob(["test"])});this.onstop();}
    }
  });
  const audio={pause(){}},button={},output={querySelector:k=>k==="audio"?audio:{}};
  await media.record(output,button,"hello");
  await media.record(output,button,"hello");
  assert.equal(stopped,1);
  assert.match(audio.src,/^blob:/);
  assert.match(output.innerHTML,/确认发送给家庭主机/);
  assert.equal(calls.length,0);
  media.close();
});

test("transcript feedback respects punctuation, repeated words and order without scoring voice",()=>{
  const {english,media}=setup();
  assert.match(english.compare("What's your name?", "WHAT’S YOUR NAME"),/一致/);
  assert.equal(english.compare("Go, go home!", "Go home"),"没有听到 go");
  assert.match(english.compare("I can swim","I swim can"),/没有听到/);
  assert.match(english.compare("hello",""),/回放/);
  media.close();
});
