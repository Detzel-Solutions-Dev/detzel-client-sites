/**
 * Homepage demo. Loads the fictional basketball sample files and runs them through the same
 * import → mapping → comparison engine used by the app. Nothing here is hard-coded: the
 * hero card, the change list and the walkthrough are all filled from the engine's output.
 */
import { importText } from "./core/importer.js";
import { autoMap, detectHeaderRow, headerLabels } from "./core/column-mapping.js";
import { compareRosters, sheetWidth } from "./core/comparison.js";
import { el, clear, plural } from "./ui/dom.js";

const SAMPLES = new URL("../samples/", import.meta.url);
const STATUS = {
  changed: ["status--changed", "Changed"], cleared: ["status--missing", "Missing"], added: ["status--added", "Added"],
  removed: ["status--removed", "Removed"], suggestion: ["status--review", "Review"], issue: ["status--critical", "Issue"]
};

async function load(name) {
  const res = await fetch(new URL(name, SAMPLES));
  if (!res.ok) throw new Error("sample missing");
  const imp = importText(await res.text(), name);
  const rows = imp.sheets[0].rows;
  const headerRow = detectHeaderRow(rows);
  const headers = headerLabels(rows[headerRow], sheetWidth(rows));
  return { rows, headerRow, headers, mapping: autoMap(headers).mapping, fileName: name };
}

const statusOf = (r) => r.category === "changed" ? (r.changeKind === "cleared" ? STATUS.cleared : STATUS.changed) : (STATUS[r.category] || STATUS.issue);
const chip = (r) => { const [cls, label] = statusOf(r); return el("span", { className: `status ${cls}` }, label); };
const shown = (v) => (String(v ?? "").trim() === "" ? "Missing" : String(v));

export async function initHomeDemo() {
  let O, U, res;
  try {
    [O, U] = await Promise.all([load("basketball-original.csv"), load("basketball-revised.csv")]);
    res = compareRosters(O, U);
  } catch {
    return; // keep the static fallback
  }
  const actionable = res.rows.filter((r) => r.category !== "unchanged");
  renderHero(res, actionable);
  renderProblem(res, actionable);
  renderWalk(O, U, res, actionable);
}

function renderHero(res, actionable) {
  const card = document.querySelector("[data-hero-card]");
  const tbody = document.querySelector("[data-hero-rows]");
  if (!card || !tbody) return;
  const pick = (name, field) => res.rows.find((r) => r.category === "changed" && r.name === name && r.field === field);
  const rows = [pick("Morgan Ellis", "number"), pick("Taylor Brooks", "jerseySize"), pick("Jordan Price", "shortsSize")].filter(Boolean);
  if (rows.length === 3) {
    clear(tbody);
    for (const r of rows) {
      const missing = String(r.to).trim() === "";
      tbody.append(el("tr", {},
        el("td", { className: "player" }, r.name, el("span", { className: "field-inline sr-only" }, r.fieldLabel)),
        el("td", {}, r.fieldLabel),
        el("td", {}, el("span", { className: "val val--old" }, shown(r.from))),
        el("td", {}, el("span", { className: "val val--new" + (missing ? " val--missing" : "") }, shown(r.to)))));
    }
  }
  const s = res.summary;
  setText("[data-hero-orig-count]", plural(s.originalRecords, "record"));
  setText("[data-hero-upd-count]", plural(s.updatedRecords, "record"));
  setText("[data-hero-count]", `Review all ${actionable.length} items`);
  setText("[data-hero-summary]", `${plural(s.fieldChanges, "field change")}, ${s.added} added, ${s.removed} removed, ${plural(s.suggestions, "possible match", "possible matches")}.`);
  // Animate original → updated once the card is visible.
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("reduce-motion");
  if (reduce) return;
  card.classList.add("is-animating");
  setTimeout(() => card.classList.add("is-live"), 900);
}

function renderProblem(res, actionable) {
  const list = document.querySelector("[data-problem-list]");
  if (!list) return;
  const pickRows = [
    ...res.rows.filter((r) => r.category === "changed" && r.field === "number"),
    ...res.rows.filter((r) => r.category === "changed" && r.field !== "number"),
    ...res.rows.filter((r) => r.category === "added")
  ].slice(0, 7);
  clear(list);
  for (const r of pickRows) {
    const swap = /Swapped/.test(r.explanation);
    const what = r.category === "added" ? "Added player" : swap ? "Swapped numbers" : r.fieldLabel;
    list.append(el("li", {}, el("span", { className: "who" }, r.name), el("span", { className: "what" }, what),
      el("span", { className: "delta" }, r.category === "added" ? el("b", {}, `#${r.number}`) : [shown(r.from), " → ", el("b", {}, shown(r.to))])));
  }
  setText("[data-problem-count]", `${actionable.length} items`);
}

