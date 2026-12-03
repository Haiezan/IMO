let stickerCatalog, drawingSticker = false;
const localDrawBook = () => JSON.parse(localStorage.getItem(localDrawKey()) || "{}");
const localDrawKey = () => cacheKey + ":sticker-draws";

function ownedStickers() {
  return cloud ? state.draws || {} : Object.fromEntries(Object.entries(localDrawBook()).filter(([key])=>key.startsWith("draw:")));
}
function stickerWallet(draws, level, wallet) {
  const count = Object.keys(draws).filter(key => key.startsWith(`draw:${level}:`)).length;
  const saved = cloud ? state : read();
  if (saved.confirmedWallet?.accountScope) return {count,balance:saved.confirmedWallet.stars};
  const owned=Object.keys(draws).filter(key=>key.startsWith("draw:")).length;
  const batches=cloud ? saved.drawBatches || {} : localDrawBook();
  const extra=Object.entries(batches).reduce((sum,[key,batch])=>sum+(key.startsWith("drawbatch:") ? batch.extra || 0 : 0),0);
  const sum=values=>Object.values(values || {}).reduce((total,n)=>total+n,0);
  const balance=(wallet || accountWalletFrom(saved)).stars+sum(saved.flightEarned)-owned*10-extra-sum(saved.revivalSpent);
  return {count,balance:Math.max(0,balance)};
}

const rewardPages = ["陈列柜", "里程碑", "称号", ...(lan ? ["奖励商店","成长徽章"] : [])];
const rewardView = {section:rewardPages[0], grade:0, account:"", filters:{}, highlight:null};
let catalogCards, catalogError = false;

