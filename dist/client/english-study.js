"use strict";
function englishStudy(ui) {
  const {root,$,on,api,screen,status,media,task,btn,esc,head,track,date,duration,accuracy,badges,modes,games,enabled,dictation}=ui;
  const picture = item => englishMedia.url(item.image)?`<img class="eng-picture" src="${esc(item.image)}" alt="教材配图">`:
    item.symbol?`<span class="eng-symbol">${esc(item.symbol)}<small>辅助图示</small></span>`:"";
  const info = (x,meaning=true) => `${meaning?`<p>${esc(x.zh)}</p>`:""}${x.grammar?`<p>${esc(x.grammar)}</p>`:""}
    ${x.example?`<p lang="en">${esc(x.example)} <small>· 第 ${x.examplePage} 页</small></p>`:""}`;
  const player = () => `<div class="eng-row eng-center">${btn("play","▶ 听发音","0.94")}${btn("play","慢速播放","0.72")}
    ${btn("silence","停止","","textbtn")}<small data-voice></small></div>`;
  const recorder = () => enabled("shadow")?`<div class="eng-record">
    ${btn("record","录音跟读")} <small>默认在此设备回放，换题即清除。</small><div data-record></div></div>`:"";
  function play(item,rate) {
    const source=$("[data-voice]");
    return media.play(item,rate,label=>source.textContent=label).catch(error=>{
      if(source.isConnected) status(error.message);
      return false;
    });
  }
  function bindSound(item) {
    on.play=rate=>{play(item,Number(rate));};
    on.silence=()=>media.stop();
    on.record=(_,b)=>{
      media.record($("[data-record]"),b,item.spoken||item.en).catch(error=>{if(b.isConnected)status(error.message);});
    };
  }
  function scene(s) {
    if(!["guard","treasure","challenge"].includes(s.game)) return "";
    const len=Math.min(5,s.total), n=Math.ceil(s.summary.correct*len/s.total);
    const label={guard:"守护的城堡",treasure:"探索的区域",challenge:"点亮的星星"}[s.game];
    return `<div class="eng-stage" aria-label="${label} ${n} / ${len}">${Array.from({length:len},(_,i)=>
      `<span aria-hidden="true" class="${i<n?"lit":""}">${s.game==="guard"?"🏰":s.game==="treasure"?["🌳","🏕️","⛰️","🏝️","💎"][i]:"★"}</span>`).join("")}</div>`;
  }
  function result(s) {
    synchronize();
    const a=s.summary;
    screen(head("练习小结")+`<section class="atlas-panel eng-focus">
      ${scene(s)}<span class="eng-medal">${icon(a.done?"award":"book")}</span>
      <h2>${a.done?"这一组完成啦！":"这组题目已跳过"}</h2>
      <div class="eng-results">${[[a.done,"完成题数"],[accuracy(a),"客观题正确率"],[duration(a.ms),"学习用时"],["+"+a.points,"练习分"]]
        .map(([n,v])=>`<p><b>${n}</b>${v}</p>`).join("")}</div>
      ${a.mastered.length?`<p>新掌握　${esc(a.mastered.join(" · "))}</p>`:""}
      ${a.weak.length?`<p>再练练　${esc(a.weak.join(" · "))}</p>`:""}
      ${s.growthTrial?`<p>本组目标与突破　${activityRewardText({points:a.goalPoints,xp:a.goalXp,stars:a.goalStars})}</p>`:
        `<p>本组实际奖励　${activityRewardText(a)}</p>`}
      <p>本组下次复习　${date(a.due)}</p>
      ${badges(a.achievements)}
      <div class="eng-row eng-center">${dictation.nextGroup(s)}${btn("review","继续学习","","primary")}
      ${btn("list","复习错题","wrong")}${btn("home","返回首页")}</div></section>`);
  }
  function source(q) {
    return `<p class="meta">${esc(q.unit)} · ${esc(q.item.lesson)} · PDF 第 ${q.item.page} 页 ·
      ${q.contextPage?"参考原句第 "+q.contextPage+" 页 · ":""}
      ${q.item.zhSource==="教材"?"教材原文":esc(q.item.zhSource)} · ${["quiz","dialog","substitute"].includes(q.mode)?"扩展练习":"教材练习"}</p>`;
  }
  function feedback(q,s,answer) {
    const a=s.feedback;
    if(!a||a.skipped) return study(s);
    const item=a.item, matched=q.mode==="pair"||s.game==="link";
    const message=a.correct==null?"已记录你的感受":a.correct?"答对啦！":"我们再看一遍";
    if(a.correct!=null) duelAudio.feedback(a.correct?"correct":"incorrect");
    screen(head(games[s.game]?.[0]||modes[q.mode])+`<section class="eng-focus atlas-panel">
      ${scene(s)}<h2 class="eng-feedback">${message}</h2>
      ${a.points||a.xp||a.stars?`<p>本题实际奖励　${activityRewardText(a)}</p>`:""}
      ${a.growthTarget?`<p>成长目标与突破　${activityRewardText(a.growthTarget)}</p>`:""}
      ${q.mode==="dictation"&&!a.correct?`<p>我的答案　${esc(answer)}</p>`:""}
      ${matched?`${a.correct?"":`<p>刚才连到了 ${esc(answer)}。看一看正确配对。</p>`}
        <div class="eng-match ${a.correct?"eng-hit":""}" aria-label="正确配对">
          <b>${s.game==="link"?picture(item):esc(item.en)}</b><span aria-hidden="true">✓</span><b>${esc(a.expected)}</b></div>`:
        item.kind==="text"?"":`<h3 class="eng-big" lang="en">${esc(item.en)}</h3>`}
      ${a.correct!=null&&a.expected!==item.en&&a.expected!==item.zh?`<p>参考答案　<b>${esc(a.expected)}</b></p>`:""}
      ${info(item,q.mode!=="pair")}${source(q)}
      ${item.kind!=="text"?player():""}
      <p>${esc(a.level)} · 建议复习时间 ${date(a.due)}</p>
      ${[item.en+" · "+item.zh,item.example,item.grammar].includes(a.why)?"":`<small>${esc(a.why)}</small>`}
      <div class="eng-row eng-center">${a.correct===false?btn("retry","再练这一项"):""}
        ${btn("next",s.question?"下一题 →":"查看小结 →","","primary")}</div></section>`);
    bindSound(item);
    on.next=()=>study(s);
    const retry=uniqueId();
    on.retry=async()=>{
      // A short reinforcement has its own record. Return to the original set afterwards.
      const attempt=await api("start",{requestId:retry,book:s.book,game:s.game,mode:q.mode,lang:q.lang,items:[item.id],count:1,units:[],lessons:[]});
      study(attempt,s);
    };
    $("[data-en=next]").focus({preventScroll:true});
  }
  function study(s,after) {
    if(ui.entry?.run && !after && StudyRun.subject(ui.entry,s) && s.question){
      screen(head("本次英语练习已结束")+'<p>完整题单仍可在英语练习中继续。</p>');
      return;
    }
    if(s.paper) return dictation.paper(s);
    if(!s.question) return result(s);
    const q=s.question,x=q.item,m=q.mode;
    const self=["card","shadow","reader"].includes(m);
    const title=games[s.game]?.[0]||modes[m];
    const instruction={en_zh:"选出中文意思",zh_en:"选出英文",listen:"听一听，选出英文",picture:"看图选英文",
      sort:"点选或拖动，排出正确顺序",spell:"写出对应英文",dictation:`听${dictation.language[q.lang||"en"]}，写出英文`,
      pair:"给亮起的英文找个中文伙伴",quiz:"读课文，回答问题",cloze:"补全空缺的英文",
      substitute:"按中文提示，选一个新词替换原句中的词",dialog:"按课文和中文提示，选出下一句"};
    const sourceLabel = `<small>${esc(q.level)} · ${modes[m]}</small>`;
    function objective() {
      const paired=m==="pair"||s.game==="link";
      const anchor = label=>btn("anchor",label,"","eng-lit");
      const left=m==="pair"?q.partners.map(v=>v===q.prompt?anchor(esc(v)):
        `<span class="eng-decoy" lang="en">${esc(v)}</span>`).join(""):paired?anchor(picture(x)):"";
      return `<p>${instruction[m]}</p>
        ${paired?"<small>从左边的圆点拖线，也可以点右边的答案。</small>":""}
        ${m==="quiz"?`<div class="eng-lines">${x.lines.map(line=>`<p lang="en">${esc(line.en)}</p>`).join("")}</div>`:""}
        ${m==="picture"&&!paired?picture(x):""}
        ${q.prompt&&!paired?`<h3 class="eng-big">${esc(q.prompt)}</h3>`:""}
        ${m==="cloze"?`<p>${esc(x.zh)}</p>`:""}
        ${["listen","dictation","en_zh"].includes(m)?player():""}
        ${q.options.length?`<div class="${paired?"eng-pairs":""}">${paired?`<div>${left}</div>
          <svg aria-hidden="true"><path/></svg>`:""}
          <div class="eng-choices">${q.options.map(v=>btn("answer",esc(v),v)).join("")}</div></div>`:
        m==="sort"?'<div data-sort></div>':
        `<form class="eng-row eng-center"><input aria-label="你的答案" name="english" required maxlength="1000" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入英文">
          <button class="primary">确认答案</button></form>`}
        <div class="eng-row eng-center">${btn("hint","给我提示","","textbtn")}<span data-hint></span></div>`;
    }
    const card = () => `<div class="eng-word">
      ${picture(x)}<h3 class="eng-big" lang="en">${esc(x.en)}</h3><small lang="en">${esc(x.ipa)}</small>
      <div data-back hidden>${info(x)}</div>${btn("flip","翻开看释义","","textbtn",'aria-expanded="false"')}
      <small>左右滑动或按 ← → 翻面</small></div>
      ${player()}${m==="shadow"?recorder():enabled("shadow")?`<details><summary>跟着读</summary>${recorder()}</details>`:""}`;
    const labels=m==="card"?["不认识","有点印象","认识"]:["需要帮助","再练一下","能自己读"];
    screen(`<section class="eng-session">
      <div class="eng-row eng-top">${btn("home","‹ 暂停")}<h1>${title}</h1><b>${s.index+1} / ${s.total}</b></div>
      ${track("本组已完成",s.index,s.total)}
      ${s.growthTrial && s.index===0?'<details class="atlas-panel"><summary>把这组练习设为今日成长目标</summary><div data-goal-reservation></div></details>':""}
      <div class="eng-focus atlas-panel eng-${esc(s.game||"plain")}">
        ${scene(s)}${sourceLabel}
        ${!self?objective():x.kind==="text"?'<div data-reader></div>':card()}
        ${self?`<div class="eng-row eng-center">${["again","hard","good"].map((a,i)=>btn("answer",labels[i],a,i===2?"primary":"outline")).join("")}</div>
          <small>自己评价，不计入正确率${x.kind!=="text"?" · 可按 1、2、3":""}</small>`:""}
        ${m==="dictation"?"":source(q)}${btn("answer","跳过这题","__skip__","textbtn")}</div></section>`);
    bindSound(x);
    if ($("[data-goal-reservation]")) globalThis.GrowthLearning?.englishButtons($("[data-goal-reservation]"),s.id,owner);
    let elapsed;
    on.answer=async answer=>{
      if(m==="dictation")media.stop();
      elapsed??=attemptClock.finish();
      const r=await api("answer",{id:s.id,index:s.index,answer,ms:Math.min(300000,elapsed)});
      if(!after && ui.entry?.run)StudyRun.subject(ui.entry,r);
      if(after) {
        if(r.feedback?.skipped) return study(after);
        feedback(q,r,answer);
        const next=$("[data-en=next]");
        if(next) {
          next.textContent="回到原练习 →";
          on.next=()=>study(after);
          $("[data-en=retry]")?.remove();
        }
      } else feedback(q,r,answer);
    };
    on.hint=async(_,b)=>{
      const r=await api("hint",{id:s.id,index:s.index});
      $("[data-hint]").textContent=r.hint;
      b.hidden=true;
    };
    if($("form")) $("form").onsubmit=e=>{
      e.preventDefault();
      const v=$("form input").value.trim();
      if(v) task(()=>on.answer(v));
    };
    if(m==="sort") sort(q);
    if($(".eng-pairs")) connect($(".eng-pairs"));
    if($("[data-reader]")) reader(x,m);
    if($(".eng-word")) {
      let press;
      const card=$(".eng-word");
      on.flip=()=>{
        const back=$("[data-back]"), b=$("[data-en=flip]");
        back.hidden=!back.hidden;
        b.setAttribute("aria-expanded",!back.hidden);
        b.textContent=back.hidden?"翻开看释义":"收起释义";
      };
      card.onpointerdown=e=>{press=e.clientX;};
      card.onpointerup=e=>{if(!e.target.closest("button")&&Math.abs(press-e.clientX)>45)on.flip();};
      root.onkeydown=e=>{
        if(e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.target.closest("audio,input,select,summary"))return;
        if(e.key==="ArrowRight"||e.key==="ArrowLeft"||e.key===" "&&!e.target.closest("button")) {
          e.preventDefault();on.flip();
        } else if(["1","2","3"].includes(e.key)) $("[data-val="+["again","hard","good"][e.key-1]+"]").click();
      };
    }
    if(m==="picture"&&$(".eng-picture")) $(".eng-picture").onerror=()=>status("图片加载失败。可以跳过这题。");
    if(m==="listen") play(x,.94);
    if(m==="dictation") dictation.play(q);
    attemptClock.start("english:"+owner+":"+s.id,s.index);
  }

  function connect(board) {
    const anchor=$(".eng-lit"), path=board.querySelector("path"), choices=$(".eng-choices");
    let pointer, candidate;
    function clear() {
      candidate?.classList.remove("eng-linked");
      candidate=null;
      path.removeAttribute("d");
    }
    function line(target,event) {
      clear();
      const r=board.getBoundingClientRect(), a=anchor.getBoundingClientRect();
      const x=a.right-r.left, y=a.top+a.height/2-r.top;
      const b=target?.getBoundingClientRect();
      const toX=(b?b.left:event.clientX)-r.left, toY=(b?b.top+b.height/2:event.clientY)-r.top;
      const mid=(x+toX)/2;
      path.setAttribute("d",`M${x},${y} C${mid},${y} ${mid},${toY} ${toX},${toY}`);
      candidate=target;
      candidate?.classList.add("eng-linked");
    }
    const option = e=>document.elementFromPoint(e.clientX,e.clientY)?.closest(".eng-pairs .eng-choices button");
    on.anchor=()=>choices.firstElementChild.focus();
    anchor.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return;
      pointer=e.pointerId;
      anchor.setPointerCapture(pointer);
    };
    anchor.onpointermove=e=>{if(pointer===e.pointerId)line(option(e),e);};
    anchor.onlostpointercapture=()=>{if(pointer!=null){pointer=null;clear();}};
    anchor.onpointerup=e=>{
      if(pointer!==e.pointerId)return;
      pointer=null;
      const target=option(e);
      if(target){line(target);target.click();}
      else clear();
    };
    for(const b of choices.children) {
      b.onfocus=b.onpointerenter=()=>{if(pointer==null)line(b);};
      b.onblur=b.onpointerleave=()=>{if(pointer==null&&candidate===b)clear();};
    }
  }

  function sort(q) {
    const area=$("[data-sort]"), picked=[];
    function place(id,target,before) {
      if(id===before) return;
      if(picked.includes(id)) picked.splice(picked.indexOf(id),1);
      if(target==="build") picked.splice(picked.includes(before)?picked.indexOf(before):picked.length,0,id);
      draw();
    }
    function draw() {
      const tile=i=>btn("piece",esc(q.tiles[i].trim()||"␣"),i,"outline");
      area.innerHTML=`<div data-zone="build" aria-label="我的答案">${picked.map(tile).join("")||"把拼块放到这里"}</div>
        <div data-zone="pile" aria-label="可选拼块">${q.tiles.map((_,i)=>picked.includes(i)?"":tile(i)).join("")}</div>
        <div class="eng-row eng-center">${btn("clear","重排")}${btn("assemble","确认答案","","primary",picked.length===q.tiles.length?"":"disabled")}</div>`;
    }
    on.piece=(v,b)=>{
      const wasFocused=b.matches(":focus-visible"), zone=b.parentElement.dataset.zone;
      place(+v,zone==="pile"?"build":"pile");
      if(wasFocused) (area.querySelector(`[data-zone=${zone}] button`)||$("[data-en=assemble]")).focus();
    };
    on.clear=()=>{picked.length=0;draw();};
    on.assemble=()=>on.answer(picked.map(i=>q.tiles[i]).join(q.separator));
    let drag;
    area.onpointerdown=e=>{
      const b=e.target.closest("[data-en=piece]");
      if(!b||!e.isPrimary||e.button!==0)return;
      b.setPointerCapture(e.pointerId);
      drag={b,x:e.clientX,y:e.clientY};
    };
    area.onpointermove=e=>{
      if(drag&&e.isPrimary) Object.assign(drag.b.style,{zIndex:"1",transform:`translate(${e.clientX-drag.x}px,${e.clientY-drag.y}px)`});
    };
    area.onpointercancel=()=>{drag=null;draw();};
    area.onpointerup=e=>{
      if(!drag||!e.isPrimary) return;
      const {b,x,y}=drag;drag=null;
      b.removeAttribute("style");
      if(Math.abs(e.clientX-x)+Math.abs(e.clientY-y)<8)return;
      const node=document.elementFromPoint(e.clientX,e.clientY), zone=node?.closest("[data-zone]");
      if(zone) place(+b.dataset.val,zone.dataset.zone,Number(node.closest("button")?.dataset.val));
      draw();
    };
    draw();
  }

  on.unitRead=async unit=>{
    media.unlock();
    const {items}=await api("list",{unit,kind:"text"});
    if(!items.length) throw Error("本单元还没有已收录的课文。");
    items.sort((a,b)=>a.page-b.page);
    const lines=items.flatMap(item=>item.lines.map((line,i)=>({...line,cast:item.cast,page:line.page||item.page,
      section:i===0?item.en:"",zhSource:item.zhSource})));
    screen(head("单元连续朗读")+`<section class="atlas-panel eng-focus" data-reader></section>`);
    reader({en:items[0].unit,lines},"read");
    on.readAll("",$("[data-en=readAll]"));
  };

  function reader(x,mode) {
    const el=$("[data-reader]"), lines=x.lines;
    el.innerHTML=`<h2 lang="en">${esc(x.en)}</h2>
      <div class="eng-row">
        <label>读法 <select data-style><option value="read">听读</option>
          ${enabled("shadow")?`<option value="shadow" ${mode==="shadow"?"selected":""}>逐句跟读</option>`:""}
          <option value="half">半隐藏背诵</option><option value="full">完整背诵</option></select></label>
        <label><input type="checkbox" data-zh>中文</label>
        ${lines.some(line=>line.speaker)?'<label><input type="checkbox" data-roles checked>分角色朗读</label>':""}
      </div>
      <div class="eng-row">${btn("readAll","▶ 连续播放")}${btn("pause","暂停")}
        ${englishMedia.url(x.audio)?btn("original","整篇原音"):""}<small data-voice></small></div>
      <details><summary>语速与循环播放</summary><div class="eng-row eng-center">
        <label>速度 <select data-rate><option value="0.72">慢</option><option value="0.94" selected>标准</option><option value="1.1">快</option></select></label>
        <label>循环 <select data-loop><option value="off">关闭</option><option value="one">单句</option>
          <option value="part">选段</option></select></label>
        <label hidden data-span>从 <input type="number" min="1" max="${lines.length}" value="1" data-first>
          到 <input type="number" min="1" max="${lines.length}" value="${lines.length}" data-last> 句</label>
        </div></details>
      <p class="meta">点 ▶ 听一句，点单词查释义，点空格看提示。</p>
      <div class="eng-lines"></div><div class="eng-definition" aria-live="polite"></div>
      <div data-mic></div>`;
    if(typeof studentProfile!=="undefined" && studentProfile.preferences)$("[data-rate]").value=studentProfile.preferences.rate;
    let index=0, token=0;
    const rows=$(".eng-lines"),style=$("[data-style]"),loop=$("[data-loop]");
    const tokens = en => {
      let word=0;
      return en.split(/([a-zA-Z]+(?:['’-][a-zA-Z]+)*)/).map((w,i)=>{
        if(!(i%2)) return esc(w);
        const hide=style.value==="full"||style.value==="half"&&word++%2===0;
        return btn(hide?"reveal":"lookup",hide?"____":esc(w),w,"eng-token");
      }).join("");
    };
    function focus(i) {
      if(index!==i||!$("[data-record]")){
        media.reset();
        index=i;
        $("[data-mic]").innerHTML=style.value==="read"?"":`<p>第 ${i+1} 句</p>`+recorder();
        bindSound(lines[i]);
      }
      rows.querySelector(".current")?.classList.remove("current");
      rows.children[i].classList.add("current");
      const top=rows.children[i].getBoundingClientRect().top-rows.getBoundingClientRect().top;
      if(top<0||top+rows.children[i].offsetHeight>rows.clientHeight)rows.scrollTop+=top;
    }
    function draw(){
      on.pause();
      media.reset();
      $("[data-mic]").innerHTML="";
      $(".eng-definition").textContent="";
      rows.innerHTML=lines.map((v,i)=>`<div>${btn("readOne","▶ "+(i+1),i,"textbtn",`aria-label="播放第${i+1}句"`)}
        <div lang="en">${v.section?`<b>${esc(v.section)}</b><br>`:""}${v.speaker?`<small>${esc(v.speaker)} · </small>`:""}${tokens(v.spoken||v.en)}${v.page&&v.page!==x.page?` <small>第 ${v.page} 页</small>`:""}
        ${$("[data-zh]").checked&&v.zh?`<p lang="zh" class="meta">${esc(v.zh)} ${(v.zhSource||x.zhSource)==="教材"?"":"· "+esc(v.zhSource||x.zhSource)}</p>`:""}</div></div>`).join("");
      focus(index);
    }
    async function sequence(i,all) {
      const id=++token,part=loop.value==="part";
      const first=part?Number($("[data-first]").value)-1:0,last=part?Number($("[data-last]").value)-1:lines.length-1;
      if(!Number.isInteger(first)||!Number.isInteger(last)||first<0||last>=lines.length||first>last) {
        status("请检查选段的起止句号。");return;
      }
      if(i<first||i>last)i=first;
      do {
        focus(i);
        const line=lines[i];
        const speaker=$("[data-roles]")?.checked?line.speaker:null;
        if(!await play({...line,speaker,cast:line.cast||x.cast},Number($("[data-rate]").value))||!el.isConnected||id!==token||document.hidden)return;
        if(loop.value==="one")continue;
        if(!all&&!part)break;
        if(i===last&&!part)break;
        i=i===last?first:i+1;
      } while(true);
      $("[data-en=readAll]").textContent="▶ 从头播放";
    }
    on.pause=()=>{
      token++;
      media.stop();
      $("[data-en=readAll]").textContent=index?"▶ 从这句继续":"▶ 连续播放";
    };
    on.readAll=(_,b)=>{sequence(b.textContent.includes("从头")?0:index,true);};
    on.readOne=v=>{sequence(+v,false);};
    on.original=()=>{
      on.pause();
      play({audio:x.audio,en:lines.map(v=>v.en).join(" ")},Number($("[data-rate]").value));
    };
    on.reveal=(v,b)=>{b.textContent=v;b.dataset.en="lookup";};
    on.lookup=async v=>{
      on.pause();
      const {items}=await api("list",{kind:"word",word:v,units:[],lessons:[]});
      const match=items.filter(a=>a.en.toLowerCase()===v.toLowerCase());
      $(".eng-definition").innerHTML=`<b lang="en">${esc(v)}</b> `+(match.map(a=>
        `<p>${esc(a.zh)} · ${esc(a.zhSource)} · ${esc(a.unit)} ${a.saved?"已加入":btn("add","加入生词本",a.id)}</p>`).join("")||"当前教材范围暂无独立词条");
      $(".eng-definition").scrollIntoView({block:"nearest"});
    };
    on.add=async(id,b)=>{await api("save",{item:id,saved:true});b.textContent="已加入";b.disabled=true;};
    const roles=$("[data-roles]");
    if(roles)roles.onchange=on.pause;
    loop.onchange=()=>{on.pause();$("[data-span]").hidden=loop.value!=="part";};
    $("[data-span]").onchange=on.pause;
    style.onchange=$("[data-zh]").onchange=draw;
    draw();
  }
  return study;
}
