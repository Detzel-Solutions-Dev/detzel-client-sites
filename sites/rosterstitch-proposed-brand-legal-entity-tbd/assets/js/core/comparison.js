/**
 * Roster comparison: original roster vs updated roster.
 *
 *   rows + mapping ──buildRecords──▶ records ──matchRecords──▶ pairs / added / removed /
 *   ambiguous / suggestions ──diffPair──▶ field changes ──▶ flat review rows + summary
 *
 * Everything here is plain data in, plain data out (no DOM), so it runs in a Web Worker,
 * on the homepage demo and in Node tests with identical results.
 */
import { buildRecords, identityName, customKey, mappedFields } from "./records.js";
import { matchRecords, MATCH_METHODS } from "./matching.js";
import { inspectRoster, DEFAULT_RULES } from "./inspection.js";
import { FIELD_BY_KEY, headerLabels } from "./column-mapping.js";
import {
  DEFAULT_COMPARE_OPTIONS, compareText, numberKey, sizeKey, textKey, isBlank, cleanCell
} from "./normalization.js";

/** Fields where a changed value changes what gets printed, sized or counted. */
const PRODUCTION_FIELDS = new Set(["__name", "name", "firstName", "lastName", "printName", "number", "jerseySize", "shortsSize", "quantity"]);

/** Fields compared directly (identity name parts are compared as one "Player name"). */
const COMPARABLE = ["playerId", "printName", "number", "jerseySize", "shortsSize", "quantity",
  "product", "sku", "color", "team", "division", "orderId", "gender", "sleeve", "notes"];

export const CATEGORY_LABEL = {
  changed: "Changed", added: "Added", removed: "Removed", ambiguous: "Needs manual match",
  suggestion: "Possible match", issue: "Potential issue", unchanged: "Unchanged"
};

/** Width of a sheet = longest row. */
export function sheetWidth(rows) {
  let w = 0;
  for (const r of rows) if (r.length > w) w = r.length;
  return w;
}

/** Records + metadata for one side. */
export function prepareSide(input, side) {
  const width = sheetWidth(input.rows);
  const headers = input.headers || headerLabels(input.rows[input.headerRow] || [], width);
  const { records, skippedBlank, customLabels } = buildRecords(input.rows, input.headerRow, headers, input.mapping, side);
  return { headers, records, skippedBlank, customLabels, mapped: mappedFields(input.mapping), fileName: input.fileName || "" };
}

/** Normalized comparison value of a field for a record. */
export function fieldValue(rec, field, opts) {
  if (field === "__name") return compareText(identityName(rec.values), opts);
  if (field.startsWith("custom:")) {
    const label = rec.__customByKey?.[field.slice(7)];
    return compareText(label !== undefined ? rec.custom[label] : "", opts);
  }
  const raw = rec.values[field] ?? "";
  const kind = FIELD_BY_KEY[field]?.kind;
  switch (kind) {
    case "number": return numberKey(raw, opts);
    case "size": return sizeKey(raw);
    case "category": return textKey(raw);
    case "quantity": {
      const q = rec.qty;
      return q && q.ok ? String(q.value) : compareText(raw, opts);
    }
    case "id": return cleanCell(raw).trim().toUpperCase();
    default: return compareText(raw, opts);
  }
}

export function rawValue(rec, field) {
  if (field === "__name") return identityName(rec.values);
  if (field.startsWith("custom:")) {
    const label = rec.__customByKey?.[field.slice(7)];
    return label !== undefined ? (rec.custom[label] ?? "") : "";
  }
  return rec.values[field] ?? "";
}

export function fieldLabel(field, customLabelsByKey = {}) {
  if (field === "__name") return "Player name";
  if (field.startsWith("custom:")) return customLabelsByKey[field.slice(7)] || field.slice(7);
  return FIELD_BY_KEY[field]?.label || field;
}

/**
 * Compare two rosters.
 * @param {{rows:string[][], headerRow:number, mapping:string[], fileName?:string}} originalInput
 * @param {{rows:string[][], headerRow:number, mapping:string[], fileName?:string}} updatedInput
 * @param {{options?:Object, rules?:Object, overrides?:Object, maxFuzzy?:number}} [config]
 */
