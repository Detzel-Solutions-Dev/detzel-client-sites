/**
 * Compare view: two rosters → column mapping → results (changes, matching, production
 * summary, roster issues), with review actions, saving and exports.
 */
import { el, icon, clear, plural, fmtInt } from "../dom.js";
import { state, on } from "../../state.js";
import { fileCard } from "../file-input.js";
import { mappingEditor } from "../mapping-editor.js";
import { reviewTable } from "../comparison-table.js";
import { summaryPanel } from "../summary-panel.js";
import { matchingPanel } from "../matching-panel.js";
import { pageHeader, statGrid, button, notice, tabs, busy } from "../components.js";
import { toast } from "../notifications.js";
import { formDialog, confirmDialog } from "../dialogs.js";
import {
  SAMPLES, fetchSample, runComparison, slotProblems, applyOverride, undoOverride, saveWorkspace, ensureReviewState,
  updateProjectSummary, resetWorkspace
} from "../../workspace.js";
import { sizeOrderList } from "../../features/settings.js";
import { comparisonReport, sizeSummaryReport } from "../../features/reports.js";
import { downloadCsv, downloadXlsx } from "../../features/exports.js";
import { downloadPdf } from "../../features/pdf.js";
import { printReports } from "../../features/print.js";
import { safeFileName } from "../../core/export-format.js";
import { SEVERITY_LABEL } from "../../core/inspection.js";

let root, nav, offWs, activeTab = "changes", loadingSample = null;

export async function render(host, params, ctx) {
  root = host; nav = ctx.navigate;
  if (params.sample && SAMPLES[params.sample]?.mode === "compare") {
    await loadSample(params.sample);
    history.replaceState(null, "", "#/compare");
    return;
  }
  if (params.new === "1") { resetWorkspace(); history.replaceState(null, "", "#/compare"); }
  draw(params.edit === "1");
}

export function destroy() { offWs?.(); }

function draw(edit = false) {
  clear(root);
  const ws = state.ws;
  if (ws.result && !edit) drawResults();
  else drawSetup();
}

async function loadSample(id) {
  const s = SAMPLES[id];
  if (loadingSample) return;
  loadingSample = id;
  clear(root);
  root.append(pageHeader({ eyebrow: "Sample order", title: s.label, intro: "Loading the fictional sample files through the comparison engine…" }));
  const b = busy(root, "Reading sample files");
  try {
    const [o, u] = await Promise.all([fetchSample(s.original), fetchSample(s.updated)]);
    resetWorkspace();
    const ws = state.ws;
    Object.assign(ws, { name: s.name, orderNumber: s.orderNumber, customer: s.customer, sample: true });
    ws.files.original = o; ws.files.updated = u;
    b.update("Comparing rosters");
    await runComparison();
    ensureReviewState();
    ws.dirty = false;
    activeTab = "changes";
    b.done();
    draw();
  } catch (err) {
    b.done();
    if (err.code !== "cancelled") toast(err.message || "The sample could not be loaded.", { kind: "error" });
    draw(true);
  } finally { loadingSample = null; }
}

