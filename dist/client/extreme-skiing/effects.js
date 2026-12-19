import * as T from '../speed-chase/three.module.min.js'
import { colors } from './rider.js?v=20261219-vs1'
import { batch } from './landscape.js?v=20261219-hit1'
import { fallPose } from './fall.js'
import { random } from './course.js'
// Fixed instance buffers, animated by simulation time. A pause freezes the
// burst, and replaying a contact reproduces its trajectory without a timer.
function contactEffects(root, seed, q) {
  const rnd = random(seed + 751),
    temp = new T.Object3D()
  const shards = Array.from({ length: 36 + q * 12 }, (_, i) => ({
    angle: rnd() * Math.PI * 2,
    v: 1 + rnd() * 5,
    up: 1 + rnd() * 4,
    life: 0.34 + rnd() * 0.46,
    radius: 0.035 + rnd() * 0.114,
    drop: i % 3 === 0,
  }))
  const spray = new T.InstancedMesh(
    new T.IcosahedronGeometry(1),
    new T.MeshLambertMaterial({ flatShading: true }),
    shards.length,
  )
  spray.frustumCulled = false
  const rim = new T.Mesh(
    new T.SphereGeometry(1, 24, 16),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { fade: { value: 1 } },
      vertexShader: `varying float edge;
   void main(){
     vec4 p=modelViewMatrix*vec4(position,1.);
     edge=1.-max(0.,dot(normalize(normalMatrix*normal),normalize(-p.xyz)));
     gl_Position=projectionMatrix*p;
   }`,
      fragmentShader: `varying float edge; uniform float fade;
   void main(){
     gl_FragColor=vec4(mix(vec3(.02,.76,1.),vec3(.87,1.,1.),smoothstep(.54,.92,edge)),fade*(.06+.92*edge*edge));
   }`,
    }),
  )
  const star = new T.Shape()
  for (let j = 0; j < 10; j++) {
    const a = (j * Math.PI) / 5,
      r = j % 2 ? 0.5 : 1
    star[j ? 'lineTo' : 'moveTo'](r * Math.sin(a), r * Math.cos(a))
  }
  star.closePath()
  const stars = batch(
    root,
    new T.ShapeGeometry(star),
    [0xffcf33, 0xffed73, 0xffb92d].map((col) => [0, 0, 0, 1, 1, 1, col]),
    true,
  )
  stars.frustumCulled = false
  root.add(spray, rim)
  const tint = new T.Color()
  let last
  return (p, firstPerson) => {
    const hit = p.collision,
      age = hit ? p.elapsed - hit.time : Infinity
    const bubble = hit?.kind === 'shield' && age >= 0 && age < 0.38
    rim.visible = !firstPerson && (!!p.shield || bubble)
    if (rim.visible) {
      const r = bubble ? 1.17 + age * 2.6 : 1.16 + 0.025 * Math.sin(p.elapsed * 5)
      rim.position.set(p.x, p.y + 0.92, -p.s)
      rim.scale.setScalar(r)
      rim.material.uniforms.fade.value = bubble ? 1 - age / 0.38 : 0.85
    }
    stars.visible = !firstPerson && hit?.kind === 'hit' && p.fall > 0
    if (stars.visible) {
      for (let i = 0; i < 3; i++) {
        const a = age * 7 + i * 2.0944
        temp.position.set(
          p.x + Math.cos(a) * 0.64,
          p.y + 2.02 + Math.sin(a * 2) * 0.095 - 0.53 * Math.sin((Math.PI * p.fall) / p.fallLength),
          -p.s + Math.sin(a) * 0.42,
        )
        temp.rotation.set(-0.42, 0, a * 0.55)
        temp.scale.setScalar(0.145 * Math.min(1, p.fall * 6, age * 22))
        temp.updateMatrix()
        stars.setMatrixAt(i, temp.matrix)
      }
      stars.instanceMatrix.needsUpdate = true
    }
    spray.visible = age >= 0 && age < 0.8
    if (!spray.visible) return
    const shield = hit.kind === 'shield',
      pole = hit.kind === 'pole',
      pine = hit.type === 'pine'
    const amount = Math.ceil(
      shards.length * (pole ? 0.2 : hit.kind === 'graze' ? 0.45 : 0.58 + 0.42 * hit.power),
    )
    if (last !== hit) {
      for (let i = 0; i < amount; i++) {
        const color = shield
          ? [0x36ddff, 0x79ffff, 0xffffff]
          : pole
            ? [0xff9034, 0xffed70, 0xffffff]
            : pine
              ? [0xc8eaff, 0xffffff, 0xf5feff]
              : [0x7396bf, 0xd4f2ff, 0xffffff]
        spray.setColorAt(i, tint.setHex(color[i % 3]))
      }
      spray.instanceColor.needsUpdate = true
      last = hit
    }
    spray.count = amount
    for (let i = 0; i < amount; i++) {
      const d = shards[i],
        fall = pine && d.drop && !shield
      const radius = (0.2 + age * d.v) * (0.55 + hit.power * 0.65)
      const x = hit.x + Math.cos(d.angle) * radius + hit.side * age
      const y =
        hit.y + (fall ? 1.7 + d.up * 0.32 : pole ? 1.45 : 0.56) + (fall ? 0 : d.up * age) - 5.8 * age * age
      temp.position.set(x, y, -hit.s + Math.sin(d.angle) * radius - age * 1.8)
      const r = d.radius * Math.max(0, 1 - age / d.life) * (fall ? 1.7 : 1)
      temp.scale.set(r, pole || shield ? 2.4 * r : r, r)
      temp.rotation.set(age * 5, d.angle, d.angle + age * 4)
      temp.updateMatrix()
      spray.setMatrixAt(i, temp.matrix)
    }
    spray.instanceMatrix.needsUpdate = true
  }
}
export function effects(root, c, outfit, q) {
  const impacts = contactEffects(root, c.seed, q)
  const rnd = random(c.seed),
    temp = new T.Object3D(),
    N = 100 + q * 55
  const flake = new T.InstancedMesh(
    new T.IcosahedronGeometry(1),
    new T.MeshBasicMaterial({ color: 0xf5fdff, transparent: true, opacity: 0.82 }),
    N * 3,
  )
  const powder = flake.clone()
  powder.material = flake.material.clone()
  powder.material.color.setHex(colors[outfit[9]])
  root.add(flake, powder)
  const drops = Array.from({ length: N * 3 }, () => [rnd() * 44 - 22, rnd() * 21, rnd() * 44 - 10])
  const pool = Array.from({ length: N }, () => ({ life: 0 }))
  const tracks = new Float32Array(6 * 6 * 180)
  const geometry = new T.BufferGeometry(),
    attr = new T.BufferAttribute(tracks, 3)
  geometry.setAttribute('position', attr)
  const path = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      color: colors[outfit[8]],
      transparent: true,
      opacity: 0.45,
      side: T.DoubleSide,
    }),
  )
  path.frustumCulled = false
  root.add(path)
  let cursor = 0,
    tail = 0,
    previous = null
  const wave = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 1),
    new T.MeshLambertMaterial({ color: 0xe1f5ff, flatShading: true }),
    100,
  )
  root.add(wave)
  wave.visible = false
  const rails = [],
    seats = [],
    lift = new T.Group()
  root.add(lift)
  for (let i = 0; i < 8; i++) {
    const chair = new T.Group()
    batch(chair, new T.BoxGeometry(), [
      [0, 0, 0, 2.25, 0.18, 0.8, 0xf7491e],
      [0, 0.44, 0.39, 2.25, 0.7, 0.16, 0x193964],
      [0, 1.95, 0.41, 0.075, 2.6, 0.075, 0x193964],
      [-1, 0.35, 0.04, 0.085, 0.66, 0.69, 0x234971],
      [1, 0.35, 0.04, 0.085, 0.66, 0.69, 0x234971],
    ])
    seats.push(chair)
    lift.add(chair)
  }
  rails.push([0, 3.24, 0, 155, 0.066, 0.066, 0x18456c, 0, 0.128])
  batch(lift, new T.BoxGeometry(), rails)
  const confetti = batch(
    root,
    new T.PlaneGeometry(0.075, 0.21),
    Array.from({ length: 156 }, (_, i) => [0, 0, 0, 1, 1, 1, colors[i % 6]]),
    true,
  )
  confetti.frustumCulled = false
  const shadow = new T.Mesh(
    new T.CircleGeometry(1, 32),
    new T.MeshBasicMaterial({ color: 0x30569a, transparent: true, opacity: 0.36, depthWrite: false }),
  )
  root.add(shadow)
  function draw(p, t, dt, menu, run, firstPerson) {
    impacts(p, firstPerson)
    confetti.visible = !!run?.won
    if (confetti.visible) {
      for (let i = 0; i < 156; i++) {
        temp.position.set(
          p.x + Math.sin(i * 47) * 4,
          p.y + 6 - ((i + t * 2.4) % 7),
          -p.s - 1 + Math.cos(i * 89) * 2,
        )
        temp.rotation.set(i + t * 5, t + i, Math.sin(i))
        temp.scale.setScalar(1)
        temp.updateMatrix()
        confetti.setMatrixAt(i, temp.matrix)
      }
      confetti.instanceMatrix.needsUpdate = true
    }
    const amount = menu ? 0.46 : [0, 0.04, 0.35, 0.78, 1, 0.15, 0.19][c.weather]
    flake.count = Math.floor(amount * drops.length)
    for (let i = 0; i < flake.count; i++) {
      const [x, y, s] = drops[i]
      temp.position.set(
        p.x + ((x + 66 + t * (c.weather === 4 ? 7 : 1.2)) % 44) - 22,
        p.y + 16 - ((y + t * 2.8) % 21),
        -p.s + 10 - ((s + 44 + p.s) % 44),
      )
      temp.scale.setScalar(0.014 + 0.011 * (i % 4))
      temp.updateMatrix()
      flake.setMatrixAt(i, temp.matrix)
    }
    flake.instanceMatrix.needsUpdate = true
    const { g } = p
    shadow.position.set(p.x, g.h + (menu ? 0.02 : 0.064), -p.s)
    shadow.rotation.set(-Math.PI / 2 + (menu ? 0 : Math.atan(g.ds)), 0, Math.atan(g.dx), 'ZXY')
    shadow.scale.set(0.47, 1.07, 1)
    shadow.material.opacity = (menu ? 0.18 : 0.35) / (1 + p.y - g.h)
    lift.position.set(c.center(40), c.base(40) + 14, -40)
    lift.visible = p.s < 85
    seats.forEach((chair, i) => {
      chair.position.x = ((i * 17 + t * 2) % 136) - 68
      chair.position.y = chair.position.x * 0.128
    })
    wave.visible = !!run && c.mode === 'escape' && run.danger < 65
    if (wave.visible) {
      for (let i = 0; i < wave.count; i++) {
        const x = p.x + Math.sin(i * 787) * 26,
          s = run.front - (i % 6) * 2 + Math.sin(t * 4 + i) * 1.5
        temp.position.set(x, c.height(x, s) + 1 + (i % 4), -s)
        temp.rotation.x = t * 2 + i
        temp.scale.setScalar(2 + (i % 5) * 0.56)
        temp.updateMatrix()
        wave.setMatrixAt(i, temp.matrix)
      }
      wave.instanceMatrix.needsUpdate = true
    }
    if (!menu && dt > 0 && p.vs > 1 && !p.air) {
      const skid = p.fall ? fallPose(p).down : 0
      const strength =
        Math.abs(p.steer) + p.brake + p.landing * 2 + skid * Math.min(1.45, p.vs / 12) + (p.boost ? 0.6 : 0)
      for (let i = 0; i < Math.min(25, dt * (75 + strength * 390)); i++) {
        const side = rnd() < 0.5 ? -1 : 1
        Object.assign(pool[cursor++ % N], {
          x: p.x + side * (0.17 + 0.3 * skid),
          y: p.y + 0.12,
          s: p.s - 0.45,
          life: 0.18 + rnd() * 0.32,
          vx: p.vx * 0.55 + (side - p.steer * 1.6) * rnd() * (2 + strength * 3),
          vy: rnd() * (1.2 + strength * 2.4),
          vs: p.vs * (0.48 + rnd() * 0.31),
        })
      }
      const next = []
      for (const d of [-1, 1]) {
        const x = p.x + d * 0.184,
          s = p.s - 0.46
        next.push([x, c.height(x, s) + 0.049, -s])
      }
      if (previous && Math.abs(previous[0][2] + p.s) < 4) {
        for (let i = 0; i < 2; i++) {
          const a = previous[i],
            b = next[i],
            w = skid ? 0.039 + skid * 0.075 : p.boost ? 0.103 : 0.039
          tracks.set(
            [
              a[0] - w,
              a[1],
              a[2],
              a[0] + w,
              a[1],
              a[2],
              b[0] + w,
              b[1],
              b[2],
              a[0] - w,
              a[1],
              a[2],
              b[0] + w,
              b[1],
              b[2],
              b[0] - w,
              b[1],
              b[2],
            ],
            tail * 36 + 18 * i,
          )
        }
        tail = (tail + 1) % 180
        attr.needsUpdate = true
      }
      previous = next
    } else previous = null
    powder.count = 0
    for (const b of pool)
      if ((b.life -= dt) > 0) {
        b.x += dt * b.vx
        b.s += dt * b.vs
        b.vy -= dt * 10
        b.y += dt * b.vy
        temp.position.set(b.x, b.y, -b.s)
        temp.scale.setScalar(0.295 * b.life)
        temp.updateMatrix()
        powder.setMatrixAt(powder.count++, temp.matrix)
      }
    powder.instanceMatrix.needsUpdate = true
  }
  for (const m of [wave, powder, flake]) m.frustumCulled = false
  return draw
}
