import * as T from "./three.module.min.js";
import { randomSequence } from "./world-kit.js";

const BLOCK=16, half=BLOCK/2;
const ivory=0xfff5d8, deep=0x314465, aqua=0x67ceef, orange=0xff8929, red=0xfa5354;
const paint=[0xff9f6a,0xffd372,0x80d4c7,0x97c1f5,0xf7a8ad,0xe99266];
const cars=[0xe94f42,0xffbc18,0x21bbaf,0x619af9,0xf8f2cb];
const asphalt={city:0x74839d,park:0xe5b177,forest:0xbd8054,snow:0xb0dcec,desert:0x9e7569,future:0x414671};

function shop(p,s,z,color,floors,sign,night) {
  const wall=s*9.55, trim=night?0xbac3f3:ivory;
  const h=floors*2.85+3.65;
  p.box(color,s*13.55,h/2,z,8,h,7.86)
    .box(trim,s*13.55,h,z,8.3,.29,8.11)
    .box(0x4e647f,s*13.55,h+.22,z,8.1,.16,7.98)
    .box(color,s*13.55,h+.57,z+.8,4.4,.7,3.6)
    .box(trim,wall,3.52,z,.58,.23,8)
    .box(deep,wall-s*.04,1.51,z,.16,2.79,7.04)
    .box(night?0xffc262:0x4386ad,wall-s*.15,1.51,z,.116,2.37,6.72);
  for(const j of [-3,-1,1,3]) p.box(trim,wall-s*.23,1.5,z+j,.12,2.7,.127);
  for(let floor=0;floor<floors;floor++){
    const y=5.06+floor*2.85;
    for(let j=-1;j<=1;j++){
      const center=z+2.41*j;
      p.box(trim,wall,y,center,.22,1.92,1.63)
        .box(night?0xffd387:0x5289b0,wall-s*.14,y,center,.103,1.664,1.383)
        .box(trim,wall-s*.21,y-.937,center,.36,.171,1.83)
        .box(trim,wall-s*.207,y+.3,center,.085,.091,1.41);
    }
  }
  for(let i=0;i<11;i++){
    const tint=i%2?trim:sign, pos=z+(i-5)*.636;
    p.box(tint,wall-s*.718,3.05,pos,1.29,.145,.636,0,0,.306*s)
      .box(tint,wall-s*1.303,2.771,pos,.119,.322,.636);
  }
  // Hanging enamel sign and a row of potted flowers at the café windows.
  p.box(deep,wall-s*.789,4.388,z+3.17,1.81,.098,.108)
    .tube(sign,wall-s*1.446,3.864,z+3.17,1.061,.188,1.061,Math.PI/2)
    .star(trim,wall-s*1.446,3.913,z+3.17,.678,.678,.221);
  for(const d of [-1,1]) {
    p.box(0x9d593e,wall-s*.539,.453,z+2.373*d,.58,.496,1.88);
    for(const m of [-1,0,1])
      p.gem(0x49a952,wall-s*.55,.825,z+2.373*d+.56*m,.695,.626,.68)
        .gem(m?0xff7373:0xffdc3f,wall-s*.736,1.02,z+2.373*d+.56*m,.27);
  }
}

function car(p,x,z,color) {
  p.box(color,x,.66,z,1.693,.696,3.862)
    .box(color,x,.751,z,1.8,.431,3.72)
    .box(deep,x,1.239,z+.157,1.483,.584,2.459)
    .box(color,x,1.555,z+.17,1.574,.15,2.542);
  for(const s of [-1,1]){
    p.box(ivory,x, .5,z+s*1.954,1.756,.155,.132)
      .box(color,x+s*.736,1.259,z+.073,.112,.6,.128)
      .box(ivory,x+s*.53,.773,z-1.933,.385,.244,.081)
      .box(red,x+s*.546,.773,z+1.933,.348,.181,.08);
    for(const d of [-1,1])
      p.tube(0x252c43,x+s*.795,.383,z+d*1.193,.772,.29,.772,0,0,Math.PI/2)
        .tube(ivory,x+s*.947,.383,z+d*1.193,.406,.051,.406,0,0,Math.PI/2);
  }
}

