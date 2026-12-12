"use strict";
const {test,before}=require("node:test");
const assert=require("node:assert/strict");
let q;
before(async()=>{q=await import("./dist/client/partner/quests.js");});

function walk(from,to,flags,wins=0){
  const path=q.pathTo(from,to,flags,wins);
  assert.ok(path.length,`Missing route from ${JSON.stringify(from)} to ${to.label}`);
  for(const p of path){
    const steps=Math.ceil(Math.hypot(p.x-from.x,p.z-from.z)*60);
    for(let n=1;n<=steps;n++){
      const x=from.x+(p.x-from.x)*n/steps, z=from.z+(p.z-from.z)*n/steps;
      assert.ok(q.passable(x,z,flags,wins),`Unwalkable path at ${x},${z} going to ${to.label}`);
    }
    from=p;
  }
  assert.equal(from,to);
}

test("all four islands are connected in both stories and routes stay clear of obstacles",()=>{
  for(const branch of ["forkSun","forkMoon"]){
    const flags=[], state=q.restoreTrip(null,flags,0,0);
    let from=state;
    for(const key of ["guide","seed","dew","rescue","beacon","fork",
      ...(branch==="forkSun"?["north","south"]:["south","north"]),"chime","crown","chest"]){
      assert.equal(q.nextTask(flags,state,0),key);
      assert.ok(q.available(flags,0,key));
      const to=q.POINTS[key];
      walk(from,to,flags);
      if(key==="fork")flags.push(branch);
      else if(["north","south"].includes(key)){
        if(state.puzzle)flags.push("sluice");
        else state.puzzle=1;
      }else flags.push(key);
      from=to;
    }
    for(let i=0;i<6;i++){
      const owl=q.locations(i).owl;
      walk(from,owl,flags);
      assert.equal(q.nextTask(flags,{...state,escort:true},0),"beacon");
      walk(owl,q.POINTS.beacon,flags);
    }
    flags.push("owl");
    assert.equal(q.nextTask(flags,state,0),null);
    assert.equal(q.nextTask(flags,state,1),"secret");
    walk(q.POINTS.beacon,q.POINTS.secret,flags,1);
  }
});

test("locked regions and forged snapshots cannot skip the quest chain",()=>{
  const flags=[];
  for(const key of ["beacon","north","crown","secret","kite","wind","lens","crystal"]){
    assert.deepEqual(q.pathTo(q.POINTS.guide,q.POINTS[key],flags,0),[]);
    const trip=q.restoreTrip({v:1,...q.POINTS[key],escort:true,puzzle:1,variation:-1},flags,0,2);
    assert.equal(trip.z,15);
    assert.equal(trip.puzzle,0);
    assert.equal(trip.variation,2);
    assert.equal(trip.escort,false);
  }
  flags.push("guide","dew");
  assert.equal(q.available(flags,0,"rescue"),false);
  flags.push("seed");
  assert.ok(q.available(flags,0,"rescue"));
  assert.ok(!q.available(flags,0,"secret"));
  assert.ok(q.available(flags,1,"secret"));
  flags.push("rescue","beacon","forkMoon");
  assert.ok(!q.available(flags,1,"fork"));
  const saved={v:1,x:12,z:-6,yaw:-.2,active:1,escort:true,variation:5,puzzle:1,clock:39};
  assert.deepEqual(q.restoreTrip(saved,flags,1,0),saved);
  assert.equal(q.nextTask(flags,saved,1),"north");
});

test("optional islands open on existing milestones and never replace the main objective",()=>{
  const flags=["guide","seed","dew","rescue"];
  const state=q.restoreTrip(null,flags,0,0);
  const can=id=>q.available(flags,0,id,state);
  assert.equal(q.nextTask(flags,state,0),"beacon");
  assert.ok(can("kite")&&!can("launch")&&!can("wind")&&!can("lens"));
  walk(state,q.POINTS.kite,flags);
  state.sail=1;
  assert.ok(!can("kite")&&can("launch")&&!can("wind"));
  walk(q.POINTS.kite,q.POINTS.launch,flags);
  state.sail=2;
  assert.ok(can("wind"));
  flags.push("wind","beacon","forkMoon","sluice");
  assert.ok(!can("wind")&&can("lens"));
  assert.equal(q.nextTask(flags,state,0),"chime");
  walk(q.POINTS.wind,q.POINTS.lens,flags);
  for(let variation=0;variation<6;variation++){
    state.variation=variation;
    state.side="crystal";
    state.rays=8;
    const mix=q.spectrum(state);
    let from=q.POINTS.lens;
    for(let i=0;i<2;i++){
      const color=q.nextSideTask("crystal",state);
      assert.ok(can(color)&&!can("crystal"));
      const ray=q.RAYS[color];
      assert.ok(ray.bit&mix.mask);
      walk(from,q.POINTS[color],flags);
      state.rays|=ray.bit;
      assert.ok(!can(color));
      assert.deepEqual(q.restoreTrip(state,flags,0,0),state);
      from=q.POINTS[color];
    }
    assert.ok(can("crystal"));
    walk(from,q.POINTS.crystal,flags);
    walk(q.POINTS.crystal,q.POINTS.chime,flags);
  }
  flags.push("crystal");
  assert.ok(!can("crystal"));
  assert.equal(q.nextTask(flags,state,0),"chime");
  const reset=q.restoreTrip(state,[],0,0);
  assert.ok(!reset.sail&&!reset.rays&&!reset.side);
});

