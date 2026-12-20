import * as T from "../speed-chase/three.module.min.js"
import { group,modelKit,colors } from "./mountain.js?v=20261220-maps1"

const route=[[0,3],[1,3],[2,3],[3,3],[3,2],[3,1],[3,0],[2,0],[1,0],[0,0],[0,1],[0,2]]
const point=i=>new T.Vector3((route[i][0]-1.5)*2.62,.22,(route[i][1]-1.5)*2.76)
const clamp=x=>Math.min(1,Math.max(0,x))
const tau=2*Math.PI
const axes=[[0,1,0],[0,0,1],[1,0,0],[-1,0,0],[0,0,-1],[0,-1,0]]

// Round each edge while keeping the flat faces and the dots coplanar.
function die(scene,shape){
  const g=group(scene),geo=new T.BoxGeometry(1.6,1.6,1.6,14,14,14)
  const pos=geo.attributes.position,norm=geo.attributes.normal
  for(let i=0;i<pos.count;i++){
    const p=new T.Vector3().fromBufferAttribute(pos,i)
    const c=p.clone().clampScalar(-.64,.64)
    const n=p.sub(c).normalize()
    norm.setXYZ(i,n.x,n.y,n.z)
    c.addScaledVector(n,.16)
    pos.setXYZ(i,c.x,c.y,c.z)
  }
  g.add(new T.Mesh(geo,new T.MeshStandardMaterial({color:0xfff9df,roughness:.48})))
  for(let n=1;n<=6;n++){
    const side=group(g)
    side.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),new T.Vector3(...axes[n-1]))
    const dots=n%2?[[0,0]]:[]
    if(n>1)dots.push([-1,1],[1,-1])
    if(n>=4)dots.push([1,1],[-1,-1])
    if(n===6)dots.push([-1,0],[1,0])
    for(const [x,y] of dots){
      const r=n===1?.224:.132
      shape(side,"ball",n===1?0xfb5936:0x193752,x*.45,y*.45,.802,r,r,.03)
    }
  }
  return g
}

function sign(parent,cam){
  const c=document.createElement("canvas")
  c.width=432;c.height=106
  const tex=new T.CanvasTexture(c),ctx=c.getContext("2d")
  tex.colorSpace=T.SRGBColorSpace
  const plate=new T.Mesh(new T.PlaneGeometry(2.34,.575),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}))
  plate.position.set(0,.35,parent.position.z < -4?.63:.89)
  plate.quaternion.copy(cam.quaternion)
  parent.add(plate)
  let last=""
  return (text,color)=>{
    if(last===text+color)return
    last=text+color
    ctx.clearRect(0,0,432,106)
    ctx.fillStyle=color
    ctx.beginPath()
    ctx.roundRect(0,3,432,100,30)
    ctx.fill()
    ctx.font='bold 62px "Microsoft YaHei",sans-serif'
    ctx.textAlign="center";ctx.textBaseline="middle"
    ctx.fillStyle="#fff"
    ctx.fillText(text,216,56,392)
    tex.needsUpdate=true
  }
}

const palettes={
  meadow:[0x66cfea,0x96cc68,0x9fcf67,0x52974c,0xfff1cb,0xffcf78,0x355e57],
  coral: [0x16bfca,0xffce79,0xffe69c,0xff8465,0xfff3d9,0xffaa95,0x086776],
  snow:  [0x709fd7,0xcce4fa,0xf8feff,0x93c4e9,0xeefcff,0x99ede7,0x35558b],
  orbit: [0x1b1a48,0x6152a4,0x302866,0x9477e4,0xc5c1fc,0xf49fdf,0x48327f]
}

