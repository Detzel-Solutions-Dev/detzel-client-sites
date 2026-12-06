/*
 * Detzel Leads: shared Cloudflare Turnstile check for a client's contact form.
 *
 * One <script> tag on the client's page loads this file. Its settings come from
 * that tag's data attributes (written by the Detzel dashboard when you press
 * "Connect Turnstile"):
 *   data-client-key  the client's key (sent with every lead)
 *   data-sitekey     the public Turnstile site key (safe to show)
 *   data-endpoint    where leads are sent
 *   data-phone       the business phone, shown if the check cannot load
 *   data-action      the Turnstile action name ("lead")
 *   data-mode        "submit" (default): this script sends the form, once, with the token.
 *                    "widget": the site's own form code sends the lead. This script only
 *                    shows the check inside the form, so the hidden field
 *                    "cf-turnstile-response" is there for the site's code to send.
 *                    It never sends anything itself in this mode.
 *
 * Exactly one lead is sent per submit: the dashboard only picks "submit" for forms
 * that have no sending code of their own, and "widget" for forms whose own code
 * already sends the token.
 *
 * If the check cannot load, the visitor sees a message with the phone number.
 * It never stores or logs anything.
 */
(function () {
  "use strict";

  var tag = document.currentScript;
  if (!tag) {
    var all = document.querySelectorAll('script[src*="turnstile-lead.js"]');
    tag = all[all.length - 1];
  }
  if (!tag) return;

  var cfg = {
    clientKey: tag.getAttribute("data-client-key") || "",
    siteKey: tag.getAttribute("data-sitekey") || "",
    endpoint: tag.getAttribute("data-endpoint") || "https://leads.detzelsolutions.com/v1/lead",
    phone: tag.getAttribute("data-phone") || "",
    action: tag.getAttribute("data-action") || "lead",
    mode: tag.getAttribute("data-mode") === "widget" ? "widget" : "submit"
  };
  var LOAD_TIMEOUT_MS = 10000;
  var API_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

  function phoneText() {
    return cfg.phone ? "call us at " + cfg.phone : "call us directly";
  }

  function ready(fn) {
    if (document.readyState !== "loading") fn();
    else document.addEventListener("DOMContentLoaded", fn);
  }

  ready(function () {
    if (!cfg.siteKey || !cfg.clientKey) return;
    if (window.__detzelTurnstileLead) return;   // the tag was added twice: run once only
    window.__detzelTurnstileLead = true;

    var form = null;
    var forms = document.querySelectorAll("form");
    for (var i = 0; i < forms.length; i++) {
      if (forms[i].querySelector('[name="email"]')) { form = forms[i]; break; }
    }
    if (!form) return;

    var submit = form.querySelector('button[type="submit"], input[type="submit"], button:not([type])');

    var box = document.createElement("div");
    box.className = "detzel-turnstile";
    box.style.margin = "12px 0";
    var widgetEl = document.createElement("div");
    var msg = document.createElement("p");
    msg.className = "detzel-turnstile-msg";
    msg.setAttribute("role", "alert");
    msg.style.display = "none";
    box.appendChild(widgetEl);
    box.appendChild(msg);
    if (submit && submit.parentNode) submit.parentNode.insertBefore(box, submit);
    else form.appendChild(box);

    var widgetId = null;
    var token = "";
    var loaded = false;
    var failed = false;
    var busy = false;

    function showMessage(text, ok) {
      msg.textContent = text || "";
      msg.style.display = text ? "block" : "none";
      msg.className = "detzel-turnstile-msg" + (ok ? " detzel-turnstile-ok" : "");
    }

    function loadFailed() {
      failed = true;
      showMessage("Our security check did not load. You can still press send, but if your message does not go through, please " + phoneText() + ".", false);
    }

    function resetWidget() {
      token = "";
      if (widgetId !== null && window.turnstile && typeof window.turnstile.reset === "function") {
        try { window.turnstile.reset(widgetId); } catch (err) { /* widget not ready */ }
      }
    }

    function renderWidget() {
      widgetId = window.turnstile.render(widgetEl, {
        sitekey: cfg.siteKey,
        action: cfg.action,
        callback: function (t) { token = t; failed = false; showMessage("", false); },
        "expired-callback": function () { token = ""; },
        "error-callback": function () { token = ""; loadFailed(); return true; }
      });
    }

    var timer = setTimeout(function () { if (!loaded) loadFailed(); }, LOAD_TIMEOUT_MS);

    var script = document.createElement("script");
    script.src = API_SRC;
    script.async = true;
    script.onload = function () {
      var tries = 0;
      (function waitForApi() {
        if (window.turnstile && typeof window.turnstile.render === "function") {
          loaded = true;
          clearTimeout(timer);
          try { renderWidget(); } catch (err) { loadFailed(); }
        } else if (++tries < 50) {
          setTimeout(waitForApi, 100);
        } else {
          clearTimeout(timer);
          loadFailed();
        }
      })();
    };
    script.onerror = function () { clearTimeout(timer); loadFailed(); };
    document.head.appendChild(script);

    // ── widget mode: the site's own code sends the lead ──
    if (cfg.mode === "widget") {
      // Tokens work once. After the site's code has read this one (it does that right
      // away on submit), get a fresh token ready for a possible second try.
      form.addEventListener("submit", function () {
        setTimeout(resetWidget, 2000);
      });
      return;
    }

    // ── submit mode: this script is the only thing that sends the form ──
    function friendlyError(status, body) {
      var error = body && body.error;
      if (error === "verification_failed") {
        return "The security check did not pass. Please refresh the page and try again, or " + phoneText() + ".";
      }
      if (error === "too_many_requests") {
        return "Too many messages were sent from this connection. Please try again later, or " + phoneText() + ".";
      }
      if (error === "missing_field" && body.field) {
        return "Please fill in the \"" + body.field + "\" field and send again.";
      }
      if (status === 400 && error === "validation") {
        return "Please check the form and send again.";
      }
      return "We could not send your message. Please try again, or " + phoneText() + ".";
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (busy) return;

      // Still loading: ask the visitor to wait. If the check failed to load, send anyway:
      // the server decides (it only rejects once the check is fully switched on).
      if (!token && !failed) {
        showMessage(loaded
          ? "Please wait a moment for the security check to finish, then send again."
          : "Our security check is not ready yet. Please wait a moment and try again, or " + phoneText() + ".", false);
        return;
      }

      var payload = {};
      var fd = new FormData(form);
      fd.forEach(function (value, key) {
        if (key === "cf-turnstile-response") return;
        payload[key] = typeof value === "string" ? value.trim() : value;
      });
      payload.client_key = cfg.clientKey;
      if (token) payload["cf-turnstile-response"] = token;
      payload._page = location.pathname;

      busy = true;
      if (submit) submit.disabled = true;
      showMessage("", false);

      fetch(cfg.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (body) {
            return { status: res.status, body: body };
          });
        })
        .then(function (r) {
          if (r.body && r.body.ok === true) {
            form.reset();
            showMessage("Thank you. We got your message and will be in touch soon.", true);
          } else {
            showMessage(friendlyError(r.status, r.body), false);
          }
        })
        .catch(function () {
          showMessage("We could not send your message because of a connection problem. Please try again, or " + phoneText() + ".", false);
        })
        .then(function () {
          busy = false;
          if (submit) submit.disabled = false;
          resetWidget();
        });
    });
  });
})();
