// Screen-relative gravity. Heading (alpha) is deliberately unused.
import { clamp } from './course.js'

export const tiltDefaults = {
  sensitivity: 1,
  deadZone: 3,
  maxAngle: 30,
  smoothing: 65,
  invert: false,
  pitchControl: false,
  airSpin: true,
  airFlip: false,
}
export const ranges = {
  sensitivity: ['灵敏度', 0.5, 2, 0.05, '×'],
  deadZone: ['转向死区', 0, 8, 0.5, '°'],
  maxAngle: ['最大倾角', 12, 45, 1, '°'],
  smoothing: ['防抖强度', 20, 180, 5, ' ms'],
}
const rad = Math.PI / 180
const wrap = (x) => ((x + 540) % 360) - 180
const angle = () => window.screen.orientation?.angle ?? window.orientation ?? 0

// Rotate the gravity vector into screen axes before taking angles. The two
// Euler components cannot be added directly when holding a tablet upright.
function project(x, y, z, rotation) {
  const a = rotation * rad,
    r = x * Math.cos(a) - y * Math.sin(a),
    up = x * Math.sin(a) + y * Math.cos(a)
  return [Math.atan2(r, Math.hypot(up, z)) / rad, Math.atan2(-up, -z) / rad]
}
export function attitude(beta, gamma, rotation) {
  if (![beta, gamma, rotation].every(Number.isFinite) || Math.abs(beta) > 180 || Math.abs(gamma) > 90)
    return null
  const b = beta * rad,
    g = gamma * rad
  return project(Math.cos(b) * Math.sin(g), -Math.sin(b), -Math.cos(b) * Math.cos(g), rotation)
}
export function steering(roll, o) {
  const x = clamp((Math.abs(roll) - o.deadZone) / (o.maxAngle - o.deadZone), 0, 1)
  return (o.invert ? -1 : 1) * Math.sign(roll) * Math.min(1, o.sensitivity * x ** 1.3)
}
export class TiltFilter {
  constructor() {
    this.start()
  }
  start() {
    this.samples = []
    this.zero = null
    this.roll = this.pitch = this.progress = 0
    this.last = null
  }
  push(pair, now, o) {
    const dt = this.last === null ? 0 : Math.max(0, now - this.last)
    this.last = now
    if (!this.zero) {
      const a = this.samples
      if (dt > 250) a.length = 0
      if (a.length && (Math.abs(pair[0] - a[0].roll) > 3.5 || Math.abs(wrap(pair[1] - a[0].pitch)) > 4)) {
        this.start()
        return 'shake'
      }
      a.push({ roll: pair[0], pitch: pair[1], now })
      this.progress = clamp((now - a[0].now) / 500, 0, 1)
      if (this.progress < 1 || a.length < 4) return 'sampling'
      const roll = a.reduce((v, p) => v + p.roll, 0) / a.length
      const pitch = a[0].pitch + a.reduce((v, p) => v + wrap(p.pitch - a[0].pitch), 0) / a.length
      if (
        Math.abs(roll) > 50 ||
        a.some((s) => Math.abs(s.roll - roll) > 2.5 || Math.abs(wrap(s.pitch - pitch)) > 3)
      ) {
        this.start()
        return 'shake'
      }
      this.zero = [roll, pitch]
      a.length = 0
      return 'ready'
    }
    const k = -Math.expm1(-dt / o.smoothing)
    this.roll += k * (pair[0] - this.zero[0] - this.roll)
    this.pitch += k * (wrap(pair[1] - this.zero[1]) - this.pitch)
    return 'ready'
  }
}

