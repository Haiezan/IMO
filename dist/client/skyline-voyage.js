/* Station scenery and the cable rig share a fixed docking coordinate system. */
const skyObservationModules=["承台支座","接驳桥","供电舱","储能舱","驻站舱","气象仪","通信天线","观测穹顶"];
const skyAirModules=["悬浮基座","接驳廊桥","太阳翼","储能舱","增压舱","气流探头","中继天线","观测舷窗"];
const skyPeakArt=[
  {rock:"#597e70",shadow:"#344f51",sun:"#99a686",ridge:[[0,205],[65,188],[110,193],[162,152],[198,159],[239,124],[279,131],[309,110],[355,112],[389,92],[422,96],[455,66],[505,63],[527,88],[567,103],[590,137],[654,139],[720,172]]},
  {rock:"#8c887b",shadow:"#4f5f60",sun:"#c8bca0",ridge:[[0,192],[81,146],[114,158],[141,94],[157,83],[178,164],[222,143],[245,84],[268,71],[289,130],[315,145],[346,93],[379,96],[410,60],[441,57],[469,95],[501,55],[524,46],[537,76],[547,143],[586,121],[625,146],[663,113],[720,148]]},
  {rock:"#76849c",shadow:"#515e78",sun:"#afa5aa",ridge:[[0,202],[72,193],[136,188],[207,166],[264,144],[324,119],[377,91],[421,64],[450,46],[475,48],[492,45],[521,62],[568,99],[622,140],[680,166],[720,178]]},
  {rock:"#8c8079",shadow:"#605e67",sun:"#c2a990",ridge:[[0,203],[58,181],[104,183],[151,137],[173,161],[195,142],[233,161],[272,140],[322,106],[351,98],[376,72],[414,65],[445,62],[503,62],[540,67],[558,83],[594,99],[645,139],[720,157]]},
  {rock:"#72858d",shadow:"#40566b",sun:"#c3d1d2",ridge:[[0,179],[56,148],[95,152],[144,100],[169,110],[194,98],[224,130],[271,143],[303,108],[333,103],[366,75],[396,79],[426,54],[454,39],[473,24],[487,43],[505,51],[526,81],[551,99],[584,96],[619,126],[650,106],[681,140],[720,149]]}
];
const skyMountainPlates=new Map();
function skyMountainPlate(i){
  if(skyMountainPlates.has(i))return skyMountainPlates.get(i);
  const tile=document.createElement("canvas");tile.width=1080;tile.height=480;
  const c=tile.getContext("2d");c.scale(1.5,1.5);
  const {ridge,rock,shadow,sun}=skyPeakArt[i];
  // Glacial ridges and rock strata are baked once. No random geometry changes between frames.
  const rand=k=>.5+.5*Math.sin((k+7)*(i+14)*.354837);
  const far=[[0,177],[61,149],[118,161],[184,113],[225,129],[268,104],[314,127],[361,95],[407,114],[461,85],[499,104],[567,93],[608,114],[665,87],[720,115]];
  skyPath(c,[...far,[720,320],[0,320]],skyGradient(c,0,90,0,220,["#82a5b4","#c5d7d4","#ffe9c9"]));
  for(let j=1;j<far.length;j+=2){
    const [x,y]=far[j], [u,v]=far[j-1];
    skyPath(c,[[u,v],[x,y],[x-18,y+19],[x-16,y+14],[u+17,v+3]],"#fbf4dc85");
  }
  c.save();
  skyPath(c,[...ridge,[720,320],[0,320]],skyGradient(c,0,40,0,232,[sun,rock,shadow]));
  c.clip();
  for(let j=0;j<ridge.length-1;j++){
    const [x,y]=ridge[j],[nx,ny]=ridge[j+1];
    const dx=nx-x,dy=ny-y,lit=ny<y;
    const toe=[x-21-rand(j)*67,y+91+rand(j+23)*66];
    const mid=[nx-9,ny+22];
    skyPath(c,[[x,y],[nx,ny],mid,[nx-6,ny+26],toe],lit?sun:shadow);
    for(let k=0;k<7;k++){
      const t=rand(j*27+k),start=[x+dx*t,y+dy*t];
      const len=.18+.75*rand(k+105),ax=start[0]*(1-len)+toe[0]*len,ay=start[1]*(1-len)+toe[1]*len;
      skyPath(c,[start,[start[0]+dx*.12,start[1]+dy*.12],[ax+4,ay-14],[ax,ay]],k%2?"#fff5d21c":"#263d561d");
    }
    const snow=i===4?116:i===3?78:92;
    if(i>=2 && Math.min(y,ny)<snow){
      const edge=[[x,y],[nx,ny]];
      for(let k=7;k>=0;k--){
        const t=k/7,base=y+dy*t;
        const d=Math.max(0,snow-base)*(.13+rand(j*7+k)*.52)*(i===3?.62:1);
        edge.push([x+dx*t-d*.54,base+d]);
      }
      skyPath(c,edge,lit?"#fff3dd":"#c0d4e1");
      skyPath(c,[[x,y],[nx,ny],[nx-6,ny+5],[x+dx*.25,(y*3+ny)*.25+5]],lit?"#fffbed":"#f3e2cb");
    }
  }
  c.fillStyle=skyGradient(c,0,108,0,232,["#bddde100","#d8e7e44d","#f8e5cddd"]);
  c.fillRect(0,108,720,212);c.restore();
  if(i===0){
    for(let j=0;j<22;j++){
      const x=425-j*4+Math.sin(j*.46)*12,y=101+j*3;
      c.fillStyle="#d7c8a5";c.fillRect(x,y,9,1.5);
    }
    for(let k=0;k<3;k++){
      const y=61-k*7,r=15-k*2;
      skyBox(c,468+k*1.5,y-5,16-k*3,6,1,"#7c4535");
      c.fillStyle="#ffd88e";for(let x=471+k*1.5;x<482-k;x+=4)c.fillRect(x,y-4,2,3);
      skyPath(c,[[476-r,y-6],[468,y-8],[476,y-13],[484,y-8],[476+r,y-6],[482,y-5],[467,y-5]],"#394e49");
    }
  }else if(i===1){
    c.strokeStyle="#e6c19a";c.lineWidth=1.2;c.beginPath();c.moveTo(387,108);c.quadraticCurveTo(421,142,459,107);c.stroke();
  }else if(i===4){
    c.fillStyle="#3a5263";c.fillRect(474,15,1.6,12);
    skyPath(c,[[475,15],[485,18],[475,20]],"#d88059");
  }
  for(let j=0;j<15;j++){
    const x=(j*181)%830-75,y=148+(j*19)%32;
    const g=c.createLinearGradient(0,y,0,y+12);
    g.addColorStop(0,"#faf5dd00");g.addColorStop(.5,"#eff1df85");g.addColorStop(1,"#dfe6d900");
    skyOval(c,x,y+6,60+j%4*13,6,g);
  }
  skyMountainPlates.set(i,tile);return tile;
}
function skyVoyageReleaseOffset(trip,station,ticks){
  const angle=(trip.seed+137*(trip.modules+trip.misses))*Math.PI/180;
  return 1.18*Math.sin(angle+2*Math.PI*(ticks%station.period)/station.period);
}
// Air stations share the docking rig; the horizon and the reference craft change with altitude.
function skyAirLandscape(c,i,count,shade,ms,span=720,height=320){
  const x0=360-span/2,top=160-height/2, edge=x0+span, bottom=top+height;
  const palette=[
    ["#529ac0","#b7d9dc","#f0d7b1"],["#387ea8","#98c8d9","#e8d6b7"],
    ["#193957","#598caf","#aacada"],["#0a1831","#193456","#5d9cbb"]
  ][i];
  const g=c.createLinearGradient(0,0,0,300);
  g.addColorStop(0,palette[0]);g.addColorStop(.62,palette[1]);g.addColorStop(1,palette[2]);
  c.fillStyle=g;c.fillRect(x0,top,span,height);
  if(i>=2 || shade>.32){
    c.fillStyle="#fff4d6";c.globalAlpha=i===3?.78:i===2?.47:.32;
    for(let n=0;n<Math.ceil(span*.12);n++){
      const x=x0+span*((127*n+38)%719)/719,y=top+(n*n*11+8)%149;
      const r=n%11===0?1.1:n%3===1?.86:.55;
      skyOval(c,x,y,r,r,"#fff6db");
      if(n%19===0){
        c.fillRect(x-2.6,y-.35,5.2,.7);c.fillRect(x-.35,y-2.6,.7,5.2);
      }
    }
    c.globalAlpha=1;
  }
  const approach=count/8,motion=skySceneryMotion?.matches?0:Math.sin(ms/15500);
  if(i<2){
    // Cloud decks stack below the cabin. At cruise level the airliner climbs to eye level.
    for(let row=0;row<3;row++){
      const base=157+row*39+approach*12;
      const color=["#dbe6e5","#fdecd6","#d4dfda"][row];
      const clouds=skyGradient(c,0,base-26,0,base+62,["#fff6df",color,"#94b4c4"]);
      c.fillStyle=clouds;c.beginPath();c.moveTo(x0-50,base+12);
      for(let j=0;j<Math.ceil(span/72)+2;j++){
        const x=x0+j*72-45+motion*(4+row*2),y=base+Math.sin(j*2.6+row)*9;
        c.bezierCurveTo(x+7,y-8,x+15,y-12,x+20,y-10);
        c.bezierCurveTo(x+25,y-32-(j%3)*5,x+49,y-20,x+52,y-5);
        c.quadraticCurveTo(x+64,y-10,x+72,y+2);
      }
      c.lineTo(edge+12,bottom);c.lineTo(x0-50,bottom);c.fill();
      for(let j=0;j<Math.ceil(span/58)+1;j++)skyOval(c,x0+28+j*58,base+12+(j*23%17),18+j*13%24,1.4,"#fff9e873");
    }
    if(i===0){
      c.save();c.translate(511+motion*13,81+approach*27);
      skyPath(c,[[-71,0],[-50,-2],[-67,-20],[-60,-20],[-36,-2],[40,-4],[53,-3],[64,1],[54,5],[-45,6]],"#ecede4");
      skyPath(c,[[-66,-20],[-59,-20],[-39,-5],[-51,-5]],"#d96d40");
      skyPath(c,[[-49,4],[60,2],[49,6],[-37,8]],"#718b99");
      skyPath(c,[[-14,1],[14,1],[-22,24],[-33,24]],"#a5b8c2");
      skyPath(c,[[-12,-2],[-36,-15],[-29,-15],[13,-2]],"#b6c8ca");
      c.fillStyle="#445f70";for(let j=0;j<15;j++)c.fillRect(-39+j*5,0,2.8,2.5);
      c.restore();
    }else{
      c.strokeStyle="#f7f0dcad";c.lineWidth=2;c.beginPath();c.moveTo(x0,108);c.quadraticCurveTo(106,88,217,91);c.stroke();
      skyPath(c,[[212,91],[220,89],[215,84],[219,84],[225,88],[234,89],[225,92],[215,96],[218,92]],"#eff5ed");
    }
  }else{
    // A distant Earth limb, with a thin illuminated atmospheric edge.
    const rim=171+approach*8,bend=i===3?94:28;
    for(const [dy,color] of [[-24,"#7aadd61a"],[-16,"#81b8d82a"],[-11,"#a6dfed44"],[-7,"#92d8e78f"],[-3,"#c8eff0"],[0,"#548aaa"],[8,"#48768e"]]){
      const arc=bend*((span/2+4)/375)**2;
      c.fillStyle=color;c.beginPath();c.moveTo(x0-4,rim+arc+dy);
      c.quadraticCurveTo(360,rim-arc+dy,edge+4,rim+arc+dy);
      c.lineTo(edge+4,bottom);c.lineTo(x0-4,bottom);c.fill();
    }
    for(let n=0;n<8;n++){
      const x=360+(n*123+60)%510-255,y=244+(n*39)%57;
      c.strokeStyle="#c2dbd294";c.lineWidth=2+n%3;c.beginPath();c.moveTo(x-35,y);
      c.bezierCurveTo(x-16,y+2,x+24,y-11,x+50,y-5);c.stroke();
    }
    if(i===2){
      c.save();c.translate(504+motion*8,87+approach*7);
      const balloon=c.createRadialGradient(-9,-11,3,0,2,29);
      balloon.addColorStop(0,"#fff6d3");balloon.addColorStop(1,"#caa781");
      skyOval(c,0,0,23,27,balloon);
      c.strokeStyle="#b4987c";c.lineWidth=1.2;
      for(const dx of [-12,0,12]){c.beginPath();c.moveTo(0,-26);c.quadraticCurveTo(dx*2,0,0,27);c.stroke();}
      skyRod(c,0,27,0,45,1.5,"#6b7979","#adb5a6","#f3e5c5");skyBox(c,-5,44,10,8,1.5,"#a97845");
      c.restore();
    }
  }
  c.fillStyle="rgba(19,29,57,"+shade*.65+")";c.fillRect(x0,top,span,height);
}
// Keep the scenery and the rig on separate, uniform scales. The landscape can
// crop at either side on a phone, but the full trolley excursion must stay visible.
function skyVoyageFrame(canvas,i,count,ms,offset=null,docking=null,drift=0,nextDrift=null){
  const W=canvas.clientWidth,H=canvas.clientHeight;if(!W || !H)return;
  const c=skyCanvas(canvas,W,H);c.save();
  const {second}=skySceneTime(ms),index=skyLightStops.findIndex(s=>s[0]>second);
  const a=skyLightStops[index-1],b=skyLightStops[index],t=(second-a[0])/(b[0]-a[0]);
  const shade=a[3]+(b[3]-a[3])*t;
  const air=i>=skyPeakArt.length;
  const bg=Math.min(H/320,W/308), span=W/bg, height=H/bg;
  const rig=Math.min(W/402,H/301),origin=W*352/720;
  c.save();c.translate(W/2,H/2);c.scale(bg,bg);c.translate(-360,-160);
  const x0=360-span/2,top=160-height/2;
  const extend=(draw)=>{
    draw();
    // Reflect only the outer scenery at very wide aspect ratios.
    for(let k=1;k*720<360+span/2;k++)for(const side of [-1,1]){
      c.save();c.translate(360+side*(720*k-.4),0);c.scale(k%2?-1:1,1);c.translate(-360,0);
      draw();c.restore();
    }
  };
  if(air){
    skyAirLandscape(c,i-skyPeakArt.length,count,shade,ms,span,height);
  }else{
    const sky=c.createLinearGradient(0,top,0,205);
    sky.addColorStop(0,skyColorMix(a[1],b[1],t));sky.addColorStop(1,skyColorMix(a[2],b[2],t));
    c.fillStyle=sky;c.fillRect(x0,top,span,height);
    const sun=360-Math.min(190,span*.31),sy=83;
    const halo=c.createRadialGradient(sun,sy,4,sun,sy,91);
    halo.addColorStop(0,shade>.42?"#f4fffa70":"#fff3c8c2");halo.addColorStop(1,"#fff9dc00");
    skyOval(c,sun,sy,91,91,halo);
    skyOval(c,sun,sy,15,15,shade>.42?"#fffae2":"#fff6d3");
    if(shade>.32){
      for(let j=0;j<94;j++){
        const x=x0+((j*577)%997)/997*span,y=top+(j*j*173+11)%139;
        if(Math.hypot(x-sun,y-sy)>22)skyOval(c,x,y,j%6?.66:1,j%6?.66:1,"#fff4dcb8");
      }
    }
    for(let j=0;j<17;j++){
      const x=x0+span*(j*257%379)/379,y=69+(j*31)%63;
      skyOval(c,x,y,14+(j*7%39),1.3+(j%3)*.45,"#fff7e634");
    }
    const zoom=1+count*.016;
    extend(()=>{c.save();c.beginPath();c.rect(-.3,0,720.6,320);c.clip();
      c.drawImage(skyMountainPlate(i),-458*(zoom-1),20-count*1.6,720*zoom,320*zoom);
      c.restore();});
    for(let k=0;k<3;k++){
      const col=["#527a83","#345867","#223e4a"][k];
      const ridge=[];
      for(let x=x0-5;x<=720-x0+12;x+=8){
        const y=216+k*34+Math.sin(x/57+k*9)*13+Math.cos(x/39)*6+Math.sin(x/11)*2;
        ridge.push([x,y]);
        if(k>0 && i<3){
          const h=(6+4*Math.sin(x*12)+4*Math.sin(x/32))*k;
          for(let j=0;j<3;j++){
            const r=(j+1)*1.48,tip=y-h+j*h*.22;
            skyPath(c,[[x-r,tip+h*.58],[x,tip],[x+r,tip+h*.58]],col);
          }
        }
      }
      skyPath(c,[...ridge,[721-x0,161+height/2],[x0-5,161+height/2]],col);
    }
    const dusk=skyGradient(c,0,70,0,166,["#18294500","#182945af"]);
    c.save();c.globalAlpha=shade;c.fillStyle=dusk;c.fillRect(x0,52,span,height);c.restore();
  }
  c.restore();
  c.translate(origin,H/2);c.scale(rig,rig);c.translate(-352,-160);
  // A dark steel deck keeps the registration marks visible in every sky phase.
  const cx=352,unit=air?70:110,y=239;
  const steel=skyGradient(c,0,235,0,259,["#708e93","#364f5e","#1e3440"]);
  const amber=skyGradient(c,0,231,0,247,["#fff8ce","#ffc45b","#d98c36"]);
  if(!air){
    skyPath(c,[[242,275],[469,275],[506,318],[583,320+H/rig],[156,320+H/rig],[214,306]],"#29414c");
    skyPath(c,[[229,287],[273,275],[355,282],[305,302],[211,308]],"#58757b");
    skyPath(c,[[305,302],[355,282],[417,285],[375,321],[301,343]],"#395461");
    skyPath(c,[[229,287],[262,276],[457,275],[477,290],[302,294]],"#91a1a0");
  }
  for(let x=204;x<=481;x+=69){
    skyRod(c,x,250,x+13,285,5,"#233a44","#49646b","#9ab1ad");
    skyRod(c,x+13,285,x+54,250,3,"#233a44","#49646b","#77948f");
    skyRod(c,x+13,285,x+13,250,3,"#233a44","#49646b","#77948f");
    if(air && (x===204 || x===480)){
      const glow=c.createRadialGradient(x+12,289,1,x+12,289,25);
      glow.addColorStop(0,"#a3f5f8be");glow.addColorStop(1,"#90cfea00");
      skyOval(c,x+12,293,25,25,glow);
      skyBox(c,x-3,278,30,11,5,"#254755");skyBox(c,x+1,287,22,3,1,"#98edfa");
    }
  }
  skyRod(c,214,285,494,285,5,"#1a3440","#49646b","#9ab1ad");
  skyPath(c,[[174,y],[208,y-11],[536,y-11],[504,y]],"#a0b1ac");
  skyPath(c,[[504,y],[536,y-11],[536,y+4],[504,y+17]],"#385764");
  skyBox(c,174,237,332,19,3,steel);
  skyBox(c,175,237,330,2,1,"#c3d4c8");
  for(let x=178;x<505;x+=13)skyBox(c,x,251,8,1.5,.65,"#6b8e91");
  for(const x of [187,511]){
    skyRod(c,x,211,x,236,3,"#273c4a","#668085","#b6c9c1");
    skyBox(c,x-4,204,8,9,3,"#753f35");skyBox(c,x-3,205,6,5,2,"#ffe8a8");
    const g=c.createRadialGradient(x,207,1,x,207,11);
    g.addColorStop(0,"#ffc87ca1");g.addColorStop(1,"#ffb76a00");skyOval(c,x,207,11,11,g);
  }
  for(let j=0;j<8;j++){
    const x=201+j*39;
    skyBox(c,x-2,239,31,11,2,"#203d48");skyBox(c,x,241,27,7,2,j<count?amber:"#526c74");
    if(j<count){
      skyOval(c,x+17,235,16,2,"#23354477");
      skyBox(c,x+1,223,25,13,2,"#344f55");skyBox(c,x+2,224,22,10,2,"#cfbe99");
      skyBox(c,x+3,226,20,6,1,"#3b5761");
      for(let q=0;q<3;q++)skyBox(c,x+5+q*6,227,4,4,.6,"#ffe3a2");
      if(j===1 || j===2){
        const roof=j===2?"#426d87":"#bdab7e";
        skyPath(c,[[x-1,225],[x+4,217],[x+28,217],[x+23,225]],roof);
        c.fillStyle="#9bc8c9";for(let k=0;k<3;k++)c.fillRect(x+5+6*k,219,1,5);
      }else if(j===5 || j===6){
        skyRod(c,x+12,225,x+12,209,2,"#293e48","#96aba8","#d3dbca");
        if(j===5){
          skyRod(c,x+4,212,x+20,210,1.8,"#293e48","#819797","#c8d8d2");
          skyOval(c,x+4,212,3,2,"#dab887");skyOval(c,x+20,210,3,2,"#dab887");
        }else{
          skyPath(c,[[x+4,208],[x+23,200],[x+19,208],[x+13,213]],"#ced7c4");
        }
      }else if(j===7){
        skyOval(c,x+13,225,12,10,"#accacb");c.fillStyle="#718c91";c.fillRect(x+1,225,24,4);
      }
    }
  }
  if(offset!==null){
    skyRod(c,338-W/rig,41,362+W/rig,41,4,"#2d4852","#65818a","#d5d4b9");
    const progress=docking?.progress??0,seat=progress*progress;
    const contact=docking?.contact??offset;
    const x=air?cx+unit*(offset+(contact-offset)*seat):cx+offset*unit*(docking?.miss?1:1-seat);
    const hang=152+seat*(docking?.miss?182:49);
    const observerCabin=nextDrift!=null;
    const v=cx+offset*unit;
    for(const px of [v-11,v+11]){
      skyOval(c,px,37,6,6,"#27404f");skyOval(c,px,37,3,3,"#afd1ca");
    }
    skyBox(c,v-18,36,36,14,4,"#1c3943");skyBox(c,v-16,37,32,10,3,"#d78c3c");
    skyBox(c,v-14,38,28,2,1,"#ffe0a4");
    for(const dx of [-9,-3,3,9])skyBox(c,v+dx-1,42,3,3,1,"#553f35");
    skyRod(c,cx+offset*unit,47,x,hang-13,2.7,"#334956","#718589","#d1cfc1");
    skyRod(c,x,hang-13,x-27,hang,2,"#293b49","#73817e","#d1cfc1");
    skyRod(c,x,hang-13,x+27,hang,2,"#293b49","#73817e","#d1cfc1");
    skyOval(c,x,hang-13,4,4,"#415663");skyOval(c,x-1,hang-14,2,2,"#f9d895");
    const shell=skyGradient(c,0,hang,0,hang+27,["#fff2be","#edac56","#cc6a30"]);
    skyBox(c,x-35,hang,70,28,observerCabin?11:6,"#1e3d49");
    skyBox(c,x-33,hang+1,66,23,observerCabin?10:5,shell);
    skyBox(c,x-27,hang+1,54,2,1,"#fff6d0");
    skyBox(c,x-29,hang+20,58,3,1,"#ffcf72");
    for(const dx of [-24,19])skyBox(c,x+dx,hang+25,6,3,1,"#98a9a2");
    if(observerCabin){
      skyBox(c,x-25,hang+5,50,13,5,"#234957");
      const dir=Math.sign(nextDrift);
      skyPath(c,[[x+dir*12,hang+11],[x,hang+6],[x,hang+9],[x-dir*11,hang+9],[x-dir*11,hang+13],[x,hang+13],[x,hang+16]],"#ffdf8c");
    }else for(let j=0;j<3;j++){
      const u=x-26+j*18;
      skyBox(c,u,hang+5,16,13,3,"#263f52");
      skyBox(c,u+1,hang+6,14,9,2,skyGradient(c,0,hang+6,0,hang+17,["#518098","#9dc4c2"]));
      skyPath(c,[[u+4,hang+7],[u+10,hang+7],[u+4,hang+13],[u+2,hang+13]],"#e2fff674");
    }
    skyPath(c,[[x-8,hang+27],[x+8,hang+27],[x,hang+38]],"#193541");
    skyPath(c,[[x-5,hang+29],[x+5,hang+29],[x,hang+35]],"#fff3cb");
    skyBox(c,cx-.6*unit-3,199,1.2*unit+6,17,3,"#143948");
    c.fillStyle="#8bf0db";c.fillRect(cx-.6*unit,202,1.2*unit,3);
    for(const xx of [cx-.6*unit,cx,cx+.6*unit])c.fillRect(xx-1,198,2,17);
    if(air && !docking){
      const aim=cx+unit*(offset+drift/100),release=cx+unit*offset;
      c.save();c.strokeStyle="#284856";c.lineWidth=3.5;
      c.beginPath();c.moveTo(release,hang+36);c.lineTo(aim,200);c.stroke();
      c.strokeStyle="#f8d397";c.lineWidth=2;c.setLineDash([3,3]);
      c.beginPath();c.moveTo(release,hang+36);c.lineTo(aim,200);c.stroke();c.restore();
      skyOval(c,aim,204,4.5,4.5,"#253f52");skyOval(c,aim,204,2.5,2.5,"#ffe5a0");
    }
  }
  c.restore();
}
