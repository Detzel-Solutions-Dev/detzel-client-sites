/**
 * Column mapping: which spreadsheet column holds which piece of order information.
 *
 * Only exact (normalized) header matches are assigned automatically. Partial matches are
 * offered as suggestions and never assigned silently. Two columns that both match the same
 * field are reported as ambiguous and left for the user to choose.
 */
import { cleanCell } from "./normalization.js";

/** Canonical fields. `kind` drives normalization and comparison rules. */
export const FIELDS = [
  { key: "playerId",   label: "Player ID",          kind: "id",       group: "Identity",
    aliases: ["player id", "athlete id", "member id", "roster id", "playerid", "athlete number id"] },
  { key: "name",       label: "Player name",        kind: "name",     group: "Identity",
    aliases: ["name", "player", "athlete", "player name", "full name", "athlete name", "student name", "players name"] },
  { key: "firstName",  label: "First name",         kind: "name",     group: "Identity",
    aliases: ["first name", "first", "given name", "firstname", "fname"] },
  { key: "lastName",   label: "Last name",          kind: "name",     group: "Identity",
    aliases: ["last name", "last", "surname", "family name", "lastname", "lname"] },
  { key: "printName",  label: "Name on garment",    kind: "print",    group: "Personalization",
    aliases: ["name on jersey", "print name", "personalization", "jersey name", "back name", "name on back", "printed name", "nameplate", "name bar"] },
  { key: "number",     label: "Jersey number",      kind: "number",   group: "Personalization",
    aliases: ["number", "#", "no", "no.", "num", "jersey number", "jersey #", "jersey no", "player number", "uniform number", "jersey num", "uniform #", "player #"] },
  { key: "jerseySize", label: "Jersey size",        kind: "size",     group: "Sizes",
    aliases: ["size", "shirt size", "jersey size", "top size", "uniform size", "top", "shirt", "jersey sz", "garment size"] },
  { key: "shortsSize", label: "Shorts size",        kind: "size",     group: "Sizes",
    aliases: ["bottom size", "shorts", "shorts size", "pants size", "pant size", "bottoms", "bottom", "short size", "pants"] },
  { key: "quantity",   label: "Quantity",           kind: "quantity", group: "Order",
    aliases: ["qty", "quantity", "amount", "units", "count", "pcs", "pieces", "qty ordered"] },
  { key: "product",    label: "Product",            kind: "category", group: "Order",
    aliases: ["product", "item", "garment", "style", "product name", "item name", "description", "garment type", "item description"] },
  { key: "sku",        label: "SKU",                kind: "category", group: "Order",
    aliases: ["sku", "style number", "style #", "item number", "item #", "product code", "part number", "style code"] },
  { key: "color",      label: "Color",              kind: "category", group: "Order",
    aliases: ["color", "colour", "colorway", "garment color", "jersey color"] },
  { key: "team",       label: "Team",               kind: "category", group: "Order",
    aliases: ["team", "team name", "squad", "club"] },
  { key: "division",   label: "Division",           kind: "category", group: "Order",
    aliases: ["division", "age group", "level", "league", "grade"] },
  { key: "orderId",    label: "Order ID",           kind: "id",       group: "Order",
    aliases: ["order id", "order", "order number", "order #", "po", "po number", "invoice"] },
  { key: "gender",     label: "Gender category",    kind: "category", group: "Order",
    aliases: ["gender", "gender category", "cut", "fit", "mens womens"] },
  { key: "sleeve",     label: "Sleeve type",        kind: "category", group: "Order",
    aliases: ["sleeve", "sleeve type", "sleeve length", "sleeves"] },
  { key: "notes",      label: "Instructions / notes", kind: "text",   group: "Order",
    aliases: ["notes", "note", "custom instructions", "instructions", "special instructions", "comments", "comment"] }
];

export const FIELD_BY_KEY = Object.fromEntries(FIELDS.map((f) => [f.key, f]));
export const IGNORE = "ignore";
export const CUSTOM = "custom";

/** Fields that describe a garment (used to tell multiple garments of one player apart). */
export const GARMENT_FIELDS = ["product", "sku"];

