"use strict";
const {test,before}=require("node:test");
const assert=require("node:assert/strict");
let T, createKit, createRunner, createRoad, createCourseProps, createParticles, itemNames, obstacleNames;
let autoQuality, renderRatio, mobileShot;

before(async()=>{
  T=await import("./dist/client/speed-chase/three.module.min.js");
  ({autoQuality,renderRatio,mobileShot}=await import("./dist/client/speed-chase/world.js"));
  ({createKit}=await import("./dist/client/speed-chase/world-kit.js"));
  ({createRunner}=await import("./dist/client/speed-chase/world-actors.js"));
  ({createRoad}=await import("./dist/client/speed-chase/world-road.js"));
  ({createCourseProps,createParticles}=await import("./dist/client/speed-chase/world-effects.js"));
  ({itemNames,obstacleNames}=await import("./dist/client/speed-chase/engine.js"));
});

test("automatic quality handles missing hints, phone rotation and tablet load",()=>{
  const tablet={width:1024,height:768,mobile:true,dpr:2};
  assert.equal(autoQuality(tablet),"medium");
  assert.equal(autoQuality({...tablet,memory:0,cores:0}),"medium");
  assert.equal(autoQuality({...tablet,cores:4}),"low");
  assert.equal(autoQuality({...tablet,memory:4}),"low");
  assert.equal(autoQuality({...tablet,width:1366,height:1024}),"low");
  assert.equal(autoQuality({...tablet,width:390,height:844,dpr:3}),"low");
  assert.equal(autoQuality({...tablet,width:844,height:390,dpr:3}),"low");
  assert.equal(autoQuality({...tablet,mobile:false,dpr:3,cores:4}),"medium");
});

test("manual graphics settings keep desktop density and cap mobile framebuffers",()=>{
  for(const [quality,desktop,phone,pixels] of [
    ["low",.8,.9,390000],["medium",1.4,1.15,850000],["high",2,1.5,1500000]
  ]){
    const options={quality,width:844,height:200,dpr:3};
    assert.equal(renderRatio(options),desktop);
    options.mobile=true;
    assert.equal(renderRatio(options),phone);
    assert.ok(renderRatio({...options,preview:true})<phone);
    const ratio=renderRatio({...options,width:1366,height:1024});
    assert.ok(1366*1024*ratio**2<=pixels+1);
  }
});

test("mobile perspective keeps both roles, jumps and all five lanes inside the canvas",()=>{
  const sizes=[[390,500],[844,200],[1024,420],[768,670],[320,560]];
  for(const [w,h] of sizes)for(const view of ["classic","follow","high"])for(const race of [false,true]){
    const shot=mobileShot(w/h,view,race);
    const project=(x,y,z)=>new T.Vector3(x,y,z).project(camera);
    const camera=new T.PerspectiveCamera(42,w/h,.075,170);
    camera.setViewOffset(w,h,-w*shot.shiftX,-h*shot.shiftY,w,h);
    for(const fraction of [0,.5,1])for(const jumping of [0,1]){
      const lead=shot.gap*fraction;
      camera.fov=42+shot.jumpFov*jumping;
      camera.position.set(shot.x,shot.y+jumping*shot.jumpHeight,shot.z+lead*shot.leadScale);
      camera.lookAt(0,shot.focusY+jumping*shot.jumpFocus,-.118);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const lanes=race?[-2,-1,0,1,2]:[-.4,.4];
      for(const lane of lanes)for(const slope of [-.08,.08]){
        const x=lane*shot.lane;
        const depths=race?[-lead,lead]:[-Math.sign(lane)*lead/2];
        for(const z of depths){
          const y=slope*z;
          // The cap, both sides of the head and the front and back of the shoe.
          for(const [dx,dy,dz] of [[0,2.64+jumping*1.23,0],[.62,2,0],[-.62,2,0],[0,0,-.18],[.17,.06,.35]]){
            const p=project(x+dx,y+dy,z+dz);
            assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<1,
              [w,h,view,race,lane,lead,jumping,p.toArray()].join(" "));
          }
        }
      }
      if(!race&&view==="classic"&&fraction===1&&!jumping){
        const near=project(-.4*shot.lane,1.3,lead/2);
        const far=project(.4*shot.lane,1.3,-lead/2);
        assert.ok((far.x-near.x)*w/2>Math.min(148,w*.33));
        const height=(project(.4*shot.lane,2.57,-lead/2).y-project(.4*shot.lane,0,-lead/2).y)*h/2;
        assert.ok(height>=Math.min(h*.32,w*.32));
      }
    }
  }
});

test("room looks take precedence and solo competitors use different models",async()=>{
  const {cast,runnerLook,unlocked}=await import("./dist/client/speed-chase/cast.js");
  assert.equal(Object.keys(cast).length,9);
  assert.equal(Object.keys(cast).filter(id=>unlocked(id,0)).length,7);
  assert.equal(unlocked("robot",29),false);
  assert.equal(unlocked("sport",10),true);
  assert.equal(unlocked("__proto__",10),false);
  for(const skin of Object.keys(cast)){
    const game={skin,config:{seed:7}};
    assert.equal(runnerLook(game,{},0),skin);
    assert.equal(runnerLook(game,{skin},2),skin);
    assert.equal(new Set([0,1,2,3].map(i=>runnerLook(game,{},i))).size,4);
  }
});

