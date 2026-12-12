import * as T from "./three.module.min.js";
import {randomSequence} from "./world-kit.js";

const gold=0xffc42e,white=0xfff9e3,coral=0xff5430,teal=0x16d6de,blue=0x1254d2,ink=0x272d4c;
const itemColors={shoes:coral,drink:0x50bd4e,shield:blue,board:0xec4783,hourglass:gold,magnet:coral,slow:ink,hint:teal};

function obstacle(p,kind) {
  if(kind==="ice"||kind==="puddle"){
    p.ball(kind==="ice"?0xc8f9ff:0x317cc9,0,.018,0,2.61,.084,1.254)
      .ball(white,-.14,.044,.273,1.217,.061,.149);
  }else if(kind==="rock"){
    p.hill(0x807883,0,.266,0,1.47,.947,1.208)
      .gem(0xaca3a1,.746,.188,.162,.834,.661,.648);
  }else if(kind==="crate"){
    p.box(0xca6f32,0,.489,0,.978,.978,.978);
    for(const s of [-1,1])p.box(0xffc873,0,.488,s*.497,.131,1.212,.061,0,0,s*.77)
      .box(0xffc873,s*.47,.49,0,.098,1.016,1.021);
  }else if(kind==="log"){
    p.tube(0x984a2b,0,.297,0,.643,2.312,.643,0,0,Math.PI/2);
    for(const s of [-1,1])p.tube(0xffbc63,s*1.173,.298,0,.516,.072,.516,0,0,Math.PI/2)
      .tube(0x894128,s*.49,.549,0,.215,.47,.215,0,0,s*.419);
  }else{
    const y=kind==="barrier"?.731:2.03;
    for(const s of [-1,1])
      p.box(ink,s*1.053,y/2,0,.153,y,.147)
        .box(ink,s*1.053,.088,0,.327,.174,.853)
        .ball(gold,s*1.053,y+.237,0,.179);
    p.box(coral,0,y,0,2.34,.35,.172);
    for(let i=-2;i<=2;i++)p.box(white,i*.435,y,0,.204,.368,.188,0,0,.364);
  }
}

function pickup(p,kind) {
  const color=itemColors[kind]||gold;
  if(kind==="coin"){
    p.tube(0xef8b13,0,0,0,.71,.17,.71,Math.PI/2)
      .tube(gold,0,0,0,.623,.184,.623,Math.PI/2)
      .star(white,0,0,0,.414,.414,.204);
  } else if(kind==="shoes"){
    p.ball(color,.083,-.154,0,.793,.332,.331)
      .box(color,-.126,.026,0,.369,.499,.342)
      .box(white,.055,-.279,0,.75,.093,.346)
      .box(gold,-.118,.101,0,.412,.076,.391);
  } else if(kind==="drink"){
    p.tube(color,0,0,0,.454,.636,.454)
      .tube(white,0,.333,0,.477,.079,.477)
      .star(white,0,0,0,.292,.292,.463);
  } else if(kind==="board"){
    p.ball(color,0,0,0,.869,.141,.364,0,0,.279);
    for(const s of [-1,1])p.tube(ink,s*.243,-.117+s*.071,0,.18,.285,.18,Math.PI/2);
  } else if(kind==="magnet"){
    p.box(color,0,-.226,0,.567,.197,.222);
    for(const s of [-1,1])p.box(color,s*.224,-.044,0,.166,.416,.226)
      .box(white,s*.224,.213,0,.166,.166,.226);
  } else if(kind==="hourglass"){
    for(const s of [-1,1])p.box(ink,0,s*.319,0,.584,.071,.314)
      .cone(color,0,s*.14,0,.426,.304,.426,s===1?Math.PI:0);
  } else if(kind==="shield"){
    p.tube(blue,0,.052,0,.643,.216,.643,Math.PI/2)
      .cone(blue,0,-.171,0,.522,.437,.196,Math.PI)
      .star(white,0,.068,0,.408,.408,.244);
  } else if(kind==="hint"){
    p.box(color,0,0,0,.534,.69,.107);
    for(let i=-1;i<=1;i++)p.box(white,0,.156*i,0,.392,.081,.156);
  } else {
    p.tube(color,0,0,0,.617,.186,.617,Math.PI/2)
      .box(coral,0,0,0,.48,.124,.232);
  }
}

function finishLine(kit) {
  const p=kit.pieces();
  for(const s of [-1,1])p.tube(ink,s*4.289,2.454,0,.222,4.901,.222)
    .box(coral,s*4.289,2.274,0,.348,3.99,.349)
    .ball(gold,s*4.289,4.876,0,.465);
  for(let j=0;j<2;j++)for(let i=-11;i<=11;i++) {
    const paint=(i+j)%2?ink:white;
    p.box(paint,i*.37,.034,j*.365,.374,.024,.374)
      .box(paint,i*.37,4.174+j*.37,0,.374,.379,.112);
  }
  return p.mesh();
}

