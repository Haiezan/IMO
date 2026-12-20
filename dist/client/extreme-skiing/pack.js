import { clamp, STEP } from './course.js'
import { knockDown } from './fall.js'
import { strike } from './collision.js?v=20261219-vs1'

function tangent(p) {
  if (!p.air) p.vy = p.g.dx * p.vx + p.g.ds * p.vs
}

// A leader holds the line. The following skier loses momentum while the
// leader receives only a small nudge. Both skiers recoil in a side impact.
function bump(p, role, side, power, assist, emit) {
  if (p.fall || p.finish || p.elapsed < (p.protectedUntil || 0)) return
  p.protectedUntil = p.elapsed + 0.36
  const shield = !!p.shield
  const strength = power * (assist ? 0.8 : 1) * (role === 'front' ? 0.36 : 1)
  const hard = strength >= 0.76 && !p.air
  if (shield) p.shield = 0
  else {
    if (hard) knockDown(p, power, side, assist)
    p.vs *= 1 - strength * (role === 'rear' ? 0.46 : role === 'front' ? 0.07 : 0.27)
    p.vx = clamp(p.vx * (1 - strength) + side * (1.1 + 5 * strength), -23, 23)
    tangent(p)
  }
  strike(p, 'racer', p.s, p.x - side * 0.38, side, power, shield ? 'shield' : hard ? 'hit' : 'graze', emit)
  p.collision.role = role
}

// A packet can carry the same contact several times. Advance the cursor even
// when paused so that resuming cannot replay an impact.
export function receiveContacts(run, room, active) {
  for (const e of room.contacts || []) {
    if (e.id <= (run.lastContact || 0)) continue
    run.lastContact = e.id
    const seat = room.me
    if (!active || run.done || room.clockTime - e.at > 0.65 || (e.a !== seat && e.b !== seat)) continue
    const role = e.rear == null ? 'side' : e.rear === seat ? 'rear' : 'front'
    bump(run.p, role, e.a === seat ? e.side : -e.side, e.power, run.assist, run.event)
  }
}

function near(p, q) {
  return (
    !q.finish &&
    !q.fall &&
    Math.abs(p.s - q.s) < 2 &&
    Math.abs(p.x - q.x) < 1.2 &&
    Math.abs(p.y - p.g.h - (q.y - q.g.h)) < 1.18
  )
}

// Resolve sustained pressure every physics step, independently of network
// frequency. Leave an open line for passing. Do not rewind distance or x.
function pressure(p, q, side) {
  const gap = q.s - p.s,
    lateral = Math.abs(p.x - q.x)
  if (p.shield || gap < -0.72 || lateral >= 0.91) return
  if (gap >= 0.72 && lateral < 0.74 && gap < 1.54) {
    p.vs = Math.min(p.vs, Math.max(0, q.vs + (gap - 1.32) * 6))
  }
  if (gap < 1.48) {
    const push = (0.91 - lateral) * (gap < 0.72 ? 34 : 13)
    p.vx += side * Math.max(0, push - 4 * side * (p.vx - q.vx)) * STEP
  }
  tangent(p)
}

export function raceTraffic(run) {
  const p = run.p
  if (p.fall || p.elapsed < 1 || p.s >= run.c.end) return
  if (run.peers) {
    for (const q of run.peers) {
      if (!q.target || q.out || q.paused || q.stale || !near(p, q)) continue
      pressure(p, q, Math.sign(p.x - q.x) || (p.seat > q.seat ? 1 : -1))
    }
  }
  // Online AI is replicated at server time. Never let one client's impact
  // change its path. In offline races both bodies can respond.
  for (const q of run.rivals) {
    if (!near(p, q)) {
      if (p.elapsed >= run.contacts.get(q)) run.contacts.delete(q)
      continue
    }
    const dx = p.x - q.x,
      ds = p.s - q.s,
      side = Math.sign(dx) || 1
    if (!run.contacts.has(q) && (dx / 0.91) ** 2 + (ds / 1.65) ** 2 <= 1) {
      const rear = Math.abs(ds) > 0.72
      const closing = Math.max(0, -side * (p.vx - q.vx), rear ? -Math.sign(ds) * (p.vs - q.vs) : 0)
      const power = Math.min(1, 0.23 + closing / 16)
      run.contacts.set(q, p.elapsed + 0.85)
      bump(p, !rear ? 'side' : ds < 0 ? 'rear' : 'front', side, power, run.assist, run.event)
      if (!run.peers) bump(q, !rear ? 'side' : ds < 0 ? 'front' : 'rear', -side, power, false, () => {})
    }
    if (p.fall) break
    pressure(p, q, side)
    if (!run.peers && !q.fall) pressure(q, p, -side)
  }
}