/* ------------------------------------------------------------------ setup */
function drawSetup() {
  const ws = state.ws;
  root.append(pageHeader({
    eyebrow: "New comparison", title: "Compare two rosters",
    intro: "Add the roster you approved first and the newest version from the customer. Files are read on this device and are not uploaded.",
    actions: [button("Try sample order", { kind: "ghost", icon: "sheet", onClick: () => loadSample("basketball") })]
  }));
  root.append(steps(ws.files.original && ws.files.updated ? 2 : 1));

  const details = el("details", { className: "order-details", open: !!(ws.name || ws.orderNumber || ws.customer) },
    el("summary", {}, "Order details", el("span", { className: "muted" }, " (optional, shown on reports)")));
  const grid = el("div", { className: "order-details__grid" });
  for (const [key, label, max] of [["name", "Order name", 160], ["orderNumber", "Order number", 80], ["customer", "Team or customer", 160]]) {
    const id = `od-${key}`;
    const input = el("input", { className: "input", id, value: ws[key] || "", maxLength: max, autocomplete: "off" });
    input.addEventListener("input", () => { ws[key] = input.value; ws.dirty = true; });
    grid.append(el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: id }, label), input));
  }
  details.append(grid);
  root.append(details);

  const pair = el("div", { className: "file-pair" });
  const oCard = fileCard({ key: "original", title: "Original roster", hint: "The previously approved spreadsheet.", slot: ws.files.original, onChange: (s) => { ws.files.original = s; afterFileChange(); } });
  const uCard = fileCard({ key: "updated", title: "Updated roster", hint: "The newest revision from the customer.", slot: ws.files.updated, onChange: (s) => { ws.files.updated = s; afterFileChange(); } });
  const swap = el("button", { type: "button", className: "swap-btn", "aria-label": "Swap original and updated rosters", title: "Swap original and updated", disabled: !ws.files.original && !ws.files.updated },
    icon("swap"), el("span", {}, "Swap"));
  swap.addEventListener("click", () => {
    [ws.files.original, ws.files.updated] = [ws.files.updated, ws.files.original];
    ws.result = null; ws.review = null;
    toast("Original and updated rosters swapped.", { timeout: 2500 });
    draw(true);
    root.querySelector(".swap-btn")?.focus();
  });
  pair.append(oCard.node, swap, uCard.node);
  root.append(pair);

  const mapHost = el("div", { className: "map-host" });
  const actionHost = el("div", { className: "compare-action" });
  root.append(mapHost, actionHost);
  renderMapping(mapHost, actionHost);

  function afterFileChange() {
    ws.result = null;
    ws.overrides = { pairs: [], separated: [], rejected: [] };
    ws.dirty = true;
    swap.disabled = !ws.files.original && !ws.files.updated;
    renderMapping(mapHost, actionHost);
    const s = root.querySelector(".steps-bar");
    if (s) s.replaceWith(steps(ws.files.original && ws.files.updated ? 2 : 1));
  }
}

function steps(active) {
  const items = ["Add both rosters", "Check columns", "Review changes"];
  return el("ol", { className: "steps-bar", "aria-label": "Progress" }, ...items.map((t, i) => el("li", { className: i + 1 < active ? "is-done" : i + 1 === active ? "is-current" : "", "aria-current": i + 1 === active ? "step" : null },
    el("span", { className: "steps-bar__n" }, i + 1 < active ? icon("check") : String(i + 1)), el("span", {}, t))));
}

function renderMapping(mapHost, actionHost) {
  const ws = state.ws;
  clear(mapHost); clear(actionHost);
  if (!ws.files.original || !ws.files.updated) {
    actionHost.append(el("p", { className: "muted compare-action__hint" }, "Add both rosters to continue. Or ", el("a", { href: "#/help" }, "download sample files"), " to try your own workflow."));
    return;
  }
  mapHost.append(el("div", { className: "section-title" }, el("h2", {}, "Check the columns"), el("p", { className: "muted" }, "Each file keeps its own column names. Matching headers are assigned automatically; anything unclear is left for you.")));
  const grid = el("div", { className: "map-grid" });
  const refresh = () => renderAction(actionHost);
  grid.append(mappingEditor({ key: "o", title: "Original roster", slot: ws.files.original, onChange: () => { ws.result = null; refresh(); } }).node,
    mappingEditor({ key: "u", title: "Updated roster", slot: ws.files.updated, onChange: () => { ws.result = null; refresh(); } }).node);
  mapHost.append(grid);
  renderAction(actionHost);
}

function renderAction(actionHost) {
  const ws = state.ws;
  clear(actionHost);
  const po = slotProblems(ws.files.original), pu = slotProblems(ws.files.updated);
  const errors = [...po.errors.map((e) => `Original: ${e}`), ...pu.errors.map((e) => `Updated: ${e}`)];
  const btn = el("button", { type: "button", className: "btn btn--primary", disabled: errors.length > 0 }, el("span", {}, "Compare rosters"), icon("arrow", "icon icon--arrow"));
  btn.addEventListener("click", async () => {
    const b = busy(root, "Matching players");
    try {
      const { discarded } = await runComparison({ onProgress: (p) => b.update(p.stage) });
      ensureReviewState();
      b.done();
      activeTab = "changes";
      draw();
      if (discarded) toast(`${plural(discarded, "earlier review decision")} no longer matched this data and were not applied.`, { kind: "warn", timeout: 8000 });
    } catch (err) {
      b.done();
      if (err.code === "cancelled") toast("Comparison cancelled.", { timeout: 3000 });
      else toast(err.message || "The comparison failed.", { kind: "error", timeout: 9000 });
    }
  });
  actionHost.append(...errors.map((e) => notice(e, "crit")), el("div", { className: "compare-action__row" }, btn,
    el("p", { className: "muted" }, errors.length ? "Fix the column problems above to continue." : `${plural(ws.files.original.headers.length, "column")} and ${plural(ws.files.updated.headers.length, "column")} ready.`)));
}

