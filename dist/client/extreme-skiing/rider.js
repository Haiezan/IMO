import * as T from '../speed-chase/three.module.min.js'
import { fallPose } from './fall.js'
import { clamp, mix } from './course.js'
export const colors = [0xff522c, 0x04b8bb, 0xffb615, 0xa363ff, 0x1373f0, 0xfa4487, 0x102747, 0xf7fcff]
export const slots = ['角色', '滑雪服', '头盔', '护目镜', '手套', '背包', '雪板', '雪杖', '尾迹', '雪花']
export const names = ['阿岚', '小羽', '北辰']
export const defaults = [0, 0, 7, 4, 6, 1, 0, 7, 1, 7]
export function dispose(root) {
  const resources = new Set()
  root.traverse((o) => {
    if (o.geometry) resources.add(o.geometry)
    if (o.material) {
      resources.add(o.material)
      if (o.material.map) resources.add(o.material.map)
    }
  })
  for (const item of resources) item.dispose()
  root.removeFromParent()
}
function blade(width) {
  const path = new T.Shape()
  path.moveTo(-0.82, 0.05)
  path.lineTo(0.65, 0.05)
  path.quadraticCurveTo(0.94, 0.05, 1, 0.2)
  path.quadraticCurveTo(0.99, 0.08, 0.79, 0.025)
  path.lineTo(-0.75, 0.018)
  path.lineTo(-0.86, 0.06)
  const geo = new T.ExtrudeGeometry(path, {
    depth: width,
    bevelThickness: 0.008,
    bevelSize: 0.009,
    bevelSegments: 2,
  })
  geo.translate(0, 0, -width / 2)
  geo.rotateY(Math.PI / 2)
  return geo
}
export function rider(outfit = defaults, board = false, simple = false, ghost = false) {
  const [who, ...palette] = outfit
  const [coat, helm, lens, gloves, pack, skis, poles] = palette.map((n) => colors[n])
  const dark = 0x12233f,
    white = 0xf9fcff,
    skin = [0xffba87, 0xffcea2, 0xbb7151][who]
  const ball = new T.SphereGeometry(1, simple ? 8 : 24, simple ? 6 : 14),
    rod = new T.CylinderGeometry(1, 1, 1, 10),
    ski = blade(board ? 0.35 : 0.105)
  const mats = new Map()
  function group(base, x = 0, y = 0, z = 0) {
    const o = new T.Group()
    base?.add(o)
    o.position.set(x, y, z)
    return o
  }
  function mesh(parent, geo, col, x, y, z, w, h, d, gloss = false) {
    const key = col + ':' + gloss
    if (!mats.has(key))
      mats.set(
        key,
        new T.MeshPhongMaterial({
          color: ghost ? 0x73ffed : col,
          shininess: gloss ? 115 : 16,
          specular: gloss ? 0xeeeeff : 0x282831,
          transparent: ghost,
          opacity: ghost ? 0.29 : 1,
        }),
      )
    const o = new T.Mesh(geo, mats.get(key))
    o.position.set(x, y, z)
    o.scale.set(w, h, d)
    parent.add(o)
    return o
  }
  const oval = (p, col, ...args) => mesh(p, ball, col, ...args)
  const root = group(),
    pivot = group(root, 0, 0.9),
    body = group(pivot),
    chest = group(body),
    head = group(chest, 0, 0.686, -0.025)
  oval(chest, coat, 0, 0.258, 0, 0.289, 0.39, 0.225)
  oval(chest, dark, 0, 0.047, 0, 0.258, 0.145, 0.205)
  oval(chest, coat, 0, 0.115, 0, 0.286, 0.167, 0.225)
  oval(chest, pack, 0, 0.286, 0.188, 0.21, 0.281, 0.132)
  oval(head, skin, 0, -0.035, 0, 0.255, 0.263, 0.248)
  oval(head, helm, 0, 0.107, 0.01, 0.317, 0.268, 0.312, true)
  oval(head, dark, 0, 0.013, -0.008, 0.325, 0.094, 0.321)
  oval(head, dark, 0, 0.006, -0.22, 0.32, 0.159, 0.128)
  oval(head, lens, 0, 0.013, -0.248, 0.304, 0.135, 0.118, true)
  oval(chest, coat, 0, 0.504, 0, 0.29, 0.16, 0.255)
  if (!simple) {
    oval(chest, white, 0, 0.275, -0.213, 0.017, 0.257, 0.016)
    oval(chest, white, -0.124, 0.36, -0.195, 0.062, 0.048, 0.018)
    oval(chest, pack, 0, 0.19, 0.291, 0.171, 0.136, 0.047)
    oval(chest, white, 0, 0.252, 0.336, 0.065, 0.063, 0.01)
    oval(chest, dark, 0, 0.252, 0.345, 0.04, 0.041, 0.009)
    oval(head, skin, 0, -0.112, -0.27, 0.046, 0.037, 0.05)
    oval(head, 0x85392d, 0, -0.166, -0.211, 0.061, 0.021, 0.024)
    oval(head, white, 0.127, 0.053, -0.354, 0.078, 0.016, 0.012, true).rotation.z = 0.21
    oval(head, white, -0.173, 0.061, -0.34, 0.047, 0.012, 0.008)
    oval(head, coat, 0, 0.29, 0.004, 0.071, 0.09, 0.224)
    for (const side of [-1, 1]) {
      oval(head, dark, 0.265 * side, -0.077, 0.03, 0.053, 0.132, 0.133)
      oval(head, coat, 0.306 * side, -0.07, 0.034, 0.028, 0.08, 0.08)
      oval(head, white, 0.326 * side, 0.012, 0, 0.01, 0.046, 0.056)
      oval(chest, dark, side * 0.193, 0.34, -0.114, 0.037, 0.212, 0.058).rotation.z = -side * 0.18
      oval(chest, white, 0.185 * side, 0.282, -0.155, 0.036, 0.03, 0.022)
      if (who === 1)
        for (let j = 0; j < 5; j++)
          oval(
            head,
            0x743a35,
            side * (0.202 + j * 0.014),
            -0.16 - j * 0.07,
            0.13 + j * 0.031,
            0.068 - j * 0.005,
            0.083,
            0.064,
          )
    }
    if (who === 2) for (let j = 0; j < 4; j++) oval(head, coat, 0, 0.31, 0.14 - 0.09 * j, 0.047, 0.15, 0.068)
  }
  const limbs = [-1, 1].map((side) => {
    const foot = group(body),
      arm = group(chest, 0.246 * side, 0.43),
      hand = group(arm, 0, -0.314)
    const thigh = oval(body, dark, 0, 0, 0, 0.14, 0.24, 0.14),
      shin = oval(body, 0x214576, 0, 0, 0, 0.116, 0.24, 0.12)
    oval(arm, coat, 0, -0.145, 0, 0.122, 0.217, 0.122)
    oval(hand, coat, 0, -0.095, 0, 0.105, 0.189, 0.11)
    oval(hand, white, 0, -0.184, 0, 0.105, 0.043, 0.107)
    oval(hand, gloves, 0, -0.283, 0, 0.095, 0.128, 0.1)
    const pole = group(hand, 0, -0.27, 0)
    if (!board) {
      mesh(pole, rod, poles, 0, -0.51, 0, 0.014, 1.32, 0.014)
      mesh(pole, rod, dark, 0, -1.07, 0, 0.067, 0.023, 0.067)
      mesh(pole, rod, dark, 0, 0.016, 0, 0.028, 0.205, 0.028)
    }
    oval(foot, dark, 0, 0.155, -0.026, 0.107, 0.092, 0.216)
    oval(foot, helm, 0, 0.229, 0.013, 0.107, 0.135, 0.121)
    oval(foot, coat, 0, 0.237, -0.045, 0.111, 0.043, 0.102)
    const base = board ? group(body) : foot
    if (!board || side === 1) {
      mesh(base, ski, skis, 0, 0.009, 0, 1, 1, 1)
      for (const z of [-0.69, -0.61, 0.56])
        mesh(base, rod, white, 0, 0.07, z, board ? 0.16 : 0.055, 0.007, 0.029)
    }
    return { foot, arm, hand, pole, thigh, shin, side, base }
  })
  function segment(obj, a, b) {
    obj.position.lerpVectors(a, b, 0.5)
    obj.scale.y = a.distanceTo(b) * 0.62
    obj.quaternion.setFromUnitVectors(up, dir.subVectors(a, b).normalize())
  }
  const up = new T.Vector3(0, 1, 0),
    dir = new T.Vector3(),
    hip = new T.Vector3(),
    knee = new T.Vector3(),
    ankle = new T.Vector3()
  // Find the lowest support point in the slope's local frame. This keeps
  // the helmet, gloves and ski ends on the snow throughout a shoulder roll.
  const probe = new T.Vector3()
  function support(node, y = 0, z = 0, r = 0) {
    probe.set(0, y, z)
    for (let n = node; n !== root; n = n.parent) probe.applyQuaternion(n.quaternion).add(n.position)
    return r - probe.y
  }
  function settle() {
    pivot.position.y = 0
    let lift = Math.max(
      support(head, 0.06, 0, 0.32),
      support(chest, 0.29, 0.12, 0.32),
      support(chest, 0, 0, 0.26),
    )
    for (const { base, foot, hand, arm, shin, thigh, pole } of limbs) {
      // Fold the pole back along the snow rather than driving it underground.
      if (!board) {
        const orientation = dir.set(0, -1, 0)
        for (let n = pole; n !== root; n = n.parent) orientation.applyQuaternion(n.quaternion)
        if (orientation.y < -0.1) {
          orientation.y = -0.1
          orientation.normalize()
          for (const parent of [pivot, body, chest, arm, hand])
            orientation.applyQuaternion(inverse.copy(parent.quaternion).invert())
          pole.quaternion.setFromUnitVectors(up, orientation.negate())
        }
      }
      lift = Math.max(
        lift,
        support(base, 0, 0.78, 0.04),
        support(base, 0, -0.88, 0.04),
        support(foot, 0.16, 0, 0.12),
        support(hand, -0.28, 0, 0.105),
        support(arm, -0.29, 0, 0.11),
        support(shin, 0, 0, 0.13),
        support(thigh, 0, 0, 0.14),
      )
    }
    return lift
  }
  const inverse = new T.Quaternion()
  function animate(p, t, idle = false, win = false) {
    const air = p.air > 0,
      lean = idle ? 0 : p.steer,
      stop = idle ? 0 : p.brake
    const hit = p.collision
    const motion = p.fall ? fallPose(p) : null
    const sideHit = motion?.side ?? hit?.side ?? -1
    const age = hit ? p.elapsed - hit.time : 10
    const recoil =
      hit && age >= 0 && age < 0.46 && hit.kind !== 'shield'
        ? Math.sin(age * 16) * Math.exp(-age * 6) * hit.power * (hit.kind === 'hit' ? 1 : 0.6)
        : 0
    const fall = motion?.down ?? 0,
      curl = motion?.curl ?? 0,
      plant = motion?.plant ?? 0
    const fold = Math.max(curl, plant)
    const tuck = idle
      ? 0.04
      : clamp(
          0.14 +
            fold * 0.68 +
            p.tuck * 0.52 +
            p.charge * 0.59 +
            p.landing * 0.56 +
            (air ? 0.42 : 0) +
            p.vs * 0.006,
          0,
          1,
        )
    const height = 0.91 - 0.285 * tuck + 0.018 * Math.sin(t * (idle ? 2.5 : 11)) - 0.06 * fall
    pivot.position.y = 0.9
    pivot.rotation.set(
      (p.flip || 0) + recoil * 0.32 - curl * 0.16,
      (p.spin || 0) + (motion?.yaw ?? 0),
      (motion?.roll ?? 0) - sideHit * recoil * 0.21 + Math.sin(t * 24) * p.stumble * 0.23,
      'YXZ',
    )
    chest.position.set(lean * 0.24 + sideHit * plant * 0.13, height - 0.9, 0.09 + tuck * 0.127)
    chest.rotation.set(
      -0.13 - tuck * 0.76,
      board ? -1.08 : 0.23 * lean + (idle ? 0.14 * Math.sin(t) : 0),
      -lean * 0.44 - sideHit * (0.24 * recoil + fall * 0.16 - plant * 0.28),
      'ZXY',
    )
    head.rotation.set(
      0.1 + tuck * 0.58,
      board ? 0.82 : -lean * 0.39 + Math.sin(t * 1.4) * 0.08,
      lean * 0.17 + sideHit * fall * 0.36,
    )
    for (const { foot, arm, hand, pole, thigh, shin, side, base } of limbs) {
      foot.position.set(
        board ? 0 : side * (0.169 + stop * 0.079),
        -0.9 + curl * 0.22 + (!board && side !== sideHit ? fall * 0.12 : 0),
        board ? 0.285 * side : side * (0.096 * lean + 0.135 * fall),
      )
      foot.rotation.set(
        0,
        board ? -1.24 : side * (stop * 0.206 + fall * 0.22 + (p.pose & 2 ? 0.52 : 0)),
        air ? 0 : -lean * 0.156,
      )
      if (board) base.position.y = foot.position.y
      hip.set(chest.position.x + side * 0.125, chest.position.y, 0.085 + tuck * 0.12)
      ankle.copy(foot.position)
      ankle.y += 0.236
      knee.lerpVectors(hip, ankle, 0.49)
      knee.z -= board ? 0.04 : 0.137 + tuck * 0.193
      knee.x += lean * 0.087 + (board ? 0.235 : 0)
      segment(thigh, hip, knee)
      segment(shin, knee, ankle)
      const stride = !idle && p.elapsed < 1.68 ? Math.sin(p.elapsed * 8) : 0
      arm.rotation.z =
        side *
        (win
          ? 2.45 + 0.23 * Math.sin(t * 8)
          : air
            ? p.pose & 1
              ? 0.12
              : p.pose & 4
                ? 1.7
                : 1.19
            : 0.26 + 0.25 * tuck + lean * side * 0.23)
      arm.rotation.x = 0.29 + stride * 0.84 + 0.081 * Math.sin(t * 3 + side) - tuck * 0.51 + lean * side * 0.4
      const brace = side === sideHit
      arm.rotation.z +=
        side * (recoil * 0.85 + fall * (brace ? -0.24 : 0.72) * (1 - curl) + (brace ? 0.55 : 0.93) * plant)
      arm.rotation.x += fall * (brace ? 0.9 : 0.22) + curl * 0.52 + (brace ? 0.44 : -0.62) * plant
      hand.rotation.x = air && p.pose & 1 ? 0.32 : 0.72 + tuck * 0.3
      pole.rotation.x = -hand.rotation.x - arm.rotation.x - (idle ? 0.3 : 0.86) - stride * 0.4
      pole.rotation.z = -side * 0.21
    }
    if (motion) {
      const lift = settle()
      pivot.position.y = mix(0.9, lift, Math.min(1, fall * 5 + plant * 2)) + motion.bounce * 0.055
    }
  }
  return { root, animate }
}
