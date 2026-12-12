const {test,before}=require("node:test");
const assert=require("node:assert/strict");
let Game, matchPace, ghostAt, itemNames, printable, keyInfo, rows, stages, levels, goalFor, settingsFor, normalizeText;
before(async()=>{
  ({Game,matchPace,ghostAt,itemNames}=await import("./dist/client/speed-chase/engine.js"));
  ({printable,keyInfo,rows}=await import("./dist/client/speed-chase/typing.js"));
  ({stages,levels,goalFor,settingsFor,normalizeText}=await import("./dist/client/speed-chase/curriculum.js"));
});
function practice(options={}) {
  return new Game({mode:"practice",seed:78,duration:0,items:false,obstacles:false,...options});
}
function type(g,n,interval=.2) {
  for(let i=0;i<n && !g.done;i++) {
    assert.equal(g.input(g.typing.expected),true);
    g.step(interval);
  }
}
function run(options,hz=60,keysPerSec=3) {
  const g=new Game({seed:321,...options});
  let hits=0;
  for(let i=0;i<hz*200 && !g.done;i++) {
    if (i*keysPerSec>=hits*hz) {
      g.input(g.typing.expected);
      hits++;
    }
    g.step(1/hz);
  }
  assert.ok(g.done);
  return g;
}

test("physical key map covers printable ASCII, both Shift sides and the thumbs",()=>{
  for(let i=32;i<=126;i++) {
    const char=String.fromCharCode(i), key=keyInfo(char);
    assert.ok(key.key && rows.some(row=>row.includes(key.key)),char);
    assert.ok(key.finger);
  }
  assert.equal(keyInfo("F").finger,"左手食指 + 右 Shift");
  assert.equal(keyInfo("J").finger,"右手食指 + 左 Shift");
  assert.equal(keyInfo("%").hand,"left");
  assert.equal(keyInfo("^").hand,"right");
  assert.equal(keyInfo(" ").hand,"both");
  assert.equal(keyInfo("?").key,"/");
  assert.equal(normalizeText("  “I'm  fine! ” " ),'"I\'m fine! "');
});

test("repeated, composing, modified, paste and non-character input never move the cursor",()=>{
  const g=practice({range:"a"});
  for (const options of [{ctrlKey:true},{repeat:true},{metaKey:true},{altKey:true},{isComposing:true},{keyCode:229},{type:"paste"},{type:"keyup"}])
    assert.equal(g.input({key:"a",...options}),null);
  for (const invalid of ["aaa","Enter","\n","\b","中","",null,undefined]) assert.equal(g.input(invalid),null);
  assert.equal(printable({type:"keydown",key:"A",shiftKey:true}),"A");
  assert.equal(g.typing.correct+g.typing.errors,0);
  assert.equal(g.input("A"),false);
  assert.equal(g.typing.index,0);
  assert.equal(g.input("a"),true);
});

test("speed, accuracy, words, keys, pairs and time use one clock and preserve retries",()=>{
  const g=practice({prompts:[{text:"A cat!",kind:"sentence"}]});
  for (const key of ["A"," ","c","e","a","t","!"]) {
    g.step(.5);
    g.input(key);
  }
  assert.equal(g.typing.completed,1);
  assert.equal(g.typing.words,2);
  assert.equal(g.typing.maxCombo,3);
  assert.equal(g.typing.combo,3);
  assert.deepEqual(g.typing.keys.a,{correct:1,errors:1,ms:1000});
  assert.deepEqual(g.typing.pairs.ca,{correct:1,errors:1,ms:1000});
  assert.equal(g.typing.missed.cat,1);
  g.pause();
  g.step(45);
  assert.equal(g.input("A"),null);
  assert.equal(g.elapsed,3.5);
  g.resume();
  g.step(8.5);
  const r=g.result();
  assert.equal(r.elapsed,12);
  assert.equal(r.active,3.5);
  assert.equal(r.wpm,6);
  assert.equal(r.cpm,30);
  assert.equal(r.accuracy,85.7);
  assert.equal(r.peakWpm,14.4);
  g.input("A");
  assert.equal(g.typing.active,6.5);
  g.finish();
  assert.ok(g.won);
  assert.equal(g.input(" "),null);
  const state=g.result();
  g.step(1);
  assert.deepEqual(g.result(),state);
});

