/* Horizontal measurements use one floor width. The host recomputes contact from the release tick. */
function skylineWind(site, floor, age, strong=false) {
  if(site===3 && strong && floor>=36 && floor<=40)return 15;
  if (site===1 && floor>=7) return 8*Math.min(1,age/120);
  const peak={9:12,15:-12,21:12}[floor];
  return site===2 && peak && age<60 ? peak*Math.sin(Math.PI*age/60) : 0;
}

// Wind impulse integrated over the descent. The artwork can request a partial flight.
function skyFlightDrift(run,startTick,elapsedTicks){
  const rig=run.balance,load=rig?.suspension;
  if(!load || run.site===0)return 0;
  if(rig.wind!=null)return load.windDrag*rig.wind*Math.abs(rig.wind)*elapsedTicks**2/7200;
  let drift=0;
  for(let i=0;i<elapsedTicks;i++){
    const w=skylineWind(run.site,run.floors.length+1,run.age+startTick+i+1,run.strong);
    const dt=Math.min(1,elapsedTicks-i);
    drift+=load.windDrag*w*Math.abs(w)*dt*(elapsedTicks-i-dt/2)/3600;
  }
  return drift;
}

function skyLandingOffset(run,release,contact){
  const roof=(run.balance?.top??0)+contact.x;
  return Number((release.hook+run.driftTime*release.velocity+release.windDrift-roof).toFixed(9));
}

function skyStepper(run, period) {
  period=run.balance?.period??period;
  const n=run.floors.length, mass=1+Math.min(n,40)/20;
  const balance=run.balance, suspension=balance?.suspension;
  const phaseStart=balance && (balance.phaseStart??(run.clock*balance.phaseStep+(balance.phase0??run.seed*Math.PI/180)));
  const k=balance?.stiffness??(40/mass*(1+.30*run.brace)*(1-.35*run.damage/100));
  const c=2*(balance?.dampingRatio??(.025+.025*run.damper))*Math.sqrt(k*mass);
  const speed=2*Math.PI/period,seed=run.seed*Math.PI/180;
  // A speed change must not teleport the hook or alter the tower's own phase.
  const hookAngle=t=>run.hookPhase!=null?run.hookPhase+t*speed/60:(run.clock+t)*speed/60+seed;
  const amp=run.tutorial?(n ? .35 : 0):.65,extension=(balance?.travel??amp)-amp;
  const fixedBase=suspension && !n;
  let x=fixedBase?0:run.x, v=fixedBase?0:run.v, tick=0,sway=0,swayRate=0;
  return function(t) {
    if(t<tick){x=fixedBase?0:run.x;v=fixedBase?0:run.v;tick=0;sway=0;swayRate=0;}
    while(tick<t){
      tick++;
      const w=balance?.wind??skylineWind(run.site,n+1,run.age+tick,run.strong);
      if(suspension){
        const s=Math.sin(hookAngle(tick));
        const accel=speed*speed*s*(extension*(6-9*s*s)-amp);
        swayRate+=(suspension.windDrag*w*Math.abs(w)-suspension.coupling*accel
          -suspension.damping*swayRate-suspension.stiffness*sway)/60;
        sway+=swayRate/60;
        if(fixedBase)continue;
      }
      let force=.025*w*Math.abs(w);
      if(balance){
        const phase=phaseStart+tick*balance.phaseStep;
        force+=balance.bias+balance.swing*Math.sin(phase);
      }
      v+=(force-c*v-k*x)/(60*mass);
      x+=v/60;
    }
    const angle=hookAngle(t);
    const s=Math.sin(angle),ds=speed*Math.cos(angle);
    let trolley=amp*s,velocity=amp*ds;
    if(balance?.travel!=null){
      const delta=balance.trolleyGoal-balance.trolleyStart,limit=balance.trolleySpeed*t/60;
      const station=balance.trolleyStart+Math.sign(delta)*Math.min(limit,Math.abs(delta));
      const travelSpeed=Math.abs(delta)>limit?Math.sign(delta)*balance.trolleySpeed:0;
      trolley+=station+extension*s**3;
      velocity+=travelSpeed+3*extension*s*s*ds;
    }
    const windDrift=skyFlightDrift(run,t,run.dropTicks);
    return {x,v,trolley,hook:trolley+sway,velocity:velocity+swayRate,windDrift};
  };
}

function skyCanvas(canvas,W,H) {
  const scale=Math.min(2,window.devicePixelRatio||1);
  if(canvas.width!==Math.round(W*scale)||canvas.height!==Math.round(H*scale)){
    canvas.width=Math.round(W*scale);canvas.height=Math.round(H*scale);
  }
  const ctx=canvas.getContext("2d");ctx.setTransform(scale,0,0,scale,0,0);return ctx;
}
function skyStreetPlots(city){
  const plots=city.plots.slice(),r=city.run;
  if(r?.tutorial && r.phase==="done" && r.reason==="early"){
    plots.push({height:r.floors.length,floors:r.floors,sealMs:r.sealMs,site:0});
  }
  return plots;
}
function skyStreet(canvas,plots,ms=0) {
  const W=canvas.clientWidth,H=canvas.clientHeight||174,ctx=skyCanvas(canvas,W,H);
  skySceneBackground(ctx,W,H,0,0,ms);
  ctx.fillStyle="#37595c";ctx.fillRect(0,H-14,W,14);
  const slot=W/plots.length;
  const lots=plots.map(p=>{
    const offsets=skyFloorOffsets(p.floors);
    return {offsets,bounds:skyTowerBounds(offsets)};
  });
  const w=Math.min(76,...lots.map(({bounds:b})=>Math.min((slot-10)/(b.right-b.left),(H-22)/(b.above+b.below))));
  plots.forEach((p,i)=>{
    const {offsets,bounds}=lots[i],x=slot*(i+.5)-w*(bounds.left+bounds.right)/2;
    if(!p.height){
      ctx.fillStyle="#f2d3a0";ctx.fillRect(x-w/2,H-23,w,8);
      ctx.fillStyle="#465c5b";for(let j=0;j<4;j++)ctx.fillRect(x-w/2+j*w/3,H-30,2,15);
      return;
    }
    skyBuilding(ctx,{x,y:H-12-bounds.below*w,w},p.floors,offsets,0,p.site??i,p.height,p.light,0,!p.unfinished);
  });
}

// These goals describe one run. Only the host settles coins and saved records.
function skyChallengeStars(run,target){
  let height=0,streak=0,best=0,precise=0,engineering=0;
  for(const entry of run.log){
    if(entry.mark==="MISS" || entry.collapsed){
      streak=0;
      if(entry.collapsed)height=Math.max(0,height+1-entry.collapsed);
      continue;
    }
    height++;
    const good=entry.steadied || entry.mark==="GREAT" || entry.mark==="PERFECT";
    streak=good?streak+1:0;
    best=Math.max(best,streak);
    if(height%4===0){engineering++;if(good)precise++;}
  }
  const passed=run.floors.length>=target,clean=run.lostFloors===0 && precise===engineering;
  const count=passed?1+Number(best>=3)+Number(clean):0;
  return {count,best,precise,engineering,clean};
}

