import {instruments} from "./score.js?v=20261218-sound1";

// [offset, duration, fallback text] in the local Mandarin recording.
export const lessons=[
  [0,6.2334,"先点一下青松家园。看看有多少人想去星湖中心。"],
  [6.2334,7.2564,"按住青松家园，拖到星湖中心。松开手，地铁就建好啦。"],
  [13.4898,6.4545,"点上方的播放键，发车吧！看看第一批乘客怎么到站。"],
  [19.9443,5.7279,"找到星湖中心旁的加号，按住它，拖到南湾学校。"],
  [25.6722,4.8985,"把下方的列车拖到彩色线路上，再加一列车。"],
  [30.5707,7.5843,"从星湖中心出发，拖过东港商场和云杉公园，在金桂火车站松手。"],
  [38.1551,4.7281,"点两条线路共用的车站，选择设换乘站。"],
  [42.8832,6.565,"点青松家园，再点扩容。给等车的人多留一点空间。"],
  [49.4482,6.1351,"点播放键，继续运营。在早高峰送达六名乘客。"],
  [55.5834,5.9373,"连通六座车站，累计送达十二人，就能完成实习。"],
  [61.5206,5.9143,"恭喜你完成实习！来看看这座城市的运营报告吧。"]
];

export function reaction(old,s,action,result){
  if(s.end&&!old.end)return s.end==="通关"?"cheer":s.end==="停运"?"unhappy":null;
  if(action==="clock"){
    if(s.happy<old.happy||s.lost>old.lost||s.places.some((p,i)=>p.jam>=4&&!(old.places[i]?.jam>=4)))return "unhappy";
    if(s.delivered>old.delivered&&(old.delivered===0||Math.floor(s.delivered/100)>Math.floor(old.delivered/100)))return "cheer";
    if(s.subsidy!==old.subsidy)return "reward";
    if(s.delivered>old.delivered||result.frames.some(f=>f.some(t=>t[4]===1)))return "arrive";
    if(result.frames.some(f=>f.some(t=>t[4]===0&&t[2]!==t[3])))return "depart";
  }
  if(["line","station","hub","expand"].includes(action))return "build";
  if(action==="study"||action==="research"||result.unlocked.length)return "reward";
  if(old.lesson!==s.lesson)return "step";
  return null;
}

