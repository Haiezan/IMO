import {lifePanel} from "./life.js?v=20261229-school1";
import {lineLegend} from "./routes.js?v=20261219-hub1";
import {incidentMarkup,displayIncident,locateIncident,recovery} from "./incidents.js?v=20261219-geo1";
import {serviceMeter,servicePanel} from "./service.js?v=20261219-hub1";
import {soundscape} from "./audio.js?v=20261229-school1";
import {scenes,roleScenes,roleTitle} from "./passengers.js?v=20261229-school1";
import {quote,accessLabel,accessDraft,organize,join,mergePreview,splitPreview,reorder} from "./reshape.js?v=20261219-hub1";
import {freeColor,ink,names} from "./plan.js?v=20261219-geo1";
import {createMap} from "./map.js?v=20261229-walk1";
import {navigatorMarkup,finder,results,trainSizeControl} from "./atlas.js?v=20261226-atlas1";
import {gestures} from "./touch.js?v=20261219-geo1";
import {button,escape,home,library,inspector,mission,report,passengerBoard,dispatchPlan,cityLedger} from "./panels.js?v=20261229-walk1";

import {proposal} from "./direct.js?v=20261219-geo1";

import {depotMarkup,syncDepot} from "./depot.js?v=20261219-geo1";

import {legend} from "./icons.js?v=20261219-places1";
import {researchPanel} from "./research.js?v=20261220-tiers1";

