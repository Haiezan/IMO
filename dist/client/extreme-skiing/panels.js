import { mountains, modes, times, weathers, landmarks } from './course.js'
import { names, defaults, colors, slots } from './rider.js?v=20261219-vs1'
import { opponents, tags, segment } from './duel.js'
import { keys, actions } from './controls.js?v=20261218-tilt1'
const paths = {
  back: 'M20 12H4m7-7-7 7 7 7',
  map: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16m6-14v16',
  park: 'M2 18q10 2 15-9v10H2M12 4l6-1m-3-2 3 2-2 3',
  race: 'M5 22V3m0 1q4-3 8 0t7 0v10q-4 3-8 0t-7 0',
  quiz: 'M2 5q5-2 10 1 5-3 10-1v15q-5-2-10 1-5-3-10-1zM12 6v15',
  escape: 'M2 19 12 3l10 16H2M8 10l4 3 4-3m-2 6 3 1',
  roam: 'M12 2a10 10 0 1 1-.01 0M16 8l-3 5-5 3 3-5z',
  gate: 'M4 22V3l6 3-6 3m11 13V7l6 3-6 3',
  endless: 'M12 12C2-2-2 22 8 16L16 8C26 2 22 26 12 12',
  gear: 'M8 3 2 7l3 5 2-1v10h10V11l2 1 3-5-6-4q-4 6-8 0',
  trophies: 'M7 3h10v7q0 5-5 5t-5-5zM7 5H3q0 7 5 7M17 5h4q0 7-5 7M12 15v5m-4 1h8',
  rank: 'M3 21V11h6v10m0 0V4h6v17m0 0v-7h6v7H3',
  settings: 'M3 6h8m5 0h5M3 17h3m5 0h10M11 3h5v6h-5zM6 14h5v6H6z',
  pause: 'M7 4h3v16H7zM15 4h3v16h-3z',
  camera: 'M2 7h5l2-3h6l2 3h5v13H2zM12 10a3.5 3.5 0 1 0 .01 0',
  start: 'M7 5l7 7-7 7m7-14 7 7-7 7',
  snow: 'M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3',
}
export const icon = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[k] + '"/></svg>'
export const btn = (a, label, cls = '') =>
  '<button type="button" class="' + cls + '" data-ski="' + a + '">' + label + '</button>'
export const exit = '<button type="button" data-park="home">' + icon('back') + '游戏乐园</button>'
export const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
export const format = (t) => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0')
export const labels = {
  time: '用时',
  rank: '名次',
  top: '极速 km/h',
  style: '特技分',
  tricks: '特技',
  distance: '距离 m',
  score: '总分',
  height: '腾空 m',
  air: '滞空 s',
  drop: '落差 m',
  hits: '碰撞',
  coins: '雪花',
  combo: '连击',
  spin: '旋转 °',
  jumps: '起跳',
  turns: '变向',
  brakes: '刹车',
  perfect: '连续完美',
  gates: '过门',
  accuracy: '正确率 %',
}
const goals = (l) =>
  l.goals
    .map(
      ([k, v]) =>
        labels[k] + (['time', 'hits', 'rank'].includes(k) ? ' ≤ ' : ' ≥ ') + v + (k === 'time' ? ' 秒' : ''),
    )
    .join(' · ')
const stars = (n) => '★'.repeat(n || 0) + '☆'.repeat(3 - (n || 0))
const title = (p) => {
  const level = Math.min(60, 1 + Math.floor(p.xp / 250))
  return (
    'Lv.' +
    level +
    '　' +
    [
      '滑雪新手',
      '雪道学徒',
      '初级滑雪者',
      '雪山探索者',
      '高山滑雪师',
      '极限挑战者',
      '雪山征服者',
      '滑雪大师',
      '冰雪传奇',
    ][[5, 10, 15, 20, 30, 40, 50, 60].filter((n) => level >= n).length]
  )
}
const stat = (keys, a) =>
  '<div class="sk-stats">' +
  keys
    .split(' ')
    .map(
      (k) =>
        '<div>' +
        labels[k] +
        '<strong>' +
        (k === 'time' ? format(a[k]) : Math.round(a[k] * 100) / 100) +
        '</strong></div>',
    )
    .join('') +
  '</div>'