function sheetTable(input, highlights = new Map(), addedRows = new Set()) {
  const table = el("table", { className: "sheet" });
  const headRow = input.rows[input.headerRow];
  table.append(el("thead", {}, el("tr", {}, el("th", { className: "rownum", scope: "col" }, el("span", { className: "sr-only" }, "Row")), ...input.headers.map((h, i) => el("th", { scope: "col" }, headRow[i] || h)))));
  const tbody = el("tbody");
  for (let r = input.headerRow + 1; r < input.rows.length; r++) {
    const cells = input.rows[r];
    const rowNo = r + 1;
    const tr = el("tr", {}, el("td", { className: "rownum" }, String(rowNo)));
    input.headers.forEach((_, c) => {
      const kind = highlights.get(`${rowNo}:${c}`) || (addedRows.has(rowNo) ? "hl" : "");
      tr.append(el("td", { className: kind }, cells[c] ?? ""));
    });
    tbody.append(tr);
  }
  table.append(tbody);
  return table;
}

function renderWalk(O, U, res, actionable) {
  const root = document.querySelector("[data-walk]");
  if (!root) return;
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panels = tabs.map((t) => document.getElementById(t.getAttribute("aria-controls")));
  const body = (n) => root.querySelector(`[data-walk-body="${n}"]`);

  // 1. Original file
  clear(body(1)).append(sheetTable(O));
  setText('[data-walk-meta="1"]', `${plural(res.summary.originalRecords, "row")} · ${O.headers.length} columns`);

  // 2. Revised file, with changed cells highlighted (columns located through the mapping).
  const hl = new Map();
  const colOf = (field) => U.mapping.indexOf(field === "__name" ? "name" : field);
  for (const r of res.rows) {
    if (r.category === "changed" && r.updatedRow) {
      const c = colOf(r.field);
      if (c >= 0) hl.set(`${r.updatedRow}:${c}`, r.changeKind === "cleared" ? "hl-missing" : "hl");
    }
  }
  const added = new Set(res.rows.filter((r) => r.category === "added").map((r) => r.updatedRow));
  clear(body(2)).append(sheetTable(U, hl, added));
  setText('[data-walk-meta="2"]', `${plural(res.summary.updatedRecords, "row")} · rows reordered`);

  // 3. Differences
  const list = el("ul", { className: "diff-list" });
  actionable.forEach((r, i) => {
    const li = el("li", {},
      el("span", { className: "who" }, r.name),
      el("span", { className: "what" }, r.category === "issue" ? "Roster check" : r.category === "suggestion" ? "Possible match" : r.fieldLabel),
      el("span", { className: "vals" }, r.category === "issue" ? el("span", {}, r.explanation)
        : r.category === "added" ? el("span", {}, r.to) : r.category === "removed" ? el("s", {}, r.from)
          : [el("s", {}, shown(r.from)), el("span", { className: "arrow", "aria-label": "changed to" }, "→"), el("span", {}, shown(r.to))]),
      chip(r));
    li.style.setProperty("--i", String(i));
    list.append(li);
  });
  clear(body(3)).append(list);
  setText('[data-walk-meta="3"]', `${actionable.length} items`);

  // 4. Report preview
  const s = res.summary;
  const crit = s.issues.critical;
  const changes = res.rows.filter((r) => r.category === "changed").slice(0, 8);
  const reportLogo = el("img", { src: new URL("../images/logo-primary.svg", import.meta.url).href, alt: "RosterStitch", width: 160, height: 23 });
  clear(body(4)).append(el("div", { className: "report-doc" },
    el("div", { className: "report-doc__top" }, reportLogo, el("div", { className: "report-doc__meta" }, "Harbor City Hawks 16U", el("br"), "Sample order 007", el("br"), new Date().toLocaleDateString())),
    el("h3", {}, "Roster comparison report"),
    el("div", { className: "stat-row" },
      stat(s.updatedRecords, "Revised records"), stat(s.fieldChanges, "Field changes"), stat(`${s.added}/${s.removed}`, "Added / removed"), stat(crit, crit === 1 ? "Critical issue" : "Critical issues")),
    el("table", {}, el("thead", {}, el("tr", {}, el("th", {}, "Player"), el("th", {}, "Field"), el("th", {}, "Original"), el("th", {}, "Updated"))),
      el("tbody", {}, ...changes.map((r) => el("tr", {}, el("td", {}, r.name), el("td", {}, r.fieldLabel), el("td", { className: "v" }, shown(r.from)), el("td", { className: "v" }, shown(r.to))))))));

  // Tabs: click, arrow keys, Home/End, and the "Next" buttons.
  const select = (i, focus) => {
    tabs.forEach((t, j) => {
      const on = i === j;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      panels[j].hidden = !on;
      panels[j].classList.toggle("is-entering", on);
    });
    if (focus) tabs[i].focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => select(i));
    t.addEventListener("keydown", (e) => {
      const k = e.key;
      let n = null;
      if (k === "ArrowRight" || k === "ArrowDown") n = (i + 1) % tabs.length;
      if (k === "ArrowLeft" || k === "ArrowUp") n = (i - 1 + tabs.length) % tabs.length;
      if (k === "Home") n = 0;
      if (k === "End") n = tabs.length - 1;
      if (n !== null) { e.preventDefault(); select(n, true); }
    });
  });
  root.querySelectorAll("[data-walk-next]").forEach((b) => b.addEventListener("click", () => {
    const n = Number(b.dataset.walkNext) - 1;
    select(n, true);
  }));
}

function stat(value, label) { return el("div", {}, el("b", {}, String(value)), el("span", {}, label)); }
function setText(sel, text) { const n = document.querySelector(sel); if (n) n.textContent = text; }
