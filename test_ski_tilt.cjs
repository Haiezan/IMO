const test = require('node:test')
const assert = require('node:assert/strict')
const {
  TiltFilter,
  attitude,
  steering,
  tiltDefaults,
  motion,
} = require('./dist/client/extreme-skiing/tilt.js')
const { Course, STEP } = require('./dist/client/extreme-skiing/course.js')
const { athlete, step } = require('./dist/client/extreme-skiing/physics.js')
const o = { ...tiltDefaults, touch: 2 }
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, [a, b].join(' vs '))
test('right edge down and natural viewing pitch in all four screen rotations', () => {
  for (const [b, g, a] of [
    [0, 23, 0],
    [23, 0, 90],
    [-23, 0, 270],
    [-23, 0, -90],
    [0, -23, 180],
  ]) {
    close(attitude(b, g, a)[0], 23)
    close(attitude(-b, -g, a)[0], -23)
  }
  for (const [b, g, a] of [
    [42, 0, 0],
    [0, -42, 90],
    [0, 42, -90],
    [-42, 0, 180],
  ]) {
    close(attitude(b, g, a)[0], 0)
    close(attitude(b, g, a)[1], 42)
  }
  close(attitude(40, 17, 90)[0], 40)
  close(attitude(40, 17, 90)[1], -17)
  for (const invalid of [null, undefined, NaN, Infinity, 230]) {
    assert.equal(attitude(invalid, 0, 0), null)
    assert.equal(attitude(0, invalid, 0), null)
  }
})
test('dead zone, power curve, saturation and invert', () => {
  for (const a of [-3, -1, 0, 1, 3]) close(steering(a, o), 0)
  close(steering(16.5, o), 0.5 ** 1.3)
  close(steering(16.5, { ...o, invert: true }), -(0.5 ** 1.3))
  close(steering(31, o), 1)
  close(steering(-85, { ...o, sensitivity: 2 }), -1)
})
function calibrate(f) {
  for (let i = 0; i <= 25; i++) {
    assert.equal(f.push([7 + 0.5 * Math.sin(i), 32], i * 20, o), i === 25 ? 'ready' : 'sampling')
  }
}
test('requires half a second of stable samples and restarts after gaps', () => {
  const f = new TiltFilter()
  assert.equal(f.push([4, 21], 0, o), 'sampling')
  assert.equal(f.push([19, 21], 25, o), 'shake')
  assert.equal(f.zero, null)
  f.push([0, 0], 60, o)
  f.push([0, 0], 85, o)
  f.push([0, 0], 120, o)
  assert.equal(f.push([0, 0], 630, o), 'sampling')
  assert.equal(f.progress, 0)
})
test('steady hands, response and recenter at 20, 30, 60 and 120 Hz', () => {
  for (const hz of [20, 30, 60, 120]) {
    const f = new TiltFilter()
    calibrate(f)
    for (let i = 1; i <= hz; i++) {
      f.push([7 + 2 * Math.cos(i), 32], 500 + (i * 1000) / hz, o)
      close(steering(f.roll, o), 0)
    }
    const init = f.roll
    for (let i = 1; i <= hz / 5; i++) f.push([f.zero[0] + 30, 32], 1500 + (i * 1000) / hz, o)
    close(f.roll, 30 + (init - 30) * Math.exp(-200 / o.smoothing))
    assert.ok(steering(f.roll, o) > 0.9)
    for (let i = 1; i <= hz / 5; i++) f.push(f.zero, 1700 + (i * 1000) / hz, o)
    close(steering(f.roll, o), 0)
  }
})
test('tilt goes through edge force and speed-dependent steering limit', () => {
  const c = new Course({ id: 0, seed: 3119, zone: 0, length: 2200, weather: 0, time: 1 }, 'race')
  const turn = (speed, roll) => {
    const p = athlete(c)
    p.vs = speed
    for (let i = 0; i < 24; i++) step(c, p, { steer: steering(roll, o) }, false, () => {}, STEP)
    return p
  }
  const fast = turn(28, 31),
    slow = turn(7, 31)
  assert.ok(fast.edge > 0 && slow.edge > fast.edge)
  assert.ok(fast.vx > 0 && turn(28, -31).vx < 0)
  close(turn(28, 2).x, turn(28, 0).x)
})
test('optional pitch, manual override and midair spin / flip', async () => {
  global.window = { screen: { orientation: { angle: 0 } } }
  global.document = { hidden: false }
  const cfg = { ...o },
    controller = new AbortController()
  const m = motion(cfg, controller.signal, () => assert.fail('unexpected fallback'))
  await m.begin(true)
  const read = (air, k = { steer: 0 }) => {
    m.apply(k, air)
    return k
  }
  const t = performance.now()
  for (let i = 0; i < 30; i++) m.tick(t + 20 * i)
  assert.ok(m.ready)
  m.simulated[0] = 32
  m.simulated[1] = -20
  m.tick(t + 1000)
  assert.equal(read(false).tuck, undefined)
  assert.equal(read(true).tuck, undefined)
  assert.equal(read(true).steer, 1)
  cfg.pitchControl = true
  assert.ok(read(false).tuck)
  assert.equal(read(false, { steer: 0, brake: true }).tuck, undefined)
  cfg.airSpin = false
  cfg.airFlip = true
  m.simulated[1] = 20
  m.tick(t + 1400)
  assert.ok(read(true).brake)
  assert.equal(read(true).steer, 0)
  controller.abort()
  assert.equal(m.ready, false)
  assert.equal(read(false).steer, 0)
})
test('tilt and simultaneous pointer holds reach the same physics step', async () => {
  const { controls, keys } = require('./dist/client/extreme-skiing/controls.js')
  global.window = Object.assign(new EventTarget(), { screen: { orientation: { angle: 0 } } })
  global.document = Object.assign(new EventTarget(), { hidden: false })
  const controller = new AbortController(),
    cfg = { ...o, keys }
  const m = motion(cfg, controller.signal, () => assert.fail())
  const el = Object.assign(new EventTarget(), {
    querySelector: () => new EventTarget(),
    closest: () => ({ dataset: { hold: action } }),
    setPointerCapture: () => {},
  })
  let action,
    air = false
  const input = controls(el, controller.signal, cfg, {
    motion: m,
    active: () => true,
    air: () => air,
    suspend: () => {},
  })
  function hold(id, name) {
    action = name
    el.dispatchEvent(Object.assign(new Event(name ? 'pointerdown' : 'pointerup'), { pointerId: id }))
  }
  await m.begin(true)
  const t = performance.now()
  for (let i = 0; i < 30; i++) m.tick(t + 20 * i)
  m.simulated[0] = 24
  m.tick(t + 900)
  hold(4, 'tuck')
  hold(8, 'jump')
  const k = input.read()
  assert.ok(k.steer > 0.6 && k.tuck && k.jump)
  hold(8)
  assert.ok(input.read().release)
  assert.ok(!input.read().release)
  hold(4)
  air = true
  hold(7, 'grab')
  const trick = input.read()
  assert.ok(trick.steer > 0.6 && trick.grab && !trick.tuck)
  hold(7)
  air = false
  hold(3, 'brake')
  hold(5, 'sprint')
  const end = input.read()
  assert.ok(end.steer > 0.6 && end.sprint && end.brake)
  controller.abort()
})
