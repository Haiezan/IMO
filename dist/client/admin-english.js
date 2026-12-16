"use strict";
const englishView = (() => {
  const request = (action, params={}) => api("/api/admin/english", {...params, action});
  const url = params => routeUrl("english",params);
  const kinds = {word:"单词",phrase:"短语",sentence:"句式",text:"课文",oral:"口语"};
  const modes = {card:"记忆卡",en_zh:"认读",zh_en:"中文识词",listen:"听音",picture:"看图",
    sort:"排序",spell:"拼写 / 翻译",dictation:"听写",pair:"配对",cloze:"填空",shadow:"跟读",
    reader:"听读 / 背诵",quiz:"理解",games:"学习游戏",dialog:"问答匹配",substitute:"句型替换"};
  const games = {pair:"消消乐",balloon:"气球",puzzle:"拼图",train:"小火车",listen:"小侦探",
    link:"连连看",treasure:"寻宝",guard:"守卫战",challenge:"闯关"};
  const label = book => book.grade+" 年级"+book.volume+" · "+book.title+" · "+book.edition;
  const rate = row => row.graded ? Math.round(row.correct*100/row.graded)+"%" : "—";
  const time = row => Math.round(row.ms/1000)+" 秒";
  function details(host,title){
    const d=node("details"); d.append(node("summary",title)); host.append(d); return d;
  }
  function check(host,title,value){
    const l=node("label",null,"en-check"), c=node("input");
    c.type="checkbox"; c.checked=value; l.append(c,title); host.append(l); return c;
  }
  function number(host,key,title,value,min,max){
    const input=field(host,title,key,null,value,"number");
    input.min=min; input.max=max; input.required=true; return input;
  }
  function media(host,item){
    if(item.symbol)host.append(node("p",item.symbol+" · 辅助图示（非教材原图）"));
    for(const [type,src] of [["img",item.image||item.cover],["audio",item.audio]]){
      if(!src?.startsWith("/api/english/media/"))continue;
      const el=node(type);
      if(type==="img"){el.alt=item.en||item.title;el.loading="lazy";}
      else {el.controls=true;el.preload="none";}
      el.src=src.replace("/api/english/","/api/admin/english/");host.append(el);
    }
  }
  async function source(params,page){
    const r=await fetch("/api/admin/english",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...params,action:"source",page})});
    if(!r.ok)throw Error((await r.json()).error||"请在主机上核对原件。");
    const img=node("img"),blob=URL.createObjectURL(await r.blob());
    img.onload=img.onerror=()=>URL.revokeObjectURL(blob);
    img.alt="教材原页";img.style.width="100%";img.src=blob;
    showDrawer("PDF 第 "+page+" 页",img);
  }
  function editItem(book,revision,unit,item){
    const box=node("div",null,"en-editor");
    const en=field(box,"英文","en",null,item.en);
    const zh=field(box,"释义","zh",null,item.zh);
    const from=field(box,"释义来源","source",["教材","AI译注","人工译注"].map(x=>[x,x]),item.zhSource);
    const page=number(box,"page","PDF 页序",item.page,1,book.pages);
    const {id,kind,en:_en,zh:_zh,zhSource,page:_page,...more}=item;
    const extra=details(box,"课时、例句、课文行及资源（JSON）");
    const input=node("textarea"); input.rows=15;input.value=JSON.stringify(more,null,2);
    input.setAttribute("aria-label","知识点其他字段");extra.append(input);
    box.append(node("p","仅修正同一知识点。更换知识点请离线导入新编号。已发布版在再次审核前保持不变。"),
      action("保存草稿",async()=>{
        const updated={...JSON.parse(input.value),id,kind,en:en.value,zh:zh.value,zhSource:from.value,page:page.valueAsNumber};
        const next=structuredCopy(book);
        next.units.find(u=>u.id===unit.id).items[unit.items.indexOf(item)]=updated;
        await request("edit",{book:next,revision});
        await renderRoute();
      }));
    showDrawer("修订"+kinds[kind],box);
  }
  function structuredCopy(data){return JSON.parse(JSON.stringify(data));}
  function download(book){
    const src=URL.createObjectURL(new Blob([JSON.stringify(book)],{type:"application/json"}));
    const a=link("",src);
    a.download=book.id+".json";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(src),1000);
  }
  async function inspect(view,summary){
    const {book,revision}=await request("draft",{book:summary.id});
    if(revision!==summary.revision)throw Error("教材刚更新，请刷新。");
    const params={book:book.id,revision}, box=panel(label(book));
    view.append(link("← 全部教材",url({})),box);
    box.append(node("p",book.publisher+" · "+book.method+" · "+book.source),
      node("p","版本 "+revision.slice(0,12)+" · 原件 SHA-256 "+(book.sourceHash||"未提供"),"muted"),
      node("p","页码按 PDF 文件顺序计算。核对英文、译注、理解题和音图资源。识别置信度未知或低于 90% 的内容请重点检查。"));
    media(box,book);
    box.append(action("保存本地草稿副本",()=>download(book)));
    if(book.id==="gz-5a")box.append(node("p","本册为教参编写专用预览稿。请先确认获得使用授权，并核对与学生使用的版本一致。"));
    for(const unit of book.units){
      const d=details(box,unit.id+" · "+unit.title+"（"+unit.items.length+" 项）");
      d.ontoggle=()=>{
        if(!d.open||d.childElementCount>1)return;
        for(const item of unit.items){
          const row=node("article",null,"en-entry");
          const conf=item.confidence;
          const risk=conf==null?(book.method==="OCR"?" · 置信度未知":""):" · "+(conf<0.9?"低置信度 ":"置信度 ")+Math.round(conf*100)+"%";
          row.append(node("small",kinds[item.kind]+" · "+item.lesson+" · "+item.zhSource+risk),
            node("h3",item.en+" "+(item.ipa||"")),node("p",item.zh));
          media(row,item);
          if(item.grammar)row.append(node("p",item.grammar));
          if(item.aliases?.length)row.append(node("p","其他可接受答案 · "+item.aliases.join(" / ")));
          if(item.example)row.append(node("p",item.example+" · 第 "+item.examplePage+" 页"));
          for(const l of item.lines||[]){
            row.append(node("p",(l.reply?"对话应答 · ":"")+l.en+"　"+(l.zh||"")+(l.page?" · 第 "+l.page+" 页":"")));media(row,l);
          }
          for(const q of item.questions||[])row.append(node("p","扩展练习 · "+q.en+"　"+q.options.join(" / ")+" → "+q.answer));
          for(const p of new Set([item.page,item.examplePage,...(item.lines||[]).map(l=>l.page)].filter(Boolean))){
            row.append(action("核对第 "+p+" 页",()=>source(params,p)));
          }
          row.append(action("修订",()=>editItem(book,revision,unit,item)));d.append(row);
        }
      };
    }
    if(!summary.published){
      const confirmReview=check(box,"我已对照原件逐项审核本版本，确认有权供家庭学生使用",false);
      const publish=action("发布此版本",async()=>{
        await request("publish",{...params,reviewed:confirmReview.checked});await renderRoute();
      });
      publish.disabled=true;publish.className="primary";
      confirmReview.onchange=()=>publish.disabled=!confirmReview.checked;
      box.append(publish);
    }else box.append(node("p","✓ 当前版本已发布"));
    if(summary.live)box.append(action("下架教材",async()=>{
      if(!confirm("下架后学生将无法继续本册练习，历史记录保留。继续吗？"))return;
      await request("withdraw",params);await renderRoute();
    }));
  }
  async function catalog(view,p,books){
    if(p.book){
      const summary=books.find(b=>b.id===p.book);
      if(!summary)throw Error("找不到这本教材。");
      return inspect(view,summary);
    }
    const box=panel("教材审核");
    box.append(node("p","学生只能学习已发布的版本。点开教材核对各单元的整理稿，确认后按册发布。"),
      table(["教材","单元","知识点","来源","发布状态"],books.map(b=>[
        link(label(b),url({book:b.id})),b.unitsCount,b.itemsCount,b.method,b.published?"已发布":b.live?"有修订待审":"待审核"
      ])));
    view.append(box);
    const more=details(box,"导入新教材或更新草稿");
    const file=field(more,"本地教材 JSON","file",null,"","file");
    file.accept=".json,application/json";
    more.append(node("p","在主机上用英语导入工具整理原件，再上传结构化 JSON（上限 2 MB）。同一编号将更新草稿，学生继续使用已发布版。"),
      action("导入待审稿",async()=>{
        const src=file.files[0];
        if(!src||src.size>2000000)throw Error("请选择 2 MB 以内的教材 JSON。");
        const book=JSON.parse(await src.text());
        const previous=books.find(b=>b.id===book.id);
        if(previous&&!confirm("将替换「"+label(previous)+"」的当前草稿。请先保留本地副本。继续吗？"))return;
        await request(previous?"edit":"import",{book,revision:previous?.revision});
        if(view.isConnected)location.hash=url({book:book.id});
      }));
  }
  const numbers=[["minutes","推荐分钟数",1,60],["goal","每日目标题数",1,100],["new","推荐新词上限",0,50],
    ["review","复习推荐上限",0,100]];
  const badges={first:"英语启航",word10:"单词小达人",word50:"单词探险家",word100:"百词勇士",word1000:"千词大师",
    listen:"听力小侦探",speak:"口语小明星",reader:"课文朗读家",review:"记忆大师",resolve:"错题终结者",
    unit:"单元征服者",book:"教材探险家",days:"坚持之星"};
  function scopePicker(form, home){
    const s=home.settings;
    const automatic=home.match.source==="auto", missing=!automatic&&!home.book;
    const choices=[["","按学生年级自动分配"],...home.books.map(b=>[b.id,label(b)])];
    if(missing)choices.push(["!keep","保留原设置（指定教材未发布）"]);
    const initial=automatic?"":missing?"!keep":home.book.id;
    const book=field(form,"教材分配","book",choices,initial);
    const preview=home.books.find(b=>b.id===home.match.defaultBook);
    const note=node("p",null,"muted"), scope=node("fieldset",null,"en-plan");
    form.append(note,scope);
    scope.append(node("legend","练习范围"));
    const choicesRow=node("div",null,"en-range"), grid=node("div",null,"en-units");
    const total=node("p"), lockInfo=node("p",null,"muted");
    total.setAttribute("aria-live","polite");
    scope.append(choicesRow,total,grid);
    const lock=check(scope,"限定教材和单元范围",s.locked);
    scope.append(lockInfo);
    let loaded=null, sequence=0, edited=false, rangeMode="all", list=[], selected=[];
    const current=()=>book.value==="!keep"?null:(book.value||preview?.id);
    function explain(){
      note.textContent=book.value==="!keep"?"指定的教材暂不可用，仍可调整朗读权限与每日目标。":book.value?"固定教材，不随年级或学期切换。":
        home.grade+" 年级 · 优先"+home.match.volume+"。"+(preview?"自动匹配到 "+label(preview)+"，所选单元只适用于本册。":
        "暂无已发布的同年级教材，仍可调整朗读权限与每日目标。");
      lockInfo.textContent=lock.checked?"孩子可以在所选范围内自由练习。":"孩子可以自行切换教材和单元。"+
        (!book.value?"勾选后将固定当前教材，不随年级或学期切换。":"");
    }
    lock.onchange=()=>{
      edited=true;
      if(lock.checked&&!book.value)book.value=preview.id;
      explain();
    };
    function count(){
      total.textContent=rangeMode==="all"?"全册 "+list.length+" 个单元，包含以后新增的单元。":
        selected.length?"已选 "+selected.length+" / "+list.length+" 个单元":"请至少选择一个单元。";
    }
    function draw(mode){
      rangeMode=mode;
      for(const button of choicesRow.children)button.setAttribute("aria-pressed",String(button.value===mode));
      grid.replaceChildren();
      if(mode==="single")selected=selected.slice(0,1);
      if(mode!=="all")for(const u of list){
        const input=check(grid,"",selected.includes(u.id));
        input.type=mode==="single"?"radio":"checkbox";
        input.name="unit";input.value=u.id;
        const title=node("span");title.lang="en";
        title.append(node("strong",u.id.replace(/^u(\d+)$/i,"Unit $1")),node("span",u.title.replace(/’/g,"'")));
        input.parentElement.append(title);
        input.onchange=()=>{
          edited=true;
          selected=[...grid.querySelectorAll(":checked")].map(v=>v.value);
          count();
        };
      }
      count();
    }
    for(const [mode,title] of [["single","单个单元"],["multi","多个单元"],["all","整本教材"]]){
      const button=node("button",title);button.type="button";button.value=mode;
      button.onclick=()=>{
        edited=true;
        if(!selected.length)selected=[list[0].id];
        draw(mode);
      };
      choicesRow.append(button);
    }
    async function load(){
      const id=current(),generation=++sequence;
      loaded=null;scope.hidden=!id;scope.disabled=true;grid.replaceChildren();
      if(!book.value)lock.checked=false;
      explain();
      if(!id)return;
      total.textContent="正在读取单元…";
      try{
        const same=id===home.book?.id;
        const units=same?home.book.units:(await request("units",{book:id})).units;
        if(generation!==sequence)return;
        if(!units.length)throw Error("找不到可练习的单元，请刷新教材。");
        list=units;loaded=id;scope.disabled=false;
        const allowed=same&&s.locked;
        const ids=allowed?s.allowedUnits:home.units;
        selected=same?ids.filter(k=>list.some(u=>u.id===k)):[];
        const fallback=selected.length===1?"single":selected.length?"multi":"all";
        // Choosing a new book must not widen a previously restricted range by default.
        const mode=same?(allowed?s.allowedRangeMode:home.rangeMode)||fallback:
          lock.checked&&s.allowedUnits?.length?"single":"all";
        if(mode==="all")selected=[];
        draw(mode);
      }catch(e){
        if(generation!==sequence)return;
        total.textContent="单元载入失败。"+e.message;
        note.append(action("重试",load));
      }
    }
    book.onchange=()=>{edited=true;load();};
    load();
    return ()=>{
      if(!edited||book.value==="!keep")return {};
      const id=current();
      if(!id)return {auto:true,locked:false};
      if(id!==loaded)throw Error("请等单元载入后再保存。");
      if(rangeMode!=="all"&&!selected.length)throw Error("请至少选择一个单元，或改选整本教材。");
      return {book:id,auto:!book.value,locked:lock.checked,rangeMode,units:rangeMode==="all"?[]:selected};
    };
  }
  function settings(view,owner,home){
    const s=home.settings,box=panel("学习目标"), form=node("form");
    view.append(box);box.append(form);
    const selection=scopePicker(form,home);
    const privacy=node("fieldset",null,"en-plan");
    privacy.append(node("legend","教材朗读权限"));
    const online=check(privacy,"允许这位学生使用在线教材音色",s.onlineVoice===true);
    online.name="onlineVoice";
    const policy=home.onlineVoiceDefault?
      "本站默认使用在线音色。学生已选过音色时，沿用其选择。取消勾选并点击“保存目标”，即可为这位学生关闭教材在线朗读。":
      "本站默认关闭在线教材朗读。勾选并保存即可授权，取消勾选并保存即可撤回。";
    const disclosure=node("p",policy+"使用在线音色时，当前英文片段或听写用中文释义可能经家庭主机发送给微软，或由浏览器的语音服务商处理。发送内容不含学生录音和练习记录。教材原音优先，已安装的离线音色始终可用。","muted");
    disclosure.id="en-voice-disclosure";online.setAttribute("aria-describedby",disclosure.id);
    privacy.append(disclosure);form.append(privacy);
    const fields=node("div",null,"toolbar");
    form.append(fields,link("调整全家教材奖励规则","#reward-rules"));
    for(const [key,title,min,max] of numbers)number(fields,key,title,s[key],min,max);
    const options=details(form,"练习模式、复习间隔与成就");
    const enabled=node("div",null,"en-checks");
    options.append(node("h3","允许使用的模式"),enabled);
    for(const [key,title] of Object.entries(modes))check(enabled,title,!s.disabled.includes(key)).value=key;
    const intervals=field(options,"九个复习间隔（分钟，递增，用逗号分隔）","intervals",null,s.intervals.join(","));
    intervals.style.width="100%";
    const limits=node("div",null,"toolbar");
    options.append(node("h3","成就门槛"),limits);
    for(const [key,n] of Object.entries(s.thresholds))number(limits,"badge_"+key,badges[key],n,1,10000);
    const save=node("button","保存目标","primary");
    const msg=node("span");msg.setAttribute("role","status");
    form.append(save,msg);
    form.oninput=()=>{msg.textContent="尚未保存";};
    form.querySelector(".en-range").addEventListener("click",form.oninput);
    form.onsubmit=async e=>{
      e.preventDefault();
      let scope;
      try{scope=selection();}catch(err){msg.textContent=err.message;return;}
      msg.textContent="正在保存…";
      save.disabled=true;
      const opts={...scope,
        disabled:[...enabled.querySelectorAll("input:not(:checked)")].map(v=>v.value),
        intervals:intervals.value.split(/[,，]/).map(Number),thresholds:{}};
      if(online.checked!==!!s.onlineVoice)opts.onlineVoice=online.checked;
      for(const [key] of numbers)opts[key]=form.elements[key].valueAsNumber;
      for(const key of Object.keys(s.thresholds))opts.thresholds[key]=form.elements["badge_"+key].valueAsNumber;
      try{
        await request("configure",{owner,settings:opts});
        if(view.isConnected){await renderRoute();document.querySelector(".en-admin [role=status]")?.append(" 已保存");}
      }catch(err){msg.textContent=err.message;}finally{save.disabled=false;}
    };
  }
  async function student(view,p,students){
    if(!students.length){view.append(node("p","请先创建学生账号。"));return;}
    const owner=p.owner||students[0][0], select=field(view,"学生","owner",students,owner);
    select.onchange=()=>location.hash=url({tab:"student",owner:select.value});
    const home=await request("home",{owner}), report=await request("report",{owner});
    const box=panel("学习情况");
    view.append(box);
    const source={auto:"按年级分配",manual:"手动选书",locked:"家长限定"}[home.match.source];
    box.append(node("p",source+" · "+(home.book?label(home.book):home.match.source==="auto"?
      home.grade+" 年级暂无已发布教材":"指定的教材暂不可用")),
      metrics([["今日学习",home.today.done],["待复习",home.today.due],["今日积分",home.today.points+home.today.goalPoints],
        ["已完成口语课",report.oral.done],["口语累计获星",report.oral.stars]]),
      link("查看题型、游戏与奖励",url({tab:"activity",owner,days:"7"})),
      "　",link("批改纸笔听写",url({tab:"papers",owner})));
    details(box,"近 30 天 · 全部教材").append(table(["日期","答题用时","单词","短语","句式","课文","听力","跟读自评","正确率","到期复习","新掌握","积分"],
      [...report.days].reverse().map(r=>[r.day,time(r),r.word,r.phrase,r.sentence,r.text,r.listen,r.shadow,rate(r),r.reviewed,r.mastered,r.points+r.goalPoints])));
    details(box,"本册各单元进度").append(table(["单元","已学","基本掌握","总数"],report.units.map(u=>[
      u.title,u.learned,u.mastered,Object.values(u.counts).reduce((a,b)=>a+b,0)])));
    const errors=details(box,"本册错题历史");
    errors.hidden=!home.book;
    errors.ontoggle=async()=>{
      if(!errors.open||errors.childElementCount>1)return;
      try{
        const {items}=await request("list",{owner,filter:"wrong",history:true});
        errors.append(table(["知识点","状态","错次","最近错答","参考答案","时间"],items.map(v=>[
          v.en,v.weak?"待强化":"已巩固",v.wrong,v.lastWrong?.answer,v.lastWrong?.expected,v.lastWrong?localTime(v.lastWrong.at):"自评"])));
      }catch(e){errorAt(errors,e);}
    };
    settings(view,owner,home);
  }
  const paperStatus={pending:"待批改",returned:"待重拍",graded:"已批改"};
  const paperLang={en:"听英文",zh:"听中文",both:"听中英文"};
  const paperURL=params=>url({tab:"papers",...params});
  function photoViewer(photos,current,seen){
    const box=node("div",null,"en-photo"),tools=node("div"),frame=node("div",null,"en-paper-image");
    const select=field(tools,"照片","photo",photos.map((_,i)=>[i,(i+1)+" / "+photos.length]),String(current));
    const zoom=action("放大",()=>{
      const big=frame.classList.toggle("en-zoom");
      zoom.setAttribute("aria-pressed",String(big));
      zoom.textContent=big?"还原":"放大";
    });
    tools.append(zoom);
    const img=node("img");frame.append(img);
    const note=node("small","放大后可滑动查看。");
    img.onerror=()=>{note.textContent="照片无法显示，请刷新或退回重拍。";};
    img.onload=()=>seen(Number(select.value));
    select.onchange=()=>{
      const index=Number(select.value);
      note.textContent="放大后可滑动查看。";
      frame.scrollTo(0,0);
      img.alt="听写作答 · 第 "+(index+1)+" 张";
      img.src=photos[index];
    };
    select.onchange();
    box.append(tools,frame,note);
    return box;
  }
  function markItem(host,item,index,viewPhoto,update){
    const row=node("fieldset",null,"en-plan en-mark");
    const number=index+1;
    const source=item.zhSource&&item.zhSource!=="教材"?"（"+item.zhSource+"）":"";
    row.append(node("legend","第 "+number+" 题"),node("strong",item.en),node("p",item.zh+source),
      node("small",kinds[item.kind]+" · "+item.unit+" · "+item.lesson+" · 第 "+item.page+" 页"));
    if(item.aliases?.length)row.append(node("p","参考译法 · "+item.aliases.join(" / "),"muted"));
    const photo=action("看照片",viewPhoto);photo.className="en-photo-link";
    const advice=node("p"),buttons=node("div",null,"en-units");
    row.append(photo,advice);
    const answer=field(row,"纸上答案（选填，可修改）","answer-"+index,null,"");
    answer.maxLength=400;answer.spellcheck=false;
    const decision=["正确","需订正"].map((label,n)=>{
      const input=check(buttons,label,false);
      input.type="radio";input.name="grade-"+index;input.value=n?"wrong":"correct";
      return input;
    });
    row.append(buttons);host.append(row);
    let edited=false;
    row.oninput=e=>{
      edited=true;
      if(e.target===answer)decision.forEach(x=>x.checked=false);
      update();
    };
    return {
      focus(){
        row.scrollIntoView({block:"center"});
        decision[0].focus({preventScroll:true});
      },
      apply(ai){
        const heard=ai?.heard?.trim()||"";
        const certain=!!heard&&heard.length<=400&&typeof ai.correct==="boolean";
        const suggestion=certain?(ai.correct?"建议判正确":"建议判需订正"):"不确定，请手动判断";
        advice.textContent=ai?"AI 识别 · "+(heard||"未能读出")+" · "+suggestion:"暂无 AI 建议，请手动判断";
        if(!edited){
          answer.value=heard.length<=400?heard:"";
          decision[0].checked=certain&&ai.correct;
          decision[1].checked=certain&&!ai.correct;
        }
      },
      result(){
        if(!decision.some(x=>x.checked))return null;
        return {correct:decision[0].checked,answer:answer.value.trim()};
      }
    };
  }
  async function paperReview(view,p,bookTitle){
    const list=paperURL({owner:p.owner});
    view.append(link("← 听写列表",list));
    const query={owner:p.student,id:p.paper};
    const {paper,items,photos,results,ai}=await request("paperDetail",query);
    const args={...query,version:paper.version};
    const box=panel(paper.name+" · "+paperStatus[paper.status]);
    box.classList.add("en-sheet");view.append(box);
    box.append(node("p",bookTitle(paper.book)+" · "+paperLang[paper.lang]+" · "+paper.total+" 题 · "+localTime(paper.at)));
    box.append(node("small","批改、退回或作废后，照片会从当前数据库删除。家庭主机的旧备份中可能仍有副本。"));
    if(paper.note)box.append(node("p","家长留言 · "+paper.note));
    if(paper.status==="graded"){
      const points=results.reduce((n,r)=>n+r.points,0);
      box.append(node("p","答对 "+results.filter(r=>r.correct).length+" / "+results.length+" 题 · +"+points+" 分 · 照片已删除"),
        table(["题号","参考答案","纸上答案","批改","积分"],results.map((r,i)=>[
          i+1,r.expected,r.answer||"—",r.correct?"正确":"需订正",r.points])));
      return;
    }
    if(paper.expired){
      box.append(node("p","教材或学习范围已变，此份听写无法计分。请让学生按当前范围重新练习。"),
        action("作废并清理照片",async()=>{
          if(!confirm("将作废此份听写并删除照片。继续吗？"))return;
          await request("paperDiscard",args);
          if(view.isConnected)location.hash=list;
        }));
      return;
    }
    if(paper.status==="returned"){box.append(node("p","原照片已删除，等待学生重新提交。"));return;}
    box.append(node("p","AI 仅用家庭主机上的模型识别照片，建议可能有误。请对照照片核对每题。确认后才计分，填入的答案会保存在学习记录中。"));
    const retryBox=node("div"),sheets=node("div",null,"en-review"),marks=node("div");
    box.append(retryBox,sheets);
    const valid=photos.length&&photos.every(url=>url.startsWith("data:image/jpeg;base64,"));
    const seenPhotos=new Set();
    let currentPhoto=0;
    const picture=()=>photoViewer(photos,currentPhoto,index=>{
      currentPhoto=index;
      if(!seenPhotos.has(index)){seenPhotos.add(index);update();}
    });
    if(valid)sheets.append(picture(),marks);
    else sheets.append(node("p","照片缺失，请退回重拍。"));
    const note=field(box,"给学生留言（选填）","note",null,"");note.maxLength=300;
    const checkAll=check(box,"我已对照照片核对每一题",false);
    const status=node("p");status.setAttribute("role","status");
    async function finish(operation,extra){
      box.inert=true;
      try{
        await request(operation,{...args,...extra});
        if(view.isConnected){await renderRoute();document.querySelector(".en-sheet")?.scrollIntoView({block:"center"});}
      }finally{box.inert=false;}
    }
    const submit=node("button","确认批改并计分","primary");
    const retake=action("退回重拍",async()=>{
      if(!confirm("退回后将删除这次的照片，不会计分。继续吗？"))return;
      await finish("paperReturn",{note:note.value.trim()||"请把题号和答案拍清楚，再提交一次。"});
    });
    const missing=action("跳到未判断的题目",()=>rows.find(r=>!r.result())?.focus());
    box.append(status,missing,submit,retake);
    function update(){
      const count=rows.filter(r=>r.result()).length;
      const complete=count>0&&count===paper.total;
      const ready=valid&&complete&&seenPhotos.size===photos.length;
      missing.hidden=complete||!valid;
      checkAll.checked=false;checkAll.disabled=!ready;submit.disabled=true;
      status.textContent="已判断 "+count+" / "+paper.total+" 题。"+(ready?"请核对后确认批改。":
        complete?"请先查看全部照片。":"还未判断的题目不会自动记错。");
    }
    function viewPhoto(){
      const viewer=picture();
      showDrawer("听写照片",viewer);
      document.querySelector("#drawer").addEventListener("close",()=>viewer.remove(),{once:true});
    }
    const rows=items.map((item,i)=>markItem(marks,item,i,viewPhoto,update));
    checkAll.onchange=()=>submit.disabled=!checkAll.checked;
    submit.onclick=()=>finish("paperGrade",{marks:rows.map(r=>r.result()),note:note.value.trim()})
      .catch(e=>errorAt(box,e));
    function apply(entries){
      for(const [i,row] of rows.entries())row.apply(entries.find(a=>a.index===i));
      update();
    }
    apply(ai);
    if(!ai.length&&valid){
      const state=node("p","可直接手动批改，也可请家庭主机识别。");
      const retry=node("button","请 AI 识别");
      retryBox.append(state,retry);
      async function monitor(start=false){
        if(!retryBox.isConnected)return;
        retry.disabled=true;
        try{
          const job=await request(start?"paperAI":"paperAIStatus",{...args,background:true});
          if(!retryBox.isConnected)return;
          if(job.state==="running"){
            state.textContent=`正在后台识别第 ${job.page} / ${job.pages} 张，可继续手动批改。`;
            setTimeout(()=>monitor(),1500);
            return;
          }
          if(job.state==="idle"){retry.disabled=false;return;}
          if(job.state==="failed")throw Error("家庭 AI 暂时无法识别，可稍后重试。");
          const updated=await request("paperDetail",query);
          if(!view.isConnected)return;
          if(updated.paper.version!==args.version||updated.paper.status!=="pending"||updated.paper.expired){
            await renderRoute();return;
          }
          if(!updated.ai.length)throw Error("未读出答案。");
          apply(updated.ai);
          retryBox.replaceChildren(node("p","已更新 AI 建议，手动批改的题目已保留。"));
        }catch(e){retry.disabled=false;state.textContent=e.message+" 可继续手动批改。";}
      }
      retry.onclick=()=>monitor(true);
      monitor();
    }
  }
  async function papers(view,p,students,books){
    const bookTitle=id=>{const b=books.find(v=>v.id===id);return b?label(b):id;};
    if(p.paper)return paperReview(view,p,bookTitle);
    const select=field(view,"学生","owner",[["","全部学生"],...students],p.owner||"");
    select.onchange=()=>location.hash=paperURL({owner:select.value});
    const {papers:rows}=await request("papers",p.owner?{owner:p.owner}:{});
    const box=panel("纸笔听写");view.append(box);
    if(!rows.length){box.append(node("p","还没有提交纸笔听写。"));return;}
    for(const [key,title] of Object.entries(paperStatus)){
      const group=rows.filter(r=>r.status===key);
      if(!group.length)continue;
      box.append(node("h3",title+" · "+group.length+" 份"));
      const cards=node("div",null,"en-paper-list");box.append(cards);
      for(const r of group){
        const card=link("",paperURL({owner:p.owner,student:r.owner,paper:r.id}));
        card.append(node("strong",r.name+" · "+paperLang[r.lang]+" · "+r.total+" 题"),node("span",bookTitle(r.book)),
          node("small",localTime(r.at)+(key==="pending"?" · "+r.photoCount+" 张照片 · "+(r.hasAI?"有 AI 建议":"手动或 AI 批改"):"")));
        cards.append(card);
      }
    }
  }
  async function records(row,page=1){
    const box=node("div",null,"en-admin");
    const {items}=await request("records",{owner:row.owner,day:row.day,kind:row.kind,mode:row.mode,game:row.game,page});
    const self={good:"有把握",hard:"还需练习",again:"需要帮助"};
    for(const v of items){
      const line=node("article",null,"en-entry");box.append(line);
      if(v.review){
        line.append(node("h3",v.title),node("p",v.review.level+" · "+v.stars+" 星"),node("p",v.review.feedback));
        continue;
      }
      if(v.lang)line.append(node("p",(v.paper?"纸笔听写":"键盘听写")+" · "+paperLang[v.lang]+(v.paper?" · 家长批改":"")));
      line.append(node("small",v.book+" · "+v.unit+" · "+localTime(v.at)),
        node("h3",v.prompt||v.expected),
        node("p",v.correct===null?"自评 · "+self[v.answer]:"作答 · "+v.answer+"　参考 · "+v.expected),
        node("small",(v.correct===null?"":v.correct?"答对 · ":"待巩固 · ")+(v.reviewed?"到期复习 · ":"")+
          (v.hint?"使用提示 · ":"")+time(v)+" · "+v.level+" · +"+v.points+" 分"));
    }
    if(page>1)box.append(action("上一页",()=>records(row,page-1)));
    if(page*25<row.done)box.append(action("下一页",()=>records(row,page+1)));
    showDrawer(row.name+" · "+row.day+" · "+(modes[row.mode]||"AI 对话"),box);
    document.querySelector("#drawer").scrollTop=0;
  }
  async function activity(view,p,students){
    const days=p.days||"1";
    view.append(filterForm("english",p,[
      ["学生","owner",[["","全部"],...students],p.owner],
      ["统计周期","days",[["1","今天"],["7","近七天"],["30","近三十天"],["custom","自选日期"]],days],
      ["起始","start",null,p.start,"date"],["结束","end",null,p.end,"date"]]));
    const r=await request("activity",{...p,days}), box=panel(r.start+" 至 "+r.end);
    box.append(node("p","按北京时间汇总。正确率包含家长批改的纸笔听写，不含自评。用时为答题估计，旧口语课堂不计用时。"),
      table(["学生","明细","日期","内容","题型","游戏","次数","正确率","用时","到期复习","新掌握","积分","星星"],
      r.items.map(v=>[link(v.name,url({tab:"student",owner:v.owner})),action("查看",()=>records(v)),v.day,kinds[v.kind],modes[v.mode]||"AI 对话",
        games[v.game]||"—",v.done,rate(v),v.mode==="oral"?"—":time(v),v.reviewed,v.mastered,v.points,v.stars])),
      pager("english",p,r.total));
    view.append(box);
  }
  return async(view,p)=>{
    view.className="en-admin";
    const tab=p.tab||"books";
    view.append(node("h1","英语练习"),tabs([["books","教材审核"],["student","目标与报告"],["papers","听写批改"],["activity","英语日报"]]
      .map(([k,t])=>[k,t,url({tab:k,owner:p.owner})]),tab));
    const {books,students}=await request("overview"), learners=students.map(s=>[s.id,s.name+" · "+s.grade+" 年级"]);
    if(tab==="student")return student(view,p,learners);
    if(tab==="activity")return activity(view,p,learners);
    if(tab==="papers")return papers(view,p,learners,books);
    return catalog(view,p,books);
  };
})();
