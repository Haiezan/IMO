import {roundedRect} from "./canvas.js?v=20261218-ipad1";
import {curve,onCurve,pairs,ink} from "./plan.js?v=20261218-seat1";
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

export function coaches(s,l,frame,train,scale,large){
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
  const capacity=Math.ceil(train.capacity/l.cars);
  const rows=capacity<=3?1:capacity<=12?2:3;
  const cols=Math.max(2,Math.ceil(capacity/rows));
  const units=cols+1.45;
  const margin=l.loop?0:Math.min(length*.14,24*Math.max(1,scale*.85));
  const cell=Math.min((large?1.18:1)*Math.min(19,11.2+scale*2.9), (length-2*margin)/(l.cars*units+1));
  const pitch=units*cell,hh=(rows*.5+.37)*cell;
  const tail=pitch*(l.cars-1);
  let center=at;
  if(!l.loop){
    const clearance=margin+(tail+pitch)*.5;
    center+=berth(at,clearance)-berth(length-at,clearance);
  }
  return train.seats.map((car,j)=>{
    const p=locate(route,dir,(center+dir*(tail*.5-j*pitch))/scale);
    return {...p,id:l.id,index:i,field:j?"cars":"count",car,j,rows,cols,cell,
      hw:cell*(cols*.5+(j ? .29 : .55)),hh,color:ink(l.color||l.id)};
  });
}

export function hitCoach(vehicles,p,scale){
  // Hit-test the rotated body in screen pixels, respecting paint order.
  for(let i=(vehicles?.length||0)-1;i>=0;i--){
    const v=vehicles[i];
    const dx=(p.x-v.x)*scale,dy=(p.y-v.y)*scale;
    const cos=Math.cos(v.angle),sin=Math.sin(v.angle);
    if(Math.abs(dx*cos+dy*sin)<=v.hw+2&&Math.abs(dy*cos-dx*sin)<=v.hh+3)return v;
  }
}

export function drawCoach(c,s,v,scale,portrait){
  const {x,y,angle,car,cell,rows,cols,hw,hh,j,color}=v;
  c.save();c.translate(x,y);c.rotate(angle);c.scale(1/scale,1/scale);
  const nose=j?0:cell*.76;
  const r=Math.min(hh*.7,cell*.45);
  c.beginPath();
  roundedRect(c,-hw,-hh,hw*2,hh*2,j?r:[r,hh*.85,hh*.85,r]);
  c.strokeStyle="white";c.lineWidth=3;c.stroke();
  c.fillStyle=color;c.fill();c.lineWidth=1.25;c.strokeStyle="#12324b";c.stroke();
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
