/**
 * File slot card: drag-and-drop or keyboard file selection, paste, worksheet and header-row
 * choice, preview, replace and remove. Imported cells are rendered as text only.
 */
import { el, icon, clear, fmtBytes, fmtInt, plural } from "./dom.js";
import { importToSlot, importPasted, prepareSheet } from "../workspace.js";
import { nonEmptyRowCount } from "../core/importer.js";
import { contentDialog } from "./dialogs.js";
import { toast } from "./notifications.js";

export const ACCEPT = ".csv,.tsv,.txt,.tab,.xlsx,.xlsm,.xls,.ods,text/csv,text/tab-separated-values,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const KIND = { xlsx: "Excel workbook", xls: "Excel 97–2003 workbook", ods: "OpenDocument spreadsheet", text: "Delimited text" };

/**
 * @param {{key:string, title:string, hint:string, slot:any, onChange:(slot:any|null)=>void, busyText?:string}} opts
 */
export function fileCard(opts) {
  const card = el("section", { className: "file-card", "aria-labelledby": `fc-${opts.key}-title` });
  const render = () => {
    clear(card);
    card.classList.toggle("has-file", !!opts.slot);
    card.append(el("header", { className: "file-card__head" },
      el("h2", { className: "file-card__title", id: `fc-${opts.key}-title` }, opts.title),
      el("p", { className: "file-card__hint" }, opts.hint)));
    if (!opts.slot) card.append(dropzone()); else card.append(details(opts.slot));
  };

  const input = el("input", { type: "file", accept: ACCEPT, className: "sr-only", tabIndex: -1, id: `fc-${opts.key}-input`, "aria-hidden": "true" });
  input.addEventListener("change", () => { if (input.files[0]) load(input.files[0]); input.value = ""; });

  async function load(file) {
    const status = card.querySelector("[data-fc-status]");
    card.classList.add("is-busy");
    if (status) status.textContent = `Reading ${file.name}…`;
    try {
      const slot = await importToSlot(file, file.name, file.size);
      opts.slot = slot;
      render();
      opts.onChange(slot);
      toast(`${file.name} loaded: ${plural(dataRows(slot), "data row")}.`, { kind: "success", timeout: 3000 });
    } catch (err) {
      if (err.code === "cancelled") return;
      showError(err.message || "This file could not be read.");
    } finally {
      card.classList.remove("is-busy");
    }
  }

  function showError(msg) {
    const box = card.querySelector("[data-fc-error]");
    if (box) { box.hidden = false; box.textContent = ""; box.append(icon("alert"), el("span", {}, msg)); box.focus(); }
    else toast(msg, { kind: "error", timeout: 9000 });
  }

  function dropzone() {
    const zone = el("div", { className: "dropzone", tabIndex: 0, role: "button", "aria-describedby": `fc-${opts.key}-formats`, "aria-label": `${opts.title}: choose a file or drop it here` },
      icon("upload", "icon dropzone__icon"),
      el("p", { className: "dropzone__main" }, el("strong", {}, "Drop a file here"), " or press to choose"),
      el("p", { className: "dropzone__formats", id: `fc-${opts.key}-formats` }, "CSV, TSV, XLSX, XLS or ODS · up to 25 MB"),
      el("p", { className: "dropzone__status sr-only", "data-fc-status": "", "aria-live": "polite" }));
    const open = () => input.click();
    zone.addEventListener("click", open);
    zone.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    ["dragenter", "dragover"].forEach((t) => zone.addEventListener(t, (e) => { e.preventDefault(); zone.classList.add("is-over"); }));
    ["dragleave", "dragend"].forEach((t) => zone.addEventListener(t, () => zone.classList.remove("is-over")));
    zone.addEventListener("drop", (e) => {
      e.preventDefault();
      zone.classList.remove("is-over");
      const f = e.dataTransfer?.files?.[0];
      if (f) load(f);
    });
    const pasteBtn = el("button", { type: "button", className: "btn btn--ghost btn--sm" }, icon("paste"), el("span", {}, "Paste rows instead"));
    pasteBtn.addEventListener("click", () => pasteDialog());
    const err = el("div", { className: "inline-error", role: "alert", tabIndex: -1, hidden: true, "data-fc-error": "" });
    return el("div", { className: "file-card__empty" }, zone, input, err, el("div", { className: "file-card__alt" }, pasteBtn));
  }

  function pasteDialog() {
    contentDialog({
      title: `Paste ${opts.title.toLowerCase()}`,
      render: (body, close) => {
        const ta = el("textarea", { className: "input paste-area", rows: 12, id: "paste-input", placeholder: "Name\tNumber\tSize\nMorgan Ellis\t07\tM", spellcheck: false });
        const err = el("p", { className: "field__error", hidden: true });
        body.append(el("p", {}, "Copy the rows from your spreadsheet, including the header row, and paste them here. Tabs and commas both work."),
          el("label", { className: "field__label", htmlFor: "paste-input" }, "Spreadsheet rows"), ta, err,
          el("div", { className: "dialog__foot dialog__foot--inline" },
            el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: () => close() } }, el("span", {}, "Cancel")),
            el("button", { type: "button", className: "btn btn--primary btn--sm", on: { click: async () => {
              if (!ta.value.trim()) { err.hidden = false; err.textContent = "Paste at least a header row and one player."; ta.focus(); return; }
              try {
                const slot = await importPasted(ta.value);
                close();
                opts.slot = slot; render(); opts.onChange(slot);
              } catch (e) { err.hidden = false; err.textContent = e.message; }
            } } }, el("span", {}, "Use pasted rows"))));
      }
    });
  }

  function details(slot) {
    const sheet = slot.sheets[slot.sheetIndex];
    const wrap = el("div", { className: "file-card__body" });
    const meta = el("dl", { className: "file-meta" },
      metaItem("File", slot.fileName), metaItem("Type", KIND[slot.kind] || "Spreadsheet"),
      slot.size ? metaItem("Size", fmtBytes(slot.size)) : null,
      metaItem("Rows", fmtInt(dataRows(slot))), metaItem("Columns", fmtInt(slot.headers.length)),
      slot.delimiter ? metaItem("Separator", slot.delimiter) : null);
    const controls = el("div", { className: "file-card__controls" });
    if (slot.sheets.length > 1) {
      const sel = el("select", { className: "input input--sm", id: `fc-${opts.key}-sheet` },
        ...slot.sheets.map((s, i) => el("option", { value: String(i), selected: i === slot.sheetIndex }, `${s.name}${s.hidden ? " (hidden)" : ""} — ${plural(nonEmptyRowCount(s.rows), "row")}`)));
      sel.addEventListener("change", () => { slot.sheetIndex = Number(sel.value); prepareSheet(slot); render(); opts.onChange(slot); });
      controls.append(el("div", { className: "field field--inline" }, el("label", { className: "field__label", htmlFor: sel.id }, "Worksheet"), sel));
    }
    const maxHeader = Math.min(sheet.rows.length, 25);
    const hsel = el("select", { className: "input input--sm", id: `fc-${opts.key}-header` },
      ...Array.from({ length: Math.max(1, maxHeader) }, (_, i) => el("option", { value: String(i), selected: i === slot.headerRow }, `Row ${i + 1}: ${previewText(sheet.rows[i])}`)));
    hsel.addEventListener("change", () => { slot.headerRow = Number(hsel.value); prepareSheet(slot, { keepHeaderRow: true }); render(); opts.onChange(slot); });
    controls.append(el("div", { className: "field field--inline" }, el("label", { className: "field__label", htmlFor: hsel.id }, "Header row"), hsel));

    const replace = el("button", { type: "button", className: "btn btn--ghost btn--sm" }, icon("upload"), el("span", {}, "Replace"));
    replace.addEventListener("click", () => input.click());
    const remove = el("button", { type: "button", className: "btn btn--ghost btn--sm" }, icon("trash"), el("span", {}, "Remove"));
    remove.addEventListener("click", () => { opts.slot = null; render(); opts.onChange(null); card.querySelector(".dropzone")?.focus(); });

    wrap.append(meta, controls);
    for (const w of slot.warnings || []) wrap.append(el("p", { className: "notice notice--warn" }, icon("alert"), el("span", {}, w)));
    if (sheet.formulaWithoutValue) wrap.append(el("p", { className: "notice notice--warn" }, icon("alert"), el("span", {}, `${sheet.formulaWithoutValue} formula cell(s) on this sheet have no saved value and are treated as blank.`)));
    if (slot.kind === "text" || slot.kind === "xls") wrap.append(el("p", { className: "file-card__fineprint" },
      el("span", {}, slot.kind === "text" ? "Values are read exactly as written. If this CSV was saved from Excel, leading zeros (07) may already have been removed by Excel." : "Older .xls files store numbers without leading zeros unless the cell was formatted as text.")));
    wrap.append(previewTable(slot), el("div", { className: "file-card__actions" }, replace, remove, input));
    return wrap;
  }

  render();
  return { node: card, setSlot: (s) => { opts.slot = s; render(); } };
}

function metaItem(k, v) { return el("div", {}, el("dt", {}, k), el("dd", {}, v)); }
function previewText(row) { const s = (row || []).filter((c) => String(c).trim()).slice(0, 4).join(" · "); return s.length > 48 ? s.slice(0, 47) + "…" : s || "(blank)"; }
export function dataRows(slot) { const rows = slot.sheets[slot.sheetIndex].rows; return nonEmptyRowCount(rows.slice(slot.headerRow + 1)); }

export function previewTable(slot, limit = 6) {
  const rows = slot.sheets[slot.sheetIndex].rows;
  const body = rows.slice(slot.headerRow + 1).filter((r) => r.some((c) => String(c).trim())).slice(0, limit);
  const table = el("table", { className: "preview" },
    el("caption", { className: "sr-only" }, `First ${body.length} rows of ${slot.fileName}`),
    el("thead", {}, el("tr", {}, ...slot.headers.map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, ...body.map((r) => el("tr", {}, ...slot.headers.map((_, i) => el("td", {}, r[i] ?? ""))))));
  return el("div", { className: "preview-wrap", tabIndex: 0, role: "region", "aria-label": `Preview of ${slot.fileName}` }, table);
}