test("blind spelling keeps first attempts, never inflates keyboard errors or erases hints",()=>{
  const g=practice({prompts:[{text:"cat",id:"w1",kind:"word"}],cue:"zh"});
  g.input("b");
  g.hint();
  type(g,6,.5);
  assert.equal(g.typing.errors,1);
  assert.equal(g.typing.missed.cat,1);
  assert.equal(Object.keys(g.typing.keys).length,0);
  assert.equal(Object.keys(g.typing.pairs).length,0);
  assert.deepEqual(g.result().attempts,[{id:"w1",answer:"bat",hint:true,ms:1000}]);
  assert.equal(g.typing.hinted,false);
});

test("every lesson and story is reachable, includes typeable text and has a deterministic seed",()=>{
  assert.equal(stages.length,9);
  for(const stage of stages) {
    assert.equal(stage.lessons.length,3);
    for(const lesson of stage.lessons) {
      const a=practice({stage:stage.id,lesson:lesson.id}), b=practice({stage:stage.id,lesson:lesson.id});
      for(let i=0;i<12;i++) {
        const text=a.typing.prompt.text;
        assert.equal(text,b.typing.prompt.text);
        assert.match(text,/^[ -~]+$/);
        type(a,text.length);type(b,text.length);
      }
    }
  }
  assert.equal(levels.length,18);
  assert.equal(new Set(levels.map(l=>l.map)).size,6);
  assert.equal(new Set(levels.map(l=>l.chapter)).size,9);
  for(const level of levels) {
    const g=run({mode:"story",level:level.level},60,5);
    assert.equal(g.config.role,level.role);
    assert.equal(g.config.map,level.map);
    assert.ok(g.won,level.name);
  }
  assert.equal(settingsFor({mode:"story",level:18}).challenge,"boss");
});

test("weak characters increase in frequency while single-hand and custom exercises stay in scope",()=>{
  const weighted=practice({range:"abcd",weak:"b"});
  type(weighted,400);
  assert.ok(weighted.typing.keys.b.correct>weighted.typing.keys.a.correct*1.8);
  for(const [challenge,pattern] of [["left",/^[qwertasdfgzxcvb]+$/],["right",/^[yuiophjklnm]+$/],["weak",/^[bv]+$/]]) {
    const g=practice({challenge,weak:"bv"});
    for(let i=0;i<10;i++) {
      assert.match(g.typing.prompt.text,pattern);
      type(g,8);
    }
  }
  const custom=practice({range:"a",prompts:[{text:"Hello!"}]});
  assert.equal(custom.typing.prompt.text,"Hello!");
  const review=practice({prompts:[{text:"tea"},{text:"milk",due:true},{text:"soda"}]});
  assert.equal(review.typing.prompt.text,"milk");
  const mixed=practice({stage:9,lesson:3});
  const {text,englishFrom}=mixed.typing.prompt;
  type(mixed,text.length);
  assert.equal(mixed.typing.words,text.slice(englishFrom).match(/[a-z]+/ig).length);
});

test("fixed steps preserve chase timing across 30, 60 and 144 Hz; an input never teleports an actor",()=>{
  const slow=run({mode:"chase"},30,2);
  assert.ok(slow.won && slow.elapsed>=12 && slow.elapsed<=25 && slow.typing.correct>=20);
  assert.deepEqual(slow.result(),run({mode:"chase"},60,2).result());
  assert.deepEqual(slow.result(),run({mode:"chase"},144,2).result());
  const g=practice();
  assert.equal(g.player.pos,0);
  g.input(g.typing.expected);
  assert.equal(g.player.pos,0);
  g.step(1/60);
  assert.ok(g.player.speed>0 && g.player.speed<.1);
  type(g,12);
  assert.ok(g.player.speed>3);
  g.step(7);
  assert.equal(g.player.speed,0);
  assert.equal(g.player.action,"idle");
});

test("chase and escape have both win and loss paths, including final poses",()=>{
  for (const mode of ["chase","escape"]) {
    const lost=new Game({mode});
    lost.step(65);
    assert.equal(lost.won,false);
    assert.equal(lost.done,true);
    assert.equal(lost.player.action,"defeat");
    const won=run({mode});
    assert.equal(won.won,true);
    assert.equal(won.player.action,mode==="chase"?"capture":"celebrate");
    assert.equal(won.opponents[0].action,"defeat");
  }
});

test("smart opponents assess history once; fixed opponents have the same trajectory for different players",()=>{
  const slowHistory=[{elapsed:20,wpm:5,accuracy:80,won:false}];
  const fastHistory=[{elapsed:20,wpm:80,accuracy:99,won:true}];
  assert.ok(matchPace({stage:3,history:fastHistory})>matchPace({stage:3,history:slowHistory}));
  const paces=[1,2,3,4,5,6].map(difficulty=>matchPace({difficulty,stage:3,history:slowHistory}));
  assert.equal(new Set(paces).size,6);
  const a=new Game({mode:"chase",seed:8,difficulty:3,history:slowHistory,items:false});
  const b=new Game({mode:"chase",seed:8,difficulty:3,history:fastHistory,items:false});
  type(a,20);
  b.step(4);
  assert.equal(a.opponents[0].pos,b.opponents[0].pos);
  assert.ok(a.player.pos>b.player.pos);
});

