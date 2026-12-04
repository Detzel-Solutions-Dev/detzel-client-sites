/* =====================================================================
   ARBOR BARBER TREE SERVICE LLC — Shared site script
   Built by Detzel Solutions. Vanilla JavaScript, no dependencies.
   ===================================================================== */

/* ---------------------------------------------------------------------
   SITE CONFIGURATION — edit values here
   ---------------------------------------------------------------------
   FORM_ENDPOINT : Detzel Solutions lead endpoint (JSON POST). The server
                   routes each lead to the client's inbox using CLIENT_KEY.
                   Defining BUSINESS_EMAIL here does NOT change server routing.
   CLIENT_KEY    : Exact client key. Do not "fix" its spelling.
   BUSINESS_EMAIL: Public customer-facing email (also the intended lead recipient).
   BUSINESS_PHONE: Public phone. Phone links carry data-call-tracking so a
                   tracking number can be swapped in later from here.
   FORM_TIMEOUT  : Request timeout in milliseconds.
   FACEBOOK_URL  : Verified Facebook page.
   TIKTOK_URL    : Leave "" until the client provides it. Links stay hidden while empty.
   GOOGLE_REVIEWS_URL : Verified Google Business listing (Reviews tab). Used by the
                   "Read All Google Reviews" button and as the fallback for review cards.
   REVIEW_LINKS  : Optional direct link to each customer's own Google review, keyed by
                   the reviewer's name. Paste a review's "Share" link here; empty values
                   fall back to GOOGLE_REVIEWS_URL.
   --------------------------------------------------------------------- */
const FORM_ENDPOINT = "https://leads.detzelsolutions.com/v1/lead";
const CLIENT_KEY = "abor-barber-tree-service-hu7ndm";
const BUSINESS_EMAIL = "Arborbarbertreeservice25@gmail.com";
const BUSINESS_PHONE = "(513) 781-7142";
const FORM_TIMEOUT = 15000;
const FACEBOOK_URL = "https://www.facebook.com/ArborBarberTreeServiceLLC/";
const TIKTOK_URL = "";
const GOOGLE_REVIEWS_URL = "https://www.google.com/maps/place/Arbor+Barber+Tree+Service+LLC/@39.0269729,-84.609335,17z/data=!4m8!3m7!1s0x8841b9a466e4fa69:0xbb58e64215a9eba9!8m2!3d39.0269729!4d-84.609335!9m1!1b1!16s%2Fg%2F11hztq18q8";
const REVIEW_LINKS = {
  "Cassi Schabell": "https://maps.app.goo.gl/BPxGKLx5Qp3Q4jh47",
  "Alex Williams": "",
  "Austin Gates": "",
  "Bob Smith": "",
  "Kelly Johnston": "",
  "Allyson Rich": "",
  "Thomas Folsom": "",
  "Ben Baby": "",
  "Daniel Chal": ""
};
/* ------------------------------------------------------------------- */

