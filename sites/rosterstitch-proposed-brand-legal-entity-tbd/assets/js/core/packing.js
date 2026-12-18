/**
 * Packing slips built from roster records.
 *
 * A slip groups lines (one line per record/garment) by player, team, order, jersey number
 * or garment type. Each line has a stable id derived from the record so packed/unpacked state
 * can be saved and restored with a project. Progress counts only real lines and units.
 */
import { cleanCell, nameKey, textKey, numberKey, makeSizeComparator } from "./normalization.js";

export const PACKING_GROUPS = [
  { id: "player", label: "Player" },
  { id: "team", label: "Team" },
  { id: "order", label: "Order" },
  { id: "number", label: "Jersey number" },
  { id: "garment", label: "Garment type" }
];

const v = (r, f) => cleanCell(r.values[f] ?? "").trim();

/** Stable id for a packing line: content-based so it survives re-imports of the same file. */
export function lineId(r) {
  return [r.keys.team, r.keys.pid || r.keys.name, r.keys.garment, numberKey(r.values.number || ""), r.row].join("|");
}

/**
 * @param {Object[]} records
 * @param {'player'|'team'|'order'|'number'|'garment'} groupBy
 */
export function buildPackingSlips(records, groupBy = "player") {
  const slips = new Map();
  const keyOf = (r) => {
    switch (groupBy) {
      case "team": return [textKey(v(r, "team")), v(r, "team") || "No team"];
      case "order": return [textKey(v(r, "orderId")), v(r, "orderId") ? `Order ${v(r, "orderId")}` : "No order ID"];
      case "number": return [numberKey(v(r, "number")), v(r, "number") ? `#${v(r, "number")}` : "No number"];
      case "garment": return [textKey(v(r, "product") || v(r, "sku")), v(r, "product") || v(r, "sku") || "Unspecified garment"];
      // Two different players can share a name: without a player ID, the number keeps them apart.
      default: return [`${textKey(v(r, "team"))}|${r.keys.pid || `${nameKey(r.displayName)}|${numberKey(v(r, "number"))}`}`, r.displayName];
    }
  };
  for (const r of records) {
    const [k, title] = keyOf(r);
    if (!slips.has(k)) slips.set(k, {
      key: k, title, team: v(r, "team"), number: groupBy === "player" ? v(r, "number") : "",
      orderId: v(r, "orderId"), lines: []
    });
    const s = slips.get(k);
    s.lines.push({
      id: lineId(r), row: r.row,
      player: r.displayName, number: v(r, "number"), printName: v(r, "printName"),
      garment: v(r, "product") || v(r, "sku") || "Uniform",
      sku: v(r, "sku"), jerseySize: v(r, "jerseySize"), shortsSize: v(r, "shortsSize"),
      color: v(r, "color"), team: v(r, "team"),
      quantity: r.qty ? (r.qty.ok ? r.qty.value : null) : 1,
      quantityRaw: v(r, "quantity"),
      notes: v(r, "notes")
    });
  }
  const sizeCmp = makeSizeComparator();
  const list = [...slips.values()];
  for (const s of list) s.lines.sort((a, b) => a.player.localeCompare(b.player) || a.garment.localeCompare(b.garment) || sizeCmp(a.jerseySize, b.jerseySize));
  list.sort((a, b) => groupBy === "number"
    ? (parseInt(a.title.slice(1), 10) || 9999) - (parseInt(b.title.slice(1), 10) || 9999) || a.title.localeCompare(b.title)
    : a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" }));
  return list;
}

/**
 * @param {Object[]} slips
 * @param {Object<string, boolean>} packed  lineId → packed
 */
export function packingProgress(slips, packed = {}) {
  let lines = 0, linesPacked = 0, units = 0, unitsPacked = 0, slipsDone = 0, unknownQty = 0;
  for (const s of slips) {
    let all = true;
    for (const l of s.lines) {
      lines++;
      const q = l.quantity;
      if (q === null) unknownQty++; else units += q;
      if (packed[l.id]) { linesPacked++; if (q !== null) unitsPacked += q; } else all = false;
    }
    if (all && s.lines.length) slipsDone++;
  }
  return { lines, linesPacked, units, unitsPacked, slips: slips.length, slipsDone, unknownQty,
    percent: lines ? Math.round((linesPacked / lines) * 100) : 0 };
}
