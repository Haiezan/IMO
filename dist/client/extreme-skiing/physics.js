import { clamp, mix, STEP } from './course.js'
import { obstacles } from './collision.js?v=20261219-vs1'
import { knockDown, slideOnSnow } from './fall.js'
const { abs, min, max, hypot, sin, cos, PI, atan2 } = Math
const noInput = Object.freeze({})
const angleError = (x, step) => abs(x - step * Math.round(x / step))
export const speed = (p) => hypot(p.vx, p.vy, p.vs)
export function athlete(c, offset = 0) {
  const g = c.sample(offset, 0)
  return {
    x: offset,
    s: 0,
    y: g.h,
    vx: 0,
    vy: 0,
    vs: 0,
    g,
    steer: 0,
    edge: 0,
    air: 0,
    spin: 0,
    flip: 0,
    pose: 0,
    charge: 0,
    boost: 0,
    magnet: 0,
    lucky: 0,
    shield: 0,
    spring: 0,
    energy: 55,
    landing: 0,
    fall: 0,
    fallLength: 0,
    tumble: null,
    stumble: 0,
    brake: 0,
    tuck: 0,
    peak: 0,
    turn: 0,
    lastTurn: 0,
    crashes: 0,
    ropeUntil: 0,
    contact: null,
    collision: null,
    from: {},
    elapsed: 0,
  }
}
export function reset(c, p, s) {
  const x = c.center(s) + (c.split(s) > 0.1 ? 6 : 0)
  Object.assign(p, {
    x,
    s,
    y: c.height(x, s),
    g: c.sample(x, s),
    vx: 0,
    vy: 0,
    vs: 6,
    ropeUntil: 0,
    contact: null,
    collision: null,
    stumble: 0,
    air: 0,
    spin: 0,
    flip: 0,
    pose: 0,
    fall: 0,
    fallLength: 0,
    tumble: null,
    steer: 0,
    charge: 0,
    edge: 0,
  })
}
export function impact(p, assist, emit) {
  if (p.fall > 0) return
  if (p.shield) {
    p.shield = 0
    emit('shield')
    return
  }
  knockDown(p, clamp(speed(p) / 35, 0.3, 1), Math.sign(p.vx || p.steer || 1), assist)
  p.vs *= assist ? 0.67 : 0.34
  p.vx *= -0.3
  p.boost = 0
  emit('hit')
}
function land(p, g, assist, emit) {
  const hit = max(0, -(p.vx * g.nx + p.vy * g.ny + p.vs * g.ns))
  const angle = angleError(p.spin, PI) + angleError(p.flip, 2 * PI)
  const heading = abs(atan2(p.vx, p.vs) - p.edge)
  const error =
    angle * (assist ? 0.42 : 1) +
    heading * 0.6 +
    abs(Math.atan(g.ds) - p.pitch) * 0.55 +
    max(0, hit - 8) * 0.11 +
    p.stumble * 0.3
  const quality = error < 0.32 ? 4 : error < 0.78 ? 3 : error < 1.3 ? 2 : error < 1.95 ? 1 : 0
  if (p.air > 0.24 && !p.fall) {
    p.landing = min(1, hit * 0.11)
    if (quality === 4) {
      p.energy = min(100, p.energy + 12)
      p.vs += 1
    }
    if (quality === 1) {
      p.stumble = 0.8
      p.vs *= 0.85
    }
    if (!quality) impact(p, assist, emit)
    emit('land', {
      quality,
      time: p.air,
      height: p.peak,
      spin: min(1080, 180 * Math.round(abs(p.spin) / PI)),
      flip: Math.round(p.flip / (2 * PI)),
      pose: p.pose,
    })
  }
  p.air = p.spin = p.flip = p.peak = p.pose = 0
}
// Constrain velocity to the tangent plane. Use local slope and speed to limit edge force.
export function step(c, p, k, assist, emit, dt = STEP) {
  const old = p.from
  old.x = p.x
  old.y = p.y
  old.s = p.s
  const g = p.g,
    v = speed(p),
    t = (p.elapsed += dt)
  if (p.fall && (!p.air || p.fall > p.fallLength * 0.87)) {
    p.fall = max(0, p.fall - dt)
    if (!p.fall) p.tumble = null
  }
  for (const field of ['stumble', 'boost', 'lucky', 'magnet', 'landing'])
    p[field] = max(0, p[field] - dt * (field === 'landing' ? 3.4 : 1))
  if (p.fall) k = noInput
  const steer = clamp(k.steer || 0, -1, 1),
    brake = k.brake
  p.tuck = mix(p.tuck, k.tuck && !brake ? 1 : 0, dt * 7)
  p.brake = mix(p.brake, brake ? 1 : 0, dt * 9)
  p.steer = mix(p.steer, p.fall ? 0 : steer, dt * 9)
  if (!p.fall && k.sprint && p.energy >= 99.99 && !p.boost) {
    p.boost = 3
    p.energy = 0
    emit('sprint')
  }
  if (p.fall && !p.air) slideOnSnow(p, dt)
  else if (!p.air) {
    const lead = clamp(6 + 0.49 * p.vs, 7, 24),
      outside = abs(g.u) > g.width - 2
    const fork = c.split(p.s + lead)
    let target = c.center(p.s + lead) + (fork > 0.1 ? (g.u < -1 ? -6 : 6) : 0)
    if (assist && !c.wide && abs(steer) < 0.15 && !c.quiz) {
      const lip = c.ramp(p.s + lead)
      if (lip && abs(lip.lip - p.s - lead) < 18) target += lip.side
      for (const o of c.objects(Math.floor((p.s + lead) / 100)))
        if (['pine', 'rock'].includes(o.type) && abs(o.s - p.s - lead) < 10 && abs(g.u - o.u) < 3)
          target -= Math.sign(o.u) * 2
    }
    const correct = outside ? 1 : assist && !c.wide ? (c.quiz ? 0.14 : 0.82) : 0.08
    const aim = atan2(target - p.x, lead) * correct * (outside ? 1 : 1 - abs(steer) * 0.72)
    const edge = clamp(
      aim + p.steer * (p.board ? 0.96 : 0.76) * (outside ? 0.19 : 1) + p.stumble * sin(18 * t) * 0.17,
      -1.13,
      1.13,
    )
    const rate = (((p.board ? 2 : 2.8) * g.grip) / (1 + v * 0.027)) * (assist ? 1.25 : 1)
    p.edge += clamp(edge - p.edge, -dt * rate, dt * rate)
    // g_t = g - (g.n)n. Lateral slip is damped much faster than forward travel.
    const ex = sin(p.edge),
      es = cos(p.edge),
      slip = p.vx * es - p.vs * ex
    const force = clamp(slip * (p.board ? 3.6 : 5.7), -17, 17) * g.grip
    const resistance =
      g.mu * 9.81 * g.ny + (0.00455 - 0.00195 * p.tuck) * v * v + abs(slip) * 0.11 + 10 * p.brake
    const push = (p.boost ? 9 : 0) + (t < 2 ? 4 : 0) + (p.vs < 5 && !brake ? 3.4 : 0)
    const drive = push - resistance
    p.vx += (9.81 * g.ny * g.nx - force * es + drive * ex) * dt
    p.vs += (9.81 * g.ny * g.ns + force * ex + drive * es) * dt
    if (brake && p.vs < 2) p.vx *= 0.93
    if (abs(p.steer) > 0.62 && v > 12 && abs(slip) < 4) {
      p.turn += dt
      if (p.turn > 0.4 && p.lastTurn * p.steer <= 0) {
        p.energy = min(100, p.energy + 6)
        p.lastTurn = p.steer
        p.turn = 0
      }
    } else p.turn = 0
    p.vs = max(brake ? 0 : 1.6, p.vs)
    if (c.quiz && p.s % 221 < 154) p.vs = min(p.vs, 10)
    if (c.mode === 'endless') p.vs += dt * min(2, p.s / 2400)
    const cap = p.boost ? 44 : 38,
      limit = min(1, cap / hypot(p.vx, p.vs))
    p.vx *= limit
    p.vs *= limit
    p.vy = g.dx * p.vx + g.ds * p.vs
    p.pitch = Math.atan(g.ds)
    if (k.jump && !p.fall) p.charge = min(1, p.charge + dt * 1.55)
    else if ((p.charge || k.release) && !p.fall) {
      const impulse = (4.55 + p.charge * 3.45) * (p.spring ? 1.55 : 1)
      p.vy += g.ny * impulse
      p.vx += g.nx * impulse
      p.vs += g.ns * impulse
      p.air = dt
      p.spring = p.charge = 0
      emit('jump')
    }
  } else {
    p.air += dt
    p.vy -= 9.81 * dt
    p.vs *= 1 - 0.0013 * v * dt
    p.vx += dt * ((c.weather === 6 ? 3.8 * sin(t * 1.5) : 0) + steer * 1.7 - 0.08 * p.vx)
    p.spin = clamp(p.spin + steer * dt * 7.3, -6 * PI, 6 * PI)
    p.flip = clamp(p.flip + ((k.brake ? 1 : 0) - (k.tuck ? 1 : 0)) * dt * 5.65, -4 * PI, 4 * PI)
    if (k.grab) p.pose |= 1
    if (k.cross) p.pose |= 2
    if (k.stretch) p.pose |= 4
    if (assist) {
      if (!steer) p.spin = mix(p.spin, Math.round(p.spin / PI) * PI, dt * 6)
      if (!k.brake && !k.tuck) p.flip = mix(p.flip, Math.round(p.flip / (2 * PI)) * 2 * PI, dt * 6)
    }
  }
  p.x += p.vx * dt
  p.s += p.vs * dt
  p.y += p.vy * dt
  if (!Number.isFinite(p.x + p.s + p.y)) {
    reset(c, p, 0)
    return
  }
  const next = c.sample(p.x, p.s)
  if (!p.fall && !p.air && p.y - next.h > 5.4 * dt * dt && p.vs > 7) {
    p.air = dt
    p.charge = 0
  }
  if (p.air && p.y > next.h) p.peak = max(p.peak, p.y - next.h)
  else {
    if (p.air) land(p, next, assist, emit)
    p.y = next.h
    p.vy = next.dx * p.vx + next.ds * p.vs
  }
  p.g = next
  obstacles(c, p, old, dt, assist, emit)
  if (abs(p.g.u) > p.g.width + 4) {
    impact(p, assist, emit)
    reset(c, p, p.s)
    p.stumble = 0.7
  }
}
export class Clock {
  rest = 0
  advance(dt, fn) {
    this.rest += clamp(Number.isFinite(dt) ? dt : 0, 0, 0.125)
    while (this.rest + 1e-10 >= STEP) {
      fn()
      this.rest -= STEP
    }
    return max(0, this.rest / STEP)
  }
}
