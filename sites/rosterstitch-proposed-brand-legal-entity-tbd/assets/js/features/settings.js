/**
 * Preferences, stored in this browser's localStorage under "rs:settings".
 * Every setting listed here is used somewhere in the app.
 */
import { DEFAULT_RULES } from "../core/inspection.js";
import { DEFAULT_COMPARE_OPTIONS, DEFAULT_SIZE_ORDER } from "../core/normalization.js";

const KEY = "rs:settings";
const PRESETS_KEY = "rs:mappingPresets";

export const REPORT_FIELDS = [
  { key: "team", label: "Team" }, { key: "product", label: "Product" }, { key: "number", label: "Jersey number" },
  { key: "jerseySize", label: "Jersey size" }, { key: "shortsSize", label: "Shorts size" }, { key: "explanation", label: "Explanation" },
  { key: "rows", label: "Source row numbers" }, { key: "decision", label: "Review status" }, { key: "note", label: "Notes" }
];

export const DEFAULT_SETTINGS = Object.freeze({
  companyName: "",
  reportTitle: "Roster comparison report",
  reportLogo: "",              // data: URL of a small PNG/JPEG, shown on PDF and printed reports
  exportFormat: "pdf",         // preferred format offered first: pdf | xlsx | csv
  paperSize: "letter",         // letter | a4
  sizeOrder: DEFAULT_SIZE_ORDER.join(", "),
  compare: { ...DEFAULT_COMPARE_OPTIONS },
  rules: { ...DEFAULT_RULES },
  rememberDraft: false,        // keep the unsaved comparison in this browser between reloads
  reduceMotion: false,
  reportFields: Object.fromEntries(REPORT_FIELDS.map((f) => [f.key, true]))
});

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!raw || typeof raw !== "object") return structuredClone(DEFAULT_SETTINGS);
    return {
      ...structuredClone(DEFAULT_SETTINGS), ...raw,
      compare: { ...DEFAULT_COMPARE_OPTIONS, ...(raw.compare || {}) },
      rules: { ...DEFAULT_RULES, ...(raw.rules || {}) },
      reportFields: { ...DEFAULT_SETTINGS.reportFields, ...(raw.reportFields || {}) }
    };
  } catch { return structuredClone(DEFAULT_SETTINGS); }
}

export function saveSettings(s) {
  localStorage.setItem(KEY, JSON.stringify(s));
  document.documentElement.classList.toggle("reduce-motion", !!s.reduceMotion);
  try { localStorage.setItem("rs:reduceMotion", s.reduceMotion ? "1" : "0"); } catch { /* ignore */ }
}

export function sizeOrderList(s) {
  return String(s.sizeOrder || "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
}

export function loadPresets() {
  try { const p = JSON.parse(localStorage.getItem(PRESETS_KEY) || "[]"); return Array.isArray(p) ? p : []; } catch { return []; }
}
export function savePresets(list) { localStorage.setItem(PRESETS_KEY, JSON.stringify(list.slice(0, 50))); }

export function clearLocalPreferences() {
  for (const k of Object.keys(localStorage)) if (k.startsWith("rs:")) localStorage.removeItem(k);
  document.documentElement.classList.remove("reduce-motion");
}
