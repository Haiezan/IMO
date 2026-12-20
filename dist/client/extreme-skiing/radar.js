import { clamp } from './course.js'
import { standings } from './online.js?v=20261220-radar1'
import { tags } from './duel.js'

const colors = ['#ffad46', '#42ecff', '#e1a4ff', '#8ff591', '#ff8496', '#fff064', '#97acff', '#43ebbd']
export const radarHUD =
  '<button class="sk-radar" data-ski="radar" aria-label="切换附近和全程地图"><canvas width="288" height="308"></canvas><span></span></button>'

export function field(run, room) {
  const racers = room
    ? standings(run, room)
    : [run.p, ...run.rivals].sort((a, b) => (a.finish || Infinity) - (b.finish || Infinity) || b.s - a.s)
  return racers.map((p, i) => {
    const me = room ? p.seat === room.me : p === run.p
    const index =
      p.seat != null
        ? room.players.findIndex((q) => q.seat === p.seat)
        : me
          ? 0
          : (room?.players.length ?? 1) + run.rivals.indexOf(p)
    const name = p.name || (me ? run.duel?.me || '我' : tags[index - 1] || 'AI ' + index)
    const rank = p.finish
      ? racers.findIndex((q) => Math.round(q.finish * 1000) === Math.round(p.finish * 1000)) + 1
      : i + 1
    const gap = Math.max(0, racers[0].s - p.s)
    const tenths = Math.round(p.finish * 10)
    const label = p.out
      ? '退赛'
      : p.finish
        ? Math.floor(tenths / 600) + ':' + ((tenths % 600) / 10).toFixed(1).padStart(4, '0')
        : p.paused
          ? '暂离'
          : !i
            ? '领滑'
            : gap < 0.5
              ? '并行'
              : '−' + Math.round(gap) + 'm'
    return { p, rank, me, name, label, color: colors[index] }
  })
}

// Displace overlapping number badges, leaving a hairline to their true positions.
function badge(x, y, placed) {
  for (let r = 0; r < 132; r += 18) {
    for (let k = 0; k <= r; k++) {
      const a = (k * 2 * Math.PI) / (r + 1)
      const u = x + Math.cos(a) * r,
        v = y + Math.sin(a) * r
      if (
        u >= 8 &&
        u <= 136 &&
        v >= 9 &&
        v <= 145 &&
        placed.every((m) => (m.u - u) ** 2 + (m.v - v) ** 2 >= 289)
      )
        return { u, v }
    }
  }
  return { u: x, v: y }
}

function draw(ctx, run, list, full) {
  const { c, p } = run
  const span = full ? c.end : Math.min(155, c.end)
  const start = full ? 0 : clamp(p.s - 40, 0, c.end - span)
  const y = (s) => 142 - clamp((s - start) / span, 0, 1) * 130
  const rows = []
  let lo = Infinity,
    hi = -Infinity
  const count = full ? 180 : 84
  for (let i = 0; i <= count; i++) {
    const s = start + (span * i) / count,
      mid = c.center(s),
      w = c.width(s)
    rows.push({ mid, y: y(s), w, split: c.split(s) })
    lo = Math.min(lo, mid - w)
    hi = Math.max(hi, mid + w)
  }
  const scale = Math.min(3.6, (full ? 76 : 119) / (hi - lo))
  const x = (v) => 72 + (v - (lo + hi) * 0.5) * scale
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  ctx.clearRect(0, 0, 144, 154)
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (let i = 12; i < 144; i += 24) {
    ctx.moveTo(i, 0)
    ctx.lineTo(i, 154)
    ctx.moveTo(0, i)
    ctx.lineTo(144, i)
  }
  ctx.strokeStyle = '#d7faff18'
  ctx.lineWidth = 0.7
  ctx.stroke()
  function strip(width, fill, stroke) {
    ctx.beginPath()
    for (const row of rows) ctx.lineTo(x(row.mid - width(row)), row.y)
    for (let i = rows.length - 1; i >= 0; i--) ctx.lineTo(x(rows[i].mid + width(rows[i])), rows[i].y)
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
    ctx.strokeStyle = stroke
    ctx.lineWidth = 1.25
    ctx.stroke()
  }
  strip((r) => r.w, '#61bef085', '#c4f5ff')
  strip((r) => r.split * 3.8, '#17557a', '#f2fcff72')
  if (start + span >= c.end) {
    const last = rows.at(-1)
    const w = (last.w * scale) / 6
    for (let i = 0; i < 12; i++)
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 ? '#0d3357' : '#fff'
        ctx.fillRect(x(last.mid) + (i - 6) * w, 9 + j * 3, w, 3)
      }
  }
  const placed = []
  for (const row of [...list].sort((a, b) => Number(b.me) - Number(a.me) || a.p.x - b.p.x)) {
    const { p: q } = row
    if (q.out) continue
    const edge = q.s < start ? -1 : q.s > start + span && !full ? 1 : 0
    const px = clamp(x(edge ? c.center(clamp(q.s, start, start + span)) : q.x), 9, 135),
      py = y(q.s)
    const pos = badge(px, py, placed)
    placed.push({ ...row, ...pos, edge })
    ctx.strokeStyle = '#072d4e'
    ctx.beginPath()
    ctx.moveTo(px, py)
    ctx.lineTo(pos.u, pos.v)
    ctx.stroke()
    ctx.fillStyle = row.color
    ctx.fillRect(px - 1.5, py - 1.5, 3, 3)
  }
  for (const { u, v, me, p: q, color, rank, edge } of placed.reverse()) {
    ctx.save()
    ctx.translate(u, v)
    ctx.globalAlpha = q.paused ? 0.6 : 1
    ctx.fillStyle = color
    ctx.strokeStyle = me ? '#fff' : '#082b51'
    ctx.lineWidth = me ? 2 : 1.25
    ctx.beginPath()
    if (me || edge) {
      const sign = edge || 1
      ctx.moveTo(0, -11 * sign)
      ctx.lineTo(10, 8 * sign)
      ctx.lineTo(-10, 8 * sign)
      ctx.closePath()
    } else ctx.arc(0, 0, 8, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#082d51'
    ctx.textAlign = 'center'
    ctx.font = 'bold 12px Arial'
    ctx.fillText(rank, 0, edge < 0 ? 2 : me || edge ? 6 : 4)
    ctx.restore()
  }
}

export function updateRadar(get, run, room) {
  const map = get('.sk-radar')
  if (!map) return
  const list = field(run, room)
  const board = get('.sk-order')
  if (!board.childElementCount) {
    board.innerHTML = list.map(() => '<div><i></i><span></span><em></em></div>').join('')
  }
  list.forEach(({ p, rank, name, color, label, me }, i) => {
    const row = board.children[i]
    const values = [p.out ? '–' : rank, name + (me && room ? ' · 我' : ''), label]
    if (row.dataset.racer !== name) {
      row.dataset.racer = name
      row.style.setProperty('--marker', color)
      row.classList.toggle('mine', me)
    }
    values.forEach((v, j) => {
      if (row.children[j].textContent !== String(v)) row.children[j].textContent = v
    })
  })
  const full = !!run.fullMap
  if (map.getAttribute('aria-pressed') !== String(full)) {
    map.setAttribute('aria-pressed', String(full))
    map.querySelector('span').textContent = full ? '全程  ⤢' : '附近  ⤢'
  }
  draw(map.querySelector('canvas').getContext('2d'), run, list, full)
}
