function renderExpeditionComboPreview(slot,team,rules){
  const kind=rules?.pairs[team.map(p=>p.type).sort().join("")], effect=rules?.effects[kind];
  const key=JSON.stringify([team.map(p=>[p.card,p.label]),effect]);
  if(slot.firstElementChild?.dataset.pair===key)return;
  const panel=document.createElement("section");
  panel.className="exp-combo-preview";panel.dataset.pair=key;
  panel.innerHTML='<div class="exp-combo-heading"><div><small>双人合击</small><h4></h4></div>'+
    '<button type="button" class="outline exp-combo-play">预览合击</button></div>'+
    '<p class="exp-combo-rule"><strong></strong> <span></span></p><p class="exp-combo-skills"></p><div class="exp-rehearsal" hidden><canvas role="img"></canvas></div>';
  panel.querySelector("h4").textContent=expeditionComboName(team);
  if(effect){
    panel.querySelector(".exp-combo-rule strong").textContent=effect.name;
    panel.querySelector(".exp-combo-rule span").textContent=effect.description;
  }else panel.querySelector(".exp-combo-rule").hidden=true;
  panel.querySelector(".exp-combo-skills").textContent=team.map(p=>p.skill).join(" × ");
  const stage=panel.querySelector(".exp-rehearsal"), canvas=stage.querySelector("canvas");
  canvas.setAttribute("aria-label",team.map(p=>p.name+"使用"+p.skill).join("，")+"，共同击中训练靶"+(effect?"，演示"+effect.name+"。"+effect.description:""));
  const images=team.map(p=>{
    const img=new Image();img.src="stickers/"+encodeURIComponent(p.card)+".webp";return img;
  });
  slot.replaceChildren(panel);
  const button=panel.querySelector(".exp-combo-play");
  button.onclick=async()=>{
    if(button.disabled)return;
    button.disabled=true;
    const unlocked=duelAudio.unlock();
    await Promise.all([unlocked,...images.map(img=>img.decode().catch(()=>{}))]);
    if(!panel.isConnected){button.disabled=false;return;}
    stage.hidden=false;
    const width=480,height=207,ratio=Math.max(1,canvas.clientWidth/width)*Math.min(2,devicePixelRatio||1);
    canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
    const ctx=canvas.getContext("2d"), reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    const positions=[[83,73],[136,153]], target=[377,99], duration=1050;
    const stopSound=duelAudio.signature(team,duration), start=performance.now();
    function frame(now){
      if(!panel.isConnected || document.hidden){
        stopSound?.();stage.hidden=true;button.disabled=false;return;
      }
      const t=Math.min(1,Math.max(0,(now-start)/duration)), casting=t<1;
      ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);
      ctx.textAlign="center";ctx.lineJoin="round";ctx.lineCap="round";
      ctx.strokeStyle="#d2be8d";ctx.lineWidth=2;
      for(const radius of [11,22]){
        ctx.beginPath();ctx.arc(...target,radius,0,2*Math.PI);ctx.stroke();
      }
      ctx.font="bold 14px system-ui";ctx.fillStyle="#f4ddb7";ctx.fillText("训练靶",target[0],target[1]+43);
      for(const [i,actor] of team.entries()){
        const [x,y]=positions[i],img=images[i];
        ctx.save();ctx.translate(x,y);
        if(casting && !reduced)expeditionCastPose(ctx,actor,t,1,52);
        if(img.naturalWidth)ctx.drawImage(img,-27,-47,54,54);
        else{ctx.fillStyle=actor.color;ctx.font="bold 24px system-ui";ctx.fillText(actor.mark,0,-12);}
        ctx.restore();
        ctx.fillStyle=actor.color;ctx.font="bold 15px system-ui";ctx.fillText(actor.mark+" "+actor.name,x,y+22,146);
        if(casting){
          const dx=target[0]-x,dy=target[1]-(y-22);
          ctx.save();ctx.translate(x,y-22);ctx.rotate(Math.atan2(dy,dx));
          drawExpeditionCast(ctx,actor,i,Math.hypot(dx,dy),t,true,reduced);ctx.restore();
        }
      }
      if(casting && (t>=.70 || reduced)){
        const pulse=reduced?.5:(t-.70)/.30;
        ctx.strokeStyle="rgba(255,220,139,"+(1-pulse)+")";ctx.lineWidth=4;
        ctx.beginPath();ctx.arc(...target,22+pulse*27,0,2*Math.PI);ctx.stroke();
      }
      if(effect && (t>=.70 || reduced)){
        drawExpeditionComboEffect(ctx,{kind,amount:effect.amount},positions,target,reduced?1:t);
      }
      if(casting)requestAnimationFrame(frame);
      else{button.disabled=false;button.textContent="重播合击";}
    }
    frame(start);
  };
}
