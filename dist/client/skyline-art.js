/* Clay diorama in oblique projection. Sprites are shaded once; the collider spans one tile width. */
const skyFloorSprites=new Map();
const skyScenery=new WeakMap();

function skyGradient(ctx,x0,y0,x1,y1,colors){
  const g=ctx.createLinearGradient(x0,y0,x1,y1);
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
  return g;
}
function skyBox(ctx,x,y,w,h,r,fill){
  const radius=Math.min(r,w/2,h/2);
  ctx.fillStyle=fill;
  ctx.beginPath();
  if(typeof ctx.roundRect==="function"){
    ctx.roundRect(x,y,w,h,radius);
  }else{
    const right=x+w,bottom=y+h;
    ctx.moveTo(x+radius,y);
    ctx.arcTo(right,y,right,bottom,radius);
    ctx.arcTo(right,bottom,x,bottom,radius);
    ctx.arcTo(x,bottom,x,y,radius);
    ctx.arcTo(x,y,right,y,radius);
    ctx.closePath();
  }
  ctx.fill();
}
function skyRod(ctx,x,y,xx,yy,size,dark,mid,shine){
  ctx.lineCap="round";
  function line(dx,dy,width,color){
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();
    ctx.moveTo(x+dx,y+dy);ctx.lineTo(xx+dx,yy+dy);ctx.stroke();
  }
  line(0,1,size,dark);line(0,-size*.09,size*.81,mid);line(-size*.09,-size*.24,size*.26,shine);
}
function skyLampCount(offset){
  const error=Math.abs(offset);
  return error<=.05?4:error<=.15?3:error<=.35?2:1;
}
function skyFacade(ctx,side){
  if(side)ctx.transform(1,.48,0,1,0,-7);
  else ctx.transform(1,-.10,0,1,25,5);
  return side?25:97;
}
function skyBraceFace(ctx,span,joints,flash){
  const beam=(x,y,xx,yy,width)=>skyRod(ctx,x,y,xx,yy,width,"#784414","#f4aa2c","#ffe399");
  const rivet=(x,y,r)=>{
    const dot=(size,color)=>{
      ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,size,0,2*Math.PI);ctx.fill();
    };
    dot(r,"#ffd168");dot(r*.72,"#563d28");
    if(flash){
      ctx.save();ctx.globalAlpha=flash;
      dot(r*1.8,"#ffd43a66");dot(r,"#fff9d3");ctx.restore();
    }
  };
  for(const x of [2,span-2])beam(x,3,x,30,4.4);
  for(const x of joints){
    skyBox(ctx,x-6.4,3,12.8,25,1.5,"#263f4b");
    beam(x-5,4,x+5,27,3.1);
    beam(x+5,4,x-5,27,3.1);
    rivet(x,15.5,2.6);
  }
  for(const [y,height] of [[0,5],[27,7]]){
    skyBox(ctx,-.45,y,span+.9,height,1.5,
      skyGradient(ctx,0,y,0,y+height,["#fff2b6","#ffc23c","#e3961e","#925015"]));
    for(const x of [2,span-2])rivet(x,y+height*.5,1.6);
  }
}
function skyDamperFace(ctx,span,joints,compression){
  skyBox(ctx,-.4,25,span+.8,9,1.4,"#164c65");
  skyBox(ctx,-.3,29.3,span+.6,4.7,1.4,
    skyGradient(ctx,0,29.3,0,34,["#6ce8ed","#25c6d7","#16839d"]));
  ctx.fillStyle="#a9fafd";ctx.fillRect(0,25+compression*2.4,span,1.7);
  for(const x of joints){
    // The chromed piston slides into its fixed blue sleeve.
    const top=4.4+compression*5.6;
    skyBox(ctx,x-5.5,4,11,23,1.5,"#234652");
    skyBox(ctx,x-1.7,top,3.4,14-top,.7,"#c5eff5");
    skyBox(ctx,x-3.9,13,7.8,13,1.3,
      skyGradient(ctx,x-3.9,0,x+3.9,0,["#157690","#87f7fb","#2cc8df","#0b748e"]));
    for(const y of [top,12.6,23.4]){
      skyBox(ctx,x-4.9,y,9.8,2.4,.7,"#133446");
      ctx.fillStyle="#9fc8cf";ctx.fillRect(x-4.1,y,8.2,.8);
    }
  }
}
let skyLandingTile;
function skyEngineeringTile(base,card,impact=0){
  // Compose both static and moving parts over the original panes. All animation
  // frames reuse one scratch canvas, including the dark-to-lit crossfade.
  let tile=impact?skyLandingTile:null;
  if(!tile){
    tile=document.createElement("canvas");tile.width=base.width;tile.height=base.height;
    if(impact)skyLandingTile=tile;
  }
  const ctx=tile.getContext("2d");
  ctx.clearRect(0,0,tile.width,tile.height);ctx.drawImage(base,0,0);
  for(const side of [true,false]){
    ctx.save();ctx.scale(2,2);ctx.translate(2,20);
    const span=skyFacade(ctx,side),joints=side?[]:[span/3,2*span/3];
    if(card==="brace")skyBraceFace(ctx,span,joints,impact);
    else skyDamperFace(ctx,span,joints,impact);
    ctx.restore();
  }
  return tile;
}
let skyClayGrain;
function skyTileSprite(site,card,light,terracotta,lamps=4){
  const key=[site,card,light||"amber",terracotta,light==="unlit"?0:lamps].join("/");
  if(skyFloorSprites.has(key))return skyFloorSprites.get(key);
  if(card==="brace" || card==="damper"){
    const tile=skyEngineeringTile(skyTileSprite(site,"normal",light,terracotta,lamps),card);
    skyFloorSprites.set(key,tile);return tile;
  }
  const tile=document.createElement("canvas");tile.width=256;tile.height=126;
  const ctx=tile.getContext("2d");ctx.scale(2,2);ctx.translate(2,20);
  const walls=[["#79b8a7","#3b9688","#266d65"],["#87c8ce","#4294a1","#245d70"],["#c2add3","#937da9","#5a557c"],["#aac9d4","#738ea3","#415e73"]];
  const [lit,mid,shade]=terracotta?["#e4a170","#cb7850","#975638"]:walls[site];
  const glow={aqua:"#acffdf",rose:"#ffbfcd"}[light]||"#ffdb77";
  // Both facade planes share the near corner. Skew the windows and clay trim with their face.
  function face(side){
    ctx.save();
    const span=skyFacade(ctx,side);
    skyBox(ctx,0,0,span,34,2.4,skyGradient(ctx,0,0,span,29,side?[mid,shade,"#284e51"]:[lit,mid,shade]));
    const count=side?1:3, ww=side?15:21;
    for(let i=0;i<count;i++){
      const wx=(span/count)*(i+.5)-ww/2;
      skyBox(ctx,wx-.9,6.4,ww+2.2,19.6,2.7,side?shade:lit);
      skyBox(ctx,wx,5.8,ww,18.8,2.3,"#744b35");
      const on=light!=="unlit" && (side?3:[2,1,4][i])<=lamps;
      const pane=colors=>skyBox(ctx,wx+1.9,7.6,ww-3.8,15,1.1,skyGradient(ctx,wx,7,wx+12,24,colors));
      pane(["#324b55","#627e84","#799598"]);
      if(on){
        ctx.save();ctx.globalAlpha=[0,.39,.60,.82,1][lamps]*(light==="work"?.70:1);
        pane(["#ed9c47",glow,"#fff1b5"]);ctx.restore();
      }
      ctx.fillStyle=on?"#946b40":"#50676a";
      ctx.fillRect(wx+ww*.49,7.6,1.3,15);ctx.fillRect(wx+2,14.9,ww-4,1.4);
    }
    const rim=side?["#dfc8a6","#bda185","#947961"]:["#fff0cc","#e8ceb0","#b59a7e"];
    for(const yy of [-1,28])skyBox(ctx,-.7,yy,span+1.4,6.1,2.2,skyGradient(ctx,0,yy,0,yy+6,rim));
    ctx.restore();
  }
  face(true);face(false);
  // Rounded rhomboid roof with raised stone lip and a recessed slate inset.
  ctx.save();ctx.transform(1,-.10,-.82,-.39,25,5);
  skyBox(ctx,0,0,97,30,4,skyGradient(ctx,0,0,90,30,["#f5debb","#fff0cc","#c3aa8f"]));
  skyBox(ctx,4,3,89,23,3,skyGradient(ctx,0,0,40,28,["#728287","#455f69","#344c58"]));
  ctx.restore();
  for(const [x,y] of [[0,-8],[97,-17],[24,3],[120,-7]]){
    skyBox(ctx,x-1,y-1,3.6,2.3,.9,"#eed2aa");
  }
  // A fixed fine stipple breaks up the perfectly smooth color of the clay.
  ctx.globalCompositeOperation="source-atop";
  if(!skyClayGrain){
    skyClayGrain=document.createElement("canvas");skyClayGrain.width=256;skyClayGrain.height=126;
    const grain=skyClayGrain.getContext("2d");grain.scale(2,2);grain.translate(2,20);
    let seed=4293;
    for(let i=0;i<2500;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const x=(seed&65535)/520,y=(seed>>>16)/1140-16;
      grain.fillStyle=i%2?"#fff2d915":"#3a2e2410";grain.fillRect(x,y,.55,.5);
    }
  }
  ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(skyClayGrain,0,0);
  skyFloorSprites.set(key,tile);return tile;
}
function skyFloor(ctx,x,y,w,h,site,card,light,index,lamps=4,pulse=0){
  // The image includes the roof above the anchor and the visible wall below it.
  const active=(card==="brace" || card==="damper") && pulse>0 && pulse<1;
  let tile=skyTileSprite(site,active?"normal":card,light,site===0 && index%3===1,lamps);
  if(active)tile=skyEngineeringTile(tile,card,Math.sin(Math.PI*pulse));
  ctx.drawImage(tile,x-w*64/122,y-h*20/34,w*128/122,h*63/34);
}
const skyRoofSprites=new Map();
function skyRoof(ctx,x,y,w,h,site){
  if(!skyRoofSprites.has(site)){
    const tile=document.createElement("canvas");tile.width=280;tile.height=120;
    const brush=tile.getContext("2d");brush.scale(2,2);brush.translate(70,48);
    const [sun,mid,dark,trim]=[
      ["#ffc096","#c96c45","#844434","#ffe0ad"],
      ["#b5d6d9","#537e90","#334e64","#e0e6ca"],
      ["#a8ddd4","#538f92","#355d6d","#e4cd92"]
    ][site];
    const back=[-65,-8],far=[35,-18],right=[65,-5],near=[-37,6];
    const ridgeL=[-40,-32],ridgeR=[35,-39.5];
    const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
    function plane(points,fill){
      brush.beginPath();brush.moveTo(...points[0]);
      for(const point of points.slice(1))brush.lineTo(...point);
      brush.closePath();brush.fillStyle=fill;brush.fill();
      brush.lineWidth=.8;brush.strokeStyle=fill;brush.lineJoin="round";brush.stroke();
    }
    plane([back,far,ridgeR,ridgeL],dark);
    plane([far,right,ridgeR],mid);
    plane([back,ridgeL,near],skyGradient(brush,-63,-36,-35,5,[mid,dark]));
    plane([ridgeL,ridgeR,right,near],skyGradient(brush,0,-39,7,5,[sun,mid,dark]));
    for(let i=1;i<10;i++){
      const a=mix(ridgeL,ridgeR,i/10),b=mix(near,right,i/10);
      skyRod(brush,...a,...b,1.35,dark,mid,sun);
    }
    if(site===0){
      for(const t of [.28,.54,.8]){
        const a=mix(ridgeL,near,t),b=mix(ridgeR,right,t);
        skyRod(brush,...a,...b,1.45,dark,mid,sun);
      }
    }
    for(const [a,b] of [[back,near],[near,right],[back,ridgeL],[ridgeL,near],[ridgeR,right],[ridgeL,ridgeR]]){
      skyRod(brush,...a,...b,2.8,dark,mid,trim);
    }
    skyRoofSprites.set(site,tile);
  }
  ctx.drawImage(skyRoofSprites.get(site),x-w*70/122,y-h*48/34,w*140/122,h*60/34);
}
function skyCraneScale(W,H){
  return Math.min(1.26,.68+W/1600,H/400);
}
function skyCraneX(W,s){return Math.max(50*s,W*.095);}
function skyCrane(ctx,W,H){
  if(W<=0 || H<=0)return;
  const s=skyCraneScale(W,H);
  const x=skyCraneX(W,s)/s,mast=25,beamY=33,end=W/s-12;
  const steel=(x0,y0,x1,y1,w)=>skyRod(ctx,x0,y0,x1,y1,w,"#926024","#efa72d","#ffdc60");
  ctx.save();ctx.scale(s,s);
  for(let y=beamY+8;y<H/s+mast;y+=mast*1.4){
    steel(x-mast/2,y,x+mast/2,y+mast*1.35,5);
    steel(x+mast/2,y+mast*1.35,x-mast/2,y+mast*1.4,4);
  }
  steel(x-mast/2,H/s,x-mast/2,beamY,7);steel(x+mast/2,H/s,x+mast/2,beamY,7);
  const left=Math.max(7,x-65);
  steel(x-7,26,x,7,4);steel(x,7,x+7,26,4);
  for(const anchor of [left+8,x+(end-x)*.56]){
    skyRod(ctx,x,7,anchor,26,2.3,"#304653","#536974","#d0dae0");
  }
  for(let a=left;a<end;a+=34){
    steel(a,beamY+7,Math.min(a+17,end),beamY-7,3.6);
    steel(Math.min(a+17,end),beamY-7,Math.min(a+34,end),beamY+7,3.6);
  }
  steel(left,beamY-7,end,beamY-7,6);steel(left,beamY+7,end,beamY+7,6);
  for(let i=0;i<3;i++){
    const a=left-3+i*8;
    skyBox(ctx,a,26,7.6,24,2,skyGradient(ctx,a,26,a+7,50,["#a4b7ba","#5d7381","#354653"]));
  }
  skyBox(ctx,x-6,35,42,31,5,skyGradient(ctx,x,35,x+18,65,["#ffe17b","#efa72d","#be701b"]));
  skyBox(ctx,x,39,32,19,3,"#754822");
  skyBox(ctx,x+1.4,40,29,16,2.5,skyGradient(ctx,x,40,x+13,56,["#d7f2df","#77b8c5","#37607a"]));
  steel(x+20,39,x+20,57,2.5);
  skyBox(ctx,x-6,63,42,4,2,"#3a4e59");
  ctx.restore();
}
// The simulation clock keeps one encounter continuous across floors and freezes it on pause.
const skyCameos=[
  ["climbUp",7.5],["aircraft",6.5],["talk",3.5],["resident",4.2],
  ["birds",7],["climbDown",7.5],["parachute",8.5]
];
function skyWorkCameo(run,tick,reduced){
  if(reduced || run.tutorial || run.seed==null)return null;
  const time=(run.clock+tick)/60-3;
  if(time<0)return null;
  const slot=Math.floor(time/12);
  // Rotate the opening encounter between games, reserving residents for a built tower.
  const start=run.seed%6;
  const [kind,duration]=skyCameos[(slot+start+(start>=3?1:0))%skyCameos.length];
  const p=(time%12)/duration;
  if(p>=1 || (kind==="resident" && run.floors.length<2))return null;
  return {kind,p,seed:run.seed*31+slot*17,air:kind==="aircraft" || kind==="birds" || kind==="parachute"};
}
function skySceneBackground(ctx,W,H,craneOpacity=1,height=0,ms=0,landmarks=[],album=false,work=false,cameo=null){
  skyPaintLandscape(ctx,W,H,height,ms,skySceneryMotion?.matches,landmarks,album,work);
  if(cameo?.air && typeof skyAirCameo==="function")skyAirCameo(ctx,W,H,cameo);
  if(craneOpacity<=0)return;
  let crane=skyScenery.get(ctx.canvas);
  if(!crane || crane.width!==ctx.canvas.width || crane.height!==ctx.canvas.height){
    crane=document.createElement("canvas");crane.width=ctx.canvas.width;crane.height=ctx.canvas.height;
    const brush=crane.getContext("2d");brush.scale(crane.width/W,crane.height/H);skyCrane(brush,W,H);
    skyScenery.set(ctx.canvas,crane);
  }
  ctx.save();ctx.globalAlpha=craneOpacity;ctx.drawImage(crane,0,0,W,H);ctx.restore();
}

