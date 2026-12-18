/**
 * Report definitions. Each builder returns a table model shared by CSV, XLSX, PDF and print:
 *   { id, title, subtitle, meta: [[label, value]], stats: [[label, value]], columns: [{key, label, numeric?, mono?, width?}], rows: [{}], notes: [] }
 * Values are raw text from the spreadsheets; nothing is invented.
 */
import { statusOf, DECISIONS } from "../core/review-state.js";
import { identityName } from "../core/records.js";
import { productionSummary } from "../core/summaries.js";
import { FIELD_BY_KEY } from "../core/column-mapping.js";
import { formatDateTime, signed } from "../core/export-format.js";
import { shortHash } from "../core/hash.js";

const CATEGORY_TEXT = { changed: "Changed", added: "Added", removed: "Removed", ambiguous: "Needs manual match", suggestion: "Possible match", issue: "Roster issue", unchanged: "Unchanged" };
const SEVERITY_TEXT = { critical: "Critical issue", review: "Needs review", info: "Informational", none: "" };

export function baseMeta(ws, settings) {
  const r = ws.result;
  const meta = [];
  if (ws.name) meta.push(["Order", ws.name]);
  if (ws.orderNumber) meta.push(["Order number", ws.orderNumber]);
  if (ws.customer) meta.push(["Customer / team", ws.customer]);
  if (settings.companyName) meta.push(["Prepared by", settings.companyName]);
  if (r) {
    meta.push(["Compared", formatDateTime(r.createdAt)]);
    meta.push(["Original file", `${r.original.fileName}${ws.files.original?.sheets?.length > 1 ? ` (${ws.files.original.sheets[ws.files.original.sheetIndex].name})` : ""}`]);
    meta.push(["Updated file", `${r.updated.fileName}${ws.files.updated?.sheets?.length > 1 ? ` (${ws.files.updated.sheets[ws.files.updated.sheetIndex].name})` : ""}`]);
    if (r.datasetHash) meta.push(["Revision ID", shortHash(r.datasetHash)]);
  }
  if (ws.sample) meta.push(["Data", "Fictional sample order"]);
  return meta;
}

export function comparisonStats(r) {
  const s = r.summary;
  return [["Original records", s.originalRecords], ["Revised records", s.updatedRecords], ["Matched", s.matched], ["Modified", s.modified],
    ["Unchanged", s.unchanged], ["Added", s.added], ["Removed", s.removed], ["Field changes", s.fieldChanges],
    ["Unresolved matches", s.unresolved], ["Critical issues", s.issues.critical], ["Needs review", s.issues.review]];
}

function decisionText(review, key) { const s = statusOf(review, key); return s ? DECISIONS[s] : "Open"; }
function rowRefs(r) { return [r.originalRow ? `O:${r.originalRow}` : "", r.updatedRow ? `U:${r.updatedRow}` : ""].filter(Boolean).join(" "); }

/** Change report columns respecting the user's report-field choices. */
function changeColumns(fields) {
  const cols = [{ key: "name", label: "Player / record", width: 1.4 }];
  if (fields.team) cols.push({ key: "team", label: "Team" });
  if (fields.product) cols.push({ key: "product", label: "Product" });
  cols.push({ key: "category", label: "Type" }, { key: "field", label: "Field" }, { key: "from", label: "Original", mono: true }, { key: "to", label: "Updated", mono: true }, { key: "severity", label: "Status", width: 1.3 });
  if (fields.decision) cols.push({ key: "decision", label: "Review" });
  if (fields.rows) cols.push({ key: "rows", label: "Rows", mono: true });
  if (fields.explanation) cols.push({ key: "explanation", label: "Explanation", width: 1.8 });
  if (fields.note) cols.push({ key: "note", label: "Note", width: 1.4 });
  return cols;
}

function changeRow(r, review) {
  const missing = r.category === "changed" && r.changeKind === "cleared";
  return {
    name: r.name, team: r.team, product: r.product, category: CATEGORY_TEXT[r.category] || r.category,
    field: r.fieldLabel || "", from: r.category === "added" ? "" : String(r.from ?? ""),
    to: r.category === "removed" ? "" : missing ? "(blank)" : r.category === "issue" ? "" : String(r.to ?? ""),
    severity: SEVERITY_TEXT[r.severity] || "", decision: decisionText(review, r.key), rows: rowRefs(r),
    explanation: r.category === "issue" ? r.explanation : r.explanation, note: review?.decisions?.[r.key]?.note || ""
  };
}

/** Remove optional columns that are blank in every row (e.g. no product column in the files). */
function pruneEmpty(report, keep = ["name", "field", "from", "to", "category", "severity"]) {
  report.columns = report.columns.filter((c) => keep.includes(c.key) || report.rows.some((r) => String(r[c.key] ?? "").trim() !== ""));
  return report;
}

