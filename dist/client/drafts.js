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
    <button type="button" class="media-picker outline" data-video>录像</button>
    <button type="button" class="media-picker outline" data-gallery>从相册选择</button>`;
}

function bindPhotoPickers(group, receive) {
  const camera = group.querySelector("[data-camera]");
  const movie = group.querySelector("[data-video]"), gallery = group.querySelector("[data-gallery]");
  const options = document.createElement("div");
  options.className = "photo-options";
  options.hidden = true;
  options.innerHTML = `<fieldset>
    <p role="status"></p>
    <video autoplay muted playsinline aria-label="相机取景" hidden></video>
    <button type="button" class="primary" data-shot hidden>拍下这张</button>
    ${movie ? '<label data-sound hidden><input type="checkbox"> 同时录音</label><button type="button" class="primary" data-record hidden>开始录像</button>' : ''}
    <button type="button" class="outline" data-stop hidden>关闭相机</button>
    <input type="file" accept="image/*" data-photos hidden>
    <label hidden><span></span><input type="file" data-browse></label>
    <textarea hidden rows="1" aria-label="粘贴或拖入照片" placeholder="也可以在这里粘贴或拖入照片"></textarea></fieldset>`;
  group.after(options);
  const field = options.querySelector("fieldset"), file = field.querySelector("[data-browse]");
  const video = field.querySelector("video"), note = field.querySelector('[role="status"]');
  const shot = field.querySelector("[data-shot]"), stop = field.querySelector("[data-stop]");
  const photos = field.querySelector("[data-photos]");
  if (movie) photos.accept = "image/*,video/*";
  photos.multiple = gallery.hasAttribute("data-multiple");
  const record = field.querySelector("[data-record]"), sound = field.querySelector("[data-sound]");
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
  let generation = 0, stream, timeout, recorder, microphone;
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
    if (recorder && recorder.state !== "inactive") recorder.stop();
    recorder = null;
    if (microphone) microphone.getTracks().forEach(track => track.stop());
    microphone = null;
    if (record) {
      record.hidden = sound.hidden = true;
      record.disabled = sound.firstElementChild.disabled = false;
      record.textContent = "开始录像";
      stop.textContent = "关闭相机";
    }
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
    options.hidden = file.parentElement.hidden = paste.hidden = true;
    video.hidden = shot.hidden = stop.hidden = true;
    note.textContent = "";
  }
  function offerFile(mode, message) {
    const album = mode === "gallery";
    if (!album) closeCamera();
    const label = file.parentElement;
    label.firstElementChild.textContent = album ? "从文件上传" : mode === "video" ? "使用系统录像" : "使用系统相机";
    if (album) {
      file.removeAttribute("accept");
      file.removeAttribute("capture");
    } else {
      file.accept = mode === "video" ? "video/*" : "image/*";
      file.setAttribute("capture", "environment");
    }
    file.multiple = album && photos.multiple;
    paste.hidden = !album;
    options.hidden = label.hidden = stop.hidden = false;
    stop.textContent = "关闭";
    note.textContent = message;
  }
  async function openCamera(forVideo = false) {
    const mode = forVideo ? "video" : "photo";
    if (recorder || record?.disabled || (!options.hidden && file.parentElement.hidden && options.dataset.mode === mode)) return;
    closeCamera();
    options.hidden = false;
    options.dataset.mode = mode;
    stop.textContent = "关闭相机";
    if (forVideo && !window.MediaRecorder) {
      offerFile(mode, "此浏览器不支持网页录像，可使用系统录像。");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      offerFile(mode, window.isSecureContext ? "当前浏览器没有提供网页相机，可使用系统相机。" : "网页相机需要 HTTPS 连接。可打开正式站，或使用下方的系统相机。");
      return;
    }
    const current = ++generation;
    observer.observe(document.body, {childList:true, subtree:true});
    window.addEventListener("pagehide", closeCamera);
    document.addEventListener("visibilitychange", onVisibility);
    dialog?.addEventListener("close", closeCamera);
    parentDetails?.addEventListener("toggle", onFold);
    stop.hidden = false;
    note.textContent = "等待浏览器打开相机，请按提示允许使用摄像头。";
    timeout = setTimeout(() => {
      offerFile(mode, "浏览器未返回相机画面。请检查相机权限，或使用下方的系统相机。");
    }, 20000);
    try {
      const constraints = {facingMode:{ideal:"environment"}};
      if (forVideo) Object.assign(constraints,{width:{ideal:1280,max:1920},height:{ideal:720,max:1920}});
      const acquired = await navigator.mediaDevices.getUserMedia({video:constraints,audio:false});
      if (current !== generation) { acquired.getTracks().forEach(track => track.stop()); return; }
      stream = acquired;
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (current !== generation) return;
      clearTimeout(timeout);
      if (forVideo) {
        record.hidden = sound.hidden = false;
        note.textContent = "对准画面后点「开始录像」。需要声音时，可勾选「同时录音」。";
      } else {
        shot.hidden = false;
        note.textContent = "对准纸面后，点「拍下这张」。";
      }
    } catch (error) {
      if (current !== generation) return;
      offerFile(mode, error.name === "NotAllowedError" ? "相机访问被拒绝。请检查浏览器和本站的相机权限，或使用下方的系统相机。" : "相机未能启动。可重试或使用下方的系统相机。");
    }
  }
  camera.onclick = () => {
    openCamera();
    options.scrollIntoView({block:"start"});
  };
  if (movie) movie.onclick = () => {
    openCamera(true);
    options.scrollIntoView({block:"start"});
  };
  gallery.onclick = async () => {
    if (recorder || record?.disabled) {
      note.textContent = "请先结束或取消录像，再选择附件。";
      return;
    }
    closeCamera();
    const current = generation;
    const fallback = () => offerFile("gallery", "若图库没有打开，可从文件选择，或将照片拖入下方。");
    dialog?.addEventListener("close", closeCamera);
    parentDetails?.addEventListener("toggle", onFold);
    timeout = setTimeout(fallback, 1500);
    try {
      if (typeof window.showOpenFilePicker !== "function") {
        photos.click();
        return;
      }
      const types = [{description:"照片", accept:{"image/*":[".jpg",".jpeg",".png",".webp",".heic",".heif"]}}];
      if (movie) types.push({description:"视频",accept:{"video/*":[".mp4",".mov",".webm"]}});
      const handles = await window.showOpenFilePicker({startIn:"pictures",multiple:photos.multiple,types});
      const files = await Promise.all(handles.map(handle => handle.getFile()));
      if (current !== generation || !options.isConnected || (dialog && !dialog.open)) return;
      closeCamera();
      if (files.length) await receive(files);
    } catch (error) {
      if (current !== generation) return;
      clearTimeout(timeout);
      if (error.name === "AbortError") closeCamera();
      else fallback();
    }
  };
  stop.onclick = closeCamera;
  if (record) record.onclick = async () => {
    if (recorder) {
      if (recorder.state === "recording") {
        record.disabled = true;
        recorder.stop();
      }
      return;
    }
    const current = generation;
    record.disabled = sound.firstElementChild.disabled = true;
    try {
      if (sound.firstElementChild.checked) {
        note.textContent = "等待麦克风授权。可点「关闭相机」取消。";
        timeout = setTimeout(() => {
          offerFile("video", "浏览器未返回麦克风。请重新点「录像」，取消「同时录音」后重试。");
        }, 20000);
        const audio = await navigator.mediaDevices.getUserMedia({audio:true,video:false});
        if (current !== generation) { audio.getTracks().forEach(track => track.stop()); return; }
        clearTimeout(timeout);
        microphone = audio;
      }
      const tracks = [...stream.getVideoTracks(), ...(microphone?.getAudioTracks() || [])];
      const mimeType = ["video/mp4","video/webm"].find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw Error("当前浏览器无法录制 MP4 或 WebM。可使用系统录像。");
      const writer = new MediaRecorder(new MediaStream(tracks), {mimeType});
      const chunks = [];
      let bytes = 0;
      writer.ondataavailable = ({data}) => {
        if (current !== generation || !data.size) return;
        chunks.push(data);
        bytes += data.size;
        if (bytes >= 48 * 1024 * 1024 && writer.state === "recording") {
          record.disabled = true;
          writer.stop();
        }
      };
      writer.onerror = () => {
        if (current !== generation) return;
        offerFile("video", "录像中断，请重试或使用系统录像。");
      };
      writer.onstop = async () => {
        if (current !== generation) return;
        closeCamera();
        if (!bytes || bytes > 50 * 1024 * 1024) {
          offerFile("video", bytes ? "视频超过 50 MB，请缩短后重录。" : "没有录到画面，请重试。");
          return;
        }
        const name = mimeType === "video/mp4" ? "camera.mp4" : "camera.webm";
        await receive([new File(chunks, name, {type:mimeType})]);
      };
      recorder = writer;
      writer.start(1000);
      record.disabled = false;
      record.textContent = "结束并使用录像";
      stop.textContent = "取消录像";
      note.textContent = microphone ? "正在录像和录音。" : "正在录制无声视频。";
    } catch (error) {
      if (current !== generation) return;
      offerFile("video", error.name === "NotAllowedError" ? "麦克风未获授权。可重新点「录像」，取消「同时录音」后录制。" :
        "录像未能启动。请重新点「录像」或使用系统录像。");
    }
  };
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
    } catch { if (options.isConnected && current === generation) offerFile("photo", "未能读取拍摄画面，请重试或使用系统相机。"); }
    finally { shot.disabled = false; }
  };
  for (const input of field.querySelectorAll("input[type=file]")) {
    input.oncancel = closeCamera;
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
    gallery.disabled = disabled;
    if (movie) movie.disabled = disabled;
    if (disabled) closeCamera();
  };
}

function mountDraft(container, question) {
  container.innerHTML = `<details class="draft-paper"><summary>草稿纸</summary>
    <p class="meta">每题保存一张，重新上传会替换原图。</p>
    <div class="draft-actions"><button type="button" class="media-picker outline" data-camera data-touch-label="拍照" title="拍照上传草稿" aria-label="拍照上传草稿"><svg class="action-glyph" aria-hidden="true" viewBox="0 0 24 24"><use href="/action-icons.svg#camera"/></svg></button>
    <button type="button" class="media-picker outline" data-gallery data-touch-label="相册" title="从相册选择草稿照片" aria-label="从相册选择草稿照片"><svg class="action-glyph" aria-hidden="true" viewBox="0 0 24 24"><use href="/action-icons.svg#photo"/></svg></button></div>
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