function skyRibbons(ctx,x,y,w,p,reduced){
  const colors=["#ffce54","#f88371","#a4f2de","#a198fa","#fbf0d2","#49c3d0"];
  ctx.save();ctx.globalAlpha=Math.min(1,(1-p)*3);ctx.lineCap="round";
  for(let i=0;i<(reduced?8:30);i++){
    const side=i%2?1:-1,spread=((i*17)%29)/29,phase=i*1.71;
    const dx=side*w*(.28+p*(.38+spread)* (reduced ? .48 : 1.24));
    const dy=w*(-(.8+((i*7)%19)/25)*p+1.34*p*p)*(reduced ? .32 : 1);
    const cx=x+dx,cy=y+dy,angle=phase+p*(3+spread*4);
    const length=(.06+spread*.078)*w,twist=Math.sin(angle+p*5);
    ctx.save();ctx.translate(cx,cy);ctx.rotate(angle);
    ctx.strokeStyle=colors[i%colors.length];ctx.lineWidth=Math.max(1.8,w*.023*(.65+.35*Math.abs(twist)));
    ctx.beginPath();ctx.moveTo(-length*.5,0);
    ctx.bezierCurveTo(-length*.18,twist*length*.72,length*.16,-twist*length*.6,length*.5,1);
    ctx.stroke();ctx.restore();
  }
  ctx.restore();
}