function lamp(p,s,z,night){
  const x=s*6.993;
  p.tube(deep,x,.54,z,.34,.877,.34)
    .tube(deep,x,2.67,z,.136,5.142,.136)
    .box(deep,x-s*.58,5.185,z,1.348,.122,.138)
    .box(deep,x-s*1.233,5.111,z,.725,.175,.405)
    .box(night?0xffdc61:ivory,x-s*1.233,4.992,z,.58,.089,.363)
    .box(s>0?orange:0x009a9e,x,3.799,z+.76,.09,1.97,1.351)
    .star(ivory,x,3.966,z+.76,.802,.802,.135,0,Math.PI/2);
}

function tree(p,x,z,size,pine=false,snow=false) {
  const y=.18;
  p.tube(0x83543d,x,y+size*.235,z,.39,size*.47,.39);
  if(pine){
    for(let i=0;i<3;i++){
      const w=size*(.71-.119*i), h=size*.512, base=y+size*(.469+.162*i);
      p.cone([0x237064,0x298565,0x409c69][i],x,base,z,w,h,w);
      if(snow) p.cone(0xf9fbff,x,base+h*.126,z,w*.87,h*.898,w*.87);
    }
  }else{
    p.hill(0x279858,x,y+size*.673,z,size*.698,size*.75,size*.69)
      .hill(0x74bb43,x+size*.124,y+size*.807,z-size*.088,size*.607,size*.595,size*.636)
      .hill(0x97d343,x-size*.161,y+size*.768,z+size*.153,size*.466,size*.447,size*.476);
  }
}

function city(p,s,rnd,i,night) {
  for(let j=0;j<2;j++) shop(p,s,j?4:-4,paint[Math.floor(rnd()*paint.length)],
    1+Math.floor(rnd()*3),[red,0x139d9c,orange,0x277dcc][Math.floor(rnd()*4)],night);
  lamp(p,s,1,night);
  tree(p,7.611*s,-4.8,4.73+rnd());
  if(i%3!==1) car(p,5.376*s,1+rnd()*3.4,cars[Math.floor(rnd()*cars.length)]);
  if(i%2===0){
    const x=s*6.97,z=6.94;
    p.tube(deep,x,1.283,z,.092,2.45,.092)
      .tube(ivory,x,2.55,z,1.015,.127,1.015,Math.PI/2)
      .tube(red,x,2.55,z,.915,.139,.915,Math.PI/2)
      .box(ivory,x,2.55,z,.648,.151,.166);
  }
}

function street(p,map,variant,bridge) {
  const city=map==="city", future=map==="future";
  const roadWidth=city||future?12.84:10.1;
  p.box(bridge?0x794d32:asphalt[map],0,-.109,0,roadWidth,.218,BLOCK);
  for(const s of [-1,1]){
    if(city || future){
      p.box(future?0x7783b7:0xdad2c4,8*s,.06,0,3.24,.241,BLOCK)
        .box(future?0x3cecef:ivory,4.236*s,.005,0,.114,.009,BLOCK);
      for(let j=-7;j<=7;j+=2){
        p.box(future?0x60def9:(j+7)%4?ivory:0xf08560,6.405*s,.1,j,.246,.232,1.973)
          .box(future?0xc5ceed:0xbbb7b7,8*s,.187,j,3.061,.015,.038);
      }
    }
  }
  if(city || future || map==="desert"){
    for(let j=-6;j<7;j+=4)
      p.box(map==="desert"?0xffdc6c:ivory,0,.009,j,.141,.014,2.17);
    if(city && variant%3===1)
      for(let j=-4;j<=4;j++) p.box(ivory,j,.011,0,.619,.014,2.548);
  }
}

