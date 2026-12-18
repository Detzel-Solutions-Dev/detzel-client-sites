/**
 * Inspection rules form, used by Inspect and Settings. Mutates the given rules object.
 */
import { el } from "../dom.js";
import { FIELDS } from "../../core/column-mapping.js";

const REQUIRABLE = ["name", "number", "jerseySize", "shortsSize", "quantity", "product", "color", "team", "printName"];

export function rulesEditor(rules, slot, onChange) {
  const wrap = el("div", { className: "rules" });
  const changed = () => onChange?.(rules);
  const uid = Math.random().toString(36).slice(2, 7);

  // Required fields
  const req = el("fieldset", { className: "group-fields" }, el("legend", {}, "Required fields"),
    ...REQUIRABLE.map((k) => {
      const id = `rq-${uid}-${k}`;
      const cb = el("input", { type: "checkbox", id, checked: rules.requiredFields.includes(k) });
      cb.addEventListener("change", () => { rules.requiredFields = cb.checked ? [...new Set([...rules.requiredFields, k])] : rules.requiredFields.filter((x) => x !== k); changed(); });
      return el("label", { className: "check", htmlFor: id }, cb, el("span", {}, FIELDS.find((f) => f.key === k).label));
    }));
  wrap.append(req);
  if (slot) {
    const customs = slot.headers.filter((_, i) => slot.mapping[i] === "custom");
    if (customs.length) {
      wrap.append(el("fieldset", { className: "group-fields" }, el("legend", {}, "Required custom columns"),
        ...customs.map((label, i) => {
          const id = `rqc-${uid}-${i}`;
          const cb = el("input", { type: "checkbox", id, checked: (rules.requiredCustom || []).includes(label) });
          cb.addEventListener("change", () => { const l = new Set(rules.requiredCustom || []); cb.checked ? l.add(label) : l.delete(label); rules.requiredCustom = [...l]; changed(); });
          return el("label", { className: "check", htmlFor: id }, cb, el("span", {}, label));
        })));
    }
  }

  const sel = (key, label, options, hint) => {
    const id = `rs-${uid}-${key}`;
    const s = el("select", { className: "input input--sm", id }, ...options.map(([v, t]) => el("option", { value: v, selected: String(rules[key]) === v }, t)));
    s.addEventListener("change", () => { rules[key] = s.value === "true" ? true : s.value === "false" ? false : s.value; changed(); renderPattern(); });
    return el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: id }, label), hint ? el("p", { className: "field__hint" }, hint) : null, s);
  };
  const text = (key, label, hint, toValue, fromValue) => {
    const id = `rt-${uid}-${key}`;
    const i = el("input", { className: "input input--sm", id, value: fromValue ? fromValue(rules[key]) : String(rules[key] ?? "") });
    i.addEventListener("change", () => { rules[key] = toValue ? toValue(i.value) : i.value; changed(); });
    return el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: id }, label), hint ? el("p", { className: "field__hint" }, hint) : null, i);
  };
  const list = (v) => String(v).split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : 0; };

  const patternHost = el("div");
  function renderPattern() {
    patternHost.textContent = "";
    if (rules.numberFormat === "custom") patternHost.append(text("numberPattern", "Custom number pattern", "A regular expression, for example \\d{1,2}|00", (v) => v.slice(0, 120)));
  }
  wrap.append(el("div", { className: "rules__grid" },
    sel("allowDuplicateNumbers", "Duplicate jersey numbers", [["false", "Not allowed"], ["true", "Allowed"]]),
    sel("duplicateScope", "Check duplicates within", [["team", "Each team"], ["team-division", "Each team and division"], ["order", "The whole order"]]),
    sel("numberFormat", "Allowed number format", [["any", "Anything"], ["digits", "Digits only"], ["digits-1-2", "1–2 digits (0–99, 00–09)"], ["digits-0-99", "0–99 without extra zeros"], ["custom", "Custom pattern"]]),
    sel("allowZeroQuantity", "Zero quantities", [["false", "Not allowed"], ["true", "Allowed"]]),
    text("minQuantity", "Minimum quantity", null, num),
    text("maxQuantity", "Maximum quantity", null, num),
    text("allowedSizes", "Allowed sizes", "Comma-separated. Leave empty to accept any label.", list, (v) => (v || []).join(", ")),
    text("allowedColors", "Allowed colors", "Comma-separated. Leave empty to accept any.", list, (v) => (v || []).join(", ")),
    sel("checkSimilarNames", "Similar names on a team", [["true", "Flag for review"], ["false", "Do not check"]])), patternHost);
  renderPattern();
  return wrap;
}
