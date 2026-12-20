import test from "node:test";
import assert from "node:assert/strict";
import {begin,aim,ends,hitTrack,proposal} from "../dist/client/metro/direct.js";

import {routeStatus,lineLegend} from "../dist/client/metro/routes.js";

test("legend distinguishes crowded, closed and disrupted lines and links the shared stop",()=>{
  const s=setup([0,1],[1,2]),[a,b]=s.lines;
  s.places.forEach((p,i)=>Object.assign(p,{cap:20,hub:i===1,name:"站"+i}));
  assert.equal(routeStatus(s,a)[0],"正常");
  s.info.waiting[1]=15;
  assert.equal(routeStatus(s,a)[0],"拥挤");
  s.info.waiting[1]=20;
  assert.equal(routeStatus(s,b)[0],"拥堵");
  s.event={name:"列车故障",line:1};
  assert.equal(routeStatus(s,a)[0],"故障");
  assert.equal(routeStatus(s,b)[0],"拥堵");
  s.event={name:"车站关闭",stop:1};
  assert.equal(routeStatus(s,b)[0],"封站");
  const html=lineLegend({s,highlight:a.id});
  assert.match(html,/站1 · 封站/);
  assert.match(html,/aria-label="换乘 2 号线"/);
});

const modes={"地铁":[12,0,100,1,1000]};
function setup(...routes){
  const s={places:Array.from({length:6},(_,i)=>({x:i*100,y:0,built:true})),
    info:{waiting:Array(6).fill(0)},nextId:1,mode:"sandbox",water:[],hills:[],research:[],fleet:4,
    rates:{station:60,rail:65,slope:55,mountain:150,elevated:35,underground:35,tunnel:175,
      launch:115,car:35,seats:0,expressSeats:0,speed:0,shuttle:0}};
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

import {layoutSigns,legend,symbol} from "../dist/client/metro/icons.js";

test("legend and station details share 12 unique signs including custom stops",()=>{
  const signs=Array.from({length:12},(_,i)=>symbol(i-1));
  assert.equal(new Set(signs).size,12);
  for(const sign of signs)assert.ok(legend().includes(sign));
  assert.equal(symbol(-1),symbol(undefined));
});

test("crowded labels respect boundaries and keep the busiest destination",()=>{
  const s=setup();
  s.places=[{x:270,y:120,kind:0,name:"家园",cap:12},{x:140,y:118,kind:1,name:"中心",cap:20}];
  s.info={waiting:[7,0],flows:[[0,1,7]]};
  const view={project:p=>p,scale:1,caps:[],w:300,h:240,mode:0,blocked:[]};
  const ui={labels:1,largeSigns:true};
  const [a,b]=layoutSigns(s,ui,view);
  assert.equal(a.badge.tickets.items[0].stop,1);
  assert.equal(a.badge.value,"7");
  assert.ok(a.x+(a.badge.x+a.badge.width)*a.z<=view.w);
  assert.equal(b.label.value,"办公区");
  assert.equal(layoutSigns(s,{labels:2},view)[0].label,undefined);
  const simple=layoutSigns(s,ui,{...view,mode:1});
  assert.equal(simple[0].badge,undefined);
  const exported=layoutSigns(s,ui,{...view,exporting:true});
  assert.equal(exported[0].label.value,"家园");
});

test("the overview prioritizes stops, shrinking only closely spaced signs",()=>{
  const s=setup();
  s.places=[{x:50,y:70},{x:74,y:70},{x:220,y:160}].map(p=>({...p,kind:0,name:"居民区",cap:16}));
  s.info={waiting:[0,0,0],flows:[]};
  const view={project:p=>p,scale:1,caps:[],w:300,h:240,mode:0,blocked:[]};
  const [a,b,c]=layoutSigns(s,{labels:0},view);
  assert.ok(a.z*a.radius+b.z*b.radius<24);
  assert.equal(a.label,undefined);
  assert.equal(c.z,1);
  assert.equal(c.label.value,"居民区");
});

import {ticketRows,seatPlan,waitingFor} from "../dist/client/metro/riders.js";

test("small queues show each rider and keep same-kind destinations distinct",()=>{
  const city=setup();
  city.places[1].kind=city.places[2].kind="school";
  city.info.flows=[[0,1,2],[3,2,4],[0,2,1]];
  const tickets=waitingFor(city,0);
  assert.deepEqual(tickets,[[1,2],[2,1]]);
  assert.deepEqual(ticketRows(tickets,3)[0].items.map(i=>i.stop),[1,1,2]);
  assert.deepEqual(ticketRows(waitingFor(city,5),0),[]);
  assert.deepEqual(waitingFor({...city,info:{flows:[]}},0),[]);
});

test("every compact label counts omitted riders, not the number of hidden destinations",()=>{
  const rows=ticketRows([[8,14],[1,7],[3,6],[4,4],[5,3],[6,2]],36);
  assert.ok(rows.length>=2);
  for(const {items,width} of rows){
    assert.ok(width<=124);
    assert.equal(items.reduce((sum,t)=>sum+t.n,0),36);
    assert.equal(items.at(-1).stop,undefined);
  }
  assert.equal(rows.at(-1).items.at(-1).n,22);
});

import {coaches,hitCoach,serviceSigns,arrowFractions,separateTrains,separateShared,spanKey} from "../dist/client/metro/coaches.js";

test("seat maps preserve stop zero, all destinations, and individual empty seats",()=>{
  const t={capacity:16,destinations:[[0,4],[2,3]]};
  const [a,b]=seatPlan(t,2);
  assert.deepEqual(a,{load:4,stops:[0,0,2,2,null,null,null,null]});
  assert.deepEqual(b,{load:3,stops:[0,0,2,null,null,null,null,null]});
  assert.equal(seatPlan({...t,capacity:8},1)[0].load,7);
  assert.deepEqual(seatPlan({capacity:3,destinations:[]},1)[0].stops,[null,null,null]);
});

test("reserve and research seats balance across every train length",()=>{
  for(let count=1;count<=5;count++){
    for(const size of [1,3,4,6,8,11,16,19]){
      const capacity=size*count+2;
      for(let n=0;n<=capacity;n++){
        const cars=seatPlan({capacity,destinations:[[2,n]]},count);
        assert.equal(cars.flatMap(c=>c.stops).length,capacity);
        assert.equal(cars.reduce((sum,c)=>sum+c.load,0),n);
        assert.ok(cars.every(c=>c.stops.filter(v=>v===null).length===c.stops.length-c.load));
      }
    }
  }
});

test("coaches fit a short rail in both directions and wrap around a loop",()=>{
  const s=setup([0,1]),l=s.lines[0];
  l.cars=5;
  const t={capacity:40,seats:seatPlan({capacity:40,destinations:[]},5)};
  for(const scale of [.55,1,3]){
    for(const u of [0,.25,.5,.9,1]){
      const poses=coaches(s,l,{a:0,b:1,u,i:0},t,scale,false);
      const back=coaches(s,l,{a:1,b:0,u,i:0},t,scale,false);
      for(const [j,p] of poses.entries()){
        assert.ok(p.x-p.hw/scale>0&&p.x+p.hw/scale<100);
        assert.ok(Math.abs(p.x+back[j].x-100)<.01);
        if(j)assert.ok((poses[j-1].x-p.x)*scale>=p.hw+poses[j-1].hw);
      }
    }
  }
  const ring=setup([0,1,2,3]),loop=ring.lines[0];
  Object.assign(loop,{loop:true,cars:5});
  Object.assign(ring.places[2],{x:100,y:100});
  Object.assign(ring.places[3],{x:0,y:100});
  const at=(a,b,u)=>coaches(ring,loop,{a,b,u,i:0},t,1,false);
  const before=at(3,0,1),after=at(0,1,0);
  assert.ok(after.every((p,j)=>distance(p,before[j])<.001));
});

test("taps on rotated seat rows distinguish the engine from a trailer",()=>{
  const s=setup([0,5]),l=s.lines[0];
  s.places[5].y=500;l.cars=2;
  const t={capacity:16,seats:seatPlan({capacity:16,destinations:[]},2)};
  const cars=coaches(s,l,{a:0,b:5,u:.5,i:1},t,1,true);
  for(const [i,p] of cars.entries()){
    const at={x:p.x+Math.cos(p.angle)*(p.hw-3),y:p.y+Math.sin(p.angle)*(p.hw-3)};
    assert.equal(hitCoach(cars,at,1).field,i?"cars":"count");
  }
  assert.equal(hitCoach(cars,s.places[0],1),undefined);
});

function overlap(p,q,scale){
  const dx=(p.x-q.x)*scale,dy=(p.y-q.y)*scale;
  const extent=(v,a)=>Math.abs(Math.cos(a-v.angle))*v.hw+Math.abs(Math.sin(a-v.angle))*v.hh;
  return Math.min(...[p.angle,q.angle,p.angle+Math.PI/2,q.angle+Math.PI/2].map(a=>
    extent(p,a)+extent(q,a)-Math.abs(dx*Math.cos(a)+dy*Math.sin(a))));
}

test("arrow signs follow actual departures, including pending turns and legacy rings",()=>{
  const l={id:3,loop:true,count:2};
  assert.deepEqual(serviceSigns(l),[1]);
  l.directions=[-1,-1];
  assert.deepEqual(serviceSigns(l),[-1]);
  const active=new Map([["3-1",{direction:1}]]);
  assert.deepEqual(serviceSigns(l,active),[1,-1]);
  l.loop=false;
  assert.deepEqual(serviceSigns(l),[1,-1]);
  assert.deepEqual(arrowFractions(70),[]);
  for(const span of [120,500,1200]){
    const arrows=arrowFractions(span);
    assert.ok(arrows.length>=2);
    for(const u of arrows)assert.ok(Math.min(u,1-u)*span>=32&&Math.abs(u-.5)*span>=19);
  }
});

test("opposite coaches clear corners and keep their own hit areas on a loop, including the seam",()=>{
  const s=setup([0,1,2]),l=s.lines[0];
  Object.assign(l,{count:2,cars:3,loop:true,directions:[1,-1]});
  Object.assign(s.places[1],{x:450,y:50});
  Object.assign(s.places[2],{x:205,y:-120});
  const train={capacity:24,seats:seatPlan({capacity:24,destinations:[[2,7]]},3)};
  const before=JSON.stringify([s,train]);
  for(const scale of [.55,1,2])for(const a of l.stops){
    const b=(a+1)%3;
    for(let i=0;i<=24;i++)for(let j=0;j<=24;j++){
      const left=coaches(s,l,{i:0,a,b,u:i/24},train,scale,false);
      const right=coaches(s,l,{i:1,a:b,b:a,u:j/24},train,scale,false);
      separateTrains([left,right],scale);
      for(const p of left)for(const q of right)assert.ok(overlap(p,q,scale)<0);
      const visible=[...left,...right];
      for(const p of visible)assert.equal(hitCoach(visible,p,scale).index,p.index);
    }
  }
  assert.equal(JSON.stringify([s,train]),before);
});

test("shuttles and different lines traversing a shared section in opposite stop order stay selectable",()=>{
  const s=setup([0,5],[5,0]);
  const [l,r]=s.lines,train={capacity:8,seats:[{}]};
  for(const k of [.55,1,3]){
    const pose=(line,i,a,b)=>coaches(s,line,{i,a,b,u:.5},train,k,true);
    const a=pose(l,0,0,5),b=pose(l,1,5,0);
    separateTrains([a,b],k);
    assert.ok(overlap(a[0],b[0],k)<0);
    const p=pose(l,0,0,5),q=pose(r,0,5,0);
    separateShared(new Map([[l,[p]],[r,[q]]]),new Set([spanKey(5,0)]),k);
    assert.ok(overlap(p[0],q[0],k)<0);
    for(const car of [...p,...q])assert.equal(hitCoach([...p,...q],car,k).id,car.id);
  }
});

import {trainPlayback} from "../dist/client/metro/map.js";

test("four same-direction trains leave room for trailers across the loop seam",()=>{
  const s=setup([0,1,2,3]),l=s.lines[0];
  Object.assign(l,{count:4,cars:2,loop:true,directions:[1,1,1,1]});
  s.places=[[0,0],[450,0],[450,350],[0,350]].map(([x,y])=>({x,y}));
  const train={capacity:16,seats:seatPlan({capacity:16,destinations:[[2,7]]},2)};
  for(const k of [.65,1,2]){
    const fleet=[.01,1.2,2.5,3.99].map((t,i)=>{
      const a=Math.floor(t);
      return coaches(s,l,{a,b:(a+1)%4,u:t-a,i},train,k,false);
    });
    assert.ok(fleet[0][0].cell<=15);
    separateTrains(fleet,k);
    for(const car of fleet.flat()){
      for(const other of fleet.flat()){
        if(car.index!==other.index)assert.ok(overlap(car,other,k)<0);
      }
      assert.equal(hitCoach(fleet.flat(),car,k).index,car.index);
    }
  }
});

test("duplicate or jittery replies never restart cruise motion at any game speed",()=>{
  for(const speed of [1,2,4,8]){
    const player=trainPlayback();
    let tick=0,previous=0,next=0,index=0;
    for(let ms=0;ms<=20000;ms+=10){
      if(ms>=next){
        const t=Math.floor(ms*speed/1000),n=Math.max(1,t-tick);
        const frames=Array.from({length:n},(_,i)=>[[1,0,0,1,.3+(t-n+i+1)/1000,0,8]]);
        player.push(t,frames,speed,ms);
        next=ms+[800,750,900,710,810,830][index++%6];
        tick=t;
      }
      const p=player.positions(ms)[0].u;
      if(ms>=3000)assert.ok(p>previous&&p-previous<.00002*speed);
      previous=p;
    }
  }
});

test("new trains start at dispatch, pause and edits snap to authoritative frames",()=>{
  const player=trainPlayback(),at=u=>[[1,0,0,1,u,0,8]];
  player.push(0,[[]],4,0);
  player.push(3,[at(0),at(.25),at(.5)],4,800);
  assert.equal(player.positions(800)[0].u,0);
  assert.ok(player.positions(1100)[0].u>0);
  player.push(3,[at(.5)],0,1100);
  assert.equal(player.positions(5000)[0].u,.5);
  player.push(3,[[]],0,5000);
  assert.deepEqual(player.positions(6000),[]);
});

test("long-lived cities keep distinct spans over a thousand stations",()=>{
  assert.notEqual(spanKey(0,1002),spanKey(1,2));
  assert.equal(spanKey(1002,0),spanKey(0,1002));
  const s=setup([0,1002,1,2]),l=s.lines[0];
  s.places[1002]={x:-420,y:828,built:true};
  assert.equal(curve(s,l,0,1002).q,s.places[1002]);
  assert.equal(curve(s,l,1,2).q,s.places[2]);
});

import {camera,matches} from "../dist/client/metro/atlas.js";
import {chevrons,detailLevel} from "../dist/client/metro/map.js";
import {railSpacing} from "../dist/client/metro/coaches.js";

test("orientation and extent preserve minimap positions and the visible viewport",()=>{
  for(const portrait of [false,true])for(const span of [1,3.43,9]){
    const size=portrait?{w:680,h:1020}:{w:1020,h:680};
    const whole=camera(size,portrait,span,1,0,0);
    const point={x:500-290*span,y:330+130*span};
    const [u,v]=whole.project(point);
    const zoom=camera(size,portrait,span,4,-4*u*whole.base,-4*v*whole.base);
    assert.deepEqual(zoom.locate(u,v),point);
    for(const [i,[start,end]] of zoom.box.entries()){
      assert.equal(whole.box[i][0],0);
      assert.equal(whole.box[i][1],whole.bounds[i]);
      assert.ok(Math.abs((end+start-zoom.bounds[i])/2-[u,v][i])<.0001);
    }
  }
});

test("city search ranks exact lines and the worst platform by capacity",()=>{
  const s={places:[{name:"西关",cap:30},{name:"西关新城",cap:8}],info:{waiting:[12,7]},
    lines:[{id:112,name:"跨江"},{id:12,name:"港口"}]};
  assert.equal(matches(s,"").stops[0].i,1);
  assert.equal(matches(s,"西关").stops[0].i,0);
  assert.equal(matches(s,"12").lines[0].id,12);
  assert.equal(matches(s,"跨江").lines[0].id,112);
});

test("overview and district symbols restore cars and seats on zoom",()=>{
  const s=setup([0,5]),l=s.lines[0];
  l.cars=2;
  const train={capacity:16,load:5,seats:seatPlan({capacity:16,destinations:[[1,5]]},2)};
  for(const [scale,detail] of [[.28,0],[.58,1],[1.2,2]]){
    assert.equal(detailLevel(scale,1,124),detail);
    const cars=coaches(s,l,{a:0,b:5,i:0,u:.5},train,scale,false,detail);
    assert.equal(cars.length,detail===2?2:1);
    assert.equal(!!cars[0].compact,detail!==2);
    assert.equal(hitCoach(cars,cars[0],scale).index,0);
  }
});

test("paired arrows and trains share travel direction and separate before meeting",()=>{
  const s=setup([0,5]),l=s.lines[0],train={capacity:8,seats:[{}]};
  for(const k of [.65,1,2]){
    const spacing=railSpacing(k);
    const arrows=chevrons(curve(s,l,0,5),[1,-1],k,spacing,2,true);
    assert.ok(arrows.length>=4);
    for(const {angle,y} of arrows)assert.ok(Math.abs(y*k-spacing*Math.cos(angle))<1e-6);
    let prior=0;
    for(let t=0;t<=100;t++){
      const a=coaches(s,l,{i:0,a:0,b:5,u:.5},train,k,false);
      const b=coaches(s,l,{i:1,a:5,b:0,u:.5-.38*(1-t/100)},train,k,false);
      separateTrains([a,b],k,spacing);
      const y=a[0].y*k;
      assert.ok(y>=prior-.001&&y>=spacing-.001);
      if(t)assert.ok(y-prior<2);
      assert.ok(overlap(a[0],b[0],k)<0);
      prior=y;
    }
  }
});

import {join,joins,splitPreview,accessDraft,quote as projectCost} from "../dist/client/metro/reshape.js";

test("ranked construction and split quotes agree with the host's upgraded prices",()=>{
  const s=setup();
  Object.assign(s.rates,{station:30,rail:50,slope:40,elevated:10,launch:50,car:16,expressSeats:10});
  s.places.forEach(p=>p.built=false);
  s.places[1].x=40;s.places[2].x=140;
  const l={...proposal(s),id:1,stops:[0,1,2],heights:[0,1,0],cars:2,express:true};
  const q=projectCost(s,l,{"地铁":[8,0,100,1,1200]});
  assert.deepEqual([q.error,q.cost,q.capacity],["",346,32]);
  assert.equal(splitPreview(s,l,1).cost,166);
  s.places[1].x=39;
  assert.equal(projectCost(s,l,modes).error,"坡度太陡");
});

test("backward business drag extends only unambiguous aligned approaches",()=>{
  const s=setup([2,1]);
  s.mode="business";s.cash=10000;s.maxLines=5;s.places[3].built=false;
  const stroke=begin(s,3,null,null);
  const edit=aim(s,stroke,2,modes);
  assert.equal(edit.kind,"延长");
  assert.deepEqual(edit.d.stops,[3,2,1]);
  assert.deepEqual(stroke.path,[3,2]);
  assert.equal(aim(s,stroke,1,modes).d.id,undefined);
  assert.equal(aim(s,begin(s,3,null,null),1,modes).d.id,undefined);
  s.lines.push({...s.lines[0],id:2,stops:[2,5]});
  assert.equal(aim(s,begin(s,3,null,null),2,modes).d.id,undefined);
});

test("through service sorts by alignment, rejects branches and distinguishes a closing arc",()=>{
  const s=setup([0,1],[2,1],[1,0],[0,4,5],[4,3]);
  const [a,b,c,d,e]=s.lines;
  assert.deepEqual(join(s,a,b).stops,[0,1,2]);
  assert.equal(join(s,a,c),undefined);
  assert.equal(join(s,d,e),undefined);
  assert.equal(joins(s)[0].turn,1);
  const arc=setup([0,1,2],[0,3,2]);
  const merged=join(arc,...arc.lines);
  assert.deepEqual(merged.stops,[0,1,2,3]);
  assert.equal(merged.ring,true);
  assert.equal(joins(arc,arc.lines[0]).length,1);
  arc.lines[0].heights[0]=1;
  assert.equal(join(arc,...arc.lines),undefined);
});

test("ring split preview retains every edge and upgrades both transfers for free",()=>{
  const s=setup([0,1,2,3,4,5]),l=s.lines[0];
  l.loop=true;l.count=5;
  const split=splitPreview(s,l,0,3);
  assert.deepEqual(split.left,[0,1,2,3]);
  assert.deepEqual(split.right,[3,4,5,0]);
  assert.equal(split.n,3);
  assert.equal(split.cost,0);
  assert.ok(splitPreview(s,l,2,2).error);
});

test("district drafts preserve heights and ignore old interchange fees",()=>{
  const s=setup([1,2]);
  s.lines[0].heights=[-1,0];
  s.development={plan:{id:1,insert:0,stop:0}};
  assert.deepEqual(accessDraft(s).heights,[0,-1,0]);
  assert.deepEqual(s.lines[0].stops,[1,2]);
  s.development.plan={stops:[1,2,3],hubAt:2};
  const d=accessDraft(s),q=projectCost(s,d,modes);
  assert.equal(d.hubAt,undefined);
  assert.equal(q.cost,projectCost(s,{...d,hubAt:2},modes).cost);
});

test("train size follows zoom detail and preserves seat counts and dispatch state",()=>{
  const s=setup([0,5]),l=s.lines[0];l.cars=2;
  const t={capacity:16,load:8,seats:seatPlan({capacity:16,destinations:[[1,8]]},2)};
  const frame={a:0,b:5,i:1,u:.5},before=structuredClone({s,t,frame});
  for(const depth of [0,1,2])for(const large of [false,true]){
    const standard=coaches(s,l,frame,t,1,large,depth);
    for(const size of [.5,.65,1,1.3,1.5]){
      const result=coaches(s,l,frame,t,1,large,depth,size);
      assert.equal(result.length,standard.length);
      result.forEach((p,j)=>{
        assert.ok(Math.abs(p.hw-size*standard[j].hw)<.001);
        assert.ok(Math.abs(p.hh-size*standard[j].hh)<.001);
        assert.equal(hitCoach(result,p,1).j,j);
        if(depth===2)assert.equal(p.car,t.seats[j]);
        else assert.equal(p.load,.5);
      });
      const pose=carPosition(s,l,0,5,1,.5,1,37*size);
      assert.ok(Math.abs(pose.x-(250-37*size))<.001);
    }
  }
  assert.deepEqual({s,t,frame},before);
});

test("resized opposing trains never select adjacent padded target over the car itself",()=>{
  const s=setup([0,5]),l=s.lines[0],t={capacity:8,seats:[{}]};
  for(const size of [.5,.65,1,1.5])for(const detail of [0,1,2]){
    const a=coaches(s,l,{i:0,a:0,b:5,u:.5},t,1,false,detail,size);
    const b=coaches(s,l,{i:1,a:5,b:0,u:.5},t,1,false,detail,size);
    separateTrains([a,b],1,railSpacing(1,detail));
    assert.ok(overlap(a[0],b[0],1)<0);
    for(const car of [a[0],b[0]]){
      const edge={x:car.x,y:car.y-Math.sign(car.y)*car.hh*.9};
      assert.equal(hitCoach([a[0],b[0]],edge,1),car);
    }
  }
});

test("short sections cap enlargement and still allow shrinking a five-car train",()=>{
  const s=setup([0,1]),l=s.lines[0];l.cars=5;
  const t={capacity:40,seats:seatPlan({capacity:40,destinations:[]},5)};
  const pick=k=>coaches(s,l,{a:0,b:1,u:.5,i:0},t,1,false,2,k);
  assert.equal(pick(.5)[0].cell,pick(1)[0].cell*.5);
  assert.equal(pick(1)[0].cell,pick(1.5)[0].cell);
  assert.ok(pick(1.5).every(v=>v.x>v.hw&&v.x+v.hw<100));
});

import {colors,colorNames,ink} from "../dist/client/metro/plan.js";

test("route proposals use free colours and keep existing route identity",()=>{
  assert.equal(colors.length,40);
  assert.equal(colorNames.length,colors.length);
  const palette=Array.from({length:200},(_,i)=>ink(i+1));
  assert.ok(palette.every(c=>/^#[a-f0-9]{6}$/.test(c)));
  assert.equal(new Set(palette).size,palette.length);
  const s=setup();
  for(let i=1;i<=40;i++){
    const draft=proposal(s);
    assert.equal(draft.color,i);
    s.lines.push({...draft,id:s.nextId++});
  }
  s.lines.splice(2,1);
  assert.equal(proposal(s).color,3);
  assert.equal(proposal(s,s.lines.at(-1)).color,40);
});

test("outbound and return coaches share the route ink at every detail level",()=>{
  const s=setup([0,5]),line=s.lines[0];
  line.color=17;
  const t={capacity:8,load:2,seats:seatPlan({capacity:8,destinations:[[1,2]]},1)};
  for(const detail of [0,1,2]){
    for(const [a,b,i] of [[0,5,0],[5,0,1]]){
      const cars=coaches(s,line,{a,b,u:.5,i},t,1,false,detail);
      assert.equal(cars[0].color,ink(17));
    }
  }
});
