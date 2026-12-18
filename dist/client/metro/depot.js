import {ink,quote} from "./plan.js?v=20261218-seat1";
import {hitTrack,proposal} from "./direct.js?v=20261218-seat1";

const labels={count:"列车",cars:"车厢"};
const icon=field=>`<svg aria-hidden="true" viewBox="0 0 32 22" width="32" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
  ${field==="count"?'<path d="M2 16V5Q2 3 5 3H19Q23 3 26 8L30 14Q31 17 27 17H4Z"/><path d="M18 3V11H28M6 8H10M12 8H15"/>':
  '<rect x="2" y="4" width="28" height="13" rx="3"/><path d="M7 8V12M13 8V12M19 8V12M25 8V12"/>'}
  <path d="M6 20H12M20 20H26"/></svg>`;

export function fleetEdit(s,line,field,delta,modes,index){
  const d=proposal(s,line);
  d[field]+=delta;
  if(delta<0&&field==="count"&&index!==undefined)d.recall=index;
  const q=quote(s,d,modes);
  if(d.count<1)q.error="每条线至少保留一列车";
  else if(d.cars<1)q.error="没有可拆的加挂车厢";
  else if(d.count>10||d.cars>5)q.error=field==="count"?"每线最多 10 列":"每列最多 5 节";
  else if(delta>0&&field==="count"&&(s.mode==="extreme"&&!s.fleet||
      s.mode==="challenge"&&s.level===8&&!s.legacy&&s.lines.reduce((n,l)=>n+l.count,0)>=5))q.error="本局列车额度不足";
  else if(s.mode!=="sandbox"&&q.cars>s.cars)q.error=`统一编组需要 ${q.cars} 节，库存 ${s.cars} 节`;
  const change=(field==="count"?"1 列":"")+(q.cars?(field==="count"?" + ":"")+Math.abs(q.cars)+" 节":"");
  const price=delta>0&&s.mode!=="sandbox"?" · "+q.cost+" 资金":"";
  const verb=delta<0?"收回":field==="count"&&!s.fleet&&s.mode!=="sandbox"?"购入":"分配";
  return {d,q,text:line.id+" 号线 · "+(q.error||verb+" "+change+price)};
}

export function depotMarkup(){
  return `<div class="mc-depot" aria-label="车辆段">${Object.keys(labels).map(k=>
    `<button type="button" data-stock="${k}" aria-label="${labels[k]}，拖到线路分配">${icon(k)}<span>${labels[k]}</span><b></b></button>`).join("")}</div>`;
}

export function syncDepot(stage,ui){
  const s=ui.s,closed=!!(s.end||ui.draft||ui.placing||ui.river);
  for(const tile of stage.querySelectorAll("[data-stock]")){
    const train=tile.dataset.stock==="count";
    tile.querySelector("b").textContent=s.mode==="sandbox"?"∞":train?s.fleet:s.cars;
    tile.disabled=closed;
  }
  // Keep a return handle before dispatch. Once the train itself can be
  // grabbed, only the selected line needs extra controls on the map.
  const running=new Set(s.trains.map(t=>t.line));
  const box=stage.querySelector(".mc-allocated");
  const html=closed?"":s.lines.filter(l=>(l.cars>1||l.count>1)&&(!running.has(l.id)||ui.selected===l.id)).map(l=>
    `<div hidden data-assigned="${l.id}" style="--route:${ink(l.color)}">${Object.keys(labels).filter(k=>l[k]>1).map(k=>
      `<button type="button" data-recall="${k}" aria-label="${l.id} 号线${labels[k]}，拖回车辆段">${icon(k)}${k==="count"?l.count:"+"+(l.cars-1)}</button>`).join("")}</div>`).join("");
  if(box._content!==html){box.innerHTML=html;box._content=html;}
}

