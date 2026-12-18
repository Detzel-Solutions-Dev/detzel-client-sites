/**
 * Settings. Every control here changes behavior somewhere in the app.
 */
import { el, icon, clear, fmtBytes } from "../dom.js";
import { state } from "../../state.js";
import { pageHeader, button, notice } from "../components.js";
import { saveSettings, DEFAULT_SETTINGS, REPORT_FIELDS, loadPresets, savePresets, clearLocalPreferences, loadSettings } from "../../features/settings.js";
import { rulesEditor } from "./rules-editor.js";
import { deleteDatabase, storageEstimate } from "../../storage/database.js";
import { listProjects } from "../../storage/projects.js";
import { confirmDialog } from "../dialogs.js";
import { toast } from "../notifications.js";
import { resetWorkspace, clearDraft } from "../../workspace.js";
import { formatDateTime } from "../../core/export-format.js";

let root;
export async function render(host) { root = host; await draw(); }

async function draw() {
  clear(root);
  const s = state.settings;
  const save = (msg) => { saveSettings(s); if (msg) toast(msg, { kind: "success", timeout: 2000 }); };
  root.append(pageHeader({ eyebrow: "Preferences", title: "Settings", intro: "Stored in this browser on this device. Changes apply to the next comparison, inspection or report." }));

  // Company & reports
  const sec1 = section("Company and reports");
  sec1.append(textField("companyName", "Company display name", "Shown on reports, packing slips and review packages.", s, save, 120),
    textField("reportTitle", "Default report title", null, s, save, 120));
  const logoInput = el("input", { type: "file", id: "set-logo", accept: "image/png,image/jpeg", className: "input" });
  const logoPrev = el("div", { className: "logo-prev" });
  const drawLogo = () => { clear(logoPrev); if (s.reportLogo) logoPrev.append(el("img", { src: s.reportLogo, alt: "Report logo preview" }), button("Remove logo", { icon: "trash", onClick: () => { s.reportLogo = ""; save("Logo removed."); drawLogo(); } })); };
  logoInput.addEventListener("change", () => {
    const f = logoInput.files[0];
    if (!f) return;
    if (!/^image\/(png|jpeg)$/.test(f.type)) { toast("Use a PNG or JPEG image.", { kind: "error" }); return; }
    if (f.size > 300 * 1024) { toast("Use an image smaller than 300 KB.", { kind: "error" }); return; }
    const reader = new FileReader();
    reader.onload = () => { s.reportLogo = String(reader.result); save("Report logo saved."); drawLogo(); };
    reader.readAsDataURL(f);
  });
  drawLogo();
  sec1.append(el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "set-logo" }, "Report logo (optional)"), el("p", { className: "field__hint" }, "PNG or JPEG under 300 KB. Replaces the RosterStitch logo on PDF and printed reports."), logoInput, logoPrev));
  sec1.append(el("div", { className: "rules__grid" },
    selectField("exportFormat", "Preferred export format", [["pdf", "PDF"], ["xlsx", "Excel"], ["csv", "CSV"]], s, save, "Offered first on the Reports page."),
    selectField("paperSize", "Default paper size", [["letter", "US Letter"], ["a4", "A4"]], s, save)));
  sec1.append(el("fieldset", { className: "group-fields" }, el("legend", {}, "Default report fields"),
    ...REPORT_FIELDS.map((f) => { const id = `set-rf-${f.key}`; const cb = el("input", { type: "checkbox", id, checked: s.reportFields[f.key] !== false }); cb.addEventListener("change", () => { s.reportFields[f.key] = cb.checked; save(); }); return el("label", { className: "check", htmlFor: id }, cb, el("span", {}, f.label)); })));
  const so = el("textarea", { className: "input", id: "set-sizes", rows: 2, value: s.sizeOrder });
  so.addEventListener("change", () => { s.sizeOrder = so.value; save("Size order saved."); });
  sec1.append(el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "set-sizes" }, "Preferred size order"), el("p", { className: "field__hint" }, "Comma-separated, smallest first. Used to sort production summaries. Unlisted sizes appear after."), so));
  root.append(sec1);

  // Comparison rules
  const sec2 = section("Comparison rules");
  sec2.append(checkField("numericJerseyNumbers", "Treat “07” and “7” as the same jersey number", "Off by default: a leading zero usually means a different printed number.", s.compare, save),
    checkField("caseSensitive", "Report capitalization changes in names and text (“smith” → “Smith”)", "Sizes, colors and products always ignore capitalization.", s.compare, save),
    checkField("whitespaceSensitive", "Report spacing-only changes (extra or trailing spaces)", null, s.compare, save));
  root.append(sec2);

  const sec3 = section("Inspection and duplicate rules");
  sec3.append(el("p", { className: "muted" }, "Applied to both rosters in every comparison and to single-roster inspections."), rulesEditor(s.rules, null, () => save()));
  root.append(sec3);

  // Mappings
  const sec4 = section("Saved column mappings");
  const presets = loadPresets();
  if (!presets.length) sec4.append(el("p", { className: "muted" }, "None yet. Use “Save mapping” while checking columns."));
  else sec4.append(el("ul", { className: "preset-list" }, ...presets.map((p, i) => el("li", {}, el("span", {}, el("strong", {}, p.name), el("span", { className: "muted" }, ` · ${Object.keys(p.columns).length} columns · ${formatDateTime(p.savedAt)}`)),
    button("Delete", { icon: "trash", onClick: () => { presets.splice(i, 1); savePresets(presets); draw(); } })))));
  root.append(sec4);

  // Storage & motion
  const sec5 = section("Storage and accessibility");
  sec5.append(checkField("rememberDraft", "Remember my unsaved comparison in this browser between visits", "Off by default, so roster data is not kept unless you save a project. When on, the last unsaved comparison is stored on this device until you clear it.", s, async () => { save(); if (!s.rememberDraft) await clearDraft(); }),
    checkField("reduceMotion", "Reduce motion", "Turns off animations in the app and on the website in this browser. Your system setting is also respected.", s, () => save()));
  const est = await storageEstimate();
  let count = 0;
  try { count = (await listProjects()).length; } catch { /* unavailable */ }
  sec5.append(el("p", { className: "muted" }, `${count} saved project(s) on this device${est?.usage ? ` · about ${fmtBytes(est.usage)} used by this site` : ""}. Browser storage belongs to this browser only and can be lost if site data is cleared.`));
  sec5.append(el("div", { className: "danger-zone" }, el("div", {}, el("h3", {}, "Delete all saved data"), el("p", { className: "muted" }, "Removes every saved project, revision, review decision, note, packing progress, customer review record, saved mapping and preference from this browser.")),
    button("Delete all saved data", { icon: "trash", kind: "danger", onClick: async () => {
      const ok = await confirmDialog({ title: "Delete all saved RosterStitch data?", message: `This permanently deletes ${count} project(s) and all preferences stored in this browser. It cannot be undone.`, confirmLabel: "Delete everything", danger: true });
      if (!ok) return;
      await deleteDatabase();
      clearLocalPreferences();
      state.settings = loadSettings();
      state.sessionReviews = [];
      resetWorkspace();
      toast("All saved RosterStitch data was deleted from this browser.", { kind: "success" });
      draw();
    } })));
  sec5.append(button("Restore default settings", { icon: "undo", onClick: async () => { if (await confirmDialog({ title: "Restore default settings?", message: "Projects and saved mappings are kept.", confirmLabel: "Restore defaults" })) { state.settings = structuredClone(DEFAULT_SETTINGS); saveSettings(state.settings); draw(); } } }));
  root.append(sec5);
  void icon; void notice;
}

