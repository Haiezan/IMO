const draftWrites = new Map();
let draftDatabase;

async function localDraft(question, photo) {
  draftDatabase ||= new Promise((resolve, reject) => {
    const request = indexedDB.open("atlas-scratch-paper", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("photos");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { draftDatabase = undefined; throw error; });
  const db = await draftDatabase;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("photos", photo ? "readwrite" : "readonly");
    const store = tx.objectStore("photos");
    const request = photo ? store.put(photo, question) : store.get(question);
    tx.oncomplete = () => resolve(photo || request.result);
    tx.onabort = () => reject(tx.error);
  });
}

async function draftPhoto(question, photo) {
  if (!cloud) return localDraft(question, photo);
  const response = await fetch("/api/draft", {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({owner, question, photo})
  });
  if (!response.ok) throw Error("保存或读取失败，请检查网络和登录状态后重试。");
  return photo || (await response.json()).photo;
}

async function compressDraft(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(Error("无法读取这张照片，请选择 JPEG、PNG 或其他浏览器支持的图片。"));
      image.src = url;
    });
    const scale = Math.min(1, 2000 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [.88,.72,.55,.38]) {
      const photo = canvas.toDataURL("image/jpeg", quality);
      if (photo.startsWith("data:image/jpeg;base64,") && photo.length <= 1600000) return photo;
    }
    throw Error("照片过大，请裁剪到纸面范围后重试。");
  } finally { URL.revokeObjectURL(url); }
}

function attachmentPickers() {
  return `<button type="button" class="media-picker outline" data-camera>拍照</button>
    <span class="media-picker outline">录像<input type="file" aria-label="录像" accept="video/*" capture="environment"></span>
    <span class="media-picker outline">从相册选择<input type="file" aria-label="从相册选择" accept="image/*,video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"></span>`;
}

function bindPhotoPickers(group, receive) {
  const inputs = [...group.querySelectorAll('input[type=file]')];
  const camera = group.querySelector("[data-camera]");
  const options = document.createElement("details");
  options.className = "photo-options";
  options.innerHTML = `<summary>网页拍照 / 从文件上传</summary><fieldset>
    <p role="status"></p>
    <button type="button" class="outline" data-open>打开网页相机</button>
    <video autoplay muted playsinline aria-label="相机取景" hidden></video>
    <button type="button" class="primary" data-shot hidden>拍下这张</button>
    <button type="button" class="outline" data-stop hidden>关闭相机</button>
    <label>使用系统相机<input type="file" accept="image/*" capture="environment"></label>
    <label>从文件上传<input type="file" data-browse></label>
    <textarea rows="1" aria-label="粘贴或拖入照片" placeholder="也可以在这里粘贴或拖入照片"></textarea></fieldset>`;
  group.after(options);
  const field = options.querySelector("fieldset"), file = field.querySelector("[data-browse]");
  const video = field.querySelector("video"), note = field.querySelector('[role="status"]');
  const open = field.querySelector("[data-open]"), shot = field.querySelector("[data-shot]"), stop = field.querySelector("[data-stop]");
  file.multiple = inputs.some(input => input.multiple);
  const paste = field.querySelector("textarea");
  paste.onbeforeinput = event => event.preventDefault();
  paste.ondragover = event => event.preventDefault();
  paste.onpaste = paste.ondrop = event => {
    event.preventDefault();
    if (field.disabled) return;
    const transfer = event.clipboardData || event.dataTransfer;
    const pictures = Array.from(transfer?.files || []);
    if (!pictures.length) {
      note.textContent = "没有收到图片文件。请复制图片本身或从文件上传。";
      return;
    }
    if (!file.multiple && pictures.length > 1) { note.textContent = "请一次添加一张照片。"; return; }
    closeCamera();
    return receive(pictures);
  };
  let generation = 0, stream, timeout;
  const dialog = group.closest("dialog"), parentDetails = group.closest("details");
  const onFold = () => { if (!parentDetails.open) closeCamera(); };
  const observer = new MutationObserver(() => { if (!options.isConnected) closeCamera(); });
  const onVisibility = () => { if (document.hidden) closeCamera(); };
  function closeCamera() {
    ++generation;
    clearTimeout(timeout);
    observer.disconnect();
    window.removeEventListener("pagehide", closeCamera);
    document.removeEventListener("visibilitychange", onVisibility);
    dialog?.removeEventListener("close", closeCamera);
    parentDetails?.removeEventListener("toggle", onFold);
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
    open.hidden = false;
    video.hidden = shot.hidden = stop.hidden = true;
    note.textContent = "";
  }
  async function openCamera() {
    options.open = true;
    if (!stop.hidden) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      note.textContent = window.isSecureContext ? "当前浏览器没有提供网页相机，请从文件上传。" : "网页相机需要受信任的 HTTPS 连接。请打开正式站，或从文件上传。";
      return;
    }
    const current = ++generation;
    observer.observe(document.body, {childList:true, subtree:true});
    window.addEventListener("pagehide", closeCamera);
    document.addEventListener("visibilitychange", onVisibility);
    dialog?.addEventListener("close", closeCamera);
    parentDetails?.addEventListener("toggle", onFold);
    open.hidden = true;
    stop.hidden = false;
    note.textContent = "等待浏览器打开相机，请按提示允许使用摄像头。";
    timeout = setTimeout(() => {
      closeCamera();
      note.textContent = "浏览器未返回相机画面。可点「打开网页相机」重试，或选「使用系统相机」。";
    }, 20000);
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
      if (current !== generation) { acquired.getTracks().forEach(track => track.stop()); return; }
      stream = acquired;
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (current !== generation) return;
      clearTimeout(timeout);
      shot.hidden = false;
      note.textContent = "对准纸面后，点「拍下这张」。";
    } catch (error) {
      if (current !== generation) return;
      closeCamera();
      note.textContent = error.name === "NotAllowedError" ? "相机访问被拒绝。请检查浏览器的相机权限及本站的网站设置，或从文件上传。" : "相机未能启动，请关闭其他正在使用相机的应用后重试，或从文件上传。";
    }
  }
  camera.onclick = () => {
    openCamera();
    options.scrollIntoView({block:"start"});
  };
  open.onclick = openCamera;
  stop.onclick = closeCamera;
  options.ontoggle = () => { if (!options.open) closeCamera(); };
  shot.onclick = async () => {
    if (!video.videoWidth || !video.videoHeight) { note.textContent = "还未收到相机画面，请稍后再拍。"; return; }
    const current = generation;
    shot.disabled = true;
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 2000 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .9));
      if (current !== generation || !options.isConnected) return;
      if (!blob) throw Error();
      closeCamera();
      await receive([new File([blob], "camera.jpg", {type:"image/jpeg"})]);
    } catch { if (options.isConnected) note.textContent = "未能读取拍摄画面，请重试或从文件上传。"; }
    finally { shot.disabled = false; }
  };
  for (const input of [...inputs, ...field.querySelectorAll("input[type=file]")]) {
    input.onchange = () => {
      const files = Array.from(input.files);
      input.value = "";
      if (!files.length) return;
      closeCamera();
      return receive(files, input);
    };
  }
  return disabled => {
    field.disabled = disabled;
    camera.disabled = disabled;
    inputs.forEach(input => input.disabled = disabled);
    if (disabled) closeCamera();
  };
}

