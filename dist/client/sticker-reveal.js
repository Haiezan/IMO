const stickerScores={
  N:{symbol:"•",notes:[196],wave:"triangle",interval:.1,tail:.07,duration:800},
  R:{symbol:"○",notes:[523,659],wave:"sine",interval:.14,tail:.25,duration:1100},
  SR:{symbol:"✦",notes:[440,554,659],wave:"triangle",interval:.14,tail:.32,duration:1500},
  SSR:{symbol:"◆",notes:[330,494,660],wave:"sine",interval:.23,tail:.42,duration:2000},
  UR:{symbol:"◎",notes:[523,659,784,1047],wave:"sine",interval:.14,tail:.62,duration:2600}
};
document.addEventListener("click",event=>{
  const control=event.target.closest(".box-reveal [data-audio], #cabinet [data-audio]");
  if(control) duelAudio.toggle(control);
});

function revealStickers(items,box,replay=false){
  const inside=$("inside"), dialog=$("dialog");
  const reduced=document.documentElement.dataset.motion==="reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const top=Math.max(...items.map(c=>characterTiers.indexOf(c.tier)));
  const feature=items.length===1||top>=2?items.findIndex(c=>characterTiers.indexOf(c.tier)===top):-1;
  inside.innerHTML=`<section class="box-reveal"><header><h2>${replay?"收藏记录":"已兑换角色"}</h2>${duelAudio.soundButton("effects")} <button data-skip>跳过动画</button></header><div class="box-stage" aria-live="polite"><div class="box-parcel" data-box-grade="${box}"><i></i><b>✦</b></div></div><div class="box-results ${items.length===1?"box-solo":""}"></div><button class="primary" data-cabinet hidden>查看陈列柜</button></section>`;
  const root=inside.firstElementChild, grid=root.querySelector(".box-results"), stage=root.querySelector(".box-stage");
  const skip=root.querySelector("[data-skip]"), cabinet=root.querySelector("[data-cabinet]");
  const cues=[];
  let timer;
  function stop(){clearTimeout(timer);cues.splice(0).forEach(cancel=>cancel?.());dialog.removeEventListener("close",closed);}
  function closed(){if(!dialog.open) stop();}
  dialog.addEventListener("close",closed);
  function face(card){return `<img src="stickers/${card.id}.webp" alt=""><strong>${escapeHtml(card.name)}</strong><small>${card.tier} · ${card.label}</small>`;}
  grid.innerHTML=items.map((_,i)=>`<button disabled aria-label="第 ${i+1} 张待揭晓">✦</button>`).join("");
  function show(i){
    const card=items[i],btn=grid.children[i];
    btn.className="box-card tier-"+card.tier;
    btn.innerHTML=face(card);
    btn.removeAttribute("aria-label");
  }
  function finish(){
    stop();items.forEach((_,i)=>{show(i);grid.children[i].disabled=false;});
    stage.hidden=true;skip.hidden=true;cabinet.hidden=false;
    grid.onclick=e=>{const btn=e.target.closest("button");if(btn) characterCard(items[Array.from(grid.children).indexOf(btn)].id);};
  }
  function play(i){
    if(!dialog.open || !root.isConnected){stop();return;}
    if(i===items.length){finish();return;}
    const card=items[i],full=i===feature,score=stickerScores[card.tier];
    const duration=reduced?110:full?score.duration:195;
    stage.innerHTML=`<div class="box-focus tier-${card.tier}" style="--duration:${duration}ms"><i aria-hidden="true">${score.symbol}</i>${face(card)}</div>`;
    show(i);cues.push(duelAudio.stickerCue(score,!full));
    timer=setTimeout(()=>play(i+1),duration);
  }
  skip.onclick=finish;
  cabinet.onclick=()=>{dialog.close();openCabinet(items.length===1?items[0].id:null);};
  if(!dialog.open)dialog.showModal();
  if(replay||reduced){finish();cabinet.focus();return;}
  skip.focus();
  cues.push(duelAudio.stickerCue(stickerScores.N,true));
  timer=setTimeout(()=>play(0),reduced?30:300);
}

