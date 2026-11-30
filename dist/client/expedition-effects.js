const expeditionSides={
  self:{mark:"◆",label:"自己",color:"#a6f5c5"},
  ally:{mark:"●",label:"队友",color:"#94d4ff"},
  enemy:{mark:"▲",label:"敌方",color:"#ffad90"}
};

function expeditionPartner(card,skills,role,solo){
  const [skill,type,profile]=skills[card.name];
  return {...expeditionSides[role],role,label:solo && role==="ally"?"AI 队友":expeditionSides[role].label,
    name:card.name,card:card.id,skill,type,profile,theme:duelSkillArt(card,skill,type)};
}

function expeditionActors(g,cards,skills){
  return [...g.players.map((p,i)=>expeditionPartner(cards.get(p.card),skills,i===g.me?"self":"ally",g.solo)),
    {...expeditionSides.enemy,role:"enemy",name:g.expedition.field?.waveName||g.expedition.enemyName,card:g.expedition.enemyCard}];
}

function expeditionComboName(actors){
  const [a,b]=actors.slice(0,2).sort((a,b)=>a.card<b.card?-1:a.card>b.card?1:0);
  if(a.card===b.card)return "双重·"+a.skill;
  return (a.profile?.link||a.skill)+"·"+(b.profile?.link||b.skill)+"合鸣";
}

// An impact closes the previous telegraph. The current intent can already describe the next move.
function expeditionAction(ev,actors,previous,current){
  const actor=actors[ev.src];
  let name,kind=ev.kind;
  switch(kind){
    case "shot": name="普通攻击";break;
    case "skill": name=actor.skill;break;
    case "combo": name=expeditionComboName(actors);break;
    case "heal": name="伙伴救援";break;
    case "impact":{
      const intent=previous.field.impact===ev.tick?previous.intent:null;
      if(!ev.hazard && (intent?.damage===0 || (previous.enemy==="bell" && current.bellsBroken>previous.bellsBroken)))return null;
      name=ev.label||intent?.label||"敌方攻击";
      break;
    }
    default:return null;
  }
  let result=kind==="heal"?"+"+ev.amount:ev.amount>0?"−"+ev.amount:"未造成伤害";
  if(ev.absorbed)result+=" · 护盾抵消 "+ev.absorbed;
  if(ev.fractureBonus)result+=" · 破甲 +"+ev.fractureBonus;
  return {...ev,kind,name,result,theme:kind==="impact"?current.enemy:actor.theme,voice:kind==="combo"||kind==="heal"?kind:actor.role,
    heavy:kind==="skill" || (kind==="impact" && (current.stage===3 || name==="蓄力扑击"))};
}

