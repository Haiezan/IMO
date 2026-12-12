"use strict";

// An indexed textbook identifies a lesson by its first page. Authored books use lesson IDs.
async function chineseDictationShelf(ui,{ids,back,contents,restored}={}){
  const {host,book,node,btn,call,screen,home,review,settings}=ui;
  const scope={book:book.id,revision:book.revision,mode:"整词"};
  const directory=book.unitIndex?contents??(await call("unitContents",scope)).units:book.units;
  const units=directory.map(u=>({title:u.title,lessons:u.lessons
    .filter(l=>!book.unitIndex||l.chars.length||l.words.length)
    .map(l=>({id:book.unitIndex?l.first:l.id,title:l.title}))})).filter(u=>u.lessons.length);
  const all=units.flatMap(u=>u.lessons.map(l=>l.id));
  const previous=new Set(ids??settings.lessons);
  let selection=all.filter(id=>previous.has(id));
  if(restored&&selection.length!==ids.length)throw Error("听写范围有变化，请重新选题。");
  if(!selection.length&&!ids&&units.length)selection=units[0].lessons.map(l=>l.id);

  function describe(ids){
    const picked=new Set(ids),active=units.filter(u=>u.lessons.some(l=>picked.has(l.id)));
    if(active.length===1){
      const u=active[0];
      if(ids.length===1)return u.title+" · "+u.lessons.find(l=>picked.has(l.id)).title;
      return u.title+" · "+ids.length+" 课";
    }
    return (ids.length===all.length?"全册":active.length+" 个单元")+" · "+ids.length+" 课";
  }

  function range(){
    screen("学习范围",true);
    const panel=node("section"),bar=node("div"),grid=node("div"),footer=node("div"),count=node("strong");
    panel.className="eng eng-session zh-dict-range";bar.className="eng-row eng-top";
    grid.className="eng-map";footer.className="eng-row eng-stick";
    btn(bar,"返回听写",()=>show(selection),"back");bar.append(node("h1","学习范围"));
    const chosen=new Set(selection),sync=[];
    btn(bar,"选择全册",()=>{for(const id of all)chosen.add(id);refresh();},"select");
    btn(bar,"清空选择",()=>{chosen.clear();refresh();},"close");
    panel.append(bar,node("h2",book.title),grid,footer);host.append(panel);
    function checkbox(parent,name,ids){
      const label=node("label"),input=node("input");input.type="checkbox";
      label.append(input,node("span",name));parent.append(label);
      input.onchange=()=>{
        for(const id of ids)if(input.checked)chosen.add(id);else chosen.delete(id);
        refresh();
      };
      sync.push(()=>{
        const n=ids.filter(id=>chosen.has(id)).length;
        input.indeterminate=n>0&&n<ids.length;input.checked=n===ids.length;
      });
    }
    for(const unit of units){
      const card=node("section");card.className="atlas-panel";
      checkbox(card,unit.title,unit.lessons.map(l=>l.id));
      for(const lesson of unit.lessons)checkbox(card,lesson.title,[lesson.id]);
      grid.append(card);
    }
    count.setAttribute("aria-live","polite");footer.append(count);
    const apply=btn(footer,"设置听写",()=>show(all.filter(id=>chosen.has(id))),"next");
    apply.className="primary";
    function refresh(){
      sync.forEach(fn=>fn());count.textContent="已选 "+chosen.size+" 课";apply.disabled=!chosen.size;
    }
    refresh();
  }

  async function records(){
    const panel=node("section");panel.className="atlas-panel eng-session zh-dict-records";
    panel.append(node("h2","本册听写记录"));host.append(panel);
    try{
      const {works}=await call("workList");
      if(!panel.isConnected)return;
      const list=works.filter(w=>w.book===book.id&&w.kind==="课内字词默写");
      if(!list.length){panel.append(node("small","完成听写后，可以在这里查看答案和批改结果。"));return;}
      function more(start){
        for(const w of list.slice(start,start+5)){
          const row=node("div"),info=node("div");row.className="atlas-line";
          info.append(node("strong",w.title),node("small",[w.day,w.method,w.total+" 题"].join(" · ")));
          row.append(info);panel.append(row);
          btn(row,"查看结果",async()=>review(await call("workRead",{id:w.id}),true),"report");
        }
        if(list.length>start+5){
          const next=btn(panel,"查看更多",()=>{next.remove();more(start+5);},"next");
        }
      }
      more(0);
    }catch(e){
      panel.append(node("p",e.message));
      btn(panel,"重试",()=>{panel.remove();return records();},"refresh");
    }
  }

  async function show(ids,pending){
    const query={...scope,dictationLessons:ids};
    const {items,anchor}=ids.length?await call("unitTargets",query):{items:[]};
    selection=settings.lessons=ids;
    if(!items.length){
      if(pending)throw Error("听写范围有变化，请重新选题。");
      screen("听写");
      chineseDictationPending(ui);
      host.append(node("p","当前范围没有可听写的字词，请选择其他课文或教材。"));
      if(all.length)btn(host,"学习范围",range,"select");
      btn(host,back?"返回教材":"返回书架",back||home);return records();
    }
    chineseMixedDictation({...ui,items,title:book.title+" · "+describe(ids),range,back:back||home,records,
      source:{dictationLessons:ids},restored:pending,
      save:data=>call("workSave",{...query,lesson:anchor,kind:"课内字词默写",title:"听写",stage:"练习记录",...data})});
  }
  return show(selection,restored);
}