export function createRoad(kit,scene,{map,seed,quality,weather}){
  const random=randomSequence(seed), night=weather==="night";
  const count=quality==="low"?6:quality==="high"?10:8;
  const sections=[];
  const hills={city:.21,park:.55,snow:.76,forest:1.19,desert:.88,future:.28}[map];
  const level=i=>hills*Math.sin(i*1.125+seed%10);
  // The same piecewise slope is used by the mesh, both runners, and pickups.
  function height(distance){
    const t=distance/BLOCK+.5, k=Math.floor(t);
    return T.MathUtils.lerp(level(k),level(k+1),t-k);
  }
  for(let i=0;i<count;i++){
    const root=new T.Group(), details=new T.Group();
    const floor=kit.pieces(), props=kit.pieces();
    const bridge=(map==="park"||map==="forest") && i%3===1;
    street(floor,map,i,bridge);
    if(map==="city") for(const s of [-1,1])city(props,s,random,i,night);
    else countryside(floor,props,map,bridge,random,i,night);
    floor.instances(root,false); props.instances(details,true);
    root.add(details); scene.add(root); sections.push({root,details});
  }
  function move(distance,preview=false){
    const mid=Math.round(distance/BLOCK);
    for(let j=0;j<count;j++){
      const index=mid+j-(preview?count-2:1);
      const {root,details}=sections[((index%count)+count)%count];
      const a=level(index), b=level(index+1), tilt=Math.atan((b-a)/BLOCK);
      root.position.set(0,(a+b)/2,distance-index*BLOCK);
      root.rotation.x=tilt; root.scale.z=1/Math.cos(tilt);
      details.visible=Math.abs(root.position.z)<(quality==="low"?33:quality==="high"?78:57);
    }
  }
  return {move,height};
}

function bench(p,x,z) {
  const s=Math.sign(x);
  for(const d of [-1,1]) p.box(deep,x,.238,z+d*.891,.433,.49,.14)
    .box(deep,x+s*.3,.688,z+d*.891,.102,.894,.107);
  p.box(0xd57b43,x,.542,z,.69,.143,2.357)
    .box(0xc15f2e,x+s*.307,.929,z,.137,.39,2.357);
}
function fountain(p,x,z) {
  p.tube(ivory,x,.226,z,4.1,.45,4.1)
    .tube(aqua,x,.45,z,3.69,.097,3.69)
    .tube(ivory,x,1.11,z,.44,1.74,.44)
    .cap(0x95c6d4,x,1.339,z,2.267,.294,2.267)
    .tube(aqua,x,1.546,z,2.262,.12,2.266)
    .ball(aqua,x,2.213,z,.931,1.43,.931);
  for(let i=0;i<8;i++){
    const t=i*Math.PI/4;
    p.tube(aqua,x+Math.cos(t),1.061,z+Math.sin(t),.128,1.024,.128)
      .ball(0xc3eff8,x+Math.cos(t)*.466,2.26,z+Math.sin(t)*.466,.281,.796,.281);
  }
}
function futuristic(p,s,rnd,i) {
  const x=9.5*s, glow=i%2?0x39eef4:0xff4bb2;
  for(const z of [-4,4]){
    const h=9+rnd()*17;
    p.box(0x212659,s*13.566,h*.5,z,8,h,7.77)
      .box(0x63629f,x,h*.5,z,1,h,5.9)
      .box(glow,x-s*.536,h*.5,z-2.525,.135,h,.225);
    for(let j=0;j<9;j++) p.box(j%3?0x50bde1:glow,x-s*.529,h*(j+.51)/9,z+.56,.163,.271,4.475);
  }
  for(let j=-7;j<8;j+=2) p.box(glow,s*6.4,.214,j,.387,.18,1.57);
  // A waving maintenance robot by the guard rail.
  const body=s*7.618;
  p.ball(0x96d9fe,body,1.412,2,1.244,1.474,1.261)
    .ball(ivory,body,2.546,2,1.792,1.409,1.792)
    .ball(0x112840,body-s*.636,2.491,2,.628,.802,1.354)
    .tube(deep,body,3.337,2,.077,.471,.077)
    .ball(glow,body,3.656,2,.306);
  for(const dir of [-1,1]) p.ball(glow,body-s*.932,2.54,2+dir*.252,.097,.277,.168)
    .ball(ivory,body,1.476+dir*.327,2+dir*.821,.514,.737,.507,dir*.213);
}