test("training requires both volume and accuracy; placement is timed and practice can be unlimited",()=>{
  const g=new Game({mode:"training"});
  for(let i=0;i<6;i++) g.input("x");
  type(g,goalFor(1),.5);
  assert.equal(g.done,false);
  type(g,4,.5);
  assert.ok(g.done && g.won);
  const placement=run({mode:"test",duration:120});
  assert.equal(placement.elapsed,30);
  assert.ok(Object.keys(placement.typing.keys).length>9);
  const free=practice();
  free.step(600);
  assert.equal(free.done,false);
  assert.equal(free.remaining,null);
});

test("special challenges enforce accuracy, combos, time, personal record and role",()=>{
  const clean=new Game({challenge:"clean"});
  clean.input("!");
  assert.ok(clean.done && !clean.won);
  const combo=run({challenge:"combo"});
  assert.equal(combo.typing.combo,20);
  const timed=new Game({challenge:"timed",duration:120});
  assert.equal(timed.remaining,30);
  const extreme=new Game({challenge:"extreme"});
  assert.ok(extreme.fleeing);
  assert.equal(extreme.gap,8);
  assert.equal(run({challenge:"record",bestWpm:100}).won,false);
  assert.equal(run({challenge:"record",bestWpm:10}).won,true);
});

test("story escape checks the chapter's word and sentence goals as well as distance",()=>{
  for (const [level,label] of [[6,"单词"],[8,"单词"],[10,"短语"],[12,"句子"]]) {
    const g=new Game({mode:"story",level});
    assert.ok(g.quotaLabel.includes(label));
    g.player.pos=g.distance;
    g.step(1/60);
    assert.equal(g.won,false);
    assert.match(g.reason,/传递任务/);
    const success=run({mode:"story",level});
    assert.ok(success.won && success.quotaProgress>=success.config.quota);
  }
});

test("the introductory word chase uses only the chosen theme, prioritizes weak keys and avoids duplicate targets",()=>{
  for (const lesson of [1,2,3]) {
    const g=new Game({challenge:"words",lesson,role:"thief",stage:9,difficulty:6,
      inputMode:"touch",cue:"zh",range:"x",prompts:[{text:"override"}],book:"previous"});
    assert.equal(g.config.stage,3);
    assert.equal(g.config.inputMode,"touch");
    assert.equal(g.config.difficulty,1);
    assert.equal(g.config.book,"");
    assert.equal(g.mode,"chase");
    assert.equal(g.player.role,"police");
    assert.equal(g.typing.blind,false);
    assert.equal(g.remaining,60);
    assert.equal(g.objects.length,0);
    const seen=new Set();
    for (let i=0;i<5;i++) {
      const q=g.typing.prompt;
      assert.ok(stages[2].lessons[lesson-1].prompts.includes(q));
      assert.ok(q.meaning);
      assert.match(q.text,/^[a-z]{2,5}$/);
      seen.add(q.text);
      type(g,q.text.length,0);
    }
    assert.equal(seen.size,5);
  }
  const earlyHits=weak=>{
    let hits=0;
    for (let seed=1;seed<=128;seed++) {
      const g=new Game({challenge:"words",lesson:1,weak,seed});
      for (let i=0;i<5;i++) {
        const word=g.typing.prompt.text;
        if (word==="ox") hits++;
        type(g,word.length,0);
      }
    }
    return hits;
  };
  assert.ok(earlyHits("X")>earlyHits(""));
});

test("the word chase needs both five words and a capture; slow and fast typists can both win",()=>{
  const g=new Game({challenge:"words",seed:7});
  while (g.typing.words<4) type(g,1,1.5);
  assert.equal(g.done,false);
  assert.match(g.quotaLabel,/4\/5/);
  assert.ok(g.gap>.85 && g.gap<3);
  g.step(60);
  assert.ok(g.done && !g.won);
  assert.match(g.reason,/还差 1 个单词/);
  const early=new Game({challenge:"words",seed:7});
  while (early.typing.words<5) type(early,1,.1);
  assert.equal(early.done,false);
  assert.ok(early.gap>.85);
  early.step(60);
  assert.ok(early.done && !early.won);
  for (const lesson of [1,2,3]) {
    for (const speed of [.5,1,4,10]) {
      const game=run({challenge:"words",lesson},60,speed);
      assert.ok(game.won && game.typing.words>=5 && game.gap<=.85);
      assert.equal(game.player.action,"capture");
    }
  }
});

