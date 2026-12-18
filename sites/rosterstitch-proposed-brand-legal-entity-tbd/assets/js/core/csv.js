/**
 * Delimited text parsing (CSV / TSV / semicolon / pipe).
 *
 * RFC 4180 style: quoted fields, doubled quotes ("") as an escaped quote, delimiters and
 * line breaks inside quotes, CRLF / LF / CR line endings and a leading UTF-8 BOM.
 * Values are returned exactly as written (no type conversion), so "07" stays "07".
 */

export const DELIMITERS = [",", "\t", ";", "|"];

/** Strip a UTF-8 byte order mark. */
export function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Guess the delimiter from the first lines of the file. Counts each candidate outside of
 * quotes per line and prefers the one that appears the same number of times on most lines.
 */
export function detectDelimiter(text, fileName = "") {
  if (/\.tsv$/i.test(fileName)) return "\t";
  const sample = stripBom(text).slice(0, 64 * 1024);
  const lines = [];
  let cur = "", inQ = false;
  for (let i = 0; i < sample.length && lines.length < 30; i++) {
    const ch = sample[i];
    if (ch === '"') { inQ = !inQ; cur += ch; continue; }
    if (!inQ && (ch === "\n" || ch === "\r")) {
      if (cur.trim()) lines.push(cur);
      cur = "";
      if (ch === "\r" && sample[i + 1] === "\n") i++;
      continue;
    }
    cur += ch;
  }
  if (cur.trim() && lines.length < 30) lines.push(cur);
  if (!lines.length) return ",";

  let best = ",", bestScore = -1;
  for (const d of DELIMITERS) {
    const counts = lines.map((l) => countOutsideQuotes(l, d));
    const nonZero = counts.filter((c) => c > 0);
    if (!nonZero.length) continue;
    // Most common non-zero count and how many lines share it.
    const freq = new Map();
    for (const c of nonZero) freq.set(c, (freq.get(c) || 0) + 1);
    let mode = 0, modeN = 0;
    for (const [c, n] of freq) if (n > modeN || (n === modeN && c > mode)) { mode = c; modeN = n; }
    const score = modeN * 1000 + mode + (d === "," ? 0.5 : 0);
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

function countOutsideQuotes(line, d) {
  let n = 0, inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (!inQ && ch === d) n++;
  }
  return n;
}

/**
 * Parse delimited text into an array of rows (arrays of strings).
 * Completely blank lines are kept as empty rows so source row numbers stay accurate;
 * callers decide whether to skip them.
 * @param {string} text
 * @param {{delimiter?: string, maxRows?: number, maxCols?: number}} [opts]
 * @returns {{rows: string[][], delimiter: string, truncated: boolean}}
 */
export function parseDelimited(text, opts = {}) {
  const src = stripBom(String(text ?? ""));
  const d = opts.delimiter || detectDelimiter(src);
  const maxRows = opts.maxRows ?? Infinity;
  const maxCols = opts.maxCols ?? Infinity;
  const rows = [];
  let row = [], field = "", inQ = false, i = 0, truncated = false;
  const n = src.length;

  const endField = () => {
    if (row.length < maxCols) row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  while (i < n) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === "") { inQ = true; i++; continue; }
    if (ch === d) { endField(); i++; continue; }
    if (ch === "\r" || ch === "\n") {
      endRow();
      if (ch === "\r" && src[i + 1] === "\n") i++;
      i++;
      if (rows.length >= maxRows) { truncated = i < n; break; }
      continue;
    }
    field += ch; i++;
  }
  if (!truncated && (field !== "" || row.length > 0)) endRow();
  // Drop trailing empty rows produced by a final newline.
  while (rows.length && rows[rows.length - 1].every((c) => c === "")) rows.pop();
  return { rows, delimiter: d, truncated };
}

/** Name a delimiter for people. */
export function delimiterLabel(d) {
  return { ",": "Comma", "\t": "Tab", ";": "Semicolon", "|": "Pipe" }[d] || "Custom";
}
