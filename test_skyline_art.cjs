// Run with node --test test_skyline_art.cjs; exercise the production drawing calculations.
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const art = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-art.js"),"utf8"),art);

test("skyline artwork fills rounded corners on a canvas without roundRect",()=>{
  let corners=[];
  const fills=[];
  const ctx={
    beginPath(){ corners=[]; },
    moveTo(){},
    lineTo(){},
    arcTo(x,y,nextX,nextY,radius){
      assert.notEqual(x===nextX,y===nextY,"the outgoing tangent follows a rectangle edge");
      corners.push([x,y,radius]);
    },
    closePath(){},
    fill(){ fills.push({color:this.fillStyle,corners:corners.slice().sort()}); }
  };
  const x=12,y=9;
  for(const [width,height,radius,expected] of [[30,20,4,4],[30,6,9,3],[8,20,9,4]]){
    art.skyBox(ctx,x,y,width,height,radius,"#ffeeaa");
    assert.deepEqual(fills.splice(0),[{
      color:"#ffeeaa",
      corners:[[x,y,expected],[x+width,y,expected],[x+width,y+height,expected],[x,y+height,expected]].sort()
    }]);
  }
});

test("saved offsets light the same number of windows on either side of centre",()=>{
  for(const sign of [-1,1]){
    for(const [offset,lit] of [[0,4],[.05,4],[.050000001,3],[.15,3],[.150000001,2],[.35,2],[.350000001,1],[.6,1]]){
      assert.equal(art.skyLampCount(sign*offset),lit);
    }
  }
});

test("cantilever retains a fixed base, rotates its cross sections, and meets the simulated roof",()=>{
  for(const tip of [-48,0,48]){
    const H=240, at=z=>art.skyBeam(z,H,tip);
    assert.equal(Math.abs(at(0).angle),0);
    assert.equal(Math.abs(at(0).shift),0);
    assert.equal(at(H).shift,tip);
    assert.equal(at(H/2).shift,.3125*tip);
    for(const z of [24,120,216]){
      const slope=(at(z+.01).shift-at(z-.01).shift)/.02;
      assert.ok(Math.abs(Math.tan(at(z).angle)-slope)<1e-8);
    }
  }
});

test("work camera enlarges floors on wider stages and keeps the trolley's full swing visible",()=>{
  const stages=[[360,320],[760,520],[1280,640]];
  const widths=stages.map(([width,height])=>art.skyWorkCamera(width,height,[0]).w);
  assert.ok(widths[0]<widths[1] && widths[1]<widths[2],"floor size grows from phone to tablet to desktop");

  for(const [width,height] of stages){
    for(const side of [-1,1]){
      const offsets=Array.from({length:33},(_,i)=>side*i*.12);
      const rig={trolleyStart:side*.6,trolleyGoal:side*2.2,travel:1.16};
      const pose=art.skyWorkCamera(width,height,offsets,false,true,rig);
      const visibleFloors=offsets.filter((offset,i)=>pose.y-i*pose.w*.32<=height);
      const centers=[Math.min(rig.trolleyStart,rig.trolleyGoal)-rig.travel,
        Math.max(rig.trolleyStart,rig.trolleyGoal)+rig.travel,...visibleFloors];
      assert.ok(visibleFloors.length>0,"the roof remains in the frame");
      for(const center of centers){
        const x=pose.x+pose.w*center;
        assert.ok(x-pose.w*.53>=0 && x+pose.w*.53<=width,"the suspended floor and the visible tower fit horizontally");
      }
    }
  }
});

test("the final shot fits both the footing and the most offset floor",()=>{
  const ctx={canvas:{},fillRect(){}};
  art.skyCanvas=()=>ctx;
  art.skySceneBackground=()=>{};
  art.skyGround=()=>{};
  for(const n of [3,6,10,16,24]){
    for(const sign of [-1,1]){
      const run={site:1,floors:Array.from({length:n},(_,i)=>({offset:sign*(i<n/2 ? .55 : -.34)}))};
      const offsets=art.skyFloorOffsets(run.floors),bounds=art.skyTowerBounds(offsets);
      for(const [W,H] of [[290,250],[710,190],[880,400]]){
        let shot;
        art.skyBuilding=(_ctx,pose,_floors,_offsets,tip,_site,lit)=>{shot={...pose,tip,lit};};
        art.skySealFrame({clientWidth:W,clientHeight:H},run,offsets.slice(0,-1),offsets,.16,"amber",1,n);
        assert.equal(shot.tip,0);
        assert.equal(shot.lit,n);
        assert.ok(shot.x+shot.w*bounds.left>=0 && shot.x+shot.w*bounds.right<=W);
        assert.ok(shot.y-shot.w*bounds.above>=0 && shot.y+shot.w*bounds.below<=H);
      }
    }
  }
});

