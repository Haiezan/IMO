import {curve,onCurve} from "./plan.js?v=20261219-geo1";

const lineEvents=new Set(["线路维修","临时停运","暴雨限速","列车故障"]);
const guidance={
  车站关闭:"列车不停站通过，暂停上下客和换乘。可在邻站加车，分流绕行乘客。",
  线路维修:"可增派列车，或用平行线路分流。",
  暴雨限速:"留意沿线积压，优先保障换乘站。",
  临时停运:"本线暂停载客运营。可用其他线路接驳受影响街区。",
  人口增长:"城市客流基数升高。检查住宅区到商业区的运力。",
  节假日:"休闲出行增加。检查热门目的地的候车人数。",
  体育赛事:"体育馆客流集中。可给接驳线路增加车厢。",
  演唱会:"场馆客流集中。提前向附近线路调车。",
  火车站扩建:"铁路枢纽客流增加。检查接驳线路与换乘能力。"
};

export const incidentMarkup=`<div class="mc-incident" hidden>
  <button type="button" class="mc-signal" data-m="incident" aria-expanded="false"></button>
  <div class="mc-response" hidden>
    <strong></strong><p></p>
    <div><button type="button" data-m="relief"></button><button type="button" data-m="repair"></button></div>
  </div>
</div>`;

export function displayIncident(box,s){
  const e=s.event||s.notice,i=s.incident;
  box.hidden=!i||!!s.end;
  if(box.hidden){box.dataset.key="";return;}
  const head=box.firstElementChild,panel=box.lastElementChild;
  const key=e.name+":"+e.line+":"+e.stop;
  if(box.dataset.key!==key){box.dataset.key=key;panel.hidden=true;}
  const fault=e.name==="列车故障",closed=e.name==="车站关闭",free=s.mode==="sandbox";
  const where=lineEvents.has(e.name)?e.line+" 号线":closed?s.places[e.stop].name:"";
  box.dataset.state=!i.active?"notice":e.relief?"relief":closed?"closed":"active";
  head.setAttribute("aria-expanded",String(!panel.hidden));
  head.textContent=[where,e.name,(i.active?(fault?"维修 ":closed?"恢复 ":"剩余 "):"预告 ")+i.remaining+"s"].filter(Boolean).join(" · ")+(panel.hidden?"  ›":"  ×");
  if(panel.hidden)return;
  const [counts,advice,actions]=panel.children;
  counts.hidden=!closed&&!lineEvents.has(e.name);
  counts.textContent=(closed?"受影响 "+i.affected+" 人 · 候车 ": "沿线候车 ")+i.waiting+" · "+(fault?"1 号车":"车上")+" "+i.aboard+" 人";
  advice.textContent=fault?(e.relief?"备用车正在接班，维修结束自动归还。":i.active?
    "1 号车停驶。派备用车立即接班，或付费将剩余维修时间缩至约三分之一。":"1 号车将停驶。预留 1 列备用车，或备好 "+i.repairCost+" 资金加急维修。"):
    (e.name==="暴雨限速"||e.name==="线路维修")?"本线限速至 "+i.speedPercent+"%。"+guidance[e.name]:
    guidance[e.name]||"新区带来新的出行需求。可延长邻近线路接入。";
  actions.hidden=!fault||!i.active;
  if(actions.hidden)return;
  const [spare,repair]=actions.children;
  spare.disabled=!!e.relief||!free&&!s.fleet;
  spare.textContent=e.relief?"已派备用车":spare.disabled?"暂无备用车":"派备用车 · 1 列";
  repair.disabled=!!e.expedited||i.remaining<=1||!free&&s.cash<i.repairCost;
  repair.textContent=e.expedited?"已加急":i.remaining<=1?"即将修复":repair.disabled?"资金不足":"加急维修";
  if(!e.expedited&&i.remaining>1&&!free)repair.textContent+=" · "+i.repairCost;
}

export function locateIncident(map,s){
  const e=s.event||s.notice;
  const line=s.lines.find(l=>l.id===e.line);
  if(line&&e.name==="列车故障"){
    const f=map.positions(performance.now()).find(t=>t.id===e.line&&!t.i);
    if(f)return map.focus(f.a===f.b?s.places[f.a]:onCurve(curve(s,line,f.a,f.b),f.u));
  }
  if(line&&lineEvents.has(e.name))map.fit(line.stops.map(a=>s.places[a]));
  else if(e.name==="人口增长"||e.name==="节假日"||e.kind!=null&&s.notice)map.fit(s.places);
  else map.focus(s.places[e.stop]);
}

export function recovery(s){
  const e=s.event;
  if(e.name==="车站关闭")return s.places[e.stop].name+" 已重新开放 · 恢复上下客";
  if(e.name==="列车故障")return e.line+" 号线列车已修复"+(e.relief?" · 备用车已归还":"");
  return lineEvents.has(e.name)?e.line+" 号线已恢复正常运营":e.name+" · 事件结束";
}

// Paint in screen pixels, after the station and carriage layers.
export function drawIncident(c,s,vehicles,scale,portrait,signs,wave){
  const e=s.event;
  if(!e||!["车站关闭","列车故障"].includes(e.name))return;
  const closed=e.name==="车站关闭",sign=signs?.[e.stop];
  const p=closed?s.places[e.stop]:vehicles.find(v=>v.id===e.line&&!v.index&&!v.j);
  if(!p)return;
  c.save();c.translate(p.x,p.y);
  if(portrait)c.rotate(-Math.PI/2);
  c.scale(1/scale,1/scale);
  const circle=(x,y,r,color)=>{
    c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fillStyle=color;c.fill();
  };
  if(closed){
    const r=sign?sign.radius*sign.z+2:12;
    circle(0,0,r,"#586778");circle(0,0,r-2,"#c6cdd5");
    const b=Math.min(17,r*.77);
    circle(0,0,b,"#cf233c");
    c.fillStyle="white";c.fillRect(-b*.7,-b*.17,b*1.4,b*.34);
  }else{
    const color=e.relief?"#62eac8":"#ffcc32";
    circle(0,0,10+wave*3,e.relief?"#4cffc77d":"#ffca308c");
    circle(0,0,6,"#263348");circle(0,0,4,wave>.35&&!e.relief?"#fffde3":color);
    c.translate(0,-21);
    c.lineWidth=19;c.lineCap="round";c.strokeStyle="#182e42";
    c.beginPath();c.moveTo(-17,0);c.lineTo(17,0);c.stroke();
    c.fillStyle=color;c.font="bold 13px system-ui";c.textAlign="center";c.textBaseline="middle";
    c.fillText(s.incident.remaining+"s",7,0);
    c.strokeStyle=color;c.lineWidth=3;
    c.beginPath();c.moveTo(-19,5);c.lineTo(-11,-3);c.stroke();
    circle(-11,-3,4,color);circle(-9,-5,2.7,"#182e42");
  }
  c.restore();
}
