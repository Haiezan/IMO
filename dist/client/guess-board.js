/* Everyone sees the same 960 × 600 paper. Only the current painter captures ink. */
"use strict";
(() => {
  const WIDTH = 960, HEIGHT = 600, WHITE = "#ffffff";
  const palette = [
    ["墨蓝", "#283651"], ["大红", "#ec574d"], ["橙色", "#f88d35"], ["金黄", "#ffce35"],
    ["草绿", "#24a770"], ["天蓝", "#328be6"], ["葡萄紫", "#8859cf"], ["栗棕", "#955634"]
  ];
  const icons = {
    eraser: "M4 13 14 3q1-1 2 0l5 5q1 1 0 2L11 20H8l-5-5q-1-1 1-2ZM9 8l7 7M10 20h11",
    undo: "m9 4-6 6 6 6M4 10h9q8 0 8 9",
    clear: "M5 8l1 11q0 2 2 2h8q2 0 2-2l1-11M3 5h18M9 5V3h6v2M10 10v6M14 10v6"
  };

  function ink(ctx, {points, color, size}) {
    if (!points.length) return;
    ctx.beginPath();
    if (points.length === 1) {
      ctx.fillStyle = color;
      ctx.arc(...points[0], size / 2, 0, 2 * Math.PI);
      ctx.fill();
      return;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
    ctx.stroke();
  }

  window.createGuessBoard = function createGuessBoard(root, send) {
    const board = document.createElement("div");
    board.className = "dg-board";
    board.innerHTML = `
      <div class="dg-paper"><canvas role="img" aria-label="你画我猜画板"></canvas></div>
      <div class="dg-tools" hidden>
        <div class="dg-colors" role="group" aria-label="画笔颜色">
          ${palette.map(([name, color]) => `<button type="button" data-dg-color="${color}"
            style="--swatch:${color}" title="${name}" aria-label="${name}画笔"></button>`).join("")}
        </div>
        <div class="dg-sizes" role="group" aria-label="画笔粗细">
          ${[[4, "细"], [8, "中"], [18, "粗"]].map(([size, name]) => `<button type="button"
            data-dg-size="${size}" style="--dot:${size + 2}px" aria-label="${name}笔" title="${name}笔"></button>`).join("")}
        </div>
        <div class="dg-edits" role="group" aria-label="修改画面">
          ${[["eraser", "橡皮"], ["undo", "撤销"], ["clear", "清空"]].map(([tool, name]) => `
            <button type="button" data-dg-tool="${tool}" title="${name}">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[tool]}"/></svg>
              <span>${name}</span>
            </button>`).join("")}
        </div>
      </div>`;
    root.replaceChildren(board);
    const canvas = board.querySelector("canvas"), tools = board.querySelector(".dg-tools");
    const undo = board.querySelector("[data-dg-tool=undo]");
    const clear = board.querySelector("[data-dg-tool=clear]");
    const eraser = board.querySelector("[data-dg-tool=eraser]");
    const ratio = Math.min(2, Math.ceil(window.devicePixelRatio || 1));
    const surface = element => {
      element.width = WIDTH * ratio;
      element.height = HEIGHT * ratio;
      const ctx = element.getContext("2d", {alpha:false});
      ctx.scale(ratio, ratio);
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.fillStyle = WHITE;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      return ctx;
    };
    const ctx = surface(canvas), paper = surface(document.createElement("canvas"));
    let turn, revision = -1, canDraw = false, done = false;
    let color = palette[0][1], size = 8, erasing = false, hasInk = false;
    let active, frame, flushTimer, clearTimer;
    const pending = new Set();

    // Redraw the whole history only when the room sends a new revision. Local
    // pointer moves reuse the cached paper and preview unconfirmed strokes.
    function refresh() {
      if (frame || done) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        ctx.drawImage(paper.canvas, 0, 0, WIDTH, HEIGHT);
        for (const stroke of pending) ink(ctx, stroke);
        if (active) ink(ctx, active.stroke);
      });
    }
    function updateTools() {
      for (const b of tools.querySelectorAll("[data-dg-color]")) {
        b.setAttribute("aria-pressed", !erasing && b.dataset.dgColor === color);
      }
      for (const b of tools.querySelectorAll("[data-dg-size]")) {
        b.setAttribute("aria-pressed", !erasing && Number(b.dataset.dgSize) === size);
      }
      eraser.setAttribute("aria-pressed", erasing);
      undo.disabled = clear.disabled = !hasInk || Boolean(active) || pending.size > 0;
    }
    function confirmClear(arm = false) {
      clearTimeout(clearTimer);
      clearTimer = arm ? setTimeout(() => confirmClear(), 3000) : null;
      clear.classList.toggle("dg-confirm", arm);
      clear.querySelector("span").textContent = arm ? "确定" : "清空";
    }
    tools.onclick = event => {
      const button = event.target.closest("button");
      if (!button || !canDraw || button.disabled || active) return;
      const {dgColor, dgSize, dgTool} = button.dataset;
      if (dgTool === "clear" && !clearTimer) return confirmClear(true);
      confirmClear();
      if (dgTool === "clear" || dgTool === "undo") {
        send(dgTool, {});
        return;
      }
      if (dgColor) color = dgColor;
      if (dgSize) size = Number(dgSize);
      erasing = dgTool === "eraser" && !erasing;
      updateTools();
    };

    // Keep one shared endpoint between adjacent segments. Their common group
    // lets the server undo a long physical stroke in one operation.
    function flush(final) {
      clearTimeout(flushTimer);
      flushTimer = null;
      const stroke = active.stroke;
      if (stroke.points.length === 1 && active.split) return;
      if (!final) {
        active.stroke = {...stroke, points:[stroke.points.at(-1)]};
        active.split = true;
      }
      pending.add(stroke);
      send("stroke", {stroke}).finally(() => {
        if (!pending.delete(stroke)) return;
        refresh();
        updateTools();
      });
    }
    function append(event) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const samples = event.getCoalescedEvents?.();
      for (const sample of samples?.length ? samples : [event]) {
        const x = Math.min(WIDTH, Math.max(0, Math.round((sample.clientX - rect.left) * WIDTH / rect.width)));
        const y = Math.min(HEIGHT, Math.max(0, Math.round((sample.clientY - rect.top) * HEIGHT / rect.height)));
        const points = active.stroke.points, last = points.at(-1);
        if (last && Math.abs(x - last[0]) + Math.abs(y - last[1]) < 2) continue;
        points.push([x, y]);
        if (points.length === 180) flush(false);
      }
      if (!flushTimer) flushTimer = setTimeout(() => flush(false), 250);
      refresh();
    }
    function finish(event) {
      if (!active || event.pointerId !== active.id) return;
      if (event.type === "pointerup") append(event);
      flush(true);
      active = null;
      updateTools();
      refresh();
    }
    function resetInput() {
      clearTimeout(flushTimer);
      flushTimer = null;
      if (active && canvas.hasPointerCapture(active.id)) canvas.releasePointerCapture(active.id);
      active = null;
      pending.clear();
      confirmClear();
    }
    canvas.onpointerdown = event => {
      if (!canDraw || event.button !== 0 || active) return;
      event.preventDefault();
      confirmClear();
      canvas.setPointerCapture(event.pointerId);
      active = {id:event.pointerId, stroke:{
        group:1 + Math.floor(Math.random() * 2147483647),
        color:erasing ? WHITE : color, size:erasing ? 40 : size, points:[]
      }};
      append(event);
      updateTools();
    };
    canvas.onpointermove = event => {
      if (active && event.pointerId === active.id) append(event);
    };
    canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = finish;

    return {
      sync(state) {
        if (done) return;
        const changed = turn !== state.turn;
        if (!changed && state.revision < revision) return;
        if (changed || (canDraw && !state.canDraw)) {
          resetInput();
          erasing = false;
          refresh();
        }
        if (changed || (state.strokes && revision !== state.revision)) {
          paper.fillStyle = WHITE;
          paper.fillRect(0, 0, WIDTH, HEIGHT);
          for (const stroke of state.strokes || []) ink(paper, stroke);
          hasInk = Boolean(state.strokes?.length);
          revision = state.strokes ? state.revision : -1;
          refresh();
        }
        turn = state.turn;
        canDraw = Boolean(state.canDraw);
        tools.hidden = !canDraw;
        canvas.classList.toggle("dg-writable", canDraw);
        updateTools();
      },
      destroy() {
        done = true;
        canDraw = false;
        resetInput();
        cancelAnimationFrame(frame);
        canvas.width = paper.canvas.width = 0;
        board.remove();
      }
    };
  };
})();
