import * as T from "../speed-chase/three.module.min.js"

export const colors = [0xf86424,0x347af5,0x9e54df,0x009b87]
const trail = [[-3.9,4.9],[-1.43,4.65],[1.03,4.4],[3.43,3.96],[3.57,1.68],[1,.96],[-1.58,.7],[-3.72,-.65],[-1.26,-2.08],[1.24,-3.63]]
const height=(x,z)=>.04-.33*z+.15*Math.cos(x*.72)
const ground=(x,z)=>new T.Vector3(x,height(x,z),z)
const gridRoute=[[-4.9,4.6],...[-2.54,.56,3.92].flatMap(z=>[-3.12,0,3.12].map(x=>[x,z]))]
const clamp=x=>Math.min(1,Math.max(0,x))
const tau=Math.PI*2
function randomSource(){
  let n=21811
  return ()=>{n=Math.imul(n,1664525)+1013904223|0;return (n>>>0)/4294967296}
}
export function group(parent,x=0,y=0,z=0){
  const g=new T.Group()
  parent.add(g)
  g.position.set(x,y,z)
  return g
}
function label(n) {
  const c=document.createElement("canvas")
  c.width=c.height=128
  const ctx=c.getContext("2d")
  ctx.fillStyle="#583827"
  ctx.font="900 102px Arial"
  ctx.textAlign="center"
  ctx.textBaseline="middle"
  ctx.fillText(n,64,72)
  const tex=new T.CanvasTexture(c)
  tex.colorSpace=T.SRGBColorSpace
  tex.minFilter=T.LinearFilter
  tex.generateMipmaps=false
  return tex
}

export function modelKit(scene){
  const mats=new Map(), geo=new Map()
  function shape(parent,kind,color,x,y,z,w,h=w,d=w){
    if(!geo.has(kind)){
      const geometry=kind==="ball"?new T.SphereGeometry(1,16,12):
        kind==="gem"?new T.DodecahedronGeometry(1,0):
        kind==="cyl"?new T.CylinderGeometry(1,1,1,28):
        kind==="pine"?new T.ConeGeometry(1,1,8):
        kind==="rock"?new T.CylinderGeometry(1,1.15,1,9):
        new T.BoxGeometry(1,1,1)
      geo.set(kind,geometry)
    }
    if(!mats.has(color))mats.set(color,new T.MeshStandardMaterial({color,roughness:.86}))
    const m=new T.Mesh(geo.get(kind),mats.get(color))
    m.position.set(x,y,z)
    m.scale.set(w,h,d)
    parent.add(m)
    return m
  }
  function beam(parent,a,b,r,color){
    const delta=b.clone().sub(a),mid=a.clone().lerp(b,.5)
    const m=shape(parent,"cyl",color,...mid.toArray(),r,delta.length(),r)
    m.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize())
    return m
  }
  // Batch repeated terrain pieces; moving characters remain articulated.
  function batch(root){
    root.updateMatrixWorld(true)
    const groups=new Map()
    root.traverse(m=>{
      if(!m.isMesh||m.material.map)return
      const key=m.geometry.uuid+m.material.uuid
      if(!groups.has(key))groups.set(key,[])
      groups.get(key).push(m)
    })
    for(const meshes of groups.values()){
      if(meshes.length<2)continue
      const first=meshes[0],inst=new T.InstancedMesh(first.geometry,first.material,meshes.length)
      meshes.forEach((m,i)=>{inst.setMatrixAt(i,m.matrixWorld);m.removeFromParent()})
      root.add(inst)
    }
  }
  function fox(i){
    const body=group(scene), fur=colors[i],ivory=0xfff4d8,ink=0x25222d
    const head=group(body,0,.84,.055),limbs=[]
    shape(body,"ball",fur,0,.43,0,.29,.38,.27)
    shape(body,"ball",ivory,0,.39,.166,.211,.254,.145)
    shape(body,"cyl",0xffc437,0,.586,0,.32,.13,.32)
    const tail=group(body,.075,.21,-.13)
    shape(tail,"ball",fur,.19,.24,-.22,.157,.18,.39).rotation.x=.82
    shape(tail,"ball",ivory,.21,.47,-.44,.145,.14,.165)
    shape(head,"ball",fur,0,.1,0,.454,.395,.394)
    for(const side of [-1,1]){
      const arm=group(body,side*.24,.526,0)
      shape(arm,"ball",fur,side*.04,-.103,.01,.11,.203,.112)
      shape(arm,"ball",ink,side*.04,-.245,.01,.087)
      const leg=group(body,side*.145,.24,0)
      shape(leg,"ball",ink,0,-.13,.051,.115,.122,.15)
      limbs.push({arm,leg,side})
      shape(head,"pine",fur,side*.292,.425,0,.179,.47,.162).rotation.z=-side*.29
      shape(head,"pine",0xffb1a1,side*.306,.446,.083,.108,.29,.105).rotation.z=-side*.29
      shape(head,"ball",ivory,side*.145,-.02,.283,.233,.149,.12)
      shape(head,"ball",ink,side*.166,.13,.366,.054,.073,.05)
      shape(head,"ball",0xffffff,side*.166-.01,.16,.407,.017)
      shape(head,"ball",0xff9675,side*.276,.038,.374,.055,.025,.024)
    }
    shape(head,"ball",ink,0,.023,.412,.066,.046,.052)
    const shadow=shape(scene,"ball",0x926336,0,0,0,.4,.019,.25)
    const trophy=group(body,.49,.55,.25)
    shape(trophy,"cyl",0x71432c,0,.58,0,.028,1.3,.028)
    shape(trophy,"ball",0xffc52d,0,1.24,0,.07)
    shape(trophy,"box",0xffb321,.315,1,0,.63,.36,.04)
    shape(trophy,"box",0xfffae1,.25,1,.034,.16,.16,.03).rotation.z=.785
    return {body,head,limbs,tail,shadow,trophy}
  }
  return {shape,beam,fox,batch,mats}
}

