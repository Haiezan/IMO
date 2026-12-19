import { mountain } from "./mountain.js?v=20261220-flag1"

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

function flatMap(el){
  el.innerHTML='<div class="fr-flat"></div>'
  return {update(players){
    el.firstChild.innerHTML=[9,8,7,4,5,6,3,2,1,0].map(n=>
      `<div style="grid-column:${[1,2,3,4,4,3,2,1,2,3][n]};grid-row:${n>6?1:n>3?2:3}">${n===9?"⚑ ": ""}${n}<span>${players.map((p,i)=>p.pos===n&&!p.out?face(i):"").join("")}</span></div>`).join("")
  },stop(){el.innerHTML=""}}
}

window.mountFlagRace = function(box,{request,grade,key,showClock,volume}){
  const tab=sessionStorage.getItem(key)||crypto.getRandomValues(new Uint32Array(4)).join("-")
  sessionStorage.setItem(key,tab)
  const prefers=matchMedia("(prefers-reduced-motion: reduce)").matches
  let preset="local",count=2,config={subjects:{math:"",en:"",zh:""},mode:"turn",difficulty:"normal",pace:grade<3?35:20}
  let topics=null,room=null,map,dead=false,poll,expires=0,latest="",audio,quiet=prefers,flat=false
  let chain=Promise.resolve(),busy=false,choices=false,errCount=0
  box.innerHTML=`<section class="fr-game" aria-label="知识夺旗赛">
    <div class="fr-wrap">
      <div class="fr-head">
        <div class="fr-heading"><img src="flag-race/icon.svg" alt=""><div><h1>知识夺旗赛</h1><small>云顶山 · 家庭友谊赛</small></div></div>
        <div class="fr-tools">${button("view","平面棋盘")}${button("mute",quiet?"打开音效":"关闭音效")}${button("help","玩法说明")}
          ${button("back","返回乐园")}<button type="button" data-park="home" hidden>返回游戏乐园</button></div>
      </div>
      <div class="fr-main">
        <section class="fr-left"><div class="fr-frame">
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
  function createMap(){
    map?.stop()
    if(!flat){
      try{map=mountain(world,prefers)}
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
    map.update(list,r?.winners,r?.report,!!r)
    const scores=$(".fr-scores")
    scores.style.setProperty("--n",seats.length)
    scores.innerHTML=seats.map((p,i)=>{
      const turn=r?.turn===i,me=r&&!r.local&&r.me===i
      let info=r?.phase==="waiting"?(p.ready?"已准备":"待准备"):p.out?"已离开":(p.pos||0)+" 格"
      if(!r)info=preset==="local"?"起点":"房主"
      else if(!p.out&&r.phase!=="waiting"){
        if(r.phase==="done")info+=" · "+p.hits+" 对"
        else if(r.answered?.includes(i))info+=" · 已答"
        else if(r.extra)info+=r.playing?.includes(i)?" · 加赛":" · 观战"
        else if(r.config.mode==="turn")info+=p.ticket?" · 有票":" · 已用"
        else if(p.block===r.round)info+=" · 跟答"
        else if(r.buzz?.includes(i))info+=" · 抢到"
      }
      return `<div class="fr-person ${turn||r?.winners?.includes(i)?"fr-on":""}">${face(i)}<div><b>${e(p.name)}${me?" · 我":""}</b><small>${info}</small></div></div>`
    }).join("")
    $(".fr-tag").textContent=r?.code?"房间 "+r.code:"第 9 格夺旗"
    $(".fr-status").textContent=!r?"从山脚出发，登顶夺金旗":r.phase==="done"?(r.winners.length?"旗手 · "+r.winners.map(i=>names[i]).join("、"):"一起再挑战"):r.phase==="waiting"?"等待伙伴加入":r.extra?"金旗挑战 · "+r.extra+" / 2":(r.config.mode==="turn"?"轮流答":"抢答")+" · "+r.round+" / "+r.limit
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
    const desc=rush?"抢对走 2 格，跟答对走 1 格。抢错下一题只能跟答。":"答对走 2 格。每人一张飞索票，用票答对走 3 格。"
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
      note(desc+"最多 "+(rush?"8 题":"6 轮")+"，整轮答完再判胜负。")+
      action(online?"create":"local",online?"创建房间":"出发夺旗 →")
  }
  function heading(r){
    const label=r.extra?"加赛 "+r.extra+" / 2":r.config.mode==="turn"?"第 "+r.round+" 轮":"第 "+r.round+" 题"
    return `<div class="fr-kicker"><b>${label} · ${e(labels[r.subject])} ${e(r.topic)}</b><span class="fr-time"></span></div>`
  }
  function reveal(r){
    const summary=title(r.extra?"加赛揭晓":r.players.some(p=>p.pos===9)?"有人登顶了！":"本轮揭晓")
    const rows=r.report.map(a=>{
      const note=a.choice===null?"":a.choice?"你选了 "+e(a.choice):"超时未作答"
      const say=a.ok?(a.move?(a.ticket?"飞索 ":"")+"前进 "+a.move+" 格":"答对了"):(a.buzz?"抢答失误":"原地停留")
      return `<div class="fr-result"><strong>${face(a.seat)}${names[a.seat]} · ${say}</strong>
       ${r.config.mode==="turn"?`<p>${e(a.text)}</p><b>正确答案　${e(a.answer)}</b><small>${e(a.why)}</small>`:""}
       ${!a.ok&&note?"<small>"+note+"</small>":""}</div>`
    }).join("")
    const q=r.report[0]
    return heading({...r,subject:q.subject,topic:q.topic})+summary+
      (r.config.mode==="rush"?note(e(q.text)+"<br><b>答案　"+e(q.answer)+"</b><br>"+e(q.why)):"")+
      '<div class="fr-results">'+rows+'</div>'+action("next",r.confirmed?"等伙伴继续…":"继续 →",r.confirmed)
  }
  function done(r){
    const label=r.winners.length?r.winners.map(i=>names[i]).join("、")+(r.winners.length>1?"共同举旗！":"夺旗！"):"再试一局吧"
    const review=r.history.map((rows,i)=>{
      const missed=rows.filter(a=>!a.ok)
      if(!rows.length)return ""
      return `<details><summary>${names[i]} · 答对 ${r.players[i].hits} / ${r.round}　回看 ${missed.length} 道</summary>
        ${missed.map(a=>note(e(a.text)+"<br>我的选择　"+(e(a.choice)||"超时")+"<br><b>正确答案　"+e(a.answer)+"</b><br>"+e(a.why))).join("")||"全对，漂亮！"}</details>`
    }).join("")
    return title(label)+note(e(r.reason))+review+(r.host?action("again",r.local?"再来一局":"邀请原班人马再战"):note("房主可以再开一局。"))+button("leave","回到选科")
  }
  function roundPanel(r){
    const phase=r.phase,me=r.me
    if(phase==="waiting"){
      const p=r.players[me],ready=r.players.every(p=>p.ready)&&r.players.length>1
      return title("邀请伙伴来登山")+`<div class="fr-invite"><small>六位房间号</small><b>${e(r.code)}</b><span>${r.players.length} / 4 人已加入</span></div>`+
        note((r.config.mode==="turn"?"轮流答":"抢答")+" · "+Object.entries(r.config.subjects).map(([s,t])=>labels[s]+(t?"（"+e(t)+"）":"")).join("、")+"<br>每人点准备后，房主就能开始。新成员加入要重新准备。")+
        button("ready",p.ready?"取消准备":"我准备好了","",p.ready?"":"fr-primary")+(r.host?action("start","全员出发",!ready):"")
    }
    if(phase==="closed")return title("本局已结束")+note(e(r.reason))+action("leave","回到选科")
    if(phase==="done")return done(r)
    if(phase==="count")return title("准备出发！")+'<div class="fr-count fr-time"></div>'+note("答对向前走，到第 9 格夺金旗。")
    if(phase==="review")return reveal(r)
    const head=heading(r)
    if(phase==="sync")return title("大家就位…")+note("正在同步下一题。")
    if(!r.local&&!r.playing.includes(me))return head+title("一起看金旗挑战")+note("并列的伙伴正在加赛，稍后揭晓结果。")
    const seat=r.local?r.turn:me,mine=r.turn===seat,p=r.players[seat]
    if(phase==="choose"||phase==="pass"){
      if(!mine)return head+title("轮到"+names[r.turn]+"了")+note("等对方翻题后，你也可以试答。")
      const hasTicket=phase==="choose"&&p.ticket
      const message=r.extra?"金旗挑战只比对错，不用票，也不抢答。":phase==="pass"?
        (r.buzz.includes(seat)?"你抢到了，答对走 2 格。":"你是跟答，答对走 1 格。"):
        p.pos===8?"普通答对就能登顶！":hasTicket?"看知识点决定要不要用票。答错也会用掉这张票。":"走山路，答对前进 2 格。"
      return head+title((r.local?"交给":"轮到")+names[seat]+"作答")+note(message+(r.local?"<br>其他人请暂时移开视线。":""))+
        action("open",phase==="pass"?"我准备好了":"走山路 · 翻题")+(hasTicket?button("ticket","用飞索票 · 答对走 3 格","","fr-gold"):"")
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
    const status=trial?"试答 · 不影响比赛":r.extra?"金旗挑战":r.config.mode==="rush"?
      (r.buzz.includes(seat)?"抢答 · 答对走 2 格":"跟答 · 答对走 1 格"):r.boosted.includes(seat)?"飞索 · 答对走 3 格":"答对走 2 格"
    return head+`<div class="fr-who">${face(seat)}${names[seat]} · ${status}</div>`+q+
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
    if(changed)questionReader.stop()
    latest=stamp
    panel.dataset.token=r?.token||""
    root.dataset.phase=r?.phase||"setup"
    $('[data-fr="back"]').textContent=r?"离开本局":"返回乐园"
    scores()
    panel.innerHTML=r?roundPanel(r):topics?setup():title("正在读取题库…")
    if(changed&&r){
      if(r.phase==="review")cue()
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
        for(const s in config.subjects){
          const list=Object.keys(topics[s])
          if(!list.length)delete config.subjects[s]
          else if(!list.includes(config.subjects[s]))config.subjects[s]=list.every(k=>k.startsWith("教材"))?list[0]:""
        }
        if(!Object.keys(config.subjects).length)config.subjects.math=""
        if(!room)render(true)
      }
      if(value.room){
        room=value.room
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
      title("怎样夺到金旗？")+note("<b>轮流答</b>　每人每轮一题，最多 6 轮。答对走两格，翻题前可以用一次飞索票，答对多走一格。")+
      note("<b>抢答</b>　最多 8 题。亮灯后点抢答，抢对走两格，跟答对走一格。抢错下题只能跟答。同屏点自己的名字，再传递设备答题。")+
      note("<b>决胜</b>　有人到第九格后等本轮答完。按格数、常规答对数排名，再平手就加赛，最多两题后共同举旗。全场零正确不判胜。")+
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
    if(["preset","size","mode","sub"].includes(a)){
      warn("")
      choices=$(".fr-filters")?.open||false
      if(a==="preset")preset=v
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
    else if(a==="answer")send(a,{choice:Number(v)})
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
