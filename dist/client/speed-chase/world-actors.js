import * as T from "./three.module.min.js";

const ink=0x19213e, white=0xfffbef, gold=0xffbe25, scarf=0xf8462e;
const skinTone=0xffb478, hair=0x58302a;
const suits={
  classic:[0x1170ed,0x192f72,0xeaf4ff,0x222843],
  sport:[0x15bebb,0x254092,0xffd235,0x832956],
  robot:[0x52ceff,0x35416b,0x93edea,0x453d88]
};

function face(p,police,robot,cap,band) {
  const skin=robot?0xeaf2fb:skinTone;
  p.ball(hair,0,.4,.07,1.066,1.02,1)
    .ball(skin,0,.325,-.045,1.07,.976,1.037)
    .ball(skin,0,.234,-.546,.215,.16,.13);
  for(const side of [-1,1]) {
    p.ball(skin,side*.51,.315,.02,.185,.257,.17)
      .ball(robot?gold:0xf7895d,side*.553,.305,-.028,.092,.15,.092)
      .ball(hair,side*.432,.545,-.2,.16,.354,.18,.4)
      .ball(hair,side*.25,.614,-.315,.239,.182,.155,.05,0,side*.23);
    // Tilt the whites and eyebrows around the cheeks rather than flattening the face.
    if(!police || robot) p.ball(ink,side*.192,.363,-.469,.521,.34,.174,0,-side*.39,-side*.09);
    p.ball(white,side*.197,.368,-.515,.252,.245,.107,0,-side*.4)
      .ball(ink,side*.169,.353,-.558,.143,.189,.08,0,-side*.4)
      .ball(white,side*.168,.394,-.6,.046)
      .ball(robot?0x5ed9fb:0xff8263,side*.312,.19,-.444,.16,.075,.038,0,-side*.59)
      .ball(hair,side*.198,.512,-.486,.212,.055,.065,0,-side*.38,side*(police?.26:-.24));
  }
  p.ball(ink,0,.107,-.502,.249,.112,.045)
    .ball(white,0,.136,-.52,.216,.052,.035);
  if(police) {
    p.cap(cap,0,.807,.01,1.254,.267,1.24,-.09)
      .ball(cap,0,.925,.024,1.244,.206,1.251,-.09)
      .tube(band,0,.678,0,1.083,.135,1.111)
      .tube(gold,0,.677,0,1.105,.038,1.13)
      .ball(ink,0,.604,-.434,1.002,.1,.754,.045)
      .ball(gold,0,.609,-.442,.972,.053,.754,.045)
      .ball(ink,0,.623,-.44,.976,.059,.756,.045)
      .ball(band,0,.804,-.606,.36,.344,.087)
      .star(gold,0,.823,-.659,.264,.272,.054);
    for(const s of [-1,1]) p.ball(gold,.546*s,.683,0,.065,.085,.085);
  } else {
    p.ball(band,0,.742,.05,1.137,.68,1.174,.21)
      .tube(band,0,.674,0,1.176,.185,1.174)
      .ball(band,.143,1.016,.155,.423,.27,.36)
      .box(scarf,.24,.688,-.533,.166,.118,.054,0,-.397)
      .box(gold,.24,.698,-.56,.094,.024,.031,0,-.397);
    for (let i=0;i<12;i++) {
      const a=i*Math.PI/6;
      p.ball(0x34374b,.56*Math.sin(a),.666,.56*Math.cos(a),.085,.17,.085);
    }
    p.box(ink,0,.387,-.529,.18,.122,.051);
    for(const s of [-1,1]) p.box(ink,s*.43,.376,-.245,.068,.099,.496,0,-s*.419);
  }
  if(robot) for(const s of [-1,1])
    p.tube(ink,s*.535,.372,0,.36,.135,.36,0,0,Math.PI/2)
      .tube(cap,s*.616,.372,0,.253,.071,.253,0,0,Math.PI/2);
}