const layers=["城市地图","简约线路","客流热力","客流方向","车站拥堵","交通覆盖","列车载客","平均等待","人口密度","换乘压力"];
const titles={business:"无尽经营 · 选择起点",challenge:"关卡挑战",city:"城市挑战",sandbox:"自由沙盒",archive:"城市存档",medals:"规划师手册",board:"运营榜单"};
window.mountMetro=function(box,host){
  const root=document.createElement("section");
  root.className="mc-game";box.replaceChildren(root);
  root.innerHTML='<div class="mc-body"></div><dialog class="mc-dialog"></dialog><div class="mc-toast" role="status" hidden></div>';
  const $=selector=>root.querySelector(selector),body=$(".mc-body"),dialog=$("dialog");
  let libraryData,ui={},map,release,rev,slot,busy=false,alive=true,toastTimer,pending,queued;
  let undo=[],redo=[],city3d,loading3d=false;
  const preferences=host.storageKey+":options";
  let settings={music:true,ambience:true,effects:true,voice:true,broadcast:true,reminders:true,level:80,reduce:matchMedia("(prefers-reduced-motion:reduce)").matches,low:false,pattern:false,theme:0,labels:0,largeSigns:false};
  try{Object.assign(settings,JSON.parse(localStorage.getItem(preferences)||"{}"));}catch{}
  if(!Number.isInteger(settings.trainSize)||settings.trainSize<50||settings.trainSize>150)settings.trainSize=100;
  const sound=soundscape(host,settings,toast,item=>map?.bubble.show(item));
  const cache=host.storageKey+":draft:";
  function cachePlan(){
    if(!ui.s)return;
    try{
      const key=cache+slot;
      if(ui.draft)localStorage.setItem(key,JSON.stringify({run:ui.s.run,version:ui.s.version,plan:ui.draft}));
      else localStorage.removeItem(key);
    }catch{}
  }
  function restorePlan(){
    try{
      const entry=JSON.parse(localStorage.getItem(cache+slot)),s=ui.s;
      if(!entry||entry.run!==s.run||entry.version!==s.version||s.end)return;
      const p=entry.plan;
      if(!Array.isArray(p.stops)||!p.stops.every(a=>Number.isInteger(a)&&s.places[a])||
          !Array.isArray(p.heights)||p.heights.length!==p.stops.length||!Object.hasOwn(libraryData.modes,p.mode))return;
      const old=s.lines.find(l=>l.id===p.id);
      if(p.id&&!old)return;
      const base=old?{...old}:{};
      for(const k of ["count","cars","speed","gap","color"]){
        if(!Number.isInteger(p[k]))return;
        base[k]=p[k];
      }
      for(const k of ["peak","loop","express","bridge"])base[k]=!!p[k];
      if(Array.isArray(p.directions)&&p.directions.length===p.count&&p.directions.every(v=>v===1||v===-1))base.directions=p.directions;
      base.color=freeColor(s,p.id,p.color);
      ui.draft={...base,mode:p.mode,name:String(p.name||""),stops:p.stops,heights:p.heights};
      undo=[];redo=[];toast("已恢复这台设备上的未提交草案");
    }catch{}
  }
  function remember(){
    try{localStorage.setItem(preferences,JSON.stringify(settings));}catch{}
  }
  function hide3d(){
    city3d?.stop();city3d=null;
    $(".mc-scene")?.remove();
    if($(".mc-stage"))$(".mc-stage").classList.remove("view3d");
  }
  async function view3d(){
    if(loading3d)return;
    if(city3d){hide3d();return;}
    if(ui.draft||ui.placing||ui.river){toast("请先完成绘制。");return;}
    loading3d=true;
    const owner=ui;
    try{
      const {scene}=await import("./scene.js?v=20261228-life1");
      if(owner!==ui||!alive)return;
      const wrap=document.createElement("div");
      wrap.className="mc-scene";$(".mc-world").append(wrap);
      city3d=scene(wrap,ui,map);
      $(".mc-stage").classList.add("view3d");
    }catch{hide3d();toast("此浏览器无法开启 WebGL 2，可继续使用平面地图。");}
    finally{loading3d=false;}
  }
  function toast(msg){
    const t=$(".mc-toast");if(!t)return;t.hidden=false;t.textContent=msg;clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>t.hidden=true,3700);
  }
  function show(name,content){
    dialog.innerHTML=`<div class="mc-head"><h2>${name}</h2>${button("dismiss","关闭")}</div>${content}`;
    if(!dialog.open)dialog.showModal();dialog.scrollTop=0;
  }
  function showResearch(key,focus){
    const scroll=dialog.open&&dialog.querySelector(".mc-lab")?dialog.scrollTop:0;
    ui.researchKey=key;
    show("技术研发",researchPanel(ui.s,libraryData,key,!!busy,button,ui.lastResearch));
    dialog.scrollTop=scroll;
    if(focus)dialog.querySelector(focus)?.focus({preventScroll:true});
  }
  function confirm(text,run){
    pending=run;show("确认操作",`<div>${text}</div>${button("ok","确认","primary")} ${button("dismiss","取消")}`);
  }
  function stop(){
    clearTimeout(toastTimer);$(".mc-toast").hidden=true;
    sound.reset();hide3d();map?.stop();release?.();map=null;release=null;
    root.dataset.playing="false";host.stopClock();ui={};
  }
  async function menu(){
    stop();dialog.close();body.innerHTML='<p>正在读取城市…</p>';
    try{
      libraryData=await host.request({op:"metro",action:"status"});
      if(alive){
        body.innerHTML=home(libraryData);
        if(sessionStorage.getItem(host.storageKey+"-medals")){
          sessionStorage.removeItem(host.storageKey+"-medals");
          show(titles.medals,library("medals",libraryData));
        }
      }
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
  function direct({d,q}){
    if(q.error){toast(q.error);return;}
    if(ui.pendingLine||busy&&busy!=="clock"&&busy!=="inspect"){toast("正在施工，请稍候");return;}
    ui.pendingLine=d;
    if(!busy)send("line",d);
  }
  async function send(action,args={}){
    if(busy){if(action==="clock")queued=args;else toast("正在同步，请稍候再操作。");return;}
    busy=action;
    const instant=action==="line"&&args===ui.pendingLine;
    const entry=["new","load","replay","practice"].includes(action);
    if(entry)dialog.close();
    try{
      const result=await host.request({op:"metro",slot,rev,action,...args});
      if(!alive)return;
      if(["rename","delete"].includes(action)){
        libraryData=result;body.innerHTML=home(result);show(titles.archive,library("archive",result));return;
      }
      slot=result.slot;rev=result.rev;
      if(entry){
        hide3d();map?.stop();release?.();
        ui={...settings,library:libraryData,s:result.city,x:0,y:0,zoom:1,layer:0,stop:null,speed:0,draft:null,placing:false};
        stage();host.clock();
      }
      const prior=ui.s;
      if(action==="clock"&&ui.speed&&result.city.speed===ui.speed&&prior.speed===ui.speed&&
         result.city.t===prior.t&&result.city.version===prior.version&&!result.city.end&&!result.unlocked.length){
        // Keep the interpolation clock fed without rebuilding the same map and panels.
        map.animate(result.frames,ui.speed);
        return;
      }
      if(ui.s?.run!==result.city.run)ui.poi=null;
      ui.s=result.city;
      if(ui.s.servicePause){
        // An in-flight fast-forward must never restart the city behind the warning.
        queued=null;ui.speed=0;ui.serviceAlert=true;ui.cancelStroke?.();
      }
      if(ui.s.development&&dialog.open&&dialog.querySelector(".mc-growth")&&prior.t!==ui.s.t)show(ui.s.title+" · 城市经营",cityLedger(ui.s));
      if(dialog.open&&dialog.querySelector(".mc-manifest"))show("全城乘客去向",passengerBoard(ui.s));
      if(instant)ui.pendingLine=null;
      if(ui.s.end){ui.cancelStroke?.();ui.pendingLine=null;ui.pendingTurn=null;}
      if(action==="clock"&&ui.s.slowed&&ui.speed){
        ui.speed=ui.s.speed;
        if(queued?.speed)queued=null;
      }
      if(action==="clock"&&!ui.s.speed&&!queued&&!ui.s.servicePause){
        if(ui.speed&&!ui.s.end)toast(ui.s.notice?"预告 · "+ui.s.notice.name+"，调整后按 ▶ 继续":ui.s.t===60?"补给送达，按 ▶ 继续":"首批乘客已到达，试试延长线路");
        ui.speed=0;
      }
      if(action==="relief"||action==="repair"){
        if(ui.speed&&!document.hidden&&!dialog.open)queued={speed:ui.speed};
        toast(action==="relief"?"备用车已接班 · 修复后自动归还":"已加急 · "+ui.s.incident.remaining+" 秒后修复");
      }else if(action==="turn"){
        ui.pendingTurn=null;
        if(ui.speed&&!document.hidden&&!dialog.open)queued={speed:ui.speed};
        toast("已更新列车调度");
      }else if(action!=="clock"&&action!=="inspect"){
        ui.river=false;ui.path=null;
        const inLab=dialog.open&&dialog.querySelector(".mc-lab");
        if(inLab&&action==="research")ui.lastResearch=args.key;
        if(inLab&&action==="undo")ui.lastResearch=null;
        if(dialog.open&&!(inLab&&["research","undo"].includes(action)))dialog.close();
        if(instant&&ui.speed&&!document.hidden&&!dialog.open)queued={speed:ui.speed};
        else ui.speed=0;
        ui.train=null;ui.highlight=null;ui.selected=null;ui.stop=null;ui.draft=null;ui.placing=false;drawer("");
      }
      if(action==="load")restorePlan();
      map.animate(result.frames,action==="clock"?ui.speed:0,result.walks);
      if(action==="clock"&&prior.notice&&ui.s.event&&!$(".mc-response").hidden&&!ui.draft&&!ui.stroke){
        locateIncident(map,ui.s);
      }
      if(result.unlocked.length)libraryData.badges.push(...result.unlocked);
      ui.s.earned=result.city.badges;
      if(action==="merge"||action==="split"){
        const line=ui.s.lines.find(l=>l.id===args.id);
        if(line){
          const stops=action==="split"?line.stops.concat(ui.s.lines.at(-1).stops):line.stops;
          map.fit(stops.map(i=>ui.s.places[i]));
          toast(action==="merge"?"已合并为 "+line.id+" 号线 · "+line.stops.length+" 站":"已拆分为 "+line.id+"、"+ui.s.lines.at(-1).id+" 号线");
        }
      }
      if(!entry&&["line","split","undo","redo"].includes(action)){
        const added=ui.s.places.filter((p,i)=>p.hub&&!prior.places[i]?.hub);
        if(added.length)toast((added.length===1?added[0].name:added.length+" 座共用站")+" · 已免费开通换乘");
      }
      if(action==="study")toast("回答正确 · 城市资金 +65");
      if(action==="research"&&!dialog.open)toast(libraryData.research[args.key][0]+" · 研发成功");
      sound.update(prior,ui.s,action,result,entry,ui.speed,ui.train);
      if(action==="save")toast("城市已保存到 "+slot+" 号存档");
      if(result.unlocked.length)toast("获得 · "+result.unlocked.join("、"));
      const r=ui.s.growth?.receipt;
      if(ui.s.development&&action==="clock"&&r&&r.t>prior.t){
        toast((r.promoted?"晋升"+ui.s.development.name+" · ":"")+(r.name?r.name+" 开放 · ":"")+"补给 +"+r.grant+" 资金，+"+r.stock.fleet+" 列车");
      }
      if(action==="clock"&&ui.s.slowed&&ui.speed)toast(ui.s.event.name+" · 已降至 1×，点事件查看处置建议");
      if(action==="clock"&&prior.event&&!ui.s.event)toast(recovery(prior));
      if(action==="event")toast("事件已安排 · 按 ▶ 继续运营");
      if(ui.s.end){
        hide3d();
        ui.speed=0;queued=null;root.dataset.playing="false";host.stopClock();
        showReport((result.paid?"<p>首通奖励已入账 · +1 积分　+1 经验</p>":""));
        if(result.paid)host.settled();
      }
      refresh();
      if(action==="clock"&&dialog.open&&dialog.querySelector(".mc-service-panel")&&!ui.s.end&&!ui.serviceAlert){
        showService(false);
      }
    }catch(e){
      ui.speed=0;sound.reset();queued=null;ui.response=null;ui.pendingLine=null;ui.pendingTurn=null;
      if(!alive)return;
      if(ui.s)refresh();
      if(e.message.includes("别处")||e.message.includes("设备")||e.message.includes("家长")||e.message.includes("时间已用完")){
        root.dataset.playing="false";show("城市已暂停",`<p>${e.message}</p>${button("menu","返回选城")}`);
      }else{dialog.close();toast(e.message);}
    }finally{
      busy=false;
      if(ui.pendingTurn&&alive)send("turn",ui.pendingTurn);
      else if(ui.pendingLine&&alive)send("line",ui.pendingLine);
      else if(ui.response&&alive&&!ui.s.end){
        const {action,args}=ui.response;ui.response=null;
        send(action,args);
      }else if(ui.serviceAlert&&alive&&!ui.s.end){
        queued=null;ui.serviceAlert=false;showService(true);
      }else if(queued&&ui.s&&!ui.s.end&&alive){const q=queued;queued=null;send("clock",q);}
      else if(alive&&dialog.open&&dialog.querySelector(".mc-lab"))showResearch(ui.researchKey,'.mc-branch [aria-pressed=true]');
    }
  }
  function showService(automatic){
    show(automatic?"服务指数预警":"服务诊断",servicePanel(ui.s,automatic));
  }
  function showReport(note=""){
    const s=ui.s;
    show("城市运营报告",note+(s.earned?.length?"<p>我的成就 · "+s.earned.join("、")+"</p>":"")+report(s)+
      '<h3>线路图与候车热力</h3><img width="100%" alt="线路图" src="'+map.export()+'"><img width="100%" alt="拥堵热力" src="'+map.export(2)+'">');
  }
  function speed(n){
    if(ui.draft||ui.placing||ui.river){toast("请先确认或取消建设。");return;}
    if(ui.s.end)return;
    ui.speed=n;sound.run(ui.s,n);refresh();send("clock",{speed:n});
  }
  function pause(){if(ui.speed)speed(0);}
  function drawer(name){
    $(".mc-stage").dataset.drawer=name;
    if(name==="info"&&ui.s.places.length>=45)update(".mc-info",inspector(ui));
  }
  function stage(){
    body.innerHTML=`<div class="mc-stage">
      <div class="mc-bar">${button("menu","‹ 选城")}<strong>${ui.s.title}</strong><div class="mc-hud"></div><div class="mc-time"></div>
        ${button("scene","3D")}${button("save","存档")}${button("more","更多")}</div>
      <div class="mc-space" data-view="map">
        <aside class="mc-tools" aria-label="线路图例"><div class="mc-line-list"></div><div class="mc-construction"></div></aside>
        <button type="button" class="mc-reopen" data-m="openTools" aria-label="展开线路图例"><span>线路</span><svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true"><path d="m2 2 6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg></button>
        <div class="mc-world"><canvas aria-label="地铁规划地图"></canvas>
          <div class="mc-allocated"></div><div class="mc-task"></div><div class="mc-hint" hidden></div>
          <div class="mc-views"><select aria-label="地图图层">${layers.map((l,i)=>`<option value="${i}">${l}</option>`).join("")}</select>
          ${button("legend","图例")}${button("theme","◐")}${button("out","−")}${button("reset","定位")}${button("in","＋")}${button("focus","沉浸")}</div>
          ${incidentMarkup}${navigatorMarkup}<div class="mc-build"></div>
        </div>
        <aside class="mc-info"></aside></div>
      <div class="mc-foot"><div class="mc-res"></div><div class="mc-event"></div>
        ${depotMarkup()}<div class="mc-mobile">${button("tools","线路")}${button("newLine","画线","primary")}${button("details","详情")}${button("research","研发")}</div>
        ${button("report","运营报告","mc-wide")}</div>
    </div>`;
    trainSizeControl($(".mc-stage"),ui,value=>{settings.trainSize=value;remember();});
    map=createMap($("canvas"),ui);release=gestures($("canvas"),ui,map,gesture);
    root.dataset.playing=String(!ui.s.end);
  }
  function update(selector,html){
    const node=$(selector);
    if(node._markup!==html){node.innerHTML=html;node._markup=html;}
  }
  function refresh(){
    if(!ui.train)sound.unfollow();
    const s=ui.s,i=s.info,d=ui.draft;
    if(d||ui.cachedDraft){cachePlan();ui.cachedDraft=!!d;}
    update(".mc-hud",`<b>第 ${i.date[0]} 天 ${i.date[1]} · ${i.date[2]}</b><span>资金 <b>${s.mode==="sandbox"?"∞":s.cash}</b></span><span>送达 <b>${s.delivered}</b></span>${serviceMeter(s)}`);
    const selected=s.lines.find(l=>l.id===ui.selected);
    const task=d?(d.stops.length<2?"依次点选车站，或拖过多个站点":(quote(s,d,libraryData.modes).error||d.stops.length+" 站 · 点首站闭环，拖动站点可替换")):
      selected?"拖动 ＋ 延长，拖起线段插站 · 点空白退出":mission(ui);
    const replay=s.mode==="tutorial"&&!s.end&&!d&&!selected&&settings.voice;
    update(".mc-task",replay?`<button type="button" data-m="listen" aria-label="重听本步教学">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 5q7 7 0 14"/></svg>
      </button><span>${task}</span>`:task);
    syncDepot($(".mc-stage"),ui);
    update(".mc-res",(s.mode==="sandbox"?"资源 ∞":`线 ${s.lines.length}/${s.maxLines} · 桥 ${s.bridges} · 技术 ${s.tech}`)+
      (!d&&!s.end?(s.canUndo?button("undoBuild","撤回施工"):s.canRedo?button("redoBuild","恢复施工"):""):""));
    const highlight=s.mode==="tutorial"&&s.lesson<6;
    update(".mc-line-list",lineLegend(ui));
    update(".mc-construction",`${button("newLine","＋ 新建线路","row primary"+(highlight&&s.lesson!==2?" glow":""),!!d)}
      ${button("station",ui.placing?"取消设站":"＋ 独立设站","row",!!d)}
      ${s.lines.length&&!d&&s.mode!=="extreme"?button("organize","整合短线 · 合并与拆分","row"):""}
      <p>${d?"编辑期间暂停运营。":s.lines.length?"点线路定位，点调整改线。":"按需求画线，未建站的街区将自动设站。"}</p>
      ${button("guide","玩法说明","row")}`);
    if(s.places.length<45||$(".mc-stage").dataset.drawer==="info")update(".mc-info",inspector(ui));
    update(".mc-time",[0,1,2,4,8].map(n=>button("speed:"+n,n?n===1?"▶ 1×":n+"×":"Ⅱ",ui.speed===n?"active":"",!!s.end||s.mode==="business"&&s.happy<20&&n>1)).join(""));
    displayIncident($(".mc-incident"),s);
    $(".mc-event").textContent=s.end?"本局已结束":s.incident?"点右上角事件定位":
      s.places.some(p=>p.jam>0)?"拥堵警报 · 查看站点负荷":ui.speed?"运营中 · "+(60-s.t%60)+" 秒后补贴":!s.lines.length?"拖过车站，松手建线":"拖车上线路 · 拖回底部回收";
    const build=$(".mc-build");
    build.hidden=!d&&!ui.placing&&!ui.river&&!selected;
    if(selected){
      const plus=(field,label,limit)=>{
        const next=proposal(s,selected);next[field]++;
        const q=quote(s,next,libraryData.modes);
        return button("boost:"+field,label+"<small>"+(selected[field]>=limit?"已满":s.mode==="sandbox"?"免费":"−"+q.cost)+"</small>","",selected[field]>=limit);
      };
      update(".mc-build",'<i style="background:'+ink(selected.color)+'">'+selected.id+'</i>'+
        plus("count","＋ 列车",10)+plus("cars","＋ 车厢",5)+button("edit:"+selected.id,selected.loop?"方向":"调整")+(s.mode==="extreme"?"":button("organize:"+selected.id,"改线"))+button("close","关闭"));
      return;
    }
    const q=d&&quote(s,d,libraryData.modes);
    build._markup=null;
    build.innerHTML=d?button("undo","撤销","",!undo.length)+button("redo","重做","",!redo.length)+button("details","方案")+button("quickCommit","通车"+(s.mode==="sandbox"?"":" · "+q.cost),"primary",!!q.error)+button("cancel","取消"):ui.placing?"点空地设站 · "+s.rates.station+" "+button("cancel","取消"):ui.river?"拖动画河 "+button("cancel","取消"):"";
  }
  function draft(old,first){
    if(ui.draft||ui.s.end)return;
    hide3d();pause();ui.placing=false;ui.river=false;undo=[];redo=[];
    ui.highlight=null;ui.train=null;ui.selected=null;ui.draft=proposal(ui.s,old,first);
    ui.stop=null;drawer(old?"info":"");refresh();$(".mc-info").scrollTop=0;
  }
  function change(fn){
    if(undo.length>=80)undo.shift();undo.push(structuredClone(ui.draft));redo=[];fn(ui.draft);refresh();
  }
  function gesture(action,value){
    if(action==="undock"){drawer("");return;}
    if(action==="tip"){toast(value);return;}
    if(action==="touch"){$(".mc-toast").hidden=true;if(ui.highlight){ui.highlight=null;update(".mc-line-list",lineLegend(ui));}return;}
    if(action==="hint"){
      const el=$(".mc-hint");el.hidden=!value;
      if(!value)return;
      const {kind,d,q,target}=value;
      el.style.borderColor=q?.error?"#bf372a":ink(d.color);
      el.textContent=kind+" "+(d.id||ui.s.nextId)+" 号线 · "+(!q?"拖到站点，空白松手取消":
        ui.s.places[target].name+" · "+(q.error||((ui.s.mode==="sandbox"?"":q.cost+" 资金 · ")+"松手确认")));
      return;
    }
    if(ui.s.end)return;
    if(action==="direct"){direct(value);return;}
    if(action==="train"){
      sound.follow(ui.s,value,true);
      ui.train=value;ui.stop=null;ui.selected=null;drawer("info");refresh();return;
    }
    if(["select","cancel","track"].includes(action))ui.train=null;
    if(action==="track"){
      ui.stop=null;ui.selected=ui.selected===value?null:value;drawer("");refresh();return;
    }
    if(action==="cancel"||action==="select"){ui.cancelStroke();ui.selected=null;}
    ui.poi=null;
    if(action==="cancel"){ui.river=false;ui.stop=null;ui.draft=null;ui.placing=false;drawer("");refresh();}
    if(action==="river"){
      const points=value.map(p=>[Math.max(0,Math.min(1000,Math.round(p.x))),Math.max(0,Math.min(660,Math.round(p.y)))]);
      send("river",{points});
    }
    if(action==="queue"){
      ui.cancelStroke();ui.train=null;ui.selected=null;ui.stop=value;drawer("info");refresh();
      if(ui.s.mode==="tutorial"&&!ui.s.lesson)send("inspect");
      return;
    }
    if(action==="select"){
      if(value!==null&&ui.s.mode==="tutorial"&&!ui.s.lesson){
        ui.stop=value;drawer("");toast(ui.s.places[value].name+" · "+ui.s.info.waiting[value]+" 人候车");send("inspect");return;
      }
      ui.stop=value;drawer(value===null?"":"info");refresh();}
    if(action==="add")change(d=>{
      const idx=d.insert>=0?d.insert:d.stops.length;
      d.stops.splice(idx,0,value);d.heights.splice(idx,0,0);d.insert=-1;
    });
    if(action==="ring")change(d=>d.loop=true);
    if(action==="replace")change(d=>d.stops[d.stops.indexOf(value[0])]=value[1]);
    if(action==="place")confirm("在此处建设独立车站，花费 "+ui.s.rates.station+"。"+(ui.s.mode==="sandbox"?'<select id="mc-kind">'+names.map((n,i)=>'<option value="'+i+'">'+n+'</option>').join("")+'</select>':""),()=>send("station",{kind:+($("#mc-kind")?.value??-1),x:Math.round(value.x),y:Math.round(value.y)}));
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
  function audioPanel(){
    const rows=[["music","背景音乐","高峰期加快节奏"],["ambience","地铁环境","人群声、车轮与轨道"],
      ["effects","运营音效","进出站、建线和乘客反应"],["voice","教学语音","跟随实习进度，用中文讲解"],
      ["broadcast","列车报站","点选列车，听到站和换乘信息"],["reminders","乘车提醒","运营中偶尔播报安全提示"]];
    show("声音设置",`<div class="mc-mixer">
      <label>游戏音量 <input type="range" data-level min="0" max="100" step="5" value="${settings.level}"><output>${settings.level}%</output></label>
      ${rows.map(([key,name,desc])=>`<div><span><b>${name}</b><small>${desc}</small></span>
        <button type="button" data-m="sample:${key==="effects"?"depart":key}" aria-label="试听${name}" ${settings[key]?"":"disabled"}>试听</button>
        <button type="button" class="mc-toggle" data-m="toggle:${key}" aria-label="${name}" aria-pressed="${settings[key]}">${settings[key]?"开":"关"}</button></div>`).join("")}
      <p>乘客心声 · 选择场景试听</p>
      <label>乘客身份 <select data-role-scene aria-label="乘客身份和行程" style="min-width:0;flex:1" ${settings.effects?"":"disabled"}>
        ${Object.keys(roleScenes).map(id=>`<option value="${id}">${roleTitle(id)}</option>`).join("")}
      </select>${button("sample:identity","预览台词","",!settings.effects)}</label>
      <small>小学生和中学生显示文字气泡，大学生可试听男女声。</small>
      <label>运营场景 <select data-scene aria-label="运营场景" ${settings.effects?"":"disabled"}>
        <option value="">随机试听</option>
        ${Object.entries(scenes).map(([id,label])=>`<option value="${id}">${label}</option>`).join("")}
      </select>${button("sample:scene","试听场景","",!settings.effects)}</label>
      ${["unhappy","cheer","arrive"].map((id,i)=>button("sample:"+id,["不满","满意","进站"][i],"",!settings.effects)).join("")}
      <p data-passenger aria-live="polite">多点几次听听不同的声音，偶尔会有彩蛋。</p>
      <small>乐园总音量 ${host.volume()}% · 运营时播放配乐和环境声。点教学提示旁的喇叭可重听。</small></div>`);
  }
  root.addEventListener("click",sound.unlock,true);
  root.addEventListener("pointerdown",sound.unlock,true);
  root.oninput=e=>{
    if(e.target.matches(".mc-query")){
      $(".mc-results").innerHTML=results(ui.s,e.target.value,button,escape);return;
    }
    if(!e.target.hasAttribute("data-level"))return;
    settings.level=+e.target.value;
    e.target.nextElementSibling.textContent=settings.level+"%";
    sound.changed("level");remember();
  };
  root.onchange=e=>{
    const t=e.target;
    if(t.dataset.signs){
      const key=t.dataset.signs;
      settings[key]=ui[key]=key==="labels"?Number(t.value):t.checked;
      remember();return;
    }
    if(t.matches(".mc-views select"))ui.layer=+t.value;
    if(t.dataset.height!==undefined){change(d=>d.heights[+t.dataset.height]=+t.value);$(".mc-info details").open=true;}
    if(t.hasAttribute("data-dispatch")){
      if(t.value==="custom")return;
      change(d=>{
        if(!+t.value)d.count=Math.max(2,d.count);
        d.directions=Array.from({length:d.count},(_,i)=>+t.value||(i%2?-1:1));
      });
      return;
    }
    if(t.dataset.field){
      const k=t.dataset.field;
      if(k==="name"){ui.draft.name=t.value;cachePlan();return;}
      change(d=>{
        d[k]=t.type==="checkbox"?t.checked:k==="mode"?t.value:+t.value;
        if(k==="count")d.directions=dispatchPlan(d);
      });
      if(k==="loop"&&ui.draft.loop)$("[data-dispatch]")?.scrollIntoView({block:"nearest"});
      if(k==="insert")drawer("");
    }
  };
  dialog.addEventListener("close",()=>{
    if(!dialog.open&&dialog.querySelector(".mc-mixer")){sound.reset();sound.run(ui.s,ui.speed);}
  });
  root.onclick=e=>{
    const target=e.target.closest("[data-m]");if(!target)return;
    const [id,arg]=target.dataset.m.split(":"),n=Number(arg),d=ui.draft;
    if((ui.pendingLine||ui.pendingTurn)&&id!=="speed"){toast("正在施工，请稍候");return;}
    if(id==="dismiss"){dialog.close();return;}
    if(id==="service"){
      pause();showService(false);return;
    }
    if(id==="life"){pause();show("乘客与街区",lifePanel(ui.s,arg));return;}
    if(id==="serviceStop"||id==="lifeStop"){
      dialog.close();
      if(d||ui.placing){toast("请先确认或取消建设，再定位车站。");return;}
      hide3d();$(".mc-response").hidden=true;
      map.focus(ui.s.places[n]);gesture("select",n);$(".mc-info").scrollTop=0;return;
    }
    if(id==="incident"&&ui.s.incident&&!ui.s.end){
      const panel=$(".mc-response");
      panel.hidden=target.matches(".mc-signal")&&!panel.hidden;
      if(!panel.hidden){
        drawer("");hide3d();locateIncident(map,ui.s);
      }
      displayIncident($(".mc-incident"),ui.s);
      return;
    }
    if(id==="relief"||id==="repair"){
      const event=ui.s.event;
      if(!event||ui.response||busy&&busy!=="clock")return;
      const args={line:event.line,until:event.until};
      if(busy)ui.response={action:id,args};
      else send(id,args);
      return;
    }
    if(id==="turn"&&ui.train){
      const [line,number]=ui.train.split("-").map(Number);
      if(busy&&busy!=="clock")return toast("正在同步，请稍候");
      ui.pendingTurn={id:line,number};
      if(!busy)send("turn",ui.pendingTurn);
      return;
    }
    if(id==="flip"){change(l=>{l.directions=dispatchPlan(l);l.directions[n]*=-1;});return;}
    if(id==="reannounce"){sound.follow(ui.s,ui.train,true);return;}
    if(id==="listen"){sound.speak(ui.s.lesson);return;}
    if(id==="mixer"){sound.reset();sound.run(ui.s,0);audioPanel();return;}
    if(id==="sample"){
      const sample=sound.preview(arg==="identity"?dialog.querySelector("[data-role-scene]").value:arg==="scene"?(dialog.querySelector("[data-scene]").value||
        Object.keys(scenes)[Math.floor(Math.random()*Object.keys(scenes).length)]):arg);
      const caption=dialog.querySelector("[data-passenger]");
      caption.textContent=sample?.speaker
        ? (sample.rare?"★ 彩蛋 · ":"")+(sample.specific?roleTitle(sample.scene):scenes[sample.scene])+" · "+sample.speaker+"　"+sample.text
        : "多点几次听听不同的声音，偶尔会有彩蛋。";
      return;
    }
    if(id==="toggle"){
      settings[arg]=ui[arg]=!settings[arg];remember();sound.changed(arg);refresh();
      audioPanel();dialog.querySelector('[data-m="toggle:'+arg+'"]').focus({preventScroll:true});return;
    }
    if(id==="ok"){dialog.close();pending();return;}
    if(id==="menu"){if(!busy)menu();else toast("同步中，请稍候。");return;}
    if(id==="overwrite"){const run=pending;confirm("替换 "+n+" 号存档后，原城市无法续玩。",()=>run(n));return;}
    if(Object.hasOwn(titles,id)){show(titles[id],library(id,libraryData));return;}
    if(["rename","delete"].includes(id)){
      const rev=libraryData.saves.find(a=>a.slot===n).rev;
      confirm(id==="delete"?"删除 "+n+" 号城市？历史成绩和奖励会保留。":'<label>存档名称 <input id="mc-name" maxlength="16"></label>',
        ()=>send(id,{slot:n,rev,name:$("#mc-name")?.value}));return;
    }
    if(id==="town"){launch({mode:"business",city:libraryData.businessMaps[n].name});return;}
    if(id==="ledger"){pause();show(ui.s.title+" · 城市经营",cityLedger(ui.s));return;}
    if(id==="access"&&!d){
      const plan=accessDraft(ui.s);
      if(!plan)return;
      dialog.close();hide3d();pause();ui.train=ui.selected=ui.stop=null;
      ui.placing=ui.river=false;undo=[];redo=[];
      ui.draft=plan;drawer("");map.fit(plan.stops.map(i=>ui.s.places[i]));refresh();
      toast(accessLabel(ui.s)+" · 点通车确认，点方案可修改");return;
    }
    if(id==="organize"&&!d){
      hide3d();pause();drawer("");
      const line=ui.s.lines.find(l=>l.id===n);
      show(line?n+" 号线 · 快速改线":"合并与拆分",organize(ui.s,line,button));return;
    }
    if(id==="join"){
      const [a,b]=arg.split("-").map(k=>ui.s.lines.find(l=>l.id===+k));
      const pair=join(ui.s,a,b);
      if(pair)confirm(mergePreview(ui.s,pair),()=>send("merge",{id:a.id,other:b.id}));
      return;
    }
    if(id==="divide"){
      const line=ui.s.lines.find(l=>l.id===n);
      const stop=+dialog.querySelector('[data-cut="1"]').value;
      const second=line.loop?+dialog.querySelector('[data-cut="0"]').value:undefined;
      const plan=splitPreview(ui.s,line,stop,second);
      if(plan.error){
        dialog.querySelector(".mc-cuts").nextElementSibling.textContent=plan.error;return;
      }
      confirm(plan.html,()=>send("split",{id:n,stop,second}));return;
    }
    if(id==="order"){
      if(!d)draft(ui.s.lines.find(l=>l.id===n));
      show("快速调整站序",reorder(ui.s,ui.draft,button));return;
    }
    if((id==="up"||id==="down")&&d){
      const next=n+(id==="up"?-1:1),scroll=dialog.scrollTop;
      change(l=>{
        for(const list of [l.stops,l.heights])[list[n],list[next]]=[list[next],list[n]];
      });
      show("快速调整站序",reorder(ui.s,d,button));dialog.scrollTop=scroll;return;
    }
    if(id==="ordered"&&d){
      dialog.close();drawer("");map.fit(d.stops.map(i=>ui.s.places[i]));return;
    }
    if(id==="district"){
      dialog.close();hide3d();drawer("");ui.stop=ui.s.growth.latest;
      ui.train=ui.selected=null;map.focus(ui.s.places[ui.stop]);refresh();return;
    }
    if(["tutorial","endless","extreme","daily"].includes(id)){launch({mode:id});return;}
    if(id==="level"){launch({mode:"challenge",level:n});return;}
    if(id==="geo"){launch({mode:"city",city:libraryData.cities[n]});return;}
    if(id==="free"){
      const options={mode:"sandbox"};
      dialog.querySelectorAll("[name]").forEach(t=>options[t.name]=t.type==="checkbox"?t.checked:t.name==="terrain"?t.value:+t.value);
      launch(options);return;
    }
    if(id==="load"){send("load",{slot:n});return;}
    if(id==="scene"){ui.selected=null;refresh();drawer("");view3d();return;}
    if(id==="boost"){
      const line=ui.s.lines.find(l=>l.id===ui.selected);
      if(!line)return;
      const d=proposal(ui.s,line);d[arg]++;
      direct({d,q:quote(ui.s,d,libraryData.modes)});return;
    }
    if(id==="tools"||id==="openTools"||id==="closeTools"){
      // On wide screens the legend can be pinned with no drawer open.
      const close=id==="closeTools"||id==="tools"&&$(".mc-tools").getClientRects().length>0;
      $(".mc-stage").classList.toggle("mc-folded",close);
      if(!close&&ui.train){ui.train=null;refresh();}
      drawer(close?"":"tools");
      return;
    }
    if(id==="trace"||id==="showTrace"){
      const l=ui.s.lines.find(l=>l.id===n);
      if(!l||d)return;
      hide3d();ui.stop=ui.train=ui.selected=null;ui.placing=false;
      ui.highlight=id==="trace"&&ui.highlight===n?null:n;
      if(id==="showTrace"||$(".mc-stage").dataset.drawer==="info")drawer("");
      if(ui.highlight)map.fit(l.stops.map(i=>ui.s.places[i]));
      refresh();
      if(ui.highlight)$(`.mc-route[data-m="trace:${n}"]`).scrollIntoView({block:"nearest"});
      return;
    }
    if(id==="routeStop"){
      hide3d();map.focus(ui.s.places[n]);gesture("select",n);$(".mc-info").scrollTop=0;return;
    }
    if(id==="practice"||id==="replay"){send(id);return;}
    if(id==="share"||id==="export"){share(id==="export");return;}
    if(id==="focus"){$(".mc-stage").classList.toggle("focus");target.textContent=$(".mc-stage").classList.contains("focus")?"退出":"沉浸";return;}
    if(id==="in"||id==="out"){map.zoom(id==="in"?1.25:.8);return;}
    if(id==="mini"){map.toggle();return;}
    if(id==="locate"){
      show("快速定位",finder(ui.s,button));
      $(".mc-results").innerHTML=results(ui.s,"",button,escape);
      if(matchMedia("(pointer:fine)").matches)$(".mc-query").focus();
      return;
    }
    if(["reset","whole","jump","route","poi"].includes(id)){
      dialog.close();drawer("");ui.highlight=null;ui.stop=null;ui.train=null;
      ui.poi=null;
      if(id==="poi"){
        const point=ui.s.nearby?.find(([name])=>name===arg);
        if(!point){toast("地名已更新，请重新查找");return;}
        const [name,x,y]=point;
        ui.poi={name,x,y};map.focus(ui.poi);
        toast(name+" · 周边地名");
      }else if(id==="jump"){
        ui.stop=n;map.focus(ui.s.places[n]);
        toast(ui.s.places[n].name+" · "+ui.s.info.waiting[n]+" 人候车");
      }else if(id==="route"){
        const line=ui.s.lines.find(l=>l.id===n);
        ui.highlight=n;map.fit(line.stops.map(i=>ui.s.places[i]));
        toast(n+" 号线 · "+line.stops.length+" 站");
      }else{ui.zoom=1;ui.x=ui.y=0;}
      refresh();return;
    }
    if(id==="legend"){
      pause();
      show("地图图例",legend()+`<div class="mc-sign-settings">
        <label>站点文字<select data-signs="labels">${["站名","站点用途","只看图标"].map((name,i)=>`<option value="${i}" ${ui.labels===i?"selected":""}>${name}</option>`).join("")}</select></label>
        <label><input type="checkbox" data-signs="largeSigns" ${ui.largeSigns?"checked":""}>放大标识</label>
      </div>`);return;
    }
    if(id==="theme"){settings.theme=ui.theme=(ui.theme+1)%6;remember();toast(["自动昼夜","晴日城市","午夜地铁","蓝图规划","森林城市","未来都市"][ui.theme]);return;}
    if(id==="full"){
      if(document.fullscreenElement)document.exitFullscreen();
      else if(root.requestFullscreen)root.requestFullscreen().catch(()=>toast("浏览器限制全屏，请用沉浸模式。"));
      else $(".mc-stage").classList.toggle("focus");
      dialog.close();return;
    }
    if(["reduce","low","pattern"].includes(id)){settings[id]=ui[id]=!ui[id];remember();dialog.close();toast(ui[id]?"已开启":"已关闭");return;}
    if(id==="river"){ui.selected=null;hide3d();dialog.close();ui.river=true;ui.path=[];ui.placing=false;drawer("");refresh();return;}
    if(id==="event"){send("event",{event:$("#mc-event").value});return;}
    if(id==="undoBuild"||id==="redoBuild"){send(id.slice(0,4));return;}
    if(id==="research"){
      if(d||ui.placing||ui.river){toast("请先确认或取消建设。");return;}
      pause();
      ui.lastResearch=null;
      showResearch();return;
    }
    if(id==="tech"||id==="topic"){
      showResearch(n,id==="topic"?'.mc-topics [aria-pressed=true]':'.mc-branch [aria-pressed=true]');return;
    }
    if(id==="develop"){
      if(busy||d||ui.s.end)return;
      ui.researchKey=n;
      target.disabled=true;
      send("research",{key:n,level:Number(target.dataset.level)});return;
    }
    if(id==="undoResearch"&&!busy&&ui.s.canUndo&&ui.lastResearch===n){
      target.disabled=true;
      send("undo");return;
    }
    if(id==="study"){
      const s=ui.s;
      show("规划小课堂",s.questions?'<p>用第一条线路来算一算。每题首次答对增加 65 城市资金。</p>'+s.questions.map((text,j)=>
        host.grade<=2&&j>1?"":'<p>'+text+'</p>'+(s.quizzes.includes(j)?"✓ 已完成":'<input type="number" inputmode="numeric" id="mc-q'+j+'">'+button("answer:"+j,"验证"))).join(""):"先建一条线路，再来看看。");return;
    }
    if(id==="answer"){const a=$("#mc-q"+n).value;if(a!==""){dialog.close();send("study",{question:n,answer:+a});}return;}
    if(id==="more"){pause();show("城市管理",button("life:people","乘客与街区")+(ui.s.development?button("ledger","经营账本"):"")+button("mixer","声音设置","primary")+button("report","运营报告")+button("study","规划小课堂","",!!d)+button("research","研究技术","",!!d)+
      ["reduce","low","pattern"].map((k,j)=>button(k,(ui[k]?"✓ ":"")+["减少动效","低画质","色弱线型"][j])).join("")+
      (ui.s.mode==="sandbox"&&!d?button("river","绘制河流","",!!ui.s.lines.length)+'<select id="mc-event">'+libraryData.events.map(e=>'<option>'+e+'</option>').join("")+'</select>'+button("event","安排事件"):"")+
      button("guide","怎么玩")+button("full","全屏切换")+button("export","导出线路图")+button("share","分享网络")+button("finish","结束本局","danger"));return;}
    if(id==="passengers"){pause();show("全城乘客去向",passengerBoard(ui.s));return;}
    if(id==="guide"){pause();show("调度手册",`<p>点右上角事件定位并查看影响。重大事件开始时降到 1×。故障可派空闲列车接班，或花 ${ui.s.rates.repair} 城市资金加急。封站期间列车不停站，开启列车播报可听通过提示。点事件标题收起。</p><p>新区开放后点经营账本或新区站点，预览延长、插站或跨区接入。从新区拖到唯一顺向的地铁端站可延长原线。要另开线路请先点「画线」。点线路上的「改线」可合并共用端站的往返线、从中间站拆分或调整站序。环线选两个换乘站拆分。「线路 → 整合短线」集中查找可贯通的两站线。</p><p>点右下角「车身」可随时调节列车大小，点「默认」恢复 100%。点「查找」定位站点、线路、最新街区或候车压力最高的站。点地图图标展开小地图，点按或拖动切换区域。缩小查看路网，放大查看座位，点「定位」回到全城。</p><p>从站点拖过多个站，松手建线。拖线头的 ＋ 延长，拖回相邻站缩短，接到另一端闭环。拖彩色线段到站点可插站，点线可加车。空白处松手取消，空白起拖平移，双指缩放。</p><p>底部列车和车厢可拖到线路上。将车头或车厢拖回底部回收，也可把线段拖到对应库存。发车前或点选线路后，线旁还有回收图标。每条线至少一列，每列至少一节。全线统一编组，加挂一次每列用一节。回收返还车辆，不退施工费。满载缩编时超出座位的乘客返回上一站。</p><p>从已有端点另开线路，可先点「画线」，依次点站后点「通车」。点「方案」调整细节，拖动草案节点到另一站可替换。改线会让列车上的乘客回到上一站等车。</p>
    <p>人形旁是候车总数。车厢内每个图标代表一名乘客的最终目的站，浅色空框表示空位。点环线选「方向」，可设顺时针、逆时针或双向交替。点单列车可在停靠站换向。点车厢看人数和空位，也能听这列车报站。点「重听报站」再听一遍，返回地图停止跟听。可在「更多 → 声音设置」分别开关报站和乘车提醒。「列车载客」图层会放大座位。红环持续 12 秒会损失满意度。两条线路共用车站时，自动免费开通换乘。点左侧线路图例定位全线，点站名查看详情，点彩色编号切换线路。高峰加密会缩短始发间隔，编组决定容量。</p>
    <p>每送达一人收入 6，每 60 秒发补贴和工程资源。双线交叉没有站台，不能换乘。建站 ${ui.s.rates.station}，涉水隧道 ${ui.s.rates.tunnel}，列车投运 ${ui.s.rates.launch}，库存用尽后加购 120。</p>`+library("medals",libraryData));return;}
    if(id==="report"){pause();showReport();return;}
    if(id==="details"){
      const close=$(".mc-stage").dataset.drawer==="info";
      if(close&&ui.train){ui.train=null;refresh();}
      drawer(close?"":"info");return;
    }
    if(ui.s.end){showReport();return;}
    if(id==="finish"){confirm("结束运营并记录成绩？结算后可进入自由建设。",()=>send("finish"));return;}
    if(id==="speed"){speed(n);return;}
    if(id==="save"){if(d){toast("请先确认或取消草案。");return;}send("save");return;}
    if(id==="newLine"){if(d)drawer("info");else draft();}
    if(id==="from")draft(null,ui.stop);
    if(id==="edit")draft(ui.s.lines.find(l=>l.id===n));
    if(id==="undo"&&undo.length){redo.push(d);ui.draft=undo.pop();refresh();}
    if(id==="redo"&&redo.length){undo.push(d);ui.draft=redo.pop();refresh();}
    if(id==="reverse")change(l=>{l.stops.reverse();l.heights.reverse();});
    if(id==="drop")change(l=>{l.stops.splice(n,1);l.heights.splice(n,1);});
    if(id==="commit"||id==="quickCommit")send("line",d);
    if(id==="remove")confirm("拆除本线，车辆回库。已投入资金不退还。",()=>send("remove",{id:d.id}));
    if(id==="station"){ui.selected=null;hide3d();ui.river=false;pause();ui.placing=!ui.placing;drawer("");refresh();}
    if(id==="stop")gesture("select",n);
    if(id==="train")gesture("train",arg);
    if(id==="cancel"||id==="close"){ui.train=null;ui.selected=null;ui.stop=null;ui.placing=false;ui.river=false;ui.draft=null;drawer("");refresh();}
    if(["expand","build","demolish"].includes(id)){
      pause();confirm(target.textContent+" · "+ui.s.places[ui.stop].name+"？",()=>send(id,{stop:ui.stop}));
    }
  };
  root.addEventListener("park-limit",()=>{ui.speed=0;sound.reset();root.dataset.playing="false";show("今日游戏时间已用完",button("menu","返回选城"));});
  function keys(e){
    if(!ui.s||dialog.open||e.target.matches("input,select,textarea")||e.repeat)return;
    if(ui.haul||ui.stroke){if(e.key==="Escape")ui.cancelStroke();return;}
    if(e.code==="Space"){e.preventDefault();speed(ui.speed?0:1);}
    if(e.key==="Escape")gesture("cancel");
    if(!ui.draft&&(e.ctrlKey||e.metaKey)&&["KeyZ","KeyY"].includes(e.code)){e.preventDefault();$("[data-m="+(e.code==="KeyZ"?"undoBuild":"redoBuild")+"]")?.click();}
    if(ui.draft&&(e.ctrlKey||e.metaKey)&&["KeyZ","KeyY"].includes(e.code)){
      e.preventDefault();$('[data-m="'+(e.code==="KeyZ"&&!e.shiftKey?"undo":"redo")+'"]')?.click();
    }
  }
  window.addEventListener("keydown",keys);
  const visibility=()=>{if(document.hidden&&ui.s){ui.cancelStroke();pause();sound.reset();}};
  document.addEventListener("visibilitychange",visibility);
  const timer=setInterval(()=>{if(ui.speed&&!busy&&!document.hidden)send("clock",{speed:ui.speed});},800);
  menu();
  return ()=>{alive=false;window.removeEventListener("keydown",keys);clearTimeout(toastTimer);clearInterval(timer);stop();sound.dispose();document.removeEventListener("visibilitychange",visibility);root.remove();};
};
