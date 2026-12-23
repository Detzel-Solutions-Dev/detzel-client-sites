/**
 * Production summary panel: grouped counts for original vs revised with net difference.
 * Grouping fields are chosen by the user; records and quantity-weighted units are kept apart.
 */
import { el, icon, clear, fmtInt, plural } from "./dom.js";
import { productionSummary, SUMMARY_PRESETS } from "../core/summaries.js";
import { FIELD_BY_KEY } from "../core/column-mapping.js";
import { signed } from "../core/export-format.js";

/**
 * @param {{originalRecords:any[], updatedRecords:any[], mapped:Set<string>, customLabels:string[], sizeOrder:string[], single?:boolean, onExport?:(summary, measure)=>void}} o
 */
export function summaryPanel(o) {
  const root = el("div", { className: "summary-panel" });
  const available = (fields) => fields.every((f) => f.startsWith("custom:") || o.mapped.has(f));
  const presets = SUMMARY_PRESETS.filter((p) => available(p.fields));
  let fields = presets[0]?.fields || [];
  let measure = "auto";
  let current = null;

  function render() {
    clear(root);
    const options = [...o.mapped].filter((f) => !["name", "firstName", "lastName", "printName", "playerId", "notes", "quantity", "orderId"].includes(f))
      .map((f) => ({ key: f, label: FIELD_BY_KEY[f].label })).concat(o.customLabels.map((l) => ({ key: `custom:${l}`, label: l })));
    const presetBar = el("div", { className: "chip-tabs", role: "group", "aria-label": "Group by preset" },
      ...presets.map((p) => el("button", { type: "button", className: "chip-tab", "aria-pressed": String(p.fields.join() === fields.join()), on: { click: () => { fields = [...p.fields]; render(); } } }, p.label)));
    const custom = el("fieldset", { className: "group-fields" }, el("legend", {}, "Group by"),
      ...options.map((opt) => {
        const id = `grp-${opt.key.replace(/[^a-z0-9]/gi, "")}`;
        const cb = el("input", { type: "checkbox", id, checked: fields.includes(opt.key) });
        cb.addEventListener("change", () => { fields = cb.checked ? [...fields, opt.key] : fields.filter((f) => f !== opt.key); render(); });
        return el("label", { className: "check", htmlFor: id }, cb, el("span", {}, opt.label));
      }));
    root.append(presetBar, custom);
    if (!fields.length) {
      root.append(el("p", { className: "notice" }, icon("info"), el("span", {}, options.length ? "Choose at least one field to group by." : "Map a size, product, color or team column to see production totals.")));
      return;
    }
    current = productionSummary(o.originalRecords, o.updatedRecords, fields, { sizeOrder: o.sizeOrder });
    const useUnits = measure === "units" || (measure === "auto" && current.hasQuantity);
    const msel = el("select", { className: "input input--sm", id: "sum-measure" },
      el("option", { value: "auto", selected: measure === "auto" }, current.hasQuantity ? "Automatic (units)" : "Automatic (records)"),
      el("option", { value: "records", selected: measure === "records" }, "Records (rows)"),
      current.hasQuantity ? el("option", { value: "units", selected: measure === "units" }, "Quantity (units)") : null);
    msel.addEventListener("change", () => { measure = msel.value; render(); });
    const k = useUnits ? "units" : "records";
    const dk = useUnits ? "diffUnits" : "diffRecords";
    const t = current.totals;
    const table = el("table", { className: "sum-table" },
      el("caption", { className: "sr-only" }, `Production summary by ${current.fields.map((f) => f.label).join(" and ")}`),
      el("thead", {}, el("tr", {}, ...current.fields.map((f) => el("th", { scope: "col" }, f.label)),
        o.single ? null : el("th", { scope: "col", className: "num-col" }, "Original"),
        el("th", { scope: "col", className: "num-col" }, o.single ? (useUnits ? "Units" : "Records") : "Revised"),
        o.single ? null : el("th", { scope: "col", className: "num-col" }, "Difference"))),
      el("tbody", {}, ...current.rows.map((r) => el("tr", { className: r.hasBlank ? "is-blank" : "" },
        ...r.labels.map((l, i) => el(i === 0 ? "th" : "td", i === 0 ? { scope: "row" } : {}, l === "(blank)" ? el("span", { className: "val-missing" }, "Blank") : l)),
        o.single ? null : el("td", { className: "num-col" }, fmtInt(r.original[k])),
        el("td", { className: "num-col" }, fmtInt(r.updated[k]), r.updated.uncounted && useUnits ? el("span", { className: "uncounted", title: "Rows with an unreadable quantity" }, ` +${r.updated.uncounted}?`) : null),
        o.single ? null : el("td", { className: `num-col diff ${r[dk] > 0 ? "diff--up" : r[dk] < 0 ? "diff--down" : ""}` }, r[dk] === 0 ? "0" : signed(r[dk]))))),
      el("tfoot", {}, el("tr", {}, el("th", { scope: "row", colSpan: current.fields.length }, "Total"),
        o.single ? null : el("td", { className: "num-col" }, fmtInt(t.original[k])),
        el("td", { className: "num-col" }, fmtInt(t.updated[k])),
        o.single ? null : el("td", { className: "num-col diff" }, signed(t.updated[k] - t.original[k])))));
    root.append(el("div", { className: "summary-panel__bar" },
      el("div", { className: "filter" }, el("label", { htmlFor: "sum-measure" }, "Count"), msel),
      o.onExport ? el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: () => o.onExport(current, useUnits ? "units" : "records") } }, icon("download"), el("span", {}, "Export summary")) : null),
      el("div", { className: "table-scroll", tabIndex: 0, role: "region", "aria-label": "Production summary" }, table));
    const notes = [];
    if (current.blankGroups) notes.push(`${plural(current.blankGroups, "group")} include a blank value. Those records are counted under “Blank”, not guessed.`);
    if (useUnits && (t.original.uncounted || t.updated.uncounted)) notes.push(`${t.original.uncounted + t.updated.uncounted} row(s) have a quantity that could not be read and are not included in the unit totals.`);
    if (!useUnits) notes.push("Counting rows. A player with two garment rows is counted twice: once per garment.");
    for (const n of notes) root.append(el("p", { className: "notice" }, icon("info"), el("span", {}, n)));
  }
  render();
  return { node: root, get: () => current, measure: () => measure };
}
