/**
 * Workspace operations shared by the views: importing files into slots, choosing worksheet
 * and header row, column mapping, running comparisons/inspections through the worker,
 * manual match overrides and saving projects.
 */
import { state, emit, newWorkspace } from "./state.js";
import { run } from "./engine-client.js";
import { ensureAccess } from "./access.js";
import { autoMap, fieldForHeader, detectHeaderRow, headerLabels, headerSignature, applyPreset, validateMapping } from "./core/column-mapping.js";
import { sheetWidth } from "./core/comparison.js";
import { adoptReviewState, createReviewState } from "./core/review-state.js";
import { loadPresets } from "./features/settings.js";
import { getProject, saveProject, makeRevision, newId, slotFromSnapshot, summarizeForHistory } from "./storage/projects.js";
import { db } from "./storage/database.js";

export const SAMPLE_BASE = new URL("../samples/", import.meta.url);

export const SAMPLES = {
  basketball: { label: "Basketball revision", detail: "16 players · swapped numbers, size changes, a missing shorts size, a spelling fix", mode: "compare",
    original: "basketball-original.csv", updated: "basketball-revised.csv", name: "Harbor City Hawks 16U (sample)", orderNumber: "SAMPLE-007", customer: "Harbor City Hawks" },
  football: { label: "Football, three garments each", detail: "48 players × 3 items, Excel files, player IDs", mode: "compare",
    original: "football-original.xlsx", updated: "football-revised.xlsx", name: "Riverview Varsity Football (sample)", orderNumber: "SAMPLE-112", customer: "Riverview HS" },
  multiteam: { label: "Multi-team workbook", detail: "One worksheet per team with title rows above the headers", mode: "inspect", file: "multi-team-order.xlsx" },
  problem: { label: "Problem roster", detail: "Missing values, duplicates, bad quantities, odd sizes", mode: "inspect", file: "problem-roster.csv" },
  custom: { label: "Custom column names", detail: "Athlete, Uniform Number, Bottom Size, Units…", mode: "inspect", file: "custom-columns-roster.csv" },
  vendorSummary: { label: "Vendor summary file", detail: "Approved order vs SKU/size/quantity confirmation", mode: "vendor", approved: "vendor-approved-order.csv", vendor: "vendor-confirmation-summary.csv" },
  vendorDetail: { label: "Vendor player-level file", detail: "Approved order vs a factory packing file with player names", mode: "vendor", approved: "vendor-approved-order.csv", vendor: "vendor-packing-detail.csv" }
};

export const SAMPLE_DOWNLOADS = [
  "basketball-original", "basketball-revised", "football-original", "football-revised", "multi-team-order",
  "problem-roster", "custom-columns-roster", "vendor-approved-order", "vendor-confirmation-summary", "vendor-packing-detail"
];

/** Import a File (or ArrayBuffer + name) into a slot. Throws ImportError-like errors. */
export async function importToSlot(fileOrBuffer, name, size) {
  const buffer = fileOrBuffer instanceof ArrayBuffer ? fileOrBuffer : await fileOrBuffer.arrayBuffer();
  const imp = await run("import", { buffer, name });
  return slotFromImport(imp, name, size ?? buffer.byteLength);
}

export async function importPasted(text) {
  const imp = await run("paste", { text });
  return slotFromImport(imp, "Pasted data", new Blob([text]).size);
}

export async function fetchSample(fileName) {
  const res = await fetch(new URL(fileName, SAMPLE_BASE));
  if (!res.ok) throw new Error("The sample file could not be loaded.");
  const buf = await res.arrayBuffer();
  const slot = await importToSlot(buf, fileName, buf.byteLength);
  slot.sample = true;
  return slot;
}

function firstUsefulSheet(sheets) {
  const looksLikeRoster = (s) => s.rows.slice(0, 15).some((r) => r.filter((c) => fieldForHeader(c)).length >= 2);
  const best = sheets.findIndex((s) => !s.hidden && looksLikeRoster(s));
  if (best >= 0) return best;
  const idx = sheets.findIndex((s) => !s.hidden && s.rows.filter((r) => r.some((c) => String(c).trim())).length >= 2);
  return idx >= 0 ? idx : 0;
}

export function slotFromImport(imp, name, size) {
  const slot = { fileName: name, size, kind: imp.kind, sheets: imp.sheets, sheetIndex: firstUsefulSheet(imp.sheets), headerRow: 0, mapping: [], headers: [], notes: [], warnings: imp.warnings || [], delimiter: imp.delimiterLabel || null, encoding: imp.encoding || null };
  prepareSheet(slot);
  return slot;
}

