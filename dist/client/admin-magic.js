"use strict";
(() => {
  const mode = document.documentElement.dataset.magic;
  if (!["1", "archive"].includes(mode)) return;
  const archive = mode === "archive";
  const base = "/api/admin/magic/";
  const url = (route, data) => base + route + "?" + new URLSearchParams(data);
  const get = (route, data) => api(url(route, data));
  const bytes = n => n < 1024 * 1024 ? Math.ceil(n / 1024) + " KiB" : (n / 1024 / 1024).toFixed(1) + " MiB";
  const styles = {hand:"手绘", cartoon:"卡通", book:"绘本", watercolor:"水彩"};
  const strengths = {light:"轻度美化", creative:"创意增强", bold:"大胆想象"};

  function notice(text = "") {
    const p = node("p", text, "magic-notice");
    p.setAttribute("role", "status");
    return p;
  }

  async function settings(view, student) {
    const owner = student.id;
    const {policy, usage:u, counts:c, bytes:size, img2img} = await get("settings", {owner});
    const box = panel("创作权限与奖励");
    const form = node("form");
    const flags = node("div", null, "magic-options");
    const controls = {};
    for (const [name, title] of [["drawing","允许绘画"], ["vision","家庭电脑识物"],
                                 ["beautify","图片美化"], ["rewards","每日首次原创奖励"]]) {
      const label = node("label"), input = node("input");
      input.type = "checkbox";
      input.name = name;
      input.checked = policy[name];
      label.append(input, title);
      flags.append(label);
      controls[name] = input;
    }
    const limits = node("div", null, "toolbar");
    for (const [name, title, max] of [["daily","每日美化能量",30],["monthly","每月美化能量",300],
                                      ["points","奖励积分",10],["xp","奖励经验",10]]) {
      const input = field(limits, title + "（0–" + max + "）", name, null, policy[name], "number");
      input.min = 0;
      input.max = max;
      input.required = true;
      controls[name] = input;
    }
    const save = node("button", "保存设置", "primary"), result = notice();
    const status = node("div", null, "toolbar");
    status.append(save, result);
    const active = (c.Pending || 0) + (c.Queued || 0) + (c.Running || 0);
    const read = input => input.type === "checkbox" ? input.checked : input.valueAsNumber;
    let busy = false;
    function sync() {
      const {drawing, vision, beautify, rewards, daily, monthly} = controls;
      if (!drawing.checked) vision.checked = false;
      if (!vision.checked) beautify.checked = false;
      for (const input of Object.values(controls)) input.disabled = archive || busy;
      vision.disabled ||= !drawing.checked;
      beautify.disabled ||= !vision.checked;
      controls.points.disabled ||= !rewards.checked;
      controls.xp.disabled ||= !rewards.checked;
      daily.setCustomValidity(read(daily) > read(monthly) ? "每日能量不能超过每月能量。" : "");
      save.disabled = archive || busy || Object.entries(controls).every(([k,input]) => read(input) === policy[k]);
    }
    form.oninput = () => { result.textContent = ""; sync(); };
    form.onsubmit = async e => {
      e.preventDefault();
      if (save.disabled || !form.reportValidity()) return;
      if (active && !confirm("更改设置会使之前提交的任务失去授权。仍要保存吗？")) return;
      const data = {owner, revision:policy.revision};
      for (const [k,input] of Object.entries(controls)) data[k] = read(input);
      busy = true;
      sync();
      try {
        Object.assign(policy, await api(base + "settings", data));
        if (view.isConnected) {
          await renderRoute();
          const saved = document.querySelector("main .magic-notice");
          if (saved && saved.dataset.student === owner) saved.textContent = "已保存设置。";
        }
      } catch (err) {
        result.textContent = err.message;
      } finally {
        busy = false;
        sync();
      }
    };
    result.dataset.student = owner;
    form.append(flags, node("p", "暂停绘画会同时关闭识物和美化，已保存的作品仍可查看。入园条件和每日游戏时长沿用游戏乐园设置。","muted"),
      limits, node("p", "美化每次预留 1 点能量，成功后结算，未完成会释放。识物单独限次。仅每日首次符合条件的原创绘画可得积分和经验，累计积分还可能触发家庭赠星。","muted"));
    if (!archive) form.append(status);
    sync();
    box.append(form);
    const stats = panel("任务与用量");
    const cost = new Intl.NumberFormat("zh-CN", {style:"currency", currency:u.currency}).format(u.cost);
    stats.append(metrics([["排队中",c.Queued || 0],["处理中",c.Running || 0],["待审核",c.Pending || 0],["已完成",c.Completed || 0],
                          ["失败",c.Failed || 0],["取消 / 过期",(c.Cancelled || 0) + " / " + (c.Expired || 0)],["作品与任务存储",bytes(size)],["模型调用费用",cost]]),
      table(["周期","美化能量已用","预留","额度","识物已用及预留"], [
        ["今天",u.usedToday,u.reservedToday,u.daily,u.visionToday + " / 12"],
        ["本月",u.usedMonth,u.reservedMonth,u.monthly,u.visionMonth + " / 180"]]),
      node("p", "当前仅使用家庭电脑，费用不含设备和电费。识物与配色需要本机视觉模型。" +
        (img2img ? "本机已配置图生图，新图须经监护人审核。" : "当前未启用图生图。"), "muted"));
    view.append(box, stats);
  }

  function openReview(view, student, item) {
    const owner = student.id, id = item.id;
    const box = node("div", null, "magic-review");
    const image = node("img");
    image.alt = "待审核的美化结果";
    const bar = node("div", null, "toolbar");
    const result = notice("正在读取新图…");
    const dialog = document.querySelector("#drawer");
    let loaded = false, busy = false;
    async function decide(approved) {
      if (archive || busy || !loaded || !view.isConnected || !box.isConnected || !dialog.open) return;
      if (!confirm(approved ? "确认这幅图适合孩子查看，并允许显示？" : "确认不通过并删除这张新图？")) return;
      busy = true;
      accept.disabled = decline.disabled = true;
      try {
        await api(base + "review", {owner, id, approved});
        if (view.isConnected && box.isConnected && dialog.open) {
          dialog.close();
          await renderRoute();
        }
      } catch (err) {
        result.textContent = err.message;
      } finally {
        busy = false;
        accept.disabled = decline.disabled = false;
      }
    }
    const accept = node("button", "通过并展示给孩子", "primary");
    const decline = node("button", "不通过");
    accept.disabled = decline.disabled = true;
    accept.onclick = () => decide(true);
    decline.onclick = () => decide(false);
    if (!archive) bar.append(accept, decline);
    box.append(node("p","请检查画面是否适龄，是否包含真实姓名、联系方式或其他隐私。不通过时只删除这张新图，原画会保留。"), image, result, bar);
    showDrawer(student.name + " · 审核新图", box);
    dialog.addEventListener("close", () => {
      image.removeAttribute("src");
      box.remove();
    }, {once:true});
    image.onload = () => {
      loaded = true;
      result.textContent = "";
      accept.disabled = decline.disabled = false;
    };
    image.onerror = () => { result.textContent = "图片读取失败，请关闭详情后刷新列表。"; };
    image.src = url("preview", {owner, id});
  }

  async function review(view, student) {
    const {items} = await get("review", {owner:student.id});
    const box = panel("待审核的新图 · " + items.length);
    if (!items.length) box.append(node("p", "当前没有待审核的新图。", "muted"));
    else box.append(table(["提交时间","风格与程度","创作主题","审核"], items.map(item => [
      localTime(item.created), styles[item.style] + " · " + strengths[item.strength],
      item.subject || "未填写", action("查看新图", () => openReview(view, student, item))
    ])));
    view.append(box);
  }

  async function download(view, owner, work, kind) {
    const response = await fetch(url("asset", {owner,id:work.id,version:work.version,kind}), {cache:"no-store"});
    if (!response.ok) throw Error((await response.json().catch(() => ({}))).error || "下载失败，请刷新后重试。");
    const blob = await response.blob(), zip = kind === "bundle";
    if (blob.type !== (zip ? "application/zip" : "image/png")) throw Error("文件格式不正确，请重试。");
    if (!view.isConnected) return;
    const href = URL.createObjectURL(blob);
    const a = link("下载", href);
    a.download = work.title.replace(/[\\/:*?"<>|]/g, "_") + "-v" + work.version + (zip ? ".zip" : ".png");
    view.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30000);
  }

  async function works(view, student, p) {
    const owner = student.id, params = {owner, tab:"works"};
    const filters = {kind:p.kind || "all", sort:p.sort || "updated", q:p.q || ""};
    const form = filterForm("magic", params, [
      ["作品名称","q",null,filters.q,"search"],
      ["类型","kind",[["all","全部"],["drawing","绘画"],["draft","草稿"],["image","美化图"],["favorite","收藏"]],filters.kind],
      ["排序","sort",[["updated","最近修改"],["created","最近创建"],["title","作品名称"],["favorite","收藏优先"]],filters.sort]
    ]);
    form.elements.q.maxLength = 60;
    const canDownload = student.scopes.includes("download");
    view.append(form);
    const {items,total,page,usage,limit} = await get("works", {...filters, owner, action:"list", page:p.page || 1});
    view.append(node("p", "共 " + total + " 件，作品存储 " + bytes(usage) + " / " + bytes(limit) +
      (canDownload ? "。作品包包含图层和原始画布数据，请妥善保管。" : "。当前仅有缩略图查看权限。"), "muted"));
    const gallery = node("div", null, "magic-gallery");
    for (const item of items) {
      const card = node("article", null, "panel");
      const image = node("img");
      image.loading = "lazy";
      image.alt = item.title + "的缩略图";
      image.src = url("asset", {owner, id:item.id, version:item.version, kind:"thumb"});
      const tag = item.draft ? "草稿" : item.kind === "image" ? "美化图" : "绘画";
      card.append(image, node("h3", item.title), node("div", tag + " · 第 " + item.version + " 版" + (item.favorite ? " · 已收藏" : "")),
        node("small",localTime(item.updated)));
      if (canDownload) {
        const buttons = node("div", null, "toolbar");
        buttons.append(action("下载 PNG", () => download(view, owner, item, "image")),
                       action("作品包 ZIP", () => download(view, owner, item, "bundle")));
        card.append(buttons);
      }
      gallery.append(card);
    }
    view.append(gallery, pager("magic", {...params, ...filters, page}, total, 20));
  }

  async function show(view, p) {
    view.className = "magic-admin";
    view.append(node("h1","神笔马良"));
    if (archive) view.append(node("p","画室已暂停，当前仅可查看和按授权下载。","chip"));
    const {students} = await get("students");
    if (!students.length) {
      view.append(node("p","当前账号没有画室监护权限。请在家庭主机上为指定学生分配权限。"));
      return;
    }
    const student = p.owner ? students.find(s => s.id === p.owner) : students[0];
    if (!student) {
      view.append(node("p","找不到已授权的学生。"), link("返回画室管理", "#magic"));
      return;
    }
    const tools = node("div", null, "toolbar");
    const select = field(tools,"学生账号","owner",students.map(s => [s.id,s.name]),student.id);
    select.onchange = () => { location.hash = routeUrl("magic", {owner:select.value}); };
    tools.append(action("刷新", renderRoute));
    view.append(tools);
    const pages = [
      ["settings","画室设置与用量","manage",settings],
      ["review","新图审核","review",review],
      ["works","作品浏览","view",works]
    ].filter(([, ,scope]) => student.scopes.includes(scope));
    if (!pages.length) {
      view.append(node("p","浏览或下载作品需要单独授予查看权限。"));
      return;
    }
    const page = pages.find(([key]) => key === p.tab) || pages[0];
    view.append(tabs(pages.map(([tab,label]) => [tab,label,routeUrl("magic",{owner:student.id,tab})]), page[0]));
    await page[3](view, student, p);
  }

  window.MagicAdmin = {show};
  document.querySelector('nav a[href="#settings"]').before(link("神笔马良","#magic"));
})();
