import {drawIncident} from "./incidents.js?v=20261219-geo1";
import {speechBubble} from "./bubbles.js?v=20261229-school1";
import {navigation} from "./atlas.js?v=20261226-atlas1";
import {roundedRect} from "./canvas.js?v=20261218-ipad1";
import {coaches,drawCoach,serviceSigns,railSpacing,arrowFractions,separateTrains,separateShared,spanKey} from "./coaches.js?v=20261219-geo1";
import {seatPlan,trainKey,waitingFor} from "./riders.js?v=20261218-seat1";
import {ink,pairs,same,curve,onCurve,water} from "./plan.js?v=20261219-geo1";

import {ends} from "./direct.js?v=20261219-geo1";

import {pictogram,passenger,layoutSigns} from "./icons.js?v=20261219-hub1";

function dot(c,x,y,r,color){
  c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill();
}
function box(c,x,y,w,h,r,color){
  c.fillStyle=color;c.beginPath();roundedRect(c,x,y,w,h,r);c.fill();
}
function text(c,value,x,y,size,color,weight=700){
  c.fillStyle=color;c.font=weight+" "+size+"px system-ui, sans-serif";
  c.textAlign="center";c.textBaseline="middle";c.fillText(value,x,y);
}
function line(c,pts,color,w){
  c.beginPath();for(const [x,y] of pts)c.lineTo(x,y);
  c.lineWidth=w;c.strokeStyle=color;c.stroke();
}
// A chain of nested ridges follows the same footprint used for tunnel costs.
function relief(c,s){
  for(const [x,y,r] of s.hills){
    c.save();c.translate(x,y);
    const angle=x*.075+y*.021;
    c.rotate(angle);c.lineJoin="round";
    for(const [i,tint] of ["#bfdbac","#a9ce98","#8fbd88","#77a77b","#669973"].entries()){
      c.beginPath();
      for(let j=0;j<48;j++){
        const a=j*Math.PI/24,k=r*(1.2-i*.226)*(1+.088*Math.cos(3*a+angle)+.065*Math.sin(7*a));
        c.lineTo(k*Math.cos(a)+r*i*.019,k*.83*Math.sin(a)-r*i*.027);
      }
      c.closePath();c.fillStyle=tint;c.fill();
      c.lineWidth=1.7;c.strokeStyle="#f6f5ca99";c.stroke();
    }
    c.restore();
  }
}

function shore(c,s,simple){
  if(s.geography===2){
    // Preserve streets on islands. Clip both the shoreline stroke and water fill.
    const land=new Path2D();
    land.rect(-50000,-50000,100000,100000);
    for(const poly of s.islands){
      land.moveTo(...poly[0]);for(const p of poly)land.lineTo(...p);land.closePath();
    }
    c.save();c.clip(land,"evenodd");
    c.strokeStyle="#fff8db";c.lineJoin="round";c.lineWidth=4;
    c.fillStyle=simple?"#def1f6":"#82cde2";
    for(const poly of s.water){
      c.beginPath();for(const p of poly)c.lineTo(...p);
      c.closePath();c.stroke();c.fill();
    }
    c.restore();return;
  }
  // Stroke all banks before filling. Tributaries then join without a seam.
  for(const [shapes,fill] of [[s.water,simple?"#def1f6":"#82cde2"],[s.islands||[],simple?"#f7f8f3":"#dae7c7"]]){
    const paths=shapes.map(poly=>{
      const p=new Path2D();
      for(const [x,y] of poly)p.lineTo(x,y);
      p.closePath();return p;
    });
    c.strokeStyle="#fff8db";c.lineJoin="round";c.lineWidth=7;
    for(const path of paths)c.stroke(path);
    c.fillStyle=fill;
    for(const path of paths)c.fill(path);
  }
}

// Only place labels where the text can clear the neighbouring station symbols.
function waterLabel(c,s,scale,portrait,night){
  if(s.features){
    const size=Math.min(16,Math.max(11.5,14*scale))/scale;
    for(const [name,x,y] of s.features){
      if(s.places.some(p=>p.name===name||Math.hypot(p.x-x,p.y-y)*scale<38+name.length*4))continue;
      const blue=water(s,x,y);
      c.save();c.translate(x,y);
      if(portrait)c.rotate(-Math.PI/2);
      c.font="600 "+size+"px system-ui, sans-serif";c.textAlign="center";c.textBaseline="middle";
      c.lineWidth=3/scale;c.strokeStyle=night?"#17314ce6":blue?"#ade0ee":"#f1f6e3dc";
      c.strokeText(name,0,0);
      text(c,name,0,0,size,night?"#dbf6ff":blue?"#116688":"#386744",600);
      c.restore();
    }
    return;
  }
  const points={
    lake:[[514,263]],coast:[[913,565],[960,480]],harbour:[[485,402],[185,367]],
    thames:[[180,353],[450,410]],pearl:[[400,357],[686,342]]
  }[s.land]||s.water[0].filter(([,y])=>y===180||y===480).map(([x,y])=>[x+27,y]);
  const spot=points.find(([x,y])=>s.places.every(p=>Math.hypot(p.x-x,p.y-y)*scale>54));
  if(!spot)return;
  const [x,y]=spot,vertical=["river","fork","gorge","isles"].includes(s.land);
  c.save();c.translate(x,y);
  if(portrait)c.rotate(-Math.PI/2);
  const name=s.waterName,size=Math.min(16,Math.max(11,14*scale))/scale;
  const ink=night?"#b3e3f5":"#156785";
  if(vertical!==portrait&&s.land!=="lake"&&s.land!=="coast"){
    [...name].forEach((ch,i)=>text(c,ch,0,(i-(name.length-1)/2)*size*1.18,size,ink));
  }else text(c,name,0,0,size,ink);
  c.restore();
}

export function detailLevel(scale,zoom,count){
  // Preserve touch-sized symbols on a small, uncrowded starting map.
  if(count<18&&zoom>=1)return 2;
  if(scale<.41)return 0;
  return scale<.74||count>=45&&zoom<=1&&scale<=1?1:2;
}

