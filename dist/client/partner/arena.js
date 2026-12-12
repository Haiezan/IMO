import * as T from "../speed-chase/three.module.min.js";
import {Combat,FIELDS,MODES,ROSTER,STANCE,COST,distance} from "./combat.js";
import {LiveCombat} from "./live-combat.js";

const TAU=Math.PI*2;
const colors={
  forest:{sky:0xb9e5ff,base:0x427980,floor:0x7ace9d,gold:0xffdc7a,trim:0xd2eeac,
    post:0x307379,crown:0x8ff5d6,skyline:0x86c6bc},
  ice:{sky:0xacc3ff,base:0x41578c,floor:0x94d6ed,gold:0xffdf93,trim:0xf1ffff,
    post:0x516abc,crown:0x4cedee,skyline:0x759cdd},
  lava:{sky:0xffb38e,base:0x4b344f,floor:0x83637c,gold:0xffcc63,trim:0xe49371,
    post:0x59394e,crown:0xff7f26,skyline:0xca756b}
};
function ring(ctx,r0,r1,color,opacity=1,arc=TAU){
  const {kit}=ctx;
  const geo=kit.keep(new T.RingGeometry(r0,r1,ctx.quality==="low"?36:64,1,0,arc).rotateX(-Math.PI/2));
  const material=kit.keep(new T.MeshBasicMaterial({color,transparent:opacity<1,opacity,depthWrite:false,side:T.DoubleSide}));
  // A flat effect never has two overlapping translucent faces.
  material.forceSinglePass=true;
  return new T.Mesh(geo,material);
}
function place(parent,object,x=0,y=0,z=0){
  object.position.set(x,y,z);parent.add(object);return object;
}
function stadium(ctx){
  const {kit,scene,map}=ctx, c=colors[map];
  scene.background.set(c.sky);
  scene.fog=new T.Fog(c.sky,15,52);
  const pieces=kit.pieces(), rim=kit.pieces(), extras=kit.pieces();
  // Stacked, bevelled stone plates and a five-point compass rose.
  const plate=(r,h,y,color)=>{
    const geo=kit.keep(new T.CylinderGeometry(r,r-.1,h,72));
    const material=kit.keep(new T.MeshLambertMaterial({color}));
    const obj=place(scene,new T.Mesh(geo,material),0,y,0);
    obj.receiveShadow=true;
  };
  plate(7.65,1.16,-.94,c.base);plate(7.73,.13,-.31,c.gold);
  plate(7.69,.25,-.125,c.floor);
  for(const [a,b,tint,alpha] of [[7.28,7.59,c.trim,1],[6.95,7.21,c.base,.85],[6.79,6.86,c.gold,1],[2.62,2.70,c.trim,.6],[1.60,1.67,c.trim,.65],[0,1.5,c.trim,.25]]){
    place(scene,ring(ctx,a,b,tint,alpha),0,.012,0);
  }
  pieces.star(c.trim,0,.018,0,2.48,2.48,.018,-Math.PI/2);
  for(let i=0;i<36;i++){
    const a=TAU*i/36,s=Math.sin(a),k=Math.cos(a);
    pieces.box(c.gold,s*7.08,.018,k*7.08,i%3===0?.19:.11,.015,i%3===0?.19:.11,0,a+.78);
    if(i%3===0){
      pieces.box(c.trim,s*4.74,.011,k*4.74,.038,.01,3.84,0,a);
      pieces.box(c.trim,s*2.68,.025,k*2.68,.26,.015,.26,0,a+.78);
    }
    if(i%3===1){
      pieces.tube(c.base,7.52*s,.13,7.52*k,.38,.28,.38);
      pieces.cap(c.gold,7.52*s,.31,7.52*k,.39,.1,.39);
      pieces.gem(c.crown,7.52*s,.53,7.52*k,.33,.42,.33);
    }
  }
  for(const [x,z] of FIELDS[map].posts){
    pieces.tube(c.base,x,.1,z,1.31,.2,1.31).tube(c.gold,x,.24,z,1.09,.13,1.09);
    pieces.cap(c.post,x,.48,z,.91,.44,.91).tube(c.gold,x,.68,z,.98,.08,.98);
    pieces.gem(c.crown,x,.94,z,.65,.76,.65);
    for(let j=0;j<3;j++){
      const a=j*TAU/3;
      pieces.gem(c.trim,x+.36*Math.sin(a),.79,z+.36*Math.cos(a),.23,.47,.23);
    }
  }
  // Landscape is separate from the arena. Nothing in the foreground can hide
  // either fighter. Alternating sectors let the engine reduce scenery without
  // rebuilding meshes or leaving a gap when the player rotates the camera.
  for(let i=0;i<26;i++){
    const garden=i%2?extras:rim;
    const a=TAU*i/26, x=Math.sin(a), z=Math.cos(a), r=14+(i%4)*2.5;
    const h=3.1+(1+Math.sin(52*i))*3.3;
    garden.hill(c.skyline,x*(r+7),-4,z*(r+7),10,h*2,10);
    if(map!=="forest")garden.cone(map==="ice"?0xf2ffff:0x6b465d,x*(r+7),h*.72-3.5,z*(r+7),4,h*.99,4);
    const u=x*r,v=z*r;
    garden.hill(c.base,u,-3.2,v,5.5,4.5,4.5);
    if(map==="forest"){
      const green=[0x4ab686,0x86c857,0x3cc5a1][i%3];
      garden.tube(0x7c5849,u,-.6,v,.4,3,.4);
      for(let j=0;j<3;j++){
        garden.hill(green,u+Math.sin(j*2.1),.33+j*.52,v+Math.cos(j*2.1),2.68,2.46,2.7);
        extras.ball(0xffc868,u+Math.sin(j*2.1)*1.97,.35+j*.52,v+Math.cos(j*2.1)*1.97,.34);
      }
    }else{
      for(let j=0;j<4;j++){
        const w=map==="ice"?0x83e9ff:0x593f58;
        garden.tube(w,u+.57*j,-1,v-.4*j,1.1,3+j,1.1,0,0,.12*j);
        garden.cone(c.crown,u-.04*j,.9+j*.5,v-.4*j,1.08,1.04,1.08,0,0,.12*j);
      }
    }
    if(i%2===0){
      garden.hill(c.trim,x*9,-1.1,z*9,3,2,2.6);
      for(let j=-1;j<=1;j++)garden.gem(j===0?c.gold:c.post,x*8.8+z*j*.62,.11,z*8.8-x*j*.62,.84,1.19-Math.abs(j)*.34,.85,0,i,.38*j);
    }
  }
  pieces.instances(scene,true,true);
  const detail=place(scene,new T.Group());
  rim.instances(scene,false,false);
  extras.instances(detail,false,false);
  const signs=[];
  for(const kind of ["heal","energy"]){
    const heal=kind==="heal",g=kit.pieces(),color=heal?0x07c58b:0xffb91b;
    const pedestal=place(scene,new T.Group());
    place(pedestal,ring(ctx,.47,.61,color),0,.027,0);
    place(pedestal,ring(ctx,.0,.42,0xffffff,.42),0,.022,0);
    if(heal){
      g.box(0x03886d,0,0,0,.25,.77,.25).box(0x03886d,0,0,0,.76,.25,.25);
      g.box(0xe7fff7,0,0,0,.17,.66,.27).box(0xe7fff7,0,0,0,.66,.17,.27);
    }else{
      g.star(0xff9223,0,0,0,.94,.94,.17).star(0xffeb5e,0,0,0,.79,.79,.22);
    }
    const icon=place(pedestal,g.mesh());
    icon.castShadow=false;
    signs.push({pedestal,icon});
  }
  return s=>{
    detail.visible=(ctx.getQuality?.()??ctx.quality)!=="low";
    for(let i=0;i<signs.length;i++){
      const {pedestal,icon}=signs[i],orb=s.orbs[i];
      pedestal.visible=orb.cd<=0;
      pedestal.position.set(orb.x,0,orb.z);
      icon.position.y=.58+(ctx.reduced?0:Math.sin(3*s.clock+i)*.08);
      icon.rotation.y=ctx.input.yaw+Math.sin(s.clock*1.4)*.4;
    }
  };
}
function telegraph(ctx,color){
  const g=place(ctx.scene,new T.Group());
  place(g,ring(ctx,.94,1,color,.92),0,.026,0);
  place(g,ring(ctx,0,.94,color,.19),0,.024,0);
  const inside=place(g,ring(ctx,0,.98,color,.33),0,.027,0);
  return w=>{
    g.visible=!!w;
    if(!w)return;
    g.position.set(w.x,.018,w.z);
    g.scale.set(w.r,1,w.r);
    inside.scale.setScalar(1-w.left/w.duration);
  };
}
function puppet(ctx,ally,boss=false){
  const {scene,kit}=ctx;
  const base=place(scene,new T.Group()),shadow=place(base,kit.shadow(),0,.017,0);
  shadow.scale.set(2.2,1,2.05);
  const teamColor=ally?0x2efdf5:0xff545f;
  place(base,ring(ctx,.71,.79,teamColor,.93),0,.056,0);
  place(base,ring(ctx,.64,.69,0xffffff,.72),0,.055,0);
  const barrier=place(base,new T.Mesh(kit.keep(new T.IcosahedronGeometry(1,1)),
    kit.keep(new T.MeshBasicMaterial({color:0x52ffef,wireframe:true,transparent:true,opacity:.3}))),0,.88,0);
  const stars=kit.pieces();
  for(let i=0;i<3;i++)stars.star(0xffdf4b,.48*Math.sin(i*TAU/3),0,.48*Math.cos(i*TAU/3),.34,.34,.07,0,i*TAU/3);
  const dazed=place(base,stars.mesh(),0,1.97,0);
  dazed.castShadow=false;
  const marker=place(base,kit.pieces().cone(teamColor,0,0,0,.28,.28,.28,Math.PI).mesh(),0,2.15,0);
  marker.castShadow=false;
  const cache=new Map();
  let actor,id;
  if(boss)base.scale.setScalar(1.3);
  function render(p,clock,resultTime){
    if(id!==p.id){
      if(actor)actor.root.visible=false;
      id=p.id;
      barrier.material.color.set(id==="crystal"?0xff9ee4:0x52ffef);
      actor=cache.get(id);
      if(!actor){
        actor=ctx.actor(id,ctx.live?{level:1,skin:false,variant:0}:ally?{}:{level:boss?5:1,skin:false});
        cache.set(id,actor);
        base.add(actor.root);
      }
      actor.root.visible=true;
    }
    base.position.set(p.x,0,p.z);
    actor.root.rotation.y=p.pose==="win"?ctx.input.yaw:p.facing;
    actor.animate(p.pose,p.t+resultTime);
    dazed.visible=p.stun>0;
    dazed.rotation.y=clock*4;
    barrier.visible=p.guard>0 || p.shield>0;
    barrier.rotation.y=clock;
    marker.visible=!dazed.visible&&!resultTime;
    marker.position.y=2.12+(ctx.reduced?0:.08*Math.sin(clock*3));
  }
  return {render,dispose(){for(const actor of cache.values())actor.dispose();}};
}
function skills(ctx){
  const {kit,scene}=ctx;
  // A reusable trail of glowing beads, slash and ripple on each side.
  function cast(){
    const base=place(scene,new T.Group());
    const slash=place(base,ring(ctx,.77,1,0xffffff,.91,Math.PI*1.34));
    const ripple=place(base,ring(ctx,.93,1,0xffffff,.75));
    const bolt=place(base,new T.Group());
    const geo=kit.keep(new T.IcosahedronGeometry(.23,1));
    const material=kit.keep(new T.MeshBasicMaterial());
    for(let i=0;i<5;i++)place(bolt,new T.Mesh(geo,material)).scale.setScalar(1-i*.18);
    let x,z,dx,dz,age=2,size=1,basic=false,wind=false,prism=false;
    return {
      fire(source,target,color,kind){
        x=source.x;z=source.z;dx=target.x-x;dz=target.z-z;
        age=0;size=kind==="ultimate"||kind==="link"||target.strong?1.7:1;
        basic=kind==="attack";
        wind=!basic&&source.id==="wind";
        prism=!basic&&source.id==="crystal";
        material.color.set(color);ripple.material.color.set(color);
        slash.material.color.set(color);
      },
      render(dt){
        age+=dt;
        base.visible=age<.49;
        if(!base.visible)return;
        const t=age/.49;
        const a=Math.atan2(dx,dz);
        slash.visible=basic||wind;
        const reach=wind?Math.min(1,t*1.8):.3;
        slash.position.set(x+reach*dx,.83,z+reach*dz);
        slash.rotation.set(.28,a-t*(wind?TAU:1.76),0,"YXZ");
        slash.material.opacity=.97*(1-t);
        slash.scale.setScalar((.54+.92*t)*size);
        ripple.position.set(prism?x:x+dx,.078,prism?z:z+dz);
        ripple.scale.setScalar((.41+t)*size);
        ripple.material.opacity=1-t;
        bolt.visible=!basic&&t<.79;
        if(!bolt.visible)return;
        const light=ctx.reduced||(ctx.getQuality?.()??ctx.quality)==="low";
        for(let i=0;i<bolt.children.length;i++){
          bolt.children[i].visible=!light||i<2;
          if(!bolt.children[i].visible)continue;
          const v=Math.min(1,Math.max(0,t*2-i*.1));
          bolt.children[i].position.set(x+v*dx,.94+Math.sin(v*Math.PI)*.59,z+v*dz);
        }
      }
    };
  }
  const own=cast(),foe=cast();
  return {own,foe,render(dt){own.render(dt);foe.render(dt);}};
}