test("the hanging floor crosses the visible gap on the host's contact tick",()=>{
  const scene=vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-art.js"),"utf8"),scene);
  let pose,translation,floor;
  const ctx={
    save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fill(){},
    ellipse(){},setLineDash(){},rotate(){},scale(){},translate(x,y){translation={x,y};}
  };
  scene.skyCanvas=()=>ctx;
  scene.skySceneBackground=scene.skyBuilding=scene.skyHeightRuler=scene.skyHook=scene.skyRod=()=>{};
  scene.skyGround=(_ctx,_width,_height,camera)=>{pose=camera;};
  scene.skyFloor=()=>{floor=translation;};
  for(const [clientWidth,clientHeight] of [[374,540],[605,342],[1325,576]]){
    const canvas={clientWidth,clientHeight};
    for(const [tutorial,dropTicks,driftTime] of [[false,27,.09],[true,21,.07]]){
      const run={site:0,tutorial,dropTicks,driftTime,damage:0,age:0,floors:[{offset:0}]};
      const motion={hook:0,velocity:1,x:0};
      const release={tick:0,hook:0,velocity:1};
      const draw=tick=>scene.skyConstruction(canvas,run,motion,"brace",tick,release,null,10);
      draw(0);
      const roof=pose.y-pose.w*.32, startX=floor.x;
      assert.ok(roof-floor.y>=clientHeight*.30-.01,"the suspended floor leaves room above the roof");
      draw(dropTicks-1);
      assert.ok(floor.y<roof,"the floor is still in flight before contact");
      draw(dropTicks);
      assert.ok(Math.abs(floor.y-roof)<.01);
      assert.ok(Math.abs(floor.x-startX-pose.w*driftTime)<.01);
    }
  }
});

test("early seal moves one roof to the built tower and retracts only after it is seated",()=>{
  const draw=vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-art.js"),"utf8"),draw);
  const ctx={save(){},restore(){},rotate(){}};
  let roof,hookY,pose;
  ctx.translate=(x,y)=>{roof={x,y};};
  draw.skyCanvas=()=>ctx;
  draw.skySceneBackground=draw.skyGround=draw.skyRod=draw.skyRoof=()=>{};
  draw.skyHook=(_ctx,_x,y)=>{hookY=y;};
  draw.skyBuilding=(_ctx,camera,floors,_offsets,_bend,_site,_n,tint,_glow,capped)=>{
    assert.equal(floors.length,6);
    assert.equal(tint,"work");
    assert.ok(!capped);
    pose=camera;
  };
  const run={site:0,floors:Array.from({length:6},()=>({offset:.04}))};
  const offsets=draw.skyFloorOffsets(run.floors);
  for(const [clientWidth,clientHeight] of [[360,250],[760,520],[960,250],[1280,640]]){
    const canvas={clientWidth,clientHeight};
    for(const reduced of [false,true]){
      const frame=t=>{
        draw.skyHoistRoofFrame(canvas,run,offsets,0,t,reduced,false);
        return {...roof,hookY};
      };
      const start=frame(0),aligned=frame(.4),contact=frame(.7),steady=frame(.86),cleared=frame(1);
      const floorHeight=pose.w*.32;
      for(const shot of [start,aligned,contact]){
        assert.ok(shot.hookY>0 && shot.hookY<shot.y-floorHeight*1.16,"hook clears the roof ridge");
        assert.ok(shot.y<clientHeight && shot.x-pose.w*.54>=0 && shot.x+pose.w*.54<=clientWidth);
      }
      assert.notEqual(start.x,aligned.x);
      assert.ok(aligned.y<contact.y);
      assert.equal(contact.x,pose.x+pose.w*offsets.at(-1));
      assert.equal(contact.y,pose.y-6*floorHeight);
      assert.deepEqual(steady,contact);
      assert.equal(cleared.y,steady.y);
      assert.ok(cleared.hookY<steady.hookY);
    }
  }
});

test("district daylight takes 120 seconds and each season four full days",()=>{
  const scene=vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-scenery.js"),"utf8"),scene);
  for(let season=0;season<4;season++){
    for(let day=0;day<4;day++){
      for(const [ms,phase] of [[0,"晨光"],[15000,"白昼"],[65000,"黄昏"],[80000,"夜晚"],[119999,"夜晚"]]){
        const state=scene.skySceneTime((season*4+day)*120000+ms);
        assert.equal(state.phase,phase);assert.equal(state.season,season);
      }
    }
  }
  assert.equal(scene.skySceneTime(1920000).season,0);
});
