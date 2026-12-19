import { clamp, wave } from './course.js'

// The simulation owns the recovery clock. A rollover has enough time for a
// shoulder tuck and a full turn. The last part is reserved for planting the skis.
export function knockDown(p, power, side, assist) {
  const roll = power >= 0.54
  p.crashes++
  p.fall = p.fallLength = (0.96 + power * 0.88 + (roll ? 0.51 : 0)) * (assist ? 0.84 : 1)
  p.tumble = { side, power, roll }
  p.turn = p.charge = p.boost = p.pose = 0
}

export function fallPose(p) {
  const q = 1 - clamp(p.fall / (p.fallLength || 1), 0, 1)
  const { roll, power, side } = p.tumble || { roll: false, power: 0.55, side: p.collision?.side || 1 }
  const drop = wave(0, roll ? 0.16 : 0.24, q)
  const turn = roll ? wave(0.115, 0.565, q) : 0
  const rise = wave(0.68, 0.95, q)
  const down = drop * (1 - rise)
  const curl = roll ? wave(0.06, 0.21, q) * (1 - wave(0.445, 0.59, q)) : 0
  const plant = wave(0.58, 0.75, q) * (1 - wave(0.76, 0.99, q))
  const bounce = roll ? Math.sin(Math.PI * turn) ** 2 : 0
  return {
    side,
    power,
    down,
    curl,
    plant,
    bounce,
    roll: -side * ((1.24 + 0.26 * power) * down + Math.PI * 2 * turn),
    yaw: -side * down * (0.33 + 0.49 * wave(0.18, 0.68, q)),
    phase: q < 0.15 ? '失衡' : roll && q < 0.56 ? '翻滚' : q < 0.68 ? '侧滑' : '起身',
  }
}

// On the snow the body slides in its velocity direction. Ski edges only
// regain lateral grip as the skier plants the feet, independent of steering.
export function slideOnSnow(p, dt) {
  const g = p.g,
    speed = Math.hypot(p.vx, p.vs)
  const q = 1 - p.fall / p.fallLength
  const plant = wave(0.67, 0.96, q)
  const drag = (0.24 + g.mu * 3.8 + 0.015 * speed + 0.23 * plant) * 9.81 * g.ny
  const keep = Math.max(0, 1 - (dt * drag) / Math.max(0.001, speed))
  p.vx = (p.vx * keep + 9.81 * g.ny * g.nx * dt) * Math.exp(-dt * (0.44 + 4.2 * plant) * g.grip)
  p.vs = Math.max(0, p.vs * keep + 9.81 * g.ny * g.ns * dt)
  p.vy = g.dx * p.vx + g.ds * p.vs
  const heading = Math.atan2(p.vx, Math.max(p.vs, 3))
  p.edge += (heading - p.edge) * (1 - Math.exp(-dt * (2 + 5 * plant)))
  p.pitch = Math.atan(g.ds)
}
