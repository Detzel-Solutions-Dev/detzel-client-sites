/**
 * Accessible modal dialogs built on the native <dialog> element (focus is trapped and
 * Escape closes it). Returns promises so callers can `await confirmDialog(...)`.
 */
import { el, icon } from "./dom.js";

function openDialog(build, { label, wide = false } = {}) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const dlg = el("dialog", { className: "dialog" + (wide ? " dialog--wide" : ""), "aria-label": label || "Dialog" });
    let result;
    const close = (value) => { result = value; dlg.close(); };
    dlg.addEventListener("close", () => {
      dlg.remove();
      if (prev && prev.focus) prev.focus();
      resolve(result);
    });
    dlg.addEventListener("cancel", () => { result = undefined; });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) close(undefined); });
    build(dlg, close);
    document.body.append(dlg);
    dlg.showModal();
    const first = dlg.querySelector("[autofocus], input, select, textarea, button.btn--primary, button");
    first?.focus();
  });
}

const head = (title, close) => el("div", { className: "dialog__head" }, el("h2", { className: "dialog__title" }, title),
  el("button", { type: "button", className: "icon-btn", "aria-label": "Close", on: { click: () => close(undefined) } }, icon("close")));

/** Yes/no confirmation. `danger` styles the confirm button as destructive. */
export function confirmDialog({ title, message, confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false, details }) {
  return openDialog((dlg, close) => {
    dlg.append(head(title, close),
      el("div", { className: "dialog__body" }, el("p", {}, message), details ? el("div", { className: "dialog__details" }, details) : null),
      el("div", { className: "dialog__foot" },
        el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: () => close(false) } }, el("span", {}, cancelLabel)),
        el("button", { type: "button", className: `btn btn--sm ${danger ? "btn--danger" : "btn--primary"}`, on: { click: () => close(true) } }, el("span", {}, confirmLabel))));
  }, { label: title }).then((v) => v === true);
}

/**
 * Small form dialog. fields: [{name, label, value, type, required, hint, options}]
 * Resolves with an object of values, or undefined when cancelled.
 */
export function formDialog({ title, intro, fields, submitLabel = "Save" }) {
  return openDialog((dlg, close) => {
    const form = el("form", { className: "dialog__form", noValidate: true });
    const body = el("div", { className: "dialog__body" }, intro ? el("p", {}, intro) : null);
    const inputs = {};
    for (const f of fields) {
      const id = `dlg-${f.name}`;
      let input;
      if (f.type === "select") {
        input = el("select", { id, name: f.name, className: "input" }, ...f.options.map((o) => el("option", { value: o.value, selected: o.value === f.value }, o.label)));
      } else if (f.type === "textarea") {
        input = el("textarea", { id, name: f.name, className: "input", rows: 3, value: f.value || "" });
      } else {
        input = el("input", { id, name: f.name, className: "input", type: f.type || "text", value: f.value || "", maxLength: f.maxlength || 160, autocomplete: "off" });
      }
      const err = el("p", { className: "field__error", hidden: true, id: `${id}-err` });
      input.setAttribute("aria-describedby", `${id}-err${f.hint ? ` ${id}-hint` : ""}`);
      inputs[f.name] = { input, err, f };
      body.append(el("div", { className: "field" },
        el("label", { className: "field__label", htmlFor: id }, f.label, f.required ? "" : el("span", { className: "field__opt" }, " (optional)")),
        f.hint ? el("p", { className: "field__hint", id: `${id}-hint` }, f.hint) : null, input, err));
    }
    form.append(body, el("div", { className: "dialog__foot" },
      el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: () => close(undefined) } }, el("span", {}, "Cancel")),
      el("button", { type: "submit", className: "btn btn--primary btn--sm" }, el("span", {}, submitLabel))));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const out = {};
      let bad = null;
      for (const [k, { input, err, f }] of Object.entries(inputs)) {
        const v = input.value.trim();
        const msg = f.required && !v ? `${f.label} is required.` : f.validate ? f.validate(v) : null;
        err.hidden = !msg; err.textContent = msg || "";
        input.setAttribute("aria-invalid", msg ? "true" : "false");
        if (msg && !bad) bad = input;
        out[k] = v;
      }
      if (bad) { bad.focus(); return; }
      close(out);
    });
    dlg.append(head(title, close), form);
  }, { label: title });
}

/** Arbitrary content dialog; `render(body, close)` fills it. */
export function contentDialog({ title, render, wide = true, actions }) {
  return openDialog((dlg, close) => {
    const body = el("div", { className: "dialog__body" });
    dlg.append(head(title, close), body);
    render(body, close);
    if (actions) dlg.append(el("div", { className: "dialog__foot" }, ...actions(close)));
  }, { label: title, wide });
}
