import { radarHUD, updateRadar } from './radar.js?v=20261220-radar1'
import * as net from './online.js?v=20261220-radar1'
import { Course, modes, mountains, weathers, times, clamp } from './course.js'
import { Clock, speed } from './physics.js?v=20261219-vs1'
import { fallPose } from './fall.js'
import { Run } from './run.js?v=20261220-radar1'
import { view, traceAt } from './view.js?v=20261219-net1'
import { keys, controls, audio } from './controls.js?v=20261219-hit1'
import * as ui from './panels.js?v=20261219-vs1'
import { motion, ranges, tiltDefaults } from './tilt.js'
import { tiltPanel, displayTilt } from './tilt-panel.js'
const { btn, icon, panel, exit, format, esc, select } = ui
const op = 'extreme-skiing'
const tips = {
  race: '下蹲提速，争取第一个冲线',
  gate: '依次穿过旗门，漏门罚时 3 秒',
  park: '起跳后按方向键翻转，Q 抓板，E 交叉',
  escape: '保持速度，逃到山脚安全区',
  endless: '碰撞 5 次结束挑战',
  roam: '寻找宝箱与地标，暂停可搭乘缆车',
  quiz: '滑进正确答案的旗门',
}
const touchDevice = () => navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches
function preferences(p, localMethod) {
  const s = p.settings,
    reduce = matchMedia('(prefers-reduced-motion:reduce)').matches
  const base = {
    quality: navigator.maxTouchPoints ? 1 : 2,
    adaptive: true,
    assist: true,
    ghost: true,
    fov: !reduce,
    shake: !reduce,
    speech: false,
    left: false,
    touch: touchDevice() ? 0 : 3,
    ...tiltDefaults,
    music: 0.3,
    ambient: 0.62,
    sfx: 0.7,
    debug: false,
    board: false,
  }
  for (const k in base)
    if (!(k in ranges) && typeof s[k] === typeof base[k])
      base[k] = typeof base[k] === 'number' ? clamp(s[k], 0, k === 'quality' || k === 'touch' ? 3 : 1) : s[k]
  for (const [k, [, min, max]] of Object.entries(ranges))
    base[k] = Number.isFinite(s[k]) ? clamp(s[k], min, max) : tiltDefaults[k]
  if ([0, 1, 2, 3].includes(localMethod)) base.touch = localMethod
  else if (!touchDevice()) base.touch = 3
  base.keys = { ...keys }
  for (const k in keys)
    if (typeof s.keys?.[k] === 'string' && /^[A-Za-z0-9]{1,22}$/.test(s.keys[k])) base.keys[k] = s.keys[k]
  return base
}
window.mountSki = (box, host) => {
  box.innerHTML =
    '<div class="ski-game"><canvas aria-label="三维滑雪场"></canvas><div class="sk-ui"></div><output></output><pre hidden></pre></div>'
  const el = box.firstChild,
    canvas = el.firstChild,
    uiBox = el.children[1],
    toast = el.querySelector('output'),
    debug = el.querySelector('pre')
  const controller = new AbortController(),
    signal = controller.signal
  const get = (s) => el.querySelector(s)
  let engine,
    profile,
    levels,
    daily,
    study,
    options,
    sound,
    input,
    run,
    level = 0,
    state = '',
    countdown = 0,
    camera = 0
  let match = null
  let variant = 0,
    mode = 'race',
    slot = 0,
    draft,
    pass,
    receipt,
    play = 0,
    cursor = 0,
    frame,
    limit = Infinity,
    pending = false
  const deviceKey = host.key + ':input'
  let method, sensor, tiltFrom, tiltNext, initialTilt
  try {
    const saved = localStorage.getItem(deviceKey)
    if (['0', '1', '2', '3'].includes(saved)) method = Number(saved)
  } catch {}
  let lastLease = 0
  let metric = 'time',
    personal = false,
    weather = 0,
    hour = 1,
    custom = false,
    spoken = -1,
    toastUntil = 0,
    clock = new Clock()
  const api = (action, data = {}) => host.request({ op, action, level, mode, variant, ticket: pass, ...data })
  const key = () => level + ':' + mode + ':' + variant
  const message = (text) => {
    toast.textContent = text
    toastUntil = performance.now() + 3200
  }
  function playing(active) {
    el.dataset.playing = String(active)
    if (active) {
      lastLease = performance.now()
      host.clock()
    } else {
      host.stopClock()
      sound?.tick(null)
      input?.clear()
      if (options?.speech) window.speechSynthesis?.cancel()
    }
  }
  const isLive = () => state === 'play' || state === 'count'
  function show(s, html) {
    state = s
    el.dataset.screen = s
    uiBox.innerHTML = html
  }
  function load(menu = 'home') {
    const l = levels[level]
    engine.load(
      new Course(l, l.mode),
      menu === 'gear' ? draft : profile.outfit,
      options,
      null,
      menu === 'map' ? levels : null,
    )
  }

  let room = null,
    wire = null,
    startAt = 0,
    roomHtml = '',
    awaitLoad = false
  function disconnect() {
    wire?.close()
    room = wire = null
    startAt = 0
    roomHtml = ''
    awaitLoad = false
  }
  function lobby() {
    disconnect()
    playing(false)
    chooseMode('race')
    run = null
    load()
    show('lobby', net.lobby(levels, level))
  }
  function roomElapsed() {
    return room?.phase === 'results' ? room.clockTime : (performance.now() - startAt) / 1000
  }
  function friendlyEnd() {
    playing(false)
    el.classList.remove('boost', 'danger')
    advanceRoom()
    show('podium', net.results(run, room))
  }
  function advanceRoom() {
    if (startAt && run?.peers) {
      net.advanceBots(run, roomElapsed())
      net.interpolatePeers(run, performance.now())
    }
  }
  function acceptRoom(next, latency) {
    if (signal.aborted || !wire) return
    room = next
    level = room.level
    const me = room.players.find((p) => p.seat === room.me)
    if (me.out) {
      home()
      message('已退出对战，请检查游戏时限或网络。')
      return
    }
    if (room.phase === 'waiting' || room.phase === 'loading') {
      if (room.phase === 'loading' && !run) {
        run = new Run(new Course(levels[level], 'race'), options.assist, sound.play, 0)
        net.buildField(run, room)
        camera = 0
        clock = new Clock()
        engine.load(run.c, profile.outfit, options, run)
        input.clear()
        awaitLoad = true
      } else if (room.phase === 'waiting' && run) {
        run = null
        awaitLoad = false
        load()
      }
      const html = net.roomPanel(room, levels[level])
      if (roomHtml !== html) {
        roomHtml = html
        show('room', html)
      }
      return
    }
    if (!run) return
    const now = performance.now()
    net.receiveField(run, room, now, latency, isLive() && !me.paused)
    if (!startAt) {
      startAt = now - (room.clockTime + latency) * 1000
      countdown = Math.max(0, -roomElapsed())
      input.clear()
      playing(true)
      hud()
      if (document.hidden || (options.touch === 2 && !sensor.ready)) pause()
    }
    if (room.phase === 'results') {
      // No more progress packets. Release the membership while retaining
      // the final snapshot on-screen until the player closes the results.
      wire.close()
      // With all humans accounted for, finish the deterministic AI field
      // off-camera. Each tab uses the same course, starting grid and inputs.
      for (let i = 0; i < 300 && run.rivals.some((o) => !o.finish); i++) net.advanceBots(run, 600)
    }
    if (me.finish != null || room.phase === 'results') {
      if (state !== 'podium') friendlyEnd()
      else {
        const html = net.results(run, room)
        if (html !== roomHtml) {
          roomHtml = html
          show('podium', html)
        }
      }
    }
  }
  function roomPacket() {
    if (room.phase === 'results') return null
    if (room.phase === 'waiting') return { cmd: 'poll', delay: 620 }
    if (room.phase === 'loading') {
      return { cmd: awaitLoad ? 'loaded' : 'poll', delay: 180 }
    }
    if (state === 'podium') return { cmd: 'poll', delay: 650 }
    return { cmd: 'sync', frame: net.transmit(run.p), paused: !isLive() && state !== 'crossing', delay: 130 }
  }
  async function enterRoom(cmd) {
    const code = get('.sk-code-entry input').value.trim()
    if (cmd === 'join' && !/^[0-9]{6}$/.test(code)) return message('请输入六位房间号')
    sound.enable()
    disconnect()
    const connection = (wire = net.channel(api, acceptRoom, (e, expired) => {
      if (expired) {
        home()
        message(e.message)
      } else message('正在重新连接雪场…')
    }))
    try {
      await connection.send(cmd, cmd === 'join' ? { code } : {})
      if (wire === connection) connection.poll(roomPacket)
    } catch (e) {
      disconnect()
      throw e
    }
  }

  function home() {
    disconnect()
    match = null
    Object.assign(options, preferences(profile, method))
    if (sensor.simulation && options.debug) options.touch = 2
    if (options.touch !== 2 || (!options.debug && sensor.simulation)) sensor.stop()
    input.clear()
    el.classList.remove('boost', 'danger')
    playing(false)
    run = null
    load()
    show('home', ui.home(profile, levels[level]))
  }
  function openTilt(from, first = false) {
    tiltFrom = from
    initialTilt = first
    tiltNext =
      from === 'resume' ? '继续滑雪' : from === 'lift' ? '返回山顶' : from === 'start' ? '出发' : '保存'
    show('tilt', tiltPanel(options, first, tiltNext))
    displayTilt(get, sensor, options, tiltNext)
  }
  function sensorChange(event, reason) {
    if (signal.aborted) return
    if (event === 'fallback') {
      options.touch = 0
      method = 0
      input.clear()
      if (isLive()) hud()
      else if (state === 'tilt') get('[data-opt=touch]').value = '0'
      else if (state === 'settings') show('settings', ui.settings(options))
    } else if (isLive()) {
      pause()
      openTilt('resume')
    }
    if (state !== 'tilt') message(reason)
  }
  async function saveSettings() {
    const settings = { ...options }
    if (sensor.simulation) settings.touch = method ?? (touchDevice() ? 0 : 3)
    const result = await api('save', {
      outfit: ['gear', 'demo'].includes(state) ? draft : profile.outfit,
      settings,
    })
    if (signal.aborted) return
    profile = result.profile
    if (!sensor.simulation) {
      method = options.touch
      try {
        localStorage.setItem(deviceKey, String(method))
      } catch {}
    }
    if (options.touch !== 2) sensor.stop()
    if (run) run.assist = options.assist
  }
  function openMap() {
    match = null
    playing(false)
    run = null
    load('map')
    show('map', ui.map(profile, levels[level], levels))
  }
  function battle(opponent = 0) {
    chooseMode('race')
    match = { opponent }
    run = null
    load()
    show('duel', ui.duelPanel(levels, level, opponent))
  }
  function choose() {
    const l = levels[level]
    show(
      'modes',
      panel(
        '自由滑雪',
        '<div class="sk-grid">' +
          Object.entries(modes)
            .map(([k, v]) => btn('choose:' + k, icon(k) + v, mode === k ? 'active' : ''))
            .join('') +
          '</div><p>' +
          tips[mode] +
          '</p>' +
          select(
            'level',
            '路线',
            levels.map((a) => mountains[a.zone] + ' · ' + a.name),
            level,
          ) +
          (mode === 'gate' ? select('variant', '旗门', ['初级回转', '大回转', '高速回转'], variant) : '') +
          (['roam', 'endless', 'park'].includes(mode)
            ? select('weather', '天气', weathers, weather) + select('hour', '时段', times, hour)
            : '<p>' + weathers[l.weather] + ' · ' + times[l.time] + '</p>') +
          btn('go', '开始滑雪 ' + icon('start'), 'sk-primary'),
      ),
    )
  }
  async function ranking() {
    const data = await api('rank', { metric, personal })
    if (signal.aborted) return
    show(
      'rank',
      panel(
        '排行榜',
        select(
          'level',
          '雪道',
          levels.map((a) => a.name),
          level,
        ) +
          select('mode', '模式', Object.values(modes), Object.keys(modes).indexOf(mode)) +
          select(
            'metric',
            '成绩',
            ['最快完赛', '最远距离', '最高特技', '综合得分', '知识正确率'],
            ['time', 'distance', 'style', 'score', 'accuracy'].indexOf(metric),
          ) +
          btn('personal', personal ? '个人历史 · 切换到家庭榜' : '家庭榜 · 切换到个人历史') +
          (data.rows
            .map(
              (a, i) =>
                '<p>' +
                (i + 1) +
                '　' +
                a.name +
                '<b style="float:right">' +
                (metric === 'time' ? format(a.value) : a.value) +
                '</b></p>',
            )
            .join('') || '<p>这条雪道还没有成绩。</p>'),
      ),
    )
  }
  function hud() {
    const hold = (a, t) => '<button data-hold="' + a + '">' + t + '</button>'
    const tilt = options.touch === 2 && sensor.ready
    const direction = options.touch === 1 ? hold('stick', '◎') : hold('left', '◀') + hold('right', '▶')
    const speedKeys = hold('brake', '刹车') + hold('tuck', '下蹲')
    const touch =
      options.touch === 3
        ? ''
        : `<div class="sk-touch ${options.left ? 'left' : ''} ${tilt ? 'sk-gravity' : ''}">
      <section>${tilt ? speedKeys : direction}</section>
      <section>${tilt ? hold('grab', '抓板') : speedKeys}${hold('sprint', '冲刺')}${hold('jump', '跳')}</section>
    </div>`
    show(
      countdown > 0 ? 'count' : 'play',
      `<div class="sk-hud">
   <div class="sk-race"><b>${room ? '联网 · ' + room.code : run.duel ? '对战 · 第 ' + Math.min(3, run.duel.times.length + 1) + ' 段' : modes[mode] + '　·　' + levels[level].name}</b><div id="sk-mission"></div><small id="sk-limit"></small><progress max="1"></progress>${run.c.mode === 'race' ? '<section class="sk-order" aria-label="实时排名"></section>' : ''}</div>
   ${run.c.mode === 'race' ? radarHUD : ''}
   <div class="sk-time"></div><div class="sk-tools"><b></b>${tilt ? btn('quickTilt', '校准') : ''}${btn('camera', icon('camera'))}${btn('pause', icon('pause'))}</div>
   <div class="sk-flash"></div><div class="sk-speed"></div><div class="sk-energy"></div>
   ${touch}</div>`,
    )
    refresh()
  }
  function refresh() {
    const p = run.p,
      a = run.stats,
      c = run.c,
      left = Math.ceil(c.end - p.s)
    updateRadar(get, run, room)
    const rank = run.rank
    const status = {
      race:
        '第 ' +
        rank +
        ' / ' +
        (1 + run.rivals.length) +
        ' 名　' +
        (rank === 1 ? '领先 ' : '落后 ') +
        Math.round(Math.abs(p.s - Math.max(...run.rivals.map((o) => o.s)))) +
        ' m',
      gate: '过门 ' + a.gates + '　漏门 ' + a.miss + '　×' + run.combo,
      escape: '雪崩 ' + Math.max(0, Math.round(run.danger)) + ' m · ' + (run.danger < 30 ? '危险' : '安全'),
      park: '特技 ' + a.style + ' 分　' + a.tricks + ' 次',
      roam: '地标 ' + (a.found.toString(2).split('1').length - 1) + '　' + mountains[c.zone],
      endless: '碰撞 ' + a.hits + ' / 5 · ' + mountains[c.theme(p.s)],
      quiz: '正确 ' + a.correct + ' / ' + a.questions,
    }
    if (run.duel)
      get('.sk-race b').textContent = '对战 · 第 ' + Math.min(3, run.duel.times.length + 1) + ' 段'
    get('#sk-mission').textContent = room
      ? net.status(run, room)
      : run.duel
        ? run.duel.status(p)
        : status[mode]
    get('#sk-limit').textContent = limit <= 120 ? '剩余游戏时间 ' + Math.max(0, Math.ceil(limit)) + ' 秒' : ''
    get('progress').value = c.end === Infinity ? (p.s % 750) / 750 : p.s / c.end
    const best = room ? null : profile.best[key()]
    get('.sk-time').innerHTML =
      format(room ? Math.max(0, roomElapsed()) : run.time) +
      '<small>' +
      (Number.isFinite(left) ? Math.max(0, left) + ' m' : '∞') +
      (run.duel
        ? '　段末 ' + Math.max(0, Math.ceil((run.duel.marks[run.duel.times.length] ?? c.end) - p.s)) + ' m'
        : run.split.length
          ? '　分段 ' + format(run.split.at(-1))
          : best != null
            ? '　最佳 ' + best
            : '') +
      '</small>'
    get('.sk-tools b').textContent = '❄ ' + a.coins + '　' + (a.score + a.style + Math.floor(a.distance))
    get('.sk-speed').innerHTML =
      '<strong>' +
      Math.round(speed(p) * 3.6) +
      '</strong> km/h<small>海拔 ' +
      Math.round(3210 + p.y) +
      ' m　·　' +
      Math.round(a.distance) +
      ' m　' +
      p.g.material +
      '</small>'
    get('.sk-energy').innerHTML =
      (p.shield ? '气泡 ' : '') +
      (p.spring ? '超级跳 ' : '') +
      (p.magnet ? '磁力 ' : '') +
      (p.lucky ? '幸运 ' : '') +
      (p.boost ? '疾风冲刺' : p.energy >= 100 ? '冲刺就绪' : '能量 ' + Math.floor(p.energy) + '%') +
      '<progress max="100" value="' +
      (p.boost ? (p.boost * 100) / 3 : p.energy) +
      '"></progress>'
    el.classList.toggle('boost', p.boost > 0)
    el.classList.toggle('danger', mode === 'escape' && run.danger < 37)
    let feedback =
      p.elapsed < run.until
        ? run.notice
        : p.elapsed < 4
          ? room
            ? '同步竞速 · 率先冲线获胜'
            : run.duel
              ? run.duel.recording
                ? '橙队先滑 · 留下挑战轨迹'
                : '三段计时 · 每段快者得一分'
              : tips[mode]
          : ''
    if (options.assist && !feedback) {
      const s = p.s + p.vs * 1.25
      const obs = c
        .objects(Math.floor(s / 100))
        .find(
          (o) =>
            ['pine', 'rock', 'boulder'].includes(o.type) &&
            Math.abs(o.s - s) < 10 &&
            Math.abs(o.u - p.g.u) < 3,
        )
      const turn = c.center(s + 10) - c.center(p.s)
      if (obs) feedback = obs.u > 0 ? '← 左侧避让' : '右侧避让 →'
      else if (Math.abs(turn) > 14) feedback = turn > 0 ? '右弯 ↗' : '↖ 左弯'
    }
    if (c.quiz) {
      const q = c.lines.find((o) => o.s > p.s && o.s - p.s < 151)
      if (q) {
        const item = c.questions[q.i % c.questions.length]
        feedback = item.prompt + '　' + item.choices.join('　│　')
        if (spoken !== q.i && options.speech && window.speechSynthesis) {
          spoken = q.i
          const voice = new SpeechSynthesisUtterance(item.prompt)
          voice.lang = item.lang
          window.speechSynthesis.speak(voice)
        }
      }
    }
    const hit = p.collision,
      recent = hit && p.elapsed - hit.time < (hit.kind === 'hit' ? p.fallLength + 0.23 : 0.76)
    const banner = get('.sk-flash')
    if (recent && countdown <= 0 && !c.quiz) {
      const name = {
        rock: '岩石',
        pine: '雪松',
        boulder: '滚石',
        gate: '旗杆',
        rope: '防护网',
        racer: '选手',
      }[hit.type]
      feedback = {
        hit: p.fall
          ? '撞到' + name + ' · ' + (fallPose(p).phase === '起身' ? '重新站稳' : '稳住！')
          : '重新出发！',
        graze:
          hit.type === 'racer'
            ? { rear: '前方被挡 · 从侧面超越', side: '侧向擦碰 · 稳住！', front: '后方碰撞 · 保持路线' }[
                hit.role
              ]
            : hit.type === 'rope'
              ? '防护网 · 回到雪道'
              : '擦过' + name + ' · 稳住了',
        shield: '气泡挡住了' + name,
        pole: run.notice,
      }[hit.kind]
      banner.dataset.impact = hit.kind
    } else if (banner.dataset.impact) delete banner.dataset.impact
    get('.sk-flash').textContent = countdown > 0 ? Math.ceil(countdown) : feedback
    get('.sk-flash').classList.toggle('count', countdown > 0)
  }
  function pause() {
    if (!isLive()) return
    playing(false)
    show(
      'pause',
      panel(
        '滑行暂停',
        btn('resume', '继续滑雪', 'sk-primary') +
          '<p>' +
          tips[mode] +
          '</p><p>方向键或 WASD 控制，空格蓄力后松开起跳，Shift 冲刺，C 切视角，R 回到检查点。触屏可同时转向和跳跃，空中滑动做动作。</p>' +
          (mode === 'roam' ? btn('lift', '乘缆车回山顶') : '') +
          btn('quickTilt', '操作方式 · 体感校准') +
          btn('orbit', '自由观察') +
          (room ? '<p>仅暂停自己，房间计时和其他选手继续。</p>' : btn('again', '重新开始')) +
          (!room && run.p.elapsed >= 5 ? btn('finish', '结束并结算') : '') +
          btn('home', '放弃并返回') +
          exit,
      ),
    )
  }
  function chooseMode(m) {
    match = null
    mode = m
    variant = 0
    weather = levels[level].weather
    hour = levels[level].time
  }
  function setLimit(clock) {
    limit = clock.remainingSeconds ?? Infinity
  }
  async function resume(lift = false) {
    if (options.touch === 2 && !sensor.ready) return openTilt(lift ? 'lift' : 'resume')
    if (room) {
      const current = wire
      await current.send('sync', { paused: false })
      if (wire !== current || state === 'podium') return
      countdown = Math.max(0, -roomElapsed())
      camera %= 4
      playing(true)
      hud()
      if (document.hidden) pause()
      return
    }
    const result = await api('resume')
    if (signal.aborted) return
    setLimit(result.clock)
    camera = camera % 4
    if (lift) {
      const { reset } = await import('./physics.js?v=20261219-vs1')
      reset(run.c, run.p, 0)
      run.last = 0
      countdown = 2
      camera = 0
    }
    playing(true)
    hud()
    if (document.hidden || (options.touch === 2 && !sensor.ready)) pause()
  }
  async function start() {
    if (options.touch === 2 && !sensor.ready) return openTilt('start')
    sound.enable()
    const res = await api('start')
    if (signal.aborted) return
    const l = levels[level],
      c = new Course(l, mode, variant)
    if (custom && ['roam', 'park', 'endless'].includes(mode)) {
      c.weather = weather
      c.time = hour
    }
    c.questions = res.questions
    pass = res.ticket
    setLimit(res.clock)
    run = new Run(
      c,
      options.assist,
      sound.play,
      options.quality < 2 ? 3 : 5,
      options.board && ['roam', 'endless', 'park'].includes(mode),
      match,
    )
    el.classList.remove('boost', 'danger')
    camera = 0
    spoken = -1
    countdown = 3
    clock = new Clock()
    let trace = match?.first?.trace
    if (!match && options.ghost && mode === 'race')
      try {
        trace = JSON.parse(localStorage.getItem(host.key + key()))
      } catch {}
    engine.load(c, profile.outfit, options, run, null, trace)
    input.clear()
    playing(true)
    hud()
    if (document.hidden || (options.touch === 2 && !sensor.ready)) pause()
  }
  async function finish() {
    if (room) {
      if (limit <= 0 || !run.won) {
        home()
        message('本场比赛已结束')
        return
      }
      if (state !== 'crossing') {
        show('crossing', '<div class="sk-flash">正在确认冲线…</div>')
        input.clear()
        sound.tick(null)
        await wire.send('sync', { frame: net.transmit(run.p) }).catch(() => message('正在重试冲线…'))
      }
      return
    }
    playing(false)
    run.done = true
    el.classList.remove('boost', 'danger')
    const rescued = mode === 'escape' && !run.won && run.danger <= 0
    show(
      'settle',
      '<div class="sk-flash">' + (rescued ? '被雪盖住了，救援队已接你回营！' : '正在记录雪痕…') + '</div>',
    )
    if (run.p.elapsed < 5 && run.stats.distance < 20) {
      home()
      message('本次滑行太短，未计成绩')
      return
    }
    try {
      const result = await api('finish', { stats: run.report() })
      if (signal.aborted) return
      profile = result.profile
      receipt = result.receipt
      if (receipt.record && mode === 'race')
        try {
          localStorage.setItem(host.key + key(), JSON.stringify(run.trace))
        } catch {}
      sound.play('finish')
      if (rescued) await new Promise((resolve) => setTimeout(resolve, 1200))
      if (!signal.aborted) show('result', ui.result(receipt, !run.duel && level < 29, run.duel))
    } catch (e) {
      show('failed', panel('未能保存', '<p>' + esc(e.message) + '</p>' + btn('finish', '重试结算') + exit))
    }
  }
  function gear() {
    load('gear')
    show('gear', ui.gear(profile, draft, slot, options.board))
  }
  async function act(action) {
    if (pending || !action) return
    pending = true
    const [name, param] = action.split(':'),
      v = Number(param)
    try {
      switch (name) {
        case 'radar':
          run.fullMap = !run.fullMap
          updateRadar(get, run, room)
          break
        case 'home':
          options.board = !!profile.settings.board
          home()
          break
        case 'start':
          custom = false
          chooseMode(levels[level].mode)
          await start()
          break
        case 'daily':
          level = daily
          custom = false
          chooseMode(levels[level].mode)
          await start()
          break
        case 'advance':
          level++
          custom = false
          chooseMode(levels[level].mode)
          await start()
          break
        case 'duel':
          lobby()
          break
        case 'create':
        case 'join':
          await enterRoom(name)
          break
        case 'moreAI':
        case 'lessAI':
          await wire.send('bots', { bots: room.bots + (name === 'moreAI' ? 1 : -1) })
          break
        case 'ready':
          sound.enable()
          await wire.send('ready', { ready: !room.players.find((p) => p.seat === room.me).ready })
          break
        case 'launch':
          await wire.send('launch')
          break
        case 'offline':
          battle()
          break
        case 'duelist':
          battle(v)
          break
        case 'handover':
          if (state === 'result' && run.duel?.recording && run.won) {
            match = { opponent: -1, first: { trace: run.trace, times: run.duel.times } }
            await start()
          }
          break
        case 'rematch':
          match = { opponent: -1 }
          await start()
          break
        case 'go':
          custom = true
          await start()
          break
        case 'again':
          await start()
          break
        case 'pause':
          pause()
          break
        case 'resume':
          await resume()
          break
        case 'orbit':
          camera = 4
          show('orbit', btn('pauseMenu', '返回暂停菜单', 'sk-float'))
          break
        case 'pauseMenu':
          state = 'play'
          pause()
          break
        case 'recover':
          if (state === 'play') run.recover()
          break
        case 'camera':
          camera = (camera + 1) % 4
          message(['跟随', '追尾', '全景', '第一人称'][camera])
          break
        case 'lift':
          await resume(true)
          break
        case 'finish':
          await finish()
          break
        case 'replay':
          play = 0
          cursor = 0
          camera = 4
          show('replay', btn('endReplay', '结束回放', 'sk-float'))
          break
        case 'endReplay':
          camera = 0
          show('result', ui.result(receipt, !run.duel && level < 29, run.duel))
          break
        case 'prev':
          level = (Math.floor(level / 5) * 5 + 25) % 30
          openMap()
          break
        case 'next':
          level = (Math.floor(level / 5) * 5 + 5) % 30
          openMap()
          break
        case 'level':
          level = v
          openMap()
          break
        case 'map':
          openMap()
          break
        case 'modes':
          chooseMode('roam')
          choose()
          break
        case 'choose':
          chooseMode(param)
          choose()
          break
        case 'park':
        case 'gate':
        case 'escape':
        case 'quiz':
          chooseMode(name)
          choose()
          break
        case 'settings':
          show('settings', ui.settings(options))
          break
        case 'quickTilt': {
          const quick = isLive() && sensor.ready && options.touch === 2
          pause()
          openTilt('resume')
          if (quick) sensor.begin(sensor.simulation)
          break
        }
        case 'tilt':
          openTilt('settings')
          break
        case 'simulate':
        case 'calibrate':
          options.touch = 2
          get('[data-opt=touch]').value = '2'
          if (name === 'simulate') {
            for (const node of el.querySelectorAll('.sk-simulator input')) {
              node.value = 0
              node.nextElementSibling.textContent = '0°'
            }
          }
          sensor.begin(name === 'simulate')
          break
        case 'resetTilt':
          Object.assign(options, tiltDefaults, { assist: true })
          show('tilt', tiltPanel(options, initialTilt, tiltNext))
          displayTilt(get, sensor, options, tiltNext)
          break
        case 'leaveTilt':
          if (tiltFrom === 'settings') {
            show('settings', ui.settings(options))
          } else if (tiltFrom === 'resume' || tiltFrom === 'lift') {
            Object.assign(options, preferences(profile, method))
            if (options.touch !== 2) sensor.stop()
            state = 'play'
            pause()
          } else {
            if (initialTilt) method = 0
            home()
          }
          break
        case 'useTouch':
        case 'applyTilt':
          if (name === 'useTouch') {
            sensor.stop()
            options.touch = 0
          }
          if (options.touch === 2 && !sensor.ready) break
          await saveSettings()
          if (signal.aborted) break
          if (tiltFrom === 'start') await start()
          else if (tiltFrom === 'resume' || tiltFrom === 'lift') await resume(tiltFrom === 'lift')
          else home()
          break
        case 'bind':
          message('按下新按键')
          input.bind((code) => {
            const other = Object.keys(keys).find((k) => options.keys[k] === code)
            if (other) options.keys[other] = options.keys[param]
            options.keys[param] = code
            show('settings', ui.settings(options))
            message('按键已更新')
          })
          break
        case 'gear':
          run = null
          draft = [...profile.outfit]
          gear()
          break
        case 'wear':
          draft[slot] = v
          gear()
          break
        case 'board':
          options.board = !options.board
          gear()
          break
        case 'slot':
          slot = v
          gear()
          break
        case 'demo':
          state = 'demo'
          break
        case 'save':
          if (options.touch === 2 && !sensor.ready) {
            openTilt('settings')
            break
          }
          await saveSettings()
          if (!signal.aborted) home()
          break
        case 'trophies':
          show('trophies', ui.trophies(profile, daily, study, levels))
          break
        case 'rank':
          chooseMode('race')
          metric = 'time'
          await ranking()
          break
        case 'personal':
          personal = !personal
          await ranking()
          break
      }
    } catch (e) {
      message(e.message)
    } finally {
      pending = false
    }
  }
  el.addEventListener('click', (e) => act(e.target.closest('[data-ski]')?.dataset.ski))
  el.addEventListener('input', (e) => {
    const id = e.target.dataset.tilt
    if (!id) return
    const value = Number(e.target.value)
    if (id === 'roll' || id === 'pitch') sensor.simulated[id === 'roll' ? 0 : 1] = value
    else options[id] = value
    e.target.nextElementSibling.textContent = value + (ranges[id]?.[4] ?? '°')
  })
  el.addEventListener('change', (e) => {
    const k = e.target.dataset.opt,
      v = Number(e.target.value)
    if (!k) return
    if (k === 'level') level = v
    else if (k === 'opponent' && match) match.opponent = v
    else if (k === 'variant') variant = v
    else if (k === 'weather') weather = v
    else if (k === 'hour') hour = v
    else if (k === 'mode') chooseMode(Object.keys(modes)[v])
    else if (k === 'metric') metric = ['time', 'distance', 'style', 'score', 'accuracy'][v]
    else options[k] = e.target.type === 'checkbox' ? e.target.checked : v
    if (k === 'touch') {
      if (v !== 2) sensor.stop()
      else if (state === 'settings') openTilt('settings')
    }
    if (k === 'debug' && !options.debug && sensor.simulation) {
      sensor.stop()
      options.touch = method ?? (touchDevice() ? 0 : 3)
      get('[data-opt=touch]').value = String(options.touch)
    }
    if (state === 'rank') ranking().catch((e) => message(e.message))
    if (state === 'modes') choose()
    if (state === 'lobby') show('lobby', net.lobby(levels, level))
    if (state === 'duel') show('duel', ui.duelPanel(levels, level, match.opponent))
  })
  el.addEventListener('ski-clock', (e) => {
    lastLease = performance.now()
    limit = Math.min(limit, e.detail.remainingSeconds ?? Infinity)
  })
  el.addEventListener('park-limit', () => {
    if (room) {
      home()
      message('今天的游戏时间已用完')
    } else if (isLive()) finish()
  })
  canvas.addEventListener(
    'webglcontextlost',
    (e) => {
      e.preventDefault()
      pause()
      message('图形上下文中断，恢复后请继续')
    },
    { signal },
  )
  canvas.addEventListener('webglcontextrestored', () => message('画面已恢复'), { signal })
  let last = 0,
    lastUI = 0,
    sample = 0,
    frames = 0,
    fps = 0,
    physics = 0
  function loop(now) {
    if (signal.aborted) return
    frame = requestAnimationFrame(loop)
    const dt = Math.min(0.125, (now - (last || now)) / 1000)
    last = now
    if (document.hidden) return
    sensor.tick(now)
    if (state === 'tilt' && now - lastUI > 32) {
      displayTilt(get, sensor, options, tiltNext)
      lastUI = now
    }
    if (now > toastUntil) toast.textContent = ''
    let alpha = 1,
      playback = null
    const begin = performance.now()
    advanceRoom()
    if (isLive()) {
      if (now - lastLease > 16500) {
        pause()
        message('连接中断，联网后可继续')
        return
      }
      limit -= dt
      if (countdown > 0) {
        countdown = room ? -roomElapsed() : countdown - dt
        if (countdown <= 0) {
          state = 'play'
          el.dataset.screen = 'play'
        }
      } else alpha = clock.advance(dt, () => run.update(input.read()))
      physics = performance.now() - begin
      if (run.done || limit <= 0) finish()
      else if (now - lastUI > 65) {
        refresh()
        sound.tick(run)
        lastUI = now
      }
    } else if (state === 'replay') {
      play += dt
      while (run.trace[cursor + 1]?.[0] <= play) cursor++
      if (play > run.trace.at(-1)[0]) act('endReplay')
      else playback = traceAt(run.c, run.trace, cursor, play)
    }
    const render = performance.now()
    engine.draw(now / 1000, dt, alpha, state, camera, playback)
    frames++
    if (now - sample > 1000) {
      fps = Math.round((frames * 1000) / (now - sample))
      sample = now
      frames = 0
      if (options.adaptive) engine.adjust(fps)
      const info = engine.stats(),
        p = run?.p
      debug.hidden = !options.debug
      if (options.debug)
        debug.textContent = [
          fps +
            ' FPS　物理 ' +
            physics.toFixed(2) +
            ' ms　绘制 ' +
            (performance.now() - render).toFixed(2) +
            ' ms',
          sensor.ready
            ? (sensor.simulation ? '模拟' : '体感') +
              ' 转向 ' +
              sensor.steer.toFixed(2) +
              '　俯仰 ' +
              sensor.filter.pitch.toFixed(1) +
              '°'
            : '',
          'Calls ' +
            info.calls +
            ' / △ ' +
            info.triangles +
            ' / 对象 ' +
            info.objects +
            ' / 区块 ' +
            info.tiles +
            ' / 几何 ' +
            info.geometries,
          p
            ? [
                p.air ? '腾空' : p.fall ? fallPose(p).phase : '滑行',
                speed(p).toFixed(1) + ' m/s',
                '碰撞 ' +
                  p.crashes +
                  (p.collision
                    ? ' ' +
                      p.collision.type +
                      ' / ' +
                      p.collision.kind +
                      ' ' +
                      Math.round(p.collision.power * 100) +
                      '%'
                    : ''),
                '坡度 ' + Math.round(p.g.slope * 57.3) + '°',
                'n ' + [p.g.nx, p.g.ny, p.g.ns].map((x) => x.toFixed(2)).join(' '),
              ].join('　')
            : state,
        ].join('\n')
    }
  }
  show('load', '<div class="sk-flash">准备雪场…</div>')
  api('status')
    .then((data) => {
      if (signal.aborted) return
      ;({ profile, levels, daily, study } = data)
      options = preferences(profile, method)
      sensor = motion(options, signal, sensorChange)
      sound = audio(options, host.volume)
      engine = view(canvas)
      input = controls(el, signal, options, {
        active: isLive,
        motion: sensor,
        suspend() {
          input.clear()
          pause()
          sensor.stop('idle', '已暂停体感，重新握稳后请校准')
        },
        air: () => isLive() && run.p.air,
        act,
        pause,
        rotate: engine.rotate,
        zoom: engine.zoom,
        pick(x, y) {
          const id = engine.pick(x, y)
          if (state === 'map' && id !== undefined) {
            level = id
            openMap()
          }
        },
      })
      home()
      if (touchDevice() && method === undefined) {
        options.touch = 2
        openTilt('home', true)
      } else if (options.touch === 2) openTilt('home')
      frame = requestAnimationFrame(loop)
    })
    .catch((e) => show('error', panel('无法打开雪场', '<p>' + esc(e.message) + '</p>' + exit)))
  return () => {
    disconnect()
    controller.abort()
    cancelAnimationFrame(frame)
    playing(false)
    sound?.close()
    engine?.destroy()
    el.remove()
  }
}
