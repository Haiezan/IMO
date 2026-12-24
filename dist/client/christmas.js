// One season only. Local device time zones do not change the Beijing cutoff.
(() => {
  const end = Date.parse("2027-01-01T00:00:00+08:00");
  if (Date.now() >= end) return;

  const theme = document.createElement("link");
  theme.rel = "stylesheet";
  theme.href = "/christmas.css?v=20261224-1";
  theme.media = "screen";
  document.head.append(theme);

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
    window.removeEventListener("pageshow", checkTime);
    document.removeEventListener("visibilitychange", checkTime);
  }
  window.addEventListener("pageshow", checkTime);
  document.addEventListener("visibilitychange", checkTime);
  checkTime();
})();
