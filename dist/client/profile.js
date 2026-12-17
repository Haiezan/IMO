"use strict";
const studentProfile = (() => {
  let current, presets = {}, editing = false, dirty = false, saving = false;
  const esc = value => escapeHtml(String(value));
  const invalid = /[<>\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u;
  function face(node, id) {
    if (node.dataset.face === id) return;
    node.dataset.face = id;
    const preset = presets[id] || presets.mountain || ["探索者","⛰️"];
    node.textContent = ({owl:"🦉",comet:"☄️"})[id] || preset[1];
    if (id.startsWith("card:") || id.startsWith("photo:")) {
      const img = document.createElement("img");
      img.alt = "";
      img.onerror = () => { if (node.contains(img)) node.textContent = preset[1]; };
      img.src = id.startsWith("photo:") ? "/api/profile/photo?revision="+encodeURIComponent(id.slice(6)) : "/stickers/" + encodeURIComponent(id.slice(5)) + ".webp";
      img.loading="lazy";
      node.replaceChildren(img);
    }
  }
  function paint() {
    if (!current) return;
    document.documentElement.dataset.skin=current.style?.personalization?.skin||"";
    $("account-name").textContent = current.displayName;
    $("account-name").title = current.displayName;
    const greeting=document.querySelector("[data-profile-greeting]");
    if(greeting) greeting.textContent=current.displayName+"，你好！";
    document.querySelectorAll("[data-profile-avatar]").forEach(node => {face(node,current.avatar);node.dataset.frame=current.style?.frame||"";});
  }
  function accept(value, catalog) {
    if (!value || value.owner !== owner || (current && value.version < current.version)) return;
    if (catalog) presets = catalog;
    const changed = !current || current.version !== value.version || current.avatar !== value.avatar ||
      JSON.stringify(current.style)!==JSON.stringify(value.style) || current.growth?.xp !== value.growth?.xp || current.growth?.title !== value.growth?.title;
    const newHome=current && current.style?.personalization?.subject!==value.style?.personalization?.subject;
    current = value;
    paint();
    if(newHome && document.querySelector("[data-profile-greeting]"))AtlasCenter.home();
    else if(changed && document.querySelector("[data-study-reminder]"))profileJournal.reminder();
    if (changed && !editing && document.querySelector("#profile-card")) mount();
  }
  async function refresh() {
    if (!lan || !owner) return;
    const response = await fetch("/api/profile",{cache:"no-store"});
    if (response.status === 401) { location.reload(); return; }
    if (!response.ok) throw Error("读取失败，请检查网络后重试。");
    const value = await response.json();
    if (value.owner !== owner) { location.reload(); return; }
    accept(value);
  }
  async function save(values) {
    const response = await fetch("/api/profile",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)});
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) await refresh();
      if (response.status === 409) await refresh();
      throw Error(result.error || "保存失败，请重新登录或稍后重试。");
    }
    accept(result);
    try { localStorage.setItem("atlas-profile-change",JSON.stringify([owner,result.version])); } catch {}
  }
  function payload(source, changes) {
    const {owner,version,nickname,signature,interests,goal,avatar} = source;
    return {owner,version,nickname,signature,interests,goal,avatar,...changes};
  }
  function notice(message) {
    const status = $("profile-notice");
    if (status) status.textContent = message;
  }
  function leave() {
    if (saving || (dirty && !confirm("还有修改未保存。要放弃修改吗？"))) return false;
    editing = dirty = false;
    return true;
  }
  function mount() {
    const host = $("profile-card");
    if (!host || !current) return;
    const p = current;
    host.dataset.background=p.style?.personalization?.background||"";
    host.innerHTML = '<div class="profile-id"><span class="profile-face" data-profile-avatar></span><div><h2></h2><p></p></div></div>'+
      '<p class="profile-note"></p><div class="profile-growth"></div><div class="profile-actions"><button type="button" class="primary">编辑档案</button><button type="button" class="outline">更换头像</button></div><p role="status" id="profile-notice"></p>';
    host.querySelector("h2").textContent = p.displayName;
    host.querySelector(".profile-id p").textContent = p.signature || "还没有写签名";
    host.querySelector(".profile-note").textContent = [p.grade+" 年级",...p.interests,p.goal && "目标："+p.goal].filter(Boolean).join(" · ");
    if (p.growth) {
      const {level,title,xp,start,end}=p.growth;
      const growth=host.querySelector(".profile-growth"), bar=document.createElement("progress");
      bar.max=Math.max(1,end-start);bar.value=Math.max(0,xp-start);bar.setAttribute("aria-label","当前等级经验");
      growth.append(document.createTextNode("Lv. "+level+(p.style?.hideTitle ? "" : " · "+title)+" · "+xp+" XP"),bar);
    }
    const [edit,avatar] = host.querySelectorAll("button");
    edit.onclick = () => editor(host,p,false);
    avatar.onclick = () => editor(host,p,true);
    if(lan){
      const report=document.createElement("button");
      report.type="button";report.className="outline";report.textContent="打字报告";
      report.onclick=()=>{
        sessionStorage.setItem(cacheKey+":park-app:"+grade,"chase");
        sessionStorage.setItem(cacheKey+":chase-report","1");
        go("games");
      };
      const transit=document.createElement("button");
      transit.type="button";transit.className="outline";transit.textContent="地铁成就";
      transit.onclick=()=>{
        sessionStorage.setItem(cacheKey+":park-app:"+grade,"metro");
        sessionStorage.setItem(cacheKey+":metro-medals","1");
        go("games");
      };
      host.querySelector(".profile-actions").append(report,transit);
    }
    if(document.documentElement.dataset.magic){
      const shelf=document.createElement("button");
      shelf.type="button";shelf.className="outline";shelf.textContent="我的魔法作品馆";
      shelf.onclick=()=>openMagicShelf(shelf);
      host.querySelector(".profile-actions").append(shelf);
    }
    if(p.style) profileCollection.mount(host,p,{face,equip:(id,source)=>save(payload(source,{avatar:id})),changed:value=>{
      const unchanged=current?.version===value.version;
      accept(value);
      if(unchanged && $("profile-card")&&!editing)mount();
      try {localStorage.setItem("atlas-profile-change",JSON.stringify([owner,value.version]));} catch {}
    }});
    paint();
  }
  function editor(host,p,pickAvatar) {
    editing = true;
    let selected = p.avatar;
    const fields = [["nickname","昵称",16,p.nickname],["signature","个性签名",48,p.signature],
                    ["interests","兴趣爱好（用顿号分隔）",0,p.interests.join("、")],["goal","学习目标",40,p.goal]];
    host.innerHTML = '<form class="profile-form"><h2>编辑档案</h2><p>'+p.grade+' 年级 · 年级由家长管理</p><fieldset><legend>我的头像</legend><div class="profile-picker"></div></fieldset>'+
      fields.map(([id,label,max,value])=>'<label>'+label+'<input name="'+id+'" value="'+esc(value)+'" autocomplete="off"><small></small></label>').join("")+
      '<div class="profile-tags" aria-label="常用兴趣"></div><div class="profile-actions"><button class="primary">保存档案</button><button type="button" class="outline" data-cancel>取消</button></div><p role="status" id="profile-notice"></p></form>';
    const form = host.firstElementChild, picker = form.querySelector(".profile-picker");
    const ids = [...Object.keys(presets), ...new Set(Object.values(ownedStickers()).map(id=>"card:"+id))];
    if (!ids.includes(selected)) ids.push(selected);
    for (const id of ids) {
      const btn = document.createElement("button"), icon = document.createElement("span");
      btn.type="button"; btn.className="profile-choice"; btn.value=id;
      const name = ({owl:"阅读小鸮",comet:"星轨探索者"})[id] || (id.startsWith("photo:")?"自定义头像":"") || presets[id]?.[0] || catalogCards?.find(c=>c.id===id.slice(5))?.name || "收藏人物 "+id.slice(5);
      face(icon,id); btn.append(icon,document.createTextNode(name));
      btn.setAttribute("aria-pressed",String(id===selected));
      btn.onclick=()=>{ selected=id; for(const item of picker.children) item.setAttribute("aria-pressed",String(item===btn)); validate(); };
      picker.append(btn);
    }
    function values() {
      const get = key => form.elements[key].value.trim();
      return payload(p,{nickname:get("nickname"),signature:get("signature"),goal:get("goal"),
        interests:[...new Set(get("interests").split(/[、,，]/u).map(t=>t.trim()).filter(Boolean))],avatar:selected});
    }
    function validate() {
      const next=values();
      for(const [key,,max] of fields) {
        const input=form.elements[key], count=[...input.value.trim()].length;
        let error=invalid.test(input.value) ? "请使用单行文字，去掉控制字符和尖括号。" : "";
        if(max && count>max) error="字数已超出限制";
        if(key==="interests" && (next.interests.length>5 || next.interests.some(t=>[...t].length>10))) error="最多五项，每项最多十个字";
        input.setCustomValidity(error);
        input.nextElementSibling.textContent=error || (max ? count+" / "+max : next.interests.length+" / 5 项");
      }
      dirty=JSON.stringify(next)!==JSON.stringify(payload(p,{}));
    }
    for (const tag of ["数学","阅读","太空","英语","运动"]) {
      const button=document.createElement("button");
      button.type="button"; button.textContent=tag;
      button.onclick=()=>{
        const tags=values().interests;
        form.elements.interests.value=(tags.includes(tag)?tags.filter(t=>t!==tag):[...tags,tag]).join("、");
        validate();
      };
      form.querySelector(".profile-tags").append(button);
    }
    form.oninput=validate; validate();
    form.querySelector("[data-cancel]").onclick=()=>{ if(leave()) {mount();host.querySelector("button").focus();} };
    form.onsubmit=async event=>{
      event.preventDefault();validate();
      if(saving || !form.reportValidity())return;
      const next=values();
      if(current.version!==p.version){
        if(!confirm("其他页面已修改档案。要将当前表单覆盖到最新版本吗？"))return;
        next.version=current.version;
      }
      saving=true;
      for(const control of form.elements)control.disabled=true;
      try {
        await save(next); dirty=editing=false; mount(); notice("档案已保存"); host.querySelector("button").focus();
      } catch(error) {notice(error.message==="Failed to fetch"?"连接失败，修改仍保留在此页面。":error.message);}
      finally {saving=false;for(const control of form.elements)control.disabled=false;}
    };
    (pickAvatar ? picker.querySelector('[aria-pressed="true"]') : form.elements.nickname)?.focus();
  }
  addEventListener("beforeunload",event=>{if(dirty){event.preventDefault();event.returnValue="";}});
  addEventListener("storage",event=>{if(event.key==="atlas-profile-change")refresh().catch(()=>{});});
  return {accept,paint,mount,leave,get editing(){return editing;},get avatar(){return current?.avatar;},get preferences(){return current?.style?.personalization;},
    useCard:id=>save(payload(current,{avatar:"card:"+id}))};
})();
