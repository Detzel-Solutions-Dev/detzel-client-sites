/**
 * Review table for comparison rows and inspection findings.
 * Decisions are keyed by row key, so they survive filtering, sorting and paging.
 */
import { el, icon, clear, fmtInt, plural, cellText } from "./dom.js";
import { statusOf, setDecision, setNote, undo, resetReview, reviewProgress, DECISIONS } from "../core/review-state.js";
import { confirmDialog } from "./dialogs.js";
import { FIELD_BY_KEY } from "../core/column-mapping.js";
import { identityName } from "../core/records.js";

const decided = (st, r) => { const s = statusOf(st, r.key); return s === "confirmed" || s === "ignored"; };

export const TABLE_VIEWS = [
  { id: "all", label: "Everything to review", test: (r) => r.category !== "unchanged" },
  { id: "changed", label: "Modified", test: (r) => r.category === "changed" },
  { id: "added", label: "Added", test: (r) => r.category === "added" },
  { id: "removed", label: "Removed", test: (r) => r.category === "removed" },
  { id: "missing", label: "Missing information", test: (r) => (r.category === "changed" && r.changeKind === "cleared") || (r.category === "issue" && /^(missing|quantity-blank)/.test(r.rule || "")) },
  { id: "duplicates", label: "Duplicates", test: (r) => r.category === "issue" && /duplicate|identical/.test(r.rule || "") },
  { id: "spelling", label: "Possible spelling changes", test: (r) => r.category === "suggestion" || (r.category === "issue" && r.rule === "similar-names") },
  { id: "review", label: "Needs review", test: (r, st) => r.category !== "unchanged" && (r.severity === "critical" || r.severity === "review") && !decided(st, r) },
  { id: "confirmed", label: "Confirmed", test: (r, st) => statusOf(st, r.key) === "confirmed" },
  { id: "unchanged", label: "Unchanged", test: (r) => r.category === "unchanged" }
];

const CATEGORY = {
  changed: ["status--changed", "Changed"], added: ["status--added", "Added"], removed: ["status--removed", "Removed"],
  ambiguous: ["status--review", "Manual match needed"], suggestion: ["status--review", "Possible match"], issue: ["status--critical", "Roster issue"],
  unchanged: ["status--neutral", "Unchanged"]
};
const SEVERITY = { critical: ["status--critical", "Critical issue", "alert"], review: ["status--review", "Needs review", "flag"], info: ["status--info", "Informational", "info"] };
const DECISION_CLS = { confirmed: "status--confirmed", flagged: "status--review", ignored: "status--neutral" };
const PAGE = 50;

/**
 * @param {Object} o
 * @param {Object[]} o.rows         review rows
 * @param {Object}   o.review       review state (mutated by actions)
 * @param {Object}   [o.result]     comparison result, for detail panels
 * @param {Function} o.onChange     called after any decision change
 * @param {Function} [o.onMatch]    (action, row) for suggestion / ambiguous / separate actions
 * @param {string}   [o.initialView]
 * @param {boolean}  [o.inspection] single-roster mode (no original column)
 */
