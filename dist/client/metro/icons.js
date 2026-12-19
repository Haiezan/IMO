import {waitingFor,ticketRows} from "./riders.js?v=20261218-seat1";
import {names} from "./plan.js?v=20261218-seat1";

// One 24-unit silhouette per destination, shared by the map and the HTML key.
// Interior cutouts survive monochrome printing and small tablet displays.
const designs=[
  ["#a64a15","M1 11 12 1 23 11 21 13 20 12V22H14V15H10V22H4V12L3 13Z"],
  ["#1c598b","M2 22V9H9V2H21V22ZM5 12V15H7V12ZM5 17V20H7V17ZM12 5V8H15V5ZM16 5V8H19V5ZM12 10V13H15V10ZM16 10V13H19V10ZM14 17V22H17V17Z"],
  ["#633cad","M0 9 12 3 24 9 12 15ZM5 13.7 12 17 19 13.7V18Q12 24 5 18ZM21 12.7 23 11.7V19H21Z"],
  ["#a12668","M3.5 7H7V6A5 5 0 0 1 17 6V7H20.5L22 22H2ZM9.5 7H14.5V6A2.5 2.5 0 0 0 9.5 6ZM7 10V12.5H9.5V10ZM14.5 10V12.5H17V10Z"],
  ["#0a704f","M10 17H7A5 5 0 0 1 5.6 7.2 6.5 6.5 0 0 1 18.4 7.2 5 5 0 0 1 17 17H14V20H19V22H5V20H10Z"],
  ["#25445e","M4 5Q4 1 12 1T20 5V15Q20 18 17 18L21 23H17L15 20H9L7 23H3L7 18Q4 18 4 15ZM7 6V11H17V6ZM7 13V16H10V13ZM14 13V16H17V13Z"],
  ["#b21e48","M12 22C9 19 1 14 1 8C1 2 8 0 12 5C16 0 23 2 23 8C23 14 15 19 12 22ZM4 10V12H9L10.6 9.6 13.2 15.6 16 12H20V10H15L13.8 11.6 11 5.5 8 10Z"],
  ["#6e4a31","M1 22V9L8 13V8L15 12 16 2H21L22 22ZM4 16V19H7V16ZM10 16V19H13V16ZM16 16V19H19V16Z"],
  ["#165c7c","M12 1A11 11 0 1 1 11.99 1ZM12 7 17 10.5 15 16H9L7 10.5ZM7 5 10 3H14L17 5 15 6H9ZM3 11 5 10 6.8 16 5 17ZM21 11 19 10 17.2 16 19 17ZM8 19 9 18H15L16 19Q12 22 8 19Z"],
  ["#996007","M0 20 9 5 14 13 18 8 24 20ZM6 14 9 12 12 14 9 9ZM18 1A3 3 0 1 1 17.99 1Z"],
  ["#1552a3","M10.5 3Q12-1 13.5 3L14 9 23 14V17L14 14 13.5 19 17 21V23L12 22 7 23V21L10.5 19 10 14 1 17V14L10 9Z"],
  ["#294258","M2 21V3H7L12 12 17 3H22V21H18V10L12 20 6 10V21Z"]
];
const custom=designs.length-1;
const sign=kind=>designs[kind]||designs[custom];
const paths=new Map();
const person="M12 1A4.5 4.5 0 1 1 11.99 1ZM3 22V19Q3 12 12 12T21 19V22Z";
function paint(c,path,x,y,size,color){
  if(!paths.has(path))paths.set(path,new Path2D(path));
  c.save();c.translate(x-size/2,y-size/2);c.scale(size/24,size/24);
  c.fillStyle=color;c.fill(paths.get(path),"evenodd");c.restore();
}
export function pictogram(c,kind,x,y,size){
  const [color,path]=sign(kind);
  paint(c,path,x,y,size,color);
}
export function passenger(c,x,y,size){
  paint(c,person,x,y,size,"white");
}
function svg(path,color){
  return `<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24"><path fill="${color}" fill-rule="evenodd" d="${path}"/></svg>`;
}
export function symbol(kind){
  const [color,path]=sign(kind);
  return svg(path,color);
}

export function legend(){
  return `<div class="mc-signs">${[...names,"自建站"].map((n,i)=>`<span>${symbol(i)}${n}</span>`).join("")}</div>
    <div class="mc-key">
      <span><i class="mc-unbuilt"></i>待建站</span><span><i class="mc-built"></i>已建站</span><span><i class="mc-hub"></i>换乘站</span>
      <span><i class="mc-number">1</i>线路编号</span><span><i class="mc-plus">＋</i>延长线路</span><span><i class="mc-jam"></i>拥堵</span>
    </div>
    <div class="mc-example"><span>${svg(person,"white")}3</span>${symbol(2)}${symbol(2)}${symbol(1)}<strong>2 人去学校，1 人去办公区</strong></div>
    <p>一个图标代表一人。人多时按目的站合并，图标后的 × 表示人数，+ 表示还有多少人。车厢内一个图标是一名乘客，浅色空框是空位。点车头或车厢查看每节人数和剩余座位。</p>
    <p>彩色外圈越长，站台越满。红环表示站台已满或仍有积压。带深色驾驶室的是车头，方形车厢跟在后面。</p>`;
}

