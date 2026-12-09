"use strict";
function chineseDictation(host,{call,book,lesson,kind,work,back}) {
  const glyph=kind==="生字默写",items=lesson.dictationCharacters||[];
  const previous=work?.versions.at(-1);
  const canAdvance=()=>glyph&&index+1<items.length&&!(work&&items[index].fromPage);
  let current=work,index=glyph&&work?items.findIndex(x=>x.char===previous.detail.char):0;
  if(index<0)index=0;
  let ink,request,lastPayload,stored,paper="";
  const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  const main=node("section");main.className="card zh-studio";
  const tools=node("div");tools.className="zh-tools";
  const progress=node("p"),prompt=node("div"),form=node("div"),feedback=node("div"),history=node("details");
  feedback.setAttribute("role","status");feedback.className="zh-dictation-feedback";
  prompt.className="zh-tools";form.className="zh-form";
  const buttons=node("div");buttons.className="zh-tools";
  host.replaceChildren(main);main.append(tools,node("h1",kind),node("p",book.title+" · "+lesson.title),progress,prompt,form,buttons,feedback,history);
  function button(parent,name,action){
    const b=node("button");chineseActions.set(b,name);b.type="button";b.className="outline";b.onclick=async()=>{
      try{await action();}catch(e){feedback.textContent=e.message;}
    };parent.append(b);return b;
  }
  button(tools,"返回课文",back);
  const label=node("label",glyph?"输入听到的生字":"写下背诵内容");
  const answer=node(glyph?"input":"textarea");answer.autocomplete="off";answer.maxLength=glyph?8:8000;
  if(!glyph)answer.rows=6;label.append(answer);form.append(label);
  const range=node("select");
  if(!glyph){
    const rangeLabel=node("label","默写范围 ");rangeLabel.append(range);prompt.append(rangeLabel);
    if(lesson.paragraphs.join("").length<=8000)range.add(new Option("全文","-1"));
    lesson.paragraphs.forEach((_,i)=>range.add(new Option("第 "+(i+1)+" 段",i)));
    if(previous)range.value=String(previous.detail.part);range.disabled=!!work;
    range.onchange=()=>{chineseMedia.stop();feedback.replaceChildren();};
    const photo=node("input");photo.type="file";photo.accept="image/*";
    const photoLabel=node("label","识别纸上默写照片");photoLabel.append(photo);form.append(photoLabel,node("small","核对并保存时，AI 会一并评阅所选原图。"));
    const remove=button(form,"移除本次照片",()=>{paper="";remove.hidden=true;feedback.textContent="已移除本次照片。";});remove.dataset.paperRemove="";remove.hidden=true;
    photo.onchange=async()=>{
      const file=photo.files?.[0];if(!file)return;
      paper="";remove.hidden=true;main.inert=true;
      try{
        const image=await chineseMedia.photo(file);paper=image;remove.hidden=false;
        const result=await call("photoText",{book:book.id,lesson:lesson.id,revision:current?.revision||book.revision,
          ...(current?{id:current.id}:{}),mime:"image/jpeg",media:image.split(",")[1]});
        if(result.text)answer.value+=(answer.value?"\n":"")+result.text;
        feedback.textContent=result.text?"文字已识别，请核对后保存。":result.source;
      }catch(e){feedback.textContent=e.message;}finally{main.inert=false;photo.value="";}
    };
  }
  const inkBox=node("div");if(glyph)form.append(inkBox);
  const speak=button(prompt,glyph?"播放生字提示":"听所选内容",()=>{
    const text=glyph?items[index].cue:(range.value==="-1"?lesson.paragraphs.join("\n"):lesson.paragraphs[Number(range.value)]);
    return chineseMedia.speak(text,0.85,err=>{if(err)feedback.textContent="未能播放语音，请重试。";});
  });
  if(glyph&&!items.length){speak.disabled=true;feedback.textContent="本课尚无已标注的生字。";return;}
  function drawInk(strokes=[]){
    ink?.dispose();inkBox.replaceChildren();
    ink=chineseInk(inkBox,[],strokes);ink.mode.value="默写";ink.mode.hidden=true;ink.mode.onchange();
  }
  function review(v,region){
    const d=v.detail;
    region.append(node("p",d.correct===true?"文字核对正确。":d.correct===false?"对照下面的差异，再订正一次。":v.mime==="image/jpeg"?"默写照片已提交评阅。":"手写笔迹已保存，请对照范字核对。"));
    if(glyph)region.append(node("p","本题生字："+d.char));
    for(const diff of d.alignment||[]){
      const at="第 "+diff.位置+" 字";
      region.append(node("p",at+({'replace':"，你写了「"+diff.输入+"」，原文是「"+diff.原文+"」。",'delete':"，漏写「"+diff.原文+"」。",'insert':"，多写「"+diff.输入+"」。"}[diff.type])));
    }
    for(const note of Object.values(d.feedback||{}))region.append(node("p",note));
  }
  function versions(){
    history.replaceChildren();history.hidden=!current;
    if(!current)return;
    history.append(node("summary","历史版本 · "+current.version));
    for(const v of current.versions){
      history.append(node("h3","第 "+v.version+" 版"),node("p",v.body));review(v,history);if(v.assessment)history.append(node("p","AI 评价："+chineseAssessment.summary(v.assessment)));
      if(v.mime==="image/jpeg"){
        const img=node("img");img.loading="lazy";img.alt="本版默写照片";img.src="/api/chinese/attachment?"+new URLSearchParams({id:current.id,version:v.version});history.append(img);
        button(history,"删除此版附件",async()=>{
          if(!confirm("删除这版照片和对应的 AI 评价？"))return;
          await call("mediaDelete",{id:current.id,version:current.version,attachmentVersion:v.version});
          current=await call("workRead",{id:current.id});render(current.versions.at(-1));
        });
      }
    }
  }
  function render(saved){
    stored=!!saved;
    progress.textContent=glyph?"本课生字 "+(index+1)+" / "+items.length:"按记忆填写。核对时忽略标点、空格和换行。";
    answer.value=saved?.body||"";feedback.replaceChildren();request=null;lastPayload=null;
    if(glyph)drawInk(saved?.detail.strokes||[]);
    if(saved){review(saved,feedback);chineseAssessment.mount(feedback,call,saved.assessment);}
    next.hidden=!stored||!canAdvance();
    versions();
  }
  const save=button(buttons,"核对并保存",async()=>{
    const body=answer.value.trim(),strokes=glyph?ink.lines:undefined;
    if(!body&&!strokes?.length&&!paper)throw Error("请先写下答案。");
    const payload={book:book.id,revision:current?.revision||book.revision,lesson:lesson.id,kind,
      title:(lesson.title+" · "+kind+(glyph?" · "+items[index].char:range.value==="-1"?" · 全文":" · 第 "+(Number(range.value)+1)+" 段")).slice(0,100),stage:"练习记录",body,...(glyph?{char:items[index].char,strokes}:{part:Number(range.value)}),
      ...(paper?{media:paper.split(",")[1],mime:"image/jpeg"}:{}),...(current?{id:current.id,version:current.version}:{})};
    const raw=JSON.stringify(payload);
    if(lastPayload!==raw){request=Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");lastPayload=raw;}
    main.inert=true;
    try{
      current=await call("workSave",{...payload,request});paper="";const fileButton=form.querySelector("[data-paper-remove]");if(fileButton)fileButton.hidden=true;range.disabled=true;
      feedback.replaceChildren(node("p","已保存第 "+current.version+" 版。"));
      review(current.versions.at(-1),feedback);chineseAssessment.mount(feedback,call,current.versions.at(-1).assessment);stored=true;versions();
      next.hidden=!canAdvance();
    }finally{main.inert=false;}
  });save.className="primary";
  const next=button(buttons,"下一个生字",()=>{chineseMedia.stop();index++;current=null;render(null);answer.focus();});
  if(work)button(tools,"删除这份作品",async()=>{if(current&&confirm("删除这份默写和所有订正版本？")){await call("workDelete",{id:current.id,version:current.version});await back();}});
  form.addEventListener("input",()=>{next.hidden=true;});
  inkBox.addEventListener("pointerdown",()=>{next.hidden=true;});
  render(previous);
}
