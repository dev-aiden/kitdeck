(() => {
  const key = Symbol.for("reynr.frame");
  if (!window[key]) return;
  for (const [name, own] of window[key]) {
    delete window[name];
    if (own) Object.defineProperty(window, name, own);
  }
  delete window[key];
  delete window.addEventListener; // the real one is on EventTarget
})();
