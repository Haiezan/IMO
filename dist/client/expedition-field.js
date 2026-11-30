/* The canvas interpolates server snapshots. All movement, hits and rewards are authoritative. */
const fieldOrders={move:"移动",attack:"追击",guard:"守护",cover:"护援",skill:"技能",combo:"合击",revive:"救援"};
const fieldImages=new Map();
const fieldPalettes=[
  ["#152f32","#46604d","#90b886"],["#202b43","#545f78","#a0b6da"],
  ["#11323e","#37717a","#93d8c9"],["#302c42","#61566a","#cbb282"]
];

function fieldMarkup(){
  return '<section class="rt-field"><div class="rt-header"><div><small>即时战场</small><h3 class="rt-name"></h3></div><div class="rt-phase"></div>'+duelAudio.controls(true)+'</div>'+
    '<div class="rt-stage"><canvas width="900" height="440" tabindex="0" aria-label="战场。点地面移动，点敌人追击，点队友护援。方向键移动，数字键发令。"></canvas>'+
    '<div class="rt-link-cast" role="status" hidden><strong></strong><span></span></div>'+
    '<div class="rt-cue" role="status" hidden><div><small></small><strong></strong><span></span><div class="rt-lineup"></div><b class="rt-tally"></b></div></div><button class="rt-skip" type="button" hidden>跳过演出</button></div>'+
    '<div class="rt-actions" role="group" aria-label="各方最近招式"></div>'+
    '<div class="rt-bar"><strong class="rt-intent"></strong><button type="button" class="rt-plan" hidden>战术暂停</button><span class="rt-clock"></span></div><div class="rt-timer"><i></i></div>'+
    '<div class="rt-roster"></div><div class="rt-orders" aria-label="战场指令">'+
    ["attack","guard","cover","skill","combo","revive"].map((id,i)=>'<button type="button" data-order="'+id+'"><kbd>'+(i+1)+'</kbd>'+fieldOrders[id]+'</button>').join("")+
    '</div><div class="rt-radio" aria-label="提示队友">'+["我来挡","一起打","留技能"].map(s=>'<button type="button" data-signal="'+s+'">'+s+'</button>').join("")+
    '<span class="rt-message" role="status"></span></div><p class="rt-hint"></p><p class="rt-feedback" role="status"></p></section>';
}

function fieldAdvice(e){
  const pattern=e.intent.pattern;
  if(pattern==="ring")return "雷环将在猎手周围放电。贴近圆心或撤到外圈，两人都避开就能反击。";
  if(pattern==="band")return "从缺口穿过雷带。两人合击，或两人都命中且至少一人施放技能，可打断蓄雷。触带会挂雷印，蓄雷结束时放电 2 点。";
  if(pattern==="cone" && e.field.windTower)return "回风扇击锁定后移向侧翼，等风势消散再反击。";
  if(pattern==="return")return "镜甲兽将沿标出的原路折返。两人移到线外，等它停下再集中攻击。";
  if(pattern==="outward")return "镜甲兽会冲到岸边再折返。看准地面箭头，从两侧避开。";
  if(pattern==="charge")return "直线冲锋锁定后向侧面移动。两人都避开，赤岩精英撞壁时就会露出弱点。";
  if(pattern==="cone")return "扇形亮起后移向侧翼。两人都躲开扑击，即可趁对手扑空反击。";
  if(e.exposed)return "弱点已显露，立即追击或施放技能。";
  const tips={boss:"镜甲冲撞时，靠近并护援被点名的队友，可以破甲。",
    tide:"被点名者守护自己，另一人持续攻击。连续两次接印后潮核显露（"+e.sealSteps+"/2）。",
    thunder:e.intent.damage?"落雷将至，可以护援或移出准星。":"蓄能期间两人都要命中，至少一人施放技能，或同时准备合击。",
    bell:e.beat===3?"长鸣已至！两人满默契时同时准备合击，在钟声落下时震停星钟。":"短鸣期间护援队友积攒默契，留到第三拍长鸣时合击。"};
  return tips[e.enemy]||"点地面移动，点敌人持续追击。红色准星固定后，目标可以走出范围躲避。";
}

