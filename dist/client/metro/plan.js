// One colour per route. Order high-contrast neighbours first.
export const colors=[
  "#e95239","#087ccd","#189568","#9351ca","#ec9418","#0d929f","#cc427f","#565acf","#83503b",
  "#7a9e12","#233e62","#e12d52","#028553","#ad67a2","#be5e0b","#0088ac","#5c6c36",
  "#963236","#3470a0","#8d654f","#988010","#653789","#c038ab","#347f79","#1670ee",
  "#ee754c","#673d4b","#48a22f","#657084","#b0465c","#385826","#c75726","#194648",
  "#9d36e4","#d98200","#1288e0","#643b1a","#91607d","#286455","#954100"
];
export const colorNames="朱红 海蓝 松绿 紫藤 金橙 青碧 玫红 靛蓝 栗棕 草绿 深海 石榴 翡翠 藕紫 琥珀 湖蓝 橄榄 枣红 钢蓝 咖啡 芥黄 葡萄 洋红 青瓷 宝蓝 珊瑚 可可 叶绿 石板 玫瑰 墨绿 赤陶 孔雀蓝 兰紫 橘黄 天蓝 胡桃 豆沙 孔雀绿 赭石".split(" ");
export function ink(id){
  if(colors[id-1])return colors[id-1];
  // Endless cities can exceed 40 routes. Channel steps are coprime to 160.
  const n=Number(id)||1;
  return "#"+[n*71,Math.floor(n/160)+n*23,Math.floor(n/25600)+n*117]
    .map(v=>(32+v%160).toString(16).padStart(2,"0")).join("");
}
export function freeColor(s,id,preferred){
  const used=new Set((s.lines||[]).filter(l=>l.id!==id).map(l=>l.color));
  if(preferred&&!used.has(preferred))return preferred;
  let i=1;while(used.has(i))i++;
  return i;
}
export const names=["居民区","办公区","学校","商业区","公园","火车站","医院","工业区","体育场","景区","机场"];
export const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
export const pairs=l=>l.stops.slice(l.loop?0:1).map((_,i)=>[l.stops[i],l.stops[(i+1)%l.stops.length]]);
export const same=(a,b)=>a[0]===b[0]&&a[1]===b[1]||a[0]===b[1]&&a[1]===b[0];
export function water(city,x,y){
  const inside=poly=>{
    let odd=false;
    poly.forEach(([u,v],i)=>{
      const [a,b]=poly[(i+poly.length-1)%poly.length];
      if((v>y)!==(b>y)&&x<u+(a-u)*(y-v)/(b-v))odd=!odd;
    });
    return odd;
  };
  return city.water.some(inside)&&!city.islands?.some(inside);
}
function crossing(p,q,r,t){
  const side=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y);
  return side(p,q,r)*side(p,q,t)<0&&side(r,t,p)*side(r,t,q)<0;
}
export function quote(s,l,modes){
  const old=s.lines.find(a=>a.id===l.id),prev=old?pairs(old):[],mode=l.mode;
  const [seats,offset,price,,range]=modes[mode];
  let cost=0,len=0,bridges=0,demand=0,transfer=0,waterworks=0,hills=0,intersections=0,time=0,error="";
  const express=l.express||mode==="机场快线",techs=s.research;
  const speed=49+15*l.speed+23*express+offset+30*techs.includes(1)+15*techs.includes(8);
  const height=i=>l.heights[l.stops.indexOf(i)]||0;
  for(const a of l.stops){
    cost+=s.places[a].built?0:60;
    demand+=s.info.waiting[a];
    if(s.lines.some(r=>r.id!==l.id&&r.stops.includes(a)))transfer++;
  }
  for(const [a,b] of pairs(l)){
    const p=s.places[a],q=s.places[b],d=distance(p,q);
    len+=d;time+=Math.max(2,Math.ceil(d/speed)+1)+1;
    if(d>range)error="区间太长，请在中间插站";
    if(Math.abs(height(a)-height(b))*55>d)error="坡度太陡";
    for(const r of s.lines)if(r!==old)for(const [u,v] of pairs(r)){
      if(crossing(p,q,s.places[u],s.places[v]))intersections++;
    }
    if(old?.mode===mode&&prev.some(k=>same(k,[a,b]))&&[a,b].every(j=>height(j)===old.heights[old.stops.indexOf(j)]))continue;
    cost+=Math.ceil(d*65*price/10000);
    for(const h of [height(a),height(b)])cost+=Math.abs(h)*(techs.includes(h>0?16:18)?18:35);
    if(mode!=="缆车"&&s.hills.some(([x,y,r])=>{
      const dx=q.x-p.x,dy=q.y-p.y,t=Math.max(0,Math.min(1,((x-p.x)*dx+(y-p.y)*dy)/(d*d)));
      return Math.hypot(p.x+dx*t-x,p.y+dy*t-y)<r;
    })){hills++;cost+=techs.includes(6)?60:150;}
    const n=Math.ceil(d/8);
    let wet=false;
    for(let i=1;i<n;i++)if(water(s,p.x+(q.x-p.x)*i/n,p.y+(q.y-p.y)*i/n)){wet=true;break;}
    if(!wet&&mode==="轮渡")error="轮渡区间须跨水";
    if(wet&&!["轮渡","缆车"].includes(mode)){
      waterworks++;
      if(l.bridge&&Math.min(height(a),height(b))>=0)bridges++;else cost+=techs.includes(17)?45:techs.includes(7)?80:175;
    }
  }
  const extra=l.count-(old?.count||0),cars=(l.cars-1)*l.count-(old?(old.cars-1)*old.count:0),tech=l.speed-(old?.speed||1);
  cost+=Math.max(0,extra)*(techs.includes(9)?80:115)+Math.max(0,extra-s.fleet)*120+Math.max(0,cars)*35+Math.max(0,tech)*95;
  if(express&&!old?.express)cost+=100;
  if(mode==="机场快线"&&!l.stops.some(a=>s.places[a].kind===10))error="需连接机场";
  if(s.mode!=="sandbox"){
    if(cost>s.cash)error="预算不足";
    if(bridges>s.bridges||tech>s.tech||cars>s.cars)error="工程库存不足";
    if(!old&&s.lines.length>=s.maxLines)error="线路额度不足";
  }
  if(l.stops.length<(l.loop?3:2))error=l.loop?"环线至少 3 站":"至少选择 2 站";
  return {cost,len:(len/100).toFixed(1),bridges,cars,tech,demand,transfer,error,waterworks,hills,intersections,
    capacity:(seats-2*express+3*techs.includes(0))*l.cars,time:time*(l.loop?1:2)};
}
const layouts=new WeakMap();
function lanes(s,a,b){
  let layout=layouts.get(s);
  if(!layout){
    layout=new Map();
    for(const line of s.lines)for(const [u,v] of pairs(line)){
      const key=Math.min(u,v)+":"+Math.max(u,v);
      if(!layout.has(key))layout.set(key,[]);
      layout.get(key).push(line);
    }
    layouts.set(s,layout);
  }
  return layout.get(Math.min(a,b)+":"+Math.max(a,b))||[];
}

