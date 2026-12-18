/**
 * Normalization helpers.
 *
 * Two different jobs, kept apart on purpose:
 *  - MATCHING keys (who is this record?) are aggressive: accents, case, punctuation and
 *    spacing are removed so "O'Brien" and "obrien" find each other.
 *  - COMPARISON values (did the printed value change?) are conservative and follow the
 *    user's settings, so "José" → "Jose" or "07" → "7" is still reported.
 * Raw values are never overwritten; every record keeps what the spreadsheet said.
 */

export const DEFAULT_COMPARE_OPTIONS = Object.freeze({
  caseSensitive: true,        // "smith" vs "Smith" on printed text fields is a change
  whitespaceSensitive: false, // leading/trailing/double spaces are ignored
  numericJerseyNumbers: false // when true, "07" and "7" are treated as the same number
});

/** Unicode NFC + collapse whitespace + trim. */
export function cleanCell(v) {
  if (v === null || v === undefined) return "";
  return String(v).normalize("NFC").replace(/[   ]/g, " ");
}

export function isBlank(v) {
  return cleanCell(v).trim() === "";
}

/** Remove diacritics: "José Núñez" → "Jose Nunez". */
export function stripAccents(s) {
  return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/ø/g, "o").replace(/Ø/g, "O").replace(/ł/g, "l").replace(/Ł/g, "L")
    .replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/Æ/g, "AE").replace(/œ/g, "oe").replace(/đ/g, "d");
}

/**
 * Identity key for a person's name. Case, accents, apostrophes, periods and hyphen/space
 * differences are ignored: "Mary-Jane O'Neil" === "mary jane oneil".
 */
export function nameKey(s) {
  return stripAccents(cleanCell(s)).toLowerCase()
    .replace(/['’‘`´.]/g, "")
    .replace(/[-‐‑–—_,/]+/g, " ")
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Generic key for categorical values such as team, product, color and SKU. */
export function textKey(s) {
  return stripAccents(cleanCell(s)).toLowerCase().replace(/\s+/g, " ").trim();
}

/** Sizes: case and spacing are ignored ("x-large" stays distinct from "XL"). */
export function sizeKey(s) {
  return cleanCell(s).toUpperCase().replace(/\s+/g, " ").trim();
}

/** Jersey number used for comparisons and duplicate checks. */
export function numberKey(s, opts = DEFAULT_COMPARE_OPTIONS) {
  let v = cleanCell(s).trim().replace(/^#\s*/, "");
  if (opts.numericJerseyNumbers && /^\d+$/.test(v)) v = v.replace(/^0+(?=\d)/, "");
  return v.toUpperCase();
}

/** Value used to decide whether a text field changed, honoring the user's settings. */
export function compareText(s, opts = DEFAULT_COMPARE_OPTIONS) {
  let v = cleanCell(s);
  if (!opts.whitespaceSensitive) v = v.replace(/\s+/g, " ").trim();
  if (!opts.caseSensitive) v = v.toLowerCase();
  return v;
}

/**
 * Interpret a quantity cell. Returns {ok, value, reason}.
 * Accepts whole numbers like "2", "2.0", " 3 ". Rejects text, fractions and negatives.
 */
export function parseQuantity(raw) {
  const v = cleanCell(raw).trim().replace(/,/g, "");
  if (v === "") return { ok: false, value: null, reason: "blank" };
  if (!/^-?\d+(\.0+)?$/.test(v)) return { ok: false, value: null, reason: "not-a-whole-number" };
  const n = Number(v);
  if (!Number.isFinite(n)) return { ok: false, value: null, reason: "not-a-whole-number" };
  if (n < 0) return { ok: false, value: n, reason: "negative" };
  return { ok: true, value: n, reason: null };
}

/**
 * Optimal string alignment distance (Damerau-Levenshtein with adjacent transpositions),
 * stopped early once it exceeds `max`. Used only to SUGGEST possible matches.
 */
export function editDistance(a, b, max = 3) {
  if (a === b) return 0;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  let prev2 = null, prev = new Array(lb + 1), cur = new Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    const t = prev2 || new Array(lb + 1);
    prev2 = prev; prev = cur; cur = t;
  }
  return prev[lb];
}

/**
 * Are two name keys close enough to suggest they may be the same person?
 * Short names need an exact-length near miss; longer names allow two edits.
 * Also catches "Chris Lee" vs "Christopher Lee" (same last name, first name prefix).
 */
export function similarNames(a, b) {
  if (!a || !b || a === b) return a === b && !!a;
  const maxLen = Math.max(a.length, b.length);
  const allowed = maxLen <= 4 ? 1 : maxLen <= 10 ? 2 : 3;
  if (editDistance(a, b, allowed) <= allowed) return true;
  const ta = a.split(" "), tb = b.split(" ");
  if (ta.length > 1 && tb.length > 1 && ta[ta.length - 1] === tb[tb.length - 1]) {
    const fa = ta[0], fb = tb[0];
    if (fa.length >= 2 && fb.length >= 2 && (fa.startsWith(fb) || fb.startsWith(fa))) return true;
  }
  // Same tokens in a different order: "Lee Jordan" vs "Jordan Lee".
  if (ta.length > 1 && ta.length === tb.length && [...ta].sort().join(" ") === [...tb].sort().join(" ")) return true;
  return false;
}

/** Standard apparel size order used for sorting summaries; unknown labels sort after. */
export const DEFAULT_SIZE_ORDER = [
  "YXXS", "YXS", "YS", "YM", "YL", "YXL", "YXXL",
  "XXS", "2XS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "5XL", "6XL",
  "AXS", "AS", "AM", "AL", "AXL", "A2XL", "A3XL",
  "WXS", "WS", "WM", "WL", "WXL", "W2XL"
];

export function makeSizeComparator(order = DEFAULT_SIZE_ORDER) {
  const rank = new Map(order.map((s, i) => [sizeKey(s), i]));
  return (a, b) => {
    const ka = sizeKey(a), kb = sizeKey(b);
    const ra = rank.has(ka) ? rank.get(ka) : Infinity;
    const rb = rank.has(kb) ? rank.get(kb) : Infinity;
    if (ra !== rb) return ra - rb;
    if (ka === "" && kb !== "") return 1;
    if (kb === "" && ka !== "") return -1;
    return ka.localeCompare(kb, undefined, { numeric: true });
  };
}