/** (Re)derive header row, headers and mapping after the sheet changes. */
export function prepareSheet(slot, { keepHeaderRow = false } = {}) {
  const rows = slot.sheets[slot.sheetIndex].rows;
  if (!keepHeaderRow) slot.headerRow = detectHeaderRow(rows);
  slot.headers = headerLabels(rows[slot.headerRow] || [], sheetWidth(rows));
  const preset = loadPresets().find((p) => p.signature === headerSignature(slot.headers));
  if (preset) {
    slot.mapping = applyPreset(slot.headers, preset);
    slot.notes = slot.headers.map((h, i) => ({ column: i, status: "preset", message: `From saved mapping “${preset.name}”.` }));
    slot.presetName = preset.name;
  } else {
    const am = autoMap(slot.headers);
    slot.mapping = am.mapping;
    slot.notes = am.notes;
    slot.presetName = null;
  }
  return slot;
}

/** Reattach headers for a restored slot (no automatic remapping: the saved mapping wins). */
export function restoreSlot(slot) {
  const rows = slot.sheets[slot.sheetIndex].rows;
  slot.headers = headerLabels(rows[slot.headerRow] || [], sheetWidth(rows));
  slot.notes = slot.headers.map((_, i) => ({ column: i, status: "preset", message: "Restored from the saved project." }));
  return slot;
}

export function slotInput(slot) {
  return { rows: slot.sheets[slot.sheetIndex].rows, headerRow: slot.headerRow, mapping: slot.mapping, headers: slot.headers, fileName: slot.fileName };
}

export function slotProblems(slot) {
  return validateMapping(slot.mapping, slot.headers);
}

export function compareConfig() {
  const s = state.settings;
  return { options: { ...s.compare }, rules: { ...s.rules }, overrides: state.ws.overrides };
}

/** Run (or re-run) the comparison for the current workspace. */
export async function runComparison({ onProgress } = {}) {
  const ws = state.ws;
  if (!ws.files.original || !ws.files.updated) throw new Error("Add both rosters first.");
  const config = compareConfig();
  await ensureAccess({ kind: "compare", sample: !!(ws.files.original.sample && ws.files.updated.sample), inputs: [slotInput(ws.files.original), slotInput(ws.files.updated)] });
  const result = await run("compare", { original: slotInput(ws.files.original), updated: slotInput(ws.files.updated), config }, { onProgress });
  const { state: review, discarded } = adoptReviewState(ws.review, result.datasetHash);
  ws.review = review;
  ws.result = result;
  ws.options = config.options;
  ws.dirty = true;
  emit("workspace", { discarded });
  return { result, discarded };
}

/** Manual matching: each change is recorded so it can be undone. */
export function applyOverride(kind, pair) {
  const ws = state.ws;
  ws.overrideHistory.push(structuredClone(ws.overrides));
  const o = ws.overrides;
  const same = (a) => a[0] === pair[0] && a[1] === pair[1];
  if (kind === "pair") { o.pairs = o.pairs.filter((p) => p[0] !== pair[0] && p[1] !== pair[1]); o.pairs.push(pair); o.separated = o.separated.filter((p) => !same(p)); o.rejected = o.rejected.filter((p) => !same(p)); }
  if (kind === "separate") { o.pairs = o.pairs.filter((p) => !same(p)); if (!o.separated.some(same)) o.separated.push(pair); }
  if (kind === "reject") { if (!o.rejected.some(same)) o.rejected.push(pair); }
}

export function undoOverride() {
  const ws = state.ws;
  const prev = ws.overrideHistory.pop();
  if (!prev) return false;
  ws.overrides = prev;
  return true;
}

export function resetWorkspace() {
  state.ws = newWorkspace();
  emit("workspace", {});
}

/** Save the workspace. `asNewRevision` appends; otherwise the current revision is updated. */
export async function saveWorkspace({ name, orderNumber, customer, asNewRevision = false, label = "" } = {}) {
  const ws = state.ws;
  if (name !== undefined) ws.name = name;
  if (orderNumber !== undefined) ws.orderNumber = orderNumber;
  if (customer !== undefined) ws.customer = customer;
  let project = ws.projectId ? await getProject(ws.projectId) : null;
  const now = new Date().toISOString();
  if (!project) {
    project = { id: newId("p"), name: ws.name || "Untitled order", orderNumber: ws.orderNumber, customer: ws.customer, sample: !!ws.sample, createdAt: now, updatedAt: now, revisions: [], packing: {}, reviews: [] };
    asNewRevision = true;
  }
  project.name = ws.name || project.name;
  project.orderNumber = ws.orderNumber;
  project.customer = ws.customer;
  const rev = makeRevision(ws, label);
  if (asNewRevision || !project.revisions.length) {
    rev.label = label || `Revision ${project.revisions.length + 1}`;
    project.revisions.push(rev);
  } else {
    const idx = project.revisions.findIndex((r) => r.id === ws.revisionId);
    const target = idx >= 0 ? idx : project.revisions.length - 1;
    rev.id = project.revisions[target].id;
    rev.label = project.revisions[target].label;
    project.revisions[target] = rev;
  }
  project.currentRevisionId = rev.id;
  // Move session-only review packages into the project.
  if (state.sessionReviews.length) {
    project.reviews.push(...state.sessionReviews.map((r) => ({ ...r, revisionId: r.revisionId || rev.id })));
    state.sessionReviews = [];
  }
  if (ws.packing) { project.packing[rev.id] = ws.packing; }
  await saveProject(project);
  ws.projectId = project.id;
  ws.revisionId = rev.id;
  ws.dirty = false;
  emit("projects", {});
  emit("workspace", {});
  return project;
}

