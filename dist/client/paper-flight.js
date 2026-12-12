function flightSound(button, key) {
  let context, output, beat = 0, next = 0;
  let muted = localStorage.getItem(key) === "off";
  const melody = [76,0,79,81,79,76,74,0,72,76,79,0,74,72,69,0];
  function label() {
    button.textContent = muted ? "声音关" : "声音开";
    button.setAttribute("aria-pressed", String(!muted));
  }
  function unlock() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (muted || !Audio) return;
    try {
      if (!context) {
        context = new Audio(); output = context.createGain(); output.connect(context.destination);
      }
      output.gain.value = .5 * duelAudio.volume/100;
      if (context.state === "suspended") context.resume().catch(()=>{});
    } catch {}
  }
  function note(pitch, length, volume, delay=0, wave="sine") {
    if (muted || context?.state !== "running") return;
    const start=context.currentTime+delay, end=start+length;
    const tone=context.createOscillator(), gain=context.createGain();
    tone.type=wave; tone.frequency.value=440*2**((pitch-69)/12);
    gain.gain.setValueAtTime(.0001,start);
    gain.gain.exponentialRampToValueAtTime(volume,start+.012);
    gain.gain.exponentialRampToValueAtTime(.0001,end);
    tone.connect(gain); gain.connect(output);
    tone.onended=()=>{tone.disconnect();gain.disconnect();};
    tone.start(start); tone.stop(end);
  }
  button.onclick=()=>{
    muted=!muted; localStorage.setItem(key,muted?"off":"on");
    if (muted && output) output.gain.value=0;
    else unlock();
    label();
  };
  label();
  return {
    unlock,
    music() {
      if (muted || context?.state !== "running" || context.currentTime < next) return;
      if (melody[beat]) note(melody[beat],.25,.055,0,"triangle");
      if (beat%4===0) note([48,55,53,55][beat/4],.6,.05);
      beat=(beat+1)%melody.length; next=context.currentTime+.29;
    },
    flap(){note(84,.09,.045);},
    score(){note(79,.13,.11);note(86,.18,.10,.08);},
    pickup(){note(88,.1,.11);note(95,.18,.08,.07);},
    record(){[76,81,88].forEach((p,i)=>note(p,.18,.10,i*.08));},
    crash(){note(50,.24,.14,0,"triangle");note(43,.24,.09,.1);},
    revive(){[72,76,79,84].forEach((pitch,i)=>note(pitch,.22,.10,i*.09));},
    close(){if(context && context.state!=="closed") context.close().catch(()=>{});}
  };
}

// One base glider and ten upgrades. Hulls use the same nose and collision envelope.
const paperFleet = [
  ["初折号","#fff6db","#a5c1c6","wind",[[-25,-13],[28,-3],[-10,14],[-13,5]]],
  ["青空号","#e6fbff","#49a9dc","twin",[[-25,-15],[-12,-10],[1,-10],[27,-3],[-9,16],[-18,14],[-12,4]]],
  ["追风号","#ffb565","#de5738","fan",[[-25,-11],[-13,-9],[-20,-18],[28,-3],[-17,16],[-10,5],[-24,9]]],
  ["极光号","#a5f1cd","#8a69ca","ribbon",[[-26,-16],[-9,-9],[-16,-15],[28,-3],[-21,17],[-12,6],[-26,12],[-18,0]]],
  ["星航号","#304e82","#ffc954","dust",[[-26,-10],[-16,-16],[-6,-9],[27,-3],[-3,13],[-15,16],[-12,8],[-25,11],[-18,1]]],
  ["赤焰隼","#ff734e","#8c3144","flame",[[-26,-16],[-6,-12],[7,-6],[23,-7],[29,-2],[14,1],[-15,17],[-11,7],[-25,12],[-17,1]]],
  ["雷光镖","#f6e84d","#4d4e95","bolt",[[-23,-18],[-6,-13],[-11,-7],[28,-4],[1,6],[5,10],[-18,17],[-10,4],[-25,3],[-16,-4]]],
  ["冰晶鳐","#b6f8ff","#4784c4","shards",[[-24,0],[-18,-9],[-5,-19],[10,-8],[27,-3],[12,3],[-3,17],[-16,11],[-12,4]]],
  ["幻月梭","#daaaff","#70549e","rings",[[-26,-13],[-10,-17],[11,-11],[28,-3],[13,6],[-10,15],[-24,12],[-9,4],[-6,-2]]],
  ["翡翠龙翼","#77e5aa","#177d79","scales",[[-26,-16],[-17,-13],[-20,-7],[-7,-12],[3,-9],[12,-12],[11,-6],[28,-3],[14,3],[0,13],[-5,8],[-22,17],[-15,6],[-26,8],[-17,-1]]],
  ["日冕凤凰","#ffd367","#c94465","corona",[[-27,-17],[-13,-12],[-17,-19],[3,-10],[12,-13],[11,-7],[29,-3],[12,2],[-9,18],[-8,9],[-25,17],[-16,6],[-27,10],[-17,0]]]
].map(([name,body,accent,effect,hull],i)=>({name,body,accent,effect,hull,points:i*50}));