function section(title) {
  const id = `set-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return el("section", { className: "panel settings-sec", "aria-labelledby": id }, el("h2", { id }, title));
}
function textField(key, label, hint, obj, save, max) {
  const id = `set-${key}`;
  const i = el("input", { className: "input", id, value: obj[key] || "", maxLength: max });
  i.addEventListener("change", () => { obj[key] = i.value.trim(); save("Saved."); });
  return el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: id }, label), hint ? el("p", { className: "field__hint" }, hint) : null, i);
}
function selectField(key, label, options, obj, save, hint) {
  const id = `set-${key}`;
  const s = el("select", { className: "input", id }, ...options.map(([v, t]) => el("option", { value: v, selected: obj[key] === v }, t)));
  s.addEventListener("change", () => { obj[key] = s.value; save("Saved."); });
  return el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: id }, label), hint ? el("p", { className: "field__hint" }, hint) : null, s);
}
function checkField(key, label, hint, obj, save) {
  const id = `set-${key}`;
  const cb = el("input", { type: "checkbox", id, checked: !!obj[key] });
  cb.addEventListener("change", () => { obj[key] = cb.checked; save("Saved."); });
  return el("div", { className: "check-field" }, el("label", { className: "check", htmlFor: id }, cb, el("span", {}, label)), hint ? el("p", { className: "field__hint" }, hint) : null);
}
