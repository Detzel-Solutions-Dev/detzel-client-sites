/**
 * CSV and Excel output for report table models.
 * - CSV: UTF-8 with BOM, formula-injection safe (see core/export-format.js).
 * - XLSX: written with SheetJS. Identifier columns are stored as text cells so "07" stays
 *   "07"; numeric summary columns are real numbers. Text cells that look like formulas are
 *   stored as typed string cells, which are never evaluated.
 */
import { toCsv, safeFileName } from "../core/export-format.js";
import { download } from "../ui/dom.js";

let XLSX = null;
async function xlsx() {
  if (!XLSX) XLSX = await import("../../vendor/xlsx.min.mjs");
  return XLSX;
}

export function reportToCsv(report) {
  return toCsv(report.columns.map((c) => c.label), report.rows.map((r) => report.columns.map((c) => r[c.key] ?? "")));
}

export function downloadCsv(report, baseName) {
  download(safeFileName(baseName || report.title, "csv"), reportToCsv(report), "text/csv;charset=utf-8");
}

function sheetFor(X, report) {
  const aoa = [];
  aoa.push([report.title]);
  if (report.subtitle) aoa.push([report.subtitle]);
  for (const [k, v] of report.meta || []) aoa.push([k, v]);
  if ((report.stats || []).length) { aoa.push([]); for (const [k, v] of report.stats) aoa.push([k, v]); }
  aoa.push([]);
  const headerRow = aoa.length;
  aoa.push(report.columns.map((c) => c.label));
  for (const r of report.rows) aoa.push(report.columns.map((c) => r[c.key] ?? ""));
  if ((report.notes || []).length) { aoa.push([]); for (const n of report.notes) aoa.push([n]); }
  const ws = X.utils.aoa_to_sheet([]);
  aoa.forEach((row, ri) => row.forEach((v, ci) => {
    const addr = X.utils.encode_cell({ r: ri, c: ci });
    const col = ri > headerRow && ri <= headerRow + report.rows.length ? report.columns[ci] : null;
    if (typeof v === "number" && (!col || col.numeric || ri < headerRow)) ws[addr] = { t: "n", v };
    else {
      const s = String(v ?? "");
      // Typed string cell: spreadsheet programs never evaluate it as a formula, so the text is kept exactly.
      ws[addr] = { t: "s", v: s };
      if (col?.numeric && /^[-+]?\d+$/.test(s)) ws[addr] = { t: "n", v: Number(s) };
    }
  }));
  const lastRow = aoa.length - 1, lastCol = Math.max(...aoa.map((r) => r.length), 1) - 1;
  ws["!ref"] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lastRow, c: lastCol } });
  ws["!cols"] = report.columns.map((c) => ({ wch: Math.min(48, Math.max(c.label.length + 2, ...report.rows.slice(0, 200).map((r) => String(r[c.key] ?? "").length + 1), 8)) }));
  ws["!autofilter"] = { ref: X.utils.encode_range({ s: { r: headerRow, c: 0 }, e: { r: headerRow + report.rows.length, c: report.columns.length - 1 } }) };
  return ws;
}

/** One workbook, one sheet per report. */
export async function downloadXlsx(reports, baseName) {
  const X = await xlsx();
  const wb = X.utils.book_new();
  const used = new Set();
  for (const rep of reports) {
    let name = rep.title.replace(/[\\/?*[\]:]/g, " ").slice(0, 28) || "Sheet";
    while (used.has(name)) name = name.slice(0, 26) + "_" + used.size;
    used.add(name);
    X.utils.book_append_sheet(wb, sheetFor(X, rep), name);
  }
  wb.Props = { Title: reports[0]?.title || "RosterStitch report", Author: "RosterStitch" };
  const out = X.write(wb, { type: "array", bookType: "xlsx", compression: true });
  download(safeFileName(baseName || reports[0].title, "xlsx"), new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
}
