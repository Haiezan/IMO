/* All players share a single server clock. Keep the canvas and the IME input
   mounted across snapshots, and never guess who should receive the answer. */
"use strict";
function mountGuess(box,{owner,level,showClock,live,parkClient}) {
  const visionKey="guess-vision:"+owner;
  let vision=sessionStorage.getItem(visionKey)==="yes";
  let state={},words=[],board,view="",disposed=false,nextPoll,tail=Promise.resolve(),waiting=0;
  let offline=false,blocked=false,clearNotice,confirmTimer;
  box.innerHTML=`<section class="guess-game" aria-label="你画我猜">
    <header class="gg-bar">
      <button type="button" data-park="home" class="gg-ghost">‹ 游戏乐园</button>
      <strong>你画我猜</strong>
      <button type="button" data-gg="leave" class="gg-ghost" hidden>退出房间</button>
      <button type="button" data-gg="rules" class="gg-ghost">怎么玩？</button>
    </header>
    <div class="gg-rules" hidden>
      <b>画图不写字，猜词不说答案</b>
      <p>每人当一次画家，每回合 60 秒。15 秒后公布类别。猜对得 10 分，每有一人猜对，画家得 5 分。所有人猜中就提前揭晓。</p>
      <p>只在本局计分。AI 画友按笔顺画简笔画，猜词时根据画面和公开提示做图形匹配。开启本机视觉后，还可以让本地模型看一次你的画。</p>
      <p>只把房间码告诉认识的伙伴。别人能看到你的画，请别画个人信息。返回乐园可短暂离开，退出房间会让出座位。</p>
    </div>
    <div class="gg-note" role="status" hidden></div>
    <div class="gg-content"><p>正在找回画室…</p></div>
  </section>`;
  const root=box.querySelector(".guess-game"), $=s=>root.querySelector(s);
  const content=$(".gg-content"), notice=$(".gg-note");
  const here=()=>!disposed&&live()&&root.isConnected;
  const player=id=>state.players?.find(p=>p.id===id);
  const name=id=>player(id)?.name||"离开的画友";
  const isHost=()=>state.me===state.host;
  const button=(action,label,cls="",extra="")=>
    `<button type="button" class="${cls}" data-gg="${action}" ${extra}>${label}</button>`;
  const art='<img class="gg-friends" src="guess-friends.svg" alt="">';
  function note(text,sticky=false){
    clearTimeout(clearNotice);
    notice.textContent=text;
    notice.hidden=!text;
    if(!sticky)clearNotice=setTimeout(()=>{notice.hidden=true;},3800);
  }
  function option(){
    return state.visionAvailable?`<label class="gg-opt"><input type="checkbox" data-vision ${vision?"checked":""}>
      允许本机视觉模型看我的画，每回合最多一次</label>`:"";
  }
  function welcome(){
    return `<div class="gg-intro">
      <div><span class="gg-overline">2 – 6 人　·　每人 60 秒</span>
        <h2>你画<span>我猜</span></h2>
        <p>一人挥笔，大家开猜。<br>先画个圈，让伙伴猜猜会变成什么？</p>
      </div>${art}
    </div>
    <div class="gg-choices">
      <section><h3>开一间画室</h3><p>用房间码邀请伙伴，随时搭配 AI 画友。</p>
        <div class="gg-actions">${button("create","创建房间","gg-primary")}${button("solo","和 AI 玩","gg-gold")}</div>
      </section>
      <form data-join><h3>加入朋友的画室</h3><p>使用不同的学生账号，在同一家庭主机里玩。</p>
        <div class="gg-actions"><input name="code" maxlength="6" autocomplete="off" inputmode="numeric"
          placeholder="六位房间码" aria-label="六位房间码" required pattern="[0-9]{6}"><button class="gg-primary">加入</button></div>
      </form>
    </div>${option()}`;
  }
  function face(p,i){
    return `<span class="gg-face gg-f${i}${p.bot?" gg-bot":""}" aria-hidden="true"><i></i></span>`;
  }
  function room(){
    const done=state.phase==="done", host=isHost();
    const people=[...state.players].sort((a,b)=>done?b.score-a.score:a.bot-b.bot);
    const results=state.results||[];
    const best=results.filter(p=>p.score===results[0].score).map(p=>p.name);
    const add=people.length<6 && people.filter(p=>p.bot).length<4;
    const prompt=people.length>1?"每人轮流画一次，大家一起猜。":"邀请伙伴或添加 AI 画友，满 2 人就能开始。";
    return `<div class="gg-lobby">
      <div class="gg-invite"><div>
        <span class="gg-overline">${done?"本局成绩":"画友集合"}　${people.length} / 6</span>
        <h2>${done?(results[0]?.score?best.join("、")+" 领先！":"下局再接再厉！"):"分享房间码"}</h2>
        <p>${done?"最后一题是「"+state.answer+"」。本局分数不计入学习积分。":prompt}</p>
      </div><button type="button" data-gg="copy" class="gg-code" aria-label="复制房间码 ${state.code}">
        <span>${state.code}</span><small>点击复制房间码</small>
      </button></div>
      ${done?'<p class="gg-podium">'+results.map(p=>p.name+" "+p.score+" 分").join("　·　")+"</p>":""}
      <div class="gg-seats">${people.map((p,i)=>`<div class="gg-seat${p.id===state.me?" gg-me":""}">
        ${face(p,i)}<div><b>${p.name}${p.id===state.me?" · 我":""}</b>
        <small>${p.bot?"AI 画友":p.id===state.host?"房主":"画友"}${p.online?"":" · 暂离"}</small></div>
        ${host&&p.bot?button("remove","×","gg-remove",'data-seat="'+p.id+'" aria-label="移除 '+p.name+'"'):""}
      </div>`).join("")}
      ${host&&add?button("add","＋ 添加 AI 画友","gg-add"):""}</div>
      <div class="gg-lobby-foot"><div>${option()}
        <p>AI 画友会画也会猜。只有画家能看到题目。</p></div>
        ${host?button("start",done?"再玩一局":"开始游戏","gg-primary",people.length<2?"disabled":""):"<strong>等房主开始游戏…</strong>"}
      </div>
    </div>`;
  }
  function play(){
    const draw=state.me===state.artist;
    content.innerHTML=`<div class="gg-turn">
      <div><small class="gg-kicker"></small><h3 class="gg-task" aria-live="polite"></h3></div>
      <div class="gg-actions">${button("pass","跳过","gg-ghost",draw?"":"hidden")}<b class="gg-time"></b></div></div>
      <div class="gg-live">
        <div class="gg-desk"><div class="gg-paper"></div>
          <form data-answer ${draw?"hidden":""}>
            <div class="gg-actions"><input name="word" autocomplete="off" maxlength="20" required
              aria-label="我猜是" placeholder="输入答案，或点选下面的词"><button class="gg-primary">我猜</button></div>
            <div class="gg-words" aria-label="猜词词库">${words.map(w=>button("word",w,"",'data-word="'+w+'"')).join("")}</div>
          </form>
          <p class="gg-remind"></p>
        </div>
        <div class="gg-sidebar" role="complementary" aria-label="画友动态"><h4>画友榜 <small>房间 ${state.code}</small></h4><div class="gg-scores"></div>
          <h4>大家在猜</h4><div class="gg-feed" role="log" aria-live="polite"></div></div>
      </div>`;
    board=window.createGuessBoard($(".gg-paper"),send);
  }
  function changed(el,markup){
    if(el.innerHTML!==markup)el.innerHTML=markup;
  }
  function update(){
    const s=state, draw=s.me===s.artist, solved=player(s.me).solved, playing=s.phase==="play";
    const guess=playing&&!draw&&!solved;
    const secs=$(".gg-time");
    secs.textContent=s.remaining+" 秒";
    secs.classList.toggle("gg-hurry",s.remaining<=10);
    $(".gg-kicker").textContent=`第 ${s.turn} / ${s.total} 回合  ·  ${playing?(draw?"题目仅你可见":name(s.artist)+" 正在画"):(s.turn===s.total?"即将公布成绩":"马上换人")}`;
    const task=!playing?"答案是「"+s.answer+"」":draw?"请画「"+s.answer+"」":solved?"猜对啦！ +10 分":
      `猜一猜${s.category?" · "+s.category:" · 观察画面"}`;
    if($(".gg-task").textContent!==task)$(".gg-task").textContent=task;
    $('[data-gg="pass"]').hidden=!playing||!draw;
    $("[data-answer]").hidden=!guess;
    $(".gg-remind").textContent=!playing?"看看大家都猜了什么吧！":draw?
      "只画图，不写字。"+(s.vision?"已允许本机视觉猜词。":""):solved?"请帮画家保密，等伙伴猜一猜。":"每隔 2 秒可以猜一次，15 秒后会出现类别提示。";
    if(guess){
      const tried=new Set(s.guesses.filter(g=>g.id===s.me).map(g=>g.word));
      for(const b of root.querySelectorAll("[data-word]"))b.disabled=tried.has(b.dataset.word);
    }
    board.sync({...s,canDraw:playing&&draw});
    changed($(".gg-scores"),s.players.map((p,i)=>`<div class="gg-score">
      ${face(p,i)}<div><b>${p.name}${p.id===s.me?" · 我":""}</b><small>${p.bot?"AI · ":""}${!p.online?"暂离":p.id===s.artist?"画家":p.solved?"已猜中":"猜词"}</small></div>
      <strong>${p.score}</strong></div>`).join(""));
    const feed=$(".gg-feed");
    const events=s.guesses.slice(-8).reverse().map(g=>`<p class="${g.correct?"gg-hit":""}">${name(g.id)}
      ${g.source==="local"?"<small>本机视觉</small>":g.source==="shape"?"<small>图形匹配</small>":""}
      <b>${g.correct?"猜对啦！":g.word+"？"}</b></p>`).join("");
    changed(feed,events||"<p>看看第一笔像什么…</p>");
  }
  function render(){
    const s=state;
    const phase=s.phase||"welcome";
    const active=["play","reveal"].includes(phase);
    const key=active?[s.code,s.match,s.turn].join("-"):JSON.stringify([phase,s.code,s.host,s.players,s.visionAvailable]);
    $('[data-gg="leave"]').hidden=!s.code;
    $('[data-gg="rules"]').hidden=!!s.code;
    if(view!==key){
      view=key;
      board?.destroy();board=null;
      $(".gg-rules").hidden=true;
      if(active)play();
      else content.innerHTML=s.code?room():welcome();
    }
    if(active)update();
  }
  function poll(delay){
    clearTimeout(nextPoll);
    if(!document.hidden && !blocked && here() && (state.code||offline||!view)){
      const ms=state.phase==="play"&&state.artist!==state.me?520:1050;
      nextPoll=setTimeout(()=>send("state"),delay??(offline?2500:ms));
    }
  }
  const base=()=>({owner,grade:level,client:parkClient});
  function stop(){
    if(!["play","reveal"].includes(state.phase))return;
    fetch("/api/guess",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...base(),action:"stop"}),keepalive:true}).catch(()=>{});
  }
  async function request(packet){
    if(!here()||blocked)return false;
    const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),8000);
    try{
      const res=await fetch("/api/guess",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(packet),signal:ctrl.signal});
      const body=await res.json();
      if(!here())return false;
      if(offline)note("");
      offline=false;
      if(!res.ok){
        if([401,403,404].includes(res.status)){
          blocked=true;board?.destroy();board=null;
          content.innerHTML=button("reload","刷新页面","gg-primary");
          $('[data-gg="leave"]').hidden=true;
          note(body.error||"请重新登录学生账号。",true);
        }else if(res.status===422){
          note(body.error||"请稍等一下再试。");
          if(!state.code)poll(1000);
        }else throw Error();
        return false;
      }
      if(body.words)words=body.words;
      if(!body.visionAvailable){
        vision=false;
        sessionStorage.removeItem(visionKey);
      }
      if(state.code&&!body.code&&packet.action!=="leave")note("座位已释放，可以重新加入。");
      state=body;
      showClock(body.clock);
      render();
      return true;
    }catch{
      if(here()){
        offline=true;
        note("正在重新连接家庭主机，未送达的笔画请重画。",true);
      }
      return false;
    }finally{
      clearTimeout(timeout);
    }
  }
  // Serialize polls and writes. A delayed packet must retain its original turn.
  function send(action,payload={}){
    if(!here()||blocked||waiting>=12)return Promise.resolve(false);
    const packet={...base(),action,code:state.code,turn:state.turn,match:state.match,
      revision:state.revision,words:!words.length,vision,...payload};
    clearTimeout(nextPoll);
    waiting++;
    const result=tail.then(()=>request(packet));
    tail=result.finally(()=>{
      waiting--;
      if(!waiting)poll();
    });
    return result;
  }
  function confirm(button,label){
    if(button.dataset.confirm)return true;
    const text=button.textContent;
    button.textContent=label;button.dataset.confirm="1";
    const timer=setTimeout(()=>{
      button.textContent=text;delete button.dataset.confirm;
      confirmTimer.delete(timer);
    },2500);
    confirmTimer.add(timer);
    return false;
  }
  confirmTimer=new Set();
  root.onclick=async event=>{
    const b=event.target.closest("[data-gg]");
    if(!b||b.disabled)return;
    const cmd=b.dataset.gg;
    if(cmd==="reload"){location.reload();return;}
    if(cmd==="rules"){$(".gg-rules").hidden=!$(".gg-rules").hidden;return;}
    if(cmd==="copy"){
      const code=state.code;
      try{await navigator.clipboard.writeText(code);note("房间码已复制，发给认识的伙伴吧。");}
      catch{note("请把房间码 "+code+" 告诉伙伴。");}
      return;
    }
    if(cmd==="pass" && !confirm(b,"确定跳过？"))return;
    if(cmd==="leave" && !confirm(b,"确定退出？"))return;
    if(cmd==="word"){send("guess",{word:b.dataset.word});return;}
    b.disabled=true;
    try{
      if(cmd==="solo"||cmd==="create")await send("create",{bots:cmd==="solo"?1:0});
      else if(cmd==="remove")await send("remove",{seat:b.dataset.seat});
      else await send(cmd);
    }finally{b.disabled=false;}
  };
  root.onsubmit=async event=>{
    event.preventDefault();
    const form=event.target;
    if(form.matches("[data-join]"))await send("join",{code:form.elements.code.value.trim()});
    else{
      const input=form.elements.word,word=input.value.trim();
      if(word&&await send("guess",{word})&&input.value.trim()===word)input.value="";
    }
  };
  root.onchange=event=>{
    if(!event.target.hasAttribute("data-vision"))return;
    vision=event.target.checked;
    sessionStorage.setItem(visionKey,vision?"yes":"no");
    send("state");
  };
  function visibility(){
    if(document.hidden){clearTimeout(nextPoll);stop();}
    else send("state");
  }
  document.addEventListener("visibilitychange",visibility);
  window.addEventListener("pagehide",stop);
  send("state");
  return ()=>{
    disposed=true;stop();board?.destroy();
    clearTimeout(nextPoll);clearTimeout(clearNotice);confirmTimer.forEach(clearTimeout);
    document.removeEventListener("visibilitychange",visibility);
    window.removeEventListener("pagehide",stop);
    root.remove();
  };
}
