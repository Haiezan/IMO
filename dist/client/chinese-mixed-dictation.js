"use strict";

function chineseMixedDictation({host, title, items, node, btn, screen, notice, back, save, review, initialLimit=10}) {
  const selected=new Set(items.map(item=>item.text)), kinds=new Set(["字","词"]);
  let method="田字格手写",limit=initialLimit,shuffle=true,pack=[],index=0,ink=[],answers=[],skipped,checked,hinted,photo="",request,player,gap=20;
  const fieldset=title=>{const f=node("fieldset");f.append(node("legend",title));return f;};
  function option(parent,text,type,checked,change){
    const label=node("label"),input=node("input");input.type=type;input.checked=checked;
    if(type==="radio")input.name="zh-write-mode";
    label.append(input," "+text);parent.append(label);input.onchange=()=>change(input.checked);return input;
  }
  function setup(){
    stop();screen("字词默写",true);
    const panel=node("section");panel.className="atlas-panel eng-stack eng-dict eng-session zh-dict-setup";host.append(panel);
    panel.append(node("h2",title));
    const types=fieldset("听写内容 · 可多选"),modes=fieldset("作答方式");
    const available=()=>items.filter(item=>item.kinds.some(k=>kinds.has(k)));
    for(const [kind,label] of [["字","生字组词"],["词","课内词语"]]){
      const count=items.filter(item=>item.kinds.includes(kind)).length;
      if(count)option(types,label+" "+count,"checkbox",kinds.has(kind),enabled=>{
        if(enabled)kinds.add(kind);else kinds.delete(kind);refresh();
      });
    }
    for(const name of ["田字格手写","纸笔拍照","键盘输入"])option(modes,name,"radio",method===name,()=>{method=name;});
    const custom=node("details"),words=node("div");words.className="zh-word-picks";
    custom.append(node("summary","自选词目"));btn(custom,"清空选择",()=>{selected.clear();refresh();},"close");custom.append(words);
    const countBox=node("div");countBox.className="eng-row";
    const label=node("label","最多 "),number=node("input");number.type="number";number.min=1;number.max=20;number.value=limit;
    number.oninput=()=>{limit=number.valueAsNumber;update();};label.append(number," 题");countBox.append(label);
    option(countBox,"乱序","checkbox",shuffle,x=>{shuffle=x;});
    const info=node("small"),actions=node("div");actions.className="eng-row";
    panel.append(types,modes,node("small","每题读三遍，听中文，写出整个词语。"),countBox,custom,info,actions);
    const chosen=()=>available().filter(item=>selected.has(item.text));
    const start=btn(actions,"开始默写",()=>{
      pack=chosen();
      if(shuffle)for(let i=pack.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pack[i],pack[j]]=[pack[j],pack[i]];}
      pack=pack.slice(0,limit);index=0;photo="";answers=pack.map(()=>"");skipped=new Set();checked=new Set();hinted=new Set();
      ink=pack.map(x=>Array.from(x.text,()=>[]));
      request=Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
      question();
    },"next");start.className="primary";
    btn(actions,"返回教材",back,"book");
    function update(){
      const n=chosen().length,valid=Number.isInteger(limit)&&limit>=1&&limit<=20;
      start.disabled=!n||!valid;
      info.textContent=!valid?"请输入 1 至 20 题。":"本轮 "+Math.min(n,limit)+" 题";
    }
    function refresh(){
      words.replaceChildren();
      for(const item of available())option(words,item.text,"checkbox",selected.has(item.text),enabled=>{
        if(enabled)selected.add(item.text);else selected.delete(item.text);update();
      });
      update();
    }
    refresh();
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
    stop();
    const data={method,targets:pack.map(x=>x.text),skipped:[...skipped],request};
    if(hinted.size)data.hinted=[...hinted];
    if(media)Object.assign(data,{media:media.split(",")[1],mime:"image/jpeg"});else data.answers=answers;
    review(await save(data));
  }
  function upload(){
    stop();screen("拍照交卷");
    host.append(node("p","把本轮 "+pack.length+" 题按题号写在一页纸上，再拍下整页答案。"));
    const pick=node("div");pick.innerHTML='<button type="button" class="outline" data-camera>拍照</button> <button type="button" class="outline" data-gallery>从相册选择</button>';
    chineseActions.set(pick.querySelector("[data-camera]"),"拍照",{symbol:"camera"});
    chineseActions.set(pick.querySelector("[data-gallery]"),"从相册选择",{symbol:"photo"});
    host.append(pick);
    const img=node("img");img.className="zh-answer-photo";img.alt="本轮默写答卷";img.hidden=!photo;
    if(photo)img.src=photo;host.append(img);
    const send=btn(host,"上传并请 AI 批改",()=>submit(photo),"check");send.disabled=!photo;
    let ticket=0;
    bindPhotoPickers(pick,async files=>{
      const version=++ticket;send.disabled=true;
      try{
        if(!files[0]||files[0].size>24*1024*1024)throw Error("请选择 24 MB 以内的一张答卷照片。");
        const data=await chineseMedia.photo(files[0]);
        if(!pick.isConnected||version!==ticket)return;
        photo=data;img.src=photo;img.hidden=false;
      }catch(e){if(version===ticket)notice(e.message);}
      finally{if(version===ticket)send.disabled=!photo;}
    });
    btn(host,"回去重听",question,"previous");
  }
  function question(autoplay=false){
    stop();screen("听写",true);
    const top=node("header"),progress=node("progress"),stage=node("section");
    top.className="eng-session zh-dict-top";stage.className="atlas-panel eng-session eng-focus eng-stack zh-studio zh-dict-focus";
    progress.max=pack.length;progress.value=index;progress.setAttribute("aria-label","本轮已完成题数");
    host.append(top,stage);
    btn(top,"暂停",()=>{
      stop();stage.replaceChildren(node("h2","听写已暂停"));
      btn(stage,"继续默写",question,"play");btn(stage,"重新选题",setup,"book");
      top.querySelector("button").disabled=true;
    },"pause");
    top.append(node("h1","听写"),node("strong",(index+1)+" / "+pack.length),progress);
    const current=pack[index];
    stage.append(node("small",method+" · 听写"),node("h2",current.text.length===1?"听提示，写出一个字":"听中文，写出整个词语"));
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
      select.onchange=()=>{gap=Number(select.value);player.setGap(gap);};
    }else pacing.append(node("small","最后一题，写完后交卷。"));
    player=chineseDictationPlayback({status,toggle,gap,word:current.cue,onNext:()=>{
      const typing=method==="键盘输入"&&(composing||(!checked.has(index)&&answers[index].trim().length<current.text.length));
      const writing=method==="田字格手写"&&(drawing||ink[index].some(lines=>!lines.length));
      if(typing||writing){
        status.textContent="连续听写已暂停，请写完这个词。";return;
      }
      skipped.delete(index);
      index++;question(true);
    }});
    btn(controls,"听发音",()=>player.play(),"speaker");
    btn(controls,"慢速播放",()=>player.play(0.72,1),"play");
    btn(controls,"停止",()=>player.pause(),"stop");
    const answerRow=node("div");answerRow.className="eng-row";stage.append(answerRow);
    let field,composing=false,drawing=false;
    if(method==="田字格手写"){
      const grids=node("div");grids.className="zh-dict-grids";answerRow.append(grids);
      grids.addEventListener("gotpointercapture",()=>{drawing=true;});
      grids.addEventListener("lostpointercapture",()=>{drawing=false;});
      ink[index].forEach((lines,j)=>{
        const box=node("div");box.append(node("strong","第 "+(j+1)+" 格"));grids.append(box);
        const pad=chineseInk(box,[],lines);pad.mode.value="默写";pad.mode.hidden=true;pad.mode.onchange();
        ink[index][j]=pad.lines;
      });
    }else if(method==="纸笔拍照"){
      answerRow.append(node("p","请在本子上写下第 "+(index+1)+" 题的完整词语。"));
    }else{
      field=node("input");field.maxLength=32;field.autocomplete="off";field.placeholder="输入词语";
      field.setAttribute("aria-label","写下听到的词语");field.value=answers[index];
      field.oncompositionstart=()=>{composing=true;};field.oncompositionend=()=>{composing=false;};
      field.oninput=()=>{answers[index]=field.value;};answerRow.append(field);
    }
    async function advance(){
      stop();
      if(!last){index++;question();return;}
      if(method==="纸笔拍照"&&skipped.size<pack.length)upload();
      else await submit(method==="田字格手写"&&skipped.size<pack.length?sheet():null);
    }
    const nextLabel=last?(method==="纸笔拍照"?"拍照交卷":"保存本轮"):"下一题";
    const feedback=()=>answers[index].trim()===current.text?"写对了！":"需要订正，完整词语是「"+current.text+"」。";
    const confirm=btn(answerRow,field?"确认答案":nextLabel,async()=>{
      if(method==="田字格手写"&&ink[index].some(lines=>!lines.length))throw Error("请在每个田字格写一个字。");
      if(field&&!checked.has(index)){
        if(!field.value.trim())throw Error("请先输入听到的词语。");
        if(!player.continuous)player.pause();
        field.readOnly=true;checked.add(index);skipped.delete(index);
        result.textContent=feedback();hint.hidden=true;
        chineseActions.set(confirm,nextLabel,{symbol:last?"save":"next"});skip.hidden=true;return;
      }
      skipped.delete(index);await advance();
    },field?"check":last?"save":"next");confirm.className="primary";
    if(field)field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();confirm.click();}};
    const result=node("p");result.setAttribute("role","status");result.className="eng-feedback";stage.append(result);
    const hint=btn(stage,"给我提示",()=>{
      hinted.add(index);
      result.textContent="这个词有 "+Array.from(current.text).length+" 个字。"+
        (current.chars.length?"里面有本课生字「"+current.chars[0]+"」。":"");
    },"hint");
    const skip=btn(stage,"跳过这题",async()=>{skipped.add(index);answers[index]="";await advance();},"forward");
    hint.className=skip.className="textbtn";
    if(index&&method!=="键盘输入")btn(stage,"上一题",()=>{index--;question();},"previous");
    if(checked.has(index)){
      field.readOnly=true;hint.hidden=skip.hidden=true;result.textContent=feedback();
      chineseActions.set(confirm,nextLabel,{symbol:last?"save":"next"});
    }else if(autoplay&&toggle)player.toggle();else player.play();
  }
  setup();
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
        if(n<times){timer=setTimeout(again,550);return;}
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
