/* The LAN service owns game state, hidden moves and point transactions. */
const parkNames = {pairs:"翻牌配对",maze:"伙伴迷宫",ai:"AI 陪练",challenge:"每日试炼",friend:"好友对决",lesson:"伙伴对决教学",expedition:"伙伴远征"};
const parkApps = {
  "flag-race":{name:"知识夺旗赛",group:"益智",tags:["多人","策略"],difficulty:"2–4 人",description:"选科答题，带小狐飞越山谷夺金旗。同屏或联网，轮流答或抢答。"},
  magic_paintbrush:{name:"神笔马良",group:"创作",difficulty:"自由绘画",description:"画出自己的伙伴，给它取名字，把原画变成一幅绘本。"},
  draw_guess:{name:"你画我猜",group:"创作",tags:["多人"],difficulty:"2–6 人",description:"轮流画，抢着猜！邀请朋友，或者请 AI 画友一起玩。"},
  "extreme-skiing":{name:"极限滑雪",group:"运动",tags:["反应","休闲"],difficulty:"雪山大冒险",description:"穿过雪松和冰峡，飞越跳台，在极光下刷新速降纪录。"},
  metro:{name:"地铁大亨",group:"建造",tags:["策略"],difficulty:"城市运营",description:"跨江架桥，调度列车，让每一位乘客准时到达。"},
  skyline:{name:"摩天之城",group:"建造",tags:["休闲"],difficulty:"两种玩法",description:"经营河畔街区，或在摩天大楼挑战单塔高度。"},
  flight:{name:"纸翼穿风",group:"反应",tags:["休闲"],difficulty:"渐进挑战",description:"轻点抬升纸飞机，在彩纸门之间找到飞行节奏。"},
  chase:{name:"生死时速",group:"打字",tags:["反应"],difficulty:"三维追逐",description:"敲对按键，冲过六大街区。扮演警察追捕，或背上行囊逃跑。"},
  pairs:{name:"翻牌配对",group:"记忆",difficulty:"三级可选",description:"记住翻开的伙伴，找齐每一对相同的图案。"},
  maze:{name:"伙伴迷宫",group:"益智",difficulty:"两条路线",description:"带伙伴取钥匙出迷宫，也可以挑战双目标，比较先走哪一站更省步。"},
  duel:{name:"伙伴对决",group:"策略",difficulty:"实时与回合",description:"双伙伴出战 3D 擂台，也可和好友轮流过招。"},
  expedition:{name:"伙伴远征",group:"策略",difficulty:"群岛与四章",description:"踏上 3D 群岛解谜寻宝，或与好友组队闯关。"}
};
const moveNames = {attack:"进攻",guard:"守护",skill:"专属技能"};
const duelBadges = {
  riposte:["守后反攻","成功挡住至少 2 点伤害，下回合进攻或出技能使对方受到至少 3 点伤害。"],
  pierce:["穿盾手","在对手实际举盾的一回合使用破盾突击。"],
  reader:["读招手","一局内两次用预测型专属技能猜中对手的招式。"]
};
const lessonTips = [
  "对手先攻。试试守护，观察自己的生命和能量。",
  "对手举盾。普通进攻会被挡住 2 点，也可以保留专属技能，用一次破盾突击。",
  "对手准备释放专属技能。比较血量，决定守住这次伤害，还是抢攻。"
];
const duelFormatNames={standard:"标准局",endurance:"持久战"};
const pairTitles={easy:"入门",normal:"标准",hard:"挑战"};
const mazeContracts={classic:"经典寻钥",survey:"双目标寻迹"};
const terrains={
  ember:["焰火场","普通进攻伤害 +1"],
  stone:["岩壁场","有格挡的招式抵挡量 +1"],
  spring:["灵泉场","使用专属技能后返还 1 能量"]
};
function terrainStrip(g,round){
  if(!g.terrain)return "";
  const current=terrains[g.terrain[round]], next=Object.keys(g.terrain).map(Number).find(r=>r>round);
  return '<div class="terrain-strip"><strong>'+(current?current.join(" · "):"平静场地")+'</strong>'+
    (next?'<small>第 '+next+' 回合：'+terrains[g.terrain[next]].join(" · ")+'</small>':'')+'</div>';
}
const secondSkills={a:["虚晃连击","造成 2 点伤害；对方守护时，格挡前伤害提升到 5 点。"],
  g:["坚壁守阵","抵挡本回合 4 点伤害。"],p:["扰能脉冲","造成 2 点伤害，穿过格挡后削减对方 1 点能量。"]};
const tacticNames={heal:"应急治疗",finisher:"终结一击",fortress:"壁垒反击",balance:"攻守合一",restore:"生命礼赞",feint:"虚晃连击",bastion:"坚壁守阵",disrupt:"扰能脉冲",relay:"伙伴接力",pierce:"破盾突击",focus:"凝神蓄能"};
function roundMove(g,round,i){
  return tacticNames[g.tactics?.[round]?.[i]]||moveNames[g.history[round][i]];
}
function duelExchange(g,round,i){
  const detail=g.turnDetails?.[round]?.[i];
  if(!detail)return "";
  const facts=[];
  if(detail.blocked)facts.push("挡住 "+detail.blocked+" 点");
  if(detail.counter)facts.push("反击 "+detail.counter+" 点");
  if(detail.pierced)facts.push("穿过 "+detail.pierced+" 点格挡");
  if(typeof detail.prediction==="boolean")facts.push(detail.prediction?"预测命中":"预测落空");
  return facts.join("，");
}
const mechanics = {a:"造成 4 点伤害",g:"抵挡 3 点伤害，成功抵挡后反击 2 点",p:"猜中对方招式造成 5 点伤害，猜错造成 1 点"};
let parkAssets, parkPoll, parkPriceTimer, parkEpoch=0, releasePark;
window.leaveGamePark = () => {
  parkEpoch++;
  clearTimeout(parkPoll);clearTimeout(parkPriceTimer);
  releasePark?.();releasePark=null;
  duelAudio.scene(false);
};

async function parkRequest(level, data) {
  let res;
  try{
    res=await fetch("/api/game",{method:"POST",signal:data.op==="partnerLive"&&AbortSignal.timeout?AbortSignal.timeout(4800):undefined,keepalive:(data.op==="partnerLive"&&data.cmd==="pause")||["skyClock","parkStop"].includes(data.op)||(data.op==="partner"&&data.action==="pause")||data.action==="plan",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...data,grade:level,owner})});
  }catch{throw Error("暂时连不上家庭主机，连接后可重试。");}
  if(res.status===401)throw Error("账号登录已过期，请刷新页面并重新登录。");
  const value=await res.json().catch(()=>{throw Error("主机暂时无法返回游戏进度，请稍后重试。");});
  if (!res.ok) throw Error(value.error || "连接账号失败，请重试。");
  return value;
}

