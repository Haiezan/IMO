import {serviceSigns} from "./coaches.js?v=20261219-geo1";
import * as T from "../speed-chase/three.module.min.js";
import {pairs,curve,onCurve,carPosition,ink,water} from "./plan.js?v=20261219-geo1";

// Orthographic city model. World x/z are the exact planning coordinates.
export function scene(host,ui,map){
  const renderer=new T.WebGLRenderer({antialias:!ui.low});
  host.append(renderer.domElement);
  host.insertAdjacentHTML("beforeend",`<span>拖动旋转 · 双指平移缩放</span><div>
    <button data-view="ground">透视地面</button><button data-view="layer">全部层</button>
    <button data-view="follow">跟车</button><button data-view="reset">居中</button>
    <button data-m="scene">返回规划</button></div>`);
  const canvas=renderer.domElement,world=new T.Scene(),camera=new T.OrthographicCamera(-600,600,400,-400,1,5000);
  const sky=new T.HemisphereLight(0xfff8ef,0xb9c3d0,2),sun=new T.DirectionalLight(0xffe9bb,2);
  sun.position.set(-550,800,420);world.add(sky,sun);
  const cube=new T.BoxGeometry(),materials=new Map(),moving=new T.Group();
  world.add(moving);
  let base,land,rails,stamp,yaw=-.35,pitch=.88,zoom=1,follow=false,layer=2,ghost=false,raf,last=0;
  const center=new T.Vector3(500,0,330),trains=new Map();
  function paint(color,glow=false){
    const key=color+":"+glow;
    if(!materials.has(key))materials.set(key,glow?new T.MeshBasicMaterial({color}):new T.MeshStandardMaterial({color,roughness:.86}));
    return materials.get(key);
  }
  function block(group,x,y,z,w,h,d,color,glow=false){
    const obj=new T.Mesh(cube,paint(color,glow));
    obj.position.set(x,y,z);obj.scale.set(w,h,d);group.add(obj);return obj;
  }
  function dispose(group){
    if(!group)return;
    group.traverse(o=>{if(o.geometry&&o.geometry!==cube)o.geometry.dispose();});
    group.removeFromParent();
  }
  const floor=(l,i)=>l.heights[l.stops.indexOf(i)]||0;
  let snapshot,services,serviceKey;
  const lanes=new Map();
  const offset=8.5;
  function rebuild(s,services){
    lanes.clear();
    dispose(base);
    base=new T.Group();land=new T.Group();rails=new T.Group();world.add(base);base.add(land,rails);
    const size=s.extent||1,dx=500*size,dy=330*size;
    block(land,500,-6,330,2*dx+30,12,2*dy+30,0xd4e6c7);
    for(const [polygons,y,color] of [[s.water,2,0x57c4dc],[s.islands||[],2.5,0xd4e6c7]]){
      for(const poly of polygons){
        const shape=new T.Shape(poly.map(([x,z])=>new T.Vector2(x,-z)));
        const sheet=new T.Mesh(new T.ShapeGeometry(shape),paint(color));
        sheet.rotation.x=-Math.PI/2;sheet.position.y=y;land.add(sheet);
      }
    }
    for(const [x,z,r] of s.hills){
      const hill=new T.Mesh(new T.ConeGeometry(r,90,7),paint(0x6c9c78));hill.position.set(x,45,z);land.add(hill);
    }
    const step=100*Math.ceil(size/4);
    for(let x=520-step*Math.floor(dx/step);x<500+dx;x+=step)block(land,x,.4,330,9,1,dy*2,0xfaf5df);
    for(let z=330-step*Math.floor(dy/step);z<330+dy;z+=step)block(land,500,.4,z,dx*2,1,10,0xfaf5df);
    let seed=s.seed;
    const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const trackPoints=s.lines.flatMap(l=>pairs(l).flatMap(([a,b])=>{
      const path=curve(s,l,a,b);
      return Array.from({length:35},(_,j)=>onCurve(path,j/34));
    }));
    for(let x=48;x<997;x+=50)for(let z=54;z<650;z+=50){
      if(trackPoints.some(p=>Math.hypot(x-p.x,z-p.y)<30)||water(s,x,z)||s.places.some(p=>Math.hypot(x-p.x,z-p.y)<42))continue;
      const h=9+random()*26;
      block(land,x,h/2,z,18+random()*13,h,19,random()<.24?0x86bc90:0xe0dccc);
    }
    for(const p of s.places){
      const growth=p.urban?.level||0;
      const h=p.kind===4?6+growth*2:growth*(p.hub?16:10)+(p.kind===1?80:25)+(p.hub?55:p.built?16:0);
      for(let j=-1;j<=1;j++){
        const height=h*(1-Math.abs(j)*.4);
        if(water(s,p.x+23*j,p.y-32)||trackPoints.some(v=>Math.hypot(p.x+23*j-v.x,p.y-32-v.y)<17))continue;
        block(land,p.x+23*j,height/2,p.y-32,18,height,20,p.kind===4?0x63b079:p.hub&&growth>=2?0x5badb1:p.kind===0?0xffc38e:0x92b7cc);
        block(land,p.x+23*j,height,p.y-32,19,3,21,0xfffcf1);
        for(let level=7;level<height-4;level+=9){
          block(land,p.x+23*j,level,p.y-32,18.3,3,20.3,level%2===0?0xffd483:0x789fae,true);
        }
      }
      if(p.built)block(land,p.x,5,p.y,36,10,22,0x354f71);
    }
    for(const l of s.lines){
      const signs=services.get(l.id);
      lanes.set(l.id,signs.length>1?offset:0);
      const color=ink(l.color),group=new T.Group();rails.add(group);
      for(const [a,b] of pairs(l)){
        const track=curve(s,l,a,b),ha=floor(l,a),hb=floor(l,b);
        for(const sign of signs){
          const lateral=sign*lanes.get(l.id);
          function point(k){
            const p=onCurve(track,k);
            return new T.Vector3(p.x-Math.sin(p.angle)*lateral,9+32*(ha+(hb-ha)*k),p.y+Math.cos(p.angle)*lateral);
          }
          const pts=Array.from({length:19},(_,i)=>point(i/18));
          const rail=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts),24,4.5,8,false),paint(color,true));
          rail.visible=layer===2||ha===layer||hb===layer;group.add(rail);
          if(!rail.visible)continue;
          for(const v of pts.filter((_,i)=>i%5===1)){
            if(v.y>12||water(s,v.x,v.z)&&v.y>0)block(group,v.x,v.y/2,v.z,5,v.y,5,0x7b898a);
          }
          if(track.length<54)continue;
          const count=Math.ceil(track.length/185);
          for(let i=0;i<count;i++){
            const k=(i+.5)/count,p=point(k),tip=new T.Group();
            tip.position.copy(p);tip.position.y+=4.6;
            tip.rotation.y=-onCurve(track,k).angle+(sign<0?Math.PI:0);
            group.add(tip);
            for(const side of [-1,1]){
              block(tip,0,0,side*2,10,1.4,2.4,0xffffff,true).rotation.y=side*.52;
            }
          }
        }
      }
      for(const a of l.stops){
        if(layer!==2&&floor(l,a)!==layer)continue;
        const p=s.places[a],y=9+32*floor(l,a);
        if(s.event?.name==="车站关闭"&&a===s.event.stop){
          block(group,p.x,y,p.y,28,10,25,0x828891,true);
          block(group,p.x,y+11,p.y,21,15,20,0xc52543,true);
          block(group,p.x,y+19,p.y,15,2,4,0xffffff,true);
          continue;
        }
        block(group,p.x,y,p.y,28,10,25,color,true);
        block(group,p.x,y+6,p.y,22,4,19,0xffffff,true);
        if(p.hub)block(group,p.x,y+13,p.y,9,15,9,0xffb22d,true);
      }
    }
    land.visible=!ghost&&layer>=0;
  }
  function draw(now){
    raf=requestAnimationFrame(draw);
    if(document.hidden||now-last<(ui.low?65:ui.reduce?75:20))return;
    last=now;
    const s=ui.s,w=host.clientWidth,h=host.clientHeight;
    if(!w||!h)return;
    if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false);
    if(snapshot!==s){
      snapshot=s;
      const active=new Map(s.trains.map(t=>[t.line+"-"+t.number,t]));
      services=new Map(s.lines.map(l=>[l.id,serviceSigns(l,active)]));
      serviceKey=Array.from(services.values()).join("/");
    }
    const key=[s.version,s.urban?.history.at(-1)?.[0],s.places.length,s.event?.name==="车站关闭"?s.event.stop:"",layer,ghost,serviceKey].join(":");
    if(stamp!==key){stamp=key;rebuild(s,services);}
    const night=ui.theme===2||(!ui.theme&&s.info.date[2]==="夜间");
    renderer.setClearColor(night?0x122848:0xe1eff3);
    sun.intensity=night?.48:2;sky.intensity=night?.94:1.8;
    for(const train of trains.values())train.visible=false;
    let tracked=false;
    const size=ui.trainSize/100;
    for(const {a,b,id,i,u} of map.positions(now)){
      const l=s.lines.find(r=>r.id===id);if(!l)continue;
      const dir=s.trains.find(t=>t.line===id&&t.number===i+1)?.direction||1;
      for(let j=0;j<l.cars;j++){
        // At a platform use the tangent of the incoming span, not a zero-length segment.
        const n=l.stops.length,previous=l.stops.indexOf(a)-dir;
        const from=a===b&&(l.loop||previous>=0&&previous<n)?l.stops[(previous+n)%n]:a;
        const p=carPosition(s,l,from,b,dir,a===b?1:u,j,37*size);
        if(!p)continue;
        const tag=id+":"+i+":"+j,ha=floor(l,p.a),hb=floor(l,p.b);
        if(layer!==2&&ha!==layer&&hb!==layer)continue;
        let train=trains.get(tag);
        if(!train){
          train=new T.Group();moving.add(train);trains.set(tag,train);
          block(train,0,0,0,30,10,11,0xffffff,true);
          train.userData.stripe=block(train,0,1,0,24,5,12,ink(l.color),true);
          if(!j){
            block(train,12,6,0,6,3,8,0xffbc47,true);
            train.userData.beacon=block(train,0,10,0,9,9,9,0xffd21e,true);
          }
        }
        train.visible=true;
        train.userData.stripe.material=paint(ink(l.color),true);
        if(!j){
          const lamp=train.userData.beacon;
          lamp.visible=!i&&s.event?.name==="列车故障"&&id===s.event.line&&!s.event.relief;
          if(lamp.visible)lamp.scale.y=ui.reduce?9:9+5*Math.sin(now/250);
        }
        train.scale.setScalar(size);
        const lateral=lanes.get(id)?Math.max(offset,6*size+1):0;
        train.position.set(p.x-Math.sin(p.angle)*lateral,13+5*size+32*(ha+(hb-ha)*p.fraction),p.y+Math.cos(p.angle)*lateral);
        train.rotation.y=-p.angle;
        if(follow&&!tracked){center.copy(train.position);tracked=true;}
      }
    }
    const span=follow?1:s.extent||1;
    const half=Math.max(450,600*h/w)*span/zoom;
    camera.far=5000*span;
    camera.top=half;camera.bottom=-half;camera.right=half*w/h;camera.left=-camera.right;camera.updateProjectionMatrix();
    camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(1650*span).add(center);
    camera.lookAt(center);renderer.render(world,camera);
    if(map.bubble.target){
      const {train,stop}=map.bubble.target;
      let point;
      if(train){
        const [line,number]=train.split("-");
        const head=trains.get(line+":"+(number-1)+":0");
        if(head?.visible)point=head.position.clone();
      }else if(s.places[stop]){
        const p=s.places[stop];
        const levels=s.lines.filter(l=>l.stops.includes(stop)).map(l=>floor(l,stop));
        if(!levels.length||layer===2||levels.includes(layer)){
          const level=!levels.length?0:layer===2?Math.max(...levels):layer;
          point=new T.Vector3(p.x,14+32*level,p.y);
        }
      }
      if(point)point.project(camera);
      map.bubble.place(point&&{x:(1+point.x)*w/2,y:(1-point.y)*h/2},w,h);
    }
  }
  const pointers=new Map(),clamp=z=>Math.max(.55,Math.min(6*(ui.s.extent||1),z));
  canvas.onwheel=e=>{e.preventDefault();zoom=clamp(zoom*(e.deltaY>0?.9:1.1));};
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e);};
  canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>pointers.delete(e.pointerId);
  canvas.onpointermove=e=>{
    const old=pointers.get(e.pointerId);if(!old)return;
    pointers.set(e.pointerId,e);
    const dx=e.clientX-old.clientX,dy=e.clientY-old.clientY;
    if(pointers.size===1&&!e.shiftKey){
      yaw-=dx*.008;pitch=Math.max(.16,Math.min(1.52,pitch+dy*.007));return;
    }
    const other=[...pointers.values()].find(v=>v!==e);
    if(other){
      const distance=p=>Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY);
      zoom=clamp(zoom*distance(e)/Math.max(1,distance(old)));
    }
    follow=false;
    center.x-=(dx*Math.cos(yaw)+dy*Math.sin(yaw))/zoom;
    center.z-=(dy*Math.cos(yaw)-dx*Math.sin(yaw))/zoom;
  };
  host.onclick=e=>{
    const b=e.target;
    if(b.dataset.view==="ground"){ghost=!ghost;b.textContent=ghost?"恢复地面":"透视地面";}
    if(b.dataset.view==="layer"){layer=layer===-2?2:layer-1;b.textContent=["地下二层","地下一层","地面","高架","全部层"][layer+2];}
    if(b.dataset.view==="follow"){follow=!follow;zoom=follow?3:1;b.textContent=follow?"自由视角":"跟车";}
    if(b.dataset.view==="reset"){follow=false;zoom=1;center.set(500,0,330);pitch=.88;yaw=-.35;host.querySelector("[data-view=follow]").textContent="跟车";}
  };
  draw(performance.now());
  return {stop(){cancelAnimationFrame(raf);dispose(base);cube.dispose();for(const m of materials.values())m.dispose();renderer.dispose();renderer.forceContextLoss();}};
}
