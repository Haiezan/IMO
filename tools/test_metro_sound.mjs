import test from "node:test";
import assert from "node:assert/strict";
import {announcement,phrases,reminders} from "../dist/client/metro/announcements.js";
import {placeClips} from "../dist/client/metro/place-clips.js";
import {pa,city} from "../dist/client/metro/pa-clips.js";
import {reaction,lessons,soundscape} from "../dist/client/metro/audio.js";

import {schoolLines,schoolText,schoolScenes} from "../dist/client/metro/students.js";
import {lines,roleLines,roleScenes,identities,passengerPicker,passengerScene,scenes} from "../dist/client/metro/passengers.js";

test("seven independent decks, four voices, no adjacent duplicate or off-topic egg",()=>{
  const all=Object.values(lines).flat();
  assert.equal(new Set(all.map(row=>row[0])).size,36);
  assert.equal(all.filter(row=>row[4]).length,6);
  for(const random of [()=>0,()=>.99999,Math.random]){
    const pick=passengerPicker(random);
    for(const [scene,rows] of Object.entries(lines)){
      let previous;
      for(let i=0;i<8;i++){
        const round=new Set(),voices=new Set();
        for(const _ of rows){
          const clip=pick(scene);
          assert.equal(clip.scene,scene);
          assert.notEqual(clip.text,previous);
          previous=clip.text;
          round.add(clip.text);voices.add(clip.speaker);
          const row=rows.find(r=>r[0]===clip.text);
          assert.equal(clip.offset,row[2]/1000);
          assert.equal(clip.duration,row[3]/1000);
          assert.equal(clip.rare,!!row[4]);
        }
        assert.equal(round.size,rows.length);
        assert.equal(voices.size,4);
      }
    }
    const labels=Object.keys(scenes);
    for(const [mood,keys] of [["unhappy",labels.slice(0,3)],["cheer",labels.slice(3)]]){
      assert.deepEqual(new Set(keys.map(()=>pick(mood).scene)),new Set(keys));
    }
  }
});

