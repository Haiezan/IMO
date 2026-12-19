import * as T from '../speed-chase/three.module.min.js'
import { fenced } from './collision.js'
import { random, clamp, mix } from './course.js'
const { sin, cos, PI, abs, min, max } = Math
export const palettes = [
  [0x418bdb, 0xffd9a5, 0xffd398, 0xadc9ef],
  [0x177ee0, 0xc8efff, 0xfff2d8, 0xaccdf6],
  [0x5753b6, 0xffa886, 0xffb488, 0xb1a9ea],
  [0x030e39, 0x385498, 0xabc4ff, 0x627cd9],
  [0x03143e, 0x255998, 0x87ffec, 0x779af9],
]
export function sky(c) {
  const group = new T.Group(),
    rnd = random(437 + c.zone)
  const [top, horizon, sun, shade] = palettes[c.time],
    night = c.time >= 3
  const dome = new T.Mesh(
    new T.SphereGeometry(960, 48, 30),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        topC: { value: new T.Color(c.weather === 4 ? 0x8fa7c2 : top) },
        low: { value: new T.Color(horizon) },
        aurora: { value: c.time === 4 ? 1 : 0 },
        time: { value: 0 },
      },
      vertexShader:
        'varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 v;uniform vec3 topC,low;uniform float aurora,time;
 void main(){vec3 d=normalize(v);float h=d.y;
 vec3 col=mix(low,topC,smoothstep(-.15,.48,h));
 float l=length(d-normalize(vec3(.48,.32,-1.)));
 col+=vec3(1.,.84,.51)*(.13/(.12+l*5.)+1.-smoothstep(.048,.053,l));
 float w=atan(d.x,-d.z);float a=h-.158-.072*sin(w*4.+time*.1)-.04*sin(11.*w);
 col+=aurora*(vec3(.03,1.1,.51)+vec3(.49,-.3,.48)*sin(5.*w))*exp(-abs(a)*9.)*(.7+.3*sin(w*67.+time))*smoothstep(-.04,.04,a);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
 }`,
    }),
  )
  dome.renderOrder = -10
  group.add(dome)
  const cloud = new T.InstancedMesh(
    new T.SphereGeometry(1, 10, 6),
    new T.MeshBasicMaterial({ color: night ? 0x6379ab : 0xfffaff, fog: false }),
    night ? 450 : 120,
  )
  const obj = new T.Object3D()
  for (let i = 0; i < cloud.count; i++) {
    const a = night ? rnd() * 6.28 : Math.floor(i / 8) * 0.427 + rnd() * 0.12,
      h = night ? rnd() * 420 : 110 + 42 * sin(Math.floor(i / 8) * 2) + rnd() * 21
    obj.position.set(sin(a) * 620, h, cos(a) * 620)
    if (night) obj.scale.setScalar(rnd() * 1.4 + 0.4)
    else obj.scale.set(23 + rnd() * 57, 5 + rnd() * 16, 38)
    obj.updateMatrix()
    cloud.setMatrixAt(i, obj.matrix)
  }
  group.add(cloud)
  for (let layer = 0; layer < 3; layer++) {
    const pos = [],
      colors = [],
      idx = [],
      N = 400
    for (let i = 0; i <= N; i++) {
      const a = (i * 2 * PI) / N
      const peak =
        38 + 32 * cos(7 * a + layer) + 22 * cos(13 * a - layer * 2) + 14 * sin(29 * a + layer) + rnd() * 12
      for (let j = 0; j <= 10; j++) {
        const r = 470 - layer * 100 - j * 9 + sin(a * 41) * 18 + rnd() * 16
        const h = peak * (1 - j * 0.088) - layer * 39 - j * 17 + rnd() * 9
        pos.push(r * sin(a), h, r * cos(a))
        const stone = j > 1 && j < 8 && sin(a * 33 + j * 0.64 + layer) + rnd() > 0.97
        const color = new T.Color(stone ? 0x416292 : j > 6 ? 0x527aab : 0xf2faff)
        color.lerp(new T.Color(horizon), 0.53 - layer * 0.18).multiplyScalar(night ? 0.42 : 1)
        colors.push(color.r, color.g, color.b)
        const q = i * 11 + j
        if (i && j) idx.push(q - 12, q - 11, q, q - 12, q, q - 1)
      }
    }
    const geo = geometry(pos, colors, idx)
    group.add(
      new T.Mesh(
        geo,
        new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide, fog: false }),
      ),
    )
  }
  group.tick = (t) => {
    dome.material.uniforms.time.value = t
    cloud.rotation.y = t * 0.002
  }
  return group
}
function geometry(p, c, i) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  if (c) g.setAttribute('color', new T.Float32BufferAttribute(c, 3))
  if (i) g.setIndex(i)
  g.computeVertexNormals()
  return g
}
function snow(c, n) {
  const pos = [],
    colors = [],
    idx = [],
    uv = [],
    cols = []
  for (let u = -100; u <= 100; u += abs(u) < 26 ? 1 : abs(u) < 44 ? 3 : 8) cols.push(u)
  const low = c.time >= 3,
    shade = new T.Color(low ? 0x6582bf : 0xa8c9ef),
    ice = new T.Color(0x68d5ef)
  const rows = 80
  for (let i = 0; i <= rows; i++) {
    const s = n * 100 + (i * 100) / rows,
      row = c.row(s)
    cols.forEach((u, j) => {
      const h = c.surface(row, u)
      pos.push(row.c + u, h, -s)
      const col = new T.Color(0xf7fcff).lerp(
        shade,
        0.12 +
          0.08 * sin(u * 1.2 + s * 0.35) +
          0.05 * cos(u * 0.58 - s * 0.33) +
          0.48 * clamp((abs(u) - row.w + 3) / 4, 0, 1),
      )
      if (c.time >= 3) {
        const glow = Math.max(0, 1 - Math.hypot(Math.abs(u) - row.w + 1, ((s + 10) % 20) - 10) / 8)
        col.lerp(new T.Color(0xffdf9c), glow * 0.7).multiplyScalar(0.69 + glow * 0.75)
      }
      if (c.ice(s, u)) col.lerp(ice, 0.73 + 0.15 * sin(s + u))
      if (row.r && abs(s - row.r.lip) < 2 && abs(u - row.r.side) < 5) col.lerp(new T.Color(0x0396df), 0.6)
      colors.push(col.r, col.g, col.b)
      uv.push(u, s)
      const k = i * cols.length + j
      if (i && j) idx.push(k - cols.length - 1, k - cols.length, k, k - cols.length - 1, k, k - 1)
    })
  }
  const geo = geometry(pos, colors, idx)
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  const mat = new T.MeshPhongMaterial({ vertexColors: true, shininess: 30, specular: 0x273c4e })
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 piste;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\npiste=uv;')
    shader.fragmentShader =
      'varying vec2 piste;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
   #include <color_fragment>
   float x=piste.x+.08*sin(piste.y*.43);
   float grain=fract(sin(dot(floor(piste*95.),vec2(12.9898,78.233)))*43758.5453);
   float tracks=abs(abs(x)-3.85);
   diffuseColor.rgb*=.967+.044*grain+.018*sin(x*39.)-.078*(1.-smoothstep(.13,.21,tracks))+.018*sin(x*4.2+piste.y*.4);
  `,
      )
  }
  return new T.Mesh(geo, mat)
}
// A scalloped silhouette and irregular snow shelves on each crown.
function fir(lod, rnd) {
  const p = [],
    cs = [],
    idx = [],
    N = lod ? 7 : 14
  for (let j = 0; j < (lod ? 3 : 5); j++) {
    const z = j * (lod ? 0.23 : 0.137),
      r = (1 - z) * 0.26
    for (let snow = 0; snow < 2; snow++) {
      const col = new T.Color(snow ? 0xebf7ff : 0x075349)
      const start = p.length / 3
      const height = (lod ? 0.45 : 0.38) * (1 - z * 0.3)
      for (let i = 0; i < N; i++) {
        const a = (i * 2 * PI) / N + j * 0.49,
          R = r * (0.92 + rnd() * 0.14) * (i % 2 ? 0.8 : 1) * (snow ? 0.95 : 1)
        p.push(R * sin(a), 0.085 + z + (i % 2 ? 0.06 : 0) + rnd() * 0.032 + snow * 0.093, R * cos(a))
        cs.push(col.r, col.g, col.b)
        idx.push(start + i, start + ((i + 1) % N), start + N)
      }
      p.push(0.008, z + 0.09 + height + snow * 0.077, 0)
      cs.push(col.r, col.g, col.b)
    }
  }
  return geometry(p, cs, idx)
}
export function batch(root, geo, items, basic = false, vertexColors = false) {
  if (!items.length) {
    geo.dispose()
    return
  }
  const mat = basic
    ? new T.MeshBasicMaterial({ side: T.DoubleSide })
    : new T.MeshLambertMaterial({ flatShading: true, side: T.DoubleSide, vertexColors })
  const mesh = new T.InstancedMesh(geo, mat, items.length),
    o = new T.Object3D()
  items.forEach(([x, y, z, w, h, d, color, ry = 0, rz = 0, rx = 0], i) => {
    o.position.set(x, y, z)
    o.scale.set(w, h, d)
    o.rotation.set(rx, ry, rz, 'YXZ')
    o.updateMatrix()
    mesh.setMatrixAt(i, o.matrix)
    mesh.setColorAt(i, new T.Color(color))
  })
  root.add(mesh)
  return mesh
}
export function label(root, text, x, y, s, w, h, bg = '#06366b', fg = 'white') {
  const canvas = document.createElement('canvas')
  canvas.width = w < 2 ? 168 : 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 512, 128)
  ctx.fillStyle = fg
  ctx.font = '900 italic 74px Microsoft YaHei, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, canvas.width / 2, 66, canvas.width - 20)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map, side: T.DoubleSide }))
  mesh.position.set(x, y, -s)
  root.add(mesh)
  return mesh
}
export function chunk(c, n, quality) {
  const root = new T.Group(),
    rnd = random(c.seed + n * 4637),
    a = n * 100,
    theme = c.theme(a)
  root.add(snow(c, n))
  const boxes = [],
    lights = [],
    rocks = [],
    trees = [[], []],
    shadows = [],
    orbs = [],
    ice = [],
    tokens = [],
    chests = [],
    flakes = []
  const night = c.time >= 3
  function point(u, s) {
    const x = c.center(s) + u
    return [x, c.height(x, s), -s]
  }
  function pine(x, y, z, h, lod) {
    trees[+lod].push([
      x,
      y,
      z,
      h * (0.7 + rnd() * 0.45),
      h,
      h * (0.8 + rnd() * 0.32),
      [0xc3ecf5, 0xf6ffff, 0x98cbd5, 0xdeeeff][Math.floor(rnd() * 4)],
      rnd() * 6,
    ])
    boxes.push([x, y, z, h * 0.047, h * 0.4, h * 0.047, 0x654537])
    if (!lod) {
      const g = c.sample(x, -z)
      shadows.push([
        x - h * 0.08,
        y + 0.09 - h * 0.08 * g.dx,
        z,
        h * 0.27,
        0.032,
        h * 0.23,
        night ? 0x5371b0 : 0xb0d1ef,
        0,
        Math.atan(g.dx),
        Math.atan(g.ds),
      ])
    }
  }
  const count = [66, 127, 38, 32, 89, 94][theme] * (quality === 0 ? 0.58 : 1)
  for (let i = 0; i < count; i++) {
    const s = a + rnd() * 100,
      side = rnd() < 0.5 ? -1 : 1
    // Keep purely decorative mountainside props beyond the playable shoulder.
    const u = side * (c.width(s) + 6 + rnd() ** 1.6 * 48),
      [x, y, z] = point(u, s)
    const h = 2 + rnd() * 7 + (abs(u) > 32 ? 4 : 0)
    if ((theme === 2 || theme === 3) && rnd() < 0.65) {
      const rim = c.center(s) + side * Math.max(abs(u), c.width(s) + 5 + h)
      const ground = c.height(rim, s)
      rocks.push([rim, ground, z, h * 0.66, h * 1.8, h, theme === 2 ? 0x82c5ea : 0x556788, rnd() * 5])
      rocks.push([rim, ground + h * 1.24, z, h * 0.51, h * 0.68, h * 0.68, 0xe9f8ff])
    } else pine(x, y, z, h, abs(u) > 29)
  }
  const ropes = []
  for (let j = 0; j < 10; j++) {
    const s = a + j * 10
    for (const side of [-1, 1]) {
      const u = side * (c.width(s) - 0.25),
        [x, y, z] = point(u, s)
      boxes.push([x, y + 0.61, z, 0.085, 1.39, 0.085, side < 0 ? 0x0086c5 : 0xd7422b])
      if (j % 3 === 0) lights.push([x, y + 1.31, z, 0.24, 0.17, 0.22, night ? 0xffffaf : 0xff783f])
      if (fenced(c, n)) {
        ropes.push({ side, s, index: boxes.length })
        const [xx, yy, zz] = point(side * (c.width(s + 10) - 0.25), s + 10)
        const len = Math.hypot(xx - x, 10)
        for (const dy of [0.32, 0.85])
          boxes.push([
            (xx + x) / 2,
            (yy + y) / 2 + dy,
            (z + zz) / 2,
            0.052,
            0.105,
            len,
            0xf56233,
            -Math.atan2(xx - x, 10),
            0,
            Math.atan2(yy - y, len),
          ])
      }
    }
  }
  const reactive = []
  for (const ob of c.objects(n)) {
    const { u, s, type, size, i, item } = ob,
      [x, y, z] = point(u, s)
    if (type === 'pine') {
      reactive.push({ ob, x, y, z, tree: trees[0].length, box: boxes.length })
      pine(x, y, z, 5 * size, false)
    }
    if (type === 'rock') {
      reactive.push({ ob, x, y, z, rock: rocks.length })
      rocks.push([x, y + 0.32, z, 1.44, 1.15, 1.15, 0x495973], [x, y + 1, z, 1.1, 0.55, 0.91, 0xd8f4ff])
    }
    if (type === 'gate') {
      for (const side of [-1, 1]) {
        const [gx, gy] = point(u + 3.55 * side, s),
          col = i % 2 ? 0x0081fb : 0xfc384a
        reactive.push({ ob, x: gx, y: gy, z, side, box: boxes.length })
        boxes.push(
          [gx, gy + 1.62, z, 0.12, 3.26, 0.12, col],
          [gx + side * 0.62, gy + 2.46, z, 1.25, 0.85, 0.06, col],
          [gx + side * 0.62, gy + 2.16, z, 1.26, 0.115, 0.08, 0xffffff],
        )
      }
    }
    if (type === 'answer')
      c.questions[i % c.questions.length].choices.forEach((answer, j) => {
        const [xx, yy] = point((j - 1) * 8, s)
        for (const dx of [-3.85, 3.85]) boxes.push([xx + dx, yy + 2, z, 0.15, 4, 0.15, 0x125b92])
        label(root, answer, xx, yy + 4, s, 7.6, 2, ['#046493', '#047667', '#a44314'][j])
      })
    if (type === 'rail')
      boxes.push([x, y + 0.45, z, 0.55, 0.72, 11, 0x267fb3, 0, 0, Math.atan(c.sample(x, s).ds)])
    if (type === 'item') {
      const color = [
        0xffb410, 0x11ebfd, 0xff4923, 0x00a6f5, 0xfe52ce, 0xa067fa, 0x11d497, 0x9af439, 0xff8c11,
      ][item]
      if (!item) {
        orbs.push([x, y + 1, z, 0.385, 0.385, 0.108, color])
        for (const angle of [0, PI / 3, (2 * PI) / 3])
          flakes.push([x, y + 1, z + 0.113, 0.068, 0.59, 0.05, 0xfffee9, 0, angle])
      } else if (item === 8)
        chests.push(
          [x, y + 0.5, z, 1.5, 1, 1, 0xb75522],
          [x, y + 0.9, z, 1.54, 0.21, 1.04, color],
          [x, y + 0.53, z, 0.29, 1.1, 1.07, color],
        )
      else tokens.push([x, y + 1, z, 0.6, 0.89, 0.6, color])
    }
  }
  for (const s of [0, c.end]) {
    if (Math.floor(s / 100) !== n) continue
    const x = c.center(s),
      y = c.height(x, s),
      w = s ? c.width(s) * 2 : 18
    for (const side of [-1, 1])
      boxes.push(
        [x + (side * w) / 2, y + 2.8, -s, 0.84, 6.3, 1, 0x0b4378],
        [x + (side * w) / 2, y + 1, -s, 1.15, 2, 1.23, 0xfe562b],
      )
    label(
      root,
      s ? 'FINISH   /   终点' : 'EXTREME   SKIING',
      x,
      y + 5.66,
      s,
      w,
      1.65,
      s ? '#fa5023' : '#075295',
    )
  }
  // Chalets and lift pylons stand beyond the marked piste.
  if (n % 3 === 0 || n === -1 || a > c.end - 160) {
    const s = a + (n === -1 ? 94 : 34),
      [x, y, z] = point(-c.width(s) - 4, s)
    boxes.push([x, y + 1.4, z, 6, 4, 5, 0x93402a], [x + 1.5, y + 4.4, z + 0.4, 0.73, 2, 0.73, 0x69483d])
    for (let i of [-1, 1]) {
      boxes.push(
        [x + i * 1.7, y + 4, z, 4.1, 0.55, 6, 0xf8fcff, 0, -i * 0.45],
        [x + i * 1.7, y + 1.83, z + 2.52, 1.14, 1.29, 0.1, 0x331f28],
      )
      lights.push([x + i * 1.7, y + 1.83, z + 2.6, 0.89, 1.02, 0.1, 0xffbd60])
    }
  }
  if (n % 4 === 2 && (theme === 2 || theme === 5 || c.wide)) {
    for (let j = 0; j < 8; j++) {
      const s = a + 10 + j * 5,
        x = c.center(s),
        y = c.height(x, s),
        w = c.width(s)
      rocks.push([x, y + 13, -s, w + 9, 6, 9, 0x8dcff2])
      for (const d of [-1, 1]) rocks.push([x + d * (w + 2), y + 3, -s, 5, 10, 8, 0x4882c9])
      for (let i = 0; i < 5; i++)
        ice.push([x + (rnd() - 0.5) * w * 2, y + 8, -s, rnd(), 1 + rnd() * 3, 1, 0xacf6ff])
    }
  }
  if (n % 5 === 3 && !c.quiz) {
    for (let j = 0; j < 23; j++) {
      const s = a + 30 + j,
        x = c.center(s),
        g = c.sample(x, s)
      boxes.push([x, g.h + 0.088, -s, 7, 0.14, 1.04, 0xa96942, 0, 0, Math.atan(g.ds)])
    }
  }
  const solidBoxes = batch(root, new T.BoxGeometry(), boxes)
  batch(root, new T.BoxGeometry(), lights, true)
  const stones = batch(root, new T.IcosahedronGeometry(1, 0), rocks)
  batch(root, new T.OctahedronGeometry(), ice)
  const items = [
    batch(root, new T.SphereGeometry(1, 12, 8), orbs, true),
    batch(root, new T.BoxGeometry(), flakes, true),
    batch(root, new T.BoxGeometry(), chests),
    batch(root, new T.OctahedronGeometry(), tokens),
  ].filter(Boolean)
  root.userData.sweep = (s) => {
    for (const m of items) {
      const a = m.instanceMatrix.array
      let dirty = false
      for (let i = 0; i < m.count; i++) {
        const j = i * 16 + 14
        if (-a[j] < s - 0.38 && a[j - 1] > -1e6) {
          a[j - 1] = -1e6
          dirty = true
        }
      }
      if (dirty) m.instanceMatrix.needsUpdate = true
    }
  }
  batch(root, new T.SphereGeometry(1, 8, 4), shadows, true)
  const firs = trees.map((items, lod) => batch(root, fir(lod, rnd), items, false, true))
  // Keep obstacle props instanced. Save only the few interactive transforms,
  // then rotate them around the base instead of the centre of each part.
  for (const part of reactive) {
    part.parts = []
    const save = (mesh, index) => {
      const initial = new T.Matrix4()
      mesh.getMatrixAt(index, initial)
      part.parts.push({ mesh, index, initial })
    }
    if (part.ob.type === 'pine') {
      save(firs[0], part.tree)
      save(solidBoxes, part.box)
    } else if (part.ob.type === 'gate') {
      for (let i = 0; i < 3; i++) save(solidBoxes, part.box + i)
    } else {
      save(stones, part.rock)
      save(stones, part.rock + 1)
    }
    part.origin = new T.Matrix4().makeTranslation(-part.x, -part.y, -part.z)
  }
  const transform = new T.Object3D(),
    m = new T.Matrix4()
  let bent = false
  root.userData.react = (p, camera) => {
    const hit = p.collision
    if (ropes.length && (bent || (hit?.type === 'rope' && hit.s >= a && hit.s < a + 100))) {
      const age = hit?.type === 'rope' ? p.elapsed - hit.time : Infinity
      const spring = age >= 0 && age < 0.7 ? hit.power * Math.sin(age * 22) * Math.exp(-age * 6) : 0
      for (const { side, s, index } of ropes) {
        const shift = side === -hit?.side && hit?.s >= s && hit.s < s + 10 ? side * spring * 0.48 : 0
        for (const j of [index, index + 1]) solidBoxes.instanceMatrix.array[j * 16 + 12] = boxes[j][0] + shift
      }
      solidBoxes.instanceMatrix.needsUpdate = true
      bent = age < 0.7
    }
    for (const a of reactive) {
      const { ob, x, y, z, side } = a
      const age =
        hit?.s === ob.s && ob.type === hit.type && (!side || side === hit.side)
          ? p.elapsed - hit.time
          : Infinity
      const behind = p.s - ob.s
      const f = behind / Math.max(0.01, camera.z + p.s)
      const inView = ob.type === 'pine' && f > 0 && f < 1.12 && abs(x - p.x - (camera.x - p.x) * f) < 1.65
      if (!a.dirty && !inView && age >= 1) continue
      const wave = age >= 0 && age < 1 ? hit.power * Math.sin(age * 19) * Math.exp(-age * 4) : 0
      const hide = inView
        ? clamp(1 - behind * 2.7, 0.02, 1)
        : ob.type === 'pine' && age < 1 && behind < 0
          ? 1 - 0.22 * Math.sin(age * Math.PI)
          : 1
      transform.position.set(x, y + (ob.type === 'rock' ? abs(wave) * 0.09 : 0), z)
      transform.scale.setScalar(hide)
      transform.rotation.set(
        side ? -wave * 1.65 : 0,
        0,
        wave * (hit?.side ?? 1) * (side ? 0.44 : ob.type === 'pine' ? 0.235 : 0.068),
      )
      transform.updateMatrix()
      transform.matrix.multiply(a.origin)
      for (const { mesh, index, initial } of a.parts) {
        mesh.setMatrixAt(index, m.multiplyMatrices(transform.matrix, initial))
        mesh.instanceMatrix.needsUpdate = true
      }
      a.dirty = inView || age < 1
    }
  }
  return root
}
