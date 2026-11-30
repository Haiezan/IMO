function boxControls(wallet,cards) {
  const options=cards.map(c=>`<option value="${c.id}">${escapeHtml(c.name)} · ${c.tier}${c.count?" · 已收藏":""}</option>`).join("");
  const latest=latestStickerBatch(grade);
  return `<p>选择喜欢的角色，每张 10 星。可用 ${wallet.balance} 星。</p>
    <label>选择角色 <select id="sticker-choice">${options}</select></label>
    <button class="primary" data-draw="1" ${wallet.balance<10||drawingSticker||!cards.length?"disabled":""}>${wallet.balance<10?"星星不足":"兑换所选角色"}</button>
    ${latest?'<button class="outline" data-last-batch>查看上次获得</button>':""}<span id="draw-status" role="status"></span>`;
}

function requestSticker(cards,level,wallet) {
  const id=$("sticker-choice")?.value;
  const card=cards.find(c=>c.id===id);
  if(drawingSticker || !card || wallet.balance<10)return;
  if(confirm("使用 10 颗星兑换「"+card.name+"」？")) openSticker(cards,level,wallet.count+1,1,"basic",id);
}

async function openSticker(cards,level,slot,count,box,choice){
  if(drawingSticker) return;
  drawingSticker=true;
  duelAudio.unlock();
  const account=cacheKey, prefix="draw:"+level+":", receipt="drawbatch:"+level+":"+slot;
  const before={...ownedStickers()};
  let result, message;
  try{
    paintRewards();
    if(cloud){
      if(pendingRows().length) await synchronize();
      if(pendingRows().length) throw Error("请等待作答记录同步后再兑换。");
      const response=await fetch("/api/draw",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({owner,grade:level,slot,count,box,choice})});
      if(response.status===401||response.status===409){location.reload();return;}
      if(response.status===422){await synchronize();throw Error("余额或兑换进度已更新，请重新查看。");}
      if(!response.ok) throw Error();
      result=await response.json();
      if(cacheKey!==account) return;
      if(!Array.isArray(result.cards)){
        await synchronize();
        throw Error("兑换记录已请求同步，请刷新查看。");
      }
      (state.drawBatches||={})[receipt]=result;
      result.cards.forEach((id,i)=>{
        (state.draws||={})[prefix+(slot+i)]=id;
        (state.drawTimes||={})[prefix+(slot+i)]=new Date().toISOString();
      });
      save();
    }else{
      function commit(){
        const book=localDrawBook(), old=book[receipt];
        if(old && old.box===box && old.cards.length===count && old.choice===choice) return old;
        const wallet=stickerWallet(book,level);
        if(slot!==wallet.count+1 || wallet.balance<10) throw Error("余额或兑换进度已更新，请重新查看。");
        if (!cards.some(c=>c.id===choice)) throw Error("请选择图鉴中的角色。");
        book[prefix+slot]=choice;
        const batch={box,cards:[choice],extra:0,choice};
        book[receipt]=batch;
        localStorage.setItem(localDrawKey(),JSON.stringify(book));
        return batch;
      }
      result=navigator.locks?await navigator.locks.request(localDrawKey(),commit):commit();
    }
  }catch(error){message=/[\u3400-\u9fff]/.test(error.message)?error.message:"兑换结果待确认，请重试。";}
  finally{drawingSticker=false;}
  if(page!=="rewards"||level!==grade||account!==cacheKey) return;
  updateHeaderWallet(); paintRewards();
  if(message){if($("draw-status")) $("draw-status").textContent=message;return;}
  showStickerBatch(cards,level,slot,result,before);
}

function latestStickerBatch(level){
  const book=cloud ? state.drawBatches||{} : localDrawBook();
  const prefix="drawbatch:"+level+":";
  let latest=null;
  for(const [key,batch] of Object.entries(book)){
    if(!key.startsWith(prefix)) continue;
    const slot=Number(key.slice(prefix.length));
    if(!latest || slot>latest.slot) latest={slot,batch};
  }
  return latest;
}

function replayLastStickers(cards,level){
  const latest=latestStickerBatch(level);
  if(!latest) return;
  const before={...ownedStickers()};
  latest.batch.cards.forEach((_,i)=>delete before["draw:"+level+":"+(latest.slot+i)]);
  duelAudio.unlock();
  showStickerBatch(cards,level,latest.slot,latest.batch,before,true);
}

function showStickerBatch(cards,level,slot,result,before,replay=false){
  const prefix="draw:"+level+":";
  const copies=new Map(), byId=new Map(cards.map(c=>[c.id,c]));
  Object.values(before).forEach(id=>copies.set(id,(copies.get(id)||0)+1));
  const items=result.cards.map(id=>{
    const card=byId.get(id), count=(copies.get(id)||0)+1;
    copies.set(id,count);
    return {...card,label:count===1?"首次获得":"已拥有 ×"+count};
  });
  revealStickers(items,result.box,replay);
}