function mountExpeditionField(root, initial, cards, skills, send){
  const canvas=root.querySelector("canvas"), ctx=canvas.getContext("2d");
  const query=s=>root.querySelector(s);
  const terrain=document.createElement("canvas");
  terrain.width=900; terrain.height=440;
  const colors=fieldPalettes[(initial.expedition.chapter||1)-1];
  const bg=terrain.getContext("2d");
  const wash=bg.createLinearGradient(0,0,900,440);
  wash.addColorStop(0,colors[0]);wash.addColorStop(.64,colors[1]);wash.addColorStop(1,colors[0]);
  bg.fillStyle=wash;bg.fillRect(0,0,900,440);
  let seed=initial.expedition.stage*139+(initial.expedition.chapter||1)*997;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  // A worn flagstone causeway between the two ridges.
  bg.lineWidth=1;
  for(let row=-1;row<13;row++){
    for(let col=-1;col<19;col++){
      const x=col*60+(row%2)*30,y=row*41+10*Math.sin(col*.58);
      bg.beginPath();bg.moveTo(x+3,y);bg.lineTo(x+55,y+1);bg.lineTo(x+69,y+18);
      bg.lineTo(x+47,y+38);bg.lineTo(x+2,y+34);bg.lineTo(x-10,y+17);bg.closePath();
      bg.fillStyle='rgba(218,224,199,'+(rand()*.06)+')';bg.fill();
      bg.strokeStyle="rgba(217,235,222,.06)";bg.stroke();
    }
  }
  for(let i=0;i<160;i++){
    const x=rand()*900,near=rand(),y=near<.5?rand()*62:440-rand()*55;
    const size=2+rand()*12;
    bg.fillStyle=i%3===0?colors[2]:colors[0];bg.globalAlpha=.15+rand()*.4;
    bg.beginPath();bg.moveTo(x,y-size);bg.lineTo(x+size,y+size*.4);
    bg.lineTo(x+size*.2,y+size);bg.lineTo(x-size,y+size*.3);bg.closePath();bg.fill();
  }
  bg.globalAlpha=1;
  // Landmarks stay outside the central combat area and identify each chapter at a glance.
  const chapter=initial.expedition.chapter||1;
  for(const [x,y] of [[62,68],[806,52],[83,406],[830,391]]){
    bg.save();bg.translate(x,y);bg.strokeStyle=colors[2];bg.lineWidth=2;
    if(chapter===1){
      for(const [dx,dy,h] of [[-18,0,40],[8,-4,56],[28,9,32]]){
        bg.fillStyle="#263d31";bg.fillRect(dx-2,dy-3,4,12);
        for(let k=0;k<3;k++){
          const w=h*(.29-k*.052), top=dy-h*(.52+k*.23),base=dy-k*h*.23;
          bg.fillStyle=["#27483c","#345849","#476a50"][k];bg.beginPath();
          bg.moveTo(dx,top);bg.lineTo(dx+w,base);bg.lineTo(dx-w,base);bg.closePath();bg.fill();
        }
      }
    }else if(chapter===2){
      for(const dx of [-13,15]){
        bg.fillStyle="#343c57";bg.fillRect(dx-7,-38,14,42);bg.fillStyle="#98b2bd";bg.fillRect(dx-7,-38,4,42);
        bg.beginPath();bg.moveTo(dx-10,-39);bg.lineTo(dx,-55);bg.lineTo(dx+10,-39);bg.closePath();bg.fill();
      }
    }else if(chapter===3){
      for(let n=0;n<4;n++){
        bg.beginPath();bg.moveTo(-45,-6+n*6);bg.bezierCurveTo(-15,-22+n*5,0,12+n*6,48,-6+n*5);
        bg.strokeStyle="rgba(147,216,201,"+(.42-n*.07)+")";bg.stroke();
      }
    }else{
      bg.fillStyle="#30303d";bg.beginPath();
      for(let n=0;n<48;n++){const a=n*Math.PI/24,r=n%4<2?33:28;bg.lineTo(Math.cos(a)*r,Math.sin(a)*r);}
      bg.closePath();bg.fill();bg.stroke();
      for(const r of [19,7]){bg.beginPath();bg.arc(0,0,r,0,Math.PI*2);bg.stroke();}
    }
    bg.restore();
  }
  let game=initial, sampleAt=0, from=[], to=[], frame, selectedAt=0, mark=null;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const actors=expeditionActors(initial,cards,skills);
  const effects=mountExpeditionEffects(root,initial,actors,reduced);
  const skillButton=query('[data-order="skill"]');
  skillButton.lastChild.textContent=actors[initial.me].skill;
  const comboButton=query('[data-order="combo"]'), comboName=expeditionComboName(actors);
  comboButton.lastChild.textContent="合击 · "+comboName;
  comboButton.title=actors[0].skill+" × "+actors[1].skill+"，两人都准备合击后发动";
  const health=g=>[...g.players.map(p=>p.hp),g.expedition.enemyHp];
  const fallen=[null,null,null], risen=[null,null,null];
  const cue=query(".rt-cue"), skip=query(".rt-skip");
  let cueTimer, finishTimer, complete, fadingEnemy, ending=false;
  function showCue(mode,label,title,detail,duration,tally=""){
    clearTimeout(cueTimer);
    cue.hidden=false;cue.dataset.mode=mode;
    cue.querySelector("small").textContent=label;
    cue.querySelector("strong").textContent=title;
    cue.querySelector("span").textContent=detail;
    cue.querySelector(".rt-tally").textContent=tally;
    if(duration)cueTimer=setTimeout(()=>{cue.hidden=true;},duration);
  }
  function coords(g){return [...g.expedition.field.units.map(u=>[u.x,u.y]),g.expedition.field.enemy];}
  function positions(now){
    const f=Math.min(1,Math.max(0,(now-sampleAt)/330));
    return to.map((v,i)=>v.map((n,j)=>from[i][j]+(n-from[i][j])*f));
  }
  function art(id){
    if(!fieldImages.has(id)){const img=new Image();img.src="stickers/"+encodeURIComponent(id)+".webp";fieldImages.set(id,img);}
    return fieldImages.get(id);
  }
  function update(g){
    const now=performance.now();
    const previous=game.expedition, before=health(game), after=health(g);
    after.forEach((hp,i)=>{
      if(!hp && before[i]>0){fallen[i]=now;risen[i]=null;}
      if(hp>0 && !before[i]){risen[i]=now;fallen[i]=null;}
    });
    from=to.length&&!g.paused?positions(now):coords(g);to=coords(g);sampleAt=now;game=g;
    const e=g.expedition,f=e.field,p=g.players[g.me],ally=g.players[1-g.me];
    if(f.wave===2 && previous.field.wave===1){
      showCue("moment","第二波援军",f.waveName,f.windTower?"从塔侧风道切入，留意回风扇击":"从溪岸切入，留意扇形扑击",1250);
      duelAudio.fieldCue("warning");
      fadingEnemy={at:now,point:from[2],card:previous.enemyCard};
      risen[2]=now;
      from[2]=to[2];
    }
    effects.update(g,previous,now);
    const revelation=expeditionRevelations[e.enemy];
    if(!ending && revelation && e[revelation[0]]>(previous[revelation[0]]||0)){
      showCue("moment","配合破局",e.intent.label,revelation[1],2400);
      const journal=root.parentElement.querySelector(".exp-story");
      if(journal){
        const open=journal.querySelector("details").open;
        journal.outerHTML=expeditionStoryMarkup(g);
        root.parentElement.querySelector(".exp-story details").open=open;
      }
    }
    query(".rt-name").textContent=(f.wave?"第 "+f.wave+" / 2 波 · ":"")+(f.waveName||e.enemyName)+"　"+e.enemyHp+" / "+e.enemyMax+(e.fracture?" · 已破甲":"");
    const planning=!!f.planning, locked=g.paused&&!planning;
    query(".rt-phase").textContent=planning?"战术暂停":locked?"等待队友重连":"默契 "+e.bond+"/2";
    const plan=query(".rt-plan");
    plan.hidden=!g.solo||ending;
    plan.textContent=planning?"继续执行":"战术暂停";
    plan.setAttribute("aria-pressed",String(planning));
    if(g.paused)showTime(f,f.tick);
    const danger=p.hp&&typeof g.inStrikeZone==="boolean"?(g.inStrikeZone?" · 你在攻击范围内":" · 你在攻击范围外"):"";
    query(".rt-intent").textContent=e.intent.label+(f.shape?" · 范围已锁定":e.intent.damage?" · 瞄准 "+g.players[e.intent.target].name:"")+danger;
    query(".rt-roster").textContent=g.players.map((u,i)=>(i===g.me?"你":g.solo?"AI 队友":"队友")+" · "+cards.get(u.card).name+"　♥ "+u.hp+"/16　能量 "+u.energy+
      (e.comboShields?.[i]?"　护盾 "+e.comboShields[i]:"")+(f.band?.touched[i]?"　⚡ 雷印":"")+"　"+(u.hp?fieldOrders[f.units[i].order]:"待援")).join("　　 ");
    query(".rt-hint").textContent=fieldAdvice(e);
    const message=g.solo?(e.signals[g.me]?"已提示 AI："+e.signals[g.me]:""):(e.signals[1-g.me]?"队友："+e.signals[1-g.me]:"");
    if(query(".rt-message").textContent!==message)query(".rt-message").textContent=message;
    for(const b of root.querySelectorAll("[data-signal]"))b.disabled=locked||ending;
    query(".rt-feedback").textContent=planning?"战场已停住。可点地面安排走位、改选招式或提示 AI，点「继续执行」后生效。":locked?"队友重新连接后恢复计时。":e.report.replace("双人合击","双人合击 · "+comboName);
    for(const b of root.querySelectorAll("[data-order]")){
      const id=b.dataset.order;
      b.setAttribute("aria-pressed",String(f.units[g.me].order===id));
      b.disabled=!!(ending||locked||!p.hp||(id==="skill"&&p.energy<2)||(id==="combo"&&(e.bond<2||!ally.hp))||(id==="revive"&&(ally.hp||e.revived)));
      if(id==="skill")b.title=skills[cards.get(p.card).name][0]+" · 2 能量";
    }
    if(frame===undefined)frame=requestAnimationFrame(draw);
  }
  function ring(p,r,color,fill){
    ctx.beginPath();ctx.ellipse(p[0],p[1],r,r,0,0,Math.PI*2);
    if(fill){ctx.fillStyle=fill;ctx.fill();}ctx.strokeStyle=color;ctx.stroke();
  }
  function showTime(f,tick){
    const left=Math.max(0,f.impact-tick), clock=query(".rt-clock");
    const remaining=ending?"交锋结束":(left/10).toFixed(1)+" 秒";
    if(clock.textContent!==remaining)clock.textContent=remaining;
    query(".rt-timer i").style.transform="scaleX("+Math.min(1,left/(f.pulse??55))+")";
  }
  function draw(now){
    frame=undefined;
    if(!canvas.isConnected)return;
    const e=game.expedition,f=e.field,pos=positions(now);
    const scale=Math.min(2,window.devicePixelRatio||1);
    if(canvas.width!==900*scale){canvas.width=900*scale;canvas.height=440*scale;}
    ctx.setTransform(scale,0,0,scale,0,0);ctx.drawImage(terrain,0,0);
    const tick=f.tick+(game.paused?0:Math.min(ending?12:4,(now-sampleAt)/100));
    const me=game.me, mine=f.units[me], enemy=pos[2];
    ctx.lineWidth=1;ctx.setLineDash([4,8]);
    ring(pos[me],f.reach,"#a6f2c34a");ctx.setLineDash([]);
    const dst=mine.order==="move"?mine.goal:now-selectedAt<650?mark:null;
    if(dst){
      ctx.strokeStyle="#b8f8d3";ctx.setLineDash([5,7]);ctx.beginPath();ctx.moveTo(...pos[me]);ctx.lineTo(...dst);ctx.stroke();ctx.setLineDash([]);ring(dst,8,"#b8f8d3");
    }
    if(!ending && f.band){
      const b=f.band, progress=Math.max(0,Math.min(1,(tick-b.begin)/(b.end-b.begin)));
      const y=b.direction===1?-20+480*progress:460-480*progress;
      const left=b.gapX-b.halfGap,right=b.gapX+b.halfGap;
      ctx.save();
      ctx.fillStyle="#a6f5c51a";ctx.fillRect(left,0,right-left,440);
      ctx.strokeStyle="#cbffe7";ctx.lineWidth=2;ctx.setLineDash([5,8]);
      for(const x of [left,right]){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,440);ctx.stroke();}
      ctx.setLineDash([]);ctx.lineWidth=3;
      for(const [a,z] of [[0,left],[right,900]]){
        ctx.fillStyle="#ac88ff88";ctx.fillRect(a,y-b.halfWidth,z-a,b.halfWidth*2);
        ctx.strokeStyle="#f5ecff";ctx.beginPath();ctx.moveTo(a,y);
        for(let x=a+12;x<z;x+=12)ctx.lineTo(x,y+(Math.round((x-a)/12)%2?5:-5));
        ctx.lineTo(z,y);ctx.stroke();
      }
      ctx.fillStyle="#d8ffec";ctx.font="bold 15px system-ui";ctx.textAlign="center";
      ctx.fillText("通行缺口",b.gapX,Math.max(20,Math.min(426,y+5)));ctx.restore();
    }
    if(!ending && f.shape?.kind==="ring"){
      const s=f.shape,[x,y]=s.start;
      ctx.save();ctx.beginPath();ctx.arc(x,y,s.radius,0,2*Math.PI);ctx.moveTo(x+s.inner,y);ctx.arc(x,y,s.inner,0,2*Math.PI,true);
      ctx.fillStyle="#bd89ff57";ctx.fill("evenodd");ctx.strokeStyle="#e9ccff";ctx.lineWidth=2;ctx.stroke();
      ctx.fillStyle="#eee2ff";ctx.font="bold 15px system-ui";ctx.textAlign="center";ctx.fillText("内圈安全",x,y+29);ctx.restore();
    }else if(!ending && f.shape){
      const s=f.shape,[x,y]=s.start,[ex,ey]=s.end,angle=Math.atan2(ey-y,ex-x);
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.beginPath();
      ctx.fillStyle=s.kind==="return"?"#ffcf684a":"#ff795842";
      ctx.strokeStyle=s.kind==="return"?"#ffe197":"#ffb39e";ctx.lineWidth=2;
      if(s.kind==="cone"){
        ctx.moveTo(0,0);ctx.arc(0,0,s.reach,-s.angle,s.angle);ctx.closePath();
      }else{
        const len=Math.hypot(ex-x,ey-y);
        ctx.arc(0,0,s.radius,Math.PI/2,Math.PI*1.5);
        ctx.arc(len,0,s.radius,-Math.PI/2,Math.PI/2);ctx.closePath();
      }
      ctx.fill();ctx.stroke();
      const length=s.kind==="cone"?s.reach:Math.hypot(ex-x,ey-y);
      ctx.lineWidth=3;
      for(let n=36;n<length;n+=75){
        ctx.beginPath();ctx.moveTo(n-9,-6);ctx.lineTo(n,0);ctx.lineTo(n-9,6);ctx.stroke();
      }
      ctx.restore();
    }else if(!ending&&f.aim&&e.intent.damage){
      ctx.lineWidth=2;ring(f.aim,f.radius,"#ffa99d","#f4755c30");
      ring(f.aim,f.radius*Math.max(.12,(f.impact-tick)/(f.lockTicks??18)),"#ffbea4");
    }
    if(fadingEnemy){
      const t=(now-fadingEnemy.at)/650,img=art(fadingEnemy.card);
      if(t>=1 || reduced)fadingEnemy=null;
      else if(img.complete && img.naturalWidth){
        ctx.save();ctx.translate(...fadingEnemy.point);ctx.rotate(t);ctx.globalAlpha=1-t;
        ctx.drawImage(img,-42,-80,84,84);ctx.restore();
      }
    }
    [0,1,2].sort((a,b)=>pos[a][1]-pos[b][1]).forEach(i=>{
      const foe=i===2,p=pos[i],u=game.players[i];
      const hp=foe?e.enemyHp:u.hp,max=foe?e.enemyMax:16;
      const actor=actors[i],color=actor.color;
      const size=foe?84:66, id=foe?e.enemyCard:u.card, img=art(id);
      ctx.beginPath();ctx.ellipse(p[0],p[1],size*.4,size*.13,0,0,Math.PI*2);
      ctx.fillStyle="#0d1e2699";ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke();
      const fall=hp?0:reduced||fallen[i]===null?1:Math.max(0,Math.min(1,(now-fallen[i])/950));
      const rise=risen[i]===null||reduced?1:Math.max(0,Math.min(1,(now-risen[i])/680));
      ctx.save();
      const direction=(foe?pos[game.expedition.intent.target][0]-p[0]:enemy[0]-p[0])>=0?1:-1;
      ctx.translate(p[0],p[1]+4);
      if(hp)effects.pose(ctx,i,now,direction,size);
      ctx.rotate((i===1?-1:1)*(fall+(1-rise))*.98);
      ctx.globalAlpha=hp ? .55+.45*rise : 1-fall*(foe?1:.5);
      const bob=hp&&!reduced?Math.sin(now/330+i)*1.8:0;
      if(img.complete&&img.naturalWidth)ctx.drawImage(img,-size/2,-size+4+bob,size,size);
      ctx.restore();
      if(fall>0 && fall<1){
        ctx.save();ctx.globalAlpha=Math.sin(fall*Math.PI);ctx.fillStyle=foe?"#ffdc9d":"#b1dcff";
        for(let k=0;k<9;k++){
          const a=k*2.4, d=(18+3*k)*fall;
          ctx.fillRect(p[0]+Math.cos(a)*d,p[1]-24+Math.sin(a)*d-18*fall,4*(1-fall)+1,4*(1-fall)+1);
        }
        ctx.restore();
      }
      if(rise<1)ring(p,16+rise*35,"rgba(170,255,202,"+(1-rise)+")");
      const y=p[1]-size-7;
      ctx.fillStyle="#122630";ctx.fillRect(p[0]-29,y,58,5);ctx.fillStyle=color;ctx.fillRect(p[0]-29,y,58*hp/max,5);
      ctx.textAlign="center";ctx.font="bold 15px system-ui";ctx.lineWidth=3;ctx.strokeStyle="#172c32";ctx.fillStyle="white";
      const name=actor.mark+" "+actor.label+" · "+actor.name+
        (!hp?(foe?" · 已击倒":ending?" · 倒下":" · 待援"):rise<1?(foe?" · 援军到场":" · 重新站起"):"");
      ctx.strokeText(name,p[0],Math.max(19,y-5));ctx.fillText(name,p[0],Math.max(19,y-5));
    });
    effects.draw(ctx,now,pos);
    ctx.globalAlpha=1;
    showTime(f,tick);
    if(!game.paused||ending)frame=requestAnimationFrame(draw);
  }
  const issue=(value,extra={})=>{
    if(ending||!game.players[game.me].hp||(game.paused&&!game.expedition.field.planning))return;
    duelAudio.unlock();
    if(cue.dataset.mode==="opening")cue.hidden=true;
    send({action:"order",battle:game.expedition.field.battle,value,...extra});
  };
  root.onclick=ev=>{
    const b=ev.target.closest("button");
    if(!b||b.disabled||ending)return;
    if(b.classList.contains("rt-plan"))send({action:"plan",battle:game.expedition.field.battle,value:!game.expedition.field.planning});
    if(b.dataset.order)issue(b.dataset.order);
    if(b.dataset.signal)send({action:"signal",battle:game.expedition.field.battle,value:b.dataset.signal});
  };
  canvas.onpointerdown=ev=>{
    if(ending||ev.button!==0||(game.paused&&!game.expedition.field.planning))return;
    canvas.focus({preventScroll:true});
    const rect=canvas.getBoundingClientRect(), x=Math.round((ev.clientX-rect.left)*900/rect.width),y=Math.round((ev.clientY-rect.top)*440/rect.height);
    const pos=positions(performance.now());
    const hit=i=>Math.hypot(x-pos[i][0],y-(pos[i][1]-24))<40;
    if(hit(2))issue("attack");
    else if(hit(1-game.me))issue(game.players[1-game.me].hp?"cover":"revive");
    else {mark=[x,y];selectedAt=performance.now();issue("move",{x,y});}
  };
  canvas.onkeydown=ev=>{
    const dirs={ArrowUp:[0,-55],ArrowDown:[0,55],ArrowLeft:[-55,0],ArrowRight:[55,0]};
    if(dirs[ev.key]){
      ev.preventDefault();const u=game.expedition.field.units[game.me],d=dirs[ev.key];
      issue("move",{x:Math.max(0,Math.min(900,Math.round(u.x+d[0]))),y:Math.max(0,Math.min(440,Math.round(u.y+d[1])))});
    } else if(/^[1-6]$/.test(ev.key)){ev.preventDefault();root.querySelectorAll("[data-order]")[Number(ev.key)-1].click();}
  };
  update(initial);
  const e=initial.expedition, chapterInfo=expeditionChapters[chapter];
  const introKey="exp-intro:"+initial.id+":"+e.field.battle;
  if(!e.field.planning && e.field.tick<25 && !sessionStorage.getItem(introKey)){
    sessionStorage.setItem(introKey,"1");
    const lineup=query(".rt-lineup");
    for(const a of [actors[initial.me],actors[1-initial.me],actors[2]]){
      const slot=document.createElement("div"), image=document.createElement("img"), name=document.createElement("b"), role=document.createElement("small");
      slot.dataset.side=a.role;slot.style.setProperty("--side",a.color);
      image.src=art(a.card).src;image.alt="";
      name.textContent=a.name;role.textContent=a.mark+" "+a.label;
      slot.append(image,role,name);lineup.append(slot);
    }
    showCue("opening",chapterInfo.label+" · "+chapterInfo.name+" / 第 "+e.stage+" 关",
      expeditionScenes[e.enemy][0],"战斗开始",reduced?1650:2400);
    duelAudio.fieldCue("opening");
  }
  function finish(g){
    ending=true;
    clearTimeout(cueTimer);cue.hidden=true;
    update(g);
    const e=g.expedition, won=e.enemyHp===0 && e.cleared===e.stage && g.players.some(p=>p.hp>0);
    const [title,line]=won?[e.stage===3?chapterInfo.name+"通关":"战斗胜利",expeditionScenes[e.enemy][2]]:expeditionEnding(g);
    query(".rt-intent").textContent=title;
    return new Promise(resolve=>{
      complete=()=>{clearTimeout(cueTimer);clearTimeout(finishTimer);complete=null;resolve();};
      skip.hidden=false;skip.onclick=()=>complete?.();
      cueTimer=setTimeout(()=>{
        const tally="本章已过 "+e.cleared+"/3 关　·　队伍生命 "+g.players.map(p=>p.hp).join(" / ");
        showCue(won?"victory":"closing",chapterInfo.label+" · "+e.enemyName,title,line,0,tally);
        query(".rt-stage").insertAdjacentHTML("afterend",expeditionComboReport(e,comboName));
        if(root.isConnected && (won || g.players.every(p=>p.hp===0)))duelAudio.cue(won?"win":"loss");
        finishTimer=setTimeout(complete,reduced?950:3000);
      },reduced?80:1000);
    });
  }
  return {update,finish,root,stop(){cancelAnimationFrame(frame);clearTimeout(cueTimer);complete?.();}};
}
