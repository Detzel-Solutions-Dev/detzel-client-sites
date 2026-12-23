/* ==========================================================================
   RosterStitch — shared website script
   ==========================================================================

   CONTACT FORM CONFIGURATION — edit this section to change the contact form.

   FORM_ENDPOINT  The existing Detzel Solutions lead system. Do not change.
   CLIENT_KEY     Public routing identifier for RosterStitch leads. It is meant to be sent
                  from the browser. It is NOT a secret or an API password. Do not change.

   CONTACT_FORM.questions controls every question on the contact page:
     id        unique key (letters only)
     label     the question shown to the visitor
     type      "text" | "email" | "tel" | "select" | "choice" | "textarea"
     required  true to make the visitor answer it
     sendAs    "name" | "email" | "phone"  → sent as that top-level field.
               Leave it out and the answer is added to the "message" field as
               "<messageLabel>: <answer>" (the lead system only accepts name, email,
               phone and message today).
     group     "basic" shows it straight away; "details" puts it behind
               "Tell us about your shop (optional)".
     options   choices for "select" / "choice"
   See docs/FORM-CONFIGURATION.md for examples.
   ========================================================================== */
const FORM_ENDPOINT = "https://leads.detzelsolutions.com/v1/lead";

const CLIENT_KEY = "rosterstitch-proposed-br-4wp83w";

export const CONTACT_FORM = {
  timeoutMs: 15000,
  maxMessageChars: 3800,
  submitLabel: "Send message",
  sendingLabel: "Sending…",
  successTitle: "Thanks — your message was sent.",
  successText: "We read every message and will reply by email. Nothing from your roster files was included.",
  detailsToggle: "Tell us about your shop (optional)",
  questions: [
    { id: "name", label: "What is your name?", type: "text", required: true, sendAs: "name", autocomplete: "name", maxlength: 120, group: "basic" },
    { id: "email", label: "What is your business email?", type: "email", required: true, sendAs: "email", autocomplete: "email", maxlength: 160, group: "basic" },
    {
      id: "interest", label: "Are you interested in trying RosterStitch, requesting a demo, joining early access or providing feedback?", type: "choice",
      required: false, messageLabel: "Interested in", group: "basic",
      options: [
        { value: "try", label: "Trying RosterStitch" },
        { value: "demo", label: "Requesting a demo" },
        { value: "early-access", label: "Joining early access" },
        { value: "feedback", label: "Providing feedback" },
        { value: "standard", label: "Standard plan" }
      ]
    },
    { id: "notes", label: "Is there anything else you would like us to know?", type: "textarea", required: false, messageLabel: "Message", maxlength: 2000, group: "basic" },
    { id: "phone", label: "What is your phone number?", type: "tel", required: false, sendAs: "phone", autocomplete: "tel", maxlength: 30, group: "details" },
    { id: "company", label: "What is your company name?", type: "text", required: false, messageLabel: "Company", autocomplete: "organization", maxlength: 160, group: "details" },
    {
      id: "businessType", label: "What type of business do you operate?", type: "select", required: false, messageLabel: "Business type", group: "details",
      options: ["Screen printing", "Embroidery", "Sublimation", "Uniform manufacturer", "Team apparel dealer", "Sports equipment / apparel distributor", "Print shop", "Other"]
    },
    {
      id: "ordersPerMonth", label: "Approximately how many uniform orders do you handle each month?", type: "select", required: false, messageLabel: "Uniform orders per month", group: "details",
      options: ["Fewer than 10", "10–25", "26–50", "51–100", "More than 100", "Not sure"]
    },
    { id: "currentProcess", label: "How do you currently verify revised orders?", type: "textarea", required: false, messageLabel: "Current verification process", maxlength: 800, group: "details" },
    { id: "challenge", label: "What is your biggest challenge with uniform orders?", type: "textarea", required: false, messageLabel: "Biggest challenge", maxlength: 800, group: "details" }
  ]
};
/* ======================= END OF CONTACT FORM CONFIGURATION ======================= */