// Two thumb rows. Use drawn silhouettes so the labels and skill icons work
// offline and don't depend on a specific platform's emoji font.
const symbols={
  attack:"M14 2 4 14h7l-1 8 10-13h-7Z",
  skill:"M12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9Z",
  ultimate:"M12 2 15 8 22 9 17 14 18 21 12 18 6 21 7 14 2 9 9 8Z",
  guard:"M12 2 21 6v6c0 4-5 8-9 10-4-2-9-6-9-10V6ZM8 11l3 3 5-5",
  dodge:"M3 18 9 12 3 6m9 12 6-6-6-6",
  swap:"M3 8h17l-5-5M21 16H4l5 5"
};
const labels={swap:"接力",guard:"守护",dodge:"闪避",skill:"技能",ultimate:"奥义",attack:"普攻"};
const keys={swap:"Q",guard:"E",dodge:"空格",skill:"K",ultimate:"L",attack:"J"};
const actionNames=Object.keys(labels);
const controls={manual:"手动",assist:"辅助",auto:"自动"};
const controlHelp={
  manual:"靠近对手，按住普攻可连续出招",
  assist:"自动靠近普攻，技能由你释放",
  auto:"伙伴会自己出招，随时可以接手"
};
const set=(el,value)=>{if(el.textContent!==value)el.textContent=value;};
function status(p){
  if(p.stun>0)return "眩晕";
  if(p.guard>0)return "守护中";
  if(p.shield>0)return "盾 +"+p.shield;
  if(p.burn>0)return "灼烧";
  if(p.slow>0)return "减速";
  if(p.boost>0)return "增伤";
  if(p.grow>0)return "回复";
  return "";
}
function bars(id){
  return '<section class="pa-bars pa-'+id+'"><div class="pa-info"><b></b><strong></strong><small></small><output></output></div>'+
    '<div class="pa-meter"><i></i></div><div class="pa-meter pa-energy"><i></i></div><div class="pa-caption"></div></section>';
}
function updateBar(bar,p,ratio,caption){
  const spec=ROSTER[p.id];
  if(bar.dataset.id!==p.id){
    bar.dataset.id=p.id;
    bar.style.setProperty("--pa-gem","#"+spec.color.toString(16).padStart(6,"0"));
    set(bar.querySelector("strong"),spec.name);
    set(bar.querySelector("b"),spec.element);
  }
  set(bar.querySelector("small"),status(p));
  set(bar.querySelector("output"),p.hp+" / "+p.maxHp);
  bar.children[1].firstChild.style.transform="scaleX("+(p.hp/p.maxHp)+")";
  bar.children[2].firstChild.style.transform="scaleX("+ratio+")";
  set(bar.lastChild,caption);
}
function deck(hud,combat,act){
  const {s}=combat;
  const live=s.mode==="live";
  hud.innerHTML='<div class="pa-stage">'+bars("hero")+bars("rival")+
    '<div class="pa-heading"><b></b><span></span></div>'+
    '<div class="pa-hint" role="status"></div>'+
    '<div class="pa-actions">'+(live?'<div class="pa-reserve"></div>':'<button type="button" data-pa="control" aria-label="切换战斗控制"></button>')+
    actionNames.map(key=>'<button type="button" class="pa-command" data-pa="'+key+'">'+
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+symbols[key]+'"/></svg>'+
      '<strong>'+labels[key]+'</strong><small></small><kbd>'+keys[key]+'</kbd><b></b></button>').join("")+'</div>'+
    '<div class="pa-floats" aria-hidden="true"></div></div>';
  const stage=hud.firstChild;
  const by=selector=>stage.querySelector(selector);
  const ally=by(".pa-hero"), rival=by(".pa-rival"), head=by(".pa-heading");
  const hint=by(".pa-hint"), control=by("[data-pa=control]"), floats=by(".pa-floats");
  const reserve=by(".pa-reserve");
  let help="",until=0;
  const buttons=actionNames.map(key=>{
    const button=by("[data-pa="+key+"]");
    return {key,button,label:button.querySelector("strong"),info:button.querySelector("small"),timer:button.querySelector("b")};
  });
  let hold=null;
  function release(){
    if(!hold)return;
    hold.button.classList.remove("pa-held");
    hold=null;
  }
  const abort=new AbortController(),options={signal:abort.signal};
  for(const type of ["blur","orientationchange","resize"])window.addEventListener(type,release,options);
  document.addEventListener("visibilitychange",release,options);
  hud.closest(".pi-root")?.querySelector(".pi-tools")?.addEventListener("pointerdown",release,options);
  function repeat(dt){
    if(!hold)return;
    if(s.control!=="manual"||hold.player!==combat.player||s.delay||s.result)return release();
    hold.wait-=dt;
    if(hold.wait>0)return;
    hold.wait=.1;
    if(!combat.reason("attack"))act("attack");
  }
  function say(text,duration=1.8){
    help=text;until=s.time+duration;
  }
  if(control)control.onclick=()=>{
    release();
    s.control={manual:"assist",assist:"auto",auto:"manual"}[s.control];
    say(controlHelp[s.control],2.8);
    update();
  };
  for(const {key,button} of buttons){
    button.addEventListener("pointerdown",e=>{
      if(e.button!==0)return;
      e.preventDefault();
      if(key==="attack"&&s.control==="manual"&&!hold&&e.isTrusted){
        button.setPointerCapture(e.pointerId);
        hold={button,id:e.pointerId,player:combat.player,wait:.3};
        button.classList.add("pa-held");
      }
      act(key);
    });
    if(key==="attack"){
      button.addEventListener("contextmenu",e=>e.preventDefault());
      for(const type of ["pointerup","pointercancel","lostpointercapture"])button.addEventListener(type,e=>{
        if(e.pointerId===hold?.id)release();
      });
    }
    // Keyboard and assistive-tech activation has no preceding pointerdown.
    button.onclick=e=>{if(!e.detail)act(key);};
  }
  function update(intro=0){
    const p=combat.player,e=combat.enemy,w=s.warning,spec=ROSTER[p.id],bench=s.team[1-s.active];
    const warning=w?(w.pulse?"全场震波":w.strong?"蓄力重击":w.leap?"跳跃追击":"瞄准攻击")+" · "+w.left.toFixed(1)+" 秒":"";
    updateBar(ally,p,p.energy/100,"能量 "+Math.floor(p.energy)+" / 100"+(s.link?" · 合击就绪":s.chain?" · "+s.chain+" 连击":""));
    const match=spec.strong===e.id?"我方克制":ROSTER[e.id].strong===p.id?"对方克制":ROSTER[e.id].role;
    if(live){
      const sub=s.rivalTeam[1-s.rivalActive];
      updateBar(rival,e,e.energy/100,"对手能量 "+Math.floor(e.energy)+" · "+match);
      set(reserve,"对手替补 · "+(sub.hp?ROSTER[sub.id].name+" "+sub.hp:"已离场"));
    }else updateBar(rival,e,w?1-w.left/w.duration:0,warning||STANCE[e.style]+"型 · "+match);
    rival.classList.toggle("pa-aimed",!!w);
    set(head.firstChild,live?"好友切磋":combat.boss?"首领 · "+s.phase+" 阶":s.mode==="survival"?"第 "+Math.min(3,s.waves+1)+" 波":MODES[s.mode]);
    set(head.lastChild,Math.max(0,Math.ceil((s.limit??120)-s.time))+" 秒");
    let text="";
    if(live&&s.time<=0)text="准备！青色箭头是你，双方均为 1 级";
    else if(intro>0)text=FIELDS[s.map].name+"　·　"+controlHelp[s.control];
    else if(s.delay)text="下一波即将登场　·　回复生命和能量";
    else if(w&&distance(p,w)<=w.r)text=w.left<.32?"现在守护！":"离开红圈，或在命中前闪避";
    else if(until>s.time)text=help;
    else if(s.link)text="合击！趁现在用技能或奥义";
    else if(s.time<3)text=controlHelp[s.control];
    else if(live&&e.energy>=COST.ultimate)text="对手能量充足，小心奥义";
    else if(s.time<6)text=FIELDS[s.map].hint;
    else if(s.chain>=2&&bench?.hp&&s.swap<=0)text="接力换人，再用技能合击";
    else if(s.time<9)text="普攻回能，攒满 75 点释放奥义";
    else if(p.id==="crystal"&&p.shield&&bench?.hp&&!s.swap)text="现在接力，能把护盾传给队友";
    else if(p.id==="wind"&&p.slow&&!p.cd.dodge)text="闪避可解除减速";
    set(hint,text);hint.hidden=!text;
    hint.classList.toggle("pa-danger",!!w&&distance(p,w)<=w.r);
    if(control)set(control,"操作 · "+controls[s.control]+"  ⇄");
    for(const {key,button:b,label,info,timer} of buttons){
      const cool=key==="swap"?s.swap:p.cd[key];
      const cost=COST[key],missing=cost&&p.energy<cost;
      const main=key==="skill"?spec.skill:key==="ultimate"?spec.ultimate:labels[key];
      const desc=cost?cost+" 能量":key==="swap"?(bench?.hp?ROSTER[bench.id].name+" "+bench.hp:"休息中"):"";
      set(label,main);
      set(info,desc);
      set(timer,cool>0?(cool>1?Math.ceil(cool).toString():cool.toFixed(1)):"");
      b.classList.toggle("pa-spent",!!missing||!!cool||(key==="swap"&&!bench?.hp));
      b.classList.toggle("pa-ready",(!missing&&!cool&&(key==="ultimate"||key==="skill"&&s.link))||
        (key==="swap"&&!!bench?.hp&&s.swap<=0&&s.chain>=2));
      const title=main+(key==="skill"?" · "+spec.description:key==="ultimate"?" · "+spec.special:"");
      if(b.title!==title)b.title=title;
    }
  }
  update();
  const pool=Array.from({length:7},()=>{
    const el=document.createElement("b");el.hidden=true;floats.append(el);
    return {el,where:new T.Vector3(),remaining:0};
  });
  let cursor=0;
  function popup(p,text,tone){
    const slot=pool[cursor++%pool.length];
    slot.el.hidden=false;
    slot.el.textContent=text;
    slot.el.dataset.tone=tone;
    slot.remaining=.8;
    slot.where.set(p.x,2.12+(p===s.enemy&&combat.boss?.6:0),p.z);
  }
  const projected=new T.Vector3();
  function draw(camera,dt,reduced){
    for(const slot of pool){
      if(slot.remaining<=0)continue;
      slot.remaining-=dt;
      const el=slot.el;
      if(slot.remaining<=0){el.hidden=true;continue;}
      projected.copy(slot.where).project(camera);
      const x=projected.x*50+50,y=50-projected.y*50+(reduced?0:(slot.remaining-.8)*10);
      el.style.transform="translate3d("+x+"vw,calc("+y+" * var(--pa-vh)),0) translate(-50%,-60%)";
      el.style.opacity=Math.min(1,slot.remaining*4);
    }
  }
  return {stage,update,say,popup,draw,repeat,dispose(){release();abort.abort();}};
}
function advice(s){
  if(!s.result.win&&s.guard+s.dodges<2)return "红圈快填满时再按守护，能挡下冲击并反击。";
  if(s.result.win&&s.links>0)return "接力合击成功！下次试试先让曦羽雀增伤，再切换伙伴。";
  if(!s.links)return "连续两次普攻后接力，3 秒内施放技能可打出合击。";
  if(!s.result.win)return "观察对手的元素，换上克制它的伙伴能打出更多伤害。";
  return "避开对方的守护时机，趁蓄力使用雷系技能打断攻击。";
}
function report(ctx,s){
  const r=s.result;
  const hasBondRoom=s.team.some(p=>ctx.profile.heroes[p.id]?.bond<15);
  const title=r.win?(s.mode==="survival"?"三波全胜！":s.mode==="boss"?"首领挑战成功！":"对决胜利！"):
    s.time>=120?"时间到了":"再试一次吧";
  const panel=document.createElement("div");
  panel.className="pa-result";
  panel.innerHTML='<section role="dialog" aria-label="战斗结算"><div class="pa-score">'+r.rank+'</div>'+
    '<div class="pa-summary"><small>'+FIELDS[s.map].name+' · '+r.seconds+' 秒 · 击败 '+r.waves+' 位对手</small>'+
    '<h2>'+title+'</h2><strong>最佳伙伴　'+ROSTER[r.mvp].name+'</strong></div>'+
    '<div class="pa-tally">'+[["伤害",r.damage],["治疗",r.heal],["技能",r.skills],["守护",r.guard],["闪避",r.dodges],["合击",r.links]]
      .map(([label,value])=>'<div><b>'+value+'</b>'+label+'</div>').join("")+'</div>'+
    '<p class="pa-highlight"></p><p>'+advice(s)+'</p>'+
    '<div class="pa-prize" role="status">正在保存本局战报…</div>'+
    '<button type="button" data-pa="finish">'+(ctx.boss?"返回群岛":"返回营地")+'</button></section>';
  ctx.hud.append(panel);
  const best=({attack:"普攻",skill:"技能",ultimate:"奥义",link:"接力合击",counter:"反击",burn:"灼烧",lava:"场地喷发"})[s.highlight];
  const line=panel.querySelector(".pa-highlight");
  if(best&&s.record)set(line,"精彩瞬间 · "+best+"打出 "+s.record+" 点伤害");
  else line.hidden=true;
  const button=panel.querySelector("button");
  button.onclick=()=>ctx.finish(r);
  const prize=panel.querySelector(".pa-prize");
  Promise.resolve(ctx.report(r)).then(data=>{
    if(!panel.isConnected)return;
    const text=[];
    if(data?.earned)text.push("星砂 +"+data.earned);
    if(data?.newBadges?.length)text.push("徽章 · "+data.newBadges.join("、"));
    if(data?.newHeroes?.length)text.push("新伙伴 · "+data.newHeroes.map(id=>ROSTER[id].name).join("、"));
    if(r.win&&hasBondRoom)text.push("亲密度 +1");
    set(prize,text.join("　")||"本局记录已保存");
  }).catch(()=>set(prize,"请在网络恢复后重试保存"));
}

