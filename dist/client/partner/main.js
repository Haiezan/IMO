import {createEngine} from "./engine.js";
import {preview,campMarkup,BADGES} from "./camp.js";

const choose=(el,sel)=>el.querySelector(sel);
const heroSeed=(id,collection)=>{
  let v=0;
  if(collection.length)for(const c of collection.join("/")+"/"+id)v=(v*31+c.charCodeAt(0))%10007;
  return v%7;
};

export function openIsles(host){
  const root=document.createElement("dialog");
  root.className="pi-root";
  root.setAttribute("aria-label","伙伴群岛");
  root.innerHTML=`
    <canvas class="pi-canvas" aria-label="三维场景，拖动旋转，双指缩放"></canvas>
    <div class="pi-hud"></div><div class="pi-camp"></div>
    <div class="pi-stick" aria-label="移动摇杆"><i></i></div>
    <nav class="pi-tools" aria-label="游戏设置">
      <button data-pi="options" aria-label="暂停与设置">Ⅱ</button>
      <button data-pi="full" aria-label="切换全屏">⛶</button>
    </nav>
    <output class="pi-toast" hidden></output><div class="pi-shade" hidden></div>`;
  document.body.append(root);
  root.showModal();
  const camp=choose(root,".pi-camp"),shade=choose(root,".pi-shade"),note=choose(root,".pi-toast");
  const s={slot:host.slot,mode:"duel",map:"forest",level:"easy",control:"assist",tab:"play",
    team:[],profile:{},collection:[],balance:host.balance};
  let engine,clock,live,available=false,playing=false,paused=false,closed=false,locked=false,version=0;
  let chain=Promise.resolve(),timer,toastTimer,reporting,world,battle,source,failed,enteredFull=false;
  const current=()=>s.profile.runs?.[s.slot];
  const audio=host.audio;
  function toast(message){
    note.textContent=message;note.hidden=false;
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>note.hidden=true,3100);
  }
  function cue(name){
    if(name==="tap")audio.feedback("tap");
    else if(name==="heal")audio.fieldCue("heal");
    else audio.cue(({dodge:"relay",lose:"loss"})[name]||name);
  }
  function sync(response){
    const p=response.profile;
    if(response.collection){s.collection=response.collection;available=response.available;}
    if(response.balance!=null)s.balance=response.balance;
    clock=response.playTime;version=response.version;
    for(const id of Object.keys(p.heroes))p.heroes[id].variant=heroSeed(id,s.collection);
    Object.assign(s.profile,p);
    if(!closed)host.update(response);
    return response;
  }
  // Serialize writes, including pause during a dialogue or in-flight heartbeat.
  // Transport retries carry the same command token and version.
  function send(action,data={}){
    const request={action,slot:s.slot,token:host.token(),run:current()?.id,...data};
    const perform=async()=>{
      const payload={...request,version};
      try{return sync(await host.request(payload));}
      catch(err){
        if(action==="status"||!err.message.includes("连不上"))throw err;
        return sync(await host.request(payload));
      }
    };
    const pending=chain.then(perform);
    chain=pending.catch(()=>{});
    return pending;
  }
  function message(title,body,buttons){
    shade.hidden=false;
    shade.innerHTML='<section><h2></h2><p></p>'+buttons+'</section>';
    choose(shade,"h2").textContent=title;choose(shade,"p").textContent=body;
    choose(shade,"button")?.focus({preventScroll:true});
  }
  const back='<button data-pi="exit">返回经典玩法</button>';
  function failure(error,retry){
    if(closed)return;
    failed=retry;
    if(playing){paused=true;engine.pause(true);audio.scene(false);}
    message("旅程暂时停下了",error.message,(retry?'<button data-pi="retry">重试</button>':"")+back);
  }
  function stop(){
    if(closed)return;
    if(playing&&!paused&&!reporting&&current())checkpoint("pause").catch(()=>{});
    live?.close();live=null;
    closed=true;clearInterval(timer);clearTimeout(toastTimer);
    document.removeEventListener("visibilitychange",hide);
    window.removeEventListener("pagehide",hide);
    audio.scene(false);engine?.dispose();
    if(enteredFull&&document.fullscreenElement)document.exitFullscreen()?.catch(()=>{});
    root.close();root.remove();
  }
  function draw(renew=false,resetScroll=renew){
    const run=current(),pos=choose(camp,".pi-page")?.scrollTop||0;
    s.fee=host.prices[s.slot==="duel"?"ai":"expedition"];
    s.blocked=clock?.remainingSeconds===0?"今天的游戏时间已用完，旅程会一直保留。":
      run?"":!available?"先在学习奖励里收藏第一张伙伴贴纸。":
      !host.unlocked?"完成今天的学习任务后就能出发。":
      s.balance<s.fee?"积分不足，可以先去练习。":"";
    camp.innerHTML=campMarkup(s);
    choose(camp,".pi-page").scrollTop=resetScroll?0:pos;
    if(renew)engine.mount(preview,{chosen:s.chosen,profile:s.profile},false);
  }
  function lobby(){
    playing=false;paused=false;reporting=battle=null;root.dataset.scene="camp";
    audio.scene(false);shade.hidden=true;
    s.tab="play";s.team=[...(current()?.team||s.profile.team)];s.chosen=s.team[0];
    draw(true);
  }
  function getSnapshot(){
    const saved=engine.snapshot();
    return battle?{isBattle:true,field:source,fight:saved}:saved;
  }
  function checkpoint(action="save"){
    return send(action,{saved:getSnapshot()});
  }
  function pause(){
    if(!playing||paused||reporting)return;
    paused=true;engine.pause(true);audio.scene(false);
    checkpoint("pause").catch(err=>failure(err));
  }
  function settings(){
    if(reporting)return;
    pause();
    const stats=engine.measure();
    const quality={auto:"自动",low:"低",medium:"中",high:"高"};
    const text=world==="explore"?"点任务带路，按 E 互动，空格跳跃，Q 换人。":"用招式蓄能，接力时抓住合击时机。";
    message(playing?"旅程暂停":"游戏设置", "拖动场景旋转视角，滚轮或双指缩放。"+(playing?"摇杆或 WASD 移动。"+text:""),
      '<div class="pi-row">'+Object.entries(quality).map(([k,v])=>'<button data-pi="quality" data-val="'+k+'" aria-pressed="'+(engine.preference===k)+'">'+v+'</button>').join("")+'</div>'+
      '<p>画质 · 当前'+quality[root.dataset.quality]+'　'+(clock?.remainingSeconds!=null?"剩余 "+Math.ceil(clock.remainingSeconds/60)+" 分钟":"")+'</p>'+
      '<button data-pi="eco" aria-pressed="'+engine.eco+'">省电模式 · '+(engine.eco?'开，目标 30 帧':'关，目标 60 帧')+'</button>'+
      (playing?'<details class="pi-metrics"><summary>本机表现 · '+(stats.seconds>=1?stats.fps.toFixed(1)+' FPS':'继续游玩后查看')+'</summary>'+
        '<p>当前场景累计 '+stats.seconds.toFixed(1)+' 秒 · '+stats.width+' × '+stats.height+'<br>帧间隔第 95 百分位 '+(stats.p95===251?'超过 250':stats.p95)+' 毫秒 · 超过 50 毫秒的帧 '+stats.over50+
        '<br>每帧约 '+stats.draws+' 次绘制 · '+stats.triangles+' 个三角形</p>'+
        '<button data-pi="reset-metrics">重新测量</button></details>':'')+
      audio.controls()+'<button data-pi="full">切换全屏</button><button data-pi="resume">'+(playing?"继续旅程":"返回")+'</button>'+
      (playing?'<button data-pi="camp">保存并回营地</button>':""));
  }
  function hide(){if(live){live.visibility();return;}if(playing&&!reporting&&!paused&&document.hidden)settings();}
  document.addEventListener("visibilitychange",hide);window.addEventListener("pagehide",hide);
  root.oncancel=e=>{e.preventDefault();if(live){live.escape();return;}if(!engine||!playing&&shade.hidden){stop();host.close();}
    else if(shade.hidden)settings();else if(!playing)shade.hidden=true;};
  function result(stats){
    if(reporting)return reporting;
    const badges=s.profile.badges,heroes=s.profile.roster;
    reporting=send("result",{stats,saved:battle?source:null}).then(r=>({
      ...r,newBadges:r.profile.badges.filter(id=>!badges.includes(id)).map(id=>BADGES[id]),
      newHeroes:r.profile.roster.filter(id=>!heroes.includes(id))
    }));
    reporting.catch(err=>failure(err,async()=>{
      reporting=null;
      await result(stats);
      if(!closed){paused=false;engine.pause(false);shade.hidden=true;}
    }));
    return reporting;
  }
  async function finish(stats){
    if(locked||closed)return;
    locked=true;
    try{
      if(stats)await result(stats);
      else await send("leave");
      if(closed)return;
      if(battle){
        reporting=battle=null;
        enter(source);
      }else lobby();
    }catch(err){if(!reporting)failure(err,()=>finish(stats));}
    finally{locked=false;}
  }
  let mountArena,mountAdventure;
  function enter(saved){
    const run=current();
    const options={...run,...battle,profile:s.profile,saved,toast,cue,finish,report:result,
      event:async flag=>{
        try{
          const r=await send("event",{flag,saved:getSnapshot()});
          if(r.earned)toast("星砂 +"+r.earned);
          return r;
        }catch(err){toast(err.message);throw err;}
      },
      battle:info=>{
        if(battle||locked)return;
        source=getSnapshot();battle={...info,mode:"boss"};
        enter(null);
      }};
    world=options.mode;
    playing=true;paused=false;root.dataset.scene="game";shade.hidden=true;
    engine.mount(world==="explore"?mountAdventure:mountArena,options);
    audio.scene(true,world==="boss");
    if(document.hidden)settings();
  }
  async function launch(){
    message("正在整备行囊","加载伙伴与场景…","");
    ({mountArena}=await import("./arena.js"));
    if(s.slot==="expedition")({mountAdventure}=await import("./adventure.js"));
    if(closed)return;
    const {fee,map,team,level,control}=s;
    const r=current()?await send("resume"):await send("start",{fee,map,team,level,control,mode:s.slot==="duel"?s.mode:"explore"});
    if(closed||!r)return;
    const saved=current().saved;
    if(s.slot==="expedition"&&saved?.isBattle){
      battle={boss:"rock",mode:"boss",map:"forest"};source=saved.field;enter(saved.fight);
    }else enter(saved);
  }
  async function handle(key,value){
    if(key==="exit"){stop();host.close();return;}
    if(key==="retry"){await failed();return;}
    if(key==="full"){
      if(document.fullscreenElement)await document.exitFullscreen();
      else if(document.documentElement.requestFullscreen){
        try{await document.documentElement.requestFullscreen();enteredFull=true;}
        catch{toast("浏览器未允许全屏，已使用整个可视区域。");}
      }else toast("已使用整个可视区域。");
      return;
    }
    if(live){if(key==="options")live.pause();return;}
    if(key==="live"){
      const {openLive}=await import("./live.js");
      if(!closed)live=openLive({root,host,engine,s,shade,cue,toast,
        update:r=>{clock=r.playTime;if(r.balance!=null)s.balance=r.balance;host.update(r);},
        back:()=>{live?.close();live=null;if(!closed)lobby();}});
      return;
    }
    if(key==="options"){settings();return;}
    if(key==="eco"){engine.setEco(!engine.eco);settings();return;}
    if(key==="reset-metrics"){engine.resetStats();settings();return;}
    if(key==="quality"){engine.configure(value);settings();return;}
    if(key==="resume"){
      if(playing){await send("resume");paused=false;engine.pause(false);audio.scene(true,world==="boss");}
      shade.hidden=true;return;
    }
    if(key==="camp"){await chain;if(!closed)lobby();return;}
    if(key==="start"){await launch();return;}
    if(key==="abandon"){
      message("结束旅程？","已得到的材料和伙伴会保留。本局不能再继续，重新开局需要新门票。",
        '<button data-pi="resume">先保留</button><button data-pi="leave">确认结束</button>');return;
    }
    if(key==="leave"){await send("leave");lobby();return;}
    const before=s.chosen;
    if(key==="tab"){
      s.tab=value;draw();choose(camp,".pi-page").scrollTop=0;return;
    }
    if(key==="world"){s.slot=value;lobby();return;}
    if(key==="slot"){
      if(current()){toast("本次旅程已锁定队伍，结束后可以更换。");return;}
      if(s.team.includes(s.chosen)&&s.team[+value]!==s.chosen)s.team.reverse();
      else s.team[+value]=s.chosen;
    }else if(key==="choose")s.chosen=value;
    else if(key==="train"){
      camp.setAttribute("aria-busy","true");
      try{await send("train",{hero:s.chosen,item:value});}
      finally{camp.removeAttribute("aria-busy");}
      cue("heal");
    }else if(["mode","map","level","control"].includes(key))s[key]=value;
    if(!closed)draw(before!==s.chosen||key==="train",false);
  }
  root.onclick=async e=>{
    const button=e.target.closest("button");
    if(!button)return;
    if(locked){
      if(button.dataset.pi==="tab"&&!playing&&shade.hidden){
        s.tab=button.dataset.val;draw(false,true);
      }
      return;
    }
    if(button.dataset.live){live?.action(button.dataset.live);return;}
    if(button.dataset.audio){audio.toggle(button);return;}
    if(!button.dataset.pi)return;
    locked=true;
    try{audio.unlock();await handle(button.dataset.pi,button.dataset.val);}
    catch(err){failure(err);}
    finally{locked=false;}
  };
  message("前往伙伴群岛","正在准备营地…",back);
  try{
    engine=createEngine(root,{lost:()=>{if(live)live.pause();pause();message("画面正在恢复","上一次进度已保留。",back);},
      restored:()=>{if(live){live.close();live=null;toast("请从好友实时赛接回比赛。");}if(playing)settings();else lobby();}});
    send("status").then(()=>{if(!closed)lobby();}).catch(err=>failure(err));
    timer=setInterval(()=>{
      if(closed||!playing||paused||locked||document.hidden||reporting)return;
      checkpoint().then(()=>{
        if(!closed&&playing&&clock?.remainingSeconds===0)settings();
      }).catch(err=>failure(err));
    },6000);
  }catch(err){failure(err);}
  return stop;
}
