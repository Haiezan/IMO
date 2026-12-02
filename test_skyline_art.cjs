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
  const scene=vm.createContext({skylineWind:()=>0});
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

test("the hook clears both loads and the slings retract toward the trolley",()=>{
  const scene=vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-art.js"),"utf8"),scene);
  let hookY,slings;
  scene.skyHook=(_ctx,_x,y)=>{hookY=y;};
  scene.skyRod=(_ctx,x,y,a,b)=>slings.push({y,length:Math.hypot(a-x,b-y)});
  for(const [W,H] of [[320,410],[605,342],[768,655],[1325,576],[710,190]]){
    for(const roof of [false,true]){
      const n=9,pose=scene.skyWorkCamera(W,H,Array(n+1).fill(0),roof,true);
      const s=scene.skyCraneScale(W,H),h=pose.w*.32,roofY=pose.y-n*h;
      const y=roofY-h-pose.liftGap;
      assert.ok(roofY<H*.90,"the receiving roof stays visible");
      assert.ok(pose.liftGap>=H*.30);
      function frame(retract){
        slings=[];
        scene.skyHoist({},W/2,y,pose.w,s,roof,retract);
        assert.ok(hookY-9*s>=52*s,"pulley stays below the trolley");
        return {hookY,slings};
      }
      const loaded=frame(0),moving=frame(.5),cleared=frame(1);
      assert.equal(loaded.slings.length,2);
      assert.ok(loaded.slings[0].y<y-h*(roof?1.18:.52),"apex clears the ridge");
      assert.ok(loaded.hookY>moving.hookY && moving.hookY>cleared.hookY);
      for(let i=0;i<2;i++)assert.ok(moving.slings[i].length<loaded.slings[i].length);
      assert.equal(cleared.slings.length,0);
    }
  }
});

test("only a safe landing animates the engineering fittings on both lighting passes",()=>{
  const scene=vm.createContext({skylineWind:()=>0});
  vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-art.js"),"utf8"),scene);
  const ctx={save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fill(){},
    setLineDash(){},rotate(){},scale(){},translate(){}};
  scene.skyCanvas=()=>ctx;
  scene.skySceneBackground=scene.skyGround=scene.skyBuilding=scene.skyHeightRuler=scene.skyHook=scene.skyRod=()=>{};
  const passes=[];
  scene.skyFloor=(...args)=>passes.push(args[10]);
  const run={site:3,dropTicks:27,damage:0,age:0,floors:[{offset:0}]};
  const motion={hook:0,velocity:0,x:0};
  for(const card of ["brace","damper"]){
    for(const [flags,expected] of [[{},[.5,.5]],[{unsafe:true},[0,0]],[{mark:"MISS"},[0]],[{reduced:true},[0,0]]]){
      const impact={mark:"GOOD",progress:.5,offset:.2,...flags};
      scene.skyConstruction({clientWidth:390,clientHeight:540},run,motion,card,27,{tick:0,...motion,impact},null,10);
      assert.deepEqual(passes.splice(0),expected);
    }
  }
});

