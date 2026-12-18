/**
 * Printable reports. The report model is rendered into a hidden print container and the
 * browser's print dialog is opened. print.css hides the app, repeats table headers on every
 * page and sets Letter or A4 through named pages.
 */
import { el, clear } from "../ui/dom.js";

const LOGO = new URL("../../images/logo-primary.svg", import.meta.url).href;

function header(settings) {
  return el("div", { className: "pr-head" },
    settings.reportLogo ? el("img", { src: settings.reportLogo, alt: settings.companyName || "Company logo", className: "pr-logo" }) : el("img", { src: LOGO, alt: "RosterStitch", className: "pr-logo" }),
    el("span", { className: "pr-company" }, settings.companyName || ""));
}

function reportNode(rep, settings) {
  const sec = el("section", { className: "pr-report" }, header(settings), el("h1", {}, rep.title), rep.subtitle ? el("p", { className: "pr-sub" }, rep.subtitle) : null);
  if (rep.meta?.length) sec.append(el("dl", { className: "pr-meta" }, ...rep.meta.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, String(v))))));
  if (rep.stats?.length) sec.append(el("div", { className: "pr-stats" }, ...rep.stats.map(([k, v]) => el("div", {}, el("b", {}, String(v)), el("span", {}, k)))));
  sec.append(el("table", { className: "pr-table" },
    el("thead", {}, el("tr", {}, ...rep.columns.map((c) => el("th", { className: c.numeric ? "num" : "" }, c.label)))),
    el("tbody", {}, ...rep.rows.map((r) => el("tr", { className: r.__total ? "total" : "" }, ...rep.columns.map((c) => el("td", { className: `${c.mono ? "mono" : ""} ${c.numeric ? "num" : ""}` }, String(r[c.key] ?? ""))))))));
  if (!rep.rows.length) sec.append(el("p", { className: "pr-empty" }, "No rows."));
  for (const n of rep.notes || []) sec.append(el("p", { className: "pr-note" }, n));
  sec.append(el("p", { className: "pr-foot" }, `Printed ${new Date().toLocaleString()} with RosterStitch. Lists differences to support review; it does not approve orders.`));
  return sec;
}

function slipNode(s, settings, orderNumber) {
  return el("section", { className: "pr-slip" }, header(settings),
    el("div", { className: "pr-slip__top" }, el("h1", {}, s.title), s.number ? el("span", { className: "pr-slip__num" }, `#${s.number}`) : null),
    el("p", { className: "pr-sub" }, [s.team, s.orderId && `Order ${s.orderId}`, orderNumber && `Customer order ${orderNumber}`].filter(Boolean).join(" · ")),
    el("table", { className: "pr-table" },
      el("thead", {}, el("tr", {}, ...["Packed", "Garment", "Size", "Shorts", "Color", "Qty", "Name on garment", "Instructions"].map((h) => el("th", {}, h)))),
      el("tbody", {}, ...s.lines.map((l) => el("tr", {}, el("td", { className: "pr-box" }, "☐"), el("td", {}, l.garment), el("td", { className: "mono" }, l.jerseySize), el("td", { className: "mono" }, l.shortsSize),
        el("td", {}, l.color), el("td", { className: "num" }, l.quantity === null ? l.quantityRaw || "?" : String(l.quantity)), el("td", {}, l.printName), el("td", {}, l.notes))))),
    el("p", { className: "pr-sign" }, "Packed by ____________________   Checked by ____________________   Date __________"));
}

export function printReports(reports, settings) { printNodes(reports.map((r) => reportNode(r, settings)), settings); }
export function printSlips(slips, settings, orderNumber) { printNodes(slips.map((s) => slipNode(s, settings, orderNumber)), settings); }

function printNodes(nodes, settings) {
  const root = document.querySelector("[data-print-root]");
  clear(root);
  root.className = `print-root paper-${settings.paperSize === "a4" ? "a4" : "letter"}`;
  root.append(...nodes);
  document.body.classList.add("is-printing");
  const done = () => { document.body.classList.remove("is-printing"); clear(root); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  // Let images (logo) load before the dialog opens.
  const imgs = [...root.querySelectorAll("img")].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))).filter(Boolean);
  Promise.race([Promise.all(imgs), new Promise((r) => setTimeout(r, 1500))]).then(() => window.print());
}
