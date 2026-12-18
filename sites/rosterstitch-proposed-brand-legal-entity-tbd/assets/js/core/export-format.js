/**
 * Export formatting helpers shared by CSV, XLSX and PDF output.
 *
 * Spreadsheet formula injection: a cell that starts with = + - @ (or tab / carriage return)
 * can run as a formula when a CSV is opened in a spreadsheet program. Such text is prefixed
 * with an apostrophe. Plain numbers like -2 (a quantity difference) are left alone.
 */

const DANGEROUS = /^[=+\-@\t\r＝＋－＠]/;
const PLAIN_NUMBER = /^[-+]?\d+(\.\d+)?$/;

export function safeCell(value) {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (DANGEROUS.test(s) && !PLAIN_NUMBER.test(s)) return "'" + s;
  return s;
}

function csvQuote(s) {
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Build CSV text. A UTF-8 BOM is added so spreadsheet programs read accented names correctly.
 * @param {string[]} headers
 * @param {any[][]} rows
 */
export function toCsv(headers, rows, { bom = true, delimiter = "," } = {}) {
  const line = (cells) => cells.map((c) => csvQuote(safeCell(c))).join(delimiter);
  const body = [line(headers), ...rows.map(line)].join("\r\n") + "\r\n";
  return (bom ? "﻿" : "") + body;
}

/** File names built from user text: no path separators, control or reserved characters. */
export function safeFileName(name, ext) {
  let base = String(name || "rosterstitch").normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ").trim().replace(/^\.+/, "").slice(0, 80);
  if (!base || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base = "rosterstitch";
  return ext ? `${base}.${ext.replace(/^\./, "")}` : base;
}

export function formatDateTime(iso, locale) {
  try {
    return new Date(iso).toLocaleString(locale || undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  } catch { return String(iso); }
}

export function signed(n) {
  return n > 0 ? `+${n}` : String(n);
}
