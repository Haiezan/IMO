/* Paintbrush workspace. No artwork, task payload or recovery key in learning progress. */
"use strict";
(() => {
const modes={free:"自由创作",daily:"每日主题",guide:"跟着画",color:"涂色乐园",complete:"创意补全",story:"故事绘画",family:"亲子创作"};
const challenges=["设计一辆会飞的车，它的车轮还能做什么？","画一座未来城市，给行人留一条小路。","谁来守护森林？画出你的机器人。","试着造一座不怕大风的高楼。","小鱼今天发现了什么宝藏？","给飞船设计一扇特别的窗。","小动物迷路了，画一条回家的路。","如果小猫会飞，它想给谁送信呢？"];
const escape=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const date=s=>new Date(s*1000).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
const btn=(cmd,label,cls="",extra="")=>'<button type="button" class="'+cls+'" data-mp="'+cmd+'" '+extra+'>'+escape(label)+'</button>';
const options=(items,selected)=>Object.entries(items).map(([k,n])=>'<option value="'+escape(k)+'" '+(String(selected)===k?"selected":"")+'>'+escape(n)+'</option>').join("");
const sizes=n=>(n/1048576).toFixed(1)+" MiB";
const active=t=>["Pending","Queued","Running"].includes(t.state);

async function drafts(owner,request){
  if(!window.crypto?.subtle || !window.indexedDB)throw Error("需要 HTTPS 或本机浏览器才能加密保存本机草稿。");
  const k=await request("recovery");
  const key=await crypto.subtle.importKey("raw",Uint8Array.from(atob(k.key),c=>c.charCodeAt(0)),"AES-GCM",false,["encrypt","decrypt"]);
  const db=await new Promise((resolve,reject)=>{
    const open=indexedDB.open("imo-magic-drafts",1);
    open.onupgradeneeded=()=>open.result.createObjectStore("copies");
    open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error);
  });
  const tx=(method,...args)=>new Promise((resolve,reject)=>{
    const t=db.transaction("copies",method.startsWith("get")?"readonly":"readwrite");
    const r=t.objectStore("copies")[method](...args);
    t.oncomplete=()=>resolve(r.result);t.onabort=()=>reject(t.error);
  });
  const prefix=owner+":";
  const aad=id=>new TextEncoder().encode(prefix+id);
  return {
    async list(){return (await tx("getAllKeys",IDBKeyRange.bound(prefix,prefix+"\uffff"))).map(k=>k.slice(prefix.length));},
    async read(id){
      const {iv,bytes}=await tx("get",prefix+id);
      const data=await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:aad(id)},key,bytes);
      return JSON.parse(new TextDecoder().decode(data));
    },
    async put(id,data){
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const bytes=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(id)},key,new TextEncoder().encode(JSON.stringify(data)));
      await tx("put",{iv,bytes},prefix+id);
    },
    remove:id=>tx("delete",prefix+id),close:()=>db.close()
  };
}

