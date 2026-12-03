function boxControls(wallet,cards) {
  if(document.documentElement.dataset.familyBoxes==="1") {
    return '<div id="family-box-controls" aria-live="polite">正在核对账号星数…</div>'+
      (latestStickerBatch()?'<button type="button" class="outline" data-last-batch>查看上次获得</button>':"");
  }
  const options=cards.map(c=>`<option value="${c.id}">${escapeHtml(c.name)} · ${c.tier}${c.count?" · 已收藏":""}</option>`).join("");
  const latest=latestStickerBatch();
  return `<p>选择喜欢的角色，每张 10 星。可用 ${wallet.balance} 星。</p>
    <label>选择角色 <select id="sticker-choice">${options}</select></label>
    <button class="primary" data-draw="1" ${wallet.balance<10||drawingSticker||!cards.length?"disabled":""}>${wallet.balance<10?"星星不足":"兑换所选角色"}</button>
    ${latest?'<button class="outline" data-last-batch>查看上次获得</button>':""}<span id="draw-status" role="status"></span>`;
}

let loadedBoxes, loadingBoxes, boxMidnightTimer;
function mountFamilyBoxes(cards, refresh=false) {
  const host=$("family-box-controls");
  if(!host||!cards.length)return;
  const account=owner, level=grade, key=account+":"+level;
  if(refresh)loadedBoxes=null;
  async function load(){
    const response=await fetch("/api/growth?view=boxes",{cache:"no-store"});
    if(!response.ok)throw Error("暂时无法读取盲盒规则，请重试。");
    return response.json();
  }
  if(loadedBoxes?.key===key && Date.now()-loadedBoxes.at<15000){
    renderFamilyBoxes(host,loadedBoxes.info,cards);
    return;
  }
  if(loadingBoxes?.key!==key){
    const job={key, promise:load()};
    loadingBoxes=job;
    job.promise.finally(()=>{if(loadingBoxes===job)loadingBoxes=null;}).catch(()=>{});
  }
  loadingBoxes.promise.then(info=>{
    if(account!==owner||level!==grade||!host.isConnected)return;
    loadedBoxes={key,at:Date.now(),info};
    renderFamilyBoxes(host,info,cards);
  }).catch(error=>{
    if(!host.isConnected)return;
    host.textContent=error.message+" ";
    const retry=document.createElement("button");
    retry.type="button";retry.textContent="重试";retry.onclick=()=>mountFamilyBoxes(cards,true);
    host.append(retry);
  });
}

