/* Runs before first paint. Marks the page as JavaScript-enabled so entrance animations can
   start from a hidden state, and undoes that if the main script fails to start, so content
   is never left invisible. Also applies the app's "reduce motion" preference. */
(function () {
  var d = document.documentElement;
  d.classList.remove("no-js");
  d.classList.add("js");
  try { if (localStorage.getItem("rs:reduceMotion") === "1") d.classList.add("reduce-motion"); } catch (e) { /* storage blocked */ }
  setTimeout(function () {
    if (!window.__rsReady) { d.classList.remove("js"); d.classList.add("no-js"); }
  }, 3500);
})();