// Chevron tips follow the local tangent, with the return service on its own
// side of the centreline. Reserve the centre only when a number is present.
export function chevrons(path,signs,scale,spacing,detail,number){
  const pixels=path.length*scale;
  if(detail===0&&pixels<95)return [];
  const size=detail===0?.53:detail===1?.73:Math.min(1.55,Math.max(1,.56*scale));
  const positions=number?arrowFractions(pixels,size):[];
  if(!number&&pixels>=60*size){
    const n=Math.max(1,Math.round(pixels/(112*size)));
    for(let i=0;i<n;i++)positions.push((i+.5)/n);
  }
  const out=[];
  for(const u of positions)for(const sign of signs){
    const stagger=signs.length===2?sign*9*size/pixels:0;
    const point=onCurve(path,u+stagger);
    const angle=point.angle+(sign<0?Math.PI:0);
    const x=point.x-Math.sin(angle)*spacing/scale;
    const y=point.y+Math.cos(angle)*spacing/scale;
    out.push({x,y,angle,size:size/scale});
  }
  return out;
}

const paths=new WeakMap();
function railPath(track){
  let cached=paths.get(track);
  if(cached)return cached;
  const line=new Path2D();
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  line.moveTo(track.p.x,track.p.y);
  for(const p of track.samples){
    line.lineTo(p.x,p.y);
    left=Math.min(left,p.x);right=Math.max(right,p.x);
    top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);
  }
  cached={line,left,right,top,bottom};
  paths.set(track,cached);
  return cached;
}
function drawArrows(c,path,signs,scale,spacing,detail,number,outline){
  const rail=railPath(path);
  const key=[signs.join(),scale,spacing,detail,number].join("/");
  if(key!==rail.key){
    rail.key=key;
    rail.arrows=new Path2D();rail.weight=0;
    for(const {x,y,angle,size} of chevrons(path,signs,scale,spacing,detail,number)){
      const dx=Math.cos(angle)*size,dy=Math.sin(angle)*size;
      const h=spacing?2.65:2.9;
      rail.arrows.moveTo(x-5*dx,y-5*dy);
      rail.arrows.lineTo(x+4.5*dx,y+4.5*dy);
      rail.arrows.moveTo(x+.9*dx+h*dy,y+.9*dy-h*dx);
      rail.arrows.lineTo(x+4.5*dx,y+4.5*dy);
      rail.arrows.lineTo(x+.9*dx-h*dy,y+.9*dy+h*dx);
      rail.weight=2*size;
    }
  }
  if(!rail.weight)return;
  if(outline){
    c.strokeStyle=outline;c.lineWidth=rail.weight*2.8;c.stroke(rail.arrows);
  }
  c.strokeStyle="white";c.lineWidth=rail.weight;c.stroke(rail.arrows);
}
function drawTickets(c,s,row,x,y){
  if(!row)return;
  x+=2;
  for(const {stop,n,width} of row.items){
    if(stop===undefined)text(c,"+"+n,x+width/2,y,12,"#29445d");
    else{
      pictogram(c,s.places[stop].kind,x+9,y,17);
      if(n>1)text(c,"×"+n,x+18+(width-18)/2,y,12,"#14304b",800);
    }
    x+=width;
  }
}

function building(c,x,y,w,h,roof){
  box(c,x+4,y+6,w,h,3,"#48787119");
  box(c,x,y+4,w,h,2,"#afc1bb");
  box(c,x,y,w,h,2,roof);
  box(c,x+3,y+3,w*.45,3,1,"#ffffff96");
}
function tree(c,x,y,r){
  dot(c,x+2,y+3,r,"#609579");dot(c,x,y,r,"#86bf89");dot(c,x-1,y-1,r*.61,"#a6d598");
}
// Quiet context labels yield to stations, water names and each other.
function neighbourhoods(c,s,scale,portrait,night,visible){
  const taken=[...s.places.map(p=>[p.x,p.y,68,54]),...s.features.map(([n,x,y])=>[x,y,n.length*7,18])];
  for(const [name,x,y] of s.nearby){
    if(!visible({x,y}))continue;
    const width=name.length*6+9;
    if(taken.some(([u,v,w,h])=>Math.abs(portrait?v-y:u-x)*scale<w+width&&
        Math.abs(portrait?u-x:v-y)*scale<h+14))continue;
    if(water(s,x,y))continue;
    taken.push([x,y,width+20,22]);
    c.save();c.translate(x,y);if(portrait)c.rotate(-Math.PI/2);
    c.scale(1/scale,1/scale);
    c.font="500 12px system-ui, sans-serif";c.textAlign="center";c.textBaseline="middle";
    c.lineWidth=4;c.strokeStyle=night?"#17314c":"#f6f6eb";
    c.strokeText(name,0,0);text(c,name,0,0,12,night?"#d9e7ea":"#526b64",500);c.restore();
  }
}

function backdrop(s,simple,quality){
  const bg=document.createElement("canvas");
  bg.width=1100*quality;bg.height=760*quality;
  const c=bg.getContext("2d");
  if(!c){bg.width=0;return null;}
  const span=s.extent||1;
  c.scale(quality/span,quality/span);c.translate(550*span-500,380*span-330);
  let seed=s.seed;
  const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  c.fillStyle=simple?"#f7f8f3":"#ebeddd";c.fillRect(500-550*span,330-380*span,1100*span,760*span);
  if(!simple){
    c.save();c.translate(490,300);
    const angle=s.geography?{纽约:.46,北京:0,广州:-.06,迪拜:-.63,上海:.14}[s.title]??-.18:-.18;
    c.rotate(angle);
    const step=Math.max(1,Math.floor(span/2));
    for(let i=-Math.ceil(9*span);i<=9*span;i+=step)for(let j=-Math.ceil(8*span);j<=8*span;j+=step){
      if(s.mode==="business")seed=s.seed^Math.imul(i,51803)^Math.imul(j,10937);
      const x=i*83,y=j*64,park=random()<.14;
      box(c,x,y,77,58,6,park?"#c2dfb1":random()>.6?"#f6f2e4":"#f4f4e8");
      if(park){
        for(let n=0;n<8;n++)tree(c,x+7+random()*60,y+7+random()*42,3+random()*4);
      }else{
        for(let a=0;a<3;a++)for(let b=0;b<2;b++)if(random()<.82){
          building(c,x+6+a*22,y+6+b*24,11+random()*9,10+random()*8,random()<.5?"#e1e2d6":"#e9dfcc");
        }
      }
    }
    c.restore();
    if(!s.geography)for(const pts of [[[-60,220],[193,275],[437,224],[712,336],[1050,284]],[[-15,605],[297,496],[407,189],[550,-60]],[[743,-60],[693,276],[769,488],[1040,604]]]){
      line(c,pts,"#dddbc8",14);line(c,pts,"#fffdf1",10);line(c,pts,"#e9d7af",1);
    }
    if(!s.geography)for(const [x,y,r] of [[12,5,86],[89,24,48],[952,618,72],[1012,596,85],[-12,644,85]]){
      dot(c,x,y,r,"#b1d7a3");
      for(let j=0;j<4;j++){
        const a=x+random()*65-30,b=y+random()*55-20;
        line(c,[[a-19,b+18],[a,b-14],[a+21,b+18]],"#8bb497",12);
        line(c,[[a-6,b-3],[a,b-14],[a+6,b-4]],"#f7fae8",5);
      }
      for(let j=0;j<13;j++)tree(c,x+random()*98-48,y+random()*80-40,6);
    }
  }
  if(s.geography){
    relief(c,s);shore(c,s,simple);
    return bg;
  }
  for(const poly of s.water){
    c.save();c.lineJoin="round";c.beginPath();for(const p of poly)c.lineTo(...p);c.closePath();
    c.strokeStyle="#fffbdf";c.lineWidth=10;c.stroke();
    c.fillStyle=simple?"#def1f6":"#83cfe0";c.fill();c.clip();
    for(let j=0;j<2500&&!simple;j++)box(c,random()*1000,random()*660,2+random()*21,1.5,1,"#e0fff850");
    c.restore();
  }
  return bg;
}

