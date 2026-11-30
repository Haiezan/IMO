// Run with node --test test_skyline_art.cjs; exercise the production drawing calculations.
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const art = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-art.js"),"utf8"),art);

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

test("early seal moves one roof to the built tower and retracts only after it is seated",()=>{
  const draw=vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-art.js"),"utf8"),draw);
  const canvas={clientWidth:360,clientHeight:250},ctx={save(){},restore(){},rotate(){}};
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
  for(const reduced of [false,true]){
    const frame=t=>{
      draw.skyHoistRoofFrame(canvas,run,offsets,0,t,reduced,false);
      return {...roof,hookY};
    };
    const start=frame(0),aligned=frame(.4),contact=frame(.7),steady=frame(.86),cleared=frame(1);
    assert.notEqual(start.x,aligned.x);
    assert.ok(aligned.y<contact.y);
    assert.equal(contact.x,pose.x+pose.w*offsets.at(-1));
    assert.equal(contact.y,pose.y-6*(pose.w*.32));
    assert.deepEqual(steady,contact);
    assert.equal(cleared.y,steady.y);
    assert.ok(cleared.hookY<steady.hookY);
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
