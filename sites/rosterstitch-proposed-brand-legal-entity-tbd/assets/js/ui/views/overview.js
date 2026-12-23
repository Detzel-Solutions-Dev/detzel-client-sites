/**
 * Overview: real numbers from this browser's saved projects only. Sample projects are shown
 * separately and never counted in the totals.
 */
import { el, icon, plural } from "../dom.js";
import { state } from "../../state.js";
import { listProjects } from "../../storage/projects.js";
import { pageHeader, statGrid, button, emptyState } from "../components.js";
import { SAMPLES, openRevision, loadDraft } from "../../workspace.js";
import { formatDateTime } from "../../core/export-format.js";
import { toast } from "../notifications.js";
import { slotFromSnapshot } from "../../storage/projects.js";
import { restoreSlot, runComparison } from "../../workspace.js";

export async function render(root, _params, { navigate }) {
  root.append(pageHeader({ eyebrow: "RosterStitch", title: "Overview", intro: "Your saved orders on this device and anything waiting for review.",
    actions: [button("New comparison", { kind: "primary", icon: "plus", href: "#/compare?new=1" }), button("Inspect one roster", { icon: "inspect", href: "#/inspect" })] }));

  let projects = [];
  let storageError = null;
  try { projects = await listProjects(); } catch (err) { storageError = err.message; }
  const real = projects.filter((p) => !p.sample);
  const samples = projects.filter((p) => p.sample);
  const latest = (p) => p.revisions[p.revisions.length - 1]?.summary;

  // Current unsaved work
  const ws = state.ws;
  if (ws.result && !ws.projectId) {
    root.append(el("section", { className: "panel panel--accent", "aria-labelledby": "cur-title" },
      el("div", {}, el("h2", { id: "cur-title" }, ws.sample ? "Open sample order" : "Unsaved comparison in this tab"),
        el("p", { className: "muted" }, `${ws.name || "Untitled"} · ${plural(ws.result.summary.fieldChanges, "field change")} · ${ws.result.summary.added} added · ${ws.result.summary.removed} removed`)),
      button("Continue reviewing", { kind: "primary", href: "#/compare", icon: "arrow" })));
  }
  const draft = !ws.result ? await loadDraft() : null;
  if (draft) {
    root.append(el("section", { className: "panel" }, el("div", {}, el("h2", {}, "Unsaved comparison from your last visit"), el("p", { className: "muted" }, `${draft.name || "Untitled"} · kept because “Remember my unsaved comparison” is on in Settings.`)),
      button("Restore it", { kind: "primary", onClick: async () => {
        Object.assign(state.ws, { name: draft.name, orderNumber: draft.orderNumber, customer: draft.customer, sample: draft.sample });
        state.ws.files.original = draft.rev.original ? restoreSlot(slotFromSnapshot(draft.rev.original)) : null;
        state.ws.files.updated = draft.rev.updated ? restoreSlot(slotFromSnapshot(draft.rev.updated)) : null;
        state.ws.overrides = draft.rev.overrides || state.ws.overrides;
        state.ws.review = draft.rev.review;
        if (state.ws.files.original && state.ws.files.updated) {
          try { await runComparison(); } catch (err) { if (err.code !== "cancelled") throw err; }
        }
        navigate("compare");
      } })));
  }

  if (storageError) root.append(el("p", { className: "notice notice--warn" }, icon("alert"), el("span", {}, `Saved projects are unavailable in this browser: ${storageError}`)));

  if (!real.length) {
    root.append(emptyState({
      title: "No saved orders yet",
      text: "Compare two rosters, then choose Save project to keep it on this device. Or start with a fictional sample order to see how it works.",
      actions: [button("Compare rosters", { kind: "primary", href: "#/compare?new=1" }), button("Open sample order", { href: "#/compare?sample=basketball" })]
    }));
  } else {
    const needing = real.filter((p) => (latest(p)?.open || 0) > 0);
    root.append(statGrid([
      ["Saved orders", real.length],
      ["Orders needing review", needing.length, { tone: needing.length ? "warn" : "" }],
      ["Changes detected", real.reduce((n, p) => n + (latest(p)?.fieldChanges || 0) + (latest(p)?.added || 0) + (latest(p)?.removed || 0), 0), { hint: "Latest revision of each order" }],
      ["Open review items", real.reduce((n, p) => n + (latest(p)?.open || 0), 0), { tone: needing.length ? "warn" : "" }],
      ["Critical issues", real.reduce((n, p) => n + (latest(p)?.critical || 0), 0), { tone: real.some((p) => latest(p)?.critical) ? "crit" : "" }]
    ], "Saved order totals"));
    root.append(el("section", { className: "section-block", "aria-labelledby": "recent-title" }, el("div", { className: "section-title" }, el("h2", { id: "recent-title" }, "Recent orders"), el("a", { className: "text-link", href: "#/history" }, "Order history")),
      projectTable(real.slice(0, 8), latest, navigate)));
  }

  // Samples — clearly separate
  const sampleList = el("ul", { className: "sample-grid" }, ...Object.entries(SAMPLES).map(([id, s]) => el("li", { className: "sample-card" },
    el("span", { className: "tag tag--steel" }, "Sample"), el("h3", {}, s.label), el("p", { className: "muted" }, s.detail),
    el("a", { className: "text-link", href: s.mode === "compare" ? `#/compare?sample=${id}` : s.mode === "vendor" ? `#/vendor?sample=${id}` : `#/inspect?sample=${id}` }, s.mode === "compare" ? "Open comparison" : s.mode === "vendor" ? "Open vendor check" : "Open inspection", icon("arrow")))));
  root.append(el("section", { className: "section-block", "aria-labelledby": "samples-title" },
    el("div", { className: "section-title" }, el("h2", { id: "samples-title" }, "Sample orders"), el("p", { className: "muted" }, "Fictional data, processed by the same engine as your files. Never counted in your totals.")),
    sampleList,
    samples.length ? el("p", { className: "muted" }, `${plural(samples.length, "saved sample project")} in Order history.`) : null));
}

