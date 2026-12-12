import * as T from "../speed-chase/three.module.min.js";
import {ISLANDS, BRIDGES, OBSTACLES, has, insideIsland} from "./quests.js";

const gold=0xffc452, cream=0xffefa9, teal=0x40dfc6, indigo=0x555692;
const tau=Math.PI*2;

// Chamfered shores match the walkable octagons. Each strip shades a different
// geological layer, leaving a pale wake below the waterline.
function coastline(kit,island){
  const rim=island.id==="moon"
    ? Array.from({length:16},(_,i)=>[3.28*Math.cos(i*tau/16),3.28*Math.sin(i*tau/16)])
    : [[8.35,4.65],[4.65,8.35],[-4.65,8.35],[-8.35,4.65],[-8.35,-4.65],[-4.65,-8.35],[4.65,-8.35],[8.35,-4.65]];
  const tiers=[[0,1,island.top],[-.23,1.02,island.edge],[-.52,.984,island.cliff],
    [-1.09,1.03,0x76ede5],[-1.16,1.105,0xa5f4f3],[-1.21,1.19,0x4bcfd7]];
  const positions=[], colors=[], tint=new T.Color();
  function put([x,z],[h,scale],color){
    positions.push(x*scale,h,z*scale);
    tint.set(color).toArray(colors,colors.length);
  }
  for(let i=0;i<rim.length;i++){
    const a=rim[i], b=rim[(i+1)%rim.length];
    for(const p of [[0,0],b,a])put(p,tiers[0],island.top);
    for(let k=1;k<tiers.length;k++){
      const lower=tiers[k], upper=tiers[k-1], color=lower[2];
      for(const p of [a,b])put(p,upper,color);
      put(a,lower,color);
      put(a,lower,color);
      put(b,upper,color);
      put(b,lower,color);
    }
  }
  const geo=kit.keep(new T.BufferGeometry());
  geo.setAttribute("position",new T.Float32BufferAttribute(positions,3));
  geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  const result=new T.Mesh(geo,kit.keep(new T.MeshLambertMaterial({vertexColors:true})));
  result.position.set(island.x,0,island.z);
  result.receiveShadow=true;
  return result;
}

function landmark(parts,i){
  const [x,z,r]=OBSTACLES[i];
  const tube=(color,y,w,h)=>parts.tube(color,x,y,z,w,h,w);
  if(i===5 || i===13){
    const clock=i===13;
    const paint=clock?0xd57355:0x7467b0;
    tube(indigo,.29,3.25,.64);
    tube(gold,.63,3,.13);
    tube(clock?0xffceb0:0xc7c6fc,1.95,2.42,2.65);
    for(let j=0;j<8;j++){
      const a=j*tau/8, u=x+1.21*Math.sin(a),v=z+1.21*Math.cos(a);
      parts.box(paint,u,1.8,v,.26,2.5,.28,0,a)
        .box(indigo,x+1.18*Math.sin(a+.39),1.58,z+1.18*Math.cos(a+.39),.44,.74,.22,0,a+.39);
    }
    tube(paint,3.26,3.19,.38);
    tube(gold,3.51,2.96,.16);
    parts.cone(paint,x,4.2,z,3.18,1.28,3.18).tube(cream,x,5,z,.17,.61,.17).star(gold,x,5.56,z,.83,.83,.2);
    return;
  }
  if(i<5){
    tube(0x995349,1.08,.45,2.2);
    for(const side of [-1,1])parts.box(0x995349,x+side*.31,1.59,z,.2,1,.2,0,0,-side*.8);
    const blossom=i===0 || i===3;
    parts.gem(blossom?0xf0889b:0x4db97a,x,2.12,z,2.63,1.95,2.43)
      .gem(blossom?0xffb4b0:0x87d76c,x+.2,2.75,z,1.96,1.58,2.21)
      .gem(blossom?0xffcabc:0xb6ea63,x-.79,2.55,z+.31,1.24,1.07,1.08);
    for(const side of [-1,1])parts.ball(blossom?cream:0xff9351,x+side*.61,2.25,z+.95,.31);
  }else if(i<=8 || i===12){
    const coral=i===12;
    for(let j=-1;j<=1;j++){
      const y=j===0?2.1:1.27;
      parts.gem(coral?0xff9173:0x8475dd,x+j*.56,y*.39,z,.65,y,.63,0,0,-j*.37)
        .cone(coral?0xffcb7d:0x8bf1fa,x+j*.75,y*.87,z,.42,.77,.45,0,0,-j*.37);
    }
  }else{
    const height=1.5+r*.55;
    tube(i<13?0xe09b62:indigo,.19,1.48,.36);
    tube(i<13?0xffefca:0xb3d1dd,height*.5,.86,height);
    tube(gold,height,1.18,.18);
    parts.gem(i<13?teal:0xff906e,x,height+.37,z,.62,.76,.62);
  }
}