function mountExpeditionEffects(root,initial,actors,reduced){
  const ribbon=root.querySelector(".rt-actions");
  const banner=root.querySelector(".rt-link-cast");
  let bannerUntil=0;
  // Build controls from local catalog text. Role and silhouette remain readable in monochrome.
  const captions=actors.map(a=>{
    const cell=document.createElement("div"), label=document.createElement("small"),
      name=document.createElement("strong"), action=document.createElement("span");
    cell.dataset.side=a.role;cell.style.setProperty("--side",a.color);
    label.textContent=a.mark+" "+a.label;name.textContent=a.name;
    action.textContent=a.role==="enemy"?initial.expedition.intent.label:"待命";
    cell.append(label,name,action);ribbon.append(cell);return action;
  });
  let latest=initial.expedition.field.seq, effects=[];
  const recent=captions.map(el=>el.textContent);
  function update(g,previous,now){
    const e=g.expedition, f=e.field;
    if(f.waveName && actors[2].name!==f.waveName){
      actors[2].name=f.waveName;
      actors[2].card=e.enemyCard;
      captions[2].previousElementSibling.textContent=f.waveName;
      captions[2].textContent=e.intent.label;
    }
    if(!g.paused && e.screen==="battle" && g.phase==="play" && f.aim && e.intent.damage &&
       (!previous.field.aim || previous.field.impact!==f.impact))duelAudio.fieldCue("warning");
    if(!g.paused && f.band && !previous.field.band)duelAudio.fieldCue("warning");
    for(const ev of f.events){
      if(ev.id<=latest)continue;
      latest=ev.id;
      const action=expeditionAction(ev,actors,previous,e);
      if(!action)continue;
      const text=(action.kind==="combo"?"合击 · ":"")+action.name+" · "+action.result;
      const sources=action.kind==="combo"?[0,1]:[action.src];
      for(const i of sources){
        recent[i]=text;
        if(i===2 || action.kind==="combo" || now>=bannerUntil)captions[i].textContent=text;
      }
      // Do not replay a backlog of attacks after suspension or a slow network response.
      if(f.tick-ev.tick>10 || document.hidden)continue;
      action.at=now;
      if(action.kind==="impact" && !ev.hazard && ev.tick===previous.field.impact && previous.field.aim && !previous.field.shape){
        action.aim=previous.field.aim;
      }
      effects.push(action);
      if(action.kind==="combo"){
        banner.querySelector("strong").textContent="双人合击 · "+action.name;
        banner.querySelector("span").textContent=actors[0].skill+" × "+actors[1].skill+(action.effect?" ｜ "+action.effect.text:"");
        banner.hidden=false;bannerUntil=now+1500;
      }
      if(action.kind==="skill" || action.kind==="combo")duelAudio.signature(sources.map(i=>actors[i]));
      else duelAudio.fieldCue(action.voice,action.heavy);
    }
  }
  function pose(ctx,i,now,direction,size){
    if(reduced)return;
    const joint=i!==2 && effects.findLast(a=>a.kind==="combo" && now-a.at<1050);
    const strike=joint || effects.findLast(a=>a.src===i);
    if(!strike)return;
    if(strike.kind==="skill" || strike.kind==="combo"){
      expeditionCastPose(ctx,actors[i],(now-strike.at)/1050,direction,size);
      return;
    }
    const t=Math.max(0,(now-strike.at)/320);
    if(t<1)ctx.translate(direction*Math.sin(t*Math.PI*2)*(1-t)*(strike.heavy?11:7),0);
  }
  function draw(ctx,now,positions){
    if(!banner.hidden && now>=bannerUntil){
      banner.hidden=true;
      for(const i of [0,1])captions[i].textContent=recent[i];
    }
    effects=effects.filter(a=>now-a.at<1050);
    const captionsDrawn=new Set();
    for(const a of effects){
      const t=Math.max(0,(now-a.at)/1050), side=actors[a.src];
      const [tx,ty]=a.aim||positions[a.dest], targetY=ty-(a.aim?0:26);
      const hit=a.amount>0, combo=a.kind==="combo", heal=a.kind==="heal";
      const sources=combo?[0,1]:[a.src];
      ctx.save();ctx.lineCap="round";ctx.lineJoin="round";
      for(const i of sources){
        const source=positions[i], x=source[0], y=source[1]-32;
        const dx=tx-x,dy=targetY-y,d=Math.max(1,Math.hypot(dx,dy)),color=actors[i].color;
        ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(dy,dx));
        const progress=reduced?1:Math.min(1,t/.48);
        const front=progress*d;
        ctx.globalAlpha=Math.min(1,(1-t)*2.2);
        ctx.strokeStyle=color;ctx.fillStyle=color;
        if(a.kind==="impact"){
          // Three falling chevrons followed by a ground shockwave at the locked aim point.
          const end=Math.max(0,front-4);
          ctx.lineWidth=a.heavy?5:3;
          for(let n=0;n<3;n++){
            const s=Math.max(0,end-n*15);
            ctx.beginPath();ctx.moveTo(s-9,-9);ctx.lineTo(s,0);ctx.lineTo(s-9,9);ctx.stroke();
          }
        }else if(heal){
          ctx.setLineDash([4,8]);ctx.lineWidth=3;
          ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(front,0);ctx.stroke();
          ctx.fillRect(front-8,-2,16,4);ctx.fillRect(front-2,-8,4,16);
        }else if(a.kind==="skill" || combo){
          drawExpeditionCast(ctx,actors[i],i,d,t,combo,reduced);
        }else{
          ctx.lineWidth=3;
          if(actors[i].role==="ally")ctx.setLineDash([6,6]);
          ctx.beginPath();ctx.moveTo(Math.max(0,front-53),0);ctx.lineTo(front,0);ctx.stroke();
          ctx.setLineDash([]);ctx.beginPath();
          if(actors[i].role==="self"){
            ctx.moveTo(front+9,0);ctx.lineTo(front-2,-6);ctx.lineTo(front-10,0);ctx.lineTo(front-2,6);ctx.closePath();
          }else ctx.arc(front,0,5,0,2*Math.PI);
          ctx.fill();
        }
        ctx.restore();
      }
      const impactTime=(combo || a.kind==="skill") ? .70 : .4;
      if(t>impactTime || reduced){
        const pulse=reduced?.55:Math.max(0,(t-impactTime)/(1-impactTime));
        ctx.strokeStyle=combo?"#ffe599":side.color;ctx.lineWidth=a.heavy||combo?4:2;
        ctx.globalAlpha=(1-pulse)*.9;
        ctx.beginPath();ctx.ellipse(tx,targetY,10+pulse*(a.heavy?49:26),8+pulse*(a.kind==="impact"?16:22),0,0,2*Math.PI);ctx.stroke();
        if(a.kind==="impact" && a.heavy){
          ctx.beginPath();
          if(a.theme==="thunder"){
            ctx.moveTo(tx+10,targetY-73);ctx.lineTo(tx-9,targetY-40);
            ctx.lineTo(tx+6,targetY-42);ctx.lineTo(tx,targetY);
          }else if(a.theme==="bell" || a.theme==="tide"){
            for(let k=1;k<=2;k++){
              const radius=12+k*12+pulse*22;
              ctx.moveTo(tx+radius,targetY-k*4);ctx.ellipse(tx,targetY-k*4,radius,radius*.48,0,0,2*Math.PI);
            }
          }else{
            for(let k=-1;k<=1;k++){
              ctx.moveTo(tx-23+k*10,targetY+10);ctx.lineTo(tx+4+k*10,targetY-18-pulse*10);
            }
          }
          ctx.stroke();
        }
        if(hit && !reduced){
          ctx.fillStyle=ctx.strokeStyle;
          for(let n=0;n<6;n++){
            const angle=Math.PI*n/3,d=12+pulse*28;
            ctx.fillRect(tx+Math.cos(angle)*d,targetY+Math.sin(angle)*d,4,4);
          }
        }
      }
      // Put each side's caption on its own line when partners stand at the same point.
      if(combo && a.effect && (reduced || t>=impactTime)){
        drawExpeditionComboEffect(ctx,a.effect,positions,[tx,targetY],reduced?1:t);
      }
      if(!captionsDrawn.has(a.voice)){
        captionsDrawn.add(a.voice);
        const [x,y]=positions[a.src],lane=combo?0:side.role==="self"?1:side.role==="ally"?2:0;
        const title=(combo?"◆●":side.mark)+" "+a.name+"  "+a.result;
        ctx.globalAlpha=Math.min(1,(1-t)*3);ctx.textAlign="center";ctx.font="bold 16px system-ui";
        const width=ctx.measureText(title).width+16;
        const cx=Math.max(width/2+2,Math.min(898-width/2,x));
        const cy=Math.min(429,Math.max(18,y+2)+lane*20);
        ctx.fillStyle="#0c202de8";ctx.fillRect(cx-width/2,cy-15,width,20);
        ctx.fillStyle=combo?"#ffe599":side.color;ctx.fillText(title,cx,cy);
      }
      ctx.restore();
    }
  }
  return {update,draw,pose};
}