// A bounded tangent bisects incoming and outgoing headings. Both adjoining
// spans use it, including the closing seam on circular lines.
function handle(s,l,a,b){
  const p=s.places[a],q=s.places[b],d=distance(p,q)||1;
  const j=l.stops.indexOf(a),n=l.stops.length;
  const other=j+(l.stops[(j+1)%n]===b?-1:1);
  const r=l.loop||other>=0&&other<n?s.places[l.stops[(other+n)%n]]:null;
  if(!r||r===q)return {x:p.x+(q.x-p.x)/3,y:p.y+(q.y-p.y)/3};
  const len=distance(r,p)||1;
  let x=(q.x-p.x)/d+(p.x-r.x)/len,y=(q.y-p.y)/d+(p.y-r.y)/len;
  if(Math.hypot(x,y)<1e-6){
    const sign=l.stops[(j+1)%n]===b?1:-1;
    x=(q.y-p.y)*sign;y=(p.x-q.x)*sign;
  }
  const k=Math.min(80,.31*Math.min(len,d))/Math.hypot(x,y);
  return {x:p.x+x*k,y:p.y+y*k};
}

const geometry=new WeakMap();
export function curve(s,l,a,b){
  let cache=geometry.get(l);
  const key=(l.loop?"r":"s")+l.stops.join(",");
  if(!cache||cache.s!==s||cache.key!==key){
    cache={s,key,paths:new Map()};geometry.set(l,cache);
  }
  const id=a+":"+b;
  if(cache.paths.has(id))return cache.paths.get(id);
  const p=s.places[a],q=s.places[b],dx=q.x-p.x,dy=q.y-p.y,d=distance(p,q)||1;
  const first=a===b?p:handle(s,l,a,b),last=a===b?q:handle(s,l,b,a);
  const shared=lanes(s,a,b),rank=shared.findIndex(r=>r.id===l.id);
  const bend=rank<0?0:(rank-(shared.length-1)/2)*12*(a<b?1:-1);
  const samples=[];
  let length=0;
  // The lane offset and its derivative vanish at both stations.
  for(let i=0;i<=40;i++){
    const t=i/40,k=1-t,shift=bend*16*k*k*t*t/d;
    const x=k**3*p.x+3*k*k*t*first.x+3*k*t*t*last.x+t**3*q.x-dy*shift;
    const y=k**3*p.y+3*k*k*t*first.y+3*k*t*t*last.y+t**3*q.y+dx*shift;
    if(i)length+=distance(samples[i-1],{x,y});
    const ds=bend*32*t*k*(1-2*t)/d;
    const vx=3*(k*k*(first.x-p.x)+2*k*t*(last.x-first.x)+t*t*(q.x-last.x))-dy*ds;
    const vy=3*(k*k*(first.y-p.y)+2*k*t*(last.y-first.y)+t*t*(q.y-last.y))+dx*ds;
    samples.push({x,y,length,vx,vy});
  }
  const path={p,q,samples,length};
  cache.paths.set(id,path);
  return path;
}