const intersects=(a,b)=>Math.abs(a.x-b.x)<a.w+b.w+2&&Math.abs(a.y-b.y)<a.h+b.h+2;

// Place symbols first, then passenger totals in order of platform pressure.
// Text is optional at overview scale. All collision checks use CSS pixels.
export function layoutSigns(s,ui,{project,scale,caps,w,h,mode,exporting,blocked,detail=2}){
  const points=s.places.map(project);
  const routes=new Map();
  for(const l of s.lines)for(const a of l.stops)if(s.places[a].hub){
    if(!routes.has(a))routes.set(a,[]);
    routes.get(a).push(l.id);
  }
  const nominal=Math.min(1.9*scale,Math.max(.85*scale,1))*(ui.largeSigns?1.18:1);
  const occupied=blocked.slice();
  const visible=points.filter(p=>p.x>=-140&&p.x<=w+140&&p.y>=-140&&p.y<=h+140);
  for(const cap of caps)occupied.push({...project(cap),w:12,h:12});
  const rows=points.map((p,i)=>{
    const station=s.places[i],sel=!exporting&&ui.stop===i;
    const radius=station.hub?24:21;
    if(p.x < -120||p.x>w+120||p.y < -120||p.y>h+120)return null;
    let z=sel?Math.max(.85,nominal):detail===1?Math.min(.63,nominal):nominal;
    if(!sel)for(const q of visible){
      if(q===p)continue;
      const d=Math.hypot(q.x-p.x,q.y-p.y);
      z=Math.min(z,Math.max(.43,(d-3)/(2*radius)));
    }
    occupied.push({...p,w:radius*z,h:radius*z,i});
    return {...p,i,sel,radius,z,pressure:s.info.waiting[i]/station.cap};
  });
  const ordered=rows.filter(Boolean).sort((a,b)=>Number(b.sel)-Number(a.sel)||b.pressure-a.pressure);
  function fit(row,width,height,options){
    const {x,y,z,i}=row;
    for(const [dx,dy] of options){
      const r={x:x+dx*z,y:y+dy*z,w:width*z/2,h:height*z/2};
      if(r.x-r.w<2||r.x+r.w>w-2||r.y-r.h<2||r.y+r.h>h-2)continue;
      if(occupied.some(b=>b.i!==i&&intersects(r,b)))continue;
      occupied.push(r);
      return {x:dx,y:dy};
    }
    return null;
  }
  for(const row of ordered){
    const {i,radius:r,z}=row,n=s.info.waiting[i],metric=mode===7||mode===9;
    if((!metric&&(!n||mode===1))||(z<.62&&!row.sel))continue;
    const value=mode===7?s.info.delay[i]+"s":mode===9?s.info.changing[i]+"人":
      mode===4?n+"/"+s.places[i].cap:String(n);
    const size=(metric?12:21)+value.length*9;
    const groups=waitingFor(s,i);
    const options=!metric&&z>.72&&(detail===2||row.sel)?ticketRows(groups,n,ui.low?2:5):[];
    for(const tickets of [...options,null]){
      const width=size+(tickets?.width||0),dx=width/2-6,dy=-r-9;
      const spot=fit(row,width+3,23,[[0,dy],[dx,dy],[-dx,dy],[0,-dy],[dx,-dy],[-dx,-dy],[r+width/2+4,0],[-r-width/2-4,0]]);
      if(spot){
        row.badge={x:spot.x-width/2,y:spot.y-10,width,size,value,tickets,metric};
        break;
      }
    }
  }
  for(const row of ordered){
    const {i,radius:r,z,sel}=row,p=s.places[i];
    // Keep a few geographic reference points on a compact city overview.
    const landmark=s.waterName&&!exporting&&ui.labels===0&&rows.length<=35&&
      (i===1||i===5||i===9||i===10)&&z>=.52;
    if(!sel&&!exporting&&!landmark&&(detail<2||ui.labels===2||z<.8||ui.labels!==1&&scale<=.64&&rows.length>=12))continue;
    const title=ui.labels===1&&!sel&&!exporting?names[p.kind]||"自建站":p.name;
    const ids=routes.get(i);
    const labels=ids?[title+" ⇄ "+ids.join("·"),title+" ⇄"]:[title];
    const font=landmark?Math.max(13,11/z):13;
    for(const value of labels){
      const width=value.length*(font+1)+12,dy=r+font+3,dx=r+width/2+5;
      const options=[[0,dy],[-10,dy],[10,dy],[dx,0],[-dx,0]];
      if(ids)options.push([0,-dy],[0,dy+18],[0,-dy-18],[dx,dy],[-dx,dy],[dx,-dy],[-dx,-dy]);
      const spot=fit(row,width,font+8,options);
      if(spot){row.label={...spot,width,value,font};break;}
    }
  }
  return rows;
}
