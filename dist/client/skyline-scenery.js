/* Landscape layers are baked once per season; the camera moves the layers in screen space. */
const skySceneryMotion=typeof matchMedia==="function"?matchMedia("(prefers-reduced-motion: reduce)"):null;
const skySeasons=["春","夏","秋","冬"];
const skySunset=80,skyDaySeconds=120;
function skySceneTime(ms){
  const second=(ms/1000)%skyDaySeconds;
  return {second,season:Math.floor(ms/480000)%4,phase:second<15?"晨光":second<65?"白昼":second<skySunset?"黄昏":"夜晚"};
}
const skyLightStops=[
  [0,"#5d7097","#e6ad97",.32],[8,"#9fbad0","#ffdbaf",.12],
  [15,"#68b9db","#ffebc7",0],[51,"#68b9db","#ffebc7",0],
  [65,"#80a6ba","#ffd4a1",.08],[73,"#9581a8","#ffb18a",.23],
  [skySunset,"#58557f","#d89796",.42],[89,"#172842","#475878",.64],
  [110,"#172842","#475878",.64],[skyDaySeconds,"#5d7097","#e6ad97",.32]
];
function skyColorMix(a,b,t){
  const c=i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-t)+parseInt(b.slice(i,i+2),16)*t);
  return "rgb("+c(1)+","+c(3)+","+c(5)+")";
}
function skyPath(ctx,points,ink){
  ctx.beginPath();ctx.moveTo(...points[0]);
  for(const p of points.slice(1))ctx.lineTo(...p);
  ctx.closePath();ctx.fillStyle=ink;ctx.fill();
}
function skyOval(ctx,x,y,rx,ry,color){
  ctx.fillStyle=color;ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fill();
}
const skyLandCache=new Map();
function skyLandLayers(season){
  if(skyLandCache.has(season))return skyLandCache.get(season);
  const leaves=["#86ab82","#57937a","#c38353","#c2cfd0"][season];
  const green=["#9dbb98","#74aa90","#cea674","#c6d3d4"][season];
  const ice=season===3;
  function layer(draw){
    const c=document.createElement("canvas");c.width=1200;c.height=480;
    const ctx=c.getContext("2d");ctx.scale(1.2,1.2);draw(ctx);return c;
  }
  const valley=layer(ctx=>{
    skyPath(ctx,[[0,246],[65,224],[121,237],[202,200],[256,216],[340,172],[399,205],[450,184],[508,216],[579,163],[651,211],[720,191],[797,220],[865,186],[939,207],[1000,172],[1000,400],[0,400]],ice?"#a5bcca":"#a1bab5");
    skyPath(ctx,[[235,235],[340,172],[373,192],[343,184],[320,201],[313,196]],ice?"#f1f0de":"#c7d1b8");
    skyPath(ctx,[[522,212],[579,163],[616,187],[582,176],[563,189],[556,188]],ice?"#f3f4eb":"#c4ceb6");
    skyPath(ctx,[[0,235],[81,217],[149,242],[236,225],[309,248],[386,215],[461,239],[545,213],[624,249],[712,223],[805,236],[913,211],[1000,235],[1000,400],[0,400]],ice?"#90a9b3":"#81a59b");
    skyPath(ctx,[[0,277],[164,257],[323,270],[486,246],[654,256],[809,245],[1000,260],[1000,400],[0,400]],green);
    // Smaller orchards and a pale footpath give the valley a readable scale.
    for(let i=0;i<85;i++){
      const x=(i*139)%1000,y=270+(i*37)%112;
      ctx.fillStyle=i%3?"#ffffff24":"#4f6f6d24";ctx.fillRect(x,y,4+(i%6)*2,1.2);
    }
    ctx.save();ctx.translate(114,0);
    ctx.beginPath();ctx.moveTo(677,251);ctx.bezierCurveTo(885,263,305,277,446,289);ctx.bezierCurveTo(577,300,763,293,659,322);
    ctx.bezierCurveTo(610,338,427,358,351,400);ctx.lineTo(98,400);ctx.bezierCurveTo(271,338,584,329,604,312);
    ctx.bezierCurveTo(646,297,390,299,414,286);ctx.bezierCurveTo(446,270,804,264,677,251);
    ctx.fillStyle=ice?"#b3d7d8":"#91ccd0";ctx.fill();
    // Low viaduct follows the valley beyond the river bend.
    ctx.fillStyle="#7a9189";for(let x=500;x<770;x+=28)ctx.fillRect(x,302,3,10);
    ctx.fillRect(480,300,306,3);ctx.restore();
  });
  const blocks=layer(ctx=>{
    for(let i=0;i<30;i++){
      const x=i*36-9,h=20+((i*47)%64)+(i%9===4?41:0),y=332-h,w=14+(i*7)%18;
      ctx.fillStyle=i%2?"#809c9e":"#94a9a0";ctx.fillRect(x,y,w,h);
      skyPath(ctx,[[x+w,y],[x+w+6,y-3],[x+w+6,326],[x+w,332]],"#748f91");
      ctx.fillStyle=ice?"#e4e9df":"#bbc8b5";ctx.fillRect(x,y,w,3);
      if(i%4===0)ctx.fillRect(x+3,y-5,w*.55,5);
      ctx.fillStyle="#b7c4b6";for(let v=y+9;v<319;v+=10)ctx.fillRect(x+3,v,w-6,2);
    }
  });
  const roofs=layer(ctx=>{
    for(let i=0;i<12;i++){
      const x=i*92-28,w=58+i*7%26,h=45+(i*29)%88,y=379-h;
      ctx.fillStyle=["#bfa491","#d1bba0","#9faeaa"][i%3];ctx.fillRect(x,y,w,h);
      skyPath(ctx,[[x+w,y],[x+w+14,y-7],[x+w+14,372],[x+w,379]],"#859b95");
      skyPath(ctx,[[x,y],[x+14,y-7],[x+w+14,y-7],[x+w,y]],ice?"#f5f0df":"#e6d3b5");
      for(let yy=y+10;yy<371;yy+=15)for(let xx=x+6;xx<x+w-4;xx+=14){
        ctx.fillStyle="#758c8b";ctx.fillRect(xx,yy,6,8);ctx.fillStyle="#a8b5a8";ctx.fillRect(xx,yy,6,2);
      }
      if(i%3===0){
        ctx.fillStyle="#657977";ctx.fillRect(x+20,y-17,3,15);ctx.fillRect(x+32,y-17,3,15);
        ctx.fillStyle="#a78264";ctx.fillRect(x+16,y-26,24,16);skyOval(ctx,x+28,y-26,12,3,"#cab797");
        ctx.fillStyle="#7a6b60";ctx.fillRect(x+16,y-17,24,2);
      }
    }
  });
  const bank=layer(ctx=>{
    skyPath(ctx,[[0,342],[260,353],[490,347],[740,353],[1000,336],[1000,400],[0,400]],ice?"#d6dfd9":"#879b87");
    for(let i=0;i<20;i++){
      const x=i*55+10,y=347+(i*13)%14;
      ctx.fillStyle="#776f60";ctx.fillRect(x-2,y-30,4,30);
      skyOval(ctx,x,y-27,11+(i%3)*2,18,leaves);
      skyOval(ctx,x-4,y-33,8,10,ice?"#e9eee5":green);
      if(season===0 && i%3===1){
        for(let j=0;j<5;j++)skyOval(ctx,x-7+(j*5)%17,y-31+(j*7)%13,2.6,2,"#e9c7c0");
      }
    }
  });
  const result={valley,blocks,roofs,bank};skyLandCache.set(season,result);return result;
}
// Bake the aerial city and cloud banks once. Height and the district clock move the plates.
let skyAerialArt;
function skyAerialLayers(){
  if(skyAerialArt)return skyAerialArt;
  function plate(w,h){
    const c=document.createElement("canvas");c.width=w;c.height=h;return c;
  }
  const city=plate(1000,230),c=city.getContext("2d");
  c.fillStyle="#a6bab2";c.fillRect(0,0,1000,230);
  function street(u,v){return [520+(u-v)*24,100+(u+v)*7];}
  for(let depth=-22;depth<24;depth++){
    for(let u=-31;u<32;u++){
      const v=depth-u,[x,y]=street(u,v);
      if(x < -40 || x>1040 || y < -20 || y>250)continue;
      const seed=Math.abs(Math.imul(u+43,6841)^Math.imul(v+51,19739));
      const bank=u-2.8*Math.sin(v*.21)-1.2*Math.cos(v*.38);
      if(Math.abs(bank)<1.6){
        skyPath(c,[[x,y-8],[x+25,y],[x,y+8],[x-25,y]],"#8fbbbf");
        if(v===6 || v===-9)skyPath(c,[[x-25,y-6],[x-22,y-8],[x+26,y+6],[x+22,y+8]],"#b7b9ac");
        continue;
      }
      skyPath(c,[[x,y-6],[x+20,y],[x,y+6],[x-20,y]],seed%6?"#b4c1b7":"#90ae9c");
      if(seed%6===0 || Math.abs(bank)<2.4)continue;
      const w=5+seed%9,l=6+(seed>>4)%8,h=3+(seed>>6)%9+(seed%11===0?14:0);
      const roof=["#d6cbb9","#d5d7c9","#c0ccca","#c8c6b3"][seed%4];
      skyPath(c,[[x-w,y-h-w*.28],[x,y-h],[x,y],[x-w,y-w*.28]],"#92a6a5");
      skyPath(c,[[x,y-h],[x+l,y-h-l*.28],[x+l,y-l*.28],[x,y]],"#819a9c");
      skyPath(c,[[x-w,y-h-w*.28],[x-w+l,y-h-(w+l)*.28],[x+l,y-h-l*.28],[x,y-h]],roof);
    }
  }
  const horizon=c.createLinearGradient(0,0,0,50);
  horizon.addColorStop(0,"#000");horizon.addColorStop(1,"#0000");
  c.globalCompositeOperation="destination-out";c.fillStyle=horizon;c.fillRect(0,0,1000,50);
  const cloud=plate(640,144),b=cloud.getContext("2d");
  function puff(x,y,w,h){
    b.save();b.translate(x,y);b.scale(w,h);
    const g=b.createRadialGradient(-.15,-.22,.14,0,0,1);
    g.addColorStop(0,"#fff9eb");g.addColorStop(.48,"#f6f2e6eb");
    g.addColorStop(.80,"#dae3e2a0");g.addColorStop(1,"#cfdbdb00");
    b.fillStyle=g;b.fillRect(-1,-1,2,2);b.restore();
  }
  for(let i=0;i<54;i++){
    const x=50+(i*157)%540,arch=Math.sin(Math.PI*(x-30)/580);
    puff(x,85-arch*(10+(i*23)%24)+(i*31)%14,43+(i*37)%53,9+(i*17)%13+arch*6);
  }
  skyAerialArt={city,cloud};return skyAerialArt;
}

