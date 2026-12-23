/**
 * RosterStitch application entry point: hash router, navigation and view lifecycle.
 * Routes: #/overview #/compare #/inspect #/history #/reports #/packing #/vendor
 *         #/approvals #/settings #/help   (query: #/compare?sample=basketball)
 */
import { state, on } from "./state.js";
import { saveSettings } from "./features/settings.js";
import { clear } from "./ui/dom.js";
import { saveDraft } from "./workspace.js";
import { mountAccountBadge } from "./access.js";

const VIEWS = {
  overview: () => import("./ui/views/overview.js"),
  compare: () => import("./ui/views/compare.js"),
  inspect: () => import("./ui/views/inspect.js"),
  history: () => import("./ui/views/history.js"),
  reports: () => import("./ui/views/reports.js"),
  packing: () => import("./ui/views/packing.js"),
  vendor: () => import("./ui/views/vendor.js"),
  approvals: () => import("./ui/views/approvals.js"),
  settings: () => import("./ui/views/settings.js"),
  help: () => import("./ui/views/help.js")
};
const TITLES = {
  overview: "Overview", compare: "Compare rosters", inspect: "Inspect a roster", history: "Order history", reports: "Reports",
  packing: "Packing lists", vendor: "Vendor verification", approvals: "Customer review", settings: "Settings", help: "Help"
};

const viewRoot = document.querySelector("[data-app-view]");
const mainEl = document.getElementById("app-main");
let current = null;
let renderToken = 0;

export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  const name = VIEWS[path] ? path : "overview";
  return { name, params: Object.fromEntries(new URLSearchParams(query)) };
}

export function navigate(name, params) {
  const q = params ? `?${new URLSearchParams(params)}` : "";
  const target = `#/${name}${q}`;
  if (location.hash === target) route(); else location.hash = target;
}

async function route() {
  const { name, params } = parseHash();
  const token = ++renderToken;
  if (current?.destroy) { try { current.destroy(); } catch { /* ignore */ } }
  current = null;
  document.querySelectorAll("[data-route]").forEach((a) => {
    if (a.dataset.route === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  closeMobileNav();
  let mod;
  try { mod = await VIEWS[name](); }
  catch (err) {
    console.error("View failed to load", err);
    clear(viewRoot).append(Object.assign(document.createElement("p"), { className: "app-error", textContent: "This part of the app could not be loaded. Check your connection and reload the page." }));
    return;
  }
  if (token !== renderToken) return;
  document.querySelector("[data-app-loading]")?.remove();
  clear(viewRoot);
  viewRoot.className = `view view--${name}`;
  document.title = `${TITLES[name]} — RosterStitch`;
  current = mod;
  await mod.render(viewRoot, params, { navigate });
  if (token !== renderToken) return;
  viewRoot.classList.add("is-entering");
  setTimeout(() => viewRoot.classList.remove("is-entering"), 400);
  const h1 = viewRoot.querySelector("h1");
  if (h1) { h1.tabIndex = -1; if (document.activeElement && document.activeElement !== document.body && !viewRoot.contains(document.activeElement)) h1.focus({ preventScroll: true }); }
  window.scrollTo({ top: 0 });
}

function closeMobileNav() {
  const btn = document.querySelector("[data-app-menu]");
  if (btn?.getAttribute("aria-expanded") === "true") btn.click();
}

function initMobileNav() {
  const btn = document.querySelector("[data-app-menu]");
  const nav = document.getElementById("app-nav");
  if (!btn || !nav) return;
  btn.addEventListener("click", () => {
    const open = btn.getAttribute("aria-expanded") !== "true";
    btn.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
    if (open) nav.querySelector("a")?.focus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && btn.getAttribute("aria-expanded") === "true") { btn.click(); btn.focus(); }
  });
}

window.__rsReady = true;
saveSettings(state.settings); // applies reduce-motion preference
initMobileNav();
mountAccountBadge(document.querySelector("[data-account]"));
window.addEventListener("hashchange", route);
on("workspace", () => { saveDraft(); });
window.addEventListener("beforeunload", (e) => {
  if (state.ws.dirty && state.ws.result && !state.settings.rememberDraft && !state.ws.sample) { e.preventDefault(); e.returnValue = ""; }
});
route();
void mainEl;
