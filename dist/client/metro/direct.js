import {freeColor,distance,curve,onCurve,pairs,quote} from "./plan.js?v=20261219-geo1";

export function proposal(s,old,first){
  if(old)return {...old,stops:[...old.stops],heights:[...old.heights],bridge:false};
  return {mode:"地铁",name:"",color:freeColor(s),heights:first===undefined?[]:[0],
    stops:first===undefined?[]:[first],count:1,cars:1,gap:6,speed:1,loop:false,express:false,bridge:false,peak:false};
}

// Use the same tangent as the rendered track. Leave crowded ends accessible
// through the station itself or by selecting their line first.
export function ends(s,scale,selected){
  const result=[];
  for(const l of s.lines){
    if(l.loop||selected&&selected!==l.id)continue;
    for(const front of [false,true]){
      const a=front?l.stops[0]:l.stops.at(-1),b=front?l.stops[1]:l.stops.at(-2);
      const p=onCurve(curve(s,l,a,b),0),angle=p.angle+Math.PI;
      const r=Math.max(37/scale,32);
      const h={x:p.x+r*Math.cos(angle),y:p.y+r*Math.sin(angle),line:l,node:a};
      if(s.places.some((q,i)=>i!==a&&distance(q,h)*scale<32)||result.some(q=>distance(q,h)*scale<26))continue;
      result.push(h);
    }
  }
  return result;
}

function chord(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.min(1,Math.max(0,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}
export function hitTrack(s,p,scale,selected,radius=13){
  let best=Math.max(6,radius/scale),hit=null;
  for(const line of s.lines)for(const [index,[a,b]] of pairs(line).entries()){
    const c=curve(s,line,a,b);
    let prev=c.p;
    for(let k=1;k<c.samples.length;k++){
      const next=c.samples[k],d=chord(p,prev,next);
      if(d<best||hit&&line.id===selected&&d<=best+.001){
        best=d;hit={line,index};
      }
      prev=next;
    }
  }
  return hit;
}

export function begin(s,node,hit,selected){
  if(node===null)return {old:hit.line,index:hit.index,kind:"插站"};
  const list=s.lines.filter(l=>!l.loop&&(l.stops[0]===node||l.stops.at(-1)===node));
  const old=hit?.line||list.find(l=>l.id===selected)||(list.length===1?list[0]:null);
  return {old,front:old?.stops[0]===node,kind:old?"延长":"新建",path:[node]};
}

// Rebuild from the untouched route. Passing back over a newly added stop
// retraces the stroke, and a cancelled pointer never mutates the saved city.
export function aim(s,g,target,modes){
  const d=proposal(s,g.old,g.path?.[0]);
  let kind=g.kind,valid=false,anchors=[];
  if(g.index!==undefined){
    const j=g.index+1;
    anchors=[d.stops[g.index],d.stops[j%d.stops.length]];
    if(target!==null&&!d.stops.includes(target)){
      d.stops.splice(j,0,target);d.heights.splice(j,0,0);valid=true;
    }
  }else{
    const path=g.path,old=d.stops;
    const opposite=g.front?old.at(-1):old[0];
    if(target!==null&&!old.includes(target)){
      const back=path.indexOf(target);
      if(back>=0)path.length=back+1;
      else path.push(target);
      valid=true;
    }else if(target===path[0]&&(g.old||path.length<3))path.length=1;
    const added=path.slice(1);
    if(g.front){old.unshift(...added.reverse());d.heights.unshift(...added.map(()=>0));}
    else{old.push(...added);d.heights.push(...added.map(()=>0));}
    anchors=[path.at(-1)];
    if(target===opposite&&old.length>=3){
      d.loop=true;kind="闭环";valid=true;
    }else if(path.length===1&&old.length>=3&&target===(g.front?old[1]:old.at(-2))){
      const j=g.front?0:old.length-1;
      old.splice(j,1);d.heights.splice(j,1);kind="缩短";valid=true;
    }
  }
  // A backward stroke from a new district has the same meaning as dragging
  // the single, aligned terminus outwards. Keep g untouched for retracing.
  if(valid&&s.mode==="business"&&!g.old&&g.path.length===2&&!s.places[g.path[0]].built){
    const [start,end]=g.path;
    const choices=s.lines.filter(l=>!l.loop&&(l.stops[0]===end||l.stops.at(-1)===end));
    const line=choices[0];
    if(choices.length===1&&line.mode==="地铁"&&!line.express&&line.stops.length<40){
      const front=line.stops[0]===end;
      const p=s.places[start],q=s.places[end],r=s.places[front?line.stops[1]:line.stops.at(-2)];
      const turn=((p.x-q.x)*(q.x-r.x)+(p.y-q.y)*(q.y-r.y))/(distance(p,q)*distance(q,r));
      if(turn>=-.24){
        const next=proposal(s,line),j=front?0:next.stops.length;
        next.stops.splice(j,0,start);next.heights.splice(j,0,0);
        const estimate=quote(s,next,modes);
        if(!estimate.error)return {d:next,kind:"延长",anchors,target,q:estimate};
      }
    }
  }
  const q=valid?quote(s,d,modes):null;
  if(q&&kind==="缩短"&&s.mode==="extreme")q.error="极限模式须保留原站";
  if(q&&d.stops.length>40)q.error="每线最多 40 站";
  return {d,kind,anchors,target,q};
}
