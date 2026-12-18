// Distances increase downhill. World coordinates are (x, height, -s), in metres.
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
export const mix = (a, b, t) => a + (b - a) * t
export const wave = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
export function random(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
const { sin, cos, abs, max, min } = Math
export const mountains = ['阳光雪场', '松林秘境', '冰川峡谷', '云端之巅', '风暴雪山', '极光世界']
export const weathers = ['晴朗', '阴天', '小雪', '大雪', '暴风雪', '山雾', '强风']
export const times = ['清晨', '正午', '黄昏', '夜晚', '极光']
export const modes = {
  race: '高山速降',
  gate: '旗门挑战',
  park: '特技公园',
  escape: '雪崩逃生',
  endless: '无尽滑雪',
  roam: '自由探索',
  quiz: '知识滑雪',
}
export const pickups = [
  '雪花',
  '能量水晶',
  '疾风板',
  '防护气泡',
  '磁力',
  '超级跳跃',
  '时间沙漏',
  '幸运雪花',
  '宝箱',
]
export const landmarks = ['云杉林', '冰瀑', '山间木屋', '冰晶洞', '峡谷栈桥', '观景台', '缆车站', '雪兔坡']
export const STEP = 1 / 120
export class Course {
  constructor(level, mode, variant = 0) {
    Object.assign(this, level, { mode, variant })
    this.end = mode === 'endless' ? Infinity : this.length
    const rnd = random(this.seed)
    this.phase = rnd() * 6
    this.pattern = Array.from({ length: 17 }, () => [rnd() * 2 - 1, rnd() * 2 - 1])
    this.cache = new Map()
    this.wide = mode === 'roam'
    this.park = mode === 'park'
    this.quiz = mode === 'quiz'
    this.lines = this.gates()
    this.steep = [0.247, 0.267, 0.29, 0.352, 0.31, 0.33][this.zone]
  }
  theme(s) {
    return this.mode === 'endless' ? (this.zone + Math.floor(max(0, s) / 750)) % 6 : this.zone
  }
  // Non-periodic within one descent. Blend knots with zero derivative at both ends.
  knot(s, i) {
    const t = s / 138 + 34,
      n = Math.floor(t)
    return mix(this.pattern[n % 17][i], this.pattern[(n + 1) % 17][i], wave(0, 1, t - n))
  }
  center(s) {
    const f = this.phase,
      k = this.quiz ? 0.32 : this.park ? 0.55 : 1
    return (
      k *
      wave(12, 135, s) *
      ((12 + this.zone * 1.4) * sin(s / 65 + f) +
        6 * cos(s / 39 - f) +
        this.knot(s, 0) * 16 +
        (this.mode === 'endless' ? wave(200, 4000, s) * 9 * sin(s / 31) : 0))
    )
  }
  width(s) {
    return (
      (this.wide ? 35 : this.quiz ? 22 : 16 - this.zone * 0.6) +
      3 * sin(s / 110 + this.phase) +
      2 * this.knot(s, 1) +
      6 * (1 - wave(30, 155, s)) +
      (Number.isFinite(this.end) ? 6 * wave(this.end - 120, this.end, s) : 0)
    )
  }
  base(s) {
    const d = clamp(s, 0, this.end),
      p = this.phase
    return (
      -d * this.steep +
      3.1 * sin(d / 34 + p) +
      1.7 * sin(d / 19 - p) +
      0.48 * sin(d / 9 + p) +
      this.knot(d, 1) * 4 +
      (Number.isFinite(this.end) ? (this.steep * max(0, d - this.end + 55) ** 2) / 110 : 0)
    )
  }
  // A raised island splits a groomed piste into two lines; use the outer shoulder for powder.
  split(s) {
    return !this.quiz && !this.park && s < this.end - 110
      ? wave(280, 332, s % 640) * wave(440, 380, s % 640)
      : 0
  }
  ramp(s) {
    const interval = this.park ? 98 : 211 + (this.id % 4) * 13
    const i = Math.round((s - 102) / interval),
      lip = 102 + interval * i
    if (i < 0 || lip > this.end - 80 || this.quiz || this.split(lip) > 0.1) return null
    const side = i % 3 === 0 ? 0 : sin(i * 7 + this.phase) * 6
    return {
      lip,
      side,
      size: this.park ? (i % 3 === 1 ? 6.6 : 4) : 3 + (this.mode === 'endless' ? min(2, i * 0.15) : 0),
    }
  }
  row(s) {
    return {
      s,
      c: this.center(s),
      b: this.base(s),
      w: this.width(s),
      r: this.ramp(s),
      fork: this.split(s),
      pipe: this.park ? wave(18, 45, s % 392) * wave(150, 120, s % 392) : 0,
    }
  }
  surface(row, u) {
    const { s, w, b, r, fork, pipe } = row,
      a = abs(u),
      out = max(0, a - w + 2)
    const bank =
      out * (0.31 + 0.21 * sin(s / 26 + u / 20) + 0.15 * cos(s / 16 - u / 10)) +
      min(18, out) * 0.08 * sin(s / 4 + u * 0.43)
    const jump = r
      ? r.size * wave(-14, 0, s - r.lip) ** 1.5 * wave(6, 0, s - r.lip) * wave(5.5, 3, abs(u - r.side))
      : 0
    return (
      b +
      bank +
      u * 0.022 * sin(s / 33) +
      0.09 * sin(u * 0.47 + s * 0.16) +
      0.15 * cos(u * 0.26 - s * 0.23) +
      fork * 4 * wave(5, 0, a) +
      pipe * min(6, max(0, a - 4) ** 2 * 0.059) +
      jump
    )
  }
  height(x, s) {
    const row = this.row(s)
    return this.surface(row, x - row.c)
  }
  sample(x, s) {
    const row = this.row(s),
      u = x - row.c,
      h = this.surface(row, u),
      e = 0.12
    const dx = (this.surface(row, u + e) - this.surface(row, u - e)) / (2 * e)
    const ds = (this.height(x, s + e) - this.height(x, s - e)) / (2 * e)
    const ny = 1 / Math.hypot(dx, ds, 1),
      ice = this.ice(s, u),
      soft = abs(u) > row.w - 2
    return {
      x,
      s,
      h,
      dx,
      ds,
      nx: -dx * ny,
      ny,
      ns: -ds * ny,
      slope: Math.acos(ny),
      width: row.w,
      u,
      material: soft ? '粉雪' : ice ? '冰面' : '压雪',
      mu: soft ? 0.135 : ice ? 0.012 : 0.036,
      grip: soft ? 0.74 : ice ? 0.48 : 1,
    }
  }
  ice(s, u) {
    return !this.quiz && (this.theme(s) === 2 ? s % 260 > 114 : s % 595 > 515) && abs(u) < this.width(s) * 0.8
  }
  gateGap(i) {
    return [86, 109, 71][this.variant] - min(24, i * 0.75)
  }
  gates() {
    const list = []
    if (this.mode === 'gate')
      for (let i = 0, s = 65; s < this.end - 35; s += this.gateGap(i++)) {
        list.push({ type: 'gate', s, u: (i % 2 ? 1 : -1) * min([5, 8, 6][this.variant], 2 + i * 0.23), i })
      }
    if (this.quiz)
      for (let i = 0, s = 153; s < this.end - 25; s += 221, i++) list.push({ type: 'answer', s, u: 0, i })
    return list
  }
  objects(n) {
    if (this.cache.has(n)) return this.cache.get(n)
    const rnd = random(this.seed + Math.imul(n, 137831)),
      a = n * 100,
      all = []
    const put = (type, s, u, data = {}) => {
      if (s < this.end - 24 && s > 12) all.push({ s, u, type, ...data })
    }
    for (const g of this.lines) if (g.s >= a && g.s < a + 100) all.push(g)
    if (n >= 0 && !this.quiz) {
      for (let i = 0; i < 8; i++) {
        const s = a + 6 + i * 12
        const u = sin(s / 43 + this.phase) * 3 + (this.split(s) > 0.15 ? 7 : 0)
        put('item', s, u, { item: i === 4 ? 1 + (n % 7) : 0 })
      }
      if (n % 2 === 1 || this.wide)
        put('item', a + 32, (n % 4 < 2 ? -1 : 1) * (this.wide ? 17 : 9), { item: 8, i: n % 8 })
      const count =
        1 + Math.floor(this.zone / 3) + (this.mode === 'endless' ? min(4, Math.floor(a / 800)) : 0)
      for (let j = 0; j < count; j++) {
        const s = a + 20 + ((j + rnd()) * 70) / count,
          r = this.ramp(s)
        if (s < 120 || (r && abs(s - r.lip) < 20) || this.lines.some((g) => abs(g.s - s) < 15)) continue
        const u = (rnd() < 0.5 ? -1 : 1) * (6.3 + rnd() * 4)
        put(rnd() < 0.48 ? 'rock' : 'pine', s, u, { size: 0.85 + rnd() * 0.42 })
      }
      if (this.park && n % 2) put('rail', a + 51, -7)
      if (this.wide) put('land', a + 55, n % 2 ? -12 : 12, { i: n % 8 })
      if (this.theme(a) === 2 && n % 4 === 2) put('boulder', a + 38, 7)
    }
    all.sort((a, b) => a.s - b.s)
    this.cache.set(n, all)
    if (this.cache.size > 32) this.cache.delete(this.cache.keys().next().value)
    return all
  }
}
