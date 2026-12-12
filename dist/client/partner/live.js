import {ROSTER} from "./combat.js";
import {mountArena} from "./arena.js";

const button=(key,label,primary=false)=>'<button class="'+(primary?"pl-main":"pl-secondary")+'" data-live="'+key+'">'+label+'</button>';
const teamName=ids=>ids.map(k=>ROSTER[k].name).join(" ＋ ");
const rules="两人各带两位伙伴，统一 1 级，无装备。手动攻防和接力，120 秒后比较全队剩余生命比例。切磋不发积分、星砂，不计段位。";

// One outstanding request per seat. After a disconnect, reconcile ack and
// drop stale moves so an old dodge or swap cannot fire after reconnect.
// The engine draws interpolated snapshots independently of network cadence.
export function openLive({root,host,engine,s,shade,cue,back,update,toast}){
  const fee=host.prices.friend;
  const cost=fee?"每人 "+fee+" 积分":"本场免费";
  let room=null,match=null,task="status",code="",timer,signature="",sending=false,closed=false;
  let mounted=false,seq=0,moveX=0,moveZ=0,packet,queue=[],confirming=false,overlay=false;
  let lastWallet=0,offline=false,retry=0;
  const player=()=>room.players[room.side];
  function panel(title,text,body){
    const stamp=title+text+body;
    if(signature===stamp&&!shade.hidden)return;
    signature=stamp;
    shade.hidden=false;
    shade.innerHTML='<section class="pl-card"><small>好友实时赛　·　双人接力</small><h2></h2><p></p>'+body+'</section>';
    shade.querySelector("h2").textContent=title;
    shade.querySelector("p").textContent=text;
  }
  const cancel=()=>{moveX=moveZ=0;queue=[];packet=null;};
  function hold(on){
    if(!mounted||on===overlay)return;
    overlay=on;engine.pause(on);host.audio.scene(!on);
    if(on)cancel();
  }
  function home(){
    panel("约一位好友，森林见",rules,
      '<div class="pl-lineup"><b>'+teamName(s.team)+'</b><br>'+cost+'，两人准备后开赛扣票。</div>'+
      button("create","创建房间",true)+
      '<div class="pl-row"><input class="pl-join" inputmode="numeric" autocomplete="off" aria-label="六位房间号" maxlength="6" placeholder="六位房间号">'+button("join","加入")+'</div>'+
      button("back","返回营地"));
  }
  function leavePrompt(){
    hold(true);
    panel("确定结束切磋？","确认后本场会判对方胜出，已用门票不会退回。",
      button("resume","继续比赛",true)+button("confirm","确认认输"));
  }
  function render(){
    if(closed)return;
    if(!room){home();return;}
    const {phase,players,side}=room;
    if(phase==="closed"){
      panel("房间已关闭","没有扣除门票。",button("back","返回营地",true));return;
    }
    if(!room.mine&&phase!=="done"){
      hold(true);
      panel("你有一场未结束的切磋","接回房间 "+room.code+" 后，之前的页面将停止操作。",
        button("resume","接回这场比赛",true)+button("back","返回营地"));return;
    }
    if(phase==="waiting"){
      const rows=players.map((p,i)=>'<div class="pl-seat"><b>'+(i===side?'你':'好友')+'</b><span>'+teamName(p.team)+
        '</span><strong>'+(p.ready?'已准备':'待准备')+'</strong></div>').join("");
      panel("房间号",players.length===1?"把下面的号码告诉好友，房间最多保留 5 分钟。":"双方准备后自动开始。"+cost+"。",
        '<div class="pl-code">'+room.code+'</div>'+rows+
        (players.length===2?player().ready?button("wait","取消准备"):button("ready","准备开赛 · "+cost,true):'<p>等待好友加入…</p>')+
        button("leave","离开房间"));return;
    }
    if(!mounted){
      const control={side,state:()=>match,move:(x,z)=>{moveX=x;moveZ=z;},
        action:key=>{if(!overlay&&queue.length<3)queue.push(key);}};
      root.dataset.scene="game";
      engine.mount(mountArena,{mode:"live",level:"easy",map:"forest",team:player().team,
        profile:s.profile,control:"manual",live:control,cue,toast,finish:back});
      mounted=true;host.audio.scene(true);
    }
    if(phase==="paused"){
      hold(true);
      if(confirming){leavePrompt();return;}
      panel("比赛暂停",player().paused?"返回后点继续，等待双方就位。暂停超过 60 秒，本场作平局。":
        "等待好友回到场上，超过 60 秒按平局结束。", (player().paused?button("resume","继续比赛",true):"")+button("leave","认输离开"));
    }else{
      confirming=false;hold(false);shade.hidden=true;signature="";
    }
  }
  function schedule(delay=0){
    clearTimeout(timer);
    if(!closed&&!sending)timer=setTimeout(pump,delay);
  }
  function enqueue(cmd){
    task=cmd;schedule();
  }
  function request(cmd){
    const data={op:"partnerLive",cmd,id:room?.id};
    if(cmd==="create"||cmd==="join")Object.assign(data,{team:s.team,code});
    if(cmd==="ready")data.fee=fee;
    if(cmd==="input"){
      packet??={seq:++seq,x:+moveX.toFixed(3),z:+moveZ.toFixed(3),key:queue.shift()||null};
      Object.assign(data,packet,{wallet:!lastWallet||performance.now()-lastWallet>10000});
    }
    return host.request(data);
  }
  async function pump(){
    if(closed||sending)return;
    const cmd=task||(room?.phase==="running"?"input":"poll");
    task=null;sending=true;
    const begin=performance.now();
    try{
      const r=await request(cmd);
      if(closed)return;
      room=r.room;match=room?.match;
      offline=false;retry=0;
      if(r.playTime)update(r);
      if(r.balance!=null)lastWallet=performance.now();
      if(room){
        seq=Math.max(room.ack,seq);
        if(room.ack>=packet?.seq)packet=null;
        if(!room.mine||room.phase!=="running")cancel();
      }
      if(cmd==="cancel"&&room?.phase==="closed"){back();return;}
      if(document.hidden&&room?.mine){
        if(room.phase==="running")task="pause";
        if(room.phase==="waiting"&&player().ready)task="wait";
      }
      if(task!=="pause")render();
    }catch(e){
      if(closed)return;
      if(/连不上|暂时无法返回/.test(e.message)){
        offline=true;hold(true);
        task=task||cmd;
        // Let the server reconcile the last accepted sequence before sending new moves.
        if(task==="input")task="poll";
        panel("连接暂时中断","正在尝试接回房间，长时间离线将结束比赛。",button("back","返回营地"));
        retry=Math.min(4000,(retry||300)*2);
      }else if(!room||cmd==="status"){
        home();toast(e.message);
      }else if(["ready","wait"].includes(cmd)){
        render();toast(e.message);
      }else{
        task=null;offline=false;hold(true);
        panel("比赛已暂停",e.message,button("back","返回营地"));
        return;
      }
    }finally{
      sending=false;
    }
    if(closed)return;
    if(task)schedule(offline?retry:0);
    else if(room?.mine&&["waiting","running","paused"].includes(room.phase)&&!document.hidden){
      const rate=room.phase==="running"?100:room.phase==="waiting"?800:500;
      schedule(Math.max(12,rate-(performance.now()-begin)));
    }
  }
  function pause(){
    if(room?.phase==="running"&&room.mine){hold(true);enqueue("pause");}
  }
  function action(key){
    if(key==="back"){back();return;}
    if(key==="join"){
      code=shade.querySelector(".pl-join").value.trim();
      if(!/^\d{6}$/.test(code)){toast("请输入六位房间号");return;}
    }
    if(key==="leave"&&room?.match){confirming=true;leavePrompt();return;}
    if(key==="resume"||key==="confirm")confirming=false;
    for(const el of shade.querySelectorAll("[data-live]"))el.disabled=true;
    signature="";
    enqueue(key==="confirm"?"leave":key==="leave"?"cancel":key);
  }
  function visibility(){
    if(document.hidden){
      clearTimeout(timer);
      if(room?.mine&&room.phase==="waiting"&&player().ready)enqueue("wait");
      else pause();
    }else if(task||room?.mine&&room.phase!=="done")schedule();
  }
  panel("连接好友赛","正在查看你的房间…","");
  schedule();
  return {action,visibility,pause,
    escape(){if(room?.phase==="running")pause();else if(!room||!room.mine||["closed","done"].includes(room.phase))back();
      else if(room.phase==="waiting")action("leave");else if(player().paused)action("resume");},
    close(){
      closed=true;clearTimeout(timer);cancel();
      if(room?.mine&&room.phase==="running")request("pause").catch(()=>{});
      if(room?.mine&&room.phase==="waiting"&&player().ready)request("wait").catch(()=>{});
    }};
}
