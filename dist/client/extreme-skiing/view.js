import * as T from '../speed-chase/three.module.min.js'
import { sky, chunk, palettes, batch, label } from './landscape.js?v=20261219-hit1'
import { rider, dispose, defaults } from './rider.js?v=20261219-vs1'
import { resort } from './resort.js?v=20261219-hit1'
import { effects } from './effects.js?v=20261219-vs1'
import { clamp, mix, Course, random } from './course.js'
import { fallPose } from './fall.js'
import { athlete } from './physics.js?v=20261219-vs1'
const { sin, cos, atan, atan2, min, max, PI } = Math
// Older best runs have no impact data. Interpolate only continuous motion,
// never a checkpoint reset or the unwrapping of a trick on landing.
export function traceAt(course, trace, i, time) {
  const a = trace[i],
    b = trace[i + 1] || a
  const dt = b[0] - a[0]
  const f = dt > 0 && b[3] >= a[3] && Math.abs(b[1] - a[1]) < 5 ? clamp((time - a[0]) / dt, 0, 1) : 0
  const at = (k) => mix(a[k], b[k], f)
  const s = at(3),
    x = at(1),
    g = course.sample(x, s)
  const air = a[8],
    trick = (k) => (b[8] && air ? at(k) : a[k])
  return {
    elapsed: time,
    x,
    s,
    g,
    y: air ? Math.max(g.h, at(2)) : g.h,
    edge: at(4),
    steer: at(5),
    spin: trick(6),
    flip: trick(7),
    air,
    tuck: at(9),
    pose: a[10],
    collision: a[11] || null,
    fall: a[12] ? mix(a[12], b[12] || 0, f) : 0,
    fallLength: a[13] || 0,
    tumble: a[14],
    pitch: atan(g.ds),
    vx: dt ? (b[1] - a[1]) / dt : 0,
    vs: dt ? clamp((b[3] - a[3]) / dt, 0, 44) : 0,
    brake: 0,
    charge: 0,
    landing: 0,
    shield: 0,
    boost: 0,
    stumble: 0,
  }
}
function relief(levels, index) {
  const root = new T.Group(),
    rnd = random(index + 75),
    n = 94
  const geo = new T.PlaneGeometry(20, 18, n, n)
  geo.rotateX(-PI / 2)
  const p = geo.attributes.position,
    colors = [],
    trees = []
  function h(x, z) {
    return max(
      0,
      6.9 -
        0.31 * (z + 9) -
        0.42 * Math.abs(x) +
        0.35 * sin(x * 1.7 + z * 0.52) +
        0.16 * sin(z * 1.7) +
        0.3 * cos(x + z * 0.88),
    )
  }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      y = h(x, z)
    p.setY(i, y + 0.065 * rnd())
    const col = new T.Color(y > 4.8 ? 0xbde4ff : y > 1 ? 0xf4fbff : 0x81b7dc)
    colors.push(col.r, col.g, col.b)
    if (y < 4 && y > 0.36 && rnd() < 0.077) trees.push([x, y + 0.15, z, 0.103, 0.45, 0.103, 0x0b5962])
  }
  geo.computeVertexNormals()
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  root.add(
    new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide })),
  )
  batch(root, new T.ConeGeometry(1, 1, 6), trees)
  for (let i = 0; i < 5; i++) {
    const id = Math.floor(index / 5) * 5 + i,
      c = new Course(levels[id], levels[id].mode),
      points = []
    for (let j = 0; j <= 150; j++) {
      const z = j / 10 - 7.5,
        x = (i - 2) * (1.8 + j * 0.009) + c.center((j * c.length) / 150) * 0.022
      points.push(new T.Vector3(x, h(x, z) + 0.17, z))
    }
    const road = new T.Mesh(
      new T.TubeGeometry(new T.CatmullRomCurve3(points), 160, index === id ? 0.115 : 0.065, 6, false),
      new T.MeshBasicMaterial({
        color: id === index ? 0xff5b21 : [0x00b992, 0x1687df, 0x1e52b1, 0x962fad, 0x102752][i],
      }),
    )
    road.userData.id = id
    root.add(road)
    const v = points[52 + i * 10]
    const flag = label(
      root,
      String(id + 1),
      v.x,
      v.y + 0.56,
      -v.z,
      1.22,
      0.86,
      id === index ? '#ff5922' : '#06325f',
    )
    flag.userData.id = id
    flag.userData.face = true
  }
  return root
}
export function view(canvas) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  })
  const mirror = new T.PerspectiveCamera(41, 2.6, 0.16, 1300)
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(55, 1, 0.065, 1500)
  let c,
    model,
    run,
    fx,
    dome,
    small,
    avatar,
    ghost,
    board,
    settings,
    hero,
    quality,
    scale = 1,
    frame = 0
  let width = 0,
    height = 0,
    rot = 0,
    zoom = 1,
    tilt = 0,
    angle = 0,
    distance = 6,
    initialized = false
  const tiles = new Map(),
    wanted = new T.Vector3(),
    focus = new T.Vector3(),
    aim = new T.Vector3(),
    ray = new T.Raycaster()
  function destroy() {
    scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose()
    })
    dispose(scene)
    scene.clear()
    tiles.clear()
  }
  function load(course, outfit, options, race = null, levels = null, trace = null) {
    destroy()
    c = course
    settings = options
    run = race
    quality = settings.quality
    rot = tilt = 0
    zoom = 1
    initialized = false
    frame = 0
    scale = 1
    small = null
    board = !!settings.board && (!run || ['roam', 'endless', 'park'].includes(c.mode))
    const night = c.time >= 3
    const [, horizon, sun, shade] = palettes[c.time]
    scene.fog = new T.Fog(horizon, 32, 300)
    const key = new T.DirectionalLight(sun, night ? 1.45 : 1.88)
    key.position.set(42, c.time === 0 ? 20 : 65, 31)
    scene.add(new T.HemisphereLight(night ? 0x83a9ff : 0xeef8ff, shade, night ? 1.04 : 1.67), key)
    dome = sky(c)
    scene.add(dome)
    if (levels) {
      small = relief(levels, c.id)
      scene.add(small)
      return
    }
    hero = run ? run.p : athlete(c)
    model = rider(outfit, board)
    scene.add(model.root)
    avatar = [...(run?.rivals || []), ...(run?.peers || [])].map((p, i) => {
      const id = p.seat ?? i
      const a = rider([id % 3, 1 + (id % 7), (2 + id) % 8, 4, 6, 6, 3, 7], false, true)
      a.skier = p
      if (run.peers) {
        a.tag = label(scene, p.name, 0, 0, 0, 0.79, 0.39, p.seat != null ? '#00766a' : '#344d77')
        a.tag.material.fog = false
        a.tagPoint = new T.Vector3()
      }
      if (run.duel?.opponent === i)
        label(a.root, run.duel.vs + '  VS', 0, 2.3, 0, 2.04, 0.51, '#0b4179', '#ffdf77')
      scene.add(a.root)
      return a
    })
    ghost = trace?.length ? { model: rider(defaults, false, true, true), trace, index: 0 } : null
    if (ghost) {
      if (run?.duel?.first) label(ghost.model.root, '橙队', 0, 2.32, 0, 2, 0.48, '#bd4709')
      scene.add(ghost.model.root)
    }
    if (run?.duel)
      for (const [i, s] of run.duel.marks.slice(0, 2).entries()) {
        const x = c.center(s)
        label(scene, '第 ' + (i + 1) + ' 段  /  VS', x, c.height(x, s) + 5, s, 9, 2.1, '#114977', '#ffec95')
      }
    fx = effects(scene, c, outfit, quality)
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    if (w !== width || h !== height || !frame) {
      width = w
      height = h
      renderer.setPixelRatio(min(devicePixelRatio, [0.83, 1, 1.5, 2][quality]) * scale)
      renderer.setSize(w, h, false)
      cam.aspect = w / h
      cam.updateProjectionMatrix()
    }
  }
  function pose(model, p, t, idle = false, win = false) {
    const a = model.root
    a.position.set(p.x, p.y + 0.037, -p.s)
    const slope = p.air ? p.pitch : atan(p.g.ds)
    a.rotation.set(idle ? 0 : slope, -p.edge + (idle ? PI - 0.41 + rot : 0), atan(p.g.dx), 'ZXY')
    model.animate(p, t, idle, win)
  }
  function draw(t, dt, alpha, screen, camera, playback) {
    resize()
    const portrait = cam.aspect < 0.91
    if (small) {
      cam.fov = 45
      cam.updateProjectionMatrix()
      const d = zoom * (portrait ? 24 : 17)
      cam.position.set(d * sin(rot), 12 * zoom, d * cos(rot))
      cam.lookAt(portrait ? 0 : -3.3, portrait ? -0.6 : 3.3, 0)
      small.traverse((o) => {
        if (o.userData.face) o.lookAt(cam.position)
      })
    } else {
      const menu = !run
      const p = { ...hero }
      if (screen === 'demo') {
        p.tuck = 0.55 + 0.4 * sin(t * 3)
        p.steer = sin(t * 2)
        p.vs = 14
        p.edge = p.steer * 0.42
        p.y += 0.14
      }
      if (playback) Object.assign(p, playback)
      else if (run && !run.done)
        for (const key of ['x', 's', 'y']) p[key] = mix(run.old[key], hero[key], alpha)
      const n = Math.floor(p.s / 100)
      const range = [2, 3, 3, 4][quality]
      for (const [id, tile] of tiles)
        if (id < n - 1 || id > n + range) {
          tile.traverse((o) => {
            if (o.isInstancedMesh) o.dispose()
          })
          dispose(tile)
          tiles.delete(id)
        }
      for (let i = n - 1; i <= n + range; i++)
        if (!tiles.has(i)) {
          const tile = chunk(c, i, quality)
          resort(c, i, tile, random(c.seed + i))
          tiles.set(i, tile)
          scene.add(tile)
        }
      for (const [i, tile] of tiles)
        if (i >= n - 1) {
          tile.userData.animate(t, p)
          tile.userData.sweep(p.s)
          tile.userData.react(p, cam.position)
        }
      scene.fog.far = min(range * 95, [305, 245, 215, 143, 93, 119, 275][c.weather])
      pose(model, p, t, menu && screen !== 'demo', run?.won && !playback && !p.fall)
      if (screen === 'demo') model.root.rotation.y = PI + rot + p.steer * 0.38
      model.root.visible = menu || camera !== 3
      avatar.forEach((a) => {
        const o = a.skier
        a.root.visible =
          !playback &&
          !o.out &&
          Math.abs(p.s - o.s) < 100 &&
          !(p.s > 1 && o.s < p.s && Math.abs(o.x - p.x) < (run.peers ? 0.8 : 1.95))
        if (a.root.visible) pose(a, o, t)
      })
      if (ghost) {
        while (ghost.trace[ghost.index + 1]?.[0] <= p.elapsed) ghost.index++
        const rival = traceAt(c, ghost.trace, ghost.index, p.elapsed)
        ghost.model.root.visible =
          !playback &&
          Math.abs(p.s - rival.s) < 90 &&
          Math.abs(p.x - rival.x) + Math.abs(p.s - rival.s) > 0.56
        if (ghost.model.root.visible) pose(ghost.model, rival, t)
      }
      fx(p, t, dt, menu, run, camera === 3)
      if (menu) {
        const z = (portrait ? 7.05 : 3.82) * zoom
        cam.position.set(0, p.y + 1.56, z)
        cam.fov = 45
        const offset = portrait ? 0 : -z * cam.aspect * 0.176
        cam.lookAt(
          offset,
          p.y + (portrait ? (screen === 'gear' || screen === 'demo' ? -0.23 : 0.55) : 1.03),
          0,
        )
      } else if (camera === 4) {
        cam.position.set(p.x + 6 * zoom * sin(rot), p.y + 2.8 + tilt, -p.s + 6 * zoom * cos(rot))
        cam.lookAt(p.x, p.y + 1, -p.s)
        cam.fov = 56
      } else {
        const smoothing = initialized ? 1 - Math.exp(-dt * 10) : 1
        const ahead = 18 + p.vs * 0.46
        angle = mix(angle, atan2((c.center(p.s + ahead) - p.x) * 0.62 + p.vx * 0.46, ahead), smoothing)
        distance = mix(
          distance,
          [5.4, 3.65, 8.6, 0][camera] +
            (camera === 3 ? 0 : p.vs * 0.037 + (p.fall ? 0.66 * fallPose(p).down : 0) + (p.air ? 1.15 : 0)),
          smoothing,
        )
        const s = p.s - distance * cos(angle),
          x = p.x - distance * sin(angle)
        const h = max(p.y, c.height(x, s))
        const age = p.collision ? p.elapsed - p.collision.time : Infinity
        const kick =
          settings.shake && screen === 'play' && age >= 0 && age < 0.36 && p.collision.kind !== 'shield'
            ? p.collision.power *
              (p.collision.kind === 'hit' ? 1 : 0.32) *
              Math.exp(-age * 10) *
              Math.sin(age * 40)
            : 0
        const shake =
          settings.shake && screen === 'play'
            ? (p.landing * 0.035 +
                (p.fall ? 0.016 * fallPose(p).down : 0) +
                (run.danger < 22 && c.mode === 'escape' ? 0.052 : 0)) *
              sin(t * 88)
            : 0
        wanted.set(
          x + kick * (p.collision?.side || 0) * 0.18,
          h + [2.65, 1.91, 4.38, 1.54][camera] + shake + kick * 0.14,
          -s + kick * 0.22,
        )
        const y = c.base(p.s + ahead) - c.base(p.s)
        focus.set(
          p.x + sin(angle) * ahead,
          p.y + y * 0.47 + (camera === 3 ? 1 : 0),
          -p.s - ahead * cos(angle),
        )
        if (!initialized || Math.abs(cam.position.z - wanted.z) > 25) {
          aim.copy(focus)
          cam.position.copy(wanted)
        }
        cam.position.lerp(wanted, camera === 3 ? 1 : 1 - Math.exp(-dt * 19))
        cam.position.y = max(cam.position.y, c.height(cam.position.x, -cam.position.z) + 0.78)
        aim.lerp(focus, smoothing)
        cam.lookAt(aim)
        const fov = [56, 61, 57, 73][camera] + (settings.fov ? p.vs * 0.345 + (p.boost ? 6 : 0) : 0)
        cam.fov = mix(cam.fov, fov, smoothing)
      }
      cam.updateProjectionMatrix()
    }
    if (run?.peers) {
      cam.updateMatrixWorld()
      // Keep nearby name plates readable when the pack bunches together.
      for (let i = 0; i < avatar.length; i++) {
        const { root, tag, tagPoint: v } = avatar[i]
        tag.visible = false
        if (!root.visible) continue
        tag.quaternion.copy(cam.quaternion)
        const depth = -v.copy(root.position).applyMatrix4(cam.matrixWorldInverse).z
        if (depth < 2 || depth > 38) continue
        const scale = clamp(depth / 7, 0.57, 3.2)
        tag.scale.setScalar(scale)
        const w = (0.79 * scale * cam.projectionMatrix.elements[0]) / depth
        const h = (0.39 * scale * cam.projectionMatrix.elements[5]) / depth
        tag.position.copy(root.position)
        tag.position.y += 2.3
        for (let row = 0; row < 3; row++) {
          v.copy(tag.position).project(cam)
          if (v.y > 0.68 || Math.abs(v.x) > 1) break
          let covered = false
          for (let j = 0; j < i; j++) {
            const prev = avatar[j]
            if (
              prev.tag.visible &&
              Math.abs(prev.tagPoint.x - v.x) < w * 1.1 &&
              Math.abs(prev.tagPoint.y - v.y) < h * 1.15
            )
              covered = true
          }
          if (!covered) {
            tag.visible = true
            break
          }
          tag.position.y += 0.5 * scale
        }
      }
    }
    dome.position.copy(cam.position)
    dome.position.y -= small ? 135 : 26
    dome.tick(t)
    renderer.render(scene, cam)
    // A rear-facing inset makes the avalanche visible before it reaches the skier.
    if (run?.c.mode === 'escape' && run.danger < 65 && run.danger > 0 && screen === 'play') {
      const p = run.p,
        w = Math.min(254, Math.floor(width * 0.32)),
        h = Math.floor(w / 2.6)
      const left = width - w - 18,
        bottom = height - h - (width < 600 ? 153 : 88)
      mirror.position.set(p.x, p.y + 2.9, -p.s - 0.5)
      mirror.lookAt(p.x, c.height(p.x, run.front) + 3, -run.front)
      renderer.setScissor(left, bottom, w, h)
      renderer.setViewport(left, bottom, w, h)
      renderer.setScissorTest(true)
      renderer.render(scene, mirror)
      renderer.setScissorTest(false)
      renderer.setViewport(0, 0, width, height)
    }
    frame++
    initialized = true
  }
  return {
    load,
    draw,
    stats: () => ({
      ...renderer.info.render,
      ...renderer.info.memory,
      tiles: tiles.size,
      objects: scene.children.length,
      scale,
    }),
    adjust(fps) {
      if (frame < 60) return
      const v = clamp(scale + (fps < 28 ? -0.13 : fps > 54 ? 0.04 : 0), 0.62, 1)
      if (v !== scale) {
        scale = v
        frame = 0
      }
    },
    rotate(dx, dy = 0) {
      rot += dx * 0.01
      tilt = clamp(tilt + dy * 0.015, -1.6, 7)
    },
    zoom(f) {
      zoom = clamp(f * zoom, 0.54, 1.8)
    },
    pick(x, y) {
      if (!small) return
      ray.setFromCamera(new T.Vector2((2 * x) / width - 1, 1 - (2 * y) / height), cam)
      return ray.intersectObjects(small.children).find((o) => o.object.userData.id !== undefined)?.object
        .userData.id
    },
    destroy() {
      destroy()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