export function projectTable(list, latest, navigate) {
  const t = el("table", { className: "list-table" },
    el("caption", { className: "sr-only" }, "Saved orders"),
    el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Order"), el("th", { scope: "col" }, "Revisions"), el("th", { scope: "col" }, "Changes"), el("th", { scope: "col" }, "Open items"), el("th", { scope: "col" }, "Updated"), el("th", { scope: "col" }, el("span", { className: "sr-only" }, "Open")))),
    el("tbody", {}, ...list.map((p) => {
      const s = latest(p);
      return el("tr", {},
        el("th", { scope: "row" }, el("strong", {}, p.name), el("span", { className: "rtable__sub" }, [p.orderNumber, p.customer].filter(Boolean).join(" · ") || "—")),
        el("td", { "data-label": "Revisions" }, String(p.revisions.length)),
        el("td", { "data-label": "Changes" }, s ? `${s.fieldChanges} fields · +${s.added} / −${s.removed}` : "—"),
        el("td", { "data-label": "Open items" }, s ? (s.open ? el("span", { className: "status status--review" }, `${s.open} open`) : el("span", { className: "status status--ok" }, "Reviewed")) : "—"),
        el("td", { "data-label": "Updated" }, formatDateTime(p.updatedAt)),
        el("td", {}, el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: async () => {
          try { const { discarded } = await openRevision(p, p.currentRevisionId); if (discarded) toast("Some saved decisions no longer matched and were not applied.", { kind: "warn" }); navigate("compare"); }
          catch (err) { toast(err.message, { kind: "error" }); }
        } } }, el("span", {}, "Open"))));
    })));
  return el("div", { className: "table-scroll", tabIndex: 0, role: "region", "aria-label": "Saved orders" }, t);
}
