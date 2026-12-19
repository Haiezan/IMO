const test = require('node:test')
const assert = require('node:assert/strict')
const { Course, STEP } = require('./dist/client/extreme-skiing/course.js')
const { Run } = require('./dist/client/extreme-skiing/run.js')
const { Clock, athlete, step, speed, reset } = require('./dist/client/extreme-skiing/physics.js')
const make = (mode = 'race', id = 0, n = 0) =>
  new Run(
    new Course(
      { id, seed: 3119 + 4817 * id, zone: Math.floor(id / 5), length: 3200, weather: 0, time: 1 },
      mode,
    ),
    true,
    () => {},
    n,
  )
function play(r, seconds, control = () => ({})) {
  for (let i = 0; i < seconds * 120 && !r.done; i++) r.update(control(i, r.p))
  return r
}
test('30, 60, 120 Hz rendering gives identical input playback', () => {
  const traces = [30, 60, 120].map((hz) => {
    const r = make(),
      clock = new Clock()
    for (let i = 0; i < hz * 22; i++)
      clock.advance(1 / hz, () => {
        const t = r.p.elapsed
        r.update({ steer: Math.sin(t * 3.3), jump: t % 4 < 0.65, tuck: t < 5, brake: t > 18 })
      })
    assert.ok(r.stats.turns > 5 && r.stats.jumps >= 3)
    return [r.report(), r.trace]
  })
  assert.deepEqual(traces[0], traces[1])
  assert.deepEqual(traces[0], traces[2])
  const c = new Clock()
  let count = 0
  for (const dt of [-1, NaN, Infinity, 5]) c.advance(dt, () => count++)
  assert.equal(count, 15)
})
test('tuck, braking, edge force, jump and landing', () => {
  const slow = play(make(), 5),
    fast = play(make(), 5, () => ({ tuck: true }))
  assert.ok(speed(fast.p) > speed(slow.p))
  const v = speed(fast.p)
  play(fast, 0.9, () => ({ brake: true, steer: -1 }))
  assert.ok(speed(fast.p) < v && fast.p.x < 0)
  const r = play(make('park'), 5)
  play(r, 4, (i, p) => ({ steer: p.air && p.air < 1.66 ? 1 : 0, grab: true }))
  assert.ok(r.stats.air > 0.4 && r.stats.style > 0)
  const j = play(make('park'), 4, (i) => ({ jump: i < 85, grab: true }))
  assert.ok(j.stats.air > 1 && j.stats.tricks > 0)
})
test('trees, rocks, bubble, gate streak, miss penalty and off-piste recovery', () => {
  const r = make('gate')
  // Contacts happen on the approach now, before the collection plane.
  const approach = (type, s) => {
    reset(r.c, r.p, s - 3)
    r.p.vs = 24
    r.c.cache.set(0, [{ type, s, u: r.p.x - r.c.center(s), size: 1 }])
    play(r, 0.12)
  }
  approach('pine', 12)
  assert.equal(r.p.crashes, 1)
  assert.ok(r.p.s < 12 && r.p.fall > 0)
  r.p.shield = 1
  approach('rock', 25)
  assert.equal(r.p.shield, 0)
  assert.equal(r.p.crashes, 1)
  approach('rock', 40)
  assert.equal(r.p.crashes, 2)
  for (const u of [0, 0.4, 7]) r.collect({ type: 'gate', u }, 0)
  assert.equal(r.stats.gates, 2)
  assert.equal(r.stats.combo, 2)
  assert.equal(r.penalty, 3)
  r.p.x = 80
  r.update({})
  assert.ok(Math.abs(r.p.g.u) < 10)
  r.recover()
  assert.equal(r.p.s, 0)
})
test('30 different trails are finite and skiable', () => {
  const fingerprints = new Set()
  for (let i = 0; i < 30; i++) {
    const r = make('race', i)
    fingerprints.add(r.c.center(860))
    play(r, 300)
    assert.ok(r.won, 'finish ' + i)
    assert.ok(r.stats.hits < 9, 'too many collisions ' + i)
    assert.ok(r.p.y >= r.p.g.h - 0.01)
  }
  assert.equal(fingerprints.size, 30)
})
test('AI uses physics and crosses finish while player brakes', () => {
  const r = play(make('race', 0, 5), 300, () => ({ brake: true }))
  assert.equal(r.rivals.filter((p) => p.finish).length, 5)
  assert.equal(r.rank, 6)
})
test('avalanche loss and win', () => {
  const fast = play(make('escape', 23), 300, (i, p) => ({ tuck: !p.air, sprint: true }))
  assert.ok(fast.won)
  const slow = play(make('escape', 23), 30, () => ({ brake: true }))
  assert.ok(slow.done && !slow.won)
})
test('endless mode keeps generator and trace bounded', () => {
  const r = make('endless')
  for (let i = 0; i < 1800 * 120; i++) {
    r.p.shield = 1
    r.update({ tuck: !r.p.air })
  }
  assert.ok(r.p.s > 24000)
  assert.ok(r.c.cache.size <= 32 && r.trace.length <= 18000)
  assert.ok(Number.isFinite(r.p.y))
})
test('normal, terrain, deterministic objects, take-off and scoring', () => {
  const a = make('park'),
    b = make('park')
  for (let s = 0; s < 800; s += 7) {
    const x = a.c.center(s),
      g = a.c.sample(x, s)
    assert.equal(a.c.surface(a.c.row(s), 0), g.h)
    assert.ok(Math.abs(Math.hypot(g.nx, g.ny, g.ns) - 1) < 1e-7)
    assert.deepEqual(a.c.objects(s), b.c.objects(s))
  }
  play(a, 14, (i, p) => ({ grab: !!p.air, steer: p.air && p.air < 0.88 ? 1 : 0 }))
  assert.ok(a.stats.tricks > 0 && a.stats.air > 0.3)
})
