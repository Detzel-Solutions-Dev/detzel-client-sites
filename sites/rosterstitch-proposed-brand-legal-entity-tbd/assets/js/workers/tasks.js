/**
 * Engine tasks shared by the Web Worker and the main-thread fallback.
 * The spreadsheet library is loaded only when a workbook is opened.
 */
import { importFile, importText } from "../core/importer.js";
import { compareRosters, inspectSingle } from "../core/comparison.js";
import { reconcile } from "../core/reconciliation.js";
import { datasetHash } from "../core/hash.js";

let XLSX = null;
async function loadXlsx() {
  if (!XLSX) XLSX = await import("../../vendor/xlsx.min.mjs");
  return XLSX;
}
const loadCodepages = () => import("../../vendor/cpexcel.full.mjs");

export async function runTask(type, payload, progress = () => {}) {
  switch (type) {
    case "import": {
      const bytes = new Uint8Array(payload.buffer);
      const isBook = (bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf);
      progress({ stage: "Reading file" });
      return importFile(bytes, payload.name, { XLSX: isBook ? await loadXlsx() : null, loadCodepages, limits: payload.limits });
    }
    case "paste":
      return importText(payload.text, "Pasted data", undefined, payload.delimiter || undefined);
    case "compare": {
      progress({ stage: "Matching players" });
      const result = compareRosters(payload.original, payload.updated, payload.config);
      progress({ stage: "Securing review state" });
      result.datasetHash = await datasetHash({ original: payload.original, updated: payload.updated, options: result.options });
      return result;
    }
    case "inspect": {
      const result = inspectSingle(payload.input, payload.config);
      result.datasetHash = await datasetHash({ original: null, updated: payload.input, options: result.options });
      return result;
    }
    case "reconcile":
      return reconcile(payload.approved, payload.vendor, payload.config);
    default:
      throw new Error(`Unknown task ${type}`);
  }
}