// Sensor data and the reference posture are transient. No samples go into
// the account, the ghost or the preference store.
export function motion(options, signal, changed) {
  const filter = new TiltFilter()
  let phase = 'idle',
    reason = '',
    session,
    rotation,
    began,
    lastOrientation,
    sim = false
  const simulated = [0, 0]
  function stop(next = 'idle', text = '') {
    session?.abort()
    session = null
    sim = false
    filter.start()
    phase = next
    reason = text
    simulated.fill(0)
  }
  function fail(text) {
    stop('failed', text + '，已切换触摸按钮')
    changed('fallback', reason)
  }
  function rotated() {
    if (session && rotation !== angle()) {
      stop('idle', '屏幕方向已改变，请重新校准')
      changed('rotate', reason)
    }
  }
  function sample(pair, now) {
    if (!pair || !session || phase === 'permission') return
    if (rotation !== angle()) return rotated()
    phase = filter.push(pair, now, options)
    if (phase === 'shake') stop('idle', '设备晃动或倾斜过大，请握稳后重新校准')
  }
  async function begin(simulator = false) {
    stop()
    if (signal.aborted || document.hidden) return
    const orientation = window.DeviceOrientationEvent,
      movement = window.DeviceMotionEvent
    if (!simulator && !window.isSecureContext) return fail('体感需要安全的 HTTPS 页面')
    if (!simulator && !orientation && !movement) return fail('浏览器不支持体感')
    session = new AbortController()
    const active = session.signal
    rotation = angle()
    sim = simulator
    began = performance.now()
    phase = 'permission'
    try {
      // Keep requestPermission directly on the button's activation stack.
      const source = orientation || movement
      if (!sim && typeof source.requestPermission === 'function') {
        const result = await source.requestPermission()
        if (active.aborted) return
        if (result !== 'granted') return fail('未允许体感权限')
      }
      if (active.aborted) return
      began = performance.now()
      lastOrientation = -Infinity
      phase = 'sampling'
      const listen = (target, key, fn) => {
        target.addEventListener(key, fn)
        active.addEventListener('abort', () => target.removeEventListener(key, fn), { once: true })
      }
      if (!sim) {
        listen(window, 'orientationchange', rotated)
        if (screen.orientation?.addEventListener) listen(screen.orientation, 'change', rotated)
        if (orientation)
          listen(window, 'deviceorientation', (e) => {
            const pair = attitude(e.beta, e.gamma, rotation)
            if (!pair) return
            lastOrientation = performance.now()
            sample(pair, lastOrientation)
          })
        // Some browsers stop dispatching unchanged orientation values. Use
        // gravity-inclusive samples in those gaps when available without
        // requesting a second permission. Reject acceleration spikes.
        let sign
        if (movement && (!orientation || typeof movement.requestPermission !== 'function')) {
          listen(window, 'devicemotion', (e) => {
            const now = performance.now()
            if (now - lastOrientation < 100 || (orientation && now - began < 250)) return
            const { x, y, z } = e.accelerationIncludingGravity || {}
            if (![x, y, z].every(Number.isFinite) || Math.abs(Math.hypot(x, y, z) - 9.81) > 1.35) return
            // Normalize platform-specific polarity once, screen facing up.
            sign ??= z > 0 ? -1 : 1
            sample(project(sign * x, sign * y, sign * z, rotation), now)
          })
        }
      }
    } catch {
      if (!active.aborted) fail('无法获得体感权限')
    }
  }
  function tick(now) {
    if (!session) return
    if (phase === 'permission') {
      if (now - began > 20000) fail('体感授权超时')
      return
    }
    if (rotation !== angle()) return rotated()
    if (sim) sample(simulated, now)
    if (phase === 'sampling' && now - began > 2800) fail('未收到稳定的传感器数据')
    if (phase === 'ready' && now - filter.last > 1250) fail('体感信号中断')
  }
  signal.addEventListener('abort', () => stop(), { once: true })
  return {
    begin,
    tick,
    stop,
    filter,
    simulated,
    get simulation() {
      return sim
    },
    get phase() {
      return phase
    },
    get reason() {
      return reason
    },
    get ready() {
      return phase === 'ready'
    },
    get steer() {
      return steering(filter.roll, options)
    },
    apply(k, air) {
      if (phase !== 'ready' || options.touch !== 2) return
      if (!air || options.airSpin) k.steer += steering(filter.roll, options)
      if ((air ? options.airFlip : options.pitchControl) && !k.tuck && !k.brake) {
        if (filter.pitch < -12) k.tuck = true
        if (filter.pitch > 12) k.brake = true
      }
    },
  }
}