test("joint poses move in 3D, sprint reuses buffers and release is idempotent",async()=>{
  const {cast}=await import("./dist/client/speed-chase/cast.js");
  for(const role of ["police","thief"])for(const skin of Object.keys(cast)){
    const kit=createKit("medium"), actor=createRunner(kit,role,skin);
    const bones=new Set();
    actor.root.traverse(p=>{if(p.isMesh)bones.add(p.geometry);});
    assert.ok(bones.size>=10);
    let disposed=0;
    for(const g of bones)g.addEventListener("dispose",()=>disposed++);
    const peaks={};
    for(const action of ["idle","walk","run","sprint","jump","slide","stumble","turnHead","capture","celebrate","defeat"]){
      const speed=action==="sprint"?9:action==="walk"?1:5;
      for(let i=0;i<24;i++)actor.animate({action,actionTime:i/60,speed,sprint:action==="sprint"},1/60,i/60);
      actor.root.updateMatrixWorld();
      let top=0;
      actor.root.traverseVisible(p=>{
        if(!p.isMesh)return;
        assert.ok(bones.has(p.geometry));
        assert.ok(p.matrixWorld.elements.every(Number.isFinite));
        const positions=p.geometry.attributes.position;
        const v=new T.Vector3();
        for(let i=0;i<positions.count;i++)
          top=Math.max(top,v.fromBufferAttribute(positions,i).applyMatrix4(p.matrixWorld).y);
      });
      peaks[action]=top;
    }
    assert.ok(peaks.jump>peaks.idle+.7);
    assert.ok(peaks.slide<peaks.idle-.3);
    kit.dispose();
    kit.dispose();
    assert.equal(disposed,bones.size);
  }
});

test("all six courses recycle the same sections and their height agrees at segment borders",()=>{
  for(const map of ["city","park","forest","snow","desert","future"]){
    const kit=createKit("low"), scene=new T.Scene();
    const road=createRoad(kit,scene,{map,seed:317,quality:"low",weather:"clear"});
    const pool=scene.children.slice();
    for(const distance of [-.25,0,7.99,8.01,37,195.3,5000]){
      road.move(distance);
      scene.updateMatrixWorld();
      const ordered=pool.slice().sort((a,b)=>b.position.z-a.position.z);
      for(let i=0;i<ordered.length;i++){
        const root=ordered[i];
        assert.equal(scene.children.filter(mesh=>mesh===root).length,1);
        for(const z of [-8,0,8]){
          const v=new T.Vector3(0,0,z).applyMatrix4(root.matrixWorld);
          assert.ok(Math.abs(road.height(distance-v.z)-v.y)<1e-6,map);
        }
        if(i)assert.equal(Math.round(ordered[i-1].position.z-root.position.z),16);
      }
    }
    kit.dispose();
  }
});

test("every engine object has geometry and its pool is bounded by concurrent copies",()=>{
  const scene=new T.Scene(), kit=createKit("low"), props=createCourseProps(kit,scene);
  const objects=[
    ...Object.keys(itemNames).map(kind=>({type:"item",kind})),
    ...Object.keys(obstacleNames).map(kind=>({type:"obstacle",kind})),
    {type:"coin",kind:"coin"},{type:"coin",kind:"coin"}
  ].map((o,i)=>({...o,lane:0,pos:1+i}));
  const game={objects,player:{pos:0},distance:104};
  const ground=()=>0;
  props.draw(game,ground,0);
  const pool=scene.children.length;
  assert.equal(scene.children.filter(mesh=>mesh.visible).length,objects.length);
  for(let i=0;i<25;i++){
    for(const obj of objects)obj.cleared=i%2===0;
    props.draw(game,ground,i/30);
    assert.equal(scene.children.length,pool);
  }
  assert.equal(scene.children.filter(mesh=>mesh.visible).length,Object.keys(obstacleNames).length);
  for(const mesh of scene.children)assert.ok(mesh.geometry.attributes.position.count>0);
  kit.dispose();
});

test("reduced motion suppresses sprint streaks, sparkles and weather drift",()=>{
  const scene=new T.Scene(), kit=createKit("low");
  const particles=createParticles(kit,scene,{seed:17,reduced:true,weather:"snow",quality:"low"});
  const draw=t=>particles.draw({player:{sprint:true}},()=>0,t);
  draw(0);
  const visible=scene.children.filter(mesh=>mesh.visible);
  assert.equal(visible.length,1);
  const before=visible[0].instanceMatrix.array.slice();
  draw(3);
  assert.deepEqual(visible[0].instanceMatrix.array,before);
  kit.dispose();
});