function landmark(c,p){
  c.save();c.translate(p.x,p.y);c.rotate(-.18);
  const color=["#ef9977","#68accb","#e3b65c","#c9a0b6","#62b876","#718baa","#fff","#9fadae","#72bcad","#ecae62","#a4bacf"][p.kind];
  box(c,-45,-36,90,72,17,"#fff7decd");
  if(p.kind===4||p.kind===9){
    box(c,-42,-33,84,66,14,"#a8d78f");
    for(let j=0;j<8;j++)tree(c,Math.cos(j*.8)*31,Math.sin(j*.8)*22,8);
  }else if(p.kind===8){
    box(c,-41,-30,82,60,28,"#fff");box(c,-36,-26,72,52,26,"#76c699");
  }else if(p.kind===10||p.kind===5){
    box(c,-43,-14,86,28,5,"#637c8a");
    for(let j=-3;j<4;j++)box(c,j*12,-2,7,4,1,"#fff");
    building(c,-24,-32,48,13,color);
  }else{
    for(const [x,y,w,h] of [[-38,-26,24,19],[-35,3,26,18],[7,-28,28,17],[9,0,26,20]])building(c,x,y,w,h,color);
    if(p.kind===6){
      line(c,[[-31,-16],[-21,-16]],"#eb675a",4);line(c,[[-26,-21],[-26,-11]],"#eb675a",4);
    }
    tree(c,-5,-23,6);tree(c,38,25,5);
  }
  const rank=p.urban?.level||0;
  for(let j=0;j<rank;j++){
    if(p.kind===4||p.kind===9)tree(c,-38+j*15,30,6);
    else building(c,-38+j*17,20,14,10+rank*2,p.hub?"#5badb1":color);
  }
  c.restore();
}

// The host returns zero or more whole simulation steps per network reply.
// Play them on one continuous clock; repeated snapshots never restart a leg.
export function trainPlayback(){
  let samples=[],tick=0,cursor=0,rate=0,stamp=0;
  function advance(now){
    const elapsed=Math.max(0,now-stamp)/1000;
    stamp=Math.max(now,stamp);
    cursor=Math.min(tick,cursor+elapsed*rate);
  }
  function push(t,frames,speed,now){
    advance(now);
    const delta=t-tick;
    if(!samples.length||!speed||delta<0||delta>frames.length){
      samples=[frames.at(-1)||[]];
      tick=cursor=t;rate=speed;
      return;
    }
    if(delta){
      samples.push(...frames.slice(-delta));
      tick=t;
    }
    // Buffer one polling interval plus half a simulation step. Smooth out
    // network jitter without letting display latency grow without bound.
    const ideal=.9*speed+.65;
    cursor=Math.max(cursor,tick-2*speed-1);
    rate=speed+Math.max(-.25*speed,Math.min(.4*speed,(tick-cursor-ideal)*.45));
    samples=samples.slice(-Math.ceil(tick-cursor)-1);
  }
  function positions(now){
    advance(now);
    const index=samples.length-1-Math.ceil(tick-cursor);
    const current=samples[index]||[],latest=samples.at(-1)||[];
    const after=samples[index+1],fraction=cursor-Math.floor(cursor);
    // During a multi-step update, show new trains at their launch pose
    // until playback reaches dispatch. Never jump back from a later pose.
    const visible=current.slice();
    for(let j=index+1;visible.length<latest.length&&j<samples.length;j++){
      for(const frame of samples[j]){
        if(!visible.some(v=>v[0]===frame[0]&&v[1]===frame[1]))visible.push(frame);
      }
    }
    const next=new Map(after?.map(f=>[f[0]*16+f[1],f]));
    return visible.map(([id,i,a,b,t,n,max])=>{
      const f=next.get(id*16+i);
      const target=!f?t:f[2]===a&&f[3]===b?f[4]:1;
      const u=t+(target-t)*fraction;
      return {id,i,a,b,n,max,u:u<.2?3.125*u*u:u>.8?1-3.125*(1-u)**2:(u-.1)*1.25};
    });
  }
  return {push,positions,time:()=>cursor};
}

