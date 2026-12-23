/**
 * Single-roster inspection with configurable rules. Rule changes here apply to this
 * inspection; "Save as my default rules" stores them in Settings.
 */
import { el, icon, clear, plural } from "../dom.js";
import { state } from "../../state.js";
import { fileCard } from "../file-input.js";
import { mappingEditor } from "../mapping-editor.js";
import { reviewTable } from "../comparison-table.js";
import { summaryPanel } from "../summary-panel.js";
import { pageHeader, statGrid, button, notice, tabs, busy } from "../components.js";
import { run } from "../../engine-client.js";
import { ensureAccess } from "../../access.js";
import { SAMPLES, fetchSample, slotInput, slotProblems } from "../../workspace.js";
import { adoptReviewState } from "../../core/review-state.js";
import { saveSettings, sizeOrderList } from "../../features/settings.js";
import { inspectionReport, duplicateReport, sizeSummaryReport } from "../../features/reports.js";
import { downloadCsv, downloadXlsx } from "../../features/exports.js";
import { downloadPdf } from "../../features/pdf.js";
import { printReports } from "../../features/print.js";
import { rulesEditor } from "./rules-editor.js";
import { toast } from "../notifications.js";

let root, tab = "findings";
const insp = () => state.inspect;

export async function render(host, params) {
  root = host;
  if (params.sample && SAMPLES[params.sample]?.mode === "inspect") {
    history.replaceState(null, "", "#/inspect");
    const b = busy(root, "Loading sample roster");
    try { insp().file = await fetchSample(SAMPLES[params.sample].file); insp().sample = true; insp().result = null; b.done(); await inspectNow(); }
    catch (err) { b.done(); toast(err.message, { kind: "error" }); }
  }
  draw();
}

function draw() {
  clear(root);
  const s = insp();
  if (!s.rules) s.rules = { ...state.settings.rules };
  root.append(pageHeader({ eyebrow: s.sample ? "Sample roster · fictional data" : "Single roster", title: "Inspect a roster",
    intro: "Check one roster for missing values, duplicate numbers, repeated players, unreadable quantities and unexpected sizes before it goes to production." }));
  const card = fileCard({ key: "inspect", title: "Roster", hint: "Any roster or order spreadsheet.", slot: s.file, onChange: (slot) => { s.file = slot; s.result = null; s.sample = false; draw(); } });
  root.append(el("div", { className: "file-single" }, card.node));
  if (!s.file) {
    root.append(el("p", { className: "muted" }, "Or open a sample: ",
      ...["problem", "multiteam", "custom"].flatMap((id, i) => [i ? " · " : "", el("a", { href: `#/inspect?sample=${id}` }, SAMPLES[id].label)])));
    return;
  }
  const grid = el("div", { className: "inspect-grid" });
  grid.append(mappingEditor({ key: "i", title: "Columns", slot: s.file, onChange: () => { s.result = null; drawAction(); } }).node,
    el("section", { className: "rules-box", "aria-labelledby": "rules-title" }, el("h3", { id: "rules-title" }, "Rules for this check"),
      rulesEditor(s.rules, s.file, () => { s.result = null; drawAction(); }),
      el("button", { type: "button", className: "link-btn", on: { click: () => { state.settings.rules = { ...s.rules }; saveSettings(state.settings); toast("Saved as your default rules.", { kind: "success" }); } } }, "Save as my default rules")));
  root.append(grid);
  const action = el("div", { className: "compare-action" });
  const resHost = el("div");
  root.append(action, resHost);
  function drawAction() {
    clear(action);
    const { errors } = slotProblems(s.file);
    const btn = el("button", { type: "button", className: "btn btn--primary", disabled: errors.length > 0, on: { click: async () => { await inspectNow(); drawResults(resHost); } } }, el("span", {}, s.result ? "Inspect again" : "Inspect roster"), icon("arrow", "icon icon--arrow"));
    action.append(...errors.map((e) => notice(e, "crit")), el("div", { className: "compare-action__row" }, btn));
    if (!s.result) clear(resHost);
  }
  drawAction();
  if (s.result) drawResults(resHost);
}

