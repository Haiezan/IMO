"use strict";
const oralClass = (() => {
  let active;
  const dimensions = ["任务完成","听懂并接话","意思表达","目标词句"];
  function leave() {
    if (!active) return;
    const last = active;
    active = null;
    last.abort.abort();
    last.media?.close();
    if (last.recorder?.state === "recording") last.recorder.stop();
    clearTimeout(last.timer);
    last.stream?.getTracks().forEach(track => track.stop());
    narration.stop("oral");
  }
  function open() {
    if (active && active.grade === grade && active.root.isConnected) return;
    leave();
    main.innerHTML = (lan ? navbutton("← 返回英语练习","english") : "") + head("英语口语",cn[grade]+"年级 · AI 口语老师") +
      '<p class="meta">点麦克风后，回答会发送到学习主机转写。课堂保存文字和点评，不保存录音。请用虚构的姓名，不说住址或联系方式。老师评价表达内容，不评发音。</p>' +
      '<section class="card" id="oral-class"><div class="oral-body"></div><p role="status" aria-live="polite"></p></section>';
    const root = $("oral-class"), body = root.querySelector(".oral-body"), status = root.querySelector("[role=status]");
    const ctx = active = {grade,root,abort:new AbortController()};
    document.addEventListener("visibilitychange",()=>{
      if(!document.hidden) return;
      narration.stop("oral");
      ctx.media?.stop();
      if(ctx.recorder?.state === "recording"){
        ctx.cancelled=ctx.recorder;
        ctx.recorder.stop();
        ctx.stream?.getTracks().forEach(track=>track.stop());
      }
    },{signal:ctx.abort.signal});
    let lesson, home, heard = "", recordingBusy = false;
    const live = () => active === ctx && page === "oral";
    const note = msg => { if (live()) status.textContent = msg; };
    function button(text, fn, primary=false) {
      const b = document.createElement("button");
      b.type = "button"; b.className = primary ? "primary" : "outline"; b.textContent = text;
      b.onclick = () => task(fn);
      body.append(b,document.createTextNode(" "));
      return b;
    }
    async function task(fn) {
      if (ctx.busy || !live()) return;
      ctx.busy = true;
      try { await fn(); }
      catch (err) { note(err.message || "连接失败，请重试。"); }
      finally { ctx.busy = false; }
    }
    async function request(action, data={}) {
      let profile = localStorage.getItem("atlas-review-profile");
      if (!profile) { profile = uniqueId(); localStorage.setItem("atlas-review-profile",profile); }
      const res = await fetch("/api/oral", {method:"POST",signal:ctx.abort.signal,
        headers:{"Content-Type":"application/json","X-Review-Profile":profile},
        body:JSON.stringify({action,owner,grade:ctx.grade,id:lesson?.id,version:lesson?.turns.length,...data})});
      const result = await res.json();
      if (!res.ok) throw Error(result.error || "无法连接口语课堂，请刷新账号后重试。");
      if (!live()) throw Error("课堂已关闭");
      return result;
    }
    function speak(text, slow=false) {
      if (lesson?.localVoice) {
        ctx.media ||= englishMedia.create(owner);
        ctx.media.allowOnline(Boolean(home.onlineVoice && lesson.turns[0].scoped));
        ctx.media.play({en:text},slow ? .72 : .92,note).catch(e=>note(e.message));
        return;
      }
      narration.play("oral",[{lang:"en-US",text}],{rate:()=>slow ? 0.72 : 0.92,
        error:()=>note("暂时无法播放，请点「重听」再试。")});
    }
    async function refreshHome() {
      note("正在读取课堂…");
      home = await request("home");
      state.oralStars = home.totals;
      save();
    }
    async function lobby() {
      lesson = null; heard = "";
      ctx.media?.stop();
      narration.stop("oral");
      if (lan && !window.isSecureContext) {
        const classroom = new URL("/oral",location.href);
        classroom.protocol = "https:";
        body.innerHTML = '<h2>用麦克风上课</h2><p>首次使用，请在这台设备安装并信任家庭证书，再进入安全课堂。</p>'+
          '<p><a href="/family-root.cer">下载家庭证书</a></p>'+
          '<p>iPad：在设置中安装已下载的描述文件，再到「通用 → 关于本机 → 证书信任设置」开启家庭证书。Windows：将证书安装到当前用户的「受信任的根证书颁发机构」。</p>';
        const link = document.createElement("a");
        link.className = "primary"; link.textContent = "进入麦克风课堂"; link.href = classroom.href;
        body.append(link);note("");return;
      }
      await refreshHome();
      const rates=home.rewardRates||{pass:{stars:3},good:{stars:5},excellent:{stars:7}};
      body.innerHTML = "<h2>今天想聊什么？</h2><p>听老师提问，用英语回答。每天前两项任务计奖。新课达标 "+activityRewardText(rates.pass)+"，熟练 "+activityRewardText(rates.good)+"，优秀 "+activityRewardText(rates.excellent)+"。</p>";
      if (lan) body.insertAdjacentHTML("beforeend","<p>教材对话沿用已选单元，由 AI 从教材问句和扩展提示中选题。当天更换单元仍算同一项。自由聊天可练习自己的表达。</p>");
      home.topics.forEach((topic,i) => {
        const inProgress = home.recent.some(row => !row.review && row.topic === topic);
        button((inProgress?"继续 · ":"")+topic, async () => {
          note("老师正在准备课堂…");
          lesson = await request("start",{topic:i});
          draw();
          if (lesson.turns.at(-1).teacher) speak(lesson.turns.at(-1).teacher);
        },i===0);
      });
      const history = home.recent.filter(row => row.review);
      if (history.length) {
        body.insertAdjacentHTML("beforeend","<h3>最近的课后点评</h3>");
        for (const row of history) button(row.topic+" · "+row.review.level,()=>{lesson=row;draw();});
      }
      note("");
    }
    async function listen(file) {
      if (!file || !live()) return;
      if (file.size > 2100000) throw Error("录音过大，请选取 30 秒内的短录音。");
      note("老师正在听你的回答…");
      const encoded = await new Promise((resolve,reject)=>{
        const reader = new FileReader();
        reader.onload=()=>resolve(reader.result.split(",")[1]);
        reader.onerror=()=>reject(Error("录音读取失败，请重录。"));
        reader.readAsDataURL(file);
      });
      const reply = await request("listen",{audio:encoded});
      if (reply.heard) {
        heard=reply.heard;
        draw();
        await sendAnswer();
        return;
      }
      lesson=reply;heard="";
      draw();
    }
    async function sendAnswer() {
      note("老师正在回应…");
      lesson=await request("turn",{answer:heard});
      heard="";draw();
      if (lesson.turns.at(-1).teacher) speak(lesson.turns.at(-1).teacher);
    }
    async function record() {
      if (ctx.recorder?.state==="recording") {ctx.recorder.stop();return;}
      narration.stop("oral");
      ctx.media?.stop();
      note("请允许使用麦克风…");
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true},video:false});
      } catch (err) {
        if (err.name === "NotAllowedError") throw Error("请在浏览器的网站设置中允许麦克风，再点一次麦克风。");
        if (err.name === "NotFoundError") throw Error("未找到麦克风，请连接设备后重试。");
        throw err;
      }
      if (!live() || document.hidden) {stream.getTracks().forEach(t=>t.stop());return;}
      ctx.stream = stream;
      try {
        const mimeType = ["audio/mp4","audio/webm;codecs=opus"].find(type=>MediaRecorder.isTypeSupported?.(type));
        const recorder = ctx.recorder = new MediaRecorder(stream,mimeType ? {mimeType} : undefined);
        const parts = [];
        recorder.ondataavailable = e => {if(e.data.size) parts.push(e.data);};
        recorder.onstop = async () => {
          clearTimeout(ctx.timer);
          stream.getTracks().forEach(t=>t.stop());
          recordingBusy=false;
          if (!live()) return;
          draw();
          if (ctx.cancelled===recorder) {note("离开页面时已停止录音，没有发送。可以重新说一次。");return;}
          await task(()=>listen(new Blob(parts,{type:recorder.mimeType})));
        };
        recorder.start();
        recordingBusy=true;
        ctx.timer=setTimeout(()=>{if(recorder.state==="recording") recorder.stop();},29000);
        draw();
        note("正在听，说完请点发送。");
      } catch (err) {stream.getTracks().forEach(t=>t.stop());throw err;}
    }
    function draw() {
      note("");
      const count=lesson.turns.filter(t=>t.student).length;
      const transcript=lesson.turns.map(t=>'<p><b>'+(t.teacher?"老师":"我")+'</b>　<span lang="en">'+
        escapeHtml(t.teacher || t.student)+'</span></p>').join("");
      body.innerHTML='<h2>'+escapeHtml(lesson.topic)+'</h2><p class="meta">已回答 '+count+' / '+lesson.limit+' 轮</p>'+transcript;
      if (lesson.review) {
        const r=lesson.review;
        body.insertAdjacentHTML("beforeend","<h3>课后点评 · "+escapeHtml(r.level)+"</h3><p>"+
          dimensions.map((d,i)=>d+" "+r.scores[i]+"/2").join("　")+"</p><p>"+escapeHtml(r.feedback)+
          "</p><p><b>再练一句</b>　"+escapeHtml(r.practice)+"</p><p>"+escapeHtml(r.rewardNote)+" · "+activityRewardText(r.payment||{stars:lesson.stars})+"</p>");
      } else if (count===lesson.limit) {
        button("听老师点评并结算",async()=>{
          note("老师正在回顾整节课…");
          lesson=await request("finish");
          draw();
          await refreshHome();note("");
        },true);
      } else if (recordingBusy) {
        button("说完发送",record,true);
        return;
      } else {
        const question=lesson.turns.at(-1).teacher;
        button("重听",()=>speak(question));
        button("慢速听",()=>speak(question,true));
        const turn=lesson.turns.at(-1);
        for (const [label, text] of [["提示：关键词",turn.keywords?.join("　·　")],[turn.scoped?"教材对话提示（含译注）":"提示：句式开头",turn.frame]]) {
          if (!text) continue;
          const details=document.createElement("details"), summary=document.createElement("summary"), hint=document.createElement("p");
          summary.textContent=label;hint.textContent=text;
          details.append(summary,hint);body.append(details);
        }
        if (heard) {
          body.insertAdjacentHTML("beforeend","<p><b>老师听到的是</b>　"+escapeHtml(heard)+"</p>");
          button("重新发送这句话",sendAnswer);
        }
        if (navigator.mediaDevices?.getUserMedia && window.MediaRecorder) {
          button("🎙 点麦克风说话",record,true);
        } else {
          body.insertAdjacentHTML("beforeend","<p>此浏览器无法录音，请使用新版 Safari 或 Edge 打开安全课堂。</p>");
        }
      }
      button("返回话题",lobby);
    }
    button("重新读取课堂",lobby);
    task(lobby);
  }
  return {open,leave};
})();
