import * as T from "../speed-chase/three.module.min.js";
import {createKit} from "../speed-chase/world-kit.js";
import {createActor} from "./actors.js";
import {controls} from "./input.js";

const coarse=matchMedia("(pointer: coarse)").matches;
const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
const tiers=["low","medium","high"];
const preferences={low:[.95,0],medium:[1.25,512],high:[1.7,1024]};
const automatic=()=>coarse||navigator.hardwareConcurrency<=4?"medium":"high";

function particles(scene,kit) {
  const n=reduced?16:96, pos=new Float32Array(n*3),rgb=new Float32Array(n*3);
  const speeds=new Float32Array(n*3),life=new Float32Array(n),tint=new T.Color();
  const geo=kit.keep(new T.BufferGeometry()),mat=kit.keep(new T.PointsMaterial({
    vertexColors:true,size:.105,transparent:true,depthWrite:false,opacity:.91
  }));
  geo.setAttribute("position",new T.BufferAttribute(pos,3));
  geo.setAttribute("color",new T.BufferAttribute(rgb,3));
  pos.fill(-1e4);
  const points=new T.Points(geo,mat);
  points.frustumCulled=false;points.visible=false;scene.add(points);
  let next=0;
  function burst(x,y,z,color,count=12){
    tint.set(color);points.visible=true;
    for(let i=0;i<(reduced?3:Math.min(count,n));i++){
      const j=next++%n, p=j*3;
      life[j]=.32+Math.random()*.43;
      pos[p]=x;pos[p+1]=y;pos[p+2]=z;
      speeds[p]=Math.random()*5-2.5;speeds[p+1]=.7+Math.random()*3;speeds[p+2]=Math.random()*5-2.5;
      tint.toArray(rgb,p);
    }
    geo.attributes.color.needsUpdate=true;
  }
  function tick(dt){
    if(!points.visible)return;
    points.visible=false;
    for(let j=0;j<n;j++){
      if(life[j]<=0)continue;
      const p=j*3;
      life[j]-=dt;
      if(life[j]<=0){pos[p+1]=-1e4;continue;}
      points.visible=true;
      speeds[p+1]-=dt*8;
      pos[p]+=speeds[p]*dt;pos[p+1]+=speeds[p+1]*dt;pos[p+2]+=speeds[p+2]*dt;
    }
    geo.attributes.position.needsUpdate=true;
  }
  return {burst,tick};
}

