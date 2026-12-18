/**
 * Packing lists: slips grouped by player, team, order, number or garment, with packed/unpacked
 * tracking. Progress is saved with the project when the comparison is a saved project.
 */
import { el, icon, clear, plural, fmtInt } from "../dom.js";
import { state } from "../../state.js";
import { pageHeader, button, emptyState, notice, statGrid } from "../components.js";
import { buildPackingSlips, packingProgress, PACKING_GROUPS } from "../../core/packing.js";
import { persistPacking } from "../../workspace.js";
import { packingListReport } from "../../features/reports.js";
import { downloadCsv, downloadXlsx } from "../../features/exports.js";
import { downloadPdf } from "../../features/pdf.js";
import { printSlips } from "../../features/print.js";
import { progressFill } from "../comparison-table.js";
import { confirmDialog } from "../dialogs.js";
import { toast } from "../notifications.js";

let root, source = "compare", groupBy = "player", query = "";

export function render(host, params) {
  root = host;
  if (params.source === "inspect") source = "inspect";
  draw();
}

function getSource() {
  if (source === "inspect" && state.inspect.result) return { records: state.inspect.result.roster.records, label: state.inspect.file.fileName, saved: false, packing: (state.inspect.packing ||= { groupBy, packed: {} }) };
  if (state.ws.result) return { records: state.ws.result.updated.records, label: `${state.ws.name || "Current comparison"} — updated roster`, saved: !!state.ws.projectId, packing: (state.ws.packing ||= { groupBy, packed: {} }) };
  if (state.inspect.result) { source = "inspect"; return getSource(); }
  return null;
}

