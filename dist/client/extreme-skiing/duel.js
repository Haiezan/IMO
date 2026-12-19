import { STEP } from './course.js'

export const opponents = ['青松 · 稳健型', '闪电 · 速度型', '飞狐 · 冒险型']
export const tags = ['青松', '闪电', '飞狐']

// Keep cumulative crossing times in centiseconds. Recoveries count against
// the current split and cannot re-award a previously crossed checkpoint.
function cross(times, marks, p, penalty) {
  const line = marks[times.length]
  if (!(p.s >= line)) return
  const fraction = Math.max(0, Math.min(1, (p.s - line) / Math.max(1e-9, p.s - p.from.s)))
  times.push(Math.round((p.elapsed + penalty - fraction * STEP) * 100))
}
export const segment = (times, i) => times[i] - (times[i - 1] || 0)
export class Duel {
  constructor(length, opponent, first) {
    this.marks = [Math.round(length / 3), Math.round((length * 2) / 3), length]
    this.opponent = opponent
    this.local = opponent < 0
    this.first = first
    this.recording = this.local && !first
    this.me = this.local ? (first ? '蓝队' : '橙队') : '我'
    this.vs = this.local ? '橙队' : tags[opponent]
    this.times = []
    this.other = first?.times || []
    this.index = 0
    this.scores = [0, 0]
    this.points = []
  }
  tick(run, peer) {
    const p = run.p
    cross(this.times, this.marks, p, run.penalty)
    if (!this.local) cross(this.other, this.marks, peer, 0)
    if (this.first) {
      const trace = this.first.trace
      while (trace[this.index + 1]?.[0] <= p.elapsed) this.index++
      const a = trace[this.index],
        b = trace[this.index + 1]
      const f = b && b[3] >= a[3] ? Math.max(0, (p.elapsed - a[0]) / (b[0] - a[0])) : 0
      this.gap = p.s - (f ? a[3] + (b[3] - a[3]) * f : a[3])
    } else if (!this.local) this.gap = p.s - peer.s
    this.score(run)
  }
  score(run) {
    while (this.points.length < Math.min(this.times.length, this.other.length)) {
      const i = this.points.length
      const delta = segment(this.other, i) - segment(this.times, i)
      this.points.push(Math.sign(delta))
      if (delta) this.scores[delta > 0 ? 0 : 1]++
      run.message(
        '第 ' +
          (i + 1) +
          ' 段 · ' +
          (delta
            ? (delta > 0 ? this.me : this.vs) + '胜 ' + (Math.abs(delta) / 100).toFixed(2) + ' 秒'
            : '平分'),
        2.2,
      )
      run.sound(delta > 0 ? 'coin' : 'gate')
    }
  }
  // If the selected rival is behind at the finish, advance an isolated copy
  // with the same controller and physics. Never change career ranks or times.
  settle(run, advance) {
    if (!run.won || this.local || this.other.length === 3) return
    const field = run.rivals.map((o) => ({ ...o, from: {}, contact: o.contact && { ...o.contact } }))
    const peer = field[this.opponent]
    for (let n = 0; n < 360 / STEP && !peer.finish; n++) {
      advance(field)
      cross(this.other, this.marks, peer, 0)
    }
    this.score(run)
  }
  get verdict() {
    if (this.times.length !== 3) return '未完赛'
    if (this.recording) return '橙队已完赛'
    if (this.points.length !== 3) return '对手未完赛'
    const [a, b] = this.scores
    return a === b ? '双方战平' : (a > b ? this.me : this.vs) + '获胜'
  }
  status(p) {
    if (this.recording) return '橙队 · 记录轨迹'
    const d = Math.round(this.gap || 0)
    return (
      this.me +
      ' ' +
      this.scores.join(' : ') +
      ' ' +
      this.vs +
      '　' +
      (d === 0 ? '并行' : (d > 0 ? '领先' : '落后') + Math.abs(d) + ' m')
    )
  }
}