export function depotControls(canvas,ui,map,act){
  const stage=canvas.closest(".mc-stage"),dock=stage.querySelector(".mc-depot");
  const hint=stage.querySelector(".mc-hint"),ghost=document.createElement("div");
  ghost.className="mc-vehicle";ghost.hidden=true;stage.append(ghost);
  let drag;
  const contains=(box,e)=>{
    const r=box.getBoundingClientRect();
    return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;
  };
  function clear(){
    drag=null;ui.haul=null;ghost.hidden=true;hint.hidden=true;
    stage.removeAttribute("data-haul");dock.removeAttribute("data-drop");
  }
  function show(e,field,line,delta,canDrop,index){
    const plan=canDrop&&line?fleetEdit(ui.s,line,field,delta,ui.library.modes,index):null;
    ui.haul={id:line?.id,error:plan?.q.error};
    const color=plan?.q.error?"#bf372a":line?ink(line.color):"#007769";
    hint.hidden=false;hint.style.borderColor=color;
    hint.textContent=plan?.text||(delta>0?"把"+labels[field]+"拖到彩色线路上":"拖回底部车辆段 · 松手回收"+labels[field]);
    stage.dataset.haul=delta>0?"add":"return";
    dock.dataset.drop=delta<0&&canDrop?field:"";
    ghost.hidden=false;
    ghost.style.cssText=`left:${e.clientX}px;top:${e.clientY}px;color:${color}`;
    if(ghost.dataset.field!==field){ghost.dataset.field=field;ghost.innerHTML=icon(field);}
    return plan;
  }
  function move(e){
    if(!drag||e.pointerId!==drag.id)return;
    if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
    drag.moved=true;
    const {field,source}=drag;
    const onMap=contains(canvas,e),p=map.world(e.clientX,e.clientY);
    const hit=source||!onMap?null:hitTrack(ui.s,p,map.scale(),ui.selected,25);
    const line=source?ui.s.lines.find(l=>l.id===source):hit?.line;
    return show(e,field,line,source?-1:1,source?contains(dock,e):!!line);
  }
  function down(e){
    if(drag&&e.pointerId!==drag.id){clear();e.stopPropagation();return;}
    const button=e.target.closest("[data-stock],[data-recall]");
    if(!button||button.disabled||e.button!==0||ui.s.end||ui.pendingLine||ui.stroke||!e.isPrimary)return;
    e.preventDefault();act("touch");act("undock");
    const field=button.dataset.stock||button.dataset.recall;
    const source=Number(button.closest("[data-assigned]")?.dataset.assigned||0);
    drag={field,source,id:e.pointerId,x:e.clientX,y:e.clientY};
    stage.setPointerCapture(e.pointerId);
  }
  function up(e){
    if(!drag||e.pointerId!==drag.id)return;
    const plan=move(e),{field,source,moved}=drag;
    clear();
    if(plan)act("direct",plan);
    else if(!moved)act("tip",source?"按住车辆图标，拖回底部车辆段":"按住"+labels[field]+"拖到线路上，拖回底部可回收");
  }
  function cancel(e){if(drag&&e.pointerId===drag.id)clear();}
  const handlers={pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,lostpointercapture:cancel};
  for(const [name,fn] of Object.entries(handlers))stage.addEventListener(name,fn,true);
  return {
    clear,
    // A track itself can be returned to either slot. A grabbed rolling vehicle
    // identifies its own type and, for the locomotive, its dispatch index.
    back(e,hit){
      if(!hit||hit.node!==undefined)return null;
      const over=contains(dock,e);
      if(!over&&!hit.vehicle)return null;
      const field=hit.vehicle?.field||(contains(dock.lastElementChild,e)?"cars":"count");
      const line=ui.s.lines.find(l=>l.id===hit.line.id);
      return show(e,field,line,-1,over,hit.vehicle?.index);
    },
    destroy(){for(const [name,fn] of Object.entries(handlers))stage.removeEventListener(name,fn,true);}
  };
}
