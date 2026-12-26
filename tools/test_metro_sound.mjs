import test from "node:test";
import assert from "node:assert/strict";
import {announcement,phrases,reminders} from "../dist/client/metro/announcements.js";
import {placeClips} from "../dist/client/metro/place-clips.js";
import {pa,city} from "../dist/client/metro/pa-clips.js";
import {reaction,lessons,soundscape} from "../dist/client/metro/audio.js";

import {lines,passengerPicker} from "../dist/client/metro/passengers.js";

test("each reaction deck varies voices and sentences, including between rounds",()=>{
  const all=Object.values(lines).flat();
  assert.equal(new Set(all.map(row=>row[0])).size,30);
  for(const mood of ["cheer","unhappy"]){
    for(const random of [()=>0,()=>.99999,Math.random]){
      const pick=passengerPicker(random);
      const eggs=new Set();
      let recent=[],last;
      for(let i=0;i<3;i++){
        const ordinary=new Set();
        for(let j=0;j<13;j++){
          const clip=pick(mood);
          assert.notEqual(clip.text,last);
          last=clip.text;
          recent.push(clip.speaker);
          if(recent.length===3){
            assert.equal(new Set(recent).size,2);
            recent.shift();
          }
          const row=all.find(row=>row[0]===clip.text);
          const col=clip.speaker==="男声"?1:3;
          assert.equal(clip.offset,row[col]/1000);
          assert.equal(clip.duration,row[col+1]/1000);
          if(clip.rare){
            assert.ok(j>=5&&j<=9);
            eggs.add(clip.text);
          }else ordinary.add(clip.text);
        }
        assert.deepEqual(ordinary,new Set(lines[mood].map(row=>row[0])));
      }
      assert.equal(eggs.size,3);
    }
  }
});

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

function network(){
  const places=["青松家园","星湖中心","南湾学校","珠江新城"].map((name,i)=>({name,hub:i===1,kind:1}));
  const lines=[[0,1,2],[3,1],[0,3]].map((stops,i)=>({id:i+1,count:1,stops}));
  const trains=lines.map(l=>({line:l.id,number:1,direction:1,at:l.stops[0],to:l.stops[1]}));
  return {...initial,places,lines,trains,info:{queue:0}};
}
test("announce the selected service and only working transfers at an open hub",()=>{
  const s=network(),t=s.trains[0],call=()=>announcement(s,t);
  assert.equal(call().text,"下一站，星湖中心，可换乘2号线");
  t.at=1;
  assert.equal(call().text,"星湖中心，到了，可换乘2号线");
  s.places[1].hub=false;
  assert.deepEqual(call().transfers,[]);
  s.places[1].hub=true;
  for(const name of ["临时停运","列车故障"]){
    s.event={name,line:2};
    assert.deepEqual(call().transfers,[]);
    s.event.line=1;
    assert.equal(call(),null);
  }
  s.lines[0].count=2;
  t.number=2;
  assert.deepEqual(call().transfers,[2]);
  s.end="停运";
  assert.equal(call(),null);
});
test("follow express, loop, closed station and turnback in travel order",()=>{
  const s=network(),l=s.lines[0],t=s.trains[0],stop=()=>announcement(s,t).stop;
  l.express=true;
  assert.equal(stop(),1);
  s.places[1].hub=false;
  assert.equal(stop(),2);
  t.direction=-1;t.at=2;
  assert.equal(stop(),0);
  s.event={name:"车站关闭",stop:0};
  t.to=0;
  assert.equal(stop(),2);
  l.loop=true;l.express=false;
  assert.equal(stop(),2);
  l.loop=false;
  assert.equal(stop(),1);
  t.to=3;
  assert.equal(announcement(s,t),null);
});
test("local landmarks and serials stay intact in station announcements",()=>{
  for(const name of ["广州塔","上海虹桥站","羽田机场","悉尼歌剧院","金浦机场","伦敦塔"]){
    assert.ok(placeClips[name]);
    assert.deepEqual(phrases({name,arrived:false,transfers:[]})[1],[name]);
  }
  assert.deepEqual(phrases({name:"荔湾·12",arrived:true,transfers:[]})[0],["荔湾","十","二"]);
});

test("local clips cover names, numbers and all five reminders, long interchanges stay brief",()=>{
  const call={name:"新站108",transfers:[2,12,31,55]};
  assert.deepEqual(phrases(call)[1],["新站","一","百","零","八"]);
  assert.deepEqual(phrases(call).slice(-2),[["三","十","一","号线"],["等线路"]]);
  assert.equal(new Set(reminders).size,5);
  for(const item of [...reminders,call,...["青松医院","珠江新城","星湖中心"].map(name=>({name,transfers:[10]}))]){
    for(const key of phrases(item).flat())assert.ok(pa[key]||city[key],key);
  }
});
test("one speech owner across multiple trains, clock ticks, lessons and deselection",t=>{
  const s=network(),calls=[];
  let active;
  globalThis.document={hidden:false};
  globalThis.narration={
    play(owner,[chunk],opts){
      assert.equal(owner,"metro");
      assert.ok(!active);
      calls.push(chunk.text);
      active=opts;
    },
    stop(){active?.done();active=null;}
  };
  const prefs={level:100,broadcast:true,voice:true,reminders:true};
  const sound=soundscape({volume:()=>100},prefs,assert.fail);
  t.after(()=>{sound.dispose();delete globalThis.narration;delete globalThis.document;});
  const clock=key=>sound.update(s,s,"clock",{frames:[],unlocked:[]},false,8,key);
  clock(null);
  assert.deepEqual(calls,[]);
  sound.follow(s,"1-1",true);
  clock("1-1");
  sound.follow(s,"2-1",true);
  assert.deepEqual(calls,["下一站，星湖中心，可换乘2号线","下一站，星湖中心，可换乘1号线"]);
  narration.stop();
  s.trains[0].at=1;
  clock("2-1");
  assert.equal(calls.length,2);
  sound.speak(1);
  s.trains[1].at=1;
  clock("2-1");
  assert.equal(calls.at(-1),lessons[1][2]);
  narration.stop();
  clock("2-1");
  assert.equal(calls.at(-1),"星湖中心，到了，可换乘1号线");
  sound.unfollow();
  assert.ok(!active);
  const passing={...s,t:22,event:{name:"车站关闭",stop:1,passed:21}};
  sound.update({...s,t:19},passing,"clock",{frames:[],unlocked:[]},false,1,null);
  assert.equal(calls.at(-1),"本站临时关闭，列车将不停车通过。");
  const total=calls.length;
  sound.update(passing,{...passing,t:23},"clock",{frames:[],unlocked:[]},false,1,null);
  sound.unfollow();
  assert.ok(active);
  narration.stop();
  assert.equal(calls.length,total);
  prefs.broadcast=false;
  sound.follow(s,"1-1",true);
  assert.ok(!active);
  sound.run(s,0);
});
