/** Small building blocks shared by the app views. */
import { el, icon, fmtInt } from "./dom.js";
import { cancel } from "../engine-client.js";

export function pageHeader({ eyebrow, title, intro, actions = [] }) {
  return el("header", { className: "view-head" },
    el("div", { className: "view-head__text" }, eyebrow ? el("p", { className: "eyebrow" }, eyebrow) : null, el("h1", {}, title), intro ? el("p", { className: "view-head__intro" }, intro) : null),
    actions.length ? el("div", { className: "view-head__actions" }, ...actions) : null);
}

/** stats: [[label, value, {tone, hint}]] */
export function statGrid(stats, label = "Summary") {
  const cols = stats.length <= 6 ? stats.length : Math.ceil(stats.length / 2);
  return el("dl", { className: `stats stats--c${cols}`, "aria-label": label },
    ...stats.map(([k, v, o = {}]) => el("div", { className: `stat${o.tone ? ` stat--${o.tone}` : ""}` },
      el("dt", {}, k), el("dd", {}, typeof v === "number" ? fmtInt(v) : v), o.hint ? el("p", { className: "stat__hint" }, o.hint) : null)));
}

export function button(label, { icon: ic, kind = "ghost", size = "sm", onClick, href, disabled, attrs = {} } = {}) {
  const cls = `btn btn--${kind}${size ? ` btn--${size}` : ""}`;
  const kids = [ic ? icon(ic) : null, el("span", {}, label)];
  if (href) return el("a", { className: cls, href, ...attrs }, ...kids);
  return el("button", { type: "button", className: cls, disabled, on: onClick ? { click: onClick } : undefined, ...attrs }, ...kids);
}

export function notice(text, kind = "info", ic) {
  return el("p", { className: `notice${kind !== "info" ? ` notice--${kind}` : ""}` }, icon(ic || (kind === "info" ? "info" : "alert")), el("span", {}, text));
}

export function emptyState({ title, text, actions = [], iconName = "columns" }) {
  return el("div", { className: "empty-state" },
    el("div", { className: "empty-state__mark", "aria-hidden": "true" }, icon(iconName, "icon empty-state__icon")),
    el("h2", { className: "empty-state__title" }, title), text ? el("p", {}, text) : null,
    actions.length ? el("div", { className: "empty-state__actions" }, ...actions) : null);
}

/** Accessible tabs. tabs: [{id, label, count?, render: (panel) => void}] */
export function tabs(id, list, initial, onSelect) {
  const wrap = el("div", { className: "tabs" });
  const bar = el("div", { className: "tabs__bar", role: "tablist", "aria-label": "Sections" });
  const panel = el("div", { className: "tabs__panel", role: "tabpanel", tabIndex: 0 });
  let current = list.find((t) => t.id === initial) ? initial : list[0].id;
  const buttons = list.map((t, i) => {
    const b = el("button", { type: "button", role: "tab", id: `${id}-tab-${t.id}`, className: "tabs__tab", "aria-controls": `${id}-panel` },
      t.label, t.count !== undefined ? el("span", { className: "tabs__count" }, fmtInt(t.count)) : null);
    b.addEventListener("click", () => select(t.id));
    b.addEventListener("keydown", (e) => {
      const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key];
      if (n === undefined) return;
      e.preventDefault();
      const t2 = list[(n + list.length) % list.length];
      select(t2.id); buttons[(n + list.length) % list.length].focus();
    });
    return b;
  });
  bar.append(...buttons);
  panel.id = `${id}-panel`;
  function select(tid) {
    current = tid;
    buttons.forEach((b, i) => { const on = list[i].id === tid; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
    panel.setAttribute("aria-labelledby", `${id}-tab-${tid}`);
    panel.textContent = "";
    list.find((t) => t.id === tid).render(panel);
    onSelect?.(tid);
  }
  wrap.append(bar, panel);
  select(current);
  return { node: wrap, select, current: () => current };
}

/**
 * Busy overlay with a Cancel button that stops the worker.
 * Returns {update(text), done()}.
 */
export function busy(host, text = "Working…") {
  const stage = el("p", { className: "busy__stage", role: "status", "aria-live": "polite" }, text);
  const box = el("div", { className: "busy" },
    el("div", { className: "busy__card" },
      el("span", { className: "spinner", "aria-hidden": "true" }),
      stage,
      el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: () => cancel() } }, el("span", {}, "Cancel"))));
  host.append(box);
  box.querySelector("button").focus();
  return { update: (t) => { stage.textContent = t; }, done: () => box.remove() };
}
