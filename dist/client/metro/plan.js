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
export function quote(s,l){
  const old=s.lines.find(a=>a.id===l.id), prev=old?pairs(old):[];
  let cost=0,len=0,bridges=0,demand=0,transfer=0;
  for(const a of l.stops){
    cost+=s.places[a].built?0:60;
    demand+=s.info.waiting[a];
    if(s.lines.some(r=>r.id!==l.id&&r.stops.includes(a)))transfer++;
  }
  for(const [a,b] of pairs(l)){
    const p=s.places[a],q=s.places[b],d=distance(p,q);
    len+=d;
    if(prev.some(k=>same(k,[a,b])))continue;
    cost+=Math.ceil(d*.65);
    const n=Math.ceil(d/8);
    for(let i=1;i<n;i++){
      if(water(s,p.x+(q.x-p.x)*i/n,p.y+(q.y-p.y)*i/n)){
        if(l.bridge)bridges++;else cost+=175;
        break;
      }
    }
  }
  const extra=l.count-(old?.count||0),cars=(l.cars-1)*l.count-(old?(old.cars-1)*old.count:0),tech=l.speed-(old?.speed||1);
  cost+=Math.max(0,extra)*115+Math.max(0,extra-s.fleet)*120+Math.max(0,cars)*35+Math.max(0,tech)*95;
  if(l.express&&!old?.express)cost+=100;
  return {cost,len:(len/100).toFixed(1),bridges,cars,tech,demand,transfer};
}
export function curve(s,l,a,b){
  const p=s.places[a],q=s.places[b],dx=q.x-p.x,dy=q.y-p.y,d=Math.hypot(dx,dy)||1;
  const shared=s.lines.filter(r=>pairs(r).some(k=>same(k,[a,b])));
  const rank=shared.findIndex(r=>r.id===l.id);
  const bend=rank<0?0:(rank-(shared.length-1)/2)*24*(a<b?1:-1);
  return {p,q,x:(p.x+q.x)/2-dy*bend/d,y:(p.y+q.y)/2+dx*bend/d};
}
export function onCurve({p,q,x,y},t){
  const k=1-t;
  return {x:k*k*p.x+2*k*t*x+t*t*q.x,y:k*k*p.y+2*k*t*y+t*t*q.y,
    angle:Math.atan2(k*(y-p.y)+t*(q.y-y),k*(x-p.x)+t*(q.x-x))};
}
