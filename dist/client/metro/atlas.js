import {ink,pairs,curve} from "./plan.js?v=20261218-town1";

// All navigation uses the planning camera, including its quarter turn in portrait.
export function camera(size,portrait,extent,zoom,x,y){
  const {w,h}=size,mw=portrait?660:1000,mh=portrait?1000:660;
  const base=Math.min(w/mw,h/mh)/extent;
  const scale=base*zoom;
  const project=p=>portrait?[330-p.y,p.x-500]:[p.x-500,p.y-330];
  const locate=(u,v)=>portrait?{x:500+v,y:330-u}:{x:500+u,y:330+v};
  const bounds=[mw*extent,mh*extent];
  function viewport(offset,length,span){
    const start=(-length/2-offset)/scale+span/2;
    return [Math.max(0,start),Math.min(span,start+length/scale)];
  }
  return {mw,mh,base,scale,project,locate,bounds,
    box:[viewport(x,w,bounds[0]),viewport(y,h,bounds[1])]};
}

const glyph=path=>`<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
const find=glyph('<circle cx="10" cy="10" r="6.8"/><path d="M15 15l6 6"/>');
const fold=glyph('<path d="M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2ZM9 3v15M15 6v15"/>');
export const navigatorMarkup=`<div class="mc-atlas-nav">
  <svg class="mc-mini" role="img" aria-label="全城小地图，点按或拖动定位" hidden></svg>
  <div><button data-m="locate" aria-label="查找站点和线路">${find}查找</button>
  <button data-m="mini" aria-label="切换小地图">${fold}</button></div></div>`;

export function navigation(canvas,ui){
  const panel=canvas.parentElement.querySelector(".mc-atlas-nav");
  const svg=panel.querySelector(".mc-mini"),toggle=panel.querySelector('[data-m="mini"]');
  let cam,version,view,drag,expanded,previous;
  toggle.setAttribute("aria-expanded","false");
  function draw(s,w,h,portrait){
    const span=s.extent||1;
    if(!previous||previous.x!==ui.x||previous.y!==ui.y||previous.zoom!==ui.zoom||
       previous.w!==w||previous.h!==h||previous.span!==span){
      previous={x:ui.x,y:ui.y,zoom:ui.zoom,w,h,span};
      cam=camera({w,h},portrait,span,ui.zoom,ui.x,ui.y);
    }
    const open=expanded??(s.places.length>=20&&w>=600&&h>=440);
    if(svg.hasAttribute("hidden")===open){
      svg.toggleAttribute("hidden",!open);
      toggle.setAttribute("aria-expanded",String(open));
    }
    if(!open)return;
    const {bounds:[width,height],project,box:[[x,r],[y,b]]}=cam;
    const key=[s.run,s.version,s.places.length,portrait,span,ui.stop,ui.highlight].join("/");
    if(key!==version){
      version=key;view=null;
      svg.setAttribute("viewBox",`0 0 ${width} ${height}`);
      svg.style.aspectRatio=width+" / "+height;
      svg.classList.toggle("upright",portrait);
      const xy=p=>{const [u,v]=project(p);return Math.round(u+width/2)+","+Math.round(v+height/2);};
      const water=s.water.map(poly=>`<polygon fill="#8bcbd9" points="${poly.map(([x,y])=>xy({x,y})).join(" ")}"/>`).join("");
      const rail=s.lines.map(l=>{
        const d=pairs(l).map(([a,b])=>"M"+curve(s,l,a,b).samples.filter((_,i)=>i%5===0).map(xy).join(" ")).join("");
        return `<path fill="none" d="${d}" stroke="${ink(l.color||l.id)}" stroke-width="${(l.id===ui.highlight?20:9)*span}"/>`;
      }).join("");
      const stops=s.places.map((p,i)=>{
        const [cx,cy]=xy(p).split(",");
        const hot=i===ui.stop||i===s.growth?.latest&&!p.built;
        return `<circle cx="${cx}" cy="${cy}" r="${(hot?24:p.hub?12:7)*span}" fill="${hot?"#ef8033":p.built?"#173752":"#87a0a5"}" stroke="white" stroke-width="${3*span}"/>`;
      }).join("");
      svg.innerHTML=water+rail+stops+`<path fill="#15355155" fill-rule="evenodd"/><rect fill="none" stroke="#007267" stroke-width="${14*span}"/>`;
    }
    const stamp=[x,r,y,b].join("/");
    if(view===stamp)return;
    view=stamp;
    const rect=svg.lastElementChild;
    rect.previousElementSibling.setAttribute("d",`M0 0H${width}V${height}H0Z M${x} ${y}H${r}V${b}H${x}Z`);
    for(const [key,v] of Object.entries({x,y,width:r-x,height:b-y}))rect.setAttribute(key,v);
  }
  function center(p,zoom){
    const [u,v]=cam.project(p);
    ui.zoom=Math.max(.8,Math.min(4*(ui.s.extent||1),zoom));
    ui.x=-u*cam.base*ui.zoom;
    ui.y=-v*cam.base*ui.zoom;
  }
  function focus(p){
    center(p,Math.max(ui.zoom,1.05/cam.base));
  }
  function fit(points){
    const coords=points.map(cam.project);
    const range=i=>[Math.min(...coords.map(p=>p[i])),Math.max(...coords.map(p=>p[i]))];
    const [x,r]=range(0),[y,b]=range(1);
    center(cam.locate((x+r)/2,(y+b)/2),Math.min(canvas.clientWidth*.72/(r-x||1),canvas.clientHeight*.66/(b-y||1))/cam.base);
  }
  function pan(e){
    const rect=svg.getBoundingClientRect(),[w,h]=cam.bounds;
    const clamp=t=>Math.min(1,Math.max(0,t))-.5;
    center(cam.locate(w*clamp((e.clientX-rect.left)/rect.width),h*clamp((e.clientY-rect.top)/rect.height)),Math.max(ui.zoom,2));
  }
  svg.onpointerdown=e=>{
    if(e.button||drag!=null||!cam)return;
    e.preventDefault();drag=e.pointerId;
    svg.setPointerCapture(drag);pan(e);
  };
  svg.onpointermove=e=>{if(e.pointerId===drag)pan(e);};
  svg.onpointercancel=svg.onpointerup=svg.onlostpointercapture=e=>{if(e.pointerId===drag)drag=null;};
  return {draw,focus,fit,get open(){return !svg.hasAttribute('hidden');},toggle(){expanded=svg.hasAttribute("hidden");}};
}

