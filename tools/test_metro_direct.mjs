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
