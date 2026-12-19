const test = require('node:test')
const assert = require('node:assert/strict')
const { Course, STEP } = require('./dist/client/extreme-skiing/course.js')
const { Run } = require('./dist/client/extreme-skiing/run.js')
const { entry } = require('./dist/client/extreme-skiing/collision.js')
const { Clock, reset } = require('./dist/client/extreme-skiing/physics.js')
const straight = (type = 'rock', x = 0, assist = true, shield = false) => {
  const c = new Course({ id: 0, seed: 3119, zone: 0, length: 2200, weather: 0, time: 1 }, 'roam')
  c.cache.set(0, [{ type, s: 25, u: x - c.center(25), size: 1, i: 0 }])
  const events = []
  const r = new Run(c, assist, (k, d) => events.push([k, d]))
  r.events = events
  r.p.shield = +shield
  return r
}
function slide(r, t) {
  for (let j = 0; j < Math.round(t / STEP); j++) r.update({})
  return r
}
test('front-face hit is recorded once, slides around rock then regains speed', () => {
  const r = straight()
  let previous = 0
  for (let j = 0; j < 960; j++) {
    r.update({})
    assert.ok(r.p.s >= previous)
    previous = r.p.s
    assert.ok(Math.hypot(r.p.s - 25, r.p.x) >= 1.609)
    assert.ok(r.p.y >= r.p.g.h - 1e-7)
  }
  assert.equal(r.stats.hits, 1)
  assert.equal(r.events.filter(([name]) => name === 'hit').length, 1)
  assert.ok(r.p.s > 60 && !r.p.fall && !r.p.collision && !r.p.contact)
  assert.ok(r.trace.some((sample) => sample[11]?.kind === 'hit'))
})
test('shallow contacts glance in opposite directions, full hits have assisted recovery', () => {
  const left = slide(straight('rock', 1.34), 2.38)
  const right = slide(straight('rock', -1.57), 2.38)
  for (const r of [left, right]) {
    assert.equal(r.p.collision.kind, 'graze')
    assert.equal(r.p.crashes, 0)
    assert.equal(r.p.fall, 0)
  }
  assert.ok(left.p.vx < 0 && right.p.vx > 0)
  const hard = slide(straight('pine', 0, false), 2.4),
    easy = slide(straight('pine'), 2.4)
  assert.ok(hard.p.fall > easy.p.fall && hard.p.vs < easy.p.vs)
  hard.recover()
  assert.ok(!hard.p.collision && !hard.p.fall && !hard.p.contact)
})
test('one shield cancels one impact, not the next obstacle', () => {
  const r = straight('pine', 0, true, true)
  r.c.cache.get(0).push({ type: 'rock', s: 33, u: -r.c.center(33) })
  slide(r, 2.6)
  assert.equal(r.p.shield, 0)
  assert.equal(r.p.crashes, 0)
  assert.equal(r.p.collision.kind, 'shield')
  slide(r, 1.9)
  assert.equal(r.p.crashes, 1)
  assert.deepEqual(
    r.events.map(([name]) => name),
    ['shield', 'hit'],
  )
})
test('swept path, airborne clearance and a hazard across the next chunk', () => {
  assert.equal(entry(0, -5, 0, 10, 1), 0.4)
  assert.equal(entry(1.5, -5, 0, 10, 1), null)
  const r = straight()
  reset(r.c, r.p, 23)
  r.p.vs = 32
  r.p.air = 0.15
  r.p.y += 4
  r.p.pitch = 0
  slide(r, 0.18)
  assert.ok(r.p.s > 27 && !r.p.collision)
  reset(r.c, r.p, 98)
  r.p.vs = 36
  r.c.cache.set(1, [{ type: 'rock', s: 100.2, u: r.p.x - r.c.center(100.2) }])
  slide(r, 0.05)
  assert.ok(r.p.s < 100 && r.p.fall > 0)
})
test('moving boulder produces one identical response at 30/60/120 fps', () => {
  const results = [30, 60, 120].map((fps) => {
    const r = straight('boulder', 3),
      clock = new Clock()
    for (let frame = 0; frame < fps * 6; frame++) clock.advance(1 / fps, () => r.update({}))
    assert.equal(r.p.crashes, 1)
    assert.equal(r.events[0][1].type, 'boulder')
    return [r.report(), r.events, r.trace]
  })
  assert.deepEqual(results[0], results[1])
  assert.deepEqual(results[1], results[2])
})
test('pole clips preserve pass / miss and net redirects without eating a shield', () => {
  const gate = slide(straight('gate', -3.4), 2.6)
  assert.equal(gate.p.collision.kind, 'pole')
  assert.equal(gate.stats.gates, 1)
  assert.equal(gate.penalty, 0)
  const miss = slide(straight('gate', -3.85), 2.6)
  assert.equal(miss.p.collision.kind, 'pole')
  assert.equal(miss.penalty, 3)
  const r = straight()
  const s = 145,
    x = r.c.center(s) + r.c.width(s) - 0.6
  const g = r.c.sample(x, s)
  Object.assign(r.p, { x, s, y: g.h, g, vx: 12, vs: 6, shield: 1 })
  slide(r, 0.05)
  assert.equal(r.p.collision.type, 'rope')
  assert.equal(r.p.shield, 1)
  assert.ok(r.p.vx < 0 && r.p.crashes === 0)
})
