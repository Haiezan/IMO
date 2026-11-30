/* Horizontal measurements use one floor width. The host recomputes contact from the release tick. */
function skylineWind(site, floor, age, strong=false) {
  if(site===3 && strong && floor>=36 && floor<=40)return 15;
  if (site===1 && floor>=7) return 8*Math.min(1,age/120);
  const peak={9:12,15:-12,21:12}[floor];
  return site===2 && peak && age<60 ? peak*Math.sin(Math.PI*age/60) : 0;
}

function skyStepper(run, period) {
  const n=run.floors.length, mass=1+Math.min(n,40)/20;
  const balance=run.balance;
  const phaseStart=balance && (balance.phaseStart??(run.clock*balance.phaseStep+(balance.phase0??run.seed*Math.PI/180)));
  const k=balance?.stiffness??(40/mass*(1+.30*run.brace)*(1-.35*run.damage/100));
  const c=2*(balance?.dampingRatio??(.025+.025*run.damper))*Math.sqrt(k*mass);
  let x=run.x, v=run.v, tick=0;
  return function(t) {
    if(t<tick){x=run.x;v=run.v;tick=0;}
    while(tick<t){
      tick++;
      const w=balance?.wind??skylineWind(run.site,n+1,run.age+tick,run.strong);
      let force=.025*w*Math.abs(w);
      if(balance){
        const phase=phaseStart+tick*balance.phaseStep;
        force+=balance.bias+balance.swing*Math.sin(phase);
      }
      v+=(force-c*v-k*x)/(60*mass);
      x+=v/60;
    }
    const speed=2*Math.PI/period, angle=(run.clock+t)*speed/60+run.seed*Math.PI/180;
    const amp=run.tutorial?(n ? .35 : 0):.65;
    const s=Math.sin(angle),ds=speed*Math.cos(angle);
    let hook=amp*s,velocity=amp*ds;
    if(balance?.travel!=null){
      const delta=balance.trolleyGoal-balance.trolleyStart,limit=balance.trolleySpeed*t/60;
      const station=balance.trolleyStart+Math.sign(delta)*Math.min(limit,Math.abs(delta));
      const travelSpeed=Math.abs(delta)>limit?Math.sign(delta)*balance.trolleySpeed:0;
      const extension=balance.travel-amp;
      hook+=station+extension*s**3;
      velocity+=travelSpeed+3*extension*s*s*ds;
    }
    return {x,hook,velocity};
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
function skyPreferredSupply(site,available){
  const preferred=site===2?"damper":"brace";
  return available.includes(preferred)?preferred:available[0];
}
function skyStreet(canvas,plots,ms=0) {
  const W=canvas.clientWidth,H=174,ctx=skyCanvas(canvas,W,H);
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

function mountSkyline(box, partners, request) {
  box.innerHTML='<section class="sky-game" aria-label="摩天之城"></section>';
  const root=box.firstElementChild, client=uniqueId(), esc=escapeHtml;
  let data,view="town",site=0,card="normal",paused=false,busy=false,frame=0,tick=0;
  let release=null,step=null,last=0,retry=null,filter="全部",focusBadge="",error="";
  let stationIndex=0,voyageTick=0;
  let transition=null,lotIndex=0,level=0,observer=null;
  let sceneMs=0,sceneLoaded=false,clockBusy=false,lastBeat=0,lastPaint=0,lastFrame=performance.now();
  let clockFrame=0, detached=false;
  let recordNotice="",holdSky=false,arrivalSky=null;
  const sceneLabel=ms=>{const s=skySceneTime(ms);return skySeasons[s.season]+"季 · "+s.phase;};
  const clockBadge=()=>'<small data-sky-time>'+sceneLabel(arrivalSky??sceneMs)+'</small>';
  function syncClock(){
    if(!sceneLoaded || clockBusy)return;
    clockBusy=true;
    request({op:"skyClock",sceneMs:Math.floor(sceneMs)}).then(r=>{
      if(!busy)sceneMs=Math.max(sceneMs,r.sceneMs??0);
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
        if(view==="inspect")drawDetail();
      }
    }
    lastFrame=now;clockFrame=requestAnimationFrame(sceneFrame);
  }
  function dispose(){
    if(detached)return;
    detached=true;cancelAnimationFrame(frame);cancelAnimationFrame(clockFrame);observer?.disconnect();
    document.removeEventListener("visibilitychange",visibility);window.removeEventListener("pagehide",syncClock);syncClock();
  }
  clockFrame=requestAnimationFrame(sceneFrame);
  const types={normal:"普通层",brace:"加强层",damper:"减震层"};
  const cardHelp={brace:"持续侧风时，楼顶偏移更小",damper:"阵风过后，楼顶更快停稳"};
  const marks={PERFECT:"正中",GREAT:"精准",GOOD:"接稳",BAD:"偏载",MISS:"掉落"};
  const winds=["全程静风","第 7 层起持续右风 8 m/s","第 9、15、21 层阵风 12 m/s"];
  const goals=["至少 3 次正中","起风前装好加强层","阵风前已有减震层，阵风层达到精准"];
  const hints={A03:"让两条中心线几乎重合。",A09:"两次落空后也有翻盘的机会。",A11:"在中线两侧连续精准落座。",C08:"有时收工需要勇气。",C10:"停工之后，再超越自己。"};
  const btn=(cmd,title,disabled=false,primary=false)=>'<button type="button" class="'+(primary?"sky-primary":"outline")+'" data-sky="'+cmd+'" '+(disabled?'disabled':'')+'>'+esc(title)+'</button>';
  const nav=()=>'<div class="sky-nav"><button class="outline" data-park="home">‹ 游戏乐园</button>'+btn("town","街区")+btn("album","成就图鉴")+'</div>';
  const currency=()=>data.city.coins+" 金币 · "+data.balance+" 学习积分";
  const siteInfo=i=>i===3?(data.towerSite||data.landmarkSite):data.sites[i];
  const roofTarget=r=>r.site===3?Infinity:r.tutorial?3:data.sites[r.site].target;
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
    const remaining=350-(performance.now()-release.started);
    if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));
    if(!canvas.isConnected || document.hidden)return;
    cancelAnimationFrame(frame);
    const contactTick=release.tick+21,motion=step(contactTick);
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    if(entry.collapsed){
      root.querySelector(".sky-feedback").textContent=seamName(entry.support)+"断开，顶部 "+entry.collapsed+" 层垮塌";
      duelAudio.cue("hit");
      const duration=reduced?300:950;
      await playSequence(canvas,duration,elapsed=>skyCollapseFrame(canvas,run,entry,motion.x,elapsed/duration,reduced,roofTarget(run),sceneMs,data.landmarks));
      return null;
    }
    const duration=entry.mark==="MISS"?(reduced?240:820):finalFloor&&entry.mark==="PERFECT"&&!reduced?920:150;
    const started=release.started+350,already=Math.max(0,performance.now()-started);
    const impact=release.impact={mark:entry.mark,offset:entry.offset,steadied:entry.steadied,reduced,progress:0};
    duelAudio.cue(cue);
    root.querySelector(".sky-feedback").textContent=entry.steadied?"稳楼！余摆减轻，入住 6 人。":entry.mark==="PERFECT"?"完美安装！":
      entry.mark==="MISS"?"没接住，楼层掉落":marks[entry.mark]+" · 楼层已落座";
    await playSequence(canvas,Math.max(0,duration-already),elapsed=>{
      impact.progress=Math.min(1,(already+elapsed)/duration);
      impact.ribbonProgress=reduced?impact.progress:Math.min(1,(already+elapsed)/920);
      skyConstruction(canvas,run,motion,card,contactTick,release,transition,roofTarget(run),sceneMs,data.landmarks);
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
  async function send(op,extra={},next=view,lessonCamera=null) {
    if(busy)return;
    busy=true;error="";const r=data?.city.run;
    const payload={op,client,id:r?.id,version:r?.version,token:uniqueId(),sceneMs:Math.floor(sceneMs),...extra};
    async function attempt(){
      busy=true;
      holdSky=op==="skySeal" || (op==="skyDrop" && r && r.floors.length+1===roofTarget(r));
      let finishLesson=false;
      try{
        let result=await request(payload);
        if(!root.isConnected)return;
        sceneMs=Math.max(sceneMs,result.city.sceneMs??0);
        sceneLoaded=true;lastFrame=performance.now();
        const run=result.city.run;
        if(op==="skyDrop"){
          recordNotice="";
          const n=run.floors.length,names=result.landmarks.filter(m=>result.captured.includes(m.id)).map(m=>m.name);
          if(names.length)recordNotice=(names.length>1?"双城合影 · ":"")+names.join("、")+" · "+n*3+" 米 · 已收入风景图鉴";
          else if(result.captured.length)recordNotice=result.catalog[result.captured[0]][0]+" · 已收入风景图鉴";
          if(result.voyageOpen && !data.voyageOpen)recordNotice+=(recordNotice?" · ":"")+"屋顶启航已永久开放";
        }else if(["skyStart","skyResume","skyStatus"].includes(op))recordNotice="";
        let gift=null;
        const active=next==="work"&&run?.phase==="play"&&run.control;
        if(active && run.offer.length)gift=skyPreferredSupply(run.site,run.offer);
        const supply=gift?request({op:"skySupply",client,id:run.id,version:run.version,
          token:"supply-"+run.id+"-"+run.version,kind:gift,slot:Math.max(0,run.inv.indexOf(gift))}):result;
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
        const [ack,animation]=await Promise.allSettled([supply,landing]);
        if(ack.status==="rejected")throw ack.reason;
        if(animation.status==="rejected")throw animation.reason;
        result=ack.value;
        if(!root.isConnected)return;
        transition=null;
        if(active && landing && !matchMedia("(prefers-reduced-motion: reduce)").matches){
          transition={from:skyFloorOffsets(r.floors),rig:r.balance,started:performance.now(),ribbons:animation.value};
        }
        const settled=result.city.run;
        const sealed=(op==="skyDrop" || op==="skySeal") && settled?.id===r?.id && settled?.phase==="done" &&
          (settled.reason==="target" || settled.reason==="early");
        if(sealed){
          const tip=op==="skySeal" && !lessonCamera && step?step(tick).x:settled.x;
          await playSeal(lessonCamera||r,settled,tip,result.city.plots[settled.site].light);
          arrivalSky=settled.sealMs??sceneMs;
          if(!root.isConnected)return;
        }
        if(op==="skyVoyageStart" || op==="skyVoyageResume" || op==="skyVoyageDock"){
          stationIndex=result.city.voyage.station;voyageTick=0;
        }
        data=result; view=sealed?"town":next; error="";retry=null;
        if(view==="work" && settled?.phase==="done")view="result";
        finishLesson=op==="skyDrop" && settled?.tutorial && settled.phase==="play" && settled.floors.length===3 && settled.control;
        if(view==="work"){
          tick=0;card=gift||skyPreferredSupply(settled.site,settled.inv)||"normal";paused=false;
        }
      }catch(err){error=err.message;retry=attempt;paused=true;release=null;}
      finally{
        busy=false;holdSky=false;
        if(root.isConnected && finishLesson)await send("skySeal",{},"result",r);
        else if(root.isConnected)render();
      }
    }
    await attempt();
  }
  const lotName=i=>data.sites[i]?.name||"教学样楼";
  function street(){
    const plots=skyStreetPlots(data.city);
    return '<div class="sky-street-view"><canvas class="sky-street" aria-label="我的街区建筑"></canvas><div class="sky-lots">'+
      plots.map((p,i)=>p.height?'<button type="button" data-sky="inspect-'+i+'" aria-label="近看'+esc(lotName(i))+'"><span>'+esc(lotName(i))+' ›</span></button>':'<span></span>').join("")+'</div></div>';
  }
  function inspect(){
    const p=skyStreetPlots(data.city)[lotIndex];
    return '<div class="sky-head"><h2>'+esc(lotName(lotIndex))+'</h2>'+btn("town","返回街区")+'</div>'+
      '<div class="sky-hud">'+p.height+' 层 · '+p.height*3+' 米</div><canvas class="sky-stage sky-detail" aria-label="建筑近景"></canvas>'+
      '<p class="sky-feedback" role="status"></p><div class="sky-inspect-tools">'+
      '<label>查看楼层 <input type="range" min="0" max="'+p.height+'" value="'+level+'" step="1" data-level></label>'+
      btn("lower","向下看")+btn("higher","向上看")+btn("replay","重播封顶",false,true)+'</div>';
  }
  function drawDetail(){
    const canvas=root.querySelector(".sky-detail");
    if(!canvas || busy)return;
    const p=skyStreetPlots(data.city)[lotIndex],offsets=skyFloorOffsets(p.floors);
    const W=canvas.clientWidth,H=canvas.clientHeight,w=Math.min(260,W/1.88,H*.78);
    const floor=p.floors[level-1],lamps=floor?skyLampCount(floor.offset):0;
    const floorName=level===p.height?(floor?.card==="normal"?"屋顶层":"屋顶层 · "+types[floor?.card]):types[floor?.card];
    const desc=floor?level+' 层 · '+floorName+' · '+["","偏载","接稳","精准","正中"][lamps]+' · '+lamps+'/4 扇窗亮灯':"三维底座";
    const pose={w,x:W/2-offsets[level]*w,y:level?H*.53+(level-.5)*w*.32:H-w*.40-10};
    const ctx=skyCanvas(canvas,W,H);
    skySceneBackground(ctx,W,H,0,level,sceneMs);skyGround(ctx,W,H,pose);
    skyBuilding(ctx,pose,p.floors,offsets,0,p.site??lotIndex,p.height,p.light,0,true);
    root.querySelector(".sky-feedback").textContent=desc;
    canvas.setAttribute("aria-label",lotName(lotIndex)+"近景，"+desc);
    const slider=root.querySelector("[data-level]");
    slider.value=level;slider.setAttribute("aria-valuetext",desc);
    root.querySelector('[data-sky="lower"]').disabled=level===0;
    root.querySelector('[data-sky="higher"]').disabled=level===p.height;
  }
  async function replay(){
    const p=skyStreetPlots(data.city)[lotIndex];
    busy=true;holdSky=true;
    try{
      const tutorial=lotIndex>=data.sites.length,site=p.site??lotIndex;
      const reason=!tutorial && p.height<data.sites[site].target?"early":"target";
      await playSeal({floors:p.floors.slice(0,-1)},{site,floors:p.floors,tutorial,reason,sealMs:p.sealMs},0,p.light);
    }finally{
      busy=false;holdSky=false;
      if(root.isConnected){render();root.querySelector('[data-sky="replay"]').focus({preventScroll:true});}
    }
  }
  function town(){
    const c=data.city,r=c.run;
    return nav()+'<div class="sky-head"><div><small>征服天际线 · Skyline Odyssey</small><h2>摩天之城</h2></div><strong>'+currency()+'</strong></div>'+clockBadge()+street()+(recordNotice?'<p class="sky-milestone">'+esc(recordNotice)+'</p>':'')+
      (r?.phase==="play"?'<p>'+btn("resume","继续"+(r.tutorial?"教学":siteInfo(r.site).name)+" · 第 "+(r.floors.length+1)+" 层",false,true)+'</p>':'<p>'+btn("teach","三层吊装教学 · 免费",!data.unlocked)+'</p>')+
      (r?.phase==="done"?((r.reason==="target"||r.reason==="early")?
        '<p>'+(r.tutorial?"右侧练习场 · 三层教学样楼":data.sites[r.site].name+'已按 '+r.floors.length+' 层封顶 · 本次到账 '+r.payout+' 金币')+'</p>':"")+btn("receipt","查看上次结算"):"")+
      (!data.unlocked?'<p>完成本年级今日每日练习后即可开工。</p>':'')+
      '<div class="sky-plots">'+data.sites.map((s,i)=>{
        const p=c.plots[i],locked=i>0&&!c.plots[i-1].stamps.includes("达标");
        return '<article><h3>'+s.name+'</h3><p>'+s.target+' 层合同 · '+winds[i]+'</p><p>'+p.height+' 层 · '+p.height*s.capacity+' '+s.unit+'</p><small>'+esc(p.stamps.join(" · ")||"尚无施工章")+'</small><div>'+btn("plot-"+i,locked?"查看地块":"查看合同")+'</div></article>';
      }).join("")+'</div>'+towerPanel()+'<p>最高落座 '+c.peak+' 米 · 最高封顶 '+c.record+' 米 · 图鉴 '+Object.keys(c.badges).length+'/'+Object.keys(data.catalog).length+'</p>';
  }
  function towerPanel(){
    const s=data.towerSite;
    if(!s)return '<p>摩天大楼需要家庭主机加载新版服务。</p>';
    const c=data.city,r=c.run,playing=r?.phase==="play",legacy=c.landmark;
    const fee=legacy?0:data.fee;
    let content;
    if(!s.open)content='<p>完成三层吊装教学，即可开始平风挑战。</p>';
    else if(playing && r.site===3)content='<p>已建 '+r.floors.length+' 层 · 已入住 '+r.residents+' 人 · 累计损失 '+r.lostFloors+' 层</p>';
    else{
      const label=legacy?'接续旧楼 · 从第 '+(legacy.floors.length+1)+' 层开始':r?.site===3?'再挑战一次':'开始挑战';
      content='<p>'+(legacy?'旧楼本次免费接续。':'')+'单层偏差超过 50% 掉一层，最近三层净偏移超过 50% 垮三层。累计损失满 3 层结束。</p>'+
        (s.strongOpen?'<label>风况 <select data-tower-wind><option value="0">无风</option>'+
          [5,10,15].flatMap((speed,i)=>[-1,1].map(dir=>'<option value="'+dir*speed+'">'+['微风','中风','强风'][i]+' '+(dir<0?'向左 ←':'向右 →')+' '+speed+' m/s</option>')).join("")+
          '<option value="strong">第 36～40 层持续右强风</option></select></label> ':'')+
        btn("tower-start",label+(fee?' · '+fee+' 积分':' · 免费'),playing||!data.unlocked||data.balance<fee,true)+
        (playing?'<small>先结束当前施工，再开新局。</small>':'');
    }
    const records=c.towerRecords;
    const pair=v=>v.floors*3+' 米（'+v.floors+' 层） · '+v.residents+' 人';
    const best=records?'<p>最高楼纪录　'+pair(records.floors)+'<br>最多住户纪录　'+pair(records.residents)+'</p>':'';
    return '<section class="sky-landmark"><div><h3>摩天大楼</h3>'+content+best+(data.voyageOpen?btn("launch","屋顶启航 · 科幻航图"):"")+'</div></section>';
  }
  function plot(){
    const c=data.city,s=data.sites[site],p=c.plots[site],r=c.run;
    const locked=site>0&&!c.plots[site-1].stamps.includes("达标");
    return nav()+'<h2>'+s.name+'</h2><p>'+winds[site]+'。达到 '+s.minimum+' 层可提前封顶，'+s.target+' 层达标交付。单层偏差超过 50% 掉一层，最近三层净偏移超过 50% 垮三层，累计损失满 3 层停工。</p><p>质量章 · 损伤不超过 '+s.quality+'　技巧章 · '+goals[site]+'。</p>'+
      (p.height?'<p>街区纪录 '+p.height+' 层 · 工程层 '+(p.floors.map((f,i)=>f.card==="normal"?"":(i+1)+"F "+types[f.card]).filter(Boolean).join("、")||"无")+'</p>':'')+
      (p.height&&!p.light?'<label>窗灯 <select data-light><option value="amber">琥珀金</option><option value="aqua">薄荷绿</option><option value="rose">玫瑰粉</option></select></label>'+btn("light","安装窗灯 · 200 金币",c.coins<200):"")+
      '<div class="sky-form"><label>工地领班 <select data-leader><option value="">普通工人</option>'+partners.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join("")+'</select></label>'+
      (site&&c.stock.length?'<small>开工自动携带'+types[skyPreferredSupply(site,c.stock)]+'</small>':'')+'</div>'+
      (locked?'<p>完成'+data.sites[site-1].name+'后开放。</p>':'')+
      (r?.phase==="play"?btn("resume","返回进行中的工地"):btn("start","确认开工 · "+data.fee+" 积分",locked||!data.unlocked||data.balance<data.fee,true))+'<p>'+currency()+'</p>';
  }
  const altitude=mm=>(mm/1000).toLocaleString("zh-CN",{maximumFractionDigits:3});
  function voyage(){
    const c=data.city,stations=data.voyageStations,s=stations[stationIndex],trip=c.voyage;
    const active=trip?.phase==="play",here=trip?.station===stationIndex?trip:null;
    const owned=!!c.badges[s.id],canDock=here?.phase==="play" && here.control;
    const modules=here?.modules??(owned?8:0),start=stationIndex?stations[stationIndex-1].mm:828000;
    const scale=here?.scaleMm??(owned?s.mm:start);
    const ticket=data.fee?data.fee+" 积分":"免费";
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
      action=btn("voyage-start",(here?.phase==="failed"?"重试本航段":owned?"重玩本航段":"开工对接")+" · "+ticket,
        active||!data.unlocked||data.balance<data.fee,!owned);
      if(owned && stationIndex+1<stations.length)action+=btn("station-"+(stationIndex+1),"前往"+stations[stationIndex+1].name,false,true);
    }
    const marks={PERFECT:"正中锁定",GREAT:"精准锁定",GOOD:"模块已锁定",BAD:"偏位锁定",MISS:"错过接驳口"};
    const feedback=here?.phase==="delivered"?"观测站已交付 · "+s.id+"「"+s.title+"」":here?.phase==="failed"?"三次错过接驳口，本次航段结束。":
      here?.mark?marks[here.mark]:!canDock && !data.unlocked?"完成本年级今日每日练习后可开工。":
      !canDock && data.balance<data.fee?"本航段开工需要 "+data.fee+" 积分。":sky?"留意气流预告，点按对接将模块送入空中平台。":"让吊舱下方的指针对准青色接驳区，再点按对接。";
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
      '<div class="sky-actions">'+(c.run?.site===3 && c.run.phase==="play"?btn("resume","返回摩天大楼 · 第 "+(c.run.floors.length+1)+" 层"):"")+btn("town","返回街区")+btn("album","成就图鉴")+'</div>'+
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
    const c=data.city,ids=Object.keys(data.catalog),p=c.points;
    const items=ids.filter(i=>filter==="全部"||(filter==="已得"?c.badges[i]:filter==="隐藏"?hints[i]:!c.badges[i]));
    return nav()+'<h2>征服天际线</h2><p>'+Object.keys(c.badges).length+' / '+ids.length+' 项 · '+p+' 图鉴点</p>'+
      '<p>置顶展位 · '+(c.pins.map(i=>data.catalog[i][0]).join("、")||"选择已获得的徽章置顶")+'</p>'+
      (p>=30?'<div class="sky-exhibit">双剪影展位　住宅 '+c.plots[0].height*3+' m　｜　观景楼 '+c.plots[2].height*3+' m</div>':'')+
      (p>=100?'<div class="sky-exhibit">街区纪念墙　'+c.plots.map((v,i)=>data.sites[i].name+" "+v.height+"F").join("　")+'</div>':'')+
      (p>=300?'<div class="sky-exhibit">航图相框　✧　'+c.record+' m　✧</div>':'')+
      '<div class="sky-nav">'+["全部","已得","可挑战","隐藏"].map(f=>btn("filter-"+f,f,filter===f)).join("")+'</div><div class="sky-album">'+items.map(i=>{
        const b=c.badges[i],hidden=hints[i]&&!b,selected=focusBadge===i;
        return '<article class="'+(b?"sky-earned":"")+'">'+btn("badge-"+i,(b?"◆ ":"◇ ")+(hidden?"隐藏成就":data.catalog[i][0]))+'<small>'+(b?(b.value===25?"金章":b.value===10?"银章":"铜章")+" · ":"")+esc(hidden?hints[i]:data.catalog[i][1])+'</small>'+
          (selected && b && b.station==null && /^H\d{2}$/.test(i) && !b.views?'<p>下次抵达这一高度时，可收录本季风景。</p>':"")+
          (selected&&b?.views?Object.keys(b.views).map(season=>{
            const photo=heightPhoto(i,season);return '<figure class="sky-view-card"><canvas data-sky-photo="'+i+'" data-season="'+season+'" aria-label="'+esc(data.catalog[i][0]+' '+sceneLabel(photo.ms))+'"></canvas><figcaption>'+sceneLabel(photo.ms)+' · '+(photo.height??photo.floors.length)*3+' 米'+(photo.height===200?' · 双城合影':'')+'</figcaption></figure>'}).join(""):"")+
          (selected&&b?.station!=null?'<canvas class="sky-mountain-photo" data-peak="'+b.station+'" aria-label="'+data.voyageStations[b.station].name+'观测站"></canvas>':"")+
          (selected&&b?'<p>'+(b.station!=null?data.voyageStations[b.station].name+' · '+b.modules+' 个模块 · 海拔 '+altitude(b.scaleMm)+' 米（游戏等效 '+Math.ceil(b.scaleMm/3000)+' 层）':siteInfo(b.site).name+' · '+b.height+' m')+' · '+new Date(b.at*1000).toLocaleDateString()+' · +'+b.value+' 图鉴点</p>'+btn("pin-"+i,c.pins.includes(i)?"取消置顶":"置顶",!c.pins.includes(i)&&c.pins.length>=3):"")+'</article>';
      }).join("")+'</div>';
  }
  function seamName(i){return i?'第 '+i+' 层顶接缝':'地基接缝';}
  function safeLandingLabel([lo,hi]){
    if(lo>hi)return "这次没有能保住三层的落点";
    const edge=x=>x===0?"中线":(x>0?"右":"左")+(Math.abs(x)*100).toLocaleString("zh-CN",{maximumFractionDigits:7})+"%";
    if(lo===hi)return "唯一安全落点 · "+edge(lo);
    // Round into the safe band so both displayed targets survive at contact.
    const lower=Math.ceil(Math.round(lo*1e9)/1e6)/1000;
    const upper=Math.floor(Math.round(hi*1e9)/1e6)/1000;
    return "青色安全区 · "+edge(lower<=upper?lower:lo)+" 至 "+edge(lower<=upper?upper:hi)+" 楼宽";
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
    const advice=r.tutorial&&n===3?"练习完成，点封顶亮灯":r.tutorial&&n===0?"等吊钩对准中线，点一下放楼层":landing?safeLandingLabel(landing.safe):weather;
    return '<div class="sky-head"><div><small>'+esc(r.leader?(partners.find(p=>p.id===r.leader)?.name||"伙伴")+"领班":"普通工人领班")+'</small><h2>'+(r.tutorial?"吊装教学":s.name)+'</h2>'+clockBadge()+'</div>'+btn("pause",paused?"继续施工":"暂停")+'</div>'+
      '<div class="sky-hud"><strong>'+(landmark?'第 '+(n+1)+' 层待吊装':n+' / '+t+' 层')+'</strong><span>'+n*3+' m</span>'+(landmark?'<span>入住 '+(r.residents??0)+' 人</span>':'')+'<span>'+weather+'</span>'+
      (r.balance?'<span>'+balanceLabel+'</span>':'')+
      (r.balance?.top!=null?'<span>楼顶'+(Math.abs(r.balance.top)<.005?'居中':(r.balance.top>0?'右偏 ':'左偏 ')+Math.abs(r.balance.top).toFixed(2)+' 楼宽')+'</span>':'')+
      (r.tutorial?'<span>教学可重试</span>':'<span>已损失 '+r.lostFloors+' 层 · 满 3 层结束</span>')+'<span>'+(r.damage>=80?'损伤预警 ':'损伤 ')+r.damage+'</span></div>'+
      '<canvas class="sky-stage" tabindex="0" aria-label="吊装工地。点按或按空格放楼层"></canvas><div class="sky-readout"><strong>'+advice+'</strong><span>'+[occupancyNote,heightNote].filter(Boolean).join(' · ')+'</span></div>'+
      '<p class="sky-feedback" role="status">'+(previous?.collapsed?seamName(previous.support)+'断开 · 垮塌 '+previous.collapsed+' 层':previous?(previous.steadied?"稳楼 · 入住 6 人":marks[previous.mark])+' · '+(previous.offset>=0?"右":"左")+'偏 '+(Math.abs(previous.offset)*100).toFixed(1)+'% 楼宽 · 连击 '+r.combo:"对准屋顶中线，点按工地或按空格放下楼层。")+'</p>'+
      milestoneNote+
      '<div class="sky-actions">'+btn("drop",n+1===roofTarget(r)?"吊装屋顶层":card==="normal"?"放楼层":"放"+types[card],paused||!!r.offer.length||n>=t,true)+
      (landmark && data.voyageOpen?btn("launch","屋顶启航 · 科幻航图"):"")+
      (card==="normal"?"":'<span>工程补给已挂钩 · '+(landmark?(card==='brace'?'减小摆动中心偏移':'减小楼顶摆幅'):cardHelp[card])+'</span>')+'</div>'+
      '<div class="sky-actions">'+(landmark?"":btn("seal",r.tutorial?"封顶亮灯":"按 "+n+" 层封顶 · "+n*s.capacity+" "+s.unit+" / "+r.coins+" 金币",n<(r.tutorial?3:s.minimum)))+
      (paused?btn("town","暂存并回街区")+btn("leave",r.log.length?"放弃本局":"取消开工并退票")+duelAudio.controls(true):"")+'</div>';
  }
  function result(){
    const r=data.city.run,c=data.city;
    if(r.site===3){
      const title=r.stageEnd?'旧地标工地记录':r.reason==="stop"?"累计损失 "+r.lostFloors+" 层 · 挑战结束":r.reason==="cancel"?"已取消挑战":"挑战已结束";
      return nav()+'<h2>'+title+'</h2><dl class="sky-tower-score"><div><dt>楼高</dt><dd>'+r.floors.length*3+' 米 <small>'+r.floors.length+' 层</small></dd></div>'+
        '<div><dt>入住人数</dt><dd>'+(r.residents??0)+' 人</dd></div><div><dt>累计损失</dt><dd>'+r.lostFloors+' 层</dd></div></dl>'+(r.payout?'<p>本次到账 '+r.payout+' 金币</p>':'')+towerPanel();
    }
    const most=r.log.filter(e=>e.mark!=="MISS"&&!e.collapsed).sort((a,b)=>Math.abs(b.offset)-Math.abs(a.offset))[0];
    return nav()+'<h2>'+({target:"合同达标",early:"封顶亮灯",stop:"工程停工",cancel:"已取消开工",abandon:"本次施工已结束"}[r.reason])+'</h2>'+street()+'<p>'+r.floors.length+' 层 · '+r.floors.length*3+' 米 · 本次到账 '+r.payout+' 金币</p>'+
      (r.tutorial?"":'<p>累计损失 '+r.lostFloors+' 层 · 剩余容量 '+r.floors.length*data.sites[r.site].capacity+' '+data.sites[r.site].unit+'</p>')+
      (r.stamps?'<p>施工章　'+r.stamps.join(" · ")+'</p>':'')+(most?'<p>最偏的一次落座　'+(most.offset>=0?"向右":"向左")+' '+(Math.abs(most.offset)*100).toFixed(1)+'% 楼宽</p>':'')+
      (r.earned.length?'<p>新成就　'+r.earned.map(i=>data.catalog[i][0]).join(" · ")+'</p>':'')+
      btn("town","查看街区",false,true)+'<p>街区余额 '+c.coins+' 金币</p>';
  }
  function animate(){
    const canvas=root.querySelector(".sky-stage");
    if(!canvas || !root.isConnected)return;
    let elapsed=tick;last=performance.now();
    function draw(now){
      if(!canvas.isConnected)return;
      if(document.hidden || now-last>1500){if(!release&&!paused){paused=true;render();return;}}
      if(!release && !paused && !busy && !data.city.run.offer.length)elapsed+=Math.min(now-last,100)*.06;
      if(release)elapsed=release.tick+Math.max(0,now-release.started)*.06;
      last=now;tick=Math.min(release?release.tick+21:3600,Math.floor(elapsed));
      // Contact follows the same fixed-step simulation as the host. Start the
      // visual on time even if the authoritative receipt is still in transit.
      if(release && tick===release.tick+21){
        if(!release.impact){
          const roof=(data.city.run.balance?.top??0)+step(tick).x;
          const offset=Number((release.hook+.07*release.velocity-roof).toFixed(9));
          const landing=data.city.run.balance??data.city.run.practiceLanding;
          const mark=Math.abs(offset)>(landing?.limit??.6)?"MISS":["","BAD","GOOD","GREAT","PERFECT"][skyLampCount(offset)];
          const zone=data.city.run.balance?.zone;
          const safe=landing?.safe;
          const unsafe=safe && (offset<safe[0] || offset>safe[1]);
          release.impact={offset,mark,unsafe,steadied:zone && offset>=zone[0] && offset<=zone[1],reduced:matchMedia("(prefers-reduced-motion: reduce)").matches};
        }
        const impact=release.impact,age=Math.max(0,now-release.started-350);
        impact.progress=Math.min(1,age/(impact.mark==="MISS"?(impact.reduced?240:820):150));
        impact.ribbonProgress=impact.reduced?impact.progress:Math.min(1,age/920);
      }
      if(transition && now-transition.started>920)transition=null;
      const run=data.city.run;
      skyConstruction(canvas,run,step(tick),card,tick,release,transition,roofTarget(run),sceneMs,data.landmarks);
      if(tick===3600&&!paused&&!release){paused=true;render();return;}
      if(!paused || release)frame=requestAnimationFrame(draw);
    }
    draw(last);
  }
  function render(){
    cancelAnimationFrame(frame);
    observer?.disconnect();observer=null;
    if(!data){root.innerHTML=error?banner():"读取街区…";return;}
    if(view==="work"&&!data.city.run?.control)view="town";
    root.dataset.playing=String((view==="work"&&!paused) ||
      (view==="voyage"&&data.city.voyage?.control&&data.city.voyage?.phase==="play"));
    const markup=(error?banner():"")+({town,plot,album,work,result,inspect,voyage}[view]||town)();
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
    const canvases=root.querySelectorAll(".sky-street,.sky-detail,[data-sky-photo],[data-peak]");
    if(canvases.length){
      const paint=canvas=>{
        if(canvas.matches(".sky-detail"))drawDetail();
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
    if(view==="voyage")drawVoyage();
    if(view==="work"){
      step=skyStepper(data.city.run,siteInfo(data.city.run.site).period);release=null;
      animate();
      if(!stage || (hadWorkFocus && document.activeElement===document.body))root.querySelector(".sky-stage").focus({preventScroll:true});
    }
  }
  function drop(){
    const r=data.city.run;
    if(busy||paused||release||r.offer.length||(r.tutorial&&r.floors.length===3))return;
    const m=step(tick);release={tick,hook:m.hook,velocity:m.velocity,started:performance.now()};
    send("skyDrop",{ticks:tick,card},"work");
  }
  root.addEventListener("keydown",e=>{
    if(view!=="work" || e.repeat)return;
    if(e.code==="Space"&&e.target.matches("canvas")){e.preventDefault();drop();}
    if(e.key==="Escape"&&!busy){paused=!paused;render();}
  });
  root.oninput=e=>{
    if(!busy && view==="inspect" && e.target.matches("[data-level]")){level=Number(e.target.value);drawDetail();}
  };
  root.onclick=e=>{
    const cmd=e.target.closest("[data-sky]")?.dataset.sky;
    if(busy)return;
    if(view==="work"&&(e.target.matches(".sky-stage")||cmd==="drop")){drop();return;}
    if(!cmd)return;
    if(["resume","teach","start","tower-start"].includes(cmd))duelAudio.unlock();
    if(cmd==="retry"&&retry){retry();return;}
    if(cmd==="refresh"){error="";retry=null;send("skyStatus",{},"town");return;}
    const r=data.city.run;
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
    if(cmd==="town"||cmd==="album"){recordNotice="";view=cmd;render();return;}
    if(cmd==="receipt"){view="result";render();return;}
    if(cmd.startsWith("inspect-")){
      lotIndex=Number(cmd.slice(8));level=0;view="inspect";render();root.querySelector("[data-level]").focus({preventScroll:true});return;
    }
    if(cmd==="higher"||cmd==="lower"){level+=cmd==="higher"?1:-1;drawDetail();return;}
    if(cmd==="replay"){replay();return;}
    if(cmd.startsWith("plot-")){site=Number(cmd.slice(5));view="plot";render();return;}
    if(cmd==="resume"){send("skyResume",{},"work");return;}
    if(cmd==="tower-start"){
      const anchor=data.city.landmark;
      const carry=anchor?null:skyPreferredSupply(3,data.city.stock)||null;
      const wind=root.querySelector("[data-tower-wind]")?.value||"0";
      send("skyStart",{site:3,fee:anchor?0:data.fee,carry,strong:wind==="strong",windSpeed:wind==="strong"?0:Number(wind)},"work");return;
    }
    if(cmd==="teach"||cmd==="start"){send("skyStart",{site:cmd==="teach"?0:site,tutorial:cmd==="teach",fee:cmd==="teach"?0:data.fee,carry:cmd==="start"&&site?skyPreferredSupply(site,data.city.stock)||null:null,leader:root.querySelector("[data-leader]")?.value||""},"work");return;}
    if(cmd==="pause"){if(tick>=3600){send("skyResume",{},"work");return;}paused=!paused;render();return;}
    if(cmd==="seal"){send("skySeal",{},"result");return;}
    if(cmd==="leave"){if(!r.log.length||confirm(r.site===3?"结束本局并结算楼高和入住人数？":"放弃本次施工并领取一半暂存金币？"))send("skyLeave",{},"result");return;}
    if(cmd==="light"){send("skyLight",{site,color:root.querySelector("[data-light]").value});return;}
    if(cmd.startsWith("filter-")){filter=cmd.slice(7);render();return;}
    if(cmd.startsWith("badge-")){focusBadge=cmd.slice(6);render();return;}
    if(cmd.startsWith("pin-"))send("skyPin",{badge:cmd.slice(4)});
  };
  send("skyStatus",{},"town");
  return dispose;
}