function buildBridge(kit,{x,z,angle,needs}){
  const board=kit.pieces(), vine=needs==="rescue", secret=needs==="secretWay";
  const length=secret?4.2:6;
  for(let i=0;i<=12;i++){
    const v=length*(i/12-.5), high=Math.sin(i*Math.PI/12)*.09;
    board.box(vine?(i%2?0x93d965:0x70bd68):secret?0xb8bcff:i%2?0xffcb92:0xe69961,
      0,-.08+high,v,secret?2.14:2.68,.2,length/13,0,.035*Math.sin(5*i));
    if(!secret && i%4===0)for(const s of [-1,1]){
      board.tube(vine?0x438a5b:0x985345,s*1.37,.13,v,.2,1.1,.2)
        .gem(vine?0xb8f66c:cream,s*1.37,.73,v,.32);
    }
  }
  for(const s of [-1,1])board.box(vine?0x358651:0x925f59,s*(secret?.97:1.33),secret?-.02:.39,0,.13,.16,length);
  const root=board.mesh();
  root.position.set(x,0,z);
  root.rotation.y=angle;
  root.receiveShadow=true;
  return root;
}

function props(kit,id){
  const p=kit.pieces();
  switch(id){
    case "seed":
      p.gem(gold,0,.65,0,.57,.95,.53).star(cream,0,1.26,0,.59,.59,.17);
      for(let i=-1;i<2;i+=2)p.ball(0x249d67,i*.25,.34,0,.83,.28,.44,0,0,i*.6);
      break;
    case "dew":
      p.tube(0x70cdbe,0,.07,0,2.1,.15,2.1).tube(0x55e4f7,0,.15,0,1.86,.12,1.86)
        .ball(0x25b5ed,0,.73,0,.64,.68,.64).cone(0x77e6ff,0,1.1,0,.57,.54,.57)
        .ball(0xffffff,-.1,.81,.29,.14);
      break;
    case "rescue":
      for(let j=0;j<9;j++){
        const a=j*tau/9, h=1.4-.76*Math.cos(a);
        p.gem(j%2?0x56c9fa:0xb6f9ff,.84*Math.sin(a),h*.4,.84*Math.cos(a),.48,h,.51,.22*Math.cos(a),0,-.22*Math.sin(a));
      }
      break;
    case "chest":
      p.tube(0xbc7060,0,.06,0,2.1,.13,2.1).tube(gold,0,.14,0,1.78,.05,1.78)
        .star(cream,0,.17,0,1,1,.04,-Math.PI/2)
        .box(0x99504a,0,.38,-.88,1.34,.62,.83).tube(0xcd5e3d,0,.69,-.88,.88,1.34,.88,0,0,Math.PI/2);
      for(const side of [-1,1])p.box(gold,side*.49,.57,-.88,.13,.91,.91);
      p.box(gold,0,.63,-.39,.31,.34,.1);
      break;
    case "chime":
      for(let j=-1;j<=1;j++)p.cap(gold,j*.73,1.47,.02,.64,.65,.64)
        .tube(cream,j*.73,1.16,.02,.74,.12,.74).ball(indigo,j*.73,.99,0,.24);
      for(const side of [-1,1])p.box(indigo,side*1.34,.99,0,.17,2,.24);
      p.box(0xc8564f,0,2,0,3.26,.21,.35);
      break;
    case "beacon": case "north": case "south":{
      const paint=id==="beacon"?teal:id==="north"?gold:0xeee8ff;
      p.tube(indigo,0,.21,0,1.16,.51,1.16).tube(paint,0,.53,0,1.32,.15,1.32)
        .tube(indigo,0,.92,0,.28,.83,.28).gem(paint,0,1.43,0,.63);
      for(let j=0;j<6;j++){
        const a=j*tau/6;
        p.box(paint,.54*Math.sin(a),1.43+.54*Math.cos(a),0,.2,.43,.09,0,0,-a);
      }
      break;
    }
  }
  return p.mesh();
}

