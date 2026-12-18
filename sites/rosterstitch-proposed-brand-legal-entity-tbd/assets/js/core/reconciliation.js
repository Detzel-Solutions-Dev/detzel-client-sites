/**
 * Vendor order reconciliation: the customer-approved order vs. what a supplier or factory
 * says it will make (or shipped).
 *
 * Two modes, chosen from what the vendor file actually contains:
 *   detailed  — both files identify players: reuse the roster comparison engine and translate
 *               its findings into vendor language (missing, extra, wrong size, …).
 *   aggregate — the vendor file only has product/SKU, size, color and quantity: compare
 *               quantity totals per item key. Player-level results are NOT produced, and the
 *               report says which checks were not possible.
 */
import { compareRosters, prepareSide } from "./comparison.js";
import { sizeKey, textKey, cleanCell } from "./normalization.js";
import { FIELD_BY_KEY } from "./column-mapping.js";

const IDENTITY = ["name", "firstName", "lastName", "printName", "playerId"];
const AGG_CANDIDATES = ["sku", "product", "jerseySize", "shortsSize", "color", "team", "sleeve", "gender"];

export function detectMode(approvedMapped, vendorMapped) {
  const hasId = (s) => IDENTITY.some((f) => s.has(f));
  return hasId(approvedMapped) && hasId(vendorMapped) ? "detailed" : "aggregate";
}

/** Default aggregate key: SKU when both have it, else product, plus size and color when present in both. */
export function defaultAggregateFields(approvedMapped, vendorMapped) {
  const both = (f) => approvedMapped.has(f) && vendorMapped.has(f);
  const out = [];
  if (both("sku")) out.push("sku"); else if (both("product")) out.push("product");
  if (both("jerseySize")) out.push("jerseySize");
  if (both("shortsSize")) out.push("shortsSize");
  if (both("color")) out.push("color");
  return out;
}

export function aggregateCandidates(approvedMapped, vendorMapped) {
  return AGG_CANDIDATES.filter((f) => approvedMapped.has(f) && vendorMapped.has(f));
}

const VENDOR_FIELD_PROBLEM = {
  jerseySize: "Incorrect size", shortsSize: "Incorrect shorts size", color: "Incorrect color",
  quantity: "Incorrect quantity", number: "Incorrect jersey number", printName: "Incorrect personalization",
  __name: "Incorrect player name", sku: "SKU mismatch", product: "Incorrect product"
};

/**
 * @param {Object} approvedInput  {rows, headerRow, mapping, fileName}
 * @param {Object} vendorInput    {rows, headerRow, mapping, fileName}
 * @param {{mode?:'detailed'|'aggregate', aggregateFields?:string[], options?:Object, rules?:Object, overrides?:Object}} config
 */