/* ---------------------------------------------------------------- results */
function drawResults() {
  const ws = state.ws;
  const r = ws.result;
  const review = ensureReviewState();
  const s = r.summary;
  const title = ws.name || "Untitled comparison";
  const saveBtn = button(ws.projectId ? "Save changes" : "Save project", { kind: "primary", icon: "save", onClick: () => doSave(false) });
  const headActions = [saveBtn];
  if (ws.projectId) headActions.push(button("Save as new revision", { icon: "history", onClick: () => doSave(true) }));
  headActions.push(button("Change files or columns", { icon: "columns", onClick: () => draw(true) }));
  root.append(pageHeader({ eyebrow: ws.sample ? "Sample order · fictional data" : ws.projectId ? "Saved project" : "Unsaved comparison", title, actions: headActions }));
  root.append(steps(3));

  const meta = el("div", { className: "order-meta" },
    el("span", { className: "file-chip" }, icon("sheet"), el("span", {}, el("small", {}, "Original"), r.original.fileName)),
    el("span", { className: "order-meta__arrow", "aria-hidden": "true" }, "→"),
    el("span", { className: "file-chip" }, icon("sheet"), el("span", {}, el("small", {}, "Updated"), r.updated.fileName)),
    ws.orderNumber ? el("span", { className: "order-meta__item" }, `Order ${ws.orderNumber}`) : null,
    ws.customer ? el("span", { className: "order-meta__item" }, ws.customer) : null,
    el("button", { type: "button", className: "link-btn", on: { click: editDetails } }, "Edit order details"));
  root.append(meta);
  if (!ws.projectId && !ws.sample) root.append(notice("This comparison is temporary. It disappears when you close the tab unless you save it as a project on this device.", "info", "monitor"));
  for (const n of r.notes || []) root.append(notice(n, "warn"));
  if (r.onlyIn.original.length || r.onlyIn.updated.length) {
    root.append(notice(`Not compared because they exist in only one file — original: ${r.onlyIn.original.join(", ") || "none"}; updated: ${r.onlyIn.updated.join(", ") || "none"}.`, "warn"));
  }

  root.append(statGrid([
    ["Original records", s.originalRecords, { hint: `${plural(s.originalPlayers, "player")}${s.originalUnits.hasQty ? ` · ${fmtInt(s.originalUnits.total)} units` : ""}` }],
    ["Revised records", s.updatedRecords, { hint: `${plural(s.updatedPlayers, "player")}${s.updatedUnits.hasQty ? ` · ${fmtInt(s.updatedUnits.total)} units` : ""}` }],
    ["Matched", s.matched, { hint: `${s.unchanged} unchanged · ${s.modified} modified` }],
    ["Field changes", s.fieldChanges, { tone: s.fieldChanges ? "accent" : "" }],
    ["Added", s.added, { tone: s.added ? "ok" : "" }],
    ["Removed", s.removed, { tone: s.removed ? "crit" : "" }],
    ["Unresolved matches", s.unresolved, { tone: s.unresolved ? "warn" : "", hint: `${s.ambiguousGroups} manual · ${s.suggestions} suggested` }],
    ["Potential issues", s.issues.critical + s.issues.review, { tone: s.issues.critical ? "crit" : s.issues.review ? "warn" : "", hint: `${s.issues.critical} critical · ${s.issues.review} to review` }]
  ], "Comparison summary"));

  if (s.fieldChanges === 0 && s.added === 0 && s.removed === 0 && s.unresolved === 0) {
    root.append(el("div", { className: "clear-result" }, icon("check"), el("div", {}, el("strong", {}, "No differences found in the fields checked."), el("p", {}, `Compared ${r.fields.map((f) => f.label.toLowerCase()).join(", ")}. Confirm the artwork separately.`))));
  }

  const exportBar = el("div", { className: "export-bar" }, el("span", { className: "export-bar__label" }, "Comparison report"),
    button("PDF", { icon: "download", onClick: () => exportReport("pdf") }), button("Excel", { icon: "download", onClick: () => exportReport("xlsx") }),
    button("CSV", { icon: "download", onClick: () => exportReport("csv") }), button("Print", { icon: "print", onClick: () => exportReport("print") }),
    button("Unresolved only (CSV)", { icon: "download", onClick: () => exportReport("csv", true) }),
    el("a", { className: "text-link", href: "#/reports" }, "All reports"), el("a", { className: "text-link", href: "#/approvals" }, "Send for customer review"));
  root.append(exportBar);

  const persist = () => { ws.dirty = true; if (ws.projectId) updateProjectSummary().catch(() => {}); };
  const t = tabs("res", [
    { id: "changes", label: "Changes", count: r.rows.filter((x) => x.category !== "unchanged").length, render: (p) => p.append(reviewTable({ id: "cmp", rows: r.rows, review, result: r, onChange: persist, onMatch: matchAction }).node) },
    { id: "matching", label: "Matching", count: s.unresolved, render: (p) => p.append(matchingPanel({ result: r, overrides: ws.overrides, canUndo: ws.overrideHistory.length > 0, onAction: matchFromPanel, onUndo: undoMatch })) },
    { id: "summary", label: "Production summary", render: (p) => p.append(summaryPanel({ originalRecords: r.original.records, updatedRecords: r.updated.records, mapped: new Set([...r.original.mapped].filter((f) => r.updated.mapped.includes(f))), customLabels: r.fields.filter((f) => f.key.startsWith("custom:")).map((f) => f.label), sizeOrder: sizeOrderList(state.settings), onExport: exportSummary }).node) },
    { id: "issues", label: "Roster issues", count: r.issues.updated.length, render: (p) => p.append(issuesPanel(r)) }
  ], activeTab, (id) => { activeTab = id; });
  root.append(t.node);
}