export function panel(heading, body, back = 'home', cls = '') {
  return (
    '<div class="sk-panel ' +
    cls +
    '"><header>' +
    btn(back, icon('back')) +
    '<b>' +
    heading +
    '</b></header>' +
    body +
    '</div>'
  )
}
export function home(p, l) {
  return `<div class="sk-home"><div class="sk-top">${exit}${btn('duel', '<i>VS</i> 对战模式', 'sk-vs')}<aside>${icon('snow')}${p.coins}　 ${title(p)}</aside></div>
 <div class="sk-brand"><small>EXTREME　SKIING</small><h1>极限滑雪</h1><h2>雪 山 大 冒 险</h2>
 ${btn('start', '<span>开始滑雪<small>' + mountains[l.zone] + ' / ' + modes[l.mode] + '</small></span>' + icon('start'), 'sk-primary')}
 <div class="sk-modes">${btn('map', icon('map') + '关卡挑战')}${btn('modes', icon('roam') + '自由滑雪')}${btn('escape', icon('escape') + '雪崩逃生')}${btn('park', icon('park') + '特技公园')}${btn('quiz', icon('quiz') + '知识滑雪')}${btn('gate', icon('gate') + '旗门挑战')}</div></div>
 <div class="sk-dock">${[
   ['gear', '我的装备'],
   ['trophies', '成就收藏'],
   ['rank', '排行榜'],
   ['settings', '设置'],
 ]
   .map(([k, v]) => btn(k, icon(k) + v))
   .join('')}</div></div>`
}
export function map(p, l, levels) {
  const list = levels.filter((a) => a.zone === l.zone)
  return panel(
    '雪山地图',
    `<div class="sk-pager">${btn('prev', '‹')}<b>0${l.zone + 1}　${mountains[l.zone]}</b>${btn('next', '›')}</div>
 ${list.map((a) => btn('level:' + a.id, '<i style="color:' + ['#119f88', '#0476bb', '#175198', '#9431ab', '#122443'][a.id % 5] + '">◆</i>' + a.name + '<em>' + stars(p.stars[a.id]) + '</em>', a === l ? 'active' : '')).join('')}
 <p>${l.length} m · ${weathers[l.weather]} · ${times[l.time]} · ${modes[l.mode]}</p>
 <p>完赛 ★　${goals(l)}<br>个人最佳　${p.best[l.id + ':' + l.mode + ':0'] ?? '未挑战'}${['race', 'escape', 'gate'].includes(l.mode) ? ' 秒' : ' 分'}</p>
 ${btn('start', '出发 ' + icon('start'), 'sk-primary')}`,
    'home',
    'sk-map',
  )
}
export function select(k, name, items, val) {
  return (
    '<label>' +
    name +
    '<select data-opt="' +
    k +
    '">' +
    items
      .map((v, i) => '<option value="' + i + '" ' + (val === i ? 'selected' : '') + '>' + v + '</option>')
      .join('') +
    '</select></label>'
  )
}
export function settings(o) {
  const toggle = (k, name) =>
    '<label>' + name + '<input type="checkbox" data-opt="' + k + '" ' + (o[k] ? 'checked' : '') + '></label>'
  return panel(
    '游戏设置',
    select('touch', '操控方式', ['触摸按钮', '虚拟摇杆', '重力感应', '键盘'], o.touch) +
      btn('tilt', '重力感应 · 校准与测试') +
      select('quality', '画质', ['节能', '流畅', '高清', '极致'], o.quality) +
      toggle('adaptive', '自动调节分辨率') +
      toggle('assist', '儿童辅助 · 转向与落地') +
      toggle('ghost', '挑战本机最佳幽灵') +
      toggle('fov', '动态视野') +
      toggle('shake', '镜头震动') +
      toggle('speech', '朗读知识题目') +
      toggle('left', '左手操作') +
      ['music', 'ambient', 'sfx']
        .map(
          (k, i) =>
            '<label>' +
            ['背景音乐', '环境', '动作'][i] +
            '<input type="range" min="0" max="1" step=".05" data-opt="' +
            k +
            '" value="' +
            o[k] +
            '"></label>',
        )
        .join('') +
      '<h3>键盘 · 点击重设</h3><div class="sk-grid">' +
      Object.keys(keys)
        .map((k, i) => btn('bind:' + k, actions[i] + ' ' + esc(o.keys[k])))
        .join('') +
      '</div>' +
      toggle('debug', '开发面板') +
      btn('save', '保存设置', 'sk-primary'),
  )
}
export function gear(p, draft, slot, board) {
  const cost = (v, i) => ([0, 1, defaults[i]].includes(v) || p.owned.includes(i + '-' + v) ? 0 : 20 + v * 5)
  const total = draft.reduce((a, v, i) => a + cost(v, i), 0)
  return panel(
    '我的装备',
    `<p>${names[draft[0]]}　·　❄ ${p.coins}　·　拖动旋转，滚轮缩放</p><div class="sk-grid">${slots.map((s, i) => btn('slot:' + i, s, slot === i ? 'active' : '')).join('')}</div>
 <h3>${slots[slot]}</h3><div class="sk-grid">${(slot ? colors : names).map((v, i) => btn('wear:' + i, (slot ? '<i style="background:#' + v.toString(16).padStart(6, '0') + '"></i>' : v) + (cost(i, slot) ? ' ❄' + cost(i, slot) : ' ✓'), draft[slot] === i ? 'active' : '')).join('')}</div>
 <p>竞速统一双板属性。单板仅在自由探索、无尽和特技模式使用，转向幅度更大，换刃更慢。</p>
 ${btn('board', board ? '单板 · 切换为双板' : '双板 · 切换为单板')}${btn('demo', '试滑动作')}${btn('save', total ? '解锁并保存　❄ ' + total : '保存装扮', 'sk-primary')}`,
    'home',
    'sk-map',
  )
}
export function trophies(p, daily, study, levels) {
  return panel(
    '成就收藏',
    '<h2>' +
      title(p) +
      '</h2><p>' +
      p.xp +
      ' XP　·　' +
      p.runs +
      ' 局　·　' +
      Math.round(p.elapsed / 60) +
      ' 分钟　·　三星 ' +
      Object.values(p.stars).filter((n) => n === 3).length +
      '/30</p>' +
      stat('distance drop top height air spin score', p) +
      '<h3>每日挑战</h3>' +
      btn('daily', '今日限定 · ' + levels[daily].name) +
      '<p>英语装备进度 ' +
      Math.min(3, p.englishDays || 0) +
      '/3 天 · 玫瑰背包<br>语文练习解锁当日诗词题，达标送紫晶雪衣。<br>每日完赛、突破纪录、三星挑战和风雪完赛各奖 20 雪花。<br>本周十公里　' +
      Math.min(10, (p.weekly || 0) / 1000).toFixed(2) +
      ' / 10 km</p><p>学习加赠 · ' +
      (study.join('、') || '完成今日学习后，滑雪结算时领取') +
      '<br>今日已领 · ' +
      (p.claims.join('、') || '暂无') +
      '</p><h3>勋章</h3><p>' +
      (p.badges.join('　') || '完成速降获得「初出茅庐」') +
      '</p><h3>地标图鉴</h3>' +
      mountains
        .map(
          (v, i) =>
            '<p>' +
            v +
            ' · ' +
            landmarks.filter((_, j) => (p.found[i] || 0) & (1 << j)).length +
            '/8<br>' +
            landmarks.filter((_, j) => (p.found[i] || 0) & (1 << j)).join('　') +
            '</p>',
        )
        .join(''),
  )
}
export function duelPanel(levels, level, opponent) {
  const local = opponent < 0
  return panel(
    '雪山对战',
    '<div class="sk-grid">' +
      btn('duelist:0', '人机对战', local ? '' : 'active') +
      btn('duelist:-1', '双人轮流', local ? 'active' : '') +
      '</div>' +
      '<div class="sk-match"><b>' +
      (local ? '橙队' : '我') +
      '</b><i>VS</i><b>' +
      (local ? '蓝队' : tags[opponent]) +
      '</b></div>' +
      (local
        ? '<p>橙队先滑完，再将设备交给蓝队追逐橙队的轨迹。两次滑行均计入当前账号和游戏时间。离开对战后配对清除。</p>'
        : select('opponent', '对手', opponents, opponent) +
          '<p>跟紧有 VS 标记的对手。其他选手只参与速降排名。</p>') +
      select(
        'level',
        '赛道',
        levels.map((l) => mountains[l.zone] + ' · ' + l.name),
        level,
      ) +
      '<p>全程 ' +
      levels[level].length +
      ' m，分三段独立计时。每段快者得 1 分，同速不得分。总分高者获胜。速降成绩与奖励照常结算。</p>' +
      btn('go', (local ? '橙队出发' : '开始对战') + icon('start'), 'sk-primary'),
    'home',
    'sk-battle',
  )
}
function duelResult(d) {
  const row = (times, i) => (times[i] == null ? '—' : (segment(times, i) / 100).toFixed(2))
  const handover = d.recording && d.times.length === 3
  return (
    '<div class="sk-match"><b>' +
    d.me +
    '</b><i>' +
    (d.recording ? 'VS' : d.scores.join(' : ')) +
    '</i><b>' +
    (d.recording ? '蓝队' : d.vs) +
    '</b></div>' +
    '<div class="sk-rounds">' +
    d.marks
      .map(
        (line, i) =>
          '<div><b class="' +
          (d.points[i] > 0 ? 'best' : '') +
          '">' +
          row(d.times, i) +
          '</b><small>第 ' +
          (i + 1) +
          ' 段 / 秒</small><b class="' +
          (d.points[i] < 0 ? 'best' : '') +
          '">' +
          row(d.other, i) +
          '</b></div>',
      )
      .join('') +
    '</div>' +
    (handover ? btn('handover', '交给蓝队 · 开始追逐', 'sk-primary') : '') +
    '<div class="sk-grid">' +
    btn(
      d.first && d.times.length === 3 ? 'rematch' : 'again',
      d.recording ? '橙队重滑' : d.first && d.times.length !== 3 ? '蓝队重滑' : '再战一场',
    ) +
    btn('duel', '更换对手') +
    '</div><h3>本次速降</h3>'
  )
}
export function result(r, next, d) {
  const a = r.stats
  return panel(
    d ? d.verdict : a.won ? '冲线成功！' : '本次滑行',
    (d ? duelResult(d) : '') +
      `<h2>${r.stars ? stars(r.stars) + '　' : ''}${r.record ? '个人新纪录' : a.score + ' 分'}</h2>
 <p>${r.medal ? ['', '铜牌', '银牌', '金牌'][r.medal] + ' · 第 ' + a.rank + ' 名　·　' : ''}均速 ${((a.distance * 3.6) / a.elapsed).toFixed(1)} km/h　·　原最佳 ${r.previous ?? '—'}</p>
 ${stat('time distance top drop height air tricks combo hits score style ' + (a.questions ? 'accuracy' : a.gates || a.miss ? 'gates' : 'spin'), a)}
 <h3>+ ${r.xp} XP　　+ ${r.coins} ❄</h3><p>${[...r.badges, ...r.rewards, ...(r.gifts || [])].join(' · ')}</p>
 ${d ? '' : btn('again', '再来一次', 'sk-primary')}<div class="sk-grid">${next ? btn('advance', '下一关') : ''}${btn('replay', '查看回放')}${btn('gear', '更换装备')}${btn('map', '雪山地图')}${exit}</div>`,
    'home',
    'sk-result',
  )
}
