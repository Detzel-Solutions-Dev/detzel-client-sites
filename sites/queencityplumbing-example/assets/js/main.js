/* ==========================================================================
   Queen City Plumbing & Drain LLC — shared script
   ========================================================================== */

/* --------------------------------------------------------------------------
   FORM SETTINGS — the only place the contact form is configured.
   FORM_ENDPOINT: where leads are sent (JSON POST). Lead routing to the
   client's inbox happens on the server using CLIENT_KEY.
   -------------------------------------------------------------------------- */
const FORM_ENDPOINT = "https://leads.detzelsolutions.com/v1/lead";
const FORM_SETTINGS = {
  endpoint: FORM_ENDPOINT,
  clientKey: "queen-city-plumbing-drai-4qxx6f",
  timeoutMs: 15000
};

/* --------------------------------------------------------------------------
   PHONE NUMBER — single source for every tap-to-call link.
   To use a call-tracking number, change these two values only. Every link
   with a data-call-tracking attribute (and its data-phone-text label) updates.
   -------------------------------------------------------------------------- */
const PHONE = {
  display: "(859) 555-0147",
  tel: "+18595550147"
};

/* --------------------------------------------------------------------------
   ONLINE BOOKING — set to true after pasting the booking embed code into
   contact/index.html (inside the div with the id booking-embed). While false, every
   "Book" button scrolls to the contact form instead.
   -------------------------------------------------------------------------- */
const BOOKING_ENABLED = false;

