import {roundedRect} from "./canvas.js?v=20261218-ipad1";
import {curve,onCurve,pairs,ink} from "./plan.js?v=20261218-town1";
import {pictogram} from "./icons.js?v=20261218-seat1";

// Measure the rail once per snapshot. Reversing a train only reverses the
// tangent and the order of its coaches. Loops wrap at the closing segment.
const rails=new WeakMap();
function rail(s,l){
  let route=rails.get(l);
  if(route?.city===s)return route;
  let length=0;
  const sections=pairs(l).map(([a,b],index)=>{
    const path=curve(s,l,a,b),start=length;
    length+=path.length;
    return {path,start,index,end:length};
  });
  route={city:s,sections,length};
  rails.set(l,route);
  return route;
}

function locate(route,direction,at){
  const {length,sections}=route;
  at=(at%length+length)%length;
  const section=sections.find(v=>v.end>=at)||sections.at(-1);
  const p=onCurve(section.path,(at-section.start)/(section.path.length||1));
  if(direction<0)p.angle+=Math.PI;
  return {...p,section:section.index};
}

// Ease a finite train into its berth so even the last car is visible at a
// terminus. Outside the end zones the train follows its simulated position.
function berth(distance,clearance){
  const t=Math.min(1,distance/(2*clearance));
  return clearance*(1-t)**2;
}

export function coaches(s,l,frame,train,scale,large,detail=2,size=1){
  const route=rail(s,l),length=route.length*scale;
  if(!length)return [];
  const {a,b,u,i}=frame;
  const start=l.stops.indexOf(a),end=l.stops.indexOf(b),n=l.stops.length;
  if(start<0||end<0)return [];
  const forward=a===b?train.direction>0:end===start+1||(l.loop&&start===n-1&&end===0);
  const dir=forward?1:-1;
  const origin=route.sections[start]?.start??route.length;
  const section=route.sections[forward?start:end];
  const at=(origin+(a===b?0:dir*section.path.length*u))*scale;
  if(detail<2){
    const hw=(detail?12:6.5)*size,hh=(detail?5:3)*size;
    const center=l.loop?at:Math.min(length,Math.max(0,at+berth(at,hw)-berth(length-at,hw)));
    const p=locate(route,dir,center/scale);
    return [{...p,dir,id:l.id,index:i,field:"count",j:0,color:ink(l.color||l.id),
      hw,hh,compact:true,detail,size,load:train.load/train.capacity,berth:{center,pitch:hw*2,route,loop:l.loop}}];
  }
  const capacity=Math.ceil(train.capacity/l.cars);
  const rows=capacity<=3?1:capacity<=12?2:3;
  const cols=Math.max(2,Math.ceil(capacity/rows));
  const units=cols+1.45;
  const margin=l.loop?0:Math.min(length*.14,24*Math.max(1,scale*.85));
  const count=l.loop?(l.directions?.filter(d=>d===dir).length||l.count):Math.ceil(l.count/2);
  const available=Math.min(length-2*margin,length*.87/Math.max(1,count));
  const normal=Math.min(15,8.4+scale*2.6);
  // Shrinking also applies to consist lengths already limited by short track.
  // Growing must still leave room for the next train on this service.
  const preferred=large?Math.min(22,13+scale*3.4):normal;
  const limit=available/(l.cars*units+1);
  const cell=Math.min(Math.min(preferred,limit)*size,limit);
  const pitch=units*cell,hh=(rows*.5+.37)*cell;
  const tail=pitch*(l.cars-1);
  let center=at;
  if(!l.loop){
    const clearance=margin+(tail+pitch)*.5;
    center+=berth(at,clearance)-berth(length-at,clearance);
  }
  const cars=train.seats.map((car,j)=>{
    const p=locate(route,dir,(center+dir*(tail*.5-j*pitch))/scale);
    return {...p,dir,id:l.id,index:i,field:j?"cars":"count",car,j,rows,cols,cell,
      hw:cell*(cols*.5+(j ? .29 : .55)),hh,color:ink(l.color||l.id)};
  });
  if(cars.length)cars[0].berth={center,pitch,route,loop:l.loop};
  return cars;
}

// Stopped trains have finite length. Make room along the same rail when
// easing into a station would draw a following car over the leader's tail.
function clearTails(consists,scale,dir){
  const group=[];
  for(const cars of consists){
    if(cars[0]?.dir!==dir||!cars[0].berth)continue;
    const {center,pitch}=cars[0].berth;
    group.push({cars,center,half:pitch*cars.length/2});
  }
  if(group.length<2)return;
  group.sort((a,b)=>a.center-b.center);
  const {route,loop}=group[0].cars[0].berth,length=route.length*scale;
  const n=group.length;
  for(let pass=0;pass<2*n;pass++){
    let moved=false;
    for(let i=0;i<(loop?n:n-1);i++){
      const a=group[i],b=group[(i+1)%n];
      const gap=b.center-a.center+(i===n-1?length:0);
      const space=Math.min(a.half+b.half+4,length/n);
      if(gap>=space-.05)continue;
      const shift=(space-gap)/2;
      a.center-=shift;b.center+=shift;
      if(!loop){
        a.center=Math.max(a.half,a.center);
        b.center=Math.min(length-b.half,b.center);
      }
      moved=true;
    }
    if(!moved)break;
  }
  for(const {center,cars} of group){
    const berth=cars[0].berth;
    if(center===berth.center)continue;
    for(const car of cars){
      const distance=center+dir*((cars.length-1)/2-car.j)*berth.pitch;
      Object.assign(car,locate(route,dir,distance/scale));
    }
  }
}

