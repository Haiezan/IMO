// Coordinates are in metres. The stage, map, steering and recovery all use this layout.
export const ISLANDS = [
  {id:"meadow", name:"镜谷草甸", x:-11, z:11, top:0x99d471, edge:0x568c56, cliff:0xb58159},
  {id:"spire", name:"风雷高塔", x:-11, z:-11, top:0xbaa4db, edge:0x7967b1, cliff:0x70699f, needs:"rescue"},
  {id:"tide", name:"潮汐神殿", x:11, z:-11, top:0xffdc91, edge:0xf3b968, cliff:0xc98752, needs:"fork"},
  {id:"clock", name:"鸣星钟楼", x:11, z:11, top:0x81b2b9, edge:0x447e90, cliff:0x61668e, needs:"sluice"},
  {id:"wind", name:"云帆崖", x:-33, z:11, top:0xb3e5cf, edge:0x6bbfb5, cliff:0x4a839b, needs:"rescue"},
  {id:"crystal", name:"晶辉洞窟", x:33, z:-11, top:0x9b96ca, edge:0x7266a8, cliff:0x4a447f, needs:"sluice"},
  {id:"moon", name:"月影岛", x:0, z:0, top:0xb5c0fb, edge:0x7879ac, cliff:0x5e5980, needs:"secretWay"}
];

export const BRIDGES = [
  {x:-11, z:0, angle:0, needs:"rescue", clue:"救出芽角鹿，让青藤连起两岸"},
  {x:0, z:-11, angle:Math.PI/2, needs:"fork", clue:"找守风人选择航线"},
  {x:11, z:0, angle:0, needs:"sluice", clue:"开启神殿的两道潮闸"},
  {x:-22,z:11,angle:Math.PI/2,needs:"rescue",clue:"草甸西边的藤桥通往云帆崖"},
  {x:22,z:-11,angle:Math.PI/2,needs:"sluice",clue:"神殿东边的栈桥通往晶辉洞窟"},
  {x:-3.5, z:3.5, angle:-Math.PI/4, needs:"secretWay", clue:"接下任务并赢得一场 3D 对决"}
];

// Each triplet is a solid prop's centre and safe turning radius.
export const OBSTACLES = [
  [-17,11,1.1],[-14,6,.95],[-8,9,.92],[-7,16,1],[-13,17.4,.75],
  [-11,-15,1.7],[-7,-7,.9],[-14,-11,1],[-15,-5.8,.9],
  [15.5,-11,1.05],[8,-14.8,.85],[8,-7,.85],[11,-11,1.35],
  [11,9,1.75],[6,12,.9],[16,12,.9],[8,16,1],[14,16,1],
  [-33,5,.93],[-32,14,1.05],[-38,15,.89],[-28,15.5,.82],
  [28,-14,1],[36,-16.1,1.17],[38,-6.7,.97],[29.5,-7,.82]
];

export const POINTS = {
  guide:{x:-11,z:11.5,label:"守桥人",task:"和守桥人说话"},
  seed:{x:-16,z:8,label:"星籽",task:"在野花丛采集星籽"},
  dew:{x:-6,z:13,label:"泉眼",task:"从泉眼取一滴晨露"},
  rescue:{x:-11,z:5,label:"冰晶牢笼",task:"救出被困的芽角鹿"},
  chest:{x:-15,z:15,label:"弹跳宝箱",task:"跳落在宝箱旁的踏板上"},
  beacon:{x:-11,z:-12,label:"风向仪",task:"读懂塔顶的风向"},
  fork:{x:-5.5,z:-11,label:"守风人",task:"选一条穿过海雾的航线"},
  north:{x:12,z:-16,label:"日之闸",task:"转动金色日轮"},
  south:{x:12,z:-6,label:"月之闸",task:"转动银色月轮"},
  chime:{x:8.25,z:5.75,label:"三声钟",task:"敲响三声钟"},
  crown:{x:11,z:14,label:"钟楼守卫",task:"挑战守卫 · 岩背犰"},
  kite:{x:-28,z:12.5,label:"断线风筝",task:"云帆崖 · 修补风筝",side:"wind"},
  launch:{x:-29,z:8,label:"乘风起跳",task:"跳上风台穿过双环",side:"wind"},
  wind:{x:-38.5,z:8,label:"云帆鼯",task:"邀请云帆鼯同行",side:"wind"},
  lens:{x:28,z:-11,label:"分光石板",task:"晶辉洞窟 · 读石板",side:"crystal"},
  red:{x:31,z:-16,label:"赤光柱",task:"点亮赤光柱",side:"crystal"},
  green:{x:38,z:-12,label:"绿光柱",task:"点亮绿光柱",side:"crystal"},
  blue:{x:33,z:-6,label:"蓝光柱",task:"点亮蓝光柱",side:"crystal"},
  crystal:{x:33,z:-11,label:"棱冠犀",task:"邀请棱冠犀同行",side:"crystal"},
  secret:{x:0,z:0,label:"星光洞",task:"拜访月影岛的夜翼蝠"}
};