(function () {
  "use strict";

  const root = document.documentElement;
  window.__qcReady = true; // tells the head script that this file loaded
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* On a slow connection the head script may have given up waiting and shown the plain page.
     If so, switch motion back on without hiding anything already on screen: whatever is in
     (or above) the viewport is marked as revealed in the same step, and only content further
     down animates as the visitor scrolls. */
  const lateStart = !root.classList.contains("js");
  let alreadySeen = [];
  if (lateStart) {
    alreadySeen = Array.from(document.querySelectorAll("[data-reveal], [data-draw], .step"))
      .filter((el) => el.getBoundingClientRect().top < window.innerHeight);
    root.classList.remove("play-intro");
    root.classList.add("js", "is-loaded");
    alreadySeen.forEach((el) => el.classList.add("is-in"));
  }

  /* ---------- Phone numbers (call tracking) ---------- */
  document.querySelectorAll("[data-call-tracking]").forEach((link) => {
    link.setAttribute("href", "tel:" + PHONE.tel);
    const label = link.hasAttribute("data-phone-text") ? link : link.querySelector("[data-phone-text]");
    if (label) label.textContent = PHONE.display;
  });
  document.querySelectorAll("[data-phone-inline]").forEach((el) => { el.textContent = PHONE.display; });

  /* ---------- Footer year ---------- */
  document.querySelectorAll("[data-year]").forEach((el) => { el.textContent = String(new Date().getFullYear()); });

  /* ---------- Highlight today's row in hours tables (Eastern time) ---------- */
  try {
    const today = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/New_York" }).format(new Date());
    document.querySelectorAll("[data-days]").forEach((row) => {
      if (row.getAttribute("data-days").split(" ").indexOf(today) !== -1) row.classList.add("is-today");
    });
  } catch (e) { /* older browsers: no highlight */ }

  /* ---------- Embed slots: show booking / reviews only once filled ---------- */
  document.querySelectorAll("[data-embed-slot]").forEach((slot) => {
    if (slot.querySelector("*")) {
      const section = slot.closest("[data-embed-section]") || slot;
      section.hidden = false;
      slot.hidden = false;
    }
  });
  if (BOOKING_ENABLED) {
    document.querySelectorAll("[data-book-now]").forEach((link) => {
      link.setAttribute("href", link.getAttribute("href").replace("#request", "#booking"));
    });
  }

  /* ---------- Mobile menu ---------- */
  const toggle = document.querySelector(".nav__toggle");
  const menu = document.getElementById("nav-menu");
  if (toggle && menu) {
    const setOpen = (open) => {
      document.body.classList.toggle("nav-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.querySelector(".nav__toggle-text").textContent = open ? "Close" : "Menu";
      if (open) {
        const first = menu.querySelector("a");
        if (first) setTimeout(() => first.focus(), 200);
      }
    };
    toggle.addEventListener("click", () => setOpen(!document.body.classList.contains("nav-open")));
    menu.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => setOpen(false)));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && document.body.classList.contains("nav-open")) { setOpen(false); toggle.focus(); }
    });
    window.matchMedia("(min-width: 900px)").addEventListener("change", (mq) => { if (mq.matches) setOpen(false); });
  }

  /* ---------- FAQ accordion ---------- */
  document.querySelectorAll(".faq__item").forEach((item) => {
    const btn = item.querySelector(".faq__q");
    const panel = item.querySelector(".faq__a");
    if (!btn || !panel) return;
    btn.setAttribute("aria-expanded", "false");
    btn.addEventListener("click", () => {
      const open = !item.classList.contains("is-open");
      item.classList.toggle("is-open", open);
      btn.setAttribute("aria-expanded", String(open));
    });
  });

  /* ---------- Contact form ---------- */
  initForm();

  /* ---------- Everything below is motion ---------- */

  /* ---------- Load sequence: intro (home, once per visit) then headline ---------- */
  const startPage = () => root.classList.add("is-loaded");
  if (root.classList.contains("play-intro")) {
    setTimeout(() => {
      root.classList.add("intro-out");
      setTimeout(startPage, 250);
      setTimeout(() => {
        root.classList.remove("play-intro", "intro-out");
      }, 1000);
    }, 1150);
  } else {
    requestAnimationFrame(() => requestAnimationFrame(startPage));
    setTimeout(startPage, 400); // safety net if animation frames are paused
  }

  /* ---------- Stagger indexes ---------- */
  document.querySelectorAll("[data-stagger]").forEach((group) => {
    Array.from(group.children).forEach((child, i) => child.style.setProperty("--i", i));
  });
  document.querySelectorAll(".kinetic").forEach((h) => {
    h.querySelectorAll(".line > span").forEach((s, i) => s.style.setProperty("--i", i));
  });
  document.querySelectorAll(".hero-fade").forEach((el, i) => el.style.setProperty("--i", i));

  /* ---------- Self-drawing SVG strokes ---------- */
  document.querySelectorAll("[data-draw]").forEach((svg) => {
    svg.querySelectorAll("path, line, circle, rect, polyline, ellipse").forEach((shape, i) => {
      shape.setAttribute("pathLength", "1");
      shape.classList.add("draw-me");
      if (!shape.style.getPropertyValue("--d")) shape.style.setProperty("--d", i);
    });
    svg.classList.add("draw-ready");
    if (svg.getAttribute("data-draw") === "load") svg.classList.add("draw-on-load");
  });

  /* ---------- Scroll reveals (IntersectionObserver) ---------- */
  const revealTargets = document.querySelectorAll("[data-reveal], [data-draw]:not([data-draw='load']), .step");
  // Reduced motion still uses these triggers; the CSS turns each reveal into a plain fade.
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -10% 0px", threshold: 0 }); // threshold 0: clip-path reveals start with no visible area
    revealTargets.forEach((el) => { if (!el.classList.contains("is-in")) io.observe(el); });
  } else {
    revealTargets.forEach((el) => el.classList.add("is-in"));
  }

  /* ---------- Services page: highlight the current service in the index ---------- */
  const indexLinks = document.querySelectorAll(".svc-index a");
  if (indexLinks.length && "IntersectionObserver" in window) {
    const byId = {};
    indexLinks.forEach((a) => { byId[a.getAttribute("href").slice(1)] = a; });
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        indexLinks.forEach((a) => { a.classList.remove("is-active"); a.removeAttribute("aria-current"); });
        const active = byId[entry.target.id];
        if (active) { active.classList.add("is-active"); active.setAttribute("aria-current", "true"); }
      });
    }, { rootMargin: "-40% 0px -55% 0px" });
    document.querySelectorAll(".svc-item[id]").forEach((el) => spy.observe(el));
  }

  /* ---------- Scroll-driven effects: progress bar, header, call bar, pinned strip ---------- */
  const progress = document.querySelector(".progress span");
  const header = document.querySelector("[data-header]");
  const callbar = document.querySelector(".callbar");
  const strip = document.querySelector("[data-hscroll]");
  const track = strip ? strip.querySelector(".svc-track") : null;
  const stripBar = strip ? strip.querySelector(".svc-progress span") : null;
  const pinQuery = window.matchMedia("(min-width: 1100px) and (min-height: 640px)");

  let lastY = window.scrollY;
  let docMax = 1;
  let pin = null; // { top, distance, travel }
  let ticking = false;

  function measure() {
    docMax = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    if (!strip || !track) return;
    const canPin = pinQuery.matches && !reduceMotion;
    strip.classList.toggle("is-pinned", canPin);
    if (!canPin) {
      strip.style.height = "";
      track.style.transform = "";
      pin = null;
      return;
    }
    const sticky = strip.querySelector(".svc-strip__sticky");
    const wrap = sticky.querySelector(".wrap");
    const padRight = parseFloat(getComputedStyle(wrap).paddingRight) || 0;
    const travel = Math.max(0, track.scrollWidth - (wrap.clientWidth - padRight * 2));
    strip.style.height = (window.innerHeight + travel) + "px";
    const rect = strip.getBoundingClientRect();
    pin = { top: rect.top + window.scrollY, distance: travel, travel: travel };
    docMax = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  }

  function onFrame() {
    ticking = false;
    const y = window.scrollY;
    if (progress) progress.style.transform = "scaleX(" + Math.min(1, y / docMax) + ")";

    if (header) {
      const navOpen = document.body.classList.contains("nav-open");
      header.classList.toggle("is-scrolled", y > 8);
      if (!navOpen && y > lastY + 4 && y > 220) header.classList.add("is-hidden");
      else if (y < lastY - 4 || y < 220) header.classList.remove("is-hidden");
    }
    if (callbar) callbar.classList.toggle("is-visible", y > 420);

    if (pin && track) {
      const p = pin.distance ? Math.min(1, Math.max(0, (y - pin.top) / pin.distance)) : 0;
      track.style.transform = "translate3d(" + (-p * pin.travel).toFixed(1) + "px,0,0)";
      if (stripBar) stripBar.style.transform = "scaleX(" + p.toFixed(4) + ")";
    }
    lastY = y;
  }

  const requestFrame = () => { if (!ticking) { ticking = true; requestAnimationFrame(onFrame); } };
  window.addEventListener("scroll", requestFrame, { passive: true });
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { measure(); requestFrame(); }, 120);
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { measure(); requestFrame(); });
  window.addEventListener("load", () => { measure(); requestFrame(); });
  measure();
  onFrame();

  /* ======================================================================
     Contact form: validation, JSON submit, loading / success / error states
     ====================================================================== */
  function initForm() {
    const form = document.querySelector("[data-lead-form]");
    if (!form) return;
    const card = form.closest(".form-card");
    const status = form.querySelector(".form-status");
    const submit = form.querySelector(".form__submit");
    const submitLabel = submit.querySelector(".form__submit-label");
    const originalLabel = submitLabel.textContent;

    /* Pre-select a service when arriving from a "Request this service" link */
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get("service");
    if (wanted) {
      const select = form.elements.service;
      Array.from(select.options).forEach((opt) => { if (opt.value === wanted) select.value = wanted; });
    }

    const rules = {
      name: (v) => (v.trim().length < 2 ? "Please enter your full name." : ""),
      email: (v) => {
        if (!v.trim()) return "Please enter your email address.";
        return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? "" : "Please enter a valid email address, like name@example.com.";
      },
      phone: (v) => (v.trim() && v.replace(/\D/g, "").length < 10 ? "Please enter a 10-digit phone number, or leave this blank." : "")
    };

    function showError(field, message) {
      const box = document.getElementById(field.name + "-error");
      field.setAttribute("aria-invalid", message ? "true" : "false");
      if (box) box.textContent = message;
    }

    function validateField(field) {
      const rule = rules[field.name];
      if (!rule) return true;
      const message = rule(field.value);
      showError(field, message);
      return !message;
    }

    Object.keys(rules).forEach((name) => {
      const field = form.elements[name];
      field.addEventListener("blur", () => { if (field.value) validateField(field); });
      field.addEventListener("input", () => { if (field.getAttribute("aria-invalid") === "true") validateField(field); });
    });

    function setStatus(html) {
      status.innerHTML = html;
      status.classList.toggle("is-visible", Boolean(html));
    }

    function callLink() {
      return '<a href="tel:' + PHONE.tel + '" data-call-tracking>' + PHONE.display + "</a>";
    }

    function fail(message) {
      setStatus(message + " You can also call us at " + callLink() + ".");
      form.classList.remove("is-shake");
      void form.offsetWidth; // restart the shake animation
      form.classList.add("is-shake");
      status.focus();
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      setStatus("");

      let firstInvalid = null;
      Object.keys(rules).forEach((name) => {
        const field = form.elements[name];
        if (!validateField(field) && !firstInvalid) firstInvalid = field;
      });
      if (firstInvalid) { firstInvalid.focus(); return; }

      if (!FORM_SETTINGS.endpoint) {
        fail("Sorry, online messages aren't set up yet.");
        return;
      }

      const payload = {
        name: form.elements.name.value.trim(),
        email: form.elements.email.value.trim(),
        phone: form.elements.phone.value.trim(),
        service: form.elements.service.value,
        message: form.elements.message.value.trim(),
        client_key: FORM_SETTINGS.clientKey,
        _gotcha: form.elements._gotcha.value,
        _page: window.location.pathname
      };

      form.classList.add("is-sending");
      submit.disabled = true;
      submitLabel.textContent = "Sending…";

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FORM_SETTINGS.timeoutMs);

      try {
        const response = await fetch(FORM_SETTINGS.endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        let data = null;
        try { data = await response.json(); } catch (e) { data = null; }

        if (response.status === 200 && data && data.ok === true) {
          const firstName = payload.name.split(" ")[0];
          const nameSlot = card.querySelector("[data-success-name]");
          if (nameSlot) nameSlot.textContent = firstName ? ", " + firstName : "";
          card.classList.add("is-sent");
          const heading = card.querySelector(".form-success h2");
          if (heading) heading.focus();
          form.reset();
        } else if (response.status === 429) {
          fail("We've received several messages from this connection in a short time. Please wait a few minutes and try again.");
        } else if (response.status === 400) {
          fail("Something in the form didn't go through. Please check your name and email and try again.");
        } else {
          fail("Sorry, your message couldn't be sent right now. Please try again in a moment.");
        }
      } catch (error) {
        if (error && error.name === "AbortError") fail("Sending took too long, so we stopped trying. Please check your connection and try again.");
        else fail("Sorry, your message couldn't be sent. Please check your connection and try again.");
      } finally {
        clearTimeout(timer);
        form.classList.remove("is-sending");
        submit.disabled = false;
        submitLabel.textContent = originalLabel;
      }
    });
  }
})();
