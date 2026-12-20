import { clamp, STEP, landmarks, pickups } from './course.js'
import { athlete, reset, speed, step } from './physics.js?v=20261219-vs1'
import { solid, strike } from './collision.js?v=20261219-vs1'
import { raceTraffic } from './pack.js?v=20261220-radar1'
import { Duel } from './duel.js'
const silent = () => {}
const { min, max, abs, round, sin } = Math
export const grades = ['摔倒', '落地不稳', '平稳落地', '优秀落地', '完美落地']
export function driver(c, p, i, field) {
  const lead = 10 + p.vs * 0.56,
    s = p.s + lead,
    style = i % 5
  let u = sin(s / 127 + i * 2.7) * (style === 2 ? 6 : 3.4)
  if (c.split(s) > 0.05) u = i % 2 ? 7 : -7
  const r = c.ramp(s)
  if (r && abs(r.lip - s) < 20) u = style === 3 ? r.side : Math.sign(u) * 6
  for (const other of field)
    if (other !== p && other.s > p.s && other.s - p.s < 8 && abs(p.x - other.x) < 1.4)
      u += other.x > p.x ? -2 : 2
  for (const obj of c.objects(Math.floor(s / 100))) {
    if (['pine', 'rock'].includes(obj.type) && abs(obj.s - s) < 14 && abs(obj.u - u) < 4)
      u -= Math.sign(obj.u) * 3
  }
  const angle = Math.atan2(c.center(s) + u - p.x, lead)
  const mistake = sin(p.s * 0.084 + i) > 0.965 && sin(p.s * 0.021 + i) > 0.75
  return {
    steer: p.air ? 0 : clamp((angle - p.edge * 0.27) * 1.45 + (mistake ? 0.61 : 0), -1, 1),
    tuck:
      !p.air &&
      abs(angle) < [0.21, 0.54, 0.49, 0.33, 0.37][style] &&
      sin(0.4 * p.elapsed + i) < 0.33 + c.zone * 0.11,
    jump: style === 2 && r && r.lip - p.s < 9 && r.lip - p.s > 1,
    sprint: style !== 0 && abs(angle) < 0.14,
  }
}
export class Run {
  constructor(c, assist, sound, count = 5, board = false, match = null) {
    this.c = c
    this.assist = assist
    this.sound = sound
    this.p = athlete(c)
    this.p.board = board
    this.duel = match && c.mode === 'race' ? new Duel(c.end, match.opponent, match.first) : null
    this.rivals =
      c.mode === 'race'
        ? Array.from({ length: count }, (_, i) => athlete(c, (i % 2 ? -1 : 1) * (2 + Math.floor(i / 2) * 2)))
        : []
    this.stats = {
      distance: 0,
      drop: 0,
      top: 0,
      air: 0,
      height: 0,
      spin: 0,
      tricks: 0,
      style: 0,
      combo: 0,
      hits: 0,
      gates: 0,
      miss: 0,
      correct: 0,
      questions: 0,
      coins: 0,
      score: 0,
      perfect: 0,
      perfectSpin: 0,
      found: 0,
      brakes: 0,
      turns: 0,
      jumps: 0,
    }
    this.combo = this.chain = this.penalty = this.bonus = this.last = this.until = 0
    this.split = []
    this.contacts = new WeakMap()
    this.seen = new Map()
    this.trace = []
    this.front = -92
    this.notice = ''
    this.done = false
    this.won = false
    this.old = { ...this.p }
  }
  get time() {
    return max(0, this.p.elapsed + this.penalty - this.bonus)
  }
  get rank() {
    return 1 + this.rivals.filter((o) => (o.finish ? o.finish < this.p.elapsed : o.s > this.p.s)).length
  }
  get danger() {
    return this.p.s - this.front
  }
  message(text, sec = 1.22) {
    this.notice = text
    this.until = this.p.elapsed + sec
  }
  event = (type, data) => {
    const p = this.p,
      a = this.stats
    this.sound(type, data)
    const name = { pine: '雪松', rock: '岩石', boulder: '滚石', rope: '防护网', racer: '选手' }[data?.type]
    if (type === 'jump') a.jumps++
    if (type === 'hit') {
      this.message(name ? '撞到' + name + ' · 稳住！' : '调整重心，再出发', p.fallLength)
      this.chain = 0
      this.combo = 0
    }
    if (type === 'graze') this.message('擦过' + name + ' · 稳住了', 0.76)
    if (type === 'sprint') this.message('疾风冲刺')
    if (type === 'shield') this.message(name ? '气泡挡住了' + name : '气泡保护')
    if (type !== 'land') return
    const { time, height, quality: q, spin, flip, pose } = data
    a.air = max(a.air, time)
    a.height = max(a.height, height)
    this.chain = q === 4 ? this.chain + 1 : 0
    a.perfect = max(a.perfect, this.chain)
    if (!q) return
    let title = grades[q]
    if (q >= 2 && (spin || flip || pose)) {
      const moves = [
        spin ? spin + '°' : '',
        flip ? (flip > 0 ? '后空翻' : '前空翻') : '',
        pose & 1 ? '抓板' : '',
        pose & 2 ? '交叉' : '',
        pose & 4 ? '展体' : '',
      ].filter(Boolean)
      const key = moves.join(' + ')
      const pts = round(
        ((spin + abs(flip) * 390 + moves.length * 90 + height * 23 + time * 51) * q) /
          3 /
          (1 + (this.seen.get(key) || 0) * 0.32),
      )
      this.seen.set(key, 1 + (this.seen.get(key) || 0))
      a.tricks++
      a.style += pts
      a.spin = max(a.spin, spin)
      if (q === 4) a.perfectSpin = max(a.perfectSpin, spin)
      title = key + '  +' + pts + ' · ' + title
      p.energy = min(100, p.energy + 15)
    }
    if (time > 0.42) this.message(title)
  }
  collect(o, x) {
    const p = this.p,
      a = this.stats,
      c = this.c,
      d = abs(x - o.u)
    if (o.type === 'gate') {
      const pole = abs(d - 3.55) < 0.48 && p.y - p.g.h < 3.26
      if (d < 3.55) {
        this.combo++
        a.gates++
        a.combo = max(a.combo, this.combo)
        p.energy = min(100, p.energy + 8)
        a.score += round((d < 1 ? 160 : 100) * (1 + min(1, this.combo / 10)))
        this.message((d < 1 ? '正中' : '通过') + ' × ' + this.combo)
        if (!pole) this.sound('coin')
      } else {
        a.miss++
        this.combo = 0
        this.penalty += 3
        this.message('漏门  +3 秒')
      }
      if (pole && !p.fall) {
        const side = x > o.u ? 1 : -1
        const power = clamp(p.vs / 29, 0.25, 1)
        p.vs *= 1 - 0.22 * power
        strike(p, 'gate', o.s, c.center(o.s) + o.u + side * 3.55, side, power, 'pole', this.event)
        this.message('擦杆 · ' + this.notice)
      }
    } else if (o.type === 'answer') {
      const q = c.questions[o.i % c.questions.length],
        choice = round(x / 8) + 1
      a.questions++
      if (choice === q.correct && abs(x) < 12) {
        a.correct++
        p.boost = 2.6
        this.message('答对了！  +200')
        this.sound('coin')
        a.score += 200
      } else this.message(q.explain, 4)
    } else if (o.type === 'item' && d < (p.magnet ? 9 : 2.05) && p.y - p.g.h < 3.4) {
      const i = o.item
      if (i === 0) a.coins++
      if (i === 1) p.energy = min(100, p.energy + 32)
      if (i === 2) p.boost = 2.4
      if (i === 3) p.shield = 1
      if (i === 4) p.magnet = 9
      if (i === 5) p.spring = 1
      if (i === 6) {
        if (c.mode === 'gate') this.bonus += 2
        else a.coins += 3
      }
      if (i === 7) p.lucky = 10
      if (i === 8) {
        a.found |= 1 << o.i
        a.coins += 9
      }
      if (i) this.message(i === 6 && c.mode !== 'gate' ? '雪花 +3' : pickups[i])
      a.score += p.lucky ? 40 : 20
      this.sound('coin')
    } else if (o.type === 'land' && d < 5) {
      a.found |= 1 << o.i
      this.message('发现 · ' + landmarks[o.i])
    } else if (solid(o)) {
      if (p.contact?.s !== o.s) p.energy = min(100, p.energy + 3)
    } else if (o.type === 'rail' && d < 1.1) {
      a.style += 150
      this.message('滑轨平衡  +150')
    }
  }
  advanceField(field) {
    const c = this.c
    for (let i = 0; i < field.length; i++) {
      const o = field[i]
      if (o.finish) continue
      step(c, o, driver(c, o, i, field), false, silent)
      if (o.s >= c.end) o.finish = o.elapsed
    }
  }
  update(k) {
    if (this.done) return
    const { p, c, stats: a } = this
    Object.assign(this.old, p)
    if (c.mode === 'race') raceTraffic(this)
    step(c, p, k, this.assist, this.event)
    if (!this.peers) this.advanceField(this.rivals)
    this.duel?.tick(this, this.rivals[this.duel.opponent])
    a.distance += Math.max(0, p.s - this.old.s)
    a.drop += max(0, this.old.g.h - p.g.h)
    a.top = max(a.top, speed(p) * 3.6)
    if (k.brake && !this.braking && !p.air) a.brakes++
    this.braking = k.brake
    if (abs(p.steer) > 0.6 && !(this.direction * p.steer > 0) && !p.air) {
      a.turns++
      this.direction = p.steer
    }
    const section = Math.floor(p.s / 100)
    for (let n = Math.floor(this.old.s / 100); n <= section; n++)
      for (const o of c.objects(n)) {
        if (this.old.s < o.s && p.s >= o.s && o.s > this.last) this.collect(o, p.g.u)
      }
    a.hits = p.crashes
    this.last = max(this.last, p.s)
    if (Math.floor(p.s / 500) > this.split.length && this.split.length < 100) this.split.push(this.time)
    if (c.mode === 'escape') {
      this.front += STEP * min(30, 12.3 + c.zone * 0.55 + p.elapsed * 0.054)
      if (this.danger < 0) this.done = true
    }
    if (c.mode === 'endless') {
      c.weather = [0, 2, 6, 5, 3, 4][Math.floor(p.s / 750) % 6]
      if (a.hits >= 5) this.done = true
    }
    if (p.s >= c.end) {
      this.done = true
      this.won = true
      this.duel?.settle(this, (field) => this.advanceField(field))
    }
    if (p.elapsed >= 3600) this.done = true
    if (
      this.trace.length < 36000 &&
      (!this.trace.length ||
        this.done ||
        (this.old.fall === 0 && p.fall > 0) ||
        p.elapsed - this.trace.at(-1)[0] >= 0.1)
    )
      this.trace.push([
        p.elapsed,
        p.x,
        p.y,
        p.s,
        p.edge,
        p.steer,
        p.spin,
        p.flip,
        p.air,
        p.tuck,
        p.pose,
        ...(p.collision || p.fall ? [p.collision, p.fall, p.fallLength, p.tumble] : []),
      ])
  }
  recover() {
    reset(this.c, this.p, Math.floor(this.p.s / 250) * 250)
    this.penalty += 4
    this.message('返回检查点  +4 秒')
  }
  report() {
    return Object.fromEntries(
      Object.entries({
        ...this.stats,
        time: this.time,
        elapsed: this.p.elapsed,
        rank: this.rank,
        won: +this.won,
      }).map(([k, v]) => [k, round(v * 100) / 100]),
    )
  }
}
