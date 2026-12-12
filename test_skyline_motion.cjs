const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const vm=require("node:vm");
const sky=vm.createContext({});
for(const file of ["skyline-art.js","skyline.js"]){
  vm.runInContext(readFileSync(join(__dirname,"dist/client",file),"utf8"),sky);
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9, a+" differs from "+b);

test("subframes never enter the fixed-step simulation, including focus and rewind",()=>{
  const run={seed:13,clock:40,age:7,x:.08,v:.1,brace:1,damage:0,damper:0,site:0,
    floors:[{offset:0}],driftTime:.09,dropTicks:27};
  for(const hz of [30,60,120])for(const speed of [1,.6]){
    const a=sky.skyStepper(run,2.46),b=sky.skyStepper(run,2.46);
    const calls=[];
    const checked=t=>{assert.ok(Number.isInteger(t));calls.push(t);return a(t)};
    for(let i=0;i<2*hz;i++){
      const t=i*speed*60/hz,f=Math.floor(t),part=t-f;
      const motion=sky.skyMotionAt(checked,t),lo=b(f),hi=b(f+1);
      for(const key of ["x","v","trolley","hook"])near(motion[key],lo[key]+(hi[key]-lo[key])*part);
    }
    assert.ok(calls.length<=121);
    for(const t of [3600,21,0,4])assert.deepEqual(sky.skyMotionAt(checked,t),b(t));
  }
});

test("release starts at the displayed subframe and joins the exact contact tick",()=>{
  for(const dropTicks of [21,27]){
    const sample=t=>({hook:Math.sin(t*.05),trolley:t/30,x:t/100,v:.1});
    const release={tick:81,fraction:.87};
    assert.deepEqual(sky.skyMotionAt(sample,81,release),sky.skyMotionAt(sample,81.87));
    assert.deepEqual(sky.skyMotionAt(sample,81+dropTicks,release),sample(81+dropTicks));
  }
});

test("strong wind cannot distort a short block or separate adjacent storeys",()=>{
  for(const levels of [1,2,4,8,16,24,156])for(const tip of [-.52,-.12,0,.12,.52]){
    const pose={levels,lag:sky.skyFlexLag(.35,levels)};
    for(let i=0;i<levels;i++){
      const floor=sky.skyStorey(pose,levels,tip,i);
      assert.ok(Math.abs(floor.shear)<.21);
      assert.ok(Math.abs(floor.angle)<=.118);
      const next=i+1<levels?sky.skyStorey(pose,levels,tip,i+1).base:tip;
      near(floor.base+.32*floor.shear,next);
    }
  }
});

test("the landing, the next lift and the cap share a single continuous floor pose",()=>{
  for(const n of [0,1,2,4,8,16,24,156])for(const sign of [-1,1])for(const steadied of [true,false]){
    const run={floors:Array(n).fill({offset:0})},motion={x:n?sign*.21:0,v:n?.16:0};
    const impact={mark:"GREAT",offset:sign*.14,steadied};
    const before={},after={},next={};
    sky.skyTowerMotion(before,run,motion,null,"normal",false);
    const head=sky.skySection(before,n,motion.x,n);
    const p=sky.skyJoint(before,n,motion.x,impact.offset,0);
    near(p.base,head.shift);near(p.angle,head.angle);
    near(p.dy,Math.tan(head.angle)*impact.offset);
    near(p.height,Math.cos(head.angle));near(p.shear*p.height,Math.sin(head.angle));
    const last=sky.skyTowerMotion(after,run,motion,sky.skyImpactTime(impact,270,270),"normal",false);
    const v=steadied?motion.v*.6:motion.v+.45*impact.offset;
    sky.skyTowerMotion(next,{floors:[...run.floors,impact]},{x:motion.x,v},null,"normal",false);
    for(let i=0;i<=n;i++){
      const old=i<n?sky.skyStorey(after,n,last.tip,i):sky.skyJoint(after,n,last.tip,impact.offset,last.grow);
      const current=sky.skyStorey(next,n+1,motion.x,i);
      for(const field of ["base","angle","shear"])near(old[field],current[field]);
    }
  }
});

test("the damper softens the landing impulse and reduced motion suppresses it",()=>{
  const run={floors:[{},{}]},motion={x:.15,v:0};
  const impact=sky.skyImpactTime({mark:"GOOD",offset:.29},54,270);
  const movement=(card,reduced)=>sky.skyTowerMotion({},run,motion,impact,card,reduced).tip-motion.x;
  assert.ok(movement("normal",false)>movement("damper",false));
  assert.ok(movement("damper",false)>0);
  near(movement("normal",true),0);
});
