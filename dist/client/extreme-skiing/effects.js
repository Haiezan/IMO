import * as T from '../speed-chase/three.module.min.js'
import { colors } from './rider.js'
import { batch } from './landscape.js'
import { random } from './course.js'
export function effects(root, c, outfit, q) {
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
  function draw(p, t, dt, menu, run) {
    confetti.visible = !!run?.won
    if (confetti.visible) {
      for (let i = 0; i < 156; i++) {
        temp.position.set(p.x + Math.sin(i * 47) * 4, p.y + 6 - ((i + t * 2.4) % 7), -p.s - 1 + Math.cos(i * 89) * 2)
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
      const strength = Math.abs(p.steer) + p.brake + p.landing * 2 + p.fall + (p.boost ? 0.6 : 0)
      for (let i = 0; i < Math.min(25, dt * (75 + strength * 390)); i++) {
        const side = rnd() < 0.5 ? -1 : 1
        Object.assign(pool[cursor++ % N], {
          x: p.x + side * 0.17,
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
            w = p.boost ? 0.103 : 0.039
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
