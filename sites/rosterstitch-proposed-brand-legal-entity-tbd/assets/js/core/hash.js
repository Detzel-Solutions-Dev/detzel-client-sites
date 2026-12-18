/**
 * Content hashing with Web Crypto (SHA-256). Used to bind review decisions, saved
 * revisions and customer approvals to the exact data they were made for.
 */

/** Deterministic JSON: object keys sorted, so equal content always hashes the same. */
export function canonicalJson(value) {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) if (v[k] !== undefined) out[k] = sortKeys(v[k]);
    return out;
  }
  return v;
}

export async function sha256Hex(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hashValue(value) {
  return sha256Hex(canonicalJson(value));
}

/** Hash identifying a comparison dataset: both sheets' cells, header rows, mappings and options. */
export async function datasetHash({ original, updated, options }) {
  return hashValue({
    o: original ? { rows: original.rows, h: original.headerRow, m: original.mapping } : null,
    u: updated ? { rows: updated.rows, h: updated.headerRow, m: updated.mapping } : null,
    opt: options || null
  });
}

export const shortHash = (h) => (h ? h.slice(0, 10).toUpperCase() : "");
