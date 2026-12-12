import * as T from "./three.module.min.js";
import {createKit, randomSequence} from "./world-kit.js";
import {createRunner} from "./world-actors.js";
import {createRoad} from "./world-road.js";
import {createCourseProps,createParticles} from "./world-effects.js";

// Hardware hints are optional in several mobile browsers. Unknown RAM or core
// counts should not turn a capable tablet into a permanently low-quality device.
export function autoQuality({width,height,dpr=1,cores,memory,mobile=false}={}) {
  if(!mobile)return "medium";
  const pixels=width*height*Math.max(1,dpr)**2;
  const shortSide=Math.min(width,height);
  const limited=(cores>0&&cores<=4)||(memory>0&&memory<=4);
  return limited||(shortSide>0&&shortSide<=540)||pixels>4e6 ? "low" : "medium";
}

const mobileLimits={
  low:{density:.9,pixels:390000},
  medium:{density:1.15,pixels:850000},
  high:{density:1.5,pixels:1500000}
};

export function renderRatio({quality,mobile,width,height,dpr,preview=false}) {
  const density=Number.isFinite(dpr)&&dpr>0?dpr:1;
  if(!mobile)return Math.min(density,quality==="high"?2:quality==="low"?.8:1.4);
  const limits=mobileLimits[quality];
  const budget=Math.sqrt(limits.pixels/Math.max(1,width*height));
  return Math.min(density,limits.density,budget)*(preview ? .9 : 1);
}

// Optical distances in metres. Screen proportions come from the remaining
// canvas after the typing controls, not the orientation of the device itself.
export function mobileShot(aspect,view,race=false) {
  const wide=T.MathUtils.clamp((aspect-.78)/.88,0,1);
  const stretch=Math.max(1,.78/aspect);
  if(race) {
    const lane=1.34+.36*wide, gap=2.03+.51*wide;
    // The outer lane can be two lanes from centre and at the back of the pack.
    // Reserve shoulder room on both sides of the 42-degree perspective frustum.
    const depth=Math.max(10,gap+(2*lane+.84)/(aspect*Math.tan(Math.PI*21/180)));
    const high=view==="high";
    return {lane,gap,x:high ? .83 : view==="follow" ? .21 : .42+.46*wide,
      y:high ? .693*depth : 4.34,z:high ? .88*depth : depth,leadScale:0,
      focusY:1.03,shiftX:0,shiftY:.02,jumpFov:2,jumpHeight:0,jumpFocus:0};
  }
  const common={lane:(1.32+.3*wide)/.8,gap:3.78+2.42*wide,
    leadScale:0,shiftX:0,shiftY:.02+.035*(1-wide),jumpFov:6,jumpHeight:.25,jumpFocus:.32};
  if(view==="high")return {...common,x:2.46+1.1*wide,y:7.82*stretch,z:7.2*stretch,focusY:.94};
  if(view==="follow")return {...common,x:.473+.31*wide,y:3.33,z:8.72*stretch,focusY:1.053};
  // On a short, wide phone display favour a side-on shot. On portrait screens
  // compress the visible lead and re-centre the closer runner inside the frame.
  return {...common,x:2.35+2.16*wide,y:3.29-.88*wide,z:(6.19-2.28*wide)*stretch,
    leadScale:(.32-.14*wide)*stretch,focusY:1.313-.023*wide,
    shiftX:.05*Math.min(1,1.21/aspect),shiftY:.051*(1-wide),
    jumpFov:11,jumpHeight:.4,jumpFocus:.585};
}

function lightWorld(kit,scene,{quality,weather,map,seed}){
  const night=weather==="night"||map==="future",dust=weather==="dust",gray=weather==="rain"||weather==="snow";
  const sky=night?0x18205c:dust?0xffb879:gray?0xa4c4dd:0x3eb8fe;
  const horizon=night?0x6863a8:dust?0xffd995:gray?0xe2ecf4:0xdaf6ff;
  scene.fog = new T.Fog(horizon,dust?4:10,dust?31:quality==="low"?39:65);
  const dome=kit.keep(new T.SphereGeometry(143,24,32));
  const position=dome.attributes.position,colors=[],color=new T.Color(),top=new T.Color(sky);
  for(let i=0;i<position.count;i++){
    const blend=Math.max(0,Math.min(1,position.getY(i)/64));
    color.set(horizon).lerp(top,Math.sqrt(blend)).toArray(colors,colors.length);
  }
  dome.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  scene.add(new T.Mesh(dome,kit.keep(new T.MeshBasicMaterial({side:T.BackSide,vertexColors:true,fog:false}))));
  const random=randomSequence(seed+99), distant=kit.pieces();
  for(let i=0;i<44;i++){
    const a=i*Math.PI/22, x=Math.cos(a)*42,z=Math.sin(a)*42, h=2+random()*7;
    if(["city","future"].includes(map)) {
      if(Math.abs(x)>9) distant.box(night?0x3b4989:0x93c6e3,x,h/2-2,z,6,h,7);
    }
    else {
      distant.cone(map==="desert"?0xc78253:0x6f96a4,x,-2,z,22,h*2,22);
      if(map==="snow") distant.cone(0xffffff,x,h*.691-2,z,7.88,h*.77,7.88);
    }
    if (i%4===0) distant.hill(0xffffff,x*.71,10+random()*4,z*.71,11,3.6,4.5);
  }
  distant.instances(scene,false,false);
  scene.add(new T.HemisphereLight(night?0xaac1fc:0xfffaff,night?0xb19dd0:0xffdfd5,night?1.21:1.77));
  const sun=new T.DirectionalLight(night?0xcfd5ff:0xfff6df,gray?1.37:night?1.57:2.07);
  sun.position.set(6,12,-5);
  sun.castShadow=quality!=="low";
  const size=quality==="high"?2048:1024;
  sun.shadow.mapSize.set(size,size);
  Object.assign(sun.shadow.camera,{left:-11,right:11,top:11,bottom:-11,near:.01,far:36});
  sun.shadow.normalBias=.022; sun.shadow.bias=-.00019;
  scene.add(sun,sun.target);
  return sun;
}

