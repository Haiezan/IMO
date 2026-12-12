"use strict";

function chineseUnitStudy(host, {book, call, openPage, home, work, page, direct, lessonOnly, retry, repeat, wordbook, dictationHome, settings, draft, resumeDirect}) {
  const scope={book:book.id,revision:book.revision};
  const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  const note=node("p");note.setAttribute("role","status");note.className="zh-guided-note";
  function screen(title,compact=false){
    chineseMedia.stop();host.replaceChildren(...(compact?[]:[node("h1",title),node("p",book.title)]),note);
    note.textContent="";
    if(host.getBoundingClientRect().top<0)host.scrollIntoView({block:"start"});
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
  const ui={host,book,node,btn,call,screen,home,review,settings,draft,resume,notice:message=>{note.textContent=message;}};
  const shelf=()=>chineseDictationShelf(ui);
  async function resume(){
    const saved=draft.read();
    if(!saved)throw Error("没有可继续的听写，请重新选题。");
    const {dictationLessons,lesson,sourceChars,review}=saved.source;
    if(review&&wordbook){
      const {items}=await call("wordbook");
      const terms=items.filter(x=>x.book===book.id&&saved.order.includes(x.text));
      return retryDictation({items:terms,limit:20,title:"字词复习"},saved);
    }
    if(Array.isArray(sourceChars)&&lesson)return pageDictation({id:lesson,sourceChars,title:"自选生字"},saved);
    if(!Array.isArray(dictationLessons))throw Error("听写范围有变化，请重新选题。");
    return chineseDictationShelf(ui,{ids:dictationLessons,restored:saved});
  }
  async function resumeFromHome(){
    try{await resume();}
    catch(e){
      screen("听写");note.textContent=e.message;
      chineseDictationPending(ui);btn(host,"返回书架",home);
    }
  }
  function review(record,fromList=false,nextGroup){
    const version=record.versions.at(-1),rows=version.detail.rows;
    screen("听写结果",true);
    const panel=node("section"),top=node("div"),graded=node("section"),actions=node("div");
    panel.className="eng-session eng-stack zh-dict-results";top.className="eng-row eng-top";
    graded.className="atlas-panel";actions.className="eng-row";
    host.append(panel);panel.append(top,node("small",book.title+" · "+record.title+" · "+version.day),graded);
    if(book.unitIndex||book.layout!=="pages")btn(top,"返回听写",shelf,"back");
    top.append(node("h1","听写结果"));
    if(nextGroup){
      const row=node("div");row.className="zh-row zh-dict-pending";
      row.append(node("strong","已保存 "+nextGroup.offset+" / "+nextGroup.total+" 题"));
      btn(row,"继续下一组",nextGroup.start,"next").className="primary";
      graded.before(row);
    }
    function results(list){
      graded.replaceChildren();
      const known=list.filter(r=>!r.skipped&&typeof r.correct==="boolean");
      const skipped=list.filter(r=>r.skipped).length,pending=list.length-known.length-skipped;
      const summary=node("div");summary.className="eng-row";
      summary.append(node("h2",known.length?"写对 "+known.filter(r=>r.correct).length+" / "+known.length:"已交卷"));
      const missed=known.filter(r=>!r.correct).map(r=>r.target);
      if(missed.length&&repeat)btn(summary,"只练错词",()=>repeat(missed),"refresh");
      if(wordbook)btn(summary,"查看生字词本",wordbook,"book");
      graded.append(summary,node("p",[version.detail.method,"共 "+list.length+" 题",skipped&&"跳过 "+skipped+" 题",
        pending&&"待复核 "+pending+" 题"].filter(Boolean).join(" · ")));
      list.forEach((r,i)=>{
        const row=node("article"),info=node("div");row.className="atlas-line";
        const state=r.skipped?"已跳过":r.correct==null?"待复核":r.correct?"正确":"需要订正";
        info.append(node("small","第 "+(i+1)+" 题 · "+state),node("strong",r.target));
        if(!r.skipped&&r.correct===false)info.append(node("span","我的答案　"+r.answer));
        row.append(info);graded.append(row);
        btn(row,"听发音",()=>chineseMedia.speak(r.target,0.85,err=>{if(err)note.textContent="未能播放语音，请重试。";}),"speaker");
      });
    }
    results(version.assessment?.rows||rows);
    if(version.mime){
      const photo=node("img");photo.className="zh-answer-photo";photo.alt="已提交的默写答卷";
      photo.src="/api/chinese/attachment?"+new URLSearchParams({id:record.id,version:version.version});panel.append(photo);
      btn(actions,"删除此版附件",async()=>{
        if(confirm("删除答卷图片及对应 AI 评价？")){
          await call("mediaDelete",{id:record.id,version:record.version,attachmentVersion:version.version});
          review(await call("workRead",{id:record.id}),fromList,nextGroup);
        }
      });
    }
    chineseAssessment.mount(panel,call,version.assessment,updated=>{if(updated.rows)results(updated.rows);});
    panel.append(actions);
    if(book.unitIndex)btn(actions,"返回单元目录",directory,"book");
    btn(actions,"返回书架",home);
    if(work||fromList)btn(actions,"删除这份作品",async()=>{
      if(confirm("删除这份默写记录？")){await call("workDelete",{id:record.id,version:record.version});await home();}
    });
  }
  function retryDictation(round,restored){
    const byText=new Map(round.items.map(item=>[item.text,item]));
    chineseMixedDictation({...ui,items:round.items,initialLimit:round.limit,source:{review:true},restored,
      title:book.title+" · "+round.title,back:wordbook,
      save:data=>call("workSave",{...scope,lesson:byText.get(data.targets[0]).source.lesson,mode:"字词复习",
        kind:"课内字词默写",title:"字词复习",stage:"练习记录",...data})});
  }
  async function dictation(){
    if(lessonOnly?.sourceChars)return pageDictation(lessonOnly);
    const back=lessonOnly?()=>openPage(lessonOnly.id):directory;
    const ids=lessonOnly?[lessonOnly.id]:lesson?[lesson.first]:unit.lessons.map(l=>l.first);
    return chineseDictationShelf(ui,{ids,back,contents:units});
  }
  async function pageDictation(sourceLesson,restored){
    const back=()=>openPage(sourceLesson.id);
    const source={lesson:sourceLesson.id,sourceChars:sourceLesson.sourceChars};
    const query={...scope,...source,lessonOnly:true};
    const {items,anchor}=await call("unitTargets",{...query,mode:"整词"});
    if(!items.length){screen("听写");note.textContent="这一范围暂时没有可核对的组词。";chineseDictationPending(ui);btn(host,"返回教材",back);return;}
    chineseMixedDictation({...ui,items,title:book.title+" · "+sourceLesson.title,back,source,restored,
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
  return resumeDirect?resumeFromHome():dictationHome?shelf():retry?retryDictation(retry):work?review(work):lessonOnly?dictation():directory();
}
