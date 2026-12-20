import { receiveContacts } from './pack.js?v=20261220-radar1'
import { mix, clamp, STEP, mountains } from './course.js'
import { athlete } from './physics.js?v=20261219-vs1'
import { btn, panel, select, icon } from './panels.js?v=20261219-vs1'

export function lobby(levels, level) {
  return panel(
    '联网对战',
    '<div class="sk-net-hero"><strong>雪山竞速</strong><span>2–8 人 · 同时出发</span></div>' +
      '<p>和同一家庭站的伙伴用不同学生账号登录。至少两名真人，房主可加 AI，合计最多八人。</p>' +
      select(
        'level',
        '赛道',
        levels.map((l) => mountains[l.zone] + ' · ' + l.name),
        level,
      ) +
      btn('create', '创建房间 ' + icon('start'), 'sk-primary') +
      '<div class="sk-code-entry"><input aria-label="房间号" placeholder="输入六位房间号" maxlength="6" inputmode="numeric" autocomplete="off">' +
      btn('join', '加入房间', 'active') +
      '</div>' +
      '<p>前车可挡线，侧碰会弹开。点小地图切换全程。友谊赛按冲线用时排名，计入游戏时长，不发放积分或改写个人纪录。</p>' +
      btn('offline', '单机挑战 · 人机 / 轮流滑行'),
    'home',
    'sk-network',
  )
}

export function roomPanel(r, l) {
  const host = r.host === r.me,
    me = r.players.find((p) => p.seat === r.me)
  const waiting = r.phase === 'waiting',
    count = r.players.length,
    full = count + r.bots
  const slots = r.players.map(
    (p) =>
      '<div class="' +
      (p.seat === r.me ? 'is-me' : '') +
      '"><b>' +
      p.name +
      (p.seat === r.me ? ' · 我' : '') +
      '</b><small>' +
      (p.seat === r.host ? '房主 · ' : '') +
      (p.out
        ? '已离开'
        : p.paused
          ? '暂离'
          : !waiting
            ? p.loaded
              ? '就绪'
              : '加载中'
            : p.ready
              ? '已准备'
              : '待准备') +
      '</small></div>',
  )
  for (let i = 0; i < r.bots; i++) slots.push('<div><b>AI ' + (i + 1) + '</b><small>电脑选手</small></div>')
  return panel(
    waiting ? '等待伙伴' : '准备出发',
    '<div class="sk-net-hero"><span>房间号</span><strong data-room>' +
      r.code +
      '</strong><span>' +
      full +
      ' / 8</span></div>' +
      '<p>' +
      mountains[l.zone] +
      ' · ' +
      l.name +
      '　' +
      l.length +
      ' m</p><div class="sk-seats">' +
      slots.join('') +
      '</div>' +
      (waiting && host
        ? '<div class="sk-bots">' +
          (r.bots ? btn('lessAI', '−', '') : '<span></span>') +
          ' AI 选手 × ' +
          r.bots +
          (full < 8 && r.bots < 6 ? btn('moreAI', '＋') : '<span></span>') +
          '</div>'
        : '') +
      (waiting
        ? btn('ready', me.ready ? '取消准备' : '准备', me.ready ? '' : 'sk-primary') +
          (host && count >= 2 && r.players.every((p) => p.ready && !p.paused)
            ? btn('launch', '全员出发', 'sk-primary')
            : '<p>' +
              (count < 2
                ? '把房间号告诉伙伴，等待第二位真人加入。'
                : host
                  ? '全员准备后，房主可以发令。'
                  : '等待房主发令。') +
              '</p>')
        : '<p>等待所有设备加载雪道…</p>') +
      btn('home', '退出房间'),
    'home',
    'sk-network',
  )
}

const lane = (i, n) => (i - (n - 1) / 2) * 1.72
export const transmit = (p) =>
  [
    p.s,
    p.x,
    Math.max(0, p.y - p.g.h),
    p.edge,
    p.steer,
    p.tuck,
    p.spin,
    p.flip,
    p.fall,
    p.fallLength,
    p.tumble?.side || 0,
    p.vs,
    +!!p.tumble?.roll,
    p.vx,
  ].map((v) => Math.round(v * 1000) / 1000)

export function buildField(run, r) {
  const n = r.players.length + r.bots
  const racers = r.players.map((p, i) =>
    Object.assign(athlete(run.c, lane(i, n)), { name: p.name, seat: p.seat }),
  )
  const local = racers.find((p) => p.seat === r.me)
  Object.assign(run.p, local)
  Object.assign(run.old, local)
  run.peers = racers.filter((p) => p !== local)
  run.rivals = Array.from({ length: r.bots }, (_, i) =>
    Object.assign(athlete(run.c, lane(r.players.length + i, n)), { name: 'AI ' + (i + 1) }),
  )
  run.aiSteps = 0
}

// All clients run the same seeded AI field at the server race time. Human
// positions never enter the AI integration or change another player's inputs.
export function advanceBots(run, seconds) {
  if (!run.rivals.length || run.rivals.every((o) => o.finish)) return
  const until = Math.min(Math.floor(seconds / STEP), run.aiSteps + 240)
  while (run.aiSteps < until) {
    run.advanceField(run.rivals)
    run.aiSteps++
  }
}

