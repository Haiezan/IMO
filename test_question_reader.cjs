"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

function reader({hostNarration, voices=[], preferences=new Map(), document, media, native=true}={}){
  const spoken=[], timers=new Map();
  const synth={getVoices:()=>voices,cancel(){},speak:u=>spoken.push(u)};
  const context=vm.createContext({
    window:{speechSynthesis:native?synth:null,hostNarration,SpeechSynthesisUtterance:class {constructor(text){this.text=text;}},addEventListener(){}},
    setTimeout:(callback,ms)=>{timers.set(callback,ms);return callback;},
    clearTimeout:id=>timers.delete(id),cacheKey:"student",localStorage:{
      getItem:key=>preferences.get(key)??null,setItem:(key,value)=>preferences.set(key,value),removeItem:key=>preferences.delete(key)
    },
    document:document??{querySelectorAll:()=>[]},AbortController,URL,...media
  });
  const scripts=["narration","question-reader","curriculum","basic-questions"];
  if(media)scripts.unshift("host-narration");
  for(const name of scripts){
    vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client",name+".js"),"utf8"),context);
  }
  return {run:code=>vm.runInContext(code,context),spoken,timers};
}

function familyHost(t){
  return {
    prime:t.mock.fn(),
    play:t.mock.fn(()=>({stop:t.mock.fn(),pause:t.mock.fn()})),
    voices:()=>[],loadVoices(){}
  };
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

test("a browser voice error hands only the unfinished question to the family host",t=>{
  const host=familyHost(t);
  const voices=["System A","System B"].map(name=>({lang:"en-US",name,voiceURI:name,localService:true}));
  voices.push({lang:"zh-CN",name:"Mandarin",voiceURI:"Mandarin",localService:true});
  const preferences=new Map([["student:voice:en-US","System B"],["student:host-voice:en-US","Host A"]]);
  const {run,spoken,timers}=reader({hostNarration:host,voices,preferences});
  const questions=run("questionReader");
  const error=t.mock.fn();
  questions.play(questions.prompt({subject:"en",text:"I read a ___ after dinner."}),error);
  assert.ok(host.prime.mock.callCount()>0,"unlock audio during the original play action");
  assert.equal(host.play.mock.callCount(),0);
  spoken[0].onend();
  const failed=spoken.at(-1);
  assert.equal(failed.text,"I read a");
  assert.equal(failed.voice.name,"System B");
  const lateEnd=failed.onend, lateError=failed.onerror;
  failed.onerror({error:"synthesis-failed"});
  assert.equal(host.play.mock.callCount(),1);
  const [remaining,options]=host.play.mock.calls[0].arguments;
  assert.deepEqual(Array.from(remaining,chunk=>chunk.text??chunk.pauseMs),["I read a",500,"after dinner."]);
  assert.equal(options.voiceFor("en-US"),"Host A");
  lateEnd();
  lateError({error:"canceled"});
  assert.equal(timers.size,0);
  assert.equal(spoken.length,2);
  assert.equal(host.play.mock.callCount(),1);
  options.done();
  assert.equal(error.mock.callCount(),0);
});

test("leaving a question cancels host playback and ignores stale completions after the next question starts",t=>{
  const host=familyHost(t);
  const voices=[{lang:"en-US",name:"English",voiceURI:"English",localService:true}];
  const {run,spoken}=reader({hostNarration:host,voices});
  const questions=run("questionReader");
  const error=t.mock.fn();
  questions.play([{lang:"en-US",text:"First."}],error);
  spoken[0].onerror({error:"synthesis-failed"});
  assert.equal(host.play.mock.callCount(),1);
  const {arguments:[,options],result:player}=host.play.mock.calls[0];
  questions.leave();
  assert.equal(player.stop.mock.callCount(),1);

  questions.play([{lang:"en-US",text:"Next."}],error);
  if(host.play.mock.callCount()===1){
    assert.equal(spoken.at(-1).text,"Next.");
    spoken.at(-1).onerror({error:"synthesis-failed"});
  }
  assert.equal(host.play.mock.callCount(),2);
  const current=host.play.mock.calls[1];
  options.error();
  options.done();
  assert.equal(error.mock.callCount(),0);
  assert.equal(player.stop.mock.callCount(),1);
  assert.equal(current.result.stop.mock.callCount(),0);
  current.arguments[1].error();
  assert.equal(error.mock.callCount(),1);
});

function questionPage(media,options={},question={id:"one",grade:1,text:"读题。"}){
  const elements=[];
  function element(tag){
    const item={tag,children:[],dataset:{},style:{},classList:{add(){}},
      showModal(){this.open=true;},close(){this.open=false;this.onclose?.();},focus(){},
      append(...nodes){this.children.push(...nodes);},prepend(...nodes){this.children.unshift(...nodes);},
      replaceChildren(...nodes){this.children=nodes;},setAttribute(name,value){this[name]=value;},
      querySelectorAll(selector){
        return this.children.filter(node=>node?.tag).flatMap(node=>{
          const matches=selector==="input" ? node.tag==="input" :
            selector===".voice-settings" && node.className==="voice-settings";
          return [...(matches?[node]:[]),...node.querySelectorAll(selector)];
        });
      }};
    elements.push(item);
    return item;
  }
  const panel=element();
  const document={createElement:element,getElementById:id=>id==="question-audio"?panel:null,
    querySelectorAll:selector=>panel.querySelectorAll(selector),querySelector:()=>elements.find(el=>el.role==="status")};
  const {run,spoken}=reader({document,media,...options});
  run("questionReader").mount(question,"practice",false);
  const status=elements.find(el=>el.role==="status");
  const trigger=elements.find(el=>el.className?.split(" ").includes("voice-trigger")),save=elements.find(el=>el.className==="voice-save");
  const settings=elements.find(el=>el.tag==="dialog");
  if(options.openPicker!==false)trigger.onclick();
  const group=lang=>elements.find(el=>el.dataset.voiceLang===lang);
  const preview=lang=>group(lang).children.find(row=>row.children[0].children[0].checked).children[1].onclick();
  function choose(input){
    input.onchange();
    save.onclick();
    trigger.onclick();
  }
  return {read:elements.find(el=>el.title==="朗读题目").onclick,
    preview:()=>preview("zh-CN"),spoken,status,run,choose,open:trigger.onclick,
    settings,chinese:group("zh-CN"),english:group("en-US"),previewEnglish:()=>preview("en-US")};
}

test("duplicate sources keep separate radios and unidentified device voices get a neutral icon",t=>{
  const host=familyHost(t);
  host.voices=lang=>lang==="zh-CN"?[{name:"慧慧",lang,provider:"home"}]:[];
  const voices=[
    {name:"Microsoft Huihui - Chinese (Simplified, PRC)",lang:"zh-CN",localService:true},
    {name:"Guy",lang:"en-US",localService:true}
  ];
  const page=questionPage(null,{hostNarration:host,voices},{id:"one",subject:"en",grade:1,text:"Hello."});
  const icons=page.chinese.children.map(row=>row.children[0].children[1].className);
  assert.deepEqual(icons,["voice-portrait","voice-wave"]);
  assert.equal(page.chinese.querySelectorAll("input").length,2);
  assert.equal(page.english.children[0].children[0].children[1].className,"voice-wave");
  assert.doesNotMatch(page.english.querySelectorAll("input")[0]["aria-label"],/男声|女声/);
});

test("a standalone browser reports a failed question read with a visible recovery action",()=>{
  const {read,spoken,status}=questionPage();
  read();
  spoken[0].onerror({error:"synthesis-failed"});
  assert.match(status.textContent,/音色|语音设置|浏览器设置/);
});

test("the read button primes real host narration during the tap and displays the host's response on failure",async t=>{
  const played=[];
  class Audio {
    play(){played.push(this.src);return Promise.resolve();}
    pause(){}
    load(){}
    removeAttribute(name){delete this[name];}
  }
  const message="家庭主机暂时无法合成语音。";
  const fetch=t.mock.fn(async()=>({ok:false,status:503,json:async()=>({error:message})}));
  const preferences=new Map([["student:voice:zh-CN","Device"]]);
  const {read,spoken,status}=questionPage({Audio,fetch},{preferences,openPicker:false});
  read();
  assert.equal(played.length,1);
  assert.match(played[0],/^data:audio\//);
  assert.equal(fetch.mock.callCount(),0);
  spoken[0].onerror({error:"synthesis-failed"});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(fetch.mock.callCount(),1);
  const [endpoint,request]=fetch.mock.calls[0].arguments;
  assert.equal(endpoint,"/api/narration");
  assert.equal(request.method,"POST");
  assert.equal(JSON.parse(request.body).chunks[0].text,"读题。");
  assert.equal(status.textContent,message);
});

const xiaoxiao="Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)";
const systemChinese={name:xiaoxiao,lang:"zh-CN",localService:true};
const systemEnglish={name:"English",lang:"en-US",localService:true};
const homeMandarin=["慧慧","瑶瑶"].map(name=>({lang:"zh-CN",name,provider:"home"}));
const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));

