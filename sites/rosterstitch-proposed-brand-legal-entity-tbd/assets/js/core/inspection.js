/**
 * Single-roster inspection. Finds likely mistakes inside ONE roster, following rules the
 * shop can configure. A nonstandard value is not automatically an error: unusual sizes are
 * reported as information unless the shop has listed its allowed sizes.
 *
 * Severity:
 *   critical — very likely to produce a wrong garment (missing required value, duplicate
 *              number where duplicates are not allowed, quantity that cannot be produced)
 *   review   — needs a person to look (possible duplicates, similar names, conflicts)
 *   info     — worth knowing, not necessarily wrong (nonstandard size label)
 */
import { isBlank, numberKey, sizeKey, textKey, similarNames, DEFAULT_SIZE_ORDER } from "./normalization.js";
import { FIELD_BY_KEY } from "./column-mapping.js";

export const DEFAULT_RULES = Object.freeze({
  requiredFields: ["name", "number", "jerseySize"],   // checked only when the column is mapped
  requiredCustom: [],                                  // custom column labels that must be filled
  numberFormat: "digits",       // "any" | "digits" | "digits-1-2" | "digits-0-99" | "custom"
  numberPattern: "",            // regex source when numberFormat === "custom"
  allowDuplicateNumbers: false,
  duplicateScope: "team",       // "team" | "team-division" | "order"
  allowedSizes: [],             // empty = accept any label (nonstandard ones are noted as info)
  allowedColors: [],            // empty = accept any
  minQuantity: 1,
  maxQuantity: 100,
  allowZeroQuantity: false,
  checkSimilarNames: true
});

export const SEVERITY_LABEL = { critical: "Critical issue", review: "Needs review", info: "Informational" };

const NUMBER_PATTERNS = {
  any: null,
  digits: /^\d+$/,
  "digits-1-2": /^\d{1,2}$/,
  "digits-0-99": /^(0|0?[1-9]|[1-9]\d)$/
};

/**
 * @param {import('./records.js').OrderRecord[]} records
 * @param {Set<string>} mapped   canonical fields mapped for this roster
 * @param {Object} rules
 * @param {Object} opts          comparison options (leading-zero handling)
 * @returns {{id:string, rule:string, severity:'critical'|'review'|'info', field?:string,
 *            recordIds:string[], rows:number[], message:string}[]}
 */
