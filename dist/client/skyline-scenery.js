/* Landscape layers are baked once per season; the camera moves the layers in screen space. */
const skySceneryMotion=typeof matchMedia==="function"?matchMedia("(prefers-reduced-motion: reduce)"):null;
const skySeasons=["春","夏","秋","冬"];
const skySunset=80,skyDaySeconds=120;
function skySceneTime(ms){
  const second=(ms/1000)%skyDaySeconds;
  return {second,season:Math.floor(ms/480000)%4,phase:second<15?"晨光":second<65?"白昼":second<skySunset?"黄昏":"夜晚"};
}
const skyLightStops=[
  [0,"#675c98","#ffb68e",.32],[8,"#7999cb","#ffe0aa",.12],
  [15,"#439ddc","#fff3cf",0],[51,"#439ddc","#fff3cf",0],
  [65,"#739bc9","#ffd599",.08],[73,"#8068ae","#ff9668",.23],
  [skySunset,"#393976","#ff9183",.42],[89,"#0f2047","#526da1",.64],
  [110,"#0f2047","#526da1",.64],[skyDaySeconds,"#675c98","#ffb68e",.32]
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
// Each strip has an opaque daylight painting and a dusk exposure with lit windows.
// Crop horizontally in portrait. The waterline still follows the camera height.
function skyLandLayers(season){
  if(skyLandCache.has(season))return skyLandCache.get(season);
  const snow=season===3;
  const foliage=[
    ["#396e72","#50a18b","#9ec578","#ffc4b0"],
    ["#276575","#328c80","#80bb72","#badc85"],
    ["#704d54","#bd6042","#f59a44","#ffca65"],
    ["#45677b","#6994a1","#b6d3d3","#fff6df"]
  ][season];
  let seed=591;
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  function strip(top,paint){
    function create(){
      const c=document.createElement("canvas");c.width=1500;c.height=Math.ceil((400-top)*1.5);
      return c;
    }
    const light=create(),dark=create();
    const c=light.getContext("2d"),d=dark.getContext("2d");
    for(const ctx of [c,d]){ctx.scale(1.5,1.5);ctx.translate(0,-top);}
    const rect=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
    const beam=(x,y,xx,yy,w,ink)=>{
      c.strokeStyle=ink;c.lineWidth=w;c.beginPath();c.moveTo(x,y);c.lineTo(xx,yy);c.stroke();
    };
    const wash=(y,yy,...colors)=>{
      const g=c.createLinearGradient(0,y,0,yy);
      colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g;
    };
    const lamps=[];
    function lamp(x,y,w,h,color,r=0){
      lamps.push(()=>{
        if(r){
          const g=d.createRadialGradient(x,y,0,x,y,r);
          g.addColorStop(0,"#ffb7546b");g.addColorStop(1,"#ff924500");
          d.fillStyle=g;d.fillRect(x-r,y-r,r*2,r*2);
        }
        d.fillStyle=color;d.fillRect(x,y,w,h);
      });
    }
    paint(c,rect,beam,wash,lamp);
    d.drawImage(light,0,top,1000,400-top);
    d.globalCompositeOperation="source-atop";
    d.fillStyle=wash(top,400,"#384984af","#0c2549e0");d.fillRect(0,top,1000,400-top);
    for(const on of lamps)on();
    return {light,dark,top};
  }
  const valley=strip(145,(c,rect,beam,wash)=>{
    for(let i=0;i<3;i++){
      const points=[];
      for(let x=-20;x<=1040;x+=18){
        const y=187+i*23+14*Math.sin(.022*x+i*4)+10*Math.sin(x*.044)+rnd()*9;
        points.push([x,y]);
      }
      const color=(snow?["#b8cddd","#9dbcca","#88aabb"]:["#9ec7ce","#7fb4bc","#62a1a1"])[i];
      skyPath(c,[...points,[1040,400],[-20,400]],wash(164+i*23,277+i*22,color,"#e2e3c8"));
      for(let k=1;k<points.length-1;k++){
        const [x,y]=points[k];
        if(y<points[k-1][1] && y<points[k+1][1]){
          skyPath(c,[points[k-1],[x,y],points[k+1],[x+4,y+4],[x-2,y+9],[x-5,y+7],[x-20,y+16]],snow?"#ffffffa9":"#fff1cd4c");
        }
      }
    }
    // The distant residential band sits in haze above the river.
    for(let x=-4;x<1000;){
      const w=4+rnd()*11,y=226+rnd()*29+8*Math.sin(x*.045);
      rect(x,y,w,290-y,rnd()>.5?"#7caab2ad":"#90b7bdbc");
      rect(x,y,w,1.5,"#ffefd6b5");x+=w+1;
    }
    rect(0,242,1000,55,wash(242,293,"#ffeabe00","#ffedc7b0"));
  });
  const town=strip(158,(c,rect,beam,wash,lamp)=>{
    const facades=[
      ["#ffedc8","#dca387","#ac7b72"],["#d7eeee","#78b0b9","#507e98"],
      ["#fbe8c4","#c7af95","#8b8890"],["#e7e5c5","#8bb5ab","#56878e"]
    ];
    for(let x=-6;x<1010;){
      const w=12+Math.floor(rnd()*18),kind=Math.floor(rnd()*4);
      const [trim,face,side]=facades[kind],tall=(x<350||x>843)&&rnd()>.6;
      const y= Math.floor(271-rnd()*28-(tall?24+rnd()*45:0));
      const g=wash(y,293,face,"#abb7b0");
      rect(x,y,w,294-y,g);rect(x,y,w*.24,294-y,side);
      rect(x-1,y-1,w+2,2,snow?"#fffafa":trim);
      if(tall){
        rect(x+2,y-7,w-4,6,face);rect(x+2,y-7,w*.21,6,side);
        rect(x+2,y-8,w-4,1.4,trim);
        if(w>17){
          rect(x+w*.42,y-13,w*.38,5,side);
          beam(x+w*.6,y-12,x+w*.6,y-22,.9,side);lamp(x+w*.6,y-22,1.5,1.5,"#ff9480",4);
        }
      }else if(w>21)rect(x+4,y-4,w*.44,3,side);
      for(let yy=y+4;yy<288;yy+=5.8){
        if(kind===1)rect(x+1,yy,w-1,2.8,"#456c855e");
        for(let xx=x+2;xx<x+w-2;xx+=4.8){
          rect(xx,yy,2.4,2.7,"#41677f76");
          if(rnd()<.43)lamp(xx,yy,2.4,2.2,rnd()<.7?"#ffd893":"#94dadd");
        }
      }
      x+=w+2+rnd()*7;
    }
    rect(0,275,1000,19,wash(275,294,"#80a4a000","#4b8584"));
    for(let i=0;i<190;i++){
      const x=rnd()*1000,h=2+rnd()*5;
      skyOval(c,x,289,h*1.3,h,foliage[i%2]+"c5");
    }
    rect(0,292,1000,3,"#e5c095");rect(0,295,1000,105,wash(295,389,snow?"#bbdadd":"#7ecad0","#4b9daf","#29849d"));
    for(let i=0;i<390;i++){
      const x=rnd()*1000,y=296+rnd()*99;
      rect(x,y,2+rnd()*14,.55+rnd(),i%3?"#fff4d962":"#2878924f");
      if(i%8===0)lamp(x,y,4+rnd()*8,1,"#86d7ff66");
    }
    for(let i=0;i<23;i++){
      const x=6+i*44;
      lamp(x,290,2,2,"#ffe8b9",7);
      for(let j=0;j<7;j++)lamp(x-4+rnd()*7,297+j*3,2+rnd()*7,1.35,"#ffd7958a");
    }
    // A suspension bridge with the promenade and its lights in front of the skyline.
    for(const [x,span] of [[-30,360],[559,380]]){
      const a=x+span*.23,b=x+span*.77,deck=286;
      for(let j=0;j<=36;j++){
        const point=k=>{
          const xx=x+span*k/36;
          const r=xx<a?(xx-a)/(a-x):xx>b?(xx-b)/(x+span-b):2*(xx-a)/(b-a)-1;
          return [xx,xx<a||xx>b?232+48*Math.abs(r)**.74:276-44*r*r];
        };
        const [xx,yy]=point(j);
        if(j<36)beam(xx,yy,...point(j+1),1.65,"#af6654");
        beam(xx,yy,xx,deck,.92,"#ac7970");lamp(xx,yy,1.35,1.4,"#ffdf9e");
      }
      for(const xx of [a,b]){
        rect(xx-4,231,8,80,"#965450");rect(xx-1,231,4.5,78,"#e88861");
        rect(xx-5,239,10,3,"#ffbc83");rect(xx-6,308,12,5,"#668491");
        rect(xx-2,224,4,7,"#b76c55");lamp(xx-1,224,2.2,2.2,"#ffad70",8);
        for(let k=0;k<9;k++)rect(xx-7+rnd()*6,314+k*2.2,3+rnd()*8,1,"#bd725975");
      }
      rect(x,deck,span,5,"#735a5d");rect(x,deck,span,1.8,"#ffe1ac");
      for(let i=x;i<x+span;i+=16)lamp(i,deck,3,1.5,"#ffdc8e",4);
    }
    for(const x of [125,666,898]){
      const y=x===898?330:315;
      skyPath(c,[[x-13,y],[x+14,y],[x+9,y+4],[x-10,y+4]],"#42677d");
      rect(x-7,y-4,12,4,"#fff2cd");rect(x-2,y-8,3,4,"#cc705a");
      rect(x-22,y+5,37,1,"#ffffffaa");lamp(x-5,y-3,8,2,"#ffdc98");
    }
  });
  const bank=strip(292,(c,rect,beam,wash,lamp)=>{
    const [shade,mid,lit,tip]=foliage;
    rect(0,353,1000,47,wash(353,400,snow?"#d6e5df":"#9db47a",mid));
    rect(0,354,1000,6,"#efd3aa");rect(0,360,1000,2,"#a5836d");
    for(let x=-10;x<1020;x+=18+rnd()*24){
      const h=12+rnd()*25,w=h*(.23+rnd()*.2);
      const y=359+rnd()*16;
      skyOval(c,x+6,y,w*1.4,3,"#16374942");
      rect(x-1.7,y-h,3.4,h,"#6d5046");
      for(const [dx,dy,r] of [[0,0,1],[-.55,-.24,.73],[.18,-.46,.85],[.07,-.8,.56],[.48,-.39,.64]]){
        skyOval(c,x+dx*w,y-h+dy*w,w*r,w*r*1.19,shade);
        skyOval(c,x+(dx+.08)*w,y-h+(dy-.2)*w,w*r*.87,w*r,mid);
        skyOval(c,x+(dx+.22)*w,y-h+(dy-.53)*w,w*r*.62,w*r*.59,lit);
      }
      if(snow || x%4<2)for(let j=0;j<8;j++)skyOval(c,x+(rnd()-.47)*w*1.9,y-h-(.34+rnd())*w,1+rnd()*1.7,1.9,tip);
    }
    rect(0,381,1000,19,wash(381,400,"#e6c49d","#ac9586"));
    for(let x=8;x<1000;x+=95){
      rect(x-1.1,347,2.2,37,"#304e5c");rect(x-3,381,6,3,"#38505b");
      rect(x-3,341,6,8,"#305667");rect(x-2,342,4,5,"#fff3bf");
      lamp(x-2,342,4,5,"#fff4bc",17);
    }
  });
  const result={valley,town,bank};
  if(skyLandCache.size>=2)skyLandCache.delete(skyLandCache.keys().next().value);
  skyLandCache.set(season,result);
  return result;
}
// Sunlit cumulus. Composite a single painted silhouette per bank to avoid
// transparent circles showing through one another on narrow displays.
const skyPuffCache=new Map();
function skyPuff(index){
  if(skyPuffCache.has(index))return skyPuffCache.get(index);
  const plate=document.createElement("canvas");plate.width=500;plate.height=170;
  const c=plate.getContext("2d");c.scale(2,2);
  const groups=[
    [[49,59,19],[75,49,28],[111,42,37],[143,54,23],[167,55,16],[191,62,10]],
    [[48,60,14],[90,55,20],[109,59,20],[145,44,33],[172,53,24],[199,62,12]],
    [[57,56,12],[83,45,25],[107,54,15],[126,47,19],[153,60,15]]
  ][index];
  for(const [x,y,r] of groups){
    const g=c.createLinearGradient(x,y-r,x,y+r*.65);
    g.addColorStop(0,"#fffef4");g.addColorStop(.52,"#fff5df");g.addColorStop(1,"#d1dcec");
    skyOval(c,x,y,r*1.2,r,g);
  }
  skyOval(c,120,66,107,9,"#dae2ee");skyOval(c,108,63,89,9,"#e3e7ea");
  c.globalCompositeOperation="destination-in";
  const mask=c.createLinearGradient(0,42,0,78);mask.addColorStop(0,"#fff");mask.addColorStop(1,"#fff0");
  c.fillStyle=mask;c.fillRect(0,0,250,85);
  skyPuffCache.set(index,plate);return plate;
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
      if(pearl){
        skyOval(ctx,0,y,r,r,ink);
        skyOval(ctx,0,y+1,r*.94,r*.86,"#b75f69");
        skyOval(ctx,1,y+2,r*.73,r*.65,"#e88877");
        skyOval(ctx,2,y+3,r*.38,r*.20,"#ffdcaa");
      }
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
function skyCloudDeck(ctx,floors,t,reduced,aspect,landmarks,album,night=0){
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
  if(night>0){
    const g=ctx.createLinearGradient(0,cityY-100,0,cityY+40);
    g.addColorStop(0,"#14235300");g.addColorStop(1,"#0c2152bf");
    ctx.globalAlpha=night*rise;ctx.fillStyle=g;ctx.fillRect(0,0,1000,400);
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
  const g=ctx.createLinearGradient(0,0,0,306);
  const tone=(c,d)=>skyColorMix(c,d,u);
  const warm=Math.min(1,shade*4)*(1-Math.max(0,(shade-.31)/.33));
  const night=Math.max(0,(shade-.23)/.41);
  g.addColorStop(0,tone(a[1],b[1]));g.addColorStop(.86,tone(a[2],b[2]));
  g.addColorStop(1,tone(a[2],b[2]));ctx.fillStyle=g;ctx.fillRect(0,0,1000,400);
  const aspect=W*400/(H*1000);
  if(night>0){
    ctx.globalAlpha=night;
    for(let i=1;i<=88;i++){
      const x=(i*211+i*i*27)%997,y=8+(i*67+i*i*11)%197,r=i%4===0?1.2:.72;
      skyOval(ctx,x,y,r/aspect,r,"#ffefc8");
      if(i%11===0){
        ctx.fillStyle="#fff8e4af";ctx.fillRect(x-3/aspect,y-.4,6/aspect,.8);
        ctx.fillRect(x-.4/aspect,y-3,.8/aspect,6);
      }
    }
  }
  const day=second<skySunset,elapsed=day?second:second-skySunset;
  const duration=day?skySunset:skyDaySeconds-skySunset,progress=elapsed/duration;
  const x=190+progress*650,y=128-87*Math.sin(Math.PI*progress),fadeSeconds=6;
  const opacity=Math.min(1,elapsed/fadeSeconds,(duration-elapsed)/fadeSeconds);
  ctx.globalAlpha=opacity;
  if(day){
    ctx.save();ctx.scale(1/aspect,1);
    const cx=x*aspect;
    const halo=ctx.createRadialGradient(cx,y,8,cx,y,156);
    halo.addColorStop(0,"#ffefacdc");halo.addColorStop(.29,"#ffd08a73");halo.addColorStop(1,"#ffe7be00");
    ctx.fillStyle=halo;ctx.fillRect(cx-156,y-156,312,312);ctx.restore();
    const sunRadius=Math.min(25,19/aspect);
    skyOval(ctx,x,y,sunRadius,sunRadius*aspect,"#fffbce");
  }else{
    const radius=Math.min(34,34/aspect,Math.max(20,12*1000/W));
    skyCrescent(ctx,x,y,radius,aspect);
  }
  ctx.globalAlpha=1;
  const land=skyLandLayers(season);
  if(land.valley){
    const width=Math.max(1000,1000/aspect),left=(1000-width)*.62;
    const margin=Math.max(250,110/aspect),loop=1000+2*margin;
    for(let i=0;i<7;i++){
      const cx=((i*311+208+(reduced?0:t*(.9+i*.12)))%loop)-margin;
      const cy=42+(i*83)%115+h*.39;
      const size=(i%2===0?188:112)*[1,1.15,.92,.78][season];
      ctx.globalAlpha=(.75-.53*night)*(i%2?.71:1);
      ctx.drawImage(skyPuff(i%3),cx-size*.5/aspect,cy,size/aspect,size*.34);
    }
    ctx.globalAlpha=1;
    const transition=Math.max(0,(ms%480000-468000)/12000);
    function terrain(plates,alpha){
      const belowClouds=Math.min(188,Math.max(0,floors-60)*1.35);
      const exposure=Math.min(1,shade/.64);
      function paint({light,dark,top},dy){
        if(top+dy>=400)return;
        if(exposure<1){
          ctx.globalAlpha=alpha;
          ctx.drawImage(light,left,top+dy,width,400-top);
        }
        if(exposure>0){
          ctx.globalAlpha=alpha*exposure;
          ctx.drawImage(dark,left,top+dy,width,400-top);
        }
      }
      paint(plates.valley,belowClouds-h*.39);
      paint(plates.town,h*2.4);
      paint(plates.bank,h*4.3-12);
    }
    terrain(land,1);
    if(transition>0)terrain(skyLandLayers((season+1)%4),transition);
    ctx.globalAlpha=1;
  }
  if(floors>60)skyCloudDeck(ctx,floors,t,reduced,aspect,landmarks,album,night);
  if(warm>0){
    const tint=ctx.createLinearGradient(0,105,0,390);
    tint.addColorStop(0,"#ffae6c00");tint.addColorStop(.48,"#ffa16469");tint.addColorStop(1,"#d95c5427");
    ctx.globalAlpha=warm;ctx.fillStyle=tint;ctx.fillRect(0,0,1000,400);
  }
  if(work){
    const veil=ctx.createLinearGradient(0,152,0,390);
    veil.addColorStop(0,"#ffedcc00");veil.addColorStop(.5,skyColorMix("#fff1da","#0a1839",night));
    veil.addColorStop(1,"#ffffff00");ctx.fillStyle=veil;ctx.globalAlpha=.19;ctx.fillRect(0,0,1000,400);
  }
  ctx.globalAlpha=1;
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
