"use strict";

function chineseMixedDictation({host, title, items, node, btn, screen, notice, back, save, review}) {
  const selected=new Set(items.map(item=>item.text)), kinds=new Set(["字","词"]);
  let method="田字格手写",limit=10,shuffle=true,pack=[],index=0,ink=[],answers=[],skipped,checked,photo="",request,round=0;
  const fieldset=title=>{const f=node("fieldset");f.append(node("legend",title));return f;};
  function option(parent,text,type,checked,change){
    const label=node("label"),input=node("input");input.type=type;input.checked=checked;
    if(type==="radio")input.name="zh-write-mode";
    label.append(input," "+text);parent.append(label);input.onchange=()=>change(input.checked);return input;
  }
  function setup(){
    round++;screen("字词默写",true);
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
      pack=pack.slice(0,limit);index=0;photo="";answers=pack.map(()=>"");skipped=new Set();checked=new Set();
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
  function stop(){round++;chineseMedia.stop();}
  function read(status,rate=0.85,times=3){
    stop();const ticket=round;let n=0;
    function again(){
      if(ticket!==round||!status.isConnected)return;
      ++n;const voice=narration.chineseVoice()?.name;
      status.textContent="第 "+n+" / "+times+" 遍"+(voice?" · "+voice:"");
      chineseMedia.speak(pack[index].cue,rate,err=>{
        if(ticket!==round||!status.isConnected)return;
        if(err){status.textContent="暂时无法播放，可再听一次或更换网站中文音色。";return;}
        if(n<times)setTimeout(again,550);
      });
    }
    again();
  }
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
    round++;chineseMedia.stop();
    const data={method,targets:pack.map(x=>x.text),skipped:[...skipped],request};
    if(media)Object.assign(data,{media:media.split(",")[1],mime:"image/jpeg"});else data.answers=answers;
    review(await save(data));
  }
  function upload(){
    round++;screen("拍照交卷");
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
  function question(){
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
    stage.append(node("small",method+" · 听写"),node("h2","听中文，写出整个词语"));
    const controls=node("div"),status=node("small");controls.className="eng-row";stage.append(controls,status);
    btn(controls,"听发音",()=>read(status),"speaker");
    btn(controls,"慢速播放",()=>read(status,0.72,1),"play");
    btn(controls,"停止",()=>{stop();status.textContent="播放已停止";},"stop");
    const answerRow=node("div");answerRow.className="eng-row";stage.append(answerRow);
    let field;
    if(method==="田字格手写"){
      const grids=node("div");grids.className="zh-dict-grids";answerRow.append(grids);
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
      field.oninput=()=>{answers[index]=field.value;};answerRow.append(field);
    }
    const last=index===pack.length-1;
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
        stop();field.readOnly=true;checked.add(index);skipped.delete(index);
        result.textContent=feedback();hint.hidden=true;
        chineseActions.set(confirm,nextLabel,{symbol:last?"save":"next"});skip.hidden=true;return;
      }
      skipped.delete(index);await advance();
    },field?"check":last?"save":"next");confirm.className="primary";
    if(field)field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();confirm.click();}};
    const result=node("p");result.setAttribute("role","status");result.className="eng-feedback";stage.append(result);
    const hint=btn(stage,"给我提示",()=>{
      result.textContent="这个词有 "+Array.from(current.text).length+" 个字。"+
        (current.chars.length?"里面有本课生字「"+current.chars[0]+"」。":"");
    },"hint");
    const skip=btn(stage,"跳过这题",async()=>{skipped.add(index);answers[index]="";await advance();},"forward");
    hint.className=skip.className="textbtn";
    if(index&&method!=="键盘输入")btn(stage,"上一题",()=>{index--;question();},"previous");
    if(checked.has(index)){
      field.readOnly=true;hint.hidden=skip.hidden=true;result.textContent=feedback();
      chineseActions.set(confirm,nextLabel,{symbol:last?"save":"next"});
    }else read(status);
  }
  setup();
}
