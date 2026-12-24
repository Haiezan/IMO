// One season only. Local device time zones do not change the Beijing cutoff.
(() => {
  const end = Date.parse("2027-01-01T00:00:00+08:00");
  if (Date.now() >= end) return;

  const theme = document.createElement("link");
  theme.rel = "stylesheet";
  theme.href = "/christmas.css?v=20261224-2";
  theme.media = "screen";
  document.head.append(theme);
  const stopMusic = holidayMusic();

  // Check again when a suspended tab or a page from the back/forward cache returns.
  let timer;
  function checkTime() {
    clearTimeout(timer);
    const remaining = end - Date.now();
    if (remaining > 0) {
      timer = setTimeout(checkTime, Math.min(remaining, 3600000));
      return;
    }
    theme.remove();
    stopMusic();
    window.removeEventListener("pageshow", checkTime);
    document.removeEventListener("visibilitychange", checkTime);
  }
  window.addEventListener("pageshow", checkTime);
  document.addEventListener("visibilitychange", checkTime);
  checkTime();

  function holidayMusic() {
    const host = document.querySelector(".login-form, .account-strip, .rail-tools");
    if (!host) return () => {};
    const key = "atlas-ui:christmas-music-2026";
    const player = new Audio();
    player.loop = true;
    player.preload = "none";
    player.hidden = true;
    player.className = "christmas-track";
    document.body.append(player);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "christmas-music";
    button.textContent = "♫";
    host.prepend(button);
    const events = new AbortController();
    const options = {signal: events.signal};
    let enabled = true, blocked = false, quiet = false;
    let track, pending;
    try { enabled = localStorage.getItem(key) !== "off"; } catch {}

    function label() {
      const playing = !player.paused;
      const action = !enabled || blocked ? "播放圣诞音乐" : "关闭圣诞音乐";
      button.title = enabled && quiet ? "当前环节暂停圣诞音乐，点击关闭" : action;
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-pressed", String(playing));
    }
    function sync() {
      if (!enabled || document.hidden || quiet || Date.now() >= end) {
        player.pause();
        pending = null;
      } else {
        if (player.getAttribute("src") !== track) {
          player.pause();
          player.src = track;
          pending = null;
        }
        if (player.paused && !pending) {
          // A fast route change can cancel play() before its promise settles.
          const request = pending = player.play();
          request.then(() => {
            if (pending === request) blocked = false;
          }, error => {
            if (pending === request && error.name !== "AbortError") blocked = true;
          }).finally(() => {
            if (pending === request) pending = null;
            label();
          });
        }
      }
      label();
    }
    button.addEventListener("click", () => {
      enabled = (blocked && !quiet) || !enabled;
      blocked = false;
      try { localStorage.setItem(key, enabled ? "on" : "off"); } catch {}
      sync();
    }, options);
    // Browsers can require an explicit gesture even after a successful login.
    function unlock(event) {
      if (blocked && event.target !== button) sync();
    }
    for (const type of ["pointerdown", "keydown", "click"]) {
      document.addEventListener(type, unlock, {...options, capture: true});
    }
    window.addEventListener("storage", event => {
      if (event.key === key) {
        enabled = event.newValue !== "off";
        blocked = false;
        sync();
      }
    }, options);
    document.addEventListener("visibilitychange", sync, options);
    window.addEventListener("pagehide", () => player.pause(), options);
    window.addEventListener("pageshow", sync, options);

    // Watch route changes and game mounts only. Never observe animation frames or score updates.
    const parkObserver = new MutationObserver(updateScene);
    const routeObserver = new MutationObserver(() => {
      parkObserver.disconnect();
      const park = document.getElementById("park");
      if (park) parkObserver.observe(park, {childList: true});
      updateScene();
    });
    function updateScene() {
      track = document.querySelector('#nav .active[data-go="games"]')
        ? "/christmas-park.mp3?v=20261224-3"
        : "/christmas-box.mp3?v=20261224-3";
      quiet = Boolean(document.querySelector(
        '#nav .active:is([data-go="english"],[data-go="chinese"],[data-go="oral"]), ' +
        '#question-audio, #word-audio, .voice-bilingual[open], .flight-stage, .mc-game, ' +
        '.sc-game, .ski-game, .pi-root, .battlefield, .rt-field'
      ));
      sync();
    }
    // Partner Isles mounts its fullscreen dialog directly under the body.
    for (const node of document.querySelectorAll("body, #nav, #main, #dialog")) {
      routeObserver.observe(node, {childList: true, attributes: true, attributeFilter: ["open"]});
    }
    updateScene();
    return () => {
      events.abort();
      parkObserver.disconnect();
      routeObserver.disconnect();
      player.pause();
      player.removeAttribute("src");
      player.load();
      player.remove();
      button.remove();
    };
  }
})();