(function () {
  "use strict";

  const html = document.documentElement;
  const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const prefersReduced = () => reduceMotionQuery.matches;
  const canObserve = "IntersectionObserver" in window;
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const phoneDigits = (p) => p.replace(/\D/g, "");
  const telHref = () => "tel:+1" + phoneDigits(BUSINESS_PHONE).replace(/^1(?=\d{10}$)/, "");
  const callLink = () => '<a href="' + telHref() + '" data-call-tracking>' + BUSINESS_PHONE + "</a>";

  /* ---------- Configuration-driven links ---------- */
  function applyConfig() {
    $$("[data-call-tracking]").forEach((a) => {
      if (a.tagName === "A") a.setAttribute("href", telHref());
      const textEl = a.querySelector("[data-phone-text]") || (a.hasAttribute("data-phone-text") ? a : null);
      if (textEl) textEl.textContent = BUSINESS_PHONE;
    });
    $$("[data-email-link]").forEach((a) => {
      a.setAttribute("href", "mailto:" + BUSINESS_EMAIL);
      if (a.hasAttribute("data-email-text")) a.textContent = BUSINESS_EMAIL;
    });
    $$('[data-social="facebook"]').forEach((a) => {
      if (FACEBOOK_URL) a.setAttribute("href", FACEBOOK_URL);
      else a.hidden = true;
    });
    $$('[data-social="tiktok"]').forEach((a) => {
      if (TIKTOK_URL) { a.setAttribute("href", TIKTOK_URL); a.hidden = false; }
      else a.hidden = true;
    });
    $$("[data-google-reviews]").forEach((a) => {
      if (GOOGLE_REVIEWS_URL) { a.setAttribute("href", GOOGLE_REVIEWS_URL); a.hidden = false; }
      else a.hidden = true;
    });
    $$("[data-review-link]").forEach((a) => {
      const url = REVIEW_LINKS[a.getAttribute("data-review-link")] || GOOGLE_REVIEWS_URL;
      if (url) a.setAttribute("href", url);
    });
    $$("[data-year]").forEach((el) => { el.textContent = String(new Date().getFullYear()); });
  }

  /* ---------- Word splitting for masked text reveals ---------- */
  function splitWords(el) {
    if (!el || el.dataset.splitDone) return;
    let i = 0;
    const walk = (node) => {
      Array.from(node.childNodes).forEach((child) => {
        if (child.nodeType === 3) {
          const parts = child.textContent.split(/(\s+)/);
          const frag = document.createDocumentFragment();
          parts.forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(" ")); return; }
            const outer = document.createElement("span");
            outer.className = "w";
            const inner = document.createElement("span");
            inner.style.setProperty("--i", i++);
            inner.textContent = part;
            outer.appendChild(inner);
            frag.appendChild(outer);
          });
          node.replaceChild(frag, child);
        } else if (child.nodeType === 1 && child.tagName !== "BR" && child.tagName !== "svg") {
          walk(child);
        }
      });
    };
    walk(el);
    el.classList.add("split");
    el.dataset.splitDone = "1";
  }

  /* ---------- Preloader ---------- */
  function initPreloader(onDone) {
    const pre = $(".preloader");
    if (!pre || html.classList.contains("no-preload") || getComputedStyle(pre).display === "none") {
      if (pre) pre.classList.add("is-done");
      onDone();
      return;
    }
    const start = performance.now();
    const MIN_VISIBLE = 900; // lets the logo land; total never exceeds ~2s
    let finished = false;
    const leave = () => {
      if (finished) return;
      finished = true;
      try { sessionStorage.setItem("ab-preloaded", "1"); } catch (e) { /* storage unavailable */ }
      const wait = Math.max(0, MIN_VISIBLE - (performance.now() - start));
      setTimeout(() => {
        pre.classList.add("is-leaving");
        setTimeout(onDone, 480);
        setTimeout(() => { pre.classList.add("is-done"); pre.setAttribute("aria-hidden", "true"); }, 1200);
      }, wait);
    };
    const heroImg = $(".hero__frame img");
    if (document.readyState === "complete") leave();
    else window.addEventListener("load", leave, { once: true });
    if (heroImg) {
      if (heroImg.complete && heroImg.naturalWidth) leave();
      else {
        heroImg.addEventListener("load", leave, { once: true });
        heroImg.addEventListener("error", leave, { once: true });
      }
    }
    setTimeout(leave, 2000); // hard maximum
  }

  /* ---------- Hero entrance ---------- */
  function playHero() {
    const hero = $(".hero");
    if (!hero) return;
    $$("[data-hero-split]", hero).forEach(splitWords);
    $$(".trust-row li", hero).forEach((li, i) => li.style.setProperty("--i", i));
    // Force style flush so split spans start hidden before playing
    void hero.offsetWidth;
    const start = () => hero.classList.add("is-playing");
    requestAnimationFrame(start);
    setTimeout(start, 120); // fallback when animation frames are throttled (background tabs)
  }

  /* ---------- Scroll reveals ---------- */
  function initReveals() {
    if (!canObserve || prefersReduced()) return;
    $$("[data-split]").forEach(splitWords);
    $$("[data-stagger]").forEach((wrap) => {
      Array.from(wrap.children).forEach((child, i) => child.style.setProperty("--i", i));
    });
    html.classList.add("anim-ready");
    const targets = $$("[data-reveal], [data-split], [data-stagger], .pole-wipe, .stars, .area-map-svg, .step-line, [data-reveal-group]");
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0, rootMargin: "0px 0px -8% 0px" });
    targets.forEach((t) => io.observe(t));
  }

  /* ---------- Header, progress bar, call bar, parallax, gallery converge ---------- */
  function initScrollEffects() {
    const header = $(".site-header");
    const progress = $(".scroll-progress");
    const callBar = $(".call-bar");
    const parallaxEls = $$("[data-parallax]");
    const gallery = $(".g-grid[data-converge]");
    const desktop = window.matchMedia("(min-width: 900px)");
    const visible = new Set();
    let lastY = window.scrollY;
    let ticking = false;
    let formFocus = false;

    if (canObserve && parallaxEls.length) {
      const pio = new IntersectionObserver((entries) => {
        entries.forEach((e) => (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target)));
      }, { rootMargin: "10% 0px" });
      parallaxEls.forEach((el) => pio.observe(el));
    }

    // Gallery: tiles start spread apart and slightly smaller, then settle into the grid while scrolling in.
    let galleryOffsets = [];
    let galleryVisible = false;
    const measureGallery = () => {
      if (!gallery) return;
      const items = $$(".g-item", gallery);
      if (!desktop.matches || prefersReduced() || !html.classList.contains("anim-ready")) {
        gallery.classList.remove("is-converge");
        items.forEach((it) => { it.style.removeProperty("--gx"); it.style.removeProperty("--gy"); it.style.removeProperty("--gs"); });
        galleryOffsets = [];
        return;
      }
      const gw = gallery.offsetWidth;
      const gh = gallery.offsetHeight;
      galleryOffsets = items.map((it) => {
        const cx = it.offsetLeft + it.offsetWidth / 2 - gw / 2;
        const cy = it.offsetTop + it.offsetHeight / 2 - gh / 2;
        return { el: it, dx: cx * 0.12, dy: cy * 0.1 + 40 };
      });
      gallery.classList.add("is-converge");
    };
    if (gallery && canObserve) {
      new IntersectionObserver((entries) => { galleryVisible = entries[0].isIntersecting; }, { rootMargin: "20% 0px" }).observe(gallery);
    }

    const update = () => {
      ticking = false;
      const y = window.scrollY;
      const vh = window.innerHeight;
      const docH = document.documentElement.scrollHeight - vh;

      if (progress) progress.style.transform = "scaleX(" + (docH > 0 ? clamp(y / docH, 0, 1) : 0) + ")";

      if (header) {
        header.classList.toggle("is-scrolled", y > 24);
        const menuOpen = html.classList.contains("menu-open");
        const focusInside = header.contains(document.activeElement);
        if (!menuOpen && !focusInside && y > 640 && y > lastY + 4) header.classList.add("is-hidden");
        else if (y < lastY - 4 || y <= 640 || menuOpen || focusInside) header.classList.remove("is-hidden");
      }

      if (callBar) callBar.classList.toggle("is-visible", y > 280 && !formFocus);

      if (!prefersReduced() && desktop.matches) {
        visible.forEach((el) => {
          const r = el.getBoundingClientRect();
          const p = clamp((r.top + r.height / 2 - vh / 2) / (vh / 2 + r.height / 2), -1, 1);
          const range = r.height * 0.07;
          el.style.setProperty("--py", (-range - p * range).toFixed(1) + "px");
        });
      }

      if (galleryOffsets.length && galleryVisible) {
        const r = gallery.getBoundingClientRect();
        let p = clamp((vh - r.top) / (vh * 0.95), 0, 1);
        p = 1 - Math.pow(1 - p, 3);
        const inv = 1 - p;
        galleryOffsets.forEach((o) => {
          o.el.style.setProperty("--gx", (o.dx * inv).toFixed(1) + "px");
          o.el.style.setProperty("--gy", (o.dy * inv).toFixed(1) + "px");
          o.el.style.setProperty("--gs", (1 - 0.06 * inv).toFixed(3));
        });
      }
      lastY = y;
    };
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    window.addEventListener("scroll", onScroll, { passive: true });
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { measureGallery(); onScroll(); }, 150); });

    // Hide the call bar while someone is typing into a form field.
    document.addEventListener("focusin", (e) => {
      if (e.target.matches && e.target.matches("input, textarea, select")) { formFocus = true; onScroll(); }
    });
    document.addEventListener("focusout", (e) => {
      if (e.target.matches && e.target.matches("input, textarea, select")) { formFocus = false; onScroll(); }
    });

    measureGallery();
    update();
    if (!prefersReduced()) {
      // Non-parallax default for small screens or before first scroll
      parallaxEls.forEach((el) => { if (!desktop.matches) el.style.setProperty("--py", "-6%"); });
    }
  }

  /* ---------- Mobile menu ---------- */
  function initMenu() {
    const toggle = $(".menu-toggle");
    const menu = $("#mobile-menu");
    if (!toggle || !menu) return;
    const outside = $$("main, .site-footer, .announce, .call-bar");
    const label = $(".menu-toggle__label", toggle);
    let open = false;

    const focusables = () => $$('a[href], button:not([disabled])', menu).filter((el) => el.offsetParent !== null);
    const setOpen = (state, returnFocus = true) => {
      open = state;
      toggle.setAttribute("aria-expanded", String(state));
      toggle.setAttribute("aria-label", state ? "Close menu" : "Open menu");
      if (label) label.textContent = state ? "Close" : "Menu";
      menu.classList.toggle("is-open", state);
      menu.setAttribute("aria-hidden", String(!state));
      html.classList.toggle("menu-open", state);
      outside.forEach((el) => { if (state) el.setAttribute("inert", ""); else el.removeAttribute("inert"); });
      if (state) {
        menu.removeAttribute("inert");
        setTimeout(() => { const f = focusables()[0]; if (f) f.focus(); }, 80);
      } else {
        menu.setAttribute("inert", "");
        if (returnFocus) toggle.focus();
      }
    };
    menu.setAttribute("inert", "");
    menu.setAttribute("aria-hidden", "true");
    toggle.addEventListener("click", () => setOpen(!open));
    menu.addEventListener("click", (e) => { if (e.target.closest("a")) setOpen(false, false); });
    document.addEventListener("keydown", (e) => {
      if (!open) return;
      if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
      if (e.key === "Tab") {
        const items = [toggle].concat(focusables());
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    window.matchMedia("(min-width: 960px)").addEventListener("change", (m) => { if (m.matches && open) setOpen(false, false); });
  }

  /* ---------- In-page anchors: move focus after smooth scroll ---------- */
  function initAnchors() {
    document.addEventListener("click", (e) => {
      const a = e.target.closest('a[href^="#"]');
      if (!a) return;
      const id = a.getAttribute("href").slice(1);
      if (!id) return;
      const target = document.getElementById(id);
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: prefersReduced() ? "auto" : "smooth", block: "start" });
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
      history.pushState(null, "", "#" + id);
    });
  }

  /* ---------- Home services showcase (sticky image follows the list) ---------- */
  function initShowcase() {
    const root = $(".showcase");
    if (!root || !canObserve) return;
    const slides = $$(".showcase__slide", root);
    const items = $$(".svc-item", root);
    const count = $(".showcase__count b", root);
    let current = 0;
    const activate = (i) => {
      if (i === current || !slides[i]) return;
      slides.forEach((s) => s.classList.remove("was-active"));
      slides[current].classList.remove("is-active");
      slides[current].classList.add("was-active");
      slides[i].classList.add("is-active");
      items.forEach((it, n) => it.classList.toggle("is-current", n === i));
      if (count) count.textContent = String(i + 1).padStart(2, "0");
      current = i;
    };
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) activate(items.indexOf(e.target)); });
    }, { rootMargin: "-45% 0px -50% 0px" });
    items.forEach((it) => io.observe(it));
    // Start loading the showcase photos shortly before the section arrives.
    new IntersectionObserver((entries, obs) => {
      if (!entries[0].isIntersecting) return;
      $$(".showcase__slide img", root).forEach((img) => { img.loading = "eager"; });
      obs.disconnect();
    }, { rootMargin: "900px 0px" }).observe(root);
  }

  /* ---------- Gallery color settle (homepage gallery only) ----------
     Each photo starts slightly muted and settles to full color once, with a
     short stagger and a one-time barber-pole stripe sweep along its bottom edge. */
  function initGalleryColor() {
    if (!canObserve || prefersReduced() || !html.classList.contains("anim-ready")) return;
    const tiles = $$(".gallery .g-item:not(.g-quote), .gallery .g-tile");
    if (!tiles.length) return;
    tiles.forEach((t) => t.classList.add("g-color"));
    const io = new IntersectionObserver((entries) => {
      let i = 0;
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.style.setProperty("--g-d", Math.min(i, 6) * 60 + "ms");
        entry.target.classList.add("is-colored");
        io.unobserve(entry.target);
        i++;
      });
    }, { threshold: 0.2 });
    tiles.forEach((t) => io.observe(t));
  }

  /* ---------- Full photo collection toggle ---------- */
  function initGalleryMore() {
    const btn = $(".g-more-toggle");
    const grid = $("#gallery-more");
    if (!btn || !grid) return;
    const label = $(".g-more-toggle__text", btn);
    const total = btn.getAttribute("data-total");
    grid.hidden = true;
    btn.hidden = false;
    btn.addEventListener("click", () => {
      const open = btn.getAttribute("aria-expanded") !== "true";
      btn.setAttribute("aria-expanded", String(open));
      grid.hidden = !open;
      if (label) label.textContent = open ? "Show Fewer Photos" : "View All " + total + " Photos";
      if (open) {
        const first = $("button", grid);
        if (first) first.focus({ preventScroll: true });
      } else {
        btn.scrollIntoView({ behavior: prefersReduced() ? "auto" : "smooth", block: "center" });
      }
    });
  }

  /* ---------- Gallery lightbox ---------- */
  function initLightbox() {
    const triggers = $$("[data-lightbox]");
    if (!triggers.length) return;
    const box = document.createElement("div");
    box.className = "lightbox";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Project photo viewer");
    box.setAttribute("inert", "");
    box.innerHTML =
      '<div class="lightbox__bar"><span class="lightbox__count" aria-live="polite"></span>' +
      '<button type="button" class="lb-btn lb-close" aria-label="Close photo viewer"><svg class="icon" aria-hidden="true"><use href="#i-close"/></svg><span>Close</span></button></div>' +
      '<div class="lightbox__stage"><img class="lightbox__img" alt="" decoding="async"></div>' +
      '<div class="lightbox__foot"><div class="lightbox__nav">' +
      '<button type="button" class="lb-btn lb-prev" aria-label="Previous photo"><svg class="icon" aria-hidden="true"><use href="#i-chev-left"/></svg></button>' +
      '<button type="button" class="lb-btn lb-next" aria-label="Next photo"><svg class="icon" aria-hidden="true"><use href="#i-chev-right"/></svg></button></div></div>';
    document.body.appendChild(box);
    const img = $(".lightbox__img", box);
      const cnt = $(".lightbox__count", box);
    const btnClose = $(".lb-close", box);
    const outside = $$("body > *:not(.lightbox):not(script):not(svg)");
    let index = 0;
    let lastTrigger = null;
    let isOpen = false;

    const show = (i, dir) => {
      index = (i + triggers.length) % triggers.length;
      const t = triggers[index];
      const swap = () => {
        img.src = t.dataset.full;
        img.alt = t.dataset.alt || "";
        cnt.textContent = "Photo " + (index + 1) + " of " + triggers.length;
      };
      if (dir && isOpen && !prefersReduced()) {
        img.style.setProperty("--swap-dir", dir > 0 ? "-24px" : "24px");
        img.classList.add("is-swapping");
        setTimeout(() => {
          swap();
          img.style.setProperty("--swap-dir", dir > 0 ? "24px" : "-24px");
          const done = () => img.classList.remove("is-swapping");
          if (img.complete) requestAnimationFrame(done); else img.addEventListener("load", done, { once: true });
          setTimeout(done, 600);
        }, 180);
      } else swap();
    };
    const open = (i, trigger) => {
      lastTrigger = trigger;
      show(i);
      isOpen = true;
      box.removeAttribute("inert");
      box.classList.add("is-open");
      html.classList.add("menu-open");
      outside.forEach((el) => el.setAttribute("inert", ""));
      setTimeout(() => btnClose.focus(), 30);
    };
    const close = () => {
      isOpen = false;
      box.classList.remove("is-open");
      box.setAttribute("inert", "");
      html.classList.remove("menu-open");
      outside.forEach((el) => el.removeAttribute("inert"));
      if (lastTrigger) lastTrigger.focus();
    };
    triggers.forEach((t, i) => t.addEventListener("click", () => open(i, t)));
    btnClose.addEventListener("click", close);
    $(".lb-prev", box).addEventListener("click", () => show(index - 1, -1));
    $(".lb-next", box).addEventListener("click", () => show(index + 1, 1));
    box.addEventListener("click", (e) => { if (e.target === box || e.target.classList.contains("lightbox__stage")) close(); });
    document.addEventListener("keydown", (e) => {
      if (!isOpen) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); show(index - 1, -1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); show(index + 1, 1); }
      else if (e.key === "Tab") {
        const f = $$("button", box);
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    addSwipe($(".lightbox__stage", box), () => show(index + 1, 1), () => show(index - 1, -1));
  }

  /* ---------- Touch swipe helper (horizontal only; vertical scrolling untouched) ---------- */
  function addSwipe(el, onLeft, onRight) {
    let x0 = null, y0 = null;
    el.addEventListener("touchstart", (e) => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive: true });
    el.addEventListener("touchend", (e) => {
      if (x0 === null) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) (dx < 0 ? onLeft : onRight)();
      x0 = y0 = null;
    }, { passive: true });
  }

  /* ---------- Reviews carousel ---------- */
  function initCarousel(root) {
    const viewport = $(".carousel__viewport", root);
    const track = $(".carousel__track", root);
    const slides = $$(".carousel__slide", root);
    const dotsWrap = $(".carousel__dots", root);
    const btnPrev = $(".c-prev", root);
    const btnNext = $(".c-next", root);
    const btnToggle = $(".c-toggle", root);
    const status = $(".carousel__status", root);
    if (!viewport || !track || slides.length < 2) return;

    root.classList.add("is-enhanced");
    viewport.scrollLeft = 0;
    const n = slides.length;
    const AUTOPLAY_MS = 8000;
    const IDLE_RESUME_MS = 20000;
    let perView = 1, pages = 1, page = 0, timer = null, idleTimer = null;
    let userPaused = prefersReduced();
    let hovering = false, focusWithin = false, inView = false, idlePaused = false;

    const getPerView = () => (window.innerWidth >= 1100 ? 3 : window.innerWidth >= 700 ? 2 : 1);
    const firstIndex = (p) => Math.min(p * perView, n - perView);

    const buildDots = () => {
      dotsWrap.innerHTML = "";
      for (let p = 0; p < pages; p++) {
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button";
        b.className = "carousel__dot";
        const a = firstIndex(p) + 1, z = Math.min(firstIndex(p) + perView, n);
        b.setAttribute("aria-label", perView === 1 ? "Show review " + a : "Show reviews " + a + " to " + z);
        b.innerHTML = "<span></span>";
        b.addEventListener("click", () => { go(p, true); });
        li.appendChild(b);
        dotsWrap.appendChild(li);
      }
    };
    const go = (p, user, instant) => {
      page = ((p % pages) + pages) % pages;
      const start = firstIndex(page);
      if (instant) track.style.transition = "none";
      track.style.transform = "translate3d(" + -slides[start].offsetLeft + "px,0,0)";
      if (instant) { void track.offsetWidth; track.style.transition = ""; }
      slides.forEach((s, i) => {
        const shown = i >= start && i < start + perView;
        s.setAttribute("aria-hidden", String(!shown));
        if (shown) s.removeAttribute("inert"); else s.setAttribute("inert", "");
      });
      $$(".carousel__dot", dotsWrap).forEach((d, i) => d.setAttribute("aria-current", String(i === page)));
      if (user) {
        const z = Math.min(start + perView, n);
        if (status) status.textContent = perView === 1 ? "Review " + (start + 1) + " of " + n : "Reviews " + (start + 1) + " to " + z + " of " + n;
        pauseForIdle();
      }
      schedule();
    };
    const canPlay = () => !userPaused && !idlePaused && !hovering && !focusWithin && inView && !document.hidden;
    const schedule = () => {
      clearTimeout(timer);
      if (canPlay()) timer = setTimeout(() => go(page + 1, false), AUTOPLAY_MS);
    };
    const pauseForIdle = () => {
      idlePaused = true;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { idlePaused = false; schedule(); }, IDLE_RESUME_MS);
    };
    const renderToggle = () => {
      if (!btnToggle) return;
      btnToggle.setAttribute("aria-label", userPaused ? "Play automatic review rotation" : "Pause automatic review rotation");
      btnToggle.setAttribute("aria-pressed", String(userPaused));
      const use = $("use", btnToggle);
      if (use) use.setAttribute("href", userPaused ? "#i-play" : "#i-pause");
      const txt = $(".c-toggle__text", btnToggle);
      if (txt) txt.textContent = userPaused ? "Play" : "Pause";
    };
    const layout = () => {
      const pv = getPerView();
      if (pv !== perView || !dotsWrap.children.length) {
        const firstVisible = firstIndex(page);
        perView = pv;
        pages = Math.ceil(n / perView);
        buildDots();
        page = Math.min(Math.floor(firstVisible / perView), pages - 1);
      }
      go(page, false, true);
    };

    btnPrev.addEventListener("click", () => go(page - 1, true));
    btnNext.addEventListener("click", () => go(page + 1, true));
    if (btnToggle) btnToggle.addEventListener("click", () => {
      userPaused = !userPaused;
      idlePaused = false;
      clearTimeout(idleTimer);
      renderToggle();
      schedule();
    });
    root.addEventListener("mouseenter", () => { hovering = true; schedule(); });
    root.addEventListener("mouseleave", () => { hovering = false; schedule(); });
    root.addEventListener("focusin", () => { focusWithin = true; schedule(); });
    root.addEventListener("focusout", (e) => { if (!root.contains(e.relatedTarget)) { focusWithin = false; schedule(); } });
    root.addEventListener("keydown", (e) => {
      if (e.target.closest("input, textarea")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); go(page + 1, true); }
      if (e.key === "ArrowLeft") { e.preventDefault(); go(page - 1, true); }
    });
    addSwipe(viewport, () => go(page + 1, true), () => go(page - 1, true));
    document.addEventListener("visibilitychange", schedule);
    if (canObserve) {
      new IntersectionObserver((entries) => { inView = entries[0].isIntersecting; schedule(); }, { threshold: 0.25 }).observe(root);
    } else inView = true;
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(layout, 120); });
    reduceMotionQuery.addEventListener && reduceMotionQuery.addEventListener("change", () => { if (prefersReduced()) { userPaused = true; renderToggle(); schedule(); } });

    renderToggle();
    layout();
  }

  /* ---------- Marquee: pause when offscreen ---------- */
  function initMarquee() {
    if (!canObserve) return;
    $$(".marquee").forEach((m) => {
      new IntersectionObserver((entries) => m.classList.toggle("is-paused", !entries[0].isIntersecting)).observe(m);
    });
  }

  /* ---------- Contact form ---------- */
  function initForm() {
    const form = $("#estimate-form");
    if (!form) return;
    const status = $(".form-status", form);
    const submit = $('button[type="submit"]', form);
    const clientKeyField = form.elements.client_key;
    if (clientKeyField) clientKeyField.value = CLIENT_KEY;
    // Preselect a service when arriving from a services-page link (?service=...)
    try {
      const wanted = new URLSearchParams(window.location.search).get("service");
      if (wanted && form.elements.service && Array.from(form.elements.service.options).some((o) => o.value === wanted)) form.elements.service.value = wanted;
    } catch (err) { /* ignore malformed query strings */ }
    let sending = false;

    const fields = {
      name: { el: form.elements.name, msg: "Please enter your full name." },
      email: { el: form.elements.email, msg: "Please enter a valid email address, like name@example.com." }
    };
    const errorFor = (el) => document.getElementById(el.id + "-error");
    const setFieldError = (el, msg) => {
      const err = errorFor(el);
      el.setAttribute("aria-invalid", msg ? "true" : "false");
      if (err) {
        $(".field-error__text", err).textContent = msg || "";
        err.classList.toggle("is-visible", Boolean(msg));
      }
    };
    const validateField = (key) => {
      const { el, msg } = fields[key];
      const v = el.value.trim();
      let bad = !v;
      if (key === "email" && v) bad = !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
      setFieldError(el, bad ? msg : "");
      return !bad;
    };
    Object.keys(fields).forEach((k) => {
      fields[k].el.addEventListener("blur", () => { if (fields[k].el.value.trim()) validateField(k); });
      fields[k].el.addEventListener("input", () => { if (fields[k].el.getAttribute("aria-invalid") === "true") validateField(k); });
    });

    const setStatus = (type, htmlMsg) => {
      status.className = "form-status" + (type ? " is-visible form-status--" + type : "");
      status.setAttribute("role", type === "error" ? "alert" : "status");
      status.innerHTML = type
        ? '<svg class="icon" aria-hidden="true"><use href="#' + (type === "success" ? "i-check-circle" : "i-alert") + '"/></svg><div>' + htmlMsg + "</div>"
        : "";
      if (type) status.focus({ preventScroll: false });
    };
    const setLoading = (on) => {
      sending = on;
      submit.disabled = on;
      submit.classList.toggle("is-loading", on);
      submit.setAttribute("aria-busy", String(on));
    };
    const failMsg = "We couldn't submit your request. Please try again or call us directly at " + callLink() + ".";

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (sending) return;
      setStatus("", "");
      const okName = validateField("name");
      const okEmail = validateField("email");
      if (!okName || !okEmail) {
        (okName ? fields.email.el : fields.name.el).focus();
        return;
      }
      // Turnstile fills this hidden field once the security check passes.
      const tokenField = form.querySelector('[name="cf-turnstile-response"]');
      const turnstileToken = tokenField ? tokenField.value : "";
      if (!turnstileToken) {
        setStatus("error", "Please complete the security check above, then send your request again. If it does not appear, please call us at " + callLink() + ".");
        return;
      }
      const payload = {
        name: form.elements.name.value.trim(),
        email: form.elements.email.value.trim(),
        phone: form.elements.phone.value.trim(),
        service: form.elements.service.value,
        message: form.elements.message.value.trim(),
        _gotcha: form.elements._gotcha.value,
        client_key: CLIENT_KEY,
        _page: window.location.pathname,
        "cf-turnstile-response": turnstileToken
      };
      setLoading(true);
      const controller = "AbortController" in window ? new AbortController() : null;
      const timer = setTimeout(() => controller && controller.abort(), FORM_TIMEOUT);
      try {
        const res = await fetch(FORM_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(payload),
          signal: controller ? controller.signal : undefined
        });
        let data = null;
        try { data = await res.json(); } catch (err) { data = null; }
        if (res.status === 200 && data && data.ok === true) {
          form.reset();
          Object.keys(fields).forEach((k) => setFieldError(fields[k].el, ""));
          setStatus("success", "<strong>Thank you! Your estimate request has been submitted.</strong>");
        } else if (res.status === 400 && data && data.error === "verification_failed") {
          setStatus("error", "The security check could not be verified. Please complete it again and send your request, or call us at " + callLink() + ".");
        } else if (res.status === 400) {
          setStatus("error", "Something in the form needs another look. Please check your name and email and try again, or call us at " + callLink() + ".");
        } else if (res.status === 403) {
          setStatus("error", "The security check could not be verified. Please complete it again and send your request, or call us at " + callLink() + ".");
        } else if (res.status === 429) {
          setStatus("error", "Too many requests were sent in a short time. Please wait a few minutes and try again, or call us at " + callLink() + ".");
        } else {
          setStatus("error", failMsg);
        }
      } catch (err) {
        if (err && err.name === "AbortError") {
          setStatus("error", "We couldn't confirm that your request went through. Please call us at " + callLink() + " or email " +
            '<a href="mailto:' + BUSINESS_EMAIL + '">' + BUSINESS_EMAIL + "</a> so nothing gets missed.");
        } else {
          setStatus("error", failMsg);
        }
      } finally {
        clearTimeout(timer);
        setLoading(false);
        // Turnstile tokens are single-use: get a fresh one for the next attempt.
        const widget = form.querySelector(".cf-turnstile");
        if (widget && window.turnstile && typeof window.turnstile.reset === "function") {
          try { window.turnstile.reset(widget); } catch (err) { /* widget not ready */ }
        }
      }
    });
  }

  /* ---------- Boot ---------- */
  function boot() {
    applyConfig();
    initMenu();
    initAnchors();
    initReveals();
    initScrollEffects();
    initShowcase();
    initGalleryMore();
    initGalleryColor();
    initLightbox();
    $$(".carousel").forEach(initCarousel);
    initMarquee();
    initForm();
    initPreloader(playHero);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