export function comparisonReport(ws, settings, { onlyUnresolved = false, title } = {}) {
  const r = ws.result;
  const rows = r.rows.filter((x) => x.category !== "unchanged")
    .filter((x) => !onlyUnresolved || !["confirmed", "ignored"].includes(statusOf(ws.review, x.key)));
  return pruneEmpty({
    id: onlyUnresolved ? "unresolved" : "comparison",
    title: title || (onlyUnresolved ? "Unresolved items" : settings.reportTitle || "Roster comparison report"),
    subtitle: onlyUnresolved ? "Changes and issues not yet confirmed or ignored" : "Differences between the original and updated roster",
    meta: baseMeta(ws, settings), stats: comparisonStats(r),
    columns: changeColumns(settings.reportFields),
    rows: rows.map((x) => changeRow(x, ws.review)),
    notes: [
      ...(r.onlyIn.original.length ? [`Only in the original file (not compared): ${r.onlyIn.original.join(", ")}.`] : []),
      ...(r.onlyIn.updated.length ? [`Only in the updated file (not compared): ${r.onlyIn.updated.join(", ")}.`] : []),
      `Fields compared: ${r.fields.map((f) => f.label).join(", ")}.`,
      "RosterStitch lists differences to support your review. It does not approve orders or guarantee they are error-free."
    ]
  });
}

export function missingReport(ws, settings) {
  const r = ws.result;
  const rows = r.rows.filter((x) => (x.category === "changed" && x.changeKind === "cleared") || (x.category === "issue" && /^(missing|quantity-blank)/.test(x.rule || "")));
  return { id: "missing", title: "Missing information", subtitle: "Blank required values and values removed in the revision", meta: baseMeta(ws, settings), stats: [],
    columns: [{ key: "name", label: "Player / record" }, { key: "field", label: "Field" }, { key: "from", label: "Was", mono: true }, { key: "explanation", label: "Detail", width: 2 }, { key: "rows", label: "Rows", mono: true }, { key: "decision", label: "Review" }],
    rows: rows.map((x) => ({ name: x.name, field: x.fieldLabel, from: x.category === "changed" ? x.from : "", explanation: x.category === "changed" ? "Value removed in the updated roster" : x.explanation, rows: rowRefs(x), decision: decisionText(ws.review, x.key) })),
    notes: rows.length ? [] : ["No missing information was found in the fields checked."] };
}

export function duplicateReport(ws, settings, findings) {
  const list = (findings || ws.result.issues.updated).filter((f) => /duplicate|identical/.test(f.rule));
  return { id: "duplicates", title: "Duplicate numbers and records", subtitle: `Duplicate scope: ${settings.rules.duplicateScope === "order" ? "whole order" : settings.rules.duplicateScope === "team-division" ? "team and division" : "team"}`,
    meta: ws ? baseMeta(ws, settings) : [], stats: [],
    columns: [{ key: "type", label: "Check" }, { key: "severity", label: "Status" }, { key: "message", label: "Detail", width: 3 }, { key: "rows", label: "Rows", mono: true }],
    rows: list.map((f) => ({ type: f.rule === "duplicate-number" ? "Duplicate number" : f.rule === "identical-record" ? "Identical record" : "Repeated player", severity: SEVERITY_TEXT[f.severity], message: f.message, rows: f.rows.join(", ") })),
    notes: list.length ? [] : ["No duplicates were found with the current rules."] };
}

/** The updated roster as uploaded, with a change summary column added. */
export function updatedRosterReport(ws, settings) {
  const slot = ws.files.updated;
  const r = ws.result;
  const rows = slot.sheets[slot.sheetIndex].rows;
  const status = new Map();
  for (const it of r.items) if (it.updated) status.set(it.updated.row, it.type === "added" ? "Added" : it.changes.length ? `Changed: ${it.changes.map((c) => c.label).join(", ")}` : "No change");
  const columns = slot.headers.map((h, i) => ({ key: `c${i}`, label: h, mono: ["number", "jerseySize", "shortsSize", "quantity", "sku", "playerId"].includes(slot.mapping[i]), text: true }));
  columns.push({ key: "status", label: "RosterStitch status", width: 1.6 });
  const out = [];
  for (let i = slot.headerRow + 1; i < rows.length; i++) {
    const cells = rows[i];
    if (!cells.some((c) => String(c).trim())) continue;
    const o = { status: status.get(i + 1) || "Not matched" };
    slot.headers.forEach((_, c) => { o[`c${c}`] = cells[c] ?? ""; });
    out.push(o);
  }
  return { id: "updated-roster", title: "Updated production roster", subtitle: "The updated file exactly as received, with each row’s comparison result", meta: baseMeta(ws, settings), stats: [], columns, rows: out,
    notes: ["Your original spreadsheet is never modified. This is a separate copy."] };
}

