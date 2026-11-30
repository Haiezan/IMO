"use strict";
const atlasPreferences = (() => {
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  function get(key, fallback) {
    try { return localStorage.getItem("atlas-ui:" + key) || fallback; }
    catch { return fallback; }
  }
  function apply() {
    const choice = get("theme", "system");
    root.dataset.theme = choice === "system" ? (system.matches ? "dark" : "light") : choice;
    root.dataset.motion = get("motion", "system");
  }
  function set(key, value) {
    localStorage.setItem("atlas-ui:" + key, value);
    apply();
  }
  system.addEventListener?.("change", apply);
  window.addEventListener("storage", apply);
  apply();
  return {get, set};
})();

if (window.isSecureContext && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/atlas-worker.js").catch(() => {});
  }, {once:true});
}
