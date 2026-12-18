/** Toast messages, announced to screen readers through the polite live region. */
import { el, icon } from "./dom.js";

export function toast(message, { kind = "info", timeout = 5000, action } = {}) {
  const host = document.querySelector("[data-toasts]");
  if (!host) return;
  const name = { success: "check", error: "alert", warn: "alert", info: "info" }[kind] || "info";
  const t = el("div", { className: `toast toast--${kind}`, role: kind === "error" ? "alert" : "status" },
    icon(name), el("p", {}, message),
    action ? el("button", { type: "button", className: "toast__action", on: { click: () => { action.onClick(); dismiss(); } } }, action.label) : null,
    el("button", { type: "button", className: "icon-btn toast__close", "aria-label": "Dismiss", on: { click: () => dismiss() } }, icon("close")));
  host.append(t);
  requestAnimationFrame(() => t.classList.add("is-in"));
  let timer = timeout ? setTimeout(dismiss, timeout) : null;
  t.addEventListener("mouseenter", () => clearTimeout(timer));
  function dismiss() {
    clearTimeout(timer);
    t.classList.remove("is-in");
    setTimeout(() => t.remove(), 250);
  }
  return dismiss;
}
