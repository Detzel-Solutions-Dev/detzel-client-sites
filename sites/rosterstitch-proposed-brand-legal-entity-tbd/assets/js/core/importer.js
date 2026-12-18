/**
 * File import: CSV, TSV, TXT, XLSX, XLSM, XLS and ODS → sheets of text cells.
 *
 * Safety:
 *  - The file type is decided from its bytes, not only its name. Executables, PDFs and other
 *    binaries are refused.
 *  - Zip-based workbooks are inspected BEFORE parsing: the total uncompressed size and file
 *    count are read from the zip directory, so a "zip bomb" is refused without inflating it.
 *  - Size, row and column limits stop the browser from running out of memory. Files over a
 *    limit are refused rather than silently cut short (a cut roster would hide players).
 *  - Formulas are never calculated and macros never run. A formula cell with no saved result
 *    is reported, not filled in.
 *  - Everything is returned as displayed text, so "07" stays "07" when the workbook stored it
 *    with a leading-zero format or as text.
 *
 * The spreadsheet library (SheetJS) is passed in, so this module also runs in Node tests.
 */
import { parseDelimited, detectDelimiter, delimiterLabel } from "./csv.js";

export const DEFAULT_LIMITS = Object.freeze({
  maxFileBytes: 25 * 1024 * 1024,
  maxRows: 50000,
  maxCols: 250,
  maxUncompressedBytes: 300 * 1024 * 1024,
  maxZipEntries: 5000,
  maxCompressionRatio: 250,
  maxSheets: 60,
  maxPasteChars: 5 * 1024 * 1024
});

export class ImportError extends Error {
  constructor(code, message) { super(message); this.code = code; this.name = "ImportError"; }
}

const EXT_TEXT = /\.(csv|tsv|txt|tab)$/i;
const EXT_BOOK = /\.(xlsx|xlsm|xls|ods|xlsb)$/i;

/** Sniff the container type from the first bytes. */
export function sniff(bytes) {
  const b = bytes;
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05) ) return "zip";
  if (b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return "ole";
  if (b.length >= 2 && b[0] === 0x4d && b[1] === 0x5a) return "exe";
  if (b.length >= 4 && b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46) return "exe";
  if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "pdf";
  if (b.length >= 3 && b[0] === 0x52 && b[1] === 0x61 && b[2] === 0x72) return "archive"; // RAR
  if (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b) return "archive"; // gzip
  if (b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) return "utf16";
  return "unknown";
}

/**
 * Read the zip central directory and refuse archives that would expand too far.
 * Works on the raw bytes without decompressing anything.
 */
export function inspectZip(bytes, limits = DEFAULT_LIMITS) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = bytes.length;
  let eocd = -1;
  for (let i = len - 22; i >= Math.max(0, len - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new ImportError("damaged", "The workbook appears to be damaged or incomplete. Try saving it again from your spreadsheet program.");
  const entries = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (entries === 0xffff || cdOffset === 0xffffffff) throw new ImportError("too-large", "This workbook is too large to open in the browser. Split it or export the sheet as CSV.");
  if (entries > limits.maxZipEntries) throw new ImportError("too-large", "This workbook contains too many internal parts to open safely.");
  if (cdOffset + cdSize > len) throw new ImportError("damaged", "The workbook appears to be damaged or incomplete. Try saving it again from your spreadsheet program.");
  let p = cdOffset, total = 0, names = [];
  for (let n = 0; n < entries; n++) {
    if (p + 46 > len || dv.getUint32(p, true) !== 0x02014b50) throw new ImportError("damaged", "The workbook appears to be damaged or incomplete.");
    const usize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    if (usize === 0xffffffff) throw new ImportError("too-large", "This workbook is too large to open in the browser.");
    total += usize;
    if (names.length < 200) names.push(new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen)));
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (total > limits.maxUncompressedBytes) throw new ImportError("too-large", `This workbook expands to more than ${Math.round(limits.maxUncompressedBytes / 1048576)} MB and cannot be opened safely in the browser.`);
  if (len > 0 && total / len > limits.maxCompressionRatio && total > 20 * 1024 * 1024) throw new ImportError("unsafe", "This workbook is compressed in an unusual way and was not opened, to protect your browser.");
  return { entries, uncompressed: total, names };
}

