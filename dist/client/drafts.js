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
    image.src = url;
    await image.decode().catch(() => { throw Error("无法读取这张照片，请选择 JPEG、PNG 或其他浏览器支持的图片。"); });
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
  return `<span class="media-picker outline">拍照<input type="file" aria-label="拍照" accept="image/*" capture="environment"></span>
    <span class="media-picker outline">录像<input type="file" aria-label="录像" accept="video/*" capture="environment"></span>
    <span class="media-picker outline">从相册选择<input type="file" aria-label="从相册选择" accept="image/*,video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"></span>`;
}

function mountDraft(container, question) {
  container.innerHTML = `<details class="draft-paper"><summary>草稿纸</summary>
    <p class="meta">每题保存一张，重新上传会替换原图。</p>
    <div class="draft-actions"><span class="media-picker outline" data-touch-label="拍照" title="拍照上传草稿"><svg class="action-glyph" aria-hidden="true" viewBox="0 0 24 24"><use href="/action-icons.svg#camera"/></svg><input type="file" aria-label="拍照上传草稿" accept="image/*" capture="environment"></span>
    <span class="media-picker outline" data-touch-label="相册" title="从相册选择草稿照片"><svg class="action-glyph" aria-hidden="true" viewBox="0 0 24 24"><use href="/action-icons.svg#photo"/></svg><input type="file" aria-label="从相册选择草稿照片" accept="image/*"></span></div>
    <p class="meta" role="status"></p><img alt="本题草稿纸" hidden></details>`;
  const details = container.firstElementChild;
  const status = details.querySelector('[role="status"]');
  const preview = details.querySelector("img");
  const inputs = details.querySelectorAll("input[type=file]");
  const busy = value => inputs.forEach(input => input.disabled = value);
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
  for (const input of inputs) {
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      input.value = "";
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
    };
  }
}
