import test from "node:test";
import assert from "node:assert/strict";
import {reaction,lessons} from "../dist/client/metro/audio.js";

const initial={delivered:1,happy:100,places:[{jam:0}],lost:0,subsidy:0,lesson:0};
function cue(changes={},action="clock",frames=[]){
  return reaction(initial,{...initial,...changes},action,{frames,unlocked:[]});
}

test("announce trouble once at the threshold and prioritize it over routine arrivals",()=>{
  assert.equal(cue({places:[{jam:3}]}),null);
  assert.equal(cue({places:[{jam:4}]}),"unhappy");
  assert.equal(cue({lost:1,delivered:2}),"unhappy");
  assert.equal(cue({happy:98}),"unhappy");
  const old={...initial,places:[{jam:5}]};
  assert.equal(reaction(old,old,"clock",{frames:[],unlocked:[]}),null);
});
test("cheer on first delivery, century and victory, not every new passenger",()=>{
  assert.equal(reaction({...initial,delivered:0},initial,"clock",{}),"cheer");
  assert.equal(cue({delivered:9}),"arrive");
  assert.equal(cue({delivered:102}),"cheer");
  assert.equal(cue({end:"通关",happy:97}),"cheer");
  assert.equal(cue({end:"停运"}),"unhappy");
  assert.equal(cue({end:"结束"}),null);
});
test("running frames, dispatches, construction and rewards choose different sounds",()=>{
  const move=p=>cue({},"clock",[[[1,0,0,1,p,0,8]]]);
  assert.equal(move(.62),null);
  assert.equal(move(0),"depart");
  assert.equal(move(1),"arrive");
  assert.equal(cue({},"line"),"build");
  assert.equal(cue({subsidy:1}),"reward");
  assert.equal(cue({lesson:1},"inspect"),"step");
});
test("ten tutorial prompts plus the closing evaluation are sequential",()=>{
  assert.equal(lessons.length,11);
  let next=0;
  for(const [start,duration,text] of lessons){
    assert.ok(Math.abs(start-next)<.001&&duration>1&&text.length>5);
    next=start+duration;
  }
});
