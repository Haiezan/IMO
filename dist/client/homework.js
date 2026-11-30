let homeworkPhoto = "", homeworkMessage = "", homeworkBusy = false;

let homeworkVideo = null, homeworkVideoUrl = "";

function clearHomeworkDraft() {
  if (homeworkVideoUrl) URL.revokeObjectURL(homeworkVideoUrl);
  homeworkPhoto = homeworkVideoUrl = "";
  homeworkVideo = null;
}

function uploadHomeworkVideo(file) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/homework/video");
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.setRequestHeader("X-Homework-Owner", owner);
    request.upload.onprogress = event => {
      if (!event.lengthComputable) return;
      const percent = Math.floor(100 * event.loaded / event.total);
      homeworkMessage = percent < 100 ? "正在上传视频 · "+percent+"%" : "视频已上传，正在处理和评分…";
      const status = $("homework-card")?.querySelector('[role="status"]');
      if (status) status.textContent = homeworkMessage;
    };
    request.onerror = () => reject(new TypeError("网络连接中断"));
    request.onload = () => resolve(new Response(request.responseText, {status:request.status}));
    request.send(file);
  });
}

function mountHomework() {
  const card = document.createElement("section");
  card.className = "card sectiongap";
  card.id = "homework-card";
  main.append(card);
  paintHomework();
}

function paintHomework() {
  const card = $("homework-card");
  if (!card) return;
  const {day,records,limit} = state.homework;
  card.innerHTML = '<div class="cardtop"><h2>作业打卡</h2><span class="chip"></span></div>';
  if (!Array.isArray(records)) {
    card.querySelector(".chip").textContent = "等待服务更新";
    return;
  }
  card.querySelector(".chip").textContent = day+" · 今日 "+records.length+" / "+limit+" 次";
  if (records.length) {
    const history = document.createElement("details"), summary = document.createElement("summary");
    summary.textContent = "今日打卡记录 · 共 "+records.reduce((sum,r)=>sum+r.stars,0)+" 颗星";
    history.append(summary);
    for (const record of records) {
      const detail = document.createElement("p");
      detail.textContent = "第 "+record.slot+" 次 · "+record.score+" 分 · "+record.stars+" 颗星　"+record.feedback;
      history.append(detail);
    }
    card.append(history);
  }
  if (records.length >= limit) {
    clearHomeworkDraft();
    homeworkMessage = "";
    const result = document.createElement("p");
    result.textContent = "今日 "+limit+" 次已完成。最近一次 "+records[0].score+" 分，获得 "+records[0].stars+" 颗星。";
    card.append(result);
    return;
  }
  card.insertAdjacentHTML("beforeend", `<p>每天最多提交 ${limit} 份不同的作业。同一份作业只计一次。60–89 分得 1 颗星，90–100 分得 2 颗星。</p>
    <div class="draft-actions"><button type="button">拍照</button><input type="file" accept="image/*" capture="environment" hidden>
    <button type="button">录像</button><input type="file" accept="video/*" capture="environment" hidden>
    <button type="button">从相册选择</button><input type="file" accept="image/*,video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm" hidden></div>
    <p class="meta">支持 MP4、MOV 和 WebM 视频。AI 根据视频中段画面评分，请在镜头中清楚展示题目和作答。</p>
    <video class="homework-preview" aria-label="待提交的作业视频" controls playsinline hidden></video>
    <img class="homework-preview" alt="待评分的作业照片" hidden>
    <button type="button" class="primary sectiongap" data-submit>提交评分</button><p class="meta" role="status"></p>`);
  const preview = card.querySelector("img");
  if (homeworkVideoUrl) {
    const video = card.querySelector("video");
    video.src = homeworkVideoUrl;
    video.hidden = false;
  }
  if (homeworkPhoto) { preview.src = homeworkPhoto; preview.hidden = false; }
  card.querySelector('[role="status"]').textContent = homeworkMessage;
  for (const button of card.querySelectorAll(".draft-actions button")) {
    const input = button.nextElementSibling;
    button.disabled = homeworkBusy;
    button.onclick = () => input.click();
    input.onchange = async () => {
      const file = input.files[0];
      if (!file || homeworkBusy) return;
      homeworkBusy = true;
      clearHomeworkDraft();
      homeworkMessage = "正在读取作业…";
      paintHomework();
      try {
        if (input.accept === "video/*" || file.type.startsWith("video/") || /\.(mov|mp4|webm)$/i.test(file.name)) {
          homeworkVideoUrl = URL.createObjectURL(file);
          homeworkVideo = file;
        } else {
          homeworkPhoto = await compressDraft(file);
        }
        homeworkMessage = "";
      }
      catch (err) { homeworkPhoto = ""; homeworkMessage = err.message; }
      finally { homeworkBusy = false; paintHomework(); }
    };
  }
  const submit = card.querySelector("[data-submit]");
  submit.disabled = homeworkBusy || (!homeworkPhoto && !homeworkVideo);
  submit.onclick = async () => {
    if (homeworkBusy || (!homeworkPhoto && !homeworkVideo)) return;
    homeworkBusy = true;
    homeworkMessage = homeworkVideo ? "正在上传视频…" : "AI 正在查看作业…";
    paintHomework();
    try {
      const response = homeworkVideo ? await uploadHomeworkVideo(homeworkVideo) : await fetch("/api/homework",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({owner,photo:homeworkPhoto})});
      if (response.status === 401 || response.status === 403) { location.reload(); return; }
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409 || response.status === 429) await synchronize();
        throw Error(result.error || "提交失败，请重试。");
      }
      clearHomeworkDraft();
      homeworkMessage = result.day+" 第 "+result.slot+" 次打卡 · "+result.score+" 分 · 已获 "+result.stars+" 颗星";
      await synchronize();
    } catch (err) { homeworkMessage = err instanceof TypeError ? "连接失败，请检查网络后重试。" : err.message; }
    finally { homeworkBusy = false; paintHomework(); }
  };
}