function issuesPanel(r) {
  const wrap = el("div", { className: "issues-panel" });
  let side = "updated";
  const draw2 = () => {
    clear(wrap);
    const list = r.issues[side];
    const sw = el("div", { className: "chip-tabs", role: "group", "aria-label": "Roster" },
      ...["updated", "original"].map((k) => el("button", { type: "button", className: "chip-tab", "aria-pressed": String(side === k), on: { click: () => { side = k; draw2(); } } }, k === "updated" ? "Updated roster" : "Original roster", el("span", { className: "chip-tab__n" }, String(r.issues[k].length)))));
    wrap.append(el("p", { className: "muted" }, "Checks inside one roster: missing values, duplicate numbers, repeated players, quantities and size labels. Issues in the updated roster also appear in the Changes tab so you can review them. Rules are set in ", el("a", { href: "#/settings" }, "Settings"), "."), sw);
    if (!list.length) { wrap.append(el("p", { className: "clear-result" }, icon("check"), el("span", {}, "No issues found with the current rules."))); return; }
    wrap.append(el("ul", { className: "finding-list" }, ...list.map((f) => el("li", { className: `finding finding--${f.severity}` },
      el("span", { className: `status status--${f.severity === "critical" ? "critical" : f.severity === "review" ? "review" : "info"}` }, SEVERITY_LABEL[f.severity]),
      el("span", { className: "finding__msg" }, f.message), el("span", { className: "finding__rows mono" }, `Row ${f.rows.join(", ")}`)))));
  };
  draw2();
  return wrap;
}

async function rerun(message) {
  const b = busy(root, "Recalculating");
  try {
    await runComparison();
    ensureReviewState();
    b.done();
    draw();
    if (message) toast(message, { kind: "success", timeout: 3000 });
  } catch (err) {
    b.done();
    if (err.code !== "cancelled") toast(err.message, { kind: "error" });
    draw();
  }
}

