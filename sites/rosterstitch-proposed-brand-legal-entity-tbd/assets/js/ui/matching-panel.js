/**
 * Matching panel: resolve ambiguous groups, accept or reject suggested matches, pair any
 * removed record with any added record by hand, and undo manual matching steps.
 * Every action re-runs the comparison so totals always come from the engine.
 */
import { el, icon, clear, plural } from "./dom.js";
import { identityName } from "../core/records.js";

const describe = (r) => [identityName(r.values) || r.displayName, r.values.number && `#${r.values.number.trim()}`, r.values.product, r.values.jerseySize && `size ${r.values.jerseySize.trim()}`, r.values.team].filter(Boolean).join(" · ");

/**
 * @param {{result:any, overrides:any, canUndo:boolean, onAction:(kind:string, pair:[string,string]|[string,string][])=>Promise<void>, onUndo:()=>Promise<void>}} o
 */
export function matchingPanel(o) {
  const root = el("div", { className: "matching" });
  const res = o.result;
  const removed = res.items.filter((i) => i.type === "removed").map((i) => i.original);
  const added = res.items.filter((i) => i.type === "added").map((i) => i.updated);
  const manual = res.items.filter((i) => i.method === "manual");

  root.append(el("div", { className: "matching__intro" },
    el("p", {}, "RosterStitch never merges players it is unsure about. Decide here, and the comparison is recalculated straight away."),
    el("button", { type: "button", className: "btn btn--ghost btn--sm", disabled: !o.canUndo, on: { click: () => o.onUndo() } }, icon("undo"), el("span", {}, "Undo last match change"))));

  // Ambiguous groups
  const amb = el("section", { className: "match-block", "aria-labelledby": "amb-title" }, el("h3", { id: "amb-title" }, `Multiple possible records (${res.ambiguous.length})`));
  if (!res.ambiguous.length) amb.append(el("p", { className: "muted" }, "None. Every player with a shared name could be told apart."));
  res.ambiguous.forEach((g, gi) => {
    const form = el("form", { className: "amb-group" }, el("p", { className: "amb-group__reason" }, icon("alert"), el("span", {}, g.reason)));
    const selects = [];
    g.originals.forEach((orig, i) => {
      const id = `amb-${gi}-${i}`;
      const sel = el("select", { className: "input input--sm", id }, el("option", { value: "" }, "No match (removed)"), ...g.updated.map((u) => el("option", { value: u.id }, `Updated row ${u.row}: ${describe(u)}`)));
      selects.push([orig, sel]);
      form.append(el("div", { className: "amb-row" }, el("label", { htmlFor: id }, el("strong", {}, `Original row ${orig.row}`), el("span", {}, describe(orig))), sel));
    });
    const err = el("p", { className: "field__error", hidden: true });
    form.append(err, el("button", { type: "submit", className: "btn btn--primary btn--sm" }, el("span", {}, "Apply these matches")));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const pairs = selects.filter(([, s]) => s.value).map(([orig, s]) => [orig.id, s.value]);
      const used = pairs.map((p) => p[1]);
      if (new Set(used).size !== used.length) { err.hidden = false; err.textContent = "Each updated record can only be matched once."; return; }
      o.onAction("pairs", pairs);
    });
    amb.append(form);
  });
  root.append(amb);

  // Suggestions
  const sug = el("section", { className: "match-block", "aria-labelledby": "sug-title" }, el("h3", { id: "sug-title" }, `Suggested matches (${res.suggestions.length})`));
  if (!res.suggestions.length) sug.append(el("p", { className: "muted" }, "No possible spelling corrections or team moves were found."));
  const ul = el("ul", { className: "sug-list" });
  for (const s of res.suggestions) {
    ul.append(el("li", {},
      el("div", { className: "sug-pair" }, el("span", {}, el("small", {}, `Original row ${s.original.row}`), describe(s.original)), icon("arrow"), el("span", {}, el("small", {}, `Updated row ${s.updated.row}`), describe(s.updated))),
      el("p", { className: "muted" }, s.reason),
      el("div", { className: "sug-actions" },
        el("button", { type: "button", className: "btn btn--primary btn--sm", on: { click: () => o.onAction("pair", [s.original.id, s.updated.id]) } }, el("span", {}, "Same player")),
        el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: () => o.onAction("reject", [s.original.id, s.updated.id]) } }, el("span", {}, "Different players")))));
  }
  sug.append(ul);
  root.append(sug);

  // Manual pairing
  const man = el("section", { className: "match-block", "aria-labelledby": "man-title" }, el("h3", { id: "man-title" }, "Pair records by hand"));
  if (!removed.length || !added.length) {
    man.append(el("p", { className: "muted" }, removed.length || added.length ? `There are ${plural(removed.length, "removed record")} and ${plural(added.length, "added record")}; pairing needs at least one of each.` : "There are no unmatched records."));
  } else {
    const so = el("select", { className: "input input--sm", id: "man-o" }, ...removed.map((r) => el("option", { value: r.id }, `Row ${r.row}: ${describe(r)}`)));
    const su = el("select", { className: "input input--sm", id: "man-u" }, ...added.map((r) => el("option", { value: r.id }, `Row ${r.row}: ${describe(r)}`)));
    man.append(el("p", { className: "muted" }, "Use this when the same player appears under a different name or team and no suggestion was made."),
      el("div", { className: "man-grid" },
        el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "man-o" }, "Removed record (original)"), so),
        el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "man-u" }, "Added record (updated)"), su),
        el("button", { type: "button", className: "btn btn--primary btn--sm", on: { click: () => o.onAction("pair", [so.value, su.value]) } }, el("span", {}, "Pair these records"))));
  }
  root.append(man);

  // Manual matches list
  const list = el("section", { className: "match-block", "aria-labelledby": "mm-title" }, el("h3", { id: "mm-title" }, `Your manual matches (${manual.length})`));
  if (!manual.length) list.append(el("p", { className: "muted" }, "None yet. Automatic matches can be separated from a row’s details in the Changes tab."));
  for (const m of manual) list.append(el("div", { className: "mm-row" }, el("span", {}, `${describe(m.original)}  →  ${describe(m.updated)}`),
    el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: () => o.onAction("separate", [m.original.id, m.updated.id]) } }, icon("swap"), el("span", {}, "Separate"))));
  root.append(list);
  void clear;
  return root;
}
