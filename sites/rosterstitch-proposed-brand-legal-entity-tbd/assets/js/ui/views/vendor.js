/**
 * Vendor verification: compare the customer-approved order with a supplier/factory file.
 * Shows exactly which checks were possible with the vendor file's columns.
 */
import { el, icon, clear, plural } from "../dom.js";
import { state } from "../../state.js";
import { fileCard } from "../file-input.js";
import { mappingEditor } from "../mapping-editor.js";
import { pageHeader, button, notice, statGrid, busy } from "../components.js";
import { run } from "../../engine-client.js";
import { ensureAccess } from "../../access.js";
import { SAMPLES, fetchSample, slotInput } from "../../workspace.js";
import { detectMode, aggregateCandidates, defaultAggregateFields } from "../../core/reconciliation.js";
import { mappedFields } from "../../core/records.js";
import { FIELD_BY_KEY, validateMapping } from "../../core/column-mapping.js";
import { vendorReport } from "../../features/reports.js";
import { downloadCsv, downloadXlsx } from "../../features/exports.js";
import { downloadPdf } from "../../features/pdf.js";
import { printReports } from "../../features/print.js";
import { toast } from "../notifications.js";
import { identityName } from "../../core/records.js";

let root;
const V = () => state.vendor;

export async function render(host, params) {
  root = host;
  if (params.sample && SAMPLES[params.sample]?.mode === "vendor") {
    history.replaceState(null, "", "#/vendor");
    const s = SAMPLES[params.sample];
    const b = busy(root, "Loading sample files");
    try {
      const [a, v] = await Promise.all([fetchSample(s.approved), fetchSample(s.vendor)]);
      Object.assign(V(), { files: { approved: a, vendor: v }, result: null, mode: "auto", aggregateFields: [], sample: true });
      b.done(); await reconcileNow();
    } catch (err) { b.done(); if (err.code !== "cancelled") toast(err.message, { kind: "error" }); }
  }
  draw();
}

