const attemptClock = (() => {
  let key = "", accumulated = 0, started = null, interval;
  const elapsed = () => accumulated + (started === null ? 0 : performance.now() - started);
  function paint() {
    const display = document.getElementById("attempt-time");
    if (display) display.textContent = formatDuration(elapsed());
  }
  function pause() {
    if (started === null) return;
    accumulated = elapsed();
    started = null;
    clearInterval(interval);
    sessionStorage.setItem(key, String(Math.round(accumulated)));
    paint();
  }
  function resume() {
    if (!key || started !== null || document.hidden) return;
    started = performance.now();
    interval = setInterval(paint, 250);
    paint();
  }
  function leave() {
    pause();
    key = "";
  }
  function start(sessionKey, id, savedMs = 0) {
    const next = cacheKey + ":time:" + sessionKey + ":" + id;
    if (next !== key) {
      leave();
      key = next;
      accumulated = Math.max(Number(sessionStorage.getItem(key)) || 0, savedMs);
    }
    paint();
    resume();
  }
  function finish() {
    pause();
    sessionStorage.removeItem(key);
    key = "";
    return Math.round(accumulated);
  }
  document.addEventListener("visibilitychange", () => document.hidden ? pause() : resume());
  window.addEventListener("pagehide", pause);
  window.addEventListener("pageshow", resume);
  return { start, leave, finish, elapsed };
})();
function formatDuration(ms) {
  if (!Number.isFinite(ms)) return "未记录";
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + "分" + String(seconds % 60).padStart(2, "0") + "秒";
}
