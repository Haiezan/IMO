const {test,before}=require("node:test");
const assert=require("node:assert/strict");
let Combat,LiveCombat,IDS,ROSTER,FIELDS,RADIUS,traits;
before(async()=>{
  ({Combat,IDS,ROSTER,FIELDS,RADIUS,traits}=await import("./dist/client/partner/combat.js"));
  ({LiveCombat}=await import("./dist/client/partner/live-combat.js"));
});
function create(config={},emit){
  return new Combat({team:["fire","water"],seed:12345,control:"manual",...config},emit);
}
function run(c,seconds,input){
  for(let i=0;i<Math.round(seconds*60)&&!c.s.result;i++)c.step(1/60,input);
}
test("all ten partners have a unique active, passive, ultimate and usable counter",()=>{
  assert.equal(IDS.length,10);
  for(const k of ["skill","passive","ultimate","element","name","strong"])
    assert.equal(new Set(IDS.map(id=>ROSTER[id][k])).size,IDS.length);
  for(const id of IDS){
    const spec=ROSTER[id],base=traits(id);
    assert.ok(ROSTER[spec.strong]&&spec.strong!==id);
    assert.equal(traits(id,{gear:"guard",level:5}).maxHp,base.maxHp+20);
    assert.ok(traits(id,{gear:"speed"}).speed>base.speed);
    assert.ok(traits(id,{gear:"power"}).attack>base.attack);
    assert.equal(traits(id,{bond:600}).link,5);
    const c=create({team:[id,id==="water"?"fire":"water"]});
    assert.equal(c.action("skill"),true);
    assert.equal(c.action("skill"),false);
    const before=c.enemy.hp;
    run(c,1);
    assert.equal(c.action("ultimate"),false);
    c.player.energy=100;
    assert.equal(c.action("ultimate"),true);
    assert.ok(c.enemy.hp<before);
    assert.equal(c.player.energy,25);
  }
});
test("wind can reset a dodge, clear slow, interrupt a charge and push without crossing a post",()=>{
  const cfg={mode:"boss",boss:"grass",team:["wind","crystal"]};
  const c=create(cfg),p=c.player,e=c.enemy,ally=c.s.team[1];
  p.slow=3;
  assert.ok(c.action("dodge",{x:1,z:0}));
  assert.equal(p.slow,0);
  run(c,.4);
  assert.ok(p.cd.dodge>0);
  p.x=-.6;p.z=e.z=-2.4;e.x=2;
  assert.ok(c.action("skill"));
  assert.equal(p.cd.dodge,0);
  assert.ok(e.x>2&&e.x<=3.4-1.06+1e-8);
  run(c,.5);
  c.telegraph();
  p.x=-2;e.x=0;p.z=e.z=0;
  p.energy=90;ally.cd.dodge=2;
  assert.ok(c.action("ultimate"));
  assert.equal(ally.cd.dodge,0);
  assert.ok(e.x>=2.3&&e.stun>0);
  assert.equal(c.s.warning,null);
  const blocked=create(cfg);
  blocked.enemy.guard=.8;
  const start=blocked.enemy.x;
  assert.ok(blocked.action("skill"));
  assert.equal(blocked.enemy.x,start);
});
test("crystal shields scale with blocks, persist through saves, transfer only on voluntary relay and cap at 28",()=>{
  const cfg={mode:"boss",boss:"wind",team:["crystal","wind"]};
  const c=create(cfg);
  c.s.guard=8;
  assert.ok(c.action("skill"));
  assert.equal(c.player.shield,20);
  const copy=create({...cfg,saved:c.snapshot()});
  run(c,.6);run(copy,.6);
  assert.deepEqual(c.s,copy.s);
  c.player.energy=90;c.s.swap=2;
  assert.ok(c.action("ultimate"));
  assert.equal(c.s.swap,0);
  assert.equal(c.s.team[1].shield,18);
  assert.ok(c.action("swap"));
  assert.equal(c.player.shield,28);
  assert.equal(c.s.team[0].shield,10);
  assert.ok(copy.swap(true));
  assert.equal(copy.player.shield,0);
  c.s.next=10;
  run(c,5.1);
  assert.ok(c.s.team.every(q=>!q.shield));
});
test("close range, elemental advantage, cooldown and a two-hit relay window",()=>{
  const c=create({mode:"boss",boss:"grass"});
  assert.equal(c.action("attack"),false);
  c.enemy.x=-1;c.enemy.style="rush";c.s.next=10;
  const hp=c.enemy.hp;
  assert.ok(c.action("attack"));
  assert.ok(hp-c.enemy.hp>=13);
  assert.equal(c.action("attack"),false);
  run(c,1.15);
  assert.ok(c.action("attack"));
  const health=c.player.hp;
  assert.ok(c.action("swap"));
  assert.equal(c.s.team[0].hp,health);
  assert.equal(c.player.id,"water");
  assert.ok(c.s.link>0);
  assert.ok(c.action("skill"));
  assert.equal(c.s.links,1);
  assert.equal(c.s.link,0);
  assert.equal(c.action("swap"),false);
});
test("warning locks its target, dodge avoids damage, perfect guard reflects",()=>{
  const c=create();
  c.telegraph();
  run(c,.98);
  const p=c.player,hp=p.hp,x=c.s.warning.x;
  assert.ok(c.action("dodge",{x:1,z:0}));
  run(c,.1);
  assert.equal(c.s.warning.x,x);
  assert.notEqual(p.x,x);
  run(c,.2);
  assert.equal(c.s.dodges,1);
  assert.equal(p.hp,hp);
  run(c,.2);
  c.telegraph();
  const foe=c.enemy.hp;
  run(c,1.07);
  c.action("guard");
  run(c,.2);
  assert.equal(p.hp,hp);
  assert.ok(c.enemy.hp<foe);
  assert.equal(c.s.guard,1);
});
test("traps, posts, arena edge and replenishment pads follow the same XZ space",()=>{
  for(const map of Object.keys(FIELDS)){
    const c=create({map});
    const p=c.player,[x,z]=FIELDS[map].posts[0];
    c.s.next=40;
    p.x=x-1.4;p.z=z;
    run(c,1,{x:1,z:0});
    assert.ok(p.x<=x-1.05);
    run(c,3,{x:-1,z:0});
    assert.ok(Math.hypot(p.x,p.z)<=RADIUS+1e-8);
    p.hp-=30;
    p.x=c.s.orbs[0].x;p.z=c.s.orbs[0].z;
    run(c,.05);
    assert.ok(c.s.orbs[0].cd>0);
    assert.equal(p.hp,p.maxHp-10);
    run(c,3);
    if(map==="lava")assert.ok(p.hp<p.maxHp-10);
    if(map==="ice")assert.ok(p.slow>0);
    if(map==="forest")assert.equal(c.s.trap,null);
  }
});
test("disabling effects cancel an enemy cast, recovery survives a relay",()=>{
  const c=create({team:["thunder","grass"]});
  c.telegraph();
  assert.ok(c.action("skill"));
  assert.equal(c.s.warning,null);
  assert.ok(c.enemy.stun>0);
  assert.ok(c.action("swap"));
  c.player.hp-=20;
  const hp=c.player.hp;
  c.s.next=10;
  assert.ok(c.action("skill"));
  run(c,4.2);
  assert.equal(c.player.hp,hp+12);
});
test("save/restore is deterministic through a warning and two boss transitions",()=>{
  const phases=[];
  const c=create({mode:"boss",level:"hard",map:"lava"},(event,p,k)=>{if(event==="phase")phases.push(k);});
  run(c,1.3);
  assert.ok(c.s.warning);
  const copy=create({mode:"boss",level:"hard",map:"lava",saved:JSON.parse(JSON.stringify(c.snapshot()))});
  c.s.control=copy.s.control="auto";
  run(c,125);run(copy,125);
  assert.deepEqual(c.s,copy.s);
  assert.deepEqual(phases,[2,3]);
  assert.equal(c.s.result.waves,c.s.result.win?1:0);
  const final=c.snapshot();
  c.step(1/60);
  assert.equal(c.action("attack"),false);
  assert.deepEqual(c.s,final);
});
test("changing difficulty changes decisions, not starting enemy life or attack",()=>{
  const a=create(),b=create({level:"hard"});
  assert.deepEqual(a.enemy,b.enemy);
  run(a,1.4);run(b,1.4);
  assert.ok(a.s.warning.duration>b.s.warning.duration);
  for(const c of [a,b]){
    c.s.warning=null;
    c.enemy.guard=.5;
    c.enemy.x=-1;
    assert.ok(c.action("attack"));
  }
  assert.ok(b.player.hp<a.player.hp);
});
test("auto mode finishes three distinct waves exactly once and emits complete statistics",()=>{
  const results=[];
  const c=create({mode:"survival",control:"auto"},(event,p,v)=>{if(event==="finish")results.push(v);});
  run(c,130);
  assert.equal(results.length,1);
  assert.equal(c.s.result.waves,3);
  assert.equal(new Set(c.s.opponents).size,3);
  assert.equal(c.s.result.damage,c.s.team.reduce((n,q)=>n+q.dealt,0));
  assert.ok(c.s.result.skills>0);
  assert.ok(c.s.result.win);
  assert.ok(IDS.includes(c.s.result.mvp));
});
test("inactive reserve enters on knockout, loss cannot grant a wave",()=>{
  const c=create({mode:"boss"});
  c.player.hp=1;
  c.hurt(c.player,20,c.enemy);
  c.check();
  assert.equal(c.player.id,"water");
  assert.equal(c.s.team[0].hp,0);
  assert.equal(c.action("swap"),false);
  run(c,130);
  assert.equal(c.s.result.win,false);
  assert.equal(c.s.result.waves,0);
});
test("every map, rule set and difficulty resumes mid-match within the server save envelope",()=>{
  let i=0;
  for(const mode of ["duel","boss","survival"])for(const map of Object.keys(FIELDS))for(const level of ["easy","hard"]){
    const config={mode,map,level,control:"auto",team:[IDS[i%IDS.length],IDS[(i+3)%IDS.length]],seed:++i*337};
    const c=create(config);
    run(c,4);
    const encoded=JSON.stringify(c.snapshot());
    assert.ok(encoded.length<18000);
    const copy=create({...config,saved:JSON.parse(encoded)});
    run(copy,130);run(c,130);
    assert.deepEqual(copy.s,c.s);
    const r=c.s.result;
    assert.equal(r.win,r.waves===(mode==="survival"?3:1));
    assert.ok(!r.win||r.damage>0);
    assert.ok(config.team.includes(r.mvp));
    for(const key of ["waves","damage","heal","guard","skills","dodges","swaps","seconds"])
      assert.ok(Number.isInteger(r[key])&&r[key]>=0);
  }
});
function liveGame(side=0){
  const players=[["fire","water"],["crystal","wind"]].map((ids,i)=>({
    team:ids.map(id=>({id,hp:ROSTER[id].hp,maxHp:ROSTER[id].hp,energy:36,
      cd:{attack:0,skill:0,ultimate:0,dodge:0,guard:0},lock:0,dodge:0,guard:0,stun:0})),
    active:0,x:i?2.6:-2.6,z:0,pose:"idle",t:0,facing:i?-1:1,swap:0,chain:0,link:0
  }));
  const state={time:0,limit:120,players,orbs:[],result:null,events:[]};
  const moves=[],actions=[],events=[];
  const live={side,state:()=>state,move:(x,z)=>moves.push([x,z]),action:key=>actions.push(key)};
  const game=new LiveCombat({live},(key,p,n)=>events.push([key,p.id,n?.id??n]));
  return {state,game,moves,actions,events,live};
}
test("live inputs are intents, with no local health, cooldown, result or save mutation",()=>{
  const {game,moves,actions,state}=liveGame(1);
  const snapshot=structuredClone(state);
  assert.equal(game.player.id,"crystal");
  assert.equal(game.enemy.id,"fire");
  assert.equal(game.snapshot(),null);
  const input={x:-1,z:0};
  assert.equal(game.action("attack",input),false);
  assert.ok(game.action("skill",input));
  assert.equal(game.action("skill",input),false);
  assert.equal(game.action("other",input),false);
  run(game,3,input);
  assert.equal(game.s.time,0);
  assert.equal(game.player.energy,36);
  assert.equal(game.player.cd.skill,0);
  assert.equal(game.enemy.hp,ROSTER.fire.hp);
  assert.deepEqual(actions,["skill"]);
  assert.deepEqual(moves.at(-1),[-1,0]);
  assert.deepEqual(state,snapshot);
  game.dispose();
  assert.deepEqual(moves.at(-1),[0,0]);
});
test("live display interpolates positions, ignores stale frames, changes relay and deduplicates events",()=>{
  const {state,game,events,live}=liveGame();
  const p=state.players[0],e=state.players[1],old=game.player;
  p.x=-1;
  p.team[0].hp-=8;
  state.time=.1;
  state.events.push({id:1,kind:"skill",side:1},{id:2,kind:"hurt",side:0,value:8});
  game.step(1/60,{x:0,z:0});
  assert.ok(old.x>-2.6&&old.x<-1);
  assert.equal(old.hp,p.team[0].hp);
  assert.deepEqual(events,[["skill","crystal","fire"],["hurt","fire",8]]);
  const resumed=[];
  new LiveCombat({live},k=>resumed.push(k));
  assert.deepEqual(resumed,[]);
  state.time=.2;
  e.active=1;
  state.events.push({id:3,kind:"swap",side:1});
  run(game,.5,{x:0,z:0});
  assert.equal(game.player,old);
  assert.equal(game.enemy.id,"wind");
  assert.ok(Math.abs(old.x-p.x)<.001);
  assert.equal(events.length,3);
  state.time=.15;
  e.active=0;
  run(game,.1,{x:0,z:0});
  assert.equal(game.enemy.id,"wind");
  assert.equal(game.s.time,.2);
});
test("live finish at an unchanged host tick freezes both controls and results, including draws",()=>{
  for(const [reason,winner] of [["ko",0],["left",1],["timeout",-1],["expired",-1],["limit",-1]]){
    const {state,game,events,moves,actions}=liveGame();
    state.result={winner,reason};
    game.step(1/60,{x:0,z:1});
    game.step(1/60,{x:0,z:1});
    assert.equal(game.s.result.win,winner===0);
    assert.equal(game.s.result.draw,winner===-1);
    assert.equal(game.s.result.reason,reason);
    assert.equal(game.action("skill",{x:0,z:0}),false);
    assert.deepEqual(actions,[]);
    assert.equal(events.length,1);
    assert.equal(events[0][0],"finish");
    assert.deepEqual(moves.at(-1),[0,0]);
  }
});
