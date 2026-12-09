"use strict";
const chinesePractice = (() => {
  const esc = value => escapeHtml(value);
  const button = (label, act, value="", primary=false) =>
    '<button type="button" class="'+(primary?"primary":"outline")+'" data-zh="'+act+'" data-key="'+esc(value)+'">'+esc(label)+'</button>';
  async function request(account, action, values={}) {
    const r = await fetch("/api/chinese",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...values,owner:account,action})});
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "读取失败，请重新进入语文练习。");
    return data;
  }
  function totals(r) {
    return "完成 "+r.done+" 题 · 答对 "+r.correct+" 题 · 获得 "+r.points+" 积分";
  }
  function summary(mistakes) {
    const box=document.createElement("section");
    box.className="card sectiongap";
    box.innerHTML="<h2>"+(mistakes?"语文教材错题":"语文教材 · 近七天")+'</h2><p role="status">正在读取…</p>'+navbutton("进入语文练习","chinese");
    main.append(box);
    request(owner,"report").then(r=>{
      box.querySelector("p").textContent=mistakes?(r.mistakes.length?"待巩固："+r.mistakes.map(m=>m.skill).join("、"):"目前没有待巩固的教材错题。"):totals(r);
    }).catch(e=>{box.querySelector("p").textContent=e.message;});
  }
  function open() {
    if (main.querySelector(".zh-study")?.dataset.owner===owner) return;
    const account=owner, root=document.createElement("div");
    root.className="zh-study";root.dataset.owner=account;
    main.replaceChildren(root);
    let home, book, current, selected=new Set(), busy=false, startRequest;
    const call=(action,data)=>request(account,action,data);
    const title=(name,below="")=>'<div class="zh-title"><div><h1>'+esc(name)+'</h1>'+(below?'<p>'+esc(below)+'</p>':'')+'</div></div>';
    function draw(html) {
      root.innerHTML=html+'<p class="zh-status" role="status" aria-live="polite"></p>';
    }
    function showError(e) {
      const status=root.querySelector(".zh-status");
      if (status) {
        status.textContent=e.message+" ";
        status.insertAdjacentHTML("beforeend",current?button("恢复题单","resume",current.id):button("重新读取","home"));
      }
    }
    async function loadHome() {
      current=null;
      home=await call("home");
      const saved=home.books.find(b=>b.id===book?.id);
      book=saved || home.books.find(b=>b.grade===grade) || home.books[0];
      selected.clear();
      draw(title("语文练习","一年级起 · 教材同步学习")+
        (home.active.length?'<section class="zh-continue"><div><h2>继续上次学习</h2><p>'+esc(home.active[0].title)+' · 已完成 '+home.active[0].cursor+' / '+home.active[0].total+' 题</p></div>'+button("继续练习","resume",home.active[0].id,true)+'</section>':"")+
        '<div class="zh-columns"><section class="card"><h2>我的教材</h2>'+
        (book?'<label>选择教材 <select data-book>'+home.books.map(b=>'<option value="'+esc(b.id)+'" '+(b.id===book.id?"selected":"")+'>'+esc(b.title+" · "+b.grade+"年级"+b.term)+'</option>').join("")+'</select></label><div data-units></div>':'<p>书架还是空的。请家长在管理后台导入并发布原创教材。</p>')+
        '</section><section class="card"><h2>近七天学习</h2><p>'+totals(home.report)+'</p>'+button("查看语文报告","report")+
        (home.active.length>1?'<h3>其他未完成练习</h3>'+home.active.slice(1).map(s=>button(s.title+" · "+s.cursor+"/"+s.total,"resume",s.id)).join(" "):"")+'</section></div>');
      if(book) drawUnits();
    }
    function drawUnits() {
      selected.clear();startRequest=null;
      root.querySelector("[data-units]").innerHTML='<p class="meta">'+esc(book.author)+' · 家庭原创</p>'+
        book.units.map(u=>'<fieldset class="zh-unit"><legend>'+esc(u.title)+'</legend>'+u.lessons.map(l=>
          '<div class="zh-row"><label><input type="checkbox" value="'+esc(l.id)+'" data-lesson> '+esc(l.title)+'</label>'+button("读课文","read",l.id)+'</div>').join("")+'</fieldset>').join("")+
        '<div class="zh-options"><label>练习类型 <select data-kind>'+["综合","识字","拼音","词语"].map(k=>'<option>'+k+'</option>').join("")+'</select></label><label>最多题数 <input type="number" min="1" max="80" value="12" data-count></label></div>'+
        button("练所选课文","start","",true);
    }
    async function readLesson(id) {
      const l=await call("lesson",{book:book.id,lesson:id});
      draw(button("返回书架","home")+title(l.title,book.title)+'<article class="zh-text">'+l.paragraphs.map(p=>'<p>'+esc(p)+'</p>').join("")+'</article>'+
        '<section class="card"><h2>本课字词</h2><div class="zh-cards">'+l.cards.map(c=>'<details><summary><ruby>'+esc(c.text)+'<rt>'+esc(c.pinyin)+'</rt></ruby></summary><p>'+esc(c.note)+'</p></details>').join("")+'</div></section>'+button("练这一课","single",id,true));
    }
    function renderSession(s, feedback=null) {
      current=s;
      if(feedback) {
        draw(title(feedback.correct?"答对了":"再看一看",s.title)+'<section class="card"><p>参考答案：'+esc(feedback.expected)+'</p><p>'+esc(feedback.explanation)+'</p><p>本题获得 '+feedback.points+' 积分</p>'+
          button(s.cursor===s.total?"查看本次完成情况":"下一题","next","",true)+'</section>');
        return;
      }
      if(!s.question) {
        draw(title("本组已完成",s.title)+'<section class="card"><p>已保存全部 '+s.total+' 道题的学习记录。</p>'+button("查看语文报告","report","",true)+" "+button("返回书架","home")+'</section>');
        return;
      }
      const q=s.question;
      draw(button("返回书架","home")+title(q.kind+"练习",s.title+" · 第 "+(s.cursor+1)+" / "+s.total+" 题")+
        '<section class="card"><h2>'+esc(q.prompt)+'</h2><fieldset class="zh-choices"><legend>选择答案</legend>'+
        q.options.map((o,i)=>'<label><input name="answer" type="radio" value="'+i+'" '+(s.draft===i?"checked":"")+'>'+esc(o)+'</label>').join("")+'</fieldset>'+
        button("提交答案","answer","",true)+'</section>');
      if(s.draft!==null)root.querySelector(".zh-status").textContent="已恢复选项，可继续作答。";
    }
    async function start(scope) {
      const signature=JSON.stringify(scope);
      if(startRequest?.signature!==signature) {
        const token=Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16)).join("-");
        startRequest={signature,token};
      }
      const s=await call("start",{book:book.id,revision:book.revision,request:startRequest.token,...scope});
      startRequest=null;renderSession(s);
    }
    async function showReport() {
      const r=await call("report");
      draw(button("返回书架","home")+title("语文学习报告","近七天 · 北京时间")+
        '<section class="card"><h2>练习记录</h2><p>'+totals(r)+'</p>'+r.days.map(d=>'<p>'+esc(d.day)+'　'+totals(d)+'</p>').join("")+'</section>'+
        '<section class="card"><h2>待巩固的知识点</h2>'+(r.mistakes.length?r.mistakes.map((m,i)=>'<div class="zh-row"><span>'+esc(m.skill)+'</span>'+(m.available?button("重练","review",i):"教材已撤回")+'</div>').join(""):'<p>目前没有待巩固的教材错题。</p>')+'</section>');
      home.report=r;
    }
    async function run(fn) {
      if (busy) return;
      busy=true;root.inert=true;
      try { await fn(); } catch(e) {showError(e);}
      finally {busy=false;root.inert=false;}
    }
    root.onchange=e=>{
      const el=e.target;
      if(el.matches("[data-book]")) {book=home.books.find(b=>b.id===el.value);drawUnits();}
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
      run(async()=>{
        if(zh==="home") return loadHome();
        if(zh==="report") return showReport();
        if(zh==="read") return readLesson(key);
        if(zh==="single") return start({lessons:[key]});
        if(zh==="start") return start({lessons:[...selected],kind:root.querySelector("[data-kind]").value,count:Number(root.querySelector("[data-count]").value)});
        if(zh==="review") {
          const m=home.report.mistakes[Number(key)];
          book=home.books.find(b=>b.id===m.book);
          if(!book)throw Error("教材已撤回。");
          return start({review:m.question});
        }
        if(zh==="resume") return renderSession(await call("resume",{session:key}));
        if(zh==="next") return renderSession(current);
        if(zh==="answer") {
          if(current.draft===null)throw Error("请先选择答案。");
          const r=await call("answer",{session:current.id,version:current.version,slot:current.cursor,choice:current.draft});
          renderSession(r.session,r.feedback);
          synchronize();
        }
      });
    };
    draw(title("语文练习")+"<p>正在读取教材…</p>");
    run(loadHome);
  }
  return {open,summary};
})();