function coat(p,police,main,dark) {
  p.ball(dark,0,.047,.01,.694,.352,.522);
  if(police) {
    p.ball(main,0,.343,0,.773,.738,.564)
      .box(dark,0,.361,-.251,.042,.366,.054)
      .box(dark,0,.374,.258,.496,.254,.073)
      .star(gold,0,.389,.31,.191,.188,.045)
      .star(gold,.181,.426,-.222,.16,.16,.056,0,-.28);
    for(const s of [-1,1]){
      p.ball(white,s*.101,.575,-.185,.195,.139,.07,0,-s*.15,s*.45)
        .box(gold,s*.305,.62,0,.198,.046,.17,0,0,-s*.164);
    }
    p.box(ink,0,.46,-.28,.1,.23,.051)
      .box(ink,-.316,.17,.115,.163,.22,.21)
      .tube(ink,-.344,.312,.176,.032,.157,.032);
  } else {
    for(let i=0;i<6;i++){
      const k=1-(i-2)**2*.02;
      p.tube(i%2?main:dark,0,.156+i*.09,0,.764*k,.094,.579*k);
    }
    // The lost-and-found satchel has a golden star clasp and a separate flap.
    p.ball(0xa5421c,0,.396,.352,.778,.785,.55)
      .ball(0xf79020,0,.43,.39,.735,.732,.55)
      .ball(gold,0,.54,.579,.638,.37,.245)
      .box(0xb44322,0,.418,.692,.157,.227,.054)
      .star(white,0,.435,.733,.159,.158,.048);
    for(const s of [-1,1]) p.box(0xb95723,s*.241,.37,-.217,.079,.503,.069,0,0,-s*.265);
    p.tube(scarf,0,.622,0,.742,.148,.58)
      .ball(scarf,-.28,.604,.488,.133,.165,.534,.12,-.28);
  }
  p.tube(ink,0,.095,0,.751,.109,.563)
    .box(gold,0,.092,-.287,.181,.117,.044);
}

function buildRig(kit,role,skin,ghost) {
  const police=role==="police";
  const colors=suits[skin] || suits.classic;
  const [main,dark]=police ? colors : colors.slice(2);
  const root=new T.Group(), body=new T.Group();
  root.add(body);
  const bone=(parent,p,x=0,y=0,z=0)=>{
    const part=p.mesh(ghost?kit.ghost:undefined);
    part.position.set(x,y,z); parent.add(part); return part;
  };
  const shirt=kit.pieces(), headParts=kit.pieces();
  coat(shirt,police,main,dark);
  face(headParts,police,skin==="robot",police?main:ink,dark);
  const chest=bone(body,shirt), head=bone(chest,headParts,0,.708,0);
  const limbs=[-1,1].map(side=>{
    const thigh=bone(body,kit.pieces().ball(dark,0,-.141,0,.292,.47,.32),side*.168,0,0);
    const shoe=police?0x17254d:scarf;
    const calf=bone(thigh,kit.pieces()
      .tube(dark,0,-.127,0,.247,.328,.27)
      .tube(white,0,-.21,0,.256,.058,.277)
      .ball(shoe,0,-.287,-.06,.312,.24,.482)
      .ball(white,0,-.364,-.069,.313,.112,.505)
      .box(police?gold:white,side*.14,-.285,-.032,.042,.052,.191,.23),0,-.369,0);
    const sleeve=kit.pieces().ball(main,0,-.121,0,.245,.446,.277);
    if(police) sleeve.box(dark,0,.079,0,.168,.056,.194)
      .star(gold,side*.129,-.075,0,.131,.124,.026,0,Math.PI/2);
    else sleeve.tube(dark,0,-.105,0,.25,.084,.28);
    const upper=bone(chest,sleeve,side*.391,.5,0);
    const fore=bone(upper,kit.pieces()
      .tube(police?main:dark,0,-.127,0,.204,.319,.218)
      .tube(police?gold:white,0,-.165,0,.225,.066,.234)
      .ball(police?white:ink,0,-.323,.006,.271,.29,.252)
      .ball(police?white:ink,-side*.079,-.311,-.082,.129,.181,.144),0,-.279,0);
    return {side,thigh,calf,upper,fore};
  });
  const shadow=kit.shadow();
  root.add(shadow); shadow.visible=!ghost;
  return {root,body,chest,head,limbs,shadow};
}