/** Decode text bytes: UTF-8, UTF-16 (with BOM) or Windows-1252 as a fallback. */
export function decodeText(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(bytes), encoding: "UTF-16" };
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(bytes), encoding: "UTF-16" };
  try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" }; }
  catch { return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "Windows-1252" }; }
}

function looksBinary(text) {
  const sample = text.slice(0, 4096);
  let ctrl = 0;
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i);
    if (c === 0) return true;
    if (c < 9 || (c > 13 && c < 32)) ctrl++;
  }
  return ctrl > sample.length * 0.05;
}

function checkShape(rows, limits, label) {
  if (rows.length > limits.maxRows + 1) throw new ImportError("too-many-rows", `${label} has more than ${limits.maxRows.toLocaleString()} rows. Split the order into smaller files.`);
  let w = 0;
  for (const r of rows) if (r.length > w) w = r.length;
  if (w > limits.maxCols) throw new ImportError("too-many-columns", `${label} has more than ${limits.maxCols} columns. Remove unused columns and try again.`);
}

/** Parse pasted or text-file content. */
export function importText(text, fileName = "Pasted data", limits = DEFAULT_LIMITS, delimiter) {
  if (text.length > limits.maxPasteChars && fileName === "Pasted data") throw new ImportError("too-large", "The pasted data is too large. Save it as a file and upload it instead.");
  if (looksBinary(text)) throw new ImportError("unsupported", "This file does not contain readable spreadsheet text.");
  const d = delimiter || detectDelimiter(text, fileName);
  const { rows, truncated } = parseDelimited(text, { delimiter: d, maxRows: limits.maxRows + 2 });
  if (truncated) throw new ImportError("too-many-rows", `This file has more than ${limits.maxRows.toLocaleString()} rows. Split the order into smaller files.`);
  checkShape(rows, limits, "This file");
  const filled = rows.filter((r) => r.some((c) => String(c).trim() !== ""));
  if (!filled.length) throw new ImportError("empty", "This file is empty. Check that you exported the sheet that contains the roster.");
  return {
    kind: "text",
    fileName,
    delimiter: d,
    delimiterLabel: delimiterLabel(d),
    sheets: [{ name: fileName.replace(/\.[^.]+$/, "") || "Sheet 1", rows, formulaWithoutValue: 0, hidden: false }],
    warnings: []
  };
}

/**
 * Import a file.
 * @param {ArrayBuffer|Uint8Array} buffer
 * @param {string} fileName
 * @param {{XLSX?: any, loadCodepages?: () => Promise<any>, limits?: Object}} deps
 */
