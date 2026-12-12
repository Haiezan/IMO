// Coordinates are in metres. The stage, map, steering and recovery all use this layout.
export const ISLANDS = [
  {id:"meadow", name:"镜谷草甸", x:-11, z:11, top:0x99d471, edge:0x568c56, cliff:0xb58159},
  {id:"spire", name:"风雷高塔", x:-11, z:-11, top:0xbaa4db, edge:0x7967b1, cliff:0x70699f, needs:"rescue"},
  {id:"tide", name:"潮汐神殿", x:11, z:-11, top:0xffdc91, edge:0xf3b968, cliff:0xc98752, needs:"fork"},
  {id:"clock", name:"鸣星钟楼", x:11, z:11, top:0x81b2b9, edge:0x447e90, cliff:0x61668e, needs:"sluice"},
  {id:"moon", name:"月影岛", x:0, z:0, top:0xb5c0fb, edge:0x7879ac, cliff:0x5e5980, needs:"secretWay"}
];

export const BRIDGES = [
  {x:-11, z:0, angle:0, needs:"rescue", clue:"救出芽角鹿，让青藤连起两岸"},
  {x:0, z:-11, angle:Math.PI/2, needs:"fork", clue:"找守风人选择航线"},
  {x:11, z:0, angle:0, needs:"sluice", clue:"开启神殿的两道潮闸"},
  {x:-3.5, z:3.5, angle:-Math.PI/4, needs:"secretWay", clue:"接下任务并赢得一场 3D 对决"}
];

// Each triplet is a solid prop's centre and safe turning radius.
export const OBSTACLES = [
  [-17,11,1.1],[-14,6,.95],[-8,9,.92],[-7,16,1],[-13,17.4,.75],
  [-11,-15,1.7],[-7,-7,.9],[-14,-11,1],[-15,-5.8,.9],
  [15.5,-11,1.05],[8,-14.8,.85],[8,-7,.85],[11,-11,1.35],
  [11,9,1.75],[6,12,.9],[16,12,.9],[8,16,1],[14,16,1]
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

export function nextTask(flags, state, wins){
  for(const id of ["guide","seed","dew","rescue","beacon","fork"])
    if(!has(flags,id))return id;
  if(!has(flags,"sluice"))return (has(flags,"forkSun") !== !!state.puzzle) ? "north" : "south";
  for(const id of ["chime","crown","chest"])if(!has(flags,id))return id;
  if(!has(flags,"owl"))return state.escort?"beacon":"owl";
  return has(flags,"secretWay",wins) && !has(flags,"secret") ? "secret" : null;
}

export function available(flags, wins, key){
  if(key==="north" || key==="south")return has(flags,"fork") && !has(flags,"sluice");
  if(key==="fork")return has(flags,"beacon") && !has(flags,key);
  const unlocked={guide:true,seed:has(flags,"guide"),dew:has(flags,"guide"),
    rescue:has(flags,"seed") && has(flags,"dew"),beacon:has(flags,"rescue"),
    chest:has(flags,"rescue"),owl:has(flags,"beacon"),secret:has(flags,"secretWay",wins),
    chime:has(flags,"sluice"),crown:has(flags,"chime")};
  return unlocked[key] && !has(flags,key);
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
    if(x>=-6 && x<=-1 && Math.abs(z+x)<=1.1 && has(flags,"secretWay",wins))ground=true;
  }
  if(!ground)return false;
  for(const prop of OBSTACLES)
    if((x-prop[0])**2+(z-prop[1])**2<prop[2]**2)return false;
  return true;
}

// On-demand breadth-first routing, followed by line-of-sight smoothing.
// A half-metre grid is enough for the narrowest bridge. No search runs per frame.
const WIDTH=81, HALF=40;
const indexOf=(x,z)=>(z+HALF)*WIDTH+x+HALF;
const point=i=>({x:((i%WIDTH)-HALF)/2,z:(Math.floor(i/WIDTH)-HALF)/2});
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
  const previous=new Int16Array(WIDTH*WIDTH).fill(-1);
  const queue=new Int16Array(WIDTH*WIDTH);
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
    const index=queue[start++], p=point(index);
    if(Math.hypot(p.x-to.x,p.z-to.z)<.8 && clearLine(p,to,flags,wins)){
      found=index;
      break;
    }
    for(const delta of [1,-1,WIDTH,-WIDTH]){
      const n=index+delta;
      if(previous[n]!==-1)continue;
      const next=point(n);
      if(passable(next.x,next.z,flags,wins) && passable((next.x+p.x)/2,(next.z+p.z)/2,flags,wins)){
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
  }
  return trip;
}