// Interpolate by travelled distance, not the Bézier parameter.
export function onCurve(path,t){
  const {p,q,samples,length}=path;
  if(!samples){
    const {x,y}=path,k=1-t;
    return {x:k*k*p.x+2*k*t*x+t*t*q.x,y:k*k*p.y+2*k*t*y+t*t*q.y,
      angle:Math.atan2(k*(y-p.y)+t*(q.y-y),k*(x-p.x)+t*(q.x-x))};
  }
  const at=Math.max(0,Math.min(1,t))*length;
  let lo=0,hi=samples.length-1;
  while(hi-lo>1){
    const mid=(hi+lo)>>1;
    if(samples[mid].length<at)lo=mid;else hi=mid;
  }
  const a=samples[lo],b=samples[hi],u=(at-a.length)/(b.length-a.length||1);
  return {x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,angle:Math.atan2(a.vy+(b.vy-a.vy)*u,a.vx+(b.vx-a.vx)*u)};
}

// Each car follows the rail, including through previous stations and a loop seam.
// Cars beyond a terminus emerge progressively from the departure platform.
export function carPosition(s,l,a,b,direction,u,j,pitch=37){
  const stops=l.stops,n=stops.length;
  let along=curve(s,l,a,b).length*u-j*pitch;
  const diff=stops.indexOf(b)-stops.indexOf(a);
  const dir=a===b?direction:diff===1||l.loop&&diff===1-n?1:-1;
  for(let i=0;i<n;i++){
    if(along>=0){
      const path=curve(s,l,a,b),fraction=along/(path.length||1);
      return {...onCurve(path,fraction),a,b,fraction};
    }
    const prev=stops.indexOf(a)-dir;
    if(!l.loop&&(prev<0||prev>=n))break;
    b=a;a=stops[(prev+n)%n];along+=curve(s,l,a,b).length;
  }
  return null;
}
