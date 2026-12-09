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
    return;
  }
  const {books}=await call("library");
  const importer=panel("导入原创单元"), editor=node("textarea"), auth=node("input"), file=node("input");
  const editorLabel=node("label","教材 JSON"), confirmLabel=node("label"), fileLabel=node("label","打开教材包");
  editor.rows=10;editor.style.width="100%";editorLabel.append(editor);
  auth.type="checkbox";confirmLabel.append(auth," 我已核对来源，有权在本家庭版使用这份原创教材。");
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
        if(editable) {
          details.append(inputLine("课文标题",l.title,value=>{l.title=value;}),
            inputLine("课文正文（每段一行）",l.paragraphs.join("\n"),value=>{l.paragraphs=value.split("\n").filter(line=>line.trim());},true));
        } else {
          for(const line of l.paragraphs)details.append(node("p",line));
        }
        for(const c of l.cards)details.append(node("p",c.text+" · "+c.pinyin+" · "+c.note));
        for(const q of l.questions)details.append(node("p",q.kind+" · "+q.prompt+"　答案："+q.options[q.correct]+"　"+q.explanation));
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
    fileLabel,action("载入自编示例",async()=>load((await call("sample")).book)),editorLabel,action("检查内容",()=>inspect(read())),preview,confirmLabel,
    action("保存导入草稿",async()=>{
      if(!auth.checked)throw Error("请先确认教材来源。");
      const book=read(), old=books.find(b=>b.id===book.id);
      await call("import",{bookId:book.id,book,version:old?.version||0,original:true});
      await renderRoute();
    }));
  const shelf=panel("教材与发布状态");view.append(shelf,importer);
  if(!books.length)shelf.append(node("p","尚未导入教材。"));
  for(const b of books) {
    const section=node("article");
    section.append(node("h3",b.title),node("p",b.grade+" 年级"+b.term+" · "+(b.live===b.revision?"已发布":b.live?"有新版草稿":"草稿")+" · 版本 "+b.version));
    section.append(action("核对与编辑",async()=>{load((await call("draft",{bookId:b.id})).book);editor.focus();}));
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
