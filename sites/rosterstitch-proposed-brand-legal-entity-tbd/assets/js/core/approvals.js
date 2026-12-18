/**
 * Customer approval workflow (prototype): build a review package containing only what the
 * shop chooses to share, and validate the customer's response against the exact revision.
 *
 * Every package records the dataset hash of the comparison it was built from and its own
 * content hash. A response must name both; a response for another revision is rejected.
 */
import { hashValue } from "./hash.js";
import { identityName } from "./records.js";

export const PACKAGE_FORMAT = "rosterstitch-review";
export const RESPONSE_FORMAT = "rosterstitch-response";

export const SHAREABLE_COLUMNS = [
  { key: "name", label: "Player" },
  { key: "printName", label: "Name on garment" },
  { key: "number", label: "Number" },
  { key: "team", label: "Team" },
  { key: "product", label: "Product" },
  { key: "jerseySize", label: "Jersey size" },
  { key: "shortsSize", label: "Shorts size" },
  { key: "color", label: "Color" },
  { key: "quantity", label: "Qty" },
  { key: "notes", label: "Instructions" }
];

export function randomId(len = 12) {
  const a = "abcdefghijkmnpqrstuvwxyz23456789";
  const b = crypto.getRandomValues(new Uint8Array(len));
  return [...b].map((x) => a[x % a.length]).join("");
}

/**
 * @param {Object} p
 * @param {Object[]} p.records        updated roster records
 * @param {Object[]} p.changeRows     review rows to include (changed/added/removed)
 * @param {string[]} p.columns        keys from SHAREABLE_COLUMNS
 * @param {string}   p.datasetHash
 */
export async function buildReviewPackage(p) {
  const cols = SHAREABLE_COLUMNS.filter((c) => p.columns.includes(c.key));
  const value = (r, k) => (k === "name" ? identityName(r.values) || r.displayName : (r.values[k] ?? "")).toString().trim();
  const pkg = {
    format: PACKAGE_FORMAT,
    version: 1,
    reviewId: p.reviewId || randomId(),
    createdAt: new Date().toISOString(),
    from: String(p.from || "").slice(0, 120),
    orderName: String(p.orderName || "").slice(0, 160),
    orderNumber: String(p.orderNumber || "").slice(0, 80),
    customer: String(p.customer || "").slice(0, 160),
    revision: { datasetHash: p.datasetHash, label: String(p.revisionLabel || "").slice(0, 120) },
    message: String(p.message || "").slice(0, 2000),
    columns: cols.map((c) => c.label),
    roster: p.includeRoster === false ? [] : p.records.map((r) => cols.map((c) => value(r, c.key))),
    changes: (p.changeRows || []).map((r) => ({
      id: r.key, category: r.category, player: r.name, field: r.fieldLabel || "", from: String(r.from ?? ""), to: String(r.to ?? "")
    }))
  };
  const packageHash = await hashValue(pkg);
  return { pkg, packageHash };
}

export function validatePackage(pkg) {
  if (!pkg || pkg.format !== PACKAGE_FORMAT || pkg.version !== 1) throw new Error("This is not a RosterStitch review package.");
  if (!Array.isArray(pkg.columns) || !Array.isArray(pkg.roster) || !Array.isArray(pkg.changes)) throw new Error("The review package is incomplete.");
  return true;
}

/** Build the customer's response. */
export async function buildResponse(pkg, { decision, reviewerName, comments, itemNotes }) {
  validatePackage(pkg);
  if (!["approved", "changes-requested"].includes(decision)) throw new Error("Choose approve or request changes.");
  const name = String(reviewerName || "").trim();
  if (!name) throw new Error("Enter your name.");
  return {
    format: RESPONSE_FORMAT,
    version: 1,
    reviewId: pkg.reviewId,
    packageHash: await hashValue(pkg),
    datasetHash: pkg.revision?.datasetHash || "",
    decision,
    reviewerName: name.slice(0, 120),
    comments: String(comments || "").slice(0, 4000),
    itemNotes: Object.fromEntries(Object.entries(itemNotes || {}).filter(([, v]) => String(v).trim()).map(([k, v]) => [k, String(v).slice(0, 1000)])),
    decidedAt: new Date().toISOString()
  };
}

/**
 * Check a response against the review the shop sent.
 * @returns {{ok:boolean, reason?:string}}
 */
export function verifyResponse(response, review) {
  if (!response || response.format !== RESPONSE_FORMAT) return { ok: false, reason: "This file is not a RosterStitch customer response." };
  if (response.reviewId !== review.reviewId) return { ok: false, reason: "This response belongs to a different review." };
  if (response.packageHash !== review.packageHash) return { ok: false, reason: "This response was made for a different version of the review package." };
  if (response.datasetHash !== review.datasetHash) return { ok: false, reason: "This response is for a different roster revision." };
  return { ok: true };
}
