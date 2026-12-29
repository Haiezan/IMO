import {announcement,reminders,stationAudio,closureText} from "./announcements.js?v=20261219-places1";
import {trainKey} from "./riders.js?v=20261218-seat1";
import {instruments} from "./score.js?v=20261226-passengers1";
import {schoolLines} from "./students.js?v=20261229-school1";
import {passengerPicker,passengerScene,scenes,identities,roleScenes,roleLines} from "./passengers.js?v=20261229-school1";

// [offset, duration, fallback text] in the local Mandarin recording.
export const lessons=[
  [0,6.2334,"先点一下青松家园。看看有多少人想去星湖中心。"],
  [6.2334,7.2564,"按住青松家园，拖到星湖中心。松开手，地铁就建好啦。"],
  [13.4898,6.4545,"点上方的播放键，发车吧！看看第一批乘客怎么到站。"],
  [19.9443,5.7279,"找到星湖中心旁的加号，按住它，拖到南湾学校。"],
  [25.6722,4.8985,"把下方的列车拖到彩色线路上，再加一列车。"],
  [30.5707,7.5843,"从星湖中心出发，拖过东港商场和云杉公园，在金桂火车站松手。"],
  [38.1551,4.7281,"让两条线路共用一个车站，就能自动换乘。"],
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

export function soundscape(host,prefs,notify,caption=()=>{}){
  const channels=["music","ambience","effects","voice"];
  let ctx,master,band,timer,city,playing=false,step=0,next=0,platform=0;
  const banks={};
  let captionTimer,recording,voice,serial=0,speaking=false,closed=false;
  let afterTip=null,closurePlaying=false;
  let build,kind="",focus=null,said="",tipIndex=0,tipIn=55,previousTick=0;
  const bus={},last=new Map(),pick=passengerPicker();
  const volume=()=>Math.min(1,Math.max(0,host.volume()/100))*prefs.level/100;
  function mix(){
    if(!ctx)return;
    const smooth=(node,v)=>node.gain.setTargetAtTime(v,ctx.currentTime,.035);
    smooth(master,volume());
    for(const k of channels){
      const level={music:.63,ambience:.82,effects:.86,voice:1}[k];
      smooth(bus[k],(k==="voice"||prefs[k])?level*(speaking&&k!=="voice" ? .26 : 1):0);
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
      }
      if(ctx.state!=="running")ctx.resume().catch(()=>{});
    }catch{}
  }
  function quiet(){
    if(speaking||captionTimer)caption(null);
    clearTimeout(captionTimer);captionTimer=null;
    serial++;afterTip=null;closurePlaying=false;
    if(voice){voice.onended=null;voice.stop();voice.disconnect();voice=null;}
    if(speaking&&typeof narration!=="undefined")narration.stop("metro");
    speaking=false;kind="";mix();
  }
  // One speech channel. Invalidate pending downloads as well as active sources.
  async function say(key,item){
    quiet();
    if(!prefs[key]||!volume()||document.hidden||closed)return;
    kind=key;closurePlaying=!!item?.closure;
    const id=serial,text=key==="voice"?lessons[item][2]:item.text??item;
    const current=()=>id===serial&&!closed&&!document.hidden&&prefs[key]&&volume()>0;
    const relevant=()=>!item?.valid||item.valid(city,focus);
    const done=()=>{
      if(serial!==id)return;
      if(speaking||captionTimer)caption(null);
      clearTimeout(captionTimer);captionTimer=null;
      speaking=false;kind="";closurePlaying=false;voice=null;mix();
      const pending=afterTip;
      afterTip=null;
      if(current())pending?.();
    };
    const failed=()=>{done();if(current()&&key==="voice")notify("语音暂不可用，按任务提示操作即可。");};
    // A request can be cancelled while decoding. Show only audible, located
    // announcements and passengers, never samples from the sound panel.
    const begin=()=>{
      if(!current()||!relevant())return false;
      if(item?.train||Number.isInteger(item?.stop))caption(item);
      return true;
    };
    if(item?.silent){
      if(!begin())return done();
      captionTimer=setTimeout(done,3300);
      return;
    }
    const narrate=()=>{
      if(!current()||!relevant())return done();
      speaking=true;mix();
      if(typeof narration==="undefined")return failed();
      narration.play("metro",[{lang:"zh-CN",text}],{rate:()=>.94,before:begin,done,error:failed});
    };
    // The recorded lesson still describes manually upgrading an interchange.
    if(!ctx||key==="voice"&&item===6)return narrate();
    try{
      let clip,offset=0,duration;
      if(key==="voice"){
        [offset,duration]=lessons[item];
        recording??=fetch(new URL("./guide-zh.mp3?v=20261218-sound1",import.meta.url)).then(r=>{
          if(!r.ok)throw Error("guide");
          return r.arrayBuffer();
        }).then(bytes=>ctx.decodeAudioData(bytes)).catch(e=>{recording=null;throw e;});
        clip=await recording;
      }else if(key==="effects"){
        const file=item.school?"./school-zh.mp3?v=20261229-school1":item.specific?"./roles-zh.mp3?v=20261228-roles1":"./journeys-zh.mp3?v=20261226-journeys1";
        banks[file]??=fetch(new URL(file,import.meta.url))
          .then(r=>{if(!r.ok)throw Error("passengers");return r.arrayBuffer();})
          .then(bytes=>ctx.decodeAudioData(bytes)).catch(e=>{delete banks[file];throw e;});
        clip=await banks[file];
        ({offset,duration}=item);
        if(clip.duration+.01<offset+duration)throw Error("incomplete passenger recording");
      }else{
        build??=stationAudio(ctx);
        clip=await build(item);duration=clip.duration;
      }
      if(!current()||!relevant())return done();
      speaking=true;mix();
      if(key==="reminders")cue("step");
      voice=ctx.createBufferSource();voice.buffer=clip;voice.connect(bus.voice);
      voice.onended=done;voice.start(ctx.currentTime,offset,duration);
      begin();
    }catch{narrate();}
  }
  function speak(index){
    if(!lessons[index]||!prefs.voice)return;
    if(kind==="reminders"){afterTip=()=>speak(index);return;}
    return say("voice",index);
  }
  function unfollow(){
    if(focus&&kind==="broadcast"&&!closurePlaying)quiet();
    focus=null;said="";
  }
  function follow(s,key,manual=false){
    if(key!==focus){unfollow();focus=key;}
    if(!key||!prefs.broadcast)return;
    // Finish the safety sentence, then use the latest snapshot and selection.
    if((kind==="reminders"||kind==="effects"||closurePlaying)&&manual){
      afterTip=()=>{if(focus&&city)follow(city,focus,true);};
      return;
    }
    const call=announcement(s,s.trains.find(t=>trainKey(t)===key));
    if(!call){unfollow();return;}
    // Never queue stale stations at high simulation speeds.
    const signature=[call.stop,call.arrived,...call.transfers].join("/");
    if(!manual&&(kind||signature===said))return;
    said=signature;
    return say("broadcast",{...call,train:call.arrived?null:key,location:call.arrived?call.name:"列车广播"});
  }
  function cue(name,force=false){
    if(!name||!band||!volume()||!prefs.effects||document.hidden||closed)return;
    const now=ctx.currentTime;
    const cooldown={arrive:3,depart:3,unhappy:12,cheer:6,reward:1};
    if(!force&&now-(last.get(name)??-Infinity)<(cooldown[name]||.18))return;
    last.set(name,now);band.effect(name,now+.015);
  }
  function passenger(old,s,result,selection){
    if(kind||!band||!volume()||!prefs.effects||ctx.state!=="running")return;
    const now=ctx.currentTime;
    if(now-(last.get("passenger")??-Infinity)<12)return;
    const event=passengerScene(old,s,result,selection,
      scene=>now-(last.get(scene)??-Infinity)>=32&&
        ((schoolLines[scene]||roleLines[scene])?.length!==1||last.get("spokenScene")!==scene));
    if(!event)return;
    const {scene,index,stop,valid,role}=event;
    const train=Number.isInteger(stop)?null:index;
    const source=train?train.replace("-"," 号线 ")+" 号车":s.places[stop].name;
    const location=identities[role]?identities[role]+" · "+source:source;
    last.set("passenger",now);last.set(scene,now);last.set("spokenScene",scene);
    say("effects",{...pick(scene,role),stop,train,location,valid});
  }
  function tick(){
    if(!playing||document.hidden||!band||ctx.state!=="running"||!volume())return;
    const now=ctx.currentTime;
    // Count actual time in service, independent of simulation speed or pauses.
    const elapsed=Math.min(.25,now-previousTick);
    previousTick=now;
    if(prefs.reminders&&city.trains.length){
      tipIn-=elapsed;
      if(tipIn<=0&&!kind&&!city.event&&city.trains.some(t=>t.at!==t.to)){
        say("reminders",reminders[tipIndex++%reminders.length]);
        tipIn=100;
      }
    }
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
      previousTick=ctx?.currentTime||0;next=platform=0;tick();timer=setInterval(tick,90);
    }else{
      if(kind==="broadcast"&&!closurePlaying)quiet();
      band?.stop("music");band?.stop("ambience");
    }
  }
  function reset(){
    unfollow();tipIn=55;tipIndex=0;
    run(null,0);quiet();band?.stop();last.clear();step=0;
  }
  function update(old,s,action,result,entry,speed,selection){
    if(entry)reset();
    run(s,speed);
    if(document.hidden)return;
    const lesson=s.mode==="tutorial"&&(entry&&!s.end||old.lesson!==s.lesson);
    if(lesson)speak(s.lesson);
    else if(s.end){
      if(kind==="reminders"||kind==="effects")afterTip=null;
      else quiet();
    }
    const e=s.event;
    const closure=!entry&&action==="clock"&&prefs.broadcast&&e?.name==="车站关闭"&&e.passed>old.t;
    if(!entry&&!closure)cue(reaction(old,s,action,result),!!s.end);
    if(!lesson&&!s.end&&action==="clock"&&speed){
      if(closure&&!closurePlaying){
        const alert=()=>{
          if(playing&&city?.event?.name==="车站关闭"&&city.event.stop===e.stop)
            say("broadcast",{closure:true,text:closureText,stop:e.stop,location:city.places[e.stop].name});
        };
        if(kind)afterTip=alert;else alert();
      }
      follow(s,selection);
      if(!closure&&s.t>old.t)passenger(old,s,result,selection);
    }
  }
  function changed(key){
    if(kind&&!prefs[kind]||!volume())quiet();
    if(!prefs[key]&&key!=="level")band?.stop(key);
    mix();
  }
  function preview(key){
    if(!volume())return notify("请先调高乐园和游戏音量");
    if(key==="broadcast")return say(key,{name:"星湖中心",arrived:false,transfers:[2],text:"下一站，星湖中心，可换乘2号线"});
    if(key==="reminders")return say(key,reminders[0]);
    if(key==="voice")return speak(city?.mode==="tutorial"?city.lesson:0);
    if(!band)return notify("此设备暂时无法播放游戏音效");
    quiet();band.stop();
    const at=ctx.currentTime+.02;
    if(key==="music")for(let i=0;i<8;i++)band.music(i,at+i*.32,.32);
    else if(key==="ambience")band.station(at,.93,true);
    else if(Object.hasOwn(scenes,key)||Object.hasOwn(roleScenes,key)||key==="unhappy"||key==="cheer"){
      const sample=pick(key);
      if(!sample.silent)say("effects",sample);
      return sample;
    }else return cue(key,true);
  }
  function dispose(){
    closed=true;reset();ctx?.close().catch(()=>{});
  }
  return {unlock,run,update,speak,follow,unfollow,changed,preview,reset,dispose};
}
