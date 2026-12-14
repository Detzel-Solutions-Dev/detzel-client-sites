import { describe, it, expect } from "vitest";
import worker from "../src/index.js";
import { isPausable, parsePause, checkPause, CHECK_TIMEOUT_MS } from "../src/pause.js";
import { pausedResponse, PAUSED_HTML } from "../src/pause-page.js";

// Fake KV that records what was asked for.
function kv(impl) {
  const calls = [];
  return {
    calls,
    get: async key => { calls.push(key); return impl(key); }
  };
}
const liveSite = () => new Response("<html>real site</html>", { status: 200, headers: { "Content-Type": "text/html" } });
function envWith(store, extra = {}) {
  return {
    SITE_STATUS: store,
    ASSETS: { fetch: async () => liveSite() },
    PREVIEW_HOST: "sites.detzelsolutions.com",
    ...extra
  };
}
const req = url => new Request(url);
const PAUSED = JSON.stringify({ status: "paused", since: "2026-12-14T12:00:00.000Z", reason: "nonpayment", client_id: 7 });

describe("which hosts are checked", () => {
  it.each([
    ["abarbtree.com", true],
    ["www.abarbtree.com", true],
    ["sites.detzelsolutions.com", false],
    ["detzelsolutions.com", false],
    ["www.detzelsolutions.com", false],
    ["dashboard.detzelsolutions.com", false],
    ["leads.detzelsolutions.com", false],
    ["anything.detzelsolutions.com", false],
    ["localhost", false],
    ["127.0.0.1", false],
    ["", false],
    [undefined, false]
  ])("%s → checked: %s", (host, expected) => {
    expect(isPausable(host, "sites.detzelsolutions.com")).toBe(expected);
  });
});

describe("only an exact paused record pauses a site", () => {
  it.each([
    [PAUSED, true],
    [JSON.stringify({ status: "paused" }), true],
    ["", false],
    [null, false],
    [undefined, false],
    ["not json", false],
    ['{"status":"paused"', false],
    ['"paused"', false],
    ["null", false],
    ["[]", false],
    ['{"status":"Paused"}', false],
    ['{"status":"PAUSED"}', false],
    ['{"status":"active"}', false],
    ['{"status":true}', false],
    ['{"paused":true}', false],
    [JSON.stringify({ status: "paused", pad: "x".repeat(5000) }), false]
  ])("value %j → paused: %s", (raw, expected) => {
    expect(parsePause(raw)).toBe(expected);
  });
});

describe("checkPause fails open", () => {
  it("a valid paused record returns true for the exact host", async () => {
    const store = kv(k => (k === "host:abarbtree.com" ? PAUSED : null));
    expect(await checkPause(envWith(store), "abarbtree.com")).toBe(true);
    expect(store.calls).toEqual(["host:abarbtree.com"]);
  });

  it("KV throws → false (site is served)", async () => {
    const store = kv(() => { throw new Error("KV down"); });
    expect(await checkPause(envWith(store), "abarbtree.com")).toBe(false);
  });

  it("KV rejects → false", async () => {
    const store = kv(() => Promise.reject(new Error("KV error")));
    expect(await checkPause(envWith(store), "abarbtree.com")).toBe(false);
  });

  it("KV never answers → false after the short timeout", async () => {
    const store = kv(() => new Promise(() => {}));
    const t0 = Date.now();
    expect(await checkPause(envWith(store), "abarbtree.com")).toBe(false);
    expect(Date.now() - t0).toBeLessThan(CHECK_TIMEOUT_MS + 400);
  });

  it("the SITE_STATUS binding missing → false", async () => {
    expect(await checkPause({ ASSETS: {} }, "abarbtree.com")).toBe(false);
    expect(await checkPause(undefined, "abarbtree.com")).toBe(false);
  });
});

describe("the Worker serves the real site unless a valid pause exists", () => {
  it("paused record → 503 pause page with the required headers", async () => {
    const store = kv(() => PAUSED);
    const res = await worker.fetch(req("https://abarbtree.com/services/"), envWith(store));
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("86400");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toContain("noindex");
    const body = await res.text();
    expect(body).toContain("temporarily unavailable");
    expect(body).toContain("Website owner? Contact Detzel Solutions");
    expect(body).not.toContain("real site");
  });

  it("the pause page never mentions money, payment, billing or the client", async () => {
    const lower = PAUSED_HTML.toLowerCase();
    for (const word of ["payment", "invoice", "billing", "stripe", "owes", "unpaid", "arbor"]) {
      expect(lower).not.toContain(word);
    }
  });

  it("the pause page has no external requests except the contact link", () => {
    const urls = [...PAUSED_HTML.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]);
    expect(PAUSED_HTML).not.toMatch(/<script|<link[^>]+stylesheet|@import|url\(/i);
    expect(urls.every(u => u.startsWith("https://detzelsolutions.com") || u === "#")).toBe(true);
  });

  it("no record → the real site", async () => {
    const res = await worker.fetch(req("https://abarbtree.com/"), envWith(kv(() => null)));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("real site");
  });

  it("KV throws → the real site", async () => {
    const res = await worker.fetch(req("https://abarbtree.com/"), envWith(kv(() => { throw new Error("boom"); })));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("real site");
  });

  it("KV times out → the real site", async () => {
    const res = await worker.fetch(req("https://abarbtree.com/"), envWith(kv(() => new Promise(() => {}))));
    expect(res.status).toBe(200);
  });

  it.each([["not json"], [""], ['{"status":"active"}'], ['{"status":"Paused"}'], ["[]"]])(
    "bad or unexpected value %j → the real site", async raw => {
      const res = await worker.fetch(req("https://abarbtree.com/"), envWith(kv(() => raw)));
      expect(res.status).toBe(200);
    });

  it("the preview host is never checked (and never paused)", async () => {
    const store = kv(() => PAUSED);
    const res = await worker.fetch(req("https://sites.detzelsolutions.com/abarbtree/"), envWith(store));
    expect(res.status).toBe(200);
    expect(store.calls).toEqual([]);
  });

  it("a host that maps to no site folder still gets the normal 404, and is not checked", async () => {
    const store = kv(() => PAUSED);
    const res = await worker.fetch(req("https://---/"), envWith(store));
    expect(res.status).toBe(404);
    expect(store.calls).toEqual([]);
  });

  it("the pause page can be built with extra headers without losing the required ones", () => {
    const r = pausedResponse({ "X-Test": "1" });
    expect(r.status).toBe(503);
    expect(r.headers.get("X-Test")).toBe("1");
    expect(r.headers.get("Retry-After")).toBe("86400");
  });
});