export async function importFile(buffer, fileName, deps = {}) {
  const limits = { ...DEFAULT_LIMITS, ...(deps.limits || {}) };
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length === 0) throw new ImportError("empty", "This file is empty.");
  if (bytes.length > limits.maxFileBytes) throw new ImportError("too-large", `This file is larger than ${Math.round(limits.maxFileBytes / 1048576)} MB. Split the order or remove unused sheets.`);
  const kind = sniff(bytes);

  if (kind === "exe") throw new ImportError("unsupported", "This file is a program, not a spreadsheet. It was not opened.");
  if (kind === "pdf") throw new ImportError("unsupported", "PDF files cannot be compared. Export the roster from your spreadsheet program as XLSX or CSV.");
  if (kind === "archive") throw new ImportError("unsupported", "Compressed archives are not supported. Extract the spreadsheet first.");

  if (kind === "zip" || kind === "ole") {
    if (EXT_TEXT.test(fileName)) throw new ImportError("unsupported", "This file is named like a CSV but contains a workbook. Rename it with the .xlsx or .xls extension and try again.");
    if (!deps.XLSX) throw new ImportError("unavailable", "The spreadsheet reader did not load. Refresh the page and try again.");
    const warnings = [];
    if (kind === "zip") {
      const z = inspectZip(bytes, limits);
      const isOoxml = z.names.some((n) => n === "[Content_Types].xml");
      const isOds = z.names.some((n) => n === "mimetype" || n === "content.xml");
      if (!isOoxml && !isOds) throw new ImportError("unsupported", "This zip file is not a spreadsheet. Upload an XLSX, XLS, ODS or CSV file.");
      if (z.names.some((n) => /vbaProject\.bin$/i.test(n))) warnings.push("This workbook contains macros. They were ignored and never run.");
    } else if (deps.loadCodepages) {
      try { deps.XLSX.set_cptable(await deps.loadCodepages()); } catch { /* BIFF8 still works without */ }
    }
    let wb;
    try {
      wb = deps.XLSX.read(bytes, {
        type: "array", dense: true, cellFormula: true, cellHTML: false, cellText: true, cellDates: false,
        cellStyles: false, bookVBA: false, sheetRows: limits.maxRows + 2, WTF: false
      });
    } catch (err) {
      const msg = String(err && err.message || err);
      if (/password|encrypt|protected/i.test(msg)) throw new ImportError("password", "This workbook is password-protected. Remove the password in your spreadsheet program, save a copy and upload that copy.");
      throw new ImportError("damaged", "This workbook could not be read. It may be damaged or in an unsupported format. Try saving it again as XLSX or CSV.");
    }
    if (!wb.SheetNames || !wb.SheetNames.length) throw new ImportError("empty", "This workbook has no worksheets.");
    if (wb.SheetNames.length > limits.maxSheets) throw new ImportError("too-large", "This workbook has too many worksheets to open safely.");
    const meta = (wb.Workbook && wb.Workbook.Sheets) || [];
    const sheets = [];
    wb.SheetNames.forEach((name, i) => {
      const ws = wb.Sheets[name];
      if (!ws) return;
      const full = ws["!fullref"] || ws["!ref"];
      if (full) {
        const range = deps.XLSX.utils.decode_range(full);
        if (range.e.r - range.s.r + 1 > limits.maxRows + 1) throw new ImportError("too-many-rows", `Worksheet “${name}” has more than ${limits.maxRows.toLocaleString()} rows. Split the order into smaller files.`);
        if (range.e.c - range.s.c + 1 > limits.maxCols) throw new ImportError("too-many-columns", `Worksheet “${name}” has more than ${limits.maxCols} columns.`);
      }
      // Formula cells without a stored result are counted and left blank, never computed.
      let formulaWithoutValue = 0;
      const data = ws["!data"];
      if (data) for (const row of data) if (row) for (const cell of row) if (cell && cell.f && (cell.v === undefined || cell.v === null) && cell.w === undefined) formulaWithoutValue++;
      const rows = deps.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "", blankrows: true, rawNumbers: false })
        .map((r) => r.map((c) => (c === null || c === undefined ? "" : String(c))));
      while (rows.length && rows[rows.length - 1].every((c) => c === "")) rows.pop();
      sheets.push({ name, rows, formulaWithoutValue, hidden: !!(meta[i] && meta[i].Hidden) });
    });
    const formulas = sheets.reduce((n, s) => n + s.formulaWithoutValue, 0);
    if (formulas) warnings.push(`${formulas} formula cell(s) have no saved result and were left blank. Open the file in your spreadsheet program, let it calculate, save, and upload again.`);
    if (!sheets.some((s) => s.rows.some((r) => r.some((c) => c.trim() !== "")))) throw new ImportError("empty", "This workbook does not contain any data.");
    return { kind: kind === "zip" ? (/\.ods$/i.test(fileName) ? "ods" : "xlsx") : "xls", fileName, sheets, warnings };
  }

  if (EXT_BOOK.test(fileName) && kind !== "utf16") {
    // Some systems export HTML or CSV with an .xls name. Accept readable text, refuse the rest.
    const { text } = decodeText(bytes);
    if (/^\s*<(!doctype|html|table)/i.test(text)) throw new ImportError("unsupported", "This file is a web page saved with a spreadsheet name. Open it in your spreadsheet program and save it as XLSX or CSV.");
    if (looksBinary(text)) throw new ImportError("damaged", "This workbook could not be read. It may be damaged or in an unsupported format.");
  }
  const { text, encoding } = decodeText(bytes);
  const out = importText(text, fileName, limits);
  out.encoding = encoding;
  if (encoding === "Windows-1252") out.warnings.push("This file is not UTF-8. It was read as Windows-1252 text; check accented names.");
  return out;
}

/** Rows of a sheet with fully blank rows removed, for previews and counts. */
export function nonEmptyRowCount(rows) {
  let n = 0;
  for (const r of rows) if (r.some((c) => String(c).trim() !== "")) n++;
  return n;
}