function experience({load=0,delay=0,waiting=0,jam=0,happy=100,lost=0,journeys=[],selection,second=0}={}){
  const old={t:0,happy:100,lost:0,trains:[{line:1,number:1,load:0}]};
  const city={t:1,happy,lost,places:[{cap:12,jam}],info:{waiting:[waiting],delay:[delay]},
    trains:[{line:1,number:1,load,capacity:10,status:"出发"},{line:2,number:1,load:second,capacity:8}]};
  return passengerScene(old,city,{journeys},selection);
}
test("score, station crowds, long waits and full cars are distinct",()=>{
  assert.equal(experience({happy:80,lost:2}),undefined);
  assert.equal(experience({delay:80}),undefined);
  assert.equal(experience({waiting:1,delay:36}).scene,"wait");
  assert.equal(experience({waiting:12,jam:4}).scene,"platform");
  assert.equal(experience({waiting:11,jam:4}),undefined);
  assert.equal(experience({load:8}),undefined);
  const full=experience({load:9});
  assert.equal(full.scene,"crowded");
  assert.ok(!full.valid({trains:[{line:1,number:1,load:0,capacity:10}]}));
  assert.equal(experience({load:0,second:8,selection:"1-1"}),undefined);
  assert.equal(experience({load:3,second:8,selection:"1-1"}).scene,"space");
  assert.equal(experience({load:3,second:8,selection:"2-1"}).scene,"crowded");
});
test("only confirmed journeys match the selected train",()=>{
  for(const event of ["arrival","transfer","onTime"]){
    const journeys=[[event,1,1,0]];
    assert.equal(experience({journeys}).stop,0);
    assert.equal(experience({journeys}).scene,event);
    assert.equal(experience({journeys,selection:"2-1"}),undefined);
    assert.equal(experience({journeys,lost:2}),undefined);
    assert.equal(experience({journeys,load:10}).scene,"crowded");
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
      assert.ok(opts.before());
      calls.push(chunk.text);
      active=opts;
    },
    stop(){active?.done();active=null;}
  };
  const prefs={level:100,broadcast:true,voice:true,reminders:true};
  let caption;
  const sound=soundscape({volume:()=>100},prefs,assert.fail,item=>caption=item);
  t.after(()=>{sound.dispose();delete globalThis.narration;delete globalThis.document;});
  const clock=key=>sound.update(s,s,"clock",{frames:[],unlocked:[]},false,8,key);
  clock(null);
  assert.deepEqual(calls,[]);
  sound.follow(s,"1-1",true);
  clock("1-1");
  sound.follow(s,"2-1",true);
  assert.equal(caption.train,"2-1");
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
  assert.equal(caption.stop,1);
  assert.equal(caption.train,null);
  sound.unfollow();
  assert.ok(!active);
  assert.equal(caption,null);
  const passing={...s,t:22,event:{name:"车站关闭",stop:1,passed:21}};
  sound.update({...s,t:19},passing,"clock",{frames:[],unlocked:[]},false,1,null);
  assert.equal(calls.at(-1),"本站临时关闭，列车将不停车通过。");
  assert.equal(caption.stop,1);
  assert.equal(caption.text,calls.at(-1));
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

test("role bank matches nine identities, with separate decks and suitable voices",()=>{
  assert.deepEqual(new Set([...Object.keys(roleLines),...Object.keys(schoolScenes)]),new Set(Object.keys(roleScenes)));
  assert.deepEqual(new Set(Object.values(roleScenes).map(row=>row[0])),new Set(Object.keys(identities)));
  assert.equal(new Set(Object.values(roleLines).flat().map(row=>row[0])).size,31);
  const pick=passengerPicker(()=>.3);
  for(const [key,rows] of Object.entries(roleLines)){
    const heard=new Set();
    for(const _ of rows){
      const clip=pick(key);
      assert.equal(clip.specific,true);
      assert.equal(clip.role,roleScenes[key][0]);
      heard.add(clip.text);
      if(clip.role==="elder")assert.match(clip.speaker,/长者/);
      if(["commuter","student","business"].includes(clip.role))assert.match(clip.speaker,/青年/);
    }
    assert.equal(heard.size,rows.length);
  }
  for(const key of Object.keys(lines)){
    for(let i=0;i<10;i++){
      assert.match(pick(key,"elder").speaker,/长者/);
      assert.match(pick(key,"student").speaker,/青年/);
    }
  }
});

test("trip and source must still match after downloading speech",()=>{
  const city={t:7,places:[{}],info:{waiting:[1],delay:[6]},trains:[],
    people:{waiting:[{student:1}],voices:[["class","student",0]]}};
  const scene=passengerScene({t:6},city,{});
  assert.equal(scene.role,"student");
  assert.equal(scene.stop,0);
  assert.ok(scene.valid(city));
  city.people.voices=[["class","commuter",0]];
  assert.equal(passengerScene({t:6},city,{}),undefined);
  assert.ok(!scene.valid(city));
  city.trains=[{line:1,number:2,load:3,capacity:8,profiles:{commuter:3}}];
  city.people.voices=[["office","commuter",1,2]];
  const ride=passengerScene({t:6},city,{},"1-2");
  assert.equal(ride.index,"1-2");
  assert.ok(!ride.valid(city,"1-1"));
  city.people.voices=[];
  assert.ok(!ride.valid(city,"1-2"));
  const result={speakers:[["campus","student",1,2,0]]};
  const arrival=passengerScene({t:6},city,result);
  assert.equal(arrival.scene,"campus");
  assert.equal(arrival.stop,0);
  assert.ok(!arrival.valid({...city,t:8}));
  assert.equal(passengerScene({t:6},city,result,"1-1"),undefined);
});

test("an actual crowded car takes precedence over a pleasant outing",()=>{
  const s={t:10,places:[{}],trains:[{line:1,number:1,load:10,capacity:10,profiles:{elder:10}}],
    people:{waiting:[{}],voices:[["tour","visitor",0]]}};
  const event=passengerScene({t:9},s,{});
  assert.equal(event.scene,"crowded");
  assert.equal(event.role,"elder");
  s.trains[0].profiles={student:10};
  assert.ok(!event.valid(s));
  s.trains[0].load=1;
  assert.equal(passengerScene({t:9},s,{}).scene,"tour");
});

test("school trips rotate age-specific lines and never give adult audio to younger riders",()=>{
  const pick=passengerPicker(()=>.7);
  for(const [key,[role]] of Object.entries(schoolScenes)){
    const choices=schoolLines[key]||schoolText[key];
    const seen=new Set();
    for(const _ of choices){
      const item=pick(key);
      assert.equal(item.role,role);
      if(schoolLines[key]){
        assert.ok(item.school);
        assert.match(item.speaker,/青年/);
        assert.ok(schoolLines[key].some(([text,,start])=>item.text===text&&item.offset===start/1000));
      }else{
        assert.ok(item.silent);
        assert.ok(choices.includes(item.text));
      }
      seen.add(item.text);
    }
    assert.equal(seen.size,choices.length);
  }
  for(const key of Object.keys(scenes)){
    for(const role of ["primary","secondary"]){
      const item=pick(key,role);
      assert.ok(item.silent);
      assert.equal(item.offset,undefined);
      assert.notEqual(pick(key,role).text,item.text);
    }
  }
});

test("a network-wide score change cannot suppress a witnessed school arrival",()=>{
  const s={t:70,happy:98,places:[{}],trains:[{line:1,number:1,load:0,capacity:10}]};
  const result={speakers:[["secondaryHome","secondary",1,1,0]],journeys:[["onTime",1,1,0]]};
  const event=passengerScene({t:69,happy:100},s,result);
  assert.equal(event.scene,"secondaryHome");
  assert.equal(event.stop,0);
  assert.equal(passengerScene({t:69,happy:100},s,{journeys:result.journeys}),undefined);
});
