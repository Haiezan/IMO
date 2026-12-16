"use strict";
function englishDictation(ui) {
  const {root,$,on,api,screen,status,media,task,btn,esc,head,track,date,duration,accuracy,badges,
    kinds,enabled,available,selected,scope,rangeButton,start,signal}=ui;
  const language={en:"英文",zh:"中文",both:"英文 → 中文"};
  const states={writing:"继续写",pending:"待家长确认",returned:"请重交",graded:"查看成绩"};
  const privacy="照片上传到学习主机，家长可以查看。AI 只在学习主机识别，不发送给外部 AI 服务。";
  const choices=(name,title,values)=>`<fieldset><legend>${title}</legend>
    ${Object.entries(values).map(([v,label],i)=>`<label><input name="${name}" type="radio" value="${v}" ${i?"":"checked"}>${label}</label>`).join("")}</fieldset>`;
  const options=()=>`<div data-dictation class="eng-dict eng-stack">
    ${choices("lang","播放语言",language)}
    ${choices("write","作答方式",{keyboard:"键盘输入",paper:"纸笔拍照"})}
    <small>每题自动读 3 遍，答案写英文。键盘逐题批改，纸笔连续编号，写完一次交卷，可请 AI 分批批改。</small></div>`;
  function configure(config) {
    const paper=$("[name=write]:checked").value==="paper";
    return {...config,mode:"dictation",lang:$("[name=lang]:checked").value,paper,
      kinds:config.kinds.filter(k=>k!=="text")};
  }
  let remembered, continuation;
  function nextGroup(s) {
    if(continuation?.id!==s.id)return "";
    on.dictNext=continuation.run;
    return btn("dictNext",`下一组听写 · ${continuation.label} →`,"","primary");
  }
  async function show(home) {
    const content=["word","phrase","sentence"].filter(k=>available("dictation",k));
    const records=home.papers||[];
    const units=new Map(selected().map(u=>[u.id,u.number]));
    const items=content.length?(await api("list")).items.filter(x=>units.has(x.unitId)&&
      content.includes(x.kind)&&(!home.lessons.length||home.lessons.includes(x.lesson))):[];
    const title=k=>k==="sentence"?"句子":kinds[k];
    screen(head("听写",rangeButton("dictation"))+`<section class="atlas-panel eng-stack eng-dict">
      <h2>${esc(scope())}</h2>
      ${content.length?`<fieldset class="eng-kinds"><legend>听写内容 · 可多选</legend>
        <label><input type="checkbox" name="dictKindsAll">全部</label>
        ${content.map(k=>`<label><input type="checkbox" name="dictKind" value="${k}" checked>${title(k)}
        <small data-count="${k}"></small></label>`).join("")}</fieldset>
        <details class="eng-pick"><summary>挑选听写内容 · <span data-picked></span></summary>
          <div class="eng-row">
            <input type="search" data-find aria-label="查找听写内容" placeholder="查找英文或中文">
            ${btn("pickAll","全选")}${btn("pickNone","清空","","textbtn")}
          </div>
          <div data-picks></div>
        </details>
        ${options()}
        <div class="eng-row"><b>题量</b><label><input type="checkbox" name="dictAll" aria-label="听写全部已选内容">全部</label>
          <label>最多 <input type="number" name="dictCount" value="10" required min="1" max="50"> 题</label>
          <label><input type="checkbox" name="dictShuffle" checked>乱序</label></div>
        <div class="eng-row"><select data-group aria-label="听写分组" hidden></select>
          <small data-total aria-live="polite"></small>${btn("dictBegin","开始听写 →","","primary")}</div>`:
        enabled("dictation")?"当前范围没有可以听写的内容，请换一个单元。":"家长已关闭听写。"}
      </section>
      ${records.length?`<section class="atlas-panel"><h2>本册纸笔听写</h2>
        ${records.map(p=>`<div class="atlas-line"><div><b>${language[p.lang]} · ${p.total} 题</b>
          <small>${date(p.at)}</small></div>${btn("resume",states[p.status]+" ›",p.id)}</div>`).join("")}</section>`:""}`);
    if(!content.length)return;
    const count=$("[name=dictCount]"),all=$("[name=dictAll]"),group=$("[data-group]");
    const master=$("[name=dictKindsAll]"),checks=Array.from(root.querySelectorAll("[name=dictKind]"));
    const scopeKey=JSON.stringify([home.book.id,home.book.revision,home.units,home.lessons]);
    const excluded=remembered?.scopeKey===scopeKey?remembered.excluded:new Set();
    if(remembered) {
      const {lang,write,checked,count,shuffle}=remembered;
      $(`[name=lang][value=${lang}]`).checked=true;
      $(`[name=write][value=${write}]`).checked=true;
      if(checked&&content.some(k=>checked.includes(k)))
        for(const k of content) $(`[name=dictKind][value=${k}]`).checked=checked.includes(k);
      $("[name=dictCount]").value=count;
      $("[name=dictShuffle]").checked=shuffle;
      all.checked=remembered.all;
    }
    // A lesson containing only sentences must not narrow a later whole-book selection.
    let preferred=remembered?.checked,eligible,visible,picked,limit;
    const checkedKinds=()=>checks.filter(c=>c.checked).map(c=>c.value);
    function drawList() {
      const query=$("[data-find]").value.trim().toLowerCase();
      visible=eligible.filter(x=>(x.en+" "+(x.zh||"")).toLowerCase().includes(query));
      $("[data-en=pickAll]").textContent=query?"全选搜索结果":"全选";
      $("[data-en=pickNone]").textContent=query?"清空搜索结果":"清空";
      $("[data-picks]").innerHTML=visible.map(x=>`<label>
        <input type="checkbox" name="dictItem" value="${esc(x.id)}" ${excluded.has(x.id)?"":"checked"}>
        <span><b lang="en">${esc(x.en)}</b> ${esc(x.zh||"")}
          <small>单元 ${units.get(x.unitId)} · ${esc(x.lesson)} · ${title(x.kind)}</small></span></label>`).join("")||
        '<p class="meta">没有匹配的内容。</p>';
    }
    function update(redraw=true) {
      const checked=checkedKinds();
      const lang=$("[name=lang]:checked").value,write=$("[name=write]:checked").value;
      master.checked=checked.length===checks.length;
      master.indeterminate=!!checked.length&&!master.checked;
      const playable=items.filter(x=>lang==="en"||x.zh?.trim());
      for(const k of content)$('[data-count="'+k+'"]').textContent=playable.filter(x=>x.kind===k).length;
      eligible=playable.filter(x=>checked.includes(x.kind));
      if(redraw)drawList();
      picked=eligible.filter(x=>!excluded.has(x.id)).map(x=>x.id);
      const n=picked.length;
      $("[data-picked]").textContent=`已选 ${n} / ${eligible.length} 项`;
      const paper=write==="paper";
      limit=paper?Math.max(50,items.length):50;
      count.max=limit;
      count.disabled=all.checked;
      count.parentElement.hidden=all.checked;
      const groups=all.checked&&!paper?Math.ceil(n/limit):1;
      group.hidden=groups<=1;
      if(group.options.length!==groups)group.innerHTML=Array.from({length:groups},(_,i)=>
        `<option value="${i}">第 ${i+1} / ${groups} 组</option>`).join("");
      const size=all.checked?Math.min(limit,n-Number(group.value)*limit):Math.min(n,limit,count.valueAsNumber);
      $("[data-total]").textContent=!checked.length?"请至少选择一种听写内容。":
        !eligible.length?"没有带中文释义的内容，请切换播放语言或学习范围。":
        !n?"请勾选听写内容。":!count.validity.valid?`请输入 1 至 ${limit} 之间的整数。`:
        paper?`整卷 ${size} 题 · 连续编号，统一交卷`:
        groups>1?`共 ${n} 题 · 本组 ${size} 题，按教材分组${$("[name=dictShuffle]").checked?"，组内乱序":""}`:
        `本次听写 ${size} 题`;
      $("[data-en=dictBegin]").disabled=!n||!count.validity.valid;
      remembered={scopeKey,excluded,lang,write,checked:preferred,all:all.checked,count:count.value,shuffle:$("[name=dictShuffle]").checked};
    }
    function pick(ids,include) {
      for(const id of ids)include?excluded.delete(id):excluded.add(id);
      all.checked=true;
      group.selectedIndex=0;
    }
    on.pickAll=()=>{pick(visible.map(x=>x.id),true);update();};
    on.pickNone=()=>{pick(visible.map(x=>x.id),false);update();};
    $("[data-find]").oninput=drawList;
    count.oninput=()=>update(false);
    $(".eng-dict").onchange=({target})=>{
      if(target===master)for(const c of checks)c.checked=master.checked;
      if(target===master||target.name==="dictKind")preferred=master===target||checks.every(c=>c.checked)?undefined:checkedKinds();
      if(target.name==="dictItem")pick([target.value],target.checked);
      if(target.name==="write"||target.name==="lang"||target.name==="dictKind")group.selectedIndex=0;
      update(target===master||target.name==="dictKind"||target.name==="lang");
    };
    update();
    on.dictBegin=()=>{
      if(!picked.length||!count.reportValidity())return;
      const config=configure({kinds:checkedKinds(),count:all.checked?limit:count.valueAsNumber,
        shuffle:remembered.shuffle,minutes:undefined});
      if(config.paper||!all.checked)return start({...config,items:picked,count:all.checked?picked.length:config.count});
      // Partition before shuffling so each item appears in exactly one group.
      const ids=picked,step=limit,total=Math.ceil(ids.length/step);
      async function begin(index) {
        const id=await start({...config,items:ids.slice(index*step,(index+1)*step),
          book:home.book.id,units:home.units,lessons:home.lessons});
        continuation=index+1<total?{id,label:`${index+2} / ${total}`,run:()=>begin(index+1)}:null;
      }
      return begin(Number(group.value));
    };
  }
  let continuous, reading, gap=20;
  function stopPaper() {
    if(!continuous)return;
    clearTimeout(continuous.timer);
    continuous=null;
    const b=$("[data-en=continuous]");
    if(b){b.textContent="连续听写";b.setAttribute("aria-pressed","false");}
  }
  on.stopPaper=()=>{reading=null;stopPaper();};
  signal.addEventListener("abort",stopPaper);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stopPaper();},{signal});
  window.addEventListener("pagehide",stopPaper,{signal});
  function play(q,automatic=true) {
    const source=$("[data-voice]");
    const read=(rate,repeat)=>media.playDictation(q.item,q.lang||"en",Number(rate),label=>source.textContent=label,repeat)
      .catch(e=>{if(source.isConnected)status(e.message);return false;});
    on.play=rate=>{on.stopPaper();read(rate,false);};
    on.silence=()=>{on.stopPaper();media.stop();};
    if(document.hidden)return Promise.resolve(false);
    const result=read(.94,automatic);
    reading=automatic?result:null;
    result.then(ok=>{if(!ok&&reading===result)reading=null;});
    return result;
  }

  // Never persist unsubmitted photos in browser storage on a shared device.
  let draft;
  const clock=s=>attemptClock.start("english:"+owner+":"+s.id,"paper:"+s.paper.version);
  const note=p=>p.note?`<p class="eng-definition">家长留言　${esc(p.note)}</p>`:"";
  const back=()=>btn("dictation","听写记录");
  function paper(s,autoplay=false) {
    const p=s.paper;
    if(p.status==="graded"||p.status==="pending"){
      draft=null;
      return p.status==="graded"?graded(s):pending(s);
    }
    if(draft?.id!==s.id)draft={id:s.id,photos:[],ms:0};
    draft.ms=Math.max(draft.ms,p.ms||0);
    async function move(index) {
      if(s.question)draft.ms+=attemptClock.finish();
      try { return await api("paperMove",{id:s.id,index:Number(index),version:p.version,ms:draft.ms}); }
      catch(e) {
        if(s.question&&!signal.aborted)clock(s);
        throw e;
      }
    }
    on.move=async index=>{on.stopPaper();media.stop();paper(await move(index));};
    if(!s.question) return upload(s);
    const n=s.index+1;
    screen(`<section class="eng-session">
      <div class="eng-row eng-top">${btn("home","‹ 暂停")}<h1>纸笔听写</h1><b>${n} / ${s.total}</b></div>
      ${track("当前题号",n,s.total)}
      <div class="eng-focus atlas-panel">
        <small>${language[p.lang]} · ${kinds[s.question.item.kind]}</small>
        <h2 class="eng-big">第 ${n} 题</h2>
        <p>在纸上写好题号 ${n}，再写英文答案。换页后接着编号。</p>
        <div class="eng-row eng-center">${btn("play","▶ 重听",".94")}${btn("play","慢速播放",".72")}
          ${btn("silence","停止","","textbtn")}</div><small data-voice></small>
        ${n<s.total?`<div class="eng-row eng-center">
          ${btn("continuous","连续听写","","outline",'aria-pressed="false"')}
          <label>读完 3 遍等 <select data-gap>${[10,20,30].map(v=>
            `<option value="${v}" ${gap===v?"selected":""}>${v} 秒</option>`).join("")}</select></label>
          </div>`:"<small>最后一题，写完再交卷。</small>"}
        <div class="eng-row eng-center">${s.index?btn("move","上一题",s.index-1):""}
          ${btn("move",n<s.total?"下一题 →":"拍照交卷 →",n,"primary")}</div>
        ${n<s.total?btn("move","已经写完，去交卷",s.total,"textbtn"):""}
      </div></section>`);
    clock(s);
    if(n<s.total){
      $("[data-gap]").onchange=e=>{stopPaper();gap=Number(e.target.value);};
      on.continuous=()=>{
        if(continuous){on.silence();return;}
        const run=continuous={},b=$("[data-en=continuous]");
        b.textContent="暂停连续听写";
        b.setAttribute("aria-pressed","true");
        // Joining continuous mode must not restart this question mid-reading.
        (reading||play(s.question)).then(ok=>{
          if(run!==continuous)return;
          if(!ok||document.hidden){stopPaper();return;}
          run.timer=setTimeout(()=>{
            if(run!==continuous||document.hidden)return;
            task(async()=>{
              const next=await move(n);
              paper(next,continuous===run&&!document.hidden);
            }).finally(()=>{if(continuous===run)stopPaper();});
          },gap*1000);
        });
      };
    }
    if(autoplay&&n<s.total)on.continuous();
    else play(s.question);
  }
  function upload(s) {
    const p=s.paper,{photos}=draft;
    screen(head("拍照交卷",back())+`<section class="eng-session atlas-panel eng-stack">
      ${p.status==="returned"?"<h2>请重新提交</h2>"+note(p):""}
      <div class="eng-row"><b>共 ${s.total} 题</b>${btn("move","回去重听",s.total-1,"textbtn")}</div>
      <p>请拍清题号 1 至 ${s.total} 和答案，避开姓名、人脸。按顺序添加，最多 12 张，最后一次交卷。</p>
      <small>建议每张拍约 20 题，跨页连续编号。AI 在后台逐张识别，按题号合并批改建议。</small>
      <div class="eng-row">
        <button type="button" class="media-picker outline" data-camera>拍照</button>
        <button type="button" class="media-picker outline" data-gallery data-multiple>从相册选择</button></div>
      <div class="eng-photos"></div>
      <small>也可以在手机登录同一账号，从听写记录继续交卷。刷新页面后，未上传的照片需重新选择。</small>
      <p class="meta">${privacy}家长确认后才记分。</p>
      <div class="eng-row">${btn("submitPaper","上传并请 AI 批改","ai","primary")}
        ${btn("submitPaper","只交给家长批改","parent")}</div></section>`);
    const previews=$(".eng-photos");
    const draw=()=>{
      previews.innerHTML=photos.map((url,i)=>`<figure><img src="${url}" alt="答案第 ${i+1} 张">
        <figcaption>第 ${i+1} 张 ${btn("removePhoto","移除",i,"textbtn")}</figcaption></figure>`).join("");
      root.querySelectorAll('[data-en="submitPaper"]').forEach(b=>b.disabled=!photos.length);
      disablePickers(photos.length===12);
    };
    on.removePhoto=i=>{photos.splice(Number(i),1);draw();};
    const disablePickers=bindPhotoPickers($("[data-camera]").closest(".eng-row"),files=>task(async()=>{
      if(files.length+photos.length>12)throw Error("最多添加 12 张照片。");
      for(const file of files){
        if(file.size>24*1024*1024)throw Error("照片太大了。请裁剪到纸面范围后重试。");
        const url=await compressDraft(file);
        if(!previews.isConnected)return;
        photos.push(url);
        draw();
      }
    }));
    draw();
    on.submitPaper=async method=>{
      if(!photos.length)return;
      const r=await api("paperSubmit",{id:s.id,version:p.version,photos,ms:draft.ms,askAI:method==="ai"});
      photos.length=0;
      paper(r);
    };
  }
  function pending(s) {
    const p=s.paper, suggestions=p.ai||[];
    screen(head("交卷成功",back())+`<section class="eng-session atlas-panel eng-stack">
      <h2>待家长确认 · ${s.total} 题</h2>
      <p>AI 建议供参考，家长确认后才计入学习记录和积分。</p>
      ${suggestions.length?`<h3>AI 批改建议</h3>
        <div class="eng-row">${suggestions.map(r=>`<span class="eng-chip">第 ${r.index+1} 题 ·
          ${r.correct==null?"不确定":r.correct?"可能正确":"需要再看"}</span>`).join("")}</div>`:
        `<small>${privacy}</small><div>${btn("suggest","请 AI 批改")}</div><p role="status" data-ai></p>`}
      <div class="eng-row">${btn("resume","刷新批改状态",s.id)}</div></section>`);
    if(suggestions.length)return;
    const b=$("[data-en=suggest]"),out=$("[data-ai]"),args={id:s.id,version:p.version};
    async function monitor(job) {
      if(!out.isConnected)return;
      b.disabled=true;
      try {
        job??=await api("paperAIStatus",args);
        if(!out.isConnected)return;
        if(job.state==="running"){
          out.textContent=`后台识别第 ${job.page} / ${job.pages} 张，完成后合并全卷。可以离开，稍后在听写记录查看。`;
          setTimeout(()=>monitor(),1500);
          return;
        }
        if(job.state==="done"){
          out.textContent="已收到结果。点击刷新查看。";
          return task(()=>on.resume(s.id));
        }
        if(job.state==="failed"||job.error)throw Error(job.error||"家庭 AI 暂时无法识别。");
        b.disabled=false;
      }catch(e){
        if(!out.isConnected)return;
        b.disabled=false;
        b.textContent="重试 AI 批改";
        out.textContent="已交卷，家长仍可批改。"+e.message;
      }
    }
    on.suggest=async()=>{
      b.disabled=true;
      try{await monitor(await api("paperAI",{...args,background:true}));}
      catch(e){b.disabled=false;out.textContent=e.message;}
    };
    monitor(p.job);
  }
  function graded(s) {
    const {summary:a,paper:p}=s;
    screen(head("听写成绩",back())+`<section class="eng-session atlas-panel eng-stack">
      <h2>家长已确认</h2>${note(p)}
      <p>${a.correct} / ${a.graded} 题正确 · ${accuracy(a)} · ${duration(a.ms)} · +${a.points} 练习分</p>
      ${a.mastered.length?`<p>新掌握　${esc(a.mastered.join(" · "))}</p>`:""}
      <p>建议下次复习　${date(a.due)}</p>
      ${badges(a.achievements)}
      ${p.results.map((r,i)=>`<article class="eng-item">
        <div class="eng-row"><h3>第 ${i+1} 题 · ${r.correct?"正确":"再练练"}</h3>${btn("listenAnswer","▶ 听发音",i,"textbtn")}</div>
        ${r.answer?`<p>我的答案　${esc(r.answer)}</p>`:""}
        <p>参考答案　<b lang="en">${esc(r.expected)}</b></p>
        <p>${esc(r.item.zh)} <small>${esc(r.item.zhSource)} · PDF 第 ${r.item.page} 页</small></p></article>`).join("")}
      <small data-voice></small><div class="eng-row">${btn("list","复习错题","wrong")}${btn("home","返回首页","","primary")}</div></section>`);
    on.listenAnswer=i=>{play({item:p.results[Number(i)].item,lang:"en"},false);};
    synchronize();
  }
  return {language,options,configure,show,play,paper,nextGroup};
}