function skyFloorLamps(floor){
  return floor.steadied?3:skyLampCount(floor.offset);
}
const skyOffsetsCache=new WeakMap();
function skyFloorOffsets(floors){
  const cached=skyOffsetsCache.get(floors);
  if(cached && cached.length===floors.length+1)return cached;
  const offsets=[0];
  for(const floor of floors)offsets.push(offsets[offsets.length-1]+floor.offset);
  skyOffsetsCache.set(floors,offsets);
  return offsets;
}
// Distances from the hook tip to the top anchor of the floor or pitched roof, in floor widths.
function skySlingHeight(roofLift){return roofLift ? .50 : .29;}
const skyPulleyMin=73,skyHookTip=15;
function skyWorkCamera(W,H,offsets,roofLift=false,followRoof=false,rig=null){
  const n=offsets.length-1,top=offsets[n];
  let left=followRoof?top-1.4:Math.min(...offsets,top-1.4),right=followRoof?top+1.4:Math.max(...offsets,top+1.4);
  if(rig?.travel!=null){
    // Reserve room at the ends of the stroke for the swinging load and wind drift.
    const margin=rig.wind===0 ? .30 : .40;
    left=Math.min(left,Math.min(rig.trolleyStart,rig.trolleyGoal)-rig.travel-margin);
    right=Math.max(right,Math.max(rig.trolleyStart,rig.trolleyGoal)+rig.travel+margin);
  }
  const liftGap=Math.max(44,H*.30);
  const headroom=(skyPulleyMin+skyHookTip)*skyCraneScale(W,H),sling=skySlingHeight(roofLift);
  const maxWidth=Math.max(1,(H*.89-headroom-liftGap)/(.32+sling));
  const w=Math.min(256,W/(right-left+.8),H*.55,maxWidth),h=w*.32;
  const highestFloorY=headroom+sling*w;
  const roofY=Math.max(H*.64,highestFloorY+h+liftGap,H*.80-n*h);
  return {w,x:(W-w*(left+right))/2,y:roofY+n*h,liftGap};
}
function skyTowerBounds(offsets){
  return {left:Math.min(-.87,...offsets.map(x=>x-.55)),right:Math.max(.87,...offsets.map(x=>x+.55)),
    above:(offsets.length-1)*.32+.42,below:.38};
}
const skyFoundations=new Map();
function skyFoundation(ctx,x,y,w,site){
  if(!skyFoundations.has(site)){
    const stamp=document.createElement("canvas");stamp.width=432;stamp.height=164;
    const brush=stamp.getContext("2d");drawSkyFoundation(brush,216,66,244,site);
    skyFoundations.set(site,stamp);
  }
  const unit=w/244;
  ctx.drawImage(skyFoundations.get(site),x-216*unit,y-66*unit,432*unit,164*unit);
}
function drawSkyFoundation(ctx,x,y,w,site){
  ctx.save();ctx.translate(x,y);ctx.scale(w/122,w/122);
  ctx.fillStyle="#293f443f";ctx.beginPath();ctx.ellipse(3,36,102,9,-.035,0,Math.PI*2);ctx.fill();
  // Three courses share the floors' front and return-face projection. Anchors sit on the bearing plate.
  function course(span,level,height,colors,detail){
    const side=span*.205,front=span-side,near=-span/2+side;
    function wall(isSide){
      const length=isSide?side:front;
      ctx.save();ctx.translate(isSide?-span/2:near,isSide?level-side*.48:level);
      ctx.transform(1,isSide ? .48 : -.10,0,1,0,0);
      skyBox(ctx,0,0,length,height,1.9,skyGradient(ctx,0,0,length*.3,height,isSide?[colors[1],colors[2]]:colors));
      if(detail){
        const count=isSide?2:5;
        for(let i=0;i<count;i++){
          const rib=length*(i+.5)/count;
          skyBox(ctx,rib-3,1,6,height-2,1.3,colors[2]);
          skyBox(ctx,rib-2,1,4,height-3,1,colors[0]);
        }
      }
      ctx.restore();
    }
    wall(true);wall(false);
    ctx.save();ctx.translate(near,level);ctx.transform(1,-.10,-1,-.48,0,0);
    skyBox(ctx,0,0,front,side,3,skyGradient(ctx,0,0,front,side,[colors[0],colors[1]]));ctx.restore();
  }
  course(191,29,10,["#ebd3ad","#baa181","#85765f"],false);
  const stone=[["#84ada2","#567d75","#37595a"],["#89b5ba","#557e88","#385568"],["#afa3b9","#81758f","#534c68"],["#99b6c2","#627e8d","#384e61"]][site];
  course(178,15,17,stone,true);
  course(184,10,6,["#fae8c5","#d4b996","#ac9277"],false);
  course(138,6,5,["#a6b5ad","#81968e","#516767"],false);
  for(const [ax,ay] of [[-63,-11],[-45,5],[79,-6],[54,-19]]){
    ctx.fillStyle="#576462";ctx.beginPath();ctx.ellipse(ax,ay,3.3,1.7,-.1,0,Math.PI*2);ctx.fill();
    skyBox(ctx,ax-2,ay-2.1,4,2.4,1,"#ddbc7e");
  }
  ctx.restore();
}
// Tip-normalized cantilever curve. A cross-section is perpendicular to the bent centreline.
function skyBeam(z,height,tip){
  const s=Math.max(0,Math.min(1,z/height)),slope=1.5*s*(2-s)*tip/height;
  const shift=tip*s*s*(3-s)/2+Math.max(0,z-height)*slope;
  return {shift,angle:Math.atan(slope)};
}
function skyBentFloor(ctx,pose,site,floor,index,offset,tip,n,light){
  const {x,y,w}=pose,h=w*.32;
  const tile=skyTileSprite(site,floor.card,light,site===0 && index%3===1,skyFloorLamps(floor));
  // When the change in rotation across one storey is subpixel at its edge,
  // one tangent plane gives the same visible bend without clipping triangles.
  if(1.5*Math.abs(tip)*w/(.32*n*n)<.65){
    const z=(index+.5)*h,section=skyBeam(z,n*h,tip*w);
    ctx.save();ctx.translate(x+w*offset+section.shift,y-z);ctx.rotate(section.angle);
    ctx.drawImage(tile,-w*64/122,-h*(.5+20/34),w*128/122,h*63/34);ctx.restore();
    return;
  }
  // Warp horizontal strips between rotated cross-sections. Adjacent storeys sample the same beam.
  function section(v){
    const z=(index+1-(63*v-20)/34)*h;
    const {shift,angle}=skyBeam(z,n*h,tip*w);
    const cx=x+w*offset+shift,cy=y-z,dx=w*64/122*Math.cos(angle),dy=w*64/122*Math.sin(angle);
    return [{x:cx-dx,y:cy-dy},{x:cx+dx,y:cy+dy}];
  }
  function triangle(a,b,c,origin,across,down,v,span){
    const mx=(a.x+b.x+c.x)/3,my=(a.y+b.y+c.y)/3;
    ctx.save();ctx.beginPath();
    for(const [i,p] of [a,b,c].entries()){
      const dx=p.x-mx,dy=p.y-my,pad=.65/(Math.hypot(dx,dy)||1);
      if(i===0)ctx.moveTo(p.x+dx*pad,p.y+dy*pad);else ctx.lineTo(p.x+dx*pad,p.y+dy*pad);
    }
    ctx.closePath();ctx.clip();
    ctx.transform(across.x-origin.x,across.y-origin.y,down.x-origin.x,down.y-origin.y,origin.x,origin.y);
    ctx.drawImage(tile,0,v*tile.height,tile.width,span*tile.height,0,0,1,1);
    ctx.restore();
  }
  const spans=n<=4?4:2;
  let [a,b]=section(0);
  for(let j=0;j<spans;j++){
    const [c,d]=section((j+1)/spans),other={x:b.x+c.x-d.x,y:b.y+c.y-d.y};
    triangle(a,b,c,a,b,c,j/spans,1/spans);
    triangle(d,c,b,other,b,c,j/spans,1/spans);
    a=c;b=d;
  }
}
function skyBuilding(ctx,pose,floors,offsets,tip,site,lit,light,workGlow=0,capped=false,fracture=null){
  const {x,y,w}=pose,h=w*.32;
  if(y-h*.6<ctx.canvas.clientHeight+1)skyFoundation(ctx,x,y,w,site);
  const first=Math.max(0,Math.floor((y-ctx.canvas.clientHeight)/h)-3);
  const last=Math.min(floors.length,Math.ceil(y/h)+3);
  for(let i=first;i<last;i++){
    if(fracture && i===Math.max(first,fracture.support)){
      ctx.save();
      const jointX=x+w*offsets[fracture.support],jointY=y-fracture.support*h;
      ctx.translate(jointX+fracture.dx,jointY+fracture.dy);
      ctx.rotate(fracture.angle);ctx.translate(-jointX,-jointY);
    }
    const floor=floors[i];
    const topY=y-(i+1)*h;
    const fraction=Math.min(1,Math.max(0,lit-i));
    function paint(tint){
      if(Math.abs(tip)*w>.18)skyBentFloor(ctx,pose,site,floor,i,offsets[i+1],tip,floors.length,tint);
      else skyFloor(ctx,x+w*offsets[i+1],topY,w,h,site,floor.card,tint,i,skyFloorLamps(floor));
    }
    paint(fraction===1?light:workGlow===1?"work":"unlit");
    if(workGlow>0 && workGlow<1){ctx.save();ctx.globalAlpha=workGlow;paint("work");ctx.restore();}
    if(fraction>0 && fraction<1){ctx.save();ctx.globalAlpha=fraction;paint(light);ctx.restore();}
  }
  if(fracture && Math.max(first,fracture.support)<last)ctx.restore();
  const n=floors.length;
  if(capped && n){
    const beam=skyBeam(n*h,n*h,tip*w);
    ctx.save();ctx.translate(x+w*offsets[n]+beam.shift,y-n*h);ctx.rotate(beam.angle);
    skyRoof(ctx,0,0,w,h,site);ctx.restore();
  }
}
function skyGround(ctx,W,H,pose){
  const groundY=pose.y+pose.w*.27;
  if(groundY>=H)return;
  ctx.fillStyle=skyGradient(ctx,0,groundY,0,H,["#abafa2","#829991","#677f79"]);
  ctx.fillRect(0,groundY,W,H-groundY);
  ctx.strokeStyle="#dce0c53d";ctx.lineWidth=1;ctx.beginPath();
  const spacing=Math.max(18,pose.w*.66);
  for(let x=(pose.x%spacing)-spacing;x<W+spacing;x+=spacing){
    ctx.moveTo(x,groundY);ctx.lineTo(x+(H-groundY)*.8,H);
  }
  ctx.stroke();
}
function skySmooth(t){t=Math.min(1,Math.max(0,t));return t*t*(3-2*t);}
function skyHook(ctx,x,y,s=1,trolleyX=x){
  if(s<=0)return;
  ctx.save();ctx.translate(x,0);ctx.scale(s,s);
  y/=s;
  const steel="#314757";
  const disc=(x,y,r,ink)=>{
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=ink;ctx.fill();
  };
  const rail=(trolleyX-x)/s;
  for(const side of [-1,1]){
    skyRod(ctx,rail+side*5,49,side*5,y,2.6,"#273846","#536972","#acbebf");
    disc(rail+side*13,39,6,steel);disc(rail+side*13,39,2.6,"#ffcf65");
  }
  skyBox(ctx,rail-18,41,36,11,3,steel);
  skyBox(ctx,rail-15,43,30,6,2,skyGradient(ctx,0,43,0,49,["#ffe685","#efa72d","#b5721e"]));
  ctx.strokeStyle=steel;ctx.lineWidth=3.4;ctx.lineCap="round";
  ctx.beginPath();ctx.arc(0,y+10,5,-Math.PI/2,Math.PI*.95);ctx.stroke();
  disc(0,y,9,steel);disc(0,y,7,skyGradient(ctx,0,y-7,0,y+7,["#ffdf73","#f6ad30","#bb7624"]));
  disc(0,y,3,steel);disc(-.6,y-.7,1,"#a5c0cc");
  ctx.restore();
}
function skyHoist(ctx,x,y,w,s,roofLift,retract=0,angle=0,trolleyX=x,pivot=0){
  // Keep both slings attached to the hook as they shorten, even if the trolley moves on.
  const suspended=y-skySlingHeight(roofLift)*w-skyHookTip*s;
  const hookY=suspended-Math.min(36*s,suspended-62*s)*retract,tipY=hookY+skyHookTip*s;
  // Split the lateral deflection between the main cable and both slings.
  const ratio=Math.max(0,(suspended-49*s)/Math.max(1,y-49*s));
  const hookX=trolleyX+(x-trolleyX)*ratio*(1-retract);
  if(retract<1){
    const anchors=roofLift?[[-.32,-.94],[.28,-1.16]]:[[-.40,-.20],[.37,-.25]];
    for(const [ax,ay] of anchors){
      const dx=w*ax,dy=w*.32*ay-pivot;
      const endX=hookX+((x-trolleyX)*(1-ratio)+dx*Math.cos(angle)-dy*Math.sin(angle))*(1-retract);
      const endY=tipY+(y+pivot+dx*Math.sin(angle)+dy*Math.cos(angle)-suspended-skyHookTip*s)*(1-retract);
      skyRod(ctx,hookX,tipY,endX,endY,Math.max(2,3*s),"#243540","#4f636f","#a8b9bb");
    }
  }
  skyHook(ctx,hookX,hookY,s,trolleyX);
}
function skyHoistRoofFrame(canvas,run,offsets,tip,progress,reduced,roofLift,rig=null,ms=0){
  const W=canvas.clientWidth,H=canvas.clientHeight,ctx=skyCanvas(canvas,W,H);
  const pose=skyWorkCamera(W,H,offsets,roofLift,!run.tutorial,rig),w=pose.w,h=w*.32,n=run.floors.length;
  const align=skySmooth(progress/.40),lower=skySmooth((progress-.40)/.30);
  const settle=skySmooth((progress-.70)/.16),retract=skySmooth((progress-.86)/.14);
  const bend=tip*(1-skySmooth(progress/.78)),beam=skyBeam(n*h,n*h,bend*w);
  const topX=pose.x+offsets[n]*w+beam.shift,topY=pose.y-n*h;
  const s=skyCraneScale(W,H);
  const room=Math.max(0,topY-skySlingHeight(true)*w-(skyPulleyMin+skyHookTip)*s);
  const lift=Math.min(room,w*(reduced ? .17 : .64));
  const side=topX>W/2?-1:1;
  const reach=Math.min(w*.95,Math.max(0,(side===1?W-topX:topX)-w*.57));
  const x=topX+side*reach*(1-align)*(reduced ? .22 : 1);
  const y=topY-lift*(1-lower)*(.78+.22*align);
  const angle=beam.angle*lower+(reduced?0:.038*Math.sin(align*Math.PI*2)*(1-lower)
    +.023*Math.sin(settle*2*Math.PI)*(1-settle));
  skySceneBackground(ctx,W,H,1,n,ms);skyGround(ctx,W,H,pose);
  skyBuilding(ctx,pose,run.floors,offsets,bend,run.site,n,"work");
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);skyRoof(ctx,0,0,w,h,run.site);ctx.restore();
  ctx.save();ctx.globalAlpha=1-retract;
  skyHoist(ctx,x,y,w,s,true,retract,angle);
  ctx.restore();
}
function skySealFrame(canvas,run,startOffsets,offsets,tip,light,zoom,lit,roofLift=startOffsets.length<offsets.length,rig=null,ms=0){
  const W=canvas.clientWidth,H=canvas.clientHeight,ctx=skyCanvas(canvas,W,H);
  const start=skyWorkCamera(W,H,startOffsets,roofLift,!run.tutorial,rig),bounds=skyTowerBounds(offsets),pad=Math.min(25,H*.075);
  const endW=Math.min(start.w*.88,(W-2*pad)/(bounds.right-bounds.left),(H-2*pad)/(bounds.above+bounds.below));
  const endX=(W-endW*(bounds.left+bounds.right))/2,endY=(H+endW*(bounds.above-bounds.below))/2;
  const p=skySmooth(zoom);
  const pose={x:start.x+(endX-start.x)*p,y:start.y+(endY-start.y)*p,w:start.w+(endW-start.w)*p};
  skySceneBackground(ctx,W,H,Math.max(0,1-p*2.7),run.floors.length*(1-p),ms);
  skyGround(ctx,W,H,pose);
  skyBuilding(ctx,pose,run.floors,offsets,tip*(1-p),run.site,lit,light,Math.max(0,1-3*p),true);
}
function skyCollapseFrame(canvas,run,entry,tip,progress,reduced,target,ms=0,landmarks=[]){
  const W=Math.max(260,canvas.clientWidth),H=canvas.clientHeight||320,ctx=skyCanvas(canvas,W,H);
  const floors=[...run.floors,{card:entry.card,offset:entry.offset}];
  const offsets=skyFloorOffsets(floors);
  const pose=skyWorkCamera(W,H,skyFloorOffsets(run.floors),floors.length===target,!run.tutorial,run.balance);
  const p=Math.max(0,(progress-.16)/.84),side=entry.side;
  skySceneBackground(ctx,W,H,1,floors.length-entry.collapsed*p,ms,landmarks);skyGround(ctx,W,H,pose);
  skyBuilding(ctx,pose,floors,offsets,tip,run.site,floors.length,"work",0,false,{
    support:entry.support,dx:side*pose.w*p,dy:(H+pose.w)*p*p,angle:side*(reduced?.04:.32)*p
  });
}
function skyHeightRuler(ctx,W,H,pose,n){
  const h=pose.w*.32,top=pose.y-n*h,x=W-7;
  ctx.save();ctx.font='600 11px system-ui, sans-serif';ctx.textAlign="right";ctx.textBaseline="middle";
  for(let i=n;i>=0;i--){
    const y=pose.y-i*h;
    if(y>H-2)break;
    const major=i===n || i%5===0;
    ctx.fillStyle=major?"#ffe1a0":"#eceada";
    ctx.fillRect(x-(major?10:5),y,major?10:5,major?2:1);
    if(major){
      const label=i*3+" m",width=Math.ceil(ctx.measureText(label).width)+9;
      skyBox(ctx,x-12-width,y-8,width,16,4,"#21454de8");
      ctx.fillStyle="#fff3d8";ctx.fillText(label,x-16,y+.5);
    }
  }
  ctx.fillStyle="#e8e6d79e";ctx.fillRect(x,top,1,Math.max(1,Math.min(H-2,pose.y)-top+1));ctx.restore();
}
function skyConstruction(canvas,run,motion,card,tick,release,transition,target,ms=0,landmarks=[]){
  const W=Math.max(260,canvas.clientWidth),H=canvas.clientHeight||320,ctx=skyCanvas(canvas,W,H);
  const n=run.floors.length,tops=skyFloorOffsets(run.floors),top=tops[n];
  const roofLift=n+1===target;
  const pose=skyWorkCamera(W,H,tops,roofLift,!run.tutorial,run.balance);
  let enter=1;
  if(transition){
    const start=skyWorkCamera(W,H,transition.from,transition.from.length===target,!run.tutorial,transition.rig);
    enter=skySmooth((performance.now()-transition.started)/280);
    for(const key of ["x","y","w"])pose[key]=start[key]+(pose[key]-start[key])*enter;
  }
  const cameraHeight=transition?(transition.from.length-1)*(1-enter)+n*enter:n;
  const reduced=typeof skySceneryMotion!=="undefined" && skySceneryMotion?.matches;
  const cameo=skyWorkCameo(run,tick,reduced);
  skySceneBackground(ctx,W,H,1,cameraHeight,ms,landmarks,false,true,cameo);
  const {w,x:baseX,y:baseY}=pose,h=w*.32,roof=baseY-n*h;
  const roofX=baseX+w*(top+motion.x);
  const tilt=n?skyBeam(n*h,n*h,motion.x*w).angle:0;
  skyGround(ctx,W,H,pose);
  if(cameo && !cameo.air && cameo.kind!=="resident")skySiteCameo(ctx,W,H,pose,run,tops,motion.x,cameo);
  if(run.balance && (run.balance.zone || Math.abs(run.balance.center)>=.15)){
    const y=Math.max(48,roof-54);
    const labelX=Math.max(25,Math.min(W-25,baseX));
    ctx.save();ctx.strokeStyle="#e5f5de";ctx.lineWidth=1.5;ctx.setLineDash([3,4]);
    ctx.beginPath();ctx.moveTo(baseX,y);ctx.lineTo(baseX,Math.min(baseY,H));ctx.stroke();
    skyBox(ctx,labelX-24,y-15,48,16,4,"#21454de8");
    ctx.font="11px system-ui, sans-serif";ctx.textAlign="center";ctx.fillStyle="#f5ffe8";
    ctx.fillText(baseX<0?"← 地基":baseX>W?"地基 →":"地基中线",labelX,y-3);ctx.restore();
  }
  skyBuilding(ctx,pose,run.floors,tops,motion.x,run.site,n,"work",0,n===target);
  if(cameo?.kind==="resident")skySiteCameo(ctx,W,H,pose,run,tops,motion.x,cameo);
  skyHeightRuler(ctx,W,H,pose,n);
  const landing=run.balance??run.practiceLanding;
  if(landing?.safe && !release?.impact){
    const [lo,hi]=landing.safe,limit=landing.limit;
    // Use horizontal contact coordinates even when the roof is tilted.
    ctx.save();ctx.translate(roofX,roof);ctx.transform(1,Math.tan(tilt),0,1,0,0);
    ctx.fillStyle="#934431";ctx.fillRect(-limit*w,-7,2*limit*w,7);
    if(lo<=hi){
      ctx.fillStyle="#58edff";ctx.fillRect(lo*w,-7,(hi-lo)*w,7);
      for(const x of [lo*w,hi*w]){
        ctx.fillStyle="#093e51";ctx.fillRect(x-2,-10,4,11);
        ctx.fillStyle="#9ef9ff";ctx.fillRect(x-1,-9,2,9);
      }
    }
    ctx.restore();
  }
  if(run.damage>=60 && n){
    ctx.save();ctx.translate(roofX,roof);ctx.rotate(tilt);
    ctx.strokeStyle="#713f35";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(w*.24,0);
    ctx.lineTo(w*.19,h*.38);ctx.lineTo(w*.23,h*.58);ctx.lineTo(w*.15,h);ctx.stroke();ctx.restore();
  }
  const wind=run.balance?.wind??skylineWind(run.site,n+1,run.age+tick,run.strong);
  const s=skyCraneScale(W,H),flagX=W-24*s,speed=Math.min(1,Math.abs(wind)/8);
  skyRod(ctx,flagX,26*s,flagX,6*s,2.5*s,"#4a6261","#859797","#c2c7ac");
  ctx.fillStyle="#d64d36";ctx.beginPath();ctx.moveTo(flagX,6*s);
  ctx.lineTo(flagX+s*(5+speed*15)*(wind<0?-1:1),s*(21-speed*10));
  ctx.lineTo(flagX,16*s);ctx.fill();
  ctx.strokeStyle="#1c5459";ctx.lineWidth=1.5;ctx.setLineDash([4,4]);ctx.beginPath();
  ctx.moveTo(roofX,roof-39);ctx.lineTo(roofX,roof);ctx.stroke();ctx.setLineDash([]);
  const zone=run.balance?.zone;
  if(zone && !release?.impact){
    const left=zone[0]*w,right=zone[1]*w,mid=(left+right)/2;
    ctx.save();ctx.translate(roofX,roof);ctx.transform(1,Math.tan(tilt),0,1,0,0);
    ctx.fillStyle="#aaffb6b5";ctx.fillRect(left,-22,right-left,14);
    ctx.strokeStyle="#194f3c";ctx.lineWidth=2;ctx.strokeRect(left,-22,right-left,14);
    const side=Math.sign(mid),label=side*(w*.54+18);
    ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(mid,-22);ctx.lineTo(label-side*15,-28);ctx.stroke();
    ctx.textAlign="center";ctx.font="bold 12px system-ui, sans-serif";
    skyBox(ctx,label-18,-37,36,17,4,"#154b37");ctx.fillStyle="#d3ffcf";ctx.fillText("稳楼",label,-24);
    ctx.restore();
  }
  const hookOrigin=run.balance?.travel!=null?baseX:baseX+w*top;
  const trolleyX=hookOrigin+w*(motion.trolley??motion.hook);
  const load=release??motion,dx=w*(load.hook-(load.trolley??load.hook));
  const minY=(skyPulleyMin+skyHookTip)*s+skySlingHeight(roofLift)*w;
  const levelY=Math.max(minY,roof-h-pose.liftGap-(1-enter)*h*(roofLift ? .18 : .65));
  const lean=Math.atan2(dx,Math.max(.55*w,levelY+h*.5-49*s));
  const angle=reduced?0:Math.max(-.10,Math.min(.10,-.45*lean));
  const hangingY=levelY-(reduced?0:Math.min(6*s,dx*Math.sin(lean)*.5));
  const descent=release?Math.min(1,(tick-release.tick)/(run.dropTicks??21)):0;
  let px=trolleyX+dx,py=hangingY,rotation=angle,compression=1;
  if(release){
    const drift=run.balance?.suspension && descent<1
      ? skyFlightDrift(run,release.tick,tick-release.tick)
      : (release.windDrift??0)*descent**2;
    px=hookOrigin+w*(release.hook+(run.driftTime??.07)*descent*release.velocity+drift);
    py+=(roof+Math.tan(tilt)*(px-roofX)-h-hangingY)*descent*descent;
    rotation+=(tilt-angle)*descent*descent;
  }
  const impact=release?.impact;
  if(impact){
    const p=impact.progress;
    px=roofX+w*impact.offset;py=roof-h+Math.tan(tilt)*w*impact.offset;
    if(impact.mark==="MISS"){
      const direction=Math.sign(impact.offset)||1;
      const slide=Math.min(1,p/.40);
      px+=direction*w*(.56*(1-(1-slide)**2)+.54*p*p);
      const fall=Math.max(0,(p-.16)/.84);
      py+=(H-roof+2*w)*fall*fall;
      rotation=tilt+direction*(impact.reduced ? .2 : 1.12)*p*p;
    }else{
      rotation=tilt;
      compression=1-.075*Math.sin(p*Math.PI*2)*Math.exp(-4*p);
    }
  }
  if(!release || descent<1){
    ctx.save();ctx.globalAlpha=.08+.13*descent;ctx.fillStyle="#202e2e";ctx.beginPath();
    ctx.ellipse(roofX+(px-roofX)*.24,roof+1,w*.36,h*.095,0,0,2*Math.PI);ctx.fill();ctx.restore();
  }
  if(run.tutorial && n>=3 && !release){
    skyHoist(ctx,trolleyX,hangingY,w,s,roofLift,1);return;
  }
  ctx.save();ctx.translate(px,py+h);ctx.rotate(rotation);ctx.scale(1,compression);
  const seated=impact && impact.mark!=="MISS";
  const pulse=seated && !impact.unsafe && !impact.reduced ? impact.progress : 0;
  if(!seated || impact.progress<1)skyFloor(ctx,0,-h,w,h,run.site,card,"unlit",n,4,pulse);
  if(seated){
    ctx.globalAlpha=skySmooth(impact.progress);
    skyFloor(ctx,0,-h,w,h,run.site,card,"work",n,skyFloorLamps(impact),pulse);
  }
  if(roofLift){
    ctx.globalAlpha=1;
    skyRoof(ctx,0,-h,w,h,run.site);
  }
  ctx.restore();
  const retract=release && reduced?1:skySmooth(descent/.38);
  skyHoist(ctx,trolleyX+dx,hangingY,w,s,roofLift,retract,angle,trolleyX,h);
  if(!release && (run.tutorial?n<2:run.site===0&&n<3)){
    ctx.setLineDash([2,5]);ctx.lineWidth=1;ctx.strokeStyle="#335255";ctx.beginPath();ctx.moveTo(px,py+h);ctx.lineTo(px,roof);ctx.stroke();ctx.setLineDash([]);
  }
  if(impact?.mark==="PERFECT" && !impact.unsafe)skyRibbons(ctx,px,roof,w,impact.ribbonProgress,impact.reduced);
  if(transition?.ribbons){
    const p=(performance.now()-transition.ribbons)/920;
    if(p<1)skyRibbons(ctx,baseX+w*(top+motion.x),roof+h,w,p,false);
  }
}

