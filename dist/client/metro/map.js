import {ticketRows,trainSpot,trainKey,waitingFor} from "./riders.js?v=20261218-trip1";
import {ink,pairs,same,curve,onCurve,carPosition} from "./plan.js?v=20261218-trip1";

import {ends} from "./direct.js?v=20261218-trip1";

import {pictogram,passenger,layoutSigns} from "./icons.js?v=20261218-trip1";

function dot(c,x,y,r,color){
  c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill();
}
function box(c,x,y,w,h,r,color){
  c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
}
function text(c,value,x,y,size,color,weight=700){
  c.fillStyle=color;c.font=weight+" "+size+"px system-ui, sans-serif";
  c.textAlign="center";c.textBaseline="middle";c.fillText(value,x,y);
}
function line(c,pts,color,w){
  c.beginPath();for(const [x,y] of pts)c.lineTo(x,y);
  c.lineWidth=w;c.strokeStyle=color;c.stroke();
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
function backdrop(s,simple){
  const bg=document.createElement("canvas");bg.width=2200;bg.height=1520;
  const c=bg.getContext("2d");c.scale(2,2);c.translate(50,50);
  let seed=s.seed;
  const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  c.fillStyle=simple?"#f7f8f3":"#ebeddd";c.fillRect(-50,-50,1100,760);
  if(!simple){
    c.save();c.translate(490,300);c.rotate(-.18);
    for(let i=-9;i<10;i++)for(let j=-8;j<=8;j++){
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
    for(const pts of [[[-60,220],[193,275],[437,224],[712,336],[1050,284]],[[-15,605],[297,496],[407,189],[550,-60]],[[743,-60],[693,276],[769,488],[1040,604]]]){
      line(c,pts,"#dddbc8",14);line(c,pts,"#fffdf1",10);line(c,pts,"#e9d7af",1);
    }
    for(const [x,y,r] of [[12,5,86],[89,24,48],[952,618,72],[1012,596,85],[-12,644,85]]){
      dot(c,x,y,r,"#b1d7a3");
      for(let j=0;j<4;j++){
        const a=x+random()*65-30,b=y+random()*55-20;
        line(c,[[a-19,b+18],[a,b-14],[a+21,b+18]],"#8bb497",12);
        line(c,[[a-6,b-3],[a,b-14],[a+6,b-4]],"#f7fae8",5);
      }
      for(let j=0;j<13;j++)tree(c,x+random()*98-48,y+random()*80-40,6);
    }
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
  c.restore();
}

export function createMap(canvas,ui){
  let bg,key,portrait=false,scale=1,ox=0,oy=0,frames=[],started=0,span=1,raf,last=0,previous=[],fresh=new Map();
  const c=canvas.getContext("2d");
  function world(x,y){
    const rect=canvas.getBoundingClientRect();
    const u=(x-rect.left-ox)/scale,v=(y-rect.top-oy)/scale;
    return portrait?{x:v,y:660-u}:{x:u,y:v};
  }
  function zoom(f,x,y){
    const a=ui.zoom;ui.zoom=Math.max(.8,Math.min(4,a*f));
    const k=ui.zoom/a,dx=(x??canvas.clientWidth/2)-canvas.clientWidth/2,dy=(y??canvas.clientHeight/2)-canvas.clientHeight/2;
    ui.x=dx+(ui.x-dx)*k;ui.y=dy+(ui.y-dy)*k;
  }
  let lastCity,passengers=[],trains=new Map(),sides=new Map(),tags=[];
  const screen=p=>({x:ox+(portrait?660-p.y:p.x)*scale,y:oy+(portrait?p.x:p.y)*scale});
  function animate(f,speed){
    const s=ui.s;
    passengers=[];
    if(lastCity&&!ui.reduce&&speed)s.places.forEach((_,i)=>{
      const before=new Map(waitingFor(lastCity,i)||[]),after=new Map(waitingFor(s,i));
      const kinds=[];
      for(const stop of new Set([...before.keys(),...after.keys()])){
        const delta=(after.get(stop)||0)-(before.get(stop)||0);
        for(let j=0;j<Math.abs(delta)&&kinds.length<4;j++)kinds.push({kind:s.places[stop].kind,enter:delta>0});
      }
      if(kinds.length)passengers.push({i,kinds});
    });
    lastCity=s;
    trains=new Map(s.trains.map(t=>[trainKey(t),{...t,rows:ticketRows(t.destinations,t.load,4)}]));
    for(const id of sides.keys())if(!trains.has(id))sides.delete(id);
    previous=frames.at(-1)||[];
    frames=speed?[previous,...f]:f.slice(-1);
    started=performance.now();span=Math.min(1300,1000*f.length/(speed||1));
  }
  function render(now,exporting=false,layer=1){
    const s=ui.s,reduce=ui.reduce;if(!s)return;
    const w=exporting?1200:canvas.clientWidth,h=exporting?792:canvas.clientHeight;
    if(!w||!h)return;
    const dpr=exporting?2:ui.low?1:Math.min(2,devicePixelRatio);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    }
    portrait=h>w*1.23;
    const [mw,mh]=portrait?[660,1000]:[1000,660];
    scale=Math.min(w/mw,h/mh)*(exporting?1:ui.zoom);
    const dx=w/2+scale*370,dy=h/2+scale*220;
    ui.x=Math.max(-dx,Math.min(dx,ui.x));ui.y=Math.max(-dy,Math.min(dy,ui.y));
    ox=(w-mw*scale)/2+(exporting?0:ui.x);oy=(h-mh*scale)/2+(exporting?0:ui.y);
    c.setTransform(dpr,0,0,dpr,0,0);c.fillStyle="#e8edde";c.fillRect(0,0,w,h);
    c.translate(ox,oy);c.scale(scale,scale);
    if(portrait){c.translate(660,0);c.rotate(Math.PI/2);}
    c.lineCap=c.lineJoin="round";
    const mode=exporting?layer:ui.layer, simple=mode===1, next=s.seed+":"+simple+":"+s.water.length+":"+ui.theme;
    if(key!==next){bg=backdrop(s,simple);key=next;fresh.clear();}
    c.drawImage(bg,-50,-50,1100,760);
    if(ui.theme>=3){
      c.fillStyle=["#06408673","#2e983537","#8228ca44"][ui.theme-3];
      c.fillRect(-4000,-3000,9000,7000);
    }
    for(const [x,y,r] of s.hills){
      for(let i=0;i<4;i++)dot(c,x,y-i*5,r*(1-i*.2),["#9bb288","#84a577","#779568","#f8ebc8"][i]);
    }
    if(ui.river&&ui.path)line(c,ui.path.map(p=>[p.x,p.y]),"#36bce1",28);
    const night=ui.theme===2||(!ui.theme&&s.info.date[2]==="夜间");
    if(!simple&&!ui.low)for(const [i,p] of s.places.entries()){
      if(p.kind<0)continue;
      if(!fresh.has(i))fresh.set(i,now);
      c.save();c.globalAlpha=reduce?1:Math.min(1,(now-fresh.get(i)+50)/500);landmark(c,p);c.restore();
    }
    if(night){c.fillStyle="#10284cb5";c.fillRect(-4000,-3000,9000,7000);}
    const wave=reduce?0:Math.sin(now/250);
    for(const [i,p] of s.places.entries()){
      if(mode===2&&s.info.waiting[i]){
        const r=60+Math.min(105,4*s.info.waiting[i])+wave*4,g=c.createRadialGradient(p.x,p.y,0,p.x,p.y,r);
        g.addColorStop(0,"#eb393beb");g.addColorStop(.45,"#ff8a21aa");g.addColorStop(1,"#ffd80000");
        dot(c,p.x,p.y,r,g);
      }
      if(mode>=7){
        const value=mode===7?s.info.delay[i]:mode===8?(p.residents||9000)/3000:s.info.changing[i];
        if(value)dot(c,p.x,p.y,45+Math.min(100,value*(mode===8?15:3)),mode===7?"#e7564866":mode===8?"#8045cf55":"#f6ac1977");
      }
      if(mode===5&&s.lines.some(l=>l.stops.includes(i)))dot(c,p.x,p.y,96,"#00ac8250");
    }
    const stroke=!exporting&&ui.stroke,plan=!exporting&&(stroke?.d||ui.draft||ui.pendingLine);
    const caps=!exporting&&!plan&&!ui.placing&&!ui.river&&!s.end?ends(s,scale,ui.selected):[];
    const lines=s.lines.filter(l=>l.id!==plan?.id);
    if(plan)lines.push(plan);
    for(const l of lines){
      const color=ink(l.color||l.id||s.nextId);
      for(const [a,b] of pairs(l)){
        if(l===plan&&stroke&&!stroke.q&&stroke.anchors[0]===a&&stroke.anchors[1]===b)continue;
        const track=curve(s,l,a,b);
        c.beginPath();c.moveTo(track.p.x,track.p.y);
        for(const v of track.samples)c.lineTo(v.x,v.y);
        if(!exporting&&ui.haul&&ui.haul.id===l.id){
          c.lineWidth=18/scale+9;c.strokeStyle=ui.haul.error?"#d6434966":color+"65";c.stroke();
        }
        c.lineWidth=15;c.strokeStyle="#fffdf6";c.stroke();
        if(ui.pattern)c.setLineDash([[12,5],[3,9],[18,5,3,5]][(l.id||s.nextId)%3]);
        if(l===plan){c.setLineDash([15,7]);c.lineDashOffset=reduce?0:-now/45;}
        c.lineWidth=10;c.strokeStyle=color;c.stroke();c.setLineDash([]);
        if(l.bridges?.some(k=>same(k,[a,b]))){c.lineWidth=3;c.strokeStyle="#fff8";c.stroke();}
        if(l.express){c.lineWidth=2;c.strokeStyle="#fff";c.setLineDash([6,6]);c.stroke();c.setLineDash([]);}
        const mid=onCurve(track,.5);
        c.save();c.translate(mid.x,mid.y);if(portrait)c.rotate(-Math.PI/2);
        const route=l.id||s.nextId,w=route>9?28:22;
        const z=Math.max(.85,(ui.largeSigns?1.16:1)/scale);
        c.scale(z,z);
        box(c,-w/2-1,-12,w+2,24,7,"white");
        box(c,-w/2,-11,w,22,6,color);
        box(c,-w/2+2,-9,w-4,18,4,"white");
        text(c,route,0,0,14,"#122e43",850);c.restore();
      }
    }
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
    const onBoard=[];
    if(!exporting){
      tags=[];
      layoutFleet(s);
      ui.vehicles=[];
    }
    for(const {id,i,a,b,u} of positions(now)){
      const l=lines.find(l=>l.id===id);
      if(!l||l===plan||exporting)continue;
      const track=curve(s,l,a,b),pos=onCurve(track,u);
      // Interpolate only geometry. Queue and train counts share one server snapshot.
      const train=trains.get(id+"-"+(i+1));
      if(!train)continue;
      const {direction:dir,load:n,capacity:max}=train;
      if(!simple&&(n||mode===6))onBoard.push({train,pos:screen(pos),angle:pos.angle+(portrait?Math.PI/2:0),color:ink(l.color||id)});
      for(let j=l.cars-1;j>=1;j--){
        const car=carPosition(s,l,a,b,dir,u,j);
        if(!car)continue;
        ui.vehicles.push({...car,id,index:i,field:"cars"});
        c.save();c.translate(car.x,car.y);c.rotate(car.angle);
        box(c,-16,-9,32,18,4,"#15364c");box(c,-14,-7,28,14,3,"white");
        box(c,-13,-5,26,10,2,ink(l.color));
        for(let w=-10;w<11;w+=8)box(c,w,-3,4,6,1,"white");
        c.restore();
      }
      ui.vehicles.push({...pos,id,index:i,field:"count"});
      const load=n===max?"#e34533":n/max>.7?"#efa52c":n?"#11986e":"#7795ac";
      c.save();c.translate(pos.x,pos.y);c.rotate(pos.angle);
      c.beginPath();c.moveTo(-19,-11);c.lineTo(7,-11);c.quadraticCurveTo(13,-11,22,-1);
      c.lineTo(22,1);c.quadraticCurveTo(13,11,7,11);c.lineTo(-19,11);c.closePath();
      c.fillStyle="white";c.fill();c.strokeStyle="#112f46";c.lineWidth=2.5;c.stroke();
      box(c,-17,-8,20,16,2,ink(l.color||id));
      box(c,-14,-5,5,10,1,"white");box(c,-6,-5,5,10,1,"white");
      c.beginPath();c.moveTo(6,-8);c.lineTo(16,0);c.lineTo(6,8);c.fillStyle="#112f46";c.fill();
      if(n)box(c,-17,9,30*n/max,3,1,load);
      c.restore();
    }
    const {rows:signs,reserved}=signPositions(s,mode,caps,w,h,exporting);
    for(const [i,p] of s.places.entries()){
      const n=s.info.waiting[i],r=n/p.cap,active=plan&&plan.stops.includes(i),sel=!exporting&&ui.stop===i;
      const {radius,z,badge,label}=signs[i],k=z/scale;
      const alert=r>=1||p.jam>12?"#b92434":r>=.75?"#a4420d":r>=.5?"#805508":"#09695f";
      c.save();c.translate(p.x,p.y);if(portrait)c.rotate(-Math.PI/2);c.scale(k,k);
      if(sel||active||s.mode==="tutorial"&&!s.lines.length&&i<2&&!exporting)dot(c,0,0,31+wave*3,"#02c2c34d");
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
        if(!metric)passenger(c,x+9,y+10,13);
        text(c,value,x+(size+(metric?0:15))/2,y+10,13,"white",800);
        drawTickets(c,s,tickets,x+size,y+10);
        if(!exporting)tags.push({x:signs[i].x+(x+width/2)*z,y:signs[i].y+(y+10)*z,w:width*z/2,h:12*z,stop:i});
      }
      if(label){
        if(label.y===0)line(c,[[Math.sign(label.x)*radius,0],[label.x,0]],night?"#fff":"#163952",2);
        box(c,label.x-label.width/2,label.y-11,label.width,21,6,night?"#132e46":"#fffffff5");
        text(c,label.value,label.x,label.y,13,night?"#fff":"#163952");
      }
      c.restore();
    }
    if(stroke?.q){
      const p=s.places[stroke.target];
      c.beginPath();c.arc(p.x,p.y,Math.max(26,26*signs[stroke.target].z)/scale,0,2*Math.PI);
      c.strokeStyle=stroke.q.error?"#c42d37":ink(plan.color);c.lineWidth=3/scale;c.stroke();
    }
    for(const h of caps){
      const color=ink(h.line.color),p=s.places[h.node];
      const dx=h.x-p.x,dy=h.y-p.y;
      line(c,[[p.x+dx*.56,p.y+dy*.56],[h.x,h.y]],color,4/scale);
      c.save();c.translate(h.x,h.y);c.scale(1/scale,1/scale);
      dot(c,0,0,12,"white");dot(c,0,0,10,color);
      line(c,[[-5,0],[5,0]],"white",2);line(c,[[0,-5],[0,5]],"white",2);
      c.restore();
    }
    const elapsed=(now-started)/650;
    if(elapsed<1&&!exporting&&!simple&&!ui.low){
      for(const {i,kinds} of passengers){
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
    if(onBoard.length&&!ui.stroke&&!ui.haul){
      c.save();c.setTransform(dpr,0,0,dpr,0,0);
      const occupied=reserved.slice();
      for(const v of ui.vehicles)occupied.push({...screen(v),w:13,h:13});
      for(const {train,pos,color,angle} of onBoard){
        if(pos.x<0||pos.y<0||pos.x>w||pos.y>h)continue;
        const key=trainKey(train),label=mode===6?train.load+"/"+train.capacity:String(train.load);
        const size=13+label.length*8,z=ui.largeSigns?1.15:1;
        for(const row of [...train.rows,null]){
          const width=size+(row?.width||0);
          const vertical=Math.abs(Math.sin(angle))>.7;
          const preferred=sides.get(key)??(vertical?2:0);
          const spot=trainSpot(pos.x,pos.y,(width/2+3)*z,13*z,w,h,occupied,preferred);
          if(!spot)continue;
          sides.set(key,spot.side);occupied.push(spot);tags.push({...spot,train:key});
          const dx=spot.x-pos.x,dy=spot.y-pos.y,dist=Math.hypot(dx,dy);
          const angleToLabel=Math.atan2(dy,dx)-angle;
          const gap=Math.min(.85,scale*(11+8*Math.cos(angleToLabel)**2)/dist);
          const leader=[[pos.x+dx*gap,pos.y+dy*gap],[spot.x,spot.y]];
          line(c,leader,"white",4);line(c,leader,color,2);
          c.save();c.translate(spot.x,spot.y);c.scale(z,z);
          box(c,-width/2-3,-13,width+6,26,8,"white");
          box(c,-width/2-2,-12,width+4,24,7,color);
          box(c,-width/2,-10,width,20,5,"white");
          box(c,-width/2,-10,size,20,5,"#17354e");
          text(c,label,(size-width)/2,0,13,"white");
          drawTickets(c,s,row,size-width/2,0);c.restore();
          break;
        }
      }
      c.restore();
    }
    if(exporting)text(c,"地铁大亨   /   "+s.title+"   ·   "+s.delivered+" 人次",500,634,19,"#153956");
  }
  let signCache;
  function signPositions(s,mode,caps,w,h,exporting){
    const project=p=>({x:ox+(portrait?660-p.y:p.x)*scale,y:oy+(portrait?p.x:p.y)*scale});
    const key=[w,h,ox,oy,scale,mode,ui.stop,ui.largeSigns,ui.labels,ui.low,ui.selected,!!ui.draft,
      !!ui.haul,!!ui.stroke,!!ui.pendingLine,ui.placing,ui.river,caps.length,!!canvas.closest(".focus")].join(":");
    if(!exporting&&s===signCache?.s&&key===signCache.key)return signCache;
    const blocked=[];
    if(!exporting){
      const rect=canvas.getBoundingClientRect();
      for(const el of canvas.parentElement.querySelectorAll(".mc-views,.mc-build,.mc-task,[data-assigned]")){
        const r=el.getBoundingClientRect();
        if(r.width&&r.height)blocked.push({x:r.x-rect.x+r.width/2,y:r.y-rect.y+r.height/2,w:r.width/2,h:r.height/2});
      }
    }
    for(const l of s.lines)for(const [a,b] of pairs(l)){
      blocked.push({...project(onCurve(curve(s,l,a,b),.5)),w:12,h:12});
    }
    const reserved=[];
    const rows=layoutSigns(s,ui,{project,scale,caps,w,h,mode,exporting,blocked,reserved});
    const result={s,key,rows,reserved};
    if(!exporting)signCache=result;
    return result;
  }
  let layoutStamp="",lastTag;
  function layoutFleet(s){
    const overlay=canvas.parentElement.querySelector(".mc-allocated");
    if(!overlay)return;
    const stamp=[s.version,scale,ox,oy,portrait,canvas.width,canvas.height,overlay._content].join(":");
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
  function loop(time){
    if(!canvas.closest(".view3d")&&time-last>=(ui.reduce?80:ui.low?33:ui.speed||ui.pointer||ui.haul||ui.pendingLine||ui.draft?14:48)&&!document.hidden){render(time);last=time;}
    raf=requestAnimationFrame(loop);
  }
  raf=requestAnimationFrame(loop);
  function positions(now){
    const ratio=Math.min(1,(now-started)/span)*Math.max(0,frames.length-1),index=Math.floor(ratio);
    const current=frames[index]||[];
    const latest=frames.at(-1)||[];
    const visible=current.length<latest.length?current.concat(latest.filter(t=>!current.some(v=>v[0]===t[0]&&v[1]===t[1]))):current;
    return visible.map(([id,i,a,b,t,n,max])=>{
      const after=frames[index+1]?.find(f=>f[0]===id&&f[1]===i);
      const target=after?.[2]===a&&after[3]===b?after[4]:1;
      const u=t+(target-t)*(ratio-index);
      return {id,i,a,b,n,max,u:u<.2?3.125*u*u:u>.8?1-3.125*(1-u)**2:(u-.1)*1.25};
    });
  }
  function ticket(x,y){
    const r=canvas.getBoundingClientRect();
    return tags.find(t=>Math.abs(t.x+r.left-x)<=t.w+2&&Math.abs(t.y+r.top-y)<=t.h+2);
  }
  return {ticket,positions,world,zoom,animate,scale:()=>scale,stop:()=>cancelAnimationFrame(raf),
    export(layer=1){render(performance.now(),true,layer);const data=canvas.toDataURL();render(performance.now());return data;}};
}