export function createIslands(ctx,points){
  const {scene,kit,quality,reduced}=ctx;
  const simple=quality==="low";
  const shell=new T.Group();
  scene.add(shell);
  scene.background=new T.Color(0x99deff);
  scene.fog=new T.Fog(0xc7f5ff,11,simple?27:38);
  const lights=scene.children.filter(item=>item.isLight).map(light=>({light,base:light.intensity}));
  for(const island of ISLANDS)shell.add(coastline(kit,island));

  let seed=37;
  const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const ocean=kit.keep(new T.MeshLambertMaterial({color:0x45c2d8}));
  const sea=new T.Mesh(kit.keep(new T.PlaneGeometry(160,160)),ocean);
  sea.rotation.x=-Math.PI/2;
  sea.position.y=-1.23;
  shell.add(sea);
  const curls=kit.pieces(), banks=kit.pieces(), ground=kit.pieces();
  for(let j=0;j<(simple?120:245);j++){
    const x=(rng()-.5)*66,z=(rng()-.5)*66;
    curls.box(j%2?0x82e1e7:0x67d7e4,x,-1.2,z,.2+rng()*1.25,.02,.06,0,rng()*.2);
    if(j<22){
      const a=j*tau/22;
      banks.gem(j%2?0x628897:0x669daa,31*Math.cos(a),-1,31*Math.sin(a),6+rng()*7,6+rng()*8,8);
    }
  }
  const wake=curls.mesh();
  wake.castShadow=false;
  shell.add(wake);
  // Keep tall props separate so a tree or tower between the camera and the
  // hero can be cut away without changing the entire instanced landscape.
  const tall=[];
  OBSTACLES.forEach(([x,z,r],i)=>{
    if(i>5 && i!==13){landmark(banks,i);return;}
    const pieces=kit.pieces();
    landmark(pieces,i);
    const mesh=pieces.mesh();
    shell.add(mesh);
    tall.push({x,z,r,i,mesh});
  });
  for(const island of ISLANDS){
    for(let n=0;n<(simple?29:64);n++){
      const x=island.x+(rng()-.5)*16, z=island.z+(rng()-.5)*16;
      if(!insideIsland(island,x,z))continue;
      ground.tube(island.edge,x,.006,z,.28+rng()*.53,.008,.26+rng()*.45);
      if(n%3 && !simple){
        ground.cone(island.edge,x,.12,z,.15,.33,.25,0,0,-.39)
          .cone(island.edge,x-.14,.079,z,.12,.26,.24,0,0,.4);
        if(n%2)ground.gem(n%5?cream:0xff9785,x,.29,z,.18);
      }
    }
  }
  for(const [a,b,paving] of [["guide","seed",0xeed894],["guide","dew",0xeed894],
    ["guide","rescue",0xeed894],["beacon","fork",0xded0ec],["chime","crown",0xb6cfcb]]){
    const from=points[a],to=points[b];
    for(let j=0;j<10;j++){
      const f=j/10;
      ground.tube(paving,from.x+(to.x-from.x)*f+(j%2)*.25,.013,from.z+(to.z-from.z)*f,.84,.02,.57,0,rng()*.4);
    }
  }
  banks.instances(shell,true,true);
  ground.instances(shell,false,true);

  // Crystal grotto behind the optional island's nocturnal guest.
  const cave=kit.pieces();
  for(let j=0;j<=8;j++){
    const a=j*Math.PI/8;
    cave.gem(j%2?0x6164a3:0x8476bd,1.7*Math.cos(a),.41+2.21*Math.sin(a),-1.26,1.15,1.44,1.14,0,0,a)
      .gem(j%2?0x74e8dd:0xc6aeff,1.86*Math.cos(a),.27+.22*(j%3),-1.55+.7*Math.sin(a),.43,.99,.48);
  }
  cave.star(cream,0,2.77,-.64,.61,.61,.13);
  const grotto=cave.mesh();
  shell.add(grotto);

  // A rotating windmill and clock hands make the two towers legible from afar.
  const vanes=kit.pieces().tube(gold,0,0,.19,.55,.43,.55,Math.PI/2);
  for(let j=0;j<4;j++){
    const a=j*tau/4;
    vanes.box(j%2?0xffffdd:0xf7a35b,Math.sin(a)*.93,Math.cos(a)*.93,0,.49,1.52,.16,0,.23,-a);
  }
  const mill=vanes.mesh();
  mill.position.set(-11,2.97,-13.25);
  tall.find(prop=>prop.i===5).mesh.add(mill);
  const dial=kit.pieces().tube(cream,0,0,.05,1.93,.26,1.93,Math.PI/2);
  for(let i=0;i<12;i++)dial.box(indigo,.8*Math.sin(tau*i/12),.8*Math.cos(tau*i/12),.2,.082,.16,.08,0,0,-tau*i/12);
  const clock=dial.mesh();
  clock.position.set(11,2.33,10.38);
  const hand=kit.pieces().box(indigo,0,.3,.32,.08,.6,.1).box(indigo,.23,0,.32,.46,.12,.1).mesh();
  clock.add(hand);
  tall.find(prop=>prop.i===13).mesh.add(clock);

  const bridges=BRIDGES.map(info=>{
    const bridge=buildBridge(kit,info);
    shell.add(bridge);
    return bridge;
  });
  const objects={};
  for(const id of ["seed","dew","rescue","chest","beacon","north","south","chime"]){
    const mesh=props(kit,id);
    mesh.position.set(points[id].x,0,points[id].z);
    objects[id]=mesh;
    shell.add(mesh);
  }

  const beam=kit.pieces().gem(gold,0,0,0,.46,.67,.46).gem(cream,0,-.49,0,.17).mesh();
  beam.castShadow=false;
  const ring=new T.Mesh(kit.keep(new T.RingGeometry(1.05,1.16,32)),kit.keep(new T.MeshBasicMaterial({color:0xfff390})));
  ring.rotation.x=-Math.PI/2;
  shell.add(beam,ring);
  const sky=new T.Color(0x91d5fe),night=new T.Color(0x505684),mist=new T.Color(0xc7f5ff);
  const shower=kit.pieces();
  for(let i=0;i<(simple?35:110);i++)
    shower.box(0xc9eaff,16*rng()-8,rng()*7,16*rng()-8,.024,.29,.024,0,0,-.14);
  const rain=shower.mesh();
  rain.castShadow=false;
  shell.add(rain);
  function update(trip,flags,wins,target,weather){
    const dx=Math.sin(ctx.input.yaw),dz=Math.cos(ctx.input.yaw);
    for(const prop of tall){
      const x=prop.x-trip.x,z=prop.z-trip.z;
      const front=x*dx+z*dz;
      prop.mesh.visible=front<=0 || front>prop.r*4.1 || Math.abs(x*dz-z*dx)>prop.r*1.11;
    }
    grotto.visible=has(flags,"secretWay",wins) &&
      (Math.hypot(trip.x,trip.z)>3.2 || dz>-.35);
    const t=trip.clock, fade=(1-Math.cos(t*tau/240))*.5;
    scene.background.copy(sky).lerp(night,fade);
    scene.fog.color.copy(mist).lerp(night,fade);
    for(const {light,base} of lights)light.intensity=base*(1-.26*fade-(weather?.1:0));
    for(let i=0;i<bridges.length;i++)bridges[i].visible=has(flags,BRIDGES[i].needs,wins);
    for(const id of ["seed","dew","rescue","chest","chime"])objects[id].visible=!has(flags,id);
    objects.north.visible=objects.south.visible=!has(flags,"sluice");
    rain.visible=weather&&!reduced;
    if(!reduced){
      rain.position.set(trip.x,1-(t*6)%4,trip.z);
      mill.rotation.z=-t*.62;
      hand.rotation.z=-t*tau/60;
      wake.position.x=.52*Math.sin(t*.83);
    }
    beam.visible=ring.visible=!!target;
    if(target){
      const y=target===points.chime?2.87:2.47;
      beam.position.set(target.x,y+(reduced?0:.13*Math.sin(t*3.5)),target.z);
      beam.rotation.y=reduced?0:t;
      ring.position.set(target.x,.065,target.z);
    }
  }
  return {update,dispose:()=>shell.removeFromParent()};
}