function mountSkyline(box, partners, request, modeStorageKey) {
  box.innerHTML='<section class="sky-game" aria-label="摩天之城"></section>';
  const root=box.firstElementChild, client=uniqueId(), esc=escapeHtml;
  let mode="",modeEpoch=0,data,view="modes",site=0,paused=false,busy=false,frame=0,tick=0,displayTick=0;
  let release=null,step=null,last=0,retry=null,filter="全部",focusBadge="",error="";
  let difficulty="pro",focusActive=false;
  const host=fields=>request({...fields,challengeVersion:1});
  let compatibility="";
  let stationIndex=0,voyageTick=0;
  let transition=null,lotIndex=0,level=0,observer=null;
  let district=null,selectedLot=0,buySite=0,buyQuote=null,inspectExpansion=false;
  const segmentKey=modeStorageKey&&modeStorageKey+":segment";
  let lastSegment=0;
  try{
    const stored=segmentKey&&sessionStorage.getItem(segmentKey);
    if(stored&&/^(0|[1-9]\d*)$/.test(stored)&&Number.isSafeInteger(Number(stored)))lastSegment=Number(stored);
  }catch{}
  let mapPanel="",mapSpots=[],recentBought=0,mapPhase="";
  let nameDraft=null,nameMessage=null,storyOpen="";
  const nameJobs=new Map(),recentNames=new Map(),nameCooldown=new Map();
  let sceneMs=0,sceneLoaded=false,clockBusy=false,lastBeat=0,lastPaint=0,lastFrame=performance.now();
  let clockFrame=0, districtTimer=0, detached=false;
  let recordNotice="",holdSky=false,arrivalSky=null;
  const sceneLabel=ms=>{const s=skySceneTime(ms);return skySeasons[s.season]+"季 · "+s.phase;};
  const homeView=()=>mode==="tower"?"tower":"town";
  const streetPosition=()=>mode==="district"?{segment:lastSegment}:{};
  const homeName=()=>mode==="tower"?"返回摩天大楼":"返回街区";
  function rememberMode(value){
    if(!modeStorageKey)return;
    try{
      if(value)sessionStorage.setItem(modeStorageKey,value);
      else sessionStorage.removeItem(modeStorageKey);
    }catch{} // Storage may be disabled. The current page still works.
  }
  function chooseMode(value){
    syncClock();
    mode=value;modeEpoch++;rememberMode(mode);
    busy=false;root.removeAttribute("aria-busy");
    view=mode?homeView():"modes";data=null;district=null;sceneLoaded=false;sceneMs=0;
    error="";compatibility="";retry=null;recordNotice="";buyQuote=null;mapPanel="";focusBadge="";filter="全部";
    mapSpots=[];selectedLot=0;recentBought=0;buySite=0;stationIndex=0;arrivalSky=null;
    release=null;transition=null;paused=false;focusActive=false;
    nameDraft=null;nameMessage=null;storyOpen="";nameJobs.clear();recentNames.clear();nameCooldown.clear();
    render();
    if(mode)send("skyStatus",{},view);
  }
  const clockBadge=()=>'<small data-sky-time>'+sceneLabel(arrivalSky??sceneMs)+'</small>';
  function syncClock(){
    if(!mode || !sceneLoaded || clockBusy)return;
    clockBusy=true;
    const origin=mode;
    host({op:"skyClock",mode:origin,...streetPosition(),sceneMs:Math.floor(sceneMs)}).then(r=>{
      if(mode===origin&&!busy)sceneMs=Math.max(sceneMs,r.sceneMs??0);
    }).catch(()=>{}).finally(()=>{clockBusy=false;});
  }
  function visibility(){
    lastFrame=performance.now();
    if(document.hidden){
      if(view==="work"&&!paused&&!release){paused=true;render();}
      syncClock();
    }
  }
  document.addEventListener("visibilitychange",visibility);
  window.addEventListener("pagehide",syncClock);
  function sceneFrame(now){
    if(!root.isConnected||detached){dispose();return;}
    if(sceneLoaded && !document.hidden && !holdSky && !(view==="work"&&paused)){
      // A suspended browser can resume without a visibility event.
      if(now-lastFrame<1500)sceneMs+=Math.max(0,now-lastFrame);
      if(now-lastBeat>=5000){lastBeat=now;syncClock();}
      if(!busy && now-lastPaint>=125){
        lastPaint=now;
        const label=root.querySelector("[data-sky-time]");
        if(label && label.textContent!==sceneLabel(sceneMs))label.textContent=sceneLabel(sceneMs);
        const streetCanvas=root.querySelector(".sky-street");
        if(streetCanvas)skyStreet(streetCanvas,skyStreetPlots(data.city),sceneMs);
        const map=root.querySelector("[data-city-map]");
        if(map&&sceneLabel(sceneMs)!==mapPhase)paintCityMap(map);
        if(view==="inspect")drawDetail();
      }
    }
    lastFrame=now;
    // Parcel previews only change on delivery or resize. Keep the foreground
    // scenery clock advancing without waking every display frame on these lists.
    if(["town","tower","modes","compatibility"].includes(view))districtTimer=setTimeout(()=>{clockFrame=requestAnimationFrame(sceneFrame);},500);
    else clockFrame=requestAnimationFrame(sceneFrame);
  }
  function dispose(){
    if(detached)return;
    detached=true;modeEpoch++;cancelAnimationFrame(frame);cancelAnimationFrame(clockFrame);clearTimeout(districtTimer);observer?.disconnect();
    document.removeEventListener("visibilitychange",visibility);window.removeEventListener("pagehide",syncClock);syncClock();
  }
  clockFrame=requestAnimationFrame(sceneFrame);
  const types={normal:"普通层",brace:"加强层",damper:"减震层"};
  const engineeringEffect={brace:"减轻侧偏",damper:"减小摆幅"};
  const constructionRule="观察吊物和楼顶的摆向，提前松钩。吊物下落时会继续滑行，侧风也会改变落点。提示里的左右偏移以楼顶正中为准，百分比按楼宽计算。落在稳楼范围内可减轻摇摆。每四层自动吊装一层工程构件。第 4 层是加强层，减轻侧偏。第 8 层是减震层，减小摆幅。之后依次交替，落稳后从下一钩起生效，每种效果最多叠加两次。";
  const marks={PERFECT:"正中",GREAT:"精准",GOOD:"接稳",BAD:"偏载",MISS:"掉落"};
  const winds=["全程静风","第 7 层起持续右风 8 m/s","第 9、15、21 层阵风 12 m/s"];
  const goals=["至少 3 次正中","起风前装好加强层","阵风前已有减震层，阵风层达到精准"];
  const hints={A03:"试着让上下两层的边缘完全对齐。",A09:"两次落空后也有翻盘的机会。",A11:"连续两次精准落座，一次偏左、一次偏右。",C08:"有时收工需要勇气。",C10:"停工之后，再超越自己。"};
  const btn=(cmd,title,disabled=false,primary=false)=>'<button type="button" class="'+(primary?"sky-primary":"outline")+'" data-sky="'+cmd+'" '+(disabled?'disabled':'')+'>'+esc(title)+'</button>';
  const nav=()=>'<div class="sky-nav">'+btn("town","‹ "+homeName())+(view==="album"?"":btn("album","成就图鉴"))+'</div>';
  const siteInfo=i=>i===3?(data.towerSite||data.landmarkSite):data.sites[i];
  const runName=r=>r.tutorial?"吊装教学":r.lot?siteInfo(r.site).name+" · 扩建 "+r.lot+" 号":(r.site===3?"":"原街 · ")+siteInfo(r.site).name;
  const sameProject=(a,b)=>a.site===b.site&&(a.lot??null)===(b.lot??null)&&Boolean(a.tutorial)===Boolean(b.tutorial);
  const resumeName=r=>"继续"+runName(r)+" · 第 "+(r.floors.length+1)+" 层";
  const resumeButton=(r,label=resumeName(r))=>'<button type="button" class="sky-primary" data-sky="resume" data-project-id="'+esc(r.id)+'">'+esc(label)+'</button>';
  const findLot=id=>district?.lots.find(p=>p.lot===id);
  const roofTarget=r=>r.site===3?Infinity:r.tutorial?3:data.sites[r.site].target;
  const levels={classic:"经典",pro:"进阶",master:"大师"};
  const challenges=()=>data?.challengeVersion===1;
  const runLevel=r=>challenges()&&["pro","master"].includes(r.difficulty)?r.difficulty:"classic";
  const levelName=r=>levels[runLevel(r)];
  const nextLevel=()=>challenges()?difficulty:"classic";
  const canFocus=r=>runLevel(r)!=="classic" && r.focusLeft>0;
  function levelNote(i,level){
    const profile={
      classic:"单层容差 ±50% · 周期 2.70 秒",
      pro:"单层容差 ±36% 至 ±28% · 专注 2 次",
      master:"单层容差 ±29% 至 ±21% · 专注 1 次"
    }[level];
    const wind=level==="classic"?winds[i]:["全程静风","第 7 层起右风 "+(level==="master"?"10–14":"8–12")+" m/s","第 5 层起分层换风"][i];
    return profile+(wind?" · "+wind:"");
  }
  function levelPicker(i){
    if(!challenges())return "";
    if(i===3&&data.city.landmark)return '<p class="sky-level-note">接续旧楼沿用经典难度。</p>';
    const options=Object.entries(levels).map(([id,name])=>
      '<button type="button" data-sky="difficulty-'+id+'" aria-pressed="'+(id===difficulty)+'">'+name+(id==="pro"?" · 推荐":"")+'</button>').join("");
    return '<div class="sky-levels"><div role="group" aria-label="施工难度">'+options+'</div>'+
      '<p class="sky-level-note" role="status" data-level-site="'+i+'">'+levelNote(i,difficulty)+'</p></div>';
  }
  function levelRules(i){
    if(!challenges())return i===3?"单层偏差超过半个楼宽会掉一层。":winds[i]+"。";
    const target=i===3?12:data.sites[i].target;
    return "进阶和大师每四层提速一档，共四档。工程层容差再缩小 4 个百分点，周期延长 0.18 秒。专注让当前钩以 60% 速度摆动，松钩才消耗次数，下落速度不变。"+
      "</p><p>偏差超过单层容差会掉一层。最近三层净偏移超过半个楼宽会垮三层，累计损失三层结束。"+
      "</p><p>达到 "+target+" 层得一星。连续三次精准、正中或稳楼加一星。全程零损失且每个工程层都达到上述标准再加一星。星级不影响奖励。";
  }
  function starProgress(r){
    if(!challenges()||r.tutorial||r.inherited||r.reason==="cancel")return "";
    const target=r.site===3?12:roofTarget(r);
    const {count,best,precise,engineering,clean}=skyChallengeStars(r,target);
    const marks="★".repeat(count)+"☆".repeat(3-count);
    return '<div class="sky-star-progress"><strong>'+levelName(r)+' <span aria-label="本局 '+count+' 星">'+marks+'</span></strong>'+
      '<span>目标 '+Math.min(r.floors.length,target)+'/'+target+' 层</span><span>连续精准 '+Math.min(3,best)+'/3</span>'+
      '<span>'+(engineering?'工程层精准 '+precise+'/'+engineering:'首个工程层在第 4 层')+' · '+(clean?'零损失':r.lostFloors?'已损失 '+r.lostFloors+' 层':'未达标')+'</span></div>';
  }
  const banner=()=>'<p class="sky-error" role="alert">'+esc(error)+' '+btn("refresh","读取最新进度")+(retry?btn("retry","重试上次请求"):"")+'</p>';
  function playSequence(canvas,duration,draw){
    cancelAnimationFrame(frame);
    return new Promise(resolve=>{
      const started=performance.now();
      function finish(){cancelAnimationFrame(frame);clearTimeout(fallback);resolve();}
      const fallback=setTimeout(finish,duration+160);
      function paint(now){
        if(!canvas.isConnected || document.hidden){finish();return;}
        const elapsed=Math.min(duration,now-started);
        draw(elapsed);
        if(elapsed>=duration)finish();else frame=requestAnimationFrame(paint);
      }
      paint(started);
    });
  }
  async function playLanding(run,entry,cue,finalFloor){
    const canvas=root.querySelector(".sky-stage");
    if(!release || !canvas || document.hidden)return;
    const remaining=release.contactTime-performance.now();
    if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
    if(!canvas.isConnected || document.hidden)return;
    cancelAnimationFrame(frame);
    const contactTick=release.contactTick,motion=step(contactTick);
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    if(entry.collapsed){
      root.querySelector(".sky-feedback").textContent=seamName(entry.support)+"断开，顶部 "+entry.collapsed+" 层垮塌";
      duelAudio.cue("hit");
      const duration=reduced?300:950;
      await playSequence(canvas,duration,elapsed=>skyCollapseFrame(canvas,run,entry,motion.x,elapsed/duration,reduced,roofTarget(run),sceneMs,data.landmarks,motion.v));
      return null;
    }
    const duration=entry.mark==="MISS"?(reduced?240:820):finalFloor&&entry.mark==="PERFECT"&&!reduced?920:reduced?150:270;
    const started=release.contactTime,already=Math.max(0,performance.now()-started);
    const impact=release.impact={mark:entry.mark,offset:entry.offset,steadied:entry.steadied,reduced,progress:0};
    duelAudio.cue(cue);
    root.querySelector(".sky-feedback").textContent=entry.steadied?(run.site===3?"稳楼！余摆减轻，入住 6 人。":"稳楼！余摆减轻，获得 60 金币。"):entry.mark==="PERFECT"?"完美安装！":
      entry.mark==="MISS"?"没接住，楼层掉落":marks[entry.mark]+" · 楼层已落座";
    await playSequence(canvas,Math.max(0,duration-already),elapsed=>{
      // A final perfect landing keeps its ribbons longer, but the fittings settle only once.
      skyImpactTime(impact,already+elapsed,duration);
      skyConstruction(canvas,run,motion,entry.card,contactTick,release,transition,roofTarget(run),sceneMs,data.landmarks);
    });
    return entry.mark==="PERFECT"&&!reduced?started:null;
  }
  async function playSeal(previous,settled,tip,light){
    const canvas=root.querySelector(".sky-stage");
    if(!canvas || document.hidden)return;
    root.classList.add("sky-ceremony");
    const feedback=root.querySelector(".sky-feedback"),n=settled.floors.length;
    const hud=root.querySelector(".sky-hud"),height=n+" 层 · "+n*3+" 米";
    const sealMs=settled.sealMs??sceneMs;
    const hoist=settled.reason==="early"&&!settled.tutorial;
    canvas.setAttribute("aria-label",hoist?"吊车安装屋顶，落稳后展示全楼并逐层亮灯":"封顶全景，窗灯从底层依次亮到顶层");
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pullback=reduced?0:2350,lighting=reduced?600:1050+n*68,hold=reduced?500:950;
    const end=skyFloorOffsets(settled.floors),start=hoist?end:skyFloorOffsets(previous.floors);
    const roofLift=start.length===(settled.tutorial?3:data.sites[settled.site].target);
    const rigging=hoist?(reduced?750:2600):0;
    let phase="";
    function caption(name,message,installed){
      if(phase===name)return;
      phase=name;hud.textContent=(installed?"已封顶":"屋顶吊装中")+" · "+height;
      feedback.textContent=message;
    }
    try{
      await playSequence(canvas,rigging+pullback+lighting+hold,elapsed=>{
        if(elapsed<rigging){
          const progress=elapsed/rigging;
          if(progress<.40)caption("align","吊车正将屋顶移到楼顶上方。",false);
          else if(progress<.70)caption("lower","屋顶已对准，正在落座。",false);
          else if(progress<.86)caption("settle","屋顶已落座，等待停稳。",false);
          else caption("detach","屋顶已稳，正在收回吊索。",true);
          skyHoistRoofFrame(canvas,settled,end,tip,progress,reduced,roofLift,previous.balance,sealMs);
          return;
        }
        const elapsedAfterRoof=elapsed-rigging;
        if(elapsedAfterRoof<pullback)caption("panorama","封顶完成，看看你建好的整栋楼。",true);
        else caption("lights","窗灯正从底层逐层点亮。",true);
        const zoom=pullback?Math.min(1,elapsedAfterRoof/pullback):1;
        const lit=Math.max(0,Math.min(1,(elapsedAfterRoof-pullback)/lighting))*n;
        skySealFrame(canvas,settled,start,end,hoist?0:tip,light,zoom,lit,roofLift,previous.balance,sealMs);
      });
    }finally{root.classList.remove("sky-ceremony");}
  }
  function acceptReceipt(reply,op,expected){
    const run=reply?.city?.run;
    const present=run===null||Boolean(run?.id)&&["play","done"].includes(run.phase)&&Array.isArray(run.floors);
    const validSite=mode==="tower"?run?.site===3&&run.lot==null&&!run.tutorial:
      [0,1,2].includes(run?.site)&&(run.lot==null||Number.isSafeInteger(run.lot)&&run.lot>0)&&(!run.tutorial||run.site===0&&run.lot==null);
    const matched=!expected||(run&&sameProject(run,expected)&&(op==="skyStart"||run.id===expected.id));
    const d=reply?.district,needsSegment=mode==="district"&&(d!=null||["skyStatus","skyDistrict","skyBuyLot"].includes(op));
    const supported=reply?.autoFloors===true&&(!needsSegment||(d&&["segment","segments","firstLot","lastLot","saleSegment"].every(k=>Number.isSafeInteger(d[k]))&&Array.isArray(d.lots)));
    if(reply?.mode===mode&&present&&(!run||validSite)&&matched&&supported)return true;
    // An older host silently ignored mode and returned its one shared run.
    // Expose only a read-only status retry until the selected slot is proven.
    compatibility=!reply?.mode||(reply.mode===mode&&!supported)?"家庭主机需要更新":"家庭主机返回的工地与当前玩法或所选地块不符。";
    view="compatibility";data=null;district=null;sceneLoaded=false;retry=null;error="";
    release=null;transition=null;paused=true;buyQuote=null;mapPanel="";
    return false;
  }
  async function send(op,extra={},next=view,lessonCamera=null) {
    if(busy||!mode||(!data&&op!=="skyStatus"))return;
    busy=true;error="";const r=data?.city.run;
    const epoch=modeEpoch;
    const payload={op,mode,...streetPosition(),client,id:r?.id,version:r?.version,token:uniqueId(),sceneMs:Math.floor(sceneMs),dropTiming:true,hoistSway:true,...extra};
    async function attempt(){
      busy=true;
      root.setAttribute("aria-busy","true");
      if(view==="work"){
        for(const control of root.querySelectorAll("button[data-sky],select"))control.disabled=true;
      }
      if(op==="skyBuyLot"){
        for(const control of root.querySelectorAll(".sky-parcel-shop button,.sky-parcel-shop select"))control.disabled=true;
        const paying=root.querySelector('[data-sky="confirm-buy"]');
        if(paying)paying.textContent="正在购地…";
      }
      holdSky=op==="skySeal" || (op==="skyDrop" && r && r.floors.length+1===roofTarget(r));
      let finishLesson=false;
      try{
        const result=await host(payload);
        if(!root.isConnected||modeEpoch!==epoch)return;
        const expected=op==="skyStart"?extra:["skyResume","skyDrop","skySeal","skyLeave"].includes(op)?r:null;
        if(!acceptReceipt(result,op,expected))return;
        if(result.district){
          district=result.district;
          lastSegment=district.segment;
          try{if(segmentKey)sessionStorage.setItem(segmentKey,String(lastSegment));}catch{}
          if(mapPanel==="map-buy"&&district.segment!==district.saleSegment){mapPanel="";buyQuote=null;}
        }
        sceneMs=Math.max(sceneMs,result.city.sceneMs??0);
        sceneLoaded=true;lastFrame=performance.now();
        const run=result.city.run;
        if(op==="skyDrop"){
          recordNotice="";
          const n=run.floors.length,names=result.landmarks.filter(m=>result.captured.includes(m.id)).map(m=>m.name);
          if(names.length)recordNotice=(names.length>1?"双城合影 · ":"")+names.join("、")+" · "+n*3+" 米 · 已收入风景图鉴";
          else if(result.captured.length)recordNotice=result.catalog[result.captured[0]][0]+" · 已收入风景图鉴";
          if(mode==="tower"&&result.voyageOpen && !data.voyageOpen)recordNotice+=(recordNotice?" · ":"")+"屋顶启航已永久开放";
          if(mode==="tower"&&result.towerSite.strongOpen&&!data.towerSite.strongOpen)recordNotice+=(recordNotice?" · ":"")+"已解锁风况，下次开工可选风向与风力";
        }else if(["skyStart","skyResume","skyStatus"].includes(op))recordNotice="";
        const active=next==="work"&&run?.phase==="play"&&run.control;
        let landing;
        if(op==="skyDrop" && release && run?.id===r.id && run.log.length===r.log.length+1){
          const entry=run.log.at(-1);
          landing=playLanding(r,entry,run.reason==="target"?"win":entry.mark==="MISS"?"hit":entry.mark==="PERFECT"?"focus":"guard",
            run.phase==="done" || (run.tutorial&&run.floors.length===3));
        }
        if(op==="skyVoyageDock"){
          const old=data.city.voyage,trip=result.city.voyage,canvas=root.querySelector(".sky-voyage-scene");
          if(canvas && old?.id===trip?.id && trip.version===old.version+1 && !skySceneryMotion?.matches){
            const offset=trip.contact?.release??skyVoyageReleaseOffset(old,result.voyageStations[old.station],payload.ticks);
            const duration=trip.mark==="MISS"?420:320;
            landing=playSequence(canvas,duration,elapsed=>skyVoyageFrame(canvas,old.station,old.modules,
              sceneMs,offset,{progress:elapsed/duration,miss:trip.mark==="MISS",contact:trip.contact?.offset},old.drift,old.nextDrift));
          }
        }
        const ribbons=await landing;
        if(!root.isConnected||modeEpoch!==epoch)return;
        transition=null;
        if(active && landing && !matchMedia("(prefers-reduced-motion: reduce)").matches){
          transition={from:skyFloorOffsets(r.floors),rig:r.balance,started:performance.now(),age:0,ribbons};
        }
        const settled=result.city.run;
        const sealed=(op==="skyDrop" || op==="skySeal") && settled?.id===r?.id && settled?.phase==="done" &&
          (settled.reason==="target" || settled.reason==="early");
        if(sealed){
          const tip=op==="skySeal" && !lessonCamera && step?step(tick).x:settled.x;
          const light=settled.lot?(findLot(settled.lot)?.light||""):result.city.plots[settled.site].light;
          await playSeal(lessonCamera||r,settled,tip,light);
          arrivalSky=settled.sealMs??sceneMs;
          if(!root.isConnected)return;
        }
        if(op==="skyVoyageStart" || op==="skyVoyageResume" || op==="skyVoyageDock"){
          stationIndex=result.city.voyage.station;voyageTick=0;
        }
        data=result; view=sealed?(settled.lot?"result":"town"):next; error="";retry=null;focusActive=false;
        if(sealed){
          site=settled.site;recordNotice="";mapPanel=settled.tutorial||settled.lot?"":"plot-"+site;
        }
        if(op==="skyBuyLot"){
          selectedLot=payload.lot;recentBought=selectedLot;mapPanel="lot-"+selectedLot;buyQuote=null;
          recordNotice="已购入 "+payload.lot+" 号地，用于建造"+data.sites[payload.site].name+"。";
        }
        if(settled?.lot && view==="result")selectedLot=settled.lot;
        if(op==="skyDistrict"&&next==="town"&&payload.focusLot){
          selectedLot=payload.focusLot;mapPanel=findLot(selectedLot)?"lot-"+selectedLot:"";
        }
        if(op==="skyDistrict"&&next==="town"&&payload.focusSale)mapPanel="map-buy";
        if(view==="work" && settled?.phase==="done")view="result";
        finishLesson=op==="skyDrop" && settled?.tutorial && settled.phase==="play" && settled.floors.length===3 && settled.control;
        if(view==="work"){
          tick=displayTick=0;
          paused=document.hidden;
        }
      }catch(err){if(modeEpoch===epoch){error=err.message;retry=attempt;paused=true;release=null;}}
      finally{
        if(modeEpoch!==epoch)return;
        busy=false;holdSky=false;
        root.removeAttribute("aria-busy");
        if(root.isConnected && finishLesson)await send("skySeal",{},"result",r);
        else if(root.isConnected)render();
      }
    }
    await attempt();
  }
  const lotName=i=>data.sites[i]?.name||"教学样楼";
  const building=()=>inspectExpansion?findLot(selectedLot):skyStreetPlots(data.city)[lotIndex];
  const buildingName=()=>inspectExpansion?(building().identity?.name||data.sites[building().site].name):lotName(lotIndex);
  function street(){
    const plots=skyStreetPlots(data.city);
    return '<div class="sky-street-view"><canvas class="sky-street" aria-label="我的街区建筑"></canvas><div class="sky-lots">'+
      plots.map((p,i)=>p.height?'<button type="button" data-sky="inspect-'+i+'" aria-label="近看'+esc(lotName(i))+'"><span>'+esc(lotName(i))+' ›</span></button>':'<span></span>').join("")+'</div></div>';
  }
  function inspect(){
    const p=building();
    return '<div class="sky-head"><h2>'+esc(buildingName())+'</h2>'+btn(inspectExpansion?"lot-"+selectedLot:"town",inspectExpansion?"返回地块":"返回街区")+'</div>'+
      '<div class="sky-hud">'+p.height+' 层 · '+p.height*3+' 米</div><canvas class="sky-stage sky-detail" aria-label="建筑近景"></canvas>'+
      '<p class="sky-feedback" role="status"></p><div class="sky-inspect-tools">'+
      '<label>查看楼层 <input type="range" min="0" max="'+p.height+'" value="'+level+'" step="1" data-level></label>'+
      btn("lower","向下看")+btn("higher","向上看")+btn("replay","重播封顶",false,true)+'</div>';
  }
  function drawDetail(){
    const canvas=root.querySelector(".sky-detail");
    if(!canvas || busy)return;
    const p=building(),offsets=skyFloorOffsets(p.floors);
    const W=canvas.clientWidth,H=canvas.clientHeight,w=Math.min(260,W/1.88,H*.78);
    const floor=p.floors[level-1],lamps=floor?skyFloorLamps(floor):0;
    const floorName=level===p.height?(floor?.card==="normal"?"屋顶层":"屋顶层 · "+types[floor?.card]):types[floor?.card];
    const desc=floor?level+' 层 · '+floorName+' · '+["","偏载","接稳","精准","正中"][lamps]+' · '+lamps+'/4 扇窗亮灯':"三维底座";
    const pose={w,x:W/2-offsets[level]*w,y:level?H*.53+(level-.5)*w*.32:H-w*.40-10};
    const ctx=skyCanvas(canvas,W,H);
    skySceneBackground(ctx,W,H,0,level,sceneMs);skyGround(ctx,W,H,pose);
    skyBuilding(ctx,pose,p.floors,offsets,0,p.site??lotIndex,p.height,p.light,0,true);
    root.querySelector(".sky-feedback").textContent=desc;
    canvas.setAttribute("aria-label",buildingName()+"近景，"+desc);
    const slider=root.querySelector("[data-level]");
    slider.value=level;slider.setAttribute("aria-valuetext",desc);
    root.querySelector('[data-sky="lower"]').disabled=level===0;
    root.querySelector('[data-sky="higher"]').disabled=level===p.height;
  }
  async function replay(){
    const p=building();
    busy=true;holdSky=true;
    try{
      const tutorial=!inspectExpansion&&lotIndex>=data.sites.length,site=p.site??lotIndex;
      const reason=!tutorial && p.height<data.sites[site].target?"early":"target";
      await playSeal({floors:p.floors.slice(0,-1)},{site,floors:p.floors,tutorial,reason,sealMs:p.sealMs},0,p.light);
    }finally{
      busy=false;holdSky=false;
      if(root.isConnected){render();root.querySelector('[data-sky="replay"]').focus({preventScroll:true});}
    }
  }
  const landUse=["住宅","办公","观景"];
  function contribution(site,windows){
    if(site===0)return windows+" 扇亮窗 · "+(windows*2)+" 个床位";
    return windows+" 扇亮窗 · "+windows+(site===1?" 个岗位":" 份生活配套");
  }
  function populationChange(gain){
    if(gain===0)return "常住人口持平";
    return "常住人口"+(gain<0?"减少 ":"增加 ")+Math.abs(gain)+" 人";
  }
  function citySummary(){
    const d=district;
    if(!d)return "";
    const jobs=Math.max(0,Math.ceil(d.homes/2)-d.jobs),services=Math.max(0,Math.floor(d.homes/2)-d.services);
    const gaps=[jobs?"缺 "+jobs+" 个岗位":"",services?"缺 "+services+" 份生活配套":""].filter(Boolean);
    return '<p>'+d.beds+' 个床位 · '+d.jobs+' 个岗位 · '+d.services+' 份生活配套</p><p>'+
      (!d.homes?'封顶住宅，亮起的窗户会迎来住户。':gaps.length?gaps.join("，")+'即可住满。':'床位已住满，可以扩建住宅。')+'</p>'+
      (d.nextTitle?'<p>再入住 '+Math.max(0,d.nextTitle.population-d.population)+' 人晋升「'+esc(d.nextTitle.title)+'」。</p>':'')+
      '<details><summary>入住规则</summary>每扇住宅亮窗提供两个床位，一位居民直接入住。其余床位一半匹配岗位，一半匹配配套，奇数时岗位多一个。</details>';
  }
  function ranking(){
    const board=district.board;
    const entry=row=>'<li'+(row.me?' class="sky-my-city"':'')+'><span>'+row.rank+'</span><strong>'+esc(row.me?'我的街区':row.name)+'</strong><span>'+row.population+' 人</span></li>';
    return '<div class="sky-rank">'+(board.entries.length?'<ol aria-label="匿名城市排名">'+board.entries.map(entry).join("")+'</ol>':'')+
      (!board.mine?.rank?'<p>首位居民入住后上榜。</p>':'')+
      (board.mine?.rank&&!board.entries.some(row=>row.me)?'<ol aria-label="我的城市排名">'+entry(board.mine)+'</ol>':'')+'</div>';
  }
  function lotPreview(p){
    return '<canvas class="sky-lot-preview" data-lot-preview="'+p.lot+'" aria-label="扩建 '+p.lot+' 号，'+esc(data.sites[p.site].name)+'，'+(p.height?p.height+' 层':'空地')+'"></canvas>';
  }
  function landEstimate(site){
    const estimate=district.forecast?.[site];
    if(!estimate)return "";
    return "全楼接稳交付可新增 "+estimate.gain+" 位居民，获得 "+estimate.payout+" 金币。"+(!estimate.gain&&site>0?"新增"+(site===1?"岗位":"配套")+"可供未来住宅使用。":"");
  }
  function purchasePanel(){
    const d=district,c=data.city;
    if(!d.open)return '<p>地价 '+d.nextCost+' 金币。河畔住宅达到 '+data.sites[0].target+' 层并交付后可购地。</p>'+btn("plot-0","查看河畔住宅");
    if(!d.templates.includes(buySite))buySite=d.templates[0]??0;
    if(buyQuote){
      const q=buyQuote;
      return '<div class="sky-purchase-confirm"><p>支付 '+q.cost+' 金币，剩余 '+Math.max(0,c.coins-q.cost)+' 金币。地块用途固定为'+landUse[q.site]+'。</p>'+
        (error&&retry?'<p>请重试原请求或读取最新进度。</p>':btn("cancel-buy","返回选择")+btn("confirm-buy","确认支付 "+q.cost+" 金币",false,true))+'</div>';
    }
    return '<div class="sky-parcel-shop"><label>地块用途 <select data-buy-site>'+d.templates.map(i=>'<option value="'+i+'" '+(i===buySite?'selected':'')+'>'+landUse[i]+'</option>').join("")+'</select></label>'+
      btn("buy-lot","购地 · "+d.nextCost+" 金币",!data.unlocked||c.coins<d.nextCost,true)+'</div>'+
      '<p class="sky-lot-forecast" role="status">'+landEstimate(buySite)+'</p>'+
      (!data.unlocked?'<small>完成今日练习后可购买。</small>':c.coins<d.nextCost?'<small>还差 '+(d.nextCost-c.coins)+' 金币。</small>':'');
  }
  function findPanel(){
    return '<form class="sky-lot-find"><label>地号 <input type="text" data-find-lot inputmode="numeric" enterkeyhint="search" autocomplete="off" aria-describedby="sky-lot-find-note"></label>'+
      '<button type="submit" class="sky-primary" data-sky="find-lot">定位</button><small id="sky-lot-find-note" data-lot-find-note role="status">可查 1 至 '+district.totalLots+' 号</small></form>';
  }
  function parcelPanel(p){
    const s=data.sites[p.site],r=data.city.run;
    return '<p>'+(p.height?'已封顶 '+p.height+' 层 · '+contribution(p.site,p.windows):'待开工 · '+s.minimum+' 层可封顶，'+s.target+' 层交付')+'</p>'+
      (r?.phase==="play"?"":levelPicker(p.site))+
      '<div class="sky-contract-actions">'+(p.height?btn("inspect-lot","逐层近看"):'')+
      (r?.phase==="play"?districtWorkAction(r,p):
        leaderPicker()+btn("start-lot",(p.height?"重建":"开工")+' · '+ticket(),!data.unlocked||data.balance<data.fee,true))+'</div>'+
      '<details><summary>施工规则</summary>'+constructionRule+s.minimum+' 层可封顶，'+s.target+' 层达标。重建保留亮窗更多的一栋，同等亮窗保留更高的一栋。<p>'+levelRules(p.site)+'</p></details>';
  }
  function districtWorkAction(r,target){
    if(sameProject(r,target))return (challenges()&&!r.tutorial?'<span>'+levelName(r)+'</span>':'')+resumeButton(r);
    return '<span class="sky-contract-busy">交付或结束当前工地后可开新工地。</span>'+btn("locate-work","查看"+runName(r));
  }
  const ticket=()=>data.fee?data.fee+" 学习积分":"免费";
  function leaderPicker(){
    return partners.length?'<label>领班 <select data-leader><option value="">普通工人</option>'+partners.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join("")+'</select></label>':"";
  }
  let nameEditor=null, nameNotice="";
  const naming=new Set(), triedNames=new Set();
  function plaqueTarget(){
    if(mode!=="district"||!data)return null;
    if(view==="result"){
      const r=data.city.run;
      if(!r||r.tutorial||!["target","early"].includes(r.reason))return null;
      return r.lot?{site:r.site,lot:r.lot}:{site:r.site};
    }
    if(view!=="town")return null;
    if(mapPanel.startsWith("plot-"))return {site:Number(mapPanel.slice(5))};
    if(mapPanel.startsWith("lot-")){
      const lot=findLot(Number(mapPanel.slice(4)));
      if(lot)return {site:lot.site,lot:lot.lot};
    }
    return null;
  }
  const placeKey=t=>t?(t.lot?"lot-"+t.lot:"plot-"+t.site):"";
  const namedPlot=t=>t&&(t.lot?findLot(t.lot):data?.city.plots[t.site]);
  function plaquePanel(){
    const t=plaqueTarget(), id=namedPlot(t)?.identity;
    if(!id)return "";
    const key=placeKey(t), editing=nameEditor?.key===key, working=naming.has(key);
    const source=id.source==="custom"?"我的命名":id.source==="ai"?"AI 起名":"街坊起名";
    let actions=btn("edit-name","改楼名");
    if(editing){
      actions='<form data-name-form><label>新楼名 <input data-name-input value="'+esc(nameEditor.value)+'" required autocomplete="off"></label>'+
        '<button type="submit" class="sky-primary" '+(nameEditor.saving?'disabled':'')+'>保存楼名</button>'+btn("cancel-name","取消",nameEditor.saving)+'</form>';
    }else if(id.source==="local"&&!working)actions+=btn("ai-name","请 AI 起名");
    const egg=id.egg, icon={cat:"🐈",cloud:"☁️",pigeon:"🕊️"};
    const surprise=egg?'<details class="sky-rooftop" data-rooftop="'+key+'"><summary>'+icon[egg.id]+' 屋顶有动静</summary><strong>'+esc(egg.title)+'</strong><p>'+esc(egg.text)+'</p></details>':"";
    return '<div class="sky-plaque"><small>'+source+'</small><strong>'+esc(id.name)+'</strong><div>'+actions+'</div>'+
      '<span role="status">'+esc(working?"AI 正在想楼名…":nameNotice)+'</span>'+surprise+'</div>';
  }
  async function changePlaque(t,custom=false){
    const key=placeKey(t), id=namedPlot(t)?.identity, epoch=modeEpoch;
    if(!id||(!custom&&naming.has(key)))return;
    const edit=nameEditor;
    if(custom){
      if(!edit||edit.saving)return;
      edit.saving=true;
    }else{
      naming.add(key);triedNames.add(key);
      if(triedNames.size>128)triedNames.delete(triedNames.values().next().value);
    }
    nameNotice="";
    if(!nameEditor||custom)render();
    try{
      const reply=await host({op:custom?"skyRename":"skyName",mode:"district",...t,
        nameVersion:custom?edit.version:id.version,...(custom?{name:edit.value}:{})});
      if(epoch!==modeEpoch||!root.isConnected||reply.mode!=="district"||reply.site!==t.site||(reply.lot??null)!==(t.lot??null))return;
      const plot=namedPlot(t), latest=reply.identity;
      if(plot&&latest&&(!plot.identity||latest.version>=plot.identity.version))plot.identity=latest;
      if(key===placeKey(plaqueTarget())){
        if(reply.conflict&&custom&&nameEditor===edit){edit.version=latest.version;nameNotice="门牌刚在别处改过。已保留你的输入，可再确认保存。";}
        else if(custom&&nameEditor===edit){nameEditor=null;nameNotice="新门牌挂好了。";}
        else if(latest.source==="local")nameNotice=latest.retryIn>0?"街坊的门牌已挂好。"+latest.retryIn+" 秒后可再请 AI 试试。":"街坊的门牌已挂好，可以再请 AI 试试。";
      }
    }catch(err){if(epoch===modeEpoch&&key===placeKey(plaqueTarget()))nameNotice=err.message;}
    finally{
      if(custom)edit.saving=false;else naming.delete(key);
      if(root.isConnected&&epoch===modeEpoch&&key===placeKey(plaqueTarget())&&(!nameEditor||custom))render();
    }
  }
  function doorLabel(p,base){
    if(!p.identity)return base;
    const letters=Array.from(p.identity.name);
    return letters.slice(0,4).join("")+(letters.length>4?"…":"");
  }
  function cityPlots(){
    const c=data.city,r=c.run,d=district;
    const plots=d.segment!==0?[]:c.plots.map((p,i)=>{
      const locked=i>0&&!c.plots[i-1].stamps.includes("达标"),active=r?.phase==="play"&&!r.lot&&!r.tutorial&&r.site===i;
      const draw=active&&r.floors.length?r:p;
      return {id:"plot-"+i,site:i,stableSlot:i,height:draw.floors.length,floors:draw.floors,light:p.light,active,egg:p.identity?.egg?.id,
        state:locked?"locked":draw.floors.length?"built":"empty",label:doorLabel(p,data.sites[i].name),name:(p.identity?p.identity.name+" · ":"")+data.sites[i].name+(locked?" · 查看开放条件":" · 查看合同")};
    });
    // Three original contracts occupy the first street's first three plots.
    // An unbought lot keeps the same physical plot when the purchase settles.
    const slot=lot=>lot-d.firstLot+(d.segment===0?c.plots.length:0);
    for(const p of d.lots){
      const active=r?.phase==="play"&&r.lot===p.lot,draw=active&&r.floors.length?r:p;
      plots.push({id:"lot-"+p.lot,lot:p.lot,site:p.site,stableSlot:slot(p.lot),height:draw.floors.length,floors:draw.floors,light:p.light,active,egg:p.identity?.egg?.id,
        state:draw.floors.length?"built":"empty",label:doorLabel(p,p.lot+"号"),name:(p.identity?p.identity.name+" · ":"")+data.sites[p.site].name+" · "+p.lot+" 号地",isNew:recentBought===p.lot});
    }
    if(d.segment===d.saleSegment){
      plots.push({id:"map-buy",lot:d.nextLot,site:buySite,stableSlot:slot(d.nextLot),height:0,state:d.open?"buy":"locked",previewSite:d.open&&mapPanel==="map-buy"?buySite:null,
        label:d.nextLot+"号待售",name:"待售 "+d.nextLot+" 号地 · "+d.nextCost+" 金币 · "+(d.open?"选择用途购地":"查看开放条件")});
    }
    return plots;
  }
  function selectionPanel(){
    if(!mapPanel)return "";
    let title,body;
    if(mapPanel.startsWith("lot-")){
      const p=findLot(selectedLot);
      if(!p)return "";
      title=data.sites[p.site].name+" · 扩建 "+p.lot+" 号";body=parcelPanel(p);
    }else if(mapPanel.startsWith("plot-")){title=data.sites[site].name;body=plot();}
    else if(mapPanel==="map-lesson"&&data.city.run?.tutorial&&data.city.run.phase==="play"){
      const r=data.city.run;
      title="吊装教学";body='<p>教学样楼 · 已接 '+r.floors.length+' / 3 层 · 免费</p>'+districtWorkAction(r,{site:0,tutorial:true});
    }
    else if(mapPanel==="map-buy"){title="待售 "+district.nextLot+" 号地";body=purchasePanel();}
    else if(mapPanel==="map-find"){title="查找地块";body=findPanel();}
    else if(mapPanel==="map-rank"){title="同年级人口榜";body=ranking();}
    else if(mapPanel==="map-census"){title=district.title;body=citySummary();}
    else return "";
    return '<section class="sky-map-panel" id="sky-selection" aria-labelledby="sky-selection-name"><div class="sky-panel-head"><h3 id="sky-selection-name" tabindex="-1">'+esc(title)+'</h3>'+
      '<button type="button" class="sky-panel-close" data-sky="close-panel" aria-label="关闭面板">×</button></div>'+plaquePanel()+body+'</section>';
  }
  function paintCityMap(canvas){
    const time=arrivalSky??sceneMs;
    const key=[canvas.clientWidth,canvas.clientHeight,window.devicePixelRatio||1,district.segment,mapPanel,buySite,sceneLabel(time)].join("/");
    if(canvas.dataset.paintKey===key)return;
    const spots=skyDistrictMap(canvas,{area:"street",segment:district.segment,plots:cityPlots(),selectedId:mapPanel,sceneMs:time});
    canvas.dataset.paintKey=key;
    arrivalSky=null;mapPhase=sceneLabel(time);
    mapSpots=spots;
    for(const spot of spots){
      const button=root.querySelector('[data-map-id="'+CSS.escape(spot.id)+'"]');
      if(!button)continue;
      button.style.left=spot.x+"px";button.style.top=spot.y+"px";
    }
  }
  function town(){
    const c=data.city,r=c.run,d=district,plots=cityPlots();
    const symbol=id=>'<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg#'+id+'"></use></svg>';
    const panelButton=(key,label)=>'<button type="button" class="outline" data-sky="'+key+'" aria-expanded="'+(mapPanel===key)+'">'+label+'</button>';
    const mapHotspots=plots.map(p=>'<button type="button" class="sky-map-spot" data-map-id="'+p.id+'" data-sky="'+p.id+'" data-state="'+p.state+'" aria-pressed="'+(mapPanel===p.id)+'" aria-label="'+esc(p.name)+'"><span>'+esc(p.label)+'</span></button>').join("");
    const honors=(r?.earned||[]).filter(code=>/^P\d+$/.test(code)).map(code=>data.catalog[code]?.[0]).filter(Boolean);
    let status=recordNotice;
    const here=r?.lot?r.lot>=d.firstLot&&r.lot<=d.lastLot:d.segment===0;
    if(!status&&here&&r?.phase==="done"&&(r.reason==="target"||r.reason==="early")){
      status=r.tutorial?"教学样楼已封顶":runName(r)+" · "+r.floors.length+" 层封顶 · +"+r.payout+" 金币"+
        (typeof r.populationGain==="number"?" · "+populationChange(r.populationGain):"")+(honors.length?' · 新人口徽章「'+honors.join('」「')+'」':'');
    }
    if(!status&&!data.unlocked)status="完成今日练习后可开工。";
    return '<div class="sky-atlas"><div class="sky-atlas-head"><div class="sky-atlas-top"><button type="button" data-sky="modes" class="sky-park-return">'+symbol("back")+'切换玩法</button>'+
      '<div class="sky-atlas-tools">'+(d?panelButton("map-rank","人口榜"):"")+btn("album","成就图鉴")+'</div></div>'+
      '<div class="sky-atlas-heading"><div><h2>街区经营</h2>'+(d?'<span class="sky-title">'+esc(d.title)+'</span>':'')+'</div>'+
      '<div class="sky-census">'+(d?'<button type="button" data-sky="map-census" aria-expanded="'+(mapPanel==="map-census")+'" aria-label="常住人口 '+d.population+' 人，查看人口详情"><small>常住人口</small><strong>'+d.population.toLocaleString()+'</strong></button>':'')+
      '<span><small>城市金币</small><strong>'+c.coins.toLocaleString()+'</strong></span></div></div></div>'+
      '<div class="sky-atlas-scene"><div class="sky-map-bar"><div class="sky-street-pager" role="group" aria-label="相邻街段">'+
      (d.segments>1?'<button type="button" data-sky="lots-prev" aria-label="上一街段" aria-describedby="sky-street-addresses" '+(d.segment===0?'disabled':'')+'>‹</button>':'')+
      '<div class="sky-segment-name" id="sky-street-addresses"><strong>第 '+(d.segment+1)+' 街段</strong><small>'+(d.segment===0?'原街 · ':'')+d.firstLot+'–'+d.lastLot+' 号地</small></div>'+
      (d.segments>1?'<button type="button" data-sky="lots-next" aria-label="下一街段" aria-describedby="sky-street-addresses" '+(d.segment+1>=d.segments?'disabled':'')+'>›</button>':'')+'</div>'+
      '<div class="sky-page-tools">'+(d.segment!==d.saleSegment?btn("find-sale","去待售地"):"")+(d.totalLots?panelButton("map-find","查地号"):'')+'</div></div>'+
      '<div class="sky-city-map" data-map-area="street" data-street-segment="'+d.segment+'"><canvas data-city-map aria-hidden="true"></canvas><div class="sky-map-spots" role="group" aria-label="街段地块">'+mapHotspots+'</div></div>'+
      '<div class="sky-atlas-dock"><div class="sky-dock-actions">'+(r?.phase==="play"?(mapPanel?"":resumeButton(r)):btn("teach","吊装教学 · 免费",!data.unlocked))+
      (r?.phase==="done"?btn("receipt","上次结算"):'')+(r?.tutorial&&r.reason==="early"?btn("inspect-3","查看样楼"):'')+'</div>'+
      '<small>'+c.plots.filter(p=>p.height>0).length+' / 3 栋原街已封顶'+(d.totalLots?' · 已购 '+d.totalLots+' 块地':'')+'</small></div></div>'+
      (status?'<p class="sky-map-status" role="status">'+esc(status)+'</p>':'')+
      (here&&r?.phase==="done"&&!r.lot&&["target","early"].includes(r.reason)?starProgress(r):"")+selectionPanel()+'</div>';
  }
  function modes(){
    const door=(id,title,action)=>'<button type="button" class="sky-door" data-sky="mode-'+id+'"><canvas aria-hidden="true" data-door-art="'+id+'"></canvas>'+
      '<span class="sky-door-caption"><span><strong>'+title+'</strong><small>'+action+'</small></span><span aria-hidden="true" class="sky-door-arrow">↗</span></span></button>';
    return '<div class="sky-atlas sky-mode-picker"><div class="sky-atlas-top"><button type="button" data-park="home" class="sky-park-return">‹ 返回乐园</button></div>'+
      '<h2>摩天之城</h2><div class="sky-doors">'+door("district","街区经营","造楼亮灯，让居民安家")+door("tower","摩天大楼","看准时机，挑战更高一层")+'</div></div>';
  }
  function paintTower(canvas,preview){
    const W=canvas.clientWidth,H=canvas.clientHeight,ctx=skyCanvas(canvas,W,H);
    const full=preview?null:data.city.landmark?.floors||data.city.run?.floors;
    // Show the upper storeys at a readable scale even for a skyscraper hundreds of floors high.
    const n=full?full.length:7,shown=Math.min(n,9);
    const floors=full?full.slice(-shown):Array.from({length:shown},(_,i)=>({offset:0,card:i===3?"brace":"normal"}));
    const ms=preview?85000:sceneMs;
    skySceneBackground(ctx,W,H,1,n,ms,preview?[]:data.landmarks);
    const s=skyCraneScale(W,H),headroom=(skyPulleyMin+skyHookTip)*s;
    const w=Math.min(W*.38,(H-headroom)/(.32*Math.max(shown,4)+1.12)),h=w*.32;
    const base=n>shown?H+h*.85:H-w*.21,pose={x:W*.51,y:base,w};
    skyGround(ctx,W,H,pose);
    skyBuilding(ctx,pose,floors,skyFloorOffsets(floors),0,3,shown,"work");
    const nextX=pose.x+w*.24,nextY=Math.max(headroom+skySlingHeight(false)*w,base-shown*h-h*1.95);
    const card=full?(data.city.run?.nextCard??"normal"):"damper";
    skyFloor(ctx,nextX,nextY,w,h,3,card,"unlit",n);
    skyHoist(ctx,nextX,nextY,w,s,false);
  }
  function tower(){
    const c=data.city,r=c.run,playing=r?.phase==="play",legacy=c.landmark,s=data.towerSite;
    const fee=legacy?0:data.fee,peak=c.towerPeak??0,record=c.towerRecords;
    const label=legacy?'接续旧楼 · 从第 '+(legacy.floors.length+1)+' 层开始':r?'再次开工':'开始吊装';
    const weather=r?.strong?"第 36～40 层右强风":r?.windSpeed?(r.windSpeed>0?"向右 ":"向左 ")+Math.abs(r.windSpeed)+" m/s":"无风";
    let rig;
    if(playing)rig='<span>'+(challenges()?levelName(r)+' · ':'')+'本局风况 · '+weather+'</span>'+resumeButton(r);
    else rig='<label>风况 <select data-tower-wind><option value="0">无风</option>'+
      (s.strongOpen?[5,10,15].flatMap((speed,i)=>[-1,1].map(dir=>'<option value="'+dir*speed+'">'+['微风','中风','强风'][i]+' '+(dir<0?'向左 ←':'向右 →')+' '+speed+' m/s</option>')).join("")+'<option value="strong">第 36～40 层持续右强风</option>':'')+'</select></label>'+
      btn("tower-start",label+(fee?' · '+fee+' 学习积分':' · 免费'),!data.unlocked||data.balance<fee,true);
    const gate=!playing&&(!data.unlocked?"完成本年级今日练习后可开工。":data.balance<fee?"开工需要 "+fee+" 学习积分，目前有 "+data.balance+" 积分。":"");
    return '<div class="sky-atlas sky-tower-home"><div class="sky-atlas-top">'+btn("modes","‹ 切换玩法")+btn("album","成就图鉴")+'</div>'+
      '<div class="sky-atlas-heading"><div><h2>摩天大楼</h2></div><div class="sky-census"><span><small>历史最高</small><strong>'+peak+' 米</strong></span></div></div>'+
      '<section class="sky-atlas-scene"><div class="sky-tower-frame"><canvas class="sky-tower-preview" data-tower-art aria-label="塔吊、待安装构件与摩天大楼工地"></canvas>'+
      (!r&&!legacy?'<small class="sky-art-caption">吊装预览</small>':'')+'</div>'+
      (playing?"":levelPicker(3))+'<div class="sky-tower-rig">'+rig+'</div></section>'+
      '<p class="sky-map-status" role="status">'+(gate||(!s.strongOpen?'落稳第 '+s.windFloors+' 层（'+s.windFloors*3+' 米）解锁风况选择。':'上下两层对得越齐，入住人数越多。'))+'</p>'+
      '<div class="sky-tower-links">'+btn("launch",data.voyageOpen?"屋顶启航 · 科幻航图":"科幻航图 · 第 276 层开放",!data.voyageOpen)+(r?.phase==="done"?btn("receipt","上次结算"):"")+'</div>'+
      '<details class="sky-tower-notes"><summary>吊装规则与挑战纪录</summary><p>'+constructionRule+'</p><p>'+levelRules(3)+(challenges()?"":"最近三层净偏移超过半个楼宽会垮三层，累计损失三层结束。")+'</p>'+
      (record?.floors?'<p>最高完工纪录 · '+record.floors.floors+' 层 / '+record.floors.residents+' 人　最多入住 · '+record.residents.residents+' 人 / '+record.residents.floors+' 层</p>':'')+'</details></div>';
  }
  function plot(){
    const c=data.city,s=data.sites[site],p=c.plots[site],r=c.run;
    const locked=site>0&&!c.plots[site-1].stamps.includes("达标");
    if(locked)return '<p>先交付'+esc(data.sites[site-1].name)+'，即可开放这块地。</p>'+btn("plot-"+(site-1),"查看前一份合同")+
      (r?.phase==="play"?'<div class="sky-contract-actions">'+districtWorkAction(r,{site})+'</div>':'');
    const light=p.height&&!p.light?'<label>窗灯 <select data-light><option value="amber">琥珀金</option><option value="aqua">薄荷绿</option><option value="rose">玫瑰粉</option></select></label>'+btn("light","安装 · 200 金币",c.coins<200):'';
    return '<p>'+(p.height?'已封顶 '+p.height+' 层'+(district?' · '+contribution(site,district.originalWindows[site]):''):'空地 · '+s.minimum+' 层可封顶，'+s.target+' 层交付')+'</p>'+
      (r?.phase==="play"?"":levelPicker(site))+
      '<div class="sky-contract-actions">'+(p.height?btn("inspect-"+site,"逐层近看"):'')+
      (r?.phase==="play"?districtWorkAction(r,{site}):leaderPicker()+btn("start",(p.height?'重建':'开工')+" · "+ticket(),!data.unlocked||data.balance<data.fee,true))+'</div>'+
      '<details><summary>合同与施工章</summary><p>'+constructionRule+s.minimum+' 层可封顶，'+s.target+' 层达标。质量章要求损伤不超过 '+s.quality+'，技巧章要求'+goals[site]+'。</p><p>'+levelRules(site)+'</p>'+
      (p.stamps.length?'<p>施工章 · '+p.stamps.map(esc).join(' · ')+'</p>':'')+
      (district?'<p>原街优先保留更高的楼，同高保留亮窗更多的楼。楼更高、亮窗更少时人口可能减少。</p>':'')+light+'</details>';
  }
  const altitude=mm=>(mm/1000).toLocaleString("zh-CN",{maximumFractionDigits:3});
  function voyage(){
    const c=data.city,stations=data.voyageStations,s=stations[stationIndex],trip=c.voyage;
    const active=trip?.phase==="play",here=trip?.station===stationIndex?trip:null;
    const owned=!!c.badges[s.id],canDock=here?.phase==="play" && here.control;
    const modules=here?.modules??(owned?8:0),start=stationIndex?stations[stationIndex-1].mm:828000;
    const scale=here?.scaleMm??(owned?s.mm:start);
    const sky=!!s.drift,groupSize=data.mountains.length;
    const completed=stations.filter(m=>c.badges[m.id]).length;
    const peaks=stations.map((m,i)=>{
      const done=!!c.badges[m.id],open=i===0 || !!c.badges[stations[i-1].id];
      const status=done?"已交付":!open?"未开放":trip?.station===i&&active?"对接中":"可启航";
      return '<button type="button" data-sky="station-'+i+'" aria-pressed="'+(i===stationIndex)+'" '+(!open||(active&&i!==trip.station)?'disabled':'')+'><strong>'+m.name+'</strong><small>'+status+'</small></button>';
    });
    const routes=[peaks.slice(0,groupSize),peaks.slice(groupSize)].map((items,i)=>
      '<details class="sky-chapter" '+(Number(sky)===i?'open':'')+'><summary>'+(i?"天空航线":"山峰航线")+
      '</summary><nav class="sky-route" aria-label="'+(i?"天空":"山峰")+'站点">'+items.join("")+'</nav></details>').join("");
    let action;
    if(canDock)action=btn("dock","对接"+(sky?skyAirModules:skyObservationModules)[modules]+" · "+(modules+1)+"/8",false,true);
    else if(here?.phase==="play")action=btn("voyage-resume","接续对接 · 免费",false,true);
    else{
      action=btn("voyage-start",(here?.phase==="failed"?"重试本航段":owned?"重玩本航段":"开工对接")+" · "+ticket(),
        active||!data.unlocked||data.balance<data.fee,!owned);
      if(owned && stationIndex+1<stations.length)action+=btn("station-"+(stationIndex+1),"前往"+stations[stationIndex+1].name,false,true);
    }
    const marks={PERFECT:"正中锁定",GREAT:"精准锁定",GOOD:"模块已锁定",BAD:"偏位锁定",MISS:"错过接驳口"};
    const feedback=here?.phase==="delivered"?"观测站已交付 · "+s.id+"「"+s.title+"」":here?.phase==="failed"?"三次错过接驳口，本次航段结束。":
      here?.mark?marks[here.mark]:!canDock && !data.unlocked?"完成本年级今日每日练习后可开工。":
      !canDock && data.balance<data.fee?"本航段开工需要 "+ticket()+"。":sky?"留意气流预告，点按对接将模块送入空中平台。":"让吊舱下方的指针对准青色接驳区，再点按对接。";
    const windLabel=v=>(v>0?"向右 → ":"向左 ← ")+Math.abs(v)+"% 舱宽";
    const forecast=canDock && sky?'<div class="sky-air-forecast"><strong>本钩气流　'+windLabel(here.drift)+'</strong><span>'+
      (here.drift>0?"向左":"向右")+'预留偏移，让金色落点进入青色接驳区。</span>'+
      (here.nextDrift!=null && modules<7?'<small>观测舱预报 · 下一钩'+windLabel(here.nextDrift)+'</small>':'')+'</div>':"";
    const lastContact=sky && here?.contact?' · 上钩落点'+(here.contact.offset<0?'向左 ':'向右 ')+Math.round(Math.abs(here.contact.offset)*100)+'% 舱宽':"";
    return '<div class="sky-head"><div><small>科幻航图 · '+(sky?'天空阶段':'山峰阶段')+'</small><h2>'+(sky?'空中观测平台':'山顶观测站')+'</h2></div>'+clockBadge()+'</div>'+
      routes+
      '<section class="sky-voyage-panel"><div class="sky-head"><div><small>从'+(stationIndex?stations[stationIndex-1].name:"屋顶平台")+'出发</small><h3>'+s.name+'</h3></div><strong>海拔 '+altitude(s.mm)+' 米</strong></div>'+forecast+
      '<canvas class="sky-voyage-scene" data-sky="'+(canDock?'dock':'panorama')+'" aria-label="'+s.name+'观测站与缆索接驳口"></canvas>'+
      '<div class="sky-hud"><strong>已对接 '+modules+' / 8</strong><span>线路等效尺度 '+altitude(scale)+' 米</span>'+
      (here?'<span>失误 '+here.misses+' / 3</span>':'')+'</div><p class="sky-feedback" role="status">'+feedback+lastContact+(here?.phase==="delivered" && s.id==="H24"?" · 已解锁气流观测舱外观":"")+'</p><div class="sky-actions">'+action+'</div></section>'+
      '<div class="sky-actions">'+(c.run?.phase==="play"?resumeButton(c.run):"")+btn("town","返回摩天大楼")+btn("album","成就图鉴")+'</div>'+
      '<small>已交付 '+completed+' / '+stations.length+' 站'+(c.run?.site===3?' · 地面楼高 '+c.run.floors.length*3+' 米 · 入住 '+c.run.residents+' 人':'')+'</small>';
  }
  function drawVoyage(){
    const canvas=root.querySelector(".sky-voyage-scene"),trip=data.city.voyage;
    if(!canvas)return;
    const here=trip?.station===stationIndex?trip:null,s=data.voyageStations[stationIndex];
    const moving=here?.phase==="play" && here.control;
    let elapsed=voyageTick,last=performance.now();
    function draw(now){
      if(!canvas.isConnected)return;
      if(moving && !busy && !document.hidden)elapsed+=Math.min(100,now-last)*.06;
      last=now;voyageTick=Math.floor(elapsed);
      skyVoyageFrame(canvas,stationIndex,here?.modules??(data.city.badges[s.id]?8:0),sceneMs,
        moving?skyVoyageReleaseOffset(here,s,voyageTick):null,null,here?.drift,here?.nextDrift);
      if(moving)frame=requestAnimationFrame(draw);
    }
    draw(last);
    if(!moving){
      observer=new ResizeObserver(()=>draw(performance.now()));observer.observe(canvas);
    }
  }
  function heightPhoto(id,season){
    const views=data.city.badges[id].views,photo=views[season];
    return photo.shared?data.city.badges[photo.shared].views[season]:photo;
  }
  function album(){
    const c=data.city,p=c.points;
    // General crane skills and the first four skyline photos are earned in either mode.
    const ids=Object.keys(data.catalog).filter(i=>mode==="tower"
      ? i.startsWith("A")||i.startsWith("H")||i==="C09"||(i.startsWith("B")&&!["B03","B04"].includes(i))
      : i!=="B08"&&(!i.startsWith("H")||Number(i.slice(1))<=4));
    const items=ids.filter(i=>filter==="全部"||(filter==="人口"?i.startsWith("P"):filter==="已得"?c.badges[i]:filter==="隐藏"?hints[i]:!c.badges[i]));
    const pins=c.pins.filter(i=>ids.includes(i)),filters=["全部","已得","可挑战",...(mode==="district"?["人口"]:[]),"隐藏"];
    return nav()+'<h2>'+(mode==="tower"?"大楼":"街区")+'成就图鉴</h2><p>'+ids.filter(i=>c.badges[i]).length+' / '+ids.length+' 项 · 共享图鉴点 '+p+'</p>'+
      '<p>置顶展位 · '+(pins.map(i=>data.catalog[i][0]).join("、")||"本页暂无置顶")+(c.pins.length>pins.length?' · 其他玩法已占 '+(c.pins.length-pins.length)+' / 3 席':'')+'</p>'+
      (mode==="district"&&p>=30?'<div class="sky-exhibit">双剪影展位　住宅 '+c.plots[0].height*3+' m　｜　观景楼 '+c.plots[2].height*3+' m</div>':'')+
      (mode==="district"&&p>=100?'<div class="sky-exhibit">街区纪念墙　'+c.plots.map((v,i)=>data.sites[i].name+" "+v.height+"F").join("　")+'</div>':'')+
      (mode==="tower"&&p>=300?'<div class="sky-exhibit">航图相框　✧　'+c.towerPeak+' m　✧</div>':'')+
      '<div class="sky-nav">'+filters.map(f=>btn("filter-"+f,f,filter===f)).join("")+'</div><div class="sky-album">'+items.map(i=>{
        const b=c.badges[i],hidden=hints[i]&&!b,selected=focusBadge===i;
        return '<article class="'+(b?"sky-earned":"")+'">'+btn("badge-"+i,(b?"◆ ":"◇ ")+(hidden?"隐藏成就":data.catalog[i][0]))+'<small>'+(b?(b.value===25?"金章":b.value===10?"银章":"铜章")+" · ":"")+esc(hidden?hints[i]:data.catalog[i][1])+'</small>'+
          (selected && b && b.station==null && /^H\d{2}$/.test(i) && !b.views?'<p>下次抵达这一高度时，可收录本季风景。</p>':"")+
          (selected&&b?.views?Object.keys(b.views).map(season=>{
            const photo=heightPhoto(i,season);return '<figure class="sky-view-card"><canvas data-sky-photo="'+i+'" data-season="'+season+'" aria-label="'+esc(data.catalog[i][0]+' '+sceneLabel(photo.ms))+'"></canvas><figcaption>'+sceneLabel(photo.ms)+' · '+(photo.height??photo.floors.length)*3+' 米'+(photo.height===200?' · 双城合影':'')+'</figcaption></figure>'}).join(""):"")+
          (selected&&b?.station!=null?'<canvas class="sky-mountain-photo" data-peak="'+b.station+'" aria-label="'+data.voyageStations[b.station].name+'观测站"></canvas>':"")+
          (selected&&b?'<p>'+(b.population!=null?'首次记录时 '+b.population+' 位居民'+(b.stars?' · 最高 '+b.stars+' 星':''):b.station!=null?data.voyageStations[b.station].name+' · '+b.modules+' 个模块 · 海拔 '+altitude(b.scaleMm)+' 米（游戏等效 '+Math.ceil(b.scaleMm/3000)+' 层）':siteInfo(b.site).name+' · '+b.height+' m')+' · '+new Date(b.at*1000).toLocaleDateString()+' · +'+b.value+' 图鉴点</p>'+btn("pin-"+i,c.pins.includes(i)?"取消置顶":"置顶",!c.pins.includes(i)&&c.pins.length>=3):"")+'</article>';
      }).join("")+'</div>';
  }
  function seamName(i){return i?'第 '+i+' 层顶接缝':'地基接缝';}
  function landingSide(x,places=1){
    if(x===0)return "正中";
    const percent=Number((Math.abs(x)*100).toFixed(places));
    return (x<0?"左":"右")+(percent?" "+percent:"偏不足 0.1")+"%";
  }
  function safeLandingLabel([lo,hi],label="安全落点"){
    if(lo>hi)return "这次没有能保住三层的落点";
    if(lo===hi)return label+" · "+landingSide(lo,7);
    // Round into the safe band so both displayed targets survive at contact.
    const lower=Math.ceil(Math.round(lo*1e9)/1e6)/1000;
    const upper=Math.floor(Math.round(hi*1e9)/1e6)/1000;
    if(lower===upper)return label+" · "+landingSide(lower);
    return label+" · "+landingSide(lower<upper?lower:lo,7)+" 至 "+landingSide(lower<upper?upper:hi,7);
  }
  function engineeringNote(run,previous,target){
    if(run.tutorial || run.phase!=="play")return "";
    const notes=[],installed=previous?.card,pending=run.nextCard;
    if(engineeringEffect[installed] && previous.mark!=="MISS" && !previous.collapsed && run.floors.at(-1)?.card===installed){
      const count=run[installed],full=count>=2;
      if(full && run.floors.filter(floor=>floor.card===installed).length>2){
        notes.push(types[installed]+"已落稳 · 效果已满");
      }else{
        const label=types[installed]+" "+count+"/2"+(full?"（已满）":"");
        notes.push(label+" · 本钩起"+engineeringEffect[installed]);
      }
    }
    if(engineeringEffect[pending]){
      let label="本钩自动挂载"+types[pending];
      if(run[pending]>=2)label+=" · 效果已满";
      else if(run.floors.length+1<target)label+=" · 落稳后"+engineeringEffect[pending];
      notes.push(label);
    }
    return notes.join(" · ");
  }
  function work(){
    const r=data.city.run,s=siteInfo(r.site),n=r.floors.length,landmark=r.site===3,t=roofTarget(r);
    const center=r.balance?.center||0,percent=Math.round(Math.abs(center)*100);
    const balanceLabel=percent?'重心偏'+(center>0?'右 ':'左 ')+percent+'% 楼宽':'重心居中';
    const previous=r.log.at(-1),milestone=[3,30,48,72].find(m=>m>n*3);
    const milestoneNote=recordNotice?'<p class="sky-milestone" role="status">◆ '+esc(recordNotice)+'</p>':"";
    let nextGoal="";
    if(landmark && n>=60){
      const nextFloor=Math.min(...data.landmarks.filter(m=>m.floor>n).map(m=>m.floor));
      const names=data.landmarks.filter(m=>m.floor===nextFloor).map(m=>m.name);
      nextGoal=names.length?"下一地标 · "+names.join("、")+" · 还差 "+(nextFloor-n)+" 层":"已越过世界天际线 · 继续向上建造";
    }
    const occupancyNote=landmark && n>0 && n%10===0
      ?"最近十层入住 "+r.floors.slice(-10).reduce((sum,f)=>sum+2*skyFloorLamps(f),0)+"/80 人":"";
    const heightNote=nextGoal || (landmark?"已建 "+n+" 层":milestone?"距 "+milestone+" 米还差 "+(milestone-n*3)+" 米":"已达 72 米");
    const wind=r.balance?.wind,landing=r.balance??r.practiceLanding;
    const weather=wind?(wind>0?"向右 → ":"向左 ← ")+Math.abs(wind)+" m/s":r.strong&&n<35?"第 36 层起强风":r.site===1&&n>=6?"持续右风 → 8 m/s":r.site===2&&[9,15,21].includes(n+1)?"阵风 "+(n===14?"←":"→")+" 12 m/s":r.site===2&&[8,14,20].includes(n+1)?"下一层起阵风":r.site===1&&n===5?"下一层起持续右风":"静风";
    const advice=r.tutorial&&n===3?"练习完成，点封顶亮灯":r.tutorial&&n===0?"吊物已对准地基，点一下放楼层":landing?safeLandingLabel(landing.safe):weather;
    const partNote=engineeringNote(r,previous,t);
    const showLevel=challenges()&&!r.tutorial;
    const windText=w=>w?(w>0?"→ ":"← ")+Math.abs(w)+" m/s":"静风";
    const nextWind=r.balance?.nextWind;
    const windLine=nextWind==null?weather:"本层 "+windText(wind)+(n+1<t?" · 下层 "+windText(nextWind):"");
    const profile=showLevel?'<strong>'+levelName(r)+'</strong><span>单层 ±'+Math.round((landing?.limit??.50)*100)+'%</span><span>周期 '+(landing?.period??s.period).toFixed(2)+' 秒</span>':"";
    const focusButton=runLevel(r)==="classic"?"":'<button type="button" data-sky="focus" aria-pressed="'+focusActive+'" title="本钩减速至 60%，松钩时扣一次" '+
      (paused||!canFocus(r)||focusActive?'disabled':'')+'>'+(focusActive?"专注中":"专注 ×"+r.focusLeft)+'</button>';
    const firstHint=r.balance?.suspension?"看准吊物的摆向，提前点按工地或按空格松钩。":"点按工地或按空格放下楼层。";
    return '<div class="sky-head sky-work-head"><div><h2 data-sky-context>'+(landmark?'摩天大楼':'街区经营 · '+esc(runName(r)))+'</h2>'+
      '<div class="sky-work-meta">'+(!landmark&&r.leader?'<small>'+esc((partners.find(p=>p.id===r.leader)?.name||"伙伴")+"领班")+'</small>':"")+clockBadge()+'</div></div>'+
      '<div class="sky-work-nav">'+btn("pause",paused?"继续施工":"暂停")+btn("town",landmark?"暂存并回大楼":"暂存并回街区图")+'</div></div>'+
      '<div class="sky-hud"><strong>'+(landmark?'第 '+(n+1)+' 层待吊装':n+' / '+t+' 层')+'</strong>'+profile+
      '<span class="sky-work-wind">'+windLine+'</span>'+
      (r.tutorial?'<span>教学可重试</span>':'<span>损失 '+r.lostFloors+'/3 层</span>')+'<span>'+(r.damage>=80?'损伤预警 ':'损伤 ')+r.damage+'</span></div>'+
      '<canvas class="sky-stage" tabindex="0" aria-label="吊装工地。点按或按空格放楼层"></canvas>'+
      '<div class="sky-readout"><div><strong>'+advice+'</strong><span>'+[partNote,occupancyNote,heightNote].filter(Boolean).join(' · ')+'</span></div>'+
      '<div class="sky-drop-controls">'+focusButton+btn("drop",n+1===t?"吊装屋顶层":"放楼层",paused||n>=t,true)+'</div></div>'+
      '<div class="sky-work-panel"><p class="sky-feedback" role="status">'+(previous?.collapsed?seamName(previous.support)+'断开 · 垮塌 '+previous.collapsed+' 层':previous?'上钩 '+(previous.steadied?(landmark?"稳楼 · 入住 6 人":"稳楼 · 60 金币"):marks[previous.mark])+(previous.offset===0?"":' · '+landingSide(previous.offset))+' · 连击 '+r.combo:firstHint)+'</p>'+
      (landing?.zone?'<small>'+safeLandingLabel(landing.zone,"稳楼机会")+'，可减轻摇摆，按精准结算。</small>':'')+
      '<small>楼高 '+n*3+' m'+(landmark?' · 入住 '+(r.residents??0)+' 人':'')+(r.balance?' · '+balanceLabel:'')+
      (r.balance?.top!=null?' · 楼顶'+(Math.abs(r.balance.top)<.005?'居中':(r.balance.top>0?'右偏 ':'左偏 ')+Math.abs(r.balance.top).toFixed(2)+' 楼宽'):'')+'</small>'+
      starProgress(r)+milestoneNote+'<div class="sky-actions">'+
      (landmark && data.voyageOpen?btn("launch","屋顶启航 · 科幻航图"):"")+
      (landmark?"":btn("seal",r.tutorial?"封顶亮灯":"按 "+n+" 层封顶 · 本楼 "+r.floors.reduce((sum,f)=>sum+skyFloorLamps(f),0)+" 扇亮窗 / "+r.coins+" 金币",n<(r.tutorial?3:s.minimum)))+
      (paused?btn("leave",r.log.length?(landmark?"结束本次挑战":r.tutorial?"结束教学":"放弃本局"):r.tutorial||r.inherited?"取消免费开工":"取消开工，退回已付积分")+duelAudio.controls(true):"")+'</div></div>';
  }
  function result(){
    const r=data.city.run,c=data.city;
    if(r.site===3){
      const title=r.stageEnd?'旧地标工地记录':r.reason==="stop"?"累计损失 "+r.lostFloors+" 层 · 挑战结束":r.reason==="cancel"?"已取消挑战":"挑战已结束";
      let streak=0,longest=0;
      for(const drop of r.log){
        streak=drop.mark==="PERFECT"&&!drop.collapsed?streak+1:0;
        longest=Math.max(longest,streak);
      }
      const end=r.log.at(-1),fee=c.landmark?0:data.fee;
      const advice=r.reason!=="stop"?"":end?.collapsed?seamName(end.support)+"断开。下次留意安全落点，抵消前两层的偏移。":end?.mark==="MISS"?"末钩落点 · "+landingSide(end.offset)+"，超过本层容差。":"";
      return nav()+'<h2>'+title+'</h2>'+starProgress(r)+'<dl class="sky-tower-score"><div><dt>楼高</dt><dd>'+r.floors.length*3+' 米 <small>'+r.floors.length+' 层</small></dd></div>'+
        '<div><dt>本楼入住</dt><dd>'+(r.residents??0)+' 人</dd></div><div><dt>正中最长连击</dt><dd>'+longest+' 钩</dd></div><div><dt>累计损失</dt><dd>'+r.lostFloors+' 层</dd></div></dl>'+(advice?'<p>'+advice+'</p>':'')+
        '<p>历史最高 '+c.towerPeak+' 米'+(r.earned?.length?' · 新成就 '+r.earned.map(i=>esc(data.catalog[i][0])).join("、"):'')+'</p>'+
        (r.payout&&r.legacyPayout?'<p>旧局施工结余 '+r.payout+' 金币已结清。</p>':'')+btn("tower-start","再挑战 · 同风况 · "+(fee?fee+" 学习积分":"免费"),!data.unlocked||data.balance<fee,true);
    }
    const most=r.log.filter(e=>e.mark!=="MISS"&&!e.collapsed).sort((a,b)=>Math.abs(b.offset)-Math.abs(a.offset))[0];
    const saved=r.lot?findLot(r.lot):null;
    const developed=r.reason==="target"||r.reason==="early";
    const growth=district&&typeof r.populationGain==="number"?'<p class="sky-city-settlement">全城现有 '+district.population+' 位居民 · 本次'+populationChange(r.populationGain)+'</p>':'';
    return nav()+'<h2>'+({target:"合同达标",early:"封顶亮灯",stop:"工程停工",cancel:"已取消开工",abandon:"本次施工已结束"}[r.reason])+'</h2>'+starProgress(r)+plaquePanel()+
      (r.lot?'<h3>'+esc(runName(r))+'</h3>'+(saved?lotPreview(saved)+'<p>地块现存 '+saved.height+' 层 · '+contribution(saved.site,saved.windows)+'</p>':'')+
        (developed&&r.improvedLot===false?'<p>本次交付已结算金币，地块保留此前更优的楼体。</p>':''):street())+growth+
      '<p>'+r.floors.length+' 层 · '+r.floors.length*3+' 米 · 本次到账 '+r.payout+' 金币</p>'+
      (r.tutorial?"":'<p>累计损失 '+r.lostFloors+' 层</p>')+
      (!r.tutorial&&!r.lot&&developed&&district?'<p>原街区现存楼体 · '+contribution(r.site,district.originalWindows[r.site])+'</p>':'')+
      (r.stamps?'<p>施工章　'+r.stamps.join(" · ")+'</p>':'')+(most?'<p>最偏的一次落座　'+(most.offset>=0?"向右":"向左")+' '+(Math.abs(most.offset)*100).toFixed(1)+'% 楼宽</p>':'')+
      (r.earned.length?'<p>新成就　'+r.earned.map(i=>data.catalog[i][0]).join(" · ")+'</p>':'')+
      (r.lot?btn("lot-"+r.lot,"返回 "+r.lot+" 号地",false,true):btn("town","查看街区",false,true))+'<p>街区余额 '+c.coins+' 金币</p>';
  }
  function animate(){
    const canvas=root.querySelector(".sky-stage");
    if(!canvas || !root.isConnected)return;
    let elapsed=displayTick;last=performance.now();
    function paint(){
      const run=data.city.run;
      const view=skyMotionAt(step,displayTick,release);
      skyConstruction(canvas,run,view,run.nextCard,displayTick,release,transition,roofTarget(run),sceneMs,data.landmarks);
    }
    if(paused){
      observer=new ResizeObserver(()=>{if(canvas.isConnected&&!busy)paint();});
      observer.observe(canvas);
    }
    function draw(now){
      if(!canvas.isConnected)return;
      if(document.hidden || now-last>1500){if(!release&&!paused){paused=true;render();return;}}
      // Focus changes only pre-release playback. Flight and the host use normal ticks.
      if(!release && !paused && !busy)elapsed+=(now-last)*.06*(focusActive?.6:1);
      if(release)elapsed=release.tick+Math.max(0,now-release.started)*.06;
      if(transition && !paused)transition.age+=Math.max(0,now-last);
      last=now;displayTick=Math.min(release?release.contactTick:3600,Math.max(0,elapsed));
      tick=Math.floor(displayTick);
      // Contact follows the same fixed-step simulation as the host. Start the
      // visual on time even if the authoritative receipt is still in transit.
      if(release && tick===release.contactTick){
        if(!release.impact){
          const offset=skyLandingOffset(data.city.run,release,step(tick));
          const landing=data.city.run.balance??data.city.run.practiceLanding;
          const mark=Math.abs(offset)>(landing?.limit??.6)?"MISS":["","BAD","GOOD","GREAT","PERFECT"][skyLampCount(offset)];
          const zone=data.city.run.balance?.zone;
          const safe=landing?.safe;
          const unsafe=safe && (offset<safe[0] || offset>safe[1]);
          release.impact={offset,mark,unsafe,steadied:zone && offset>=zone[0] && offset<=zone[1],reduced:matchMedia("(prefers-reduced-motion: reduce)").matches};
        }
        const impact=release.impact,age=Math.max(0,now-release.contactTime);
        const duration=impact.mark==="MISS"?(impact.reduced?240:820):
          impact.reduced?150:impact.mark==="PERFECT" && data.city.run.floors.length+1===roofTarget(data.city.run)?920:270;
        skyImpactTime(impact,age,duration);
      }
      if(transition && transition.age>920)transition=null;
      paint();
      if(tick===3600&&!paused&&!release){paused=true;render();return;}
      if(!paused || release)frame=requestAnimationFrame(draw);
    }
    draw(last);
  }
  function render(){
    const openRoof=root.querySelector(".sky-rooftop[open]")?.dataset.rooftop;
    cancelAnimationFrame(frame);
    observer?.disconnect();observer=null;
    if(view==="work"&&!data?.city.run?.control)view=homeView();
    const fromView=root.dataset.skyView,wasLoading=root.dataset.loading==="true";
    root.dataset.loading=String(!data&&!!mode&&view!=="compatibility");
    root.dataset.skyMode=mode;
    root.dataset.skyView=view;
    root.dataset.playing=String((view==="work"&&!paused) ||
      (view==="voyage"&&data?.city.voyage?.control&&data.city.voyage?.phase==="play"));
    if(view==="compatibility"){
      root.innerHTML=btn("modes","‹ 切换玩法")+'<div class="sky-host-notice" role="alert"><h2 tabindex="-1">'+esc(compatibility)+'</h2><p>'+
        (compatibility==="家庭主机需要更新"?'请更新并重启家庭主机的数学习径服务，再读取这份存档。':'请重新读取当前玩法的存档，确认后再开工。')+'</p>'+
        (error?'<p>'+esc(error)+'</p>':'')+btn("refresh","重新读取进度",false,true)+'</div>';
      (fromView===view?root.querySelector('[data-sky="refresh"]'):root.querySelector("h2")).focus({preventScroll:true});return;
    }
    if(!data&&mode){
      root.innerHTML=btn("modes","‹ 切换玩法")+(error?banner():'<p role="status">正在读取'+(mode==="tower"?'大楼':'街区')+'…</p>');return;
    }
    const markup=(error?banner():"")+({modes,tower,town,album,work,result,inspect,voyage}[view])();
    const stage=view==="work"&&root.querySelector(".sky-stage:not(.sky-detail)");
    const hadWorkFocus=stage && root.contains(document.activeElement);
    if(stage){
      const template=document.createElement("template");template.innerHTML=markup;
      const marker=template.content.querySelector(".sky-stage");
      while(stage.previousSibling)stage.previousSibling.remove();
      while(stage.nextSibling)stage.nextSibling.remove();
      while(marker.previousSibling)stage.before(template.content.firstChild);
      while(marker.nextSibling)stage.after(template.content.lastChild);
    }else root.innerHTML=markup;
    const canvases=root.querySelectorAll(".sky-street,.sky-detail,[data-sky-photo],[data-peak],[data-lot-preview],[data-city-map],[data-door-art],[data-tower-art]");
    if(canvases.length){
      const paint=canvas=>{
        if(!canvas.isConnected||!canvas.clientWidth)return;
        if(canvas.dataset.doorArt==="district"){
          const plots=[6,9,4].map((height,site)=>({id:"sample-"+site,site,height,state:"built",light:"amber",
            floors:Array.from({length:height},()=>({card:"normal",offset:0}))}));
          skyDistrictMap(canvas,{area:"original",plots,sceneMs:32000});
        }else if(canvas.dataset.doorArt==="tower"||canvas.hasAttribute("data-tower-art"))paintTower(canvas,!!canvas.dataset.doorArt);
        else if(canvas.hasAttribute("data-city-map"))paintCityMap(canvas);
        else if(canvas.dataset.lotPreview){
          const p=findLot(Number(canvas.dataset.lotPreview));
          if(p)skyStreet(canvas,[p],p.sealMs??sceneMs);
        }else if(canvas.matches(".sky-detail"))drawDetail();
        else if(canvas.dataset.peak!=null){
          const i=Number(canvas.dataset.peak),b=data.city.badges[data.voyageStations[i].id];
          skyVoyageFrame(canvas,i,8,b.sceneMs);
        }else if(canvas.dataset.skyPhoto){
          const photo=heightPhoto(canvas.dataset.skyPhoto,canvas.dataset.season);
          const W=canvas.clientWidth,H=canvas.clientHeight,ctx=skyCanvas(canvas,W,H);
          const floors=photo.floors??photo.offsets.map(offset=>({offset:offset/1000,card:"normal"}));
          const n=floors.length,high=!!photo.height;
          skySceneBackground(ctx,W,H,0,n,photo.ms,data.landmarks,high);
          const scale=high?H*.68/(n*.32):Math.min(W*.30,H/(n*.32+1));
          const pose={x:W*(high?.49:.32),y:high?H*.865:H-scale*.27,w:scale};
          skyBuilding(ctx,pose,floors,skyFloorOffsets(floors),0,photo.site,n,"work");
        }else skyStreet(canvas,skyStreetPlots(data.city),sceneMs);
      };
      observer=new ResizeObserver(entries=>entries.forEach(entry=>paint(entry.target)));
      for(const canvas of canvases){
        if(canvas.matches(".sky-street") && arrivalSky!==null){
          skyStreet(canvas,skyStreetPlots(data.city),arrivalSky);arrivalSky=null;
        }else paint(canvas);
        observer.observe(canvas);
      }
    }
    const roof=root.querySelector(".sky-rooftop");
    if(roof&&openRoof===roof.dataset.rooftop)roof.open=true;
    const target=plaqueTarget(), plaque=namedPlot(target)?.identity;
    if(plaque?.autoName&&!triedNames.has(placeKey(target)))queueMicrotask(()=>{
      if(root.isConnected&&placeKey(plaqueTarget())===placeKey(target)&&!triedNames.has(placeKey(target)))changePlaque(target);
    });
    if(view==="voyage")drawVoyage();
    if(view==="work"){
      step=skyStepper(data.city.run,siteInfo(data.city.run.site).period);release=null;
      animate();
      if(!stage || (hadWorkFocus && document.activeElement===document.body))root.querySelector(".sky-stage").focus({preventScroll:true});
      if(fromView!=="work")window.scrollTo(0,0);
    }else if((wasLoading||fromView&&fromView!==view)&&view!=="inspect"){
      const heading=root.querySelector("h2");
      if(heading){heading.tabIndex=-1;heading.focus();}
    }
  }
  function drop(){
    const r=data.city.run;
    if(busy||paused||release||(r.tutorial&&r.floors.length===3))return;
    const m=skyMotionAt(step,tick),started=performance.now();
    release={tick,view:skyMotionAt(step,displayTick),fraction:displayTick-tick,hook:m.hook,trolley:m.trolley,velocity:m.velocity,windDrift:m.windDrift,
      started,contactTick:tick+r.dropTicks,contactTime:started+r.dropTicks*1000/60};
    send("skyDrop",{ticks:tick,...(focusActive&&canFocus(r)?{focus:true}:{})},"work");
  }
  function openMapPanel(cmd){
    if(mode!=="district"||!district||!data)return;
    if(retry&&buyQuote&&cmd!=="map-buy"){
      buyQuote=null;retry=null;error="";
      send("skyDistrict",{},"town").then(()=>{if(!error&&root.isConnected&&view==="town")openMapPanel(cmd);});
      return;
    }
    if((cmd.startsWith("plot-")||cmd==="map-lesson")&&district.segment!==0){
      mapPanel="";
      send("skyDistrict",{segment:0},"town").then(()=>{
        if(!error&&root.isConnected&&view==="town"&&district?.segment===0)openMapPanel(cmd);
      });return;
    }
    if(cmd.startsWith("plot-"))site=Number(cmd.slice(5));
    if(cmd.startsWith("lot-")){
      const id=Number(cmd.slice(4));
      if(!findLot(id)){
        mapPanel="";
        send("skyDistrict",{focusLot:id},"town").then(()=>{
          if(!error&&root.isConnected&&view==="town"&&findLot(id))openMapPanel(cmd);
        });return;
      }
      selectedLot=id;
    }
    view="town";
    if(mapPanel!=="map-buy"||cmd!=="map-buy")buyQuote=null;
    mapPanel=cmd;render();
    const panel=root.querySelector(".sky-map-panel"),target=cmd==="map-find"?panel?.querySelector("input"):panel?.querySelector("h3");
    target?.focus({preventScroll:true});
    if(panel&&panel.getBoundingClientRect().top>innerHeight-100)panel.scrollIntoView({block:"nearest"});
  }
  function locateWork(){
    const r=data.city.run;
    if(mode!=="district"||r?.phase!=="play")return;
    openMapPanel(r.tutorial?"map-lesson":r.lot?"lot-"+r.lot:"plot-"+r.site);
  }
  function closeMapPanel(){
    const trigger=mapPanel;
    const restore=()=>{
      const control=root.querySelector('[data-sky="'+CSS.escape(trigger)+'"]')||root.querySelector('[data-sky="find-sale"],[data-sky="resume"]');
      if(!control)return;
      control.focus({preventScroll:true});
      const rect=control.getBoundingClientRect(),nav=document.getElementById("mobile-nav");
      const bottom=nav?.clientHeight?Math.min(innerHeight,nav.getBoundingClientRect().top):innerHeight;
      if(rect.top<0||rect.bottom>bottom)control.scrollIntoView({block:"nearest"});
    };
    if(retry&&buyQuote){
      mapPanel="";buyQuote=null;retry=null;error="";send("skyDistrict",{},"town").then(restore);
      return;
    }
    mapPanel="";buyQuote=null;render();
    restore();
  }
  function hitMap(e){
    const rect=e.target.getBoundingClientRect();
    return skyDistrictHit(mapSpots,e.clientX-rect.left,e.clientY-rect.top);
  }
  root.onpointermove=e=>{
    if(e.pointerType==="mouse"&&e.target.matches("[data-city-map]"))e.target.style.cursor=hitMap(e)?"pointer":"default";
  };
  root.addEventListener("keydown",e=>{
    if(view==="town"&&mapPanel&&e.key==="Escape"&&!busy){e.preventDefault();closeMapPanel();return;}
    if(view!=="work" || e.repeat)return;
    if(e.code==="Space"&&e.target.matches("canvas")){e.preventDefault();drop();}
    if(e.key==="Escape"&&!busy){paused=!paused;render();}
  });
  root.oninput=e=>{
    if(e.target.matches("[data-name-input]")&&nameEditor){nameEditor.value=e.target.value;return;}
    if(!busy && view==="inspect" && e.target.matches("[data-level]")){level=Number(e.target.value);drawDetail();}
    if(view==="town" && e.target.matches("[data-find-lot][aria-invalid]")){
      e.target.removeAttribute("aria-invalid");
      root.querySelector("[data-lot-find-note]").textContent="可查地号 1 至 "+district.totalLots;
    }
  };
  root.onsubmit=e=>{
    if(e.target.matches("[data-name-form]")){
      e.preventDefault(); const t=plaqueTarget();
      if(t&&nameEditor?.key===placeKey(t))changePlaque(t,true);
      return;
    }
    if(!e.target.matches(".sky-lot-find"))return;
    e.preventDefault();
    if(busy||view!=="town")return;
    const input=e.target.querySelector("[data-find-lot]"),value=input.value.trim().normalize("NFKC"),id=Number(value);
    if(!/^\d+$/.test(value)||!Number.isSafeInteger(id)||id<1||id>district.totalLots){
      input.setAttribute("aria-invalid","true");input.focus();
      e.target.querySelector("[data-lot-find-note]").textContent="请输入 1 至 "+district.totalLots+" 之间的整数地号。";
      return;
    }
    selectedLot=id;buyQuote=null;recordNotice="";
    send("skyDistrict",{focusLot:id},"town").then(()=>{
      if(!error&&root.isConnected)root.querySelector(".sky-map-panel h3")?.focus();
    });
  };
  root.onchange=e=>{
    if(!busy && view==="town" && e.target.matches("[data-buy-site]")){
      buySite=Number(e.target.value);
      root.querySelector(".sky-lot-forecast").textContent=landEstimate(buySite);
      paintCityMap(root.querySelector("[data-city-map]"));
    }
  };
  root.onclick=e=>{
    if(e.target.closest('[data-park="home"]')){rememberMode("");return;}
    const cmd=e.target.matches("[data-city-map]")?hitMap(e):e.target.closest("[data-sky]")?.dataset.sky;
    if(busy&&!(cmd==="modes"&&!data))return;
    if(view==="work"&&(e.target.matches(".sky-stage")||cmd==="drop")){drop();return;}
    if(!cmd)return;
    if(cmd.startsWith("difficulty-") && challenges()){
      const value=cmd.slice("difficulty-".length),note=root.querySelector("[data-level-site]");
      if(!note||!Object.keys(levels).includes(value))return;
      difficulty=value;
      for(const button of root.querySelectorAll(".sky-levels button"))button.setAttribute("aria-pressed",String(button.dataset.sky===cmd));
      note.textContent=levelNote(Number(note.dataset.levelSite),difficulty);
      return;
    }
    if(cmd==="focus" && view==="work" && !paused && !release && canFocus(data.city.run)){
      focusActive=true;
      const button=e.target.closest("button");
      button.setAttribute("aria-pressed","true");button.textContent="专注中";button.disabled=true;
      root.querySelector(".sky-stage").focus({preventScroll:true});
      return;
    }
    if(cmd==="edit-name"||cmd==="cancel-name"||cmd==="ai-name"){
      const t=plaqueTarget(), id=namedPlot(t)?.identity;
      if(!id)return;
      if(cmd==="ai-name"){changePlaque(t);return;}
      nameNotice="";
      nameEditor=cmd==="edit-name"?{key:placeKey(t),value:id.name,version:id.version}:null;
      render();root.querySelector("[data-name-input]")?.select();return;
    }
    nameNotice="";nameEditor=null;
    if(cmd==="modes"){chooseMode("");root.querySelector('[data-sky="mode-district"]')?.focus();return;}
    if(view==="modes"&&(cmd==="mode-tower"||cmd==="mode-district")){chooseMode(cmd.slice(5));return;}
    if(["resume","teach","start","tower-start","start-lot"].includes(cmd))duelAudio.unlock();
    if(cmd==="retry"&&retry){retry();return;}
    if(cmd==="refresh"){
      error="";retry=null;buyQuote=null;
      if(view==="town"&&district)send("skyDistrict",{},"town");
      else send("skyStatus",{},homeView());
      return;
    }
    if(!data)return;
    const r=data.city.run;
    if(cmd==="locate-work"){locateWork();return;}
    if(cmd==="close-panel"){closeMapPanel();return;}
    if(["map-find","map-rank","map-census","map-buy"].includes(cmd)){openMapPanel(cmd);return;}
    if(cmd==="find-sale"||cmd==="lots-next"||cmd==="lots-prev"){
      recordNotice="";buyQuote=null;mapPanel="";
      const change=cmd==="lots-next"?1:cmd==="lots-prev"?-1:0;
      send("skyDistrict",change?{segment:Math.max(0,district.segment+change)}:{focusSale:true},"town").then(()=>{
        if(view!=="town"||error||!root.isConnected)return;
        if(change)(root.querySelector('[data-sky="'+cmd+'"]:enabled')||root.querySelector("[data-map-id]"))?.focus();
        else openMapPanel("map-buy");
      });return;
    }
    if(cmd==="buy-lot"&&district?.open){
      buyQuote={lot:district.nextLot,site:buySite,cost:district.nextCost};
      recordNotice="";render();root.querySelector('[data-sky="cancel-buy"]').focus();return;
    }
    if(cmd==="cancel-buy"){
      buyQuote=null;render();root.querySelector('[data-sky="buy-lot"]').focus();return;
    }
    if(cmd==="confirm-buy"&&buyQuote){
      const quote=buyQuote;
      send("skyBuyLot",quote,"town").then(()=>{
        if(!error&&root.isConnected)root.querySelector('[data-sky="lot-'+quote.lot+'"]')?.focus();
      });return;
    }
    if(cmd.startsWith("lot-")||cmd.startsWith("plot-")){openMapPanel(cmd);return;}
    if(cmd==="inspect-lot"){
      inspectExpansion=true;level=0;view="inspect";render();root.querySelector("[data-level]").focus({preventScroll:true});return;
    }
    if(cmd==="start-lot"){
      const p=findLot(selectedLot);
      if(p)send("skyStart",{site:p.site,lot:p.lot,fee:data.fee,difficulty:nextLevel(),
        leader:root.querySelector("[data-leader]")?.value||""},"work");
      return;
    }
    const trip=data.city.voyage;
    const voyageFields={tripId:trip?.id,tripVersion:trip?.version};
    if(cmd==="launch" || cmd==="voyage-resume"){
      if(trip?.phase==="play")send("skyVoyageResume",voyageFields,"voyage");
      else{
        const next=data.voyageStations.findIndex(s=>!data.city.badges[s.id]);
        stationIndex=trip?.phase==="failed"?trip.station:next<0?data.voyageStations.length-1:next;
        recordNotice="";view="voyage";render();
      }
      return;
    }
    if(cmd.startsWith("station-")){stationIndex=Number(cmd.slice(8));view="voyage";render();return;}
    if(cmd==="voyage-start"){send("skyVoyageStart",{...voyageFields,station:stationIndex,fee:data.fee},"voyage");return;}
    if(cmd==="dock" && trip?.phase==="play" && trip.control){
      send("skyVoyageDock",{...voyageFields,ticks:voyageTick},"voyage");return;
    }
    if(cmd==="town"||cmd==="album"){
      recordNotice="";mapPanel="";
      if(cmd==="town"&&view==="work"&&mode==="district"&&!retry){
        paused=true;locateWork();return;
      }
      if(cmd==="town"&&view==="result"&&mode==="district"&&!r.tutorial&&!retry){
        openMapPanel(r.lot?"lot-"+r.lot:"plot-"+r.site);return;
      }
      const dest=cmd==="town"?homeView():"album";
      if(retry){buyQuote=null;retry=null;error="";send("skyStatus",{},dest);}
      else {buyQuote=null;view=dest;render();}
      return;
    }
    if(cmd==="receipt"){
      if(r.lot&&district&&!findLot(r.lot))send("skyDistrict",{focusLot:r.lot},"result");
      else {view="result";render();}
      return;
    }
    if(cmd.startsWith("inspect-")){
      inspectExpansion=false;lotIndex=Number(cmd.slice(8));level=0;view="inspect";render();root.querySelector("[data-level]").focus({preventScroll:true});return;
    }
    if(cmd==="higher"||cmd==="lower"){level+=cmd==="higher"?1:-1;drawDetail();return;}
    if(cmd==="replay"){replay();return;}
    if(cmd==="resume"){
      if(r?.phase==="play"&&e.target.closest("[data-project-id]")?.dataset.projectId===r.id)send("skyResume",{},"work");
      else send("skyStatus",{},homeView());
      return;
    }
    if(cmd==="tower-start"){
      const anchor=data.city.landmark;
      const wind=root.querySelector("[data-tower-wind]")?.value||(view==="result"?(r.strong?"strong":r.windSpeed):0);
      const level=anchor?"classic":view==="result"?runLevel(r):nextLevel();
      send("skyStart",{site:3,fee:anchor?0:data.fee,difficulty:level,strong:wind==="strong",windSpeed:wind==="strong"?0:Number(wind||0)},"work");return;
    }
    if(cmd==="teach"||cmd==="start"){send("skyStart",{site:cmd==="teach"?0:site,tutorial:cmd==="teach",difficulty:cmd==="teach"?"classic":nextLevel(),fee:cmd==="teach"?0:data.fee,leader:root.querySelector("[data-leader]")?.value||""},"work");return;}
    if(cmd==="pause"){if(tick>=3600){send("skyResume",{},"work");return;}paused=!paused;render();return;}
    if(cmd==="seal"){send("skySeal",{},"result");return;}
    if(cmd==="leave"){if(!r.log.length||confirm(r.site===3?"结束本局并结算楼高和入住人数？":r.tutorial?"结束这次吊装教学？":"放弃"+runName(r)+"并领取一半暂存金币？"))send("skyLeave",{},"result");return;}
    if(cmd==="light"){send("skyLight",{site,color:root.querySelector("[data-light]").value});return;}
    if(cmd.startsWith("filter-")){filter=cmd.slice(7);render();return;}
    if(cmd.startsWith("badge-")){focusBadge=cmd.slice(6);render();return;}
    if(cmd.startsWith("pin-"))send("skyPin",{badge:cmd.slice(4)});
  };
  let saved="";
  try{if(modeStorageKey)saved=sessionStorage.getItem(modeStorageKey);}catch{}
  chooseMode(saved==="district"||saved==="tower"?saved:"");
  return dispose;
}