function renderFamilyBoxes(host,info,cards) {
  const limits=info.controls;
  clearTimeout(boxMidnightTimer);
  const nextDay=Date.parse(limits.day+"T00:00:00+08:00")+86400000;
  const untilMidnight=nextDay-Date.now();
  if(Number.isFinite(untilMidnight)){
    // Allow a second for the host's new Beijing day. A skewed device may use manual refresh.
    boxMidnightTimer=setTimeout(()=>{
      if(host.isConnected && !drawingSticker)mountFamilyBoxes(cards,true);
    },untilMidnight>0?untilMidnight+1000:60000);
  }
  const pendingKey=cacheKey+":pending-sticker-box";
  const readPending=()=>JSON.parse(sessionStorage.getItem(pendingKey)||"null");
  const lastKind=host.querySelector("[data-box-kind]")?.value;
  const lastCount=host.querySelector("[data-box-count]")?.value;
  host.innerHTML='<label>盲盒 <select data-box-kind></select></label> '+
    '<label>张数 <select data-box-count><option value="1">单抽 · 1 张</option><option value="10">十连 · 10 张</option></select></label>'+
    '<p data-price></p><p data-weights class="meta"></p><details><summary>角色目录与抽取规则</summary><div data-pools></div></details>'+
    '<p data-limit class="meta"></p><button type="button" class="outline" data-refresh-box>刷新今日额度</button> '+
    '<button type="button" class="primary" data-confirm-box></button><output data-box-status role="status"></output>';
  const find=sel=>host.querySelector(sel);
  const kind=find("[data-box-kind]"), quantity=find("[data-box-count]"), confirmBox=find("[data-confirm-box]");
  for(const [key,box] of Object.entries(info.boxes))kind.add(new Option(box.name,key));
  if(lastKind && info.boxes[lastKind])kind.value=lastKind;
  quantity.options[1].disabled=!limits.tenEnabled || (limits.remaining!==null && limits.remaining<10);
  if(lastCount==="10" && !quantity.options[1].disabled)quantity.value="10";
  find("[data-refresh-box]").onclick=event=>{
    event.currentTarget.disabled=true;
    mountFamilyBoxes(cards,true);
  };
  const pools=find("[data-pools]");
  for(const tier of info.tiers){
    const line=document.createElement("p");
    line.textContent=tier+"（还缺 "+info.pools[tier].missing+" / "+info.pools[tier].size+"） · "+
      cards.filter(c=>c.tier===tier).map(c=>c.name).join("、");
    pools.append(line);
  }
  const rule=document.createElement("p");
  rule.textContent="先抽品质，再从账号该品质尚未拥有的角色中等概率选择。若还缺 k 个，每个缺失角色的概率为品质概率除以 k。该品质集齐后等概率抽取全部角色，重复只增加收藏份数。十连每张独立，无额外保底。";
  pools.prepend(rule);
  function probability(p,n){return ((1-(1-p/100)**n)*100).toFixed(2)+"%";}
  function describe(){
    const pending=readPending();
    if(pending){
      kind.value=pending.box;quantity.value=String(pending.count);
    }
    kind.disabled=quantity.disabled=Boolean(pending);
    const box=info.boxes[kind.value], n=Number(quantity.value), cost=box.price*n;
    const high=box.weights[3]+box.weights[4];
    find("[data-weights]").textContent=info.tiers.map((t,i)=>t+" "+box.weights[i]+"%").join(" · ")+
      "。单张 SSR 或 UR "+high+"%。十连至少一张 SSR 或 UR "+probability(high,10)+"，至少一张 UR "+probability(box.weights[4],10)+"。";
    find("[data-price]").textContent="每张 "+box.price+" 星 · 本批 "+cost+" 星 · 账号可用 "+info.balance+
      (cost>info.balance?" 星，还差 "+(cost-info.balance)+" 星。":" 星，抽取后剩 "+(info.balance-cost)+" 星。");
    const quota=limits.remaining===null?"今日已用 "+limits.dayUsed+" 张，每日不限。":"今日已用 "+limits.dayUsed+" / "+limits.dailyLimit+" 张，剩余 "+limits.remaining+" 张。";
    const status=limits.enabled?quota:"家长已关闭盲盒。";
    find("[data-limit]").textContent=status+"北京时间每天 0 点重置。";
    confirmBox.textContent=pending?"核对上次抽取结果":"核对并确认";
    confirmBox.disabled=drawingSticker||(!pending&&(!limits.enabled||(limits.remaining!==null && n>limits.remaining)||(n===10&&!limits.tenEnabled)||cost>info.balance));
    find("[data-refresh-box]").disabled=drawingSticker;
    return {box,n,cost};
  }
  kind.onchange=quantity.onchange=describe;
  confirmBox.onclick=async()=>{
    if(drawingSticker)return;
    const {box,n,cost}=describe();
    let payload=readPending();
    if(!payload){
      if(confirmBox.disabled || !confirm(box.name+" · "+n+" 张，共 "+cost+" 星。余额 "+info.balance+" → "+(info.balance-cost)+
          " 星。"+(limits.remaining===null?"每日不限。":"今日剩余 "+limits.remaining+" → "+(limits.remaining-n)+" 张。")+"确认抽取？"))return;
      payload={owner,grade,box:kind.value,count:n,slot:info.nextSlot,requestId:uniqueId(),
        ruleVersion:info.ruleVersion,catalogVersion:info.catalogVersion};
      sessionStorage.setItem(pendingKey,JSON.stringify(payload));
    }
    drawingSticker=true;confirmBox.disabled=true;
    const before={...ownedStickers()}, message=find("[data-box-status]");
    try{
      const response=await fetch("/api/draw",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const result=await response.json();
      if(!response.ok){
        if(response.status>=400 && response.status<500 && response.status!==401)sessionStorage.removeItem(pendingKey);
        throw Error(result.error||"请求尚未确认，请核对上次抽取结果。");
      }
      if(typeof result.requestId!=="string"||result.requestId!==payload.requestId||
          !Array.isArray(result.cards)||result.cards.length!==payload.count)throw Error("收据仍待核对。");
      if(owner!==payload.owner)return;
      const prefix="draw:"+result.grade+":";
      result.cards.forEach((id,i)=>{
        delete before[prefix+(result.slot+i)];
        (state.draws||={})[prefix+(result.slot+i)]=id;
        (state.drawTimes||={})[prefix+(result.slot+i)] ??= new Date().toISOString();
      });
      (state.drawBatches||={})["drawbatch:"+result.grade+":"+result.slot]=result;
      save();
      sessionStorage.removeItem(pendingKey);
      loadedBoxes=null;
      await synchronize();
      if(page==="rewards"&&owner===payload.owner){
        updateHeaderWallet();paintRewards();
        showStickerBatch(cards,result.grade,result.slot,result,before);
      }
    }catch(error){
      message.textContent=error.message||"连接中断，请核对上次抽取结果。";
      loadedBoxes=null;
      if(!readPending()){
        confirmBox.textContent="刷新余额与设置";confirmBox.onclick=()=>mountFamilyBoxes(cards,true);
      }
    }finally{
      drawingSticker=false;
      if(host.isConnected){
        if(!readPending()&&confirmBox.textContent==="刷新余额与设置")confirmBox.disabled=false;
        else describe();
      }
    }
  };
  describe();
  if($("available-stars"))$("available-stars").textContent=info.balance;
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
      await synchronize();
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

function latestStickerBatch(){
  const book=cloud ? state.drawBatches||{} : localDrawBook();
  let latest=null;
  for(const [key,batch] of Object.entries(book)){
    const parts=/^drawbatch:([1-8]):([1-9]\d*)$/.exec(key);
    if(!parts)continue;
    const level=Number(parts[1]),slot=Number(parts[2]);
    const stamp=cloud ? state.drawTimes?.["draw:"+level+":"+slot] || "" : "";
    const time=/^\d+$/.test(stamp)?Number(stamp)/(stamp.length===19?1e6:1):Date.parse(stamp)||0;
    if(!latest || time>latest.time || (time===latest.time && (level!==latest.level || slot>=latest.slot)))
      latest={slot,batch,level,time};
  }
  return latest;
}

function replayLastStickers(cards){
  const latest=latestStickerBatch();
  if(!latest) return;
  const before={...ownedStickers()};
  latest.batch.cards.forEach((_,i)=>delete before["draw:"+latest.level+":"+(latest.slot+i)]);
  duelAudio.unlock();
  showStickerBatch(cards,latest.level,latest.slot,latest.batch,before,true);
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

