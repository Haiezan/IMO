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
  skyPath(c,[[0,177],[61,149],[118,161],[184,113],[225,129],[268,104],[314,127],[361,95],[407,114],[461,85],[499,104],[567,93],[608,114],[665,87],[720,115],[720,320],[0,320]],"#a2b8ba");
  skyPath(c,[...ridge,[720,320],[0,320]],rock);
  for(let j=1;j<ridge.length-1;j++){
    const [x,y]=ridge[j],[nx,ny]=ridge[j+1];
    const toe=[x-28-(j*7)%39,y+56+(j*17)%80];
    skyPath(c,[[x,y],[nx,ny],toe],ny>y?shadow:sun);
    if(i>=2 && Math.min(y,ny)<(i===4?100:78)){
      const dy=i===3?11:16+(j*7)%18;
      skyPath(c,[[x,y],[nx,ny],[nx-6,ny+dy*.46],[(x+nx)/2-6,(y+ny)/2+dy*.36],[x-8,y+dy]],ny>y?"#bbd1d7":"#f3f3df");
    }
  }
  if(i===0){
    for(let j=0;j<22;j++){
      const x=425-j*4+Math.sin(j*.46)*12,y=101+j*3;
      c.fillStyle="#d7c8a5";c.fillRect(x,y,9,1.5);
    }
    c.fillStyle="#394e49";c.fillRect(467,54,18,9);
    skyPath(c,[[461,55],[473,49],[476,44],[480,49],[490,54],[484,57],[466,57]],"#594f47");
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
function skyAirLandscape(c,i,count,shade,ms){
  const palette=[
    ["#529ac0","#b7d9dc","#f0d7b1"],["#387ea8","#98c8d9","#e8d6b7"],
    ["#193957","#598caf","#aacada"],["#0a1831","#193456","#5d9cbb"]
  ][i];
  const g=c.createLinearGradient(0,0,0,300);
  g.addColorStop(0,palette[0]);g.addColorStop(.62,palette[1]);g.addColorStop(1,palette[2]);
  c.fillStyle=g;c.fillRect(0,0,720,320);
  if(i>=2 || shade>.32){
    c.fillStyle="#fff4d6";c.globalAlpha=i===3?.78:i===2?.47:.32;
    for(let n=0;n<50;n++)c.fillRect((127*n+38)%719,(n*n*11+8)%123,n%7===0?2:1,1.3);
    c.globalAlpha=1;
  }
  const approach=count/8,motion=skySceneryMotion?.matches?0:Math.sin(ms/15500);
  if(i<2){
    // Cloud decks stack below the cabin. At cruise level the airliner climbs to eye level.
    for(let row=0;row<3;row++){
      const base=157+row*39+approach*12;
      c.fillStyle=["#d9e4df","#ebeadc","#d4dfda"][row];c.beginPath();c.moveTo(-40,base+12);
      for(let j=0;j<=12;j++){
        const x=j*72-45+motion*(4+row*2),y=base+Math.sin(j*2.6+row)*8;
        c.quadraticCurveTo(x+18,y-18-(j%3)*4,x+52,y);
        c.quadraticCurveTo(x+64,y-4,x+72,y+2);
      }
      c.lineTo(750,320);c.lineTo(-40,320);c.fill();
    }
    if(i===0){
      c.save();c.translate(550+motion*13,66+approach*37);
      skyPath(c,[[-71,0],[-50,-2],[-67,-20],[-60,-20],[-36,-2],[40,-4],[53,-3],[64,1],[54,5],[-45,6]],"#ecede4");
      skyPath(c,[[-49,4],[60,2],[49,6],[-37,8]],"#718b99");
      skyPath(c,[[-14,1],[14,1],[-22,24],[-33,24]],"#a5b8c2");
      skyPath(c,[[-12,-2],[-36,-15],[-29,-15],[13,-2]],"#b6c8ca");
      c.fillStyle="#445f70";for(let j=0;j<15;j++)c.fillRect(-39+j*5,0,2.8,2.5);
      c.restore();
    }else{
      c.strokeStyle="#f7f0dcad";c.lineWidth=2;c.beginPath();c.moveTo(15,108);c.quadraticCurveTo(106,88,193,91);c.stroke();
      skyPath(c,[[188,91],[196,89],[191,84],[195,84],[201,88],[210,89],[201,92],[191,96],[194,92]],"#eff5ed");
    }
  }else{
    // A distant Earth limb, with a thin illuminated atmospheric edge.
    const rim=171+approach*8,bend=i===3?94:28;
    for(const [dy,color] of [[-7,"#92d8e78f"],[-3,"#c8eff0"],[0,"#548aaa"],[8,"#48768e"]]){
      c.fillStyle=color;c.beginPath();c.moveTo(-15,rim+bend+dy);
      c.quadraticCurveTo(369,rim-bend+dy,735,rim+bend+dy);
      c.lineTo(735,320);c.lineTo(-15,320);c.fill();
    }
    for(let n=0;n<8;n++){
      const x=(n*123+60)%750,y=244+(n*39)%57;
      c.strokeStyle="#c2dbd294";c.lineWidth=2+n%3;c.beginPath();c.moveTo(x-35,y);
      c.bezierCurveTo(x-16,y+2,x+24,y-11,x+50,y-5);c.stroke();
    }
    if(i===2){
      c.save();c.translate(565+motion*8,78+approach*7);
      const balloon=c.createRadialGradient(-9,-11,3,0,2,29);
      balloon.addColorStop(0,"#fff6d3");balloon.addColorStop(1,"#caa781");
      skyOval(c,0,0,23,27,balloon);
      c.strokeStyle="#b4987c";c.lineWidth=1.2;
      for(const dx of [-12,0,12]){c.beginPath();c.moveTo(0,-26);c.quadraticCurveTo(dx*2,0,0,27);c.stroke();}
      skyRod(c,0,27,0,45,1.5,"#6b7979","#adb5a6","#f3e5c5");skyBox(c,-5,44,10,8,1.5,"#a97845");
      c.restore();
    }
  }
  c.fillStyle="rgba(19,29,57,"+shade*.65+")";c.fillRect(0,0,720,320);
}
function skyVoyageFrame(canvas,i,count,ms,offset=null,docking=null,drift=0,nextDrift=null){
  const W=canvas.clientWidth,H=canvas.clientHeight;if(!W || !H)return;
  const c=skyCanvas(canvas,W,H);c.save();c.scale(W/720,H/320);
  const {second}=skySceneTime(ms),index=skyLightStops.findIndex(s=>s[0]>second);
  const a=skyLightStops[index-1],b=skyLightStops[index],t=(second-a[0])/(b[0]-a[0]);
  const shade=a[3]+(b[3]-a[3])*t;
  const air=i>=skyPeakArt.length;
  if(air)skyAirLandscape(c,i-skyPeakArt.length,count,shade,ms);
  else{
    const sky=c.createLinearGradient(0,0,0,235);
    sky.addColorStop(0,skyColorMix(a[1],b[1],t));sky.addColorStop(1,skyColorMix(a[2],b[2],t));
    c.fillStyle=sky;c.fillRect(0,0,720,320);
    skyOval(c,585,45,12,12,shade>.42?"#eee6d1":"#ffe7af");
    // Approach the summit as each module seats; the portal uses fixed screen coordinates.
    const zoom=1+count*.016;
    c.drawImage(skyMountainPlate(i),-458*(zoom-1),18-count*2,720*zoom,320*zoom);
    c.fillStyle="rgba(22,38,67,"+shade*.8+")";c.fillRect(0,0,720,320);
    skyPath(c,[[0,244],[55,226],[125,237],[196,209],[265,215],[320,239],[388,226],[450,234],[504,212],[594,231],[674,209],[720,218],[720,320],[0,320]],"#405e63");
    skyPath(c,[[0,283],[85,254],[142,260],[207,237],[306,257],[405,248],[482,236],[562,249],[652,232],[720,243],[720,320],[0,320]],"#29434c");
  }
  // A dark steel deck keeps the registration marks visible in every sky phase.
  const cx=352,unit=air?70:110,y=239;
  skyPath(c,[[174,y],[208,y-11],[536,y-11],[504,y]],"#7f9998");
  skyPath(c,[[174,y],[504,y],[504,y+11],[174,y+11]],"#203944");
  for(let x=204;x<=481;x+=69){
    skyRod(c,x,250,x+13,285,5,"#233a44","#49646b","#9ab1ad");
    skyRod(c,x+13,285,x+54,250,3,"#233a44","#49646b","#77948f");
  }
  for(let j=0;j<8;j++){
    const x=201+j*39;
    skyBox(c,x,238,27,7,2,j<count?"#ffd58c":"#526c74");
    if(j<count){
      skyBox(c,x+2,225,22,11,2,"#799595");
      c.fillStyle="#bfe9dc";c.fillRect(x+5,228,16,3);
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
    skyRod(c,24,41,697,41,4,"#2d4852","#65818a","#d5d4b9");
    const progress=docking?.progress??0,seat=progress*progress;
    const contact=docking?.contact??offset;
    const x=air?cx+unit*(offset+(contact-offset)*seat):cx+offset*unit*(docking?.miss?1:1-seat);
    const hang=152+seat*(docking?.miss?182:49);
    const observerCabin=nextDrift!=null;
    skyBox(c,cx+offset*unit-15,34,30,13,4,"#b28c56");
    skyRod(c,cx+offset*unit,47,x,hang-13,2.7,"#334956","#718589","#d1cfc1");
    skyRod(c,x,hang-13,x-27,hang,2,"#293b49","#73817e","#d1cfc1");
    skyRod(c,x,hang-13,x+27,hang,2,"#293b49","#73817e","#d1cfc1");
    skyBox(c,x-35,hang,70,28,observerCabin?11:4,observerCabin?"#577787":"#325364");skyBox(c,x-31,hang+3,62,18,3,"#dfb779");
    if(observerCabin){
      skyBox(c,x-25,hang+5,50,13,5,"#234957");
      const dir=Math.sign(nextDrift);
      skyPath(c,[[x+dir*12,hang+11],[x,hang+6],[x,hang+9],[x-dir*11,hang+9],[x-dir*11,hang+13],[x,hang+13],[x,hang+16]],"#ffdf8c");
    }else for(let j=0;j<3;j++)skyBox(c,x-23+j*17,hang+6,12,10,2,"#668e9a");
    skyPath(c,[[x-5,hang+29],[x+5,hang+29],[x,hang+35]],"#fff3cb");
    c.fillStyle="#204657";c.fillRect(cx-.6*unit,203,1.2*unit,13);
    c.fillStyle="#8bf0db";c.fillRect(cx-.6*unit,202,1.2*unit,3);
    for(const xx of [cx-.6*unit,cx,cx+.6*unit])c.fillRect(xx-1,198,2,17);
    if(air && !docking){
      const aim=cx+unit*(offset+drift/100),release=cx+unit*offset;
      c.save();c.strokeStyle="#f8d397";c.lineWidth=2;c.setLineDash([3,3]);
      c.beginPath();c.moveTo(release,hang+36);c.lineTo(aim,200);c.stroke();c.restore();
      skyOval(c,aim,204,4.5,4.5,"#253f52");skyOval(c,aim,204,2.5,2.5,"#ffe5a0");
    }
  }
  c.restore();
}