function drawExpeditionComboEffect(ctx,effect,positions,target,t){
  if(effect.applied===false)return;
  const fracture=effect.kind==="fracture", shield=effect.kind==="shield";
  const color=fracture?"#ffd694":shield?"#9be4ff":"#acffd3";
  const sites=fracture?[target]:positions.slice(0,2);
  ctx.save();ctx.globalAlpha=1;ctx.strokeStyle=color;ctx.lineWidth=3;ctx.textAlign="center";
  sites.forEach(([x,y],i)=>{
    ctx.save();ctx.translate(x,y-(fracture?0:25));
    const lift=(t-.7)*14;
    ctx.beginPath();
    if(fracture){
      ctx.moveTo(-12,-18);ctx.lineTo(2,-5);ctx.lineTo(-4,2);ctx.lineTo(13,18);
      ctx.moveTo(2,-5);ctx.lineTo(13,-9);
    }else if(shield){
      ctx.moveTo(0,-25);ctx.lineTo(23,-17);ctx.lineTo(20,7);
      ctx.quadraticCurveTo(16,20,0,28);ctx.quadraticCurveTo(-16,20,-20,7);ctx.lineTo(-23,-17);ctx.closePath();
      ctx.fillStyle="#6ac6ee36";ctx.fill();
    }else{
      ctx.moveTo(14,-13-lift);ctx.lineTo(30,-13-lift);ctx.moveTo(22,-21-lift);ctx.lineTo(22,-5-lift);
    }
    ctx.stroke();
    const label=fracture?"破甲 · 下次 +"+effect.amount:shield?"护盾 "+effect.amount:"治疗 +"+(effect.gains?.[i]??effect.amount);
    ctx.font="bold 15px system-ui";const w=ctx.measureText(label).width+10;
    ctx.fillStyle="#102834";ctx.fillRect(-w/2,-48,w,20);ctx.fillStyle=color;ctx.fillText(label,0,-33);
    ctx.restore();
  });
  ctx.restore();
}

