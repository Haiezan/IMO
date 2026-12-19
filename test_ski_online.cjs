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
