const {test,before}=require("node:test");
const assert=require("node:assert/strict");
let Combat,IDS,ROSTER,FIELDS,RADIUS,traits;
before(async()=>{
  ({Combat,IDS,ROSTER,FIELDS,RADIUS,traits}=await import("./dist/client/partner/combat.js"));
});
function create(config={},emit){
  return new Combat({team:["fire","water"],seed:12345,control:"manual",...config},emit);
}
function run(c,seconds,input){
  for(let i=0;i<Math.round(seconds*60)&&!c.s.result;i++)c.step(1/60,input);
}
test("all eight partners have a unique active, passive, ultimate and usable counter",()=>{
  assert.equal(IDS.length,8);
  for(const k of ["skill","passive","ultimate","element","name"])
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
    const config={mode,map,level,control:"auto",team:[IDS[i%8],IDS[(i+3)%8]],seed:++i*337};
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