export function compareRosters(originalInput, updatedInput, config = {}) {
  const opts = { ...DEFAULT_COMPARE_OPTIONS, ...(config.options || {}) };
  const rules = { ...DEFAULT_RULES, ...(config.rules || {}) };
  const O = prepareSide(originalInput, "original");
  const U = prepareSide(updatedInput, "updated");

  // Fields compared = mapped in both files.
  const both = (f) => O.mapped.has(f) && U.mapped.has(f);
  const identityFields = ["name", "firstName", "lastName"];
  const fields = [];
  if (identityFields.some((f) => O.mapped.has(f)) && identityFields.some((f) => U.mapped.has(f))) fields.push("__name");
  for (const f of COMPARABLE) if (both(f)) fields.push(f);

  // Custom columns are matched across files by normalized header text.
  const oCustom = new Map(O.customLabels.map((l) => [customKey(l), l]));
  const uCustom = new Map(U.customLabels.map((l) => [customKey(l), l]));
  const customLabelsByKey = {};
  for (const [k, l] of uCustom) if (oCustom.has(k)) { fields.push(`custom:${k}`); customLabelsByKey[k] = l; }
  const oByKey = Object.fromEntries(oCustom), uByKey = Object.fromEntries(uCustom);
  for (const r of O.records) Object.defineProperty(r, "__customByKey", { value: oByKey, enumerable: false });
  for (const r of U.records) Object.defineProperty(r, "__customByKey", { value: uByKey, enumerable: false });

  const onlyIn = {
    original: [...[...O.mapped].filter((f) => !U.mapped.has(f) && !identityFields.includes(f)).map((f) => FIELD_BY_KEY[f].label),
      ...[...oCustom].filter(([k]) => !uCustom.has(k)).map(([, l]) => l)],
    updated: [...[...U.mapped].filter((f) => !O.mapped.has(f) && !identityFields.includes(f)).map((f) => FIELD_BY_KEY[f].label),
      ...[...uCustom].filter(([k]) => !oCustom.has(k)).map(([, l]) => l)]
  };

  const sigFields = fields;
  const signature = (r) => sigFields.map((f) => fieldValue(r, f, opts)).join("\u0001");
  const support = (r) => ["number", "jerseySize", "shortsSize"].filter((f) => fields.includes(f)).map((f) => fieldValue(r, f, opts)).join("\u0001");
  const numberOf = (r) => fields.includes("number") ? fieldValue(r, "number", opts) : "";

  const match = matchRecords(O.records, U.records, {
    useTeam: both("team"),
    usePid: both("playerId"),
    signature, support, numberOf,
    overrides: config.overrides,
    maxFuzzy: config.maxFuzzy
  });

  const required = new Set(rules.requiredFields || []);
  const items = [];
  for (const p of match.pairs) {
    const changes = [];
    for (const f of fields) {
      const a = fieldValue(p.original, f, opts), b = fieldValue(p.updated, f, opts);
      if (a === b) continue;
      const from = rawValue(p.original, f), to = rawValue(p.updated, f);
      const kind = isBlank(to) ? "cleared" : isBlank(from) ? "filled" : "changed";
      const reqKey = f === "__name" ? "name" : f;
      // Changes to anything printed on or sized for a garment must be checked before production.
      const severity = kind === "cleared" ? (required.has(reqKey) ? "critical" : "review") : PRODUCTION_FIELDS.has(f) ? "review" : "info";
      changes.push({ field: f, label: fieldLabel(f, customLabelsByKey), from, to, kind, severity });
    }
    items.push({
      key: `m:${p.original.id}:${p.updated.id}`,
      type: changes.length ? "modified" : "unchanged",
      original: p.original, updated: p.updated,
      method: p.method, explanation: p.explanation || MATCH_METHODS[p.method],
      changes, notes: []
    });
  }
  annotateSwaps(items, opts);

  for (const r of match.removed) items.push({ key: `r:${r.id}`, type: "removed", original: r, updated: null, changes: [], notes: [] });
  for (const r of match.added) items.push({ key: `a:${r.id}`, type: "added", original: null, updated: r, changes: [], notes: [] });

  const issuesUpdated = inspectRoster(U.records, U.mapped, rules, opts);
  const issuesOriginal = inspectRoster(O.records, O.mapped, rules, opts);

  const rows = buildReviewRows(items, match, issuesUpdated, U.records, fields);
  const summary = summarize(O, U, items, match, issuesUpdated, fields);

  return {
    kind: "comparison",
    createdAt: new Date().toISOString(),
    options: opts,
    rules,
    fields: fields.map((f) => ({ key: f, label: fieldLabel(f, customLabelsByKey) })),
    onlyIn,
    original: { fileName: O.fileName, headers: O.headers, records: O.records, skippedBlank: O.skippedBlank, mapped: [...O.mapped] },
    updated: { fileName: U.fileName, headers: U.headers, records: U.records, skippedBlank: U.skippedBlank, mapped: [...U.mapped] },
    items,
    ambiguous: match.ambiguous.map((g, i) => ({ key: ambKey(g), index: i, originals: g.originals, updated: g.updated, reason: g.reason })),
    suggestions: match.suggestions.map((s) => ({ key: `sug:${s.original.id}:${s.updated.id}`, original: s.original, updated: s.updated, reason: s.reason })),
    issues: { updated: issuesUpdated, original: issuesOriginal },
    notes: match.notes,
    rows,
    summary
  };
}

