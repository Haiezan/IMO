"use strict";
const chinesePractice = (() => {
  const esc = value => escapeHtml(value);
  const button = (label, act, value="", primary=false) => {
    const compact=act==="para";
    const toggle=act==="pinyin"||act==="font";
    const caption=act==="pinyin"?"拼音":act==="font"?"字号":label;
    const icon=act==="resumeDictation"?"play":act==="dictation"?"edit":act==="guided"||act==="guidedPage"?"book":undefined;
    const content=["token","learnChar","saved","game","fromShelf"].includes(act)?esc(label):chineseActions.markup(label,compact,icon,caption);
    return '<button type="button" class="'+(primary?"primary":"outline")+'" data-zh="'+act+'" data-key="'+esc(value)+'"'+((compact||toggle)?' title="'+esc(label)+'" aria-label="'+esc(label)+'"':'')+(toggle?' aria-pressed="false"':'')+'>'+content+'</button>';
  };
  const {request,totals}=ChineseReport;
  function open(entry="") {
    const existing=main.querySelector(".zh-study");
    if(existing?.dataset.owner===owner&&existing.dataset.grade===String(grade)&&!entry)return;
    const account=owner, root=document.createElement("div");
    root.className="zh-study";root.dataset.owner=account;root.dataset.grade=String(grade);
    main.replaceChildren(root);
    const leaving=new MutationObserver(()=>{if(!root.isConnected){clearInterval(pulse);chineseMedia.stop();leaving.disconnect();}});
    leaving.observe(main,{childList:true});
    let lesson, order=[], pendingDraft=null, pulse, home, book, current, selected=new Set(), busy=false, startRequest;
    const call=(action,data)=>request(account,action,data);
    const dictationSettings=new Map();
    const title=(name,below="")=>'<div class="zh-title"><div><h1>'+esc(name)+'</h1>'+(below?'<p>'+esc(below)+'</p>':'')+'</div></div>';
    function draw(html) {
      clearInterval(pulse);chineseMedia.stop();root.innerHTML=html+'<p class="zh-status" role="status" aria-live="polite"></p>';
    }
    function showError(e) {
      const status=root.querySelector(".zh-status");
      if (status) {
        status.textContent=e.message+" ";
        status.insertAdjacentHTML("beforeend",current?button("恢复题单","resume",current.id):button("重新读取","home"));
      }
    }
    const gradeName=n=>(["","一","二","三","四","五","六","七","八","九"][n]||n)+"年级";
    function filterShelf(){
      const gradeFilter=root.querySelector("[data-filter-grade]").value,termFilter=root.querySelector("[data-filter-term]").value;
      const visible=home.books.filter(b=>b.id==="primary-recitations"?!termFilter:(!gradeFilter||b.grade===+gradeFilter)&&(!termFilter||b.term===termFilter));
      const select=root.querySelector("[data-book]");
      select.replaceChildren(new Option(visible.length?"选择一本教材":"当前范围暂无教材",""));
      for(const b of visible)select.add(new Option(b.title+" · "+(b.id==="primary-recitations"?"小学全年级":b.grade+"年级"+b.term),b.id));
      select.value=visible.some(b=>b.id===book?.id)?book.id:"";
      root.querySelector("[data-units]").hidden=!select.value;
    }
    async function loadHome() {
      current=null;home=await call("home");
      const {match,report,books,daily}=home;
      book=books.find(b=>b.id===match.book);
      selected.clear();
      const sameSession=home.active.find(s=>s.id===daily?.session)||home.active.find(s=>s.book===book?.id);
      const mark=home.bookmark,continueHere=mark&&mark.book===book?.id;
      const first=book?.units.flatMap(u=>u.lessons)[0];
      const scope=gradeName(match.grade)+" · "+match.term;
      const mode={locked:"家长指定",manual:"手选教材",auto:"按年级和学期匹配"}[match.source];
      const empty=!books.length?"书架还是空的。请家长在管理后台导入并发布教材。":match.source==="locked"?"家长指定的教材暂不可用。":match.source==="manual"?"手选教材已撤回，请重新选书或恢复自动匹配。":gradeName(match.grade)+"教材尚未发布，可手选其他年级。";
      const reviews=report.learning.reviews;
      const dailyAction=primary=>daily?.complete?
        (reviews.total?button("去复习","due","",primary):button("加练一组","extra","",primary)):
        daily?.total?button(daily.session?"继续今日学习":"开始今日学习","daily","",primary):"";
      const primary=sameSession?button("继续练习","resume",sameSession.id,true):continueHere?button("继续读上次课文","bookmark","",true):
        daily?.total?dailyAction(true):first?button("开始阅读",book.unitIndex?"guided":"read",first.id,true):"";
      const day=report.days.find(d=>d.day===home.day)||{done:0,points:0};
      const progress=daily?.total?
        '<p><strong>'+daily.cursor+' / '+daily.total+'</strong> 题 · '+(daily.complete?"今日学习已完成":"今日学习")+'</p>'+
        '<progress aria-label="今日练习进度" value="'+daily.cursor+'" max="'+daily.total+'"></progress>':
        daily?'<p>本册没有符合今日专项的题目，可读课文或练字词。</p>':"";
      const cover=match.cover?
        '<img class="zh-book-cover" alt="" src="/api/chinese/page?'+esc(new URLSearchParams({book:book.id,page:1}).toString())+'">':"";
      const other=home.active.filter(s=>s!==sameSession);
      const gradeOptions=[...new Set([match.grade,...books.map(b=>b.grade)])].sort((a,b)=>a-b);
      const chooser=books.length?'<section class="card zh-shelf" data-shelf><h2 tabindex="-1">我的教材</h2>'+
        (match.source==="locked"?'<p>家长已指定本次学习范围。</p>':'<div class="zh-options"><label>筛选年级 <select data-filter-grade><option value="">全部年级</option>'+gradeOptions.map(g=>'<option value="'+g+'" '+(g===(book?.grade||match.grade)?"selected":"")+'>'+gradeName(g)+'</option>').join("")+'</select></label><label>筛选册别 <select data-filter-term><option value="">全部册别</option><option>上册</option><option>下册</option></select></label><label>选择教材 <select data-book></select></label>'+
        (match.source==="manual"?button("恢复自动匹配","autoBook"):book?button("固定使用这本","pinBook"):"")+'</div>')+'<div data-units></div></section>':"";
      const routes=[["专项与拓展","special"],["分级阅读","readingShelf"],...(books.some(b=>b.id==="primary-recitations")?[["小学必背诗文","recitations"]]:[]),["趣味语文","games"],["智能复习","due"],["生字词本","wordbook"],["我的作品集","works"]];
      const studyRoutes=first?'<section><h2>跟着教材学</h2><div class="zh-home-routes">'+(book.unitIndex||book.layout!=="pages"?button("听写","dictation"):"")+(book.unitIndex?button("按单元学习","guided","",true):"")+button(book.layout==="pages"?"翻阅教材":"学习课文","read",first.id)+
        (book.skills.length?button("选单元练习","shelf"):"")+((sameSession||continueHere)&&(!sameSession||sameSession.id!==daily?.session)?dailyAction(false):"")+'</div></section>':"";
      draw('<div class="zh-home-head">'+title("语文练习",scope)+(books.length?button("我的教材","shelf"):"")+'</div>'+
        '<div class="zh-columns"><section class="zh-home-hero"><div><p>'+esc(mode)+'</p><h2>'+esc(book?.title||"我的语文学习")+'</h2><p>'+
        esc(!book?empty:sameSession?"本次练习已完成 "+sameSession.cursor+" / "+sameSession.total+" 题":(book.id==="primary-recitations"?"小学全年级":gradeName(book.grade)+book.term))+'</p>'+primary+
        (sameSession&&continueHere?button("继续读上次课文","bookmark"):"")+'</div>'+cover+'</section>'+
        '<section class="card zh-footprint"><h2>今日足迹</h2>'+progress+'<p>今日累计 '+day.done+' 题 · 听写 '+reviews.todayWords+' 个字词 · '+day.points+' 积分</p>'+
        (reviews.total?'<p>可复习 '+reviews.total+' 项</p>':"")+button("查看语文报告","report")+'</section></div>'+
        (other.length||mark&&!continueHere?'<section class="card"><h2>之前的学习</h2>'+(mark&&!continueHere?button("继续读上次课文","bookmark"):"")+other.map(s=>button(s.title+" · "+s.cursor+"/"+s.total,"resume",s.id)).join(" ")+'</section>':"")+
        studyRoutes+(books.length?'<section><h2>更多练法</h2><div class="zh-home-routes">'+routes.filter(([_,act])=>book||!["games","special"].includes(act)).map(([label,act])=>button(label,act)).join("")+'</div></section>':"")+chooser);
      const interrupted=books.map(b=>({book:b,saved:chineseDictationDraft(account,b).read()})).filter(x=>x.saved);
      if(interrupted.length){
        const panel=document.createElement("section");panel.className="card";
        panel.innerHTML='<h2>未完成的听写</h2>'+interrupted.map(({book:b,saved:d})=>
          '<div class="zh-row"><span>'+esc(b.title)+' · '+esc(d.method)+' · '+
          (d.upload?"待拍照交卷":"第 "+(d.offset+d.index+1)+" / "+d.order.length+" 题")+
          '</span>'+button("继续听写","resumeDictation",b.id,true)+'</div>').join("");
        root.querySelector(".zh-columns").after(panel);
      }
      if(book)drawUnits();
      if(root.querySelector("[data-book]"))filterShelf();
    }
    function drawUnits() {
      selected.clear();startRequest=null;
      if(book.layout==="pages"){
        const first=book.units[0]?.lessons[0];
        root.querySelector("[data-units]").innerHTML=(book.unitIndex?button("按单元选课","guided","",true):'<p>按原书页码阅读。扫描页可在本机识别文字，再听读或查看 AI 解读。</p>')+(first?button("打开原书","read",first.id):"");
        return;
      }
      root.querySelector("[data-units]").innerHTML='<p class="meta">'+esc(book.author)+' · '+esc(book.rights||"家庭原创")+'</p>'+button("选择全册","all")+button("期中范围","mid")+button("期末综合","final")+button("清空选择","none")+
        book.units.map(u=>'<fieldset class="zh-unit"><legend>'+esc(u.title)+'</legend>'+(book.units.length>5?'<details><summary>查看 '+u.lessons.length+' 篇</summary>':'')+button("选择本单元","unit",u.id)+button("单元连读","unitReader",u.id)+u.lessons.map(l=>
          '<div class="zh-row"><label><input type="checkbox" value="'+esc(l.id)+'" data-lesson> '+esc(l.title)+'</label>'+button("读课文","read",l.id)+'</div>').join("")+(book.units.length>5?'</details>':'')+'</fieldset>').join("")+
        '<div class="zh-options"><label>练习类型 <select data-kind>'+["综合","识字","拼音","词语","句子","阅读","古诗词","拓展"].map(k=>'<option>'+k+'</option>').join("")+'</select></label><label>最多题数 <input type="number" min="1" max="80" value="12" data-count></label></div>'+
        '<div class="zh-options"><label>模式 <select data-mode>'+["顺序","乱序","薄弱","到期"].map(x=>'<option>'+x+'</option>').join("")+'</select></label><label>难度 <select data-level>'+["全部","基础巩固","能力提升","拓展挑战"].map(x=>'<option>'+x+'</option>').join("")+'</select></label><label>指定知识点 <input data-skill placeholder="可留空" list="zh-skills"></label><datalist id="zh-skills">'+(book.skills||[]).map(x=>'<option value="'+esc(x)+'">').join("")+'</datalist>'+(home.report.learning?.trial?'<label><input type="checkbox" data-reserve>预约成长目标</label>':'')+'</div>'+button("练所选课文","start","",true);
    }
    async function readLesson(id,page=0) {
      const l=lesson=await call("lesson",{book:book.id,lesson:id});
      if(!home.report.learning){draw(button("返回书架","home")+title(l.title,book.title)+'<article class="zh-text">'+l.paragraphs.map(p=>"<p>"+esc(p)+"</p>").join("")+"</article>"+l.cards.map(c=>"<p>"+esc(c.text+" · "+c.pinyin+" · "+c.note)+"</p>").join("")+button("练这一课","single",id,true));return;}
      const anthology=book.id==="primary-recitations",pageBook=book.layout==="pages",hasText=l.paragraphs.length>0;
      const pages=pageBook?book.units.flatMap(u=>u.lessons):[],pageIds=pages.map(p=>p.id),pos=pageIds.indexOf(id);
      const pageControls=pageBook?'<div class="zh-tools">'+(pos>0?button("上一页","read",pageIds[pos-1]):'')+'<label>跳到页码 <select data-source-page>'+pages.map(p=>'<option '+(p.id===id?'selected':'')+' value="'+esc(p.id)+'">'+p.page+'</option>').join("")+'</select></label>'+(pos+1<pageIds.length?button("下一页","read",pageIds[pos+1]):'')+'</div>':'';
      const groupSize=l.interpretationGroupSize||4,count=l.interpretationCount||0;
      const groups=Array.from({length:Math.ceil(count/groupSize)},(_,i)=>'<option value="'+i+'">第 '+(i*groupSize+1)+'–'+Math.min((i+1)*groupSize,count)+' 句</option>');
      const range=groups.length>1?'<label>释义范围 <select data-interpret-range>'+groups.join("")+'</select></label>':'';
      const guide=hasText?'<div class="zh-tools">'+range+button("AI 释义","interpret")+button("AI 背景知识","background")+'</div><section data-guide hidden aria-live="polite"></section>':'';
      draw((anthology?button("返回必背目录","recitations"):button("返回书架","home"))+title(l.title,[l.attribution,book.title].filter(Boolean).join(" · "))+pageControls+(hasText?'<div class="zh-tools">'+button("显示或隐藏拼音","pinyin")+button("调整字号","font")+button("逐句听读","sentences")+button("问语文老师","teacher")+button("示范朗读","speak")+'<label>语速 <select data-rate><option>0.8</option><option>1</option><option>0.72</option></select></label></div>':button("识别本页文字","extractPage"))+
        (l.pages?'<p class="meta">原页保留了教材的插图与注音。下方文字和拼音供辅助阅读。</p><details open><summary>教材原页 · '+(l.pages[0]===l.pages[1]?l.pages[0]:l.pages.join("–"))+'</summary>'+(pageBook?"":'<label>原书页码 <input data-page type="number" value="'+l.pages[0]+'" min="1" max="'+l.pageCount+'"></label>')+'<div data-original></div></details>':'')+
        '<article class="zh-text zh-passage">'+l.paragraphs.map((p,i)=>'<p><span>'+esc(p)+'</span> '+button("听这一段","para",i)+'</p>').join("")+'</article>'+
        guide+(book.unitIndex&&l.pages?button("字词默写","dictatePage",page||l.pages[0]):l.dictationCharacters?.[0]?.fromPage?'<details class="card"><summary>自选本页生字默写</summary><label>输入要练的本页汉字 <input data-chars maxlength="40"></label>'+button("开始生字默写","customDictation")+'</details>':(l.dictationCharacters?.length||l.cards.some(c=>c.text.length>1))?button("字词默写","dictateLesson"):"")+(l.cards.length||Object.keys(l.characters||{}).length?'<section class="card"><h2>本课字词</h2>'+Object.entries(l.characters||{}).map(([k,chars])=>'<p>'+({write:"会写字",recognize:"会认字"}[k])+'　'+chars.map(c=>button(c,"learnChar",c)).join("")+'</p>').join("")+'<div class="zh-cards">'+l.cards.map(c=>'<details><summary><ruby>'+esc(c.text)+'<rt>'+esc(c.pinyin)+'</rt></ruby></summary><p>'+esc(c.note)+'</p>'+button("听读音","pronounce",c.text)+button("收藏字词","favorite",c.text)+'</details>').join("")+'</div></section>':'')+(l.skills.length?button("练这一课","single",id,true):"")+(hasText?'<div class="zh-launch">'+["书写","拼音手写","朗读","背诵","背诵默写","阅读回应","句子表达","写作"].map(k=>button(k,"studio",k)).join(" ")+'</div>':""));if(l.pages){const n=page||l.pages[0];const input=root.querySelector("[data-page]");if(input)input.value=n;originalPage(n);}
      if(book.unitIndex&&l.pages){
        const link=button("本页所属单元","guidedPage",page||l.pages[0]);
        root.querySelector(".zh-title").insertAdjacentHTML("afterend",link);
      }
      await call("bookmark",{book:book.id,lesson:id,page:page||l.pages?.[0]||0});
    }
    function originalPage(n){
      const url="/api/chinese/page?"+new URLSearchParams({book:book.id,page:n});
      root.querySelector("[data-original]").innerHTML=[".pdf",".jpg",".jpeg",".png"].includes(lesson.extension)?'<img class="zh-page" src="'+esc(url)+'" alt="教材原书第 '+Number(n)+' 页">':[".wav",".mp3",".m4a",".ogg"].includes(lesson.extension)?'<audio controls src="'+esc(url)+'"></audio>':'<a href="'+esc(url)+'" target="_blank" rel="noopener">查看原文</a>';
    }
    const allLessons=()=>book.units.flatMap(u=>u.lessons.map(l=>l.id));
    async function studio(kind,work,game,source=lesson){
      draw('<div data-studio></div>');const render=["生字默写","背诵默写"].includes(kind)?chineseDictation:chineseStudio;
      render(root.querySelector("[data-studio]"),{call,book,lesson:source,kind,work,game,back:()=>readLesson(lesson.id)});
    }
    function guided(options={}){
      draw('<section data-guided></section>');
      const key=book.id+":"+book.revision;
      if(!dictationSettings.has(key))dictationSettings.set(key,{});
      return chineseUnitStudy(root.querySelector("[data-guided]"),{book,call,openPage:readLesson,home:loadHome,...options,draft:chineseDictationDraft(account,book),
        settings:dictationSettings.get(key),wordbook:showWordbook,repeat:terms=>practiceWords(book.id,"selected",terms)});
    }
    async function draft(choice){
      const r=await call("draft",{session:current.id,slot:current.cursor,version:current.version,choice});
      current=r.session;root.querySelector(".zh-status").textContent="选项已保存，可在其他设备继续。";
    }
    let inputToken;
    function renderSession(s, feedback=null) {
      current=s;inputToken=null;
      if(entry?.run && root.isConnected && StudyRun.subject(entry,s,feedback) && !feedback && s.question){
        draw(title("本次语文练习已结束","完整题单仍可在语文练习中继续。"));
        return;
      }
      if(feedback) {
        draw(title(feedback.correct?"答对了":"再看一看",s.title)+'<section class="card"><p>参考答案：'+esc(feedback.expected)+'</p><p>'+esc(feedback.explanation)+'</p><p>本题获得 '+feedback.points+' 积分</p>'+
          button(s.cursor===s.total?"查看本次完成情况":"下一题","next","",true)+'</section>');
        if(feedback.assessment)chineseAssessment.mount(root.querySelector("section.card"),call,{id:feedback.assessment,state:"queued"});
        return;
      }
      if(!s.question) {
        draw(title("本组已完成",s.title)+'<section class="card"><p>已保存全部 '+s.total+' 道题的学习记录。</p>'+
          (s.mode==="到期"||s.mode==="每日"?button("查看复习安排","due","",true)+" ":"")+button("查看语文报告","report")+" "+button("返回书架","home")+'</section>');
        return;
      }
      const q=s.question;
      order=Array.isArray(s.draft)?s.draft.slice():[];
      const answerUI=q.format==="fill"?'<label>填写答案 <input data-fill value="'+esc(s.draft||"")+'"></label>':["order","pairs"].includes(q.format)?'<div data-tokens>'+q.options.map((v,i)=>button(v,"token",i)).join(" ")+'</div><p data-order>'+order.map(i=>esc(q.options[i])).join(" ")+'</p>'+button("重新排序","resetOrder"):'<fieldset class="zh-choices"><legend>选择答案</legend>'+q.options.map((o,i)=>'<label><input name="answer" type="radio" value="'+i+'" '+(s.draft===i?"checked":"")+'>'+esc(o)+'</label>').join("")+'</fieldset>';
      draw(button("返回书架","home")+title(q.kind+"练习",s.title+" · 第 "+(s.cursor+1)+" / "+s.total+" 题")+
        '<section class="card"><h2>'+esc(q.prompt)+'</h2><div class="zh-tools" data-question-reader role="group" aria-label="语音辅助读题"></div>'+
        (q.pairs?'<ol>'+q.pairs.map(x=>'<li>'+esc(x)+'</li>').join("")+'</ol>':'')+
        (s.passage?'<article class="zh-text">'+s.passage.map(p=>'<p>'+esc(p)+'</p>').join("")+'</article>':'')+
        (q.format==="picture"?'<p class="zh-pictogram" aria-label="看图认字">'+esc(q.picture)+'</p>':'')+
        (s.game?'<p>'+esc(s.game)+' · <progress value="'+s.cursor+'" max="'+s.total+'"></progress></p>':'')+answerUI+(home.report.learning?button("给我提示","hint"):"")+
        button("提交答案","answer","",true)+'</section>');
      if(["order","pairs"].includes(q.format)){
        const tokens=[...root.querySelectorAll("[data-zh=token]")],target=root.querySelector("[data-order]");
        target.setAttribute("aria-label","按顺序放入词块");target.style.minHeight="3rem";target.style.borderBottom="2px dashed #90a895";target.textContent=order.map(i=>q.options[i]).join(" ")||"点选或拖入词块";
        tokens.forEach((b,i)=>{b.draggable=true;b.ondragstart=e=>e.dataTransfer.setData("text/plain",String(i));});target.ondragover=e=>e.preventDefault();
        target.ondrop=e=>{e.preventDefault();const v=e.dataTransfer.getData("text/plain");if(/^\d+$/.test(v))tokens[+v]?.click();};
      }
      chineseQuestionReader(root.querySelector("[data-question-reader]"),s,account);
      if(home.report.learning)chineseAssessment.mediaAnswer(root.querySelector(".zh-status").previousElementSibling,call,s,async (text,token)=>{
        inputToken=token;
        const normalize=v=>v.trim().replace(/[\s。.!！]+$/gu,"");
        if(q.format==="fill"){
          const field=root.querySelector("[data-fill]");field.value=text.trim();await draft(field.value);return true;
        }
        if(["order","pairs"].includes(q.format)){
          const words=text.trim().split(/[、，,；;\s]+/u).filter(Boolean);
          const indexes=words.map(w=>q.options.indexOf(w));
          if(indexes.length!==q.options.length||indexes.includes(-1)||new Set(indexes).size!==indexes.length)return false;
          order=indexes;await draft(order);root.querySelector("[data-order]").textContent=order.map((n,i)=>(q.pairs?.[i]?q.pairs[i]+"—":"")+q.options[n]).join("　");return true;
        }
        let index=q.options.findIndex(v=>normalize(v)===normalize(text));
        const letter=normalize(text).match(/^(?:选项?|答案是)?\s*([A-Z])$/iu);
        if(index<0&&letter)index=letter[1].toUpperCase().charCodeAt(0)-65;
        if(index<0||index>=q.options.length)return false;
        root.querySelectorAll('input[name="answer"]')[index].checked=true;await draft(index);return true;
      });
      if(s.mode==="游戏")pulse=setInterval(()=>{if(!root.isConnected){clearInterval(pulse);return;}call("gamePulse",{session:s.id}).catch(showError);},12000);
      if(s.draft!==null)root.querySelector(".zh-status").textContent="已恢复选项，可继续作答。";
    }
    async function start(scope) {
      const signature=JSON.stringify([book.id,book.revision,scope]);
      if(startRequest?.signature!==signature) {
        const token=Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16)).join("-");
        startRequest={signature,token:entry?.run&&StudyRun.matches(entry)?entry.run:token};
      }
      const s=await call("start",{book:book.id,revision:book.revision,request:startRequest.token,...scope});
      startRequest=null;renderSession(s);
    }
    const levels=["需要复习","初步认识","正在巩固","基本掌握","熟练掌握","熟练掌握"];
    function reviewCount(){
      const cap=home.report.learning.settings.count;
      return Math.min(cap,Math.max(1,globalThis.StudyPlan?.takeCount("chinese")||cap));
    }
    function showReviews(){
      const r=home.report.learning.reviews;
      const sections=home.books.map(b=>{
        const n=r.skills[b.id]||0,w=r.words[b.id]||0;
        if(!n&&!w)return "";
        return '<section class="card"><h2>'+esc(b.title)+'</h2><div class="zh-tools">'+
          (n?button("复习知识点 · "+n+" 项","dueSkills",b.id,true):"")+
          (w?button("听写到期字词 · "+w+" 个","dueWords",b.id,!n):"")+'</div></section>';
      }).join("");
      draw(button("返回书架","home")+title("智能复习",r.total?"当前可复习 "+r.total+" 项，按教材分组":"当前学习范围没有到期内容。")+
        sections+'<section class="card"><h2>生字词本</h2><p>已练 '+r.wordCount+' 个字词 · 待订正 '+r.wrong+' 个 · 已掌握 '+r.mastered+' 个</p>'+
        button("查看生字词本","wordbook")+'</section>');
    }
    let wordList=[];
    async function showWordbook(){
      const {items,day}=await call("wordbook");
      wordList=items;
      const now=items.filter(x=>x.due<=day),wrong=items.filter(x=>x.wrong);
      const filters=[["全部",items],["今日到期",now],["待订正",wrong],["已掌握",items.filter(x=>x.stage>=3)]];
      draw(button("返回书架","home")+title("生字词本","按教材记录已核对的听写。跳过或待复核的字词不计入。")+
        '<section class="card"><div class="zh-tools">'+home.books.filter(b=>items.some(x=>x.book===b.id)).map(b=>{
          const due=now.filter(x=>x.book===b.id).length,bad=wrong.filter(x=>x.book===b.id).length;
          return due||bad?'<div class="zh-word-group"><strong>'+esc(b.title)+'</strong><div class="zh-tools">'+
            (due?button("复习到期字词 · "+due,"dueWords",b.id,true):"")+(bad?button("只练错词 · "+bad,"wrongWords",b.id,!due):"")+'</div></div>':"";
        }).join("")+'</div><p class="meta">到期后独立写对，才会进入下一阶段。复习间隔为 1、3、7、14、30 天。当天订正后，次日再练。</p>'+
        (items.length?'<div class="zh-tools"><label>查看 <select data-word-filter>'+filters.map(([name,results],i)=>'<option value="'+i+'">'+name+'（'+results.length+'）</option>').join("")+'</select></label>'+
        '<label>查找 <input type="search" data-word-search placeholder="输入字词"></label></div><div data-word-list></div>':
        '<p>还没有已核对的字词。先到课文或单元里做一次字词默写吧。</p>')+'</section>');
      if(!items.length)return;
      const selector=root.querySelector("[data-word-filter]"),search=root.querySelector("[data-word-search]"),list=root.querySelector("[data-word-list]");
      const titles=new Map(home.books.map(b=>[b.id,b.title]));
      const ids=new Map(items.map((x,i)=>[x,i]));
      function render(limit=30){
        const results=filters[Number(selector.value)][1].filter(x=>x.text.includes(search.value.trim()));
        list.innerHTML=results.slice(0,limit).map(x=>'<div class="zh-row zh-term"><div><strong>'+esc(x.text)+'</strong> · '+levels[x.stage]+
          (x.wrong?" · 待订正":"")+'<p class="meta">'+esc(titles.get(x.book))+' · 写对 '+x.correct+' / '+x.attempts+' 次 · '+
          (x.due<=day?"已到期":"下次复习 "+esc(x.due))+'</p></div>'+button("再听写","singleWord",ids.get(x))+'</div>').join("")||'<p>没有符合条件的字词。</p>';
        if(results.length>limit){
          const next=document.createElement("button");next.className="outline";next.textContent="查看更多";
          next.onclick=()=>render(limit+30);list.append(next);
        }
      }
      selector.onchange=search.oninput=()=>render();render();
    }
    async function practiceWords(bookId,filter,selectedTerms=[]){
      const {items,day}=await call("wordbook");
      const terms=items.filter(x=>x.book===bookId&&(filter==="due"?x.due<=day:filter==="wrong"?x.wrong:selectedTerms.includes(x.text)));
      book=home.books.find(b=>b.id===bookId);
      if(!book||!terms.length)throw Error("这组字词已不在当前范围，请刷新生字词本。");
      const limit=Math.min(20,filter==="due"?reviewCount():terms.length);
      return guided({retry:{items:terms,limit,title:filter==="due"?"到期复习":filter==="wrong"?"只练错词":"再次听写"}});
    }
    async function showReport() {
      const r=await call("report");
      draw(button("返回书架","home")+title("语文学习报告","近七天 · 北京时间")+
        '<section class="card"><h2>练习记录</h2><p>'+totals(r)+'</p>'+r.days.map(d=>'<p>'+esc(d.day)+'　'+totals(d)+'</p>').join("")+'</section>'+
        '<section class="card"><h2>待巩固的知识点</h2>'+(r.mistakes.length?r.mistakes.map((m,i)=>'<div class="zh-row"><span>'+esc([m.unit,m.lesson,m.skill].filter(Boolean).join(" · "))+'</span>'+(m.available?button("重练","review",i)+(r.learning?button("练同类题","variant",i)+button("换一种练法","relearn",i):""):"当前教材范围不可用")+'</div>').join(""):'<p>目前没有待巩固的教材错题。</p>')+'</section>');
      if(r.assessments?.length){
        const section=document.createElement("details");section.className="card";
        const heading=document.createElement("summary");heading.textContent="最近作答的 AI 评价";section.append(heading);
        section.ontoggle=()=>{if(!section.open||section.children.length>1)return;
          for(const v of r.assessments){const entry=document.createElement("details"),label=document.createElement("summary");label.textContent=v.title+" · "+(v.result||"查看评价");entry.append(label);section.append(entry);
            entry.ontoggle=()=>{if(entry.open&&entry.children.length===1)chineseAssessment.mount(entry,call,v);};}
        };root.querySelector(".zh-status").before(section);
      }
      home.report=r;if(!r.learning)return;
      const l=r.learning,records=r.works, byKind=new Map();
      for(const s of l.mastery){const a=byKind.get(s.kind)||[0,0,new Set()];a[0]+=s.correct;a[1]+=s.attempts;a[2].add(s.skill);byKind.set(s.kind,a);}
      const graph=(label,n,d)=>'<div class="zh-row"><span>'+esc(label)+'</span><progress aria-label="'+esc(label)+'" value="'+n+'" max="'+Math.max(1,d)+'"></progress><span>'+n+' / '+d+'</span></div>';
      const metrics='<section class="card"><h2>我的语文成长</h2><p>今天有学习记录的分钟数 '+l.activeMinutes+' · 到期知识点 '+l.due+' · 作品 '+records.length+' 份</p>'+
        [...byKind].map(([k,[c,n,skills]])=>graph(k+" · "+skills.size+" 个知识点",c,n)+(skills.size<3?"<small>样本尚少</small>":"")).join("")+
        '<h3>教材进度</h3>'+(l.progress?.units||[]).map(u=>graph(u.book+" · "+u.title,u.done,u.total)).join("")+
        '<h3>生字词本</h3><p>已练 '+l.reviews.wordCount+' 个 · 待订正 '+l.reviews.wrong+' 个 · 已掌握 '+l.reviews.mastered+' 个</p>'+button("查看生字词本","wordbook")+
        '<h3>知识点复习</h3>'+button("查看复习安排","due")+l.mastery.map(m=>'<p>'+esc(m.skill)+' · '+levels[m.stage]+' · '+m.due+'</p>').join("")+
        '<h3>我的字词收藏</h3>'+l.saved.map((w,i)=>button(w.word,"saved",i)).join(" ")+
        '<h3>成长徽章</h3>'+l.badges.map(b=>'<p>'+esc(b.name)+' · '+esc(b.day)+'</p>').join("")+'</section>';
      root.querySelector(".zh-status").insertAdjacentHTML("beforebegin",metrics);
      if(l.progress?.skillDays){const charts=document.createElement("div");charts.className="zh-charts";root.querySelector(".zh-status").before(charts);chineseCharts(charts,r);}
    }
    async function run(fn) {
      if (busy) return;
      busy=true;root.inert=true;
      try { await fn(); } catch(e) {showError(e);}
      finally {busy=false;root.inert=false;}
    }
    root.onchange=e=>{
      const el=e.target;
      if(el.matches("[data-interpret-range]"))root.querySelector('[data-zh="interpret"]').click();
      if(el.matches("[data-source-page]"))run(()=>readLesson(el.value));
      if(el.matches("[data-fill]")&&el.value.trim())pendingDraft=draft(el.value).catch(showError);
      if(el.matches("[data-page]")){const n=Number(el.value);originalPage(n);if(n>=lesson.pages[0]&&n<=lesson.pages[1])call("bookmark",{book:book.id,lesson:lesson.id,page:n}).catch(showError);}
      if(el.matches("[data-filter-grade],[data-filter-term]")){
        filterShelf();
      }
      if(el.matches("[data-book]")&&el.value)run(async()=>{await call("selectBook",{book:el.value});await loadHome();});
      if(el.matches("[data-lesson]")) {if(el.checked)selected.add(el.value);else selected.delete(el.value);}
      if(el.name==="answer") run(async()=>{
        const r=await call("draft",{session:current.id,slot:current.cursor,version:current.version,choice:Number(el.value)});
        current=r.session;root.querySelector(".zh-status").textContent="选项已保存，可在其他设备继续。";
      });
    };
    root.onclick=e=>{
      const b=e.target.closest("[data-zh]");
      if(!b)return;
      const {zh,key}=b.dataset;
      if(["para","speak","pronounce"].includes(zh))root.querySelectorAll(".zh-speaking").forEach(p=>p.classList.remove("zh-speaking"));
      if(zh==="nextInterpret"){
        const select=root.querySelector("[data-interpret-range]");
        if(select&&select.selectedIndex+1<select.length){select.selectedIndex++;root.querySelector('[data-zh="interpret"]').click();}
        return;
      }
      if(zh==="interpret"||zh==="background"){
        const panel=root.querySelector("[data-guide]"),controls=b.parentElement;
        panel.hidden=false;panel.textContent="正在本机阅读原文…";controls.inert=true;
        const select=controls.querySelector("[data-interpret-range]");
        const group=Number(select?.value||0);
        call(zh,{book:book.id,lesson:lesson.id,revision:book.revision,...(zh==="interpret"?{group}:{})}).then(r=>{
          if(!r.entries){panel.textContent=r.source+"\n"+r.text;return;}
          panel.innerHTML='<strong>'+esc(r.source)+'</strong>'+r.entries.map(e=>'<p data-explained><b>第 '+Number(e.number)+' 句</b>　原文「'+esc(e.quote)+'」<br>'+esc(e.explanation)+'</p>').join("")+
            (select&&group+1<select.length?button("下一组释义","nextInterpret"):"");
        }).catch(e=>{panel.textContent=e.message;}).finally(()=>{controls.inert=false;});
        return;
      }
      run(async()=>{
        if(zh==="guided")return guided();
        if(zh==="dictation")return guided({dictationHome:true});
        if(zh==="resumeDictation"){
          book=home.books.find(b=>b.id===key);
          if(!book)throw Error("当前学习范围中没有该教材。");
          return guided({resumeDirect:true});
        }
        if(zh==="dictatePage")return guided({page:Number(key),direct:true});
        if(zh==="dictateLesson")return guided({lessonOnly:lesson});
        if(zh==="guidedPage")return guided({page:Number(key)});
        if(zh==="home") return entry?.run&&StudyRun.matches(entry)?go("overview"):loadHome();
        if(zh==="shelf"){root.querySelector("[data-shelf] h2").focus();return;}
        if(zh==="autoBook"||zh==="pinBook"){await call("selectBook",{book:zh==="autoBook"?null:book.id});return loadHome();}
        if(zh==="bookmark"){book=home.books.find(b=>b.id===home.bookmark.book);return readLesson(home.bookmark.lesson,home.bookmark.page);}
        if(zh==="unit"){const ids=new Set(book.units.find(u=>u.id===key).lessons.map(l=>l.id));for(const el of root.querySelectorAll("[data-lesson]"))if(ids.has(el.value)){el.checked=true;selected.add(el.value);}return;}
        if(["all","none","mid","final"].includes(zh)){const units=book.units.filter(u=>u.title!=="附录"),subset=zh==="mid"?units.slice(0,Math.ceil(units.length/2)):units;const ids=new Set(subset.flatMap(u=>u.lessons.map(l=>l.id)));for(const el of root.querySelectorAll("[data-lesson]")){el.checked=zh==="all"||(["mid","final"].includes(zh)&&ids.has(el.value));if(el.checked)selected.add(el.value);else selected.delete(el.value);}return;}
        if(zh==="hint"){root.querySelector(".zh-status").textContent=(await call("hint",{session:current.id})).hint;return;}

        if(zh==="token"||zh==="resetOrder"){
          if(zh==="resetOrder")order=[];else if(!order.includes(+key))order.push(+key);
          root.querySelector("[data-order]").textContent=order.map((i,n)=>(current.question.pairs?.[n]?current.question.pairs[n]+"—":"")+current.question.options[i]).join("　");
          if(order.length===current.question.options.length)await draft(order);return;
        }
        if(zh==="due"){await loadHome();return showReviews();}
        if(zh==="wordbook")return showWordbook();
        if(zh==="singleWord"){const w=wordList[+key];return practiceWords(w.book,"selected",[w.text]);}
        if(zh==="dueWords"||zh==="wrongWords")return practiceWords(key,zh==="dueWords"?"due":"wrong");
        if(zh==="dueSkills"){
          book=home.books.find(b=>b.id===key);
          return start({lessons:allLessons(),mode:"到期",kind:"综合",count:reviewCount()});
        }
        if(zh==="daily"||zh==="extra")return start({lessons:allLessons(),mode:zh==="daily"?"每日":"乱序",kind:home.report.learning.settings.goal,
          count:zh==="daily"?home.report.learning.settings.count:home.daily.total});
        if(zh==="extractPage"){
          const s=await call("pageText",{book:book.id,lesson:lesson.id,revision:book.revision});
          if(!s.text)throw Error("这页未识别到文字，可继续翻阅原页。");
          return readLesson(lesson.id);
        }
        if(zh==="recitations"){
          book=home.books.find(b=>b.id==="primary-recitations");
          draw(button("返回书架","home")+title("小学必背诗文","一至六年级 · 课标推荐古诗与文言文补充选读")+
            '<p><a href="https://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220420582344386456.pdf#page=65" target="_blank" rel="noopener">课标附录 1</a> · <a href="https://www.pep.com.cn/xw/zt/hd/zjywjytbskjc/201905/t20190517_1938342.html" target="_blank" rel="noopener">人教社文言文选编说明</a></p>'+
            book.units.map((u,i)=>'<details class="card" '+(i===0?'open':'')+'><summary>'+esc(u.title)+'</summary><div class="zh-launch">'+u.lessons.map(l=>button(l.title,"read",l.id)).join("")+'</div></details>').join(""));return;
        }
        if(zh==="readingShelf"){const shelf=home.books.filter(b=>b.skills?.some(s=>s.includes("阅读")||s.includes("证据")));
          draw(button("返回书架","home")+title("分级阅读")+(shelf.length?shelf.map(b=>'<section class="card"><h2>'+esc(b.title)+'</h2><p>'+b.grade+' 年级</p>'+b.units.flatMap(u=>u.lessons.map(l=>button(l.title,"fromShelf",b.id+"/"+l.id))).join(" ")+'</section>').join(""):'<p>家长可导入带阅读题的教材。</p>'));return;}
        if(zh==="fromShelf"){const [bid,id]=key.split("/");book=home.books.find(b=>b.id===bid);return readLesson(id);}
        if(zh==="special"||zh==="games"){
          const candidates=home.books.filter(b=>b.grade===(book?.grade||home.match.grade)&&b.skills.length&&b.id!=="primary-recitations");
          const practice=candidates.find(b=>b.id==="yuwen-workshop-g1")||candidates.find(b=>b.id===book?.id)||candidates[0];
          const heading=zh==="special"?"专项与拓展":"趣味语文";
          if(!practice){draw(button("返回书架","home")+title(heading,"当前教材年级暂无相应练习，可在「我的教材」手动换书。"));return;}
          book=practice;
          if(zh==="special"){draw(button("返回书架","home")+title(heading,book.title)+'<section class="card" data-units></section>');drawUnits();return;}
          draw(button("返回书架","home")+title(heading,book.title)+Object.keys(home.report.learning.games).map(g=>button(g,"game",g)).join(" "));return;
        }
        if(zh==="game"){
          if(["书写","写作"].includes(home.report.learning.games[key])){const lid=allLessons()[key==="故事创造家"?allLessons().length-1:0];lesson=await call("lesson",{book:book.id,lesson:lid});await call("studioGame",{game:key});return studio(home.report.learning.games[key],null,key);}
          return start({lessons:allLessons(),mode:"游戏",game:key,count:6});}
        if(zh==="customDictation"){
          const chars=Array.from(new Set(root.querySelector("[data-chars]").value.replace(/[\s，、,]/gu,"")));
          const picked=chars.map(c=>lesson.dictationCharacters.find(item=>item.char===c));
          if(!picked.length||picked.some(item=>!item))throw Error("请输入本页正文中出现的汉字。");
          return guided({lessonOnly:{...lesson,sourceChars:chars}});
        }
        if(zh==="learnChar"){lesson.focusChar=key;return studio("书写");}
        if(zh==="studio"){delete lesson.focusChar;return studio(key);}
        if(zh==="teacher"){
          draw(button("返回课文","read",lesson.id)+title("语文老师",lesson.title)+'<section class="card zh-form"><label>想问什么？<textarea maxlength="1000" data-ask rows="3"></textarea></label>'+button("提问","ask","",true)+button("分步骤提示","ask","请给我两个步骤，帮助我理解这一课。")+button("阅读一个新故事","ask","请讲一个与本课主题有关的适龄小故事，并给我一个阅读问题。")+'<p data-reply aria-live="polite"></p></section>');return;
        }
        if(zh==="ask"){const question=key||root.querySelector("[data-ask]").value.trim();if(!question)throw Error("请先写下你的问题。");
          const reply=root.querySelector("[data-reply]");reply.textContent="本机老师正在阅读…";const r=await call("coach",{book:book.id,lesson:lesson.id,question});reply.textContent=r.source+" · "+r.text;return;}
        if(zh==="unitReader"||zh==="sentences"||zh==="speak"){
          const rate=Number(root.querySelector("[data-rate]")?.value||0.85);
          const unit=zh==="unitReader"?await call("unitReader",{book:book.id,revision:book.revision,unit:key}):null;
          draw((unit?button("返回书架","home"):button("返回课文","read",lesson.id))+title(unit?"单元连读":"逐句听读",unit?.title||lesson.title)+'<section class="card" data-reader></section>');
          chineseReader(root.querySelector("[data-reader]"),unit?.lessons||[lesson],{rate,autoplay:zh==="speak"});return;
        }
        if(zh==="favorite"){await call("saveWord",{book:book.id,lesson:lesson.id,word:key,saved:true});root.querySelector(".zh-status").textContent="已加入我的字词收藏。";return;}
        if(zh==="pronounce")return chineseMedia.speak(key);
        if(zh==="para"){
          const paragraph=b.closest("p");paragraph.classList.add("zh-speaking");
          chineseMedia.speak(lesson.paragraphs[Number(key)],Number(root.querySelector("[data-rate]").value),err=>{
            paragraph.classList.remove("zh-speaking");if(err)showError(Error("此设备未能播放当前语音。"));
          });return;
        }
        if(zh==="font"){b.setAttribute("aria-pressed",root.querySelector(".zh-passage").classList.toggle("zh-large"));return;}
        if(zh==="pinyin"){const a=root.querySelector(".zh-passage");b.setAttribute("aria-pressed",a.classList.toggle("zh-annotated"));a.querySelectorAll("p>span").forEach((s,i)=>{const arr=lesson.annotation?.[i];if(!arr||!a.classList.contains("zh-annotated"))s.textContent=lesson.paragraphs[i];else s.innerHTML=arr.map(([c,p])=>p?'<ruby>'+esc(c)+'<rt>'+esc(p)+'</rt></ruby>':esc(c)).join("");});return;}
        if(zh==="works"){const r=await call("workList");draw(button("返回书架","home")+title("我的作品集")+(r.works.length?r.works.map(w=>'<div class="zh-row"><span>'+esc(w.title)+' · '+esc(w.stage)+'</span>'+button("打开作品","work",w.id)+'</div>').join(""):'<p>从一篇课文进入写作、书写或朗读，保存后就会出现在这里。</p>'));return;}
        if(zh==="work"){const w=await call("workRead",{id:+key});book=home.books.find(b=>b.id===w.book);if(!book)throw Error("当前学习范围中没有该教材。");if(w.kind==="课内字词默写")return guided({work:w});lesson=await call("lesson",{book:book.id,lesson:w.lesson,work:w.id});return studio(w.kind,w);}

        if(zh==="report") return showReport();
        if(zh==="saved"){const w=home.report.learning.saved[+key];book=home.books.find(b=>b.id===w.book);if(!book)throw Error("教材不可用");return readLesson(w.lesson);}
        if(zh==="read") return readLesson(key);
        if(zh==="single") return start({lessons:[key]});
        if(zh==="start") return start({lessons:[...selected],kind:root.querySelector("[data-kind]").value,skill:root.querySelector("[data-skill]").value,mode:root.querySelector("[data-mode]").value,difficulty:root.querySelector("[data-level]").value,reserve:!!root.querySelector("[data-reserve]")?.checked,count:Number(root.querySelector("[data-count]").value)});
        if(zh==="variant"){const m=home.report.mistakes[+key];book=home.books.find(b=>b.id===m.book);return start({lessons:allLessons(),variantOf:m.question,count:3,mode:"乱序"});}
        if(zh==="relearn"){const m=home.report.mistakes[+key];book=home.books.find(b=>b.id===m.book);await readLesson(m.lessonId);root.querySelector(".zh-status").textContent="先读课文和字词卡，再试试朗读或书写。";return;}
        if(zh==="review") {
          const m=home.report.mistakes[Number(key)];
          book=home.books.find(b=>b.id===m.book);
          if(!book)throw Error("教材已撤回。");
          return start({review:m.question});
        }
        if(zh==="resume") return renderSession(await call("resume",{session:key}));
        if(zh==="next") return renderSession(current);
        if(zh==="answer") {
          if(pendingDraft){await pendingDraft;pendingDraft=null;}
          if(["order","pairs"].includes(current.question.format)&&order.length!==current.question.options.length)throw Error("请把词块排完整。");
          if(current.question.format==="fill"&&root.querySelector("[data-fill]").value.trim()!==current.draft)await draft(root.querySelector("[data-fill]").value);
          if(current.draft===null)throw Error("请先选择答案。");
          const r=await call("answer",{session:current.id,version:current.version,slot:current.cursor,choice:current.draft,inputToken});
          renderSession(r.session,r.feedback);
          synchronize();
        }
      });
    };
    draw(title("语文练习")+"<p>正在读取教材…</p>");
    run(async()=>{
      await loadHome();
      if(entry?.run){
        if(!root.isConnected||!StudyRun.matches(entry))return;
        if(!book||(entry.book&&entry.book!==book.id))return StudyRun.unavailable("教材范围已变化");
        if(entry.sid)return renderSession(await call("resume",{session:entry.sid}));
        if(entry.mode==="due")return start({lessons:allLessons(),mode:"到期",kind:"综合",count:entry.count});
        if(!home.daily?.total||home.daily.complete)return StudyRun.unavailable("今日题单已经更新");
        return start({lessons:allLessons(),mode:"每日",kind:home.report.learning.settings.goal,count:home.report.learning.settings.count});
      }
      if(entry?.session)return renderSession(await call("resume",{session:entry.session}));if(entry==="review")return showReviews();if(sessionStorage.getItem("zh-open-games")==="yes"){sessionStorage.removeItem("zh-open-games");queueMicrotask(()=>setTimeout(()=>root.querySelector('[data-zh="games"]')?.click(),0));}});
  }
  return {open};
})();