function skyCameoDot(ctx,x,y,rx,ry,color){
  ctx.fillStyle=color;ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fill();
}
function skyCameoHead(ctx,worker,mouth=0){
  const dot=(...args)=>skyCameoDot(ctx,...args);
  dot(0,0,8.3,7.4,"#583d33");
  dot(0,1,7.4,6.4,skyGradient(ctx,-4,-4,4,7,["#ffe9bc","#efa773"]));
  if(worker){
    dot(0,-4.3,9,7.2,skyGradient(ctx,-4,-11,5,0,["#fffdd9","#ffd766","#d48123"]));
    skyBox(ctx,-1.5,-11.7,3,8,1.4,"#fff0b1");
    skyBox(ctx,-10,-4.5,20,3.3,1.6,"#915418");
    skyBox(ctx,-10,-5.3,20,2.8,1.4,"#ffd651");
  }else{
    dot(-2,-5.5,6,3.4,"#523436");dot(4.2,-4.1,3.8,3.4,"#694747");
    dot(-3,-6.6,2.4,.7,"#966450");
  }
  for(const side of [-1,1]){
    dot(side*2.9,.9,.94,1.28,"#382d32");
    dot(side*5,2.5,1.55,.86,"#e28566");
  }
  if(mouth>.2)dot(0,4,1.6,.55+mouth,"#743633");
  else{
    ctx.strokeStyle="#713930";ctx.lineWidth=1;ctx.beginPath();
    ctx.moveTo(-1.7,3.6);ctx.quadraticCurveTo(0,5.5,1.7,3.6);ctx.stroke();
  }
}
function skyClimber(ctx,worker,stride,seed,walk=0){
  const shirt=worker?"#2684a1":["#e95557","#5f62ce","#199482"][seed%3];
  for(const side of [-1,1]){
    // Opposite hand and foot rise together, with the raised knee tucked out.
    const reach=stride*side,knee=side*(6-2*reach),boot=23+5*reach;
    skyRod(ctx,side*3,14,knee,boot-4,5,"#233647","#365979","#6295b8");
    skyRod(ctx,knee,boot-4,side*6,boot,4.2,"#233647","#365979","#6295b8");
    skyBox(ctx,side*6-3,boot,6,3.3,1.5,"#352d36");
    const elbow=side*(10-reach),handX=side*(12-5*walk),handY=17*walk-1-6.4*reach;
    skyRod(ctx,side*4,8,elbow,8-3*reach,4,"#263f52",shirt,"#88c4d6");
    skyRod(ctx,elbow,8-3*reach,handX,handY,3.7,"#263f52",shirt,"#88c4d6");
    skyCameoDot(ctx,handX,handY,2.2,2.8,worker?"#fff1c6":"#ffbc85");
  }
  skyBox(ctx,-6.4,5,12.8,11,3.3,skyGradient(ctx,-6,5,5,17,[shirt,shirt,"#27445b"]));
  if(worker){
    for(const x of [-5.7,1.2])skyBox(ctx,x,6,4.5,9,1.5,"#ff7335");
    skyBox(ctx,-5.9,11,11.8,1.9,.8,"#ffec8e");
  }
  skyCameoHead(ctx,worker);
}
function skyCabGreeting(ctx,x,s,p,seed){
  const peek=skySmooth(Math.min(p,1-p)/.18);
  ctx.save();ctx.translate(x,0);ctx.scale(s,s);
  ctx.globalAlpha*=peek;
  skyBox(ctx,1.7,40,17.4,15.7,2.2,"#234457");
  ctx.beginPath();ctx.rect(-11,25,32,32);ctx.clip();
  ctx.translate(11-5*peek,68-23*peek);ctx.rotate(-.16*peek);
  skyBox(ctx,-5,5,12,12,3,"#2485ac");
  const wave=Math.sin(p*8*Math.PI);
  skyRod(ctx,-3,8,-11+2*wave,3,4,"#27526c","#2d95b2","#91cede");
  skyCameoDot(ctx,-11+2*wave,2,2.4,3.5,"#fff1ce");
  skyCameoHead(ctx,true,Math.abs(Math.sin(p*10*Math.PI)));
  ctx.restore();

  const appear=skySmooth((Math.min(p,1-p)-.13)/.1);
  if(!appear)return;
  const size=Math.max(12.5,12*s),w=size*4.1,h=size*1.88;
  const left=Math.max(3,x+8*s-w),top=69*s+4*(1-appear);
  const lines=["你好呀","辛苦啦","加油呀","看好你","我在呢"];
  ctx.save();ctx.globalAlpha*=appear;
  skyBox(ctx,left,top+1.6,w,h,9,"#234753b8");
  skyBox(ctx,left,top,w,h,9,"#fff5dc");
  ctx.beginPath();ctx.moveTo(x-10*s,top+2);ctx.lineTo(x+5*s,57*s);
  ctx.lineTo(x,top+2);ctx.fill();
  ctx.fillStyle="#273f4a";ctx.font="bold "+size+"px system-ui, sans-serif";
  ctx.textAlign="center";ctx.textBaseline="middle";
  ctx.fillText(lines[seed%lines.length],left+w/2,top+h/2);
  ctx.restore();
}