export function mountain(container,reduced,game){
  const route=game==="grid"?gridRoute:trail
  const points=route.map(([x,z])=>ground(x,z).add(new T.Vector3(0,.33,0)))
  const gl=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:"low-power"})
  gl.setPixelRatio(Math.min(devicePixelRatio,1.65))
  container.append(gl.domElement)
  const scene=new T.Scene(),cam=new T.OrthographicCamera(-8,8,7,-7,.1,100)
  const rand=randomSource()
  scene.background=new T.Color(0xabe3ef)
  scene.add(new T.HemisphereLight(0xfff8ed,0xc1d4e4,1.82))
  const sun=new T.DirectionalLight(0xfff2d4,2.04)
  sun.position.set(-5,11,4)
  scene.add(sun)
  const land=group(scene),{shape,beam,fox,batch,mats}=modelKit(scene)
  function terrain(){
    // Hand-shaped banks leave a real gap under the wooden footbridge.
    const plane=new T.PlaneGeometry(22,17,64,60)
    plane.rotateX(-Math.PI/2)
    const pos=plane.attributes.position,col=[]
    const greens=[0x8fc960,0xabd56b,0x8dc760,0xafd96e].map(x=>new T.Color(x))
    for(let i=0;i<pos.count;i++){
      let x=pos.getX(i),z=pos.getZ(i)
      const bank=Math.abs(z-2.77-.23*Math.sin(x*1.1))
      let y=height(x,z)
      const v=Math.sin(x*.54)*.33+Math.sin(z*1.47+x*.45)*.31+rand()*.22
      const c=greens[Math.max(0,Math.min(3,Math.floor((v+1)*2)))].clone()
      if(bank<.72){
        y-=.5*(1-clamp((bank-.45)/.27))
        c.set(bank<.43?0x36bfd1:bank<.55?0x88e6df:0xf9d691)
      }
      if(z<-4.3)y-=(Math.abs(z)-4.3)*1.32
      pos.setY(i,y)
      col.push(...c.toArray())
    }
    plane.setAttribute("color",new T.Float32BufferAttribute(col,3))
    plane.computeVertexNormals()
    land.add(new T.Mesh(plane,new T.MeshStandardMaterial({vertexColors:true,flatShading:true})))
  }
  terrain()
  for(let i=0;i<14;i++){
    const x=-12+i*1.82,z=-8.45-rand()*.55,h=3.5+rand()*1.95
    shape(land,"pine",i%2?0x6399a1:0x84b5bc,x,-5.1+h/2,z,3.7,h,2.3)
    shape(land,"pine",0xe7faff,x,-5.1+h*.902,z,.79,h*.21,.49)
  }
  for(let i=0;i<17;i++){
    const x=-10+i*1.25,z=-6.6-rand(),h=1.8+rand()*2
    shape(land,"gem",i%2?0x43867b:0x5ba58f,x,-3.15,z,2,h*.86,1.8)
  }
  function pine(x,z,s){
    const g=group(land,x,height(x,z),z)
    g.scale.setScalar(s)
    shape(g,"cyl",0x7c4b33,0,.26,0,.107,.65,.107)
    shape(g,"cyl",0x658f45,.09,.018,0,.53,.036,.34).rotation.x=.3
    for(let j=0;j<3;j++)shape(g,"pine",[0x186850,0x24805b,0x49a55f][j],
      0,.77+.41*j,0,.59-.093*j,1.06,.59-.093*j)
  }
  for(let i=0;i<170;i++){
    const x=rand()*16-8,z=rand()*11.6-4.2
    if(Math.abs(z-2.77)<1 || route.some(([a,b])=>Math.hypot(a-x,b-z)<1.42))continue
    if((Math.abs(x)>5.05||z<-3.45&&x<-.6||x>3.9&&z<-.4)&&rand()<.62)pine(x,z,.48+rand()*.72)
    else {
      const s=.07+rand()*.21
      shape(land,"gem",i%3?0x73aa40:0x93af95,x,height(x,z),z,s,s*.83,s*.8)
      if(i%2)shape(land,"gem",i%5?0xffeb98:0xff8864,x+s*.4,height(x,z)+s*.68,z+.08,.07)
    }
  }
  for(const [x,z,s] of [[-5,1.2,.88],[-5.6,1.52,.79],[-4.4,-3.2,1],[game==="grid"?5.68:3,-3.1,.87],[4.3,-3.6,1],[5.1,1.1,1.08],[-.3,-4.11,.54]])pine(x,z,s)
  // Camp, guy ropes and a tiny fire beside the starting pad.
  const tent=group(land,-5.53,height(-5,4.05),4.04)
  tent.scale.setScalar(.86)
  tent.rotation.y=.34
  shape(tent,"box",0xf77a3e,.42,.51,0,.09,1.57,1.45).rotation.z=.56
  shape(tent,"box",0xffae37,-.42,.51,0,.09,1.57,1.45).rotation.z=-.56
  shape(tent,"pine",0x773725,0,.51,0,.83,1.35,.86)
  for(let i=0;game!=="grid"&&i<12;i++){
    const z=2.73+(i-5.5)*.152
    shape(land,"box",i%2?0xc08149:0xd79a55,3.52,height(3.52,z)+.12,z,1.52,.16,.145).rotation.x=.3
  }
  for(const x of game==="grid"?[]:[2.73,4.31]){
    const posts=[]
    for(const z of [2.22,2.78,3.36]){
      const y=height(x,z)+.39
      shape(land,"cyl",0x845531,x,y,z,.064,.83,.064)
      posts.push(new T.Vector3(x,y+.3,z))
    }
    beam(land,posts[0],posts[1],.036,0xf4cc7b)
    beam(land,posts[1],posts[2],.036,0xf4cc7b)
  }
  for(let i=1;game!=="grid"&&i<points.length;i++){
    const a=points[i-1].clone(),b=points[i].clone()
    a.y-=.23;b.y-=.23
    if(i!==4){
      const mid=a.clone().lerp(b,.5),delta=b.clone().sub(a)
      const m=shape(land,"box",0xe7b65d,...mid.toArray(),delta.length(),.13,.74)
      const forward=delta.normalize()
      const across=forward.clone().cross(new T.Vector3(0,1,0)).normalize()
      m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(forward,across.clone().cross(forward),across))
      for(let j=0;j<4;j++){
        const p=a.clone().lerp(b,(j+1)*.2)
        shape(land,"ball",0xffe7a5,p.x,p.y+.06,p.z,.064)
      }
    }
  }
  const colorsPad=[0x42ac9d,0xffd282,0xffc34c]
  points.forEach((p,i)=>{
    const tile=group(land,p.x,p.y,p.z)
    shape(tile,"cyl",0x95623a,0,-.27,0,.83,.35,.83)
    shape(tile,"cyl",colorsPad[i===0?0:i===9?2:1],0,-.095,0,.87,.17,.87)
    shape(tile,"cyl",i===9&&game!=="grid"?0xffcf46:0xfff4d1,0,-.01,0,.767,.07,.767)
    const disk=new T.Mesh(new T.PlaneGeometry(.56,.56),
      new T.MeshBasicMaterial({map:label(i),transparent:true,depthWrite:false}))
    disk.rotation.x=-1.28
    disk.position.set(0,.132,.49)
    tile.add(disk)
  })
  batch(land)
  const flag=group(scene,1.38,points[9].y,-4.12)
  shape(flag,"cyl",0x804832,0,.93,0,.04,1.92,.04)
  shape(flag,"ball",0xffc12d,0,1.96,0,.116)
  const cloth=new T.Mesh(new T.PlaneGeometry(1.27,.73,12,3),new T.MeshStandardMaterial({color:0xff9608,side:T.DoubleSide}))
  flag.add(cloth)
  cloth.position.set(.64,1.54,0)
  const emblem=shape(flag,"box",0xfff4aa,.47,1.54,.05,.32,.32,.045)
  emblem.rotation.z=.785
  flag.visible=game!=="grid"
  const marks=[],rain=[]
  if(game==="grid"){
    for(let a=1;a<=9;a++){
      for(const b of [a+1,a+3]){
        if(b>9||b===a+1&&a%3===0)continue
        const start=points[a].clone().lerp(points[b],.21)
        const end=points[b].clone().lerp(points[a],.21)
        start.y-=.16;end.y-=.16
        beam(scene,start,end,.09,0xfac069)
      }
    }
    for(const p of points.slice(1)){
      const g=group(scene,p.x-.5,p.y,p.z-.27)
      shape(g,"cyl",0x733f27,0,.68,0,.046,1.4,.046)
      shape(g,"ball",0xffd55b,0,1.42,0,.1)
      const banner=shape(g,"box",0xc4bfaa,.46,1.08,0,.91,.53,.075)
      const badge=shape(g,"box",0xfff3ad,.46,1.08,.06,.18,.18,.045)
      badge.rotation.z=.786
      marks.push({g,banner,badge})
    }
  }else if(game==="treasure"){
    for(const p of points.slice(1)){
      const g=group(scene,p.x,p.y,p.z-.22)
      shape(g,"box",0xb75f21,0,.24,0,.97,.45,.65)
      const lid=group(g,0,.45,-.31)
      shape(lid,"box",0xffb62c,0,.1,.31,1,.22,.69)
      for(const x of [-.32,.32]){
        shape(g,"box",0xffdb64,x,.245,0,.09,.44,.68)
        shape(lid,"box",0xffec9f,x,.1,.31,.09,.25,.72)
      }
      shape(g,"box",0xffdb56,0,.392,.367,.2,.21,.08)
      const stones=Array.from({length:4},()=>shape(g,"gem",0x17e5db,0,1,0,.156,.205,.156))
      marks.push({g,lid,stones})
    }
  }else if(game==="storm"){
    scene.background.set(0x8399c9)
    sun.color.set(0xc9d8ff)
    for(let j=0;j<5;j++){
      const x=j*3.1-6.2
      for(let i=0;i<3;i++)shape(scene,"ball",i===1?0x7e8db0:0x96aecc,x+i*.7-.7,2.25+(i===1?.3:0),-5.1,1,.7,.7)
    }
    if(!reduced)for(let j=0;j<70;j++){
      const m=shape(scene,"box",0xc6f0ff,0,0,0,.024,.31,.024)
      m.rotation.z=-.24
      m.userData={x:rand()*16-8,y:rand()*9,z:rand()*9-4}
      rain.push(m)
    }
    for(const x of [-.6,2.57]){
      const g=group(scene,x,height(x,-3.44),-3.44)
      shape(g,"cyl",0x803e1b,0,.55,0,.105,1.1,.105)
      shape(g,"cyl",0x4e3a2d,0,1.02,0,.24,.18,.24)
      const flame=shape(g,"pine",0xff8717,0,1.45,0,.26,.89,.26)
      shape(g,"ball",0xffde4d,0,1.26,.08,.148,.26,.145)
      marks.push({flame})
    }
  }
  function updateMarks({flags,line,chests}){
    marks.forEach(({g,banner,badge,lid,stones},j)=>{
      if(banner){
        const i=flags[j]
        if(i!=null)banner.material=mats.get(colors[i])
        else banner.material=mats.get(0xc4bfaa)
        badge.visible=i!=null
        g.scale.setScalar(line.includes(j+1)?1.4:i==null?.58:1)
      }
      if(lid){
        const n=chests[j+1]
        lid.rotation.x=n?0:1.35
        g.scale.setScalar(n?1:.56)
        g.position.x=points[j+1].x+(n?0:-.62)
        stones.forEach((s,i)=>{s.visible=i<n;s.position.x=(i-(n-1)/2)*.33})
      }
    })
  }
  const models=colors.map((_,i)=>fox(i))
  const confetti=Array.from({length:48},(_,i)=>{
    const m=shape(scene,"box",[...colors,0xffcd39][i%5],0,0,0,.084,.168,.025)
    m.userData={phase:rand(),x:rand()*14-7,z:rand()*9-4}
    return m
  })
  const ropes=colors.map(()=>new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0x925323})))
  ropes.forEach(l=>scene.add(l))
  let last=[],state=[],win=[],motionStart=0,frame,paused=false,lastDraw=-100,playing=false
  function update(players,winners=[],moves=[],active=false,board){
    updateMarks(board)
    playing=active
    const next=players.map((p,i)=>{
      const same=players.map((v,j)=>v.pos===p.pos?j:-1).filter(j=>j>=0)
      const scale=same.length>2?.62:same.length===2?.83:1
      const target=points[p.pos].clone()
      target.x+=(same.indexOf(i)-(same.length-1)/2)*.94*scale
      target.y+=.04;target.z-=.16
      return {target,scale,index:p.pos,out:p.out,boost:game==="summit"&&moves.some(r=>r.seat===i&&r.ticket&&r.move)}
    })
    if(next.length===state.length&&next.every((a,i)=>a.index===state[i].index&&a.out===state[i].out)
       &&String(win)===String(winners))return
    win=winners
    last=state; state=next
    motionStart=performance.now()
    state.forEach(({target,boost},i)=>{
      const rope=ropes[i]
      rope.visible=false
      if(!boost||!last[i]||reduced)return
      const pts=Array.from({length:21},(_,k)=>{
        const p=last[i].target.clone().lerp(target,k/20)
        p.y+=1.47+1.55*Math.sin(Math.PI*k/20)
        return p
      })
      rope.geometry.dispose()
      rope.geometry=new T.BufferGeometry().setFromPoints(pts)
      rope.visible=true
    })
  }
  function draw(t){
    frame=requestAnimationFrame(draw)
    const elapsed=(t-motionStart)/1000
    if(document.hidden||paused||!container.clientHeight||t-lastDraw<(reduced?180:elapsed<1.4||win.length?24:playing?64:42))return
    lastDraw=t
    const clock=reduced?0:t/1000
    rain.forEach(m=>{
      const {x,y,z}=m.userData,fall=(clock*4.2+y)%9
      m.position.set(x-fall*.24,7-fall,z)
    })
    marks.forEach(({stones,flame,banner},i)=>{
      if(stones)for(const s of stones){s.rotation.y=clock*1.8+i;s.position.y=1.02+.065*Math.sin(clock*3+i)}
      if(flame)flame.scale.y=.87+.12*Math.sin(clock*9+i)
      if(banner)banner.rotation.y=.25*Math.sin(clock*2+i)
    })
    const wave=cloth.geometry.attributes.position
    for(let i=0;i<wave.count;i++){
      const k=wave.getX(i)+.635
      wave.setZ(i,Math.sin(k*6-clock*4)*k*.16)
    }
    wave.needsUpdate=true
    cloth.geometry.computeVertexNormals()
    emblem.position.z=.068+Math.sin(.47*6-clock*4)*.065
    models.forEach(({body,tail,limbs,head,shadow,trophy},i)=>{
      const seat=state[i]
      body.visible=shadow.visible=!!seat&&!seat.out
      if(!body.visible)return
      const prev=last[i],steps=prev?seat.index-prev.index:0
      const direct=game==="grid"&&seat.index>0
      const jump=(direct?!!steps:steps>0)&&!reduced,boost=seat.boost&&jump
      const progress=jump?clamp(elapsed/(direct?.63:boost?1.22:.36*steps)):1
      const dancing=win.includes(i)&&!reduced
      trophy.visible=win.includes(i)
      trophy.rotation.z=-.18+Math.sin(clock*5)*.11
      const flight=boost?Math.sin(Math.PI*progress):0
      const stride=progress*(direct?1:steps),part=stride%1
      const q=seat.target.clone()
      if(progress<1){
        if(boost||direct)q.lerpVectors(prev.target,seat.target,progress)
        else{
          const k=prev.index+Math.floor(stride)
          q.lerpVectors(k===prev.index?prev.target:points[k], k+1===seat.index?seat.target:points[k+1],part)
        }
      }
      shadow.position.copy(q)
      shadow.position.y+=.014
      const hop=progress<1?(boost?1.55*flight:4*part*(1-part)*.61):dancing?Math.abs(Math.sin(clock*4))*.43:0
      q.y+=hop
      body.position.copy(q)
      body.scale.setScalar(seat.scale)
      body.rotation.x=-.28
      body.rotation.y=progress<1?Math.sign(seat.target.x-prev.target.x)*.55:Math.sin(clock*1.72+i)*.12
      head.rotation.z=Math.sin(clock*1.65+i*.47)*.057
      tail.rotation.y=.52+Math.sin(clock*4+i)*.43
      limbs.forEach(({arm,leg,side})=>{
        arm.rotation.z=side*(dancing?2.42+Math.sin(clock*6)*.35:progress<1?boost?2.67:1.2:.23)
        leg.rotation.x=side*Math.sin(stride*tau)*.89
      })
      if(progress===1)ropes[i].visible=false
    })
    confetti.forEach(m=>{
      m.visible=!!win.length&&!reduced
      if(!m.visible)return
      const {phase,x,z}=m.userData
      m.position.set(x+Math.sin(clock*1.8+phase*19)*.37,8-((clock*.31+phase)%1)*12,z)
      m.rotation.set(clock*4+phase,clock*6+phase*19,phase*7+clock)
    })
    gl.render(scene,cam)
  }
  function resize(){
    const w=container.clientWidth,h=container.clientHeight
    if(!w||!h)return
    const width=Math.max(13.3,11.7*w/h)
    Object.assign(cam,{left:-width/2,right:width/2,top:width*h/w/2,bottom:-width*h/w/2})
    cam.position.set(0,14,16.8)
    cam.lookAt(0,.32,0)
    cam.updateProjectionMatrix()
    gl.setSize(w,h,false)
    lastDraw=-300
  }
  const observer=new ResizeObserver(resize)
  observer.observe(container)
  resize()
  frame=requestAnimationFrame(draw)
  return {update,stop(){
    paused=true
    cancelAnimationFrame(frame)
    observer.disconnect()
    scene.traverse(m=>{
      if(m.isInstancedMesh)m.dispose()
      m.geometry?.dispose()
      m.material?.map?.dispose()
      m.material?.dispose()
    })
    gl.dispose()
    gl.domElement.remove()
  }}
}
