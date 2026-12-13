import {Game} from "./engine.js";
import {liveChase} from "./live.js?v=20261213-cast1";
import {cast,unlocked} from "./cast.js";
import {fittingRoom} from "./wardrobe.js";
import {settingsFor,stages,normalizeText} from "./curriculum.js";
import {printable} from "./typing.js";
import {createWorld,autoQuality} from "./world.js?v=20261213-cast1";
import {soundscape} from "./audio.js";
import {menu,settings,controls,wordPicker,setup,storyPanel,coursePanel,specials,skins,mapPanel,button,esc,home,icon,views,roles,maps,weather} from "./ui.js?v=20261213-cast1";
import {mountHud} from "./hud.js";
import {weakKeys,report,medals,results} from "./records.js";
import {textbook,selection} from "./textbook.js";

const mobile=matchMedia("(pointer:coarse)").matches||
  (navigator.maxTouchPoints>0 && matchMedia("(hover:none)").matches);
const defaults={
  role:"police",map:"city",weather:"clear",quality:"auto",skin:"classic",camera:"classic",
  inputMode:mobile?"touch":"keyboard",padSize:"auto",
  size:30,difficulty:"auto",duration:0,distance:100,stage:1,lesson:1,ghost:true,keyboard:true,
  reduced:document.documentElement.dataset.motion==="reduce"||matchMedia("(prefers-reduced-motion: reduce)").matches,
  obstacles:false,items:true,music:20,effects:55,voice:85,mute:false
};
function preferences(key){
  let stored;
  try{stored=JSON.parse(localStorage.getItem(key));}catch{}
  const p={...defaults};
  for(const k of Object.keys(p)){
    if(typeof stored?.[k]===typeof p[k])p[k]=stored[k];
  }
  const options={
    map:Object.keys(maps),weather:Object.keys(weather),camera:Object.keys(views),role:Object.keys(roles),
    skin:Object.keys(cast),quality:["auto","low","medium","high"],size:[23,30,38],
    inputMode:["keyboard","touch"],padSize:["auto","compact","large"],
    difficulty:["auto","1","2","3","4","5","6"],duration:[0,30,60,120,300,600],distance:[100,200,400]
  };
  for(const [k,values] of Object.entries(options))if(!values.includes(p[k]))p[k]=defaults[k];
  for(const k of ["music","voice","effects"])if(!(0<=p[k]&&p[k]<=100))p[k]=defaults[k];
  if(!stages[p.stage-1]?.lessons[p.lesson-1]){p.stage=1;p.lesson=1;}
  return p;
}
function inputSettings(form){
  const fields={};
  for(const el of form.elements){
    const k=el.name;
    if(!k)continue;
    if(k==="course"){
      [fields.stage,fields.lesson]=el.value.split("-").map(Number);
    }else fields[k]=el.type==="checkbox"?el.checked:typeof defaults[k]==="number"?+el.value:el.value;
  }
  return fields;
}

