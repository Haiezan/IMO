import { knockDown } from './fall.js'
import { clamp } from './course.js'

const { abs, min, max, hypot, sin, sqrt } = Math
export const fenced = (c, n) => n % 4 === 1 || c.theme(n * 100) === 3
export const solid = (o) => o.type === 'pine' || o.type === 'rock' || o.type === 'boulder'
export const drift = (o, t) => (o.type === 'boulder' ? 3 * sin(t * 2) : 0)

// First entry of a moving point into an expanded obstacle. Work in the
// obstacle's frame, including a rolling boulder's own motion during the step.
export function entry(x, s, dx, ds, r) {
  const c = x * x + s * s - r * r
  if (c <= 0) return 0
  const b = x * dx + s * ds
  if (b >= 0) return null
  const a = dx * dx + ds * ds,
    discr = b * b - a * c
  if (discr < 0) return null
  const t = c / (-b + sqrt(discr))
  return t <= 1 ? t : null
}

export function strike(p, type, s, x, side, power, kind, emit) {
  const hit = { type, s, x, y: p.y, side, power, kind, time: p.elapsed }
  p.collision = hit
  emit(kind, hit)
}

function respond(p, o, x, side, direct, relativeSpeed, assist, emit) {
  const power = clamp(
    (relativeSpeed / 26) * (0.37 + 0.63 * direct) * (o.type === 'boulder' ? 1.18 : 1),
    0.2,
    1,
  )
  if (p.shield) {
    p.shield = 0
    strike(p, o.type, o.s, x, side, power, 'shield', emit)
    return
  }
  // Glancing blows slide along the obstacle without counting a fall.
  const glance = relativeSpeed < 4 || direct < (assist ? 0.63 : 0.48)
  const scale = assist ? 0.72 : 1
  if (!glance) {
    knockDown(p, power, side, assist)
  }
  p.vs *= 1 - scale * (glance ? 0.08 + power * 0.14 : 0.29 + power * 0.38)
  p.vx = side * clamp(abs(p.vx) * 0.62 + power * (glance ? 2.8 : 6), 2.25, 8)
  strike(p, o.type, o.s, x, side, power, glance ? 'graze' : 'hit', emit)
}

// Cancel only the blocked forward displacement and let the skier slide
// around the shoulder. Keep distance monotonic for gates and timing.
function separate(c, p, o, oldS, x, r, side) {
  const d = p.x - x
  if (oldS < o.s && abs(d) < r) {
    const limit = o.s - sqrt(r * r - d * d)
    if (p.s > limit) {
      p.s = max(oldS, limit)
      p.vx = side * max(2.25, p.vx * side)
      p.g = c.sample(p.x, p.s)
      if (!p.air) p.y = p.g.h
    }
  }
  if (!p.air) p.vy = p.g.dx * p.vx + p.g.ds * p.vs
}

// The marked safety ropes give way. Deflect an outward crossing relative
// to the curved piste, with a short quiet period while riding the same rope.
function safetyRope(c, p, old) {
  const g = p.g,
    side = Math.sign(g.u),
    n = Math.floor(p.s / 100)
  if (
    c.quiz ||
    p.fall ||
    p.y - g.h > 1.08 ||
    abs(g.u) < g.width - 0.56 ||
    abs(g.u) > g.width + 0.32 ||
    !fenced(c, n)
  )
    return
  const boundary = (s) => c.center(s) + side * (c.width(s) - 0.56)
  const along = (boundary(p.s + 0.2) - boundary(p.s - 0.2)) / 0.4
  const outward = side * (p.vx - along * p.vs)
  if (outward <= 0 || abs(old.x - boundary(old.s)) > 1) return
  const power = clamp(outward / 11, 0.2, 1)
  const fresh = p.elapsed >= p.ropeUntil
  if (fresh) p.vs *= 1 - 0.19 * power
  p.vx = clamp(along * p.vs - side * (1.8 + 3 * power), -15, 15)
  if (!p.air) p.vy = g.dx * p.vx + g.ds * p.vs
  if (fresh) {
    p.ropeUntil = p.elapsed + 0.85
    return power
  }
}
export function obstacles(c, p, old, dt, assist, emit) {
  if (
    p.collision &&
    !p.fall &&
    p.elapsed - p.collision.time > Math.max(1.5, p.collision.kind === 'hit' ? p.fallLength + 0.3 : 0)
  )
    p.collision = null
  if (p.contact && p.s > p.contact.s + 2) p.contact = null
  const bounce = safetyRope(c, p, old)
  if (bounce) strike(p, 'rope', p.s, p.x, -Math.sign(p.g.u), bounce, 'graze', emit)
  // Include both neighbouring chunks at a seam. Entries and props use the
  // same seeded Course objects regardless of the chosen graphics quality.
  for (let n = Math.floor((old.s - 2) / 100); n <= Math.floor((p.s + 2) / 100); n++) {
    for (const o of c.objects(n)) {
      if (!solid(o) || o.s < old.s - 2 || o.s > p.s + 2) continue
      const cx = c.center(o.s) + o.u,
        x = cx + drift(o, p.elapsed)
      const pine = o.type === 'pine',
        moving = o.type === 'boulder'
      const size = o.size ?? 1
      const top = pine ? 5 * size : moving ? 2.35 : 1.55
      const base = c.height(x, o.s)
      const height = min(old.y, p.y) - base
      const r = pine ? 0.31 + 0.88 * size * (1 - clamp(height / top, 0, 1) * 0.8) : moving ? 1.68 : 1.61
      if (p.contact?.s === o.s && p.contact.type === o.type) {
        if (!p.contact.protected) separate(c, p, o, old.s, x, r, p.contact.side)
        continue
      }
      if (height >= top || p.fall > 0) continue
      const ox = cx + drift(o, p.elapsed - dt),
        dx = p.x - old.x - (x - ox),
        ds = p.s - old.s
      const t = entry(old.x - ox, old.s - o.s, dx, ds, r)
      if (t === null) continue
      const rx = old.x - ox + t * dx,
        rs = old.s - o.s + t * ds
      const v = hypot(dx, ds)
      const direct = clamp(-(rx * dx + rs * ds) / max(0.00001, r * v), 0, 1)
      const side = abs(rx) > 0.08 ? Math.sign(rx) : o.u > 0 ? -1 : 1
      p.contact = { s: o.s, type: o.type, side, protected: !!p.shield }
      respond(p, o, x, side, direct, v / dt, assist, emit)
      if (!p.contact.protected) separate(c, p, o, old.s, x, r, side)
    }
  }
}
