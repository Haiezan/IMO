"use strict";

function chineseUnitStudy(host, {book, call, openPage, home, work, page}) {
  const scope={book:book.id,revision:book.revision};
  const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  const note=node("p");note.setAttribute("role","status");
  function screen(title){
    chineseMedia.stop();host.replaceChildren(node("h1",title),node("p",book.title),note);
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
  function speak(text){
    chineseMedia.speak(text,0.85,err=>{if(err&&host.isConnected)note.textContent="未能播放，请再听一次。";});
  }
  let units,unit,lesson;
  const selection=()=>({...scope,unit:unit.id,first:lesson?.first??null});
  function review(record){
    const rows=record.versions.at(-1).detail.rows;
    screen(record.title);
    host.append(node("h2","写对 "+rows.filter(r=>r.correct).length+" / "+rows.length));
    const list=node("ol");
    rows.forEach(r=>list.append(node("li",r.correct?r.target+"　✓":r.answer+"　→　"+r.target)));
    host.append(list);
    btn(host,"返回单元目录",directory,"book");
    btn(host,"返回书架",home);
    if(work)btn(host,"删除这份作品",async()=>{
      if(confirm("删除这份默写记录？")){await call("workDelete",{id:record.id,version:record.version});await home();}
    });
  }
  async function dictation(mode){
    const query=selection();
    const {items,anchor}=await call("unitTargets",{...query,mode});
    screen(mode==="字"?"生字默写":"词语默写");
    btn(host,"返回单元目录",directory,"book");
    if(!items.length){note.textContent="这一范围还没有可默写的"+mode+"。";return;}
    const group=node("select"),lab=node("label","默写范围 ");
    for(let n=0;n<items.length;n+=8)group.add(new Option("第 "+(n+1)+"–"+Math.min(n+8,items.length)+" 个",n));
    lab.append(group);host.append(lab);
    const area=node("div");area.className="card zh-studio";host.append(area);
    let pos,answers,pack,request;
    function reset(){
      chineseMedia.stop();pack=items.slice(+group.value,+group.value+8);
      pos=0;answers=pack.map(()=>"");request=null;question(false);
    }
    function question(play){
      area.replaceChildren(node("h2","第 "+(pos+1)+" / "+pack.length+" 个"));
      const field=node("input");field.maxLength=32;field.autocomplete="off";field.value=answers[pos];
      const label=node("label","写下听到的"+mode+" ");label.append(field);area.append(label);
      const hand=node("details");hand.append(node("summary","在手写格输入"));area.append(hand);
      hand.ontoggle=()=>{
        if(!hand.open||hand.querySelector("canvas"))return;
        const pad=node("div");hand.append(pad);const ink=chineseInk(pad,[]);
        ink.mode.value="默写";ink.mode.hidden=true;ink.mode.onchange();
        const choices=node("div");choices.className="zh-tools";hand.append(choices);
        pad.addEventListener("pointerdown",()=>choices.replaceChildren());
        btn(hand,"识别这个字",async()=>{
          if(!ink.lines.length)throw Error("请先在格内写一个字。");
          const r=await call("unitInkInput",{...query,strokes:ink.lines});
          choices.replaceChildren();
          if(!r.candidates.length)throw Error("这次没有相近的候选字，可以重写或直接输入。");
          note.textContent="请选择你写的字。";
          for(const ch of r.candidates)btn(choices,ch,()=>{
            field.value=(field.value+ch).slice(0,32);answers[pos]=field.value;request=null;
            ink.clear();choices.replaceChildren();field.focus();
          });
        },"edit");
      };
      const controls=node("div");controls.className="zh-tools";area.append(controls);
      btn(controls,"听写读音",()=>speak(pack[pos].cue),"speaker");
      if(pos)btn(controls,"上一个",()=>{pos--;question(true);},"previous");
      const next=btn(controls,pos+1<pack.length?"下一个":"核对并保存",async()=>{
        if(!answers[pos].trim())throw Error("请先写下答案。");
        if(pos+1<pack.length){pos++;question(true);return;}
        request??=Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
        const record=await call("workSave",{...query,lesson:anchor,kind:"课内字词默写",title:"字词默写",
          stage:"练习记录",mode,offset:+group.value,targets:pack.map(t=>t.text),answers,request});
        const more=+group.value+8<items.length;review(record);
        if(more)btn(host,"下一组",()=>{screen("字词默写");host.append(lab,area);btn(host,"返回单元目录",directory);
          group.selectedIndex++;reset();speak(pack[0].cue);});
      },pos+1<pack.length?"next":"check");
      field.oninput=()=>{answers[pos]=field.value;request=null;};
      field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)next.click();};
      if(play){field.focus();speak(pack[pos].cue);}
    }
    group.onchange=reset;reset();speak(pack[0].cue);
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
    const label=node("label","选择单元 "),select=node("select");
    for(const u of units)select.add(new Option(u.title,u.id));
    select.value=unit.id;label.append(select);host.append(label);
    select.onchange=()=>{unit=units.find(u=>u.id===select.value);lesson=null;directory();};
    const actions=(parent,l)=>{
      const launch=fn=>async()=>{lesson=l;await fn();};
      if((l?[l]:unit.lessons).some(x=>x.canListen))btn(parent,l?"听课文":"单元连读",launch(listen),"speaker");
      if((l?[l]:unit.lessons).some(x=>x.chars.length))btn(parent,"生字默写",launch(()=>dictation("字")),"edit");
      if((l?[l]:unit.lessons).some(x=>x.words.length))btn(parent,"词语默写",launch(()=>dictation("词")),"edit");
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
  return work?review(work):directory();
}