window.mountSpeedChase=function mountSpeedChase(box,host){
  const dialog=document.createElement("dialog"), events=new AbortController();
  dialog.className="sc-game";
  dialog.setAttribute("aria-label","生死时速");
  dialog.innerHTML=`<div class="sc-world"></div><div class="sc-ui"></div><div class="sc-overlay" hidden></div>`;
  box.replaceChildren(dialog);
  dialog.showModal();
  const [stage,ui,overlay]=dialog.children;
  const p=preferences(host.storageKey), audio=soundscape(p);
  const courseKey=()=>host.storageKey+":course:"+p.inputMode;
  const live=()=>dialog.isConnected && !events.signal.aborted && host.live();
  const listen=(node,name,handler)=>node.addEventListener(name,handler,{signal:events.signal});
  let phase="loading", status, game, world, worldKey, raf=0, last=0, lastHud=0;
  const deck=new ResizeObserver(entries=>{
    for(const {target} of entries)if(target.isConnected)dialog.style.setProperty("--deck",target.offsetHeight+"px");
  });
  let hud, run, payload, book, lastOptions, speaker, job=0, popup, pausedFrom, speechTask, duration=0,reportState;
  const save=()=>{
    try{
      localStorage.setItem(host.storageKey,JSON.stringify(p));
      localStorage.setItem(courseKey(),JSON.stringify({stage:p.stage,lesson:p.lesson}));
    }catch{}
  };
  function selectCourse(){
    let saved;
    try{
      saved=JSON.parse(localStorage.getItem(courseKey()));
      const legacy=JSON.parse(localStorage.getItem(host.storageKey));
      if(!saved&&p.inputMode==="keyboard"&&legacy&&!legacy.inputMode)saved=legacy;
    }catch{}
    if(saved&&Number.isInteger(saved.stage)&&saved.stage<=status.stage&&
        Number.isInteger(saved.lesson)&&stages[saved.stage-1]?.lessons[saved.lesson-1]){
      p.stage=saved.stage;p.lesson=saved.lesson;
    }else{
      p.stage=status.stage;
      p.lesson=stages[p.stage-1].lessons.find(x=>!status.lessons[p.stage+"-"+x.id])?.id||1;
    }
  }
  function changeInput(inputMode){
    p.inputMode=inputMode;
    status=null;
    return init();
  }
  let wardrobe;
  function closeWardrobe(){
    wardrobe?.dispose();wardrobe=null;
  }
  function show(id,title,body,close=true){
    closeWardrobe();
    ui.inert=true;
    popup=id;
    overlay.hidden=false;
    overlay.innerHTML=`<form class="sc-panel" aria-label="${esc(title)}">
      <div class="sc-panelhead"><h2>${esc(title)}</h2>${close?button("close",icon("close"),"",'aria-label="关闭"'):""}</div>
      ${body}<div class="sc-fault" role="alert"></div></form>`;
    overlay.firstChild.onsubmit=e=>e.preventDefault();
    overlay.querySelector("button:not(:disabled)")?.focus({preventScroll:true});
  }
  function hide(){closeWardrobe();overlay.hidden=true;overlay.replaceChildren();popup="";ui.inert=false;}
  function fault(e){
    if(!live())return;
    if(overlay.hidden)show("fault","暂时无法开始",button("menu","返回菜单")+home,false);
    overlay.querySelector(".sc-fault").textContent=e.message;
  }
  function change(next){
    phase=next;dialog.dataset.phase=phase;
    dialog.dataset.playing=String(phase==="play");
    last=0;
  }
  function loadWorld(c){
    const quality=p.quality==="auto"?autoQuality({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,
      cores:navigator.hardwareConcurrency,memory:navigator.deviceMemory,mobile}):p.quality;
    dialog.dataset.quality=quality;
    const key=[c.map,c.weather,quality,p.reduced,c.seed].join("/");
    if(key===worldKey&&world)return;
    world?.dispose();world=null;
    const canvas=document.createElement("canvas");
    canvas.setAttribute("aria-label","三维追逐赛道");
    stage.replaceChildren(canvas);
    if(!canvas.getContext("webgl2",{antialias:quality!=="low",alpha:false}))
      throw Error("此浏览器无法开启 WebGL 2。请打开硬件加速或换用支持三维图形的浏览器。");
    world=createWorld(canvas,{map:c.map,weather:c.weather,quality,mobile,reduced:p.reduced,seed:c.seed});
    worldKey=key;
    canvas.onwebglcontextlost=e=>{
      if(canvas!==stage.firstChild || !live())return;
      e.preventDefault();pause();worldKey=null;
      show("lost","三维画面已中断",button("restore","恢复画面","sc-primary")+home,false);
    };
  }
  function refreshMenu(){
    deck.disconnect();
    dialog.dataset.input=p.inputMode;
    dialog.dataset.pad=p.padSize;
    reportState=null;
    save();
    const preview={preview:true,skin:p.skin,player:{role:p.role,pos:0},opponents:[{role:p.role==="police"?"thief":"police",pos:1}],objects:[],elapsed:0};
    game=preview;
    ui.innerHTML=menu(status,p);
    loadWorld({...p,seed:55});
    world.draw(game,0);
  }
  const online=liveChase({dialog,ui,overlay,host,p,deck,show,hide,live,change,goMenu,audio,loadWorld,
    draw(state,dt){game=state;world.draw(state,dt);}});
  function goMenu(){
    if(phase==="online")online.dispose();
    ++job;
    if(phase==="play"||phase==="ready")host.stopClock();
    audio.pause();speaker?.stop();
    change("menu");hide();hud=null;payload=null;run=null;
    if(!status)return init();
    refreshMenu();
    schedule();
  }
  async function readStatus(inputMode){
    const result=await host.request({op:"chaseStatus",inputMode});
    if((result.inputMode||"keyboard")!==inputMode)throw Error("请连接支持触屏打字的家庭版主机。");
    return result;
  }
  async function init(){
    change("loading");show("loading","生死时速","<p>正在准备赛道…</p>"+home,false);
    const id=++job;
    try{
      const data=await readStatus(p.inputMode);
      if(!live()||job!==id)return;
      status=data;
      selectCourse();
      if(!unlocked(p.skin,status.coins))p.skin="classic";
      goMenu();
      if(host.report){host.report=false;openPanel("report");}
    }catch(e){
      if(!live())return;
      show("offline","暂时无法载入",`<p>${esc(e.message)}</p>`+button("retry","重新加载")+home,false);
    }
  }
  async function say(){
    if(p.mute||!p.voice){hud?.status("请在设置中开启语音");return;}
    const q=game.typing.prompt;
    try{
      speechTask??=host.speech(()=>p.voice/100);
      speaker=await speechTask;
      if(!live()){speaker.close();return;}
      if(game.typing?.prompt!==q||!["ready","play"].includes(phase))return;
      const audio=lastOptions.prompts?.find(x=>x.id&&x.id===q.id)?.audio;
      await speaker.play({en:q.text,audio});
    }catch(e){if(live()&&game.typing?.prompt===q)hud?.status("语音暂不可用，可重听或看提示");}
  }
  async function start(options){
    if(phase==="starting"||phase==="ending")return;
    const id=++job;
    if(["play","ready"].includes(phase))host.stopClock();
    speaker?.stop();
    change("starting");audio.unlock();
    show("starting","准备起跑","<p>检查赛道和练习内容…</p>",false);
    try{
      const cfg=settingsFor({
        inputMode:p.inputMode,stage:p.stage,lesson:p.lesson,difficulty:p.difficulty,role:p.role,map:p.map,weather:p.weather,
        obstacles:p.obstacles,items:p.items,weak:weakKeys(status.keys).join(""),history:status.history,bestWpm:status.bestWpm,...options
      });
      if(cfg.mode==="race"&&p.ghost)cfg.ghost=status.ghosts[cfg.distance];
      const {stage,lesson,distance,role,mode,level,map,challenge,cue,book}=cfg;
      const ticket=await host.request({op:"chaseStart",inputMode:p.inputMode,stage,lesson,distance,role,mode,level,map,challenge,cue,book});
      if(!live()||job!==id)return;
      run=ticket.id;payload=null;lastOptions=options;
      game=new Game({...cfg,seed:ticket.seed});
      game.camera=p.camera;game.skin=p.skin;
      hide();change("ready");
      deck.disconnect();
      hud=mountHud(ui,game,{...p,sound:audio},say,char=>enter(char,"touch"));
      deck.observe(ui.querySelector(".sc-console"));
      loadWorld(game.config);
      world.draw(game,0);
      hud.type(true);lastHud=0;
      if(document.hidden)pause();
      schedule();
    }catch(e){
      if(!live()||id!==job)return;
      host.request({op:"parkStop",clockActivity:"chase"}).catch(()=>{});
      change("blocked");
      show("blocked","暂时无法开局",`<p>${esc(e.message)}</p>`+button("menu","返回菜单")+home,false);
    }
  }
  function pause(){
    if(!["play","ready"].includes(phase))return;
    pausedFrom=phase;
    game.pause();audio.pause();speaker?.stop();host.stopClock();change("paused");
    show("pause","已暂停",`<p>按 Esc 或点击继续。重新挑战和返回菜单会放弃这局。</p>
      <div class="sc-actions">${button("resume","继续游戏","sc-primary")}${button("again","重新挑战")}${button("menu","返回菜单")}${home}</div>`,false);
  }
  function resume(){
    hide();change(pausedFrom);game.resume();audio.unlock();
    if(phase==="play")host.clock();
    if(game.config.cue==="listen")say();
    schedule();
  }
  function end(){
    if(phase==="ending")return;
    change("ending");duration=0;
    speaker?.stop();audio.play(game.won?game.player.action==="capture"?"capture":"win":"loss");
    payload={op:"chaseSettle",id:run,result:game.result()};
    host.stopClock();
    schedule();
  }
  async function settle(){
    change("saving");
    show("saving","正在保存成绩","<p>正在核对本局记录…</p>",false);
    const id=++job;
    try{
      const receipt=await host.request(payload);
      if(!live()||job!==id)return;
      const before=status;status=receipt.status;
      if(status.stage>before.stage){p.stage=status.stage;p.lesson=1;save();}
      change("result");
      show("result",game.won?"挑战成功":game.mode==="practice"?"练习小结":"本局结束",results(receipt,payload.result,before),false);
      host.settled(receipt);
    }catch(e){
      if(!live()||id!==job)return;
      change("result");show("failed","成绩尚未保存",`<p>${esc(e.message)}</p>`+button("settle","原局重试","sc-primary")+button("menu","放弃并返回"),false);
    }
  }
  function schedule(){
    if(live()&&!raf&&!document.hidden)raf=requestAnimationFrame(frame);
  }
  function frame(now){
    raf=0;
    if(!live()||document.hidden||!world||!["menu","ready","play","ending"].includes(phase))return;
    const dt=last?Math.max(0,(now-last)/1000):0;
    if(wardrobe){
      wardrobe.tick(now);
      if(!p.reduced)schedule();
      return;
    }
    if(phase==="menu"&&(p.reduced||popup))return;
    if(phase==="menu"&&dt>0&&dt<(mobile?.049:.033)){schedule();return;}
    last=now;
    if(phase==="play"){
      if(dt>2.5){pause();return;}
      game.step(dt);
      if(now-lastHud>70){hud.tick();lastHud=now;}
      audio.update(game);
      if(game.done){hud.tick();end();}
    }
    if(phase==="ending"){
      duration+=dt;
      if(duration>(p.reduced?.18:1.25)){settle();return;}
    }
    world.draw(game,dt);
    schedule();
  }
  function keydown(e){
    if(!live())return;
    if(phase==="online")return online.keydown(e);
    if(e.key==="Escape"){
      e.preventDefault();
      if(e.repeat)return;
      if(phase==="paused"&&popup==="pause")resume();
      else if(phase==="menu"&&popup){job++;hide();schedule();}
      else pause();
      return;
    }
    if(!["ready","play"].includes(phase))return;
    if(p.inputMode==="touch"){
      if(printable(e)!==null||e.key==="Enter"){
        e.preventDefault();
        hud.status("本局请点屏幕键盘");
      }
      return;
    }
    if(e.isComposing||e.keyCode===229){hud.status("请切换至英文输入法");return;}
    if(e.key===" ")e.preventDefault();
    if(printable(e)===null)return;
    e.preventDefault();
    enter(e,"keyboard");
  }
  function enter(e,source){
    if(!live()||p.inputMode!==source||!["ready","play"].includes(phase))return;
    if(phase==="ready"){change("play");host.clock();audio.unlock();}
    const ok=game.input(e);
    if(ok===null)return;
    audio.play(ok?"hit":"miss");
    hud.type();
    if(game.done)end();
  }
  async function loadBook(key){
    const id=++job;
    show("english","英语复习","<p>正在读取家庭教材…</p>");
    try{
      let next=await host.request({op:"chaseEnglish",book:key});
      if(!key&&!next.book&&next.books.length&&live()&&id===job)
        next=await host.request({op:"chaseEnglish",book:next.books[0].id});
      if(!live()||id!==job)return;
      book=next;show("english","英语复习",textbook(book));
      if(book.books.length)selection(overlay.firstChild,book);
    }catch(e){if(id===job)fault(e);}
  }
  function openPanel(action,value){
    if(action!=="report"||!value)reportState=null;
    const panels={
      controls:()=>["输入方式",controls(p)],wordpick:()=>["单词挑战",wordPicker()],
      settings:()=>["游戏设置",settings(p)],story:()=>["失物快递 · 剧情闯关",storyPanel(status)],
      practice:()=>["自由练习",setup("practice",status,p)],race:()=>["竞速挑战",setup("race",status,p)+button("specials","特别挑战")],
      specials:()=>["特别挑战",specials(p)],medals:()=>["成就记录",medals(status)],report:()=>["打字报告",report(reportState||status,value)],
      map:()=>["地图选择",mapPanel(p)],skin:()=>["角色装扮",skins(status,p)],
      training:()=>["打字训练",coursePanel(status,p,+value||status.stage,false)],
      course:()=>["选择追逐课程",coursePanel(status,p,+value||p.stage,true)]
    };
    show(action,...panels[action]());
  }
  async function scope(mode,period){
    const id=++job;
    show("report","打字报告","<p>正在读取记录…</p>");
    try{
      const state=mode===p.inputMode?status:await readStatus(mode);
      if(!live()||job!==id)return;
      reportState=state;
      openPanel("report",period);
    }catch(e){if(id===job)fault(e);}
  }
  function launch(mode,form){
    if(mode==="test")return start({mode});
    const {custom,range,ghost,...opts}=inputSettings(form);
    if((custom||range)&&/[^\x20-\x7e\r\n]/.test(custom||range))throw Error("请输入英文、数字或半角符号。");
    const lines=custom?.split(/\r?\n/).map(normalizeText).filter(Boolean);
    if(lines?.some(t=>t.length>500))throw Error("单行最多 500 个字符，请换行。");
    if(mode==="race"){delete opts.duration;p.ghost=ghost;}
    const {stage,lesson,...settings}=opts;
    Object.assign(p,settings);
    save();
    return start({...opts,mode,range:lines?.length?"":range,prompts:lines?.map(text=>({text,kind:text.includes(" ")?"sentence":"word"}))});
  }
  function command(cmd){
    const [action,value,which]=cmd.split(":"), form=overlay.firstChild;
    switch(action){
      case "net":return online.command(value);
      case "close": ++job;hide();schedule();return;
      case "retry": return init();
      case "menu": return goMenu();
      case "role": p.role=value;return refreshMenu();
      case "input":
        for(const el of form.querySelectorAll("[data-sc^='input:']"))el.setAttribute("aria-pressed",String(el.dataset.sc===cmd));
        return;
      case "scope": return scope(value,which);
      case "targeted":
        if(p.inputMode!==value){
          if(reportState?.inputMode!==value)return;
          p.inputMode=value;status=reportState;selectCourse();refreshMenu();
        }
        return start({mode:"practice",challenge:"weak"});
      case "words":return start({mode:"chase",challenge:"words",role:"police",stage:3,lesson:+value});
      case "quick": return start({mode:p.role==="police"?"chase":"escape"});
      case "again": return start(lastOptions);
      case "chapter":
        form.querySelector(`[data-chapter="${value}"]`).scrollIntoView({block:"start"});
        return;
      case "level": return start({mode:"story",level:+value});
      case "lesson": return start({mode:"training",stage:+value,lesson:+which});
      case "choose": p.stage=+value;p.lesson=+which;return goMenu();
      case "skin":
        openPanel("skin");
        wardrobe=fittingRoom(overlay.firstChild,status,p,id=>{p.skin=id;goMenu();});
        schedule();return;
      case "map": if(value){
        Object.assign(p,{map:value,weather:({snow:"snow",desert:"dust",future:"night",forest:"wind"})[value]||"clear"});
        refreshMenu();openPanel("map");return;
      }break;
      case "start": return launch(value,form);
      case "challenge":
        if(value==="words")return openPanel("wordpick");
        if(value==="review")return loadBook();
        return start({mode:value==="extreme"?"escape":value==="weak"||value==="left"||value==="right"?"practice":"chase",challenge:value});
      case "english": return loadBook();
      case "units":{
        const list=[...form.querySelectorAll("[name=unit]")];
        const all=list.every(x=>x.checked);
        list.forEach(x=>x.checked=!all);selection(form,book);return;
      }
      case "textbook": {
        const opts=selection(form,book);
        if(opts.cue==="listen"&&(p.mute||!p.voice))throw Error("请先在设置中开启语音。");
        if(opts.prompts.length)return start(opts);
        return;
      }
      case "save":{
        const {inputMode,...opts}=inputSettings(form);
        const mode=inputMode||form.querySelector('[data-sc^="input:"][aria-pressed=true]')?.dataset.sc.split(":")[1];
        Object.assign(p,opts);
        return mode&&mode!==p.inputMode?changeInput(mode):goMenu();
      }
      case "pause":return pause();
      case "resume":return resume();
      case "restore":
        if(phase==="paused"){loadWorld(game.config);return resume();}
        return goMenu();
      case "settle":return settle();
      case "finish": if(phase==="ready")return goMenu();game.finish();return end();
      case "camera":{
        const keys=Object.keys(views);
        p.camera=game.camera=keys[(keys.indexOf(game.camera)+1)%keys.length];
        save();hud.view();return;
      }
      case "keyboard": p.keyboard=!p.keyboard;save();hud.keyboard(p.keyboard);hud.type(phase==="ready");return;
      case "hint": game.hint();hud.type(phase==="ready");return;
      case "say": return say();
    }
    openPanel(action,value);
  }
  listen(dialog,"click",e=>{
    const el=e.target.closest("[data-sc]");
    if(!el||el.disabled)return;
    Promise.resolve().then(()=>command(el.dataset.sc)).catch(fault);
  });
  listen(dialog,"change",e=>{
    if(popup!=="english")return;
    const {name,value}=e.target;
    if(name==="grade")loadBook(book.books.find(b=>b.grade===+value)?.id);
    else if(name==="book")loadBook(value);
    else selection(overlay.firstChild,book);
  });
  listen(dialog,"cancel",e=>e.preventDefault());
  listen(dialog,"park-limit",()=>{
    if(phase!=="play")return;
    game.finish();
    game.reason="今日游戏时间已用完，练习已收尾";
    end();
  });
  listen(dialog,"paste",e=>{if(["play","ready"].includes(phase)){e.preventDefault();hud.status("请逐键输入");}});
  listen(window,"keydown",keydown);
  listen(window,"blur",pause);
  listen(document,"visibilitychange",()=>{
    if(phase==="online")return online.visibility();
    if(document.hidden)pause();else schedule();
  });
  listen(window,"resize",()=>{if(world&&game)world.draw(game,0);});
  init();
  return ()=>{
    closeWardrobe();online.dispose();job++;events.abort();cancelAnimationFrame(raf);speaker?.close();audio.close();
    deck.disconnect();world?.dispose();world=null;dialog.close();dialog.remove();
  };
};