export { FORM_ENDPOINT, CLIENT_KEY };

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("reduce-motion");

function initHeader() {
  const header = document.querySelector("[data-header]");
  if (!header) return;
  const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });
}

function initMenu() {
  const toggle = document.querySelector("[data-menu-toggle]");
  const menu = document.querySelector("[data-mobile-menu]");
  if (!toggle || !menu) return;
  const label = toggle.querySelector("[data-menu-label]");
  const focusables = () => [...menu.querySelectorAll("a, button")].filter((el) => !el.disabled);
  const open = () => {
    menu.hidden = false;
    requestAnimationFrame(() => menu.classList.add("is-open"));
    toggle.setAttribute("aria-expanded", "true");
    if (label) label.textContent = "Close menu";
    document.body.classList.add("menu-open");
    focusables()[0]?.focus();
  };
  const close = (returnFocus = true) => {
    menu.classList.remove("is-open");
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    if (label) label.textContent = "Open menu";
    document.body.classList.remove("menu-open");
    if (returnFocus) toggle.focus();
  };
  toggle.addEventListener("click", () => (toggle.getAttribute("aria-expanded") === "true" ? close() : open()));
  menu.addEventListener("click", (e) => { if (e.target.closest("a")) close(false); });
  document.addEventListener("keydown", (e) => {
    if (menu.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); close(); }
    if (e.key === "Tab") {
      const items = [toggle, ...focusables()];
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  window.matchMedia("(min-width: 901px)").addEventListener("change", (m) => { if (m.matches && !menu.hidden) close(false); });
}

function initReveal() {
  const els = document.querySelectorAll("[data-reveal], .reveal, .stagger, .reveal-mask, [data-steps]");
  if (!els.length) return;
  if (!("IntersectionObserver" in window) || reduceMotion()) { els.forEach((el) => el.classList.add("is-in")); return; }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
  els.forEach((el) => io.observe(el));
}

function initFeatures() {
  const list = document.querySelector("[data-features]");
  if (!list) return;
  list.querySelectorAll(".feature__toggle").forEach((btn, i) => {
    const item = btn.closest(".feature");
    const set = (open) => { btn.setAttribute("aria-expanded", String(open)); item.classList.toggle("is-open", open); };
    if (i === 0) set(true);
    btn.addEventListener("click", () => set(btn.getAttribute("aria-expanded") !== "true"));
  });
}

function initHero() {
  const hero = document.querySelector("[data-hero]");
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add("is-ready")));
  if (hero) import("./home-demo.js").then((m) => m.initHomeDemo()).catch(() => { /* static fallback stays */ });
}

function initContact() {
  const host = document.querySelector("[data-contact-form]");
  if (!host) return;
  import("./features/contact-form.js").then((m) => m.mountContactForm(host, { endpoint: FORM_ENDPOINT, clientKey: CLIENT_KEY, config: CONTACT_FORM }));
}

/** Adds "Log in" (or "Account" when signed in) to the site menus. */
function initAccountNav() {
  const lists = document.querySelectorAll(".site-nav__list, .mobile-menu__list");
  if (!lists.length) return;
  const links = [];
  for (const list of lists) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    if (list.classList.contains("site-nav__list")) a.className = "site-nav__link";
    a.href = new URL("../../login/", import.meta.url).toString();
    a.textContent = "Log in";
    li.append(a); list.append(li); links.push(a);
  }
  import("./access.js").then((m) => m.refreshAccount().then((acct) => {
    if (acct.signedIn) for (const a of links) { a.textContent = "Account"; a.href = m.siteUrl("account/"); }
  })).catch(() => { /* links stay as Log in */ });
}

window.__rsReady = true;
initAccountNav();
initHeader();
initMenu();
initReveal();
initFeatures();
initHero();
initContact();
