/** Help: how comparisons work, limitations and sample downloads. */
import { el, icon } from "../dom.js";
import { pageHeader } from "../components.js";
import { SAMPLE_DOWNLOADS, SAMPLE_BASE } from "../../workspace.js";

export function render(root) {
  root.append(pageHeader({ eyebrow: "Help", title: "How RosterStitch works", intro: "Short answers for the shop floor. Everything runs in this browser; your files are not uploaded." }));
  const qa = [
    ["Which file is “original” and which is “updated”?", "Original is the version you approved or started production from. Updated is the newest file from the customer. If you mix them up, use Swap before comparing."],
    ["How are players matched?", "By player ID when both files have one; otherwise by the player’s name within the same team. Accents, capital letters, apostrophes and hyphens are ignored for matching, but a change in how a name is printed is still reported. Row order never matters. Jersey numbers are only used to tell apart two players with the same name."],
    ["What does “Possible match” mean?", "A removed player and an added player have similar names (or the same name on another team). RosterStitch never merges them on its own. Choose “Same player” or “Different” in the Changes or Matching tab."],
    ["What does “Manual match needed” mean?", "Several records share a name and could be paired in more than one way. Open the Matching tab and choose which records belong together."],
    ["Why is 07 different from 7?", "A leading zero is printed on the garment. RosterStitch keeps the value exactly as written. If your shop treats them as the same, turn on the setting in Settings. Note: if a file was saved by a spreadsheet program that already removed the zero, it cannot be recovered."],
    ["Are formulas calculated?", "No. Formulas and macros are never run. Cells show the value the spreadsheet saved; a formula without a saved value is treated as blank and you are told about it."],
    ["What do the statuses mean?", "Critical issue: very likely to cause a wrong garment (blank required value, duplicate number). Needs review: a person should look, including every change to a name, number, size or quantity. Informational: a change that may be intended, such as a color or notes edit. Confirmed, Flagged and Ignored are your own review decisions."],
    ["Does a clean result mean the order is correct?", "No. It means no differences were found in the fields that were compared. Check artwork, colors and anything not in the spreadsheet separately."],
    ["Where is my data kept?", "Only in this tab until you save a project. Saved projects live in this browser on this device. Delete them in Order history or Settings."],
    ["Keyboard use", "Every control works with Tab, Enter and Space. In tab lists use the arrow keys. Press Escape to close dialogs and menus."]
  ];
  root.append(el("div", { className: "help-list" }, ...qa.map(([q, a]) => el("details", { className: "faq__item" }, el("summary", {}, q, icon("chevron")), el("div", { className: "faq__answer" }, el("p", {}, a))))));
  root.append(el("section", { className: "panel", "aria-labelledby": "dl-title" }, el("h2", { id: "dl-title" }, "Sample files"),
    el("p", { className: "muted" }, "Fictional rosters you can open in your own spreadsheet program, edit and load back in."),
    el("ul", { className: "download-list" }, ...SAMPLE_DOWNLOADS.map((n) => el("li", {}, el("span", {}, n.replace(/-/g, " ")),
      el("a", { href: new URL(`${n}.csv`, SAMPLE_BASE).href, download: `${n}.csv` }, "CSV"),
      el("a", { href: new URL(`${n}.xlsx`, SAMPLE_BASE).href, download: `${n}.xlsx` }, "XLSX"))))));
  root.append(el("section", { className: "panel", "aria-labelledby": "lim-title" }, el("h2", { id: "lim-title" }, "Current limits"),
    el("ul", { className: "plain-list" },
      el("li", {}, "Files up to 25 MB and 50,000 rows per sheet."),
      el("li", {}, "Password-protected workbooks must be unlocked first."),
      el("li", {}, "Without an account: sample orders plus 3 comparisons of your own files. A free account gives a 30-day trial. No cloud saving or team sharing yet; saved projects stay on this device."),
      el("li", {}, "PDF reports use standard fonts; characters outside Western European alphabets are simplified in PDFs (Excel and CSV keep them exactly)."),
      el("li", {}, "Customer review responses are acknowledgements, not verified signatures."))),
    el("p", {}, "Questions or ideas? ", el("a", { href: "../contact/?interest=feedback" }, "Send us a message"), "."));
}