export function soundscape(host,prefs,notify){
  const channels=["music","ambience","effects","voice"];
  let ctx,master,band,timer,city,playing=false,step=0,next=0,platform=0;
  let recording,voice,serial=0,speaking=false,closed=false;
  const bus={},last=new Map();
  const volume=()=>Math.min(1,Math.max(0,host.volume()/100))*prefs.level/100;
  function mix(){
    if(!ctx)return;
    const smooth=(node,v)=>node.gain.setTargetAtTime(v,ctx.currentTime,.035);
    smooth(master,volume());
    for(const k of channels){
      const level={music:.63,ambience:.82,effects:.86,voice:1}[k];
      smooth(bus[k],prefs[k]?level*(speaking&&k!=="voice" ? .26 : 1):0);
    }
  }
  // Unlock synchronously on the first gesture, before requesting the city.
  function unlock(){
    if(closed||document.hidden)return;
    try{
      if(!ctx){
        const Audio=window.AudioContext||window.webkitAudioContext;
        if(!Audio)return;
        ctx=new Audio();
        master=ctx.createGain();master.connect(ctx.destination);
        for(const key of channels){
          bus[key]=ctx.createGain();bus[key].gain.value=0;bus[key].connect(master);
        }
        band=instruments(ctx,bus);mix();
        fetch(new URL("./platform.mp3?v=20261218-sound1",import.meta.url))
          .then(r=>r.arrayBuffer()).then(bytes=>ctx.decodeAudioData(bytes))
          .then(buffer=>{if(!closed)band.setPlatform(buffer);})
          .catch(()=>{}); // The synthesized crowd also works without the recording.
      }
      if(ctx.state!=="running")ctx.resume().catch(()=>{});
    }catch{}
  }
  function quiet(){
    serial++;
    if(voice){voice.onended=null;voice.stop();voice.disconnect();voice=null;}
    if(speaking&&typeof narration!=="undefined")narration.stop("metro");
    speaking=false;mix();
  }
  async function speak(index){
    quiet();
    if(!lessons[index]||!prefs.voice||!volume()||document.hidden||closed)return;
    const [offset,duration,text]=lessons[index],id=serial;
    const current=()=>id===serial&&!closed&&!document.hidden&&prefs.voice&&volume()>0;
    const done=()=>{if(serial===id){speaking=false;voice=null;mix();}};
    const failed=()=>{done();if(current())notify("语音暂不可用，按任务提示操作即可。");};
    try{
      if(!ctx)throw Error("audio");
      recording??=fetch(new URL("./guide-zh.mp3?v=20261218-sound1",import.meta.url)).then(r=>{
        if(!r.ok)throw Error("guide");
        return r.arrayBuffer();
      }).then(bytes=>ctx.decodeAudioData(bytes));
      const clip=await recording;
      if(!current())return;
      speaking=true;mix();
      voice=ctx.createBufferSource();voice.buffer=clip;voice.connect(bus.voice);
      voice.onended=done;voice.start(ctx.currentTime,offset,duration);
    }catch{
      recording=null;
      if(!current())return;
      speaking=true;mix();
      if(typeof narration==="undefined")return failed();
      narration.play("metro",[{lang:"zh-CN",text}],{rate:()=>.94,done,error:failed});
    }
  }
  function cue(name,force=false){
    if(!name||!band||!volume()||!prefs.effects||document.hidden||closed)return;
    const now=ctx.currentTime;
    const cooldown={arrive:3,depart:3,unhappy:12,cheer:6,reward:1};
    if(!force&&now-(last.get(name)??-Infinity)<(cooldown[name]||.18))return;
    last.set(name,now);band.effect(name,now+.015);
  }
  function tick(){
    if(!playing||document.hidden||!band||ctx.state!=="running"||!volume())return;
    const now=ctx.currentTime;
    const pressure=Math.min(1,city.info.queue/Math.max(12,city.places.length*4));
    if(prefs.music){
      const beat=city.info.date[2].includes("高峰") ? .305 : .355;
      next=Math.max(now+.01,next);
      while(next<now+.18){band.music(step++,next,beat);next+=beat;}
    }
    if(prefs.ambience&&now>=platform){
      band.station(now+.01,pressure,city.trains.some(t=>t.at!==t.to));
      platform=now+1.52;
    }
  }
  function run(s,speed){
    city=s;
    const on=!!(s&&speed&&!s.end&&!closed&&!document.hidden);
    if(playing===on)return;
    playing=on;
    clearInterval(timer);
    if(on){
      next=platform=0;tick();timer=setInterval(tick,90);
    }else{
      band?.stop("music");band?.stop("ambience");
    }
  }
  function reset(){
    run(null,0);quiet();band?.stop();last.clear();step=0;
  }
  function update(old,s,action,result,entry,speed){
    if(entry)reset();
    run(s,speed);
    if(document.hidden)return;
    if(!entry)cue(reaction(old,s,action,result),!!s.end);
    if(s.mode==="tutorial"&&(entry&&!s.end||old.lesson!==s.lesson))speak(s.lesson);
    else if(s.end)quiet();
  }
  function changed(key){
    if(!prefs.voice||!volume())quiet();
    if(!prefs[key]&&key!=="level")band?.stop(key);
    mix();
  }
  function preview(key){
    if(!volume())return notify("请先调高乐园和游戏音量");
    if(key==="voice")return speak(city?.mode==="tutorial"?city.lesson:0);
    if(!band)return notify("此设备暂时无法播放游戏音效");
    quiet();band.stop();
    const at=ctx.currentTime+.02;
    if(key==="music")for(let i=0;i<8;i++)band.music(i,at+i*.32,.32);
    else if(key==="ambience")band.station(at,.93,true);
    else cue(key,true);
  }
  function dispose(){
    closed=true;reset();ctx?.close().catch(()=>{});
  }
  return {unlock,run,update,speak,changed,preview,reset,dispose};
}
