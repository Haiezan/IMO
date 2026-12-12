"use strict";

function chineseMixedDictation(ui) {
  const {host,title,items,node,btn,screen,notice,back,home,save,review,initialLimit,settings,range,records,source,draft,restored}=ui;
  const selected=new Set(items.map(item=>item.text));
  const byText=new Map(items.map(item=>[item.text,item]));
  const kinds=new Set(initialLimit?["字","词"]:settings.kinds||["字","词"]);
  if(!items.some(item=>item.kinds.some(k=>kinds.has(k))))for(const item of items)for(const k of item.kinds)kinds.add(k);
  let {method="键盘输入",shuffle=true,gap=20}=settings,limit=initialLimit??settings.limit??10;
  let all=settings.all??false,order,offset,pack,index,ink,answers,skipped,checked,hinted,photo,request,player;
  const maxCount=()=>chineseDictationGroupSize(method,source.review);
  const grouped=()=>order.length>maxCount();
  const groupLabel=()=>"第 "+(offset/maxCount()+1)+" / "+Math.ceil(order.length/maxCount())+" 组";
  function remember(upload=false){
    const error=draft.write({source,order,offset,method,gap,index,answers,request,upload,
      ink:method==="田字格手写"?ink:undefined,skipped:[...skipped],checked:[...checked],hinted:[...hinted]});
    if(error)notice(error);
    return !error;
  }
  function group(start,saved){
    offset=start;index=saved?.index??0;photo="";
    pack=order.slice(offset,offset+maxCount()).map(text=>byText.get(text));
    answers=saved?.answers??pack.map(()=>"");
    skipped=new Set(saved?.skipped);checked=new Set(saved?.checked);hinted=new Set(saved?.hinted);
    ink=saved?.ink??pack.map(x=>Array.from(x.text,()=>[]));
    request=saved?.request??Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  }
  const fieldset=title=>{const f=node("fieldset");f.append(node("legend",title));return f;};
  function option(parent,text,type,checked,change){
    const label=node("label"),input=node("input");input.type=type;input.checked=checked;
    if(type==="radio")input.name="zh-write-mode";
    label.append(input," "+text);parent.append(label);input.onchange=()=>change(input.checked);return input;
  }
  function setup(){
    stop();screen("听写",true);
    const top=node("div"),panel=node("section");
    top.className="eng-session eng-row eng-top zh-dict-header";
    btn(top,back===home?"返回书架":initialLimit?"返回生字词本":"返回教材",back,"back");top.append(node("h1","听写"));
    if(range)btn(top,"学习范围",range,"select");
    panel.className="atlas-panel eng-stack eng-dict eng-session zh-dict-setup";host.append(top);
    chineseDictationPending(ui);host.append(panel);
    panel.append(node("h2",title));
    const types=fieldset("听写内容 · 可多选"),modes=fieldset("作答方式");
    const available=()=>items.filter(item=>item.kinds.some(k=>kinds.has(k)));
    for(const [kind,label] of [["字","生字组词"],["词","课内词语"]]){
      const count=items.filter(item=>item.kinds.includes(kind)).length;
      if(count)option(types,label+" "+count,"checkbox",kinds.has(kind),enabled=>{
        if(enabled)kinds.add(kind);else kinds.delete(kind);
        if(!initialLimit&&available().length)settings.kinds=[...kinds];
        refresh();
      });
    }
    for(const name of ["键盘输入","纸笔拍照","田字格手写"])option(modes,name,"radio",method===name,()=>{
      settings.method=method=name;
      if(limit>maxCount())number.value=limit=maxCount();
      update();
    });
    const custom=node("details"),words=node("div");words.className="zh-word-picks";
    custom.append(node("summary","自选词目"));
    btn(custom,"全选",()=>{for(const item of available())selected.add(item.text);refresh();},"select");
    btn(custom,"清空选择",()=>{selected.clear();refresh();},"close");custom.append(words);
    custom.ontoggle=()=>{if(custom.open)refresh();};
    const countBox=node("div");countBox.className="eng-row";
    const label=node("label"),prefix=node("span"),number=node("input");number.type="number";number.min=1;number.required=true;
    number.value=limit=Number.isInteger(limit)?Math.min(limit,maxCount()):10;
    number.oninput=()=>{limit=number.valueAsNumber;update();};label.append(prefix,number," 题");countBox.append(label);
    option(countBox,"全部","checkbox",all,x=>{
      settings.all=all=x;
      if(!all)number.value=Number.isFinite(limit)?limit:"";
      update();
    });
    option(countBox,"乱序","checkbox",shuffle,x=>{settings.shuffle=shuffle=x;});
    const guide=node("small"),info=node("strong"),actions=node("div");actions.className="eng-row";
    info.setAttribute("aria-live","polite");
    panel.append(types,modes,guide,countBox,custom,actions);
    const chosen=()=>available().filter(item=>selected.has(item.text));
    const start=btn(actions,"开始听写",()=>{
      if(draft.read()&&!window.confirm("开始新听写会替换本册未完成的进度。确定开始？"))return;
      order=chosen().map(item=>item.text);
      if(shuffle)for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
      if(!all)order=order.slice(0,limit);
      group(0);
      question();
    },"next");start.className="primary";actions.append(info);
    function update(){
      const max=maxCount(),n=chosen().length,valid=all||Number.isInteger(limit)&&limit>=1&&limit<=max;
      prefix.textContent=all?"共 ":"最多 ";
      if(all)number.value=n;
      number.disabled=all;number.max=all?n:max;start.disabled=!n||!valid;
      if(!initialLimit&&valid&&!all)settings.limit=limit;
      guide.textContent="每题自动读 3 遍，"+({"键盘输入":"输入答案后逐题核对。","纸笔拍照":"按题号作答，每组拍一张整页照片。","田字格手写":"每格写一个字，交卷后按题号批改。"}[method])+
        (all&&n>max?"每组最多 "+max+" 题，分组保存。":"");
      info.textContent=!valid?"请输入 1 至 "+max+" 题。":!available().length?"请勾选听写内容。":!n?"请至少选择一个词目。":
        "本轮 "+(all?n:Math.min(n,limit))+" 题"+(all&&n>max?" · 共 "+Math.ceil(n/max)+" 组":"");
    }
    function refresh(){
      words.replaceChildren();
      if(custom.open)for(const item of available())option(words,item.text,"checkbox",selected.has(item.text),enabled=>{
        if(enabled)selected.add(item.text);else selected.delete(item.text);update();
      });
      update();
    }
    refresh();records?.();
  }
  function stop(){player?.dispose();player=null;chineseMedia.stop();}
  function sheet(){
    const cell=100,width=Math.max(...ink.map(row=>row.length));
    const c=node("canvas");c.width=(width+1)*cell;c.height=ink.length*cell;
    const ctx=c.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle="#222";ctx.font="30px sans-serif";ctx.strokeStyle="#222";ctx.lineWidth=3;ctx.lineCap=ctx.lineJoin="round";
    ink.forEach((row,i)=>{
      ctx.fillText((i+1)+".",12,i*cell+60);
      row.forEach((lines,j)=>lines.forEach(points=>{
        ctx.beginPath();
        points.forEach(([x,y],n)=>{const px=(j+1)*cell+5+x*0.9,py=i*cell+5+y*0.9;
          if(n)ctx.lineTo(px,py);else{ctx.moveTo(px,py);ctx.lineTo(px+0.1,py+0.1);}
        });ctx.stroke();
      }));
    });
    return c.toDataURL("image/jpeg",0.9);
  }
  async function submit(media){
    player?.pause();
    remember(!!media&&method==="纸笔拍照");
    const data={method,targets:pack.map(x=>x.text),skipped:[...skipped],request};
    if(hinted.size)data.hinted=[...hinted];
    if(media)Object.assign(data,{media:media.split(",")[1],mime:"image/jpeg"});else data.answers=answers;
    const saved=await save(data);
    stop();
    const next=offset+pack.length;
    if(next<order.length){
      group(next);
      const stored=remember();
      review(saved,false,{offset,total:order.length,start:()=>question()});
      if(!stored)notice("本组已保存。请直接继续下一组，离开页面可能丢失进度。");
    }else{
      const error=draft.write(null);
      review(saved);
      if(error)notice(error);
    }
  }
  function upload(){
    stop();screen("拍照交卷",true);
    const panel=node("section"),bar=node("div");
    panel.className="eng-session atlas-panel eng-stack zh-dict-upload";bar.className="eng-row eng-top";
    host.append(panel);panel.append(bar,node("p",(grouped()?groupLabel()+"，本组":"共 ")+pack.length+" 题。按题号拍一张整页答卷，只拍题号和答案，避开姓名和人脸。"));
    remember(true);
    bar.append(node("h1","拍照交卷"));
    btn(bar,"回去重听",()=>{index=pack.length-1;question();},"previous");
    const pick=node("div");pick.className="eng-row";pick.innerHTML='<button type="button" class="outline" data-camera>拍照</button> <button type="button" class="outline" data-gallery>从相册选择</button>';
    chineseActions.set(pick.querySelector("[data-camera]"),"拍照",{symbol:"camera"});
    chineseActions.set(pick.querySelector("[data-gallery]"),"从相册选择",{symbol:"photo"});
    panel.append(pick);
    const img=node("img");img.className="zh-answer-photo";img.alt="本轮默写答卷";img.hidden=!photo;
    if(photo)img.src=photo;panel.append(img);
    const actions=node("div");actions.className="eng-row";
    panel.append(node("small","照片会保存到我的作品集。交卷前离开页面，需要重新选择照片。"),actions);
    const send=btn(actions,"上传并请 AI 批改",()=>submit(photo),"check");send.disabled=!photo;send.className="primary";
    let ticket=0;
    const remove=btn(actions,"移除照片",()=>{
      ticket++;photo="";img.removeAttribute("src");img.hidden=remove.hidden=send.disabled=true;
    },"trash");remove.hidden=!photo;
    bindPhotoPickers(pick,async files=>{
      const version=++ticket;send.disabled=true;
      try{
        if(!files[0]||files[0].size>24*1024*1024)throw Error("请选择 24 MB 以内的一张答卷照片。");
        const data=await chineseMedia.photo(files[0]);
        if(!pick.isConnected||version!==ticket)return;
        notice("");photo=data;img.src=photo;img.hidden=remove.hidden=false;
      }catch(e){if(version===ticket)notice(e.message);}
      finally{if(version===ticket)send.disabled=!photo;}
    });
  }
  function question(autoplay=false){
    stop();screen("听写",true);
    const top=node("header"),progress=node("progress"),stage=node("section");
    top.className="eng-session zh-dict-top";stage.className="atlas-panel eng-session eng-focus eng-stack zh-studio zh-dict-focus";
    progress.max=order.length;progress.value=offset+index+1;progress.setAttribute("aria-label","当前题号");
    host.append(top,stage);
    remember();
    btn(top,"暂停",()=>{
      stop();stage.replaceChildren(node("h2","听写已暂停"));
      if(remember()){
        stage.append(node("small","进度已保存在当前浏览器，可从语文首页继续。"));
        btn(stage,"保存进度并退出",home,"back");
      }
      btn(stage,"继续听写",question,"play").className="primary";btn(stage,"重新选题",setup,"book");
      top.querySelector("button").disabled=true;
    },"pause");
    top.append(node("h1",method==="纸笔拍照"?"纸笔听写":"听写"),node("strong",(offset+index+1)+" / "+order.length),progress);
    const current=pack[index];
    const paper=method==="纸笔拍照";
    stage.append(node("small",method+" · "+(current.text.length===1?"生字":"词语")+(grouped()?" · "+groupLabel():"")),
      node("h2",paper?"第 "+(index+1)+" 题":current.text.length===1?"听提示，写出一个字":"听中文，写出整个词语"));
    if(paper)stage.append(node("p","在纸上写好题号 "+(index+1)+"，再写出答案。"));
    const controls=node("div"),status=node("small");controls.className="eng-row";stage.append(controls,status);
    const last=index===pack.length-1;
    const pacing=node("div");pacing.className="eng-row";stage.append(pacing);
    let toggle;
    if(!last){
      toggle=btn(pacing,"连续听写",()=>player.toggle(),"play");
      toggle.setAttribute("aria-pressed","false");
      const label=node("label","读完 3 遍等 "),select=node("select");
      for(const seconds of [10,20,30])select.add(new Option(seconds+" 秒",seconds));
      select.value=gap;label.append(select);pacing.append(label);
      select.onchange=()=>{settings.gap=gap=Number(select.value);player.setGap(gap);remember();};
    }else pacing.append(node("small",(grouped()?"本组":"")+"最后一题，写完后交卷。"));
    player=chineseDictationPlayback({status,toggle,gap,word:current.cue,onNext:()=>{
      const typing=method==="键盘输入"&&(composing||(!checked.has(index)&&answers[index].trim().length<current.text.length));
      const writing=method==="田字格手写"&&(drawing||ink[index].some(lines=>!lines.length));
      if(typing||writing){
        status.textContent="连续听写已暂停，请写完这个词。";return;
      }
      skipped.delete(index);
      index++;question(true);
    }});
    btn(controls,"重听",()=>player.play(0.85,1),"speaker");
    btn(controls,"慢速播放",()=>player.play(0.72,1),"play");
    btn(controls,"停止",()=>player.pause(),"stop").className="textbtn";
    const answerRow=node("div");answerRow.className="eng-row";stage.append(answerRow);
    if(index&&method!=="键盘输入")btn(answerRow,"上一题",()=>{index--;question();},"previous");
    let field,composing=false,drawing=false;
    if(method==="田字格手写"){
      const grids=node("div");grids.className="zh-dict-grids";answerRow.append(grids);
      grids.addEventListener("gotpointercapture",()=>{drawing=true;});
      grids.addEventListener("lostpointercapture",()=>{drawing=false;});
      grids.addEventListener("pointerup",()=>remember());
      grids.addEventListener("click",e=>{if(e.target.closest("button"))remember();});
      ink[index].forEach((lines,j)=>{
        const box=node("div");box.append(node("strong","第 "+(j+1)+" 格"));grids.append(box);
        const pad=chineseInk(box,[],lines);pad.mode.value="默写";pad.mode.hidden=true;pad.mode.onchange();
        ink[index][j]=pad.lines;
      });
    }else if(!paper){
      field=node("input");field.maxLength=32;field.autocomplete="off";field.placeholder="输入词语";
      field.setAttribute("aria-label","写下听到的词语");field.value=answers[index];
      field.addEventListener("compositionstart",()=>{composing=true;});
      field.addEventListener("compositionend",()=>{composing=false;});
      field.oninput=()=>{answers[index]=field.value;remember();};answerRow.append(field);
    }
    async function advance(){
      if(!last){index++;question();return;}
      if(method==="纸笔拍照"&&skipped.size<pack.length)upload();
      else await submit(method==="田字格手写"&&skipped.size<pack.length?sheet():null);
    }
    const nextLabel=last?(paper?"拍照交卷":offset+pack.length<order.length?"保存本组":"保存本轮"):"下一题";
    const feedback=()=>answers[index].trim()===current.text?"写对了！":"需要订正。你写的是「"+answers[index].trim()+"」，正确答案是「"+current.text+"」。";
    const confirm=btn(answerRow,field?"确认答案":nextLabel,async()=>{
      if(method==="田字格手写"&&ink[index].some(lines=>!lines.length))throw Error("请在每个田字格写一个字。");
      if(field&&!checked.has(index)){
        if(composing)return;
        if(!field.value.trim())throw Error("请先输入听到的词语。");
        if(!player.continuous)player.pause();
        field.readOnly=true;checked.add(index);skipped.delete(index);remember();
        result.textContent=feedback();hint.hidden=true;
        chineseActions.set(confirm,nextLabel,{symbol:last?"save":"next"});skip.hidden=true;return;
      }
      skipped.delete(index);await advance();
    },field?"check":last?"save":"next");confirm.className="primary";
    if(field){
      field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing&&e.keyCode!==229&&!composing&&!e.repeat){e.preventDefault();confirm.click();}};
      requestAnimationFrame(()=>{if(field.isConnected)field.focus({preventScroll:true});});
    }
    if(paper&&!last)btn(stage,"已经写完，去交卷",()=>{skipped.delete(index);upload();},"check").className="textbtn";
    const result=node("p");result.setAttribute("role","status");result.className="eng-feedback";stage.append(result);
    const extra=node("div");extra.className="eng-row";stage.append(extra);
    function showHint(){
      result.textContent="这个词有 "+Array.from(current.text).length+" 个字。"+
        (current.chars.length?"里面有本课生字「"+current.chars[0]+"」。":"");
    }
    const hint=btn(extra,"给我提示",()=>{hinted.add(index);showHint();remember();},"hint");
    const skip=btn(extra,"跳过这题",async()=>{skipped.add(index);answers[index]="";await advance();},"forward");
    hint.className=skip.className="textbtn";
    if(checked.has(index)){
      field.readOnly=true;hint.hidden=skip.hidden=true;result.textContent=feedback();
      chineseActions.set(confirm,nextLabel,{symbol:last?"save":"next"});
    }else{
      if(hinted.has(index))showHint();
      if(autoplay&&toggle)player.toggle();else player.play();
    }
  }
  if(restored){
    if(!restored.order.slice(restored.offset).every(text=>byText.has(text)))throw Error("听写内容有变化，请重新选题。");
    order=restored.order;method=settings.method=restored.method;gap=settings.gap=restored.gap;
    group(restored.offset,restored);
    if(restored.upload)upload();else question();
  }else setup();
}