export function sizeSummaryReport(ws, settings, fields, measure, sizeOrder, single) {
  const sum = productionSummary(single ? [] : ws.result.original.records, single ? single : ws.result.updated.records, fields, { sizeOrder });
  const k = measure === "units" ? "units" : "records", dk = measure === "units" ? "diffUnits" : "diffRecords";
  const columns = [...sum.fields.map((f, i) => ({ key: `g${i}`, label: f.label }))];
  if (!single) columns.push({ key: "original", label: "Original", numeric: true });
  columns.push({ key: "revised", label: single ? (k === "units" ? "Units" : "Records") : "Revised", numeric: true });
  if (!single) columns.push({ key: "diff", label: "Difference", numeric: true });
  const rows = sum.rows.map((r) => {
    const o = { original: r.original[k], revised: r.updated[k], diff: r[dk] === 0 ? 0 : signed(r[dk]) };
    r.labels.forEach((l, i) => { o[`g${i}`] = l; });
    return o;
  });
  const total = { original: sum.totals.original[k], revised: sum.totals.updated[k], diff: signed(sum.totals.updated[k] - sum.totals.original[k]) };
  sum.fields.forEach((_, i) => { total[`g${i}`] = i === 0 ? "Total" : ""; });
  rows.push({ ...total, __total: true });
  const notes = [k === "units" ? "Quantity-weighted totals." : "Counting rows (one row per player/garment line)."];
  if (sum.totals.updated.uncounted || sum.totals.original.uncounted) notes.push(`${sum.totals.updated.uncounted + sum.totals.original.uncounted} row(s) with an unreadable quantity are not included.`);
  return { id: "size-summary", title: "Production summary", subtitle: `By ${sum.fields.map((f) => f.label).join(" and ")}`, meta: ws ? baseMeta(ws, settings) : [], stats: [], columns, rows, notes };
}

export function inspectionReport(insp, settings, review) {
  const sev = insp.result.summary.issues;
  return { id: "inspection", title: "Roster inspection", subtitle: insp.file.fileName,
    meta: [["File", insp.file.fileName], ["Inspected", formatDateTime(insp.result.createdAt)], ...(settings.companyName ? [["Prepared by", settings.companyName]] : [])],
    stats: [["Records", insp.result.summary.records], ["Players", insp.result.summary.players], ["Critical issues", sev.critical], ["Needs review", sev.review], ["Informational", sev.info]],
    columns: [{ key: "severity", label: "Status" }, { key: "field", label: "Field" }, { key: "message", label: "Finding", width: 3 }, { key: "rows", label: "Rows", mono: true }, { key: "decision", label: "Review" }, { key: "note", label: "Note" }],
    rows: insp.result.findings.map((f) => { const key = `iss:${f.rule}:${f.recordIds.join(",")}`; return { severity: SEVERITY_TEXT[f.severity], field: f.field ? (FIELD_BY_KEY[f.field]?.label || f.field) : "", message: f.message, rows: f.rows.join(", "), decision: decisionText(review, key), note: review?.decisions?.[key]?.note || "" }; }),
    notes: insp.result.findings.length ? [] : ["No issues were found with the current rules."] };
}

export function packingListReport(slips, packed, meta) {
  const rows = [];
  for (const s of slips) for (const l of s.lines) rows.push({ slip: s.title, player: l.player, number: l.number, garment: l.garment, size: l.jerseySize, shorts: l.shortsSize, color: l.color, qty: l.quantity === null ? l.quantityRaw || "?" : l.quantity, notes: l.notes, packed: packed[l.id] ? "Yes" : "No" });
  return { id: "packing-list", title: "Packing list", subtitle: `${slips.length} slips`, meta, stats: [],
    columns: [{ key: "slip", label: "Slip" }, { key: "player", label: "Player" }, { key: "number", label: "No.", mono: true }, { key: "garment", label: "Garment" }, { key: "size", label: "Size", mono: true }, { key: "shorts", label: "Shorts", mono: true }, { key: "color", label: "Color" }, { key: "qty", label: "Qty", numeric: true }, { key: "notes", label: "Instructions" }, { key: "packed", label: "Packed" }],
    rows, notes: [] };
}

export function vendorReport(v, settings) {
  const r = v.result;
  return { id: "vendor", title: "Vendor order verification", subtitle: r.mode === "aggregate" ? "Quantity totals by item" : "Player-level comparison",
    meta: [["Approved order", r.approvedFile], ["Vendor file", r.vendorFile], ["Checked", formatDateTime(new Date().toISOString())], ...(settings.companyName ? [["Prepared by", settings.companyName]] : [])],
    stats: Object.entries({ "Approved lines": r.summary.approvedRecords, "Vendor lines": r.summary.vendorRecords, Discrepancies: r.summary.discrepancies }),
    columns: [{ key: "label", label: "Problem" }, { key: "name", label: r.mode === "aggregate" ? "Item" : "Player / item", width: 1.6 }, { key: "field", label: "Field" }, { key: "expected", label: "Approved", mono: true }, { key: "actual", label: "Vendor", mono: true }, { key: "rows", label: "Rows", mono: true }],
    rows: r.discrepancies.map((d) => ({ label: d.label, name: d.name, field: d.field || "", expected: d.expected, actual: d.actual, rows: [d.approvedRow ? `A:${d.approvedRow}` : "", d.vendorRow ? `V:${d.vendorRow}` : ""].filter(Boolean).join(" ") })),
    notes: [`Checks performed: ${r.checks.join("; ")}.`, ...r.notPossible.map((n) => `Not checked — ${n}`)] };
}

export { identityName };