export function townScene(container,reduced,theme,tiles){
  const [sky,ground,shore,hedge,paving,special,ink]=palettes[theme]
  const snow=theme==="snow",coral=theme==="coral",orbit=theme==="orbit"
  const events=tiles.flatMap((lot,i)=>i&&!lot.price?[i]:[])
  const gl=new T.WebGLRenderer({antialias:true,powerPreference:"low-power"})
  gl.setPixelRatio(Math.min(devicePixelRatio,1.8))
  container.append(gl.domElement)
  const scene=new T.Scene(),cam=new T.OrthographicCamera(-8,8,6,-6,.1,100)
  cam.position.set(0,18.4,13.6)
  cam.lookAt(0,.36,0)
  const {shape,fox,batch,mats}=modelKit(scene)
  scene.background=new T.Color(sky)
  scene.add(new T.HemisphereLight(0xfff7dc,0xb6e4f4,1.84))
  const sun=new T.DirectionalLight(0xfff3d0,2.12)
  sun.position.set(-8,15,5);scene.add(sun)
  gl.shadowMap.enabled=true
  gl.shadowMap.type=T.PCFSoftShadowMap
  sun.castShadow=true
  sun.shadow.mapSize.set(1024,1024)
  Object.assign(sun.shadow.camera,{left:-9,right:9,top:9,bottom:-9,near:.5,far:34})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias=.026
  sun.shadow.bias=-.0005
  const base=group(scene)
  const box=(g,c,...args)=>shape(g,"box",c,...args)
  const ball=(g,c,...args)=>shape(g,"ball",c,...args)
  const cyl=(g,c,...args)=>shape(g,"cyl",c,...args)
  function tree(x,y,z,k){
    const g=group(base,x,y,z)
    g.scale.setScalar(k)
    if(orbit){
      for(let j=-1;j<=1;j++){
        const crystal=shape(g,"gem",j?0xe890ec:0x67e8fc,j*.24,.55,0,.204,j?.51:.86,.21)
        crystal.rotation.z=-j*.45
      }
      return
    }
    if(coral){
      cyl(g,0xae6a38,0,.6,0,.088,1.24,.088)
      for(let i=0;i<6;i++){
        const leaf=group(g,0,1.18,0)
        leaf.rotation.y=i*tau/6
        ball(leaf,i%2?0x4dbc67:0x129465,.31,0,0,.49,.1,.174).rotation.z=i%2?.38:-.21
      }
      ball(g,0x874f32,.1,.98,.08,.13)
      return
    }
    if(snow){
      for(let j=0;j<3;j++){
        const r=.54-.1*j
        shape(g,"pine",0x267790,0,.5+j*.38,0,r,.91,r)
        shape(g,"pine",0xf5ffff,0,.61+j*.38,0,r*.93,.84,r*.93)
      }
      return
    }
    cyl(g,0x9b5a2f,0,.38,0,.09,.72,.09)
    ball(g,0x2a965d,0,.88,0,.45,.57,.43)
    ball(g,0x62ba5a,.13,1.12,.07,.35,.38,.38)
    ball(g,0x88cb50,-.15,.91,.14,.34,.33,.31)
  }
  // Station pier and woodland on either side of the canal.
  box(base,orbit?0x78e5ff:0x219ab1,0,-.62,0,11.25,.45,11.88)
  box(base,orbit?0x3d327e:snow?0x588db4:0xcc8542,0,-.34,0,10.87,.4,11.45)
  box(base,ground,0,-.15,0,10.74,.22,11.33)
  for(const side of [-1,1]){
    box(base,orbit?0x695ab6:0xf7d38b,side*9.14,-.45,0,5.05,.32,13.2)
    box(base,shore,side*9.28,-.29,0,5,.3,13.1)
    for(let i=0;i<12;i++){
      tree(side*(7.12+.49*Math.sin(i*4.3)),-.17,i*1.17-6.6,.64+.42*Math.cos(i)**2)
      box(base,0xa5eaf0,side*(6+.32*Math.sin(i)),-.23,i-5.64,.33,.045,.055)
    }
    for(let i=0;i<9;i++)box(base,i%2?0xce8d50:0xf7b755,side*(5.43+.168*i),.05,.34,.155,.12,.88)
  }
  const boats=[]
  for(const side of [1,-1]){
    const boat=group(scene,side*6.04,-.16,-2)
    if(orbit||snow){
      const ship=group(boat)
      ship.rotation.x=side*1.57
      cyl(ship,0xfff8da,0,0,0,.21,.8,.21)
      shape(ship,"pine",orbit?0xff467a:0xe3442b,0,.58,0,.22,.44,.22)
      ball(ship,0x328acc,0,.14,-side*.19,.104,.1,.04)
      box(ship,0x458ce7,0,-.31,0,.79,.18,.14)
      ball(ship,0xffb126,0,-.54,0,.09,.24,.09)
      boats.push(boat)
      continue
    }
    ball(boat,0x1b89aa,0,-.104,0,.342,.08,.696)
    ball(boat,0xff6541,0,0,0,.276,.173,.651)
    box(boat,0xffebc9,0,.15,.052,.42,.19,.608)
    box(boat,0x4086b1,0,.242,.052,.378,.092,.5)
    box(boat,0xffc72c,0,.311,.094,.454,.059,.412)
    boats.push(boat)
  }
  for(let i=0;i<30;i++){
    const a=tau*i/30
    ball(base,hedge,2.18*Math.cos(a),.09,2.3*Math.sin(a),.33,.28,.37)
    if(i%3===0)ball(base,0xffbe35,2.18*Math.cos(a)+.06,.34,2.3*Math.sin(a),.09)
  }
  cyl(base,orbit?0xa684fe:snow?0x568ab3:0xebbd68,0,.07,0,1.99,.25,1.99)
  cyl(base,orbit?0x8370c2:snow?0xf8ffff:0xffeeb7,0,.19,0,1.76,.15,1.76)
  for(let i=0;i<16;i++)cyl(base,0xe0a555,1.54*Math.sin(tau*i/16),.275,1.54*Math.cos(tau*i/16),.057,.035,.057)
  for(const x of [-1.84,1.84]){
    tree(x,.07,-1.2,.99)
    tree(x,.07,1.11,.7)
  }
  let animate
  if(orbit){
    const planet=group(scene,0,1.18,-1.68)
    planet.rotation.z=.36
    planet.scale.setScalar(.85)
    ball(planet,0xff9662,0,0,0,.711)
    cyl(planet,0xffc586,0,.13,0,.72,.154,.72)
    const ring=new T.Mesh(new T.TorusGeometry(1.08,.065,8,64),new T.MeshStandardMaterial({color:0xffde66}))
    ring.rotation.x=Math.PI/2
    planet.add(ring)
    const moon=group(planet)
    ball(moon,0x8fffff,1.12,0,0,.176)
    animate=t=>moon.rotation.y=t
  }else if(coral){
    for(let j=0;j<4;j++)cyl(base,j%2?0xfff5cf:0xf5573e,0,.24+j*.35,-1.69,.39-j*.03,.36,.39-j*.03)
    cyl(base,0x294b73,0,1.48,-1.69,.47,.12,.47)
    cyl(base,0xffd448,0,1.7,-1.69,.287,.39,.287)
    shape(base,"pine",0xe74336,0,2,-1.69,.486,.41,.486)
    const beacon=group(scene,0,1.71,-1.69)
    const cone=shape(beacon,"pine",0xfff392,.9,0,0,.32,1.42,.32)
    cone.rotation.z=Math.PI/2
    cone.material=new T.MeshBasicMaterial({color:0xfff5a2,transparent:true,opacity:.64,depthWrite:false})
    animate=t=>beacon.rotation.y=t*1.8
  }else if(snow){
    const snowman=group(scene,0,0,-1.72)
    ball(snowman,0xffffff,0,.54,0,.61)
    ball(snowman,0xffffff,0,1.26,0,.47)
    cyl(snowman,0xe34c41,0,1,0,.441,.162,.441)
    cyl(snowman,0x304481,0,1.67,0,.5,.098,.5)
    cyl(snowman,0x304481,0,1.84,0,.331,.36,.331)
    for(const j of [-1,1]){
      ball(snowman,0x233654,.16*j,1.438,.405,.057)
      box(snowman,0x734937,.68*j,.84,0,.54,.068,.071).rotation.z=.49*j
    }
    shape(snowman,"pine",0xff751a,0,1.34,.55,.083,.356,.083).rotation.x=1.27
    snowman.rotation.x=-.28
    snowman.scale.setScalar(.9)
    animate=t=>snowman.rotation.y=Math.sin(t)*.37
  }else{
    const blades=group(scene,0,1.32,-1.55)
    cyl(base,0xffe4b2,0,.72,-1.92,.38,1.33,.38)
    shape(base,"pine",0xff6440,0,1.6,-1.92,.58,.74,.58)
    for(let i=0;i<4;i++){
      const blade=group(blades)
      blade.rotation.z=tau*i/4
      box(blade,0x9e5628,0,.63,0,.065,1.16,.065)
      box(blade,0xfff4dc,.11,.81,0,.253,.77,.044)
      box(blade,0xffa24b,.11,1.07,.045,.254,.095,.035)
    }
    ball(blades,0xfbb126,0,0,.12,.185)
    animate=t=>blades.rotation.z=t*.63
  }
  const flakes=[]
  if(snow||orbit){
    for(let i=0;i<85;i++){
      const x=(i*5.731%17)-8.5,z=(i*7.45%13)-6.5
      if(orbit&&Math.abs(x)<5.4&&Math.abs(z)<5.6)continue
      flakes.push(ball(scene,0xffffff,x,0,z,.027+(i%3)*.011))
    }
  }
  const pieces=colors.map((_,i)=>fox(i))
  const labels=[],lots=[]
  const homes=[]
  for(let i=0;i<12;i++){
    const p=point(i),tile=group(base,p.x,0,p.z),deco=group(scene,p.x,0,p.z)
    box(tile,0xac753b,0,.01,0,2.51,.28,2.64)
    const shade=i===0?0x7bd5b1:events.includes(i)?special:paving
    box(tile,shade,0,.143,0,2.51,.126,2.64)
    const edge=box(deco,0xf6c46e,0,.221,-1.137,2.35,.057,.12)
    labels.push(sign(deco,cam))
    if(i===0){
      box(tile,0x138970,.06,.225,-.36,1.3,.05,.24)
      for(const side of [-1,1])box(tile,0x138970,.58,.23,-.36+side*.22,.79,.055,.2).rotation.y=side*.65
    }
    if(!i||events.includes(i)){
      lots.push({edge})
      continue
    }
    const signpost=group(deco,-.76,.2,-.64)
    const bush=group(tile,.854,.226,-.666)
    ball(bush,0x76b942,0,.12,0,.255,.205,.229)
    ball(bush,0xa5cd4f,-.157,.076,.121,.185,.142,.195)
    for(const j of [-1,1])ball(bush,i%2?0xff763e:0xffd836,j*.11,.296,j*.077,.069)
    const arrow=group(tile,.01,.226,-.73)
    arrow.rotation.y=Math.floor(i/3)*Math.PI/2
    for(const side of [-1,1])box(arrow,0xedc482,0,0,side*.093,.289,.025,.078).rotation.y=side*.82
    cyl(signpost,0x794a24,0,.36,0,.049,.74,.049)
    box(signpost,0xb57233,0,.75,0,.647,.414,.066)
    box(signpost,0xffe4a1,0,.75,.038,.535,.312,.04)
    ball(signpost,0xf8a726,0,.75,.089,.109,.125,.026)
    const g=group(deco,-.649,.22,-.498)
    const roof=group(g)
    const walls=[],roofs=[]
    for(let level=0;level<2;level++){
      const wall=group(g,0,level*.5,0)
      walls.push(wall)
      box(wall,0xffecc4,0,.247,0,.896,.5,.77)
      box(wall,0x905433,.1,.205,.39,.185,.4,.041)
      box(wall,0x2c7099,-.219,.28,.391,.2,.212,.045)
      box(wall,0xffcd6e,-.219,.145,.41,.247,.042,.06)
    }
    for(const side of [-1,1]){
      const m=box(roof,0xf65830,side*.241,.19,0,.675,.115,1)
      m.rotation.z=-side*.61;roofs.push(m)
    }
    box(roof,0xa35033,.273,.352,-.175,.16,.424,.2)
    const post=cyl(g,0x754329,0,.4,0,.053,.8,.053)
    const flag=box(g,0xff613c,.23,.703,0,.553,.391,.072)
    lots.push({edge,signpost,g,walls,roof,roofs,post,flag})
    homes.push(g)
  }
  batch(base)
  const cards=[]
  for(const i of events){
    const p=point(i),g=group(scene,p.x-.62,.77,p.z-.56)
    box(g,0xe76529,0,0,0,.708,.912,.144)
    box(g,0xfff3ca,0,0,.08,.581,.771,.052)
    for(const [x,y] of [[-.12,.11],[-.03,.21],[.105,.15],[.092,.054],[0,-.015],[0,-.21]])
      ball(g,0xcf5219,x,y,.121,.073,.082,.049)
    g.rotation.x=-.7;cards.push(g)
  }
  const dice=die(scene,shape)
  scene.traverse(m=>{if(m.isMesh&&!m.material.map){m.castShadow=true;m.receiveShadow=true}})
  const shadow=cyl(scene,0xdca755,0,.284,0,.9,.026,.68)
  let seats=[],win=[],start=0,motion=null,face=1,frame,last=-100,stopped=false
  const final=new T.Quaternion(),spin=new T.Quaternion(),rotation=new T.Euler()
  function update(players,winners=[],moves,active,{town,phase,turn,remaining}){
    const tiles=town?.tiles||[]
    const now=performance.now()
    win=winners
    for(const [i,lot] of tiles.entries()){
      const mark=lots[i],owned=lot.owner!=null
      const g=owned?["#a13d1c","#195aa5","#6635a5","#0c7563"][lot.owner]:i===0?"#146d5b":lot.price?"#"+ink.toString(16).padStart(6,"0"):"#a04818"
      labels[i](lot.name+(lot.price?(owned?" 租"+lot.rent:" "+lot.price):i===0?" +120":" ?"),g)
      if(!mark.g)continue
      const color=owned?mats.get(colors[lot.owner]):mats.get(0xf6c46e)
      mark.edge.material=color
      mark.signpost.visible=!owned
      mark.g.visible=owned
      mark.flag.material=color
      mark.post.visible=mark.flag.visible=!lot.level
      mark.roof.visible=lot.level>0
      mark.roof.position.y=.51*lot.level
      mark.roofs.forEach(m=>m.material=color)
      mark.walls.forEach((m,j)=>m.visible=lot.level>j)
      if(mark.level!==lot.level||mark.owner!==lot.owner)mark.g.userData.raised=now
      mark.level=lot.level;mark.owner=lot.owner
    }
    seats=players.map((p,i)=>{
      const same=players.map((other,k)=>other.pos===p.pos&&!other.out?k:-1).filter(k=>k>=0)
      const q=point(p.pos)
      const scale=same.length>2?.58:same.length===2?.84:.96
      q.x+=(same.indexOf(i)-(same.length-1)/2)*scale*.94
      q.z+=same.length>2?.24:.08
      if(p.pos&&same.length<3)q.x+=.36
      return {q,scale,out:p.out}
    })
    const moving=phase==="moving"&&town.die
    if(moving){
      start=now-(town.duration-remaining)
      motion={seat:turn,origin:town.origin,steps:town.steps}
    }else motion=null
    face=town?.die||5
    final.setFromUnitVectors(new T.Vector3(...axes[face-1]),new T.Vector3(0,1,0))
    final.premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),.22))
    last=-100
  }
  function draw(t){
    if(stopped)return
    frame=requestAnimationFrame(draw)
    if(document.hidden||!container.clientHeight||t-last<(reduced?180:motion||win.length?22:50))return
    last=t
    const clock=reduced?0:t/1000,age=motion&&!reduced?(t-start)/1000:10
    animate(clock)
    flakes.forEach((m,i)=>{
      if(snow)m.position.y=5-(clock*1.26+i*.77)%5
      else m.scale.setScalar(.045+.027*Math.sin(i+clock*2))
    })
    boats.forEach((m,i)=>{
      m.position.z=(i===0?-1:1)*(3.4+1.42*Math.sin(clock*.5+i))
      m.rotation.z=.072*Math.sin(clock*3+i)
    })
    for(const [i,g] of cards.entries()){
      g.position.y=.808+Math.sin(clock*2+i)*.086
      g.rotation.z=.16+Math.sin(clock*1.24+i)*.113
    }
    for(const g of homes){
      const u=clamp((t-g.userData.raised)/540)
      g.scale.y=reduced||!g.visible?1:.07+.93*u+.35*Math.sin(u*Math.PI)
    }
    const u=clamp(age/1.44),f=1-(1-u)**2
    const arc=(a,b)=>{const s=clamp((u-a)/(b-a));return 4*s*(1-s)}
    const h=2.13*arc(0,.61)+.57*arc(.61,.88)+.111*arc(.88,1)
    const scale=motion?1:.88
    dice.scale.setScalar(scale)
    dice.position.set(-1.04*(1-f),.279+.939*scale+h,.136+.8*(1-f))
    shadow.position.x=dice.position.x;shadow.position.z=dice.position.z
    shadow.scale.set(.94-.107*h,.023,.813-.1*h)
    rotation.set((f-1)*tau*2,(1-f)*tau,(1-f)*tau*1.5)
    spin.setFromEuler(rotation)
    dice.quaternion.multiplyQuaternions(spin,final)
    pieces.forEach(({body,tail,limbs,head,shadow,trophy},i)=>{
      const s=seats[i]
      body.visible=shadow.visible=!!s&&!s.out
      if(!body.visible)return
      const q=s.q.clone(),moving=motion?.seat===i
      let hop=0,walk=0
      if(moving){
        walk=clamp((age-1.53)/(.32*motion.steps))*motion.steps
        const step=Math.floor(walk),part=walk-step
        const a=(motion.origin+step)%12
        q.lerpVectors(step?point(a):s.q,point((a+1)%12),part)
        hop=4*part*(1-part)*.66
      }
      const dance=win.includes(i)
      if(dance&&!reduced)hop=Math.abs(Math.sin(clock*4))*.42
      shadow.position.copy(q)
      shadow.position.y+=.02
      body.position.copy(q);body.position.y+=hop
      body.scale.setScalar(s.scale)
      body.rotation.x=-.43
      body.rotation.y=moving?.26*Math.sin(walk*Math.PI):Math.sin(clock*1.75+i)*.176
      head.rotation.z=Math.sin(clock*1.54+i)*.064
      tail.rotation.y=.42+Math.sin(clock*4+i)*.48
      trophy.visible=dance
      limbs.forEach(({arm,leg,side})=>{
        arm.rotation.z=side*(dance?2.36+Math.sin(clock*6)*.24:hop?.99:.26)
        leg.rotation.x=side*Math.sin(walk*tau)*.74
      })
    })
    gl.render(scene,cam)
  }
  function resize(){
    const w=container.clientWidth,h=container.clientHeight
    if(!w||!h)return
    const width=Math.max(12.75,10.99*w/h)
    Object.assign(cam,{left:-width/2,right:width/2,top:width*h/w/2,bottom:-width*h/w/2})
    cam.updateProjectionMatrix();gl.setSize(w,h,false)
  }
  const observer=new ResizeObserver(resize)
  observer.observe(container);resize()
  frame=requestAnimationFrame(draw)
  return {update,stop(){
    stopped=true
    observer.disconnect();cancelAnimationFrame(frame)
    scene.traverse(m=>{
      if(m.isInstancedMesh)m.dispose()
      m.geometry?.dispose()
      m.material?.map?.dispose()
      m.material?.dispose()
    })
    for(const m of mats.values())m.dispose()
    sun.shadow.dispose()
    gl.dispose()
    gl.domElement.remove()
  }}
}

export function townFlat(el,players,tiles,die,face){
  el.className="fr-flat fr-town-flat"
  el.innerHTML=tiles.map((lot,i)=>{
    const [x,z]=route[i]
    const tint=lot.owner==null?"#fdf5d7":"#"+colors[lot.owner].toString(16).padStart(6,"0")
    return `<div style="grid-column:${x+1};grid-row:${z+1};border-color:${tint}"><b>${lot.name}</b>
      <small>${lot.owner!=null?lot.level+" 层 · 租 "+lot.rent:lot.price||(i?"奇遇":"＋120")}</small>
      <span>${players.map((p,j)=>!p.out&&p.pos===i?face(j):"").join("")}</span></div>`
  }).join("")+`<strong>${die?"⚀⚁⚂⚃⚄⚅"[die-1]:"小镇大亨"}</strong>`
}