async function gamePage() {
  // Account synchronization may re-render the park while the modal owns the scene.
  if(document.querySelector("dialog.pi-root[open]"))return;
  window.leaveGamePark();
  const epoch = ++parkEpoch, level=grade;
  clearTimeout(parkPoll);
  clearTimeout(parkPriceTimer);
  const live = () => page==="games" && grade===level && epoch===parkEpoch;
  main.innerHTML = head("游戏乐园","挑一款喜欢的游戏，按自己的节奏挑战。")+'<p id="park-clock" role="status" hidden></p><div id="park" class="card" aria-live="polite">读取游戏进度…</div>';
  const box=$("park");
  const clockNote=$("park-clock"), parkClient=uniqueId();
  const requestGame=payload=>parkRequest(level,{...payload,parkClient});
  let cards,skills,byCard,data,busy=false, route=[];
  let lastClockActive=false, lastClockActivity, clockBusy=false;
  let hubRecords=null, hubPending=false, hubFailed=false, category="全部";
  let releaseMiniGame;
  let waitingForAssets=false;
  function showClock(clock){
    if(!clock)return;
    const mins=Math.floor(clock.usedSeconds/60);
    let label="今日已玩 "+mins+" 分钟";
    if(clock.limitMinutes!==null){
      label+=" / "+clock.limitMinutes+" 分钟";
      if(clock.limitMinutes===0)label+=" · 家长已暂停游戏，进度会保留。";
      else if(clock.remainingSeconds===0)label+=" · 今天可以收尾了，明天再来。";
      else if(clock.remainingSeconds<=120)label+=" · 还剩 "+Math.ceil(clock.remainingSeconds/60)+" 分钟，可以准备收尾了。";
    }
    if(clockNote.textContent!==label)clockNote.textContent=label;
    const inDuel=box.querySelector(".duel-time-note");
    if(inDuel){
      inDuel.hidden=clock.remainingSeconds===null||clock.remainingSeconds>120;
      if(inDuel.textContent!==label)inDuel.textContent=label;
    }
    clockNote.hidden=false;
  }
  function clockActivity(){
    if(data?.game?.phase==="play")return data.game.id;
    if(box.querySelector(".flight-stage"))return "flight";
    if(box.querySelector(".ski-game"))return "extreme-skiing";
    if(box.querySelector(".mc-game"))return "metro";
    if(box.querySelector(".sc-game"))return "chase";
    const skyline=box.querySelector(".sky-game");
    if(skyline)return skyline.dataset.skyMode?"skyline-"+skyline.dataset.skyMode:"skyline";
  }
  async function syncPlayClock(){
    if(!live()||clockBusy)return;
    const active=!document.hidden && ((data?.game?.phase==="play" && !data.game.paused) || Boolean(box.querySelector('.sky-game[data-playing="true"],.ski-game[data-playing="true"],.mc-game[data-playing="true"],.sc-game[data-playing="true"],.flight-pause:not([hidden])')));
    if(!active&&!lastClockActive)return;
    if(active)lastClockActivity=clockActivity();
    clockBusy=true;lastClockActive=active;
    try{
      const value=await requestGame({op:active?"parkPulse":"parkStop",clockActivity:lastClockActivity});
      if(live()&&data){
        data.playTime=value;showClock(value);
        if(active)box.querySelector('.ski-game[data-playing="true"]')?.dispatchEvent(new CustomEvent("ski-clock",{detail:value}));
        if(active && value.remainingSeconds===0)
          box.querySelector('.ski-game[data-playing="true"],.mc-game[data-playing="true"],.sc-game[data-playing="true"]')?.dispatchEvent(new Event("park-limit"));
      }
    }catch{/* The host enforces the limit again at the next game action. */}
    finally{clockBusy=false;}
  }
  const meterTimer=setInterval(syncPlayClock,8000);
  const stopClock=()=>{
    if(lastClockActive||data?.game?.phase==="play"||box.querySelector('.sky-game[data-playing="true"],.ski-game[data-playing="true"],.mc-game[data-playing="true"],.sc-game[data-playing="true"],.flight-pause:not([hidden])')){
      lastClockActive=false;requestGame({op:"parkStop",clockActivity:clockActivity()||lastClockActivity}).catch(()=>{});
    }
  };
  function onVisibility(){
    if(document.hidden){clearTimeout(parkPoll);clearTimeout(parkPriceTimer);pauseSoloOnExit();stopClock();}
    else if(inField(data?.game)){act({op:"field",id:data.game.id});}
    else{schedule();syncPlayClock();}
  }
  function pauseSoloOnExit(){
    const game=data?.game;
    if(inField(game) && game.solo && !game.expedition.field.planning){
      requestGame({op:"play",id:game.id,action:"plan",value:true,battle:game.expedition.field.battle}).catch(()=>{});
    }
  }
  document.addEventListener("visibilitychange",onVisibility);
  window.addEventListener("pagehide",stopClock);
  releasePark=()=>{
    clearInterval(meterTimer);pauseSoloOnExit();stopClock();fieldView?.stop();releaseMiniGame?.();
    document.removeEventListener("visibilitychange",onVisibility);
    window.removeEventListener("pagehide",stopClock);
  };
  let pollResponse=null;
  let fieldView=null, queuedOrder=null;
  const inField=g=>g?.phase==="play" && g.expedition?.screen==="battle" && Boolean(g.expedition.field);
  function fieldOrder(order){
    if(!live()||!inField(data?.game)||(data.game.paused&&!data.game.expedition.field.planning))return;
    const payload={op:"play",id:data.game.id,...order};
    if(busy)queuedOrder=payload;
    else act(payload);
  }
  let mazeMode="direct", mazeNotice="", pairMessage="", pendingMove="";
  const routeLimit=()=>data?.puzzleRules?.routeLimit??48;
  const previewSteps=()=>data?.puzzleRules?.previewSteps??2;
  const moveIcons={attack:"⚡",guard:"🛡",skill:"✦"};
  const mazeDraftKey=cacheKey+":maze-controls:"+level;
  function saveMazeControls(g){sessionStorage.setItem(mazeDraftKey,JSON.stringify({id:g.id,pos:g.pos,mode:mazeMode,route}));}
  const arrows={up:"↑",down:"↓",left:"←",right:"→"};
  const dismissed=cacheKey+":game-result:"+level;
  const screenKey=cacheKey+":park-app:"+level;
  const skylineModeKey=cacheKey+":skyline-mode:"+level;
  const roomDraftKey=cacheKey+":friend-room-draft:"+level;
  let screen=sessionStorage.getItem(screenKey);
  const selected=()=>cacheKey+":game-card:"+level+":"+screen;
  const iconCommands = {undo:["undo","撤销一步"],home:["back","返回游戏乐园"]};
  function btn(label,cmd,disabled=false) {
    const start='<button class="outline" data-park="'+cmd+'"'+(disabled?' disabled':'');
    const icon=iconCommands[cmd];
    if(!icon)return start+'>'+escapeHtml(label)+'</button>';
    const [symbol,name]=icon;
    return start+' data-action-icon title="'+name+'" aria-label="'+name+'"><svg class="action-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg#'+symbol+'"/></svg></button>';
  }
  const portrait=id=>byCard.has(id)?'<img class="park-portrait" alt="" src="stickers/'+encodeURIComponent(id)+'.webp">':"";
  function skill(id) {
    const entry=skills[byCard.get(id)?.name];
    return entry ? entry[0]+" · "+mechanics[entry[1]] : "";
  }
  function secondaryFor(card,ranked) {
    if(!ranked) return secondSkills[skills[card.name][1]];
    return ({"攻击型":secondSkills.a,"防御型":secondSkills.g,"均衡型":secondSkills.p,"辅助型":["应急治疗","恢复 3 点生命。"]})[card.role];
  }
  function updateWallet() {
    if (!Number.isFinite(data.spent) || !Number.isFinite(data.balance)) return;
    if ((state.gameSpent?.[level] || 0)===data.spent && (!state.confirmedWallet?.accountScope ||
        state.confirmedWallet.points===data.balance)) return;
    (state.gameSpent ||= {})[level]=data.spent;
    if (state.confirmedWallet?.accountScope) state.confirmedWallet.points=data.balance;
    save();
  }
  function fee(kind){return data.prices?.[kind]??(kind==="lesson"?0:kind==="maze"?5:3);}
  function priceLabel(kind){return fee(kind)===0?(data.entertainmentMode?"免费":"今日免费"):fee(kind)+" 积分";}
  function schedule() {
    if(!live()||document.hidden||waitingForAssets)return;
    clearTimeout(parkPriceTimer);
    if(data?.freeUntil) parkPriceTimer=setTimeout(()=>act({op:"status"}),Math.max(1000,data.freeUntil*1000-Date.now()+100));
    clearTimeout(parkPoll);
    if((data?.game?.kind==="expedition" && data.game.phase!=="done") || (data?.game?.kind==="friend" && (data.game.phase!=="done" || localStorage.getItem(dismissed)!==data.game.id)))
      parkPoll=inField(data.game)?setTimeout(()=>act({op:"field",id:data.game.id}),data.game.expedition.field.planning?2000:350):setTimeout(()=>act({op:"status"}),2000);
  }
  async function act(payload) {
    if(busy || !live()) return;
    busy=true;
    clearTimeout(parkPoll);
    box.setAttribute("aria-busy","true");
    if(payload.op==="play" && payload.move){
      const roundLabel=box.querySelector(".battle-round");
      pendingMove=payload.move==="secondary"?secondaryFor(byCard.get(data.game.players[data.game.me].card),data.game.rankedSkills)[0]:
        payload.move==="ultimate"?"奥义":tacticNames[payload.move]||moveNames[payload.move]||"";
      if(roundLabel && pendingMove){
        roundLabel.textContent="正在提交 · "+pendingMove;
        box.querySelectorAll(".battle-controls button").forEach(b=>b.disabled=true);
      }
    }
    try {
      const previous=data?.game;
      const request=requestGame(payload);
      if(payload.op==="status" || payload.op==="field")pollResponse=request;
      const reply=await request;
      data=payload.op==="field"?{...data,...reply}:reply;
      pollResponse=null;
      if(payload.op==="join")sessionStorage.removeItem(roomDraftKey);
      if(live()) { if(payload.steps && !payload.preview) route=[]; updateWallet();
        if(reply.playTime)showClock(reply.playTime);
        const current=data.game;
        if(inField(current) && fieldView?.root.isConnected && previous?.id===current.id &&
          previous.expedition.field?.battle===current.expedition.field.battle){
          fieldView.update(current);
          return;
        }
        if(fieldView?.root.isConnected && inField(previous) && !inField(current) &&
           current?.id===previous.id && current.expedition?.chapter===previous.expedition.chapter &&
           current.expedition.field?.battle===previous.expedition.field.battle){
          queuedOrder=null;
          await fieldView.finish(current);
          if(!live())return;
        }
        if(current?.kind==="maze"){
          if(!previous){
            try{
              const draft=JSON.parse(sessionStorage.getItem(mazeDraftKey)||"null");
              if(draft?.id===current.id){
                mazeMode=draft.mode==="plan"?"plan":"direct";
                if(draft.pos===current.pos && Array.isArray(draft.route) && draft.route.length<=routeLimit() &&
                    draft.route.every(d=>Object.hasOwn(arrows,d)))route=draft.route;
              }
            }catch{sessionStorage.removeItem(mazeDraftKey);}
          }
          if(payload.op==="play"&&!payload.preview)mazeNotice=current.phase==="play" && data.walked?.length<payload.steps?.length?
            "走了 "+data.walked.length+" 步后遇到墙，伙伴已停在最后一个可达格。":"";
          if(current.phase==="done")sessionStorage.removeItem(mazeDraftKey);else saveMazeControls(current);
        }
        if(payload.op==="status" && ["friend","expedition"].includes(current?.kind) && previous && JSON.stringify(current)===JSON.stringify(previous)) return;
        const resolved=previous && previous.id===current?.id && ["friend","ai","lesson","challenge"].includes(current.kind) &&
          current.history.length>previous.history.length;
        const finale=resolved && current.phase==="done";
        if(current?.kind==="maze" && data.walked?.length && previous?.id===current.id){
          await walkMaze(previous,current,data.walked);
          if(!live())return;
        }
        if(current?.kind==="pairs" && payload.op==="play"){
          pairMessage=current.open.length?"记住这张图片，再翻一张。":current.last.length?"两张不同。记好位置，选下一张时收牌。":
            current.recall?.chain?"回想命中！连续 "+current.recall.chain+" 对。":"配对成功！";
        }
        if(payload.op==="start" && current?.kind==="pairs")pairMessage="";
        paint(finale);
        if(resolved && box.querySelector(".battlefield")) await animateDuel(previous,current);
        if(finale && live()) {
          const panel=box.querySelector(".duel-result");
          if(panel){panel.hidden=false;panel.classList.add("celebrate");
            if(panel.classList.contains("result-win")) celebrate("duel","对战胜利！",current.history.length+" 回合 · 伙伴凯旋");
            duelAudio.cue(panel.classList.contains("result-win")?"win":panel.classList.contains("result-loss")?"loss":"draw");}
          box.querySelectorAll("[data-after-duel]").forEach(el=>el.hidden=false);
        } }
    } catch(err) {
      if(live()) {
        if(payload.op==="play" && box.querySelector(".battle-round"))paint();
        const notice=(payload.op==="join" && $("park-join-note")) || box.querySelector(".park-notice:not(#park-join-note)") || box.appendChild(document.createElement("p"));
        notice.className="park-notice";notice.setAttribute("role","alert");notice.textContent=err.message;
        if (!data) notice.append(" ",Object.assign(document.createElement("button"),{textContent:"重试",onclick:gamePage}));
      }
    } finally {
      pollResponse=null;busy=false;box.removeAttribute("aria-busy");
      const order=queuedOrder;queuedOrder=null;
      if(order && live() && inField(data?.game) && order.id===data.game.id &&
         order.battle===data.game.expedition.field.battle && (!data.game.paused||data.game.expedition.field.planning))act(order);
      else schedule();
    }
  }
  function previewStage(id=""){
    return '<div class="battlefield preview-field" '+(id?'id="'+id+'"':'')+' aria-hidden="true">'+
      '<div class="combatant"><span class="sprite"></span></div>'+
      '<div class="combatant"><span class="sprite"><i class="preview-target"></i></span></div></div>';
  }
  function previewPartner(field,id,play){
    const actor=field.querySelector(".combatant"), sprite=actor.querySelector(".sprite");
    field.querySelector(".duel-art")?.remove();
    sprite.getAnimations().forEach(animation=>animation.cancel());
    sprite.innerHTML=portrait(id);
    if(play){
      const card=byCard.get(id), reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
      playPartnerSkill(field,actor,card,skills[card.name],1,1150,reduced);
    }
  }
  function comparePartners(options,current,selectPartner){
    const dialog=document.createElement("dialog");
    const pair=[current,options.find(c=>c.id!==current).id];
    let editing=1;
    dialog.className="partner-compare";
    dialog.setAttribute("aria-labelledby","compare-title");
    dialog.innerHTML='<div class="preview-heading"><h2 id="compare-title">双角色对比</h2><button type="button" class="outline" data-close data-action-icon title="关闭角色对比" aria-label="关闭角色对比"><svg class="action-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg#close"/></svg></button></div>'+
      '<div class="compare-body"><div class="compare-panes">'+pair.map((_,i)=>'<section><button type="button" class="compare-slot" data-slot="'+i+'"></button>'+
        previewStage()+'<p class="compare-ability"></p><button type="button" class="outline" data-deploy="'+i+'"></button></section>').join("")+
      '</div><button type="button" class="primary" data-replay><svg class="action-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg#refresh"/></svg>同步试播</button>'+
      '<h3 id="compare-choose"></h3><div class="park-picker" role="group" aria-labelledby="compare-choose">'+options.map(c=>
        '<button type="button" class="compare-option" data-card="'+escapeHtml(c.id)+'"><span class="park-face">'+
        '<img alt="" loading="lazy" src="stickers/'+encodeURIComponent(c.id)+'.webp"><strong>'+escapeHtml(c.name)+'</strong></span></button>').join("")+'</div></div>';
    box.append(dialog);
    const panes=[...dialog.querySelectorAll(".compare-panes section")];
    function playPair(play){
      panes.forEach((pane,i)=>previewPartner(pane.querySelector(".preview-field"),pair[i],play));
    }
    function update(){
      panes.forEach((pane,i)=>{
        const name=byCard.get(pair[i]).name,slot=pane.querySelector("[data-slot]");
        slot.textContent=(i===0?"左侧":"右侧")+" · "+name;
        slot.setAttribute("aria-pressed",String(i===editing));
        const card=byCard.get(pair[i]);
        pane.querySelector(".compare-ability").textContent=[card.tier,card.role,skill(pair[i]),...characterAbilities(card).slice(1)].join(" · ");
        pane.querySelector("[data-deploy]").textContent="选"+name+"出场";
      });
      dialog.querySelector("#compare-choose").textContent="更换"+(editing===0?"左":"右")+"侧伙伴";
      for(const button of dialog.querySelectorAll("[data-card]")){
        button.disabled=button.dataset.card===pair[1-editing];
        button.setAttribute("aria-pressed",String(button.dataset.card===pair[editing]));
      }
    }
    dialog.onclick=e=>{
      const button=e.target.closest("button");
      if(!button)return;
      if(button.hasAttribute("data-close"))dialog.close();
      else if(button.hasAttribute("data-replay"))playPair(true);
      else if(button.hasAttribute("data-slot")){editing=Number(button.dataset.slot);update();}
      else if(button.dataset.card){pair[editing]=button.dataset.card;update();playPair(true);}
      else if(button.hasAttribute("data-deploy")){selectPartner(pair[Number(button.dataset.deploy)]);dialog.close();}
    };
    dialog.onclose=()=>dialog.remove();
    update();dialog.showModal();playPair(true);
  }
  function lobby() {
    const rest=data.playTime?.remainingSeconds===0;
    const flightKey=cacheKey+":flight-best:"+level;
    const flightBest=Number(localStorage.getItem(flightKey))||0;
    const appIcon=key=>key==="flag-race"?'<img width="86" height="76" src="flag-race/icon.svg" alt="">':key==="extreme-skiing"?'<img width="86" height="76" src="extreme-skiing/icon.svg" alt="">':key==="metro"?'<img width="86" height="76" src="metro/icon.svg" alt="">':key==="draw_guess"?'<img width="86" height="76" src="guess-friends.svg" alt="">':key==="magic_paintbrush"?'<img width="86" height="76" src="magic-cat.svg" alt="">':key==="flight"?'<span class="flight-icon" aria-hidden="true"><i></i></span>':key==="expedition"?'<span class="exp-icon" aria-hidden="true">'+portrait("pokemon-25")+portrait("pokemon-7")+'</span>':'<img loading="lazy" width="80" height="80" src="game-icons/'+key+'.webp" alt="">';
    const balance='<p>当前可用 '+data.balance+' 积分 '+(!data.unlocked?navbutton("去打卡","daily"):"")+'</p>';
    const app=parkApps[screen];
    if(!app) {
      box.setAttribute("aria-live","off");
      const library=Object.entries(parkApps).filter(([key])=>
        (key!=="magic_paintbrush" || data.magicPaintbrush) && (key!=="draw_guess" || data.drawGuess));
      const groups=["全部",...new Set(library.flatMap(([,item])=>[item.group,...(item.tags||[])]))];
      const pairs=Object.entries(data.pairBests||{}).filter(([,score])=>score);
      const chase=hubRecords?.chase;
      let touch=matchMedia("(pointer:coarse)").matches;
      try{
        const mode=JSON.parse(localStorage.getItem(cacheKey+":chase-settings"))?.inputMode;
        if(mode)touch=mode==="touch";
      }catch{}
      const stage=touch?chase?.touchStage:chase?.stage, wpm=touch?chase?.touchBestWpm:chase?.bestWpm;
      const best={
        "flag-race":"云顶山 · 四科挑战",
        magic_paintbrush:data.magicPaintbrush==="archive"?"仅查看和下载":"原画与新图分别存放",
        draw_guess:"私人房间 · 可添加 AI 画友",
        metro:hubRecords?.metro?"最佳运营评分 "+hubRecords.metro:"",
        chase:chase?(touch?"触屏":"键盘")+"第 "+(stage||1)+" 阶段 · "+(wpm?"最佳 "+wpm+" WPM":"尚无速度纪录"):"",
        pairs:pairs.map(([key,n])=>pairTitles[key]+"最佳 "+n+" 次配对").join(" · "),
        flight:hubRecords?.flight!=null?"个人最佳 "+hubRecords.flight+" 分":flightBest?"本机最佳 "+flightBest+" 分":"",
        skyline:[hubRecords?.population?"街区 "+hubRecords.population+" 人":"",hubRecords?.towerHeight?"单塔 "+hubRecords.towerHeight+" 米":""].filter(Boolean).join(" · "),
        expedition:data.expeditionCards?.length?"已获 "+data.expeditionCards.length+" 张章节纪念卡":"",
        duel:hubRecords?.best.duel?"最快胜局 "+hubRecords.best.duel+" 回合":"",
        maze:[hubRecords?.best.maze?"经典最短 "+hubRecords.best.maze+" 步":"",data.puzzleBests?.maze?.survey?"寻迹最佳效率 "+data.puzzleBests.maze.survey+"%":""].filter(Boolean).join(" · ")
      };
      const dateLabel=stamp=>new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",month:"short",day:"numeric"}).format(new Date(stamp*1000));
      const items=library.filter(([,item])=>category==="全部"||category===item.group||item.tags?.includes(category));
      box.innerHTML='<section class="park-library" aria-labelledby="park-library-title"><div class="park-library-head"><div><h2 id="park-library-title">游戏收藏室</h2><p>'+
        (data.entertainmentMode?"娱乐模式已开启，今天免费游玩。":data.unlocked?"已满足今天的入园条件，可以进入乐园。":state.confirmedWallet?.policy==="B"?"完成今日约定的学习或家务目标，或完成本年级每日练习，即可开局。":"完成本年级的每日练习后，即可开局。")+
        '</p></div>'+balance+'</div><div class="park-filters" role="group" aria-label="按玩法筛选">'+groups.map(group=>
          '<button type="button" data-group="'+group+'" aria-pressed="'+(category===group)+'">'+group+'</button>').join("")+'</div>'+
        '<div class="park-shelf">'+items.map(([key,item])=>'<button type="button" class="park-app park-entry" data-park="open-'+key+'">'+
          '<span class="park-cover">'+appIcon(key)+'</span><span class="park-summary"><small>'+item.group+' · '+item.difficulty+'</small><strong>'+item.name+'</strong>'+
          '<span>'+item.description+'</span><small class="park-record">'+(best[key]||(hubRecords?"尚无通关纪录":hubFailed?"纪录暂未读取":"正在读取纪录…"))+'</small></span>'+
          '<span class="park-entry-foot"><small>'+(["chase","metro","extreme-skiing"].includes(key)?"免费 · 继续游戏":key==="magic_paintbrush"?"绘画免门票":["flag-race","draw_guess","flight"].includes(key)?"免费":priceLabel(["duel","skyline"].includes(key)?"ai":key)+" / 局")+'</small>'+
          (hubRecords?.recent[key]?'<small>上次 '+dateLabel(hubRecords.recent[key])+'</small>':'')+'<b aria-hidden="true">↗</b></span></button>').join("")+'</div>'+
        (lan?'<div class="zh-launch"><button type="button" data-go="chinese" data-zh-park>趣味语文</button></div>':'')+
        (hubFailed?'<p role="status">个人纪录暂时无法读取。 '+btn("重试","retry-hub")+'</p>':'')+
        '<label class="park-audio-level">播放音量 <input type="range" min="0" max="100" step="5" value="'+duelAudio.volume+'"><output>'+duelAudio.volume+'%</output></label></section>';
      const slider=box.querySelector(".park-audio-level input");
      slider.oninput=()=>{duelAudio.setVolume(Number(slider.value));slider.nextElementSibling.value=slider.value+"%";};
      if(!hubRecords&&!hubPending&&!hubFailed){
        hubPending=true;
        requestGame({op:"hub"}).then(reply=>{hubRecords=reply;}).catch(()=>{hubFailed=true;}).finally(()=>{
          hubPending=false;if(live()&&!screen&&box.querySelector(".park-library"))lobby();
        });
      }
      return;
    }
    if(screen==="flag-race"){
      if(!box.querySelector(".fr-game")){
        box.setAttribute("aria-live","off");
        releaseMiniGame=window.mountFlagRace(box,{request:requestGame,grade:level,
          key:cacheKey+":flag-race:"+level,showClock,volume:()=>duelAudio.volume});
      }
      return;
    }
    if(screen==="extreme-skiing"){
      if(!box.querySelector(".ski-game")){
        box.setAttribute("aria-live","off");
        releaseMiniGame=window.mountSki(box,{request:requestGame,grade:level,clock:syncPlayClock,
          stopClock,volume:()=>duelAudio.volume,key:cacheKey+":ski"});
      }
      return;
    }
    if(screen==="metro"){
      if(!box.querySelector(".mc-game")){
        box.setAttribute("aria-live","off");
        releaseMiniGame=window.mountMetro(box,{storageKey:cacheKey+":metro",grade:level,request:requestGame,clock:syncPlayClock,
          stopClock,volume:()=>duelAudio.volume,settled:()=>synchronize()});
      }
      return;
    }
    if(screen==="chase"){
      if(!box.querySelector(".sc-game")){
        box.setAttribute("aria-live","off");
        const report=Boolean(sessionStorage.getItem(cacheKey+":chase-report"));
        sessionStorage.removeItem(cacheKey+":chase-report");
        releaseMiniGame=window.mountSpeedChase(box,{
          request:requestGame,live,report,clock:syncPlayClock,stopClock,
          speech:async volume=>{
            if(typeof StudyLoader!=="undefined")await StudyLoader.load("chaseSpeech");
            return englishMedia.create(owner,volume);
          },
          storageKey:cacheKey+":chase-settings",
          settled:result=>{if(result.points||result.xp)synchronize();}
        });
      }
      return;
    }
    if(screen==="draw_guess"){
      if(!box.querySelector(".guess-game")){
        box.setAttribute("aria-live","off");
        releaseMiniGame=mountGuess(box,{owner,level,showClock,live,parkClient});
      }
      return;
    }
    if(screen==="magic_paintbrush"){
      if(!box.querySelector(".magic-studio")){
        box.setAttribute("aria-live","off");
        releaseMiniGame=mountMagic(box,{owner,showClock,live,parkClient});
      }
      return;
    }
    if(screen==="skyline"){
      if(!data.skylineEnabled){box.innerHTML=btn("游戏乐园","home")+"<h2>摩天之城</h2><p>家庭主机需重启数学习径服务以加载新游戏。重启后刷新此页即可开工。</p>";return;}
      if(!box.querySelector(".sky-game")){
        const owned=new Set(Object.values(ownedStickers()));
        releaseMiniGame=mountSkyline(box, cards.filter(c=>owned.has(c.id)), async payload=>{
          const result=await requestGame(payload);
          if(live() && Number.isFinite(result.balance) && Number.isFinite(result.spent)){
            data.balance=result.balance; data.spent=result.spent; updateWallet();
          }
          return result;
        },skylineModeKey);
      }
      return;
    }
    if(screen==="flight"){
      if(rest&&!box.querySelector(".flight-stage")&&!sessionStorage.getItem(flightKey+":checkpoint")){
        box.innerHTML=btn("返回游戏乐园","home")+"<h2>纸翼穿风</h2><p>"+(data.playTime.limitMinutes===0?"家长已暂停游戏，已获得的飞行纪录会保留。":"今天的游戏时间已用完，明天可以再起飞。")+"</p>";
      }else if(!data.unlocked){
        box.innerHTML=btn("返回游戏乐园","home")+"<h2>纸翼穿风</h2><p>完成今日每日练习后即可起飞。</p>"+navbutton("去打卡","daily");
      }else if(!box.querySelector(".flight-stage")){
        releaseMiniGame=mountPaperFlight(box, flightKey, async payload => {
          const result = await requestGame(payload);
          if (result.earned != null || result.revivalSpent != null) {
            for (const [field,value] of [["flightEarned",result.earned],["revivalSpent",result.revivalSpent]]) {
              if(value != null) (state[field] ||= {})[level] = Math.max(state[field][level] || 0,value);
            }
            if (state.confirmedWallet?.accountScope && Number.isFinite(result.stars)) synchronize();
            save();
          }
          return result;
        });
      }
      return;
    }
    const owned=new Set(Object.values(ownedStickers()));
    const borrowing=data.starterLoan&&!owned.has("pokemon-25");
    if(data.starterLoan)owned.add("pokemon-25");
    const aiOptions=screen==="expedition"?cards.filter(c=>owned.has(c.id)):[];
    if(data.entertainmentMode)owned.add("pokemon-25");
    const options=cards.filter(c=>owned.has(c.id));
    const chosen=options.find(c=>c.id===localStorage.getItem(selected()))||options[0];
    const ticket=(name,role=false)=>btn(parkNames[name]+" · "+priceLabel(name),"start-"+name,
        rest || !data.unlocked || (fee(name)>0 && data.balance<fee(name)) || (role&&!chosen))+
        '<small class="park-price">'+(!fee(name)||data.balance>=fee(name)?'开局后余额 '+(data.balance-fee(name))+' 积分':'还差 '+(fee(name)-data.balance)+' 积分 '+navbutton("去练习","basic"))+'</small>';
    let html=btn("‹ 游戏乐园","home")+'<div class="park-app-title">'+appIcon(screen)+'<div><h2>'+
      app.name+'</h2><p>'+app.description+'</p></div></div>'+balance;
    if(screen==="duel"||screen==="expedition"){
      const arena=screen==="duel";
      html+='<button type="button" class="primary" data-park="isles">'+
        (arena?"3D 实时擂台 · 组队出战":"3D 伙伴群岛 · 自由探索")+'  →</button>'+
        '<p>'+(arena?"走位闪避、接力连招，挑战三波对手或区域首领。":"拜访守桥人，采集星籽，唤醒钟楼。点任务可自动带路。")+
        ' 进入营地免费，开局 '+priceLabel(arena?"ai":"expedition")+'。</p><h3>经典'+(arena?"对决":"远征")+'</h3>';
    }
    if(screen==="expedition")html+=expeditionHistoryMarkup();
    if(screen==="pairs") {
      const counts=data.puzzleRules?.pairCounts||{};
      box.innerHTML=html+'<label>难度 <select id="pair-level">'+Object.entries(pairTitles).map(([key,title])=>
        '<option value="'+key+'">'+title+(counts[key]?' · '+counts[key]+' 对':'')+'</option>').join("")+
        '</select></label><p>第二张配中以前翻过的位置，算一次回想命中。用方向键选牌、回车翻牌，也可以直接点牌。</p><p id="pair-best"></p>'+ticket("pairs");
      const select=$("pair-level");
      select.value=localStorage.getItem(cacheKey+":pair-level")||"normal";
      const update=()=>{
        localStorage.setItem(cacheKey+":pair-level",select.value);
        const best=data.pairBests?.[select.value]||(select.value==="normal"&&data.best);
        const chain=data.puzzleBests?.pairs?.[select.value];
        $("pair-best").textContent=(best?"本难度最佳 · "+best+" 次配对":"本难度尚无通关记录")+(chain?" · 最长回想连击 "+chain+" 对":"");
      };
      select.onchange=update;update();
      return;
    }
    if(borrowing)html+='<p>可借用皮卡丘作为基础伙伴，借用不花星星。</p>';
    html+='<h3 id="park-picker-title">选择出场伙伴</h3>'+(chosen?
      '<div id="park-picker" class="park-picker" role="radiogroup" aria-labelledby="park-picker-title">'+options.map(c=>
        '<label class="park-option"><input type="radio" name="park-partner" value="'+escapeHtml(c.id)+'" '+(c===chosen?'checked':'')+'>'+
        '<span class="park-face"><img alt="" loading="lazy" src="stickers/'+encodeURIComponent(c.id)+'.webp"><strong>'+escapeHtml(c.name)+'</strong></span></label>'
      ).join("")+'</div><p id="park-skill" role="status"></p>':
      '<p>收藏第一位角色后即可出场。 '+navbutton("查看收藏","rewards")+'</p>');
    if(screen==="duel" && chosen) html+='<section class="skill-preview" aria-label="技能动画预览">'+
      '<div class="preview-heading"><strong>技能试播</strong><div>'+ (options.length>1?'<button type="button" class="outline" id="preview-compare">双角色对比</button>':'')+
      '<button type="button" class="outline" id="preview-replay" data-touch-label="重播" data-action-icon title="重播技能" aria-label="重播技能"><svg class="action-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg#refresh"/></svg></button></div></div>'+previewStage("preview-field")+'</section>';
    if(screen==="duel" && data.relayEnabled && options.length>1) html+='<details class="reserve-picker"><summary id="reserve-caption">选择替补伙伴（可选）</summary>'+
      '<p>每局可接力一次。换人占一回合，抵挡 1 点伤害，继承生命和能量。</p><div class="park-picker">'+
      options.map(c=>'<button type="button" class="compare-option" data-reserve="'+escapeHtml(c.id)+'" aria-pressed="false"><span class="park-face">'+
        portrait(c.id)+'<strong>'+escapeHtml(c.name)+'</strong></span></button>').join("")+'</div></details>';
    if(screen==="duel"){
      html+=duelAudio.controls();
      if(data.duelFormats)html+='<label class="duel-format">对局时长 <select id="duel-format">'+
        Object.entries(data.duelFormats).map(([key,rules])=>'<option value="'+key+'">'+duelFormatNames[key]+' · '+rules.maxRounds+' 回合 / '+rules.maxHp+' 生命</option>').join("")+
        '</select></label><small class="park-price">用于 AI 陪练和创建好友房。加入房间时采用房主的选择。</small>';
      if(data.elementalEnabled)html+='<label class="arena-mode"><input type="checkbox" id="elemental-mode"> 元素竞技场</label>'+
        '<small class="park-price">AI 陪练或创建好友房时启用。第 2、4、6 回合各出现一种场地效果。</small>';
    }
    const roomKind=screen==="expedition"?"expedition":"friend";
    const roomDisabled=rest||!chosen||!data.unlocked||(fee(roomKind)>0 && data.balance<fee(roomKind));
    const roomControls='<p>每人'+priceLabel(roomKind)+'，双方准备后开局。</p>'+btn("创建房间","start-"+roomKind,roomDisabled)+
      '<form id="park-join-form"><label>房间码 <input id="park-code" size="9" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go" autocomplete="off" aria-describedby="park-join-note"></label> '+
      '<button type="submit" class="outline" data-park="join" '+(roomDisabled?'disabled':'')+'>加入房间</button>'+
      '<p id="park-join-note" role="status">'+(rest?'今天的游戏时间已用完。':!data.unlocked?'完成今日每日练习后即可加入。':!chosen?'请先收藏出场伙伴。':
        (fee(roomKind)>0 && data.balance<fee(roomKind))?'当前积分不足。':'输入好友的 6 位房间码，按回车或点「加入房间」。')+'</p></form>';
    if(screen==="maze"){
      html+='<label>路线 <select id="maze-contract">'+Object.entries(mazeContracts).map(([key,name])=>
        '<option value="'+key+'">'+name+'</option>').join("")+'</select></label><p>经典路线取钥匙通关。寻迹路线需要取钥匙、点亮信标，先去哪一站由你决定。路线效率等于本图最短步数除以实走步数。</p>';
      const best=data.puzzleBests?.maze||{};
      html+=Object.keys(mazeContracts).filter(key=>best[key]!=null).map(key=>'<small class="park-price">'+mazeContracts[key]+'最佳路线效率 '+best[key]+'%</small>').join("")+ticket("maze",true);
    }
    else if(screen==="expedition"){
      const ai=aiOptions.find(c=>c.id===localStorage.getItem(selected()+":ai"))||
        aiOptions.find(c=>c.id!==chosen?.id)||aiOptions[0];
      html+='<p>点地面移动，点敌人追击，点队友护援。敌方会在倒计时结束时出招。</p><div class="park-list"><section><h3>单人远征</h3>'+
        (ai?'<label>AI 队友 <select id="exp-ai-card">'+aiOptions.map(c=>'<option value="'+escapeHtml(c.id)+'"'+(c===ai?' selected':'')+'>'+escapeHtml(c.name)+'</option>').join("")+'</select></label><div id="exp-ai-preview"></div><div id="exp-team-preview"></div>':
        '<p>收藏第一名角色后即可选择 AI 队友。</p>')+
        btn("带 AI 出发 · "+priceLabel("expedition"),"solo-expedition",roomDisabled||!ai)+
        '<p>你指挥自己的角色，队友自动作战。选路、强化和收队由你决定。</p></section>'+
        '<section><h3>好友组队</h3>'+roomControls+'</section></div>'+
        (data.expeditionCards||(data.expeditionCard?[data.expeditionCard]:[])).map(card=>expeditionBadge(card,portrait)).join("");
    }
    else html+='<div class="park-list"><section><h3>AI 陪练</h3><label>陪练难度 <select id="park-level"><option value="easy">入门 · 可见意图</option><option value="hard">挑战 · 研判近三回合</option></select></label> '+ticket("ai",true)+
      (!data.lessonUsed?btn("免费教学 · 借用皮卡丘","start-lesson",rest||!data.unlocked):"")+'</section>'+
      (data.challenge?'<section><h3>'+data.challenge.title+'</h3><p>'+portrait(data.challenge.card)+escapeHtml(byCard.get(data.challenge.card)?.name)+'</p><p>'+
      data.challenge.hint+' 能量不足时改为守护。</p>'+(data.challenge.cleared?'<p>今日已通关 ✓</p>':'')+ticket("challenge",true)+'</section>':'')+
      '<section><h3>好友对战</h3><label><input type="checkbox" id="duel-equal-ranks" '+(data.starterLoan?'checked':'')+'> 同阶友谊场</label>'+
      '<p>建房时勾选，双方关闭品质额外招式与被动，保留各自的专属技能、战术与接力。</p>'+roomControls+'</section></div>'+
      (data.duelBadges?'<details><summary>对决徽记 · '+data.duelBadges.length+' / '+Object.keys(duelBadges).length+'</summary><ul>'+Object.entries(duelBadges).map(([key,[name,rule]])=>'<li>'+name+'（'+(data.duelBadges.includes(key)?'已获得':'待解锁')+'） · '+rule+'</li>').join('')+'</ul><p>完整打完一局后保存，可在胜、平、负局中取得。</p></details>':'')+
      '<details><summary>对决规则</summary><p>标准局每方 '+(data.duelRules?.maxHp??12)+' 点生命，最多 '+(data.duelRules?.maxRounds??6)+' 回合。到达上限时，剩余生命较多的一方获胜，同值平局。进攻造成 3 点伤害，守护抵挡 2 点并回复 1 能量，专属技能消耗 2 能量。双方同时选招。R 解锁副技能，每队两次。SR 解锁半血回能，SSR 解锁消耗 2 能量的奥义，UR 可在能量不足时免费释放专属技能。这三项每队各一次。</p></details>';
    box.innerHTML=html;
    const historyPanel=box.querySelector(".exp-history");
    if(historyPanel)mountExpeditionHistory(historyPanel,(chapter,before)=>parkRequest(level,{op:"expeditionHistory",chapter,before}));
    const aiSelect=$("exp-ai-card");
    function updateExpeditionPair(){
      if(aiSelect){
        const own=box.querySelector('input[name="park-partner"]:checked');
        const card=byCard.get(aiSelect.value),entry=skills[card.name];
        $("exp-ai-preview").innerHTML=portrait(card.id)+escapeHtml(entry[0]+" · "+expeditionSkillText[entry[1]]);
        renderExpeditionComboPreview($("exp-team-preview"),[
          expeditionPartner(byCard.get(own.value),skills,"self",true),
          expeditionPartner(card,skills,"ally",true)
        ],data.expeditionCombos);
      }
    }
    if(aiSelect)aiSelect.onchange=()=>{localStorage.setItem(selected()+":ai",aiSelect.value);updateExpeditionPair();};
    const joinForm=$("park-join-form");
    if(joinForm){
      const input=$("park-code"), note=$("park-join-note");
      input.value=sessionStorage.getItem(roomDraftKey)||"";
      input.oninput=()=>{sessionStorage.setItem(roomDraftKey,input.value);note.textContent="";};
      joinForm.onsubmit=e=>{
        e.preventDefault();
        if(joinForm.querySelector("button").disabled)return;
        const code=input.value.normalize("NFKC").replace(/\s/g,"").toUpperCase();
        if(!/^[0-9A-F]{6}$/.test(code)){
          note.textContent="请输入 6 位房间码，只包含数字 0–9 和字母 A–F。";
          input.focus();return;
        }
        act({op:"join",kind:roomKind,code,reserve:box.querySelector(".reserve-picker")?.dataset.chosen||null,fee:fee(roomKind),card:box.querySelector('input[name="park-partner"]:checked')?.value,token:uniqueId()});
      };
    }
    if(chosen) {
      const picker=$("park-picker"), field=$("preview-field");
      let shown;
      const reserveKey=selected()+":reserve";
      const reservePanel=box.querySelector(".reserve-picker");
      function updateReserve(candidate){
        if(!reservePanel)return;
        const id=candidate!==shown && options.some(c=>c.id===candidate)?candidate:"";
        reservePanel.dataset.chosen=id;
        if(id)localStorage.setItem(reserveKey,id);else localStorage.removeItem(reserveKey);
        for(const button of reservePanel.querySelectorAll("[data-reserve]")){
          button.disabled=button.dataset.reserve===shown;
          button.setAttribute("aria-pressed",String(button.dataset.reserve===id));
        }
        $("reserve-caption").textContent=id?"替补伙伴 · "+byCard.get(id).name:"选择替补伙伴（可选）";
      }
      if(reservePanel)reservePanel.onclick=e=>{
        const id=e.target.closest("[data-reserve]")?.dataset.reserve;
        if(id)updateReserve(id===reservePanel.dataset.chosen?"":id);
      };
      const show=(play)=>{

        const id=$("park-picker").querySelector("input:checked").value;
        shown=id;
        updateReserve(localStorage.getItem(reserveKey));
        localStorage.setItem(selected(),id);
        const entry=skills[byCard.get(id).name];
        const ability=screen==="maze"?"探路 · 每局可预览路线的前 "+previewSteps()+" 步":screen==="expedition"?entry[0]+" · "+expeditionSkillText[entry[1]]:skill(id);
        const card=byCard.get(id);
        $("park-skill").textContent=card.name+" · "+card.tier+" · "+card.role+" ｜ "+ability+(screen==="duel"?" ｜ "+characterAbilities(card).slice(1).join(" ｜ "):"");
        if(field)previewPartner(field,id,play);
        updateExpeditionPair();
      };
      picker.onclick=e=>{if(e.target.matches("input:checked"))show(true);};
      picker.onchange=e=>{if(e.target.value!==shown)show(true);};
      if(field)$("preview-replay").onclick=()=>show(true);
      const compare=$("preview-compare");
      if(compare)compare.onclick=()=>comparePartners(options,shown,id=>{
        const radio=[...picker.querySelectorAll("input")].find(input=>input.value===id);
        radio.checked=true;
        show(false);
      });
      show(false);
    }
  }
  function duel(g) {
    const me=g.players[g.me], disabled=g.locked||g.paused||g.phase!=="play";
    const [name,type]=skills[byCard.get(me.card).name];
    const round=g.phase==="done"?g.history.length:g.history.length+1;
    const stateLabel=g.phase==="done"?"对决结束":g.paused?"等待重连":g.locked?(pendingMove?"已锁定"+pendingMove+" · 等待好友":"已锁定 · 等待好友"):"轮到你出招";
    const fighter=(idx)=>{
      const p=g.players[idx], mine=idx===g.me;

      return '<div class="combatant '+(mine?'ally':'foe')+'" data-index="'+idx+'"><div class="battle-hud"><strong>'+
        escapeHtml(byCard.get(p.card).name)+'</strong><small>'+escapeHtml(p.name)+'</small>'+
        '<progress aria-label="生命" max="'+(g.rules?.maxHp??12)+'" value="'+p.hp+'"></progress><span class="battle-vitals">♥ '+p.hp+'/'+(g.rules?.maxHp??12)+'　'+
        '<b aria-label="能量 '+p.energy+'/3">'+'●'.repeat(p.energy)+'○'.repeat(3-p.energy)+'</b></span></div>'+
        '<div class="actor"><span class="sprite">'+portrait(p.card)+
        '<i class="battle-effect" aria-hidden="true"></i></span><span class="action-tag">'+(mine?"我方":"对手")+'</span></div></div>';
    };
    const card=byCard.get(me.card), rank=characterTiers.indexOf(card.tier)+1;
    const overcast=(!g.rankedSkills||rank>=5)&&g.expandedSkills&&!me.overcastUsed&&me.energy<2;
    const skillUnavailable=me.energy<2&&!overcast;
    const energyHint=skillUnavailable?"还差 "+(2-me.energy)+" 能量":overcast?"额外释放 · 1 次":"消耗 2 能量";
    const second=secondaryFor(card,g.rankedSkills), remaining=2-(me.secondUsed||0);
    const command=(cmd,symbol,label,hint,unavailable=false)=>
      '<button type="button" class="duel-command" data-park="'+cmd+'" '+(disabled||unavailable?'disabled':'')+'>'+
      '<span aria-hidden="true">'+symbol+'</span><strong>'+escapeHtml(label)+'</strong><small>'+escapeHtml(hint)+'</small></button>';
    const terrain=g.terrain?.[round];
    const basics=command("attack","⚡","进攻","造成 "+(terrain==="ember"?4:3)+" 点伤害")+
      command("guard","⬡","守护","挡 "+(terrain==="stone"?3:2)+" 点 · 回 1 能量");
    const primary=type==="p"?'<div class="duel-prediction"><strong>'+escapeHtml(name)+'</strong><small>'+energyHint+' · 点选预测，猜中 5 点，猜错 1 点</small>'+
      '<div>'+Object.keys(moveNames).map(k=>command("predict-"+k,moveIcons[k],"猜"+moveNames[k],"",skillUnavailable)).join("")+'</div></div>':
      command("skill","✦",name,mechanics[type]+" · "+energyHint,skillUnavailable);
    const secondary=g.expandedSkills&&(!g.rankedSkills||rank>=2)?command("secondary","✧",second[0],remaining?second[1]+" 剩 "+remaining+" 次":"本局次数已用完",!remaining):"";
    const ultimate=g.rankedSkills&&rank>=4?command("ultimate","★",characterRoles[card.role][1],me.ultimateUsed?"本局已释放":characterRoles[card.role][2]+" · 2 能量",me.ultimateUsed||me.energy<2):"";
    const relay=command("relay","⇄","换人",me.relayed?"本局已换人":me.reserve?byCard.get(me.reserve).name+" 接力":"未选替补伙伴",me.relayed||!me.reserve);
    const tactics=data.challenge?'<details class="battle-tactics"><summary>'+(me.tacticUsed?'战术已使用':'更多战术 · 本局任选一次')+'</summary><div class="tactic-options">'+
      btn("破盾突击 · 穿透护盾造成 2 点伤害","pierce",disabled||me.tacticUsed)+
      btn("凝神蓄能 · 抵挡 1 点并获得 2 能量","focus",disabled||me.tacticUsed)+'</div></details>':'';
    const actions='<section class="battle-controls duel-deck" aria-label="本回合行动">'+basics+primary+secondary+ultimate+relay+tactics+'</section>';
    return terrainStrip(g,round)+'<div class="battlefield" data-terrain="'+(g.terrain?.[round]||"")+'"><div class="battle-round">第 '+round+' / '+(g.rules?.maxRounds??6)+' 回合'+(g.equalRanks?' · 同阶友谊场':'')+' · '+stateLabel+'</div>'+
      '<div class="battle-sides">'+fighter(g.me)+fighter(1-g.me)+'</div>'+
      (g.intent&&g.phase==="play"?'<span class="battle-intent">对方准备 '+moveIcons[g.intent]+' '+(tacticNames[g.intentTactic]||(g.intent==="skill"?escapeHtml(skills[byCard.get(g.players[1-g.me].card).name][0]):moveNames[g.intent]))+'</span>':'')+
      '</div>'+(g.phase==="play"&&g.lessonOpening&&lessonTips[round-1]?'<p class="duel-guide">'+lessonTips[round-1]+'</p>':'')+(g.phase==="play"?actions:'')+
      (g.history.length?'<details class="battle-review"><summary>回合回顾</summary><ol>'+g.history.map((h,r)=>{
        const facts=duelExchange(g,r,g.me),enemyFacts=duelExchange(g,r,1-g.me);
        return '<li>'+(g.terrain?.[r+1]?terrains[g.terrain[r+1]][0]+' · ':'')+'你使用'+roundMove(g,r,g.me)+(facts?'（'+facts+'）':'')+'，对方使用'+roundMove(g,r,1-g.me)+(enemyFacts?'（'+enemyFacts+'）':'')+'。你受到 '+h[2+g.me]+' 点伤害，对方受到 '+h[3-g.me]+' 点。</li>';
      }).join("")+'</ol></details>':'');
  }
  async function animateDuel(previous,g) {
    const field=box.querySelector(".battlefield"), h=g.history.at(-1);
    const soundAction=g.tactics?.[g.history.length-1]?.[g.me]||h[g.me];
    if(soundAction!=="skill")duelAudio.cue(soundAction);
    if(h[2]||h[3])duelAudio.cue("hit",.40);
    const strip=field.previousElementSibling;
    if(g.terrain){
      field.dataset.terrain=g.terrain[g.history.length]||"";
      if(strip?.matches(".terrain-strip"))strip.outerHTML=terrainStrip(g,g.history.length);
    }
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration=reduced?220:1150;
    const banner=field.querySelector(".battle-round"), nextLabel=banner.textContent;
    banner.textContent="第 "+g.history.length+" 回合 · 交锋";
    const controls=[...box.querySelectorAll("button:not(:disabled)")];
    controls.forEach(el=>el.disabled=true);
    const animations=[];
    for(const actor of field.querySelectorAll(".combatant")) {
      const i=Number(actor.dataset.index), action=h[i], dir=i===g.me?1:-1, damage=h[2+i];
      const p=g.players[i], card=byCard.get(p.card);
      const [name,type]=skills[card.name];
      const effect=actor.querySelector(".battle-effect"), sprite=actor.querySelector(".sprite");
      const ability=action==="skill"?type:action;
      const tactic=g.tactics?.[g.history.length-1]?.[i];
      const secondary=["feint","bastion","disrupt","heal","finisher","fortress","balance","restore"].includes(tactic);
      if(action==="skill"&&!secondary){
        animations.push(playPartnerSkill(field,actor,card,skills[card.name],dir,duration,reduced));
      }
      effect.classList.add("effect-"+ability);
      effect.textContent=({guard:"⬡",g:"⬡",p:"◎",a:"✦",attack:"ϟ"})[ability];
      const tag=actor.querySelector(".action-tag");
      tag.textContent=action==="skill"?name:roundMove(g,g.history.length-1,i);
      if(secondary)tag.textContent=tacticNames[tactic];
      if(tactic==="relay"){
        tag.textContent=card.name+" · 接力登场";
        if(!reduced)animations.push(sprite.querySelector("img").animate([
          {opacity:0,transform:"translateX("+(-dir*55)+"px) scale(.65)"},{opacity:1,transform:"none"}],
          {duration:duration*.7,easing:"ease-out"}).finished);
      }
      if(tactic){effect.classList.add("effect-"+tactic);effect.textContent=({feint:"❯❯",bastion:"⬢",disrupt:"ϟ",relay:"↔",focus:"✧"})[tactic]||"➤";}
      if(action==="skill" && !secondary && type==="p" && i===g.me){
        const prediction=g.turnDetails?.[g.history.length-1]?.[i]?.prediction;
        if(typeof prediction==="boolean") tag.textContent+=" · "+(prediction?"猜中":"猜错");
        else {
          const guess=sessionStorage.getItem("park-guess:"+g.id+":"+(g.history.length-1));
          if(guess) tag.textContent+=" · "+(guess===h[1-i]?"猜中":"猜错");
        }
      }
      const popup=document.createElement("b");
      popup.className="battle-damage";popup.textContent=damage?"−"+damage:"−0";actor.append(popup);
      if(!reduced){
        const reach=action==="attack"?Math.min(105,field.clientWidth*.18):0;
        if(action!=="skill"||secondary) animations.push(sprite.animate([{transform:"none"},{offset:.24,transform:"translateX("+(-dir*7)+"px) scale(.94)"},
          {offset:.48,transform:"translateX("+dir*reach+"px) scale(1.09)"},{offset:.7,transform:"translateX("+(-dir*(damage?12:0))+"px)"},{transform:"none"}],
          {duration,easing:"ease-in-out"}).finished);
        if(action!=="skill"||secondary) effect.animate([{opacity:0,transform:"scale(.45)"},{opacity:1,offset:.44},{opacity:0,transform:"scale(1.35)"}],{duration});
        popup.animate([{opacity:0},{opacity:0,offset:.42},{opacity:1,offset:.55},{opacity:1,transform:"translateY(-16px)"}],{duration});
        const bar=actor.querySelector("progress");
        bar.value=previous.players[i].hp;
        setTimeout(()=>bar.value=p.hp,duration*.5);
      }
    }
    await Promise.allSettled(animations.length?animations:[new Promise(resolve=>setTimeout(resolve,duration))]);
    if(!live()||!field.isConnected)return;
    banner.textContent=nextLabel;
    if(g.terrain && g.phase==="play"){
      field.dataset.terrain=g.terrain[g.history.length+1]||"";
      field.previousElementSibling.outerHTML=terrainStrip(g,g.history.length+1);
    }
    controls.forEach(el=>el.disabled=false);
    field.querySelectorAll(".battle-effect,.battle-damage").forEach(el=>el.remove());
    field.querySelector(".ally .action-tag").textContent="我方";
    field.querySelector(".foe .action-tag").textContent="对手";
  }
  function resultPanel(g,pending) {
    const me=g.players[g.me], rival=g.players[1-g.me];
    const outcome=me.hp===rival.hp?"draw":me.hp>rival.hp?"win":"loss";
    const title={win:"你的伙伴获胜！",loss:"对方伙伴获胜",draw:"伙伴握手言和"}[outcome];
    const portraits=(outcome==="draw"?[me,rival]:[outcome==="win"?me:rival]).map(p=>portrait(p.card)).join("");
    return '<section role="status" class="duel-result result-'+outcome+'" '+(pending?'hidden':'')+'>'+
      '<div class="result-sparks" aria-hidden="true">'+Array.from({length:10},(_,i)=>'<i style="--i:'+i+'"></i>').join("")+'</div>'+
      '<div class="result-portraits">'+portraits+'</div><div><strong>'+title+'</strong><p>'+g.history.length+' 回合 · '+(Math.min(me.hp,rival.hp)===0?'生命耗尽':'达到回合上限')+' · 剩余生命 '+me.hp+' ∶ '+rival.hp+'</p>'+
      (me.bestWinRounds?'<p>同规则最快胜局 · '+me.bestWinRounds+' 回合</p>':'')+
      (me.newBadges?.length?'<p>新徽记 · '+me.newBadges.map(key=>duelBadges[key]?.[0]).filter(Boolean).join('、')+'</p>':'')+'</div></section>';
  }
  function pairBoard(g){
    const level=g.pairLevel||"normal";
    const faces=g.tiles.map((value,j)=>{
      // Old games stored numeric symbols; give them stable artwork across reloads.
      const card=typeof value==="number"?cards[value]:byCard.get(value);
      const matched=g.matched.includes(j), visible=card&&(matched||g.open.includes(j)||g.last.includes(j));
      const label=visible?card.name+(matched?"，已配对":g.last.includes(j)?"，可作为下一对的第一张":""):"翻第 "+(j+1)+" 张";
      return '<button class="pair-tile '+(visible?'face-up ':'')+(matched?'matched':'')+'" data-park="tile-'+j+'" aria-label="'+escapeHtml(label)+'" '+
        (matched||g.open.includes(j)||g.phase==="done"?'disabled':'')+'>'+(visible?'<img alt="" src="stickers/'+encodeURIComponent(card.id)+'.webp">':'<b aria-hidden="true">✦</b>')+'</button>';
    }).join("");
    const feedback=g.phase==="done"?"":'<p class="pair-feedback" role="status">'+(pairMessage||(g.open.length?'再翻一张，寻找相同的伙伴。':g.last.length?'记好刚才两张的位置，再任选一张。':'任选一张图片开始。'))+'</p>';
    const memory=g.recall?' · 回想命中 '+g.recall.hits+' 对 · 最长连击 '+g.recall.best+' 对':'';
    return '<p>'+pairTitles[level]+' · 已配对 '+g.matched.length/2+'/'+g.tiles.length/2+' · 已翻 '+g.turns+' 对'+memory+'</p>'+feedback+'<div class="park-pairs pairs-'+level+'">'+faces+'</div>';
  }
  const mazeDirections={up:[0,-1,"上"],down:[0,1,"下"],left:[-1,0,"左"],right:[1,0,"右"]};
  function mazeNeighbor(g,d){
    const [dx,dy]=mazeDirections[d],x=g.pos%7+dx,y=Math.floor(g.pos/7)+dy;
    if(x<0||x>6||y<0||y>6||g.walls.includes(y*7+x))return -1;
    return y*7+x;
  }
  function mazeStep(g,d){
    if(mazeMode==="plan"){
      if(route.length<routeLimit()){route.push(d);saveMazeControls(g);paint();}
    }else if(mazeNeighbor(g,d)>=0){
      act({op:"play",id:g.id,version:g.version,steps:[d]});
    }
  }
  function mazeBoard(g){
    const direct=mazeMode==="direct",playing=g.phase==="play";
    const neighbors=new Map(Object.keys(mazeDirections).map(d=>[mazeNeighbor(g,d),d]));
    const cells=Array.from({length:49},(_,j)=>{
      const d=neighbors.get(j),canTap=playing&&direct&&Boolean(d);
      const inside=(j===48?'<b class="maze-item" aria-label="出口">🏁</b>':!g.held&&j===g.key?'<b class="maze-item" aria-label="钥匙">🔑</b>':
        !g.marked&&j===g.marker?'<b class="maze-item" aria-label="信标">📡</b>':'')+
        (g.pos===j?'<img class="maze-pawn" alt="'+escapeHtml(byCard.get(g.players[0].card)?.name)+'" src="stickers/'+encodeURIComponent(g.players[0].card)+'.webp">':'');
      const classes='maze-cell '+(g.walls.includes(j)?"wall":g.hint?.includes(j)?"trail":"");
      const landmark=j===48?'，出口':j===g.key&&!g.held?'，钥匙':j===g.marker&&!g.marked?'，信标':'';
      return canTap?'<button type="button" class="'+classes+' reachable" data-park="walk-'+d+'" aria-label="向'+mazeDirections[d][2]+'走一格'+landmark+'">'+(inside||arrows[d])+'</button>':
        '<span class="'+classes+'">'+inside+'</span>';
    }).join("");
    const needsMarker=g.marker!=null&&!g.marked;
    const objective=needsMarker?(g.held?'已拿钥匙，点亮信标 📡 后前往出口。':'收集钥匙 🔑、点亮信标 📡，顺序不限。'):
      g.held?'目标已齐，前往出口 🏁。':'先拿钥匙 🔑，再前往出口 🏁。';
    let html='<p class="maze-message">'+(playing?objective:mazeContracts[g.mazeMode||"classic"])+'</p>';
    if(g.par)html+='<p>已走 '+g.steps+' 步 · 本图最短 '+g.par+' 步'+(g.efficiency!=null?' · 路线效率 '+g.efficiency+'%'+(g.steps===g.par?' · 达成最短路线！':' · 多走 '+(g.steps-g.par)+' 步'):'')+'</p>';
    if(playing&&mazeNotice)html+='<p role="status">'+mazeNotice+'</p>';
    if(playing)html+='<div class="maze-modes" role="group" aria-label="移动方式">'+
      [["direct","点格移动"],["plan","规划路线"]].map(([mode,label])=>'<button type="button" data-park="mode-'+mode+'" aria-pressed="'+(mazeMode===mode)+'">'+label+'</button>').join("")+'</div>';
    html+='<div class="park-maze" tabindex="0" aria-label="迷宫，使用方向键移动或规划路线">'+cells+'</div>';
    if(!playing)return html;
    html+='<p class="maze-instruction">'+(direct?'点伙伴旁带箭头的格子，或用方向键走一步。':'按顺序选方向，再点「沿路线前进」。')+'</p>'+
      '<div class="maze-pad" role="group" aria-label="方向">'+Object.keys(mazeDirections).map(d=>
        '<button class="outline pad-'+d+'" aria-label="向'+mazeDirections[d][2]+'" data-park="walk-'+d+'" '+((direct?mazeNeighbor(g,d)<0:route.length>=routeLimit())?'disabled':'')+'>'+arrows[d]+'</button>').join("")+'</div>';
    if(!direct)html+='<p>计划 '+route.length+' 步 · '+(route.map(d=>arrows[d]).join(" ")||"尚未选择")+'</p>'+
      btn("撤销一步","undo",!route.length)+btn("沿路线前进","travel",!route.length)+btn("预览前 "+previewSteps()+" 步","preview",!route.length||g.hint!==null);
    if(g.hint!==null)html+='<p>'+(g.hint.length?'淡黄色格子是探路时可到达的位置。':'探路结果：第一步就会遇到墙。')+'</p>';
    return html;
  }
  async function walkMaze(previous,current,path){
    const board=box.querySelector(".park-maze"), pawn=board?.querySelector(".maze-pawn");
    if(!pawn)return;
    if(matchMedia("(prefers-reduced-motion: reduce)").matches || path.length===1 || typeof pawn.animate!=="function")return;
    const duration=Math.min(120,800/path.length);
    let held=previous.held,marked=previous.marked;
    for(const step of path){
      if(!board.isConnected || document.hidden)break;
      const cell=board.children[step];
      const from=pawn.parentElement.getBoundingClientRect(),to=cell.getBoundingClientRect();
      const dx=to.x-from.x,dy=to.y-from.y;
      await pawn.animate([{transform:"none"},{transform:"translate("+dx+"px,"+dy+"px)"}],{duration,easing:"ease-out"}).finished.catch(()=>{});
      cell.append(pawn);
      if((step===current.key&&!held)||(step===current.marker&&!marked)){
        const foundKey=step===current.key;
        if(foundKey)held=true;else marked=true;
        cell.querySelector(".maze-item")?.remove();
        const msg=box.querySelector(".maze-message");if(msg)msg.textContent=foundKey?"拿到钥匙了！":"信标点亮了！";
      }
    }
  }
  let paintVersion=0;
  function paint(pendingFinale=false) {
    const version=++paintVersion;
    const g=data.game;
    const isDuel=g && ["friend","ai","lesson","challenge"].includes(g.kind);
    const showRoom=g && (g.phase!=="done"||localStorage.getItem(dismissed)!==g.id);
    if((screen==="magic_paintbrush"&&!data.magicPaintbrush)||(screen==="draw_guess"&&!data.drawGuess)){
      screen=null;sessionStorage.removeItem(screenKey);
    }
    const app=showRoom?(isDuel?"duel":g.kind):screen;
    waitingForAssets=typeof parkAppFiles!=="undefined"&&Object.hasOwn(parkAppFiles,app)&&!readyParkApps.has(app);
    if(waitingForAssets){
      box.innerHTML='<p role="status">正在准备'+parkApps[app].name+'…</p>';
      loadParkApp(app).then(()=>{
        if(live()&&version===paintVersion){paint(pendingFinale);schedule();}
      }).catch(()=>{
        if(!live()||version!==paintVersion)return;
        box.innerHTML='<p role="alert">游戏资源暂时无法读取。连接家庭主机后可重试。</p>'+btn("重新加载","retry-app")+(showRoom?"":btn("返回游戏乐园","home"));
      });
      return;
    }
    duelAudio.scene(Boolean(isDuel && g.phase==="play"),Boolean(isDuel && g.players.some(p=>p.hp<=4)));
    const activeDuel=isDuel && g.phase==="play";
    const toolsOpen=activeDuel && box.classList.contains("duel-tools-open");
    box.classList.toggle("duel-live",Boolean(activeDuel));
    box.classList.toggle("duel-tools-open",Boolean(toolsOpen));
    if(!g || (g.phase==="done" && localStorage.getItem(dismissed)===g.id)) {lobby();return;}
    let html='<h2>'+parkNames[g.kind]+'</h2>';
    if(activeDuel)html+='<p class="duel-time-note" role="status" hidden></p>';
    if(isDuel)html+=duelAudio.controls();
    if(g.phase==="wait" && g.kind==="friend")html+='<p><strong>'+duelFormatNames[g.format||"standard"]+'</strong> · 最多 '+(g.rules?.maxRounds??6)+' 回合，每方 '+(g.rules?.maxHp??12)+' 点生命'+(g.equalRanks?' · 同阶友谊场，双方均关闭品质额外招式与被动':'')+'</p>';
    if(g.phase==="wait" && g.terrain)html+='<p>元素竞技场</p>'+terrainStrip(g,1);
    if(g.challenge) html+='<p>'+g.challenge.title+' · '+g.challenge.hint+' 能量不足时改为守护。</p>';
    if(g.phase==="wait") {
      if(g.kind==="expedition"){
        html+=expeditionBoard(g,data,btn,portrait,byCard,skills);
        if(g.players.length===2)html+='<div class="exp-room-preview"></div>';
      }
      html+='<p>房间码 <strong class="park-room">'+g.id+'</strong></p><p>'+g.players.map(p=>escapeHtml(p.name)+(p.ready?'（已准备）':'（等待准备）')).join(' · ')+'</p>'+
        btn("准备 · "+priceLabel(g.kind),"ready",g.players.length!==2||g.players[g.me].ready||data.playTime?.remainingSeconds===0);
    } else if(g.kind==="expedition") {
      html+=expeditionBoard(g,data,btn,portrait,byCard,skills);
    } else if(g.kind==="pairs") {
      html+=pairBoard(g);
    } else if(g.kind==="maze") {
      html+=mazeBoard(g);
    } else if(g.players.length===2) html+=duel(g);
    if(g.phase==="done"){
      const completed=["ai","friend","lesson","challenge"].includes(g.kind) && g.players.length===2 &&
        (g.history.length>=(g.rules?.maxRounds??6) || g.players.some(p=>p.hp===0));
      html+=completed?resultPanel(g,pendingFinale):'<h3>'+escapeHtml(g.result)+'</h3>';
      html+='<div data-after-duel '+(pendingFinale?'hidden':'')+'>';
      if(g.kind==="ai" || (g.kind==="challenge"&&g.challenge.day===data.challenge?.day)){
        const blocked=!data.unlocked || data.balance<fee(g.kind) || data.playTime?.remainingSeconds===0;
        html+=btn("同规则再战 · "+priceLabel(g.kind),"repeat-duel",blocked);
      }
      if(g.kind==="friend" && g.players.length===2) html+='<p>'+g.players.filter(p=>p.cheer).map(p=>escapeHtml(p.name)+"："+p.cheer).join(" · ")+'</p>'+btn("好招！","cheer-good")+
        (g.players[g.me].rematchFee===fee("friend")?btn("等待好友确认 · 取消邀请","cancelRematch"):
        btn((g.players[1-g.me].rematchFee===fee("friend")?"接受再战":"再来一局")+" · "+priceLabel("friend"),"rematch",data.playTime?.remainingSeconds===0));
      if(g.kind==="pairs"||g.kind==="maze"){
        const variant=g.kind==="pairs"?g.pairLevel||"normal":g.mazeMode||"classic";
        const record=data.puzzleBests?.[g.kind]?.[variant];
        if(g.kind==="pairs"&&data.pairBests?.[variant])html+='<p>本难度最少 '+data.pairBests[variant]+' 对'+(record?' · 最长回想连击 '+record+' 对':'')+'</p>';
        if(g.kind==="maze"&&record!=null)html+='<p>本路线最佳效率 '+record+'%</p>';
        html+=btn("再挑战一局 · "+priceLabel(g.kind),"puzzle-again",data.playTime?.remainingSeconds===0||!data.unlocked||(fee(g.kind)>0&&data.balance<fee(g.kind)));
      }
      html+=btn("回到乐园","dismiss")+'</div>';
    }
    else if(g.expedition?.screen!=="checkpoint") html+='<p>'+btn(g.phase==="wait"?"离开房间":g.expedition?.chapter>1?"收队结算":"结束本局","leave")+'</p>';
    if(g.phase==="play"&&!isDuel)html+='<button class="outline" data-go="overview">保留进度，回学习区休息</button>';
    const reviewOpen=box.querySelector(".battle-review")?.open;
    const storyOpen=box.querySelector(".exp-story details")?.open;
    const tacticsOpen=box.querySelector(".battle-tactics")?.open;
    const keyboardFocus=box.contains(document.activeElement)&&document.activeElement.matches(":focus-visible")?document.activeElement:null;
    const previousPreview=box.querySelector(".exp-room-preview > .exp-combo-preview");
    box.innerHTML=html;
    if(activeDuel)showClock(data.playTime);
    const roomPreview=box.querySelector(".exp-room-preview");
    if(roomPreview){
      if(previousPreview)roomPreview.append(previousPreview);
      renderExpeditionComboPreview(roomPreview,g.players.map((p,i)=>expeditionPartner(byCard.get(p.card),skills,i===g.me?"self":"ally",false)),data.expeditionCombos);
    }
    if(storyOpen && box.querySelector(".exp-story details"))box.querySelector(".exp-story details").open=true;
    fieldView?.stop();fieldView=null;
    if(inField(g)){
      box.setAttribute("aria-live","off");
      fieldView=mountExpeditionField(box.querySelector(".rt-field"),g,byCard,skills,fieldOrder);
    }else box.setAttribute("aria-live","polite");
    if(activeDuel){
      const toggle=document.createElement("button");
      toggle.type="button";toggle.className="outline duel-menu-toggle";
      toggle.setAttribute("aria-expanded",String(Boolean(toolsOpen)));
      toggle.setAttribute("aria-controls","live-duel-tools");toggle.textContent=toolsOpen?"收起":"菜单";
      const tools=document.createElement("div");
      tools.id="live-duel-tools";
      const leave=box.querySelector('[data-park="leave"]').parentElement;
      const review=box.querySelector(".battle-review");
      tools.append(box.querySelector(".duel-sound"));
      if(review)tools.append(review);
      tools.insertAdjacentHTML("beforeend",'<button class="outline duel-return" data-go="overview">返回学习区 · 保留对局</button>');
      tools.append(leave);
      box.append(tools);
      box.querySelector("h2").after(toggle);
      toggle.onclick=()=>{
        const open=box.classList.toggle("duel-tools-open");
        toggle.setAttribute("aria-expanded",String(open));
        toggle.textContent=open?"收起":"菜单";
      };
      if(tacticsOpen && box.querySelector(".battle-tactics"))box.querySelector(".battle-tactics").open=true;
    }
    if(keyboardFocus){
      const cmd=keyboardFocus.dataset.park;
      const fallback=box.querySelector(".park-maze,.pair-tile:not(:disabled),.duel-command:not(:disabled)");
      const target=cmd?box.querySelector('[data-park="'+CSS.escape(cmd)+'"]:not(:disabled)'):null;
      (target||fallback)?.focus({preventScroll:true});
    }
    if(reviewOpen && box.querySelector(".battle-review")) box.querySelector(".battle-review").open=true;
  }
  box.onkeydown=e=>{
    const d={ArrowUp:"up",ArrowDown:"down",ArrowLeft:"left",ArrowRight:"right"}[e.key];
    const tile=e.target.closest(".pair-tile");
    if(d&&tile&&data?.game?.kind==="pairs"){
      e.preventDefault();
      const grid=tile.parentElement, cols=getComputedStyle(grid).gridTemplateColumns.split(" ").length;
      const [dx,dy]=mazeDirections[d];
      let index=Number(tile.dataset.park.slice(5));
      while(true){
        const x=index%cols+dx;
        if(x<0||x>=cols)break;
        index+=dx+dy*cols;
        const next=grid.children[index];
        if(!next)break;
        if(!next.disabled){next.focus({preventScroll:true});break;}
      }
      return;
    }
    if(!d||!e.target.closest(".park-maze,.maze-pad")||data?.game?.kind!=="maze"||data.game.phase!=="play")return;
    e.preventDefault();
    if(!busy&&!e.repeat)mazeStep(data.game,d);
  };
  box.onclick=async e=>{
    const filter=e.target.closest("[data-group]");
    if(filter){
      category=filter.dataset.group;lobby();
      box.querySelector('[data-group="'+CSS.escape(category)+'"]').focus({preventScroll:true});return;
    }
    const audioButton=e.target.closest("[data-audio]");
    if(audioButton){duelAudio.toggle(audioButton);return;}
    if(screen==="duel" || screen==="expedition" || box.querySelector(".duel-sound,.rt-field"))duelAudio.unlock();
    const cmd=e.target.closest("[data-park]")?.dataset.park;
    if(cmd && pollResponse){
      const original=e.target.closest("[data-park]");
      const shown=data.game;
      try{await pollResponse;}catch{return;}
      if(original.disabled||!live())return;
      if(!original.isConnected){
        const current=data.game;
        const sameStep=shown?.kind==="expedition" && shown.id===current?.id &&
          shown.phase===current.phase && shown.expedition?.step===current.expedition?.step;
        if(!sameStep || !(cmd==="ready" || cmd.startsWith("exp-")) ||
          !box.querySelector('[data-park="'+CSS.escape(cmd)+'"]:not(:disabled)'))return;
      }
    }
    if(!cmd||busy) return;
    if(cmd==="isles"){
      const trigger=e.target.closest("button"), slot=screen;
      trigger.disabled=true;
      try{
        const [game]=await Promise.all([import("./partner/main.js?v=20261213-isles2"),
          ...["isles","arena","adventure"].map(file=>parkResource("partner/"+file+".css"))]);
        if(!live()||!trigger.isConnected)return;
        clearTimeout(parkPriceTimer);
        releaseMiniGame=game.openIsles({
          slot,audio:duelAudio,request:payload=>requestGame({op:"partner",...payload}),
          prices:data.prices,token:uniqueId,unlocked:data.unlocked,balance:data.balance,
          update:reply=>{
            if(!live())return;
            if(reply.playTime){data.playTime=reply.playTime;showClock(reply.playTime);}
            if(reply.spent!=null){data.spent=reply.spent;data.balance=reply.balance;updateWallet();}
          },
          close:()=>{releaseMiniGame=null;if(live()){hubRecords=null;act({op:"status"});}}
        });
      }catch(err){
        if(live())alert("群岛资源暂时无法加载。"+err.message);
      }finally{trigger.disabled=false;}
      return;
    }
    if(cmd==="retry-app"){paint();return;}
    if(cmd==="retry-hub"){hubFailed=false;lobby();return;}
    const g=data.game;
    if(cmd.startsWith("open-")){
      screen=cmd.slice(5);
      if(screen==="skyline")sessionStorage.removeItem(skylineModeKey);
      sessionStorage.setItem(screenKey,screen);paint();return;
    }
    if(cmd==="home"){
      stopClock();releaseMiniGame?.();releaseMiniGame=null;
      if(screen==="skyline")sessionStorage.removeItem(skylineModeKey);
      screen=null;hubRecords=null;sessionStorage.removeItem(screenKey);paint();return;
    }
    if(cmd.startsWith("exp-")){
      const [,action,value]=cmd.split("-");
      act({op:"play",id:g.id,step:g.expedition.step,action,value});return;
    }
    if(cmd.startsWith("predict-")){
      const guess=cmd.slice(8);
      sessionStorage.setItem("park-guess:"+g.id+":"+g.history.length,guess);
      act({op:"play",id:g.id,version:g.version,round:g.history.length,move:"skill",guess});return;
    }
    if(cmd.startsWith("mode-")){mazeMode=cmd.slice(5);saveMazeControls(g);paint();return;}
    if(cmd.startsWith("walk-")){mazeStep(g,cmd.slice(5));return;}
    if(cmd==="undo"){route.pop();saveMazeControls(g);paint();return;}
    if(cmd==="puzzle-again"){
      mazeMode="direct";mazeNotice="";route=[];
      act({op:"start",kind:g.kind,fee:fee(g.kind),token:uniqueId(),card:g.players[g.me].card,
        pairLevel:g.pairLevel||"normal",mazeMode:g.mazeMode||"classic"});return;
    }
    if(cmd==="travel"||cmd==="preview"){
      act({op:"play",id:g.id,version:g.version,steps:[...route],preview:cmd==="preview"});return;
    }
    if(cmd==="repeat-duel"){
      const player=g.players[g.me];
      pendingMove="";
      act({op:"start",kind:g.kind,level:g.level,format:g.format||"standard",elemental:Boolean(g.terrain),
        card:player.relayed?player.reserve:player.card,reserve:player.relayed?player.card:player.reserve,
        fee:fee(g.kind),token:uniqueId()});
      return;
    }
    if(cmd==="rematch"||cmd==="cancelRematch"){act({op:cmd,id:g.id,fee:fee("friend")});return;}
    if(cmd==="dismiss" && g.players[g.me].rematchFee!=null){
      await act({op:"cancelRematch",id:g.id});
      if(!live() || data.game.id!==g.id || data.game.players[g.me].rematchFee!=null)return;
    }
    if(cmd==="dismiss"){screen=null;hubRecords=null;sessionStorage.removeItem(screenKey);route=[];clearTimeout(parkPoll);localStorage.setItem(dismissed,g.id);paint();return;}
    if(cmd==="join")return; // The form handles both a button click and Enter.
    if(cmd==="solo-expedition"){
      act({op:"start",kind:"expedition",mode:"solo",fee:fee("expedition"),token:uniqueId(),
        card:box.querySelector('input[name="park-partner"]:checked')?.value,aiCard:$("exp-ai-card").value});
      return;
    }
    if(cmd.startsWith("start-")) {
      pendingMove="";mazeMode="direct";mazeNotice="";route=[];
      act({op:"start",format:$("duel-format")?.value||"standard",elemental:$("elemental-mode")?.checked||false,equalRanks:$("duel-equal-ranks")?.checked||false,reserve:box.querySelector(".reserve-picker")?.dataset.chosen||null,kind:cmd.slice(6),fee:fee(cmd.slice(6)),card:box.querySelector('input[name="park-partner"]:checked')?.value,
        level:$("park-level")?.value,pairLevel:$("pair-level")?.value,mazeMode:$("maze-contract")?.value,token:uniqueId()});return;
    }
    if(cmd.startsWith("cheer-")) {act({op:"cheer",id:g.id,cheer:cmd==="cheer-good"?"好招！":"再来一局！"});return;}
    if(cmd==="leave"){
      let message="确定结束本局？好友赛在首回合结算前结束会退还双方积分。";
      if(g.solo)message=g.expedition?.chapter>1?"确定收队？将按已通关章节结算。":"确定结束单人远征？首次交火前离开会退还票价。";
      else if(g.expedition?.chapter>1)message="确定收队？双方将按已通关章节结算。";
      else if(g.combatMode==="realtime")message="确定结束双方的远征？首次交火前离开会退还票价。";
      else if(g.kind==="expedition")message="确定结束双方的远征？首回合结算前离开将退还双方票价。";
      if(!confirm(message))return;
    }
    act({id:g.id,version:g.version,fee:fee(g.kind),op:["ready","leave"].includes(cmd)?cmd:"play",round:g.history.length,
      move:cmd,guess:"attack",tile:Number(cmd.slice(5)),dir:cmd.slice(5),preview:$("park-preview")?.checked});
  };
  try {
    parkAssets ||= Promise.all(["stickers/catalog.json","duel-skills.json"].map(url=>fetch(url).then(r=>r.json())));
    [cards,skills]=await parkAssets;
    byCard=new Map(cards.map(c=>[c.id,c]));
    if(pendingRows().length) await synchronize();
    if(live()) await act({op:"status"});
  } catch {parkAssets=null;if(live()) {box.textContent="角色图鉴读取失败。";box.append(Object.assign(document.createElement("button"),{textContent:"重试",onclick:gamePage}));}}
}