function draw() {
  clear(root);
  root.append(pageHeader({ eyebrow: "Shipping", title: "Packing lists", intro: "Build packing slips from the updated roster, print them, and tick items off as they are packed." }));
  const src = getSource();
  if (!src) {
    root.append(emptyState({ iconName: "box", title: "No roster open", text: "Packing lists are built from the updated roster of a comparison or from an inspected roster.",
      actions: [button("Compare rosters", { kind: "primary", href: "#/compare" }), button("Inspect a roster", { href: "#/inspect" }), button("Open sample order", { href: "#/compare?sample=basketball" })] }));
    return;
  }
  groupBy = src.packing.groupBy || groupBy;
  const slips = buildPackingSlips(src.records, groupBy);
  const packed = src.packing.packed;

  const controls = el("div", { className: "packing-controls" });
  if (state.ws.result && state.inspect.result) {
    const s = el("select", { className: "input input--sm", id: "pk-src" }, el("option", { value: "compare", selected: source === "compare" }, "Comparison: updated roster"), el("option", { value: "inspect", selected: source === "inspect" }, "Inspected roster"));
    s.addEventListener("change", () => { source = s.value; draw(); });
    controls.append(el("div", { className: "filter" }, el("label", { htmlFor: "pk-src" }, "Roster"), s));
  }
  const g = el("select", { className: "input input--sm", id: "pk-group" }, ...PACKING_GROUPS.map((x) => el("option", { value: x.id, selected: x.id === groupBy }, x.label)));
  g.addEventListener("change", () => { groupBy = g.value; src.packing.groupBy = groupBy; draw(); });
  const q = el("input", { type: "search", className: "input input--sm", id: "pk-q", placeholder: "Find a player or slip", value: query });
  q.addEventListener("input", () => { query = q.value; drawSlips(); });
  controls.append(el("div", { className: "filter" }, el("label", { htmlFor: "pk-group" }, "One slip per"), g), el("div", { className: "filter filter--search" }, el("label", { htmlFor: "pk-q" }, "Search"), q));
  root.append(el("p", { className: "muted" }, `Source: ${src.label}`), controls);
  if (!src.saved) root.append(notice(source === "compare" ? "Packed ticks are kept while this tab is open. Save the comparison as a project to keep packing progress on this device." : "Packed ticks for an inspected roster last only while this tab is open.", "info", "save"));

  const progHost = el("div");
  const actions = el("div", { className: "export-bar" }, el("span", { className: "export-bar__label" }, "Packing"),
    button("Print slips", { icon: "print", kind: "primary", onClick: () => printSlips(visible(), state.settings, state.ws.orderNumber) }),
    button("Slips PDF", { icon: "download", onClick: () => pdf(true) }), button("Packing list PDF", { icon: "download", onClick: () => pdf(false) }),
    button("Packing list Excel", { icon: "download", onClick: () => downloadXlsx([report()], "packing list") }), button("Packing list CSV", { icon: "download", onClick: () => downloadCsv(report(), "packing list") }),
    button("Clear ticks", { icon: "undo", onClick: async () => { if (!Object.keys(packed).length) return; if (await confirmDialog({ title: "Clear all packed ticks?", message: "Every item will be marked as not packed.", confirmLabel: "Clear ticks" })) { for (const k of Object.keys(packed)) delete packed[k]; await save(); draw(); } } }));
  const slipHost = el("div", { className: "slips" });
  root.append(progHost, actions, slipHost);

  const meta = () => [["Source", src.label], ...(state.ws.orderNumber && source === "compare" ? [["Order number", state.ws.orderNumber]] : []), ["Grouped by", PACKING_GROUPS.find((x) => x.id === groupBy).label]];
  const report = () => packingListReport(slips, packed, meta());
  async function pdf(asSlips) {
    toast("Building PDF…", { timeout: 2000 });
    const set = state.settings;
    const rep = asSlips ? { ...report(), title: "Packing slips", slips: visible(), orderNumber: state.ws.orderNumber, meta: [], stats: [] } : report();
    try { await downloadPdf([rep], { paper: set.paperSize, logo: set.reportLogo, company: set.companyName, fileName: asSlips ? "packing slips" : "packing list", slips: asSlips, orientation: asSlips ? "portrait" : undefined }); }
    catch (err) { toast(err.message, { kind: "error" }); }
  }
  function visible() {
    const t = query.trim().toLowerCase();
    return t ? slips.filter((s) => s.title.toLowerCase().includes(t) || s.lines.some((l) => l.player.toLowerCase().includes(t))) : slips;
  }
  async function save() { if (src.saved) { try { await persistPacking(); } catch { toast("Packing progress could not be saved.", { kind: "error" }); } } }

  function drawProgress() {
    clear(progHost);
    const p = packingProgress(slips, packed);
    progHost.append(statGrid([["Slips", p.slips, { hint: `${p.slipsDone} complete` }], ["Items packed", `${fmtInt(p.linesPacked)} / ${fmtInt(p.lines)}`], ["Units packed", `${fmtInt(p.unitsPacked)} / ${fmtInt(p.units)}`, { hint: p.unknownQty ? `${p.unknownQty} item(s) with unreadable quantity` : "" }]], "Packing progress"),
      el("div", { className: "progress progress--lg", role: "progressbar", "aria-label": "Items packed", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(p.percent) }, progressFill(p.percent)));
  }
  function drawSlips() {
    clear(slipHost);
    const list = visible();
    if (!list.length) { slipHost.append(el("p", { className: "muted" }, "No slips match your search.")); return; }
    for (const s of list.slice(0, 400)) {
      const done = s.lines.every((l) => packed[l.id]);
      const slip = el("article", { className: "slip" + (done ? " is-done" : ""), "aria-label": `Packing slip ${s.title}` },
        el("header", { className: "slip__head" }, el("h3", {}, s.title), s.number ? el("span", { className: "slip__num mono" }, `#${s.number}`) : null,
          done ? el("span", { className: "status status--ok" }, icon("check"), "Packed") : el("span", { className: "status status--neutral" }, `${s.lines.filter((l) => packed[l.id]).length}/${s.lines.length}`)),
        s.team || s.orderId ? el("p", { className: "muted slip__sub" }, [s.team, s.orderId && `Order ${s.orderId}`].filter(Boolean).join(" · ")) : null);
      const ul = el("ul", { className: "slip__lines" });
      for (const l of s.lines) {
        const id = `pk-${btoa(unescape(encodeURIComponent(l.id))).replace(/[^a-z0-9]/gi, "").slice(0, 40)}-${l.row}`;
        const cb = el("input", { type: "checkbox", id, checked: !!packed[l.id] });
        cb.addEventListener("change", async () => { if (cb.checked) packed[l.id] = true; else delete packed[l.id]; drawProgress(); await save(); slip.classList.toggle("is-done", s.lines.every((x) => packed[x.id])); });
        ul.append(el("li", {}, el("label", { className: "check slip__line", htmlFor: id }, cb,
          el("span", {}, el("strong", {}, groupBy === "player" ? l.garment : `${l.player} · ${l.garment}`),
            el("span", { className: "slip__spec mono" }, [l.number && `#${l.number}`, l.jerseySize && `Size ${l.jerseySize}`, l.shortsSize && `Shorts ${l.shortsSize}`, l.color, `Qty ${l.quantity === null ? (l.quantityRaw || "?") : l.quantity}`].filter(Boolean).join(" · ")),
            l.printName ? el("span", { className: "slip__note" }, `Name on garment: ${l.printName}`) : null,
            l.notes ? el("span", { className: "slip__note" }, l.notes) : null))));
      }
      slip.append(ul);
      slipHost.append(slip);
    }
    if (list.length > 400) slipHost.append(el("p", { className: "muted" }, `Showing the first 400 of ${plural(list.length, "slip")}. Search to find others; exports include all slips.`));
  }
  drawProgress();
  drawSlips();
}