test("the hook swings below its trolley and the curved flight reaches the predicted contact",()=>{
  const scene=vm.createContext({skylineWind:()=>0});
  vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-art.js"),"utf8"),scene);
  let pose,angle,position,hook,rail;
  const ctx={save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fill(){},
    setLineDash(){},ellipse(){},scale(){},rotate(a){angle=a;},translate(x,y){position={x,y};}};
  scene.skyCanvas=()=>ctx;
  scene.skySceneBackground=scene.skyBuilding=scene.skyHeightRuler=scene.skyFloor=scene.skyRod=()=>{};
  scene.skyGround=(_ctx,W,H,camera)=>{pose=camera;};
  scene.skyHook=(_ctx,x,y,s,trolley)=>{hook=x;rail=trolley;};
  const run={site:3,dropTicks:27,driftTime:.09,damage:0,age:0,floors:[{offset:0}]};
  for(const [clientWidth,clientHeight] of [[320,410],[605,342],[1325,576]]){
    for(const side of [-1,1]){
      const motion={hook:side*.13,trolley:0,velocity:-side,x:0,windDrift:side*.08};
      function frame(tick,release){
        scene.skyConstruction({clientWidth,clientHeight},run,motion,"damper",tick,release,null,10);
      }
      frame(0,null);
      assert.ok((hook-rail)*side>0 && (position.x-hook)*side>0);
      assert.ok(angle*side<0);
      const start=position,release={tick:0,...motion};
      frame(0,release);assert.deepEqual(position,start);
      for(const t of [9,18,27]){
        motion.trolley+=.12;motion.hook-=.22;
        frame(t,release);
        const fraction=t/27;
        const expected=side*(.13-.09*fraction+.08*fraction**2);
        assert.ok(Math.abs((position.x-pose.x)/pose.w-expected)<1e-9);
      }
      assert.ok(Math.abs(position.y-(pose.y-pose.w*.32))<1e-9);
      assert.ok(Math.abs(angle)<1e-9);
      assert.equal(hook,rail);
    }
  }
});

test("work encounters rotate with quiet gaps and survive the change to the next floor",()=>{
  const run={clock:0,seed:42,floors:[{},{}]};
  const kinds=new Set();
  for(let sec=0;sec<87;sec++){
    const event=art.skyWorkCameo(run,sec*60,false);
    assert.deepEqual(event,art.skyWorkCameo({...run,clock:sec*60},0,false));
    assert.equal(art.skyWorkCameo(run,sec*60,true),null);
    assert.equal(art.skyWorkCameo({...run,tutorial:true},sec*60,false),null);
    if(sec<3 || (sec-3)%12>9)assert.equal(event,null);
    if(!event)continue;
    kinds.add(event.kind);
    assert.ok(event.p>=0 && event.p<1);
    if(event.kind==="resident")assert.equal(art.skyWorkCameo({...run,floors:[]},sec*60,false),null);
  }
  assert.deepEqual(kinds,new Set(["climbUp","climbDown","talk","resident","birds","aircraft","parachute"]));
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

test("sun and crescent rise in the east and set in the west without overlapping",()=>{
  const scene=vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-scenery.js"),"utf8"),scene);
  scene.skyLandLayers=()=>({});
  function render(ms){
    const alpha={sun:0,moon:0,halo:0};
    let center;
    const halo={addColorStop(){}};
    const ctx={
      globalAlpha:1,save(){},restore(){},scale(){},drawImage(){},
      createLinearGradient(){return {addColorStop(){}};},
      createRadialGradient(){return halo;},
      fillRect(){if(this.fillStyle===halo)alpha.halo=this.globalAlpha;}
    };
    scene.skyOval=(brush,x,y,rx,ry)=>{
      if(rx===ry && rx===19){alpha.sun=brush.globalAlpha;center={x,y};}
    };
    scene.skyCrescent=(brush,x,y)=>{alpha.moon=brush.globalAlpha;center={x,y};};
    scene.skyPaintLandscape(ctx,1000,400,0,ms,true);
    return {alpha,center};
  }
  for(let ms=0;ms<=120000;ms+=250){
    const {sun,moon,halo}=render(ms).alpha;
    assert.ok(sun===0 || moon===0,"two discs at "+ms+" ms");
    assert.equal(halo,sun);
  }
  for(const [ms,sun,moon] of [[40000,1,0],[77000,.5,0],[80000,0,0],[83000,0,.5],
    [99000,0,1],[117000,0,.5],[120000,0,0],[123000,.5,0]]){
    assert.deepEqual(render(ms).alpha,{sun,moon,halo:sun});
  }
  const [east,peak,west]=[86000,100000,114000].map(ms=>render(ms).center);
  assert.ok(east.x<peak.x && peak.x<west.x);
  assert.ok(peak.y<east.y && peak.y<west.y);
  assert.deepEqual([east,peak,west],[12000,40000,68000].map(ms=>render(ms).center));
});