window.mountMagic=function(host,{owner,showClock,live,parkClient,shelf=false,tasks=false}){
  const root=document.createElement("div");root.className="magic-studio";host.replaceChildren(root);
  root.innerHTML='<div class="mp-main"></div><p class="mp-status" role="status"></p>';
  const el=s=>root.querySelector(s), main=el(".mp-main"), note=el(".mp-status");
  let closed=false,epoch=0,summary,local,editor,poll,lease,job,loadError,busy=false,stage;
  const cache="magic-active:"+owner, client=parkClient||uid(), stack=new AbortController();
  const alive=()=>!closed&&live()&&root.isConnected;
  const say=(msg,error=false)=>{if(alive()){note.textContent=msg;note.classList.toggle("mp-error",error);}};
  const error=e=>say(e.message||"暂时无法连接家庭主机，请稍后重试。",true);
  const url=(name,params={})=>"/api/magic/"+name+"?"+new URLSearchParams({...params,owner});
  async function api(name,params={},body=false){
    const r=await fetch(body?"/api/magic/"+name:url(name,params),body?{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...params,owner}),
      keepalive:name==="session"&&params.action==="stop"}:{cache:"no-store"});
    const out=await r.json().catch(()=>({}));
    if(r.status===401||r.status===403&&out.error?.startsWith("账号已切换")){
      if(alive()){await flush();location.reload();}
      throw Error("请重新登录。");
    }
    if(!r.ok)throw Object.assign(Error(out.error||"家庭主机暂时无法回应。"),{status:r.status});
    return out;
  }
  const put=(name,p)=>api(name,p,true);
  const works=p=>put("works",{request:uid(),...p});
  const asset=(w,kind="thumb",version=w.version)=>escape(url("asset",{id:w.id,kind,version}));
  const download=(w,version=w.version,kind="image")=>{
    const file=(w.title.replace(/[\\/:*?"<>|]/g,"_")||"画作")+"-v"+version+(kind==="bundle"?".zip":".png");
    return '<a class="mp-btn" href="'+asset(w,kind,version)+'" download="'+escape(file)+'">'+(kind==="bundle"?"下载作品包":"下载图片")+'</a>';
  };
  const card=w=>'<button class="mp-tile" type="button" data-mp="detail" data-work="'+escape(w.id)+'">'+
    '<img loading="lazy" src="'+asset(w)+'" alt=""><strong>'+escape(w.favorite?"★ "+w.title:w.title)+'</strong><small>'+
    (w.draft?"草稿":w.kind==="image"?"AI 辅助":"原画")+' · '+date(w.updated)+'</small></button>';
  const top=title=>'<div class="mp-row mp-top">'+(shelf?btn("close","关闭"):btn("home","画室首页"))+'<h2>'+escape(title)+'</h2>'+
    btn("shelf","作品馆")+btn("tasks","魔法消息"+(summary.unread?" · "+summary.unread:""))+'</div>';
  const mark=()=>'<div class="mp-stamps"><b>'+summary.growth.title+'</b><span>'+summary.growth.stamps+' 枚印记</span>'+
    (summary.growth.next?'<progress aria-label="创作印记" value="'+summary.growth.stamps+'" max="'+summary.growth.next+'"></progress>':'')+
    '<small>'+escape(summary.growth.badges.join(" · ")||"画好第一幅，收获第一笔纪念章")+'</small></div>';
  const today=()=>challenges[Math.floor(Date.parse(summary.day)/86400000)%challenges.length];
  function stop(){
    const prev=lease;lease=null;
    if(prev)put("session",{action:"stop",client,generation:prev}).catch(()=>{});
  }
  function freeze(reason){
    stop();
    if(stage){
      stage.container.inert=true;
      el('[data-mp="resumeLife"]').hidden=false;
    }
    if(editor){
      const c=el(".mp-board");if(c)c.inert=true;
      const b=el('[data-mp="resume"]');if(b)b.hidden=false;
      flush().catch(error);
    }
    if(reason)say(reason,true);
  }
  async function begin(){
    if(lease)return;
    const n=epoch, r=await put("session",{action:"open",client});
    if(n!==epoch||!alive()||document.hidden){
      put("session",{action:"stop",client,generation:r.generation}).catch(()=>{});
      throw Error("请重新打开画板。");
    }
    lease=r.generation;showClock?.(r.clock);
    if(stage){
      stage.container.inert=false;
      el('[data-mp="resumeLife"]').hidden=true;
    }
    if(editor){el(".mp-board").inert=false;el('[data-mp="resume"]').hidden=true;}
  }
  let ticking=false;
  const heartbeat=setInterval(async()=>{
    if(!lease||document.hidden||ticking||!alive())return;
    ticking=true;const token=lease;
    try{
      const r=await put("session",{client,generation:token,action:"pulse"});
      if(token===lease)showClock?.(r.clock);
    }catch(e){
      if(lease===token){
        if(e.status===403&&editor)await save(true).catch(()=>{});
        freeze((e.status?e.message:"连接中断。")+" 请点继续。");
      }
    }finally{ticking=false;}
  },8000);
  const start=()=>{
    stage?.destroy();stage=null;
    clearTimeout(poll);job=null;stop();say("");
    return ++epoch;
  };
  async function home(){
    const n=start();
    const [s,a,ids]=await Promise.all([api("summary"),api("works",{action:"list"}),local?local.list():[]]);
    if(!alive()||n!==epoch)return;
    summary=s;
    const can=!s.archive&&s.policy.drawing;
    main.innerHTML='<div class="mp-row mp-top"><button type="button" data-park="home">返回乐园</button><h2>神笔马良</h2>'+
      btn("shelf","我的魔法作品馆")+btn("tasks","魔法消息"+(s.unread?" · "+s.unread:""))+'</div>'+
      (ids.length?'<div class="mp-panel"><b>有 '+ids.length+' 份本机草稿</b>　保留到同步成功。'+ids.map((id,i)=>'<div class="mp-row">'+
        btn("recover","恢复草稿 "+(i+1),"",'data-copy="'+escape(id)+'"')+btn("forget","移除本机副本","",'data-copy="'+escape(id)+'"')+'</div>').join("")+'</div>':"")+
      '<div class="mp-hero"><div><small>今日挑战 · '+escape(s.day)+'</small><h2>'+escape(today())+'</h2>'+
      (can?'<div class="mp-row">'+btn("free","开始绘画","mp-gold")+btn("daily","接受挑战")+btn("import","导入或拍照")+'</div>':'<p>画室已暂停，仍可查看和下载作品。</p>')+
      '</div><img src="magic-cat.svg" alt="抱着信封的飞猫"></div>'+
      (can?'<div class="mp-row">'+Object.entries(modes).slice(2).map(([k,v])=>btn(k,v)).join("")+'</div>':"")+
      '<div class="mp-pair"><div class="mp-panel"><h3>魔法书</h3><p>'+
      (s.policy.vision?"画好后，家里的电脑可以猜猜你画了什么。":"识物尚未开启，你可以自己给画取名。")+
      (s.policy.beautify?" 还可以试试 AI 配色。":"")+'</p>'+
      (s.life?btn("characters",can?"生命魔法 · 我的角色":"我的角色","mp-primary"):"")+'</div>'+mark()+'</div>'+
      '<div class="mp-row"><h3>最近创作</h3>'+btn("shelf","查看全部")+'</div>'+
      (a.items.length?'<div class="mp-grid">'+a.items.slice(0,4).map(card).join("")+'</div>':'<p>画好第一幅，放在自己的作品馆里。</p>');
    if(loadError)say(loadError,true);
  }
  let query={q:"",kind:"all",sort:"updated",page:1},detail,version;
  async function gallery(){
    const n=start(),a=await api("works",{action:"list",...query});
    if(!alive()||n!==epoch)return;
    main.innerHTML=top("我的魔法作品馆")+'<form class="mp-row" data-search>'+
      (summary.life?btn("characters","我的角色"):"")+'<input type="search" placeholder="搜索作品" aria-label="搜索作品" maxlength="60" value="'+escape(query.q)+'">'+
      '<select aria-label="按类型筛选">'+options({all:"全部",favorite:"收藏",draft:"草稿",drawing:"原画",image:"美化图"},query.kind)+'</select>'+
      '<select aria-label="排序">'+options({updated:"最近修改",created:"最近创建",title:"按名称"},query.sort)+'</select><button>查找</button></form>'+
      '<small>'+a.total+' 件作品 · 已用 '+sizes(a.usage)+' / '+sizes(a.limit)+'</small><div class="mp-grid">'+a.items.map(card).join("")+'</div>'+
      (!a.items.length?'<p>这里暂时没有相符的作品。</p>':'')+
      '<div class="mp-row">'+(a.page>1?btn("prev","上一页"):"")+(a.total>a.page*20&&a.items.length?btn("next","下一页"):"")+'</div>';
    const f=el("[data-search]");
    f.onsubmit=e=>{e.preventDefault();query={q:f[0].value,kind:f[1].value,sort:f[2].value,page:1};gallery().catch(error);};
    f.onchange=e=>{if(e.target.tagName==="SELECT")f.requestSubmit();};
  }
  async function inspect(id,v){
    const n=start(),a=await api("works",{action:"detail",id});
    if(!alive()||n!==epoch)return;
    const w=detail=a.work;version=v||w.version;
    main.innerHTML=top(w.title)+'<div class="mp-pair"><img class="mp-view" alt="选中的作品版本" src="'+asset(w,"image",version)+'">'+
      '<div class="mp-panel"><p>'+escape(modes[w.mode])+' · '+(w.draft?"草稿":w.kind==="image"?"AI 辅助":"原画")+' · '+date(w.updated)+'</p>'+
      '<label>创作时间轴 <select data-version>'+options(Object.fromEntries(a.versions.map(x=>[x.version,"第 "+x.version+" 版 · "+date(x.created)])),version)+'</select></label>'+
      '<div class="mp-row">'+(summary.life&&summary.policy.drawing&&!summary.archive&&w.kind==="drawing"&&
        a.versions.some(x=>x.version===version&&!x.draft)?btn("life","生命魔法 · 动起来","mp-gold")+btn("relief","制作立体浮雕"):"")+
        (!summary.archive?btn("edit",version===w.version?"继续画":"从这版另存","mp-primary")+(w.draft?"":btn("magic","使用魔法"))+btn("copy","复制")+
        btn("favorite",w.favorite?"取消收藏":"收藏")+btn("rename","改名"):"")+download(w,version)+download(w,version,"bundle")+btn("remove","删除")+'</div>'+
      '<small>只对本人及获得授权的家长可见。换一版编辑不会覆盖原图。</small></div></div>'+
      (a.related.length?'<h3>关联作品</h3><div class="mp-grid">'+a.related.map(card).join("")+'</div>':"");
    el("[data-version]").onchange=e=>inspect(id,Number(e.target.value)).catch(error);
  }
  async function characters(){
    const n=start(),{items}=await api("life",{action:"list"});
    if(!alive()||epoch!==n)return;
    const play=!summary.archive&&summary.policy.drawing;
    const labels={jump:"跳跃",fly:"飞翔",dance:"跳舞",swim:"游泳"};
    main.innerHTML=top("我的角色")+
      '<div class="mp-panel"><h3>生命魔法</h3><p>'+
      (play?"选一幅已保存的原画，给它起个昵称，试试跳跃、游泳或飞翔。动作由这台设备制作，不花魔法能量。":"画室已暂停，你仍可以查看原画或删除角色。")+
      '</p>'+(play?'<div class="mp-row">'+btn("pickLife","挑选原画","mp-gold")+
        (!shelf?btn("free","画个新伙伴"):"")+'</div>':"")+'</div>'+
      '<div class="mp-grid">'+items.map(c=>{
        const attrs='data-work="'+escape(c.work)+'" data-version="'+c.version+'" data-revision="'+c.revision+'"';
        return '<div class="mp-panel"><button type="button" class="mp-tile" data-mp="'+(play?"playLife":"lifeSource")+'" '+attrs+'>'+
          '<img loading="lazy" alt="" src="'+asset({id:c.work},"thumb",c.version)+'"><strong>'+escape(c.name)+'</strong>'+
          '<small>'+labels[c.actionName]+' · 原画第 '+c.version+' 版</small></button><div class="mp-row">'+
          (play?btn("lifeSource","查看原画","",attrs):"")+btn("removeLife","删除角色","",attrs)+'</div></div>';
      }).join("")+'</div>';
  }
  async function playable(id,v){
    if(!summary.life||summary.archive||!summary.policy.drawing)return false;
    const a=await api("works",{action:"detail",id});
    return a.work.kind==="drawing"&&a.versions.some(item=>item.version===v&&!item.draft);
  }
  async function life(id,v,relief=false){
    if(!await playable(id,v))throw Error("请先挑选一幅已保存的原画。");
    if(!alive())return;
    const n=start(), ref={work:id,version:v};
    const title=relief?"立体浮雕":"生命魔法";
    main.innerHTML=top(title)+'<p role="status">正在准备作品…</p>';
    try{
      await begin();
      const {card}=relief?{}:await api("life",{action:"detail",...ref});
      if(!alive()||epoch!==n)return;
      const image=new Image();
      image.src=url("asset",{id,version:v,kind:"image"});
      await Promise.all([image.decode(),loadParkApp(relief?"magic_relief":"magic_life")]);
      if(!alive()||epoch!==n)return;
      if(!lease)throw Error("舞台已暂停，请重新打开。");
      main.innerHTML='<div class="mp-row">'+btn("characters","我的角色")+btn("lifeSource","查看原画","",
          'data-work="'+escape(id)+'" data-version="'+v+'"')+btn("resumeLife","继续使用","mp-primary","hidden")+
          '</div><div class="mp-stage"></div>';
      const container=el(".mp-stage");
      const current=()=>alive()&&epoch===n;
      const destroy=relief?window.mountMagicRelief(container,image,v):window.mountMagicLife(container,{image,card,
        save:async fields=>{
          if(!current()||!lease)throw Error("请先重新打开角色舞台。");
          return (await put("life",{...fields,...ref,action:"save",client,generation:lease})).card;
        },
        remove:revision=>current()?put("life",{...ref,action:"delete",revision}):Promise.reject(Error("舞台已关闭。")),
        back:()=>{if(current())inspect(id,v).catch(error);}
      });
      stage={container,destroy};
    }catch(e){
      if(!alive()||epoch!==n)return;
      stop();
      main.innerHTML=top(title)+'<div class="mp-row">'+btn("characters","我的角色")+btn("pickLife","重新挑选原画")+'</div>';
      throw e.status?e:Error("作品没有打开，请检查连接并重新选择原画。");
    }
  }
  function stateOf(e,text){if(editor===e&&alive())el(".mp-saving").textContent=text;}
  function changed(e,art=true){
    if(editor!==e)return;
    if(art)e.hasArt=true;
    ++e.changed;e.dirty=true;stateOf(e,"正在记录…");
    clearTimeout(e.debounce);
    e.debounce=setTimeout(()=>flush().catch(error),300);
    if(e.hasArt&&!e.upload)e.upload=setTimeout(()=>{e.upload=0;if(editor===e&&lease&&!busy)save(true).catch(error);},15000);
  }
  async function record(e,data){
    if(!local)return;
    e.chain=e.chain.catch(()=>{}).then(()=>local.put(e.copy,data));
    await e.chain;
  }
  async function flush(){
    const e=editor;
    if(!e?.board||!e.dirty||!local)return;
    const seq=e.changed, doc=await e.board.snapshot();
    if(e.changed!==seq||!e.dirty)return;
    await record(e,{...e.base,document:doc,receipt:e.pending});
    if(e.dirty&&seq===e.changed)stateOf(e,"已存本机 · 待同步");
  }
  async function save(draft){
    const e=editor;if(!e)return;
    if(e.saving){await e.saving;if(draft||!e.dirty&&!e.base.draft)return e.base;}
    if(!e.dirty&&(draft||e.base.id&&!e.base.draft))return e.base;
    if(!lease)await begin();
    const seq=e.changed;
    const write=async()=>{
      const doc=await e.board.snapshot();
      if(e.pending){
        const previous=await api("works",{action:"receipt",request:e.pending});
        if(previous.work){
          const {id,revision,version,draft:wasDraft}=previous.work;
          Object.assign(e.base,{id,revision,version,draft:wasDraft});
          e.pending=null;
        }
      }
      const data={...e.base,document:doc,draft};
      const request=e.pending||(e.base.id?uid():e.copy);
      e.pending=request;
      stateOf(e,"正在保存…");
      await record(e,{...data,receipt:request}).catch(()=>say("本机存储不足，正在尝试保存到作品馆。",true));
      const r=await works({...data,action:"save",request,client,generation:lease});
      e.pending=null;
      const w=r.work;
      Object.assign(e.base,{id:w.id,revision:w.revision,version:w.version,draft:w.draft});
      if(editor!==e)return w;
      summary.growth=r.growth;
      if(!draft)e.board.markSaved(doc);
      if(seq===e.changed){
        e.dirty=false;
        if(local){
          await e.chain.catch(()=>{});
          if(!e.dirty)await local.remove(e.copy).catch(()=>{});
        }
        stateOf(e,draft?"草稿已同步":"已存作品馆 · 第 "+w.version+" 版");
      }else{await flush();stateOf(e,"新笔迹待保存");}
      sessionStorage.setItem(cache,JSON.stringify({id:w.id,copy:e.copy}));
      const a=r.reward;
      if(a?.stamps||a?.xp||a?.points){
        say("已收好新画！"+(a.stamps?" +"+a.stamps+" 枚印记":"")+(a.points?" +"+a.points+" 积分":"")+(a.xp?" +"+a.xp+" 经验":""));
        synchronize().catch(()=>{});
      }else if(!draft)say("已保存到我的魔法作品馆。");
      return w;
    };
    e.saving=write();
    try{return await e.saving;}
    catch(ex){
      if(editor===e){
        stateOf(e,"还没同步成功");
        if(ex.status===409||ex.status===410)el('[data-mp="fork"]').hidden=false;
        if(ex.status===403)freeze(ex.message);
      }
      throw ex;
    }finally{e.saving=null;}
  }
  async function leaveEditor(){
    const e=editor;if(!e)return;
    clearTimeout(e.upload);clearTimeout(e.debounce);
    if(e.saving)await e.saving.catch(()=>{});
    if(e.dirty){
      try{if(lease&&e.hasArt)await save(true);}catch(ex){if(!local)throw ex;}
      if(e.dirty){
        if(!local)throw Error("先下载或保存这幅画再离开。");
        await flush();
      }
    }
    e.board.destroy();editor=null;window.magicFlush=null;sessionStorage.removeItem(cache);stop();
  }
  async function draw(mode="free",source={},copy=uid(),importing=false){
    const n=start();await begin();
    if(!alive()||n!==epoch)return;
    const {document:doc,receipt,...base}=source;
    base.mode=mode;
    base.title=base.title||(mode==="daily"?"今日挑战":modes[mode])+" "+summary.day.slice(5);
    const e={base,copy,changed:0,chain:Promise.resolve(),hasArt:!!doc,pending:receipt,dirty:!!doc&&!base.id||!!source.pending};
    delete base.pending;
    editor=e;
    main.innerHTML='<div class="mp-row mp-top">'+btn("exit","收起画板")+
      '<input class="mp-title" aria-label="作品名称" maxlength="60" value="'+escape(base.title)+'">'+
      btn("tools","导入与帮助","mp-tools",'aria-expanded="'+importing+'"')+
      '<small class="mp-saving">'+(e.dirty?"已恢复本机草稿":base.id?"已打开作品":"画一笔试试")+'</small>'+
      btn("save","保存作品")+btn("done","画好了","mp-primary")+'</div>'+
      (mode==="daily"?'<div class="mp-banner">'+escape(today())+'</div>':"")+
      '<div class="mp-row mp-extra'+(importing?' mp-open':'')+'">'+btn("resume","连接并继续","mp-primary","hidden")+btn("fork","另存副本","","hidden")+
      btn("photo","拍照")+btn("file","导入图片")+btn("trace","从作品馆描摹")+btn("png","下载 PNG")+btn("help","帮助")+'</div>'+
      (summary.policy.vision?'<label class="mp-guess"><input type="checkbox" data-guess> 完成后把画面发给家庭电脑猜一猜</label>':"")+
      '<p class="mp-banner" data-guide '+(importing?"":"hidden")+'>只拍纸上的画，裁掉姓名和周围的人。可用手指或笔绘画，双指移动和缩放。选「保存作品」保留这一版，选「画好了」再试试魔法。</p>'+
      '<input type="file" data-local-file accept="image/png,image/jpeg,image/webp" hidden><input type="file" data-camera-file accept="image/*" capture="environment" hidden>'+
      '<div class="mp-board"></div><div class="mp-source"></div>';
    e.board=await MagicBoard.mount(el(".mp-board"),{mode,document:doc||null,onChange:()=>changed(e),onError:m=>say(m,true)});
    if(!alive()){e.board.destroy();return;}
    window.magicFlush=flush;
    el(".mp-title").oninput=ev=>{base.title=ev.target.value.trim();changed(e,false);};
    for(const input of root.querySelectorAll("input[type=file]"))input.onchange=()=>{
      const file=input.files[0];input.value="";if(file)e.board.importFile(file).catch(error);
    };
    sessionStorage.setItem(cache,JSON.stringify({copy,id:base.id}));
    if(!local)say(loadError,true);
  }
  async function openVersion(id,v){
    const a=await api("works",{action:"version",id,...(v?{version:v}:{})}),w=a.work;
    const old=v&&Number(v)!==w.version;
    await draw(w.mode,{document:a.document,title:old?w.title.slice(0,56)+" 副本":w.title,
      ...(!old?{id:w.id,revision:w.revision,version:w.version,draft:w.draft}:{})});
  }
  async function recover(id){
    const data=await local.read(id);await draw(data.mode,{...data,pending:true},id);
  }
  async function trace(page){
    const a=await api("works",{action:"list",page});
    const box=el(".mp-source");
    box.innerHTML='<div class="mp-row"><b>选择要描摹的画</b>'+btn("hideSources","收起")+'</div>'+
      (a.items.length?'<div class="mp-grid">'+a.items.map(w=>card(w).replace('data-mp="detail"','data-mp="base"')).join("")+'</div>':'<p>作品馆里还没有画。</p>')+
      (page>1?btn("tracePrev","上一页","",'data-page="'+(page-1)+'"'):"")+(page*20<a.total?btn("traceNext","下一页","",'data-page="'+(page+1)+'"'):"");
    box.scrollIntoView({block:"nearest"});
  }
  function taskName(t){return t.kind==="vision"?"识物魔法":t.engine==="palette"?"AI 配色 · 本地渲染":"本地 AI 重绘";}
  const actions=t=>(t.canCancel?btn("cancel","取消任务"):"")+(t.canRetry&&!summary.archive?btn("retry","重新尝试"):"");
  async function messages(){
    const n=start(),a=await api("tasks",{action:"list"});
    if(!alive()||n!==epoch)return;
    summary.unread=a.unread;
    main.innerHTML=top("魔法消息")+'<small>最近 50 条任务 · 离开后还会继续处理</small>'+
      (a.tasks.map(t=>'<div class="mp-row mp-panel"><b>'+(!t.seen?"● ":"")+taskName(t)+'</b><span>'+
       escape(t.error||t.stage)+'</span><small>'+date(t.updated)+'</small>'+btn("task","查看","",'data-task="'+t.id+'"')+'</div>').join("")||
       '<p>还没有施展魔法。画好一幅画后就能试一试。</p>');
    if(a.tasks.some(active))poll=setTimeout(()=>messages().catch(error),6500);
  }
  let chosen="",source,seen;
  const styles={hand:"原手绘",cartoon:"卡通",book:"绘本",watercolor:"水彩"};
  const strengths={original:"原汁原味 · 不消耗",light:"轻度美化",creative:"创意增强",bold:"大胆想象"};
  async function magic(id,v,taskId=""){
    const n=start();
    const a=await api("tasks",taskId?{action:"detail",id:taskId}:{action:"list",work:id});
    if(!alive()||epoch!==n)return;
    const t=job=a.task||a.tasks.find(x=>x.version===v&&x.kind==="vision");
    if(source?.work!==(t?.work||id))chosen="";
    source={work:t?.work||id,version:t?.version||v};
    const w={id:source.work,version:source.version};
    const u=a.usage,available=Math.min(u.daily-u.usedToday-u.reservedToday,u.monthly-u.usedMonth-u.reservedMonth);
    const vision=t?.kind==="vision"&&t.result;
    const can=s=>summary.policy[s]&&!summary.archive&&!shelf;
    const running=t&&active(t);
    const animate=!running&&!shelf&&await playable(w.id,w.version);
    if(!alive()||epoch!==n)return;
    summary.unread=a.unread;
    const showName=vision&&!vision.uncertain?vision.guess:"";
    const img=t?.hasImage?escape(url("result",{id:t.id})):"";
    const quote=available>0?"预计 1 点能量 · 剩余 "+available+" 点":"这段时间的能量已用完";
    main.innerHTML=top(t?taskName(t):"魔法书")+
      '<div class="mp-pair"><figure><img class="mp-view" src="'+asset(w,"image")+'" alt="原画"><figcaption>我的原画 · 第 '+w.version+' 版</figcaption></figure>'+
      (img?'<figure><img class="mp-view" alt="美化结果" src="'+img+'"><figcaption>'+taskName(t)+' · '+escape(styles[t.style])+'</figcaption></figure>':
        '<div class="mp-panel"><h3>'+(running?'<span class="mp-spark">✦</span> ':"")+escape(t?.stage||"想给它起个什么名字？")+'</h3>'+
        (t?.error?'<p role="alert">'+escape(t.error)+'</p>':"")+
        (running?'<p>可以离开这里，做好后会出现在魔法消息里。</p>':"")+
        (vision?'<p>'+escape(showName?"我猜是"+showName+"，猜对了吗？":"我还不确定，你来告诉我吧！")+'</p><p>'+escape([...vision.colors,...vision.features].join(" · "))+'</p>':"")+
        (t?actions(t):"")+(can("vision")&&!running&&!t?btn("guess","请家庭电脑猜一猜"):"")+
        (!can("vision")&&!shelf?'<p>家庭识物未开启，原画已保留。</p>':"")+'</div>')+'</div>'+
      '<div class="mp-row">'+btn("original","查看原作")+(animate?btn("animate","让原画动起来","mp-gold"):"")+
        (img&&!summary.archive?btn("adopt","新图存入作品馆","mp-primary"):"")+
        (img?'<a class="mp-btn" download="我的魔法新图.png" href="'+img+'">下载新图</a>':"")+
        (img&&!summary.archive?btn("discard","放弃这张"):"")+
        (shelf&&!summary.archive?btn("continue","去画室"):"")+'</div>'+
      (!running&&!shelf&&!summary.archive?'<div class="mp-panel"><div class="mp-row"><label>我的伙伴 <input class="mp-subject" maxlength="32" placeholder="给它起个昵称" value="'+escape(t?.subject||showName||chosen)+'"></label>'+
      (vision?.alternative?btn("alternative","也可能是"+vision.alternative):"")+
      btn("fantasy","它是新伙伴")+btn("name","用作画名")+'</div>'+
      (can("beautify")?'<div class="mp-row"><label>风格 <select data-style>'+options(styles,t?.style||"book")+'</select></label>'+
       '<label>变化 <select data-strength>'+options(strengths,t?.strength||"light")+'</select></label>'+
       '<label>方法 <select data-engine>'+options(a.img2img?{img2img:"本地 AI 重绘",palette:"AI 配色"}:{palette:"AI 配色"},
         t?.kind==="beautify"?t.engine:a.img2img?"img2img":"palette")+'</select></label></div>'+
       '<p data-cost>'+quote+'</p><small data-method></small>'+
       '<div class="mp-row">'+btn("beautify","确认美化","mp-primary")+'</div>':'<p>美化还未开启，仍可保存和编辑原画。</p>')+'</div>':"");
    const strength=el("[data-strength]");
    if(strength){
      const engine=el("[data-engine]");
      const describe=()=>{
        const original=strength.value==="original", redraw=engine.value==="img2img";
        el("[data-cost]").textContent=original?"直接保留原画，不消耗能量。":quote;
        el("[data-method]").textContent=original?"":redraw?
          "家庭电脑会根据画面重绘，细节可能变化。请别画姓名和住址。等家长看过再收下，原画会保留。":
          "家庭电脑选择配色，程序调整现有色彩和线条。原画会保留。";
        const send=el('[data-mp="beautify"]');
        send.disabled=!original&&available<=0&&!(t?.hasImage&&t?.engine===engine.value);
        send.textContent=original?"保留原画":redraw?"确认重绘":"确认美化";
      };
      strength.onchange=engine.onchange=describe;
      describe();
    }
    if(running)poll=setTimeout(()=>magic(id,v,t.id).catch(error),3400);
    if(t&&!running&&!t.seen&&seen!==t.id){
      seen=t.id;
      put("tasks",{action:"seen",id:t.id}).then(r=>{
        if(alive()&&epoch===n){
          summary.unread=r.unread;
          el('[data-mp="tasks"]').textContent="魔法消息"+(r.unread?" · "+r.unread:"");
        }
        window.refreshMagicNotice?.();
      }).catch(()=>{seen=null;});
    }
  }
  async function submit(data){
    await begin();
    try{
      const a=await put("tasks",{request:uid(),action:"submit",...data,client,generation:lease});
      await magic(null,null,a.task.id);
    }finally{stop();}
  }
  async function enter(cmd,id,v){
    if(shelf){
      if(window.magicFlush)throw Error("画板还开着，请先收起画板，再继续创作。");
      sessionStorage.setItem("magic-intent:"+owner,JSON.stringify({cmd,id,version:v}));
      sessionStorage.setItem(cacheKey+":park-app:"+grade,"magic_paintbrush");
      host.close();go("games");return;
    }
    if(cmd==="edit")return openVersion(id,v);
    if(cmd==="life"||cmd==="relief")return life(id,v,cmd==="relief");
    await magic(id,v);
  }
  async function route(b){
    const cmd=b.dataset.mp;
    if(Object.hasOwn(modes,cmd))return draw(cmd);
    switch(cmd){
      case "close":host.close();return;
      case "home":return home();
      case "shelf":query.page=1;return gallery();
      case "next":case "prev":query.page+=cmd==="next"?1:-1;return gallery();
      case "detail":return inspect(b.dataset.work);
      case "characters":return characters();
      case "pickLife":query={q:"",kind:"drawing",sort:"updated",page:1};return gallery();
      case "playLife":return enter("life",b.dataset.work,Number(b.dataset.version));
      case "resumeLife":return begin();
      case "lifeSource":return inspect(b.dataset.work,Number(b.dataset.version));
      case "removeLife":{
        if(!confirm("删除这个角色和动作设置？原画会保留。"))return;
        await put("life",{action:"delete",work:b.dataset.work,version:Number(b.dataset.version),revision:Number(b.dataset.revision)});
        return characters();
      }
      case "edit":case "magic":case "life":case "relief":return enter(cmd,detail.id,version);
      case "continue":return enter("magic",source.work,source.version);
      case "favorite":case "copy":case "rename":case "remove":{
        const p={id:detail.id,revision:detail.revision,action:cmd};
        if(cmd==="remove"){
          if(!confirm("删除这件作品及其历史、生成任务"+(summary.life?"和绑定的角色":"")+"？已另存的副本和新图会保留。"))return;
          await works({...p,action:"delete"});query.page=1;return gallery();
        }
        if(cmd==="copy")p.version=version;
        if(cmd==="rename"){
          p.title=prompt("作品名称，请用昵称",detail.title)?.trim();
          if(!p.title)return;
        }
        if(cmd==="favorite")p.favorite=!detail.favorite;
        const r=await works(p);
        return inspect(r.work.id,cmd==="copy"?null:version);
      }
      case "import":return draw("free",{},uid(),true);
      case "recover":return recover(b.dataset.copy);
      case "forget":
        if(!confirm("移除这台设备上的草稿？未同步的笔迹会丢失。"))return;
        await local.remove(b.dataset.copy);return home();
      case "exit":await leaveEditor();return home();
      case "resume":
        await begin();
        if(editor.dirty&&editor.hasArt)await save(true);
        say("可以继续画了。");return;
      case "save":return save(false);
      case "fork":{
        const previous=editor.copy;
        editor.pending=null;
        editor.copy=uid();
        for(const k of ["id","revision","version"])delete editor.base[k];
        changed(editor);await save(false);
        if(local)await local.remove(previous);
        b.hidden=true;return;
      }
      case "done":{
        const guess=!!el("[data-guess]")?.checked;
        const w=await save(false);
        if(!alive()||editor?.dirty)return;
        await leaveEditor();
        await magic(w.id,w.version);
        if(guess&&!job)await submit({kind:"vision",work:w.id,version:w.version});
        return;
      }
      case "photo":case "file":el(cmd==="file"?"[data-local-file]":"[data-camera-file]").click();return;
      case "trace":case "traceNext":case "tracePrev":return trace(Number(b.dataset.page)||1);
      case "hideSources":el(".mp-source").replaceChildren();return;
      case "base":{
        const r=await fetch(url("asset",{id:b.dataset.work,kind:"image"}));
        if(!r.ok)throw Error("原画没有打开，请重试。");
        await editor.board.importFile(new File([await r.blob()],"作品.png",{type:"image/png"}));
        el(".mp-source").replaceChildren();return;
      }
      case "png":{
        const a=document.createElement("a");
        a.href=URL.createObjectURL(await editor.board.png());
        a.download=(editor.base.title||"我的画")+".png";
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);return;
      }
      case "help":el("[data-guide]").hidden=!el("[data-guide]").hidden;return;
      case "tools":b.setAttribute("aria-expanded",el(".mp-extra").classList.toggle("mp-open"));return;
      case "tasks":return messages();
      case "task":return magic(null,null,b.dataset.task);
      case "cancel":case "discard":{
        if(cmd==="discard"&&!confirm("放弃这张预览？原画和已另存的图都会保留，已用能量不会退还。"))return;
        const id=job.id;
        await put("tasks",{action:cmd,id});return messages();
      }
      case "retry":
        if(job.kind==="beautify"&&!confirm("本次预计使用 1 点能量，继续吗？"))return;
        return submit({action:"retry",id:job.id});
      case "original":return inspect(source.work,source.version);
      case "animate":return enter("life",source.work,source.version);
      case "guess":return submit({...source,kind:"vision"});
      case "alternative":el(".mp-subject").value=job.result.alternative;el(".mp-subject").focus();return;
      case "fantasy":el(".mp-subject").value="";el(".mp-subject").focus();return;
      case "name":{
        chosen=el(".mp-subject").value.trim();
        if(!chosen)throw Error("先给伙伴起个昵称吧。");
        const {work}=await api("works",{action:"detail",id:source.work});
        await works({action:"rename",id:source.work,revision:work.revision,title:chosen});
        say("已将画名改为「"+chosen+"」。");return;
      }
      case "beautify":{
        const strength=el("[data-strength]").value;
        if(strength==="original")return inspect(source.work,source.version);
        chosen=el(".mp-subject").value.trim();
        return submit({...source,kind:"beautify",subject:chosen,style:el("[data-style]").value,
          strength,engine:el("[data-engine]").value});
      }
      case "adopt":{
        const r=await works({action:"adopt",task:job.id});summary.growth=r.growth;
        return inspect(r.work.id);
      }
    }
  }
  root.addEventListener("click",async event=>{
    const b=event.target.closest("[data-mp]");
    if(!b||busy||!alive())return;
    if(b.dataset.mp!=="resumeLife"&&stage?.destroy.canLeave?.()===false)return;
    busy=true;say("");
    try{await route(b);}catch(e){error(e);}
    finally{busy=false;}
  },{signal:stack.signal});
  const hide=()=>{if(editor||stage)freeze("创作已暂停，请点继续。");else stop();};
  window.addEventListener("pagehide",hide,{signal:stack.signal});
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden)hide();
    else if((editor||stage)&&!lease&&!busy)begin().then(()=>say("")).catch(error);
  },{signal:stack.signal});
  async function init(){
    summary=await api("summary");
    if(!alive())return;
    if(shelf)return tasks?messages():gallery();
    if(!summary.archive){
      try{local=await drafts(owner,api);}
      catch(e){loadError="本机草稿未开启，请及时保存或下载。"+e.message;}
      if(!alive()){local?.close();return;}
    }
    const intent="magic-intent:"+owner;
    try{
      const i=JSON.parse(sessionStorage.getItem(intent)),a=JSON.parse(sessionStorage.getItem(cache));
      sessionStorage.removeItem(intent);
      if(i)return await enter(i.cmd,i.id,i.version);
      if(a&&!summary.archive&&summary.policy.drawing){
        if(local&&(await local.list()).includes(a.copy))return await recover(a.copy);
        if(a.id)return await openVersion(a.id);
      }
    }catch(e){sessionStorage.removeItem(cache);loadError=e.message;}
    await home();
  }
  main.innerHTML="<p>正在打开画室…</p>";
  init().catch(e=>{
    if(!alive())return;
    main.innerHTML=shelf?btn("close","关闭"):'<button type="button" data-park="home">返回乐园</button>'+btn("home","重试");
    error(e);
  });
  return ()=>{
    closed=true;epoch++;stack.abort();clearTimeout(poll);clearInterval(heartbeat);stop();
    stage?.destroy();stage=null;
    flush().catch(()=>{}).finally(()=>local?.close());
    if(editor){
      clearTimeout(editor.debounce);clearTimeout(editor.upload);
      editor.board?.destroy();if(window.magicFlush===flush)window.magicFlush=null;
    }
    root.remove();
  };
};
})();
