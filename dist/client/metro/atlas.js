import {ink,pairs,curve} from "./plan.js?v=20261219-geo1";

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
const train=glyph('<rect x="4" y="3" width="16" height="15" rx="4"/><path d="M4 11h16M12 4v7M8 14h.2M16 14h.2M8 18l-3 3m11-3 3 3"/>');
export const navigatorMarkup=`<div class="mc-atlas-nav">
  <svg class="mc-mini" role="img" aria-label="全城小地图，点按或拖动定位" hidden></svg>
  <section class="mc-train-size" hidden>
    <label>列车大小 <output></output><input type="range" min="50" max="150" step="5" aria-label="列车大小"></label>
    <div><button data-size="65">紧凑</button><button data-size="100">默认</button><button data-size="130">放大</button></div>
  </section>
  <div><button type="button" aria-label="调整列车大小" aria-expanded="false" data-size-toggle>${train}车身</button>
  <button data-m="locate" aria-label="查找站点和线路">${find}查找</button>
  <button data-m="mini" aria-label="切换小地图">${fold}</button></div></div>`;

// Keep a native range control alive across simulation snapshots. The size is
// a local view preference, never an input to the simulation or city save.
export function trainSizeControl(root,ui,persist){
  const toggle=root.querySelector("[data-size-toggle]");
  const panel=root.querySelector(".mc-train-size");
  const range=panel.querySelector("input"),output=panel.querySelector("output");
  const presets=panel.querySelectorAll("[data-size]");
  function update(value){
    range.value=value;
    ui.trainSize=range.valueAsNumber;
    output.value=ui.trainSize+"%";
    range.setAttribute("aria-valuetext",output.value);
    for(const b of presets)b.setAttribute("aria-pressed",String(+b.dataset.size===ui.trainSize));
  }
  function open(show){
    ui.sizing=show;panel.hidden=!show;
    toggle.setAttribute("aria-expanded",String(show));
  }
  update(ui.trainSize);
  toggle.onclick=()=>open(panel.hidden);
  range.oninput=()=>update(range.value);
  range.onchange=()=>persist(ui.trainSize);
  for(const b of presets)b.onclick=()=>{update(b.dataset.size);persist(ui.trainSize);};
  // Let neighboring buttons receive their click before the toolbar collapses.
  root.addEventListener("click",e=>{
    if(ui.sizing&&!panel.contains(e.target)&&!toggle.contains(e.target))open(false);
  });
  root.onpointerdown=e=>{
    if(ui.sizing&&e.target.matches("canvas"))open(false);
  };
  root.onkeydown=e=>{
    if(e.key==="Escape"&&ui.sizing){
      open(false);toggle.focus();e.stopPropagation();
    }
  };
}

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
      const terrain=(s.islands||[]).map(poly=>`<polygon fill="#dcebd2" points="${poly.map(([x,y])=>xy({x,y})).join(" ")}"/>`).join("");
      const hills=(s.hills||[]).map(([x,y,r])=>{
        const [cx,cy]=xy({x,y}).split(",");
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#93bd8a"/>`;
      }).join("");
      const rail=s.lines.map(l=>{
        const d=pairs(l).map(([a,b])=>"M"+curve(s,l,a,b).samples.filter((_,i)=>i%5===0).map(xy).join(" ")).join("");
        return `<path fill="none" d="${d}" stroke="${ink(l.color||l.id)}" stroke-width="${(l.id===ui.highlight?20:9)*span}"/>`;
      }).join("");
      const stops=s.places.map((p,i)=>{
        const [cx,cy]=xy(p).split(",");
        const hot=i===ui.stop||i===s.growth?.latest&&!p.built;
        return `<circle cx="${cx}" cy="${cy}" r="${(hot?24:p.hub?12:7)*span}" fill="${hot?"#ef8033":p.built?"#173752":"#87a0a5"}" stroke="white" stroke-width="${3*span}"/>`;
      }).join("");
      const north=s.geography?`<g transform="translate(${64*span} ${64*span}) scale(${span})">
        <circle r="48" fill="#ffffffed"/><text y="23" fill="#15483e" text-anchor="middle" font-size="60" font-weight="700">${portrait?"→":"↑"}</text>
        <title>正北</title></g>`:"";
      svg.innerHTML=hills+water+terrain+rail+stops+north+`<path fill="#15355155" fill-rule="evenodd"/><rect fill="none" stroke="#007267" stroke-width="${14*span}"/>`;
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
    center(p,Math.max(ui.zoom,(p===ui.poi?1.6:1.05)/cam.base));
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
  return `<input class="mc-query" type="search" placeholder="${s.nearby?'输入站名、线路或周边地名':'输入站名、线路名或编号'}" aria-label="查找站点和线路" autocomplete="off">
    <div class="mc-shortcuts">${button("jump:"+latest,"最新街区")}${button("jump:"+busy.i,"候车压力最高")}${button("whole","全城")}</div>
    <div class="mc-results"></div>`;
}
export function results(s,query,button,escape){
  const {stops,lines}=matches(s,query);
  const stations=stops.map(({p,i})=>button("jump:"+i,`<span>${escape(p.name)}${p.hub?" ⇄":""}</span><small>${s.info.waiting[i]} 人</small>`,"row")).join("");
  const routes=lines.map(l=>button("route:"+l.id,`<i style="background:${ink(l.color||l.id)}"></i>${l.id} 号线 ${escape(l.name||l.mode)}<small>${l.stops.length} 站</small>`,"row")).join("");
  const q=query.trim();
  const nearby=(s.nearby||[]).filter(([name])=>name.includes(q));
  nearby.sort(([a],[b])=>Number(b===q)-Number(a===q));
  const local=nearby.length?`<section><h3>周边地名 · ${nearby.length} 处</h3>${nearby.map(([name])=>
    button("poi:"+name,`<span>${escape(name)}</span><small>地图定位</small>`,"row")).join("")}</section>`:"";
  if(!stations&&!routes&&!local)return "<p>没有匹配的站点或线路</p>";
  const a=stations?`<section><h3>站点 · ${stops.length}</h3>${stations}</section>`:"";
  const b=routes?`<section><h3>线路 · ${lines.length}</h3>${routes}</section>`:"";
  return (/^\d/.test(q)?b+a:a+b)+local;
}