export function reviewTable(o) {
  const st = { view: o.initialView || "all", q: "", team: "", garment: "", size: "", type: "", decision: "", sort: "default", dir: 1, page: 0, selected: new Set(), open: new Set() };
  const root = el("div", { className: "review" });
  const live = el("p", { className: "sr-only", role: "status", "aria-live": "polite" });
  const recById = new Map();
  if (o.result) for (const side of ["original", "updated"]) for (const r of o.result[side].records) recById.set(r.id, r);
  if (o.records) for (const r of o.records) recById.set(r.id, r);

  const uniq = (f) => [...new Set(o.rows.map(f).map((x) => String(x || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const teams = uniq((r) => r.team), garments = uniq((r) => r.product), sizes = uniq((r) => r.jerseySize), types = uniq((r) => r.fieldLabel);

  function filtered() {
    const view = TABLE_VIEWS.find((v) => v.id === st.view) || TABLE_VIEWS[0];
    const q = st.q.toLowerCase();
    let list = o.rows.filter((r) => view.test(r, o.review));
    if (q) list = list.filter((r) => [r.name, r.team, r.product, r.fieldLabel, r.from, r.to, r.number, r.explanation].some((x) => String(x || "").toLowerCase().includes(q)));
    if (st.team) list = list.filter((r) => String(r.team).trim() === st.team);
    if (st.garment) list = list.filter((r) => String(r.product).trim() === st.garment);
    if (st.size) list = list.filter((r) => String(r.jerseySize).trim() === st.size);
    if (st.type) list = list.filter((r) => String(r.fieldLabel).trim() === st.type);
    if (st.decision) list = list.filter((r) => (st.decision === "open" ? !statusOf(o.review, r.key) : statusOf(o.review, r.key) === st.decision));
    const sev = { critical: 0, review: 1, info: 2, none: 3 };
    const key = {
      default: (r) => 0,
      name: (r) => r.name.toLowerCase(),
      field: (r) => String(r.fieldLabel).toLowerCase(),
      severity: (r) => sev[r.severity] ?? 3,
      row: (r) => Number(String(r.updatedRow ?? r.originalRow ?? "").split(",")[0]) || 0,
      status: (r) => statusOf(o.review, r.key) || "~"
    }[st.sort];
    if (st.sort !== "default") list = [...list].sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * st.dir; });
    return list;
  }

  function counts() {
    return Object.fromEntries(TABLE_VIEWS.map((v) => [v.id, o.rows.filter((r) => v.test(r, o.review)).length]));
  }

  function render() {
    clear(root);
    const c = counts();
    const prog = reviewProgress(o.review, o.rows);
    // Progress
    root.append(el("div", { className: "review__progress" },
      el("div", { className: "progress", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(prog.percent), "aria-label": "Review progress" }, progressFill(prog.percent)),
      el("p", {}, el("strong", {}, `${fmtInt(prog.confirmed + prog.ignored)} of ${fmtInt(prog.total)} reviewed`),
        ` · ${prog.confirmed} confirmed · ${prog.flagged} flagged · ${prog.ignored} ignored · ${prog.open} open`)));
    // View tabs (select on small screens)
    const tabs = el("div", { className: "chip-tabs", role: "group", "aria-label": "Show" },
      ...TABLE_VIEWS.map((v) => el("button", { type: "button", className: "chip-tab", "aria-pressed": String(st.view === v.id), on: { click: () => { st.view = v.id; st.page = 0; st.selected.clear(); render(); announce(); } } },
        v.label, el("span", { className: "chip-tab__n" }, fmtInt(c[v.id])))));
    const viewSel = el("select", { className: "input input--sm chip-select", id: `${o.id}-view`, "aria-label": "Show" },
      ...TABLE_VIEWS.map((v) => el("option", { value: v.id, selected: st.view === v.id }, `${v.label} (${c[v.id]})`)));
    viewSel.addEventListener("change", () => { st.view = viewSel.value; st.page = 0; st.selected.clear(); render(); announce(); });
    root.append(tabs, viewSel);

    // Filters
    const search = el("input", { type: "search", className: "input input--sm", id: `${o.id}-q`, placeholder: "Search name, value or note", value: st.q });
    let t;
    search.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { st.q = search.value; st.page = 0; st.selected.clear(); renderBody(); announce(); }, 180); });
    const mk = (id, label, values, prop) => {
      if (values.length < 2 && !st[prop]) return null;
      const s = el("select", { className: "input input--sm", id: `${o.id}-${id}` }, el("option", { value: "" }, `All`), ...values.map((v) => el("option", { value: v, selected: st[prop] === v }, v)));
      s.addEventListener("change", () => { st[prop] = s.value; st.page = 0; st.selected.clear(); renderBody(); announce(); });
      return el("div", { className: "filter" }, el("label", { htmlFor: s.id }, label), s);
    };
    const decSel = el("select", { className: "input input--sm", id: `${o.id}-dec` },
      el("option", { value: "" }, "All"), el("option", { value: "open", selected: st.decision === "open" }, "Not reviewed"),
      ...Object.entries(DECISIONS).map(([k, v]) => el("option", { value: k, selected: st.decision === k }, v)));
    decSel.addEventListener("change", () => { st.decision = decSel.value; st.page = 0; st.selected.clear(); renderBody(); announce(); });
    root.append(el("div", { className: "filters" },
      el("div", { className: "filter filter--search" }, el("label", { htmlFor: search.id }, "Search"), el("div", { className: "search" }, icon("search"), search)),
      mk("team", "Team", teams, "team"), mk("garment", "Garment", garments, "garment"), mk("size", "Jersey size", sizes, "size"), mk("type", "Field / issue", types, "type"),
      el("div", { className: "filter" }, el("label", { htmlFor: decSel.id }, "Review status"), decSel)));

    root.append(el("div", { "data-body": "" }), live);
    renderBody();
  }

  function renderBody() {
    const host = root.querySelector("[data-body]");
    clear(host);
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / PAGE));
    st.page = Math.min(st.page, pages - 1);
    const pageRows = list.slice(st.page * PAGE, st.page * PAGE + PAGE);

    // Bulk bar
    const selCount = st.selected.size;
    const bulk = el("div", { className: "bulk" + (selCount ? " is-active" : "") },
      el("span", { className: "bulk__count" }, selCount ? `${selCount} selected` : "Select rows for bulk actions"),
      bulkBtn("Confirm", "check", "confirmed", !selCount), bulkBtn("Flag", "flag", "flagged", !selCount), bulkBtn("Ignore", "ignore", "ignored", !selCount), bulkBtn("Clear", "undo", null, !selCount),
      el("span", { className: "bulk__spacer" }),
      el("button", { type: "button", className: "btn btn--ghost btn--sm", disabled: !o.review.history.length, on: { click: () => { if (undo(o.review)) { o.onChange(); render(); live.textContent = "Last review action undone."; } } } }, icon("undo"), el("span", {}, "Undo")),
      el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: resetAll } }, el("span", {}, "Reset review")));
    host.append(bulk);

    if (!list.length) {
      host.append(el("div", { className: "empty-state empty-state--small" }, icon("check", "icon empty-state__icon"),
        el("p", { className: "empty-state__title" }, emptyText()), el("p", { className: "muted" }, "Try another view or clear the filters.")));
      return;
    }

    const allOnPage = pageRows.length && pageRows.every((r) => st.selected.has(r.key));
    const selectAll = el("input", { type: "checkbox", checked: allOnPage, "aria-label": "Select all rows on this page" });
    selectAll.addEventListener("change", () => { pageRows.forEach((r) => (selectAll.checked ? st.selected.add(r.key) : st.selected.delete(r.key))); renderBody(); });
    const th = (label, sortKey, cls = "") => {
      if (!sortKey) return el("th", { scope: "col", className: cls }, label);
      const active = st.sort === sortKey;
      const b = el("button", { type: "button", className: "sort-btn", on: { click: () => { st.dir = active ? -st.dir : 1; st.sort = sortKey; renderBody(); } } }, label, el("span", { "aria-hidden": "true", className: "sort-btn__arrow" }, active ? (st.dir > 0 ? "▲" : "▼") : ""));
      return el("th", { scope: "col", className: cls, "aria-sort": active ? (st.dir > 0 ? "ascending" : "descending") : "none" }, b);
    };
    const table = el("table", { className: "rtable" },
      el("caption", { className: "sr-only" }, `${TABLE_VIEWS.find((v) => v.id === st.view).label}: ${list.length} rows. Page ${st.page + 1} of ${pages}.`),
      el("thead", {}, el("tr", {},
        el("th", { scope: "col", className: "rtable__check" }, selectAll),
        th("Player / record", "name"), th("Field", "field"),
        o.inspection ? null : th("Original", null), th(o.inspection ? "Value" : "Updated", null),
        th("Status", "severity"), th("Rows", "row", "rtable__rows"), th("Review", "status"), el("th", { scope: "col" }, el("span", { className: "sr-only" }, "Details")))));
    const tbody = el("tbody");
    for (const r of pageRows) {
      tbody.append(rowEl(r));
      if (st.open.has(r.key)) tbody.append(detailRow(r));
    }
    table.append(tbody);
    host.append(el("div", { className: "table-scroll", tabIndex: 0, role: "region", "aria-label": "Review rows" }, table));
    // Pagination
    if (pages > 1) {
      const pg = el("nav", { className: "pager", "aria-label": "Pages" },
        el("button", { type: "button", className: "btn btn--ghost btn--sm", disabled: st.page === 0, on: { click: () => { st.page--; renderBody(); } } }, icon("arrow-left"), el("span", {}, "Previous")),
        el("span", { className: "pager__label" }, `Page ${st.page + 1} of ${pages} · ${plural(list.length, "row")}`),
        el("button", { type: "button", className: "btn btn--ghost btn--sm", disabled: st.page >= pages - 1, on: { click: () => { st.page++; renderBody(); } } }, el("span", {}, "Next"), icon("arrow")));
      host.append(pg);
    }
  }

  function emptyText() {
    return { review: "Nothing left to review in this view.", confirmed: "No confirmed rows yet.", unchanged: "No unchanged records." }[st.view] || "No rows match.";
  }

  function rowEl(r) {
    const status = statusOf(o.review, r.key);
    const note = o.review.decisions[r.key]?.note;
    const tr = el("tr", { className: `rtable__row is-${r.category}` + (status ? ` is-${status}` : "") });
    const cb = el("input", { type: "checkbox", checked: st.selected.has(r.key), "aria-label": `Select ${r.name} ${r.fieldLabel}` });
    cb.addEventListener("change", () => { cb.checked ? st.selected.add(r.key) : st.selected.delete(r.key); renderBody(); });
    const [ccls, clabel] = CATEGORY[r.category] || CATEGORY.issue;
    const sev = SEVERITY[r.severity];
    const sub = [r.team, r.product, r.number && `#${r.number}`].filter(Boolean).join(" · ");
    const fromCell = el("td", { className: "rtable__val rtable__val--from", "data-label": "Original" }, valueNode(r.from, r, "from"));
    const toCell = el("td", { className: "rtable__val rtable__val--to", "data-label": o.inspection ? "Value" : "Updated" }, r.category === "issue" ? el("span", { className: "rtable__expl" }, r.explanation) : valueNode(r.to, r, "to"));
    const actions = el("span", { className: "rtable__actions" });
    if (r.category === "suggestion" && o.onMatch) {
      actions.append(el("button", { type: "button", className: "btn btn--sm btn--primary", on: { click: () => o.onMatch("pair", r) } }, el("span", {}, "Same player")),
        el("button", { type: "button", className: "btn btn--sm btn--ghost", on: { click: () => o.onMatch("reject", r) } }, el("span", {}, "Different")));
    } else if (r.category === "ambiguous" && o.onMatch) {
      actions.append(el("button", { type: "button", className: "btn btn--sm btn--primary", on: { click: () => o.onMatch("resolve", r) } }, el("span", {}, "Choose matches")));
    } else if (r.category !== "unchanged") {
      actions.append(decisionBtn(r, "confirmed", "check", "Confirm"), decisionBtn(r, "flagged", "flag", "Flag"), decisionBtn(r, "ignored", "ignore", "Ignore"));
    }
    const expand = el("button", { type: "button", className: "icon-btn", "aria-expanded": String(st.open.has(r.key)), "aria-label": `Details for ${r.name}`, on: { click: () => { st.open.has(r.key) ? st.open.delete(r.key) : st.open.add(r.key); renderBody(); } } }, icon(note ? "note" : "chevron"));
    tr.append(...[
      el("td", { className: "rtable__check" }, cb),
      el("td", { className: "rtable__who", "data-label": "Player" }, el("strong", {}, r.name || "—"), sub ? el("span", { className: "rtable__sub" }, sub) : null,
        el("span", { className: "rtable__rowref mono" }, `Rows ${rowRef(r)}`)),
      el("td", { className: "rtable__field", "data-label": "Field" }, r.fieldLabel || "—"),
      o.inspection ? null : fromCell, toCell,
      el("td", { className: "rtable__status", "data-label": "Status" }, el("span", { className: `status ${ccls}` }, clabel), sev ? el("span", { className: `status ${sev[0]}` }, icon(sev[2]), sev[1]) : null),
      el("td", { className: "rtable__rows mono", "data-label": "Rows" }, rowRef(r)),
      el("td", { className: "rtable__decision", "data-label": "Review" }, status ? el("span", { className: `status ${DECISION_CLS[status]}` }, DECISIONS[status]) : el("span", { className: "muted" }, "Open"), actions),
      el("td", { className: "rtable__more" }, expand)].filter(Boolean));
    return tr;
  }

  function valueNode(v, r, side) {
    if (r.category === "added" && side === "from") return el("span", { className: "muted" }, "Not in original");
    if (r.category === "removed" && side === "to") return el("span", { className: "muted" }, "Not in updated");
    if (r.category === "unchanged" || (r.category === "issue" && side === "from")) return el("span", { className: "muted" }, "—");
    if (r.category === "changed" && side === "to" && String(v).trim() === "") return el("span", { className: "val-missing" }, icon("alert"), "Missing");
    return el("span", { className: "val" + (side === "to" && r.category === "changed" ? " val--to" : "") }, cellText(v));
  }

  function rowRef(r) {
    const parts = [];
    if (r.originalRow) parts.push(`O:${r.originalRow}`);
    if (r.updatedRow) parts.push(`${o.inspection ? "" : "U:"}${r.updatedRow}`);
    return parts.join(" ") || "—";
  }

  function decisionBtn(r, status, ic, label) {
    const on = statusOf(o.review, r.key) === status;
    return el("button", { type: "button", className: `dec-btn dec-btn--${status}`, "aria-pressed": String(on), title: label, "aria-label": `${label}: ${r.name} ${r.fieldLabel}`, on: { click: () => {
      setDecision(o.review, r.key, on ? null : status);
      o.onChange();
      renderBodyKeepFocus(r.key, status);
      live.textContent = on ? `${label} removed.` : `${DECISIONS[status]}.`;
    } } }, icon(ic), el("span", { className: "dec-btn__label" }, label));
  }

  function renderBodyKeepFocus(key, status) {
    renderBody();
    root.querySelector(`.rtable__row .dec-btn--${status}[aria-label*="${CSS.escape((o.rows.find((x) => x.key === key) || {}).name || "")}"]`)?.focus();
    updateProgress();
  }
  function updateProgress() {
    const prog = reviewProgress(o.review, o.rows);
    const bar = root.querySelector(".review__progress");
    if (!bar) return;
    bar.querySelector(".progress").setAttribute("aria-valuenow", String(prog.percent));
    bar.querySelector(".progress__fill").style.transform = `scaleX(${prog.percent / 100})`;
    bar.querySelector("p").textContent = "";
    bar.querySelector("p").append(el("strong", {}, `${fmtInt(prog.confirmed + prog.ignored)} of ${fmtInt(prog.total)} reviewed`), ` · ${prog.confirmed} confirmed · ${prog.flagged} flagged · ${prog.ignored} ignored · ${prog.open} open`);
    root.querySelectorAll(".chip-tab__n").forEach((n, i) => { n.textContent = fmtInt(o.rows.filter((r) => TABLE_VIEWS[i].test(r, o.review)).length); });
  }

  function detailRow(r) {
    const cols = o.inspection ? 8 : 9;
    const box = el("div", { className: "detail" });
    box.append(el("p", { className: "detail__expl" }, icon("info"), el("span", {}, r.explanation || "")));
    const [oid, uid] = idsFor(r);
    const a = oid && recById.get(oid), b = uid && recById.get(uid);
    if (a || b) box.append(recordCompare(a, b, r));
    if (r.category === "changed" || r.category === "unchanged") {
      if (o.onMatch && a && b) box.append(el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: () => o.onMatch("separate", r) } }, icon("swap"), el("span", {}, "These are different players — separate them")));
    }
    if (r.category !== "unchanged") {
      const id = `note-${r.key.replace(/[^a-z0-9]/gi, "")}`;
      const ta = el("textarea", { className: "input", id, rows: 2, maxLength: 2000, value: o.review.decisions[r.key]?.note || "", placeholder: "For example: confirmed with the coach by phone." });
      const save = el("button", { type: "button", className: "btn btn--sm btn--ghost", on: { click: () => { setNote(o.review, r.key, ta.value); o.onChange(); live.textContent = "Note saved."; renderBody(); } } }, icon("note"), el("span", {}, "Save note"));
      box.append(el("div", { className: "detail__note" }, el("label", { htmlFor: id, className: "field__label" }, "Internal note"), ta, save));
    }
    return el("tr", { className: "rtable__detail" }, el("td", { colSpan: cols }, box));
  }

  function idsFor(r) {
    if (r.category === "issue") return [null, null];
    const k = r.itemKey || r.key;
    let m;
    if ((m = /^m:([^:]+):([^:#]+)/.exec(k))) return [m[1], m[2]];
    if ((m = /^sug:([^:]+):(.+)$/.exec(k))) return [m[1], m[2]];
    if ((m = /^a:(.+)$/.exec(k))) return [null, m[1]];
    if ((m = /^r:(.+)$/.exec(k))) return [m[1], null];
    return [null, null];
  }

  function recordCompare(a, b, r) {
    const fields = new Set([...Object.keys(a?.values || {}), ...Object.keys(b?.values || {})]);
    const customs = new Set([...Object.keys(a?.custom || {}), ...Object.keys(b?.custom || {})]);
    const rowsOut = [];
    const label = (f) => FIELD_BY_KEY[f]?.label || f;
    rowsOut.push(["Player name", a ? identityName(a.values) : null, b ? identityName(b.values) : null]);
    for (const f of fields) if (!["name", "firstName", "lastName"].includes(f)) rowsOut.push([label(f), a ? a.values[f] : null, b ? b.values[f] : null]);
    for (const c of customs) rowsOut.push([c, a ? a.custom[c] : null, b ? b.custom[c] : null]);
    return el("table", { className: "side-by-side" },
      el("caption", { className: "sr-only" }, `Full record for ${r.name}`),
      el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Field"), o.inspection ? null : el("th", { scope: "col" }, `Original${a ? ` · row ${a.row}` : ""}`), el("th", { scope: "col" }, o.inspection ? `Row ${b?.row ?? ""}` : `Updated${b ? ` · row ${b.row}` : ""}`))),
      el("tbody", {}, ...rowsOut.map(([k, x, y]) => {
        const diff = !o.inspection && a && b && String(x ?? "").trim() !== String(y ?? "").trim();
        return el("tr", { className: diff ? "is-diff" : "" }, el("th", { scope: "row" }, k),
          o.inspection ? null : el("td", {}, x === null ? el("span", { className: "muted" }, "—") : cellText(x)),
          el("td", {}, y === null ? el("span", { className: "muted" }, "—") : cellText(y)));
      })));
  }

  function bulkBtn(label, ic, status, disabled) {
    return el("button", { type: "button", className: "btn btn--ghost btn--sm", disabled, on: { click: async () => {
      const keys = [...st.selected].filter((k) => { const row = o.rows.find((x) => x.key === k); return row && row.category !== "unchanged" && row.category !== "suggestion" && row.category !== "ambiguous"; });
      if (!keys.length) return;
      if (keys.length >= 10 || status === null) {
        const ok = await confirmDialog({ title: status ? `${label} ${keys.length} rows?` : `Clear ${keys.length} decisions?`, message: status ? `This marks ${plural(keys.length, "selected row")} as ${DECISIONS[status].toLowerCase()}. You can undo it.` : "This removes the review status from the selected rows. Notes are kept. You can undo it.", confirmLabel: status ? label : "Clear decisions" });
        if (!ok) return;
      }
      setDecision(o.review, keys, status);
      st.selected.clear();
      o.onChange();
      render();
      live.textContent = `${plural(keys.length, "row")} updated.`;
    } } }, icon(ic), el("span", {}, label));
  }

  async function resetAll() {
    const n = Object.keys(o.review.decisions).length;
    if (!n) return;
    const ok = await confirmDialog({ title: "Reset the whole review?", message: `This removes all ${n} decisions and notes for this comparison. It cannot be undone.`, confirmLabel: "Reset review", danger: true });
    if (!ok) return;
    resetReview(o.review);
    o.onChange();
    render();
    live.textContent = "Review reset.";
  }

  function announce() { live.textContent = `${filtered().length} rows shown.`; }

  render();
  return { node: root, refresh: render, setView: (v) => { st.view = v; st.page = 0; render(); } };
}

export function progressFill(pct) {
  const f = el("span", { className: "progress__fill" });
  f.style.transform = `scaleX(${pct / 100})`;
  return f;
}