test("assisted travel remains in interaction range after rotating the camera",()=>{
  const flags=["guide","rescue","forkMoon","sluice"];
  for(const yaw of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
    let from=q.POINTS.guide;
    for(const point of Object.values(q.locations(2))){
      const route=q.approach(from,point,yaw,flags,1);
      assert.ok(route.length,point.label);
      from=route.at(-1);
      assert.ok(q.passable(from.x,from.z,flags,1));
      assert.ok(Math.hypot(from.x-point.x,from.z-point.z)<1.69);
    }
  }
});

test("routing cache follows bridge access when switching profiles",()=>{
  const start=q.POINTS.guide,end=q.POINTS.secret;
  for(const wins of [1,0,1,0]){
    const route=q.pathTo(start,end,["guide"],wins);
    assert.equal(!!route.length,wins===1);
  }
});

test("tablet quality reduction removes distant detail without dropping nearby objectives",async()=>{
  const T=await import("./dist/client/speed-chase/three.module.min.js");
  const {createKit}=await import("./dist/client/speed-chase/world-kit.js");
  const {createIslands}=await import("./dist/client/partner/islands.js");
  let quality="high";
  const kit=createKit(quality),scene=new T.Scene();
  const ctx={scene,kit,quality,getQuality:()=>quality,input:{yaw:0},reduced:false};
  const stage=createIslands(ctx,q.locations(0));
  function count(){
    stage.update(q.restoreTrip(null,[],0,0),[],0,q.POINTS.guide,false);
    let triangles=0,seed=false;
    scene.traverseVisible(obj=>{
      if(!obj.geometry)return;
      const {x,z}=obj.position;
      if(x===q.POINTS.seed.x && z===q.POINTS.seed.z)seed=true;
      const indices=obj.geometry.index?.count??obj.geometry.attributes.position.count;
      triangles+=indices/3*(obj.isInstancedMesh?obj.count:1);
    });
    assert.ok(seed);
    return triangles;
  }
  const rich=count();
  quality="low";
  assert.ok(count()<rich*.8);
  quality="high";
  assert.equal(count(),rich);
  stage.dispose();
  kit.dispose();
});

test("island props are reused across weather, day and stage changes and released on exit",async()=>{
  const T=await import("./dist/client/speed-chase/three.module.min.js");
  const {createKit}=await import("./dist/client/speed-chase/world-kit.js");
  const {createIslands}=await import("./dist/client/partner/islands.js");
  for(const quality of ["low","high"]){
    const kit=createKit(quality),scene=new T.Scene();
    const ctx={scene,kit,quality,input:{yaw:0},reduced:quality==="low"};
    const stage=createIslands(ctx,q.locations(0));
    const geometry=new Set();
    scene.traverse(obj=>{if(obj.geometry)geometry.add(obj.geometry);});
    let disposed=0;
    for(const g of geometry)g.addEventListener("dispose",()=>disposed++);
    for(let i=0;i<20;i++){
      const flags=i%2?["guide","rescue","forkSun","sluice"]:[];
      ctx.input.yaw=i;
      stage.update({clock:i*12,x:0,z:0},flags,i%2,q.POINTS.guide,i%3===0);
      scene.updateMatrixWorld();
      scene.traverse(obj=>{
        assert.ok(obj.matrixWorld.elements.every(Number.isFinite));
        if(obj.geometry)assert.ok(geometry.has(obj.geometry));
      });
    }
    stage.dispose();
    kit.dispose();
    assert.equal(scene.children.length,0);
    assert.equal(disposed,geometry.size);
  }
});
