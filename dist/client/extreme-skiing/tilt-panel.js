import { btn, icon, select } from './panels.js?v=20261218-tilt1'
import { ranges } from './tilt.js'

export const methods = ['触摸按钮', '虚拟摇杆', '重力感应', '键盘']
const slider = (id, [label, min, max, step, unit], value) =>
  `<label>${label}<input type="range" data-tilt="${id}" min="${min}" max="${max}" step="${step}" value="${value}"><b>${value}${unit}</b></label>`
export function tiltPanel(o, first, next) {
  const check = (k, t) =>
    `<label>${t}<input type="checkbox" data-opt="${k}" ${o[k] ? 'checked' : ''}></label>`
  return `<div class="sk-panel sk-tilt">
  <header>${btn('leaveTilt', icon('back'))}<b>${first ? '试试倾斜转弯' : '重力感应'}</b><small>双手握持 · 推荐横屏</small></header>
  <div class="sk-tilt-layout"><div>
    <div class="sk-instrument">
      <div class="sk-horizon"><span>左</span><span>右</span></div>
      <div class="sk-device"><div><i></i><i></i><i></i><strong>❄</strong></div></div>
      <div class="sk-tilt-read"><b>居中 0°</b><span>俯仰 0°</span><strong>转向 0%</strong></div>
      <div class="sk-tilt-line"><i></i></div>
    </div>
    <progress max="1" value="0" aria-label="校准进度"></progress>
    <p role="status"></p>
    <div class="sk-tilt-actions">${btn('calibrate', '校准方向', 'sk-primary')}${btn('applyTilt', next)}</div>
    ${first ? btn('useTouch', '使用触摸按钮', 'sk-skip') : ''}
    ${
      o.debug
        ? `<details class="sk-simulator"><summary>开发 · 模拟设备倾斜</summary>
      ${btn('simulate', '启动模拟')}${slider('roll', ['左右', -45, 45, 1, '°'], 0)}${slider('pitch', ['前后', -40, 40, 1, '°'], 0)}
      <small>校准后拖动滑块。滑行时按 J / L 左右、I / K 前后，松开回正。模拟只对当前页面有效。</small></details>`
        : ''
    }
  </div><div class="sk-tilt-options">
    ${select('touch', '操控方式', methods, o.touch)}
    ${Object.entries(ranges)
      .map(([k, r]) => slider(k, r, o[k]))
      .join('')}
    ${check('invert', '左右反转')}${check('assist', '儿童辅助')}
    <details><summary>进阶体感操作</summary>
      ${check('pitchControl', '前倾下蹲 · 后倾刹车')}${check('airSpin', '空中左右倾斜旋转')}${check('airFlip', '空中前后倾斜空翻')}
      <small>轻轻向前或向后倾斜约 12° 即可，不需要摇晃设备。</small>
    </details>
    ${btn('resetTilt', '恢复默认参数')}
  </div></div></div>`
}
export function displayTilt(get, motion, options, next) {
  const { phase, reason, filter, steer, simulation } = motion
  const { roll, pitch, progress } = filter
  const status = {
    idle: '双手自然握稳设备，点「校准方向」并保持半秒。',
    permission: '请允许浏览器使用设备方向。',
    sampling: '保持自然握姿，正在寻找中心…',
    ready: (simulation ? '模拟中 · ' : '已校准 · ') + '轻轻左右倾斜，试试转向。',
  }
  const hint = reason || status[phase]
  const text = (selector, value) => {
    const node = get(selector)
    if (node.textContent !== value) node.textContent = value
  }
  text('.sk-tilt [role=status]', hint)
  const busy = ['sampling', 'permission'].includes(phase)
  const isTilt = options.touch === 2
  get('[data-ski=calibrate]').disabled = busy
  text('[data-ski=calibrate]', phase === 'ready' ? '重新校准' : busy ? '请稍候' : '校准方向')
  const apply = get('[data-ski=applyTilt]')
  apply.disabled = isTilt && !motion.ready
  apply.classList.toggle('sk-primary', !apply.disabled)
  get('[data-ski=calibrate]').classList.toggle('sk-primary', apply.disabled)
  text('[data-ski=applyTilt]', next)
  const skip = get('[data-ski=useTouch]')
  if (skip) skip.hidden = !isTilt
  get('.sk-tilt progress').value = progress
  get('.sk-device').style.transform = 'rotateZ(' + roll + 'deg) rotateX(' + (-pitch - 12) + 'deg)'
  text(
    '.sk-tilt-read b',
    (Math.abs(roll) < 0.1 ? '居中' : roll < 0 ? '左倾' : '右倾') + ' ' + Math.abs(roll).toFixed(1) + '°',
  )
  text('.sk-tilt-read span', '俯仰 ' + pitch.toFixed(1) + '°')
  text('.sk-tilt-read strong', '转向 ' + Math.round(100 * steer) + '%')
  get('.sk-tilt-line i').style.left = 50 + 47 * steer + '%'
}