function flightStarOffset(seed,gate,gap,version=2){
  if(version===1)return gate>=3 && (gate+seed)%3===0?0:null;
  let word=(seed+Math.imul(gate+1,0x9e3779b9))>>>0;
  word=Math.imul(word^(word>>>16),0x85ebca6b);
  word=Math.imul(word^(word>>>13),0xc2b2ae35);
  word=(word^(word>>>16))>>>0;
  return word%30===0 ? (((word>>>16)%101)-50)*gap/200 : null;
}

function paintPaperPlane(ctx,model,time,flash,night){
  const {body,accent,hull,effect}=model;
  function face(points,color,edge=false){
    ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(...points[0]);
    for(const p of points.slice(1))ctx.lineTo(...p);
    ctx.closePath();ctx.fill();
    if(edge){ctx.strokeStyle="#294653";ctx.lineWidth=1.2;ctx.stroke();}
  }
  function stroke(points,color,width=1.6){
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(...points[0]);
    for(const p of points.slice(1))ctx.lineTo(...p);ctx.stroke();
  }
  const pulse=Math.sin(time*8), drift=(time*23)%36;
  ctx.save();ctx.lineJoin="round";ctx.lineCap="round";
  switch(effect){
    case "wind": break; // Draw the wake in world space.
    case "twin": for(const h of [-9,8])stroke([[-54,h+2],[-36,h],[-22,h]],"#49aece",2);break;
    case "fan": for(const h of [-10,0,10])face([[-18,1],[-49,h+pulse*2],[-32,h*.4]],"#ffae59");break;
    case "ribbon": for(const [h,c] of [[-3,"#7ccfae"],[3,"#ae8add"]]){
      stroke(Array.from({length:12},(_,i)=>[-70+4.7*i,h+Math.sin(i*.55-time*5)*3]),c,2.8);
    }break;
    case "dust": for(let i=0;i<7;i++){const d=(drift+i*7)%39;
      ctx.fillStyle=accent;ctx.fillRect(-24-d,Math.sin(i*4+d*.1)*6,2.3-d/45,2.3-d/45);
    }break;
    case "flame": face([[-16,-5],[-46+pulse*5,-6],[-38,-1],[-62-pulse*4,3],[-36,6],[-17,5]],"#ef6a45");
      face([[-17,-3],[-45+pulse*4,1],[-17,4]],"#ffdf68");break;
    case "bolt": stroke([[-20,0],[-31,-4],[-35,3+pulse*2],[-43,0],[-51,5],[-61,1]],"#6958b1",3);
      stroke([[-20,0],[-31,-4],[-35,3+pulse*2],[-43,0],[-51,5]],"#fff59c",1.4);break;
    case "shards": for(let i=0;i<4;i++){const d=(drift+9*i)%36,h=Math.sin(i*2+d/8)*6;
      face([[-26-d,h],[-22-d,h-3],[-19-d,h],[-23-d,h+2]],"#65bbc9");}break;
    case "rings": for(let i=0;i<3;i++){const d=(drift+i*12)%36;ctx.beginPath();
      ctx.ellipse(-24-d,1,2+d*.05,3+d*.13,.15,0,2*Math.PI);ctx.strokeStyle="#a77dd1";ctx.lineWidth=1.6;ctx.stroke();}break;
    case "scales": for(let i=0;i<5;i++){const d=(drift+7*i)%36,h=5*Math.sin(d/9-time*2);
      stroke([[-21-d,h-3],[-26-d,h],[-21-d,h+3]],i%2?accent:"#74d59d",2);}break;
    case "corona": for(let i=-2;i<=2;i++){const h=i*4;
      face([[-17,h*.4],[-34,h+2],[-56+Math.abs(i)*4+pulse*3,h*1.7],[-35,h-2]],i%2?"#e76761":"#ffc354");}
      break;
  }
  ctx.save();
  ctx.translate(0,1.8);face(hull,"#22455d3d");ctx.restore();
  if(night)stroke([...hull,hull[0]],"#fff7dc",3.5);
  face(hull,body,true);
  ctx.save();ctx.clip();
  if(effect==="wind"){
    face(hull,"#fffdf3");
    face([[-25,-13],[28,-3],[-13,5]],"#fffefa");
    face([[-13,5],[28,-3],[-10,14]],"#55a4bc");
    face([[-10,14],[28,-3],[-7,7]],"#24617a");
    face([[-13,5],[-18,-1],[28,-3]],"#aacdd2");
    face([[-21,-13],[-17,-13],[-9,5],[-12,7]],"#ef6140");
    face([[16,-6],[29,-4],[18,3]],"#ec593c");
    stroke([[-13,5],[27,-3]],"#244c62",1);
  }else{
    face([hull[0],[25,-3],[-12,4]],accent);
    face([[-12,4],[25,-3],[-8,11]],"#fffbdf");
    stroke([[-12,4],[25,-3]],"#52616b",.7);
    if(effect==="dust" || effect==="corona"){
      face([[-3,-7],[0,-10],[3,-7],[0,-4]],"#fff3b0");
    }
  }
  ctx.restore();
  stroke([...hull,hull[0]],"#1e4557",1.35);
  if(flash>0){ctx.globalAlpha=Math.min(1,flash*3);stroke([hull[0],[25,-3]],"#fffde4",2.5);}
  ctx.restore();
}