function draw() {
  clear(root);
  const v = V();
  root.append(pageHeader({ eyebrow: v.sample ? "Sample · fictional data" : "Supplier check", title: "Vendor verification",
    intro: "Compare the order your customer approved with the file your supplier or factory sent back. Missing, extra and incorrect items are listed." }));
  if (state.ws.result && !v.files.approved) {
    root.append(el("p", { className: "notice" }, icon("info"), el("span", {}, "Use the updated roster from your open comparison as the approved order? "),
      el("button", { type: "button", className: "link-btn", on: { click: () => { const u = state.ws.files.updated; v.files.approved = { ...u, sheets: u.sheets, mapping: [...u.mapping], notes: [...(u.notes || [])] }; v.result = null; draw(); } } }, "Use it")));
  }
  const pair = el("div", { className: "file-pair file-pair--two" });
  pair.append(
    fileCard({ key: "approved", title: "Approved order", hint: "What the customer approved.", slot: v.files.approved, onChange: (s) => { v.files.approved = s; v.result = null; v.sample = false; draw(); } }).node,
    fileCard({ key: "vendor", title: "Vendor file", hint: "Confirmation, invoice or packing file from the supplier.", slot: v.files.vendor, onChange: (s) => { v.files.vendor = s; v.result = null; v.sample = false; draw(); } }).node);
  root.append(pair);
  if (!v.files.approved || !v.files.vendor) {
    root.append(el("p", { className: "muted" }, "Or open a sample: ", el("a", { href: "#/vendor?sample=vendorSummary" }, SAMPLES.vendorSummary.label), " · ", el("a", { href: "#/vendor?sample=vendorDetail" }, SAMPLES.vendorDetail.label)));
    return;
  }
  const grid = el("div", { className: "map-grid" });
  grid.append(mappingEditor({ key: "va", title: "Approved order columns", slot: v.files.approved, onChange: () => { v.result = null; drawMode(); } }).node,
    mappingEditor({ key: "vv", title: "Vendor file columns", slot: v.files.vendor, requireIdentity: false, onChange: () => { v.result = null; drawMode(); } }).node);
  root.append(grid);
  const modeHost = el("section", { className: "panel", "aria-labelledby": "vm-title" });
  const resHost = el("div");
  root.append(modeHost, resHost);

  function drawMode() {
    clear(modeHost);
    const am = mappedFields(v.files.approved.mapping), vm = mappedFields(v.files.vendor.mapping);
    const auto = detectMode(am, vm);
    const mode = v.mode === "auto" ? auto : v.mode;
    const cands = aggregateCandidates(am, vm);
    if (!v.aggregateFields.length) v.aggregateFields = defaultAggregateFields(am, vm);
    const sel = el("select", { className: "input input--sm", id: "vm-mode" },
      el("option", { value: "auto", selected: v.mode === "auto" }, `Automatic (${auto === "detailed" ? "player by player" : "totals by item"})`),
      el("option", { value: "detailed", selected: v.mode === "detailed", disabled: auto !== "detailed" }, "Player by player"),
      el("option", { value: "aggregate", selected: v.mode === "aggregate" }, "Totals by item"));
    sel.addEventListener("change", () => { v.mode = sel.value; v.result = null; drawMode(); });
    modeHost.append(el("h2", { id: "vm-title" }, "How to compare"),
      el("p", { className: "muted" }, auto === "detailed" ? "Both files identify players, so items can be checked player by player." : "The vendor file has no player names or IDs, so only totals per item can be checked. Player-level results are not possible and will not be shown."),
      el("div", { className: "filter" }, el("label", { htmlFor: "vm-mode" }, "Comparison"), sel));
    if (mode === "aggregate") {
      if (!cands.length) modeHost.append(notice("Map at least one of SKU, product, size or color in both files.", "crit"));
      else modeHost.append(el("fieldset", { className: "group-fields" }, el("legend", {}, "Count items by"),
        ...cands.map((f) => {
          const id = `agg-${f}`;
          const cb = el("input", { type: "checkbox", id, checked: v.aggregateFields.includes(f) });
          cb.addEventListener("change", () => { v.aggregateFields = cb.checked ? [...v.aggregateFields, f] : v.aggregateFields.filter((x) => x !== f); v.result = null; });
          return el("label", { className: "check", htmlFor: id }, cb, el("span", {}, FIELD_BY_KEY[f].label));
        })));
    }
    const errs = [...validateMapping(v.files.approved.mapping, v.files.approved.headers).errors.map((e) => `Approved order: ${e}`)];
    modeHost.append(...errs.map((e) => notice(e, "crit")),
      el("button", { type: "button", className: "btn btn--primary", disabled: errs.length > 0, on: { click: async () => { await reconcileNow(); drawResults(resHost); } } }, el("span", {}, "Check vendor file"), icon("arrow", "icon icon--arrow")));
  }
  drawMode();
  if (v.result) drawResults(resHost);
}

async function reconcileNow() {
  const v = V();
  const b = busy(root, "Checking the vendor file");
  try {
    const am = mappedFields(v.files.approved.mapping), vm = mappedFields(v.files.vendor.mapping);
    const mode = v.mode === "auto" ? detectMode(am, vm) : v.mode;
    await ensureAccess({ kind: "reconcile", sample: !!(v.files.approved.sample && v.files.vendor.sample), inputs: [slotInput(v.files.approved), slotInput(v.files.vendor)] });
    v.result = await run("reconcile", { approved: slotInput(v.files.approved), vendor: slotInput(v.files.vendor), config: { mode, aggregateFields: v.aggregateFields, options: state.settings.compare, rules: state.settings.rules } });
  } catch (err) { if (err.code !== "cancelled") toast(err.message, { kind: "error" }); }
  b.done();
}

