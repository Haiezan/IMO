import {ink} from "./plan.js?v=20261217-metro1";
import {createMap} from "./map.js?v=20261217-metro1";
import {gestures} from "./touch.js?v=20261217-metro1";
import {button,home,library,inspector,mission,report} from "./panels.js?v=20261217-metro1";

const layers=["城市地图","简约线路","客流热力","客流方向","车站拥堵","交通覆盖","列车载客"];
const titles={challenge:"关卡挑战",city:"城市挑战",sandbox:"自由沙盒",archive:"城市存档",medals:"规划师手册",board:"运营榜单"};
window.mountMetro=function(box,host){
  const root=document.createElement("section");
  root.className="mc-game";box.replaceChildren(root);
  root.innerHTML='<div class="mc-body"></div><dialog class="mc-dialog"></dialog><div class="mc-toast" role="status" hidden></div>';
  const $=selector=>root.querySelector(selector),body=$(".mc-body"),dialog=$("dialog");
  let libraryData,ui={},map,release,rev,slot,busy=false,alive=true,toastTimer,pending,queued,muted=false,audio;
  let undo=[],redo=[];
  function chime(note=660){
    if(muted||!host.volume())return;
    try{
      audio??=new AudioContext();
      const o=audio.createOscillator(),g=audio.createGain();
      o.frequency.value=note;o.connect(g);g.connect(audio.destination);
      g.gain.value=host.volume()*.0007;g.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+.26);
      o.start();o.stop(audio.currentTime+.28);
    }catch{/* Silent mode on devices without Web Audio. */}
  }
  function toast(msg){
    const t=$(".mc-toast");t.hidden=false;t.textContent=msg;clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>t.hidden=true,3700);
  }
  function show(name,content){
    dialog.innerHTML=`<div class="mc-head"><h2>${name}</h2>${button("dismiss","关闭")}</div>${content}`;
    if(!dialog.open)dialog.showModal();dialog.scrollTop=0;
  }
  function confirm(text,run){
    pending=run;show("确认操作",`<p>${text}</p>${button("ok","确认","primary")} ${button("dismiss","取消")}`);
  }
  function stop(){
    map?.stop();release?.();map=null;release=null;
    root.dataset.playing="false";host.stopClock();ui={};
  }
  async function menu(){
    stop();dialog.close();body.innerHTML='<p>正在读取城市…</p>';
    try{
      libraryData=await host.request({op:"metro",action:"status"});
      if(alive)body.innerHTML=home(libraryData);
    }catch(e){body.innerHTML=button("menu","重试")+' <button data-park="home">返回游戏乐园</button>';toast(e.message);}
  }
  function launch(options){
    const saves=libraryData.saves;
    const empty=[1,2,3,4,5,6].find(i=>!saves.some(x=>x.slot===i));
    const create=(i,r)=>send("new",{...options,slot:i,rev:r});
    if(empty)return create(empty,0);
    pending=i=>create(i,saves.find(x=>x.slot===i).rev);
    show("选择替换的存档",saves.map(x=>button("overwrite:"+x.slot,x.slot+" · "+x.title+"　"+x.delivered+" 人次","row")).join(""));
  }
  async function send(action,args={}){
    if(busy){if(action==="clock")queued=args;else toast("正在同步，请稍候再操作。");return;}
    busy=true;
    const entry=action==="new"||action==="load";
    if(entry)dialog.close();
    try{
      const result=await host.request({op:"metro",slot,rev,action,...args});
      if(!alive)return;
      slot=result.slot;rev=result.rev;
      if(entry){
        ui={s:result.city,x:0,y:0,zoom:1,layer:0,theme:0,stop:null,speed:0,draft:null,placing:false};
        stage();host.clock();
      }
      const prior=ui.s;
      ui.s=result.city;
      if(action!=="clock"){
        ui.speed=0;ui.stop=null;ui.draft=null;ui.placing=false;drawer("");
      }
      map.animate(result.frames,action==="clock"?ui.speed:0);
      if(result.unlocked.length)libraryData.badges.push(...result.unlocked);
      if(action==="save")toast("城市已保存到 "+slot+" 号存档");
      if(result.unlocked.length){toast("获得 · "+result.unlocked.join("、"));chime(990);}
      else if(action==="line")chime();
      if(ui.s.end){
        ui.speed=0;queued=null;root.dataset.playing="false";host.stopClock();
        show("城市运营报告",(result.paid?"<p>首通奖励已入账 · +1 积分　+1 经验</p>":"")+report(ui.s));
        if(result.paid)host.settled();
      }else if(prior.lesson!==ui.s.lesson)chime(880);
      refresh();
    }catch(e){
      ui.speed=0;queued=null;
      if(ui.s)refresh();
      if(e.message.includes("别处")||e.message.includes("设备")||e.message.includes("家长")||e.message.includes("时间已用完")){
        root.dataset.playing="false";show("城市已暂停",`<p>${e.message}</p>${button("menu","返回选城")}`);
      }else toast(e.message);
    }finally{
      busy=false;
      if(queued&&ui.s&&!ui.s.end&&alive){const q=queued;queued=null;send("clock",q);}
    }
  }
  function speed(n){
    if(ui.draft||ui.placing){toast("请先确认或取消建设。");return;}
    if(ui.s.end)return;
    ui.speed=n;refresh();send("clock",{speed:n});
  }
  function pause(){if(ui.speed)speed(0);}
  function drawer(name){$(".mc-stage").dataset.drawer=name;}
  function stage(){
    body.innerHTML=`<div class="mc-stage">
      <div class="mc-bar">${button("menu","‹ 选城")}<strong>${ui.s.title}</strong><div class="mc-hud"></div>
        ${button("save","存档")}${button("more","更多")}</div>
      <div class="mc-space">
        <aside class="mc-tools"></aside>
        <div class="mc-world"><canvas aria-label="地铁规划地图"></canvas>
          <div class="mc-task"></div>
          <div class="mc-views"><select aria-label="地图图层">${layers.map((l,i)=>`<option value="${i}">${l}</option>`).join("")}</select>
          ${button("theme","◐")}${button("out","−")}${button("reset","定位")}${button("in","＋")}${button("focus","沉浸")}</div>
          <div class="mc-build"></div>
        </div>
        <aside class="mc-info"></aside></div>
      <div class="mc-foot"><div class="mc-time"></div><div class="mc-event"></div>
        <div class="mc-mobile">${button("tools","线路")}${button("newLine","画线","primary")}${button("details","详情")}</div>
        ${button("report","运营报告","mc-wide")}</div>
    </div>`;
    map=createMap($("canvas"),ui);release=gestures($("canvas"),ui,map,gesture);
    root.dataset.playing=String(!ui.s.end);
  }
  function update(selector,html){
    const node=$(selector);
    if(node._markup!==html){node.innerHTML=html;node._markup=html;}
  }
  function refresh(){
    const s=ui.s,i=s.info,d=ui.draft;
    $(".mc-hud").innerHTML=`<b>第 ${i.date[0]} 天 ${i.date[1]} · ${i.date[2]}</b><span>资金 <b>${s.mode==="sandbox"?"∞":s.cash}</b></span><span>送达 <b>${s.delivered}</b></span><span>满意 <b>${s.happy}%</b></span>`;
    $(".mc-task").innerHTML=mission(ui);
    const highlight=s.mode==="tutorial"&&s.lesson<5;
    $(".mc-tools").innerHTML=`<h3>线路调度</h3>${button("newLine","＋ 新建线路","row primary"+(highlight&&s.lesson!==2?" glow":""),!!d)}
      ${button("station",ui.placing?"取消设站":"＋ 独立设站","row",!!d)}
      ${s.lines.map(l=>button("edit:"+l.id,`<i style="background:${ink(l.id)}">${l.id}</i><b>${l.loop?"环线":l.express?"快线":"普线"}</b><small>${l.stops.length} 站 · ${l.count} 列</small>`,"row mc-route"+(highlight&&s.lesson===2?" glow":""),!!d)).join("")}
      <p>${d?"编辑期间暂停运营。":s.lines.length?"点线路调整运力或改线。":"按需求画线，未建站的街区将自动设站。"}</p>
      ${button("guide","玩法说明","row")}`;
    update(".mc-info",inspector(ui));
    update(".mc-time",[0,1,2,4,8].map(n=>button("speed:"+n,n?n===1?"▶ 1×":n+"×":"Ⅱ",ui.speed===n?"active":"",!!s.end)).join(""));
    const e=s.notice||s.event;
    const target=e?(["暴雨限速","线路维修","列车故障"].includes(e.name)?e.line+" 号线 · ":e.name==="车站关闭"?s.places[e.stop].name+" · ":""):"";
    $(".mc-event").textContent=s.end?"本局已结束":e?(s.notice?(s.nextEvent-s.t)+" 秒后 · ":"进行中 · ")+target+e.name:
      s.places.some(p=>p.jam>0)?"拥堵警报 · 查看站点负荷":ui.speed?"运营中 · "+(60-s.t%60)+" 秒后补贴":"已暂停 · 完成规划后按 ▶";
    const build=$(".mc-build");
    build.hidden=!d&&!ui.placing;
    build.innerHTML=d?button("undo","撤销","",!undo.length)+button("redo","重做","",!redo.length)+button("details","方案 · "+d.stops.length+" 站","primary")+button("cancel","取消"):ui.placing?"点空地设站 · 60 "+button("cancel","取消"):"";
  }
  function draft(old,first){
    if(ui.draft||ui.s.end)return;
    pause();ui.placing=false;undo=[];redo=[];
    ui.draft=old?{...old,stops:[...old.stops],bridge:false}:{stops:first===undefined?[]:[first],count:1,cars:1,gap:6,speed:1,loop:false,express:false,bridge:false,peak:false};
    ui.stop=null;drawer(old?"info":"");refresh();
  }
  function change(fn){
    undo.push(structuredClone(ui.draft));redo=[];fn(ui.draft);refresh();
  }
  function gesture(action,value){
    if(ui.s.end)return;
    if(action==="select"){ui.stop=value;drawer(value===null?"":"info");refresh();}
    if(action==="add")change(d=>d.stops.push(value));
    if(action==="ring")change(d=>d.loop=true);
    if(action==="replace")change(d=>d.stops[d.stops.indexOf(value[0])]=value[1]);
    if(action==="place")confirm("在此处建设独立车站，花费 60。",()=>send("station",{x:Math.round(value.x),y:Math.round(value.y)}));
  }
  async function share(download){
    const a=document.createElement("a");a.href=map.export();a.download=ui.s.title+"-地铁线路图.png";
    if(!download&&navigator.share){
      const file=new File([await (await fetch(a.href)).blob()],a.download,{type:"image/png"});
      if(navigator.canShare?.({files:[file]})){
        try{await navigator.share({files:[file],title:ui.s.title});return;}catch(e){if(e.name==="AbortError")return;}
      }
    }
    a.click();if(!download)toast("已导出线路图，可将图片分享给家人。");
  }
  root.onchange=e=>{
    const t=e.target;
    if(t.closest(".mc-views"))ui.layer=+t.value;
    if(t.dataset.field)change(d=>d[t.dataset.field]=t.type==="checkbox"?t.checked:+t.value);
  };
  root.onclick=e=>{
    const target=e.target.closest("[data-m]");if(!target)return;
    const [id,arg]=target.dataset.m.split(":"),n=Number(arg),d=ui.draft;
    if(id==="dismiss"){dialog.close();return;}
    if(id==="ok"){dialog.close();pending();return;}
    if(id==="menu"){if(!busy)menu();else toast("同步中，请稍候。");return;}
    if(id==="overwrite"){const run=pending;confirm("替换 "+n+" 号存档后，原城市无法续玩。",()=>run(n));return;}
    if(Object.hasOwn(titles,id)){show(titles[id],library(id,libraryData));return;}
    if(id==="tutorial"||id==="endless"){launch({mode:id});return;}
    if(id==="level"){launch({mode:"challenge",level:n});return;}
    if(id==="geo"){launch({mode:"city",city:libraryData.cities[n]});return;}
    if(id==="free"){
      const options={mode:"sandbox"};
      dialog.querySelectorAll("[name]").forEach(t=>options[t.name]=t.type==="checkbox"?t.checked:t.name==="terrain"?t.value:+t.value);
      launch(options);return;
    }
    if(id==="load"){send("load",{slot:n});return;}
    if(id==="share"||id==="export"){share(id==="export");return;}
    if(id==="focus"){$(".mc-stage").classList.toggle("focus");target.textContent=$(".mc-stage").classList.contains("focus")?"退出":"沉浸";return;}
    if(id==="in"||id==="out"){map.zoom(id==="in"?1.25:.8);return;}
    if(id==="reset"){ui.zoom=1;ui.x=ui.y=0;return;}
    if(id==="theme"){ui.theme=(ui.theme+1)%3;toast(["自动昼夜","日间主题","夜间主题"][ui.theme]);return;}
    if(id==="sound"){muted=!muted;target.textContent=muted?"打开音效":"关闭音效";chime();return;}
    if(id==="full"){
      if(document.fullscreenElement)document.exitFullscreen();
      else if(root.requestFullscreen)root.requestFullscreen().catch(()=>toast("浏览器限制全屏，请用沉浸模式。"));
      else $(".mc-stage").classList.toggle("focus");
      dialog.close();return;
    }
    if(id==="more"){pause();show("城市管理",button("report","运营报告")+button("guide","怎么玩")+button("full","全屏切换")+button("sound",muted?"打开音效":"关闭音效")+button("export","导出线路图")+button("share","分享网络")+button("finish","结束本局","danger"));return;}
    if(id==="guide"){pause();show("调度手册",`<p>单指平移，双指缩放。点「画线」后依次点站，或拖过站点，再点「方案」确认。拖动草案节点到另一站可替换。改线会让列车上的乘客回到上一站等车。</p>
    <p>站旁数字是排队人数，小图形代表主要目的地。红环持续 12 秒会损失满意度。两线经过同一站后还要点站开通换乘。高峰加密会缩短始发间隔，编组决定容量。</p>
    <p>每送达一人收入 6，每 60 秒发补贴和工程资源。双线交叉没有站台，不能换乘。建站 60，隧道 175，列车投运 115，库存用尽后加购 120。</p>`+library("medals",libraryData));return;}
    if(id==="report"){pause();show("城市运营报告",report(ui.s));return;}
    if(id==="tools"||id==="details"){
      const a=$(".mc-stage"),side=id==="tools"?"tools":"info";
      drawer(a.dataset.drawer===side?"":side);return;
    }
    if(ui.s.end){show("城市运营报告",report(ui.s));return;}
    if(id==="finish"){confirm("结束运营并记录成绩？本局将无法继续。",()=>send("finish"));return;}
    if(id==="speed"){speed(n);return;}
    if(id==="save"){if(d){toast("请先确认或取消草案。");return;}send("save");return;}
    if(id==="newLine")draft();
    if(id==="from")draft(null,ui.stop);
    if(id==="edit")draft(ui.s.lines.find(l=>l.id===n));
    if(id==="undo"&&undo.length){redo.push(d);ui.draft=undo.pop();refresh();}
    if(id==="redo"&&redo.length){undo.push(d);ui.draft=redo.pop();refresh();}
    if(id==="reverse")change(l=>l.stops.reverse());
    if(id==="drop")change(l=>l.stops.splice(n,1));
    if(id==="commit")send("line",d);
    if(id==="remove")confirm("拆除本线，车辆回库。已投入资金不退还。",()=>send("remove",{id:d.id}));
    if(id==="station"){pause();ui.placing=!ui.placing;drawer("");refresh();}
    if(id==="stop")gesture("select",n);
    if(id==="cancel"||id==="close"){ui.stop=null;ui.placing=false;ui.draft=null;drawer("");refresh();}
    if(["expand","hub","build","demolish"].includes(id)){
      pause();confirm(target.textContent+" · "+ui.s.places[ui.stop].name+"？",()=>send(id,{stop:ui.stop}));
    }
  };
  root.addEventListener("park-limit",()=>{ui.speed=0;root.dataset.playing="false";show("今日游戏时间已用完",button("menu","返回选城"));});
  const visibility=()=>{if(document.hidden&&ui.s)pause();};
  document.addEventListener("visibilitychange",visibility);
  const timer=setInterval(()=>{if(ui.speed&&!busy&&!document.hidden)send("clock",{speed:ui.speed});},800);
  menu();
  return ()=>{alive=false;clearTimeout(toastTimer);clearInterval(timer);stop();audio?.close();document.removeEventListener("visibilitychange",visibility);root.remove();};
};
