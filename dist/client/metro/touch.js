import {hitCoach} from "./coaches.js?v=20261219-atlas1";
import {distance} from "./plan.js?v=20261218-seat1";
import {aim,begin,hitTrack} from "./direct.js?v=20261219-corridor1";

import {depotControls} from "./depot.js?v=20261218-seat1";

export function gestures(canvas,ui,map,act){
  const points=new Map(),depot=depotControls(canvas,ui,map,act);
  let start,node,hit,drag,pinch,timer,held,center,stroke,tag;
  const nearest=(p,r=23)=>{
    let best=Math.max(21,Math.min(r,map.hitRadius())/map.scale()),id=null;
    ui.s.places.forEach((q,i)=>{const d=distance(p,q);if(d<best){best=d;id=i;}});
    return id;
  };
  function pick(p){
    const i=nearest(p);
    if(ui.draft||ui.placing||ui.river||ui.s.end)return [i,null];
    if(i!==null&&ui.layer!==6)return [i,null];
    const cap=map.handles().find(h=>distance(p,h)*map.scale()<19);
    if(cap)return [cap.node,cap];
    const vehicle=hitCoach(ui.vehicles,p,map.scale());
    const line=vehicle&&ui.s.lines.find(l=>l.id===vehicle.id);
    if(line)return [null,{line,index:vehicle.section,vehicle}];
    return i!==null?[i,null]:[null,hitTrack(ui.s,p,map.scale(),ui.selected)];
  }
  const add=i=>{
    if(i===null||!ui.draft)return;
    const stops=ui.draft.stops;
    if(stops.includes(i)){
      if(i===stops[0]&&stops.length>=3&&!ui.draft.loop)act("ring");
    }else act("add",i);
  };
  const point=e=>({x:e.clientX,y:e.clientY});
  const mid=()=>{
    const [a,b]=points.values(),r=canvas.getBoundingClientRect();
    return [(a.x+b.x)/2-r.left,(a.y+b.y)/2-r.top];
  };
  function reset(){
    depot.clear();clearTimeout(timer);start=null;ui.pointer=null;stroke=null;
    if(ui.stroke){ui.stroke=null;act("hint");}
    if(ui.river)ui.path=[];
    canvas.style.cursor="";
  }
  function preview(p){
    ui.pointer=p;
    const target=nearest(p,29);
    if(ui.stroke?.target===target)return;
    ui.stroke=aim(ui.s,stroke,target,ui.library.modes);
    act("hint",ui.stroke);
  }
  const blockScroll=e=>{if(e.cancelable)e.preventDefault();};
  canvas.addEventListener("touchmove",blockScroll,{passive:false});
  // A drawer can appear under the finger on pointerup. Suppress the synthetic
  // click so it cannot activate a button in the newly opened drawer.
  canvas.addEventListener("touchend",blockScroll,{passive:false});
  canvas.oncontextmenu=e=>{e.preventDefault();if(!held)act("cancel");};
  canvas.onpointerdown=e=>{
    if(e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);points.set(e.pointerId,point(e));
    reset();held=false;act("touch");
    if(points.size>1){pinch=distance(...points.values());center=mid();return;}
    start=point(e);drag=false;
    const p=map.world(start.x,start.y);
    [node,hit]=pick(p);
    tag=!ui.draft&&!ui.placing&&!ui.river&&map.ticket(start.x,start.y);
    if(ui.river){ui.path=[p];return;}
    if(!ui.draft&&!ui.placing&&node!==null&&!hit)timer=setTimeout(()=>{held=true;act("select",node);},520);
  };
  canvas.onpointermove=e=>{
    const old=points.get(e.pointerId);
    if(!old){
      if(!points.size&&e.pointerType==="mouse"){
        const [i,h]=pick(map.world(e.clientX,e.clientY));
        canvas.style.cursor=i!==null?"crosshair":h?"pointer":"grab";
      }
      return;
    }
    const p=point(e);points.set(e.pointerId,p);
    if(points.size>=2){
      const d=distance(...points.values()),m=mid();
      if(pinch&&d){ui.x+=m[0]-center[0];ui.y+=m[1]-center[1];map.zoom(d/pinch,...m);}
      center=m;pinch=d;return;
    }
    if(!start||held||(!drag&&distance(start,p)<7))return;
    clearTimeout(timer);
    const at=map.world(p.x,p.y);
    if(ui.river){
      if(ui.path.length<60&&distance(at,ui.path.at(-1))>15)ui.path.push(at);
    }else if(ui.draft){
      ui.pointer=at;
      if(!drag&&node!==null&&!ui.draft.stops.includes(node)){add(node);node=null;}
      if(node===null)add(nearest(at));
    }else if(!ui.placing&&!ui.s.end&&(node!==null||hit)){
      if(!stroke)stroke=begin(ui.s,node,hit,ui.selected);
      if(ui.haul){depot.clear();ui.stroke=null;}
      if(hit?.vehicle&&nearest(at,29)!==null)preview(at);
      else{
        depot.back(e,hit);
        if(ui.haul)ui.stroke=null;else preview(at);
      }
    }else{ui.x+=p.x-old.x;ui.y+=p.y-old.y;canvas.style.cursor="grabbing";}
    drag=true;
  };
  canvas.onpointerup=e=>{
    clearTimeout(timer);points.delete(e.pointerId);ui.pointer=null;
    if(!start||held||points.size)return;
    const p=map.world(e.clientX,e.clientY),i=nearest(p);
    if(stroke){
      const back=depot.back(e,hit);
      if(back){reset();act("direct",back);return;}
      if(ui.haul&&hit?.vehicle&&nearest(p,29)===null){reset();return;}
      preview(p);
      const proposed=ui.stroke;reset();
      if(proposed.q)act("direct",proposed);
      return;
    }
    start=null;canvas.style.cursor="";
    if(ui.river){act("river",ui.path);return;}
    if(ui.draft){
      if(drag&&node!==null&&ui.draft.stops.includes(node)&&i!==null&&!ui.draft.stops.includes(i)){
        act("replace",[node,i]);
      }else if(!drag||node===null)add(i);
    }else if(!drag){
      if(hit?.vehicle)act("train",hit.line.id+"-"+(hit.vehicle.index+1));
      else if(tag)act("queue",tag.stop);
      else if(hit)act("track",hit.line.id);
      else act(ui.placing?"place":"select",ui.placing?p:i);
    }
  };
  canvas.onlostpointercapture=e=>{if(points.has(e.pointerId))canvas.onpointercancel();};
  canvas.onpointercancel=()=>{reset();points.clear();};
  canvas.onwheel=e=>{
    e.preventDefault();if(!stroke)map.zoom(e.deltaY>0?.88:1.13,e.offsetX,e.offsetY);
  };
  ui.cancelStroke=reset;
  return ()=>{depot.destroy();clearTimeout(timer);canvas.removeEventListener("touchmove",blockScroll);canvas.removeEventListener("touchend",blockScroll);};
}
