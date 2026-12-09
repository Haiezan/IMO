"use strict";
async function chineseAdminView(view, params) {
  const call=(action,values={})=>api("/api/admin/chinese",{action,...values});
  view.append(node("h1","语文教材"));
  if(params.student) {
    const r=await call("report",{student:params.student});
    view.append(link("返回学生档案",routeUrl("account",{id:params.student})),panel("近七天语文报告"),
      metrics([["完成练习",r.done],["答对",r.correct],["获得积分",r.points]]),
      table(["日期","完成","答对","积分"],r.days.map(d=>[d.day,d.done,d.correct,d.points])),
      node("h2","待巩固的知识点"),node("p",r.mistakes.map(m=>m.skill).join("、")||"暂无"));
    if(!r.learning)return;
    const student=params.student, cfg=r.learning.settings, plan=panel("每日语文任务");
    const {books}=await call("library"),book=node("select"),units=node("div"),kind=node("select");
    const input=(name,value,min,max)=>{const l=node("label",name),el=node("input");el.type="number";el.value=value;el.min=min;el.max=max;l.append(el);plan.append(l);return el;};
    const count=input("题量",cfg.count,1,80),minutes=input("时长（分钟）",cfg.minutes,1,60);
    book.add(new Option("全部已发布教材",""));books.filter(b=>b.live).forEach(b=>book.add(new Option(b.title,b.id)));book.value=cfg.book;
    ["综合","识字","拼音","词语","句子","阅读","古诗词","拓展"].forEach(k=>kind.add(new Option(k,k)));kind.value=cfg.goal;
    function choices(){units.replaceChildren();for(const u of books.find(b=>b.id===book.value)?.units||[]){const l=node("label"),i=node("input");i.type="checkbox";i.value=u.id;i.checked=cfg.units.includes(u.id);l.append(i,u.title);units.append(l);}}
    book.setAttribute("aria-label","限定教材");kind.setAttribute("aria-label","每日专项目标");book.onchange=choices;choices();
    plan.append(book,units,kind,action("保存每日设置",async()=>{await call("configure",{student,book:book.value,count:+count.value,minutes:+minutes.value,goal:kind.value,units:[...units.querySelectorAll(":checked")].map(i=>i.value)});await renderRoute();}));
    view.append(plan,node("h2","薄弱知识点强化"));
    const weak=r.learning.mastery.filter(m=>m.stage<2).slice(0,12);
    if(!weak.length)view.append(node("p","目前没有需要强化的作答证据。"));
    for(const m of weak)view.append(action("生成强化题 · "+m.skill,async()=>{
      const b=books.find(x=>x.id===m.book);if(!b||b.live!==b.revision)throw Error("请先核对并发布该书的草稿。");
      const {book}=await call("draft",{bookId:m.book});
      const ids=book.units.flatMap(u=>u.lessons.filter(l=>l.questions.some(q=>q.skill===m.skill)).map(l=>l.id)).slice(0,3);
      if(!ids.length)throw Error("当前教材版本中没有该知识点。");
      await call("batchGenerate",{book:m.book,lessons:ids,question:"围绕知识点“"+m.skill+"”设计不同情境的强化练习，答案须有原文依据。",request:Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-")});
      view.append(node("p","强化练习已进入后台队列。请在教材管理中审核生成的草稿。"));
    }));
    if(r.assessments?.length){
      const recent=node("details");recent.append(node("summary","最近作答的 AI 评价"));
      for(const a of r.assessments){
        const item=node("details");item.append(node("summary",a.title+" · "+(a.result||(a.state==="failed"?"暂未完成":"评阅中"))));
        if(a.result)item.append(node("p",a.comment),node("p","下一步："+a.suggestion),node("p","评价依据："+a.basis));
        recent.append(item);
      }
      view.append(recent);
    }
    view.append(node("h2","学生作品"));
    for(const w of r.works)view.append(action(w.title+" · "+w.stage,async()=>{
      const doc=await call("workRead",{student,id:w.id}),detail=node("div"),feedback=node("textarea");
      for(const v of doc.versions){detail.append(node("h3","第 "+v.version+" 版 · "+v.stage),node("p",v.body),node("p",Object.values(v.detail.feedback||{}).join(" ")));
        if(v.assessment)detail.append(node("p","AI 评价："+(v.assessment.result?[v.assessment.result,v.assessment.comment,v.assessment.suggestion].join(" · "):v.assessment.state==="failed"?"暂未完成":"评阅中")));
        if(["生字默写","背诵默写"].includes(doc.kind)){
          if(v.detail.char)detail.append(node("p","默写生字："+v.detail.char));
          if(typeof v.detail.correct==="boolean")detail.append(node("p",v.detail.correct?"文字核对正确。":"还有需要订正的字。"));
          for(const d of v.detail.alignment||[])detail.append(node("p","第 "+d.位置+" 字 · 原文「"+d.原文+"」 / 输入「"+d.输入+"」"));
        }
        if(v.detail.strokes){const canvas=node("canvas");canvas.width=canvas.height=220;const context=canvas.getContext("2d");context.scale(2.2,2.2);context.lineWidth=2;for(const line of v.detail.strokes){context.beginPath();line.forEach(([x,y],i)=>i?context.lineTo(x,y):context.moveTo(x,y));context.stroke();}detail.append(canvas);}
        if(v.mime){const el=node(v.mime==="audio/wav"?"audio":"img");el.src="/api/admin/chinese/attachment?"+new URLSearchParams({student,id:w.id,version:v.version});el.controls=true;el.style.maxWidth="100%";detail.append(el);}}
      feedback.value=doc.review||"";feedback.setAttribute("aria-label","家长评语");detail.append(feedback,action("保存评语并确认完成",async()=>{await call("workReview",{student,id:w.id,version:w.version,review:feedback.value,approved:true});await renderRoute();}),action("删除作品及附件",async()=>{if(confirm("删除所有版本和附件？")){await call("workDelete",{student,id:w.id,version:w.version});await renderRoute();}}));showDrawer("查看学生作品",detail);
    }));
    return;
  }
  const {books,workshop}=await call("library");
  const importer=panel("导入原创单元"), editor=node("textarea"), auth=node("input"), file=node("input");
  const editorLabel=node("label","教材 JSON"), confirmLabel=node("label"), fileLabel=node("label","打开教材包");
  editor.rows=10;editor.style.width="100%";editorLabel.append(editor);
  auth.type="checkbox";confirmLabel.append(auth," 我已核对来源及本家庭使用范围。");
  file.type="file";file.accept=".json,application/json";fileLabel.append(file);
  const preview=node("div");
  const read=()=>{try{return JSON.parse(editor.value);}catch{throw Error("教材 JSON 无法读取，请检查格式。");}};
  function inspect(book, editable=true) {
    function inputLine(label, value, change, multiline=false) {
      const wrap=node("label",label), input=node(multiline?"textarea":"input");
      input.value=value;
      if(multiline) input.rows=4;
      input.oninput=()=>{
        change(input.value);
        editor.value=JSON.stringify(book,null,2);
        auth.checked=false;
      };
      wrap.append(input);
      return wrap;
    }
    preview.replaceChildren(node("h3",book.title));
    for(const u of book.units) {
      preview.append(node("h4",u.title));
      for(const l of u.lessons) {
        const details=node("details");
        details.append(node("summary",l.title+" · "+l.questions.length+" 题"));
        if(l.pages){const original=node("div");for(let n=l.pages[0];n<=l.pages[1];n++){const a=node("a","原页 "+n+" ");a.href="/api/admin/chinese/page?"+new URLSearchParams({book:book.id,page:n});a.target="_blank";a.rel="noopener";original.append(a);}details.append(original);}
        if(editable) {
          details.append(inputLine("课文标题",l.title,value=>{l.title=value;}),
            inputLine("课文正文（每段一行）",l.paragraphs.join("\n"),value=>{l.paragraphs=value.split("\n").filter(line=>line.trim());},true));
        } else {
          for(const line of l.paragraphs)details.append(node("p",line));
        }
        for(const c of l.cards)details.append(node("p",c.text+" · "+c.pinyin+" · "+c.note));
        for(const q of l.questions)details.append(node("p",q.kind+" · "+q.prompt+"　答案："+(q.format==="fill"?q.accepted.join(" / "):q.format==="order"||q.format==="pairs"?q.order.map((i,n)=>(q.pairs?.[n]?q.pairs[n]+"—":"")+q.options[i]).join(" → "):q.options[q.correct])+"　"+q.explanation));
        preview.append(details);
      }
    }
  }
  function load(book) {editor.value=JSON.stringify(book,null,2);auth.checked=false;inspect(book);}
  editor.oninput=()=>{preview.replaceChildren();auth.checked=false;};
  file.onchange=async()=>{
    try {const f=file.files[0];if(!f)return;if(f.size>1000000)throw Error("请使用 1 MB 以内的原创教材包。");
      load(JSON.parse(await f.text()));}
    catch(err){errorAt(importer,err);}
  };
  importer.append(node("p","可打开原创 JSON 文件，或载入自编示例后修改。先存为草稿，核对课文、字卡和答案后再发布。"),
    fileLabel,action("载入自编示例",async()=>load((await call("sample")).book)),action("载入小学必背诗文",async()=>load((await call("recitationSample")).book)),editorLabel,action("检查内容",()=>inspect(read())),preview,confirmLabel,
    action("保存导入草稿",async()=>{
      if(!auth.checked)throw Error("请先确认教材来源。");
      const book=read(), old=books.find(b=>b.id===book.id);
      await call("import",{bookId:book.id,book,version:old?.version||0,original:true});
      await renderRoute();
    }));
  const shelf=panel("教材与发布状态"),files=panel("上传家庭学习资料"),raw=node("input"),grade=node("select"),term=node("select"),jobs=node("div");raw.type="file";raw.accept=".pdf,.docx,.md,.txt,.png,.jpg,.jpeg,.wav,.mp3,.ogg,.m4a";
  for(let i=1;i<=6;i++)grade.add(new Option(i+" 年级",i));for(const s of ["上册","下册"])term.add(new Option(s,s));
  grade.setAttribute("aria-label","导入年级");term.setAttribute("aria-label","导入册别");
  async function refresh(){const r=await call("jobs");jobs.replaceChildren();for(const j of r.jobs){jobs.append(node("p",j.title+" · "+({queued:"等待解析",running:"解析中",ready:"已生成教材草稿",failed:"解析失败"}[j.status])+" "+j.done+"/"+j.pages+" "+j.error));if(j.status==="failed")jobs.append(action("重试解析",async()=>{await call("retryJob",{id:j.id});await refresh();}));}
    for(const j of r.generation||[])jobs.append(node("p","AI 批次 · "+j.done+"/"+j.total+" · "+({queued:"排队中",running:"生成中",done:"处理完成",failed:"需检查"}[j.status])+" "+j.note));
    if(jobs.isConnected&&[...r.jobs,...(r.generation||[])].some(j=>j.status==="queued"||j.status==="running"))setTimeout(()=>{if(jobs.isConnected)refresh().catch(e=>errorAt(files,e));},1800);}
  files.append(raw,grade,term,action("上传并解析",async()=>{const f=raw.files[0];if(!f)throw Error("请先选文件。");
    const q=new URLSearchParams({filename:f.name,title:f.name.replace(/\.[^.]+$/,""),grade:grade.value,term:term.value});
    const res=await fetch("/api/admin/chinese/upload?"+q,{method:"POST",body:f});if(!res.ok)throw Error((await res.json()).error||"上传失败");await refresh();}),jobs,action("刷新教材架",renderRoute));
  view.append(shelf);if(workshop){view.append(files);await refresh();}view.append(importer);
  if(!books.length)shelf.append(node("p","尚未导入教材。"));
  for(const b of books) {
    const section=node("article");
    section.append(node("h3",b.title),node("p",b.grade+" 年级"+b.term+" · "+(b.live===b.revision?"已发布":b.live?"有新版草稿":"草稿")+" · 版本 "+b.version));
    section.append(action("核对与编辑",async()=>{load((await call("draft",{bookId:b.id})).book);editor.focus();}));
    section.append(action("导出教材包",async()=>{const {book}=await call("draft",{bookId:b.id}),url=URL.createObjectURL(new Blob([JSON.stringify(book,null,2)],{type:"application/json"})),a=node("a");a.href=url;a.download=b.id+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}));
    if(workshop&&b.live&&b.live===b.revision)section.append(action("AI 出阅读题",async()=>{const {book}=await call("draft",{bookId:b.id}),box=node("div"),lessons=book.units.flatMap(u=>u.lessons),pick=node("select"),prompt=node("input");lessons.forEach(l=>pick.add(new Option(l.title,l.id)));prompt.value="围绕课文出一道能从原文找到依据的阅读题";box.append(pick,prompt,action("生成待审核题",async()=>{const result=await call("generate",{book:b.id,lesson:pick.value,question:prompt.value});if(!result.question)throw Error(result.text||"请稍后重试。");const l=lessons.find(l=>l.id===pick.value);if(l.questions.some(q=>q.id===result.question.id))throw Error("同题已存在。");l.questions.push(result.question);load(book);box.append(node("p",result.question.prompt+" · "+result.question.explanation+" · 原文："+result.question.evidence),node("p","关闭此面板，核对教材编辑区的新增题后保存草稿。"));}));showDrawer("AI 阅读题草稿",box);}));
    if(workshop&&b.live===b.revision)section.append(action("批量生成练习",async()=>{const box=node("div"),options=node("div"),prompt=node("input");prompt.value="请根据原文生成有明确依据的阅读理解题。";prompt.setAttribute("aria-label","出题要求");for(const l of b.units.flatMap(u=>u.lessons)){const label=node("label"),chk=node("input");chk.type="checkbox";chk.value=l.id;label.append(chk,l.title);options.append(label);}box.append(options,prompt,action("提交所选课文",async()=>{await call("batchGenerate",{book:b.id,lessons:[...options.querySelectorAll(":checked")].map(i=>i.value),question:prompt.value,request:Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-")});box.replaceChildren(node("p","已进入本机后台队列。请在学习资料面板查看进度。"));await refresh();}));showDrawer("选取最多 16 篇课文",box);}));
    if(b.live!==b.revision)section.append(action("核对并发布",async()=>{
      const doc=(await call("draft",{bookId:b.id})).book;
      const body=node("div");
      inspect(doc,false);body.append(preview.cloneNode(true),action("确认发布本版",async()=>{
        await call("publish",{bookId:b.id,version:b.version,revision:b.revision});await renderRoute();
      }));preview.replaceChildren();showDrawer("发布前核对",body);
    }));
    if(b.live)section.append(action("撤回教材",async()=>{
      if(!confirm("撤回后学生将不能继续这本教材。已有作答和积分会保留。"))return;
      await call("withdraw",{bookId:b.id,version:b.version,revision:b.revision});await renderRoute();
    }));
    shelf.append(section);
  }
}
