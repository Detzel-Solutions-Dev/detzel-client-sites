/**
 * Order history: saved projects, their revisions, backups and deletion.
 */
import { el, icon, clear, plural, download } from "../dom.js";
import { state } from "../../state.js";
import { listProjects, deleteProject, duplicateProject, saveProject, backupJson, parseBackup } from "../../storage/projects.js";
import { pageHeader, button, emptyState, notice } from "../components.js";
import { openRevision, compareRevisions, resetWorkspace } from "../../workspace.js";
import { confirmDialog, formDialog, contentDialog } from "../dialogs.js";
import { toast } from "../notifications.js";
import { formatDateTime, safeFileName } from "../../core/export-format.js";
import { shortHash } from "../../core/hash.js";

let root, nav;

export async function render(host, _p, ctx) { root = host; nav = ctx.navigate; await draw(); }

async function draw() {
  clear(root);
  const importInput = el("input", { type: "file", accept: ".json,application/json", className: "sr-only", tabIndex: -1, "aria-hidden": "true" });
  importInput.addEventListener("change", async () => {
    const f = importInput.files[0]; importInput.value = "";
    if (!f) return;
    if (f.size > 60 * 1024 * 1024) { toast("This backup is too large to import.", { kind: "error" }); return; }
    try { const p = parseBackup(await f.text()); await saveProject(p); toast(`Imported “${p.name}”.`, { kind: "success" }); draw(); }
    catch (err) { toast(err.message, { kind: "error", timeout: 8000 }); }
  });
  root.append(pageHeader({ eyebrow: "Saved on this device", title: "Order history",
    intro: "Projects are stored in this browser only. They are not synced or backed up by RosterStitch, and clearing browser data removes them.",
    actions: [button("Import backup", { icon: "upload", onClick: () => importInput.click() }), importInput] }));
  let projects;
  try { projects = await listProjects(); } catch (err) { root.append(notice(`Saved projects are unavailable: ${err.message}`, "warn")); return; }
  if (!projects.length) {
    root.append(emptyState({ iconName: "history", title: "No saved orders", text: "After comparing two rosters, choose Save project. Each save can keep a new revision of the order.",
      actions: [button("Compare rosters", { kind: "primary", href: "#/compare?new=1" })] }));
    return;
  }
  const groups = [["Your orders", projects.filter((p) => !p.sample)], ["Sample projects", projects.filter((p) => p.sample)]];
  for (const [label, list] of groups) {
    if (!list.length) continue;
    root.append(el("h2", { className: "group-title" }, label));
    for (const p of list) root.append(projectCard(p));
  }
}

