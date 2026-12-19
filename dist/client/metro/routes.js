import {ink} from "./plan.js?v=20261219-geo1";
import {button,escape} from "./panels.js?v=20261219-hub1";

export function routeStatus(s,l){
  const e=s.event;
  if(e?.line===l.id){
    if(e.name==="临时停运")return ["停运","fault"];
    if(e.name==="列车故障")return e.relief?["接班","busy"]:["故障","fault"];
    if(e.name==="线路维修")return ["维修","busy"];
    if(e.name==="暴雨限速")return ["限速","busy"];
  }
  if(e?.name==="车站关闭"&&l.stops.includes(e.stop))return ["封站","fault"];
  if(l.stops.some(a=>s.info.waiting[a]>=s.places[a].cap))return ["拥堵","fault"];
  if(l.full>=3||l.stops.some(a=>s.info.waiting[a]>=s.places[a].cap*.75))return ["拥挤","busy"];
  return ["正常","clear"];
}

function stops(s,l,connections){
  return `<div class="mc-itinerary" style="--route:${ink(l.color)}">${l.stops.map((a,j)=>{
    const p=s.places[a],links=p.hub?connections.get(a).filter(other=>other!==l):[];
    const skipped=l.express&&j%2&&j!==l.stops.length-1&&!p.hub&&![5,10].includes(p.kind);
    const label=s.event?.name==="车站关闭"&&s.event.stop===a?"封站":skipped?"通过":"";
    return `<div class="mc-platform${p.hub&&links.length?" interchange":""}">
      ${button("routeStop:"+a,escape(p.name)+(label?" · "+label:""))}
      ${links.map(other=>`<button type="button" data-m="trace:${other.id}" aria-label="换乘 ${other.id} 号线" class="mc-transfer" style="--link:${ink(other.color)}">${other.id}</button>`).join("")}
    </div>`;
  }).join("")}${button("showTrace:"+l.id,"查看全线","row")}</div>`;
}

export function lineLegend(ui){
  const s=ui.s,connections=new Map();
  for(const l of s.lines)for(const a of l.stops){
    if(!connections.has(a))connections.set(a,[]);
    connections.get(a).push(l);
  }
  const rows=s.lines.map(l=>{
    const [status,tone]=routeStatus(s,l),chosen=ui.highlight===l.id;
    const name=escape(l.name||"")||l.id+" 号线";
    const title=`<i style="background:${ink(l.color)}">${l.id}</i><b>${name}</b>
      <small>${l.stops.length} 站 · ${l.count} 列</small><span class="${tone}">${status}</span>`;
    return `<div class="mc-line-entry${chosen?" traced":""}">
      <div>${button("trace:"+l.id,title,"mc-route",!!ui.draft)}
      ${button("edit:"+l.id,"调整","mc-adjust",!!ui.draft)}</div>
      ${chosen?stops(s,l,connections):""}</div>`;
  }).join("");
  return `<div class="mc-line-head"><strong>线路图例 · ${s.lines.length}</strong>${button("closeTools","收起")}</div>
    ${rows||"<p>从一站拖到另一站，建成后在这里查看线路。</p>"}`;
}