export function createRunner(kit,role,skin,ghost=false) {
  const {root,body,chest,head,limbs,shadow}=buildRig(kit,role,skin,ghost);
  let phase=role==="police" ? .46 : 3.83, gait=0, turn=0, cheer=0, slump=0, reach=0;
  let wake;
  function trail(show) {
    if(!show){ if(wake) wake.visible=false; return; }
    if(!wake){
      // One translucent copy reuses every joint buffer and follows the previous pose.
      const tint=kit.keep(new T.MeshBasicMaterial({color:0x88eaff,transparent:true,opacity:.092,depthWrite:false}));
      wake=body.clone();
      wake.traverse(part=>{
        if(part.isMesh){part.material=tint;part.castShadow=false;}
      });
      root.add(wake);
    }
    wake.visible=true;
    wake.position.copy(body.position);
    wake.quaternion.copy(body.quaternion);
    const mirror=(source,copy)=>{
      for(let i=0;i<source.children.length;i++){
        const a=source.children[i], b=copy.children[i];
        b.quaternion.copy(a.quaternion);
        mirror(a,b);
      }
    };
    mirror(body,wake);
    wake.position.z=.74;
  }
  function animate(actor,dt,now,preview=false,reduced=false) {
    const {action="idle",actionTime=0,speed=0}=actor;
    trail(actor.sprint&&!ghost&&!reduced&&!preview);
    const smooth=1-Math.exp(-dt*13);
    const running=preview || ["walk","run","sprint","turnHead","jump","slide","stumble"].includes(action);
    const pace=preview ? 4.2 : running ? speed : 0;
    gait+=(Math.min(1.12,pace/4.2)-gait)*(preview?1:smooth);
    phase+=dt*Math.min(19,pace*2.33+gait*2.5);
    turn+=((!preview&&action==="turnHead"?1:0)-turn)*smooth;
    cheer+=((action==="celebrate"?1:0)-cheer)*smooth;
    slump+=((action==="defeat"?1:0)-slump)*smooth;
    reach+=((action==="capture"?1:0)-reach)*smooth;
    const leap=Math.sin(Math.PI*Math.min(1,Math.max(0,actionTime/.8)));
    const jump=action==="jump"?leap:0, slide=action==="slide"?leap:0;
    const stumble=action==="stumble"?leap:0;
    const c=Math.cos(phase),s=Math.sin(phase);
    const wave=Math.sin(now*6), breath=reduced?0:Math.sin(now*3)*.017;
    const lift=jump*1.22+cheer*.2*Math.abs(wave);
    const bob=breath+gait*(.071*Math.abs(c)-.047);
    body.position.y=.812+bob+lift-.489*slide-.205*slump;
    body.rotation.y=-1.09*reach;
    shadow.position.y=.021;
    shadow.scale.set(1.52-lift*.57,1,1.05-lift*.4);
    chest.rotation.set(-.23*gait-.46*stumble+1.13*slide-.34*reach-.258*slump,
      -.2*gait*c,.105*s*gait+.18*stumble*wave);
    head.rotation.set(.129*gait-.535*slide-.244*slump+.172*cheer,
      -turn*1.84+.123*gait*c+(preview?-.35:-.124),.058*s+.082*wave*cheer);
    if(preview) head.rotation.y-=role==="thief"?.277:.054;
    for(const {side,thigh,calf,upper,fore} of limbs) {
      const stride=side*c, recovery=Math.max(0,-s*side);
      thigh.rotation.x=T.MathUtils.lerp((.22+.834*stride)*gait,1.49+.07*side,slide)+jump*(.57+.41*side)+.81*slump;
      calf.rotation.x=T.MathUtils.lerp(-(.16+.93*recovery)*gait,-.084,slide)-.46*jump-1.14*slump;
      // Use the support point of the rounded sole to avoid sinking a heel on landing.
      const angle=thigh.rotation.x+calf.rotation.x, ca=Math.cos(angle), sa=Math.sin(angle);
      const support=.369*Math.cos(thigh.rotation.x)+.364*ca-.069*sa+Math.hypot(.056*ca,.252*sa);
      body.position.y=Math.max(body.position.y,support);
      upper.rotation.x=(-.29-.991*stride)*gait+.76*jump+1.42*reach+.38*slump;
      upper.rotation.z=side*(.16+.09*gait+(.42+.1*side)*jump+2.23*cheer+.51*stumble+.16*wave*cheer);
      fore.rotation.x=.19+gait*1.117+.21*jump+.51*reach+.21*cheer;
    }
  }
  return {root,animate};
}
