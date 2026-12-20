import { mountain } from "./mountain.js?v=20261220-maps1"
import { townScene,townFlat } from "./town.js?v=20261220-maps1"

const names = ["小橘","小蓝","小紫","小青"]
const colors = ["#f3622b","#3479df","#9352d9","#008776"]
const labels = {math:"数学",en:"英语",zh:"语文",life:"常识"}
const e = s => String(s??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]))
const button = (a,t,v="",cls="",attr="") =>
  `<button type="button" class="${cls}" data-fr="${a}" data-val="${e(v)}" ${attr}>${t}</button>`
const select = (a,t,v,yes,disabled=false)=>button(a,t,v,"",`aria-pressed="${yes}" ${disabled?"disabled":""}`)
const action = (a,t,blocked=false)=>button(a,t,"","fr-primary",blocked?"disabled":"")
const group = (list,cls="")=>`<div class="fr-row ${cls}">${list.join("")}</div>`
const title = t=>`<h2>${t}</h2>`
const note = t=>`<p class="fr-note">${t}</p>`
const face = i=>`<svg viewBox="-26 -26 52 52" aria-hidden="true" class="fr-face">
  <path fill="${colors[i]}" d="M-22 3Q-26-8-20-24L-9-16Q0-20 9-16L21-24Q25-9 22 5Q21 22 0 22T-22 3Z"/>
  <path fill="#fff7de" d="M-19 2Q-9-3 0 6Q9-3 19 2Q14 18 0 18Q-14 18-19 2"/>
  <g fill="#203d3b"><circle cy="7" r="3"/><ellipse cx="-9" cy="1" rx="2.4" ry="3.2"/><ellipse cx="9" cy="1" rx="2.4" ry="3.2"/></g></svg>`

const games={
  summit:["登顶夺旗","飞索冲顶","第 9 格夺旗",'<path fill="#52ad7a" d="M2 38 16 14l10 15 6-10 12 19Z"/><path fill="#fffcde" d="m10 24 6-10 7 11-6-3-4 4Z"/><path stroke="#754628" stroke-width="3" d="M24 26V4"/><path fill="#ff9738" d="M25 5h18l-5 6 5 6H25Z"/>'],
  treasure:["宝箱探险","选路寻宝","收集最多宝石",'<path fill="#994927" d="M4 24v-7q0-8 8-8h22q8 0 8 8v19q0 3-3 3H7q-3 0-3-3Z"/><path fill="#fbb133" d="M4 19h38v6H4zM9 10h5v28H9zm23 0h5v28h-5z"/><path fill="#14b5ab" stroke="#fff7bf" stroke-width="2.5" d="m23 16 7 7-7 8-7-8Z"/>'],
  grid:["连线占旗","三旗连线","横竖斜连三旗",'<rect x="3" y="3" width="40" height="40" rx="9" fill="#d9d9fa"/><path stroke="#837cd0" stroke-width="2" d="M4 16h38M4 30h38M16 4v38M30 4v38"/><path stroke="#6247ae" stroke-width="4" d="m9 37 28-28"/><g fill="#ff8c37" stroke="#fff" stroke-width="1.6"><circle cx="9" cy="37" r="6"/><circle cx="23" cy="23" r="6"/><circle cx="37" cy="9" r="6"/></g>'],
  town:["小镇大亨","掷骰经营","总资产最高获胜",'<rect x="3" y="11" width="40" height="30" rx="6" fill="#ffd996"/><path fill="#e4603c" d="M1 20 17 4l15 16Z"/><path fill="#994e31" d="M11 27h9v14h-9z"/><rect x="22" y="17" width="22" height="22" rx="6" fill="#fffdf1" stroke="#227b81" stroke-width="2"/><g fill="#227b81"><circle cx="28" cy="23" r="2.3"/><circle cx="33" cy="28" r="2.3"/><circle cx="38" cy="33" r="2.3"/></g>'],
  storm:["风暴救援","全队合作","一起登顶",'<path fill="#5084bd" d="M11 30C0 30 0 14 10 14c3-15 23-14 25 1 13-1 12 16 1 16Z"/><path fill="#ef575d" stroke="white" stroke-width="2.5" d="M23 24C12 12 2 28 23 41 44 28 34 12 23 24Z"/>']
}
function rule(game,rush){
  if(game==="town")return "答对掷骰，买地建房收过路费，奇遇格抽事件。"+(rush?"抢对优先掷。":"")+"总资产最高获胜。"
  if(game==="grid")return "答对后轮流选空位落旗，横、竖或斜连三旗即胜。"+(rush?"抢对先落。":"每轮换先手。")+"无人连线比旗数。"
  if(game==="treasure")return "作答前选走 1 格或跳 2 格，答对开落点宝箱。"+(rush?"抢对多 1 颗。":"")+"有人登顶或轮数用尽，比宝石数。"
  if(game==="storm")return "至少半数答对全队走 1 格，全对走 2 格，否则失去一颗心。"+(rush?"抢对":"点火答对")+"再走 1 格，合力登顶。"
  return rush?"抢对走 2 格，跟答对走 1 格。抢错下一题只能跟答。":"答对走 2 格。每人一张飞索票，用票答对走 3 格。"
}
const previewChests=[0,2,3,1,4,2,1,3,2,4]
const hearts=n=>"♥".repeat(n)+"♡".repeat(3-n)
function gameMenu(selected){
  return Object.entries(games).map(([key,[name,tag,,art]])=>select("game",
    `<svg viewBox="0 0 46 46" aria-hidden="true">${art}</svg><span>${name}<small>${tag}</small></span>`,key,key===selected)).join("")
}
function gridView(flags,line=[],mine=false){
  return '<div class="fr-grid">'+flags.map((i,j)=>button("claim",i==null?j+1:face(i)+names[i],j+1,
    line.includes(j+1)?"fr-lit":"",`${mine&&i==null?"":"disabled"} aria-label="${j+1} 号${i==null?"空位":names[i]}"`)).join("")+"</div>"
}

