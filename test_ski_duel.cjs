const assert = require('node:assert/strict')
const test = require('node:test')
const { Course, STEP } = require('./dist/client/extreme-skiing/course.js')
const { Run } = require('./dist/client/extreme-skiing/run.js')
const { Duel } = require('./dist/client/extreme-skiing/duel.js')
const { traceAt } = require('./dist/client/extreme-skiing/view.js')
const { fallPose, knockDown, slideOnSnow } = require('./dist/client/extreme-skiing/fall.js')
const { rider, dispose } = require('./dist/client/extreme-skiing/rider.js')
const { athlete, step } = require('./dist/client/extreme-skiing/physics.js')
const course = () => new Course({ id: 0, seed: 3119, zone: 0, length: 2200, weather: 0, time: 1 }, 'race')
function race(match, tuck = true) {
  const run = new Run(course(), true, () => {}, 3, false, match)
  for (let i = 0; i < 300 / STEP && !run.done; i++) run.update({ tuck })
  assert.ok(run.won)
  return run
}
test('duel scores individual sections, ties and incomplete runs without double-counting', () => {
  const d = new Duel(300, -1, { times: [1000, 2100, 3300], trace: [[0, 0, 0, 0]] })
  const run = { message() {}, sound() {}, penalty: 0, p: { from: { s: 0 }, elapsed: 9, s: 100 } }
  d.tick(run)
  assert.equal(d.verdict, '未完赛')
  Object.assign(run.p, { elapsed: 10, s: 0 })
  run.penalty = 4
  d.tick(run)
  Object.assign(run.p, { elapsed: 11, s: 100 })
  d.tick(run)
  Object.assign(run.p, { elapsed: 17, s: 200 })
  d.tick(run)
  Object.assign(run.p, { elapsed: 29, s: 300 })
  d.tick(run)
  assert.deepEqual(d.times, [900, 2100, 3300])
  assert.deepEqual(d.points, [1, -1, 0])
  assert.equal(d.verdict, '双方战平')
})
test('both local legs use the same track and keep the first run intact', () => {
  const a = race({ opponent: -1 })
  const first = { trace: a.trace, times: a.duel.times }
  const copy = structuredClone(first)
  const b = race({ opponent: -1, first })
  assert.deepEqual(first, copy)
  assert.equal(b.duel.verdict, '双方战平')
  assert.equal(a.duel.verdict, '橙队已完赛')
  assert.equal(b.duel.index, a.trace.length - 1)
})
test('AI duels compare three splits without changing normal race results', () => {
  const ordinary = race()
  for (let i = 0; i < 3; i++) {
    const r = race({ opponent: i })
    assert.deepEqual(r.report(), ordinary.report())
    assert.deepEqual(
      r.rivals.map((o) => o.s),
      ordinary.rivals.map((o) => o.s),
    )
    assert.equal(r.duel.points.length, 3)
    assert.ok(r.duel.other.every((time, j, t) => time > (t[j - 1] || 0)))
  }
})
test('hard and soft impacts, stance, air contact and recovery controls', () => {
  const c = course()
  for (const side of [-1, 1]) {
    const p = athlete(c)
    knockDown(p, 0.3, side, true)
    assert.equal(p.tumble.roll, false)
    knockDown(p, 0.95, side, false)
    const phases = new Set()
    p.vs = 15
    p.air = 0.1
    p.y += 1
    p.pitch = 0
    const model = rider(undefined, side === 1)
    let prior = 0
    while (p.fall) {
      const pose = fallPose(p)
      phases.add(pose.phase)
      assert.ok(Math.abs(pose.roll - prior) < 0.13)
      prior = pose.roll
      model.animate(p, p.elapsed)
      model.root.updateMatrixWorld(true)
      model.root.traverse((o) => assert.ok(o.matrixWorld.elements.every(Number.isFinite)))
      assert.ok(p.elapsed < 4 && !p.charge && !p.boost)
      step(c, p, { jump: true, steer: 1, sprint: true }, true, () => {})
      if (p.air) assert.equal(fallPose(p).phase, '失衡')
    }
    dispose(model.root)
    assert.deepEqual([...phases], ['失衡', '翻滚', '侧滑', '起身'])
    assert.ok(Math.abs(prior + side * 2 * Math.PI) < 0.01)
    assert.equal(p.tumble, null)
    step(c, p, { steer: 1 }, true, () => {})
    assert.ok(p.steer > 0)
  }
})
test('ice slides farther than powder, steep ground maintains more momentum', () => {
  const final = (mu, ns) => {
    const p = {
      vx: 3,
      vs: 15,
      fall: 1,
      fallLength: 2,
      edge: 0,
      g: { mu, ny: Math.sqrt(1 - ns * ns), nx: 0, ns, ds: -ns, dx: 0, grip: 1 },
    }
    for (let i = 0; i < 120; i++) slideOnSnow(p, STEP)
    return p.vs
  }
  assert.ok(final(0.012, 0.2) > final(0.135, 0.2))
  assert.ok(final(0.036, 0.4) > final(0.036, 0.1))
})
test('replay interpolates a tumble and does not blend across checkpoint resets', () => {
  const a = [1, 0, 0, 110, 0, 0, 0, 0, 0, 0, 0, null, 1.4, 2, { roll: true, side: -1, power: 1 }]
  const b = [...a]
  b[0] = 1.1
  b[3] = 112
  b[12] = 1.3
  const p = traceAt(course(), [a, b], 0, 1.05)
  assert.equal(p.s, 111)
  assert.equal(fallPose(p).phase, '翻滚')
  b[3] = 0
  assert.equal(traceAt(course(), [a, b], 0, 1.05).s, 110)
})
