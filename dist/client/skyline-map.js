/* The street atlas has no animation loop. Drawing and picking share a projection
   in CSS pixels, including after a device rotates or its pixel ratio changes. */
const skyDistrictRoofHeights = [.16,.10,.19];
// The roof ornament and its enlarged discovery card share the same silhouette.
function skyRoofStoryArt(ctx,id,x,y,size){
  if(!["cat","pigeon","cloud"].includes(id))return;
  ctx.save();ctx.translate(x,y);ctx.scale(size/60,size/60);
  ctx.lineJoin="round";ctx.lineCap="round";
  const shape=(points,color)=>{
    ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(...points[0]);
    for(const p of points.slice(1))ctx.lineTo(...p);
    ctx.closePath();ctx.fill();
  };
  const oval=(x,y,w,h,color,angle=0)=>{
    ctx.fillStyle=color;ctx.beginPath();ctx.ellipse(x,y,w,h,angle,0,Math.PI*2);ctx.fill();
  };
  if(id==="cat"){
    ctx.strokeStyle="#92552d";ctx.lineWidth=7;ctx.beginPath();ctx.moveTo(-4,9);ctx.bezierCurveTo(-25,19,-27,2,-21,-4);ctx.stroke();
    oval(0,5,13,15,"#c8793c");oval(5,7,7,10,"#f2c283");
    shape([[-12,-8],[-13,-26],[-1,-18],[8,-19],[16,-26],[16,-8]],"#c8793c");
    oval(2,-10,15,12,"#d68a48");shape([[-10,-21],[-4,-17],[-9,-15]],"#efb499");shape([[12,-21],[12,-15],[7,-17]],"#efb499");
    oval(-3,-10,1.6,2,"#493b34");oval(9,-10,1.6,2,"#493b34");oval(3,-5,2,1.5,"#825046");
    oval(-5,17,6,3,"#e2a563");oval(9,17,6,3,"#e2a563");
  }else if(id==="pigeon"){
    shape([[-6,7],[-27,11],[-21,1],[-7,-2]],"#586b80");oval(0,4,17,10,"#90a7b4",-.24);
    oval(9,-6,7,12,"#678f88",.09);oval(12,-14,8,8,"#8da6b1");
    shape([[18,-16],[27,-13],[18,-11]],"#b78058");oval(14,-16,1.8,1.8,"#374552");
    shape([[-15,6],[-5,-3],[8,-1],[3,6],[-11,9]],"#617b90");
    ctx.strokeStyle="#a96752";ctx.lineWidth=2.3;for(const i of [-3,6]){ctx.beginPath();ctx.moveTo(i,13);ctx.lineTo(i-1,18);ctx.lineTo(i+3,18);ctx.stroke();}
  }else{
    ctx.strokeStyle="#856a50";ctx.lineWidth=2.6;ctx.beginPath();ctx.moveTo(1,17);ctx.lineTo(1,-12);ctx.stroke();
    shape([[-8,18],[3,15],[10,19],[-2,22]],"#bd8a57");
    oval(-9,-4,12,7,"#a6c3c9");oval(8,-7,13,8,"#a6c3c9");
    oval(0,-12,11,10,"#f7edd5");oval(-12,-6,9,6,"#fbf3db");oval(12,-7,10,6,"#e5ebdc");
    ctx.strokeStyle="#79a6b4";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-12,3);ctx.lineTo(-14,8);ctx.moveTo(13,2);ctx.lineTo(11,8);ctx.stroke();
  }
  ctx.restore();
}
function skyDistrictLayout(width, height, plots, area="original") {
  plots = plots.filter(plot=>Number.isInteger(plot.site) && plot.site>=0 && plot.site<skyDistrictRoofHeights.length);
  if (width<24 || height<24 || !plots.length) return null;
  const narrow = width / height < 1.26;
  const validSlot = slot => Number.isInteger(slot) && slot>=0 && slot<8;
  const street = area==="street" || plots.some(plot=>validSlot(plot.stableSlot));
  const small = !street && area!=="expansion";
  const seats = street && narrow
    ? [[-1,1],[1,1],[0,2],[-1,3],[1,3],[0,4],[-1,5],[1,5]]
    : narrow
    ? [[0,0],[-1,1],[1,1],[0,2],[-1,3],[1,3],[0,4],[-1,5],[1,5]]
    : small ? [[-1,1],[1,1],[0,2]]
      : [[-2,0],[0,0],[2,0],[-1,1],[1,1],[-2,2],[0,2],[2,2],[1,3]];
  const capacity = street ? 8 : seats.length;
  const sites = seats.slice(0,small?3:capacity).map(([column,row])=>({column,row,u:(row+column)/2,v:(row-column)/2}));
  const cells = plots.slice(0, sites.length).map((plot,i) => {
    const lot = Number(plot.lot??String(plot.id).match(/^lot-(\d+)$/)?.[1]);
    let seat = i;
    if (street) {
      // The first three addresses are the original contracts. A sale sign
      // occupies the address it quotes, so buying never moves the foundation.
      if (validSlot(plot.stableSlot)) seat=plot.stableSlot;
      else if (Number.isSafeInteger(lot) && lot>0) seat=((lot-1)%8+3)%8;
      else if (/^plot-[012]$/.test(plot.id)) seat=plot.site;
    } else if (!small) {
      if (plot.state==="buy" || plot.id==="map-buy") seat=8;
      else if (Number.isSafeInteger(lot) && lot>0) seat=(lot-1)%8;
    }
    return {...sites[seat],plot};
  });
  const minX = Math.min(...sites.map(c=>c.column))-1.06;
  const maxX = Math.max(...sites.map(c=>c.column))+1.06;
  const minRow = Math.min(...sites.map(c=>c.row)), maxRow = Math.max(...sites.map(c=>c.row));
  const slope = narrow ? .55 : .46;
  const headroom = small?1.22:1.26;
  const top = minRow*slope-headroom-.23, bottom = (maxRow+1.3)*slope+.09;
  // Keep a newly opened, one-parcel district at neighborhood scale.
  const scale = Math.min((width-18)/Math.max(narrow?3.7:4.9,maxX-minX+.14),
                         (height-20)/Math.max(2.35,bottom-top+.14),165);
  const ox = width/2 - (minX+maxX)*scale/2, oy = height/2 - (top+bottom)*scale/2;
  const at = (u,v,z=0)=>[ox+(u-v)*scale,oy+(u+v)*scale*slope-z*scale];
  return {cells,sites,scale,slope,at,width,height,ox,oy,narrow,street};
}

