import {pairs} from "./plan.js?v=20261219-geo1";

// Render the same aggregate manifest for stations, trains and the city.
const profiles=[
  ["commuter","💼","上班族","#2170b3","高峰通勤，偏好发车频密的线路"],
  ["primary","🎒","小学生","#c66c13","早上上学，下午放学回家"],
  ["secondary","📚","中学生","#b45073","赶早读，傍晚放学或晚自习后回家"],
  ["student","🎓","大学生","#6754a7","早八上课，下课或自习后返程"],
  ["elder","🧓","长者","#8662ab","去医院或公园，尽量少走路、少换乘"],
  ["visitor","📷","游客","#13816e","周末逛景区，愿意等直达车"],
  ["business","🧳","商务旅客","#465781","往返机场、火车站，候车耐心较低"],
  ["fan","⚽","球迷","#bf4c56","去体育场看比赛，散场后集中返程"],
  ["local","🏠","居民","#707f45","日常出行，综合考虑全程用时"]
];
const levels=["起步","成长","繁荣","成熟"],colors=["#879da7","#2685bb","#008a78","#bd6810"];
const types=["住宅社区","写字楼群","校园周边","商业街","绿地公园","站前商圈","医疗街区","产业园区","文体中心","文旅街区","空港商圈"];
const format=n=>n.toLocaleString("zh-CN");
const delta=n=>(n>0?"+":"")+format(n);
const label=p=>p.hub&&p.urban?.level>=2?"枢纽商圈":types[p.kind];
const esc=str=>str.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const stop=(i,p)=>`<button data-m="lifeStop:${i}">${esc(p.name)} ›</button>`;
const totals=rows=>`<div class="mc-life-total">${rows.map(([title,n])=>`<span>${title}<b>${n}</b></span>`).join("")}</div>`;

export function riders(counts){
  if(!counts)return "";
  return `<div class="mc-tags">${profiles.filter(([id])=>counts[id]).map(([id,icon,name])=>
    `<span>${icon} ${name} ${counts[id]}</span>`).join("")}</div>`;
}
export function areaSummary(p){
  const u=p.urban;
  if(!u)return "";
  return `<small>${label(p)} · ${levels[u.level]} · 人口 ${delta(p.residents-u.base)}${u.last?" · 上期净迁入 "+delta(u.last.moved):""}</small>`;
}

function manifest(s){
  const {waiting,aboard,anxious,dynamic}=s.people;
  const rows=profiles.map(([id,icon,name,color,tip])=>{
    const counts=waiting.map(g=>g[id]||0),peak=Math.max(...counts);
    return {icon,name,color,tip,n:counts.reduce((a,b)=>a+b,0),m:aboard[id]||0,peak,i:counts.indexOf(peak)};
  }).sort((a,b)=>b.n+b.m-a.n-a.m);
  const riding=rows.reduce((sum,row)=>sum+row.m,0);
  return totals([["站内候车",s.info.queue],["车上乘客",riding],["耐心将尽",anxious]])+
    `<p>${"第 "+s.info.date[0]+" 天 "+s.info.date[1]+" · "+s.info.date[2]}　耐心将尽表示旅程已用掉至少 75% 的可接受时间。</p>
    <div class="mc-life-bar">${rows.map(r=>`<i style="flex:${r.n+r.m};background:${r.color}"></i>`).join("")}</div>
    <small>按人数排序 · 点候车人数最多的站名可定位</small>
    ${rows.map(({icon,name,color,tip,n,m,peak,i})=>`<div class="mc-life-row" style="--stripe:${color}">
      <div><b>${icon} ${name}</b>　候车 ${n} · 车上 ${m}${dynamic?`<small>${tip}</small>`:""}</div>
      ${peak?stop(i,s.places[i]):""}</div>`).join("")}`;
}

