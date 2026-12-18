/**
 * Talks to the comparison worker. One task at a time per call; `cancel()` terminates the
 * worker (the only reliable way to stop a running comparison) and starts a fresh one.
 * If module workers are unavailable, tasks run on the main thread instead.
 */
let worker = null;
let seq = 0;
const pending = new Map();
let fallback = false;

function startWorker() {
  try {
    worker = new Worker(new URL("./workers/comparison-worker.js", import.meta.url), { type: "module" });
    worker.addEventListener("message", (e) => {
      const { id, ok, result, error, progress } = e.data || {};
      const p = pending.get(id);
      if (!p) return;
      if (progress) { p.onProgress?.(progress); return; }
      pending.delete(id);
      ok ? p.resolve(result) : p.reject(Object.assign(new Error(error.message), { code: error.code }));
    });
    worker.addEventListener("error", (e) => {
      // A module worker that fails to load reports here; fall back to the main thread.
      e.preventDefault?.();
      fallback = true;
      for (const [id, p] of pending) { pending.delete(id); runLocal(p.type, p.payload, p.onProgress).then(p.resolve, p.reject); }
      worker?.terminate();
      worker = null;
    });
  } catch {
    fallback = true;
    worker = null;
  }
}

async function runLocal(type, payload, onProgress) {
  const { runTask } = await import("./workers/tasks.js");
  return runTask(type, payload, onProgress);
}

/**
 * @param {string} type
 * @param {any} payload
 * @param {{transfer?: Transferable[], onProgress?: Function}} [opts]
 */
export function run(type, payload, opts = {}) {
  if (!worker && !fallback) startWorker();
  if (fallback || !worker) return runLocal(type, payload, opts.onProgress);
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, type, payload, onProgress: opts.onProgress });
    worker.postMessage({ id, type, payload }, opts.transfer || []);
  });
}

/** Stop everything that is running. Pending promises reject with code "cancelled". */
export function cancel() {
  if (worker) { worker.terminate(); worker = null; }
  for (const [id, p] of pending) { pending.delete(id); p.reject(Object.assign(new Error("Cancelled."), { code: "cancelled" })); }
}

export function isBusy() { return pending.size > 0; }
