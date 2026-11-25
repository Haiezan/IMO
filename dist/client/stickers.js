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

const rewardView = {grade:0, account:"", filters:{}, highlight:null};
let catalogCards, catalogError = false;

function mountRewardBrowser() {
  if (rewardView.grade !== grade || rewardView.account !== cacheKey) {
    rewardView.grade = grade;
    rewardView.account = cacheKey;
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
  const image = "stickers/" + (card.count ? "" : "shadows/") + card.id + ".webp";
  const label = card.count ? card.name : "图鉴 " + String(card.number).padStart(3,"0");
  const caption = card.count ? card.series+" · ×"+card.count : "未解锁";
  const attrs = preview ? "" : 'id="sticker-'+card.id+'" tabindex="-1"';
  const style = [!card.count && "sticker-locked", card.id===rewardView.highlight && "reward-highlight"].filter(Boolean).join(" ");
  return `<figure ${attrs} class="${style}"><button class="character-open" type="button" data-character="${card.id}" aria-label="查看${escapeHtml(label)}的人物介绍"><img loading="lazy" src="${image}" alt=""><b>${escapeHtml(label)}</b></button><figcaption><small>${escapeHtml(caption)}</small></figcaption></figure>`;
}

function updateProfileAvatar() {
  const id = state.avatar;
  const usable = typeof id==="string" && /^[a-z0-9-]+$/.test(id) && Object.values(ownedStickers()).includes(id);
  document.querySelectorAll("[data-profile-avatar]").forEach(node=>{
    if (node.dataset.shown === (usable ? id : "")) return;
    node.dataset.shown = usable ? id : "";
    if (!usable) {node.textContent="学";return;}
    const img=document.createElement("img");
    img.src="stickers/"+id+".webp";
    img.alt="我的人物头像";
    node.replaceChildren(img);
  });
}

function characterCard(id) {
  const card=collection().cards.find(c=>c.id===id);
  if(!card) return;
  const current=state.avatar===id;
  const image="stickers/"+(card.count?"":"shadows/")+id+".webp";
  $("inside").innerHTML=`<article class="character-card"><img src="${image}" alt="${escapeHtml(card.name)}"><div><small>${escapeHtml(card.series)} · 图鉴 ${String(card.number).padStart(3,"0")}</small><h2>${escapeHtml(card.name)}</h2><p>${escapeHtml(card.bio)}</p><button class="primary" id="set-avatar" ${!card.count||current?"disabled":""}>${!card.count?"获得后可设为头像":current?"当前头像":"设为我的头像"}</button><small role="status" id="avatar-status"></small><a href="${escapeHtml(card.source)}" target="_blank" rel="noopener noreferrer">图片来源</a></div></article>`;
  const account=cacheKey;
  $("set-avatar").onclick=()=>{
    if(account!==cacheKey || !Object.values(ownedStickers()).includes(id)) return;
    state=read();
    state.avatar=id;
    queueRow("avatar",id);
    save();
    updateProfileAvatar();
    $("set-avatar").disabled=true;
    $("set-avatar").textContent="当前头像";
    $("avatar-status").textContent="已设为我的头像";
  };
  if(!$("dialog").open) $("dialog").showModal();
}

function filterSelect(group) {
  return '<label class="reward-filter">显示 <select data-filter="'+group+'" aria-label="筛选'+group+'">'+
    ["全部","已获得","未获得"].map(f=>'<option '+((rewardView.filters[group]||"全部")===f?"selected":"")+'>'+f+'</option>').join("")+'</select></label>';
}
function matchesFilter(group,owned) {
  const value=rewardView.filters[group]||"全部";
  return value==="全部" || (value==="已获得")===owned;
}

function achievementSection(group,s) {
  const rules=growthRules[group].map(([name,m,n])=>({name,m,n,value:s[m],done:s[m]>=n}));
  const unlocked=rules.filter(r=>r.done).length;
  if(group==="里程碑") rules.sort((a,b)=>Number(a.done)-Number(b.done)||Math.min(1,b.value/b.n)-Math.min(1,a.value/a.n));
  const shown=rules.filter(r=>matchesFilter(group,r.done));
  const cards=shown.map(r=>`<article class="topic"><h3>${r.name}</h3><p class="meta">${growthLabels[r.m]} ${Math.min(r.value,r.n)} / ${r.n}</p><span class="chip">${r.done?"已解锁 · 已获 5 星":"奖励 5 星"}</span></article>`).join("");
  return `<section class="card sectiongap" aria-label="${group}"><div class="cardtop"><h2>${group}</h2><small>${unlocked} / ${rules.length}</small></div>${group==="称号"?'<p>当前称号：'+activeTitle(s)+'</p>'+filterSelect(group):""}${cards?'<div class="topicgrid">'+cards+'</div>':'<p class="empty">当前筛选下暂无称号。</p>'}</section>`;
}

function paintRewards() {
  const panel=$("reward-browser"), preview=$("recent-stickers");
  if (!panel || !preview) return;
  const {cards,recent}=collection();
  preview.hidden=!recent.length;
  preview.innerHTML=recent.length?'<div class="cardtop"><h2>我的图鉴</h2><button class="textbtn" data-show-cabinet>查看全部</button></div><div class="sticker-shelf recent-shelf">'+recent.slice(0,6).map(c=>stickerFigure(c,true)).join("")+'</div>':"";
  const s=stats(), wallet=stickerWallet(ownedStickers(),grade);
  $("available-stars").textContent=wallet.balance;
  const shown=cards.filter(card=>matchesFilter("陈列柜",card.count>0)).sort((a,b)=>Number(b.count>0)-Number(a.count>0)||a.number-b.number);
  const shelf=shown.length?'<div class="sticker-shelf">'+shown.map(card=>stickerFigure(card)).join("")+'</div>':
    cards.length?'<p class="empty">当前筛选下暂无图鉴。</p>':catalogError?'<p>图鉴加载失败。<button class="textbtn" data-retry>重新加载</button></p>':'<p>正在加载图鉴…</p>';
  panel.innerHTML=achievementSection("里程碑",s)+achievementSection("称号",s)+
    `<section class="card sectiongap" id="cabinet" tabindex="-1" aria-label="陈列柜"><div class="cardtop"><h2>陈列柜</h2><small>已收藏 ${recent.length} / ${cards.length} 款</small></div><button class="primary" id="draw-sticker" ${drawingSticker||wallet.balance<stickerPrice||!cards.length?"disabled":""}>抽盲盒 · 10 颗星</button> <span class="meta" id="draw-status" role="status">${wallet.balance<stickerPrice?"还差 "+(stickerPrice-wallet.balance)+" 颗星":""}</span>${filterSelect("陈列柜")}${shelf}</section>`;
  preview.onclick=panel.onclick=e=>{
    const b=e.target.closest("button");
    if(!b) return;
    if(b.dataset.character) characterCard(b.dataset.character);
    else if(b.hasAttribute("data-show-cabinet")) openCabinet();
    else if(b.hasAttribute("data-retry")) renderStickers();
    else if(b.id==="draw-sticker") openSticker(cards,grade,wallet.count+1);
  };
  panel.onchange=e=>{
    if(!e.target.dataset.filter) return;
    rewardView.filters[e.target.dataset.filter]=e.target.value;
    rewardView.highlight=null;
    paintRewards();
  };
}
function openCabinet(id) {
  rewardView.filters["陈列柜"]="已获得";
  rewardView.highlight=id||null;
  paintRewards();
  const target=id?$("sticker-"+id):$("cabinet");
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
