/**
 * Minimal IndexedDB wrapper. Database "rosterstitch", store "projects" (keyPath id) and
 * store "kv" for small records such as an opt-in draft.
 * Everything stays in this browser profile on this device.
 */
const DB_NAME = "rosterstitch";
const VERSION = 1;
let dbPromise = null;

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in self)) { reject(new Error("This browser does not support local saving.")); return; }
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("projects")) {
        const s = db.createObjectStore("projects", { keyPath: "id" });
        s.createIndex("updatedAt", "updatedAt");
      }
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error("Local storage is not available."));
    req.onblocked = () => reject(new Error("Close other RosterStitch tabs and try again."));
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error || new Error("Saving failed."));
    t.onabort = () => reject(t.error || new Error(t.error?.name === "QuotaExceededError" ? "This browser is out of storage space for RosterStitch." : "Saving was interrupted."));
  }));
}

const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const db = {
  get: (store, key) => tx(store, "readonly", (s) => reqP(s.get(key))),
  all: (store) => tx(store, "readonly", (s) => reqP(s.getAll())),
  put: (store, value, key) => tx(store, "readwrite", (s) => reqP(key === undefined ? s.put(value) : s.put(value, key))),
  delete: (store, key) => tx(store, "readwrite", (s) => reqP(s.delete(key))),
  clear: (store) => tx(store, "readwrite", (s) => reqP(s.clear()))
};

/** Remove the whole database (Settings → Delete all saved data). */
export function deleteDatabase() {
  return new Promise((resolve, reject) => {
    const close = dbPromise ? dbPromise.then((d) => d.close()).catch(() => {}) : Promise.resolve();
    dbPromise = null;
    close.then(() => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  });
}

export async function storageEstimate() {
  try { return await navigator.storage?.estimate?.(); } catch { return null; }
}