function countryside(floor,props,map,bridge,rnd,i,night) {
  const park=map==="park", desert=map==="desert",future=map==="future",snow=map==="snow";
  const grass=snow?0xecf5ff:desert?0xf5be71:park?0x91c85d:future?0x262654:0x73a947;
  for(const s of [-1,1]){
    floor.box(bridge?0x32b6cb:grass,s*17.486,bridge?-.734:-.124,0,25,.24,BLOCK);
    if(bridge) {
      floor.box(grass,s*30,-.128,0,22,.241,BLOCK);
      for(let j=0;j<16;j++)floor.box(j%2?0xae6646:0xd58555,s*2.51,.004,j-7.5,5.02,.013,.95);
      floor.box(0x874628,s*5,1.095,0,.221,.207,BLOCK);
      for(let j=-7;j<8;j+=2)floor.box(0xad5733,s*5,.533,j,.235,1.28,.235);
      for(let j=0;j<11;j++) floor.box(0x7ae6f3,s*(6+rnd()*6),-.602,rnd()*14-7,1+rnd()*2,.026,.09);
    } else {
      floor.box(snow?0xf9ffff:desert?0xfed29a:0xffdc98,s*5.019,.05,0,.241,.148,BLOCK);
    }
    if(future){ futuristic(props,s,rnd,i); continue; }
    for(let j=0;j<7;j++){
      const x=s*(12+rnd()*11), z=rnd()*14-7;
      if(desert) props.hill(j%2?0xde9050:0xe7a159,x,0,z,9+rnd()*10,4+rnd()*8,9);
      else tree(props,x,z,5+rnd()*5,!park,snow);
    }
    if(bridge)continue;
    if(snow) {
      props.cone(0x789cbe,s*15.8,3.02,0,16,13,16)
        .cone(0xf7feff,s*15.8,7.025,0,6.517,5.327,6.517);
      floor.ball(0xbbecfc,s*2.671,-.019,3,3.91,.083,5.179);
    }
    if(park) {
      bench(props,s*6.677,-4.496);
      lamp(props,s,.172,night);
      if(i%2===1)fountain(props,s*9.328,3);
      else tree(props,s*8.135,4.044,5.571);
    } else {
      for(const z of [-5,2,6]) {
        const x=s*(6.4+rnd()*2.53), h=1+rnd()*2.21;
        if(desert) {
          const green=0x38986a;
          props.tube(green,x,h*.5,z,.487,h,.487)
            .ball(green,x,h,z,.485)
            .ball(red,x,h+.253,z,.218);
          for(const dir of [-1,1]){
            const t=h*(.28+dir*.115);
            props.tube(green,x+dir*.291,t,z,.295,.604,.295,0,0,Math.PI/2)
              .tube(green,x+dir*.593,t+.275,z,.319,.831,.319)
              .ball(green,x+dir*.593,t+.726,z,.315);
          }
        } else tree(props,x,z,h*1.267+2.72,true,snow);
        props.gem(snow?0xeefaff:desert?0xb96844:0x87837b,x-.544,.286,z+.697,1.49,1.293,1.772);
      }
    }
    if(!desert&&!snow) for(let j=0;j<18;j++){
      const x=s*(5.543+rnd()*4), z=rnd()*15-7.5;
      props.gem(j%3?0x5fba36:0x398541,x,.125,z,.69,.529,.66)
        .gem([ivory,red,orange][j%3],x,.36,z,.257);
    }
  }
}