const skyTowerProfiles={
  H05:[[0,100],[2,89],[5,87],[5,80],[8,77],[7,72],[10,70],[9,64],[12,62],[11,56],[14,54],[13,47],[16,45],[15,38],[18,35],[18,0]],
  H07:[[-15,0],[-10,89],[-7,100],[13,100],[15,0]],
  H08:[[-16,0],[-16,67],[-12,70],[-12,83],[-6,86],[-6,95],[1,100],[10,100],[10,91],[14,86],[16,0]],
  H09:[[0,100],[5,92],[11,82],[15,0]],
  H11:[[-15,0],[-12,39],[-6,69],[-6,92],[-10,96],[-5,99],[6,100],[11,97],[13,84],[11,66],[12,47],[16,0]],
  H13:[[0,100],[1.3,87],[4,85],[4,79],[7,76],[7,67],[11,66],[11,26],[15,24],[15,0]],
  H15:[[-15,0],[-15,23],[-11,23],[-11,43],[-7,43],[-7,62],[-4,62],[-4,78],[-1,78],[0,100],[1.3,84],[3,84],[3,69],[5,69],[5,51],[8,51],[8,35],[12,35],[12,16],[16,16],[16,0]]
};
function skyLandmarkShape(ctx,id,x,base,height,aspect){
  ctx.save();ctx.translate(x,base);ctx.scale(height*.01/aspect,-height*.01);
  const ink="#536d7a",face="#879ba1",glint="#bdc8bf";
  function line(points,color,width){
    ctx.beginPath();ctx.moveTo(...points[0]);for(const p of points.slice(1))ctx.lineTo(...p);
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  if(id==="H06" || id==="H14"){
    const pearl=id==="H06";
    skyPath(ctx,[[-11,0],[-3,25],[-2,78],[0,100],[2,78],[3,25],[11,0],[6,0],[0,17],[-6,0]],ink);
    for(const [y,r] of (pearl?[[23,9],[68,6],[84,2]]:[[50,6],[67,4]])){
      if(pearl)skyOval(ctx,0,y,r,r,ink);
      else skyPath(ctx,[[-r,y+2],[r,y+2],[r*.72,y-4],[-r*.72,y-4]],ink);
      line([[-r*.8,y+1],[r*.8,y+1]],glint,1);
    }
  }else if(id==="H10"){
    ctx.beginPath();ctx.moveTo(-11,0);ctx.quadraticCurveTo(0,39,-7,74);
    ctx.lineTo(7,76);ctx.quadraticCurveTo(0,39,11,0);ctx.closePath();ctx.fillStyle=ink;ctx.fill();
    line([[2,75],[3,100]],ink,1.5);
    for(let i=1;i<9;i++){
      const y=i*8,w=4+Math.pow((y-41)/40,2)*5;
      line([[-w,y-3],[w,y+3]],glint,.82);line([[-w,y+3],[w,y-3]],face,.72);
    }
  }else if(id==="H12"){
    skyPath(ctx,[[-23,0],[-10,25],[-4,52],[-1,88],[0,100],[1,88],[4,52],[10,25],[23,0],[15,0],[8,12],[0,16],[-8,12],[-15,0]],ink);
    for(const [y,w] of [[20,13],[46,7],[85,2]])ctx.fillRect(-w,y,w*2,2.3);
    for(let y=22;y<55;y+=7){const w=(61-y)*.16;line([[-w,y],[w,y+6]],glint,1);}
  }else{
    const half=skyTowerProfiles[id];if(!half){ctx.restore();return;}
    const points=half[0][0]===0?[...half,...half.slice(1).reverse().map(([px,py])=>[-px,py])]:half;
    skyPath(ctx,points,ink);
    ctx.save();ctx.clip();
    skyPath(ctx,[[-18,0],[-5,0],[4,101],[-18,101]],face);
    if(id==="H07"){
      // Punch the trapezoidal aperture through the tower silhouette on its own cached plate.
      ctx.globalCompositeOperation="destination-out";
      skyPath(ctx,[[-6,93],[9,93],[7,83],[-3,83]],"#fff");
    }else if(id==="H11")line([[-8,0],[6,46],[-2,94]],glint,1.4);
    ctx.restore();
  }
  ctx.restore();
}
const skySilhouetteCache=new Map();
function skyLandmarkPlate(id){
  if(!skySilhouetteCache.has(id)){
    const c=document.createElement("canvas");c.width=144;c.height=308;
    skyLandmarkShape(c.getContext("2d"),id,72,304,300,1);skySilhouetteCache.set(id,c);
  }
  return skySilhouetteCache.get(id);
}
function skyCloudDeck(ctx,floors,t,reduced,aspect,landmarks,album){
  const rise=Math.min(1,(floors-60)/24),alt=Math.min(1,(floors-60)/216);
  const {city,cloud}=skyAerialLayers(),drift=reduced?0:t;
  const base=346,cityY=243+alt*53;
  ctx.save();ctx.globalAlpha=rise;
  const fade=ctx.createLinearGradient(0,cityY-40,0,cityY+30);
  fade.addColorStop(0,"#bccbc800");fade.addColorStop(1,"#afc1ba");
  ctx.fillStyle=fade;ctx.fillRect(0,cityY-40,1000,440-cityY);
  ctx.drawImage(city,0,cityY+27,1000,180-70*alt);
  function bank(x,y,w,h,speed){
    const shift=Math.sin(drift*speed)*30;
    ctx.drawImage(cloud,x+shift,y,w,h);
  }
  bank(-190,cityY-68,650,98,.012);bank(324,cityY-54,880,88,.009);
  const targets=landmarks.filter(m=>album?m.floor===floors:floors>m.floor-11 && floors<m.floor+5);
  for(const m of targets){
    const d=floors-m.floor;
    const visibility=album?1:Math.min(1,(d+11)/8,(5-d)/4);
    ctx.globalAlpha=rise*visibility;
    const left=["H05","H07","H09","H11","H12","H15"].includes(m.id);
    const x=left?201:766;
    const height=album?272*m.metres/(floors*3):157+Math.min(0,d)*3;
    const scale=height/300,plate=skyLandmarkPlate(m.id);
    ctx.drawImage(plate,x-72*scale/aspect,base-304*scale,144*scale/aspect,308*scale);
  }
  ctx.globalAlpha=rise;
  if(!album){
    bank(-280,276-alt*22,790,156,.017);
    bank(582,286-alt*23,720,144,.014);
    bank(110,350-alt*24,580,120,.019);
  }
  ctx.restore();
}
function skyCrescent(ctx,x,y,r,aspect){
  // Join two equal circles at their intersections, leaving the sky visible inside the curve.
  const offset=.7,tip=Math.acos(offset/2);
  ctx.save();ctx.translate(x,y);ctx.scale(1,aspect);ctx.rotate(-Math.PI/5);
  ctx.beginPath();
  ctx.arc(0,0,r,tip,2*Math.PI-tip);
  ctx.arc(offset*r,0,r,tip-Math.PI,Math.PI-tip,true);
  ctx.closePath();ctx.fillStyle="#e5efff";ctx.fill();ctx.restore();
}
function skyAircraft(ctx,p,seed){
  const ink="#28475a",glass="#487990",cream="#ffe8bc";
  const paint=(seed&4)?"#2ca4a1":"#d95c40",spin=Math.cos(108*Math.PI*p);
  if(seed&2){
    // A tail rotor, twin skids and a turning main rotor above the glazed cabin.
    skyPath(ctx,[[-34,-9],[-29,-3],[1,0],[0,7],[-31,0],[-37,-8]],paint);
    skyOval(ctx,-32,-4,6,6,"#def6ff60");
    skyPath(ctx,[[-33,-4+6*spin],[-31,-4+6*spin],[-31,-4-6*spin],[-33,-4-6*spin]],ink);
    skyOval(ctx,-32,-4,2,2,cream);
    for(const x of [-3,11])skyPath(ctx,[[x,7],[x+3,7],[x+1,13],[x-1,13]],ink);
    skyPath(ctx,[[-11,12],[17,12],[22,10],[19,14],[-11,14]],ink);
    skyOval(ctx,5,0,17,10,paint);skyOval(ctx,5,-2,16,8,cream);
    skyOval(ctx,10,-2,10,6,glass);
    skyPath(ctx,[[6,-8],[8,-8],[10,4],[8,4]],cream);
    skyPath(ctx,[[10,-6],[14,-5],[17,-2],[12,-4]],"#b3e7ee");
    ctx.fillStyle=ink;ctx.fillRect(1,-16,3,7);
    skyOval(ctx,2,-15,29,2.7,"#d9eef764");
    skyOval(ctx,2,-15,4+24*Math.abs(spin),1.3,ink);
  }else{
    // Swept wings show the bank of the plane. A translucent disc softens the propeller.
    skyPath(ctx,[[-4,-2],[-14,-12],[-6,-12],[10,-2]],paint);
    skyPath(ctx,[[-25,-1],[-30,-12],[-24,-11],[-14,0]],paint);
    skyOval(ctx,7,-3,9,5,glass);
    skyPath(ctx,[[5,-7],[10,-7],[13,-4],[7,-5]],"#b3e7ee");
    skyOval(ctx,2,1,25,5,cream);
    skyPath(ctx,[[-30,0],[24,1],[19,5],[5,7],[-24,3]],paint);
    skyPath(ctx,[[-24,0],[-32,5],[-26,5],[-18,1]],cream);
    const bank=14+4*Math.sin(p*4*Math.PI);
    skyPath(ctx,[[12,1],[-5,bank],[-17,bank],[-3,0]],ink);
    skyPath(ctx,[[11,0],[-6,bank-2],[-16,bank-2],[-3,-1]],cream);
    skyPath(ctx,[[-3,bank-5],[-6,bank-2],[-16,bank-2],[-13,bank-5]],paint);
    skyOval(ctx,25,1,3,12,"#d9eef76b");
    skyOval(ctx,25,1,1.4,2+9*Math.abs(spin),ink);
    skyOval(ctx,26,1,3,2,paint);
  }
}
function skyFlock(ctx,p,seed){
  const count=4+seed%3;
  for(let i=0;i<count;i++){
    const row=Math.ceil(i/2),side=i%2?1:-1,phase=p*6*Math.PI-i*.9;
    const flap=8*Math.sin(phase*3.3)*Math.min(1,1+Math.cos(phase));
    ctx.save();ctx.translate(32-row*22+side*3,row*side*9+2*Math.sin(phase));
    skyPath(ctx,[[1,1],[0,-4-flap],[-6,-6-flap],[-3,0]],"#55758c");
    skyPath(ctx,[[-1,0],[-10,-2],[-7,1],[-10,3],[-2,2]],"#29435c");
    skyOval(ctx,0,1,5.5,2.1,"#f3e8ce");
    skyOval(ctx,4,-.4,2.5,2,"#28425a");
    skyPath(ctx,[[6,-.7],[9,.3],[6,1]],"#d89145");
    skyPath(ctx,[[2,0],[-2,4-flap],[-11,6-flap],[-5,1],[-1,-1]],"#243f56");
    skyPath(ctx,[[2,0],[-2,4-flap],[-9,5.5-flap],[-3,3-flap]],"#99baca");
    ctx.restore();
  }
}
function skyParachute(ctx,swing,seed){
  const pilot=4*swing,ink="#264459",paint=(seed&2)?"#e56b45":"#26a2a3";
  ctx.lineWidth=1.2;ctx.strokeStyle=ink;ctx.beginPath();
  for(const x of [-25,-15,15,25]){
    ctx.moveTo(x,0);ctx.lineTo(pilot+Math.sign(x)*4,23);
  }
  ctx.stroke();
  // The canopy panels meet at the crown and form a scalloped hem.
  for(let i=0;i<5;i++){
    const left=i*10-25,right=left+10;
    ctx.beginPath();ctx.moveTo(left,0);
    ctx.quadraticCurveTo(left*.9,-19,0,-20);
    ctx.quadraticCurveTo(right*.9,-19,right,0);
    ctx.quadraticCurveTo(left+5,-4,left,0);
    ctx.fillStyle=i%2?"#ffe6ac":paint;ctx.fill();
  }
  skyOval(ctx,0,-19,4,1.4,"#fff3ce");
  ctx.translate(pilot,23);
  for(const side of [-1,1]){
    skyPath(ctx,[[0,3],[side*4,3],[side*4-swing,12],[side*2-swing,12]],ink);
    skyPath(ctx,[[0,1],[side*5,-6],[side*6,-5],[side*4,2]],"#ee9c47");
  }
  skyOval(ctx,0,2,4,5,paint);
  skyOval(ctx,0,-4,4.3,4.4,"#ffe6ac");skyOval(ctx,0,-4,3.5,1.8,ink);
}
function skyAirCameo(ctx,W,H,event){
  if(!event || W<=0 || H<=0)return;
  const {kind,p,seed}=event;
  if(p<=0 || p>=1)return;
  const direction=(seed&1)?-1:1,scale=Math.min(1.2,.5+W/1500,H/410);
  ctx.save();
  if(kind==="parachute"){
    // Descend along a flank, fading into the distant city above the landing guide.
    const swing=Math.sin(p*5*Math.PI);
    ctx.translate(W*(.5+direction*(.3+.037*swing)), -40*scale+p*(.46*H+40*scale));
    ctx.scale(direction*scale,scale);ctx.rotate(-.12*swing);
    ctx.globalAlpha*=Math.min(1,(1-p)*6);
    skyParachute(ctx,swing,seed);
  }else{
    // Cross above the load. The margin lets the whole flock enter and leave the scene.
    const travel=W+110*scale;
    ctx.translate(W/2+direction*travel*(p-.5),H*(.22-.045*Math.sin(Math.PI*p)));
    ctx.scale(direction*scale,scale);
    ctx.rotate(Math.atan(-.045*H*Math.PI*Math.cos(Math.PI*p)/travel));
    if(kind==="aircraft")skyAircraft(ctx,p,seed);
    else if(kind==="birds")skyFlock(ctx,p,seed);
  }
  ctx.restore();
}
function skyPaintLandscape(ctx,W,H,floors,ms,reduced=false,landmarks=[],album=false,work=false){
  if(W<=0 || H<=0)return;
  const h=Math.max(0,Math.min(60,floors)),t=ms/1000,{second,season}=skySceneTime(ms);
  const index=skyLightStops.findIndex(s=>s[0]>second),a=skyLightStops[index-1],b=skyLightStops[index];
  const u=(second-a[0])/(b[0]-a[0]),shade=a[3]+(b[3]-a[3])*u;
  ctx.save();ctx.scale(W/1000,H/400);
  const g=ctx.createLinearGradient(0,0,0,360);
  g.addColorStop(0,skyColorMix(a[1],b[1],u));g.addColorStop(1,skyColorMix(a[2],b[2],u));
  ctx.fillStyle=g;ctx.fillRect(0,0,1000,400);
  const aspect=W*400/(H*1000);
  const night=Math.max(0,(shade-.23)/.41);
  if(night>0){
    ctx.globalAlpha=night;for(let i=1;i<=31;i++)skyOval(ctx,(i*211)%1000,12+(i*67)%149,i%4===0?1.8:1.1,1.3,"#f4edce");
  }
  // Both rise in the east (left) and set in the west. Fade to zero before switching.
  const day=second<skySunset,elapsed=day?second:second-skySunset;
  const duration=day?skySunset:skyDaySeconds-skySunset,progress=elapsed/duration;
  const x=190+progress*650,y=128-87*Math.sin(Math.PI*progress),fadeSeconds=6;
  ctx.globalAlpha=Math.min(1,elapsed/fadeSeconds,(duration-elapsed)/fadeSeconds);
  if(day){
    const halo=ctx.createRadialGradient(x,y,5,x,y,79);
    halo.addColorStop(0,"#ffeac9a6");halo.addColorStop(1,"#ffda9900");ctx.fillStyle=halo;ctx.fillRect(x-80,y-80,160,160);
    skyOval(ctx,x,y,19,19*aspect,"#fff0ca");
  }else{
    // Keep the crescent legible on phones and below the top edge on wide screens.
    const radius=Math.min(34,34/aspect,Math.max(20,12*1000/W));
    skyCrescent(ctx,x,y,radius,aspect);
  }
  ctx.globalAlpha=1;
  for(let i=0;i<4;i++){
    const x=((i*289+70+(reduced?0:t*(1+i*.15)))%1200)-100,y=58+(i*41)%70+h*.24;
    ctx.globalAlpha=.52-shade*.45;
    const cloudHeight=[1,1.9,.65,.48][season];
    for(let j=0;j<4;j++)skyOval(ctx,x+j*13,y-Math.sin(j)*5*cloudHeight,19,(5+Math.sin(j)*4)*cloudHeight,"#fff8e6");
  }
  ctx.globalAlpha=1;
  function terrain(s){
    const land=skyLandLayers(s);
    const belowClouds=Math.min(188,Math.max(0,floors-60)*1.35);
    ctx.drawImage(land.valley,0,22-h*.67+belowClouds,1000,420);
    ctx.drawImage(land.blocks,0,h*2.55-9,1000,400);
    ctx.drawImage(land.roofs,0,h*4.5-36,1000,400);
    ctx.drawImage(land.bank,0,h*5.2-28,1000,400);
  }
  terrain(season);
  const transition=(ms%480000-468000)/12000;
  if(transition>0){ctx.globalAlpha=transition;terrain((season+1)%4);ctx.globalAlpha=1;}
  if(floors>60)skyCloudDeck(ctx,floors,t,reduced,aspect,landmarks,album);
  // Tint only the environment so lit windows and landing guides stay legible.
  ctx.fillStyle="rgba(18,31,57,"+shade+")";ctx.fillRect(0,0,1000,400);
  if(night>0){
    ctx.globalAlpha=night*.84;ctx.fillStyle="#ffdc99";
    for(let i=0;i<12;i++){
      const x=i*92-28,y=379-(45+(i*29)%88)+h*4.5-36;
      for(let j=0;j<3;j++)ctx.fillRect(x+6+j*14,y+10+(j%2)*15,5,6);
    }ctx.globalAlpha=1;
  }
  if(!reduced && !work){
    // Wildlife stays in the distant side of the view; only one encounter at a time.
    const sweep=(t%27)/27,x=650+sweep*415,y=96+10*Math.sin(sweep*4);
    if(h>=9 && h<16 && t%27<10){
      ctx.strokeStyle="#495761";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x-10,y);ctx.lineTo(x+10,y);ctx.stroke();
      skyOval(ctx,x,y+2,6,3,"#d99d5e");skyOval(ctx,x-9,y-1,5,1,"#556879");skyOval(ctx,x+9,y-1,5,1,"#556879");
    }else if(night>.6 || h>=45){
      skyPath(ctx,[[x-15,y+1],[x-4,y],[x-10,y-7],[x-6,y-7],[x+2,y-1],[x+13,y],[x+15,y+2],[x-14,y+3]],"#647585");
      skyOval(ctx,x+10,y,2,1.4,"#ffe3a1");
    }else{
      for(let i=0;i<(h>=25?1:3);i++){
        const bx=x-i*13,by=y+i*5,wing=(h>=25?12:5),flap=h>=25?3:3*Math.sin(t*4+i);
        ctx.strokeStyle="#465b61";ctx.lineWidth=2;ctx.beginPath();
        ctx.moveTo(bx-wing,by-flap);ctx.quadraticCurveTo(bx-3,by-flap,bx,by+2);
        ctx.quadraticCurveTo(bx+4,by-flap,bx+wing,by-flap);ctx.stroke();
      }
    }
  }
  ctx.restore();
}