export function createWorld(canvas,options={}) {
  const opts={map:"city",quality:"medium",weather:"clear",seed:1,reduced:false,...options};
  if(!["city","park","forest","snow","desert","future"].includes(opts.map))opts.map="city";
  if(!["low","medium","high"].includes(opts.quality))opts.quality="medium";
  if(!Number.isFinite(opts.seed))opts.seed=1;
  const {quality,reduced,mobile}=opts;
  const renderer=new T.WebGLRenderer({canvas,antialias:quality!=="low",alpha:false});
  renderer.shadowMap.enabled=quality!=="low";
  renderer.shadowMap.type=T.PCFShadowMap;
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(39,1,.075,170);
  const kit=createKit(quality), sun=lightWorld(kit,scene,opts);
  const road=createRoad(kit,scene,opts), rigs=new Map();
  const props=createCourseProps(kit,scene), particles=createParticles(kit,scene,opts);
  const target=new T.Vector3(),cameraPlace=new T.Vector3(),focus=new T.Vector3();
  const ring=new T.Mesh(kit.keep(new T.RingGeometry(.663,.719,48)),kit.keep(new T.MeshBasicMaterial({color:0xffed75})));
  ring.rotation.x=-Math.PI/2; scene.add(ring);
  let width=0,height=0,ema=.016,sample=0,scale=1,clock=0,travel=0,wasPreview,disposed=false,jumpView=0;

  let shot, lastView, lastRace;
  function fit(dt,preview,view,race){
    // Slow, hysteretic adjustments avoid reallocating the framebuffer each frame.
    if((mobile||!reduced)&&!preview&&dt>0&&dt<.18) {
      ema+=.045*(dt-ema); sample+=dt;
      const slow=ema>(mobile ? .024 : .026);
      const interval=mobile ? (slow ? 1.8 : 4) : 2.5;
      if(sample>interval){
        if(slow)scale=Math.max(mobile ? .7 : .65,scale-.1);
        else if(ema<.018)scale=Math.min(1,scale+.05);
        sample=0;
      }
    }
    const {clientWidth,clientHeight}=canvas;
    const ratio=scale*renderRatio({width:clientWidth,height:clientHeight,
      quality,mobile,preview,dpr:globalThis.devicePixelRatio});
    const w=Math.max(2,Math.round(clientWidth*ratio)),h=Math.max(2,Math.round(clientHeight*ratio));
    const resized=w!==width||h!==height;
    const reoriented=Math.abs(camera.aspect-w/h)>.06;
    if(resized||preview!==wasPreview||mobile&&(view!==lastView||race!==lastRace)){
      width=w; height=h;
      lastView=view; lastRace=race;
      if(resized)renderer.setSize(w,h,false);
      camera.aspect=w/h;
      shot=mobile&&!preview?mobileShot(camera.aspect,view,race):null;
      if(preview){
        // Desktop controls occupy the left pane and a dock along the foot of the screen.
        // Widen the lens on portrait tablets rather than moving the camera into a tree.
        const compactLandscape=mobile&&globalThis.innerWidth>globalThis.innerHeight&&globalThis.innerHeight<=540;
        const sideMenu=clientWidth>660||compactLandscape;
        const framing=sideMenu?Math.max(compactLandscape?1.25:1.182,1.93/camera.aspect):Math.max(1,1.02/camera.aspect);
        camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(Math.PI*39/360)*framing));
        camera.setViewOffset(w,h,sideMenu?w*(-.158):0,sideMenu ? .044*h : 0,w,h);
      }else {
        camera.fov=42;
        if(shot)camera.setViewOffset(w,h,-w*shot.shiftX,-h*shot.shiftY,w,h);
        else camera.clearViewOffset();
      }
      camera.updateProjectionMatrix();
    }
    return reoriented;
  }
  function draw(game,deltaSec=0) {
    if(disposed)return;
    const preview=!!game.preview, dt=Math.max(0,Math.min(deltaSec,.125));
    const actors=[game.player,...(game.opponents||[])],race=actors.length>2;
    const view=game.camera||"classic";
    const reoriented=fit(dt,preview,view,race);
    if(!reduced || !preview) clock+=dt;
    if(preview&&!reduced)travel+=dt*3.6;
    const distance=preview?travel:game.player.pos;
    const heightAt=z=>road.height(distance-z);
    road.move(distance,preview);
    for(const runner of rigs.values()) runner.root.visible=false;
    // Only the view compresses long leads. The simulation, finish and HUD keep metres.
    const lane=shot?.lane??(race?1.712:1.464);
    const visibleGap=shot?.gap??(race?3.18:6.2);
    const gap=d=>Math.sign(d)*visibleGap*(1-Math.exp(-Math.abs(d)/7.9));
    const lead=preview||race?0:gap((actors[1]?.pos??distance)-distance);
    const middleX=race||preview?0:(actors[1]?.lane||0)*lane*.5;
    const z=-lead*.5, y=heightAt(z);
    // A narrow screen needs horizontal space for five lanes. Two runners
    // can stay closer to the lens, especially in the over-the-shoulder view.
    const stretch=Math.max(1,(race?1.34:view==="classic"?1.21:.86)/camera.aspect);
    if(preview){
      cameraPlace.set(3.065,y+1.816,-4.121);
      target.set(0,y+1.36,0);
    } else if(shot){
      cameraPlace.set(middleX+shot.x,y+shot.y,z+shot.z+Math.abs(lead)*shot.leadScale);
      target.set(middleX,y+shot.focusY,z-.118);
    } else if(view==="high"){
      cameraPlace.set(3.4,y+8.32*stretch,z+6.929*stretch);
      target.set(middleX,y+.65,z-.47);
    } else if(view==="follow"||race){
      cameraPlace.set(middleX+(view==="follow"?.31:1.166),y+(race?4.41:3.613),z+(race?10.251:8.339)*stretch);
      target.set(middleX,y+.909,z-.438);
    } else {
      cameraPlace.set(4.62,y+2.826,z+(3.56+Math.abs(lead)*.356)*stretch);
      target.set(middleX,y+1.153,z-.118);
    }
    if(!preview){
      const jumping=game.player.action==="jump";
      const reserve=reduced&&game.config?.obstacles || game.warning?.action==="jump"||jumping;
      jumpView+=(Number(reserve)-jumpView)*(reduced||jumping?1:1-Math.exp(-3*dt));
      const fov=42+(shot?.jumpFov??(view==="classic"&&!race?6:2))*jumpView;
      if(Math.abs(fov-camera.fov)>.01){camera.fov=fov;camera.updateProjectionMatrix();}
      if(shot){
        target.y+=shot.jumpFocus*jumpView;
        cameraPlace.y+=shot.jumpHeight*jumpView;
      } else if(!race&&view==="classic"){
        target.y+=.51*jumpView;
        cameraPlace.y+=.321*jumpView;
      }
    }
    const blend=preview!==wasPreview||reduced||(mobile&&reoriented)?1:1-Math.exp(-6*dt);
    camera.position.lerp(cameraPlace,blend);
    focus.lerp(target,blend); camera.lookAt(focus);
    sun.position.z=preview?-5:6;
    actors.forEach((actor,i)=>{
      const rival=race && !actor.ghost ? ["classic","sport","classic","robot"][i] : "classic";
      const skin=i ? rival : ["sport","robot"].includes(game.skin)?game.skin:"classic";
      const key=[i,actor.role,skin,!!actor.ghost].join("/");
      if(!rigs.has(key)){
        const person=createRunner(kit,actor.role,skin,actor.ghost);
        rigs.set(key,person); scene.add(person.root);
      }
      const {root,animate}=rigs.get(key);
      const side=actor.role==="police"?1:-1;
      const x=preview?.803*side:(actor.lane||0)*lane;
      const offset=preview?.554*side:-gap(actor.pos-distance);
      const floor=heightAt(offset);
      root.visible=true; root.position.set(x,floor,offset);
      root.rotation.y=preview?-.06:0;
      animate(actor,preview&&reduced?0:dt,clock,preview,reduced);
      if(!i) {
        ring.position.set(x,floor+.031,offset); ring.visible=!preview;
        ring.rotation.x=-Math.PI/2+Math.atan((heightAt(offset-.5)-heightAt(offset+.5)));
      }
    });
    props.draw(game,heightAt,reduced?0:clock);
    particles.draw(game,heightAt,clock);
    wasPreview=preview;
    renderer.render(scene,camera);
  }
  function dispose(){
    if(disposed)return;
    disposed=true; rigs.clear(); scene.clear(); kit.dispose();
    sun.shadow.dispose(); renderer.dispose(); renderer.forceContextLoss();
  }
  return {draw,dispose};
}