/** Normalize header text: "Jersey  No." → "jersey no", "Player #" → "player #". */
export function normalizeHeader(h) {
  return cleanCell(h).toLowerCase()
    .replace(/[_\-]+/g, " ")
    .replace(/(\p{L})#/gu, "$1 #")
    .replace(/[^\p{L}\p{N}# ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ALIAS_INDEX = (() => {
  const m = new Map();
  for (const f of FIELDS) for (const a of f.aliases) {
    const k = normalizeHeader(a);
    if (!m.has(k)) m.set(k, f.key);
  }
  return m;
})();

/** Exact alias lookup for one header. */
export function fieldForHeader(header) {
  const k = normalizeHeader(header);
  if (!k) return null;
  return ALIAS_INDEX.get(k) || null;
}

/** Loose suggestion: a header containing an alias word ("Youth Jersey Size (top)"). */
export function suggestFieldForHeader(header) {
  const k = normalizeHeader(header);
  if (!k || ALIAS_INDEX.has(k)) return null;
  let best = null, bestLen = 0;
  for (const [alias, key] of ALIAS_INDEX) {
    if (alias.length < 3) continue;
    const re = new RegExp(`(^| )${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`);
    if (re.test(k) && alias.length > bestLen) { best = key; bestLen = alias.length; }
  }
  return best;
}

/**
 * Pick the most likely header row among the first rows: the row with the most cells that
 * look like known headers, falling back to the first row with mostly non-numeric text.
 * @param {string[][]} rows
 * @returns {number} zero-based row index
 */
export function detectHeaderRow(rows, scan = 15) {
  let best = 0, bestScore = -Infinity;
  const limit = Math.min(rows.length, scan);
  for (let r = 0; r < limit; r++) {
    const cells = rows[r].map((c) => cleanCell(c).trim());
    const filled = cells.filter(Boolean);
    if (filled.length === 0) continue;
    const known = filled.filter((c) => fieldForHeader(c)).length;
    const textual = filled.filter((c) => !/^[-+]?\d+([.,]\d+)?$/.test(c)).length;
    const unique = new Set(filled.map((c) => c.toLowerCase())).size === filled.length ? 1 : 0;
    const nextFilled = rows[r + 1] ? rows[r + 1].filter((c) => cleanCell(c).trim()).length : 0;
    const score = known * 10 + textual * 1 + unique * 2 + (nextFilled > 0 ? 2 : -5) - r * 0.25
      + (filled.length >= 2 ? 3 : -3);
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return best;
}

/** Make headers unique and non-empty so every column can be referred to. */
export function headerLabels(headerRow, width) {
  const seen = new Map();
  const out = [];
  for (let i = 0; i < width; i++) {
    let h = cleanCell(headerRow?.[i] ?? "").trim() || `Column ${columnLetter(i)}`;
    const n = (seen.get(h.toLowerCase()) || 0) + 1;
    seen.set(h.toLowerCase(), n);
    if (n > 1) h = `${h} (${n})`;
    out.push(h);
  }
  return out;
}

export function columnLetter(i) {
  let s = "";
  i += 1;
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

/**
 * Automatic mapping for a list of headers.
 * @returns {{mapping: string[], notes: {column:number, status:'matched'|'suggested'|'ambiguous'|'custom', field?:string, message:string}[]}}
 *   mapping[i] is a field key, CUSTOM or IGNORE.
 */
export function autoMap(headers) {
  const exact = headers.map((h) => fieldForHeader(h));
  const counts = new Map();
  exact.forEach((f) => { if (f) counts.set(f, (counts.get(f) || 0) + 1); });
  const mapping = [];
  const notes = [];
  headers.forEach((h, i) => {
    const f = exact[i];
    if (f && counts.get(f) === 1) {
      mapping.push(f);
      notes.push({ column: i, status: "matched", field: f, message: `Header “${h}” matches ${FIELD_BY_KEY[f].label}.` });
    } else if (f) {
      mapping.push(CUSTOM);
      notes.push({ column: i, status: "ambiguous", field: f, message: `More than one column looks like ${FIELD_BY_KEY[f].label}. Choose one.` });
    } else {
      mapping.push(CUSTOM);
      const s = suggestFieldForHeader(h);
      if (s && !counts.has(s)) notes.push({ column: i, status: "suggested", field: s, message: `“${h}” may be ${FIELD_BY_KEY[s].label}. Not assigned until you confirm.` });
      else notes.push({ column: i, status: "custom", message: `Compared as a custom field “${h}”.` });
    }
  });
  // "Last Name" alone (no full name, no first name) is the player's name.
  return { mapping, notes };
}

/**
 * Check a mapping for problems before comparing.
 * @returns {{errors: string[], warnings: string[]}}
 */
export function validateMapping(mapping, headers, { requireIdentity = true } = {}) {
  const errors = [], warnings = [];
  const used = new Map();
  mapping.forEach((m, i) => {
    if (m === IGNORE || m === CUSTOM) return;
    if (used.has(m)) errors.push(`${FIELD_BY_KEY[m].label} is assigned to both “${headers[used.get(m)]}” and “${headers[i]}”.`);
    else used.set(m, i);
  });
  const has = (k) => used.has(k);
  if (requireIdentity && !has("name") && !has("firstName") && !has("lastName") && !has("printName") && !has("playerId")) {
    errors.push("Choose at least one column that identifies the player (name, first/last name, name on garment or player ID).");
  }
  if (has("firstName") && !has("lastName") && !has("name")) warnings.push("Only a first-name column is mapped. Players who share a first name cannot be told apart.");
  if (!has("number")) warnings.push("No jersey number column is mapped, so number changes and duplicate numbers cannot be checked.");
  if (!has("jerseySize") && !has("shortsSize")) warnings.push("No size column is mapped, so size changes cannot be checked.");
  return { errors, warnings };
}

/** A stable signature for a header layout, used to offer saved mapping presets. */
export function headerSignature(headers) {
  return headers.map(normalizeHeader).join("|");
}

/** Apply a saved preset (header label → field) to a header list; unknown headers stay custom. */
export function applyPreset(headers, preset) {
  const byHeader = new Map(Object.entries(preset.columns || {}).map(([h, f]) => [normalizeHeader(h), f]));
  return headers.map((h) => byHeader.get(normalizeHeader(h)) ?? CUSTOM);
}

export function presetFromMapping(name, headers, mapping) {
  const columns = {};
  headers.forEach((h, i) => { columns[h] = mapping[i]; });
  return { name, signature: headerSignature(headers), columns, savedAt: new Date().toISOString() };
}
