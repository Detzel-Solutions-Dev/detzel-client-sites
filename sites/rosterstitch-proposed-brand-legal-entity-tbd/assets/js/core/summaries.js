/**
 * Production summaries: counts of garments by size, product, color, team… for the original
 * and updated rosters, with the net difference.
 *
 * Two measures are always kept apart:
 *   records — rows in the roster (one row = one player/garment line)
 *   units   — quantity-weighted pieces (only when a quantity column is mapped)
 * Rows whose quantity cannot be read safely are NOT guessed: they are left out of unit totals
 * and reported in `uncounted`.
 */
import { sizeKey, textKey, makeSizeComparator, DEFAULT_SIZE_ORDER, cleanCell } from "./normalization.js";
import { FIELD_BY_KEY } from "./column-mapping.js";

export const SUMMARY_PRESETS = [
  { id: "jersey", label: "Jersey sizes", fields: ["jerseySize"] },
  { id: "shorts", label: "Shorts sizes", fields: ["shortsSize"] },
  { id: "product-size", label: "Product × jersey size", fields: ["product", "jerseySize"] },
  { id: "color", label: "Color", fields: ["color"] },
  { id: "team", label: "Team", fields: ["team"] },
  { id: "sku", label: "SKU", fields: ["sku"] },
  { id: "team-size", label: "Team × jersey size", fields: ["team", "jerseySize"] }
];

const BLANK = "(blank)";

function groupValue(rec, field) {
  if (field.startsWith("custom:")) return cleanCell(rec.custom[field.slice(7)] ?? "").trim();
  return cleanCell(rec.values[field] ?? "").trim();
}

function normFor(field, v) {
  if (!v) return "";
  const kind = FIELD_BY_KEY[field]?.kind;
  if (kind === "size") return sizeKey(v);
  if (kind === "category") return textKey(v);
  return v.toLowerCase();
}

/**
 * @param {Object[]} originalRecords  may be empty for a single roster
 * @param {Object[]} updatedRecords
 * @param {string[]} fields           grouping fields (canonical keys or "custom:<label>")
 * @param {{sizeOrder?: string[]}} [opts]
 */
export function productionSummary(originalRecords, updatedRecords, fields, opts = {}) {
  const groups = new Map();
  const totals = { original: { records: 0, units: 0, uncounted: 0 }, updated: { records: 0, units: 0, uncounted: 0 } };
  let hasQty = false;
  const visit = (recs, side) => {
    for (const r of recs) {
      const labels = fields.map((f) => groupValue(r, f));
      const key = fields.map((f, i) => normFor(f, labels[i])).join("\u0001");
      if (!groups.has(key)) groups.set(key, {
        key, labels: labels.map((l) => l || BLANK),
        original: { records: 0, units: 0, uncounted: 0 }, updated: { records: 0, units: 0, uncounted: 0 }
      });
      const g = groups.get(key);
      g[side].records++; totals[side].records++;
      if (r.qty) {
        hasQty = true;
        if (r.qty.ok) { g[side].units += r.qty.value; totals[side].units += r.qty.value; }
        else { g[side].uncounted++; totals[side].uncounted++; }
      } else { g[side].units += 1; totals[side].units += 1; }
    }
  };
  visit(originalRecords || [], "original");
  visit(updatedRecords || [], "updated");

  const cmpSize = makeSizeComparator(opts.sizeOrder && opts.sizeOrder.length ? opts.sizeOrder : DEFAULT_SIZE_ORDER);
  const rows = [...groups.values()].map((g) => ({
    ...g,
    diffRecords: g.updated.records - g.original.records,
    diffUnits: g.updated.units - g.original.units,
    hasBlank: g.labels.includes(BLANK)
  }));
  rows.sort((a, b) => {
    for (let i = 0; i < fields.length; i++) {
      const la = a.labels[i] === BLANK ? "" : a.labels[i], lb = b.labels[i] === BLANK ? "" : b.labels[i];
      const kind = FIELD_BY_KEY[fields[i]]?.kind;
      const c = kind === "size" ? cmpSize(la, lb) : (la === "" ? 1 : lb === "" ? -1 : la.localeCompare(lb, undefined, { numeric: true, sensitivity: "base" }));
      if (c) return c;
    }
    return 0;
  });
  return {
    fields: fields.map((f) => ({ key: f, label: f.startsWith("custom:") ? f.slice(7) : (FIELD_BY_KEY[f]?.label || f) })),
    rows, totals, hasQuantity: hasQty,
    blankGroups: rows.filter((r) => r.hasBlank).length
  };
}

/** Distinct people vs garment lines vs units, for headline numbers. */
export function orderCounts(records) {
  const people = new Set();
  let unitsTotal = 0, uncounted = 0, hasQty = false;
  for (const r of records) {
    people.add(r.keys.pid ? `i${r.keys.team}|${r.keys.pid}` : `n${r.keys.team}|${r.keys.name}`);
    if (r.qty) { hasQty = true; if (r.qty.ok) unitsTotal += r.qty.value; else uncounted++; } else unitsTotal += 1;
  }
  return { records: records.length, players: people.size, units: unitsTotal, uncounted, hasQuantity: hasQty };
}