function flatMap(el){
  el.innerHTML='<div class="fr-flat"></div>'
  return {update(players,winners,moves,active,{game,flags,line,chests,town}){
    if(game==="town"){townFlat(el.firstChild,players,town.tiles,town.die,face);return}
    el.firstChild.className="fr-flat"
    if(game==="grid"){el.firstChild.innerHTML=gridView(flags,line);return}
    el.firstChild.innerHTML=[9,8,7,4,5,6,3,2,1,0].map(n=>
      `<div style="grid-column:${[1,2,3,4,4,3,2,1,2,3][n]};grid-row:${n>6?1:n>3?2:3}">${n===9?"⚑ ": ""}${n}${game==="treasure"&&chests[n]?" ◆"+chests[n]:""}<span>${players.map((p,i)=>p.pos===n&&!p.out?face(i):"").join("")}</span></div>`).join("")
  },stop(){el.innerHTML=""}}
}

window.mountFlagRace = function(box,{request,grade,key,showClock,volume}){
  const tab=sessionStorage.getItem(key)||crypto.getRandomValues(new Uint32Array(4)).join("-")
  sessionStorage.setItem(key,tab)
  const prefers=matchMedia("(prefers-reduced-motion: reduce)").matches
  let preset="local",count=2,stride=1,config={game:"summit",theme:"meadow",subjects:{math:"",en:"",zh:""},mode:"turn",difficulty:"normal",pace:grade<3?35:20}
  let townMaps={},cardNames={},topics=null,room=null,map,dead=false,poll,expires=0,latest="",audio,quiet=prefers,flat=false
  let chain=Promise.resolve(),busy=false,choices=false,errCount=0
  box.innerHTML=`<section class="fr-game" aria-label="知识夺旗赛">
    <div class="fr-wrap">
      <div class="fr-head">
        <div class="fr-heading"><img src="flag-race/icon.svg" alt=""><div><h1>知识夺旗赛</h1><small>云顶山 · 家庭友谊赛</small></div></div>
        <div class="fr-tools">${button("view","平面棋盘")}${button("mute",quiet?"打开音效":"关闭音效")}${button("help","玩法说明")}
          ${button("back","返回乐园")}<button type="button" data-park="home" hidden>返回游戏乐园</button></div>
      </div>
      <div class="fr-games" role="group" aria-label="选择玩法"></div>
      <div class="fr-main">
        <section class="fr-left"><div class="fr-themes" role="group" aria-label="主题地图" hidden></div><div class="fr-frame">
          <div class="fr-world" role="img" aria-label="九格山路与立体棋子，位置见下方"></div>
          <div class="fr-tag"></div><div class="fr-status"></div>
        </div><div class="fr-scores"></div></section>
        <section class="fr-card"><div class="fr-alert" role="alert"></div>
          <div class="fr-panel" aria-live="polite">正在读取本年级题库…</div></section>
      </div>
      <div class="fr-foot">同屏使用当前账号时长 · 联网各自计时 · 本局不扣积分，也不写入练习记录</div>
    </div><dialog class="fr-dialog"></dialog>
  </section>`
  const root=box.querySelector(".fr-game")
  const $=s=>root.querySelector(s)
  const world=$(".fr-world"),panel=$(".fr-panel"),dialog=$(".fr-dialog")
  dialog.addEventListener("close",()=>{if(!dialog.open)dialog.replaceChildren()})
  const warn=s=>{$(".fr-alert").textContent=s}
  const themeKey=()=>room?.config.theme||config.theme||"meadow"
  const tiles=()=>room?.town?.tiles||townMaps[themeKey()]?.tiles||[]
  let sceneGame,sceneTheme
  function createMap(){
    sceneGame=room?.config.game||config.game
    sceneTheme=themeKey()
    map?.stop()
    if(!flat){
      try{map=sceneGame==="town"?townScene(world,prefers,sceneTheme,tiles()):mountain(world,prefers,sceneGame)}
      catch{flat=true}
    }
    if(flat)map=flatMap(world)
    $('[data-fr="view"]').textContent=flat?"三维棋盘":"平面棋盘"
    scores()
  }
  function players(){
    return room?.players||names.slice(0,preset==="local"?count:1).map(name=>({name,pos:0,ticket:true}))
  }
  function scores(){
    const seats=players(),r=room
    const list=seats.map(p=>({pos:p.pos||0,out:p.out}))
    const game=r?.config.game||config.game,flags=r?.flags||Array(9).fill(null)
    if(sceneGame!==game||game==="town"&&sceneTheme!==themeKey())return createMap()
    root.dataset.theme=game==="town"?themeKey():""
    root.dataset.game=game
    map.update(list,r?.winners,r?.report,!!r,{game,flags,town:r?.town||{tiles:tiles()},phase:r?.phase,turn:r?.turn,remaining:r?.remaining,line:r?.line||[],hearts:r?.hearts??3,chests:r?.chests||previewChests})
    world.setAttribute("aria-label",games[game][0]+"棋盘 · "+games[game][2])
    $(".fr-heading small").textContent=games[game][0]+" · "+(r?.local?"同屏":r?"联网":"云顶山")
    const scores=$(".fr-scores")
    scores.style.setProperty("--n",seats.length)
    scores.innerHTML=seats.map((p,i)=>{
      const turn=r?.turn===i,me=r&&!r.local&&r.me===i
      let info=r?.phase==="waiting"?(p.ready?"已准备":"待准备"):p.out?"已离开":(p.pos||0)+" 格"
      if(!r)info=preset==="local"?"起点":"房主"
      else if(game==="town"&&!p.out&&r.town){
        info="现金 "+p.cash+" · 总值 "+p.worth
        if(p.passCard)info+=" · 免租"
      }
      else if(!p.out&&r.phase!=="waiting"){
        if(game==="grid")info=flags.filter(a=>a===i).length+" 旗"
        if(game==="treasure")info+=" · "+p.gems+" 宝石"
        if(r.phase==="done"&&game!=="treasure")info+=" · "+p.hits+" 对"
        else if(r.phase==="claim"&&turn)info+=" · 落旗"
        else if(r.answered?.includes(i)&&r.phase!=="claim"&&r.phase!=="review")info+=" · 已答"
        else if(r.extra)info+=r.playing?.includes(i)?" · 加赛":" · 观战"
        else if(r.config.mode==="turn"&&["summit","storm"].includes(game))info+=game==="storm"?(p.ticket?" · 有火把":" · 已用"):(p.ticket?" · 有票":" · 已用")
        else if(p.block===r.round)info+=" · 跟答"
        else if(r.buzz?.includes(i))info+=" · 抢到"
      }
      return `<div class="fr-person ${turn||r?.winners?.includes(i)?"fr-on":""}">${face(i)}<div><b>${e(p.name)}${me?" · 我":""}</b><small>${info}</small></div></div>`
    }).join("")
    $(".fr-tag").textContent=(r?.code?"房间 "+r.code+" · ":"")+(game==="storm"?hearts(r?.hearts??3):game==="town"?townMaps[themeKey()]?.name||"小镇大亨":games[game][2])
    $(".fr-status").textContent=!r?games[game][0]+" · "+games[game][1]:r.phase==="done"?(r.winners.length?"旗手 · "+r.winners.map(i=>names[i]).join("、"):"一起再挑战"):r.phase==="waiting"?"等待伙伴加入":r.extra?"金旗挑战 · "+r.extra+" / 2":(r.config.mode==="turn"?"轮流答":"抢答")+" · "+r.round+" / "+r.limit
  }
  function setup(){
    const online=preset==="create",rush=config.mode==="rush",subs=config.subjects
    const types=group([select("preset","同屏玩","local",preset==="local"),select("preset","开房间","create",online),select("preset","加入房间","join",preset==="join")],"fr-tabs")
    if(preset==="join"){
      return types+title("和伙伴一起出发")+note("在同一个家庭站使用不同的学生账号登录，向房主要六位房间号。")+
        '<input class="fr-code" aria-label="六位房间号" placeholder="六位房间号" maxlength="6" inputmode="numeric" autocomplete="off">'+action("join","加入房间")
    }
    const picks=Object.keys(labels).map(s=>select("sub",(s in subs?"✓ ":"")+labels[s],s,s in subs,!Object.keys(topics[s]).length))
    const unavailable=Object.keys(labels).filter(s=>!Object.keys(topics[s]).length)
    const town=config.game==="town",theme=townMaps[themeKey()]
    const desc=town&&theme?`专属奇遇 · ${theme.events.join(" / ")}。答对后可用道具、掷骰经营，总资产最高获胜。`:rule(config.game,rush)
    const more=Object.keys(subs).map(s=>{
      const rows=Object.entries(topics[s])
      const hasBasic=rows.some(([k])=>!k.startsWith("教材"))
      return `<label>${labels[s]}<select data-topic="${s}">${hasBasic?'<option value="">本年级综合</option>':""}${rows.map(([k,n])=>`<option value="${e(k)}" ${subs[s]===k?"selected":""}>${e(k)} · ${n} 题</option>`).join("")}</select></label>`
    }).join("")
    return types+(online?note("2–4 个学生账号 · "+(rush?"同年级同题抢答":"可跨年级，各答本年级的题")):
      '<h3>几个人玩？</h3>'+group([2,3,4].map(n=>select("size",n+" 人",n,n===count))))+
      '<h3>怎么答？</h3>'+group([select("mode","轮流答","turn",!rush),select("mode","抢答","rush",rush)])+
      '<h3>想比哪几科？ <small>'+grade+' 年级 · 可多选</small></h3>'+group(picks,"fr-sub")+
      (unavailable.length?note(unavailable.map(s=>labels[s]).join("、")+"暂未开放，请检查家长设置或题量。"):"")+
      `<details class="fr-filters" ${choices?"open":""}><summary>细选范围 · ${Object.values(subs).filter(Boolean).map(e).join("、")||"本年级综合"}</summary>
        ${more}<label>题目难度<select data-setting="difficulty">${[["easy","轻松"],["normal","标准"],["hard","挑战"]].map(([v,l])=>`<option value="${v}" ${config.difficulty===v?"selected":""}>${l}</option>`).join("")}</select></label>
        <label>答题时间<select data-setting="pace"><option value="20">${rush?10:20} 秒</option><option value="35" ${config.pace===35?"selected":""}>${rush?15:35} 秒</option></select></label></details>`+
      note(desc+"最多 "+(town?(rush?"10 题":"8 轮"):(rush?"8 题":"6 轮"))+"。")+
      action(online?"create":"local",online?"创建房间":town?"出发去小镇 →":"出发夺旗 →")
  }
  function heading(r){
    const label=r.extra?"加赛 "+r.extra+" / 2":r.config.mode==="turn"?"第 "+r.round+" 轮":"第 "+r.round+" 题"
    return `<div class="fr-kicker"><b>${label} · ${e(labels[r.subject])} ${e(r.topic)}</b><span class="fr-time"></span></div>`
  }
  function reveal(r){
    const game=r.config.game
    const summary=title(game==="town"?"答对的玩家依次掷骰":r.extra?"加赛揭晓":game==="grid"?r.report.some(a=>a.ok)?"答对的伙伴可以落旗！":"本轮无人落旗":
      game==="storm"?(r.report[0].move?"全队前进 "+r.report[0].move+" 格":"风暴来袭，失去一颗心")+" · "+hearts(r.hearts):
      game==="treasure"?"宝箱结算":r.players.some(p=>p.pos===9)?"有人登顶了！":"本轮揭晓")
    const rows=r.report.map(a=>{
      const note=a.choice===null?"":a.choice?"你选了 "+e(a.choice):"超时未作答"
      const say=game==="town"?(a.ok?"获得 "+a.income+" 币和掷骰权":"原地停留"):r.extra?(a.ok?"答对了":"未答对"):game==="grid"?(a.ok?"获得落旗权":"未获落旗权"):
        game==="storm"?(a.ticket?"点火 · ":"")+(a.ok?"答对了":"未答对"):
        game==="treasure"&&a.ok?"走 "+a.move+" 格 · +"+a.gems+" 宝石":a.ok?(a.move?(a.ticket?"飞索 ":"")+"前进 "+a.move+" 格":"答对了"):(a.buzz?"抢答失误":"原地停留")
      return `<div class="fr-result"><strong>${face(a.seat)}${names[a.seat]} · ${say}</strong>
       ${r.config.mode==="turn"?`<p>${e(a.text)}</p><b>正确答案　${e(a.answer)}</b><small>${e(a.why)}</small>`:""}
       ${!a.ok&&note?"<small>"+note+"</small>":""}</div>`
    }).join("")
    const q=r.report[0]
    return heading({...r,subject:q.subject,topic:q.topic})+summary+
      (r.config.mode==="rush"?note(e(q.text)+"<br><b>答案　"+e(q.answer)+"</b><br>"+e(q.why)):"")+
      '<div class="fr-results">'+rows+'</div>'+action("next",r.confirmed?"等伙伴继续…":game==="town"&&r.report.some(a=>a.ok)?"去掷骰子 →":!r.extra&&game==="grid"&&r.report.some(a=>a.ok)?"去落旗 →":"继续 →",r.confirmed)
  }
  function townTable(r){
    const rows=r.players.map((p,i)=>({...p,i})).filter(p=>!p.out)
    rows.sort((a,b)=>b.worth-a.worth||b.hits-a.hits)
    return '<div class="fr-ledger">'+rows.map(p=>{
      const count=r.town.tiles.filter(t=>t.owner===p.i).length
      return `<div>${face(p.i)}<span>${p.name} · ${count} 块地<small>现金 ${p.cash} ＋ 地产 ${p.worth-p.cash}</small></span><b>${p.worth} 币</b></div>`
    }).join("")+"</div>"
  }
  const badges={
    meadow:'<path fill="#ffce79" d="M12 36h18L25 14H17Z"/><path fill="#df6336" d="M10 17 21 6l11 11Z"/><path stroke="#82472b" stroke-width="3" d="m8 6 26 22M34 6 8 28"/><circle cx="21" cy="17" r="4" fill="white"/>',
    coral:'<path fill="#f05443" d="M12 32 16 7h11l4 25Z"/><path stroke="white" stroke-width="5" d="M15 15h13m-14 9h15"/><path fill="#214c77" d="M10 9 21 1l12 8Z"/><path stroke="#14a9ba" fill="none" stroke-width="4" d="M2 32q5 6 10 0t10 0t10 0t10 0"/>',
    snow:'<path fill="#3874a0" d="M0 35 18 5l10 15 6-6 8 21Z"/><path fill="white" d="M8 22 18 5l10 15-6-2-4 6-4-5Z"/><circle cx="32" cy="7" r="4" fill="#78c4e0"/>',
    orbit:'<circle fill="#8b64ce" cx="21" cy="21" r="14"/><ellipse cx="21" cy="21" rx="21" ry="6" transform="rotate(-28 21 21)" fill="none" stroke="#f9b441" stroke-width="3"/><circle cx="9" cy="6" r="3" fill="#8061d0"/>'
  }
  function themeMenu(){
    const picker=$(".fr-themes")
    picker.hidden=!!room||config.game!=="town"||preset==="join"
    if(!picker.hidden)picker.innerHTML=Object.entries(townMaps).map(([key,m])=>
      select("theme",`<svg viewBox="0 0 42 42" aria-hidden="true">${badges[key]}</svg>${e(m.name)}`,key,key===themeKey())).join("")
  }
  const cardArt={
    aim:'<rect x="4" y="4" width="28" height="28" rx="7" fill="white"/><path d="M11 11h.1M25 11h.1M18 18h.1M11 25h.1M25 25h.1" stroke-width="5"/>',
    boost:'<path fill="#ffcd58" d="M20 2 5 21h11l-2 13 17-21H19Z"/>',
    coupon:'<path fill="#fff" d="M6 4h23v28l-6-4-5 4-6-4-6 4Z"/><path d="M12 10h11m-11 6h7"/><circle cx="26" cy="23" r="6" fill="#ffcf4e"/>',
    build:'<path fill="#fff" d="M6 16 18 6l12 10v15H6Z"/><path fill="#ffb278" d="M2 17 18 3l16 14-4 3-12-10-12 10Z"/><path d="M14 30V20h8v10"/>',
    market:'<path fill="#fff" d="M5 14h11L31 6v22l-15-7H5ZM9 21h6l4 11h-7Z"/><path d="M17 14v7"/>'
  }
  function townHand(t,p,i,phase){
    if(!t.hand)return ""
    const hand=t.hand.map(k=>cardNames[k]).join("、")||"已用完"
    if(t.used)return note("本次已用 · "+e(cardNames[t.used])+"<br>手牌 · "+hand)
    if(!t.hand.length)return note("手牌已用完，经过车站或遇到道具补给可抽卡。")
    const roll=phase==="roll",lot=t.tiles[p.pos],owned=t.tiles.filter(l=>l.owner===i)
    const counts=k=>t.hand.filter(c=>c===k).length
    const label=(key,detail)=>`<svg aria-hidden="true" viewBox="0 0 36 36" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round">${cardArt[key]}</svg>
      <span>${cardNames[key]}${counts(key)>1?" ×"+counts(key):""}<small>${detail}</small></span>`
    const play=(key,detail,disabled=false)=>counts(key)?
      button("card",label(key,detail),key,"",disabled?"disabled":""):""
    const options=(key,list)=>counts(key)?`<details><summary data-val="${key}">${label(key,key==="aim"?"选点数 ▾":"免费建一层 ▾")}</summary>
      <div>${list.join("")}</div></details>`:""
    const lots=t.tiles.map((l,j)=>l.owner===i&&l.nextRent?button("construct",l.name+" ＋1层",j):"").filter(Boolean)
    const actions=roll?play("boost","掷骰多走 3 格")+options("aim",Array.from({length:6},(_,j)=>{
      const dest=t.tiles[(p.pos+j+1)%t.tiles.length]
      return button("aim",(j+1)+" · "+dest.name,j+1)
    })):
      (lot.price&&lot.owner==null?play("coupon","省 60 · "+(lot.price-60)+" 币买地",p.cash<lot.price-60):"")+
      (owned.length?play("market","立即收 "+owned.length*40+" 币"):"")+
      (lots.length&&!t.built?options("build",lots):"")
    return `<div class="fr-hand"><b>手牌 ${t.hand.length} · 每次移动限用一张</b>
      ${actions?'<div class="fr-plays">'+actions+'</div>':""}
      <small>持有 · ${hand}</small></div>`
  }
  function townPanel(r){
    const {town:t,turn:i,phase}=r,p=r.players[i],mine=r.local||i===r.me,lot=t.tiles[p.pos]
    const head=`<div class="fr-kicker"><b>第 ${r.round} / ${r.limit} 轮 · 小镇大亨</b><span class="fr-time"></span></div>
      <div class="fr-who">${face(i)}${p.name} · 现金 ${p.cash} 币${p.passCard?" · 免租券":""}</div>`
    if(phase==="moving")return head+title(t.used?cardNames[t.used]+" · 前进 "+t.steps+" 格":"骰子出发！")+note("经过车站可领 120 币并抽一张道具卡。")
    if(phase==="miss"||phase==="roll"){
      const row=r.report.find(a=>a.seat===i)
      const miss=phase==="miss"
      return head+title(miss?"这次停留在原地":"答对了！＋"+row.income+" 币")+
        (r.config.mode==="turn"?note(e(row.text)+"<br><b>答案　"+e(row.answer)+"</b><br>"+e(row.why)):"")+
        (mine?(miss?action("finish","结束回合"):townHand(t,p,i,phase)+button("roll","掷骰子","","fr-gold")):
          note("等待"+p.name+(miss?"结束回合":"掷骰子")+"…"))+
        (miss?"":"<small>倒计时结束后自动掷骰。</small>")
    }
    const sale=lot.price>0&&lot.owner==null
    const rent=lot.price?`<b>${sale?"地价 "+lot.price:names[lot.owner]+" · "+lot.level+" 层"}　过路费 ${lot.rent} 币</b>`:""
    const build=t.tiles.map((l,k)=>l.owner===i&&l.nextRent?
      button("build",`${l.name} · 建第 ${l.level+1} 层　租 ${l.rent} → ${l.nextRent}`,k,"",p.cash<t.cost?"disabled":""):"").join("")
    return head+title(`掷出 ${t.die} 点${t.used==="boost"?" ＋3":""} · ${t.event?`<span class="fr-event">${e(t.event)}</span>`:e(lot.name)}`)+note(e(t.message)+(rent?"<br>"+rent:""))+
      (mine?townHand(t,p,i,phase):"")+
      (mine&&sale?action("buy",p.cash<lot.price?"小镇币不足":"买下"+lot.name+" · "+lot.price+" 币",p.cash<lot.price):"")+
      (mine&&build&&!t.built?`<div class="fr-build"><b>建房 · 每层 ${t.cost} 币</b><small>每回合可在自己的一块地上盖一层</small>${build}</div>`:"")+
      (mine?button("finish","结束回合 →","","fr-gold"):note("等待"+p.name+"经营…"))+
      '<div class="fr-news">'+t.news.slice(0,3).map(n=>"<small>"+e(n)+"</small>").join("")+"</div>"
  }
  function done(r){
    const label=r.config.game==="storm"?(r.winners.length?"全队救援成功！":"救援未完成"):r.winners.length?r.winners.map(i=>names[i]).join("、")+(r.winners.length>1?"共同举旗！":"夺旗！"):"再试一局吧"
    const review=r.history.map((rows,i)=>{
      const missed=rows.filter(a=>!a.ok)
      if(!rows.length)return ""
      return `<details><summary>${names[i]} · 答对 ${r.players[i].hits} / ${r.round}　回看 ${missed.length} 道</summary>
        ${missed.map(a=>note(e(a.text)+"<br>我的选择　"+(e(a.choice)||"超时")+"<br><b>正确答案　"+e(a.answer)+"</b><br>"+e(a.why))).join("")||"全对，漂亮！"}</details>`
    }).join("")
    return title(label)+note(e(r.reason))+(r.config.game==="town"?townTable(r):r.config.game==="grid"?gridView(r.flags,r.line):"")+review+(r.host?action("again",r.local?"再来一局":"邀请原班人马再战"):note("房主可以再开一局。"))+button("leave","回到选科")
  }
  function roundPanel(r){
    const phase=r.phase,me=r.me,game=r.config.game,rush=r.config.mode==="rush",rules=rule(game,rush)
    if(phase==="waiting"){
      const p=r.players[me],ready=r.players.every(p=>p.ready)&&r.players.length>1
      return title(games[game][0]+" · 邀请伙伴")+`<div class="fr-invite"><small>六位房间号</small><b>${e(r.code)}</b><span>${r.players.length} / 4 人已加入</span></div>`+
        note((r.config.mode==="turn"?"轮流答":"抢答")+" · "+Object.entries(r.config.subjects).map(([s,t])=>labels[s]+(t?"（"+e(t)+"）":"")).join("、")+"<br>"+rules+"<br>每人点准备后，房主就能开始。")+
        button("ready",p.ready?"取消准备":"我准备好了","",p.ready?"":"fr-primary")+(r.host?action("start","全员出发",!ready):"")
    }
    if(phase==="closed")return title("本局已结束")+note(e(r.reason))+action("leave","回到选科")
    if(phase==="done")return done(r)
    if(phase==="count")return title("准备出发！")+'<div class="fr-count fr-time"></div>'+note(rules)
    if(phase==="review")return reveal(r)
    if(["roll","land","miss","moving"].includes(phase))return townPanel(r)
    if(phase==="claim"){
      const mine=r.local||me===r.turn
      return `<div class="fr-kicker"><b>第 ${r.round} 轮 · 连线占旗</b><span class="fr-time"></span></div>`+
        title(names[r.turn]+(mine?"，选一个空位落旗":"正在选旗位"))+gridView(r.flags,r.line,mine)+
        note("横、竖、斜连三旗即胜。超时将随机选一个空位。")
    }
    const head=heading(r)
    if(phase==="sync")return title("大家就位…")+note("正在同步下一题。")
    if(!r.local&&!r.playing.includes(me))return head+title("一起看金旗挑战")+note("并列的伙伴正在加赛，稍后揭晓结果。")
    const seat=r.local?r.turn:me,mine=r.turn===seat,p=r.players[seat]
    if(phase==="choose"||phase==="pass"){
      if(!mine)return head+title("轮到"+names[r.turn]+"了")+note("等对方翻题后，你也可以试答。")
      const hasTicket=phase==="choose"&&p.ticket
      const message=r.extra?"金旗挑战只比对错，不用票，也不抢答。":
        game!=="summit"?(r.buzz.includes(seat)?"你抢到了！":"")+rules:phase==="pass"?
        (r.buzz.includes(seat)?"你抢到了，答对走 2 格。":"你是跟答，答对走 1 格。"):
        p.pos===8?"普通答对就能登顶！":hasTicket?"看知识点决定要不要用票。答错也会用掉这张票。":"走山路，答对前进 2 格。"
      return head+title((r.local?"交给":"轮到")+names[seat]+"作答")+note(message+(r.local?"<br>其他人请暂时移开视线。":""))+
        action("open",phase==="pass"?"我准备好了":game==="summit"?"走山路 · 翻题":"翻题作答")+(hasTicket?button("ticket",game==="storm"?"点火把 · 本局仅一次":"用飞索票 · 答对走 3 格","","fr-gold"):"")
    }
    const q=`<p class="fr-question">${e(r.text)}</p>`
    if(phase==="read"||phase==="buzz"){
      const enabled=phase==="buzz"
      const keys=(r.local?r.playing:[me]).map(i=>{
        const blocked=r.players[i].block===r.round
        return button("buzz",blocked?names[i]+" · 跟答":r.buzz.includes(i)?"抢到了":r.local?names[i]+" 抢！":"抢答！",i,
          enabled?"fr-gold":"",blocked||!enabled||r.buzz.includes(i)?"disabled":"")
      })
      return head+q+note(r.options.map((x,i)=>"ABC"[i]+"　"+e(x)).join("<br>"))+
        title(enabled?"现在抢答！":"先读题，等亮灯")+group(keys,"fr-buzz")+(r.local&&enabled?button("skip","都不抢，一起跟答"):"")
    }
    const trial=r.turn!=null&&!mine,submitted=trial?r.trial:r.answered.includes(seat)
    const strategy=game==="treasure"&&!r.extra&&!trial&&!submitted
    const paths=strategy?group([1,2].filter(d=>p.pos+d<=9).map(d=>{
      const cell=p.pos+d
      return select("stride",`<span>${d===1?"走一格":"跳两格"}<small>第 ${cell} 格 · ${r.chests[cell]||"空"}${r.chests[cell]?" 宝石":"箱"}</small></span>`,d,d===stride)
    }),"fr-paths"):""
    const status=trial?"试答 · 不影响比赛":r.extra?"金旗挑战":
      game==="town"?(r.buzz.includes(seat)?"抢对先掷 · ＋80 币":"答对掷骰 · ＋50 币"):
      game==="treasure"?(r.buzz.includes(seat)?"抢对多 1 颗 · ":"")+"先选路，再答题":
      game==="grid"?(r.buzz.includes(seat)?"抢对先落旗":"答对可以落旗"):
      game==="storm"?(r.boosted.includes(seat)?"已点火把":r.buzz.includes(seat)?"抢对助力":"合力登顶")+" · "+hearts(r.hearts):
      r.config.mode==="rush"?
      (r.buzz.includes(seat)?"抢答 · 答对走 2 格":"跟答 · 答对走 1 格"):r.boosted.includes(seat)?"飞索 · 答对走 3 格":"答对走 2 格"
    return head+`<div class="fr-who">${face(seat)}${names[seat]} · ${status}</div>`+paths+q+
      (submitted?note("已提交，等其他人答完一起揭晓。"):
        r.options.map((x,j)=>button("answer","<b>"+"ABC"[j]+"</b>"+e(x),j,"fr-pick")).join("")+
        (r.config.mode==="turn"&&!/拼音|字音|辨音|读音/.test(r.topic+r.text)?button("speak","朗读题目","","fr-link"):""))
  }
  function cue(win=false){
    if(!audio||quiet||!volume())return
    const t=audio.currentTime
    for(const [i,n] of (win?[523,659,784,1046]:[523,697]).entries()){
      const o=audio.createOscillator(),g=audio.createGain(),start=t+i*.107
      o.frequency.value=n
      g.gain.setValueAtTime(Math.min(.12,volume()*.001),start)
      g.gain.exponentialRampToValueAtTime(.0001,start+.29)
      o.connect(g).connect(audio.destination)
      o.start(start);o.stop(start+.32)
    }
  }
  function render(force=false){
    if(dead)return
    const r=room,stamp=JSON.stringify(r?{...r,remaining:0}:null)
    if(!force&&stamp===latest)return
    const changed=panel.dataset.token!==r?.token
    if(changed){questionReader.stop();stride=1}
    const menu=$(".fr-games")
    menu.hidden=!!r||preset==="join"
    if(!menu.hidden)menu.innerHTML=gameMenu(config.game)
    themeMenu()
    latest=stamp
    panel.dataset.token=r?.token||""
    root.dataset.phase=r?.phase||"setup"
    $('[data-fr="back"]').textContent=r?"离开本局":"返回乐园"
    scores()
    panel.innerHTML=r?roundPanel(r):topics?setup():title("正在读取题库…")
    if(changed&&r){
      if(r.phase==="review"||r.phase==="land"||r.phase==="roll")cue()
      if(r.phase==="done")cue(true)
      if(r.phase==="buzz")cue()
      if(r.phase!=="buzz")root.scrollTop=0
    }
    tick()
  }
  function tick(){
    if(!room)return
    const seconds=Math.max(0,Math.ceil((expires-performance.now())/1000))
    const time=$(".fr-time")
    if(time){
      const label=room.phase==="count"?String(seconds||"走！"):seconds+" 秒"
      if(time.textContent!==label)time.textContent=label
    }
  }
  const timer=setInterval(tick,100)
  function schedule(){
    clearTimeout(poll)
    if(dead||!room||room.phase==="closed")return
    const ms=room.phase==="waiting"||room.phase==="done"?950:room.local?950:450
    const left=expires-performance.now()
    let delay=room.remaining?Math.max(55,Math.min(ms,left+15)):ms
    if(room.phase==="buzz")delay=120
    if(room.phase==="moving")delay=Math.min(delay,250)
    if(room.phase==="sync"&&!room.loaded)delay=10
    if(errCount>0)delay=1300
    poll=setTimeout(()=>send(room.phase==="sync"&&!room.loaded?"loaded":"poll"),delay)
  }
  function send(cmd,extra={}){
    const passive=["poll","loaded","resume","catalog"].includes(cmd)
    if(!passive&&busy)return
    if(!passive){busy=true;warn("")}
    const d={op:"flag-race",cmd,tab,code:room?.code||"",token:room?.token,...extra}
    chain=chain.then(async()=>{
      if(dead)return
      clearTimeout(poll)
      const value=await request(d)
      if(dead)return
      if(errCount||!passive)warn("")
      errCount=0
      if(value.clock)showClock(value.clock)
      if(value.gone||cmd==="leave"){
        room=null
        warn(value.gone||"")
        render(true)
        send("catalog")
        return
      }
      if(value.topics){
        topics=value.topics
        townMaps=value.townMaps||{}
        cardNames=value.townCards||{}
        for(const s in config.subjects){
          const list=Object.keys(topics[s])
          if(!list.length)delete config.subjects[s]
          else if(!list.includes(config.subjects[s]))config.subjects[s]=list.every(k=>k.startsWith("教材"))?list[0]:""
        }
        if(!Object.keys(config.subjects).length)config.subjects.math=""
        if(room?.phase==="waiting"&&room.config.game==="town")createMap()
        render(true)
      }
      if(value.room){
        room=value.room
        if(cmd==="resume"&&room.host){
          config={...room.config,subjects:{...room.config.subjects}}
          preset=room.local?"local":"create"
          if(room.local)count=room.players.length
        }
        expires=performance.now()+room.remaining
        render()
      }
    }).catch(err=>{
      if(dead)return
      warn(err.message)
      if(passive)errCount++
      if(!room&&!topics)panel.innerHTML=action("catalog","重新读取题库")
    }).finally(()=>{
      if(!passive)busy=false
      schedule()
    })
  }
  function modal(exit=false){
    dialog.innerHTML=exit?
      title("要离开本局吗？")+note("离开后不能中途加入。剩下不足两人时比赛中止。")+action("close","继续比赛")+button("leave","确认离开"):
      title("怎样夺到金旗？")+Object.entries(games).map(([k,[name]])=>note("<b>"+name+"</b>　"+rule(k,(room?.config||config).mode==="rush")+
        ({town:"每人 500 币。轮答 8 轮，抢答 10 题。答对得 50 币，抢对得 80 币。每人开局有五张道具，每次移动限用一张。掷骰前用定点骰选点数或用加速卡多走三格。落地后地契卡购地省 60，施工卡免费建一层，招商卡每处地产赚 40。经过车站得 120 币并抽卡，奇遇也能抽卡，满六张后新卡换 50 币。免租券自动生效。踩到他人地产自动付租，最多扣完现金。每次移动可花 100 币加盖一层，最高两层，租金每层加 50。总资产为现金、原地价和每层 120 币的房产价值之和，同资产比答对数，仍相同则并列。",treasure:"同轮到达，每人拿满。箱子随后清空。宝石相同比答对数。",storm:"三颗心，每人轮答有一支火把，翻题就消耗。每轮最多额外走一格，未达半数时不加步。爱心或轮数用尽前须登顶。",grid:"每人每轮最多落一旗，先连线即胜。超时随机落旗，棋盘满或轮数用尽比旗数。",summit:"先比位置，同格比答对数。"}[k]))).join("")+
      note("<b>轮流答</b>　每人每轮一题，每轮轮换先手。")+
      note("<b>抢答</b>　亮灯后点抢答，抢错下题只能跟答。同屏点自己的名字，再传递设备答题。")+
      note("<b>决胜</b>　除小镇大亨外，个人赛平手就加赛，最多两题后共同举旗。全场零正确不判胜。")+
      note("按 A / B / C 作答。联网可按空格抢答，同屏按 1–4 抢答。打开说明时赛局仍在计时。")+action("close","知道了")
    dialog.showModal()
  }
  function press(b){
    if(!b||b.disabled||dead)return
    const a=b.dataset.fr,v=b.dataset.val
    if(!audio&&!quiet&&window.AudioContext)try{audio=new AudioContext()}catch{}
    if(a==="back"){
      if(room&&!["closed","done","waiting"].includes(room.phase))modal(true)
      else if(room)send("leave")
      else $('[data-park="home"]').click()
      return
    }
    if(a==="help"){modal();return}
    if(a==="close"){dialog.close();return}
    if(a==="leave"){dialog.close();send("leave");return}
    if(a==="view"){flat=!flat;createMap();return}
    if(a==="mute"){quiet=!quiet;b.textContent=quiet?"打开音效":"关闭音效";return}
    if(a==="speak"){
      const q=room
      const parts=questionReader.prompt(q)
      q.options.forEach((x,j)=>parts.push({lang:"zh-CN",text:"选项"+(j+1)},...questionReader.optionText(q,x)))
      questionReader.play(parts,()=>warn("暂时无法朗读，可以直接看题作答。"))
      return
    }
    if(["preset","size","mode","sub","game","theme"].includes(a)){
      warn("")
      choices=$(".fr-filters")?.open||false
      if(a==="preset")preset=v
      if(a==="game")config.game=v
      if(a==="theme")config.theme=v
      if(a==="size")count=Number(v)
      if(a==="mode")config.mode=v
      if(a==="sub"){
        if(v in config.subjects){
          if(Object.keys(config.subjects).length===1){warn("至少选一科。");return}
          delete config.subjects[v]
        }else{
          const keys=Object.keys(topics[v])
          config.subjects[v]=keys.every(k=>k.startsWith("教材"))?keys[0]:""
        }
      }
      render(true)
      $(`[data-fr="${a}"][data-val="${v}"]`)?.focus({preventScroll:true})
      return
    }
    if(a==="join"){
      const code=$(".fr-code").value.trim()
      if(!/^\d{6}$/.test(code)){warn("请输入六位房间号。");return}
      send(a,{code})
    }else if(a==="local"||a==="create")send(a,{...config,count})
    else if(a==="ready")send(a,{ready:!room.players[room.me].ready})
    else if(a==="open"||a==="ticket")send("open",{ticket:a==="ticket"})
    else if(a==="stride"){stride=Number(v);render(true)}
    else if(a==="aim")send("roll",{card:"aim",cell:Number(v)})
    else if(a==="construct")send("build",{card:"build",cell:Number(v)})
    else if(a==="card"){
      if(v==="market")send("market")
      else send(v==="coupon"?"buy":"roll",{card:v})
    }
    else if(a==="claim"||a==="build")send(a,{cell:Number(v)})
    else if(a==="answer")send(a,{choice:Number(v),stride})
    else if(a==="buzz")send(a,{seat:Number(v)})
    else send(a)
  }
  root.addEventListener("click",event=>{
    const b=event.target.closest("[data-fr]")
    if(b&&event.detail<=1)press(b)
  })
  root.addEventListener("change",event=>{
    const control=event.target
    if(!control.matches("select"))return
    if(control.dataset.setting)config[control.dataset.setting]=control.dataset.setting==="pace"?Number(control.value):control.value
    if(control.dataset.topic)config.subjects[control.dataset.topic]=control.value
    choices=true
    render(true)
  })
  function keys(event){
    if(dead||dialog.open||event.repeat||event.altKey||event.ctrlKey||event.metaKey)return
    const k=event.key.toLowerCase()
    if(event.target.matches("select,input")){
      if(k==="enter"&&event.target.matches(".fr-code"))press($('[data-fr="join"]'))
      return
    }
    let b
    if(room?.phase==="buzz"&&(room.local?/^[1-4]$/.test(k):k===" "))
      b=room.local?$(`[data-fr="buzz"][data-val="${Number(k)-1}"]`):$('[data-fr="buzz"]')
    if(room?.phase==="answer"&&/^[abc]$/.test(k))b=$(`[data-fr="answer"][data-val="${"abc".indexOf(k)}"]`)
    if(b){event.preventDefault();press(b)}
  }
  window.addEventListener("keydown",keys)
  world.addEventListener("webglcontextlost",event=>{
    event.preventDefault()
    if(!dead&&!flat){flat=true;createMap()}
  })
  createMap()
  send("resume")
  send("catalog")
  return ()=>{
    dead=true
    window.removeEventListener("keydown",keys)
    clearTimeout(poll);clearInterval(timer)
    questionReader.stop()
    map.stop()
    audio?.close().catch(()=>{})
    if(room)request({op:"flag-race",cmd:"leave",tab,code:room.code}).catch(()=>{})
  }
}