const ambKey = (g) => `amb:${[...g.originals, ...g.updated].map((r) => r.id).join(",")}`;

/** Mark two players who traded numbers so the reviewer sees it as one story. */
function annotateSwaps(items, opts) {
  const numChanges = [];
  for (const it of items) {
    const c = it.changes.find((x) => x.field === "number" && x.kind === "changed");
    if (c) numChanges.push({ it, from: numberKey(c.from, opts), to: numberKey(c.to, opts), team: it.updated.keys.team });
  }
  const byFrom = new Map(numChanges.map((n) => [`${n.team}\u0001${n.from}`, n]));
  for (const n of numChanges) {
    const other = byFrom.get(`${n.team}\u0001${n.to}`);
    if (other && other !== n && other.to === n.from) {
      n.it.notes.push(`Swapped numbers with ${other.it.updated.displayName}.`);
      n.it.swapWith = other.it.key;
    }
  }
}

/**
 * Flatten everything a reviewer may act on into rows with stable keys. Review decisions are
 * stored against these keys.
 */
function buildReviewRows(items, match, issues, updatedRecords, fields) {
  const rows = [];
  const recById = new Map(updatedRecords.map((r) => [r.id, r]));
  for (const it of items) {
    const ref = it.updated || it.original;
    const base = {
      itemKey: it.key, name: ref.displayName, team: ref.values.team || "", product: ref.values.product || ref.values.sku || "",
      number: (it.updated || it.original).values.number || "",
      jerseySize: ref.values.jerseySize || "", shortsSize: ref.values.shortsSize || "",
      originalRow: it.original?.row ?? null, updatedRow: it.updated?.row ?? null,
      explanation: it.explanation || ""
    };
    if (it.type === "modified") {
      for (const c of it.changes) {
        const swap = c.field === "number" && it.notes.length ? ` ${it.notes.join(" ")}` : "";
        rows.push({ ...base, key: `${it.key}#${c.field}`, category: "changed", field: c.field, fieldLabel: c.label,
          from: c.from, to: c.to, changeKind: c.kind, severity: c.severity,
          explanation: `${it.explanation}.${swap}` });
      }
    } else if (it.type === "unchanged") {
      rows.push({ ...base, key: it.key, category: "unchanged", field: null, fieldLabel: "", from: "", to: "", severity: "none",
        explanation: `${it.explanation}. No differences in the ${fields.length} fields compared.` });
    } else if (it.type === "added") {
      rows.push({ ...base, key: it.key, category: "added", field: null, fieldLabel: "Record", from: "", to: summaryLine(it.updated),
        severity: "info", explanation: "In the updated roster only." });
    } else if (it.type === "removed") {
      rows.push({ ...base, key: it.key, category: "removed", field: null, fieldLabel: "Record", from: summaryLine(it.original), to: "",
        severity: "info", explanation: "In the original roster only." });
    }
  }
  for (const g of match.ambiguous) {
    const ref = g.updated[0] || g.originals[0];
    rows.push({ key: ambKey(g), itemKey: ambKey(g), category: "ambiguous", name: ref.displayName, team: ref.values.team || "",
      product: ref.values.product || "", number: "", jerseySize: "", shortsSize: "",
      originalRow: g.originals.map((r) => r.row).join(", "), updatedRow: g.updated.map((r) => r.row).join(", "),
      field: null, fieldLabel: "Identity", from: `${g.originals.length} original`, to: `${g.updated.length} updated`,
      severity: "review", explanation: "Multiple possible records — manual selection required." });
  }
  for (const s of match.suggestions) {
    rows.push({ key: `sug:${s.original.id}:${s.updated.id}`, itemKey: `sug:${s.original.id}:${s.updated.id}`, category: "suggestion",
      name: s.updated.displayName, team: s.updated.values.team || "", product: s.updated.values.product || "",
      number: s.updated.values.number || "", jerseySize: s.updated.values.jerseySize || "", shortsSize: s.updated.values.shortsSize || "",
      originalRow: s.original.row, updatedRow: s.updated.row, field: "__name", fieldLabel: "Player name",
      from: s.original.displayName, to: s.updated.displayName, severity: "review", explanation: s.reason });
  }
  for (const f of issues) {
    const rec = recById.get(f.recordIds[0]);
    rows.push({ key: `iss:${f.rule}:${f.recordIds.join(",")}`, itemKey: null, category: "issue", rule: f.rule,
      name: rec?.displayName || "", team: rec?.values.team || "", product: rec?.values.product || "",
      number: rec?.values.number || "", jerseySize: rec?.values.jerseySize || "", shortsSize: rec?.values.shortsSize || "",
      originalRow: null, updatedRow: f.rows.join(", "), field: f.field || null, fieldLabel: f.field ? fieldLabel(f.field) : "Roster check",
      from: "", to: "", severity: f.severity, explanation: f.message });
  }
  return rows;
}