function mountDraft(container, question) {
  container.innerHTML = `<details class="draft-paper"><summary>草稿纸</summary>
    <p class="meta">每题保存一张，重新上传会替换原图。</p>
    <div class="draft-actions"><button type="button" class="media-picker outline" data-camera data-touch-label="拍照" title="拍照上传草稿" aria-label="拍照上传草稿"><svg class="action-glyph" aria-hidden="true" viewBox="0 0 24 24"><use href="/action-icons.svg#camera"/></svg></button>
    <span class="media-picker outline" data-touch-label="相册" title="从相册选择草稿照片"><svg class="action-glyph" aria-hidden="true" viewBox="0 0 24 24"><use href="/action-icons.svg#photo"/></svg><input type="file" aria-label="从相册选择草稿照片" accept="image/*"></span></div>
    <p class="meta" role="status"></p><img alt="本题草稿纸" hidden></details>`;
  const details = container.firstElementChild;
  const status = details.querySelector('[role="status"]');
  const preview = details.querySelector("img");
  const show = photo => {
    if (photo) { preview.src = photo; preview.hidden = false; }
    status.textContent = photo ? "已保存草稿纸" : "本题还没有草稿照片";
  };
  let revision = 0;
  details.ontoggle = async () => {
    if (!details.open) return;
    const current = ++revision;
    status.textContent = "正在读取…";
    try {
      await draftWrites.get(question);
      const photo = await draftPhoto(question);
      if (current === revision) show(photo);
    } catch { if (current === revision) status.textContent = "读取失败，重新展开可重试。"; }
  };
  const busy = bindPhotoPickers(details.querySelector(".draft-actions"), async ([file]) => {
    ++revision;
    busy(true);
    status.textContent = "正在保存草稿纸…";
    const previous = draftWrites.get(question);
    const writing = (async () => {
      await previous?.catch(() => {});
      return draftPhoto(question, await compressDraft(file));
    })();
    draftWrites.set(question, writing);
    try { show(await writing); }
    catch (error) { status.textContent = error.message || "保存失败，请重试。"; }
    finally {
      if (draftWrites.get(question) === writing) draftWrites.delete(question);
      busy(false);
    }
  });
}