function skyDistrictBuildingHeight(p) {
  if(p.state!=="built" || !(p.height>0))return p.state==="buy"?.35:.24;
  const body = Math.min(1.05,.22+Math.sqrt(p.height)*.16);
  return body+skyDistrictRoofHeights[p.site];
}

function skyDistrictHull(points) {
  const sorted = points.slice().sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  function half(list) {
    const out=[];
    for(const point of list){
      while(out.length>1 && cross(out[out.length-2],out[out.length-1],point)<=0)out.pop();
      out.push(point);
    }
    out.pop();return out;
  }
  return half(sorted).concat(half(sorted.reverse()));
}

function skyDistrictInside(points,x,y) {
  let hit=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const a=points[i],b=points[j];
    if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])hit=!hit;
  }
  return hit;
}

function skyDistrictHit(spots,x,y) {
  let front=null;
  for(const spot of spots){
    if(Math.hypot(x-spot.x,y-spot.y)<12)return spot.id;
    if((!front || spot.depth>=front.depth) && skyDistrictInside(spot.hull,x,y))front=spot;
  }
  return front?.id??null;
}

function skyDistrictMap(canvas,options) {
  const W=canvas.clientWidth,H=canvas.clientHeight;
  const layout=skyDistrictLayout(W,H,options.plots,options.area);
  if(!layout)return [];
  const {cells,sites,scale:s,at}=layout,ctx=canvas.getContext("2d");
  const labelWidths=new Map();
  for(const pin of canvas.parentElement?.querySelectorAll(".sky-map-spot[data-map-id]")||[]){
    labelWidths.set(pin.dataset.mapId,Math.ceil(pin.getBoundingClientRect().width));
  }
  const segment=layout.street && Number.isSafeInteger(options.segment) && options.segment>=0 ? options.segment : 0;
  const ms=options.sceneMs||0,season=Math.floor(ms/480000)%4,second=(ms/1000)%120;
  const glow={amber:"#ffcf74",aqua:"#aff9d9",rose:"#ffc2ce"};
  const ratio=Math.min(2,window.devicePixelRatio||1);
  const pw=Math.round(W*ratio),ph=Math.round(H*ratio);
  if(canvas.width!==pw || canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
  ctx.setTransform(pw/W,0,0,ph/H,0,0);
  ctx.lineCap="round";ctx.lineJoin="round";

  function poly(points,fill,outline,lineWidth=1){
    ctx.beginPath();ctx.moveTo(...points[0]);for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);ctx.closePath();
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    if(outline){ctx.strokeStyle=outline;ctx.lineWidth=lineWidth;ctx.stroke();}
  }
  function line(points,color,w=1){
    ctx.beginPath();ctx.moveTo(...points[0]);for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
    ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke();
  }
  const shape=(points,color,edge,w)=>poly(points.map(p=>at(...p)),color,edge,w);
  const rod=(a,b,color,w=1)=>line([at(...a),at(...b)],color,w);
  function quad(u,v,du,dv,z=0){
    return [at(u-du/2,v-dv/2,z),at(u+du/2,v-dv/2,z),at(u+du/2,v+dv/2,z),at(u-du/2,v+dv/2,z)];
  }
  const tile=(u,v,w,d,z,color,edge,lw)=>poly(quad(u,v,w,d,z),color,edge,lw);
  function box(u,v,w,d,z,h,top,left,right){
    const b=quad(u,v,w,d,z),t=quad(u,v,w,d,z+h);
    poly([b[3],b[2],t[2],t[3]],left);
    poly([b[2],b[1],t[1],t[2]],right);
    poly(t,top);
  }
  function oval(u,v,z,rx,ry,color){
    const [x,y]=at(u,v,z);ctx.fillStyle=color;ctx.beginPath();
    ctx.ellipse(x,y,s*rx,s*ry,0,0,Math.PI*2);ctx.fill();
  }
  function hash(a,b,salt=0){
    let n=Math.imul(a+172,374761393)+Math.imul(b-97,668265263)+salt+Math.imul(segment,486187739);
    n=Math.imul(n^(n>>>13),1274126177);
    return ((n^(n>>>16))>>>0)/4294967296;
  }
  const actors=[];
  const actor=(depth,paint)=>actors.push({depth,paint});
  const shade="#445c563a", ink="#465b58";
  const thin=Math.max(.65,s*.0068);
  const minU=Math.min(...sites.map(c=>c.u)),minV=Math.min(...sites.map(c=>c.v));
  const maxU=Math.max(...sites.map(c=>c.u)),maxV=Math.max(...sites.map(c=>c.v));
  const bank=minV-.65,farBank=bank-1.2;
  // Inverse-project the four viewport corners. Only visible context is painted,
  // even on a very wide desktop monitor.
  const inv=(x,y)=>{const a=(x-layout.ox)/s,b=(y-layout.oy)/(s*layout.slope);return [(a+b)/2,(b-a)/2];};
  const corners=[[0,0],[0,H],[W,0],[W,H]].map(([x,y])=>inv(x,y));
  const u0=Math.floor(Math.min(...corners.map(p=>p[0])))-2,u1=Math.ceil(Math.max(...corners.map(p=>p[0])))+2;
  const v0=Math.floor(Math.min(...corners.map(p=>p[1])))-2,v1=Math.ceil(Math.max(...corners.map(p=>p[1])))+2;
  const cover=(a,b,c,d,color,z=0)=>shape([[a,b,z],[c,b,z],[c,d,z],[a,d,z]],color);
  const landscape=ctx.createLinearGradient(0,0,W,H);
  landscape.addColorStop(0,"#c8d3af");landscape.addColorStop(.55,"#dce2bc");landscape.addColorStop(1,"#c5d3aa");
  ctx.fillStyle=landscape;ctx.fillRect(0,0,W,H);
  cover(u0,v0,u1,farBank,"#c3d4b9");
  const water=ctx.createLinearGradient(0,0,W,H*.85);
  water.addColorStop(0,"#acd9d3");water.addColorStop(.45,"#83bfb9");water.addColorStop(1,"#6eaaa9");
  cover(u0,farBank,u1,bank,water);
  for(let u=u0;u<u1;u++){
    for(let k=0;k<17;k++){
      const v=farBank+.06+hash(u,k,42)*1.08, x=u+hash(k,u,7);
      const p=at(x,v),len=s*(.023+hash(u,k,58)*.115);
      line([[p[0]-len,p[1]],[p[0]+len,p[1]-(k%3)*.35]],k%3?"#def0d975":"#538f9166",thin);
    }
  }
  cover(u0,bank-.014,u1,bank+.11,"#ebdfbd");
  cover(u0,bank-.037,u1,bank-.014,"#859f91");
  cover(u0,farBank-.07,u1,farBank,"#aabca5");
  for(let u=u0;u<u1;u+=.29)rod([u,bank],[u,bank+.09],"#b7ad91",thin*.8);

  function tree(u,v,size,variant=0) {
    const z=size*.75,cx=at(u,v,z),r=size*s;
    const palettes=[["#447e67","#75a576","#9bbb83"],["#58896d","#89ad77","#adbf87"],
                    ["#4a7968","#65997a","#91b388"],["#709168","#a1b77c","#c0ca91"]];
    const autumn=[["#8f8659","#b0a36c","#d1b578"],["#997a56","#bb9865","#d6ac77"]];
    const winter=[["#789388","#9baea0","#c6d3bc"],["#648c81","#93a99b","#bdcbb6"]];
    const [dark,mid,light]=season===2?autumn[variant%2]:season===3?winter[variant%2]:palettes[(variant+(season===1?2:0))%4];
    oval(u+.06,v+.035,0,size*.65,size*.18,shade);
    rod([u,v,.012],[u,v,z+.03],"#725f48",Math.max(1.4,r*.105));
    rod([u,v,z*.55],[u-.05,v-.025,z*.86],"#816b51",Math.max(1,r*.058));
    const [x,y]=cx;
    function leaf(dx,dy,rx,ry,color){
      ctx.beginPath();ctx.ellipse(x+dx*r,y+dy*r,rx*r,ry*r,-.16,0,Math.PI*2);
      ctx.fillStyle=color;ctx.fill();
    }
    leaf(.02,-.16,.47,.54,dark);leaf(-.19,-.25,.34,.39,mid);
    leaf(.14,-.37,.33,.35,mid);leaf(-.1,-.53,.32,.31,light);
    leaf(-.24,-.39,.23,.24,light);leaf(.15,-.47,.17,.18,"#d6dc9c47");
  }
  function lamp(u,v){
    const h=.175;
    box(u,v,.035,.035,0,.012,"#a9ae97",ink,ink);
    rod([u,v,.013],[u,v,h],"#526d64",Math.max(1,thin*1.35));
    rod([u,v,h],[u-.026,v,h+.013],"#65766e",thin);
    oval(u-.027,v,h+.012,.018,.006,"#ecce88");
  }
  function bench(u,v){
    box(u,v,.14,.047,.026,.016,"#be9163","#97795c","#87745e");
    box(u,v-.027,.14,.011,.046,.035,"#caa273","#b58e64","#957756");
    for(const dx of [-.046,.046])rod([u+dx,v,0],[u+dx,v,.037],ink,thin*1.4);
  }
  function car(u,v,alongU,color){
    const w=alongU?.162:.072,d=alongU?.072:.162;
    oval(u+.015,v+.018,.002,.107,.027,"#58686144");
    box(u,v,w,d,.012,.022,color,color,"#677671");
    box(u,v,w*.57,d*.72,.034,.022,"#d7d8bb","#9fac9e","#758e8e");
    for(const dir of [-1,1]){
      const a=alongU?u+dir*.049:u+w/2,b=alongU?v+d/2:v+dir*.049;
      oval(a,b,.013,.011,.009,"#505f5c");
    }
  }
  function walker(u,v,color){
    const width=Math.max(1.2,s*.012);
    rod([u-.008,v,.003],[u,v,.043],"#586362",width);
    rod([u+.009,v+.008,.003],[u,v,.043],"#64706a",width);
    rod([u,v,.04],[u,v,.073],color,width*1.65);
    oval(u,v,.086,.013,.014,"#ba936a");
  }
  // Streets, curbs and crosswalks are continuous strips in world coordinates.
  const loU=minU-1,hiU=maxU+1,loV=Math.ceil(bank),hiV=maxV+1;
  for(let u=loU;u<=hiU;u++){
    cover(u-.087-.5,bank+.12,u+.087-.5,hiV+.55,"#e7ddc3");
    cover(u-.06-.5,bank+.12,u+.06-.5,hiV+.55,"#939f99");
  }
  for(let v=loV;v<=hiV+1;v++){
    cover(loU-.58,v-.087-.5,hiU+.55,v+.087-.5,"#e7ddc3");
    cover(loU-.58,v-.06-.5,hiU+.55,v+.06-.5,"#939f99");
  }
  for(let u=loU-1;u<=hiU;u++)for(let v=loV;v<=hiV;v++){
    const a=u+.5,b=v-.5;
    cover(a-.059,b-.085,a+.059,b+.085,"#939f99");
    for(let k=0;k<4;k++) {
      tile(a-.037+k*.025,b+.095,.014,.052,0,"#f3eed8");
      tile(a+.10,b-.037+k*.025,.046,.014,0,"#f3eed8");
    }
    for(const delta of [.23,.64]) {
      rod([a,b+delta],[a,b+delta+.11],"#ede7cd",thin);
      rod([a+delta,b],[a+delta+.115,b],"#ede7cd",thin);
    }
    if(hash(u,v,660)>.77){
      const cu=a+.29,cv=b+.029,col=["#bf745c","#e1bc76","#638c89"][(u+v+90)%3];
      actor(cu+cv,()=>car(cu,cv,true,col));
    }
    if(hash(v,u,191)>.82){
      const pu=a-.08,pv=b+.2;
      actor(pu+pv,()=>walker(pu,pv,"#ba7556"));
    }
  }
  const occupied=new Set(cells.map(c=>c.u+","+c.v));
  for(let u=u0;u<=u1;u++)for(let v=v0;v<=v1;v++){
    if(occupied.has(u+","+v) || (v+.45>farBank && v-.45<bank))continue;
    const [x,y]=at(u,v);
    if(x < -s || x > W+s || y < -s*.35 || y > H+s*.55)continue;
    const park=v>=bank && u>=loU && u<=hiU && v<=hiV;
    tile(u,v,.81,.81,0,park?["#a9c090","#b4c996","#bfce9d"][(u+v+99)%3]:"#c5d2ae");
    if(park){
      tile(u-.055,v,.095,.8,.002,"#ddcfaa");
      const style=Math.floor(hash(u,v,371)*4);
      if(style===0){
        tile(u+.16,v+.035,.36,.32,.004,"#e2d9b7");
        tile(u+.16,v+.035,.275,.227,.007,"#99bcb0","#c4c6a8",thin);
        oval(u+.16,v+.035,.01,.037,.015,"#e5edd2");
        rod([u+.16,v+.035,.01],[u+.16,v+.035,.107],"#edf1df",thin);
      }else if(style===1){
        for(let k=0;k<3;k++)tile(u+.19,v-.14+k*.09,.215,.043,.004,["#99ab7d","#d0ae84","#b7ac7e"][k]);
      }else tile(u+.15,v+.11,.36,.07,.002,"#ddcfaa");
      if((u+v)%2===0){
        tile(u+.18,v+.19,.2,.16,.003,"#99ad81");
        for(let i=0;i<7;i++)oval(u+.11+hash(u,i,8)*.15,v+.135+hash(v,i,6)*.1,.009,.012,.006,i%2?"#d7ae76":"#c68e73");
        actor(u+v+.11,()=>bench(u+.07,v+.04));
      }
    }
    for(let k=0;k<(park?3:4);k++){
      const tu=u+(hash(u,v,73*k)-.5)*.62,tv=v+(hash(v,u,29*k+1)-.5)*.63;
      const size=(park?.19:.16)+hash(v,u,k+91)*.085;
      actor(tu+tv,()=>tree(tu,tv,size,(u+v+k+120)%4));
    }
  }
  // A working riverfront gives the edge of the neighborhood a recognizable scale.
  function barge(u,v,reverse){
    const dir=reverse?-1:1;
    oval(u+.05,v+.055,.003,.39,.085,"#527f8059");
    const hull=[[-.36,-.065],[-.31,-.105],[.24,-.105],[.38,-.03],[.33,.066],[.22,.102],[-.31,.10]];
    shape(hull.map(([a,b])=>[u+a*dir,v+b,.018]),"#527475");
    shape(hull.map(([a,b])=>[u+a*dir,v+b,.041]),"#dfd3a9");
    box(u+.19*dir,v,.16,.143,.042,.081,"#d18063","#f0d6a9","#b6afa0");
    box(u+.21*dir,v+.073,.085,.007,.082,.025,"#6e8f8a","#698c8c","#517a7c");
    for(const [i,c] of ["#ba7961","#819c88","#d6b27d"].entries())box(u+(-.22+i*.12)*dir,v,.098,.137,.04,.044,c,c,"#817d6b");
    const p=at(u-.4*dir,v);
    line([[p[0]-16,p[1]+1],[p[0]-5,p[1]+1]],"#f0ecd2aa",thin);
  }
  // Follow the same quay downriver. Moorings and planting identify a block
  // on return and stay fixed when another parcel in that block is purchased.
  const boatU=minU+.7+(segment%3)*.42;
  barge(boatU,bank-.39,segment%2===1);barge(maxU+1.85,bank-.77,true);
  for(let u=loU;u<=hiU;u++){
    if((u-loU)%2===0){
      box(u+.1,bank-.11,.39,.24,.003,.018,"#b79b74","#9f8a70","#8a816b");
      for(let k=0;k<7;k++)rod([u-.08+k*.055,bank-.22,.022],[u-.08+k*.055,bank+.006,.022],"#dfc59a",thin);
      for(const a of [-.077,.27])box(u+a,bank-.2,.022,.022,0,.065,"#c4ae88","#89775c","#796f5e");
    }
    actor(u+bank+.22,()=>lamp(u,bank+.07));
  }

  function fence(u,v,half,color,frontOnly=false){
    const sides=frontOnly?[[[-half,half],[half,half]],[[half,-half],[half,half]]]:
      [[[-half,-half],[half,-half]],[[-half,-half],[-half,half]]];
    for(const [a,b] of sides){
      for(const z of [.035,.072])rod([u+a[0],v+a[1],z],[u+b[0],v+b[1],z],color,thin*1.15);
      for(let i=0;i<=4;i++){
        const t=i/4,pu=u+a[0]+(b[0]-a[0])*t,pv=v+a[1]+(b[1]-a[1])*t;
        rod([pu,pv,.008],[pu,pv,.092],color,thin*1.65);
      }
    }
  }
  function sign(u,v,buy){
    rod([u,v,.012],[u,v,.23],buy?"#6b7256":"#777d71",thin*2.4);
    const [x,y]=at(u,v,.24),r=s*.073;
    ctx.fillStyle=buy?"#f3c66c":"#849389";ctx.strokeStyle=buy?"#a47f43":"#6f8077";ctx.lineWidth=thin;
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.strokeStyle=buy?"#655333":"#edf1dc";
    if(buy){line([[x-r*.48,y],[x+r*.48,y]],ctx.strokeStyle,thin*1.75);line([[x,y-r*.48],[x,y+r*.48]],ctx.strokeStyle,thin*1.75);}
    else{
      ctx.beginPath();ctx.arc(x,y-r*.08,r*.29,Math.PI,0);ctx.stroke();ctx.fillStyle="#edf1dc";
      ctx.fillRect(x-r*.35,y-r*.04,r*.70,r*.46);
    }
  }
  function lotWorks(c){
    const {u,v,plot:p}=c,locked=p.state==="locked",buy=p.state==="buy";
    const rail=locked?"#849083":buy?"#9b8663":"#ba895f";
    fence(u,v,.33,rail);
    if(locked){
      tile(u,v,.49,.48,.007,"#adbb93");tree(u-.16,v-.1,.19,2);
      box(u-.06,v+.13,.13,.07,.006,.022,"#b9bca0","#a7ad96","#9aab94");
      sign(u+.13,v-.08,false);
    }else if(buy){
      tile(u,v,.49,.48,.009,"#d6c59b");
      for(const a of [-.225,.225])for(const b of [-.225,.225]){
        rod([u+a,v+b,0],[u+a,v+b,.09],"#a98958",thin*1.7);
        rod([u+a,v+b,.07],[u+a,v+b,.09],"#faf0bf",thin*1.8);
      }
      ctx.setLineDash([s*.035,s*.027]);poly(quad(u,v,.45,.45,.068),null,"#f7e6a2",thin);ctx.setLineDash([]);
      if([0,1,2].includes(p.previewSite)){
        const h=[.25,.38,.28][p.previewSite],w=.37,d=.32;
        ctx.setLineDash([s*.034,s*.021]);
        poly(quad(u,v,w,d,h),"#edf0ce44","#577e74",thin);
        const feet=quad(u,v,w,d,.018),top=quad(u,v,w,d,h);
        for(let i=0;i<4;i++)line([feet[i],top[i]],"#658b80",thin);
        if(p.previewSite===0){
          for(const dx of [-w/2,w/2])line([at(u+dx,v-d/2,h),at(u+dx,v,h+.11),at(u+dx,v+d/2,h)],"#5b8477",thin);
          rod([u-w/2,v,h+.11],[u+w/2,v,h+.11],"#5b8477",thin);
        }else{
          poly(quad(u,v,w*.76,d*.76,h+.067),null,"#658b80",thin);
          if(p.previewSite===2)rod([u,v,h+.066],[u,v,h+.154],"#658b80",thin);
        }
        ctx.setLineDash([]);sign(u-.23,v+.14,true);
      }else sign(u+.025,v-.055,true);
    }else{
      box(u,v,.49,.44,.009,.023,"#b8b6a2","#9c9b89","#929885");
      for(const a of [-.2,0,.2])for(const b of [-.17,.17]){
        box(u+a,v+b,.047,.047,.03,.055,"#acb2a2","#8d988e","#7b897f");
        rod([u+a,v+b,.081],[u+a,v+b,.121],"#8d7154",thin);
      }
      for(let i=0;i<3;i++)box(u-.22,v+.2+i*.022,.17,.019,.018,.029,"#c69b66","#ad8859","#9d8056");
      box(u+.20,v-.19,.12,.07,.015,.058,"#dca75e","#bd8a50","#947a53");
    }
    fence(u,v,.33,rail,true);
  }

  function roofTile(u,v,w,d,z){
    const a=u-w/2,b=u+w/2,c=v-d/2,e=v+d/2,h=.133;
    shape([[a,c,z],[b,c,z],[b,v,z+h],[a,v,z+h]],"#c68166");
    shape([[a,e,z],[b,e,z],[b,v,z+h],[a,v,z+h]],"#d29174");
    shape([[b,c,z],[b,e,z],[b,v,z+h]],"#bd775e");
    for(let i=1;i<8;i++){
      const t=a+i*(b-a)/8;
      rod([t,v,z+h],[t,e,z],"#b67761",thin*.65);
    }
    for(const q of [.3,.62])rod([a,v+(e-v)*q,z+h*(1-q)],[b,v+(e-v)*q,z+h*(1-q)],"#ebb397",thin*.7);
    rod([a,v,z+h],[b,v,z+h],"#ebaf8c",thin*1.45);
    box(u-.13,v-.06,.051,.049,z+h*.55,.114,"#c4a388","#aa8168","#9a7865");
  }
  function building(c){
    const {plot:p}=c,site=p.site,total=Math.max(1,p.height),floorData=p.floors||[];
    const u=c.u-.026,v=c.v-.03;
    const body=skyDistrictBuildingHeight(p)-skyDistrictRoofHeights[site];
    const tiers=Math.min(total,24),dz=body/tiers;
    const widths=[.43,.49,.48],depths=[.39,.38,.42];
    let w=widths[site],d=depths[site],x=u,drift=0;
    const z0=.041;
    box(u,v,w+.06,d+.06,.013,.025,"#c8c9ac","#afaf94","#979e8a");
    for(let level=0;level<tiers;level++){
      const floor=floorData[Math.min(floorData.length-1,Math.floor(level*total/tiers))]||{};
      drift+=Number(floor.offset)||0;
      x=u+.052*Math.tanh(drift);
      const z=z0+level*dz;
      if(site===2 && (level===Math.floor(tiers*.54)||level===Math.floor(tiers*.79)) && level>0){w*=.83;d*=.88;}
      let left=["#ebc99d","#94bbb8","#e5d1a8"][site];
      let right=["#b99674","#5c8490","#a4a48d"][site];
      const cap=site===1?"#c4d4c5":"#efdbb1";
      if(floor.card==="brace")right="#b08b68";
      if(floor.card==="damper")left="#a8b9a4";
      box(x,v,w,d,z,dz,cap,left,right);
      const error=Math.abs(floor.offset||0);
      const lit=floor.steadied?3:error<=.05?4:error<=.15?3:error<=.35?2:1;
      for(let i=0;i<4;i++){
        const a=x+w*((i+.5)/4-.5),bright=i<lit;
        const pane=site===1;
        const col=bright && glow[p.light]?glow[p.light]:
          pane?(bright?(i%2?"#cce1d2":"#a8d1cb"):"#719497"):(bright?"#ffe1a2":"#83988a");
        const half=w*(pane?.108:.058),base=z+dz*.17,top=z+dz*.83;
        shape([[a-half,v+d/2,base],[a+half,v+d/2,base],[a+half,v+d/2,top],[a-half,v+d/2,top]],col);
        if(i<3){
          const b=v+d*((i+.5)/3-.5),hw=d*(pane?.136:.071);
          shape([[x+w/2,b-hw,base],[x+w/2,b+hw,base],[x+w/2,b+hw,top],[x+w/2,b-hw,top]],
                pane?(i===level%3?"#9bbab3":"#527c86"):(bright?"#dcaf75":"#687f78"));
        }
      }
      rod([x-w/2,v+d/2,z+dz],[x+w/2,v+d/2,z+dz],site===1?"#73999a":"#c2af91",thin*.72);
      if(site===0 && level%3===1){
        box(x-.025,v+d/2+.018,w*.64,.047,z+dz*.14,.013,"#d8ad87","#bd8e71","#a08069");
        rod([x-w*.35,v+d/2+.04,z+dz*.49],[x+w*.29,v+d/2+.04,z+dz*.49],"#967e69",thin*.8);
      }
    }
    const z=z0+body;
    if(p.active){
      box(x,v,w+.02,d+.02,z,.02,"#c4b798","#a6987b","#8f8d7a");
      const cu=u+w*.43,cv=v-d*.33,top=z+.22;
      rod([cu,cv,z],[cu,cv,top],"#976b46",thin*3);
      rod([cu-.024,cv,z],[cu-.024,cv,top],"#d49b54",thin*1.4);
      rod([cu-.24,cv,top],[cu+.095,cv,top],"#a97743",thin*2);
      rod([cu-.24,cv,top],[cu,cv,top+.057],"#d2a464",thin);
      rod([cu,cv,top+.057],[cu+.095,cv,top],"#b79258",thin);
      rod([cu-.19,cv,top],[cu-.19,cv,top-.087],"#71776b",thin);
      box(cu-.19,cv,.06,.035,top-.097,.013,"#d4b17f","#ae8961","#9c805d");
      return;
    }
    if(site===0){roofTile(x,v,w+.055,d+.055,z);return;}
    box(x,v,w+.025,d+.028,z,.022,"#e9e0c4","#c0c7ae","#99a998");
    if(site===1){
      box(x-.09,v-.025,.16,.12,z+.023,.066,"#d3d9c6","#a5b9ac","#8eaaa5");
      for(let k=0;k<3;k++)rod([x-.15+.036*k,v-.067,z+.091],[x-.15+.036*k,v+.013,z+.091],"#86a39d",thin);
      tile(x+.116,v,.095,.19,z+.026,"#738f91");
      rod([x+.116,v-.09,z+.027],[x+.116,v+.09,z+.027],"#b2c6bb",thin);
    }else{
      box(x,v,.19,.17,z+.021,.071,"#bad5c3","#9dbdb0","#84a9a3");
      shape([[x-.139,v+.105,z+.094],[x+.139,v+.105,z+.094],[x,v,z+.164]],"#dc9570");
      shape([[x+.139,v+.105,z+.094],[x+.139,v-.105,z+.094],[x,v,z+.164]],"#b98063");
      rod([x,v,z+.161],[x,v,z+.20],"#a18564",thin);
      for(const sign of [-1,1])rod([x+sign*w*.48,v-d*.45,z+.066],[x+sign*w*.48,v+d*.45,z+.066],"#849c90",thin);
    }
  }
  function flag(u,v){
    rod([u,v,.014],[u,v,.236],"#85714e",thin*1.3);
    const p=at(u,v,.24);
    poly([p,[p[0]+s*.10,p[1]+s*.019],[p[0],p[1]+s*.061]],"#c8724f","#a56549",thin*.6);
  }
  const spots=[],pins=[];
  for(const c of cells){
    const {u,v,plot:p}=c,selected=p.id===options.selectedId;
    const built=p.state==="built"&&p.height>0;
    tile(u+.017,v+.02,.85,.85,0,"#71847734");
    box(u,v,.835,.835,0,.012,"#e7ddc2","#c4bba2","#adb49f");
    tile(u,v,.725,.725,.013,built?"#bdc8a3":p.state==="locked"?"#b9c59e":p.state==="buy"?"#dfcea8":"#d4c7ac");
    if(built){
      tile(u-.05,v+.29,.4,.067,.014,"#e4d7b7");
      const casts=skyDistrictBuildingHeight(p)*.29;
      shape([[u-.21,v-.19,.015],[u+casts+.23,v-.19+casts,.015],[u+.23+casts,v+.19+casts,.015],[u-.21,v+.19,.015]],"#455b533c");
      actor(u+v,()=>{
        building(c);
        if(p.egg&&!p.active){
          const [x,y]=at(u-.02,v-.045,skyDistrictBuildingHeight(p)+.09);
          skyRoofStoryArt(ctx,p.egg,x,y,Math.max(11,s*.19));
        }
      });
      actor(u+v-.31,()=>tree(u-.238,v-.10,.145,1));
      actor(u+v+.38,()=>tree(u+.21,v+.20,.13,2));
    }else actor(u+v,()=>lotWorks(c));
    if(selected){
      poly(quad(u,v,.815,.815,.014),null,"#f9f4cc",thin*3.4);
      poly(quad(u,v,.815,.815,.015),null,"#497f73",thin*1.65);
    }
    if(p.isNew)actor(u+v+.18,()=>flag(u+.29,v-.11));
    actor(u+v+.03,()=>lamp(u-.28,v+.33));
    const polygon=quad(u,v,.84,.84,.01);
    // Pin a finished building to its upper facade. A marker on its front
    // sidewalk can otherwise appear on a closer tower's glass curtain wall.
    const body=skyDistrictBuildingHeight(p)-skyDistrictRoofHeights[p.site];
    const pin=built?at(u+.065,v+.135,.04+body*.91):at(u+.12,v+.12,.025);
    const roof=built?quad(u-.026,v-.03,.53,.43,skyDistrictBuildingHeight(p)+(p.active?.14:.035)):
      quad(u,v,.30,.26,[0,1,2].includes(p.previewSite)?.46:.29);
    const spot={id:p.id,x:pin[0],y:pin[1],polygon,hull:skyDistrictHull(polygon.concat(roof)),depth:u+v};
    spots.push(spot);
    const candidates=built?
      [pin,at(u,v,body+.055),at(u+.13,v+.08,body*.77),at(u-.09,v+.11,body*.75),at(u,v,body+.14)]:
      [pin,at(u-.11,v+.10),at(u+.16,v-.13),at(u-.16,v-.16),at(u+.26,v+.26)];
    const silhouette=built?skyDistrictHull(quad(u-.026,v-.03,.50,.43).concat(roof)):null;
    // Only off-building alternatives need a leader, used when a taller
    // foreground roof or an adjacent 44px control covers the local choices.
    const edge=built?at(u,v,body+.10):at(u-.23,v+.15,.025);
    for(const dx of [0,-1,1]){
      candidates.push([edge[0]+dx*Math.max(25,s*.33),edge[1]-Math.max(22,s*.21)]);
      candidates.push([edge[0]+dx*Math.max(33,s*.43),edge[1]+Math.max(22,s*.23)]);
    }
    if(layout.street){
      // Two long names on the back row can straddle the next roof on a
      // phone. Keep a callout a whole touch target from that row if needed.
      for(const dy of [45,-45,68,-68])for(const dx of [0,-.38,.38]){
        candidates.push([pin[0]+dx*s,pin[1]+dy]);
      }
    }
    // Real Chinese contract names are wider than the short numbered lots.
    // Measure the controls before painting; previews without controls use
    // the same font-size estimate and minimum touch target.
    const labelWidth=Array.from(p.label||"").reduce((px,ch)=>px+(ch.charCodeAt(0)>255?13:8),19);
    const width=Math.max(44,labelWidths.get(p.id)||labelWidth);
    pins.push({spot,candidates,edge,silhouette,width});
  }
  actors.sort((a,b)=>a.depth-b.depth);
  for(const item of actors)item.paint();
  if(second>=65){
    const wash=ctx.createLinearGradient(0,0,W,H);
    wash.addColorStop(0,second<80?"#eaa87922":"#294d6a43");
    wash.addColorStop(1,second<80?"#cf8f722b":"#47547738");
    ctx.fillStyle=wash;ctx.fillRect(0,0,W,H);
  }
  const placed=[];
  for(const pin of pins.slice().sort((a,b)=>a.spot.depth-b.spot.depth || a.spot.x-b.spot.x)){
    let best=Infinity,index=0;
    for(const [i,[x,y]] of pin.candidates.entries()){
      if(x<pin.width/2 || x>W-pin.width/2 || y<22 || y>H-22)continue;
      const overlap=placed.some(other=>Math.abs(x-other.spot.x)<(pin.width+other.width)/2 && Math.abs(y-other.spot.y)<44);
      const covered=pins.some(other=>other.silhouette && other.spot.depth>pin.spot.depth &&
        skyDistrictInside(other.silhouette,x,y));
      const cost=(overlap?10000:0)+(covered?500:0)+i;
      if(cost<best){best=cost;index=i;}
    }
    [pin.spot.x,pin.spot.y]=pin.candidates[index];
    if(index>=5){
      const end=[pin.spot.x,pin.spot.y];
      line([pin.edge,end],"#fcf4dc",thin*3.3);line([pin.edge,end],"#4f7061",thin*1.45);
      ctx.beginPath();ctx.arc(...pin.edge,thin*2.5,0,Math.PI*2);ctx.fillStyle="#4f7061";ctx.fill();
    }
    placed.push(pin);
  }
  return spots;
}
