export const colors=["#e95239","#087ccd","#189568","#9351ca","#ec9418","#0d929f","#cc427f","#565acf","#83503b"];
export const ink=id=>colors[(id-1)%colors.length];
export const symbols=["●","▲","◆","■","♣","▣","✚","⬟","◎","★","✈"];
export const names=["居民区","办公区","学校","商业区","公园","火车站","医院","工业区","体育场","景区","机场"];
export const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
export const pairs=l=>l.stops.slice(l.loop?0:1).map((_,i)=>[l.stops[i],l.stops[(i+1)%l.stops.length]]);
export const same=(a,b)=>a[0]===b[0]&&a[1]===b[1]||a[0]===b[1]&&a[1]===b[0];
export function water(city,x,y){
  return city.water.some(poly=>{
    let odd=false;
    poly.forEach(([u,v],i)=>{
      const [a,b]=poly[(i+poly.length-1)%poly.length];
      if((v>y)!==(b>y)&&x<u+(a-u)*(y-v)/(b-v))odd=!odd;
    });
    return odd;
  });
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
      const key=Math.min(u,v)*1000+Math.max(u,v);
      if(!layout.has(key))layout.set(key,[]);
      layout.get(key).push(line);
    }
    layouts.set(s,layout);
  }
  return layout.get(Math.min(a,b)*1000+Math.max(a,b))||[];
}
export function curve(s,l,a,b){
  const p=s.places[a],q=s.places[b],dx=q.x-p.x,dy=q.y-p.y,d=Math.hypot(dx,dy)||1;
  const shared=lanes(s,a,b);
  const rank=shared.findIndex(r=>r.id===l.id);
  const bend=rank<0?0:(rank-(shared.length-1)/2)*24*(a<b?1:-1);
  return {p,q,x:(p.x+q.x)/2-dy*bend/d,y:(p.y+q.y)/2+dx*bend/d};
}
export function onCurve({p,q,x,y},t){
  const k=1-t;
  return {x:k*k*p.x+2*k*t*x+t*t*q.x,y:k*k*p.y+2*k*t*y+t*t*q.y,
    angle:Math.atan2(k*(y-p.y)+t*(q.y-y),k*(x-p.x)+t*(q.x-x))};
}
