"use strict";
const {test,before}=require("node:test");
const assert=require("node:assert/strict");
const client="./dist/client/speed-chase/";
let keyRows,touchGuide,mountTouch,menu,controls,wordPicker,settings,report,results,mountHud,Game,stages;
before(async()=>{
  ({keyRows,touchGuide,mountTouch}=await import(client+"touch.js"));
  ({menu,controls,wordPicker,settings}=await import(client+"ui.js"));
  ({report,results}=await import(client+"records.js"));
  ({mountHud}=await import(client+"hud.js"));
  ({Game}=await import(client+"engine.js"));
  ({stages}=await import(client+"curriculum.js"));
});

const ascii=Array.from({length:95},(_,i)=>String.fromCharCode(32+i));
const entities={"&lt;":"<","&gt;":">","&amp;":"&","&quot;":'"',"&#39;":"'"};
const decode=s=>s.replace(/&(?:lt|gt|amp|quot|#39);/g,k=>entities[k]);
const text=html=>decode(html.replace(/<[^>]*>/g,""));
function buttons(html) {
  return Array.from(html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs),([,attrs,body])=>{
    const fields=Object.fromEntries(Array.from(attrs.matchAll(/([\w-]+)="([^"]*)"/g),([,k,v])=>[k,decode(v)]));
    return {char:fields["data-char"],layer:fields["data-layer"],action:fields["data-sc"],
      pressed:fields["aria-pressed"],label:text(body),type:fields.type};
  });
}
const command=(html,action)=>buttons(html).find(b=>b.action===action);

test("all 95 printable ASCII keys are reachable from every touch layout using the visible controls",()=>{
  const layouts=new Map();
  for(const [name,upper] of [["abc",false],["abc",true],["num",false],["sym",false]]) {
    const keys=buttons(keyRows(name,upper));
    layouts.set(upper?"upper":name,keys);
    const chars=keys.filter(k=>k.char);
    assert.ok(chars.length>=26);
    assert.equal(new Set(chars.map(k=>k.char)).size,chars.length);
    for(const k of chars) {
      assert.equal(k.type,"button");
      assert.equal(k.label,k.char===" "?"空格":k.char);
    }
    if(name==="abc")assert.equal(keys.find(k=>k.layer==="shift").pressed,String(upper));
  }
  for(const start of layouts.keys())for(const char of ascii){
    let layer=start==="upper"?"abc":start, upper=start==="upper";
    const trace=[start];
    for(;;) {
      const guide=touchGuide(char,layer,upper),keys=layouts.get(upper?"upper":layer);
      if (guide.char) {
        assert.equal(guide.char,char);
        assert.ok(keys.some(k=>k.char===char),char+" missing from "+trace.join(" → "));
        break;
      }
      const control=keys.find(k=>k.layer===guide.layer);
      assert.ok(control && guide.tip.includes(control.label),"missing guidance for "+char);
      trace.push(guide.layer);
      assert.ok(trace.length<=3,"layout loop "+trace.join(" → ")+" for "+char);
      if (guide.layer==="shift")upper=!upper;
      else {layer=guide.layer;upper=false;}
    }
  }
  assert.match(touchGuide("A","abc",false).tip,/大写/);
  assert.match(touchGuide("a","abc",true).tip,/小写/);
  assert.equal(touchGuide(null,"sym",false),null);
});

// Small stand-ins for the only DOM operations performed by the on-screen keys.
function classList(){
  const names=new Set();
  return {add:s=>names.add(s),remove:s=>names.delete(s),contains:s=>names.has(s),
    toggle:(s,on)=>on?names.add(s):names.delete(s)};
}
function touchPad(){
  return {
    phase:"ready",keys:[],
    set innerHTML(html){
      this.keys=buttons(html).map(dataset=>({dataset,classList:classList(),
        closest(selector){return selector==="button"?this:null;}}));
    },
    querySelectorAll(selector){
      assert.equal(selector,"[data-char]");
      return this.keys.filter(el=>el.dataset.char);
    },
    querySelector(selector){
      return this.keys.find(el=>el.dataset.layer && selector==='[data-layer="'+el.dataset.layer+'"]');
    },
    closest(selector){return selector.includes("[data-phase="+this.phase+"]")?this:null;},
    contains(el){return this.keys.includes(el);},
    active(){return this.keys.filter(el=>el.classList.contains("sc-on"));},
    find(key){return this.keys.find(el=>el.dataset.char===key||el.dataset.layer===key);},
    press(key) {
      const target=this.find(key);
      assert.ok(target,"no visible key "+key);
      let cancelled=false;
      this.onpointerdown({target,button:0,preventDefault(){cancelled=true;}});
      assert.ok(cancelled);
      this.onclick({target,detail:1});
    }
  };
}

test("a pointer press submits once, shift lasts one key, and neither navigation nor a pause types",()=>{
  const pad=touchPad(), entered=[];
  let changes=0;
  const guide=mountTouch(pad,key=>entered.push(key),()=>changes++);
  for (const char of ["A","b","7","{","'"," ","X","?","z"]) {
    for(let n=0;n<3;n++) {
      const tip=guide(char);
      assert.equal(pad.active().length,1);
      const {layer,char:key}=pad.active()[0].dataset;
      if (!tip) {
        assert.equal(key,char);
        pad.press(key);
        break;
      }
      assert.ok(layer);
      pad.press(layer);
    }
    assert.ok(pad.find("a")||!/[A-Z]/.test(char));
  }
  assert.ok(changes>0);
  assert.equal(entered.join(""),"Ab7{' X?z");
  guide("f");
  assert.equal(pad.active()[0].dataset.char,"f");
  assert.equal(guide(null),"");
  assert.equal(pad.active().length,0);
  pad.phase="paused";
  pad.press("f");
  pad.press("shift");
  assert.ok(pad.find("f"));
  pad.phase="play";
  pad.onpointerdown({target:pad.find("f"),button:2});
  pad.onclick({target:pad.find("j"),detail:0});
  assert.equal(entered.join(""),"Ab7{' X?zj");
});

// Exercise the HUD's real blind-spelling branch, including its choice to omit
// the physical keyboard entirely when a touch pad is present.
function touchHud(game) {
  const pad=touchPad(), caption={classList:classList()}, clue={};
  const line={querySelector:()=>({offsetTop:0,offsetHeight:20})};
  const parts={".sc-pad":pad,".sc-notice":caption,".sc-clue":clue,".sc-line i":{style:{}},
    ".sc-prompt":{firstChild:line,clientHeight:40},".sc-toast":{},meter:{},
    "[data-sc=say]":{},"[data-sc=keyboard]":{setAttribute(){}}};
  const root={
    querySelector(selector){return parts[selector]??null;},
    querySelectorAll(selector){
      if (selector===".sc-keys kbd") return [];
      assert.equal(selector,"[data-score]");
      return Array.from(this.innerHTML.matchAll(/data-score="([^"]+)"/g),([,score])=>({dataset:{score}}));
    }
  };
  const hud=mountHud(root,game,{inputMode:"touch",size:30,keyboard:true,sound:{play(){}}},
    ()=>{},key=>{game.input(key);hud.type();});
  assert.match(root.innerHTML,/class="sc-pad"/);
  assert.doesNotMatch(root.innerHTML,/class="sc-keys"/);
  hud.type(true);
  return {hud,pad,caption,line,clue};
}

test("blind prompts keep answers, next-key highlights and layout hints hidden until an explicit hint",()=>{
  for(const cue of ["zh","picture","listen"]){
    const game=new Game({mode:"practice",inputMode:"touch",cue,
      prompts:[{id:"entry",text:"Zebra",kind:"word",meaning:"斑马",image:"🦓"}]});
    const {hud,pad,caption,line,clue}=touchHud(game);
    const hidden=()=>{
      assert.equal(text(line.innerHTML),"·····");
      assert.equal(pad.active().length,0);
      assert.doesNotMatch(caption.textContent,/大写|小写|先点|⇧|Z/);
      assert.doesNotMatch(clue.innerHTML,/Zebra/);
    };
    hidden();
    pad.press("num");hidden();
    pad.press("abc");hidden();
    pad.press("x");hidden();
    assert.equal(game.typing.errors,1);
    game.hint();hud.type();
    assert.equal(text(line.innerHTML),"Zebra");
    assert.equal(pad.active()[0].dataset.layer,"shift");
    pad.press("shift");pad.press("Z");
    assert.equal(pad.active()[0].dataset.char,"e");
    hud.keyboard(false);hud.type();
    assert.equal(pad.active().length,0);
    for(const char of "ebra")pad.press(char);
    assert.equal(game.typing.completed,1);
    assert.equal(game.typing.attempts[0].hint,true);
    hud.keyboard(true);hud.type();hidden();
  }
});

test("the menu offers both input modes and the word picker launches all three course themes",()=>{
  for (const inputMode of ["touch","keyboard"]) {
    const p={inputMode,role:"police",map:"city",stage:1,lesson:1,padSize:"compact"};
    const label=inputMode==="touch"?"触屏键盘":"实体键盘";
    const html=menu({coins:17,bestWpm:20},p);
    assert.equal(command(html,"controls").label,label);
    assert.equal(command(html,"wordpick").label,"单词挑战");
    assert.match(html,inputMode==="touch"?/触屏最佳/:/实体键盘最佳/);
    const switcher=controls(p);
    assert.equal(command(switcher,"input:touch").pressed,String(inputMode==="touch"));
    assert.equal(command(switcher,"input:keyboard").pressed,String(inputMode==="keyboard"));
    assert.match(switcher,/value="compact" selected/);
    assert.ok(settings(p).includes('value="'+inputMode+'" selected'));
  }
  const themes=wordPicker();
  assert.match(themes,/60 秒.*5 个单词/);
  assert.equal(buttons(themes).length,3);
  for (const lesson of stages[2].lessons) {
    const item=command(themes,"words:"+lesson.id);
    assert.ok(item.label.includes(lesson.name));
    assert.ok(item.label.includes(lesson.prompts[0].text));
  }
});

test("reports and results distinguish touch keys from physical hand training, including legacy records",()=>{
  for(const inputMode of ["touch","keyboard",undefined]) {
    const touch=inputMode==="touch", mode=inputMode||"keyboard";
    const record={inputMode,day:"2026-12-13",mode:"chase",challenge:"words",map:"city",cue:"copy",
      active:20,elapsed:20,correct:30,errors:2,accuracy:93.8,wpm:18,stars:2,words:8,coins:0,peakWpm:21,cpm:90,maxCombo:17};
    const profile={inputMode,keys:{a:{correct:3,errors:1,ms:1000}},pairs:{},missed:{},lessons:{},
      stage:1,bestWpm:touch?18:42,history:[record]};
    const html=report(profile,"all");
    assert.equal(command(html,"scope:touch:all").pressed,String(touch));
    assert.equal(command(html,"scope:keyboard:all").pressed,String(!touch));
    assert.equal(command(html,"targeted:"+mode).label,touch?"触屏键盘专项练习":"实体键盘专项练习");
    assert.ok(html.includes("最佳 "+profile.bestWpm+" WPM"));
    assert.match(html,/单词挑战/);
    if(touch) {
      assert.match(html,/触屏按键准确率/);
      assert.doesNotMatch(html,/左手|右手|悬停/);
    } else assert.match(html,/左手 75%.*右手/);
    const summary=results({stats:record,status:profile,unlocked:[],points:0,xp:0},
      {keys:profile.keys,reason:"单词达标"},profile);
    assert.ok(text(summary).includes("单词挑战 · 城市街道 · "+(touch?"触屏键盘":"实体键盘")));
  }
});
