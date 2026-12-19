export const keys = {
  left: 'KeyA',
  right: 'KeyD',
  tuck: 'KeyW',
  brake: 'KeyS',
  jump: 'Space',
  sprint: 'ShiftLeft',
  grab: 'KeyQ',
  cross: 'KeyE',
  stretch: 'KeyF',
  camera: 'KeyC',
  recover: 'KeyR',
  pause: 'Escape',
}
export const actions = [
  '左转',
  '右转',
  '下蹲',
  '刹车',
  '跳跃',
  '冲刺',
  '抓板',
  '交叉',
  '展体',
  '视角',
  '检查点',
  '暂停',
]
const arrows = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'tuck',
  ArrowDown: 'brake',
  ShiftRight: 'sprint',
}
export function controls(el, signal, settings, api) {
  const held = new Map(),
    contacts = new Map()
  let release = false,
    gesture = null,
    binding = null
  function on(target, name, fn) {
    target.addEventListener(name, fn, { signal })
  }
  function up(id) {
    if (held.get(id) === 'jump') release = true
    held.delete(id)
  }
  function clear() {
    binding = null
    held.clear()
    contacts.clear()
    release = false
    gesture = null
    api.motion.simulated.fill(0)
  }
  on(window, 'keydown', (e) => {
    if (binding) {
      e.preventDefault()
      binding(e.code)
      binding = null
      return
    }
    if (api.motion.simulation && api.active() && ['KeyI', 'KeyJ', 'KeyK', 'KeyL'].includes(e.code)) {
      e.preventDefault()
      held.set(e.code, e.code)
      return
    }
    const action = Object.keys(keys).find((a) => settings.keys[a] === e.code) || arrows[e.code]
    if (!action || e.ctrlKey || e.altKey || e.metaKey || !api.active()) return
    e.preventDefault()
    if (e.repeat) return
    if (['pause', 'camera', 'recover'].includes(action)) api.act(action)
    else held.set(e.code, action)
  })
  on(window, 'keyup', (e) => up(e.code))
  on(el, 'pointerdown', (e) => {
    const action = e.target.closest('[data-hold]')?.dataset.hold
    if (!action && e.target.tagName !== 'CANVAS') return
    const id = e.pointerId,
      x = e.clientX,
      y = e.clientY
    e.target.setPointerCapture(id)
    contacts.set(id, { x, y, u: x, v: y, action })
    if (api.active()) {
      if (action) held.set(id, action)
      else if (settings.touch === 0) held.set(id, x < innerWidth / 2 ? 'left' : 'right')
    }
  })
  on(el, 'pointermove', (e) => {
    const a = contacts.get(e.pointerId)
    if (!a) return
    if (!api.active()) {
      const b = [...contacts.values()].find((o) => o !== a)
      if (b)
        api.zoom(Math.hypot(a.u - b.u, a.v - b.v) / Math.max(4, Math.hypot(e.clientX - b.u, e.clientY - b.v)))
      else api.rotate(e.clientX - a.u, e.clientY - a.v)
    }
    a.u = e.clientX
    a.v = e.clientY
    if (api.air() && !a.action && Math.hypot(a.u - a.x, a.v - a.y) > 49) {
      gesture = {
        name:
          Math.abs(a.u - a.x) > Math.abs(a.v - a.y)
            ? a.u > a.x
              ? 'cross'
              : 'grab'
            : a.v > a.y
              ? 'brake'
              : 'tuck',
        until: performance.now() + 550,
      }
    }
  })
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    on(el, name, (e) => {
      const a = contacts.get(e.pointerId)
      if (a && !api.active() && name === 'pointerup' && Math.hypot(a.u - a.x, a.v - a.y) < 6)
        api.pick(a.x, a.y)
      up(e.pointerId)
      contacts.delete(e.pointerId)
    })
  on(el.querySelector('canvas'), 'wheel', (e) => {
    if (!api.active()) api.zoom(Math.exp(e.deltaY * 0.001))
  })
  on(window, 'blur', () => {
    clear()
    api.pause()
  })
  on(window, 'pagehide', api.suspend)
  on(document, 'visibilitychange', () => {
    if (document.hidden) {
      clear()
      api.suspend()
    }
  })
  return {
    clear,
    bind(fn) {
      binding = fn
    },
    read() {
      const k = Object.fromEntries([...held.values()].map((a) => [a, true]))
      if (gesture?.until > performance.now()) k[gesture.name] = true
      const stick = [...contacts.values()].find((a) => a.action === 'stick')
      k.steer = +!!k.right - +!!k.left + (stick ? (stick.u - stick.x) / 44 : 0)
      if (api.motion.simulation) {
        api.motion.simulated[0] = 25 * (+!!k.KeyL - +!!k.KeyJ)
        api.motion.simulated[1] = 20 * (+!!k.KeyK - +!!k.KeyI)
      }
      api.motion.apply(k, api.air())
      k.steer = Math.min(1, Math.max(-1, k.steer))
      k.release = release
      release = false
      return k
    },
  }
}
export function audio(options, volume) {
  let ctx,
    wind,
    filter,
    master,
    noise,
    last = 0,
    index = 0
  function tone(hz, len, vol, type = 'sine') {
    if (!ctx || vol <= 0) return
    const g = ctx.createGain(),
      o = ctx.createOscillator()
    o.type = type
    o.frequency.value = hz
    o.connect(g)
    g.connect(master)
    g.gain.setValueAtTime(vol, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.00001, ctx.currentTime + len)
    o.start()
    o.stop(ctx.currentTime + len)
  }
  return {
    enable() {
      if (!window.AudioContext) return
      if (ctx) {
        ctx.resume()
        return
      }
      ctx = new AudioContext()
      master = ctx.createGain()
      master.connect(ctx.destination)
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      const source = ctx.createBufferSource()
      source.buffer = noise
      source.loop = true
      filter = ctx.createBiquadFilter()
      wind = ctx.createGain()
      wind.gain.value = 0
      source.connect(filter)
      filter.connect(wind)
      wind.connect(master)
      source.start()
    },
    play(name, hit) {
      const v = options.sfx * 0.14
      if (ctx && v && hit?.kind) {
        const gain = v * (0.45 + hit.power * 0.55)
        if (name === 'shield') {
          tone(784, 0.34, gain)
          tone(1175, 0.52, gain * 0.65)
        } else if (name === 'pole') {
          tone(475, 0.14, gain, 'triangle')
          tone(265, 0.24, gain * 0.64)
        } else {
          const pine = hit.type === 'pine',
            graze = name === 'graze'
          const start = ctx.currentTime,
            duration = graze ? 0.16 : pine ? 0.48 : 0.29
          const source = ctx.createBufferSource(),
            band = ctx.createBiquadFilter(),
            g = ctx.createGain()
          source.buffer = noise
          band.type = 'bandpass'
          band.frequency.setValueAtTime(graze ? 3200 : pine ? 1800 : 850, start)
          band.frequency.exponentialRampToValueAtTime(pine ? 460 : 155, start + duration)
          source.connect(band).connect(g).connect(master)
          g.gain.setValueAtTime(gain * 2, start)
          g.gain.exponentialRampToValueAtTime(0.0001, start + duration)
          source.start(start, 0, duration)
          if (!graze) {
            tone(pine ? 142 : 84, 0.3, gain * 1.5, 'triangle')
            tone(pine ? 304 : hit.type === 'boulder' ? 53 : 175, 0.18, gain)
          }
        }
        return
      }
      tone(
        { jump: 365, land: 104, hit: 61, coin: 1109, shield: 650, sprint: 480, finish: 784 }[name] || 550,
        0.24,
        v,
        name === 'hit' ? 'sawtooth' : 'sine',
      )
      if (name === 'finish') {
        tone(988, 0.76, v)
        tone(1175, 1, v)
      }
    },
    tick(run) {
      if (!ctx) return
      master.gain.value = volume() / 100
      if (!run) {
        wind.gain.value = 0
        return
      }
      const p = run.p,
        chase = run.c.mode === 'escape',
        alarm = chase && run.danger < 44
      wind.gain.value =
        options.ambient *
        (alarm ? 0.62 : 0.08) *
        (p.vs / 26 + Math.abs(p.steer) * 0.6 + p.brake + 0.3 * p.landing)
      filter.frequency.value = alarm ? 172 : 340 + p.vs * 39 + (p.g.mu < 0.02 ? 660 : 0)
      if (ctx.currentTime - last > (chase ? 0.245 : 0.39)) {
        const melody = chase
          ? [0, 7, 3, 7, 0, 5, 3, 2]
          : run.c.park
            ? [0, 7, 12, 9, 4, 7, 2, 9]
            : [0, 4, 7, 11, 9, 7, 2, 4]
        tone((chase ? 147 : 220) * 2 ** (melody[index++ % 8] / 12), 0.59, options.music * 0.067, 'triangle')
        last = ctx.currentTime
      }
    },
    close() {
      ctx?.close()
    },
  }
}
