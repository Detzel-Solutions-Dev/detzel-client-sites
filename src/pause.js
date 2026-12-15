// BILLING PAUSE CHECK. The dashboard writes a KV key per domain when a site is paused:
//   host:<hostname>  →  {"status":"paused","since":"…","reason":"nonpayment"|"manual","client_id":123}
// No key = live. ONLY an exact, valid { "status": "paused" } pauses a site.
// Every failure (KV error, timeout, bad JSON, wrong shape, unknown host) means: serve the real site.

// Detzel's own sites are never paused, even if a key exists for them.
const PROTECTED = new Set([
  "detzelsolutions.com",
  "www.detzelsolutions.com",
  "dashboard.detzelsolutions.com",
  "leads.detzelsolutions.com",
  "sites.detzelsolutions.com"
]);

export const CHECK_TIMEOUT_MS = 150;

// Only client domains are checked. Preview, protected and local hosts never are.
export function isPausable(host, previewHost) {
  const h = String(host || "").toLowerCase();
  if (!h) return false;
  if (PROTECTED.has(h)) return false;
  if (h === String(previewHost || "sites.detzelsolutions.com").toLowerCase()) return false;
  if (h === "detzelsolutions.com" || h.endsWith(".detzelsolutions.com")) return false;
  if (h === "localhost" || h === "127.0.0.1") return false;
  return true;
}

// True only for a valid JSON object whose status is exactly "paused".
export function parsePause(raw) {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 4096) return false;
  let v;
  try { v = JSON.parse(raw); } catch { return false; }
  return !!v && typeof v === "object" && !Array.isArray(v) && v.status === "paused";
}

// Reads the pause record for this exact host. Any error or timeout returns false (serve the site).
export async function checkPause(env, host, { timeoutMs = CHECK_TIMEOUT_MS } = {}) {
  let timer;
  try {
    if (!env || !env.SITE_STATUS || typeof env.SITE_STATUS.get !== "function") return false;
    const raw = await Promise.race([
      env.SITE_STATUS.get(`host:${host}`),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), timeoutMs); })
    ]);
    return parsePause(raw);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
