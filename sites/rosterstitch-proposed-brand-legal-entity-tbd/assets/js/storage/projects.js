/**
 * Projects (saved orders) and their revisions.
 *
 * project = {
 *   id, name, orderNumber, customer, sample, createdAt, updatedAt,
 *   currentRevisionId,
 *   revisions: [{ id, label, savedAt, original, updated, overrides, review, options, summary, datasetHash }],
 *   packing: { [revisionId]: { groupBy, packed: {lineId: true} } },
 *   reviews: [{ reviewId, packageHash, datasetHash, revisionId, passphraseHint, createdAt, responses: [] }]
 * }
 * A revision side stores only the chosen worksheet: { fileName, size, kind, sheetName, rows, headerRow, mapping }.
 */
import { db } from "./database.js";

export const BACKUP_FORMAT = "rosterstitch-project";

export function newId(prefix = "p") {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return prefix + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function listProjects() {
  const all = await db.all("projects");
  return all.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export const getProject = (id) => db.get("projects", id);

export async function saveProject(p) {
  p.updatedAt = new Date().toISOString();
  await db.put("projects", p);
  return p;
}

export function deleteProject(id) { return db.delete("projects", id); }

export function sideSnapshot(slot) {
  if (!slot) return null;
  const sheet = slot.sheets[slot.sheetIndex];
  return { fileName: slot.fileName, size: slot.size || 0, kind: slot.kind, sheetName: sheet.name, rows: sheet.rows, headerRow: slot.headerRow, mapping: slot.mapping, warnings: slot.warnings || [] };
}

/** Turn a stored revision side back into a workspace file slot. */
export function slotFromSnapshot(s) {
  if (!s) return null;
  return { fileName: s.fileName, size: s.size, kind: s.kind, sheets: [{ name: s.sheetName, rows: s.rows, formulaWithoutValue: 0, hidden: false }], sheetIndex: 0, headerRow: s.headerRow, mapping: s.mapping, warnings: s.warnings || [], restored: true };
}

export function makeRevision(ws, label) {
  return {
    id: newId("r"),
    label: label || "",
    savedAt: new Date().toISOString(),
    original: sideSnapshot(ws.files.original),
    updated: sideSnapshot(ws.files.updated),
    overrides: structuredClone(ws.overrides || {}),
    review: structuredClone(ws.review || null),
    options: structuredClone(ws.options || {}),
    datasetHash: ws.result?.datasetHash || null,
    summary: ws.result ? summarizeForHistory(ws) : null
  };
}

export function summarizeForHistory(ws) {
  const s = ws.result.summary;
  const decided = ws.review ? Object.values(ws.review.decisions || {}).filter((d) => d.status === "confirmed" || d.status === "ignored").length : 0;
  const actionable = ws.result.rows.filter((r) => r.category !== "unchanged").length;
  return {
    originalRecords: s.originalRecords, updatedRecords: s.updatedRecords, fieldChanges: s.fieldChanges,
    added: s.added, removed: s.removed, unresolved: s.unresolved, critical: s.issues.critical,
    actionable, open: Math.max(0, actionable - decided)
  };
}

export function backupJson(project) {
  return JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt: new Date().toISOString(), project }, null, 0);
}

/** Validate and normalize an imported backup. Gives the project a new id to avoid overwriting. */
export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("This file is not a RosterStitch project backup."); }
  if (!data || data.format !== BACKUP_FORMAT || !data.project || !Array.isArray(data.project.revisions)) throw new Error("This file is not a RosterStitch project backup.");
  const p = data.project;
  for (const r of p.revisions) {
    for (const side of ["original", "updated"]) {
      const s = r[side];
      if (s && (!Array.isArray(s.rows) || !Array.isArray(s.mapping) || typeof s.headerRow !== "number")) throw new Error("The backup is damaged: a revision is incomplete.");
      if (s) s.rows = s.rows.map((row) => (Array.isArray(row) ? row.map((c) => (c === null || c === undefined ? "" : String(c))) : []));
    }
  }
  return {
    ...p,
    id: newId("p"),
    name: String(p.name || "Imported order").slice(0, 160),
    importedAt: new Date().toISOString(),
    packing: p.packing && typeof p.packing === "object" ? p.packing : {},
    reviews: Array.isArray(p.reviews) ? p.reviews : []
  };
}

export async function duplicateProject(p) {
  const copy = structuredClone(p);
  copy.id = newId("p");
  copy.name = `${p.name} (copy)`;
  copy.createdAt = new Date().toISOString();
  return saveProject(copy);
}
