/**
 * Report center for the current comparison: choose a report, its fields, paper size and
 * format. Every report is built from the live comparison result and review state.
 */
import { el, icon, clear } from "../dom.js";
import { state } from "../../state.js";
import { pageHeader, button, emptyState, notice } from "../components.js";
import { comparisonReport, missingReport, duplicateReport, updatedRosterReport, sizeSummaryReport } from "../../features/reports.js";
import { downloadCsv, downloadXlsx } from "../../features/exports.js";
import { downloadPdf } from "../../features/pdf.js";
import { printReports } from "../../features/print.js";
import { REPORT_FIELDS, saveSettings, sizeOrderList } from "../../features/settings.js";
import { SUMMARY_PRESETS } from "../../core/summaries.js";
import { toast } from "../notifications.js";

const REPORTS = [
  { id: "comparison", title: "Comparison report", text: "Every change, addition, removal and issue with review status and notes.", formats: ["pdf", "xlsx", "csv", "print"] },
  { id: "unresolved", title: "Unresolved issues only", text: "Rows not yet confirmed or ignored. Send this to whoever needs to answer the questions.", formats: ["pdf", "xlsx", "csv", "print"] },
  { id: "updated-roster", title: "Updated production roster", text: "The updated file exactly as received, with a status column. Your original file is never changed.", formats: ["xlsx", "csv"] },
  { id: "missing", title: "Missing information", text: "Blank required values and values removed in the revision.", formats: ["pdf", "xlsx", "csv", "print"] },
  { id: "duplicates", title: "Duplicate numbers", text: "Repeated jersey numbers and repeated player entries in the updated roster.", formats: ["pdf", "xlsx", "csv", "print"] },
  { id: "size-summary", title: "Size quantity summary", text: "Original, revised and net difference by size.", formats: ["pdf", "xlsx", "csv", "print"] },
  { id: "all", title: "Complete workbook", text: "All of the above as separate sheets in one Excel file.", formats: ["xlsx"] }
];
const FORMAT_LABEL = { pdf: "PDF", xlsx: "Excel", csv: "CSV", print: "Print" };

export function render(root) {
  const ws = state.ws, set = state.settings;
  root.append(pageHeader({ eyebrow: "Exports", title: "Reports", intro: "Download or print reports for the comparison that is open. Jersey numbers and sizes are kept as text so leading zeros survive." }));
  if (!ws.result) {
    root.append(emptyState({ iconName: "report", title: "No comparison open", text: "Reports are built from a comparison. Open one, or try the sample order.",
      actions: [button("Compare rosters", { kind: "primary", href: "#/compare" }), button("Open sample order", { href: "#/compare?sample=basketball" }), button("Inspection reports", { href: "#/inspect" })] }));
    return;
  }
  root.append(notice(`Reports for “${ws.name || "Untitled comparison"}” · ${ws.result.original.fileName} → ${ws.result.updated.fileName}`, "info", "report"));

  // Options
  const opts = el("section", { className: "panel report-options", "aria-labelledby": "ro-title" }, el("h2", { id: "ro-title" }, "Report options"));
  const paper = el("select", { className: "input input--sm", id: "ro-paper" }, el("option", { value: "letter", selected: set.paperSize === "letter" }, "US Letter"), el("option", { value: "a4", selected: set.paperSize === "a4" }, "A4"));
  paper.addEventListener("change", () => { set.paperSize = paper.value; saveSettings(set); });
  const presets = SUMMARY_PRESETS.filter((p) => p.fields.every((f) => ws.result.updated.mapped.includes(f) && ws.result.original.mapped.includes(f)));
  const sumSel = el("select", { className: "input input--sm", id: "ro-sum" }, ...presets.map((p) => el("option", { value: p.id }, p.label)));
  const fieldsBox = el("fieldset", { className: "group-fields" }, el("legend", {}, "Include in change reports"),
    ...REPORT_FIELDS.map((f) => {
      const id = `rf-${f.key}`;
      const cb = el("input", { type: "checkbox", id, checked: set.reportFields[f.key] !== false });
      cb.addEventListener("change", () => { set.reportFields[f.key] = cb.checked; saveSettings(set); });
      return el("label", { className: "check", htmlFor: id }, cb, el("span", {}, f.label));
    }));
  opts.append(el("div", { className: "rules__grid" },
    el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "ro-paper" }, "Paper size (PDF and print)"), paper),
    presets.length ? el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "ro-sum" }, "Size summary groups by"), sumSel) : null), fieldsBox,
    el("p", { className: "muted" }, "Company name and logo for reports are set in ", el("a", { href: "#/settings" }, "Settings"), "."));
  root.append(opts);

  const build = (id) => {
    const so = sizeOrderList(set);
    const sumFields = (presets.find((p) => p.id === sumSel.value) || presets[0])?.fields;
    switch (id) {
      case "comparison": return [comparisonReport(ws, set)];
      case "unresolved": return [comparisonReport(ws, set, { onlyUnresolved: true })];
      case "updated-roster": return [updatedRosterReport(ws, set)];
      case "missing": return [missingReport(ws, set)];
      case "duplicates": return [duplicateReport(ws, set)];
      case "size-summary": return sumFields ? [sizeSummaryReport(ws, set, sumFields, ws.result.summary.updatedUnits.hasQty ? "units" : "records", so)] : [];
      case "all": return [comparisonReport(ws, set), comparisonReport(ws, set, { onlyUnresolved: true }), updatedRosterReport(ws, set), missingReport(ws, set), duplicateReport(ws, set),
        ...(sumFields ? [sizeSummaryReport(ws, set, sumFields, ws.result.summary.updatedUnits.hasQty ? "units" : "records", so)] : [])];
    }
    return [];
  };

  const list = el("ul", { className: "report-list" });
  for (const rpt of REPORTS) {
    const ordered = [...rpt.formats].sort((a, b) => (b === set.exportFormat) - (a === set.exportFormat));
    list.append(el("li", { className: "report-item" },
      el("div", {}, el("h3", {}, rpt.title), el("p", { className: "muted" }, rpt.text)),
      el("div", { className: "report-item__actions" }, ...ordered.map((f, i) => button(FORMAT_LABEL[f], { kind: i === 0 ? "primary" : "ghost", icon: f === "print" ? "print" : "download", onClick: () => go(rpt.id, f), attrs: { "aria-label": `${rpt.title}: ${FORMAT_LABEL[f]}` } })))));
  }
  root.append(list);

  async function go(id, fmt) {
    const reps = build(id);
    if (!reps.length) { toast("Map a size column in both files to build a size summary.", { kind: "warn" }); return; }
    const base = `${ws.name || "order"} ${reps.length > 1 ? "reports" : reps[0].title}`;
    try {
      if (fmt === "csv") downloadCsv(reps[0], base);
      if (fmt === "xlsx") await downloadXlsx(reps, base);
      if (fmt === "pdf") { toast("Building PDF…", { timeout: 2000 }); await downloadPdf(reps, { paper: set.paperSize, logo: set.reportLogo, company: set.companyName, fileName: base }); }
      if (fmt === "print") printReports(reps, set);
    } catch (err) { toast(err.message || "Export failed.", { kind: "error" }); }
  }
  root.append(el("p", { className: "muted" }, icon("box"), " Packing slips and the complete packing list are on the ", el("a", { href: "#/packing" }, "Packing lists"), " page."));
  void clear;
}