async function matchAction(action, row) {
  const m = /^(?:sug|m):([^:]+):([^:#]+)/.exec(row.itemKey || row.key);
  if (action === "resolve") { activeTab = "matching"; draw(); return; }
  if (!m) return;
  const pair = [m[1], m[2]];
  if (action === "pair") { applyOverride("pair", pair); await rerun("Matched. Comparison updated."); }
  if (action === "reject") { applyOverride("reject", pair); await rerun("Kept as separate players."); }
  if (action === "separate") {
    const ok = await confirmDialog({ title: "Separate these records?", message: "They will be treated as one removed and one added player. You can undo this from the Matching tab.", confirmLabel: "Separate" });
    if (!ok) return;
    applyOverride("separate", pair); await rerun("Records separated.");
  }
}

async function matchFromPanel(kind, payload) {
  activeTab = "matching";
  if (kind === "pairs") { for (const p of payload) applyOverride("pair", p); await rerun(`${plural(payload.length, "match", "matches")} applied.`); return; }
  applyOverride(kind, payload);
  await rerun(kind === "pair" ? "Matched. Comparison updated." : kind === "reject" ? "Kept as separate players." : "Records separated.");
}

async function undoMatch() {
  if (undoOverride()) await rerun("Last match change undone.");
}

async function editDetails() {
  const ws = state.ws;
  const v = await formDialog({ title: "Order details", intro: "Shown on reports, packing slips and customer review packages.", fields: [
    { name: "name", label: "Order name", value: ws.name, maxlength: 160 },
    { name: "orderNumber", label: "Order number", value: ws.orderNumber, maxlength: 80 },
    { name: "customer", label: "Team or customer", value: ws.customer, maxlength: 160 }] });
  if (!v) return;
  Object.assign(ws, v);
  ws.dirty = true;
  if (ws.projectId) await saveWorkspace({});
  draw();
}

async function doSave(asNew) {
  const ws = state.ws;
  if (!ws.projectId) {
    const v = await formDialog({ title: "Save as a project", intro: "Projects are stored in this browser on this device only. Clearing browser data deletes them; use Download backup in Order history to keep a copy.",
      fields: [{ name: "name", label: "Order name", value: ws.name || "", required: true, maxlength: 160 }, { name: "orderNumber", label: "Order number", value: ws.orderNumber, maxlength: 80 }, { name: "customer", label: "Team or customer", value: ws.customer, maxlength: 160 }],
      submitLabel: "Save project" });
    if (!v) return;
    try { await saveWorkspace({ ...v }); toast(`Saved “${v.name}” on this device.`, { kind: "success" }); draw(); }
    catch (err) { toast(err.message || "Saving failed.", { kind: "error" }); }
    return;
  }
  let label;
  if (asNew) {
    const v = await formDialog({ title: "Save a new revision", intro: "Keeps the current files, mapping and review decisions as a separate revision you can return to.", fields: [{ name: "label", label: "Revision name", value: "", maxlength: 80, hint: "For example: Coach update, March 4" }], submitLabel: "Save revision" });
    if (!v) return;
    label = v.label;
  }
  try { await saveWorkspace({ asNewRevision: asNew, label }); toast(asNew ? "New revision saved." : "Project saved.", { kind: "success" }); draw(); }
  catch (err) { toast(err.message || "Saving failed.", { kind: "error" }); }
}

async function exportReport(fmt, onlyUnresolved = false) {
  const ws = state.ws, set = state.settings;
  const rep = comparisonReport(ws, set, { onlyUnresolved });
  const base = safeFileName(`${ws.name || "comparison"} ${onlyUnresolved ? "unresolved" : "changes"}`);
  try {
    if (fmt === "csv") downloadCsv(rep, base);
    if (fmt === "xlsx") await downloadXlsx([rep], base);
    if (fmt === "pdf") { toast("Building PDF…", { timeout: 2000 }); await downloadPdf([rep], { paper: set.paperSize, logo: set.reportLogo, company: set.companyName, fileName: base }); }
    if (fmt === "print") printReports([rep], set);
  } catch (err) { toast(err.message || "Export failed.", { kind: "error" }); }
}

async function exportSummary(summary, measure) {
  const ws = state.ws, set = state.settings;
  const rep = sizeSummaryReport(ws, set, summary.fields.map((f) => f.key), measure, sizeOrderList(set));
  await downloadXlsx([rep], `${ws.name || "order"} production summary`);
}

void on; void offWs;
