"use strict";

const solutionCards = (() => {
  const safe = x => escapeHtml(String(x ?? ""));
  const paths = {
    headphones:'<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="12" width="5" height="8" rx="2"/><rect x="16" y="12" width="5" height="8" rx="2"/>',
    speaker:'<path d="M3 9h4l5-4v14l-5-4H3z"/><path class="sound-wave" d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
    pause:'<path stroke-width="3.5" d="M8 5v14M16 5v14"/>',
    play:'<path fill="currentColor" d="m7 4 12 8-12 8z"/>',
    ask:'<path d="M20 14a3 3 0 0 1-3 3H9l-5 4v-5a3 3 0 0 1-1-2V7a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3z"/><path d="M9 8a2 2 0 1 1 3 2c-1 .5-1.5 1-1.5 2m0 2h.01"/>',
    again:'<path d="M4 10a8 8 0 1 1 .5 6M4 4v6h6"/>',
    send:'<path d="m3 10 18-7-7 18-3-8zM11 13l10-10"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
    zoom:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6m-3-3v6"/>'
  };
  function icon(name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+paths[name]+'</svg>';
  }
  function labelButton(button,name,label=button.textContent,caption="") {
    button.classList.add("lesson-icon");
    button.title=label;
    button.setAttribute("aria-label",label);
    button.innerHTML=icon(name);
    if(caption)button.dataset.touchLabel=caption;
  }
  let speaker = null;
  function stop() {
    narration.stop("solution");
  }
  function spoken(text) {
    const signs = {"×":"乘以","÷":"除以","＋":"加","+":"加","－":"减","−":"减","-":"减","＝":"等于","=":"等于","＜":"小于","<":"小于",">":"大于","＞":"大于","≤":"小于等于","≥":"大于等于"};
    return text.replace(/(\d+):(\d{2})/g,"$1点$2分").replace(/(\d+(?:\.\d+)?)\s*[%％]/g,"百分之$1")
      .replace(/(\d+)\s*\/\s*(\d+)/g,"$2分之$1").replace(/cm[²2]/gi,"平方厘米")
      .replace(/[×÷＋+－−＝=＜＞<>≤≥-]/g,x=>signs[x]).replace(/[（()）]/g," ");
  }
  function play(root, chunks, note, pause, rate) {
    stop();
    if (!narration.supported()) {
      note.textContent = "此浏览器不支持语音朗读。"; return;
    }
    const state = {root, pause, paused:false};
    speaker = state;
    pause.hidden = false;
    labelButton(pause,"pause","暂停朗读");
    pause.onclick = () => {
      if (speaker !== state) return;
      state.paused = !state.paused;
      narration.pause("solution", state.paused);
      root.classList.toggle("lesson-audio-paused",state.paused);
      labelButton(pause,state.paused ? "play" : "pause",state.paused ? "继续朗读" : "暂停朗读");
    };
    narration.play("solution",chunks,{
      rate:()=>Number(rate.value),
      before:({block})=>{
        if (!root.isConnected || !root.closest("details[data-explain]").open) return false;
        if (block && !block.classList.contains("speaking")) {
          root.querySelector(".speaking")?.classList.remove("speaking");
          const detail = block.closest(".lesson-check");
          if (detail) detail.open = true;
          block.classList.add("speaking");
        }
        return true;
      },
      done:()=>{
        speaker = null;
        root.querySelector(".speaking")?.classList.remove("speaking");
        root.classList.remove("lesson-audio-paused");
        pause.hidden = true;
      },
      error:()=>{ note.textContent = "朗读未能播放，请检查设备语音后重听。"; }
    });
  }
  async function api(data) {
    const headers = {"Content-Type":"application/json"};
    if (!lan) {
      let profile = localStorage.getItem("atlas-review-profile");
      if (!profile) {profile = uniqueId(); localStorage.setItem("atlas-review-profile",profile);}
      headers["X-Review-Profile"] = profile;
    }
    const response = await fetch("/api/review-card",{method:"POST",headers,body:JSON.stringify(data)});
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "暂时无法读取讲解，请重试。");
    return result;
  }
  function photoZoom(img) {
    const dialog = document.createElement("dialog");
    dialog.className = "lesson-zoom";
    const close = document.createElement("button");
    labelButton(close,"close","关闭原图"); close.onclick = () => dialog.close();
    dialog.append(close,img.cloneNode()); document.body.append(dialog);
    dialog.onclose = () => dialog.remove(); dialog.showModal();
  }
  function bind(panel) {
    panel.ontoggle = () => {
      if (!panel.open && speaker?.root === panel.querySelector(".solution-body")) stop();
      if (panel.open && !panel.querySelector(".solution-body").hasChildNodes()) open(panel);
    };
  }
  async function archive(host, currentIds, subject) {
    try {
      const {ids} = await api({action:"index"});
      if (!host.isConnected) return;
      const rows = ids.filter(id=>!currentIds.has(id)).map(questionById).filter(q=>q && q.grade===grade && (!subject || subjectOf(q)===subject));
      if (!rows.length) return;
      host.innerHTML = '<h2>已巩固的讲解</h2>'+rows.map(q=>'<details class="question-hint" data-explain="'+safe(q.id)+'"><summary>'+safe(q.topic)+' · '+safe(q.text || q.id)+'</summary><div class="solution-body"></div></details>').join("");
      host.hidden=false; host.querySelectorAll("details").forEach(bind);
    } catch { if (host.isConnected) {host.hidden=false;host.textContent="暂时无法读取已巩固的讲解。";} }
  }
  async function open(panel) {
    const root=panel.querySelector(".solution-body"), q=questionById(panel.dataset.explain);
    const wrong=logs().findLast(a=>a.id===q.id && !a.ok)?.input;
    root.innerHTML='<div class="lesson-source">'+images(q)+(q.options?'<p>'+q.options.map(safe).join("　")+'</p>':'')+'</div><div class="lesson-notice" role="status"></div><div class="lesson-content"></div>';
    root.querySelectorAll(".questionimg").forEach(img=>{
      const button=document.createElement("button");button.className="lesson-image";button.setAttribute("aria-label","放大原题图片");
      img.replaceWith(button);button.append(img);button.title="放大原题图片";button.insertAdjacentHTML("beforeend",icon("zoom"));button.onclick=()=>photoZoom(img);
    });
    const note=root.querySelector(".lesson-notice"), content=root.querySelector(".lesson-content");
    const controls=document.createElement("div");
    controls.className="lesson-models";
    controls.innerHTML='<label>讲解模型 <select data-model><option value="">自动推荐</option>'+
      '<option value="qwen3.5:9b">Qwen 3.5 · 9B</option><option value="qwen3-vl:4b-instruct">Qwen3 VL · 4B</option>'+
      '<option value="deepseek-r1:8b">DeepSeek R1 · 8B</option></select></label>'+
      '<button type="button" data-regen>重新讲解</button><small></small>';
    note.before(controls);
    const picker=controls.querySelector("select"), generate=controls.querySelector("button");
    let versions=[], card=null, subscriptions=[];
    const modelName=m=>m==="gpt-6.2-sol"?"GPT-6.2 Sol":m==="gpt-6.3-astra"?"GPT-6.3 Astra":m==="deepseek-r1:8b"?"DeepSeek R1 · 8B":m;
    const usesSubscription=()=>card.subscription || card.provider==="codex";
    function describeModel() {
      const subscription=subscriptions.includes(picker.value);
      generate.textContent=versions.length?"重新讲解":"生成讲解";
      controls.querySelector("small").textContent=subscription?"讲解与追问都使用 "+modelName(picker.value)+"，每次调用前需确认订阅额度。":
        picker.value==="deepseek-r1:8b"?"本地 DeepSeek 负责讲解和追问。题图由本地 Qwen3 VL 转成文字。":
        picker.value==="qwen3-vl:4b-instruct"?"4B 不支持思考模式。":
        q.difficulty>=4?"四、五星题推荐 9B 思考，可能需要几分钟。":
        versions.length?"重新讲解会保留已有版本。":"选择模型后点击「生成讲解」。";
    }
    picker.onchange=describeModel;
    describeModel();
    const payload={id:q.id,wrong};
    if(q.basic) Object.assign(payload,{grade:q.grade,text:q.diagram==="street"?q.text+" "+root.querySelector("figure").getAttribute("aria-label")+root.querySelector("figcaption").textContent:q.text,topic:q.topic,answer:q.answer,options:q.options,explanation:q.explanation,meaning:q.meaning});
    let busy=false;
    generate.onclick=()=>{
      const model=picker.value || undefined, subscription=subscriptions.includes(model);
      if(subscription && !confirm("使用 Codex 订阅额度，请 "+modelName(model)+" 讲解这道题？\n本次只发送题库原题和题图，不发送作答。后续追问将单独确认。"))return;
      update({...(subscription?{id:q.id,confirmSubscription:true}:payload),action:"generate",model,regenerate:true,request:uniqueId()});
    };
    async function update(data) {
      if(busy) return;
      busy=true;
      picker.disabled=generate.disabled=true;
      if(data.action==="generate" && speaker?.root===root)stop();
      content.querySelectorAll("button:not([data-pause]),select,textarea").forEach(el=>el.disabled=true);
      const notice=data.action==="ask"?modelName(card.model)+" 正在回答追问…":data.confirmSubscription?"正在使用 "+modelName(data.model)+" 生成讲解…":"正在生成分步讲解…";
      note.classList.add("lesson-working");
      note.textContent=notice;
      let live=true;
      const timer=setInterval(async()=>{
        if(!panel.isConnected || !live)return;
        try {
          const r=await api({action:"status",id:q.id});
          if(!live)return;
          if(r.phase==="fallback")note.textContent="本地讲解被截断，正在用 Codex 重新讲解…";
          if(r.phase==="retry")note.textContent="第一次讲解未通过核对，正在重新推理…";
        } catch {}
      },2000);
      try {
        const result=await api(data);
        versions=result.versions;note.textContent="";
        if(data.action==="ask") {
          card=versions.find(v=>v.version===data.version);
          const current=content.querySelector('[data-thread="'+data.step+'"]');
          current.outerHTML=thread(data.step);
          content.querySelector('[data-thread="'+data.step+'"] .lesson-turn:last-child')?.scrollIntoView({block:"nearest"});
        } else draw(versions[0].version);
      } catch(e) {
        note.textContent=e.message;
      } finally {
        live=false;clearInterval(timer);busy=false;note.classList.remove("lesson-working");
        picker.disabled=generate.disabled=false;
        content.querySelectorAll("button,select,textarea").forEach(el=>el.disabled=false);
      }
    }
    function retry() {
      content.innerHTML='<button type="button">重新加载讲解</button>';
      labelButton(content.firstChild,"again");
      content.firstChild.onclick=()=>open(panel);
    }
    function block(title,body,formula="",step=null) {
      return '<section class="lesson-block"><div class="lesson-copy"><h4>'+safe(title)+'</h4><p>'+safe(body)+'</p>'+
        (formula?'<p class="lesson-formula">'+safe(formula)+'</p>':'')+'</div>'+
        (step!==null?'<div class="lesson-step-actions"><button data-listen>听这一步</button><button data-ask="'+step+'">问这一步</button></div>'+thread(step):'')+'</section>';
    }
    function thread(step) {
      return '<div class="lesson-thread" data-thread="'+step+'">'+card.turns.filter(t=>t.step===step).map(t=>'<div class="lesson-turn"><b>问　'+safe(t.question)+'</b><p>'+safe(t.answer)+'</p><small>'+safe(modelName(t.model))+'</small></div>').join("")+'</div>';
    }
    function draw(version) {
      if(speaker?.root===root)stop();
      card=versions.find(c=>c.version===version) || versions[0];
      picker.value=[...picker.options].some(option=>option.value===card.model)?card.model:"";
      describeModel();
      const model=(card.provider==="codex"?"Codex":"家庭 AI")+" · "+modelName(card.model);
      panel.querySelector("summary").textContent=q.topic+" · "+model;
      const versionPicker=versions.length>1?'<label>讲解版本 <select data-version>'+versions.map((c,i)=>'<option value="'+safe(c.version)+'" '+(c.version===card.version?'selected':'')+'>第 '+(versions.length-i)+' 版 · '+safe(c.model)+'</option>').join("")+'</select></label>':'';
      content.innerHTML='<div class="lesson-head"><h3>解题讲解</h3>'+versionPicker+'<small>'+safe(model)+(card.fallback?" · 本地截断后重新讲解":"")+
        (card.thinking?" · 已开启思考":"")+(card.retried?" · 已重新推理":"")+(card.checked?" · 答案与参考答案一致":"")+'</small></div>'+
        (usesSubscription()?'<p class="lesson-wrong">本版追问由 '+safe(modelName(card.model))+' 回答，使用 Codex 订阅额度。</p>':
        '<p class="lesson-wrong">当时作答　'+safe(card.wrong ?? "未记录")+'</p>')+
        '<div class="lesson-tools"><button data-all>听整题</button><button data-pause hidden>暂停朗读</button><label>语速 <select data-rate><option value=".8">慢速</option><option value="1" selected>正常</option><option value="1.2">稍快</option></select></label></div>'+
        (card.idea?block("先想一想",card.idea):"")+card.steps.map((s,i)=>block("第 "+(i+1)+" 步 · "+s.title,s.body,s.formula,i)).join("")+
        (card.answer?block("答案",card.answer):"")+(card.review?block("回看我的作答",card.review):"")+
        (card.check?'<details class="lesson-check"><summary>查看验算</summary>'+block("验算",card.check)+'</details>':"")+
        '<div class="lesson-footer"><button data-ask="-1">我还有问题</button></div>'+thread(-1);
      labelButton(content.querySelector("[data-all]"),"headphones","听整题","听整题");
      content.querySelectorAll("[data-listen]").forEach((button,i)=>labelButton(button,"speaker","朗读第 "+(i+1)+" 步","朗读"));
      content.querySelectorAll("[data-ask]").forEach(button=>{
        const step=Number(button.dataset.ask);
        labelButton(button,"ask",step<0?"关于整道题提问":"针对第 "+(step+1)+" 步提问","提问");
      });
      const rate=content.querySelector("[data-rate]"),pause=content.querySelector("[data-pause]");
      const speak=chunks=>{note.textContent="";play(root,chunks,note,pause,rate);};
      const english = q.subject === "en";
      const listen=blocks=>speak(blocks.flatMap(block=>
        [...block.querySelector(".lesson-copy").children].flatMap(el=>{
          const chunks = english ? questionReader.parts(el.textContent,"zh-CN") : [{text:el.textContent,lang:"zh-CN"}];
          for(const chunk of chunks) if(chunk.lang==="zh-CN") chunk.text=spoken(chunk.text);
          return chunks.map(chunk=>({...chunk,block}));
        })
      ));
      content.querySelector(".lesson-tools").append(
        narration.settings(english ? ["en-US","zh-CN"] : ["zh-CN"])
      );
      content.querySelector("[data-all]").onclick=()=>listen([...content.querySelectorAll(".lesson-block")]);
      content.querySelectorAll("[data-listen]").forEach(b=>b.onclick=()=>listen([b.closest(".lesson-block")]));
      content.querySelectorAll("[data-ask]").forEach(b=>b.onclick=()=>ask(Number(b.dataset.ask)));
      const select=content.querySelector("[data-version]");if(select)select.onchange=()=>draw(select.value);
    }
    function ask(step) {
      if(speaker?.root===root && !speaker.paused)speaker.pause.click();
      const threadEl=content.querySelector('[data-thread="'+step+'"]');
      if(!threadEl.querySelector("form")) {
        const form=document.createElement("form");form.className="lesson-ask";
        const label=safe((step===-1?"关于这道题":"关于第 "+(step+1)+" 步")+" · 向 "+modelName(card.model)+" 提问");
        form.innerHTML='<label>'+label+'<textarea required maxlength="600" rows="2" placeholder="你想问什么？"></textarea></label><div><button type="button">换个例子</button><button type="button">再讲简单一点</button><button type="submit" class="primary">发送追问</button></div>';
        labelButton(form.querySelector('[type="submit"]'),"send");
        const input=form.querySelector("textarea");
        form.querySelectorAll('[type="button"]').forEach(b=>b.onclick=()=>{input.value=b.textContent;input.focus();});
        let request,previous;
        form.onsubmit=e=>{e.preventDefault();const question=input.value.trim();if(!question)return;
          const subscription=usesSubscription();
          if(subscription && !confirm("使用 Codex 订阅额度，向 "+modelName(card.model)+" 发送这次追问？\n将发送原题、题图、本版讲解、当前追问和相关订阅问答。请勿填写个人信息。"))return;
          if(previous!==question){request=uniqueId();previous=question;}
          update({action:"ask",id:q.id,version:card.version,step,question,request,confirmSubscription:subscription});};
        threadEl.append(form);
      }
      threadEl.querySelector("textarea").focus();
    }
    note.textContent="正在读取已保存的讲解…";
    picker.disabled=generate.disabled=true;
    try {
      const result=await api({action:"read",id:q.id});
      versions=result.versions;
      subscriptions=result.subscriptions || [];
      if(subscriptions.length){
        const group=document.createElement("optgroup");
        group.label="Codex 订阅";
        subscriptions.forEach(model=>group.append(new Option("Codex · "+modelName(model),model)));
        picker.append(group);
      }
      if(!panel.isConnected)return;
      note.textContent="";
      picker.disabled=generate.disabled=false;
      if(versions.length)draw(versions[0].version);
      else describeModel();
    } catch(e){note.textContent=e.message;retry();}
  }
  window.addEventListener("pagehide",stop);
  return {bind,archive,stop};
})();
