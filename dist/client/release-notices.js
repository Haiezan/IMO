"use strict";
(() => {
  const strip = document.querySelector(".release-strip");
  const dialog = document.getElementById("release-details");
  const track = strip.querySelector(".release-track");
  const open = strip.querySelector(".release-open");
  const pause = strip.querySelector(".release-pause");
  const titles = [...dialog.querySelectorAll("article h3")].map(node => node.textContent);
  for (const title of [...titles, titles[0]]) {
    const line = document.createElement("span");
    line.textContent = title;
    track.append(line);
  }
  open.addEventListener("click", () => dialog.showModal());
  pause.addEventListener("click", () => {
    const paused = strip.toggleAttribute("data-paused");
    pause.textContent = paused ? "▷" : "Ⅱ";
    pause.title = paused ? "继续滚动" : "暂停滚动";
    pause.setAttribute("aria-label", pause.title);
  });
})();