test("Azure and distinct home voices preview and read by name, keeping English and device voices selectable",async()=>{
  const requests=[],played=[];
  let audio;
  class Audio {
    constructor(){audio=this;}
    play(){played.push(this.src);return Promise.resolve();}
    pause(){}
    load(){}
    removeAttribute(name){delete this[name];}
  }
  const fetch=async(endpoint,request)=>{
    assert.equal(endpoint,"/api/narration");
    const data=JSON.parse(request.body);
    requests.push(data);
    if(data.action==="voices")return {ok:true,json:async()=>({voices:[{lang:"zh-CN",name:xiaoxiao,provider:"azure"},...homeMandarin]})};
    return {ok:true,blob:async()=>new Blob(["audio"],{type:"audio/wav"})};
  };
  const preferences=new Map([["student:voice:zh-CN",xiaoxiao],["student:host-voice:zh-CN","普通话（离线）"]]);
  const {run,read,preview,open,choose,chinese,spoken}=questionPage({Audio,fetch},{voices:[systemChinese,systemEnglish],preferences});
  open();
  await nextTurn();
  const [native,azure,huihui,yaoyao]=chinese.querySelectorAll("input");
  assert.equal(chinese.querySelectorAll("input").find(input=>input["aria-label"]===native["aria-label"]).checked,true);
  assert.equal(chinese.querySelectorAll("input").find(input=>input["aria-label"]===azure["aria-label"]).checked,false);
  assert.match(azure["aria-label"],/晓晓.*Azure/);
  choose(azure);
  assert.equal(chinese.querySelectorAll("input").find(input=>input["aria-label"]===azure["aria-label"]).checked,true);
  assert.equal(chinese.querySelectorAll("input").find(input=>input["aria-label"]===native["aria-label"]).checked,false);
  assert.equal(preferences.get("student:voice:zh-CN"),xiaoxiao);
  assert.equal(preferences.get("student:host-voice:zh-CN"),"普通话（离线）");
  read();
  assert.match(played[0],/^data:audio\//);
  await nextTurn();
  assert.deepEqual(requests.at(-1).chunks,[{lang:"zh-CN",text:"读题。",voice:xiaoxiao,rate:1}]);
  assert.match(played.at(-1),/^blob:/);
  assert.equal(spoken.length,0);
  audio.onended();

  choose(huihui);
  assert.equal(chinese.querySelectorAll("input").find(input=>input["aria-label"]===huihui["aria-label"]).checked,true);
  assert.equal(chinese.querySelectorAll("input").find(input=>input["aria-label"]===azure["aria-label"]).checked,false);
  preview();
  await nextTurn();
  assert.equal(requests.at(-1).chunks[0].voice,homeMandarin[0].name);
  assert.match(requests.at(-1).chunks[0].text,/我们一起/);
  audio.onended();
  choose(yaoyao);
  assert.equal(chinese.querySelectorAll("input").find(input=>input["aria-label"]===yaoyao["aria-label"]).checked,true);
  assert.equal(chinese.querySelectorAll("input").find(input=>input["aria-label"]===huihui["aria-label"]).checked,false);
  read();
  await nextTurn();
  assert.deepEqual(requests.at(-1).chunks,[{lang:"zh-CN",text:"读题。",voice:homeMandarin[1].name,rate:1}]);
  audio.onended();
  assert.equal(preferences.get("student:voice:zh-CN"),xiaoxiao);
  assert.equal(preferences.get("student:host-voice:zh-CN"),"普通话（离线）");

  const questions=run("questionReader");
  questions.play([{lang:"zh-CN",text:"听。"}, {lang:"en-US",text:"Hello."}],assert.fail);
  await nextTurn();
  assert.equal(requests.at(-1).chunks.length,1);
  assert.equal(requests.at(-1).chunks[0].voice,homeMandarin[1].name);
  audio.onended();
  assert.equal(spoken.length,1);
  assert.equal(spoken[0].voice.name,"English");
  spoken[0].onend();
  choose(native);
  assert.equal(chinese.querySelectorAll("input").find(input=>input["aria-label"]===native["aria-label"]).checked,true);
  read();
  assert.equal(spoken.at(-1).voice.name,xiaoxiao);
  assert.equal(requests.filter(r=>r.action==="speak").length,4);
});

test("a saved Azure selection waits for inventory and respects stop and account changes",async t=>{
  const host=familyHost(t);
  const preferences=new Map([["student:host-voice:zh-CN:provider","azure"],["other:voice:zh-CN",xiaoxiao]]);
  let finish,inventory=[];
  const pending=new Promise(resolve=>{finish=resolve;});
  host.voices=()=>inventory;
  host.loadVoices=()=>pending;
  const {run,read,spoken}=questionPage(null,{hostNarration:host,voices:[systemChinese],preferences});
  read();
  assert.ok(host.prime.mock.callCount()>0);
  run("questionReader.leave()");
  read();
  run('cacheKey="other"');
  inventory=[{lang:"zh-CN",name:xiaoxiao,provider:"azure"}];
  finish();
  await nextTurn();
  assert.equal(host.play.mock.callCount(),0);
  assert.equal(spoken.length,0);
  read();
  assert.equal(spoken.length,1);
  run('cacheKey="student"');
  read();
  assert.equal(host.play.mock.callCount(),1);
  assert.equal(host.play.mock.calls[0].arguments[1].voiceFor("zh-CN"),xiaoxiao);
});

test("a saved Azure choice does not silently switch to the Edge voice of the same name",async t=>{
  const host=familyHost(t);
  host.voices=()=>[{lang:"zh-CN",name:xiaoxiao}];
  const preferences=new Map([["student:host-voice:zh-CN:provider","azure"]]);
  const {open,choose,chinese,read,spoken}=questionPage(null,{hostNarration:host,voices:[systemChinese],preferences});
  open();
  const inputs=chinese.querySelectorAll("input");
  assert.equal(inputs.length,2);
  assert.equal(inputs[0].checked,true);
  assert.equal(inputs[1].checked,false);
  read();
  await nextTurn();
  assert.equal(spoken[0].voice.name,xiaoxiao);
  assert.equal(host.play.mock.callCount(),0);
});

test("host-only browsers retain offline choices and can pick Azure or an individual home voice",t=>{
  const host=familyHost(t);
  const offline="普通话（离线）";
  host.voices=()=>[{lang:"zh-CN",name:xiaoxiao,provider:"azure"},{lang:"zh-CN",name:offline},...homeMandarin];
  const preferences=new Map([["student:host-voice:zh-CN",offline],["student:host-voice:en-US","My English voice"]]);
  const {choose,chinese,read,preview,spoken}=questionPage(null,{hostNarration:host,native:false,preferences});
  const [azure,old,huihui,yaoyao]=chinese.querySelectorAll("input");
  assert.equal(old.checked,true);
  read();
  assert.equal(host.play.mock.calls[0].arguments[1].voiceFor("zh-CN"),offline);
  choose(azure);
  read();
  assert.equal(host.play.mock.calls[1].arguments[1].voiceFor("zh-CN"),xiaoxiao);
  assert.equal(preferences.get("student:host-voice:zh-CN"),xiaoxiao);
  choose(huihui);
  preview();
  assert.equal(host.play.mock.calls[2].arguments[1].voiceFor("zh-CN"),homeMandarin[0].name);
  choose(yaoyao);
  read();
  const playback=host.play.mock.calls[3].arguments[1];
  assert.equal(playback.voiceFor("zh-CN"),homeMandarin[1].name);
  assert.equal(playback.voiceFor("en-US"),"My English voice");
  assert.equal(spoken.length,0);
});

test("a saved home voice survives a missing home endpoint without selecting a different voice",async t=>{
  const host=familyHost(t);
  let inventory=homeMandarin;
  host.voices=()=>inventory;
  const preferences=new Map([["student:host-voice:zh-CN","普通话（离线）"]]);
  const options={hostNarration:host,voices:[systemChinese],preferences};
  const first=questionPage(null,options);
  const selected=first.chinese.querySelectorAll("input").find(input=>input.value===homeMandarin[1].name);
  first.choose(selected);
  inventory=[homeMandarin[0]];
  const second=questionPage(null,options);
  second.read();
  await nextTurn();
  assert.equal(second.spoken[0].voice,systemChinese);
  assert.equal(host.play.mock.callCount(),0);
  inventory=homeMandarin;
  const third=questionPage(null,options);
  assert.deepEqual(third.chinese.querySelectorAll("input").filter(input=>input.checked).map(input=>input.value),[homeMandarin[1].name]);
  third.read();
  assert.equal(host.play.mock.calls[0].arguments[1].voiceFor("zh-CN"),homeMandarin[1].name);
});

test("the first Mandarin read and the picker default to the advertised Xiaoxiao without saving a new preference",async t=>{
  const offline={lang:"zh-CN",name:"普通话（离线）"};
  for(const native of [true,false]){
    for(const voice of [
      {lang:"zh-CN",name:"晓晓",provider:"home"}, {lang:"zh-CN",name:xiaoxiao,provider:"azure"},
      {lang:"zh-CN",name:"zh-CN-XiaoxiaoNeural",provider:"edge"}
    ]){
      const host=familyHost(t), preferences=new Map();
      let inventory=[];
      host.voices=()=>inventory;
      host.loadVoices=refresh=>Promise.resolve().then(()=>{inventory=[offline,...homeMandarin,voice];refresh();});
      const {open,choose,chinese,read,preview,spoken}=questionPage(null,{hostNarration:host,voices:[systemChinese],preferences,native});
      read();
      assert.equal(host.play.mock.callCount(),0);
      await nextTurn();
      assert.equal(host.play.mock.calls[0].arguments[1].voiceFor("zh-CN"),voice.name);
      open();
      await nextTurn();
      const checked=chinese.querySelectorAll("input").filter(input=>input.checked);
      assert.equal(checked.length,1);
      assert.match(checked[0]["aria-label"],/晓晓/);
      preview();
      assert.equal(host.play.mock.calls[1].arguments[1].voiceFor("zh-CN"),voice.name);
      assert.equal(spoken.length,0);
      assert.equal(preferences.size,0);
    }
  }
});

test("previously chosen Huihui and Yaoyao keep their voice after the display names change",t=>{
  for(const native of [true,false]){
    for(const voice of homeMandarin){
      const host=familyHost(t);
      const oldName=voice.name+"（家庭电脑）";
      const preferences=new Map(native?[["student:host-voice:zh-CN:provider","home:"+oldName]]:[["student:host-voice:zh-CN",oldName]]);
      host.voices=()=>[{lang:"zh-CN",name:"晓晓",provider:"home"},...homeMandarin];
      const {chinese,read}=questionPage(null,{hostNarration:host,voices:[systemChinese],preferences,native});
      const selected=chinese.querySelectorAll("input").filter(input=>input.checked);
      assert.equal(selected.length,1);
      assert.ok(selected[0]["aria-label"].startsWith(voice.name+" · "));
      read();
      assert.equal(host.play.mock.calls[0].arguments[1].voiceFor("zh-CN"),voice.name);
      // During a rolling upgrade the same short captions still send the old server's exact ID.
      host.voices=()=>[{...voice,name:oldName}];
      const oldServer=questionPage(null,{hostNarration:host,preferences,native});
      assert.ok(oldServer.chinese.querySelectorAll("input").find(input=>input.checked)["aria-label"].startsWith(voice.name+" · "));
      oldServer.preview();
      assert.equal(host.play.mock.calls[1].arguments[1].voiceFor("zh-CN"),oldName);
    }
  }
});

test("Edge's localized Xiaoxiao stays distinct from the host, without relabeling dialect or multilingual voices",t=>{
  const standard={lang:"zh-CN",name:"Microsoft 晓晓 Online (Natural) - Chinese (Mandarin, Simplified)",voiceURI:"saved-device"};
  const shaanxi={lang:"zh-CN-shaanxi",name:"Microsoft 晓晓 Online (Natural) - Chinese (Zhongyuan Mandarin, Shaanxi)",voiceURI:"shaanxi"};
  const multilingual={lang:"zh-CN",name:"Microsoft XiaoxiaoMultilingualNeural",voiceURI:"multilingual"};
  const voices=[shaanxi,multilingual,systemChinese,standard];
  const host=familyHost(t);
  host.voices=()=>[{lang:"zh-CN",name:"晓晓（多语言）",provider:"home"},{lang:"zh-CN",name:"晓晓",provider:"home"}];
  const preferences=new Map([["student:voice:zh-CN",standard.voiceURI]]);
  const {chinese,read,spoken}=questionPage(null,{hostNarration:host,voices,preferences});
  const captions=chinese.querySelectorAll("input").map(input=>input["aria-label"]);
  assert.equal(captions.length,5);
  assert.equal(new Set(captions).size,5);
  for(const name of ["晓晓","晓晓（多语言）","XiaoxiaoMultilingual"]) assert.ok(captions.some(c=>c.startsWith(name+" · ")));
  assert.ok(captions.some(name=>name.includes("Shaanxi")));
  assert.match(chinese.querySelectorAll("input").find(input=>input.checked)["aria-label"],/晓晓.*浏览器/);
  read();
  assert.equal(spoken[0].voice,standard);
  const fresh=questionPage(null,{hostNarration:host,voices});
  assert.match(fresh.chinese.querySelectorAll("input").find(input=>input.checked)["aria-label"],/晓晓.*家庭主机/);
  fresh.read();
  assert.equal(host.play.mock.calls[0].arguments[1].voiceFor("zh-CN"),"晓晓");
});

test("English previews, mixed fill-in questions and dictation use the chosen voice with or without Web Speech",async()=>{
  const names=["Jenny","Guy","Sonia"];
  const deviceJenny={name:"Microsoft Jenny Online (Natural) - English (United States)",lang:"en-US",voiceURI:"native-jenny"};
  const inventory=[{lang:"zh-CN",name:"晓晓",provider:"home"},{lang:"en-US",name:"美式英语（离线）"},
    ...names.map(name=>({lang:"en-US",name,provider:"home"}))];
  for(const native of [true,false]){
    const requests=[];
    let audio;
    class Audio {
      constructor(){audio=this;}
      play(){this.paused=false;return Promise.resolve();}
      pause(){this.paused=true;}
      load(){}
      removeAttribute(name){delete this[name];}
    }
    const fetch=async(endpoint,{body,signal})=>{
      const data=JSON.parse(body);
      if(data.action==="voices")return {ok:true,json:async()=>({voices:inventory})};
      requests.push({chunks:data.chunks,signal});
      return {ok:true,blob:async()=>new Blob(["audio"],{type:"audio/wav"})};
    };
    const preferences=new Map();
    const q={id:"gap",grade:3,subject:"en",text:"I read a ___ after dinner."};
    const page=questionPage({Audio,fetch},{native,voices:[systemChinese,deviceJenny],preferences},q);
    page.open();
    await nextTurn();
    const buttons=page.english.querySelectorAll("input");
    assert.equal(buttons.find(input=>input.checked).value,native?"native-jenny":"美式英语（离线）");
    for (const name of names) assert.match(buttons.find(input=>input.value===name)["aria-label"], /英语.*声.*微软在线/);
    page.previewEnglish();
    await nextTurn();
    if(native){
      assert.equal(page.spoken.at(-1).voice,deviceJenny);
      page.spoken.at(-1).onend();
    }else{
      assert.equal(requests.at(-1).chunks[0].voice,"美式英语（离线）");
      audio.onended();
    }
    assert.equal(preferences.size,0);
    for(const name of names){
      page.choose(buttons.find(input=>input.value===name));
      page.previewEnglish();
      await nextTurn();
      const {chunks}=requests.at(-1);
      assert.ok(chunks.every(chunk=>chunk.lang==="en-US" && chunk.voice===name));
      assert.match(chunks[0].text,/Let's read/);
      audio.onended();
    }
    const saved=Array.from(preferences.keys());
    assert.ok(saved.every(key=>key.includes("en-US")));
    page.read();
    await nextTurn();
    const {chunks,signal}=requests.at(-1);
    assert.deepEqual(chunks.map(c=>c.pauseMs??[c.lang,c.voice,c.text]),[
      ["zh-CN","晓晓","听句子，停顿处需要填词。"],["en-US","Sonia","I read a"],500,["en-US","Sonia","after dinner."]]);
    const narration=page.run("narration"), questions=page.run("questionReader");
    narration.pause("question",true);
    assert.equal(audio.paused,true);
    narration.pause("question",false);
    assert.equal(audio.paused,false);
    const staleEnd=audio.onended;
    questions.leave();
    assert.equal(signal.aborted,true);
    assert.equal(audio.src,undefined);
    const count=requests.length;
    staleEnd();
    await nextTurn();
    assert.equal(requests.length,count);
    questions.play([questions.listeningWord({word:"sun"})],assert.fail);
    await nextTurn();
    assert.ok(requests.at(-1).chunks.every(c=>c.lang==="en-US" && c.voice==="Sonia"));
    assert.match(requests.at(-1).chunks[0].text,/sun/i);
    audio.onended();
  }
});