function districts(s,before){
  const city=s.urban||{base:s.population,since:s.t,history:[],news:[]};
  const latest=city.history.at(-1);
  // Keep the same frame when comparing a town to its expanded suburbs.
  const xs=s.places.map(p=>p.x),ys=s.places.map(p=>p.y);
  const left=Math.min(...xs)-58,top=Math.min(...ys)-58;
  const width=Math.max(...xs)-left+58,height=Math.max(...ys)-top+58;
  const scale=Math.max(1,width/1400,height/940);
  const routes=before?"":s.lines.flatMap(l=>pairs(l).map(([a,b])=>{
    const p=s.places[a],q=s.places[b];
    return `<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" stroke="#bfd2d8" stroke-width="${7*scale}"/>`;
  })).join("");
  const areas=s.places.map((p,i)=>({p,i,u:p.urban||{base:p.residents??9000,level:0,score:0}}))
    .filter(({p})=>p.kind>=0&&(!before||p.born<=city.since||p.born==null));
  const pop=({p,u})=>before?u.base:p.residents??u.base;
  const rank=({u})=>before?0:u.level;
  areas.sort((a,b)=>rank(b)-rank(a)||pop(b)-pop(a));
  const updates=city.news.filter(([t])=>t===latest?.[0]).map(([,i,l])=>esc(s.places[i].name)+" · "+levels[l]);
  return totals([["全城人口",format(before?city.base:s.population)],["累计增长",delta(before?0:s.population-city.base)],["上期迁居",before||!latest?"—":format(latest[2])]])+
    `<div class="mc-life-switch"><button data-m="life:before" class="${before?"active":""}">观察起点 · ${city.since} 秒</button>
    <button data-m="life:city" class="${before?"":"active"}">现在 · ${s.t} 秒</button></div>
    <svg class="mc-life-map" viewBox="${left} ${top} ${width} ${height}" role="group" aria-label="街区分布，圆点大小表示人口，颜色表示发展阶段">
    ${routes}${areas.map(a=>`<circle data-m="lifeStop:${a.i}" cx="${a.p.x}" cy="${a.p.y}" r="${scale*Math.min(35,12+Math.sqrt(pop(a)/55))}" fill="${colors[rank(a)]}" stroke="white" stroke-width="4"><title>${esc(a.p.name)} · ${format(pop(a))}</title></circle>`).join("")}</svg>
    <div class="mc-life-key">${levels.map((l,j)=>`<span style="--stripe:${colors[j]}">${l} ${areas.filter(a=>rank(a)===j).length}</span>`).join("")}</div>
    <small>圆越大人口越多，点圆可定位。灰线表示当前线路。每 60 秒评估一次，通车、上下车与换乘促进发展，长期拥堵会拖慢增长，居民可能迁往服务更好的街区。</small>
    ${!before&&updates.length?`<p>最新升级　${updates.join("、")}</p>`:""}
    ${areas.map(({p,i,u})=>{
      const last=u.last,level=before?0:u.level,score=before?0:u.score;
      const reason=!last?"等待首期评估":last.jams>=20?"拥堵较久，建议扩容":!last.served?"未通车，建议接入线路":
        `上下车 ${last.traffic} 人次 · 换乘 ${last.changes} 人`;
      return `<div class="mc-life-row" style="--stripe:${colors[level]}">
      <div><b>${before?types[p.kind]:label(p)} · ${levels[level]}</b>
      <small>人口 ${format(pop({p,u}))}${before?"":`（${delta((p.residents??u.base)-u.base)}）`}</small>
      ${before?"":`<small>${reason}${last?" · 净迁入 "+delta(last.moved):""}</small>
      <div class="mc-life-track"><i style="width:${score}%"></i></div>`}
      </div>${stop(i,p)}</div>`;
    }).join("")}`;
}

export function lifePanel(s,tab){
  const city=tab==="city"||tab==="before";
  return `<section class="mc-life"><div class="mc-life-switch">
    <button data-m="life:people" class="${!city?"active":""}">乘客画像</button>
    ${s.people.dynamic?`<button data-m="life:city" class="${city?"active":""}">街区发展</button>`:""}</div>
    ${s.people.dynamic?"":"<small>本模式只展示乘客构成，沿用原有客流和选路规则。</small>"}
    ${city?districts(s,tab==="before"):manifest(s)}</section>`;
}