function liveReport(ctx,s){
  const r=s.result;
  const title=r.draw?"本场平局":r.win?"切磋胜利！":"切磋结束";
  const explanation={
    ko:"一支队伍的两位伙伴均已离场。",
    timeout:"时间到，按两队剩余生命的百分比判定。",
    left:r.win?"对手已认输，比赛结束。":"你已认输，比赛结束。",
    expired:"连接中断超时，本场按平局结束。",
    limit:"已达到游戏时长上限，本场按平局结束。"
  }[r.reason]||"比赛结束。";
  const standing=(team,side)=>'<div><strong>'+side+'</strong>'+
    team.map(p=>'<span>'+ROSTER[p.id].name+'　'+p.hp+' / '+p.maxHp+'</span>').join("")+'</div>';
  const panel=document.createElement("div");
  panel.className="pa-result";
  panel.innerHTML='<section role="dialog" aria-label="好友切磋结算"><div class="pa-score">'+(r.draw?"和":r.win?"胜":"负")+'</div>'+
    '<div class="pa-summary"><small>风铃森林 · '+r.seconds+' 秒</small><h2>'+title+'</h2><strong>好友切磋 · 统一等级</strong></div>'+
    '<div class="pa-tally pa-standings">'+standing(s.team,"我方生命")+standing(s.rivalTeam,"对方生命")+'</div>'+
    '<p>'+explanation+'</p><div class="pa-prize">切磋不发放奖励，不计入单人战绩</div>'+
    '<button type="button" data-pa="finish">返回营地</button></section>';
  panel.querySelector("button").onclick=()=>ctx.finish();
  ctx.hud.append(panel);
}