function mountRewardBrowser() {
  if (rewardView.grade !== grade || rewardView.account !== cacheKey) {
    rewardView.section = legacyRewardSection(location.hash.slice(1)) || (rewardView.grade ? rewardPages[0] : rewardView.section);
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
  const caption = card.count ? card.tier+" · "+card.role+" · "+card.series+" · ×"+card.count : "未解锁";
  const attrs = preview ? "" : 'id="sticker-'+card.id+'" tabindex="-1"';
  const style = [!card.count && "sticker-locked", card.id===rewardView.highlight && "reward-highlight"].filter(Boolean).join(" ");
  const content = `<img loading="lazy" src="${image}" alt=""><b>${escapeHtml(label)}</b>`;
  const face = card.count
    ? `<button class="character-open" type="button" data-character="${card.id}" aria-label="查看${escapeHtml(label)}的人物介绍">${content}</button>`
    : `<span class="character-face">${content}</span>`;
  return `<figure ${attrs} class="${style}">${face}<figcaption><small>${escapeHtml(caption)}</small></figcaption></figure>`;
}

function updateProfileAvatar() {
  if (lan && studentProfile.avatar) {studentProfile.paint();return;}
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
  if(!card?.count) return;
  const current=lan ? studentProfile.avatar==="card:"+id : state.avatar===id;
  const image="stickers/"+id+".webp";
  $("inside").innerHTML=`<article class="character-card"><img src="${image}" alt="${escapeHtml(card.name)}"><div><small>${escapeHtml(card.series)} · 图鉴 ${String(card.number).padStart(3,"0")}</small><h2>${escapeHtml(card.name)}</h2><p>${escapeHtml(card.bio)}</p><strong>${card.tier} · ${card.role}</strong><ol>${characterAbilities(card).map(a=>"<li>"+escapeHtml(a)+"</li>").join("")}</ol><button class="primary" id="set-avatar" ${current?"disabled":""}>${current?"当前头像":"设为我的头像"}</button><small role="status" id="avatar-status"></small><a href="${escapeHtml(card.source)}" target="_blank" rel="noopener noreferrer">图片来源</a></div></article>`;
  const account=cacheKey;
  $("set-avatar").onclick=async()=>{
    if(account!==cacheKey || !Object.values(ownedStickers()).includes(id)) return;
    if (lan) {
      const button=$("set-avatar"), status=$("avatar-status");
      button.disabled=true;
      try {await studentProfile.useCard(id);button.textContent="当前头像";status.textContent="已设为我的头像";}
      catch(error){status.textContent=error.message;button.disabled=false;}
      return;
    }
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
  const cards=shown.map(r=>`<article class="topic"><h3>${r.name}</h3><p class="meta">${growthLabels[r.m]} ${Math.min(r.value,r.n)} / ${r.n}</p><span class="chip">${r.done?"已解锁":"奖励 5 星"}</span></article>`).join("");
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
  const attributeFilter=(label,values)=>'<label class="reward-filter">'+label+' <select data-filter="'+label+'">'+["全部",...values].map(v=>'<option '+((rewardView.filters[label]||"全部")===v?"selected":"")+'>'+v+'</option>').join("")+'</select></label>';
  const matchesAttribute=(label,value)=>!rewardView.filters[label]||rewardView.filters[label]==="全部"||rewardView.filters[label]===value;
  const shown=cards.filter(card=>matchesFilter("陈列柜",card.count>0)&&matchesAttribute("品质",card.tier)&&matchesAttribute("类型",card.role)).sort((a,b)=>Number(b.count>0)-Number(a.count>0)||a.number-b.number);
  const shelf=shown.length?'<div class="sticker-shelf">'+shown.map(card=>stickerFigure(card)).join("")+'</div>':
    cards.length?'<p class="empty">当前筛选下暂无图鉴。</p>':catalogError?'<p>图鉴加载失败。<button class="textbtn" data-retry data-action-icon title="重新加载图鉴" aria-label="重新加载图鉴"><svg class="action-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg#refresh"/></svg></button></p>':'<p>正在加载图鉴…</p>';
  const navigation = '<div class="reward-pages" role="group" aria-label="奖励分类">'+rewardPages.map(name=>
    `<button type="button" data-reward-page="${name}" aria-pressed="${rewardView.section===name}">${name}</button>`
  ).join("")+'</div>';
  const familySection=lan && ["成长徽章","奖励商店"].includes(rewardView.section);
  panel.innerHTML=navigation+(familySection ? '<div id="family-reward-section"></div>' : rewardView.section==="陈列柜" ?
    `<section class="card sectiongap" id="cabinet" tabindex="-1" aria-label="陈列柜"><div class="cardtop"><h2>陈列柜</h2><small>已收藏 ${recent.length} / ${cards.length} 款</small></div>${boxControls(wallet,cards)}<div class="cabinet-filters">${filterSelect("陈列柜")}${attributeFilter("品质",characterTiers)}${attributeFilter("类型",Object.keys(characterRoles))}</div>${shelf}</section>` : achievementSection(rewardView.section,s));
  if (familySection) AtlasCenter.familyPage();
  if ($("family-box-controls")) mountFamilyBoxes(cards);
  preview.onclick=panel.onclick=e=>{
    const b=e.target.closest("button");
    if(!b) return;
    if(b.dataset.rewardPage) {
      rewardView.section=b.dataset.rewardPage;
      paintRewards();
      panel.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    } else if(b.dataset.character) characterCard(b.dataset.character);
    else if(b.hasAttribute("data-show-cabinet")) openCabinet();
    else if(b.hasAttribute("data-retry")) renderStickers();
    else if(b.hasAttribute("data-last-batch") && cards.length) replayLastStickers(cards);
    else if(b.dataset.draw) requestSticker(cards,grade,wallet,Number(b.dataset.draw));
  };
  panel.onchange=e=>{
    if(!e.target.dataset.filter) return;
    rewardView.filters[e.target.dataset.filter]=e.target.value;
    rewardView.highlight=null;
    paintRewards();
  };
}
function openCabinet(id) {
  rewardView.section="陈列柜";
  rewardView.filters["陈列柜"]="已获得";
  if(id){delete rewardView.filters["品质"];delete rewardView.filters["类型"];}
  rewardView.highlight=id||null;
  paintRewards();
  const target=id?$("sticker-"+id):$("cabinet");
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:id?"center":"start"});
}

addEventListener("storage", event => {
  if (!cloud && event.key === localDrawKey()) {
    updateHeaderWallet();
    if (page === "rewards") renderStickers();
  }
});
