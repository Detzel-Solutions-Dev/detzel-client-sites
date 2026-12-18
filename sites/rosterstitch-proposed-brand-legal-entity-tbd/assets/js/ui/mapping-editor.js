/**
 * Column mapping editor. Every automatic choice can be overridden; suggestions are shown but
 * never applied until the user accepts them.
 */
import { el, icon, clear } from "./dom.js";
import { FIELDS, FIELD_BY_KEY, CUSTOM, IGNORE, validateMapping, presetFromMapping } from "../core/column-mapping.js";
import { loadPresets, savePresets } from "../features/settings.js";
import { formDialog } from "./dialogs.js";
import { toast } from "./notifications.js";

const GROUPS = [...new Set(FIELDS.map((f) => f.group))];

export function mappingEditor({ key, title, slot, onChange, requireIdentity = true }) {
  const root = el("section", { className: "mapping", "aria-labelledby": `map-${key}-title` });
  const render = () => {
    clear(root);
    const { errors, warnings } = validateMapping(slot.mapping, slot.headers, { requireIdentity });
    const rows = slot.sheets[slot.sheetIndex].rows;
    const samples = (i) => rows.slice(slot.headerRow + 1).map((r) => String(r[i] ?? "").trim()).filter(Boolean).slice(0, 3);
    const head = el("header", { className: "mapping__head" },
      el("div", {}, el("h3", { id: `map-${key}-title` }, title), el("p", { className: "muted" }, slot.fileName, slot.presetName ? ` · saved mapping “${slot.presetName}”` : "")),
      el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: savePreset } }, icon("save"), el("span", {}, "Save mapping")));
    const table = el("table", { className: "mapping__table" },
      el("caption", { className: "sr-only" }, `Column mapping for ${slot.fileName}`),
      el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Column in file"), el("th", { scope: "col" }, "Use as"), el("th", { scope: "col" }, "Note"))));
    const tbody = el("tbody");
    slot.headers.forEach((h, i) => {
      const note = slot.notes.find((n) => n.column === i);
      const selId = `map-${key}-${i}`;
      const sel = el("select", { className: "input input--sm", id: selId });
      sel.append(el("option", { value: CUSTOM, selected: slot.mapping[i] === CUSTOM }, "Custom field (compare as is)"), el("option", { value: IGNORE, selected: slot.mapping[i] === IGNORE }, "Ignore this column"));
      for (const g of GROUPS) {
        const og = el("optgroup", { label: g });
        for (const f of FIELDS.filter((x) => x.group === g)) og.append(el("option", { value: f.key, selected: slot.mapping[i] === f.key }, f.label));
        sel.append(og);
      }
      sel.addEventListener("change", () => {
        slot.mapping[i] = sel.value;
        const n = slot.notes.find((x) => x.column === i);
        if (n) { n.status = "manual"; n.message = "Set by you."; }
        render(); onChange();
        root.querySelector(`#${selId}`)?.focus();
      });
      let noteCell = el("td", { className: "mapping__note" });
      const m = slot.mapping[i];
      if (note?.status === "suggested" && m === CUSTOM) {
        const use = el("button", { type: "button", className: "link-btn", on: { click: () => { slot.mapping[i] = note.field; note.status = "manual"; note.message = "Suggestion accepted."; render(); onChange(); } } }, `Use as ${FIELD_BY_KEY[note.field].label}`);
        noteCell.append(el("span", { className: "status status--review" }, "Suggestion"), " ", el("span", {}, note.message), " ", use);
      } else if (note?.status === "ambiguous" && m === CUSTOM) {
        noteCell.append(el("span", { className: "status status--review" }, "Choose"), " ", note.message);
      } else if (m === IGNORE) {
        noteCell.append(el("span", { className: "status status--neutral" }, "Ignored"), " Not compared.");
      } else if (m === CUSTOM) {
        noteCell.append(el("span", { className: "status status--neutral" }, "Custom"), " Compared by header name");
      } else if (note?.status === "matched") {
        noteCell.append(el("span", { className: "status status--ok", title: "Header recognized automatically" }, icon("check"), "Matched"));
      } else {
        noteCell.append(el("span", { className: "status status--ok" }, "Set"), " ", note?.message || "Set by you.");
      }
      tbody.append(el("tr", { className: m === IGNORE ? "is-ignored" : "" },
        el("th", { scope: "row" }, el("label", { htmlFor: selId, className: "mapping__col" }, h), el("span", { className: "mapping__sample" }, samples(i).join(" · ") || "No values")),
        el("td", {}, sel), noteCell));
    });
    table.append(tbody);
    root.append(head);
    for (const e of errors) root.append(el("p", { className: "notice notice--crit", role: "alert" }, icon("alert"), el("span", {}, e)));
    for (const w of warnings) root.append(el("p", { className: "notice notice--warn" }, icon("info"), el("span", {}, w)));
    root.append(el("div", { className: "table-scroll", tabIndex: 0, role: "region", "aria-label": `${title} columns` }, table));
  };

  async function savePreset() {
    const v = await formDialog({ title: "Save column mapping", intro: "Files with the same headers will use this mapping automatically. Stored in this browser only.",
      fields: [{ name: "name", label: "Preset name", value: slot.fileName.replace(/\.[^.]+$/, ""), required: true, maxlength: 60 }], submitLabel: "Save mapping" });
    if (!v) return;
    const list = loadPresets();
    const p = presetFromMapping(v.name, slot.headers, slot.mapping);
    const idx = list.findIndex((x) => x.signature === p.signature);
    if (idx >= 0) list[idx] = p; else list.unshift(p);
    savePresets(list);
    slot.presetName = v.name;
    render();
    toast(`Mapping “${v.name}” saved on this device.`, { kind: "success" });
  }

  render();
  return { node: root, refresh: render };
}