// Pools grow only to the peak simultaneous instances in the visible part of a run.
export function createCourseProps(kit,scene) {
  const pools=new Map(), finish=finishLine(kit);
  const border=kit.keep(new T.TorusGeometry(.525,.049,7,24));
  const rim=kit.keep(new T.MeshBasicMaterial({color:0xffef9c}));
  const shield=kit.keep(new T.MeshBasicMaterial({color:0x60fdff,transparent:true,opacity:.26,depthWrite:false}));
  const bubble=new T.Mesh(kit.forms.ball,shield);
  bubble.scale.set(2.42,3.159,2.42);
  scene.add(finish,bubble);
  function acquire({kind,type}){
    if(!pools.has(kind)){
      const p=kit.pieces();
      if(type==="obstacle")obstacle(p,kind);
      else pickup(p,kind);
      const mesh=p.mesh();
      if(type==="item")mesh.add(new T.Mesh(border,rim));
      pools.set(kind,{model:mesh,used:0,clones:[]});
    }
    const pool=pools.get(kind),slot=pool.used++;
    if(!pool.clones[slot]){
      const copy=pool.model.clone();
      scene.add(copy); pool.clones.push(copy);
    }
    const mesh=pool.clones[slot];
    mesh.visible=true;
    return mesh;
  }
  function draw(game,ground,time){
    for(const {clones} of pools.values())for(const mesh of clones)mesh.visible=false;
    for(const pool of pools.values())pool.used=0;
    bubble.visible=!game.preview && !!game.shield;
    bubble.position.set(0,ground(0)+1.256,0);
    const remaining=game.distance-game.player.pos;
    finish.visible=!game.preview&&!game.solo&&remaining<=42&&remaining>=-2;
    if(finish.visible)finish.position.set(0,ground(-remaining),-remaining);
    if(game.preview)return;
    for(const obj of game.objects||[]) {
      const d=obj.pos-game.player.pos, pickup=obj.type!=="obstacle";
      if(d>42||d< -5||(pickup&&obj.cleared))continue;
      const mesh=acquire(obj), z=d>3?-3-(d-3)*.54:-d;
      mesh.position.set(obj.lane*1.464,ground(z)+(pickup?.914+.109*Math.sin(4*time):0),z);
      if(pickup)mesh.rotation.y=obj.type==="coin"?time*2.85:.653+.472*Math.sin(time);
      else mesh.rotation.x=Math.atan(ground(z-.5)-ground(z+.5));
    }
  }
  return {draw};
}

export function createParticles(kit,scene,{seed,reduced,map,weather,quality}){
  const random=randomSequence(seed+7), matrix=new T.Matrix4();
  const sky=weather==="clear"&&map==="snow"?"snow":weather;
  const lanes=sky==="rain"||sky==="snow"||sky==="dust"||sky==="wind";
  const count=quality==="low"?73:193;
  function particles(geometry,color,total,opacity=1){
    const mat=kit.keep(new T.MeshBasicMaterial({color,transparent:opacity<1,opacity,depthWrite:opacity===1}));
    const batch=kit.keep(new T.InstancedMesh(geometry,mat,total));
    batch.frustumCulled=false; scene.add(batch); return batch;
  }
  const bits=particles(kit.forms.star,gold,27);
  const streak=particles(kit.forms.box,0xbdfaff,17,.69);
  const air=lanes?particles(kit.forms.gem,sky==="dust"?0xffd39e:0xffffff,count,sky==="snow"?.89:.56):null;
  const origins=Array.from({length:count},()=>[random(),random(),random()]);
  const direction=new T.Vector3();
  function set(batch,index,x,y,z,w,h,d,angle=0){
    matrix.makeRotationZ(angle).scale(direction.set(w,h,d)).setPosition(x,y,z);
    batch.setMatrixAt(index,matrix);
  }
  function draw(game,ground,time){
    const boost=!reduced && !game.preview && game.player.sprint;
    streak.visible=boost;
    bits.visible=!reduced && !game.preview && (boost || (game.done&&game.won) || game.effects?.combo>game.elapsed);
    if(streak.visible){
      for(let i=0;i<streak.count;i++){
        const [a,b,c]=origins[i];
        set(streak,i,(i%2?1:-1)*(.57+a*.74),ground(0)+.254+b*1.84,(time*9+c*3)%3,.025,.028,1.326);
      }
      streak.instanceMatrix.needsUpdate=true;
    }
    if(bits.visible){
      for(let i=0;i<bits.count;i++){
        const [a,b,c]=origins[i], age=(a+time*1.22)%1, size=.171*(1-age);
        set(bits,i,(b-.5)*(1+age*3),ground(0)+.429+c+.791*Math.sin(age*Math.PI),age*2.17,size,size,.046,time*6);
      }
      bits.instanceMatrix.needsUpdate=true;
    }
    if(air) {
      const rain=sky==="rain", drift=sky==="dust"||sky==="wind";
      const t=reduced?0:time;
      for(let i=0;i<count;i++){
        const [a,b,c]=origins[i],x=(18*a+t*(drift?10:.89))%18-9;
        const y=ground(0)+9-((b*9+t*(rain?12:drift?.3:1.97))%9), z=c*18-11;
        set(air,i,x,y,z,rain?.031:drift?.23:.074,rain?.442:drift?.048:.082,.056,rain?.13:0);
      }
      air.instanceMatrix.needsUpdate=true;
    }
  }
  return {draw};
}