// One player owns the three readings and the writing interval for the displayed word.
function chineseDictationPlayback({status,toggle,gap,word,onNext}){
  let continuous=false,phase="idle",timer,version=0;
  const active=()=>status.isConnected&&!document.hidden;
  function setContinuous(value){
    continuous=value;
    if(toggle){
      chineseActions.set(toggle,value?"暂停连续听写":"连续听写",{symbol:value?"pause":"play"});
      toggle.setAttribute("aria-pressed",String(value));
    }
  }
  function cancel(){
    version++;clearTimeout(timer);phase="idle";setContinuous(false);
  }
  function pause(){
    cancel();chineseMedia.stop();status.textContent="播放已停止";
  }
  function waitForNext(){
    phase="waiting";status.textContent="已读完 3 遍，"+gap+" 秒后读下一个词。";
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(!continuous||!active()){cancel();return;}
      cancel();onNext();
    },gap*1000);
  }
  function play(rate=0.85,times=3,join=false){
    cancel();chineseMedia.stop();setContinuous(join);
    const ticket=version;let n=0;
    phase=times===3?"reading":"slow";
    function again(){
      if(ticket!==version||!active())return;
      n++;const voice=narration.chineseVoice()?.name;
      status.textContent="第 "+n+" / "+times+" 遍"+(voice?" · "+voice:"");
      chineseMedia.speak(word,rate,err=>{
        if(ticket!==version||!active())return;
        if(err){cancel();status.textContent="暂时无法播放，可再听一次或更换网站中文音色。";return;}
        if(n<times){timer=setTimeout(again,1000);return;}
        phase=times===3?"finished":"idle";
        if(continuous)waitForNext();
      });
    }
    again();
  }
  function toggleRun(){
    if(continuous){pause();return;}
    if(phase==="reading"){setContinuous(true);return;}
    if(phase==="finished"){setContinuous(true);waitForNext();return;}
    play(0.85,3,true);
  }
  const hide=()=>{if(document.hidden)pause();};
  document.addEventListener("visibilitychange",hide);
  window.addEventListener("pagehide",pause);
  const observer=new MutationObserver(()=>{if(!status.isConnected)dispose();});
  observer.observe(document.body,{childList:true,subtree:true});
  function dispose(){
    cancel();observer.disconnect();document.removeEventListener("visibilitychange",hide);
    window.removeEventListener("pagehide",pause);
  }
  return {play,pause,dispose,toggle:toggleRun,get continuous(){return continuous;},
    setGap(seconds){gap=seconds;if(phase==="waiting")waitForNext();}};
}
