import * as T from '../speed-chase/three.module.min.js'
import { landmarks } from './course.js'
import { batch, label } from './landscape.js?v=20261219-hit1'
import { drift } from './collision.js'
const { sin, cos, PI } = Math
const white = 0xfffbeb,
  wood = 0x915028,
  iron = 0x123c5c
// Moving scenery is attached to (and released with) the corresponding 100 m section.
export function resort(c, n, root, rnd) {
  const ticks = [],
    boxes = [],
    crystals = [],
    glow = [],
    a = n * 100
  const point = (s, u) => {
    const x = c.center(s) + u
    return [x, c.height(x, s), -s]
  }
  const cube = () => new T.BoxGeometry()
  function animal(s, u, kind) {
    const group = new T.Group(),
      parts = [],
      limbs = []
    const deer = kind === 0,
      hare = kind === 1,
      coat = deer ? 0xb66632 : hare ? white : 0xd6541a
    const scale = deer ? 1 : hare ? 0.54 : 0.44
    parts.push(
      [0, 0.91, 0, 0.83, 0.44, 0.38, coat],
      [0.67, 1.38, 0, 0.36, 0.38, 0.32, coat],
      [0.9, 1.32, 0, 0.22, 0.14, 0.18, white],
      [1.09, 1.35, 0, 0.067, 0.056, 0.082, iron],
      [0.49, 1.14, 0, 0.26, 0.42, 0.26, coat, 0, -0.39],
    )
    for (const side of [-1, 1]) {
      parts.push(
        [0.78, 1.47, side * 0.286, 0.063, 0.063, 0.048, iron],
        [0.6, 1.77, side * 0.17, 0.093, hare ? 0.42 : 0.19, 0.081, coat, 0, 0.2],
      )
      if (deer)
        parts.push(
          [0.46, 1.92, side * 0.21, 0.065, 0.38, 0.06, wood, 0, 0.61],
          [0.46, 2.15, side * 0.21, 0.045, 0.18, 0.05, wood],
        )
      for (const x of [-0.47, 0.46]) limbs.push([x, 0.41, side * 0.19, 0.11, 0.41, 0.11, coat])
    }
    parts.push([
      -0.82,
      kind === 2 ? 1.42 : 1.06,
      0,
      0.28,
      kind === 2 ? 0.75 : 0.22,
      0.23,
      kind === 2 ? coat : white,
      0,
      0.44,
    ])
    batch(group, new T.SphereGeometry(1, 8, 6), parts)
    const legs = batch(group, new T.SphereGeometry(1, 6, 4), limbs)
    group.scale.setScalar(scale)
    root.add(group)
    const [x, y, z] = point(s, u)
    group.position.set(x, y, z)
    ticks.push((t) => {
      const d = sin(0.69 * t + n)
      group.position.x = x + d * 2
      group.position.y = c.height(group.position.x, s) + Math.abs(sin(t * 6)) * 0.23
      group.rotation.y = cos(t * 0.69 + n) > 0 ? 0 : PI
      legs.rotation.z = sin(t * 6) * 0.26
    })
  }
  if (n % 2 === 0 && n >= 0) animal(a + 48, c.width(a + 48) - 1, n % 3)
  if (n % 3 === 0 && n >= 0) {
    const [x, y, z] = point(a + 34, -c.width(a + 34) - 4)
    const plume = batch(
      root,
      new T.IcosahedronGeometry(1),
      Array.from({ length: 6 }, (_, i) => [0, 0, 0, 1, 1, 1, 0xe0eaff]),
      true,
    )
    plume.material.transparent = true
    plume.material.opacity = 0.42
    const o = new T.Object3D()
    ticks.push((t) => {
      for (let i = 0; i < 6; i++) {
        const f = (i + t * 1.4) % 6
        o.position.set(x + 1.5 + f * 0.55, y + 5.45 + f * 0.78, z + 0.4 + sin(f) * 0.3)
        o.scale.setScalar(0.22 + 0.15 * f)
        o.updateMatrix()
        plume.setMatrixAt(i, o.matrix)
      }
      plume.instanceMatrix.needsUpdate = true
    })
  }
  for (const item of c.objects(n)) {
    const { type, s, u, i } = item
    const [x, y, z] = point(s, u)
    if (type === 'boulder') {
      const rock = batch(root, new T.DodecahedronGeometry(1.37), [[0, 0, 0, 1, 1, 1, 0x526078]])
      ticks.push((_, p) => {
        rock.position.x = x + drift(item, p.elapsed)
        rock.position.set(rock.position.x, c.height(rock.position.x, s) + 1, z)
        rock.rotation.z = -drift(item, p.elapsed) / 1.37
      })
    }
    if (type !== 'land') continue
    const sign = label(root, landmarks[i], x, y + 2.7, s, 4.7, 1.16, '#067b93')
    boxes.push([x, y + 1, z, 0.15, 2.8, 0.15, wood])
    if (i === 0 || i === 7) animal(s + 3, u + 2, i === 7 ? 1 : 0)
    if (i === 1 || i === 3) {
      for (let j = 0; j < 18; j++)
        crystals.push([x - 6 + rnd() * 12, y + 4, z - 4 - rnd() * 3, 0.9, 3 + rnd() * 5, 0.9, 0x76e5ff])
    }
    if (i === 2 || i === 5 || i === 6) {
      boxes.push([x, y + 2, z - 6, 8, 0.37, 6, wood], [x, y + 3, z - 8.7, 8, 0.24, 0.24, white])
      for (const side of [-1, 1])
        boxes.push(
          [x + side * 3, y, z - 6, 0.45, 4, 0.45, wood],
          [x + side * 3, y + 2.6, z - 8.7, 0.15, 1, 0.15, wood],
        )
      if (i === 6) boxes.push([x, y + 5, z - 6, 9, 0.36, 6, 0xff5a21])
    }
    sign.renderOrder = 1
  }
  if (n >= 0 && n % 3 === 1) {
    const flock = new T.Group()
    root.add(flock)
    const [x, y, z] = point(a + 50, 0)
    flock.position.set(x, y + 15, z)
    for (const side of [-1, 1]) {
      const birds = batch(
        flock,
        cube(),
        Array.from({ length: 6 }, (_, i) => [
          i * 2,
          1 + sin(i),
          Math.abs(i - 3) * 1.5,
          0.75,
          0.058,
          0.23,
          iron,
          0,
          side * 0.29,
        ]),
      )
      ticks.push((t) => {
        birds.position.x = side * 0.336
        birds.rotation.z = side * 0.055 * sin(t * 5)
      })
    }
    ticks.push((t) => {
      flock.position.x = x + 16 * sin(t * 0.25)
    })
  }
  if (c.time >= 3 || c.weather === 4) {
    for (let j = 0; j < 5; j++) {
      const s = a + j * 20,
        [x, y, z] = point(s, (j % 2 ? -1 : 1) * (c.width(s) - 1))
      boxes.push([x, y + 2.2, z, 0.16, 4.6, 0.16, iron])
      glow.push([x, y + 4.64, z, 0.25, 0.58, 0.25, 0xffeeaa])
    }
  }
  if (c.end >= a && c.end < a + 100) {
    for (let i = 0; i < 56; i++) {
      const side = i % 2 ? -1 : 1,
        s = c.end - 45 + rnd() * 53
      const [x, y, z] = point(s, side * (c.width(s) + rnd() * 3))
      boxes.push(
        [x, y + 0.9, z, 0.48, 1.15, 0.51, [0x007bbd, 0xf5515b, 0xffbb11, 0x10bbbb][i % 4]],
        [x, y + 1.65, z, 0.44, 0.44, 0.44, 0xf9c092],
      )
      glow.push([x, y + 1.95, z, 0.5, 0.23, 0.5, white])
    }
  }
  batch(root, cube(), boxes)
  batch(root, new T.OctahedronGeometry(), crystals)
  batch(root, cube(), glow, true)
  root.userData.animate = (t, p) => ticks.forEach((fn) => fn(t, p))
}
