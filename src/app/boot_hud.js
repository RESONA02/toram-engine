(() => {
  const fpsVal = document.getElementById("fps-val");
  const fpsMini = document.getElementById("fps-mini");
  if (fpsVal && fpsMini && typeof MutationObserver !== "undefined") {
    const syncFps = () => {
      const raw = fpsVal.textContent || "";
      const shortTxt = raw.indexOf("(") >= 0 ? raw.slice(0, raw.indexOf("(")).trim() : raw.trim();
      fpsMini.textContent = shortTxt || "-- FPS";
    };
    new MutationObserver(syncFps).observe(fpsVal, { childList: true, characterData: true, subtree: true });
  }
})();