export function inspectRoster(records, mapped, rules = DEFAULT_RULES, opts = {}) {
  const R = { ...DEFAULT_RULES, ...rules };
  const out = [];
  let n = 0;
  const add = (rule, severity, message, recs, field) => out.push({
    id: `f${++n}`, rule, severity, field, message,
    recordIds: recs.map((r) => r.id), rows: recs.map((r) => r.row)
  });
  const has = (f) => mapped.has(f);
  const hasIdentity = has("name") || has("firstName") || has("lastName") || has("printName");

  // 1. Missing required values.
  for (const f of R.requiredFields) {
    if (f === "name") {
      if (!hasIdentity) continue;
      for (const r of records) if (!r.keys.name) add("missing-name", "critical", `Row ${r.row}: player name is blank.`, [r], "name");
      continue;
    }
    if (!has(f)) continue;
    const label = FIELD_BY_KEY[f]?.label || f;
    for (const r of records) if (isBlank(r.values[f])) add(`missing-${f}`, "critical", `${r.displayName} (row ${r.row}): ${label.toLowerCase()} is blank.`, [r], f);
  }
  for (const label of R.requiredCustom || []) {
    for (const r of records) {
      if (!(label in r.custom)) continue;
      if (isBlank(r.custom[label])) add("missing-custom", "critical", `${r.displayName} (row ${r.row}): “${label}” is blank.`, [r], label);
    }
  }

  // 2. Jersey number format.
  if (has("number")) {
    let re = NUMBER_PATTERNS[R.numberFormat] ?? null;
    if (R.numberFormat === "custom" && R.numberPattern) {
      try { re = new RegExp(`^(?:${R.numberPattern})$`); } catch { re = null; }
    }
    if (re) for (const r of records) {
      const v = (r.values.number || "").trim();
      if (v && !re.test(v)) add("number-format", "review", `${r.displayName} (row ${r.row}): jersey number “${v}” does not match the allowed format.`, [r], "number");
    }
  }

  // 3. Duplicate jersey numbers among different players in the same scope.
  if (has("number") && !R.allowDuplicateNumbers) {
    const scopeKey = (r) => R.duplicateScope === "order" ? "" :
      R.duplicateScope === "team-division" ? `${r.keys.team}\u0001${r.keys.division}` : r.keys.team;
    const groups = new Map();
    for (const r of records) {
      const num = numberKey(r.values.number, opts);
      if (!num) continue;
      const k = `${scopeKey(r)}\u0002${num}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    for (const [, recs] of groups) {
      const people = new Set(recs.map(personOf));
      if (people.size < 2) continue;
      const names = [...new Set(recs.map((r) => r.displayName))];
      const team = recs[0].values.team ? ` on ${recs[0].values.team.trim()}` : "";
      add("duplicate-number", "critical", `Number ${recs[0].values.number.trim()} is used by ${people.size} players${team}: ${names.join(", ")}.`, recs, "number");
    }
  }

  // 4. Duplicate player records (same player + same garment) and fully identical rows.
  const byPersonGarment = new Map();
  for (const r of records) {
    if (!r.keys.name && !r.keys.pid) continue;
    const k = `${personOf(r)}\u0001${r.keys.garment}`;
    if (!byPersonGarment.has(k)) byPersonGarment.set(k, []);
    byPersonGarment.get(k).push(r);
  }
  for (const [, recs] of byPersonGarment) {
    if (recs.length < 2) continue;
    const sigs = new Set(recs.map(contentSig));
    const rowsText = recs.map((r) => r.row).join(", ");
    const nums = new Set(recs.map((r) => numberKey(r.values.number, opts)).filter(Boolean));
    if (sigs.size === 1) add("identical-record", "review", `${recs[0].displayName} appears ${recs.length} times with identical details (rows ${rowsText}).`, recs);
    else if (nums.size === recs.length && recs.length > 1) add("duplicate-player", "review", `${recs.length} records are named ${recs[0].displayName} (rows ${rowsText}) with different numbers. Confirm they are different players, not a repeated entry.`, recs);
    else add("duplicate-player", "review", `${recs[0].displayName} has ${recs.length} entries for the same item (rows ${rowsText}). Confirm whether this is intentional.`, recs);
  }

  // 5. Quantities.
  if (has("quantity")) {
    for (const r of records) {
      const q = r.qty;
      if (!q) continue;
      if (!q.ok) {
        if (q.reason === "blank") add("quantity-blank", R.requiredFields.includes("quantity") ? "critical" : "review", `${r.displayName} (row ${r.row}): quantity is blank and is not counted in quantity totals.`, [r], "quantity");
        else add("quantity-invalid", "critical", `${r.displayName} (row ${r.row}): quantity “${r.values.quantity.trim()}” ${q.reason === "negative" ? "is below zero" : "is not a whole number"}.`, [r], "quantity");
        continue;
      }
      if (q.value === 0 && !R.allowZeroQuantity) add("quantity-zero", "critical", `${r.displayName} (row ${r.row}): quantity is 0.`, [r], "quantity");
      else if (q.value > 0 && (q.value < (R.minQuantity ?? 0) || q.value > (R.maxQuantity ?? Infinity))) add("quantity-range", "review", `${r.displayName} (row ${r.row}): quantity ${q.value} is outside the expected range ${R.minQuantity}–${R.maxQuantity}.`, [r], "quantity");
    }
  }

  // 6. Sizes.
  const allowed = (R.allowedSizes || []).map(sizeKey).filter(Boolean);
  const standard = new Set(DEFAULT_SIZE_ORDER.map(sizeKey));
  for (const f of ["jerseySize", "shortsSize"]) {
    if (!has(f)) continue;
    const label = FIELD_BY_KEY[f].label.toLowerCase();
    const unusual = new Map();
    for (const r of records) {
      const v = sizeKey(r.values[f]);
      if (!v) continue;
      if (allowed.length) {
        if (!allowed.includes(v)) add("size-not-allowed", "critical", `${r.displayName} (row ${r.row}): ${label} “${r.values[f].trim()}” is not in your allowed size list.`, [r], f);
      } else if (!standard.has(v)) {
        if (!unusual.has(v)) unusual.set(v, []);
        unusual.get(v).push(r);
      }
    }
    for (const [v, recs] of unusual) add("size-nonstandard", "info", `${recs.length} ${recs.length === 1 ? "record uses" : "records use"} the ${label} “${v}”, which is not a standard size label. It is kept exactly as entered.`, recs, f);
  }

  // 7. Colors.
  const colors = (R.allowedColors || []).map(textKey).filter(Boolean);
  if (has("color") && colors.length) {
    for (const r of records) {
      const c = textKey(r.values.color);
      if (c && !colors.includes(c)) add("color-not-allowed", "critical", `${r.displayName} (row ${r.row}): color “${r.values.color.trim()}” is not in your allowed color list.`, [r], "color");
    }
  }

  // 8. Conflicting information for one player across garments.
  if (has("number")) {
    const byPerson = new Map();
    for (const r of records) {
      if (!r.keys.name && !r.keys.pid) continue;
      const k = personOf(r);
      if (!byPerson.has(k)) byPerson.set(k, []);
      byPerson.get(k).push(r);
    }
    for (const [, recs] of byPerson) {
      if (recs.length < 2) continue;
      const garments = new Set(recs.map((r) => r.keys.garment));
      if (garments.size < 2) continue; // same garment twice is handled above
      const nums = new Set(recs.map((r) => numberKey(r.values.number, opts)).filter(Boolean));
      if (nums.size > 1) add("conflicting-number", "review", `${recs[0].displayName} has different numbers on different items (${[...nums].join(", ")}).`, recs, "number");
    }
  }

  // 9. Similar names on the same team (possible typo or double entry).
  if (R.checkSimilarNames && hasIdentity) {
    const byTeam = new Map();
    for (const r of records) {
      if (!r.keys.name) continue;
      if (!byTeam.has(r.keys.team)) byTeam.set(r.keys.team, new Map());
      const m = byTeam.get(r.keys.team);
      if (!m.has(r.keys.name)) m.set(r.keys.name, r);
    }
    for (const [, m] of byTeam) {
      const list = [...m.values()];
      if (list.length > 600) continue;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.keys.pid && b.keys.pid && a.keys.pid !== b.keys.pid) continue;
        if (Math.abs(a.keys.name.length - b.keys.name.length) > 3) continue;
        if (similarNames(a.keys.name, b.keys.name)) add("similar-names", "review", `“${a.displayName}” (row ${a.row}) and “${b.displayName}” (row ${b.row}) are spelled similarly. Check whether they are the same player.`, [a, b], "name");
      }
    }
  }

  const order = { critical: 0, review: 1, info: 2 };
  out.sort((a, b) => order[a.severity] - order[b.severity] || (a.rows[0] || 0) - (b.rows[0] || 0));
  return out;
}

function personOf(r) {
  return r.keys.pid ? `id:${r.keys.team}\u0001${r.keys.pid}` : `n:${r.keys.team}\u0001${r.keys.name}`;
}

function contentSig(r) {
  return JSON.stringify([Object.entries(r.values).map(([k, v]) => [k, String(v).trim()]).sort(), Object.entries(r.custom).map(([k, v]) => [k, String(v).trim()]).sort()]);
}

export function countBySeverity(findings) {
  const c = { critical: 0, review: 0, info: 0 };
  for (const f of findings) c[f.severity]++;
  return c;
}