async function inspectNow() {
  const s = insp();
  const b = busy(root, "Inspecting roster");
  try {
    await ensureAccess({ kind: "inspect", sample: !!s.file.sample, inputs: [slotInput(s.file)] });
    const result = await run("inspect", { input: slotInput(s.file), config: { options: state.settings.compare, rules: s.rules } });
    s.review = adoptReviewState(s.review, result.datasetHash).state;
    s.result = result;
  } catch (err) { if (err.code !== "cancelled") toast(err.message, { kind: "error" }); }
  b.done();
}

function drawResults(host) {
  clear(host);
  const s = insp(), r = s.result;
  if (!r) return;
  const sum = r.summary;
  host.append(statGrid([["Records", sum.records], ["Players", sum.players], ["Units", sum.units.hasQuantity ? sum.units.total : "—", { hint: sum.units.uncounted ? `${sum.units.uncounted} unreadable` : "" }],
    ["Critical issues", sum.issues.critical, { tone: sum.issues.critical ? "crit" : "" }], ["Needs review", sum.issues.review, { tone: sum.issues.review ? "warn" : "" }], ["Informational", sum.issues.info]], "Inspection summary"));
  if (!r.findings.length) host.append(el("div", { className: "clear-result" }, icon("check"), el("div", {}, el("strong", {}, "No issues found with these rules."), el("p", {}, "This does not guarantee the order is correct. Check names, artwork and anything the rules do not cover."))));
  const set = state.settings;
  const rep = () => inspectionReport(s, set, s.review);
  host.append(el("div", { className: "export-bar" }, el("span", { className: "export-bar__label" }, "Inspection report"),
    button("PDF", { icon: "download", onClick: async () => downloadPdf([rep()], { paper: set.paperSize, logo: set.reportLogo, company: set.companyName, fileName: `${s.file.fileName} inspection` }).catch((e) => toast(e.message, { kind: "error" })) }),
    button("Excel", { icon: "download", onClick: () => downloadXlsx([rep(), duplicateReport(null, set, r.findings)], `${s.file.fileName} inspection`) }),
    button("CSV", { icon: "download", onClick: () => downloadCsv(rep(), `${s.file.fileName} inspection`) }),
    button("Print", { icon: "print", onClick: () => printReports([rep()], set) }),
    el("a", { className: "text-link", href: "#/packing?source=inspect" }, "Packing lists for this roster")));
  const rows = r.findings.map((f) => {
    const rec = r.roster.records.find((x) => x.id === f.recordIds[0]);
    return { key: `iss:${f.rule}:${f.recordIds.join(",")}`, itemKey: null, category: "issue", rule: f.rule, name: rec?.displayName || "", team: rec?.values.team || "", product: rec?.values.product || "",
      number: rec?.values.number || "", jerseySize: rec?.values.jerseySize || "", shortsSize: "", originalRow: null, updatedRow: f.rows.join(", "), field: f.field || null,
      fieldLabel: f.field ? labelOf(f.field) : "Roster check", from: "", to: "", severity: f.severity, explanation: f.message, recordIds: f.recordIds };
  });
  const t = tabs("insp", [
    { id: "findings", label: "Findings", count: rows.length, render: (p) => p.append(reviewTable({ id: "ins", rows, review: s.review, records: r.roster.records, inspection: true, onChange: () => {}, initialView: "all" }).node) },
    { id: "summary", label: "Production summary", render: (p) => p.append(summaryPanel({ originalRecords: [], updatedRecords: r.roster.records, mapped: new Set(r.roster.mapped), customLabels: [], sizeOrder: sizeOrderList(set), single: true,
      onExport: (sm, measure) => downloadXlsx([sizeSummaryReport(null, set, sm.fields.map((f) => f.key), measure, sizeOrderList(set), r.roster.records)], `${s.file.fileName} summary`) }).node) }
  ], tab, (id) => { tab = id; });
  host.append(t.node);
  host.append(el("p", { className: "muted" }, `${plural(r.roster.records.length, "record")} checked. Rules: required ${s.rules.requiredFields.join(", ") || "none"}; duplicates ${s.rules.allowDuplicateNumbers ? "allowed" : `checked per ${s.rules.duplicateScope}`}.`));
}

import { FIELD_BY_KEY } from "../../core/column-mapping.js";
function labelOf(f) { return FIELD_BY_KEY[f]?.label || f; }