function summaryLine(r) {
  const v = r.values;
  return [v.number && `#${v.number.trim()}`, v.product, v.jerseySize && `Size ${v.jerseySize.trim()}`,
    v.shortsSize && `Shorts ${v.shortsSize.trim()}`, v.quantity && `Qty ${v.quantity.trim()}`].filter(Boolean).join(" · ");
}

function persons(records) {
  return new Set(records.map((r) => r.keys.pid ? `i${r.keys.team}|${r.keys.pid}` : `n${r.keys.team}|${r.keys.name}`)).size;
}

function units(records) {
  let total = 0, uncounted = 0, hasQty = false;
  for (const r of records) {
    if (!r.qty) { total += 1; continue; }
    hasQty = true;
    if (r.qty.ok) total += r.qty.value; else uncounted++;
  }
  return { total, uncounted, hasQty };
}

function summarize(O, U, items, match, issues, fields) {
  const count = (t) => items.filter((i) => i.type === t).length;
  const fieldChanges = items.reduce((n, i) => n + i.changes.length, 0);
  const sev = { critical: 0, review: 0, info: 0 };
  for (const f of issues) sev[f.severity]++;
  return {
    originalRecords: O.records.length,
    updatedRecords: U.records.length,
    originalPlayers: persons(O.records),
    updatedPlayers: persons(U.records),
    originalUnits: units(O.records),
    updatedUnits: units(U.records),
    matched: match.pairs.length,
    manualMatches: match.pairs.filter((p) => p.method === "manual").length,
    modified: count("modified"),
    unchanged: count("unchanged"),
    added: count("added"),
    removed: count("removed"),
    fieldChanges,
    ambiguousGroups: match.ambiguous.length,
    ambiguousRecords: match.ambiguous.reduce((n, g) => n + g.originals.length + g.updated.length, 0),
    suggestions: match.suggestions.length,
    unresolved: match.ambiguous.length + match.suggestions.length,
    issues: sev,
    fieldsCompared: fields.length,
    skippedBlank: { original: O.skippedBlank, updated: U.skippedBlank }
  };
}

/** Inspect a single roster (no comparison). */
export function inspectSingle(input, config = {}) {
  const opts = { ...DEFAULT_COMPARE_OPTIONS, ...(config.options || {}) };
  const rules = { ...DEFAULT_RULES, ...(config.rules || {}) };
  const S = prepareSide(input, "updated");
  const findings = inspectRoster(S.records, S.mapped, rules, opts);
  const sev = { critical: 0, review: 0, info: 0 };
  for (const f of findings) sev[f.severity]++;
  return {
    kind: "inspection",
    createdAt: new Date().toISOString(),
    options: opts, rules,
    roster: { fileName: S.fileName, headers: S.headers, records: S.records, skippedBlank: S.skippedBlank, mapped: [...S.mapped] },
    findings,
    summary: { records: S.records.length, players: persons(S.records), units: units(S.records), issues: sev }
  };
}