function projectCard(p) {
  const card = el("article", { className: "project", "aria-labelledby": `pj-${p.id}` });
  const revs = [...p.revisions].reverse();
  card.append(el("header", { className: "project__head" },
    el("div", {}, el("h3", { id: `pj-${p.id}` }, p.name, p.sample ? el("span", { className: "tag tag--steel" }, "Sample") : null),
      el("p", { className: "muted" }, [p.orderNumber && `Order ${p.orderNumber}`, p.customer, `Created ${formatDateTime(p.createdAt)}`, `Updated ${formatDateTime(p.updatedAt)}`].filter(Boolean).join(" · "))),
    el("div", { className: "project__actions" },
      button("Open latest", { kind: "primary", onClick: () => open(p, p.currentRevisionId) }),
      button("Rename", { onClick: () => rename(p) }), button("Duplicate", { onClick: async () => { await duplicateProject(p); toast("Project duplicated.", { kind: "success" }); draw(); } }),
      button("Download backup", { icon: "download", onClick: () => download(safeFileName(`${p.name} backup`, "rosterstitch.json"), backupJson(p), "application/json") }),
      button("Delete", { icon: "trash", onClick: () => remove(p) }))));
  const t = el("table", { className: "list-table" },
    el("caption", { className: "sr-only" }, `Revisions of ${p.name}`),
    el("thead", {}, el("tr", {}, ...["Revision", "Saved", "Files", "Result", "Review", ""].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, ...revs.map((r) => {
      const s = r.summary;
      return el("tr", { className: r.id === p.currentRevisionId ? "is-current" : "" },
        el("th", { scope: "row" }, r.label || "Revision", r.datasetHash ? el("span", { className: "rtable__sub mono" }, shortHash(r.datasetHash)) : null),
        el("td", { "data-label": "Saved" }, formatDateTime(r.savedAt)),
        el("td", { "data-label": "Files" }, el("span", { className: "rtable__sub" }, `${r.original?.fileName || "—"} → ${r.updated?.fileName || "—"}`)),
        el("td", { "data-label": "Result" }, s ? `${plural(s.fieldChanges, "field change")}, +${s.added} / −${s.removed}${s.critical ? `, ${s.critical} critical` : ""}` : "—"),
        el("td", { "data-label": "Review" }, s ? (s.open ? el("span", { className: "status status--review" }, `${s.open} open`) : el("span", { className: "status status--ok" }, "Reviewed")) : "—"),
        el("td", {}, button("Restore", { onClick: () => open(p, r.id) })));
    })));
  card.append(el("div", { className: "table-scroll", tabIndex: 0, role: "region", "aria-label": `Revisions of ${p.name}` }, t));
  if (p.revisions.length >= 2) card.append(el("div", { className: "project__foot" }, button("Compare two revisions", { icon: "columns", onClick: () => pickRevisions(p) })));
  if (p.reviews?.length) card.append(el("p", { className: "muted project__reviews" }, icon("approve"), `${plural(p.reviews.length, "customer review package")} · ${p.reviews.reduce((n, r) => n + (r.responses?.length || 0), 0)} responses recorded`));
  return card;
}

async function open(p, revId) {
  if (state.ws.dirty && state.ws.result && !state.ws.projectId && !state.ws.sample) {
    const ok = await confirmDialog({ title: "Replace the unsaved comparison?", message: "The comparison open in this tab has not been saved. Opening a project replaces it.", confirmLabel: "Open project" });
    if (!ok) return;
  }
  try {
    const { discarded } = await openRevision(p, revId);
    if (discarded) toast(`${discarded} saved decisions no longer matched this data and were not applied.`, { kind: "warn" });
    p.currentRevisionId = revId; await saveProject(p);
    nav("compare");
  } catch (err) { if (err.code !== "cancelled") toast(err.message || "The project could not be opened.", { kind: "error" }); }
}

async function rename(p) {
  const v = await formDialog({ title: "Rename project", fields: [{ name: "name", label: "Order name", value: p.name, required: true, maxlength: 160 }, { name: "orderNumber", label: "Order number", value: p.orderNumber || "", maxlength: 80 }, { name: "customer", label: "Team or customer", value: p.customer || "", maxlength: 160 }] });
  if (!v) return;
  Object.assign(p, v);
  await saveProject(p);
  if (state.ws.projectId === p.id) Object.assign(state.ws, v);
  draw();
}

async function remove(p) {
  const ok = await confirmDialog({ title: `Delete “${p.name}”?`, message: `This permanently removes the project, its ${plural(p.revisions.length, "revision")}, review decisions, notes and packing progress from this browser. It cannot be undone. Download a backup first if you may need it.`, confirmLabel: "Delete project", danger: true });
  if (!ok) return;
  await deleteProject(p.id);
  if (state.ws.projectId === p.id) resetWorkspace();
  toast("Project deleted from this device.", { kind: "success" });
  draw();
}

function pickRevisions(p) {
  contentDialog({ title: "Compare two revisions", wide: false, render: (body, close) => {
    const opts = (sel) => p.revisions.map((r, i) => el("option", { value: r.id, selected: i === sel }, `${r.label} · ${formatDateTime(r.savedAt)}`));
    const a = el("select", { className: "input", id: "rev-a" }, ...opts(p.revisions.length - 2));
    const b = el("select", { className: "input", id: "rev-b" }, ...opts(p.revisions.length - 1));
    const err = el("p", { className: "field__error", hidden: true });
    body.append(el("p", {}, "Each revision’s updated roster is compared: the earlier one as “original”, the later one as “updated”. The result opens as a new, unsaved comparison."),
      el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "rev-a" }, "Earlier revision"), a),
      el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "rev-b" }, "Later revision"), b), err,
      el("div", { className: "dialog__foot dialog__foot--inline" }, button("Cancel", { onClick: () => close() }), button("Compare", { kind: "primary", onClick: async () => {
        if (a.value === b.value) { err.hidden = false; err.textContent = "Choose two different revisions."; return; }
        close();
        try { await compareRevisions(p, a.value, b.value); nav("compare"); } catch (e) { if (e.code !== "cancelled") toast(e.message, { kind: "error" }); }
      } })));
  } });
}
