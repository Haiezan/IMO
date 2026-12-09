"use strict";
function chineseStudio(host,{call,book,lesson,back,kind,work,game}) {
  const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  const scope={book:book.id,revision:work?.revision||book.revision,lesson:lesson.id,...(work?{id:work.id}:{})};
  let record=work, media="",ink, cancelRecorder, destroyed=false;
  const requestId=()=>Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  let request=requestId(),heartbeat;
  const status=node("p");status.setAttribute("role","status");
  function notice(msg){status.textContent=msg;}
  const main=node("section");main.className="card zh-studio";
  const controls=node("div"), fields=node("div");fields.className="zh-form";
  function button(parent,text,fn){
    const b=node("button");chineseActions.set(b,text);b.type="button";b.className="outline";b.onclick=async()=>{b.disabled=true;
      try{await fn();}catch(e){notice(e.message);}finally{b.disabled=false;}};parent.append(b);return b;
  }
  function field(parent,label,el){const wrap=node("label",label);wrap.append(el);parent.append(wrap);return el;}
  function select(values){const s=node("select");values.forEach(x=>s.add(new Option(x,x)));return s;}
  function cleanup(){if(destroyed)return;destroyed=true;clearInterval(heartbeat);cancelRecorder?.();ink?.dispose();chineseMedia.stop();observer.disconnect();}
  const observer=new MutationObserver(()=>{if(!main.isConnected)cleanup();});
  observer.observe(document.body,{childList:true,subtree:true});
  host.replaceChildren(main);main.append(controls,node("h1",game||kind),node("p",book.title+" · "+lesson.title),fields,status);
  button(controls,"返回课文",()=>{cleanup();return back();});
  const previous=record?.versions.at(-1);
  const title=field(fields,"作品标题",node("input"));title.value=record?.title||lesson.title+" · "+kind;
  const body=node("textarea");body.rows=5;body.maxLength=8000;body.value=previous?.body||"";
  let stage,level,char,syllable,reader;
  if(kind==="拼音手写"){
    const pinyins=Array.from(new Set(lesson.cards.map(c=>c.pinyin).filter(Boolean)));
    if(!pinyins.length&&/^[a-zü ]+$/.test(lesson.title))pinyins.push(...lesson.title.split(" "));
    syllable=field(fields,"临写拼音",select(pinyins.length?pinyins:["ā","á","ǎ","à"]));if(previous)syllable.value=previous.detail.syllable;
    const box=node("div");fields.append(box);ink=chineseInk(box,[],previous?.detail.strokes||[]);
    ink.mode.value="临写";ink.mode.onchange();ink.mode.hidden=true;
  }else if(kind==="书写"){
    const chars=Array.from(new Set(((lesson.focusChar||"")+(lesson.characters?.write||[]).join("")+(lesson.characters?.recognize||[]).join("")+lesson.cards.map(c=>c.text).join("")+lesson.paragraphs.join("")).match(/[\u3400-\u9fff]/g)||[]));
    char=field(fields,"选择汉字",select(chars.length?chars:["木"]));char.value=previous?.detail.char||(game==="听写挑战"?chars[Math.floor(Math.random()*chars.length)]:char.value);
    const canvasBox=node("div");fields.append(canvasBox);
    async function draw(){const target=char.value,g=await call("glyph",{char:target});if(target!==char.value||destroyed)return;
      ink?.dispose();canvasBox.replaceChildren(node("p",g.info.pinyin?[g.info.pinyin,g.info.radical,g.info.structure,g.info.word,g.info.note].filter(Boolean).join(" · "):""));
      ink=chineseInk(canvasBox,g.strokes,previous?.detail.char===target?previous.detail.strokes:[]);
      if(game==="听写挑战"){ink.mode.value="默写";char.parentElement.hidden=true;canvasBox.firstElementChild.hidden=true;}
      ink.mode.onchange();if(!g.strokes.length)notice("此字可自由书写，保存后请家长核对。");
    }
    char.onchange=()=>draw().catch(e=>notice(e.message));draw().catch(e=>notice(e.message));
    button(fields,"听读音",()=>chineseMedia.speak(char.value));
  }else{
    if(kind==="朗读"){
      const box=node("div");fields.append(box);reader=chineseReader(box,[lesson],{allowRecord:false});
    }
    if(kind==="背诵"){
      level=field(fields,"背诵提示",select(["全文跟读","隐藏关键词","只看句首","段落提示","自主背诵"]));
      level.selectedIndex=previous?.detail.level||0;
      const passage=node("article");passage.className="zh-text";fields.append(passage);
      function prompts(){passage.replaceChildren();lesson.paragraphs.forEach((s,i)=>{const n=level.selectedIndex;
        passage.append(node("p",n===0?s:n===1?s.replace(/([\u3400-\u9fff]{2})([\u3400-\u9fff]{1,2})/g,"$1＿＿"):n===2?s.slice(0,2)+"……":n===3?"第 "+(i+1)+" 段":""));});}
      level.onchange=prompts;prompts();
      button(fields,"听全文",()=>chineseMedia.speak(lesson.paragraphs.join("\n"),0.85,err=>{if(err)notice("当前语音未能播放。");}));
      button(fields,"停止朗读",()=>chineseMedia.stop());
    }
    if(kind==="写作"){
      const picture=node("details"),img=node("img");picture.append(node("summary","看图写话"));
      img.src=lesson.pages&&[".pdf",".jpg",".jpeg",".png"].includes(lesson.extension)?"/api/chinese/page?"+new URLSearchParams({book:book.id,page:lesson.pages[0]}):"/atlas-ridge.webp";
      img.loading="lazy";img.alt="看图写话材料";picture.append(img,node("p","从远处看到近处，选两样事物，说说它们在哪里、是什么样。"));fields.append(picture);
      if(game==="故事创造家"){
        const who=field(fields,"人物",select(["小松鼠","小雨点","送报的孩子"])),where=field(fields,"地点",select(["石桥边","下雪的树林","小镇图书馆"])),what=field(fields,"遇到的事",select(["发现一张地图","听见奇怪的声音","捡到一封信"]));
        button(fields,"选好故事线索",()=>{title.value=who.value+"在"+where.value;body.placeholder=who.value+"在"+where.value+what.value+"。接下来发生了什么？";body.focus();});
      }
      const prompts=["看看窗外的一样东西，写下它的样子和动作。","把今天难忘的一件事写成日记。","用一颗种子、一阵风和一只小鸟编一个故事。","选一个熟悉的人，用一件小事写出特点。","想想故事结束后会发生什么，写一段续篇。"];
      const pick=field(fields,"写作任务",select(prompts));button(fields,"用这个题目",()=>{title.value=pick.value;});
      stage=field(fields,"稿次",select(["初稿","修改稿","定稿"]));if(record)stage.value="修改稿";
    }
    if(kind==="阅读回应"||kind==="句子表达")fields.append(node("blockquote",lesson.paragraphs.join("\n")),node("p",kind==="阅读回应"?"选一句原文，说说你从中发现了什么。":"选一个本课词语，写一句完整的话。"));
    field(fields,["背诵","朗读"].includes(kind)?"默写或核对后的录音文字":"我的文字",body);
    const attachments=node("div"),play=node("div");fields.append(attachments,play);
    function receive(url){media=url;const el=node(url.startsWith("data:audio")?"audio":"img");el.src=url;
      if(el.tagName==="AUDIO")el.controls=true;else el.alt="所选作文照片";play.replaceChildren(el);notice("附件可预览，保存后可跨设备查看。");}
    attachments.addEventListener("click",()=>{if(reader)reader.stop();else chineseMedia.stop();},true);
    cancelRecorder=chineseMedia.recorder(attachments,receive,notice);
    if(["写作","阅读回应","句子表达"].includes(kind)){const f=node("input");f.type="file";f.accept="image/*";field(attachments,kind==="写作"?"选择手写作文照片":"选择作答照片",f);
      f.onchange=async()=>{try{if(f.files[0])receive(await chineseMedia.photo(f.files[0]));}catch(e){notice(e.message);}};}
    button(attachments,"识别为文字",async()=>{if(!media)throw Error("请先录音或选取附件。");
      notice("正在本机识别…");const photo=media.startsWith("data:image");const r=await call(photo?"photoText":"transcribe",{...scope,media:media.split(",")[1],mime:photo?"image/jpeg":"audio/wav"});
      if(r.text)body.value+=(body.value?"\n":"")+r.text;notice(r.source);});
    button(attachments,"移除本次附件",()=>{media="";play.replaceChildren();});
    if(["写作","句子表达","阅读回应"].includes(kind))button(fields,"读读我的表达",async()=>{if(!body.value.trim())throw Error("先写下自己的想法。");notice("正在阅读你的文字…");const r=await call("critique",{...scope,question:"请针对我的"+kind+"提供修改建议",body:body.value.slice(0,4000)});notice(r.source+" · "+r.text);});
    const question=field(fields,"问语文老师",node("input"));question.maxLength=500;
    button(fields,"获取学习提示",async()=>{notice("正在请语文老师读一读…");const r=await call("coach",{...scope,question:(question.value||"请帮我找出可以自己改进的一处。")+" "+body.value.slice(0,650)});notice(r.source+" · "+r.text);});
  }
  button(fields,"保存到作品集",async()=>{
    const d={...scope,kind,title:title.value,body:body.value,stage:stage?.value||"练习记录",request,level:level?.selectedIndex||0};
    if(game)d.game=game;
    if(record)Object.assign(d,{id:record.id,version:record.version});
    if(ink)Object.assign(d,{char:char?.value,syllable:syllable?.value,mode:ink.mode.value,strokes:ink.lines});
    if(media)Object.assign(d,{media:media.split(",")[1],mime:media.startsWith("data:image")?"image/jpeg":"audio/wav"});
    record=await call("workSave",d);request=requestId();media="";if(stage)stage.value="修改稿";
    const latest=record.versions.at(-1),detail=latest.detail;
    main.querySelector(":scope > .zh-assessment")?.remove();chineseAssessment.mount(main,call,latest.assessment);
    notice("已保存第 "+record.version+" 版。"+Object.values(detail.feedback||{}).join(" ")+(detail.alignment?" 对照全文有 "+detail.alignment.length+" 处差异。":""));
  });
  if(game)heartbeat=setInterval(()=>{if(document.hidden)return;call("studioGame",{game}).catch(e=>{clearInterval(heartbeat);fields.inert=true;notice(e.message);});},12000);
  if(record){chineseAssessment.mount(main,call,previous.assessment);const history=node("details");history.append(node("summary","历史版本 · "+record.version));
    for(const v of record.versions){history.append(node("h3","第 "+v.version+" 版 · "+v.stage),node("p",v.body),node("p",Object.values(v.detail.feedback||{}).join(" ")));
      const priorReview=v.assessment?node("p","AI 评价："+chineseAssessment.summary(v.assessment)):null;
      if(priorReview)history.append(priorReview);
      if(v.detail.alignment)for(const a of v.detail.alignment)history.append(node("p","原文「"+a.原文+"」 / 输入「"+a.输入+"」"));
      if(v.mime){const el=node(v.mime==="audio/wav"?"audio":"img");el.src="/api/chinese/attachment?"+new URLSearchParams({id:record.id,version:v.version});if(el.tagName==="AUDIO")el.controls=true;history.append(el);const remove=button(history,"删除此版附件",async()=>{if(confirm("删除本版附件和对应 AI 评价，保留文字稿？")){await call("mediaDelete",{id:record.id,version:record.version,attachmentVersion:v.version});el.remove();remove.remove();priorReview?.remove();if(v.version===record.version)main.querySelector(":scope > .zh-assessment")?.remove();notice("已删除附件及对应评价。");}});}
    }
    fields.append(history,node("p",record.review||"尚无家长评语"));
    button(fields,"删除这份作品",async()=>{if(confirm("删除作品及所有版本、照片和录音？")){await call("workDelete",{id:record.id,version:record.version});await back();}});
  }
}