export function matches(s,query){
  const q=query.trim().toLowerCase();
  const lines=s.lines.filter(l=>`${l.id}号线 ${l.name} ${l.mode}`.toLowerCase().includes(q));
  const stops=s.places.map((p,i)=>({p,i})).filter(({p})=>p.name.toLowerCase().includes(q));
  lines.sort((a,b)=>Number(b.id===+q)-Number(a.id===+q));
  stops.sort((a,b)=>Number(b.p.name===q)-Number(a.p.name===q)||s.info.waiting[b.i]/b.p.cap-s.info.waiting[a.i]/a.p.cap);
  return {lines,stops};
}

export function finder(s,button){
  const busy=matches(s,"").stops[0];
  const latest=s.growth?.latest??s.places.length-1;
  return `<input class="mc-query" type="search" placeholder="输入站名、线路名或编号" aria-label="查找站点和线路" autocomplete="off">
    <div class="mc-shortcuts">${button("jump:"+latest,"最新街区")}${button("jump:"+busy.i,"候车压力最高")}${button("whole","全城")}</div>
    <div class="mc-results"></div>`;
}
export function results(s,query,button,escape){
  const {stops,lines}=matches(s,query);
  const stations=stops.map(({p,i})=>button("jump:"+i,`<span>${escape(p.name)}${p.hub?" ⇄":""}</span><small>${s.info.waiting[i]} 人</small>`,"row")).join("");
  const routes=lines.map(l=>button("route:"+l.id,`<i style="background:${ink(l.color||l.id)}"></i>${l.id} 号线 ${escape(l.name||l.mode)}<small>${l.stops.length} 站</small>`,"row")).join("");
  if(!stations&&!routes)return "<p>没有匹配的站点或线路</p>";
  const a=stations?`<section><h3>站点 · ${stops.length}</h3>${stations}</section>`:"";
  const b=routes?`<section><h3>线路 · ${lines.length}</h3>${routes}</section>`:"";
  return /^\d/.test(query.trim())?b+a:a+b;
}