function drawResults(host) {
  clear(host);
  const v = V(), r = v.result;
  if (!r) return;
  if (r.error) { host.append(notice(r.error, "crit")); return; }
  const s = r.summary;
  host.append(el("h2", { className: "group-title" }, r.mode === "aggregate" ? "Totals by item" : "Player-by-player check"));
  host.append(statGrid(r.mode === "aggregate"
    ? [["Approved units", s.approvedUnits], ["Vendor units", s.vendorUnits, { tone: s.vendorUnits !== s.approvedUnits ? "warn" : "" }], ["Item combinations", s.itemKeys], ["Matching", s.matchedKeys, { tone: "ok" }], ["Discrepancies", s.discrepancies, { tone: s.discrepancies ? "crit" : "" }]]
    : [["Approved lines", s.approvedRecords], ["Vendor lines", s.vendorRecords], ["Matched", s.matched], ["Missing from vendor", s.missing, { tone: s.missing ? "crit" : "" }], ["Extra in vendor", s.extra, { tone: s.extra ? "warn" : "" }], ["Discrepancies", s.discrepancies, { tone: s.discrepancies ? "crit" : "" }]], "Vendor check summary"));
  host.append(el("div", { className: "checks" },
    el("div", {}, el("h3", {}, "Checked"), el("ul", {}, ...r.checks.map((c) => el("li", {}, icon("check"), c)))),
    el("div", {}, el("h3", {}, "Not checked"), r.notPossible.length ? el("ul", {}, ...r.notPossible.map((c) => el("li", {}, icon("info"), c))) : el("p", { className: "muted" }, "Nothing — every listed field was present in both files."))));
  if (r.unresolved && (r.unresolved.ambiguous.length || r.unresolved.suggestions.length)) host.append(notice(`${plural(r.unresolved.ambiguous.length + r.unresolved.suggestions.length, "record")} could not be matched with certainty (similar or repeated names). They are listed as missing/extra below; check them by hand.`, "warn"));
  const set = state.settings;
  const rep = () => vendorReport(v, set);
  host.append(el("div", { className: "export-bar" }, el("span", { className: "export-bar__label" }, "Vendor report"),
    button("PDF", { icon: "download", onClick: () => downloadPdf([rep()], { paper: set.paperSize, logo: set.reportLogo, company: set.companyName, fileName: "vendor verification" }).catch((e) => toast(e.message, { kind: "error" })) }),
    button("Excel", { icon: "download", onClick: () => downloadXlsx([rep()], "vendor verification") }), button("CSV", { icon: "download", onClick: () => downloadCsv(rep(), "vendor verification") }), button("Print", { icon: "print", onClick: () => printReports([rep()], set) })));
  if (!r.discrepancies.length) { host.append(el("div", { className: "clear-result" }, icon("check"), el("div", {}, el("strong", {}, "No discrepancies found in the checks above."), el("p", {}, "Items that could not be checked are listed under “Not checked”.")))); return; }
  const cls = { missing: "status--removed", extra: "status--review", quantity: "status--critical", duplicate: "status--review" };
  host.append(el("div", { className: "table-scroll", tabIndex: 0, role: "region", "aria-label": "Discrepancies" }, el("table", { className: "rtable rtable--simple" },
    el("caption", { className: "sr-only" }, "Vendor discrepancies"),
    el("thead", {}, el("tr", {}, ...["Problem", r.mode === "aggregate" ? "Item" : "Player / item", "Field", "Approved", "Vendor", "Rows"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, ...r.discrepancies.map((d) => el("tr", {},
      el("td", { "data-label": "Problem" }, el("span", { className: `status ${cls[d.type] || "status--critical"}` }, d.label)),
      el("td", { "data-label": "Item" }, el("strong", {}, d.name || "—"), d.product && r.mode !== "aggregate" ? el("span", { className: "rtable__sub" }, [d.product, d.number && `#${d.number}`].filter(Boolean).join(" · ")) : null, d.message ? el("span", { className: "rtable__sub" }, d.message) : null),
      el("td", { "data-label": "Field" }, d.field || "—"),
      el("td", { className: "mono", "data-label": "Approved" }, d.expected || "—"),
      el("td", { className: "mono", "data-label": "Vendor" }, d.actual || "—"),
      el("td", { className: "mono", "data-label": "Rows" }, [d.approvedRow ? `A:${d.approvedRow}` : "", d.vendorRow ? `V:${d.vendorRow}` : ""].filter(Boolean).join(" ") || "—")))))));
  void identityName;
}