export function receiveField(run, r, now, latency = 0, active = true) {
  receiveContacts(run, r, active)
  for (const o of run.peers) {
    const p = r.players.find((p) => p.seat === o.seat)
    o.out = p.out
    o.finish = p.finish
    o.paused = p.paused
    if (!p.frame) continue
    o.source = transmit(o)
    o.target = p.frame
    o.age = p.age + latency * 2
    o.stamp = now
  }
}
export function interpolatePeers(run, now) {
  for (const p of run.peers) {
    if (!p.target) continue
    p.stale = p.age + (now - p.stamp) / 1000 > 0.55
    const b = p.target,
      a = p.source
    const f = b[0] < a[0] - 5 ? 1 : clamp((now - p.stamp) / 145, 0, 1)
    const val = (i) => mix(a[i], b[i], f)
    // Continue at the last velocity while blending corrections. Stop
    // extrapolating after a short gap so stale peers cannot coast forever.
    const dt = clamp((now - p.stamp) / 1000, 0, 0.24)
    const lead = p.paused || p.finish || p.out ? 0 : Math.min(0.32, dt + p.age)
    p.s = Math.min(run.c.end, mix(a[0] + a[11] * dt, b[0] + b[11] * lead, f))
    p.x = mix(a[1] + a[13] * dt, b[1] + b[13] * lead, f)
    p.vx = val(13)
    p.g = run.c.sample(p.x, p.s)
    p.y = p.g.h + val(2)
    p.air = val(2) > 0.04 ? 1 : 0
    p.pitch = Math.atan(p.g.ds)
    p.edge = val(3)
    p.steer = val(4)
    p.tuck = val(5)
    p.spin = p.air ? val(6) : 0
    p.flip = p.air ? val(7) : 0
    p.fall = b[8]
    p.fallLength = b[9]
    p.tumble = b[8] ? { side: b[10], power: 0.75, roll: !!b[12] } : null
    p.vs = val(11)
    p.elapsed = now / 1000
  }
}

const millis = (p) => (p.finish ? Math.round(p.finish * 1000) : Infinity)
function finishTime(p) {
  const ms = millis(p)
  return (
    Math.floor(ms / 60000) +
    ':' +
    String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  )
}
export function standings(run, r) {
  return [
    ...r.players.map((p) => ({
      ...p,
      x: p.seat === r.me ? run.p.x : run.peers.find((o) => o.seat === p.seat).x,
      s:
        p.out || p.finish
          ? p.frame?.[0] || 0
          : p.seat === r.me
            ? run.p.s
            : run.peers.find((o) => o.seat === p.seat).s,
    })),
    ...run.rivals,
  ].sort((a, b) => Number(!!a.out) - Number(!!b.out) || millis(a) - millis(b) || (a.finish ? 0 : b.s - a.s))
}
export function status(run, r) {
  const list = standings(run, r),
    i = list.findIndex((p) => p.seat === r.me)
  return (
    '第 ' +
    (i + 1) +
    ' / ' +
    list.length +
    ' 名　' +
    (i ? '领滑 ' + list[0].name : '领先 ' + Math.max(0, Math.round(run.p.s - list[1].s)) + ' m')
  )
}
export function results(run, r) {
  const done = r.phase === 'results'
  const ordered = standings(run, r)
  return panel(
    done ? '比赛结束' : '已冲线 · 实时排名',
    '<div class="sk-rounds">' +
      ordered
        .map(
          (p, i) =>
            '<div><b>' +
            (p.finish ? ordered.findIndex((q) => millis(p) === millis(q)) + 1 : p.out ? '—' : i + 1) +
            '</b><b class="' +
            (p.seat === r.me ? 'best' : '') +
            '">' +
            p.name +
            (p.seat === r.me ? ' · 我' : '') +
            '</b><span>' +
            (p.finish
              ? finishTime(p)
              : p.out
                ? '已退赛'
                : done
                  ? '未冲线'
                  : p.paused
                    ? '暂离'
                    : Math.floor(p.s) + ' m') +
            '</span></div>',
        )
        .join('') +
      '</div><p>房间 ' +
      r.code +
      ' · 友谊赛不计个人纪录</p>' +
      btn('duel', '返回对战大厅', 'sk-primary'),
    'home',
    'sk-network',
  )
}

// A single outstanding request per tab prevents stale position packets from
// overtaking readiness changes or a finish. No per-frame requests.
export function channel(api, accept, fail) {
  let stopped = false,
    timer,
    chain = Promise.resolve(),
    code = '',
    last = performance.now()
  function send(cmd, data = {}) {
    const task = chain.then(async () => {
      if (stopped) return
      const before = performance.now()
      const res = await api('room', { cmd, code, ...data })
      code = res.code
      if (stopped) {
        leave()
        return
      }
      last = performance.now()
      accept(res, Math.min(0.35, (last - before) / 2000))
    })
    chain = task.catch(() => {})
    return task
  }
  function poll(get) {
    const tick = async () => {
      if (stopped) return
      const data = get()
      if (!data) return
      try {
        await send(data.cmd, data)
      } catch (e) {
        if (!stopped) fail(e, performance.now() - last > 6000)
      }
      if (!stopped) timer = setTimeout(tick, data.delay)
    }
    timer = setTimeout(tick, 100)
  }
  function leave() {
    if (code) api('room', { cmd: 'leave', code }).catch(() => {})
    code = ''
  }
  function close() {
    stopped = true
    clearTimeout(timer)
    leave()
  }
  return { send, poll, close }
}