// A small variation persists across a reload. It determines a lost owl's perch
// and the wind code on the tower, never the value of the reward.
const PERCHES = [[-16,-15],[-16,-8],[-6,-15]];
export function locations(variation){
  const [x,z] = PERCHES[variation % PERCHES.length];
  return {...POINTS, owl:{x,z,label:"迷路的磁羽鸮",task:"找回迷路的磁羽鸮"}};
}

export function has(flags, key, wins=0){
  if(key==="fork")return flags.includes("forkSun") || flags.includes("forkMoon");
  if(key==="secretWay")return flags.includes("guide") && wins>0;
  return !key || flags.includes(key);
}

export const RAYS={
  red:{bit:1,paint:0xff505c,hero:"fire"},
  green:{bit:2,paint:0x68fa88,hero:"grass"},
  blue:{bit:4,paint:0x50bfff,hero:"water"}
};
const mixes=[{mask:3,name:"黄",paint:0xffdc4c},{mask:6,name:"青",paint:0x4feee7},{mask:5,name:"品红",paint:0xff6bc2}];
export const spectrum=state=>mixes[state.variation%mixes.length];
export function nextSideTask(side,state){
  if(side==="wind")return !state.sail?"kite":state.sail===1?"launch":"wind";
  if(side!=="crystal")return null;
  if(!state.rays)return "lens";
  const missing=spectrum(state).mask & ~state.rays;
  for(const id in RAYS)if(RAYS[id].bit & missing)return id;
  return "crystal";
}

const opening=["guide","seed","dew","rescue","beacon","fork"],finale=["chime","crown","chest"];
export function nextTask(flags, state, wins){
  for(const id of opening)
    if(!has(flags,id))return id;
  if(!has(flags,"sluice"))return (has(flags,"forkSun") !== !!state.puzzle) ? "north" : "south";
  for(const id of finale)if(!has(flags,id))return id;
  if(!has(flags,"owl"))return state.escort?"beacon":"owl";
  return has(flags,"secretWay",wins) && !has(flags,"secret") ? "secret" : null;
}

const requires={guide:null,seed:"guide",dew:"guide",rescue:"seed",beacon:"rescue",fork:"beacon",
  chest:"rescue",owl:"beacon",secret:"secretWay",chime:"sluice",crown:"chime"};
export function available(flags, wins, key, state){
  const side=POINTS[key]?.side;
  if(side){
    if(has(flags,side) || !has(flags,side==="wind"?"rescue":"sluice"))return false;
    if(!state)return key==="kite"||key==="lens";
    if(RAYS[key])return !!state.rays && !(RAYS[key].bit & state.rays);
    return nextSideTask(side,state)===key;
  }
  if(key==="north" || key==="south")return has(flags,"fork") && !has(flags,"sluice");
  if(key==="rescue" && !has(flags,"dew"))return false;
  return requires[key]!==undefined && has(flags,requires[key],wins) && !has(flags,key);
}

export function insideIsland(island,x,z){
  const dx=Math.abs(x-island.x), dz=Math.abs(z-island.z);
  if(island.id==="moon")return dx*dx+dz*dz<=2.85**2;
  return dx<=8 && dz<=8 && dx+dz<=12.5;
}

export function passable(x,z,flags,wins){
  let ground=false;
  for(const island of ISLANDS)if(insideIsland(island,x,z)){
    ground=has(flags,island.needs,wins);
    break;
  }
  if(!ground){
    if(Math.abs(x+11)<=1.08 && Math.abs(z)<=3 && has(flags,"rescue"))ground=true;
    if(Math.abs(x)<=3 && Math.abs(z+11)<=1.08 && has(flags,"fork"))ground=true;
    if(Math.abs(x-11)<=1.08 && Math.abs(z)<=3 && has(flags,"sluice"))ground=true;
    if(Math.abs(x+22)<=3 && Math.abs(z-11)<=1.08 && has(flags,"rescue"))ground=true;
    if(Math.abs(x-22)<=3 && Math.abs(z+11)<=1.08 && has(flags,"sluice"))ground=true;
    if(x>=-6 && x<=-1 && Math.abs(z+x)<=1.1 && has(flags,"secretWay",wins))ground=true;
  }
  if(!ground)return false;
  for(const prop of OBSTACLES)
    if((x-prop[0])**2+(z-prop[1])**2<prop[2]**2)return false;
  return true;
}

