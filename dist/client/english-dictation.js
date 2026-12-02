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
    <small>每题自动读 3 遍，答案写英文。键盘逐题批改，纸笔每组最多 20 题，可请 AI 帮忙批改。</small></div>`;
  function configure(config) {
    const paper=$("[name=write]:checked").value==="paper";
    return {...config,mode:"dictation",lang:$("[name=lang]:checked").value,paper,
      kinds:config.kinds.filter(k=>k!=="text"),count:Math.min(paper?20:50,config.count)};
  }
  let remembered;
  function show(home) {
    const content=["word","phrase","sentence"].filter(k=>available("dictation",k));
    const records=home.papers||[];
    screen(head("听写",rangeButton("dictation"))+`<section class="atlas-panel eng-stack eng-dict">
      <h2>${esc(scope())}</h2>
      ${content.length?`<fieldset><legend>听写内容 · 可多选</legend>${content.map(k=>`<label>
        <input type="checkbox" name="dictKind" value="${k}" checked>${k==="sentence"?"句子":kinds[k]}
        <small>${selected().reduce((n,u)=>n+u.selectedCounts[k],0)}</small></label>`).join("")}</fieldset>
        ${options()}
        <div class="eng-row"><label>最多 <input type="number" name="dictCount" value="10" required min="1" max="50"> 题</label>
          <label><input type="checkbox" name="dictShuffle" checked>乱序</label></div>
        <div>${btn("dictBegin","开始听写 →","","primary")}</div>`:
        enabled("dictation")?"当前范围没有可以听写的内容，请换一个单元。":"家长已关闭听写。"}
      </section>
      ${records.length?`<section class="atlas-panel"><h2>本册纸笔听写</h2>
        ${records.map(p=>`<div class="atlas-line"><div><b>${language[p.lang]} · ${p.total} 题</b>
          <small>${date(p.at)}</small></div>${btn("resume",states[p.status]+" ›",p.id)}</div>`).join("")}</section>`:""}`);
    if(!content.length)return;
    if(remembered) {
      const {lang,write,checked,count,shuffle}=remembered;
      $(`[name=lang][value=${lang}]`).checked=true;
      $(`[name=write][value=${write}]`).checked=true;
      if(content.some(k=>checked.includes(k)))
        for(const k of content) $(`[name=dictKind][value=${k}]`).checked=checked.includes(k);
      $("[name=dictCount]").value=count;
      $("[name=dictShuffle]").checked=shuffle;
    }
    $(".eng-dict").onchange=()=>{
      remembered={lang:$("[name=lang]:checked").value,write:$("[name=write]:checked").value,
        checked:content.filter(k=>$(`[name=dictKind][value=${k}]`).checked),
        count:$("[name=dictCount]").value,shuffle:$("[name=dictShuffle]").checked};
    };
    on.dictBegin=()=>{
      const kinds=Array.from(root.querySelectorAll("[name=dictKind]:checked"),el=>el.value);
      if(!kinds.length) throw Error("请至少勾选一种听写内容。");
      const count=$("[name=dictCount]");
      if(!count.reportValidity()) return;
      return start(configure({kinds,count:count.valueAsNumber,shuffle:$("[name=dictShuffle]").checked,minutes:undefined}));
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
        <p>在纸上写好题号 ${n}，再写英文答案。</p>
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
      <p>只拍答案和题号，避开姓名、人脸。按页码顺序添加，最多 3 张。</p>
      <div class="eng-row">${btn("choose","拍照","camera")}${btn("choose","从相册选择","gallery")}
        <input name="camera" type="file" accept="image/*" capture="environment" hidden>
        <input name="gallery" type="file" accept="image/*" multiple hidden></div>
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
      root.querySelectorAll('[data-en="choose"]').forEach(b=>b.disabled=photos.length===3);
    };
    draw();
    on.choose=name=>$("input[name="+name+"]").click();
    on.removePhoto=i=>{photos.splice(Number(i),1);draw();};
    root.querySelectorAll("input[type=file]").forEach(input=>{
      input.onchange=()=>task(async()=>{
        const files=Array.from(input.files);
        input.value="";
        if(files.length+photos.length>3)throw Error("最多添加 3 张照片。");
        for(const file of files){
          if(file.size>24*1024*1024)throw Error("照片太大了。请裁剪到纸面范围后重试。");
          const url=await compressDraft(file);
          if(!previews.isConnected)return;
          if(photos.reduce((n,p)=>n+p.length,url.length)>2800000)
            throw Error("合起来太大了。可以先裁剪照片，或重新拍照。");
          photos.push(url);
          draw();
        }
      });
    });
    on.submitPaper=async method=>{
      if(!photos.length)return;
      const r=await api("paperSubmit",{id:s.id,version:p.version,photos,ms:draft.ms});
      photos.length=0;
      paper(r);
      if(method==="ai"&&r.paper.status==="pending"&&!r.paper.ai?.length)on.suggest();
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
      <div>${btn("resume","刷新批改状态",s.id)}</div></section>`);
    // The upload is complete. Navigating away during AI review is safe.
    on.suggest=()=>{
      const b=$("[data-en=suggest]"),out=$("[data-ai]");
      if(!b||b.disabled)return;
      b.disabled=true;
      out.textContent="学习主机正在识别。可以稍后在听写记录查看。";
      api("paperAI",{id:s.id,version:p.version}).then(()=>{
        if(out.isConnected) {
          out.textContent="已收到结果。点击刷新查看。";
          task(()=>on.resume(s.id));
        }
      }).catch(e=>{
        if(!out.isConnected)return;
        b.disabled=false;
        b.textContent="重试 AI 批改";
        out.textContent="已提交给家长。AI 暂时未能给出建议，家长仍可批改。"+e.message;
      });
    };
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
  return {language,options,configure,show,play,paper};
}