function expeditionCastPose(ctx,actor,progress,direction,size){
  const keys=duelPoses[actor.profile.motion], rest=[0,0,0,1];
  const t=Math.min(1,Math.max(0,progress))*(keys.length+1);
  const segment=Math.floor(t), f=t-segment, a=keys[segment-1]||rest, b=keys[segment]||rest;
  const [x,y,r,s]=a.map((v,k)=>v+(b[k]-v)*f);
  ctx.translate(x*direction*size*.55,y*size*.7);ctx.rotate(r*direction*Math.PI/180);ctx.scale(s,s);
}

function drawExpeditionCast(ctx,caster,index,distance,t,combo,reduced){
  const phase=reduced?.69:t;
  ctx.beginPath();ctx.arc(0,0,11+Math.sin(phase*Math.PI)*9,0,2*Math.PI);
  ctx.strokeStyle=caster.color;ctx.lineWidth=2;ctx.stroke();
  ctx.save();ctx.scale(30,30);
  drawPartnerSkillFrame(ctx,caster.theme,caster.profile,caster.type,phase,distance/30);
  ctx.restore();
  if(combo){
    const q=reduced?1:Math.min(1,Math.max(0,(t-.28)/.42));
    const arc=(index===0?-1:1)*34;
    ctx.beginPath();ctx.moveTo(0,0);
    ctx.quadraticCurveTo(distance*q/2,arc*q,distance*q,2*arc*q*(1-q));
    ctx.strokeStyle=caster.color;ctx.lineWidth=3;ctx.stroke();
    ctx.beginPath();ctx.arc(distance*q,2*arc*q*(1-q),5,0,Math.PI*2);ctx.fillStyle=caster.color;ctx.fill();
  }
}
