let stickerCatalog, drawingSticker = false;
const stickerPrice = 10;
const localDrawKey = () => cacheKey + ":sticker-draws";

function ownedStickers() {
  return cloud ? state.draws || {} : JSON.parse(localStorage.getItem(localDrawKey()) || "{}");
}
function stickerWallet(draws, level) {
  const count = Object.keys(draws).filter(key => key.startsWith(`draw:${level}:`)).length;
  const saved=read();
  const wallet=walletFor((saved.logs||[]).filter(a=>a.grade===level),saved.exchanges?.[level]);
  return {count, balance:wallet.stars-count*stickerPrice};
}

const rewardTabs = ["里程碑","称号","陈列柜"];
const rewardView = {grade:0, account:"", tab:"里程碑", pages:{}, filters:{}, highlight:null};
let catalogCards, catalogError = false;

function mountRewardBrowser() {
  if (rewardView.grade !== grade || rewardView.account !== cacheKey) {
    rewardView.grade = grade;
    rewardView.account = cacheKey;
    rewardView.pages = {};
    rewardView.filters = {};
    rewardView.highlight = null;
  }
  paintRewards();
  renderStickers();
}

async function renderStickers() {
  const panel = $("reward-browser");
  if (!panel) return;
  try {
    stickerCatalog ||= fetch("stickers/catalog.json").then(r => {
      if (!r.ok) throw Error();
      return r.json();
    });
    catalogCards = await stickerCatalog;
    catalogError = false;
  } catch {
    catalogError = true;
    stickerCatalog = undefined;
  }
  if (panel.isConnected) paintRewards();
}

function collection() {
  const records = Object.entries(ownedStickers());
  if (cloud) records.sort(([a],[b]) => String(state.drawTimes?.[a] || "~").localeCompare(String(state.drawTimes?.[b] || "~")));
  const copies = new Map(), recent = new Set();
  for (const [,id] of records.reverse()) {
    copies.set(id,(copies.get(id)||0)+1);
    recent.add(id);
  }
  const catalog = catalogCards || [];
  const cards = catalog.map((card,i)=>({...card, number:i+1, count:copies.get(card.id)||0}));
  const byCard = new Map(cards.map(card=>[card.id,card]));
  return {cards, recent:[...recent].map(id=>byCard.get(id)).filter(Boolean)};
}

function stickerFigure(card, preview=false) {
  if (!card.count) return `<figure class="sticker-locked"><img loading="lazy" src="stickers/shadows/${card.id}.webp" alt=""><figcaption><b>未解锁</b><small>图鉴 ${String(card.number).padStart(3,"0")}</small></figcaption></figure>`;
  const attrs = preview ? "" : `id="sticker-${card.id}" tabindex="-1" class="${card.id===rewardView.highlight?"reward-highlight":""}"`;
  return `<figure ${attrs}><img loading="lazy" src="stickers/${card.id}.webp" alt=""><figcaption><b>${escapeHtml(card.name)}</b><small>${escapeHtml(card.series)} · ×${card.count}</small>${preview?"":`<a href="${escapeHtml(card.source)}" target="_blank" rel="noopener noreferrer">图片来源</a>`}</figcaption></figure>`;
}

function ownedFilter(owned) {
  const filter = rewardView.filters[rewardView.tab] || "全部";
  return filter==="全部" || (filter==="已获得")===owned;
}

function cabinetCards(cards) {
  return cards.filter(c=>ownedFilter(c.count>0)).sort((a,b)=>Number(b.count>0)-Number(a.count>0) || a.number-b.number);
}

function paged(items, size, markup, grid) {
  const key=rewardView.tab, pages=Math.max(1, Math.ceil(items.length/size));
  const current=rewardView.pages[key]=Math.min(pages,rewardView.pages[key]||1);
  if (!items.length) return '<p class="empty">当前筛选下暂无内容。</p>';
  return '<div class="'+grid+'">'+items.slice((current-1)*size,current*size).map(item=>markup(item)).join("")+'</div>'+
    `<div class="reward-pager"><button class="outline" data-step="-1" ${current===1?"disabled":""}>上一页</button><span aria-live="polite">第 ${current} / ${pages} 页</span><button class="outline" data-step="1" ${current===pages?"disabled":""}>下一页</button></div>`;
}