export function createMap(canvas,ui){
  let bg,key,portrait=false,scale=1,ox=0,oy=0,started=0,raf,last=0,fresh=new Map();
  const {push,positions,time}=trainPlayback();
  const nav=navigation(canvas,ui);
  const bubble=speechBubble(canvas.parentElement);
  const c=canvas.getContext("2d");
  function world(x,y){
    const rect=canvas.getBoundingClientRect();
    const u=(x-rect.left-ox)/scale,v=(y-rect.top-oy)/scale;
    return portrait?{x:v,y:660-u}:{x:u,y:v};
  }
  function zoom(f,x,y){
    const a=ui.zoom;ui.zoom=Math.max(.8,Math.min(4*(ui.s.extent||1),a*f));
    const k=ui.zoom/a,dx=(x??canvas.clientWidth/2)-canvas.clientWidth/2,dy=(y??canvas.clientHeight/2)-canvas.clientHeight/2;
    ui.x=dx+(ui.x-dx)*k;ui.y=dy+(ui.y-dy)*k;
  }
  const shared=new Set();
  let capCache;
  function level(){return detailLevel(scale,ui.zoom,ui.s.places.length);}
  function handles(){
    const s=ui.s;
    if(!ui.selected&&level()<2)return [];
    if(capCache?.s!==s||capCache.scale!==scale||capCache.selected!==ui.selected)
      capCache={s,scale,selected:ui.selected,items:ends(s,scale,ui.selected)};
    return capCache.items;
  }
  let lastCity,passengers=[],trains=new Map(),tags=[];
  // Keep complete access walks even if a fast-forward packet spans both endpoints.
  const walks=new Map();
  function animate(f,speed,starts=[]){
    const s=ui.s;
    const now=performance.now();
    push(s.t,f,speed,now);
    if(speed&&lastCity?.t===s.t&&lastCity.version===s.version)return;
    if(!speed||lastCity?.run!==s.run)walks.clear();
    for(const [key,w] of walks)if(w[3]<=time())walks.delete(key);
    for(const w of [...starts,...(s.info.walks||[])])walks.set(w.slice(0,5).join("/"),w);
    passengers=[];
    if(lastCity&&!ui.reduce&&!ui.low&&speed&&level()===2)s.places.forEach((_,i)=>{
      const before=new Map(waitingFor(lastCity,i)||[]),after=new Map(waitingFor(s,i));
      const kinds=[];
      for(const stop of new Set([...before.keys(),...after.keys()])){
        const delta=(after.get(stop)||0)-(before.get(stop)||0);
        for(let j=0;j<Math.abs(delta)&&kinds.length<4;j++)kinds.push({kind:s.places[stop].kind,enter:delta>0});
      }
      if(kinds.length)passengers.push({i,kinds});
    });
    lastCity=s;
    shared.clear();
    const spans=new Set();
    for(const l of s.lines)for(const [a,b] of pairs(l)){
      const key=spanKey(a,b);
      if(spans.has(key))shared.add(key);
      spans.add(key);
    }
    trains=new Map(s.trains.map(t=>[trainKey(t),{...t}]));
    started=now;
  }
  let surface,network,networkKey,unavailable=false;
  function render(now,exporting=false,layer=1){
    const s=ui.s,reduce=ui.reduce;if(!s)return;
    const w=exporting?1200:canvas.clientWidth,h=exporting?792:canvas.clientHeight;
    if(!w||!h)return;
    // Limit the backing store of a dense Retina view without reducing CSS hit areas.
    const dense=s.places.length>=45;
    const dpr=exporting?2:ui.low?1:Math.min(dense?1.25:2,devicePixelRatio);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    }
    portrait=h>w*1.23;
    const [mw,mh]=portrait?[660,1000]:[1000,660];
    const extent=s.extent||1;
    scale=Math.min(w/mw,h/mh)*(exporting?1:ui.zoom)/extent;
    // Keep the same place under the centre when rotating the tablet.
    if(!exporting&&lastView.scale&&(lastView.w!==w||lastView.h!==h)&&
       ui.x===lastView.x&&ui.y===lastView.y){
      const u=lastView.x/lastView.scale,v=lastView.y/lastView.scale;
      const x=lastView.portrait?v:u,y=lastView.portrait?-u:v;
      ui.x=(portrait?-y:x)*scale;ui.y=(portrait?x:y)*scale;
    }
    const dx=w/2+scale*(mw*extent/2-130),dy=h/2+scale*(mh*extent/2-110);
    if(!exporting){
      ui.x=Math.max(-dx,Math.min(dx,ui.x));ui.y=Math.max(-dy,Math.min(dy,ui.y));
      nav.draw(s,w,h,portrait);
      lastView={x:ui.x,y:ui.y,zoom:ui.zoom,w,h,scale,portrait};
    }
    ox=(w-mw*scale)/2+(exporting?0:ui.x);oy=(h-mh*scale)/2+(exporting?0:ui.y);
    const detail=exporting?2:level();
    const x0=portrait?-oy/scale:-ox/scale,y0=portrait?660-(w-ox)/scale:-oy/scale;
    const x1=x0+(portrait?h:w)/scale,y1=y0+(portrait?w:h)/scale,pad=120/scale;
    const visible=p=>p.x>=x0-pad&&p.x<=x1+pad&&p.y>=y0-pad&&p.y<=y1+pad;
    const mode=exporting?layer:ui.layer,simple=mode===1,plain=simple||detail===0;
    const stroke=!exporting&&ui.stroke,plan=!exporting&&(stroke?.d||ui.draft||ui.pendingLine);
    const caps=!exporting&&!plan&&!ui.placing&&!ui.river&&!s.end?handles():[];
    const lines=s.lines.filter(l=>l.id!==plan?.id);
    if(plan)lines.push(plan);
    const byId=new Map(),lanes=new Map(),services=new Map();
    const selected=!exporting&&!plan&&ui.highlight;
    if(selected)lines.sort((a,b)=>Number(a.id===selected)-Number(b.id===selected));
    const night=ui.theme===2||(!ui.theme&&s.info.date[2]==="夜间");
    const wave=reduce?0:Math.sin(now/250);
    let directions="";
    for(const l of lines){
      const signs=serviceSigns(l,l===plan?null:trains);
      byId.set(l.id,l);
      services.set(l,signs);
      lanes.set(l,signs.length===2?railSpacing(scale,detail):0);
      if(l.loop)directions+=signs.length===2?"B":signs[0]===1?"F":"R";
    }
    function transform(c){
      c.setTransform(dpr,0,0,dpr,0,0);
      c.translate(ox,oy);c.scale(scale,scale);
      if(portrait){c.translate(660,0);c.rotate(Math.PI/2);}
      c.lineCap=c.lineJoin="round";
    }
    function paintNetwork(c){
      c.setTransform(dpr,0,0,dpr,0,0);c.fillStyle="#e8edde";c.fillRect(0,0,w,h);
      transform(c);
      const next=s.seed+":"+plain+":"+s.water.length+":"+ui.low+":"+extent;
      if(key!==next){
        // Free the old surface before allocating another on memory-limited tablets.
        if(bg)bg.width=0;
        const quality=ui.low||dense||plain?1:2;
        bg=backdrop(s,plain,quality);
        if(!bg&&quality>1)bg=backdrop(s,plain,1);
        key=next;fresh.clear();
      }
      if(bg)c.drawImage(bg,500-550*extent,330-380*extent,1100*extent,760*extent);
      else{
        // A decorative background must never prevent drawing the network.
        if(s.geography){relief(c,s);shore(c,s,simple);}
        else for(const poly of s.water){
          c.beginPath();for(const [x,y] of poly)c.lineTo(x,y);
          c.closePath();c.fillStyle="#83cfe0";c.fill();
        }
      }
      if(s.mode==="business"){
        c.save();c.strokeStyle="#47836993";c.lineWidth=1.5/scale;c.setLineDash([6/scale,5/scale]);
        c.strokeRect(500-500*extent,330-330*extent,1000*extent,660*extent);
        c.restore();
      }
      if(ui.theme>=3){
        c.fillStyle=["#06408673","#2e983537","#8228ca44"][ui.theme-3];
        c.fillRect(-4000,-3000,9000,7000);
      }
      if(!s.geography)for(const [x,y,r] of s.hills){
        for(let i=0;i<4;i++)dot(c,x,y-i*5,r*(1-i*.2),["#9bb288","#84a577","#779568","#f8ebc8"][i]);
      }
      if(ui.river&&ui.path)line(c,ui.path.map(p=>[p.x,p.y]),"#36bce1",28);
      if(detail===2&&!simple&&!ui.low)for(const [i,p] of s.places.entries()){
        if(p.kind<0||!visible(p))continue;
        if(!fresh.has(i))fresh.set(i,now);
        c.save();c.globalAlpha=reduce||dense?1:Math.min(1,(now-fresh.get(i)+50)/500);landmark(c,p);c.restore();
      }
      if(night){c.fillStyle="#10284cb5";c.fillRect(-4000,-3000,9000,7000);}
      if(s.waterName&&detail>0&&scale>.53&&ui.labels!==2)waterLabel(c,s,scale,portrait,night);
      if(s.nearby&&scale>=1.02&&!simple&&ui.labels===0&&!ui.low)
        neighbourhoods(c,s,scale,portrait,night,visible);
      const covered=mode===5?new Set(s.lines.flatMap(l=>l.stops)):null;
      for(const [i,p] of s.places.entries()){
        if(!visible(p))continue;
        if(mode===2&&s.info.waiting[i]){
          const r=60+Math.min(105,4*s.info.waiting[i])+wave*4,g=c.createRadialGradient(p.x,p.y,0,p.x,p.y,r);
          g.addColorStop(0,"#eb393beb");g.addColorStop(.45,"#ff8a21aa");g.addColorStop(1,"#ffd80000");
          dot(c,p.x,p.y,r,g);
        }
        if(mode>=7){
          const value=mode===7?s.info.delay[i]:mode===8?(p.residents??9000)/3000:s.info.changing[i];
          if(value)dot(c,p.x,p.y,45+Math.min(100,value*(mode===8?15:3)),mode===7?"#e7564866":mode===8?"#8045cf55":"#f6ac1977");
        }
        if(covered?.has(i))dot(c,p.x,p.y,96,"#00ac8250");
      }
      const nextArea=s.development?.upcoming;
      if(nextArea&&!exporting&&!simple&&detail&&visible(nextArea)){
        const {x,y}=nextArea;
        c.save();c.translate(x,y);if(portrait)c.rotate(-Math.PI/2);c.scale(1/scale,1/scale);
        c.strokeStyle="#936526";c.lineWidth=1.8;c.setLineDash([3,3]);
        dot(c,0,0,10,"#fff1cacc");c.stroke();c.setLineDash([]);
        text(c,"+",0,-1,14,"#895722");
        if(scale>.8&&s.places.every(p=>Math.hypot(x-p.x,y-p.y)*scale>88)){
          const label="待开放 · "+nextArea.name,w=label.length*12+12;
          box(c,-w/2,14,w,20,6,"#fff6dfef");text(c,label,0,24,12,"#865323");
        }
        c.restore();
      }
      for(const l of lines){
        const color=ink(l.color||l.id||s.nextId);
        const signs=services.get(l),spacing=lanes.get(l);
        const emphasized=selected===l.id||ui.selected===l.id||l===plan;
        let numbered=false;
        for(const [a,b] of pairs(l)){
          if(l===plan&&stroke&&!stroke.q&&stroke.anchors[0]===a&&stroke.anchors[1]===b)continue;
          const track=curve(s,l,a,b),rail=railPath(track),pixels=track.length*scale;
          if(rail.right<x0-pad||rail.left>x1+pad||rail.bottom<y0-pad||rail.top>y1+pad)continue;
          const compact=shared.has(spanKey(a,b));
          const trackGap=compact?0:spacing;
          const width=compact?Math.min(10,10*scale):trackGap?4*trackGap-(detail?2:1):
            detail===0?3.6:detail===1?6.5:Math.max(9.5,8*scale);
          const number=emphasized||detail===2&&(s.lines.length<16||!numbered&&pixels>103);
          if(selected&&!emphasized&&!exporting)c.globalAlpha=.26;
          if(!exporting&&ui.haul&&ui.haul.id===l.id){
            c.lineWidth=18/scale+9;c.strokeStyle=ui.haul.error?"#d6434966":color+"65";c.stroke(rail.line);
          }
          c.lineWidth=(width+(detail===2?4:2))/scale;c.strokeStyle="#fffdf6";c.stroke(rail.line);
          if(ui.pattern)c.setLineDash([[12,5],[3,9],[18,5,3,5]][(l.id||s.nextId)%3]);
          if(l===plan){c.setLineDash([15,7]);c.lineDashOffset=reduce?0:-now/45;}
          c.lineWidth=width/scale;c.strokeStyle=color;c.stroke(rail.line);c.setLineDash([]);
          if(detail===2&&l.bridges?.some(k=>same(k,[a,b]))){c.lineWidth=3;c.strokeStyle="#fff8";c.stroke(rail.line);}
          if(detail===2&&l.express){c.lineWidth=2;c.strokeStyle="#fff";c.setLineDash([6,6]);c.stroke(rail.line);c.setLineDash([]);}
          if(trackGap){
            // Both tracks use the route ink. Separate them with a paper gutter.
            c.lineWidth=(detail===0?1:2.4)/scale;c.strokeStyle="#fffdf7";c.stroke(rail.line);
          }
          if(l!==plan&&(!compact||width>=6))drawArrows(c,track,signs,scale,trackGap,detail,number,ui.pattern&&color);
          c.globalAlpha=1;
          if(!number)continue;
          numbered=true;
          const mid=onCurve(track,.5);
          c.save();c.translate(mid.x,mid.y);if(portrait)c.rotate(-Math.PI/2);
          const route=l.id||s.nextId,w=route>99?36:route>9?28:22;
          const z=Math.max(.85,(ui.largeSigns?1.16:1)/scale);
          c.scale(z,z);
          box(c,-w/2-1,-12,w+2,24,7,"white");
          box(c,-w/2,-11,w,22,6,color);
          box(c,-w/2+2,-9,w-4,18,4,"white");
          text(c,route,0,0,14,"#122e43",850);c.restore();
        }
      }
    }
    // Cache only the visible network. Trains, queues and focus rings always
    // use the latest frame. Keep the optional surface below 8 MiB.
    const reusable=dense&&!exporting&&!plan&&!ui.river&&!ui.haul&&!ui.low&&
      (mode===0||mode===1||mode===6)&&canvas.width*canvas.height<=2000000;
    if(reusable&&!unavailable){
      if(!surface||surface.width!==canvas.width||surface.height!==canvas.height){
        if(surface)surface.width=0;
        surface=document.createElement("canvas");
        surface.width=canvas.width;surface.height=canvas.height;
        network=surface.getContext("2d");
        if(!network){unavailable=true;surface.width=0;surface=null;}
        networkKey=null;
      }
    }else if(surface){
      surface.width=0;surface=network=networkKey=null;
    }
    if(network){
      const stamp=[s.version,s.urban?.history.at(-1)?.[0],s.places.length,s.water.length,directions,extent,mode,detail,
        ox,oy,w,h,scale,night,ui.theme,ui.pattern,ui.selected,selected].join("/");
      if(stamp!==networkKey){paintNetwork(network);networkKey=stamp;}
      c.setTransform(1,0,0,1,0,0);
      c.drawImage(surface,0,0);
      transform(c);
    }else paintNetwork(c);
    if(ui.pointer&&plan?.stops.length&&!stroke?.q){
      for(const a of stroke?.anchors||[plan.stops.at(-1)]){
        const p=s.places[a],points=[[p.x,p.y],[ui.pointer.x,ui.pointer.y]];
        line(c,points,"#fffc",14);line(c,points,ink(plan.color),9);
      }
      dot(c,ui.pointer.x,ui.pointer.y,9/scale,ink(plan.color));
    }
    if(mode===3||s.mode==="tutorial"&&!s.lines.length&&!exporting){
      for(const [a,b,n] of s.info.flows.slice(0,7)){
        const p=s.places[a],q=s.places[b],path={p,q,x:(p.x+q.x)/2+(p.y-q.y)*.22,y:(p.y+q.y)/2+(q.x-p.x)*.22};
        c.strokeStyle=night?"#ffe795":"#24577f9c";c.lineWidth=Math.min(9,n+1);c.setLineDash([9,9]);c.lineDashOffset=reduce?0:-now/50;
        c.beginPath();c.moveTo(p.x,p.y);c.quadraticCurveTo(path.x,path.y,q.x,q.y);c.stroke();c.setLineDash([]);
        const pos=onCurve(path,reduce?.65:.22+(now/2800%1)*.56);
        c.save();c.translate(pos.x,pos.y);c.rotate(pos.angle);line(c,[[-10,-8],[1,0],[-10,8]],night?"#ffe795":"#183853",5);c.restore();
      }
    }
    if(!exporting){
      tags=[];
      layoutFleet(s);
      ui.vehicles=[];
      const fleet=new Map();
      for(const frame of positions(now)){
        const l=byId.get(frame.id);
        const train=trains.get(frame.id+"-"+(frame.i+1));
        if(!train||!l||l===plan)continue;
        // Interpolate only geometry. Queue and train counts share one snapshot.
        const depth=mode===6||ui.train===trainKey(train)?2:detail;
        if(depth===2&&!train.seats)train.seats=seatPlan(train,l.cars);
        const cars=coaches(s,l,frame,train,scale,ui.largeSigns||mode===6,depth,ui.trainSize/100);
        if(!cars.some(visible))continue;
        if(!fleet.has(l))fleet.set(l,[]);
        fleet.get(l).push(cars);
      }
      for(const [l,group] of fleet)separateTrains(group,scale,lanes.get(l));
      separateShared(fleet,shared,scale);
      for(const group of fleet.values())for(const cars of group){
        for(let j=1;j<cars.length;j++){
          const a=cars[j-1],b=cars[j];
          line(c,[[a.x,a.y],[b.x,b.y]],"#15364c",6*ui.trainSize/100/scale);
        }
        for(const car of cars.reverse()){
          if(mode!==6)drawCoach(c,s,car,scale,portrait);
          ui.vehicles.push(car);
        }
      }
    }
    const signs=detail===0?null:signPositions(s,mode,caps,w,h,exporting,detail).rows;
    for(const [i,p] of s.places.entries()){
      if(!visible(p))continue;
      const n=s.info.waiting[i],r=n/p.cap,active=plan&&plan.stops.includes(i),sel=!exporting&&ui.stop===i;
      if(detail===0){
        const radius=(p.hub?6.6:4.7)/scale;
        if(sel||active||r>=.75||s.growth?.latest===i&&!p.built)
          dot(c,p.x,p.y,radius+3.5/scale,r>=.9?"#e44842":r>=.75?"#ffae48":"#15bca4");
        dot(c,p.x,p.y,radius,p.built||active?"#17354e":"#93a5a9");
        dot(c,p.x,p.y,radius-1.7/scale,p.hub?"#ffcb57":"#fff");
        if(n){
          c.beginPath();c.arc(p.x,p.y,radius-2.3/scale,-Math.PI/2,Math.PI*(Math.min(1,r)*2-.5));
          c.strokeStyle=r>=.75?"#c32c2c":"#008e7f";c.lineWidth=2/scale;c.stroke();
        }
        continue;
      }
      if(!signs[i])continue;
      const {radius,z,badge,label}=signs[i],k=z/scale;
      const alert=r>=1||p.jam>12?"#b92434":r>=.75?"#a4420d":r>=.5?"#805508":"#09695f";
      c.save();c.translate(p.x,p.y);if(portrait)c.rotate(-Math.PI/2);c.scale(k,k);
      if(sel||active||s.mode==="tutorial"&&!s.lines.length&&i<2&&!exporting)dot(c,0,0,31+wave*3,"#02c2c34d");
      if(s.mode==="business"&&s.growth?.latest===i&&!p.built){
        c.beginPath();c.arc(0,0,radius+7+wave*2,0,2*Math.PI);
        c.strokeStyle="#db7924";c.lineWidth=3;c.stroke();
      }
      if(r>=1)dot(c,0,0,30+wave*5,"#f647364d");
      dot(c,0,2,radius+1,"#20384838");dot(c,0,0,radius+1,"white");
      if(p.hub){
        dot(c,0,0,24,"#17334d");dot(c,0,0,21,"#ffc540");
        dot(c,0,0,17,"#17334d");dot(c,0,0,15,"white");
      }else if(p.built||active){
        dot(c,0,0,21,"#15364c");dot(c,0,0,17,"white");
      }else{
        c.beginPath();c.arc(0,0,19,0,Math.PI*2);c.setLineDash([4,4]);
        c.strokeStyle="#597080";c.lineWidth=2;c.stroke();c.setLineDash([]);
      }
      pictogram(c,p.kind,0,0,p.hub?24:26);
      if(n&&!simple){
        c.beginPath();c.arc(0,0,radius+2,-Math.PI/2,-Math.PI/2+Math.PI*2*Math.min(1,r));
        c.strokeStyle=alert;c.lineWidth=3.5;c.stroke();
      }
      if(badge){
        const {value,x,y,width,size,tickets,metric}=badge;
        box(c,x-1.5,y-1.5,width+3,23,11,"white");
        box(c,x,y,size,20,10,metric?"#243b56":alert);
        if(!metric&&s.info.blocked?.[i]){
          dot(c,x+10,y+10,8,"#c42d40");
          text(c,"?",x+10,y+10,13,"white",900);
        }else if(!metric)passenger(c,x+9,y+10,13);
        text(c,value,x+(size+(metric?0:15))/2,y+10,13,"white",800);
        drawTickets(c,s,tickets,x+size,y+10);
        if(!exporting)tags.push({x:signs[i].x+(x+width/2)*z,y:signs[i].y+(y+10)*z,w:width*z/2,h:12*z,stop:i});
      }
      if(label){
        if(label.y===0)line(c,[[Math.sign(label.x)*radius,0],[label.x,0]],night?"#fff":"#163952",2);
        box(c,label.x-label.width/2,label.y-(label.font+8)/2,label.width,label.font+8,6,night?"#132e46":"#fffffff5");
        text(c,label.value,label.x,label.y,label.font,night?"#fff":"#163952");
      }
      c.restore();
    }
    // In the seat view, a platform symbol must not hide an entire coach.
    if(!exporting&&mode===6)for(const car of ui.vehicles)drawCoach(c,s,car,scale,portrait);
    if(stroke?.q){
      const p=s.places[stroke.target];
      c.beginPath();c.arc(p.x,p.y,Math.max(26,26*(signs?.[stroke.target]?.z||1))/scale,0,2*Math.PI);
      c.strokeStyle=stroke.q.error?"#c42d37":ink(plan.color);c.lineWidth=3/scale;c.stroke();
    }
    for(const h of caps){
      if(!visible(h))continue;
      const color=ink(h.line.color),p=s.places[h.node];
      const dx=h.x-p.x,dy=h.y-p.y;
      line(c,[[p.x+dx*.56,p.y+dy*.56],[h.x,h.y]],color,4/scale);
      c.save();c.translate(h.x,h.y);c.scale(1/scale,1/scale);
      dot(c,0,0,12,"white");dot(c,0,0,10,color);
      line(c,[[-5,0],[5,0]],"white",2);line(c,[[0,-5],[0,5]],"white",2);
      c.restore();
    }
    if(!exporting&&walks.size){
      const clock=reduce?s.t:time();
      for(const [a,b,start,end,,count] of walks.values()){
        if(clock<start||clock>=end)continue;
        const p=s.places[a],q=s.places[b],u=(clock-start)/(end-start);
        const x=p.x+(q.x-p.x)*u,y=p.y+(q.y-p.y)*u;
        c.save();
        c.setLineDash([3/scale,4/scale]);
        const path=[[p.x,p.y],[q.x,q.y]];
        line(c,path,"#fff",5/scale);line(c,path,"#007665",2.8/scale);
        c.setLineDash([]);
        c.translate(x,y);if(portrait)c.rotate(-Math.PI/2);
        c.scale(1/scale,1/scale);
        dot(c,0,0,11,"white");dot(c,0,0,9.5,"#007665");
        const step=reduce?3:3.5*Math.sin(clock*7);
        c.lineCap="round";
        dot(c,0,-5,2,"white");
        line(c,[[-step,6],[0,0],[0,-2],[step,1]],"white",2);
        line(c,[[step,6],[0,0],[-step,1]],"white",2);
        if(count>1){
          box(c,8,-10,17,14,6,"#006658");text(c,count,16,-3,10,"white");
        }
        c.restore();
        tags.push({x:ox+(portrait?660-y:x)*scale,y:oy+(portrait?x:y)*scale,w:11,h:11,stop:a});
      }
    }
    const elapsed=(now-started)/650;
    if(detail===2&&elapsed<1&&!exporting&&!simple&&!ui.low){
      for(const {i,kinds} of passengers){
        if(!signs[i])continue;
        const p=s.places[i],k=signs[i].z/scale;
        for(const [j,{kind,enter}] of kinds.entries()){
          const a=2.6+j*.3,r=(enter?70-46*elapsed:25+42*elapsed)*k;
          const x=p.x+Math.cos(a)*r,y=p.y+Math.sin(a)*r;
          dot(c,x,y,7*k,"#fff");
          c.save();c.translate(x,y);if(portrait)c.rotate(-Math.PI/2);
          pictogram(c,kind,0,0,12*k);c.restore();
        }
      }
    }
    if(!exporting&&ui.poi&&s.nearby?.some(([n])=>n===ui.poi.name)){
      const {x,y,name}=ui.poi,b=name.length*14+22;
      c.save();c.translate(x,y);if(portrait)c.rotate(-Math.PI/2);
      c.scale(1/scale,1/scale);dot(c,0,0,7,"white");dot(c,0,0,5,"#007568");
      box(c,-b/2,-40,b,26,9,"#00665f");text(c,name,0,-27,14,"#fff");c.restore();
    }
    if(!exporting)drawIncident(c,s,ui.vehicles,scale,portrait,signs,wave);
    if(!exporting&&bubble.target){
      const {train,stop}=bubble.target;
      const p=train?ui.vehicles.find(car=>!car.j&&car.id+"-"+(car.index+1)===train):s.places[stop];
      bubble.place(p&&{x:ox+(portrait?660-p.y:p.x)*scale,y:oy+(portrait?p.x:p.y)*scale},w,h);
    }
    if(exporting)text(c,"地铁大亨   /   "+s.title+"   ·   "+s.delivered+" 人次",500,330+304*extent,19*extent,"#153956");
  }
  let signCache;
  function signPositions(s,mode,caps,w,h,exporting,detail){
    const project=p=>({x:ox+(portrait?660-p.y:p.x)*scale,y:oy+(portrait?p.x:p.y)*scale});
    const key=[w,h,ox,oy,scale,mode,detail,ui.stop,nav.open,ui.sizing,ui.largeSigns,ui.labels,ui.low,ui.selected,!!ui.draft,
      !!ui.haul,!!ui.stroke,!!ui.pendingLine,ui.placing,ui.river,caps.length,!!canvas.closest(".focus")].join(":");
    if(!exporting&&s===signCache?.s&&key===signCache.key)return signCache;
    const blocked=[];
    if(!exporting){
      const rect=canvas.getBoundingClientRect();
      for(const el of canvas.parentElement.querySelectorAll(".mc-views,.mc-build,.mc-task,.mc-atlas-nav,[data-assigned]")){
        const r=el.getBoundingClientRect();
        if(r.width&&r.height)blocked.push({x:r.x-rect.x+r.width/2,y:r.y-rect.y+r.height/2,w:r.width/2,h:r.height/2});
      }
    }
    for(const l of s.lines)for(const [a,b] of pairs(l)){
      const path=curve(s,l,a,b);
      const mid=project(onCurve(path,.5));
      if(detail===2&&mid.x>=-30&&mid.x<=w+30&&mid.y>=-30&&mid.y<=h+30)
        blocked.push({...mid,w:12,h:12});
      // Leave the approach to each platform clear of names and queue tags.
      const near=35/Math.max(1,path.length*scale);
      if(detail===2&&!exporting&&near<.45)for(const t of [near,1-near]){
        blocked.push({...project(onCurve(path,t)),w:15,h:15});
      }
    }
    const rows=layoutSigns(s,ui,{project,scale,caps,w,h,mode,exporting,blocked,detail});
    const result={s,key,rows};
    if(!exporting)signCache=result;
    return result;
  }
  let layoutStamp="",lastTag;
  function layoutFleet(s){
    const overlay=canvas.parentElement.querySelector(".mc-allocated");
    if(!overlay?.firstElementChild)return;
    const stamp=[s.version,s.urban?.history.at(-1)?.[0],scale,ox,oy,portrait,canvas.width,canvas.height,overlay._content].join(":");
    if(stamp===layoutStamp&&overlay.firstElementChild===lastTag)return;
    lastTag=overlay.firstElementChild;
    layoutStamp=stamp;
    const taken=[];
    const screen=p=>({x:ox+(portrait?660-p.y:p.x)*scale,y:oy+(portrait?p.x:p.y)*scale});
    const stations=s.places.map(screen);
    const rails=s.lines.flatMap(l=>pairs(l).flatMap(([a,b])=>curve(s,l,a,b).samples.filter((_,i)=>i%2===1).map(screen)));
    for(const el of overlay.querySelectorAll("[data-assigned]")){
      const l=s.lines.find(r=>r.id===Number(el.dataset.assigned));
      if(!l)continue;
      const half=el.childElementCount*24;
      let tag;
      const paths=pairs(l).map(([a,b])=>curve(s,l,a,b)).sort((a,b)=>b.length-a.length);
      search:for(const path of paths){
        for(const t of [.5,.35,.65]){
          const p=onCurve(path,t),at=screen(p),angle=p.angle+(portrait?Math.PI/2:0);
          const gap=Math.abs(Math.sin(angle))*half+Math.abs(Math.cos(angle))*22+14;
          for(const sign of [-1,1]){
            const x=at.x-sign*Math.sin(angle)*gap,y=at.y+sign*Math.cos(angle)*gap;
            if(x<half||y<48||x>canvas.clientWidth-half||y>canvas.clientHeight-72)continue;
            if(stations.some(q=>Math.abs(x-q.x)<half+32&&Math.abs(y-q.y)<69))continue;
            if(rails.some(q=>Math.abs(x-q.x)<half+5&&Math.abs(y-q.y)<27))continue;
            if(taken.some(q=>Math.abs(x-q.x)<half+q.half&&Math.abs(y-q.y)<40))continue;
            tag={x,y,half};break search;
          }
        }
      }
      el.hidden=!tag;
      if(tag){
        taken.push(tag);
        el.style.transform="translate("+Math.round(tag.x)+"px,"+Math.round(tag.y)+"px) translate(-50%,-50%)";
      }
    }
  }
  let lastView={};
  function loop(time){
    const moving=lastView.x!==ui.x||lastView.y!==ui.y||lastView.zoom!==ui.zoom;
    const active=moving||ui.speed||ui.pointer||ui.haul||ui.pendingLine||ui.draft;
    const interval=moving?0:ui.reduce?80:ui.low?32:active?14:48;
    if(!document.hidden&&time-last>=interval&&!canvas.closest(".view3d")){render(time);last=time;}
    raf=requestAnimationFrame(loop);
  }
  raf=requestAnimationFrame(loop);
  function ticket(x,y){
    const r=canvas.getBoundingClientRect();
    return tags.find(t=>Math.abs(t.x+r.left-x)<=t.w+2&&Math.abs(t.y+r.top-y)<=t.h+2);
  }
  return {bubble,ticket,positions,world,zoom,animate,handles,hitRadius:()=>[10,17,29][level()],focus:nav.focus,fit:nav.fit,toggle:nav.toggle,scale:()=>scale,stop(){
      bubble.remove();
      cancelAnimationFrame(raf);
      if(bg)bg.width=0;
      if(surface)surface.width=0;
      canvas.width=0;
    },
    export(layer=1){render(performance.now(),true,layer);const data=canvas.toDataURL();render(performance.now());return data;}};
}
