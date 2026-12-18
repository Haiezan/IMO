import { Course, modes, mountains, weathers, times, clamp } from './course.js'
import { Clock, speed } from './physics.js'
import { Run } from './run.js'
import { view } from './view.js'
import { keys, controls, audio } from './controls.js'
import * as ui from './panels.js'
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
function preferences(p) {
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
    touch: 0,
    sensitivity: 1,
    music: 0.3,
    ambient: 0.62,
    sfx: 0.7,
    debug: false,
    board: false,
  }
  for (const k in base)
    if (typeof s[k] === typeof base[k])
      base[k] =
        typeof base[k] === 'number'
          ? clamp(s[k], 0, k === 'quality' ? 3 : k === 'touch' || k === 'sensitivity' ? 2 : 1)
          : s[k]
  base.keys = { ...keys }
  for (const k in keys)
    if (typeof s.keys?.[k] === 'string' && /^[A-Za-z0-9]{1,22}$/.test(s.keys[k])) base.keys[k] = s.keys[k]
  return base
}
function traceAt(run, trace, i) {
  const [elapsed, x, y, s, edge, steer, spin, flip, air, tuck, pose] = trace[i]
  return {
    ...run.p,
    elapsed,
    x,
    y,
    s,
    edge,
    steer,
    spin,
    flip,
    air,
    tuck,
    pose,
    g: run.c.sample(x, s),
    fall: 0,
    landing: 0,
  }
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
  let variant = 0,
    mode = 'race',
    slot = 0,
    draft,
    pass,
    receipt,
    play = 0,
    frame,
    limit = Infinity,
    pending = false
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
  function home() {
    Object.assign(options, preferences(profile))
    input.clear()
    el.classList.remove('boost', 'danger')
    playing(false)
    run = null
    load()
    show('home', ui.home(profile, levels[level]))
  }
  function openMap() {
    playing(false)
    run = null
    load('map')
    show('map', ui.map(profile, levels[level], levels))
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
    show(
      countdown > 0 ? 'count' : 'play',
      `<div class="sk-hud">
   <div class="sk-race"><b>${modes[mode]}　·　${levels[level].name}</b><div id="sk-mission"></div><small id="sk-limit"></small><progress max="1"></progress></div>
   <div class="sk-time"></div><div class="sk-tools"><b></b>${btn('camera', icon('camera'))}${btn('pause', icon('pause'))}</div>
   <div class="sk-flash"></div><div class="sk-speed"></div><div class="sk-energy"></div>
   <div class="sk-touch ${options.left ? 'left' : ''}"><section>${options.touch === 1 ? hold('stick', '◎') : hold('left', '◀') + hold('right', '▶')}</section>
   <section>${hold('brake', '刹车')}${hold('tuck', '下蹲')}${hold('sprint', '冲刺')}${hold('jump', '跳')}</section></div></div>`,
    )
    refresh()
  }
  function refresh() {
    const p = run.p,
      a = run.stats,
      c = run.c,
      left = Math.ceil(c.end - p.s)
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
    get('#sk-mission').textContent = status[mode]
    get('#sk-limit').textContent = limit <= 120 ? '剩余游戏时间 ' + Math.max(0, Math.ceil(limit)) + ' 秒' : ''
    get('progress').value = c.end === Infinity ? (p.s % 750) / 750 : p.s / c.end
    const best = profile.best[key()]
    get('.sk-time').innerHTML =
      format(run.time) +
      '<small>' +
      (Number.isFinite(left) ? Math.max(0, left) + ' m' : '∞') +
      (run.split.length ? '　分段 ' + format(run.split.at(-1)) : best != null ? '　最佳 ' + best : '') +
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
    let feedback = p.elapsed < run.until ? run.notice : p.elapsed < 4 ? tips[mode] : ''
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
          btn('orbit', '自由观察') +
          btn('again', '重新开始') +
          (run.p.elapsed >= 5 ? btn('finish', '结束并结算') : '') +
          btn('home', '放弃并返回') +
          exit,
      ),
    )
  }
  function chooseMode(m) {
    mode = m
    variant = 0
    weather = levels[level].weather
    hour = levels[level].time
  }
  function setLimit(clock) {
    limit = clock.remainingSeconds ?? Infinity
  }
  async function start() {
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
    )
    el.classList.remove('boost', 'danger')
    camera = 0
    spoken = -1
    countdown = 3
    clock = new Clock()
    let trace
    if (options.ghost && mode === 'race')
      try {
        trace = JSON.parse(localStorage.getItem(host.key + key()))
      } catch {}
    engine.load(c, profile.outfit, options, run, null, trace)
    input.clear()
    playing(true)
    hud()
    if (document.hidden) pause()
  }
  async function finish() {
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
      if (!signal.aborted) show('result', ui.result(receipt, level < 29))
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
        case 'resume': {
          const result = await api('resume')
          if (signal.aborted) break
          setLimit(result.clock)
          camera = camera % 4
          playing(true)
          hud()
          if (document.hidden) pause()
          break
        }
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
        case 'lift': {
          const res = await api('resume')
          setLimit(res.clock)
          if (signal.aborted) break
          const { reset } = await import('./physics.js')
          reset(run.c, run.p, 0)
          run.last = 0
          countdown = 2
          camera = 0
          playing(true)
          hud()
          break
        }
        case 'finish':
          await finish()
          break
        case 'replay':
          play = 0
          camera = 4
          show('replay', btn('endReplay', '结束回放', 'sk-float'))
          break
        case 'endReplay':
          camera = 0
          show('result', ui.result(receipt, level < 29))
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
        case 'calibrate': {
          const request = window.DeviceOrientationEvent?.requestPermission
          if (
            !window.DeviceOrientationEvent ||
            (request && (await request.call(DeviceOrientationEvent)) !== 'granted')
          ) {
            options.touch = 0
            message('已切换为触屏操作')
          } else {
            options.touch = 2
            input.calibrate()
            message('保持设备水平，左右倾斜转向')
          }
          show('settings', ui.settings(options))
          break
        }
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
          profile = (
            await api('save', {
              outfit: ['gear', 'demo'].includes(state) ? draft : profile.outfit,
              settings: options,
            })
          ).profile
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
  el.addEventListener('change', (e) => {
    const k = e.target.dataset.opt,
      v = Number(e.target.value)
    if (!k) return
    if (k === 'level') level = v
    else if (k === 'variant') variant = v
    else if (k === 'weather') weather = v
    else if (k === 'hour') hour = v
    else if (k === 'mode') chooseMode(Object.keys(modes)[v])
    else if (k === 'metric') metric = ['time', 'distance', 'style', 'score', 'accuracy'][v]
    else options[k] = e.target.type === 'checkbox' ? e.target.checked : v
    if (state === 'rank') ranking().catch((e) => message(e.message))
    if (state === 'modes') choose()
  })
  el.addEventListener('ski-clock', (e) => {
    lastLease = performance.now()
    limit = Math.min(limit, e.detail.remainingSeconds ?? Infinity)
  })
  el.addEventListener('park-limit', () => {
    if (isLive()) finish()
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
    if (now > toastUntil) toast.textContent = ''
    let alpha = 1,
      playback = null
    const begin = performance.now()
    if (isLive()) {
      if (now - lastLease > 16500) {
        pause()
        message('连接中断，联网后可继续')
        return
      }
      limit -= dt
      if (countdown > 0) {
        countdown -= dt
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
      const i = Math.floor(play / 0.105)
      if (i >= run.trace.length) act('endReplay')
      else playback = traceAt(run, run.trace, i)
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
                p.air ? '腾空' : p.fall ? '摔倒' : '滑行',
                speed(p).toFixed(1) + ' m/s',
                '碰撞 ' + p.crashes,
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
      options = preferences(profile)
      sound = audio(options, host.volume)
      engine = view(canvas)
      input = controls(el, signal, options, {
        active: isLive,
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
      frame = requestAnimationFrame(loop)
    })
    .catch((e) => show('error', panel('无法打开雪场', '<p>' + esc(e.message) + '</p>' + exit)))
  return () => {
    controller.abort()
    cancelAnimationFrame(frame)
    playing(false)
    sound?.close()
    engine?.destroy()
    el.remove()
  }
}
