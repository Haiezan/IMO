"use strict";
const profileCollection = (() => {
  const labels={avatar:"头像",frame:"头像框",title:"称号",badge:"徽章",background:"档案背景",skin:"主题皮肤"};
  function node(tag,text,cls) {
    const el=document.createElement(tag);
    if(text!==undefined)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  }
  function button(label,fn) {
    const b=node("button",label,"outline");
    b.type="button";b.onclick=fn;return b;
  }
  async function request(p,action,extra={}) {
    const r=await fetch("/api/profile/wardrobe",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({owner:p.owner,action,version:p.version,...extra})});
    const data=await r.json();
    if(!r.ok){const err=Error(data.error||"读取失败，请刷新重试。");err.status=r.status;throw err;}
    return data;
  }
  function mount(host,p,api) {
    const panel=node("section",undefined,"profile-collection");
    host.append(panel);
    const wall=node("div"), stats=node("div"), status=node("p","正在读取荣誉…");
    status.setAttribute("role","status");
    panel.append(node("h3","我的荣誉"),wall,stats,status);
    let loading;
    async function load(){
      if(loading)return loading;
      loading=request(p,"overview").then(data=>{
        if(!panel.isConnected)return;
        const badges=data.badges;
        const pinned=data.identity.style.pins.map(key=>badges.find(x=>x.id===key)).filter(Boolean);
        wall.replaceChildren();
        for(const b of pinned)wall.append(node("span","🏅 "+b.name,"chip"));
        if(!pinned.length)wall.textContent=badges.length?"到衣柜挑选最多三枚徽章。":"获得第一枚成长勋章后，就可以在这里展示。";
        const recent=badges.filter(x=>x.acquired).sort((a,b)=>b.acquired.localeCompare(a.acquired))[0];
        if(recent)wall.append(node("p","最近获得："+recent.name+" · "+recent.acquired));
        const s=data.summary;
        const details=node("details"), list=node("dl",undefined,"profile-metrics");
        details.append(node("summary","成长数据"),list);
        for(const [key,value] of Object.entries({"当前积分":s.points,"累计获分":s.earned,"学习天数":s.days,
          "连续学习天数":s.streak,"奥数原题":s.math,"英语教材知识点":s.english,"已评练习题次":s.attempts,
          "已获成长勋章":badges.length,"已获得的装扮奖励":data.rewardCount})){
          const cell=node("div");cell.append(node("dt",key),node("dd",String(value)));list.append(cell);
        }
        stats.replaceChildren(details);status.textContent="";
      }).catch(error=>{if(panel.isConnected)status.replaceChildren(node("span",error.message+" "),button("重试",load));})
        .finally(()=>{loading=null;});
      return loading;
    }
    const open=button("我的装扮",async()=>{
      open.disabled=true;
      try {const data=await request(p,"open");if(panel.isConnected)closet(data,api);}
      catch(error){status.textContent=error.message==="Failed to fetch"?"连接失败，请检查网络后重试。":error.message;}
      finally{open.disabled=false;}
    });
    host.querySelector(".profile-actions").append(open);
    if(p.style?.allowPhoto)host.querySelector(".profile-actions").append(button("自定义头像",()=>photo(p,api)));
    if(p.style.personalization){
      const actions=host.querySelector(".profile-actions");
      actions.append(button("成长历程",()=>profileJournal.history(p,request)),button("个人设置",()=>profileJournal.settings(p,request,api)));
    }
    load();
  }
  function closet(data,api) {
    const dialog=$("dialog"),box=$("inside");
    let kind="frame",filter="全部",selected=null,busy=false;
    const title=node("h2","我的装扮"), types=node("div",undefined,"profile-actions"), filters=node("select");
    filters.setAttribute("aria-label","筛选装扮");
    for(const f of ["全部","已获得","未解锁","使用中","最近获得"])filters.add(new Option(f,f));
    const list=node("div",undefined,"closet-list"), preview=node("div",undefined,"closet-preview"),msg=node("p");
    msg.setAttribute("role","status");
    for(const [id,label] of Object.entries(labels).filter(([id])=>data.items.some(x=>x.kind===id)))types.append(button(label,()=>{kind=id;selected=null;draw();}));
    box.replaceChildren(title,types,filters,preview,list,msg);
    if(!dialog.open)dialog.showModal();
    async function act(fn) {
      if(busy)return;
      busy=true;msg.textContent="正在保存…";preview.setAttribute("aria-busy","true");
      try {
        if(await fn()===false){msg.textContent="";return;}
        const next=await request(data.identity,"open");
        if(!title.isConnected||!dialog.open)return;
        data=next;api.changed(next.identity);draw();msg.textContent="已保存";
      } catch(error){msg.textContent=error.message;}
      finally{busy=false;preview.removeAttribute("aria-busy");}
    }
    function show(item){
      selected=item.id;preview.replaceChildren();
      const face=node("span",undefined,"profile-face");
      api.face(face,item.kind==="avatar"?item.id:data.identity.avatar);
      face.dataset.frame=item.kind==="frame"?item.id:data.identity.style.frame;
      const line=node("strong",data.identity.displayName+" · "+item.name);
      preview.dataset.background=item.kind==="background"?item.id:(data.identity.style.personalization?.background||"");
      preview.dataset.skin=item.kind==="skin"?item.id:(data.identity.style.personalization?.skin||"");
      preview.append(face,line,node("span",item.condition+(item.target?" · "+item.progress+"/"+item.target:"")));
      if(!item.owned) {
        if(item.price)preview.append(button("兑换 · "+item.price+" 分",()=>act(async()=>{
          if(!confirm("使用 "+item.price+" 积分永久获得「"+item.name+"」？当前有 "+data.summary.points+" 分。"))return false;
          await request(data.identity,"redeem",{item:item.id,requestId:typeof crypto.randomUUID==="function"?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-")});
          await synchronize();
        })));
        return;
      }
      const p=data.identity;
      preview.append(button(item.used?(kind==="avatar"&&item.id==="mountain"?"当前默认头像":"取消佩戴"):(kind==="badge"?"展示到荣誉墙":"使用"),()=>act(async()=>{
        if(kind==="avatar")await api.equip(item.used?"mountain":item.id,p);
        if(["frame","title","background","skin"].includes(kind))await request(p,kind,{item:item.used?"":item.id});
        if(kind==="badge"){
          const valid=p.style.pins.filter(id=>data.items.some(x=>x.id===id&&x.owned));
          await request(p,"pins",{pins:item.used?valid.filter(id=>id!==item.id):[...valid,item.id]});
        }
      })));
      if(kind==="badge"&&item.used)preview.append(button("移到第一位",()=>act(()=>request(p,"pins",
        {pins:[item.id,...p.style.pins.filter(id=>id!==item.id&&data.items.some(x=>x.id===id&&x.owned))]}))));
    }
    function draw(){
      for(const b of types.children)b.setAttribute("aria-pressed",String(b.textContent===labels[kind]));
      let items=data.items.filter(x=>x.kind===kind && (filter==="全部" || (filter==="已获得"&&x.owned) ||
        (filter==="未解锁"&&!x.owned)||(filter==="使用中"&&x.used)||(filter==="最近获得"&&x.acquired&&x.owned)));
      if(filter==="最近获得")items.sort((a,b)=>b.acquired.localeCompare(a.acquired));
      list.replaceChildren();preview.replaceChildren();
      for(const x of items){
        const b=button("",()=>show(x)),visual=node("span");
        if(kind==="avatar"&&x.owned)api.face(visual,x.id);
        else if(kind==="avatar"&&x.id.startsWith("card:")){
          const image=node("img");image.alt="";image.loading="lazy";image.src="/stickers/shadows/"+encodeURIComponent(x.id.slice(5))+".webp";
          image.onerror=()=>{visual.textContent="◇";};visual.append(image);
        }else visual.textContent=x.icon||"◇";
        b.append(visual,node("span",x.name),node("small",x.used?"使用中":x.owned?"已获得":"未解锁"));list.append(b);
      }
      if(items.length)show(items.find(x=>x.id===selected)||items.find(x=>x.used)||items[0]);
      else list.append(node("p","这里还没有符合条件的装扮。"));
    }
    filters.onchange=()=>{filter=filters.value;draw();};draw();
  }
  function photo(p,api) {
    const dialog=$("dialog"),box=$("inside"),file=node("input"),canvas=node("canvas"),msg=node("p");
    file.type="file";file.accept="image/jpeg,image/png";file.setAttribute("aria-label","选择本地图片");
    canvas.width=canvas.height=256;canvas.className="portrait-crop";canvas.setAttribute("aria-label","圆形头像预览");
    const ctx=canvas.getContext("2d"), controls=node("div",undefined,"portrait-controls");
    let img=null,busy=false,sequence=0;
    const sliders=[];
    for(const [label,min,max,initial] of [["缩放",100,300,100],["左右位置",-100,100,0],["上下位置",-100,100,0]]) {
      const wrap=node("label",label),input=node("input");input.type="range";input.min=min;input.max=max;input.value=initial;
      input.oninput=paint;wrap.append(input);controls.append(wrap);sliders.push(input);
    }
    function dimensions(){
      const scale=Math.max(256/img.width,256/img.height)*Number(sliders[0].value)/100;
      return [img.width*scale,img.height*scale];
    }
    function paint(){
      ctx.fillStyle="white";ctx.fillRect(0,0,256,256);
      if(!img)return;
      const [w,h]=dimensions();
      ctx.drawImage(img,(256-w)*(1+Number(sliders[1].value)/100)/2,(256-h)*(1+Number(sliders[2].value)/100)/2,w,h);
    }
    let previous;
    canvas.onpointerdown=e=>{previous=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);};
    canvas.onlostpointercapture=()=>{previous=null;};
    canvas.onpointermove=e=>{
      if(!img||!previous)return;
      const size=dimensions();
      [e.clientX,e.clientY].forEach((v,i)=>{
        if(size[i]>256)sliders[i+1].value=Number(sliders[i+1].value)-(v-previous[i])*256/canvas.clientWidth*200/(size[i]-256);
      });
      previous=[e.clientX,e.clientY];paint();
    };
    const save=button("保存头像",()=>upload(false));save.disabled=true;
    file.onchange=async()=>{
      const seq=++sequence,f=file.files[0];img=null;save.disabled=true;paint();
      if(!f)return;
      try{
        if(!["image/jpeg","image/png"].includes(f.type)||f.size>5*1024*1024)throw Error("请选择 5 MiB 以内的 JPEG 或 PNG 图片。");
        const src=URL.createObjectURL(f),candidate=new Image();
        try{candidate.src=src;await candidate.decode();}finally{URL.revokeObjectURL(src);}
        if(seq!==sequence)return;
        if(candidate.naturalWidth*candidate.naturalHeight>24_000_000)throw Error("图片像素过高，请先缩小图片。");
        img=candidate;sliders.forEach((s,i)=>s.value=i?0:100);paint();save.disabled=false;msg.textContent="";
      }catch(error){if(seq===sequence)msg.textContent=error.message;}
    };
    async function upload(remove){
      if(busy || (!remove&&!img))return;
      busy=true;
      try{
        let r;
        if(remove)r=await fetch("/api/profile/photo/remove",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({owner:p.owner,version:p.version})});
        else{
          const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.88));
          r=await fetch("/api/profile/photo",{method:"POST",headers:{"Content-Type":"image/jpeg","X-Profile-Owner":p.owner,"X-Profile-Version":String(p.version)},body:blob});
        }
        const value=await r.json();if(!r.ok)throw Error(value.error||"保存失败，请重新打开。");
        api.changed(value);if(canvas.isConnected){dialog.close();$("profile-notice").textContent=remove?"已删除自定义头像":"头像已保存";}
      }catch(error){msg.textContent=error.message;}finally{busy=false;}
    }
    msg.setAttribute("role","status");
    box.replaceChildren(node("h2","自定义头像"),node("p","可用自己的画作。仅在自己的学习界面显示。"),file,canvas,controls,save,msg);
    if(p.style.photo)box.append(button("删除已上传头像",()=>{if(confirm("删除已上传的照片？正在使用这张照片时会恢复默认头像。"))upload(true);}));
    if(!dialog.open)dialog.showModal();paint();
  }
  return {mount};
})();