test("touch characters and physical key events give identical word chase results",()=>{
  const options={challenge:"words",lesson:2,seed:42};
  const touch=new Game({...options,inputMode:"touch"}), physical=new Game(options);
  for (let i=0;i<100 && !touch.done;i++) {
    const key=i===2 ? "z" : touch.typing.expected;
    assert.equal(touch.input(key),physical.input({type:"keydown",key}));
    touch.step(.75);
    physical.step(.75);
  }
  assert.ok(touch.won && physical.won);
  assert.equal(touch.typing.errors,1);
  assert.deepEqual(touch.result(),physical.result());
});

test("magnet and hints apply to the current run; snow changes acceleration but not score",()=>{
  const dry=practice(), snow=practice({weather:"snow"});
  type(dry,1,.1);type(snow,1,.1);
  assert.ok(snow.player.speed<dry.player.speed);
  assert.equal(snow.typing.wpm,dry.typing.wpm);
  const magnet=practice();
  magnet.spawn("coin","coin",8,.65);
  magnet.step(.1);
  assert.equal(magnet.coins,0);
  magnet.pickup("magnet");
  magnet.step(.1);
  assert.equal(magnet.coins,1);
  magnet.pickup("hint");
  assert.ok(magnet.drain().at(-1).label.includes(magnet.typing.expected));
});

test("milestones, boosts and all items modify the simulation without generating typing credit",()=>{
  const g=practice({duration:60});
  type(g,100,.15);
  const events=g.drain();
  assert.deepEqual(events.filter(e=>e.type==="combo").map(e=>e.label),["Good","Great","Excellent","Amazing","Perfect"]);
  assert.ok(events.some(e=>e.type==="sprint"));
  assert.ok(g.player.sprint);
  assert.equal(g.drain().length,0);
  const before=g.result();
  for(const kind of Object.keys(itemNames)) g.pickup(kind);
  for(const effect of ["shoes","board","magnet","slow"]) assert.ok(g.effects[effect]>g.elapsed);
  assert.ok(g.shield && g.typing.hinted);
  assert.equal(g.energy,40);
  assert.equal(g.limit,65);
  assert.equal(g.typing.correct,before.correct);
  assert.equal(g.typing.wpm,before.wpm);
});

test("a route warns in advance, consumes a shield once and recycles a bounded set of objects",()=>{
  for(const [kind,expected] of [["barrier","dodge"],["ice","dodge"],["log","shield"],["moving","stumble"]]) {
    const g=practice({stage:7});
    type(g,10);
    g.objects.push({kind,type:"obstacle",pos:g.player.pos+5,lane:0,cleared:false});
    g.step(.05);
    assert.equal(g.warning.kind,kind);
    if (expected==="dodge") type(g,3,.05);
    if (expected==="shield") g.pickup("shield");
    g.step(.4);
    assert.equal(g.shield,false);
    assert.ok(g.drain().some(e=>e.type===expected),kind+" "+expected);
    assert.equal(g.warning,null);
    if(expected==="dodge") assert.equal(g.player.action,kind==="ice"?"slide":"jump");
  }
  const g=practice({items:true,obstacles:true});
  type(g,900);
  assert.ok(g.objects.length<30);
  assert.ok(g.coins>10);
});

test("all race lengths support three AI and an interpolated replay; ranking reflects actual finish order",()=>{
  assert.equal(ghostAt({elapsed:1.5,trace:[0,4,6]},1.25),5);
  for(const distance of [100,200,400]) {
    const first=run({mode:"race",distance,items:false,obstacles:false},60,6);
    const {elapsed,trace}=first.result();
    assert.equal(first.opponents.length,3);
    assert.deepEqual(Object.keys(first.raceSnapshot()),["tick","distance","role","pos","speed","action","sprint"]);
    assert.equal(first.rank,1);
    assert.equal(trace.length,Math.ceil(elapsed)+1);
    assert.equal(trace[0],0);
    assert.equal(trace.at(-1),distance);
    assert.ok(trace.every((x,i)=>!i||trace[i-1]<=x));
    const replay=run({mode:"race",distance,ghost:{elapsed,trace}},60,2);
    assert.equal(replay.opponents.length,4);
    assert.ok(replay.rank>=2);
    assert.equal(replay.opponents.at(-1).pos,distance);
    assert.equal(replay.won,false);
  }
});