// A shuttle serves both directions, even when only one train is dispatched.
// Follow dispatched trains until a requested turn really happens. Include
// scheduled departures so a new loop also shows its service before launch.
export function serviceSigns(l,running){
  if(!l.loop)return [1,-1];
  const signs=new Set();
  for(let i=0;i<(l.count||1);i++)signs.add(running?.get(l.id+"-"+(i+1))?.direction??l.directions?.[i]??l.directions?.[0]??1);
  return signs.size===2?[1,-1]:[...signs];
}

export function arrowFractions(pixels,zoom=1){
  // Reserve the platforms and the central route number. Keep long spans legible.
  const inset=32*zoom,stop=pixels/2-19*zoom;
  if(stop<inset)return [];
  const count=1+Math.floor((stop-inset)/(130*zoom)),out=[];
  for(let i=0;i<count;i++){
    const u=(inset+(stop-inset)*(i+.5)/count)/pixels;
    out.push(u,1-u);
  }
  return out;
}

// On a bend, a corner can reach across the gap even if both centres are
// correctly spaced. Test the four rectangle axes and clear the nearest edge.
function clearCorners(p,q,scale){
  const dx=(p.x-q.x)*scale,dy=(p.y-q.y)*scale;
  if(Math.abs(dx)>p.hw+q.hw+p.hh+q.hh||Math.abs(dy)>p.hw+q.hw+p.hh+q.hh)return;
  const extent=(v,a)=>Math.abs(Math.cos(a-v.angle))*v.hw+Math.abs(Math.sin(a-v.angle))*v.hh;
  let min=Infinity,sx=0,sy=0;
  for(const a of [p.angle+Math.PI/2,q.angle+Math.PI/2,p.angle,q.angle]){
    const x=Math.cos(a),y=Math.sin(a),d=x*dx+y*dy;
    const overlap=extent(p,a)+extent(q,a)+3-Math.abs(d);
    if(overlap<=.01)return;
    if(overlap<min){
      min=overlap;
      const shift=(d<0?-1:1)*min/(2*scale);
      sx=x*shift;sy=y*shift;
    }
  }
  p.x+=sx;p.y+=sy;q.x-=sx;q.y-=sy;
  return true;
}

// Offset the rendered poses only. Train indices, passenger seats, and physical
// station coordinates stay unchanged. Use one approach factor for a whole train.
// Distances here are in screen pixels. The same offset defines the painted
// tracks, chevrons and resting centre of a train, even before the next launch.
export function railSpacing(scale,detail=2){
  return detail===0?1.8:detail===1?3.6:Math.max(5.5,3.35*scale);
}

export function separateTrains(consists,scale,spacing){
  if(!consists.length)return;
  if(consists.length>1){
    clearTails(consists,scale,1);
    clearTails(consists,scale,-1);
  }
  if(spacing===undefined){
    if(!consists.some(cars=>cars[0]?.dir!==consists[0][0]?.dir))return;
    spacing=railSpacing(scale);
  }
  if(!spacing)return;
  const gaps=consists.map(()=>0),near=[];
  for(let i=0;i<consists.length;i++)for(let j=i+1;j<consists.length;j++){
    const a=consists[i],b=consists[j];
    if(!a.length||!b.length||a[0].dir===b[0].dir)continue;
    for(const p of a)for(const q of b){
      const distance=Math.hypot(p.x-q.x,p.y-q.y)*scale;
      const lead=Math.max(30,Math.min(132,3*(p.hw+q.hw)));
      if(distance>p.hw+q.hw+lead)continue;
      near.push([p,q]);
      const t=1-Math.min(1,Math.max(0,(distance-p.hw-q.hw-4)/(lead-4)));
      const approach=t*t*t*(10+t*(-15+6*t));
      gaps[i]=Math.max(gaps[i],approach);
      gaps[j]=Math.max(gaps[j],approach);
    }
  }
  for(const [i,cars] of consists.entries())for(const p of cars){
    const offset=(spacing+Math.max(0,p.hh+3-spacing)*gaps[i])/scale;
    p.x-=Math.sin(p.angle)*offset;
    p.y+=Math.cos(p.angle)*offset;
  }
  for(let pass=0;pass<4;pass++){
    let moved=false;
    for(const [p,q] of near)if(clearCorners(p,q,scale))moved=true;
    if(!moved)break;
  }
}