export function mountArena(ctx){
  const scene=ctx.scene;
  const field=stadium(ctx),warning=telegraph(ctx,0xff383e);
  const trap=telegraph(ctx,ctx.map==="ice"?0x3051fa:0xff8427);
  const range=place(scene,ring(ctx,.988,1,0xffffff,.64),0,.048,0);
  const hero=puppet(ctx,true), foe=puppet(ctx,false,ctx.mode==="boss");
  const trail=skills(ctx);
  let ending=0,finalized=false,disposed=false,zoom=0;
  const combat=ctx.live?new LiveCombat(ctx,event):new Combat(ctx,event),s=combat.s;
  let intro=ctx.live||ctx.saved||ctx.reduced?0:1.7,hudDelay=0;
  function act(key){
    if(s.result||disposed)return;
    intro=0;
    if(!combat.action(key,ctx.input)){
      const why=combat.reason(key);
      if(why)ui.say(why,1.15);
    }
    ui.update();
  }
  const ui=deck(ctx.hud,combat,act);
  ctx.bind({KeyJ:()=>act("attack"),KeyK:()=>act("skill"),KeyL:()=>act("ultimate"),
    KeyE:()=>act("guard"),Space:()=>act("dodge"),KeyQ:()=>act("swap")});
  function event(name,p,n){
    switch(name){
      case "hurt":
        ui.popup(p,"−"+n,p===s.enemy?"gold":"red");
        ctx.burst(p.x,.8,p.z,p===s.enemy?0xffd43f:0xff6a62,8);
        ctx.cue("hit");break;
      case "phase":
        ui.say(n===2?"二阶段 · 注意震波范围":"终章 · 震波后紧接追击",2);
        ctx.burst(p.x,.6,p.z,0xffc84c,23);break;
      case "wave":ctx.cue("heal");break;
      case "heal":
        if(ctx.live||p===combat.player)ui.popup(p,"+"+n,"green");
        ctx.cue("heal");break;
      case "energy":ui.popup(p,"回能","gold");ctx.cue("heal");break;
      case "block":ui.popup(p,"格挡","blue");break;
      case "counter":ui.popup(p,"完美守护","blue");break;
      case "dodge":ctx.cue("dodge");break;
      case "evade":ui.popup(p,"闪避","blue");break;
      case "swap":ctx.burst(p.x,.7,p.z,ROSTER[p.id].color,18);ctx.cue("skill");break;
      case "relayShield":ui.popup(p,"接盾 +"+n,"blue");break;
      case "stun":ui.say("眩晕 · 趁机进攻",1.1);break;
      case "guard":ctx.cue("guard");break;
      case "trap":ctx.burst(p.x,.3,p.z,ctx.map==="ice"?0x3fb4ff:0xff6327,18);break;
      case "strike":trail.foe.fire(p,n,ROSTER[p.id].color,"strike");break;
      case "link":case "skill":case "attack":case "ultimate":{
        const color=ROSTER[p.id].color,enemy=p===combat.enemy;
        (enemy?trail.foe:trail.own).fire(p,n,color,name);
        const big=name==="ultimate"||name==="link";
        if(big){
          zoom=.52;
          ui.say((enemy?"对手 · ":"")+(name==="link"?"伙伴合击！":ROSTER[p.id].ultimate+"！"),1.15);
        }
        if(name!=="attack"){
          ctx.cue("skill");
          ctx.burst(p.x,1,p.z,color,big?24:10);
        }
        break;
      }
      case "finish":
        if(!n.draw)ctx.cue(n.win?"win":"lose");
        if(n.win)ctx.burst(p.x,2,p.z,0xffd665,42);
        ui.update();
        break;
    }
  }
  function step(dt){
    if(s.result){
      ending+=dt;
      if(!finalized&&ending>=(ctx.reduced?.18:1.04)){
        finalized=true;
        ui.stage.hidden=true;
        if(ctx.live)liveReport(ctx,s);
        else report(ctx,s);
      }
      return;
    }
    if(intro>0){
      intro=Math.max(0,intro-dt);
      if(Math.hypot(ctx.input.x,ctx.input.z)>.01)intro=0;
    }else {
      ui.repeat(dt);
      combat.step(dt,ctx.input);
    }
    hudDelay-=dt;
    if(hudDelay<=0){hudDelay=.08;ui.update(intro);}
  }
  const target=new T.Vector3(),eye=new T.Vector3();
  let dist=0,aspect=0;
  function render(dt){
    const p=combat.player,e=combat.enemy,camera=ctx.camera;
    const portrait=camera.aspect<.85;
    const yaw=ctx.input.yaw;
    const dx=p.x-e.x,dz=p.z-e.z;
    const horizontal=Math.abs(dx*Math.cos(yaw)-dz*Math.sin(yaw));
    const depth=Math.abs(dx*Math.sin(yaw)+dz*Math.cos(yaw));
    target.set((p.x+e.x)/2,.62,(p.z+e.z)/2);
    const framing=Math.max(8.6,(horizontal+3.1)/(.78*camera.aspect),8+depth*.98);
    const start=intro>0?Math.pow(intro/1.7,2):0;
    zoom=Math.max(0,zoom-dt);
    const wanted=framing+start*4-(ctx.reduced?0:Math.sin(Math.PI*zoom/.52)*.63);
    // Reframe on the first draw after rotation. A pinch can bring the ring
    // closer but should leave both partners' faces inside the viewport.
    const blend=ctx.reduced||aspect!==camera.aspect||!dt?1:1-Math.exp(-9*dt);
    aspect=camera.aspect;
    dist+=(wanted-dist)*blend;
    eye.lerp(target,blend);
    const near=(horizontal+(combat.boss?2.5:2))/(.77*aspect)+.45*depth+.55;
    ctx.look(eye.x,eye.y,eye.z,Math.max(dist,near/(ctx.input.zoom||1)),(portrait?.61:.49)+.16*start);
    camera.updateMatrixWorld();
    field(s);warning(s.warning);trap(s.trap);
    hero.render(p,s.clock,ending);foe.render(e,s.clock,ending);
    range.visible=!s.result&&s.control!=="auto";
    range.position.set(p.x,.042,p.z);range.scale.setScalar(ROSTER[p.id].range);
    trail.render(dt);
    ui.draw(camera,dt,ctx.reduced);
  }
  return {
    step,render,
    snapshot:()=>combat.snapshot(),
    dispose(){
      disposed=true;
      ui.dispose();
      combat.dispose?.();
      hero.dispose();foe.dispose();
      ctx.hud.replaceChildren();
    }
  };
}