function mountPaperFlight(box, recordKey, request) {
  // A tab opened before the art modules were added can still have the old loader.
  if(typeof paperCourse==="undefined" || typeof createPaperSky!=="function"){
    box.innerHTML='<button data-park="home">‹ 乐园</button><p>纸翼穿风已更新，刷新页面即可载入新风景。</p>';
    return ()=>{};
  }
  box.innerHTML = `<section class="flight-stage" aria-label="纸翼穿风">
    <canvas tabindex="0" aria-label="纸翼穿风，点击或按空格抬升"></canvas>
    <div class="flight-hud"><button data-park="home">‹ 乐园</button><b class="flight-score" hidden></b><small class="flight-loot" hidden></small><div><button class="flight-sound"></button><button class="flight-pause" hidden>暂停</button></div></div>
    <output class="flight-notice"></output><div class="flight-panel"><h2></h2><p></p><button class="flight-primary"></button><button class="flight-revive" hidden>★ 1 星复活</button><small class="flight-funds" role="status" hidden></small></div></section>
    <section class="flight-dock" aria-label="下局飞行设置">
    <div class="flight-choices">
      <canvas class="flight-sample" width="92" height="220" aria-label="首门造型"></canvas>
      <label>下局机型<select class="flight-model"></select></label>
      <label>飞行风景<select class="flight-scenery"><option value="auto">里程旅行</option></select></label>
      <label>障碍物<select class="flight-obstacle"><option value="auto">随风景变化</option><option value="mix">全部轮换</option></select></label>
      <p class="flight-route"></p>
    </div><canvas class="flight-blueprint" width="96" height="54" aria-label="下一机型剪影"></canvas><small class="flight-progress"></small>
    <p class="flight-personal"></p><details class="flight-achievements"><summary>查看匿名飞行成绩</summary>
    <div class="flight-tabs"><button data-board="grade">同年级成绩</button><button data-board="overall">全部成绩</button></div>
    <p class="flight-standing"></p><ol></ol><button class="flight-more" hidden></button></details></section>`;
  const stage = box.querySelector(".flight-stage"), canvas = stage.querySelector("canvas");
  const ctx = canvas.getContext("2d"), panel = stage.querySelector(".flight-panel");
  const action = panel.querySelector("button"), pause = stage.querySelector(".flight-pause");
  const counter = stage.querySelector(".flight-score"), height = 480, step = 1/120;
  let mode, y, velocity, score, distance, flagTime, crashTime, previousBest, rules;
  let precisionStreak=0, throughCenter=false, starVersion=2;
  let worldWidth = 760, x = 180, last = 0, accumulated = 0, clock = 0;
  let frameId=0, idleTimer=0, detached=false;
  const sound = flightSound(stage.querySelector(".flight-sound"), recordKey+":audio");
  const revive = panel.querySelector(".flight-revive"), funds = panel.querySelector(".flight-funds");
  const home = stage.querySelector("[data-park=home]");
  const dock=box.querySelector(".flight-dock"), picker=dock.querySelector(".flight-model");
  const loot=stage.querySelector(".flight-loot"), notice=stage.querySelector(".flight-notice");
  const checkpointKey=recordKey+":checkpoint";
  const discard=document.createElement("button");discard.type="button";discard.hidden=true;
  discard.textContent="放弃这份存档";panel.append(discard);
  let saved=null, storageFailed=false;
  const models=paperFleet;
  let boards, boardType="grade", expanded=false, run, segment, seed, limit, ticks, flaps, collected;
  let model=0, offset=0, alertUntil=0, spark=null, rankAtStart=null, recordOnly=false;
  const verifiedBest=()=>boards?.overall.mine?.score || 0;
  const midpoint=i=>240+(i>=3 ? wave(i) : Math.trunc(wave(i)*i/6));
  const wave=i=>Math.abs((i*39+seed)%260-130)-65;
  const gap=i=>Math.max(rules.minGap,rules.gap-Math.max(0,i-2)*rules.gapStep);
  const hasStar=i=>collected.size<limit && flightStarOffset(seed,i,1,starVersion)!==null && !collected.has(i);
  const scenePicker=dock.querySelector(".flight-scenery"), gatePicker=dock.querySelector(".flight-obstacle");
  const sample=dock.querySelector(".flight-sample"), routeText=dock.querySelector(".flight-route");
  const lookKey=recordKey+":look";
  const drawPost=paperCourse.createBrush(), drawSky=createPaperSky(ctx,height);
  let nextLook=paperCourse.normalize(), look=nextLook;
  try{nextLook=look=paperCourse.normalize(JSON.parse(localStorage.getItem(lookKey)))}catch{}
  for(const scene of paperCourse.scenes)scenePicker.add(new Option(scene.name,scene.id));
  for(const [key,label] of Object.entries(paperCourse.names))gatePicker.add(new Option(label,key));
  scenePicker.value=nextLook.scenery;gatePicker.value=nextLook.obstacle;
  function showRoute() {
    const scene=paperCourse.scenes[paperCourse.sceneAt(look,score)];
    stage.dataset.scene=scene.id;
    stage.dataset.obstacle=paperCourse.gateAt(look,score);
  }
  function previewRoute(){
    const pen=sample.getContext("2d");
    pen.setTransform(2,0,0,2,0,0);
    pen.clearRect(0,0,46,110);
    const kind=paperCourse.gateAt(nextLook,0);
    drawPost(pen,0,45,true,45,kind,0,false,0);
    drawPost(pen,0,65,false,45,kind,0,false,0);
    const intro=nextLook.scenery==="auto"
      ? (nextLook.obstacle==="auto"?"每 10 门换景，50 门后混合造型":"每 10 门换景")
      : "固定在"+scenePicker.selectedOptions[0].text;
    const types=[0,1,2].map(i=>paperCourse.names[paperCourse.gateAt(nextLook,i)]);
    routeText.textContent=intro+" · "+(types[0]===types[1]?types[0]:types.join(" → ")+" …");
  }
  scenePicker.onchange=gatePicker.onchange=()=>{
    nextLook=paperCourse.normalize({scenery:scenePicker.value,obstacle:gatePicker.value});
    try{localStorage.setItem(lookKey,JSON.stringify(nextLook))}catch{}
    previewRoute();
    if(mode==="ready"){look=nextLook;showRoute();wake();}
  };
  previewRoute();
  function checkpoint(){
    if(storageFailed||!["play","paused","revived","crash","settling","settleError","buying"].includes(mode))return;
    try{
      sessionStorage.setItem(checkpointKey,JSON.stringify({run,segment,ticks,flaps,seed,score,offset,y,
        velocity,distance,previousBest,model,look,found:[...collected],mode,precisionStreak,throughCenter}));
    }catch{
      storageFailed=true;notice.textContent="此标签页暂时无法保存飞行进度。";
    }
  }
  function clearCheckpoint(){saved=null;discard.hidden=true;try{sessionStorage.removeItem(checkpointKey);}catch{}}
  function findCheckpoint(){
    try{
      const item=JSON.parse(sessionStorage.getItem(checkpointKey));
      if(!item||typeof item.run!=="string"||!Array.isArray(item.flaps)||!Array.isArray(item.found)||
        ![item.segment,item.ticks,item.seed,item.score,item.offset,item.y,item.velocity,item.distance,item.model,item.previousBest].every(Number.isFinite)||
        !Number.isInteger(item.ticks)||item.ticks<0||item.ticks>432000||item.flaps.length>item.ticks+1)return;
      saved=item;mode="restoreReady";discard.hidden=false;
      show("上次飞行已保存","当前 "+saved.score+" 分，可以从上次的位置继续。","恢复上次飞行");
    }catch{clearCheckpoint();}
  }
  async function restore(){
    if(!saved)return;
    action.disabled=discard.disabled=true;
    const item=saved;
    try{
      const [server,rank]=await Promise.all([request({op:"flightResume",run:item.run}),request({op:"flightBoards"})]);
      if(!stage.isConnected)return;
      if(server.seed!==item.seed || (server.segment!==item.segment && server.segment!==item.segment+1))throw Error("存档已更新，可放弃本机存档后重新起飞。");
      boards=rank;rankAtStart=rank;renderDock();seed=server.seed;run=item.run;segment=server.segment;limit=server.limit;recordOnly=server.recordOnly;
      rules=server.rules;starVersion=server.starVersion;
      model=models[item.model]?item.model:0;previousBest=item.previousBest;
      const revived=segment!==item.segment;
      precisionStreak=revived?0:(item.precisionStreak||0);throughCenter=!revived && item.throughCenter===true;
      score=revived||server.done?server.score:item.score;
      ticks=revived?0:item.ticks;flaps=revived?[]:item.flaps;
      collected=new Set(revived||server.done?server.collected:item.found);
      offset=revived?155:item.offset;y=revived?midpoint(score):item.y;velocity=revived?-145:item.velocity;
      look=paperCourse.normalize(item.look||nextLook);showRoute();
      distance=item.distance;saved=null;discard.hidden=true;counter.textContent=String(score);updateLoot();
      if(server.done || (!revived&&["crash","settling","settleError","buying"].includes(item.mode))){
        await settle();return;
      }
      mode="play";dock.hidden=panel.hidden=true;pause.hidden=counter.hidden=loot.hidden=false;
      if(document.hidden)setPaused();
      else {sound.unlock();canvas.focus({preventScroll:true});wake();}
    }catch(error){
      mode="restoreReady";saved=item;discard.hidden=false;show("飞行进度待恢复",error.message,"重试恢复");
    }finally{action.disabled=discard.disabled=false;}
  }
  discard.onclick=()=>{
    if(!confirm("放弃这份尚未结束的飞行存档？已结算的成绩和星星会保留。"))return;
    clearCheckpoint();reset();loadBoards();
  };
  function announce(message){notice.textContent=message;alertUntil=clock+2.4;}
  function renderDock(){
    if(!boards) return;
    const list=boards[boardType], best=verifiedBest();
    dock.querySelector(".flight-personal").textContent=boards.overall.mine?"个人最佳 · "+best+" 分 · 连续穿心 "+(boards.overall.bestPrecision||0)+" 门":"穿过第一道门，就能留下自己的第一份飞行纪录。";
    dock.querySelectorAll("[data-board]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.board===boardType)));
    const oldRank=rankAtStart?.[boardType]?.mine?.rank;
    dock.querySelector(".flight-standing").textContent=(list.mine?
      "我的排名：第 "+list.mine.rank+" 名 · "+list.mine.score+" 分"+(mode==="over" && oldRank && oldRank!==list.mine.rank?"（原第 "+oldRank+" 名）":""):
      "尚未上榜 · 穿过第一道门即可留下成绩");
    const ol=dock.querySelector("ol");ol.replaceChildren();
    for(const entry of list.entries.slice(0,expanded?undefined:3)){
      const li=document.createElement("li"); li.textContent="第 "+entry.rank+" 名　"+entry.name+"　"+entry.score+" 分";ol.append(li);
    }
    const more=dock.querySelector(".flight-more");more.hidden=list.entries.length<=3;
    more.textContent=expanded?"收起榜单":"查看完整榜单";
    picker.replaceChildren();
    models.forEach(({points,name},i)=>{if(points<=best)picker.add(new Option("Lv."+(i+1)+" "+name,i));});
    picker.value=String(Math.min(picker.options.length-1,Number(localStorage.getItem(recordKey+":fleet50") ?? (picker.options.length-1))||0));
    const next=models[picker.options.length];
    const preview=dock.querySelector(".flight-blueprint"), pen=preview.getContext("2d");
    preview.hidden=!next;
    if(next){pen.clearRect(0,0,96,54);pen.save();pen.translate(47,27);pen.scale(1.5,1.5);
      pen.fillStyle="#50727a";pen.beginPath();next.hull.forEach(([xx,yy],i)=>i?pen.lineTo(xx,yy):pen.moveTo(xx,yy));
      pen.closePath();pen.fill();pen.restore();}
    dock.querySelector(".flight-progress").textContent=next?"距"+next.name+"还差 "+(next.points-best)+" 分":"全部机型已解锁";
  }
  picker.onchange=()=>{localStorage.setItem(recordKey+":fleet50",picker.value);if(mode==="ready")model=Number(picker.value);};
  dock.onclick=e=>{
    if(e.target.dataset.board){boardType=e.target.dataset.board;expanded=false;}
    else if(e.target.classList.contains("flight-more")) expanded=!expanded;
    else return;
    renderDock();
  };
  const starMark=document.createElement("span"), tally=document.createElement("span"), streak=document.createElement("span");
  starMark.textContent="★";streak.className="flight-streak";
  loot.replaceChildren(starMark,tally,streak);
  function updateLoot(){
    tally.textContent=(recordOnly?"飞行拾星 ":"")+collected.size+" / "+limit;
    streak.hidden=!precisionStreak;
    streak.textContent=precisionStreak?"连续穿心 "+precisionStreak+" 门":"";
  }
  async function loadBoards(){
    try {const initial=await request({op:"flightBoards"});if(mode==="ready"){boards=initial;renderDock();model=Number(picker.value);}}
    catch {if(mode==="ready")dock.querySelector(".flight-standing").textContent="榜单暂未载入，起飞时重试";}
  }
  function offer(balance) {
    revive.hidden = funds.hidden = false;
    revive.disabled = balance < 1;
    funds.textContent = balance < 1 ? "星星不足，可以免费再飞一次" : "可用星星："+balance;
  }
  revive.onclick = async () => {
    if (mode !== "over" || revive.disabled) return;
    mode = "buying"; revive.disabled = action.disabled = home.disabled = true;
    checkpoint();
    funds.textContent = "正在确认复活…";
    sound.unlock();
    try {
      const receipt = await request({op:"flightContinue",run,segment});
      if (!stage.isConnected) return;
      if (!receipt.paid) { mode="over";clearCheckpoint();offer(receipt.stars); return; }
      wakePoints.length=0;flagTime=0;spark=null;segment++; ticks=0; flaps=[]; offset=155; precisionStreak=0;throughCenter=false;updateLoot();
      y=midpoint(score); velocity=-145;
      mode = "revived"; checkpoint();sound.revive();
      show("已复活", "保留 "+score+" 分 · 剩余 "+receipt.stars+" 颗星星", "继续飞行");
    } catch (error) {
      mode = "over"; revive.disabled = false;
      funds.textContent = error.message || "连接失败，请重试";
    } finally { action.disabled = home.disabled = false; }
  };
  const best = () => Number(localStorage.getItem(recordKey)) || 0;
  function show(title, detail, label) {
    dock.hidden=mode!=="ready" && mode!=="over";
    revive.hidden = funds.hidden = true;
    panel.hidden = false;
    panel.classList.toggle("paper", mode !== "ready");
    panel.querySelector("h2").textContent = title;
    panel.querySelector("p").textContent = detail;
    action.textContent = label;
  }
  const reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
  const wakePoints=[];
  function reset() {
    wakePoints.length=0;look=nextLook;
    mode = "ready"; y = height*.57; velocity = 0; score = distance = flagTime = 0;
    precisionStreak=0;throughCenter=false;rules=null;
    pause.hidden = counter.hidden = loot.hidden = true;
    showRoute();
    show("纸翼穿风", "轻点或按空格抬升，每过一门得 1 分。\n瞄准虚线环，挑战连续穿心！", "轻点起飞");
  }
  async function fly() {
    if (mode === "ready" || mode === "over" || mode === "startError") {
      const retry=mode==="startError";
      mode="starting";sound.unlock();action.disabled=true;
      if(!retry) run=uniqueId().replaceAll("-","");
      try{
        const start=await request({op:"flightStart",run,starVersion:2});
        if(!stage.isConnected)return;
        if(start.starVersion!==2)throw Error("请从最新版乐园入口起飞。");
        reset();boards=start.boards;rankAtStart=boards;renderDock();model=Number(picker.value);
        previousBest=verifiedBest();seed=start.seed;limit=start.limit;recordOnly=start.recordOnly;rules=start.rules;starVersion=start.starVersion;segment=ticks=0;flaps=[];
        collected=new Set(); offset=250;notice.textContent="";spark=null;
        mode="play";dock.hidden=panel.hidden=true;pause.hidden=counter.hidden=loot.hidden=false;
        counter.textContent="0";updateLoot(); velocity=rules.flapVelocity;checkpoint();
        if(document.hidden)setPaused();else wake();
      }catch(error){mode="startError";show("起飞准备中",error.message,"重试起飞");return;}
      finally{action.disabled=false;}
    }
    if (mode === "play") {
      if(flaps.at(-1)!==ticks)flaps.push(ticks);
      sound.unlock();sound.flap();velocity=rules.flapVelocity;
    }
    canvas.focus({preventScroll:true});
  }
  function setPaused() {
    if (mode !== "play") return;
    mode = "paused"; pause.hidden = true; show("已暂停", "当前得分 "+score, "继续飞行");
    checkpoint();
  }
  function activate() {
    if(mode==="restoreReady"){restore();return;}
    if (mode === "paused" || mode === "revived") {
      sound.unlock(); if (mode === "revived") velocity = -145;
      mode = "play"; panel.hidden = true; pause.hidden = false; wake();canvas.focus({preventScroll:true});
    } else if(mode==="settleError")settle(); else fly();
  }
  action.onclick = activate; pause.onclick = setPaused;
  canvas.onpointerdown = e => {
    if (e.isPrimary && e.button === 0 && (mode === "ready" || mode === "play")) { e.preventDefault(); fly(); }
  };
  canvas.onkeydown = e => {
    if (e.code === "Space") { e.preventDefault(); if (!e.repeat && mode !== "crash") activate(); }
    if (e.key === "Escape") setPaused();
  };
  async function settle(){
    mode="settling";action.disabled=true;home.disabled=true;
    checkpoint();
    show("飞行结束","正在核对本局成绩…","结算中");
    try{
      const result=await request({op:"flightSettle",run,segment,ticks,flaps});
      if(!stage.isConnected)return;
      boards=result.boards;limit=result.limit;updateLoot();mode="over";
      score=result.score;clearCheckpoint();
      if(score>best())localStorage.setItem(recordKey,String(score));
      const title=score>result.previousBest?"新个人纪录！":"飞行结束";
      const unlocked=models.filter(m=>m.points>result.previousBest && m.points<=score);
      if(unlocked.length)localStorage.setItem(recordKey+":fleet50",String(models.indexOf(unlocked.at(-1))));
      const stats=result.precision;
      const tips={ceiling:"触到上边界，稍晚一点再抬升。",ground:"落到地面，下次提前轻点。",upperGate:"碰到门洞上沿，过门前留一点下滑空间。",lowerGate:"碰到门洞下沿，过门前稍早抬升。"};
      const review=stats?"\n本段穿心 "+stats.precise+" 门，最长连穿 "+stats.best+" 门。"+tips[stats.crash]:"";
      const reward=result.recordOnly?" · 本段拾星 "+result.collected+" 颗（飞行纪录）":" · 入账 "+result.award+" 颗星星";
      show(title,"本局 "+score+" 分 · 个人最佳 "+verifiedBest()+" 分"+reward+(unlocked.length?" · 下局换装"+unlocked.at(-1).name:"")+review,"再飞一次");
      renderDock();offer(result.stars);action.focus({preventScroll:true});
    }catch(error){mode="settleError";show("成绩待结算",error.message,"重试结算");}
    finally{action.disabled=home.disabled=false;}
  }
  function advance(dt) {
    clock += dt; if(notice.textContent && clock>alertUntil)notice.textContent="";
    if (mode === "crash") {
      crashTime -= dt;
      if (crashTime <= 0) {
        settle();
      }
      return;
    }
    if (mode !== "play") return;
    sound.music();
    if(model===0 && ticks%4===0){
      wakePoints.push({distance,y});
      if(wakePoints.length>20)wakePoints.shift();
    }
    ticks++;
    const travel=(rules.speed+Math.min(rules.speedGain,score*rules.speedStep))*dt,prevOffset=offset;
    offset-=travel;distance+=travel;
    velocity+=rules.gravity*dt;y+=velocity*dt;flagTime=Math.max(0,flagTime-dt);
    const center=midpoint(score);
    const hit=y<=6 || y>=474 || (offset<12 && offset+46>-12 && Math.abs(y-center)>gap(score)/2-6);
    if(hit){sound.crash();mode="crash";crashTime=.32;pause.hidden=true;checkpoint();return;}
    if(prevOffset > -23 && offset <= -23)throughCenter=Math.abs(y-center)<=gap(score)*rules.precisionFraction;
    const starY=center+(flightStarOffset(seed,score,gap(score),starVersion) ?? 0);
    if(hasStar(score) && (offset+23)**2+(y-starY)**2<=22**2){
      collected.add(score);sound.pickup();spark={x:x+offset+23,y:starY,time:clock};updateLoot();
    }
    if(offset+46 < -23){
      precisionStreak=throughCenter?precisionStreak+1:0;throughCenter=false;updateLoot();
      score++;offset+=rules.spacing;sound.score();counter.textContent=String(score);flagTime=.24;
      const messages=[];
      if(score===previousBest+1){messages.push(previousBest?"新个人纪录！":"第一次穿过纸门！");sound.record();}
      const upgrade=models.find(m=>m.points===score && score>previousBest);
      if(upgrade)messages.push("解锁"+upgrade.name);
      showRoute();
      if(look.scenery==="auto" && score%10===0 && !messages.length){
        messages.push("飞入"+paperCourse.scenes[paperCourse.sceneAt(look,score)].name);
      }
      if(messages.length)announce(messages.join(" · "));
    }
    if(ticks%120===0)checkpoint();
  }
  function poly(color, points) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(...points[0]);
    for (const p of points.slice(1)) ctx.lineTo(...p);
    ctx.closePath(); ctx.fill();
  }
  function drawStar(cx,cy,r){
    const points=Array.from({length:10},(_,i)=>{
      const a=i*Math.PI/5-Math.PI/2,d=i%2?r*.51:r;return [cx+Math.cos(a)*d,cy+Math.sin(a)*d];
    });
    ctx.save();ctx.lineJoin="round";poly("#ffc336",points);
    ctx.strokeStyle="#fffce7";ctx.lineWidth=4;ctx.stroke();
    ctx.strokeStyle="#ab580d";ctx.lineWidth=1.8;ctx.stroke();
    for(let i=0;i<10;i+=2)poly("#ffec83",[[cx,cy],points[i],points[i+1]]);
    ctx.restore();
  }
  function drawTarget(cx,cy,r,current,star,t){
    ctx.save();ctx.translate(cx,cy);
    ctx.lineCap="round";
    ctx.fillStyle=current?"#f8fff780":"#ffffff26";
    ctx.beginPath();ctx.ellipse(0,0,8,r,0,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle="#fffce9";ctx.lineWidth=4.6;ctx.stroke();
    ctx.setLineDash([3.5,4]);
    ctx.strokeStyle=current?"#046363":"#3d7e81";ctx.lineWidth=current?2.5:1.7;ctx.stroke();
    ctx.setLineDash([]);
    if(current){
      for(const d of [-1,1]){
        ctx.save();ctx.scale(d,1);
        poly("#fffef4",[[11,0],[21,-6],[21,6]]);
        poly("#036262",[[12,0],[20,-4.5],[20,4.5]]);
        ctx.restore();
      }
    }
    if(star!==null){
      drawStar(0,star,10.6+Math.sin(t*4)*.6);
      for(const d of [-1,1]){
        ctx.fillStyle="#005b5e";ctx.fillRect(-4,d*r-1,8,2);
      }
    }
    ctx.restore();
  }
  function drawSuccess(cx,cy,still){
    const a=still ? .45 : 1-flagTime/.24;
    ctx.save();ctx.translate(cx,cy);ctx.globalAlpha=still?1:1-a*a;
    ctx.strokeStyle="#06817b";ctx.lineWidth=2.5;
    ctx.beginPath();ctx.arc(0,0,14+a*17,0,Math.PI*2);ctx.stroke();
    ctx.strokeStyle="#fffef0";ctx.lineWidth=2;
    ctx.beginPath();ctx.arc(0,0,17+a*17,0,Math.PI*2);ctx.stroke();
    for(let i=0;i<8;i++){
      ctx.rotate(Math.PI/4);
      const q=21+a*22;
      poly(i%2?"#08716f":"#fffef3",[[-2,q],[0,q-5],[2,q],[0,q+5]]);
    }
    ctx.restore();
  }
  function drawWake(still,ready,angle){
    if(still || model!==0)return;
    ctx.save();ctx.lineCap="round";ctx.lineJoin="round";
    if(ready){
      ctx.translate(worldWidth*.5,height*.23);
      ctx.strokeStyle="#fffefa";ctx.lineWidth=2.8;ctx.setLineDash([6,8]);
      ctx.beginPath();ctx.moveTo(-43,18);ctx.bezierCurveTo(-117,62,-143,-41,-97,-17);
      ctx.bezierCurveTo(-59,7,-162,58,-224,22);ctx.stroke();
    }else{
      const reach=19*Math.cos(angle), tail=y-19*Math.sin(angle);
      for(let i=1;i<wakePoints.length;i++){
        const a=wakePoints[i-1], b=wakePoints[i], k=i/wakePoints.length;
        ctx.globalAlpha=k*.88;
        ctx.lineWidth=.7+k*2.8;ctx.strokeStyle="#fffef4";
        ctx.beginPath();ctx.moveTo(x+a.distance-distance-reach,a.y);
        ctx.lineTo(x+b.distance-distance-reach,b.y);ctx.stroke();
      }
      const last=wakePoints.at(-1);
      ctx.globalAlpha=.95;
      if(last){
        ctx.beginPath();ctx.moveTo(x+last.distance-distance-reach,last.y);
        ctx.lineTo(x-reach*.5,(y+tail)/2);ctx.stroke();
      }
    }
    ctx.restore();
  }
  function markContact(){
    const upper=y<midpoint(score);
    let cx=Math.min(x+offset+46,Math.max(x,x+offset));
    let cy=midpoint(score)+(upper?-1:1)*gap(score)/2;
    if(y<=6||y>=474){cx=x;cy=y<=6?2:height-2;}
    ctx.save();ctx.translate(cx,cy);
    ctx.lineWidth=3;ctx.strokeStyle="#9c392b";
    ctx.beginPath();ctx.arc(0,0,15,0,Math.PI*2);ctx.stroke();
    ctx.strokeStyle="#fff9db";ctx.lineWidth=2;
    for(let i=0;i<8;i++){
      ctx.rotate(Math.PI/4);ctx.beginPath();ctx.moveTo(0,13);ctx.lineTo(0,23);ctx.stroke();
    }
    ctx.restore();
  }
  function draw(){
    const still=reducedMotion.matches||document.documentElement.dataset.motion==="reduce";
    const t=still?0:clock, ready=mode==="ready"||mode==="starting";
    const scene=paperCourse.sceneAt(look,score);
    const previous=paperCourse.sceneAt(look,Math.max(0,score-1));
    // A newly cleared gate starts at offset = spacing - 46 - 23.
    const blend=still||!rules ? 1 : Math.min(1,Math.max(0,(rules.spacing-69-offset)/105));
    drawSky(worldWidth,t,still?0:distance,scene,previous,blend);
    if(ready && canvas.clientWidth>580){
      // Preview the opening pair at the edges, away from the title.
      for(const i of [0,1]){
        const left=worldWidth*(i===0 ? .125 : .875)-23;
        const kind=paperCourse.gateAt(look,i);
        drawPost(ctx,left,145,true,145,kind,0,false,t);
        drawPost(ctx,left,335,false,145,kind,0,false,t);
      }
    }
    for(let i=Math.max(0,score-1);rules && i<=score+Math.ceil(worldWidth/rules.spacing)+1;i++){
      const left=x+offset+(i-score)*rules.spacing, center=midpoint(i), opening=gap(i);
      if(left>worldWidth+5||left+80<0)continue;
      const current=i===score, passed=i<score;
      // Opaque paper keeps the scenery from showing through distant gates.
      const mist=Math.min(.4,Math.max(0,(x-50-left)/108)*.4)
        +Math.min(.29,Math.max(0,(left-x-180)/230)*.29);
      const kind=paperCourse.gateAt(look,i), happy=passed && precisionStreak>0 && flagTime>0;
      const upper=center-opening/2, lower=center+opening/2;
      drawPost(ctx,left,upper,true,upper,kind,mist,happy,t);
      drawPost(ctx,left,lower,false,height-lower,kind,mist,happy,t);
      if(!passed){
        const star=hasStar(i)?flightStarOffset(seed,i,opening,starVersion):null;
        drawTarget(left+23,center,opening*rules.precisionFraction,current,star,t);
      }else if(precisionStreak && flagTime>0){
        drawSuccess(left+23,center,still);
      }
    }
    if(!still && spark && clock-spark.time<.45){
      if(spark.size!==canvas.width || spark.high!==canvas.height){
        const mark=starMark.getBoundingClientRect(),box=canvas.getBoundingClientRect();
        spark.toX=(mark.left+mark.width/2-box.left)*worldWidth/box.width;
        spark.toY=(mark.top+mark.height/2-box.top)*height/box.height;
        spark.size=canvas.width;spark.high=canvas.height;
      }
      const progress=(clock-spark.time)/.45, a=1-(1-progress)**2;
      drawStar(spark.x*(1-a)+spark.toX*a,spark.y*(1-a)+spark.toY*a,10-5*a);
    }
    const angle=ready?-.22:Math.max(-.42,Math.min(.83,velocity/530));
    drawWake(still,ready,angle);
    ctx.save();
    if(ready){
      ctx.translate(worldWidth*.5,height*.23+Math.sin(t*2)*3);
      ctx.scale(1.78,1.78);
    }else ctx.translate(x,y);
    ctx.rotate(angle);
    paintPaperPlane(ctx,models[model],t,flagTime,stage.dataset.scene==="space");
    ctx.restore();
    if(mode==="crash")markContact();
    counter.style.scale=String(still?1:1+flagTime*.42);
  }
  function frame(now) {
    if (!stage.isConnected) { dispose();return; }
    if (document.hidden || detached) return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(w && h){
      const ratio=Math.min(2,window.devicePixelRatio||1), width=Math.round(w*ratio), pixels=Math.round(h*ratio);
      if(canvas.width!==width || canvas.height!==pixels){canvas.width=width;canvas.height=pixels;}
      worldWidth=w/h*height;
      x=Math.min(185,worldWidth*.28);ctx.setTransform(pixels/height,0,0,pixels/height,0,0);
      const delta=(now-(last||now))/1000;
      if(mode==="play" && delta>.4)setPaused();
      accumulated+=mode==="play"?delta:Math.min(delta,.05);
      while(accumulated>=step){advance(step);accumulated-=step;}
      draw();
    }
    last=now;
    if(mode==="play"||mode==="crash")frameId=requestAnimationFrame(frame);
    else idleTimer=setTimeout(()=>{frameId=requestAnimationFrame(frame);},120);
  }
  function wake(){
    if(detached)return;
    clearTimeout(idleTimer);cancelAnimationFrame(frameId);last=performance.now();accumulated=0;
    if(!document.hidden)frameId=requestAnimationFrame(frame);
  }
  function visibility(){if(document.hidden)setPaused();wake();}
  function dispose(){
    if(detached)return;
    checkpoint();window.removeEventListener("pagehide",checkpoint);
    detached=true;clearTimeout(idleTimer);cancelAnimationFrame(frameId);
    document.removeEventListener("visibilitychange",visibility);sound.close();
  }
  document.addEventListener("visibilitychange",visibility);
  window.addEventListener("pagehide",checkpoint);
  reset();findCheckpoint();loadBoards();canvas.focus({preventScroll:true});wake();
  return dispose;
}