// Multiple routes may use the same physical section in different stop
// orders. Compare the direction between station IDs, not the route's sign.
export function separateShared(fleet,shared,scale){
  if(!shared.size)return;
  const sections=new Map();
  for(const [l,group] of fleet)for(const cars of group)for(const p of cars){
    const a=l.stops[p.section],b=l.stops[(p.section+1)%l.stops.length];
    const key=spanKey(a,b);
    if(!shared.has(key))continue;
    const sign=a<b?p.dir:-p.dir;
    if(!sections.has(key))sections.set(key,[]);
    const others=sections.get(key);
    for(const [q,other] of others){
      if(other===sign||p.id===q.id)continue;
      const dx=(p.x-q.x)*scale,dy=(p.y-q.y)*scale;
      const t=Math.min(1,Math.max(0,(p.hw+q.hw+75-Math.hypot(dx,dy))/65));
      if(!t)continue;
      // Preserve the ordering of the parallel tracks while opening a gap.
      const nx=-Math.sin(p.angle),ny=Math.cos(p.angle),d=dx*nx+dy*ny;
      const push=Math.max(0,p.hh+q.hh+6-Math.abs(d))*(d<0?-1:1)*t*t*(3-2*t)/(2*scale);
      p.x+=nx*push;p.y+=ny*push;q.x-=nx*push;q.y-=ny*push;
      clearCorners(p,q,scale);
    }
    others.push([p,sign]);
  }
}
export const spanKey=(a,b)=>Math.min(a,b)+":"+Math.max(a,b);

export function hitCoach(vehicles,p,scale){
  // A direct hit wins over the touch padding of a smaller passing car.
  let closest,best=Infinity;
  for(let i=(vehicles?.length||0)-1;i>=0;i--){
    const v=vehicles[i];
    const dx=(p.x-v.x)*scale,dy=(p.y-v.y)*scale;
    const cos=Math.cos(v.angle),sin=Math.sin(v.angle);
    const along=Math.abs(dx*cos+dy*sin)-v.hw,across=Math.abs(dy*cos-dx*sin)-v.hh;
    if(along<=0&&across<=0)return v;
    if(along>3||across>(v.compact?3:Math.max(3,19-v.hh)))continue;
    const gap=Math.max(0,along)**2+Math.max(0,across)**2;
    if(gap<best){best=gap;closest=v;}
  }
  return closest;
}

export function drawCoach(c,s,v,scale,portrait){
  const {x,y,angle,car,cell,rows,cols,hw,hh,j,color}=v;
  c.save();c.translate(x,y);c.rotate(angle);c.scale(1/scale,1/scale);
  if(v.compact){
    c.beginPath();roundedRect(c,-hw,-hh,hw*2,hh*2,hh*.84);
    c.strokeStyle="white";c.lineWidth=2*v.size;c.stroke();c.fillStyle="#102f47";c.fill();
    c.fillStyle="white";c.fillRect(hw-hh,-hh*.55,hh*.6,hh*1.1);
    if(v.detail){
      c.scale(v.size,v.size);
      c.fillStyle="#7898ab";c.fillRect(-9,-1.5,13,3);
      c.fillStyle=v.load>=.9?"#ffad64":"#82ecdc";c.fillRect(-9,-1.5,13*v.load,3);
    }
    c.restore();return;
  }
  const nose=j?0:cell*.76;
  const r=Math.min(hh*.7,cell*.45);
  c.beginPath();
  roundedRect(c,-hw,-hh,hw*2,hh*2,j?r:[r,hh*.85,hh*.85,r]);
  c.strokeStyle="white";c.lineWidth=Math.min(3,.4*cell);c.stroke();
  c.fillStyle=color;c.fill();c.lineWidth=Math.min(1.25,.19*cell);c.strokeStyle="#12324b";c.stroke();
  if(!j){
    c.beginPath();roundedRect(c,hw-nose,-hh*.64,nose*.78,hh*1.28,[1,r,r,1]);
    c.fillStyle="#12324b";c.fill();
    for(const sign of [-1,1]){
      c.beginPath();c.arc(hw-nose*.63,sign*hh*.37,cell*.088,0,Math.PI*2);
      c.fillStyle="#fff9cb";c.fill();
    }
  }
  const mid=-nose*.5;
  c.beginPath();roundedRect(c,mid-(cols*.5+.05)*cell,-(rows*.5+.06)*cell,
    (cols+.1)*cell,(rows+.12)*cell,cell*.23);
  c.fillStyle="white";c.fill();
  for(const [k,stop] of car.stops.entries()){
    const col=k%cols,row=Math.floor(k/cols);
    const rowSize=Math.min(cols,car.stops.length-row*cols);
    c.save();c.translate(mid+(col-(rowSize-1)/2)*cell,(row-(rows-1)/2)*cell);
    if(stop===null){
      c.beginPath();roundedRect(c,-.32*cell,-.32*cell,.64*cell,.64*cell,.18*cell);
      c.fillStyle="#edf3f6";c.fill();c.lineWidth=Math.min(1.15,cell*.1);c.strokeStyle="#94acbd";c.stroke();
    }else{
      c.rotate(-angle-(portrait?Math.PI/2:0));
      pictogram(c,s.places[stop].kind,0,0,cell*.93);
    }
    c.restore();
  }
  c.restore();
}
