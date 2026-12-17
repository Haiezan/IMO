import {distance} from "./plan.js?v=20261217-metro1";

export function gestures(canvas,ui,map,act){
  const points=new Map();
  let start,node,drag,pinch,timer,held;
  const nearest=p=>{
    let best=Math.max(31,22/map.scale()),id=null;
    ui.s.places.forEach((q,i)=>{const d=distance(p,q);if(d<best){best=d;id=i;}});
    return id;
  };
  const add=i=>{
    if(i===null||!ui.draft)return;
    const stops=ui.draft.stops;
    if(stops.includes(i)){
      if(i===stops[0]&&stops.length>=3&&!ui.draft.loop)act("ring");
      return;
    }
    act("add",i);
  };
  const point=e=>({x:e.clientX,y:e.clientY});
  const mid=()=>{
    const [a,b]=points.values(),r=canvas.getBoundingClientRect();
    return [(a.x+b.x)/2-r.left,(a.y+b.y)/2-r.top];
  };
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onpointerdown=e=>{
    if(e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);points.set(e.pointerId,point(e));
    clearTimeout(timer);held=false;
    if(points.size>1){pinch=distance(...points.values());start=null;ui.pointer=null;return;}
    start=point(e);drag=false;node=nearest(map.world(start.x,start.y));
    if(!ui.draft&&node!==null)timer=setTimeout(()=>{held=true;act("select",node);},520);
  };
  canvas.onpointermove=e=>{
    const old=points.get(e.pointerId);if(!old)return;
    const p=point(e);points.set(e.pointerId,p);
    if(points.size>=2){
      const d=distance(...points.values());if(pinch&&d)map.zoom(d/pinch,...mid());pinch=d;return;
    }
    if(!start||held||(!drag&&distance(start,p)<7))return;
    clearTimeout(timer);
    if(ui.draft){
      const at=map.world(p.x,p.y);ui.pointer=at;
      if(!drag&&node!==null&&!ui.draft.stops.includes(node)){add(node);node=null;}
      if(node===null)add(nearest(at));
    }else{ui.x+=p.x-old.x;ui.y+=p.y-old.y;}
    drag=true;
  };
  canvas.onpointerup=e=>{
    clearTimeout(timer);points.delete(e.pointerId);ui.pointer=null;
    if(!start||held||points.size)return;
    const p=map.world(e.clientX,e.clientY),i=nearest(p);start=null;
    if(ui.draft){
      if(drag&&node!==null&&ui.draft.stops.includes(node)&&i!==null&&!ui.draft.stops.includes(i)){
        act("replace",[node,i]);
      }else if(!drag||node===null)add(i);
    }else if(!drag)act(ui.placing?"place":"select",ui.placing?p:i);
  };
  canvas.onpointercancel=()=>{clearTimeout(timer);start=null;points.clear();ui.pointer=null;};
  canvas.onwheel=e=>{
    e.preventDefault();map.zoom(e.deltaY>0?.88:1.13,e.offsetX,e.offsetY);
  };
  return ()=>{clearTimeout(timer);};
}