// On-demand breadth-first routing, followed by line-of-sight smoothing.
// A half-metre grid is enough for the narrowest bridge. No search runs per frame.
const HALF_X=84, HALF_Z=40, WIDTH=2*HALF_X+1, CELLS=WIDTH*(2*HALF_Z+1);
const indexOf=(x,z)=>(z+HALF_Z)*WIDTH+x+HALF_X;
const gridX=i=>((i%WIDTH)-HALF_X)/2, gridZ=i=>(Math.floor(i/WIDTH)-HALF_Z)/2;
const point=i=>({x:gridX(i),z:gridZ(i)});
const previous=new Int16Array(CELLS),queue=new Int16Array(CELLS),directions=[1,-1,WIDTH,-WIDTH];
// Cache tested cells and midpoints until the set of open routes changes.
// Bits 0..3 mark tested edges, 4..7 mark traversable ones.
const edges=new Uint8Array(CELLS);
let openRoutes=-1;
function prepareRoutes(flags,wins){
  let mask=0;
  for(const bridge of BRIDGES)mask=mask*2+Number(has(flags,bridge.needs,wins));
  if(mask!==openRoutes){openRoutes=mask;edges.fill(0);}
  previous.fill(-1);
}
function clearLine(from,to,flags,wins){
  const dx=to.x-from.x, dz=to.z-from.z;
  const steps=Math.ceil(Math.hypot(dx,dz)*12);
  for(let i=1;i<=steps;i++)
    if(!passable(from.x+dx*i/steps,from.z+dz*i/steps,flags,wins))return false;
  return true;
}

export function pathTo(from,to,flags,wins){
  if(!to || !passable(to.x,to.z,flags,wins))return [];
  if(clearLine(from,to,flags,wins))return [to];
  prepareRoutes(flags,wins);
  let start=0, end=0, found=-1;
  // The exact position may be beside a rock. Seed all four visible neighbours.
  for(let x=Math.floor(from.x*2);x<=Math.ceil(from.x*2);x++)
    for(let z=Math.floor(from.z*2);z<=Math.ceil(from.z*2);z++){
      const i=indexOf(x,z);
      if(clearLine(from,point(i),flags,wins)){
        queue[end++]=i;
        previous[i]=i;
      }
    }
  while(start<end){
    const index=queue[start++], x=gridX(index), z=gridZ(index);
    if((x-to.x)**2+(z-to.z)**2<.64 && clearLine({x,z},to,flags,wins)){
      found=index;
      break;
    }
    for(let i=0;i<4;i++){
      const n=index+directions[i];
      if(previous[n]!==-1)continue;
      if(!(edges[index] & (1<<i))){
        const nx=gridX(n),nz=gridZ(n);
        edges[index]|=1<<i;
        if(passable(nx,nz,flags,wins) && passable((nx+x)/2,(nz+z)/2,flags,wins))
          edges[index]|=16<<i;
      }
      if(edges[index] & (16<<i)){
        previous[n]=index;
        queue[end++]=n;
      }
    }
  }
  if(found<0)return [];
  const reverse=[to], path=[];
  while(true){
    reverse.push(point(found));
    if(previous[found]===found)break;
    found=previous[found];
  }
  let anchor=from;
  for(let i=reverse.length-1;i>=0;i--){
    while(i>0 && clearLine(anchor,reverse[i-1],flags,wins))i--;
    anchor=reverse[i];
    path.push(anchor);
  }
  return path;
}

// During assisted travel, arrive on the camera side of a character or a
// mechanism. Stopping on its far side can hide the player entirely.
export function approach(from,point,yaw,flags,wins){
  const dx=Math.sin(yaw), dz=Math.cos(yaw);
  for(const side of [0,.85,-.85]){
    const to={x:point.x+1.36*dx+side*dz,z:point.z+1.36*dz-side*dx};
    if(passable(to.x,to.z,flags,wins))return pathTo(from,to,flags,wins);
  }
  return pathTo(from,point,flags,wins);
}

export function restoreTrip(saved,flags,wins,variation){
  const valid=saved?.v===1;
  const trip={v:1,x:-11,z:15,yaw:Math.PI,active:0,puzzle:0,escort:false,clock:0,variation};
  if(valid){
    if(Number.isFinite(saved.x) && Number.isFinite(saved.z) && passable(saved.x,saved.z,flags,wins)){
      trip.x=saved.x;
      trip.z=saved.z;
    }
    if(Number.isFinite(saved.yaw))trip.yaw=saved.yaw;
    if(Number.isFinite(saved.clock))trip.clock=Math.max(0,Math.min(240,saved.clock));
    if(Number.isInteger(saved.variation) && saved.variation>=0 && saved.variation<=5)trip.variation=saved.variation;
    trip.active=saved.active===1?1:0;
    trip.puzzle=Number(saved.puzzle===1 && has(flags,"fork") && !has(flags,"sluice"));
    trip.escort=saved.escort===true && available(flags,wins,"owl");
    // Optional fields keep existing v1 snapshots and the main quest intact.
    if(has(flags,"rescue") && (saved.sail===1 || saved.sail===2))trip.sail=saved.sail;
    if(has(flags,"sluice") && Number.isInteger(saved.rays) && saved.rays>=8 && saved.rays<=15)
      trip.rays=8 | (saved.rays & spectrum(trip).mask);
    const side=saved.side;
    if((side==="wind"||side==="crystal") && available(flags,wins,nextSideTask(side,trip),trip))trip.side=side;
  }
  return trip;
}