export function createEngine(root,callbacks){
  const canvas=root.querySelector(".pi-canvas"), hud=root.querySelector(".pi-hud");
  const gl=canvas.getContext("webgl2",{antialias:!coarse,alpha:false,powerPreference:"high-performance"});
  if(!gl)throw Error("设备暂不支持 WebGL 2。可以回到经典玩法继续游戏。");
  const renderer=new T.WebGLRenderer({canvas,context:gl,antialias:!coarse});
  renderer.shadowMap.type=T.PCFShadowMap;
  const input=controls(canvas,root.querySelector(".pi-stick"),()=>paused||!active);
  let world,fx,scene,sun,kit,camera,frame,active=false,paused=false,stopped=false;
  let preference=localStorage.getItem("imo-isles-quality")||"auto";
  let quality=tiers.includes(preference)?preference:automatic();
  let width=0,height=0,then=0,lag=0,frames=0,ms=0,slow=0;
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h||!camera)return;
    width=w;height=h;
    const ratio=Math.min(devicePixelRatio,preferences[quality][0],
      Math.sqrt(({high:3400000,medium:1680000,low:830000})[quality]/(w*h)));
    renderer.setPixelRatio(ratio);renderer.setSize(w,h,false);
    camera.aspect=w/h;camera.updateProjectionMatrix();
    draw();
  }
  const observer=new ResizeObserver(resize);observer.observe(canvas);
  function tune(){
    renderer.shadowMap.enabled=quality!=="low";
    root.dataset.quality=quality;
    if(!sun)return;
    sun.castShadow=renderer.shadowMap.enabled;
    const size=preferences[quality][1]||256;
    if(size!==sun.shadow.mapSize.width){
      sun.shadow.map?.dispose();sun.shadow.map=null;
      sun.shadow.mapSize.set(size,size);
    }
    resize();
  }
  function look(x,y,z,distance,pitch=.55){
    const {yaw,zoom,tilt}=input.state;
    const angle=Math.min(1.44,Math.max(.16,pitch+tilt)),r=distance*zoom;
    const horizontal=r*Math.cos(angle);
    camera.position.set(x+horizontal*Math.sin(yaw),y+r*Math.sin(angle),z+horizontal*Math.cos(yaw));
    camera.lookAt(x,y,z);
    sun.position.set(x+6,y+13,z+7);sun.target.position.set(x,y,z);
  }
  function clear(){
    input.reset();
    world?.dispose();world=null;
    scene?.traverse(o=>{
      if(o.isLight)o.dispose?.();
      if(o.geometry)o.geometry.dispose();
      if(o.material)for(const m of [o.material].flat()){m.map?.dispose();m.dispose();}
    });
    kit?.dispose();scene?.clear();renderer.renderLists.dispose();hud.replaceChildren();
  }
  function mount(factory,options,playing=true){
    clear();active=playing;paused=false;lag=then=frames=ms=slow=0;
    kit=createKit(quality);scene=new T.Scene();scene.background=new T.Color(0x9bddf6);
    camera=new T.PerspectiveCamera(43,1,.08,150);
    sun=new T.DirectionalLight(0xfff0d2,2.1);
    Object.assign(sun.shadow.camera,{left:-11,right:11,top:11,bottom:-11,near:.3,far:44});
    sun.shadow.normalBias=.035;sun.shadow.bias=-.00035;
    scene.add(sun,sun.target,new T.HemisphereLight(0xfffaff,0xc3b7d6,1.95));
    fx=particles(scene,kit);tune();
    world=factory({...options,scene,kit,renderer,hud,camera,quality,reduced,input:input.state,
      actor:(id,props)=>createActor(id,{...options.profile.heroes[id],...props}),
      bind:input.bind,burst:fx.burst,look});
    world.render(0);draw();
  }
  function draw(){
    if(world&&width&&height&&!stopped&&!gl.isContextLost())renderer.render(scene,camera);
  }
  function loop(now){
    if(stopped)return;
    frame=requestAnimationFrame(loop);
    if(!world||document.hidden||paused){then=0;return;}
    const elapsed=then?now-then:0;
    if(then&&!active&&elapsed<31)return;
    then=now;
    const dt=Math.min(.1,elapsed/1000);
    input.update();lag+=dt;
    const current=world;
    while(lag>=1/60){
      lag-=1/60;current.step(1/60);
      if(current!==world||paused)return;
    }
    current.render(dt);fx.tick(dt);draw();
    if(!active||!elapsed)return;
    ms+=elapsed;frames++;
    if(ms>2400){
      const fps=frames*1000/ms;
      root.dataset.fps=fps.toFixed(1);
      if(preference==="auto"&&quality!=="low"){
        slow=fps<(coarse?27:46)?slow+1:0;
        if(slow>=2){quality=tiers[tiers.indexOf(quality)-1];tune();slow=0;}
      }
      frames=ms=0;
    }
  }
  function lost(e){e.preventDefault();callbacks.lost();}
  function restored(){tune();callbacks.restored();}
  canvas.addEventListener("webglcontextlost",lost);
  canvas.addEventListener("webglcontextrestored",restored);
  frame=requestAnimationFrame(loop);
  return {mount, get preference(){return preference;},
    configure(value){
      preference=value;quality=tiers.includes(value)?value:automatic();
      localStorage.setItem("imo-isles-quality",value);tune();
    },
    pause(on){paused=on;then=lag=0;input.clear();},
    snapshot:()=>world?.snapshot?.(),
    dispose(){
      stopped=true;cancelAnimationFrame(frame);observer.disconnect();
      canvas.removeEventListener("webglcontextlost",lost);
      canvas.removeEventListener("webglcontextrestored",restored);
      input.dispose();clear();renderer.dispose();renderer.forceContextLoss();
    }};
}