function paintRewards() {
  const panel=$("reward-browser"), preview=$("recent-stickers");
  if (!panel || !preview) return;
  const {cards,recent}=collection();
  preview.hidden=!recent.length;
  preview.innerHTML= recent.length ? '<div class="cardtop"><h2>我的图鉴</h2><button class="textbtn">查看全部</button></div><div class="sticker-shelf recent-shelf">'+recent.slice(0,6).map(c=>stickerFigure(c,true)).join("")+'</div>' : "";
  if(recent.length) preview.querySelector("button").onclick=()=>openCabinet();
  const tab=rewardView.tab, s=stats();
  let content='<div class="reward-tabs" role="group" aria-label="奖励分类">'+rewardTabs.map(name=>
    `<button type="button" class="outline" data-reward-tab="${name}" aria-pressed="${name===tab}">${name}</button>`).join("")+'</div>';
  if(tab==="陈列柜"){
    const wallet=stickerWallet(ownedStickers(),grade);
    content+=`<div class="cardtop"><h2>贴图盲盒</h2><span class="chip">可用 ${wallet.balance} 颗星</span></div><button class="primary" id="draw-sticker" ${drawingSticker||wallet.balance<stickerPrice||!cards.length?"disabled":""}>抽盲盒 · 10 颗星</button> <span class="meta" id="draw-status" role="status">${wallet.balance<stickerPrice?"还差 "+(stickerPrice-wallet.balance)+" 颗星":""}</span><div class="sectionhead"><h2>我的陈列柜</h2><small>已收藏 ${recent.length} / ${cards.length} 款</small></div>`;
  } else if(tab==="称号") content+='<div class="cardtop"><h2>当前称号</h2><span class="chip">'+activeTitle(s)+'</span></div>';
  if(tab!=="里程碑") content+='<label class="reward-filter">显示 <select aria-label="筛选'+tab+'">'+["全部","已获得","未获得"].map(f=>'<option '+((rewardView.filters[tab]||"全部")===f?'selected':'')+'>'+f+'</option>').join("")+'</select></label>';
  if(tab==="陈列柜") content+=cards.length?paged(cabinetCards(cards),12,stickerFigure,"sticker-shelf"):catalogError?'<p>图鉴加载失败。<button class="textbtn" data-retry>重新加载</button></p>':'<p>正在加载图鉴…</p>';
  else {
    let rules=growthRules[tab].map(([name,m,n])=>({name,m,n,value:s[m],done:s[m]>=n}));
    if(tab==="里程碑") rules.sort((a,b)=>Number(a.done)-Number(b.done)||Math.min(1,b.value/b.n)-Math.min(1,a.value/a.n));
    else rules=rules.filter(r=>ownedFilter(r.done));
    content+=paged(rules,6,r=>`<section class="topic"><h3>${r.name}</h3><p class="meta">${growthLabels[r.m]} ${Math.min(r.value,r.n)} / ${r.n}</p><span class="chip">${r.done?"已解锁 · 已获 5 星":"奖励 5 星"}</span></section>`,"topicgrid");
  }
  panel.innerHTML=content;
  panel.onclick=e=>{
    const b=e.target.closest("button");
    if(!b) return;
    if(b.dataset.rewardTab){rewardView.tab=b.dataset.rewardTab;paintRewards();}
    else if(b.dataset.step){rewardView.pages[tab]+=Number(b.dataset.step);rewardView.highlight=null;paintRewards();}
    else if(b.hasAttribute("data-retry")) renderStickers();
    else if(b.id==="draw-sticker") openSticker(cards,grade,stickerWallet(ownedStickers(),grade).count+1);
  };
  panel.onchange=e=>{if(e.target.matches("select")){rewardView.filters[tab]=e.target.value;rewardView.pages[tab]=1;rewardView.highlight=null;paintRewards();}};
}

function openCabinet(id) {
  rewardView.tab="陈列柜";
  rewardView.filters["陈列柜"]="已获得";
  const cards=cabinetCards(collection().cards);
  const index=id?cards.findIndex(c=>c.id===id):0;
  rewardView.pages["陈列柜"]=1+Math.floor(Math.max(0,index)/12);
  rewardView.highlight=id||null;
  paintRewards();
  const target=id?$("sticker-"+id):$("reward-browser");
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:id?"center":"start"});
}

async function openSticker(cards, level, slot) {
  if (drawingSticker) return;
  drawingSticker = true;
  $("draw-sticker").disabled = true;
  const key = `draw:${level}:${slot}`;
  let message = "", id;
  try {
    if (cloud) {
      if (pendingRows().length) {
        await synchronize();
        if (pendingRows().length) throw Error("请等待作答记录同步后再抽取。");
      }
      const response = await fetch("/api/draw", {method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({owner, grade:level, slot})});
      if (response.status === 401 || response.status === 409) { location.reload(); return; }
      if (response.status === 422) { await synchronize(); throw Error("星星余额已更新，请查看后再抽取。"); }
      if (!response.ok) throw Error();
      id = (await response.json()).card;
      (state.draws ||= {})[key] = id;
      (state.drawTimes ||= {})[key] ||= new Date().toISOString();
      save();
    } else {
      const draw = () => {
        const draws = ownedStickers();
        if (draws[key]) return draws[key];
        const wallet = stickerWallet(draws, level);
        if (wallet.count + 1 !== slot || wallet.balance < stickerPrice) throw Error("星星余额已更新。");
        draws[key] = cards[Math.floor(Math.random() * cards.length)].id;
        localStorage.setItem(localDrawKey(), JSON.stringify(draws));
        return draws[key];
      };
      id = navigator.locks ? await navigator.locks.request(localDrawKey(), draw) : draw();
    }
  } catch (error) {
    message = error.message && /[\u3400-\u9fff]/.test(error.message) ? error.message : "抽取结果待确认，请重试。";
  } finally {
    drawingSticker = false;
  }
  if (page !== "rewards" || level !== grade) return;
  await renderStickers();
  if (message) { if ($("draw-status")) $("draw-status").textContent = message; return; }
  const card = cards.find(item => item.id === id);
  $("inside").innerHTML = `<div class="sticker-reveal"><h2>抽到了${card.name}！</h2>
    <img src="stickers/${card.id}.webp" alt="${card.name}"><p>${card.series} · 已放入我的陈列柜</p>
    <button class="primary">查看陈列柜</button></div>`;
  $("inside").querySelector("button").onclick = () => {
    $("dialog").close();
    openCabinet(card.id);
  };
  if (!$("dialog").open) $("dialog").showModal();
}
addEventListener("storage", event => {
  if (!cloud && page === "rewards" && event.key === localDrawKey()) renderStickers();
});