export function reconcile(approvedInput, vendorInput, config = {}) {
  const A = prepareSide(approvedInput, "original");
  const V = prepareSide(vendorInput, "updated");
  const mode = config.mode || detectMode(A.mapped, V.mapped);
  const checks = [];
  const notPossible = [];

  if (mode === "detailed") {
    const cmp = compareRosters(approvedInput, vendorInput, config);
    const discrepancies = [];
    for (const it of cmp.items) {
      if (it.type === "removed") discrepancies.push(disc("missing", "Missing from vendor file", it.original, null, "", "", it.key));
      else if (it.type === "added") discrepancies.push(disc("extra", "Extra in vendor file", null, it.updated, "", "", it.key));
      else if (it.type === "modified") for (const c of it.changes) {
        discrepancies.push(disc(`field:${c.field}`, VENDOR_FIELD_PROBLEM[c.field] || `Different ${c.label.toLowerCase()}`, it.original, it.updated, c.from, c.to, `${it.key}#${c.field}`, c.label));
      }
    }
    for (const f of cmp.issues.updated) {
      if (f.rule === "identical-record" || f.rule === "duplicate-player") {
        discrepancies.push({ key: `dup:${f.recordIds.join(",")}`, type: "duplicate", label: "Possibly duplicated in vendor file",
          name: "", approvedRow: null, vendorRow: f.rows.join(", "), field: "", expected: "", actual: "", message: f.message });
      }
    }
    for (const f of cmp.fields) checks.push(`Player-level ${f.label.toLowerCase()} check`);
    checks.unshift("Missing and extra player items");
    const fieldKeys = new Set(cmp.fields.map((f) => f.key));
    for (const f of ["jerseySize", "shortsSize", "color", "quantity", "number", "printName", "sku"]) {
      if (!fieldKeys.has(f)) notPossible.push(`${FIELD_BY_KEY[f].label}: not present in both files.`);
    }
    return {
      kind: "reconciliation", mode, checks, notPossible, discrepancies,
      unresolved: { ambiguous: cmp.ambiguous, suggestions: cmp.suggestions },
      summary: {
        approvedRecords: A.records.length, vendorRecords: V.records.length,
        matched: cmp.summary.matched, missing: cmp.summary.removed,
        extra: cmp.summary.added, withDifferences: cmp.summary.modified, discrepancies: discrepancies.length,
        unresolved: cmp.summary.unresolved
      },
      comparison: cmp,
      approvedFile: A.fileName, vendorFile: V.fileName
    };
  }

  // Aggregate mode.
  const fields = (config.aggregateFields && config.aggregateFields.length) ? config.aggregateFields : defaultAggregateFields(A.mapped, V.mapped);
  if (!fields.length) {
    return { kind: "reconciliation", mode, error: "The two files do not share a product, SKU, size or color column to compare totals by. Map at least one of these in both files.", checks: [], notPossible: [], discrepancies: [], summary: {} };
  }
  const norm = (f, val) => FIELD_BY_KEY[f]?.kind === "size" ? sizeKey(val) : textKey(val);
  const agg = (records) => {
    const m = new Map();
    let uncounted = 0;
    for (const r of records) {
      const labels = fields.map((f) => cleanCell(r.values[f] ?? "").trim());
      if (labels.every((l) => !l)) continue;
      const key = fields.map((f, i) => norm(f, labels[i])).join("\u0001");
      if (!m.has(key)) m.set(key, { labels, qty: 0, lines: 0, rows: [] });
      const g = m.get(key);
      g.lines++; g.rows.push(r.row);
      if (r.qty) { if (r.qty.ok) g.qty += r.qty.value; else uncounted++; } else g.qty += 1;
    }
    return { m, uncounted };
  };
  const a = agg(A.records), v = agg(V.records);
  const discrepancies = [];
  const keys = new Set([...a.m.keys(), ...v.m.keys()]);
  let matchedKeys = 0;
  for (const k of keys) {
    const ga = a.m.get(k), gv = v.m.get(k);
    const labels = (ga || gv).labels.map((l) => l || "(blank)").join(" · ");
    if (ga && !gv) discrepancies.push({ key: `agg:${k}`, type: "missing", label: "Missing from vendor file", name: labels, expected: String(ga.qty), actual: "0", approvedRow: ga.rows.slice(0, 8).join(", "), vendorRow: null, field: "Quantity" });
    else if (!ga && gv) discrepancies.push({ key: `agg:${k}`, type: "extra", label: "Extra in vendor file", name: labels, expected: "0", actual: String(gv.qty), approvedRow: null, vendorRow: gv.rows.slice(0, 8).join(", "), field: "Quantity" });
    else if (ga.qty !== gv.qty) discrepancies.push({ key: `agg:${k}`, type: "quantity", label: ga.qty > gv.qty ? "Vendor quantity short" : "Vendor quantity over", name: labels, expected: String(ga.qty), actual: String(gv.qty), approvedRow: ga.rows.slice(0, 8).join(", "), vendorRow: gv.rows.slice(0, 8).join(", "), field: "Quantity" });
    else matchedKeys++;
  }
  const order = { missing: 0, extra: 1, quantity: 2 };
  discrepancies.sort((x, y) => order[x.type] - order[y.type] || x.name.localeCompare(y.name, undefined, { numeric: true }));
  const fieldLabels = fields.map((f) => FIELD_BY_KEY[f]?.label || f);
  checks.push(`Quantity totals per ${fieldLabels.join(" + ")}`, "Missing item combinations", "Extra item combinations");
  notPossible.push("Player names, jersey numbers and personalization: the vendor file has no player-level information, so these were not checked.");
  for (const f of ["jerseySize", "color", "sku"]) if (!fields.includes(f)) notPossible.push(`${FIELD_BY_KEY[f].label}: not used in the comparison key.`);
  if (a.uncounted || v.uncounted) notPossible.push(`${a.uncounted + v.uncounted} line(s) had a quantity that could not be read and were left out of totals.`);
  const totalA = [...a.m.values()].reduce((n, g) => n + g.qty, 0), totalV = [...v.m.values()].reduce((n, g) => n + g.qty, 0);
  return {
    kind: "reconciliation", mode, fields: fields.map((f) => ({ key: f, label: FIELD_BY_KEY[f]?.label || f })),
    checks, notPossible, discrepancies,
    summary: { approvedRecords: A.records.length, vendorRecords: V.records.length, itemKeys: keys.size, matchedKeys,
      approvedUnits: totalA, vendorUnits: totalV, discrepancies: discrepancies.length,
      uncounted: { approved: a.uncounted, vendor: v.uncounted } },
    approvedFile: A.fileName, vendorFile: V.fileName
  };
}

function disc(type, label, a, v, expected, actual, key, field = "") {
  const ref = v || a;
  return { key, type, label, name: ref.displayName, team: ref.values.team || "", product: ref.values.product || ref.values.sku || "",
    number: ref.values.number || "", approvedRow: a?.row ?? null, vendorRow: v?.row ?? null, field, expected, actual };
}
