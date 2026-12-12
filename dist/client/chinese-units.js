"use strict";

function chineseUnitStudy(host, {book, call, openPage, home, work, page, direct, lessonOnly, retry, repeat, wordbook}) {
  const scope={book:book.id,revision:book.revision};
  const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  const note=node("p");note.setAttribute("role","status");
  function screen(title,compact=false){
    chineseMedia.stop();host.replaceChildren(...(compact?[]:[node("h1",title),node("p",book.title)]),note);
    note.textContent="";
  }
  function btn(parent,label,fn,symbol){
    const b=node("button");b.type="button";b.className="outline";
    chineseActions.set(b,label,symbol?{symbol}:undefined);
    b.onclick=async()=>{
      if(host.inert)return;
      host.inert=true;note.textContent="";
      try{await fn();}catch(e){note.textContent=e.message;}finally{host.inert=false;}
    };
    parent.append(b);return b;
  }
  let units,unit,lesson;
  const selection=()=>({...scope,unit:unit.id,first:lesson?.first??null});
  function review(record){
    const version=record.versions.at(-1),rows=version.detail.rows;
    screen(record.title);
    const graded=node("section");host.append(graded);
    function results(list){
      graded.replaceChildren();
      const known=list.filter(r=>!r.skipped&&typeof r.correct==="boolean");
      if(known.length)graded.append(node("h2","写对 "+known.filter(r=>r.correct).length+" / "+known.length));
      const details=node("ol");
      list.forEach(r=>details.append(node("li",r.skipped?"已跳过　→　"+r.target:r.correct===null?r.target+"　待复核":r.correct?r.target+"　✓":r.answer+"　→　"+r.target)));
      graded.append(details);
      const missed=known.filter(r=>!r.correct).map(r=>r.target);
      if(missed.length&&repeat)btn(graded,"只练错词",()=>repeat(missed),"refresh");
      if(wordbook)btn(graded,"查看生字词本",wordbook,"book");
    }
    results(version.assessment?.rows||rows);
    if(version.mime){
      const photo=node("img");photo.className="zh-answer-photo";photo.alt="已提交的默写答卷";
      photo.src="/api/chinese/attachment?"+new URLSearchParams({id:record.id,version:version.version});host.append(photo);
      btn(host,"删除此版附件",async()=>{
        if(confirm("删除答卷图片及对应 AI 评价？")){
          await call("mediaDelete",{id:record.id,version:record.version,attachmentVersion:version.version});
          review(await call("workRead",{id:record.id}));
        }
      });
    }
    chineseAssessment.mount(host,call,version.assessment,updated=>{if(updated.rows)results(updated.rows);});
    if(book.unitIndex)btn(host,"返回单元目录",directory,"book");
    btn(host,"返回书架",home);
    if(work)btn(host,"删除这份作品",async()=>{
      if(confirm("删除这份默写记录？")){await call("workDelete",{id:record.id,version:record.version});await home();}
    });
  }
  function retryDictation(){
    const byText=new Map(retry.items.map(item=>[item.text,item]));
    chineseMixedDictation({host,items:retry.items,initialLimit:retry.items.length,node,btn,screen,review,
      title:book.title+" · "+retry.title,notice:message=>{note.textContent=message;},back:wordbook,
      save:data=>call("workSave",{...scope,lesson:byText.get(data.targets[0]).source.lesson,mode:"字词复习",
        kind:"课内字词默写",title:"字词复习",stage:"练习记录",...data})});
  }
  async function dictation(){
    const query=lessonOnly?{...scope,lesson:lessonOnly.id,lessonOnly:true,sourceChars:lessonOnly.sourceChars}:selection();
    const {items,anchor}=await call("unitTargets",{...query,mode:"整词"});
    if(!items.length){screen("字词默写");note.textContent="这一范围暂时没有可核对的组词。";btn(host,"返回教材",lessonOnly?()=>openPage(lessonOnly.id):directory);return;}
    chineseMixedDictation({host,items,node,btn,screen,review,title:[book.title,unit?.title,lessonOnly?.title||lesson?.title].filter(Boolean).join(" · "),
      notice:message=>{note.textContent=message;},back:lessonOnly?()=>openPage(lessonOnly.id):directory,
      save:data=>call("workSave",{...query,lesson:anchor,mode:"整词",kind:"课内字词默写",title:"字词默写",stage:"练习记录",...data})});
  }
  async function listen(){
    const data=await call("unitAudio",selection());
    screen(lesson?.title||unit.title);
    btn(host,"返回单元目录",directory,"book");
    host.append(node("p","听读使用原页提取的文字。扫描页识别可能有误，可打开教材原页核对。"));
    const box=node("div");host.append(box);
    let writing=Promise.resolve();
    chineseReader(box,data.lessons,{autoplay:true,onSection:s=>{
      writing=writing.then(()=>call("bookmark",{...scope,lesson:s.anchor,page:s.first}))
        .catch(()=>{if(box.isConnected)note.textContent="本次阅读位置尚未同步。";});
    }});
  }
  async function directory(){
    if(!units)units=(await call("unitContents",scope)).units;
    screen("按单元学习");btn(host,"返回书架",home);
    if(!units.length){note.textContent="当前学习范围内没有已编入目录的完整课文。";return;}
    if(!unit&&page)unit=units.find(u=>u.lessons.some(l=>l.first<=page&&page<=l.last));
    if(!unit&&page)note.textContent="这一页在课文目录之外，可选择下面的单元。";
    unit??=units[0];
    if(direct){
      direct=false;lesson=unit.lessons.find(l=>l.first<=page&&page<=l.last);
      if(lesson&&(lesson.chars.length||lesson.words.length))return dictation();
    }
    const label=node("label","选择单元 "),select=node("select");
    for(const u of units)select.add(new Option(u.title,u.id));
    select.value=unit.id;label.append(select);host.append(label);
    select.onchange=()=>{unit=units.find(u=>u.id===select.value);lesson=null;directory();};
    const actions=(parent,l)=>{
      const launch=fn=>async()=>{lesson=l;await fn();};
      if((l?[l]:unit.lessons).some(x=>x.canListen))btn(parent,l?"听课文":"单元连读",launch(listen),"speaker");
      if((l?[l]:unit.lessons).some(x=>x.chars.length||x.words.length))btn(parent,"字词默写",launch(dictation),"edit");
    };
    const bar=node("div");bar.className="zh-tools";host.append(bar);actions(bar,null);
    for(const l of unit.lessons){
      const card=node("section");card.className="card";card.append(node("h2",l.title));
      if(!l.canListen)card.append(node("p","拼音图表 · 请看教材原页"));
      if(l.chars.length)card.append(node("p","练习生字　"+l.chars.join("　")));
      if(l.words.length)card.append(node("p","课内词语　"+l.words.join("、")));
      const row=node("div");row.className="zh-tools";card.append(row);actions(row,l);
      btn(row,"教材原页",()=>openPage(l.anchor,l.first),"book");host.append(card);
    }
  }
  return retry?retryDictation():work?review(work):lessonOnly?dictation():directory();
}
