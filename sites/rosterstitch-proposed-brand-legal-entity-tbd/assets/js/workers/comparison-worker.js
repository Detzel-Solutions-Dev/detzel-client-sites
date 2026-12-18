/**
 * Comparison worker: file parsing, comparison, inspection and reconciliation run here so the
 * page stays responsive with large rosters. Messages: {id, type, payload} → {id, ok, result|error}.
 * Nothing leaves this browser: the worker has no network code.
 */
import { runTask } from "./tasks.js";

self.addEventListener("message", async (e) => {
  const { id, type, payload } = e.data || {};
  try {
    const result = await runTask(type, payload, (progress) => self.postMessage({ id, progress }));
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: { code: err && err.code || "error", message: err && err.message ? err.message : "Something went wrong while reading the data." } });
  }
});
