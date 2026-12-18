/**
 * Turn spreadsheet rows + a column mapping into order records.
 *
 * A record is one row of the order: usually one player and one garment (or one uniform set).
 * Raw cell text is preserved untouched in `values` / `custom`; matching keys are derived
 * separately so normalization never hides what the spreadsheet actually said.
 */
import { cleanCell, isBlank, nameKey, textKey, parseQuantity } from "./normalization.js";
import { FIELD_BY_KEY, CUSTOM, IGNORE, normalizeHeader } from "./column-mapping.js";

/**
 * @typedef {Object} OrderRecord
 * @property {string} id        Stable id within this dataset: side letter + data row index.
 * @property {'original'|'updated'} side
 * @property {number} row       1-based row number as shown in the spreadsheet.
 * @property {Object<string,string>} values   Canonical field → raw text.
 * @property {Object<string,string>} custom   Custom column label → raw text.
 * @property {string} displayName
 * @property {{name:string, team:string, garment:string, pid:string, division:string}} keys
 * @property {{ok:boolean, value:number|null, reason:string|null}|null} qty
 */

/**
 * @param {string[][]} rows       all rows of the sheet
 * @param {number} headerRow      zero-based index of the header row
 * @param {string[]} headers      unique labels per column
 * @param {string[]} mapping      field key / CUSTOM / IGNORE per column
 * @param {'original'|'updated'} side
 * @returns {{records: OrderRecord[], skippedBlank: number, customLabels: string[]}}
 */
export function buildRecords(rows, headerRow, headers, mapping, side) {
  const records = [];
  let skippedBlank = 0;
  const prefix = side === "original" ? "o" : side === "updated" ? "u" : side.slice(0, 1);
  const customCols = [];
  const fieldCols = [];
  mapping.forEach((m, i) => {
    if (m === IGNORE || m == null) return;
    if (m === CUSTOM) customCols.push(i);
    else if (FIELD_BY_KEY[m]) fieldCols.push([m, i]);
  });
  const customLabels = customCols.map((i) => headers[i]);

  for (let r = headerRow + 1; r < rows.length; r++) {
    const cells = rows[r] || [];
    const used = [...fieldCols.map(([, i]) => i), ...customCols];
    if (used.every((i) => isBlank(cells[i]))) { skippedBlank++; continue; }
    const values = {};
    for (const [f, i] of fieldCols) values[f] = cleanCell(cells[i] ?? "");
    const custom = {};
    for (const i of customCols) custom[headers[i]] = cleanCell(cells[i] ?? "");
    records.push(makeRecord(`${prefix}${r}`, side, r + 1, values, custom));
  }
  return { records, skippedBlank, customLabels };
}

export function identityName(values) {
  const v = (k) => (values[k] || "").trim();
  if (v("name")) return v("name");
  const fl = [v("firstName"), v("lastName")].filter(Boolean).join(" ");
  if (fl) return fl;
  return v("printName");
}

export function makeRecord(id, side, row, values, custom = {}) {
  const idName = identityName(values);
  const displayName = idName || (values.playerId ? `ID ${values.playerId.trim()}` : `Row ${row}`);
  return {
    id, side, row, values, custom, displayName,
    keys: {
      name: nameKey(idName),
      team: textKey(values.team || ""),
      division: textKey(values.division || ""),
      garment: textKey(values.product || "") || textKey(values.sku || ""),
      pid: cleanCell(values.playerId || "").trim().toUpperCase()
    },
    qty: values.quantity !== undefined ? parseQuantity(values.quantity) : null
  };
}

/** Label key for matching custom columns across files with different header spellings. */
export function customKey(label) {
  return normalizeHeader(label);
}

/** Which canonical fields are mapped in a mapping array. */
export function mappedFields(mapping) {
  return new Set(mapping.filter((m) => m && m !== CUSTOM && m !== IGNORE));
}
