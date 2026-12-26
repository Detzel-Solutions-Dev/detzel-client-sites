// Free 30-day pilot request form. Sends one lead to the Detzel Leads system for this product.
(function () {
  var ENDPOINT = "https://leads.detzelsolutions.com/v1/lead";
  var forms = document.querySelectorAll("form.pilot-request");
  Array.prototype.forEach.call(forms, function (form) {
    var key = form.getAttribute("data-key");
    var product = form.getAttribute("data-product") || "";
    var statusEl = form.querySelector(".pr-status");
    var button = form.querySelector("button[type=submit]");
    var label = button.textContent;
    button.disabled = false;
    function say(text, kind) { statusEl.textContent = text; statusEl.className = "pr-status" + (kind ? " " + kind : ""); }
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (button.disabled || !form.reportValidity()) return;
      var data = new FormData(form);
      var get = function (k) { var v = data.get(k); return typeof v === "string" ? v.trim() : ""; };
      if (!get("name") || !get("email")) { say("Please enter your name and email.", "err"); return; }
      var lines = ["Free 30-day pilot request: " + product];
      if (get("company")) lines.push("Company: " + get("company"));
      if (get("message")) lines.push("", get("message"));
      var payload = {
        client_key: key, _page: location.pathname, _gotcha: get("_gotcha"),
        name: get("name"), email: get("email"), phone: get("phone"),
        message: lines.join("\n")
      };
      button.disabled = true; button.textContent = "Sending…"; say("");
      var controller = typeof AbortController === "function" ? new AbortController() : null;
      var timer = setTimeout(function () { if (controller) controller.abort(); }, 15000);
      fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: controller ? controller.signal : undefined })
        .then(function (res) {
          clearTimeout(timer);
          if (res.ok) { return res.json().catch(function(){return null;}).then(function(result){ if (result && (result.ok === false || result.success === false || result.error)) { say("Sorry, that didn't go through. Please email jaxon@detzelsolutions.com instead.", "err"); button.disabled = false; button.textContent = label; return; } form.reset(); say("Thank you. Your request was accepted. If needed, email us using the link below.", "ok"); button.textContent = "Request sent"; }); }
          say(res.status === 429 ? "Too many requests from this device. Please try again in a few minutes." : res.status === 400 ? "Please check the form and try again." : "Sorry, that didn't go through. Please email jaxon@detzelsolutions.com instead.", "err");
          button.disabled = false; button.textContent = label;
        })
        .catch(function () {
          clearTimeout(timer);
          say("Sorry, that didn't go through. Please email jaxon@detzelsolutions.com instead.", "err");
          button.disabled = false; button.textContent = label;
        });
    });
  });
})();