const skyResidentVisits=new WeakMap();
function skyResidentRoom(canvas,H,pose,run,tops,tip,seed){
  const n=run.floors.length,h=pose.w*.32;
  if(!n)return null;
  const roomAt=index=>{
    // Match the front pane centres and lamp order in skyTileSprite, then
    // project the chosen pane with the same bent cross-section as its floor.
    const lamps=skyFloorLamps(run.floors[index]);
    const pane=[1,0,2][seed%(lamps===4?3:lamps>=2?2:1)];
    const u=(pane+.5)*97/3,dx=(25+u-62)*pose.w/122;
    const z=h*(index+1-(5-.10*u+15.1)/34);
    const {shift,angle}=skyBeam(z,n*h,tip*pose.w);
    return {index,angle,x:pose.x+pose.w*tops[index+1]+shift+dx*Math.cos(angle),
      y:pose.y-z+dx*Math.sin(angle)};
  };
  const visit=skyResidentVisits.get(canvas);
  if(visit?.seed===seed&&visit.run===run.id)return visit.index<n?roomAt(visit.index):null;
  let room=roomAt(Math.max(0,n-2));
  if(room.y+h*.66>H)room=roomAt(n-1);
  skyResidentVisits.set(canvas,{run:run.id,seed,index:room.index});
  return room;
}
function skyResidentEntry(ctx,room,w,p,seed){
  const open=skySmooth(Math.min(p,1-p)/.14);
  ctx.save();ctx.translate(room.x,room.y);ctx.rotate(room.angle);
  ctx.scale(w/122,w*.32/34);ctx.transform(1,-.10,0,1,0,0);
  ctx.globalAlpha*=open;
  skyBox(ctx,-8.5,-7.5,17,15,1,skyGradient(ctx,0,-7,0,6,["#914728","#ffc26a","#fff0ad"]));
  skyBox(ctx,-9,6.8,18,1.8,.6,"#714943");
  // The ladder rolls down from the sill and retracts after the resident enters.
  const bottom=6+26*open;
  for(let y=9;y<bottom;y+=5)skyRod(ctx,-5,y,5,y,1.3,"#453b38","#c79760","#ffe1ac");
  for(const x of [-5,5])skyRod(ctx,x,5,x,bottom,1.6,"#453b38","#c79760","#ffe1ac");
  const climb=skySmooth((p-.09)/.57),enter=skySmooth((p-.65)/.24);
  ctx.beginPath();ctx.rect(-8.5,-7.5,17,bottom+9.5);ctx.clip();
  ctx.translate((seed%2?1:-1)*14*enter,22-25*climb);
  const scale=.41-.11*enter;
  ctx.scale(scale,scale);
  const stride=Math.sin(climb*6*Math.PI)+.5*Math.sin(enter*4*Math.PI);
  skyClimber(ctx,false,stride,seed,skySmooth(enter*4));
  ctx.restore();
}
function skySiteCameo(ctx,W,H,pose,run,tops,tip,event){
  const {kind,p,seed}=event;
  if(kind==="resident"){
    const room=skyResidentRoom(ctx.canvas,H,pose,run,tops,tip,seed);
    if(room)skyResidentEntry(ctx,room,pose.w,p,seed);
    return;
  }
  const s=skyCraneScale(W,H),x=skyCraneX(W,s);
  if(kind==="talk")return skyCabGreeting(ctx,x,s,p,seed);
  const t=kind==="climbUp"?1-p:p,y=34+(H/s-20)*t;
  ctx.save();ctx.translate(x,0);ctx.scale(s,s);
  // The driver disappears behind the cab at the top and below the stage at the bottom.
  ctx.beginPath();ctx.rect(-16,67,32,H/s);ctx.clip();
  ctx.translate(0,y);
  skyClimber(ctx,true,Math.sin(y*Math.PI/19),seed);
  ctx.restore();
}