/** Load a saved revision into the workspace and recompute its comparison. */
export async function openRevision(project, revisionId) {
  const rev = project.revisions.find((r) => r.id === revisionId) || project.revisions[project.revisions.length - 1];
  const ws = newWorkspace();
  Object.assign(ws, { projectId: project.id, revisionId: rev.id, name: project.name, orderNumber: project.orderNumber || "", customer: project.customer || "", sample: !!project.sample });
  ws.files.original = rev.original ? restoreSlot(slotFromSnapshot(rev.original)) : null;
  ws.files.updated = rev.updated ? restoreSlot(slotFromSnapshot(rev.updated)) : null;
  ws.overrides = rev.overrides || { pairs: [], separated: [], rejected: [] };
  ws.review = rev.review || null;
  ws.packing = project.packing?.[rev.id] || null;
  state.ws = ws;
  let discarded = 0;
  if (ws.files.original && ws.files.updated) {
    // Saved settings may differ from today's; the revision's own options are used so the
    // dataset hash — and therefore the saved review decisions — still match.
    const saved = state.settings.compare;
    if (rev.options && Object.keys(rev.options).length) state.settings = { ...state.settings, compare: { ...saved, ...rev.options } };
    try { ({ discarded } = await runComparison()); } finally { state.settings = { ...state.settings, compare: saved }; }
  }
  ws.dirty = false;
  emit("workspace", { discarded });
  return { ws, discarded };
}

/** Put two saved revisions side by side as a new, unsaved comparison. */
export async function compareRevisions(project, revA, revB) {
  const a = project.revisions.find((r) => r.id === revA), b = project.revisions.find((r) => r.id === revB);
  const ws = newWorkspace();
  ws.name = `${project.name}: ${a.label} vs ${b.label}`;
  ws.orderNumber = project.orderNumber || "";
  ws.customer = project.customer || "";
  ws.files.original = restoreSlot(slotFromSnapshot(a.updated || a.original));
  ws.files.updated = restoreSlot(slotFromSnapshot(b.updated || b.original));
  ws.files.original.fileName = `${a.label}: ${ws.files.original.fileName}`;
  ws.files.updated.fileName = `${b.label}: ${ws.files.updated.fileName}`;
  state.ws = ws;
  await runComparison();
  return ws;
}

export async function persistPacking() {
  const ws = state.ws;
  if (!ws.projectId) return false;
  const p = await getProject(ws.projectId);
  if (!p) return false;
  p.packing = p.packing || {};
  p.packing[ws.revisionId] = ws.packing;
  await saveProject(p);
  return true;
}

export async function updateProjectSummary() {
  const ws = state.ws;
  if (!ws.projectId || !ws.result) return;
  const p = await getProject(ws.projectId);
  if (!p) return;
  const rev = p.revisions.find((r) => r.id === ws.revisionId);
  if (rev) { rev.review = structuredClone(ws.review); rev.summary = summarizeForHistory(ws); }
  await saveProject(p);
}

/** Optional draft persistence (Settings → "Remember my unsaved comparison"). */
export async function saveDraft() {
  if (!state.settings.rememberDraft) return;
  const ws = state.ws;
  if (!ws.files.original && !ws.files.updated) { await db.delete("kv", "draft").catch(() => {}); return; }
  const rev = makeRevision(ws, "Draft");
  await db.put("kv", { rev, name: ws.name, orderNumber: ws.orderNumber, customer: ws.customer, sample: ws.sample, savedAt: new Date().toISOString() }, "draft").catch(() => {});
}
export async function loadDraft() {
  if (!state.settings.rememberDraft) return null;
  return db.get("kv", "draft").catch(() => null);
}
export async function clearDraft() { await db.delete("kv", "draft").catch(() => {}); }

export function ensureReviewState() {
  const ws = state.ws;
  if (!ws.review && ws.result) ws.review = createReviewState(ws.result.datasetHash);
  return ws.review;
}
