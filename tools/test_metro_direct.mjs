import test from "node:test";
import assert from "node:assert/strict";
import {begin,aim,ends,hitTrack,proposal} from "../dist/client/metro/direct.js";

const modes={"地铁":[12,0,100,1,1000]};
function setup(...routes){
  const s={places:Array.from({length:6},(_,i)=>({x:i*100,y:0,built:true})),
    info:{waiting:Array(6).fill(0)},nextId:1,mode:"sandbox",water:[],hills:[],research:[],fleet:4};
  s.lines=routes.map(stops=>({...proposal(s),id:s.nextId++,stops,heights:stops.map(()=>0)}));
  return s;
}

test("drag through several stations, retrace, close and cancel without changing the city",()=>{
  const s=setup(),g=begin(s,0);
  const at=i=>aim(s,g,i,modes);
  assert.equal(at(0).q,null);
  at(1);at(2);
  assert.deepEqual(at(1).d.stops,[0,1]);
  assert.equal(at(null).q,null);
  at(3);
  const loop=at(0);
  assert.equal(loop.d.loop,true);
  assert.deepEqual(loop.d.stops,[0,1,3]);
  assert.equal(at(4).d.loop,false);
  assert.deepEqual(s.lines,[]);
});

test("extend both ends preserving elevations, direction and equipment",()=>{
  const s=setup([2,3,4]);
  Object.assign(s.lines[0],{heights:[-1,0,1],count:2,cars:3});
  const original=structuredClone(s);
  const g=begin(s,2);
  aim(s,g,1,modes);
  const {d}=aim(s,g,0,modes);
  assert.deepEqual(d.stops,[0,1,2,3,4]);
  assert.deepEqual(d.heights,[0,0,-1,0,1]);
  assert.equal(d.count,2);
  assert.equal(d.cars,3);
  assert.deepEqual(aim(s,begin(s,4),5,modes).d.stops,[2,3,4,5]);
  assert.deepEqual(s,original);
});

test("shorten only to the adjacent stop and respect extreme mode",()=>{
  const s=setup([0,1,2],[3,4]);
  assert.equal(aim(s,begin(s,3),4,modes).q,null);
  assert.equal(aim(s,begin(s,2),0,modes).d.loop,true);
  assert.deepEqual(aim(s,begin(s,2),1,modes).d.stops,[0,1]);
  s.mode="extreme";
  assert.match(aim(s,begin(s,0),1,modes).q.error,/保留/);
});

test("pick the actual shared curve and disambiguate coincident terminals",()=>{
  const s=setup([0,2],[2,0]);
  assert.equal(begin(s,0).kind,"新建");
  assert.equal(begin(s,0,null,2).old.id,2);
  for(const y of [-6,6]){
    const hit=hitTrack(s,{x:100,y},1);
    assert.equal(hit.line.id,y<0?1:2);
  }
  assert.equal(hitTrack(s,{x:100,y:33},1),null);
  assert.equal(ends(s,1,2).length,2);
});

test("insert on loop closure and refuse duplicate stations",()=>{
  const s=setup([0,1,2]);
  const line=s.lines[0];
  line.loop=true;
  assert.deepEqual(ends(s,1),[]);
  const g=begin(s,null,{line,index:2});
  assert.equal(aim(s,g,1,modes).q,null);
  const {d}=aim(s,g,4,modes);
  assert.deepEqual(d.stops,[0,1,2,4]);
  assert.equal(d.loop,true);
});

test("same quote and rejection on a direct stroke with insufficient funds",()=>{
  const s=setup();
  Object.assign(s,{mode:"tutorial",cash:5,maxLines:2});
  const q=aim(s,begin(s,0),1,modes).q;
  assert.equal(q.cost,180);
  assert.equal(q.error,"预算不足");
});

import {curve,onCurve,carPosition,distance} from "../dist/client/metro/plan.js";
import {fleetEdit} from "../dist/client/metro/depot.js";

test("curves pass through stations with continuous headings, including the loop seam",()=>{
  const s=setup([0,1,2,3]),l=s.lines[0];
  l.loop=true;
  Object.assign(s.places[2],{x:100,y:180});
  Object.assign(s.places[3],{x:-40,y:140});
  for(let i=0;i<4;i++){
    const a=i,b=(i+1)%4,c=(i+2)%4;
    const path=curve(s,l,a,b),next=curve(s,l,b,c);
    const end=onCurve(path,1),start=onCurve(next,0);
    assert.ok(distance(s.places[b],end)<1e-8);
    assert.ok(Math.cos(end.angle-start.angle)>.99999);
    for(const t of [.1,.3,.55,.9]){
      const p=onCurve(path,t);
      assert.ok(distance(p,onCurve(curve(s,l,b,a),1-t))<1e-7);
      assert.equal(hitTrack(s,p,3).index,i);
    }
  }
  const car=carPosition(s,l,0,1,1,0,1);
  assert.deepEqual([car.a,car.b],[3,0]);
  assert.ok(distance(car,onCurve(curve(s,l,3,0),1-37/curve(s,l,3,0).length))<1e-7);
});

test("carriages trail the locomotive in either direction",()=>{
  const s=setup([0,1]),l=s.lines[0];
  assert.equal(carPosition(s,l,1,0,-1,.1,1),null);
  assert.ok(Math.abs(carPosition(s,l,1,0,-1,.8,1).x-57)<1e-6);
  assert.ok(Math.abs(carPosition(s,l,0,1,1,.8,1).x-43)<1e-6);
});

test("depot quotes whole-line costs and guards scarce stock and minimums",()=>{
  const s=setup([0,1]),l=s.lines[0];
  Object.assign(s,{mode:"tutorial",fleet:0,cash:600,cars:1});
  assert.equal(fleetEdit(s,l,"count",1,modes).q.cost,235);
  assert.ok(fleetEdit(s,l,"count",-1,modes).q.error);
  assert.ok(fleetEdit(s,l,"cars",-1,modes).q.error);
  l.count=2;
  assert.match(fleetEdit(s,l,"cars",1,modes).q.error,/需要 2 节/);
  s.cars=3;
  assert.equal(fleetEdit(s,l,"cars",1,modes).q.cost,70);
  l.cars=2;
  const {d,q}=fleetEdit(s,l,"count",-1,modes,0);
  assert.deepEqual([d.count,d.recall,q.cost,q.cars],[1,0,0,-1]);
  assert.equal(l.count,2);
  s.mode="extreme";
  assert.ok(fleetEdit(s,l,"count",1,modes).q.error);
});
