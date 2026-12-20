const test = require('node:test')
const assert = require('node:assert/strict')
const { Course } = require('./dist/client/extreme-skiing/course.js')
const { Run } = require('./dist/client/extreme-skiing/run.js')
const net = require('./dist/client/extreme-skiing/online.js')
function setup(me, bots = 0) {
  const r = { me, bots, players: [0, 1].map((seat) => ({ seat, name: 'P' + seat })), phase: 'race' }
  const run = new Run(
    new Course({ id: 0, seed: 3119, zone: 0, length: 2200, weather: 0, time: 1 }, 'race'),
    true,
    () => {},
    0,
  )
  net.buildField(run, r)
  return { run, r }
}
test('same millisecond at finish stays tied in all views despite interpolated positions', () => {
  for (const me of [0, 1]) {
    const { run, r } = setup(me)
    run.p.s = 2200.25
    run.peers[0].s = 2199.5
    r.players.forEach((p) => {
      p.finish = 100.015
      p.frame = [2200 + p.seat / 10]
    })
    r.phase = 'results'
    assert.deepEqual(
      net.standings(run, r).map((p) => p.seat),
      [0, 1],
    )
    const html = net.results(run, r)
    assert.equal(html.match(/<div><b>1<\/b>/g).length, 2)
    assert.match(html, /1:40\.015/)
  }
})
test('AI uses common grid and elapsed time independent of local input, including six bots', () => {
  const a = setup(0, 6),
    b = setup(1, 6)
  assert.equal(new Set([a.run.p, ...a.run.peers, ...a.run.rivals].map((p) => p.x)).size, 8)
  for (let i = 1; i <= 600; i++) {
    a.run.update({ steer: 1 })
    net.advanceBots(a.run, i / 30)
    if (i % 4 === 0) net.advanceBots(b.run, i / 30)
  }
  assert.deepEqual(a.run.rivals, b.run.rivals)
  assert.ok(a.run.rivals.every((p) => p.s > 100))
})
test('remote fall and paused position survive serialization, prediction stops when stale', () => {
  const a = setup(0),
    b = setup(1)
  Object.assign(a.run.p, { vs: 12, s: 25, fall: 1.2, fallLength: 2, tumble: { side: -1, roll: true } })
  const frame = net.transmit(a.run.p)
  Object.assign(b.r.players[0], { frame, age: 0 })
  net.receiveField(b.run, b.r, 100)
  net.interpolatePeers(b.run, 1000)
  const p = b.run.peers[0]
  assert.ok(p.s > 25 && p.s < 29)
  assert.equal(p.tumble.side, -1)
  const pos = p.s
  net.interpolatePeers(b.run, 5000)
  assert.equal(p.s, pos)
  b.r.players[0].paused = true
  net.receiveField(b.run, b.r, 5000)
  net.interpolatePeers(b.run, 5200)
  assert.equal(p.s, 25)
})
const { field } = require('./dist/client/extreme-skiing/radar.js')
const { raceTraffic } = require('./dist/client/extreme-skiing/pack.js')

test('leaderboard tracks overtakes, stable colors, pauses and retirements', () => {
  const { run, r } = setup(0, 6)
  const view = () => field(run, r)
  const initial = view()
  assert.equal(new Set(initial.map((row) => row.color)).size, 8)
  run.peers[0].s = 20
  assert.equal(view()[0].name, 'P1')
  assert.equal(view()[0].color, initial[1].color)
  assert.equal(view().find((row) => row.me).label, '−20m')
  r.players[1].paused = true
  assert.equal(view()[0].label, '暂离')
  r.players[1].out = true
  assert.equal(view().at(-1).label, '退赛')
  assert.equal(view()[0].me, true)
})

test('both clients receive opposite impulses exactly once, never on pause or stale replay', () => {
  const event = { a: 0, b: 1, power: 0.5, at: 5, side: -1, rear: null, id: 10 }
  for (const me of [0, 1]) {
    const { run, r } = setup(me)
    Object.assign(r, { clockTime: 5.15, contacts: [event] })
    const p = run.p
    Object.assign(p, { vs: 20, elapsed: 5 })
    net.receiveField(run, r, 0)
    assert.equal(Math.sign(p.vx), me ? 1 : -1)
    assert.equal(p.collision.role, 'side')
    assert.ok(p.vs < 20)
    const vs = p.vs
    p.elapsed += 1
    net.receiveField(run, r, 1000)
    r.contacts = [{ ...event, id: 11 }]
    net.receiveField(run, r, 1100, 0, false)
    net.receiveField(run, r, 1150)
    r.clockTime = 6
    r.contacts = [{ ...event, id: 12 }]
    net.receiveField(run, r, 1200)
    assert.equal(p.vs, vs)
  }
})

test('leader blocks closing line but can be passed on the side, above, or when inactive', () => {
  const { run } = setup(0),
    p = run.p,
    q = run.peers[0]
  Object.assign(p, { s: 12, vs: 25, elapsed: 4 })
  Object.assign(q, { target: [], x: p.x, s: 13.3, vs: 10 })
  raceTraffic(run)
  assert.ok(p.vs <= 10)
  assert.equal(p.s, 12)
  assert.notEqual(p.vx, 0)
  for (const change of [
    { paused: true },
    { stale: true },
    { out: true },
    { fall: 1 },
    { finish: 5 },
    { x: p.x + 1.3 },
    { y: q.g.h + 2 },
  ]) {
    const original = { ...q }
    p.vs = 25
    Object.assign(q, change)
    raceTraffic(run)
    assert.equal(p.vs, 25)
    Object.assign(q, original)
  }
})

test('hard rear impact drops the chaser, shield absorbs it and leader stays upright', () => {
  for (const me of [0, 1]) {
    for (const shield of [0, 1]) {
      const { run, r } = setup(me)
      Object.assign(run.p, { vs: 20, elapsed: 2, shield })
      r.clockTime = 2
      r.contacts = [{ a: 0, b: 1, side: 1, rear: 1, id: 1, at: 1.9, power: 1 }]
      net.receiveField(run, r, 2000)
      assert.equal(run.p.shield, 0)
      assert.equal(run.p.crashes, me && !shield ? 1 : 0)
      if (shield) assert.equal(run.p.vs, 20)
      if (run.p.fall) {
        assert.ok(run.p.tumble.roll)
        for (let i = 0; i < 300; i++) run.update({})
        assert.equal(run.p.fall, 0)
      }
    }
  }
})
