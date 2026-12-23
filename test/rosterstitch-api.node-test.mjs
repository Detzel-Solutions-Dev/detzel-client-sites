// Run with: node --import ./test/json-hooks.mjs --test test/rosterstitch-api.node-test.mjs   (no install needed)
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { handleApi, publicState, normEmail, RS_FOLDER, FREE_COMPARISONS } from "../src/rosterstitch-api.js";

function memKV() {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async (k) => { m.delete(k); } };
}
const PREVIEW = "https://sites.detzelsolutions.com";
const BASE = `/${RS_FOLDER}`;
function env(extra = {}) {
  return { RS_ACCOUNTS: memKV(), SITE_STATUS: memKV(), PREVIEW_HOST: "sites.detzelsolutions.com",
    ASSETS: { fetch: async (r) => new Response(`asset:${new URL(r.url ?? r).pathname}`, { status: 200, headers: { "Content-Type": "text/html" } }) }, ...extra };
}
// A tiny browser: keeps cookies per path prefix like a real one would (we only use one path).
function client(e, { ip = "1.2.3.4", origin = PREVIEW } = {}) {
  const jar = new Map();
  return async (method, route, body, headers = {}) => {
    const h = new Headers({ "CF-Connecting-IP": ip, ...headers });
    if (method !== "GET" && origin) h.set("Origin", origin);
    if (body !== undefined) h.set("Content-Type", "application/json");
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (cookie) h.set("Cookie", cookie);
    const res = await worker.fetch(new Request(`${PREVIEW}${BASE}/api/${route}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), e);
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v) jar.set(k, v); else jar.delete(k); }
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data, res };
  };
}
const fp = (n) => String(n).padStart(2, "0").repeat(20);

test("anonymous: samples always allowed, exactly 3 own-file comparisons", async () => {
  const e = env(); const c = client(e);
  let r = await c("GET", "me");
  assert.equal(r.status, 200); assert.equal(r.data.signedIn, false); assert.equal(r.data.freeLeft, 3);
  for (let i = 0; i < 10; i++) { r = await c("POST", "access", { kind: "compare", sample: true }); assert.equal(r.data.allowed, true); }
  for (let i = 1; i <= FREE_COMPARISONS; i++) { r = await c("POST", "access", { kind: "compare", fingerprint: fp(i), sample: false }); assert.equal(r.data.allowed, true, `run ${i}`); assert.equal(r.data.freeLeft, 3 - i); }
  r = await c("POST", "access", { kind: "compare", fingerprint: fp(9), sample: false });
  assert.equal(r.data.allowed, false); assert.equal(r.data.reason, "limit"); assert.equal(r.data.freeLeft, 0);
  r = await c("POST", "access", { kind: "compare", fingerprint: fp(2), sample: false });
  assert.equal(r.data.allowed, true, "re-running the same files does not count again");
  r = await c("POST", "access", { kind: "inspect", fingerprint: fp(9), sample: false });
  assert.equal(r.data.allowed, false, "inspect counts toward the same limit");
});

test("anonymous: clearing cookies on the same network does not reset the count", async () => {
  const e = env();
  const a = client(e, { ip: "5.5.5.5" });
  for (let i = 1; i <= 3; i++) await a("POST", "access", { kind: "compare", fingerprint: fp(i) });
  const b = client(e, { ip: "5.5.5.5" }); // fresh cookie jar
  const r = await b("POST", "access", { kind: "compare", fingerprint: fp(7) });
  assert.equal(r.data.allowed, false);
  const other = client(e, { ip: "6.6.6.6" });
  assert.equal((await other("POST", "access", { kind: "compare", fingerprint: fp(7) })).data.allowed, true, "another shop is unaffected");
});

test("sign up gives a 30-day trial with unlimited comparisons; log out and log in", async () => {
  const e = env(); const c = client(e);
  for (let i = 1; i <= 3; i++) await c("POST", "access", { kind: "compare", fingerprint: fp(i) });
  let r = await c("POST", "signup", { email: "  Owner@Shop.COM ", password: "correct horse", name: "Pat", shop: "Pat's <Tees>" });
  assert.equal(r.status, 201); assert.equal(r.data.status, "trial"); assert.equal(r.data.daysLeft, 30); assert.equal(r.data.email, "owner@shop.com");
  assert.equal(r.data.shop, "Pat's Tees", "angle brackets removed");
  assert.ok(!("hash" in r.data) && !("salt" in r.data), "no password data sent back");
  const sc = r.res.headers.getSetCookie().join("\n");
  assert.match(sc, /rs_session=[A-Za-z0-9_-]{40,}; Path=\/rosterstitch-proposed-brand-legal-entity-tbd\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax/);
  const stored = JSON.parse(e.RS_ACCOUNTS.m.get("user:owner@shop.com"));
  assert.ok(stored.hash && stored.hash !== "correct horse" && !JSON.stringify(stored).includes("correct horse"), "password only stored hashed");
  for (let i = 10; i < 20; i++) { r = await c("POST", "access", { kind: "compare", fingerprint: fp(i) }); assert.equal(r.data.allowed, true); }
  r = await c("POST", "logout", {}); assert.equal(r.status, 200);
  r = await c("GET", "me"); assert.equal(r.data.signedIn, false);
  assert.equal([...e.RS_ACCOUNTS.m.keys()].filter((k) => k.startsWith("sess:")).length, 0, "session removed on log out");
  r = await c("POST", "login", { email: "owner@shop.com", password: "wrong pass" }); assert.equal(r.status, 401);
  r = await c("POST", "login", { email: "nobody@shop.com", password: "wrong pass" }); assert.equal(r.status, 401);
  assert.equal(r.data.error, "That email and password do not match an account.", "same message whether or not the account exists");
  r = await c("POST", "login", { email: "OWNER@shop.com", password: "correct horse" }); assert.equal(r.status, 200); assert.equal(r.data.status, "trial");
  r = await c("GET", "me"); assert.equal(r.data.signedIn, true);
});

test("sign up validation and duplicate accounts", async () => {
  const e = env(); const c = client(e);
  assert.equal((await c("POST", "signup", { email: "bad", password: "longenough" })).status, 400);
  assert.equal((await c("POST", "signup", { email: "a@b.co", password: "short" })).status, 400);
  assert.equal((await c("POST", "signup", { email: "a@b.co", password: "x".repeat(201) })).status, 400);
  assert.equal((await c("POST", "signup", { email: "a@b.co", password: "longenough" })).status, 201);
  const r = await client(e, { ip: "9.9.9.9" })("POST", "signup", { email: "A@B.co", password: "otherpass1" });
  assert.equal(r.status, 409);
  const stored = JSON.parse(e.RS_ACCOUNTS.m.get("user:a@b.co"));
  assert.equal(stored.plan, "trial", "existing account untouched");
});

test("ended trial is blocked; full access is not; samples still work", async () => {
  const e = env(); const c = client(e);
  await c("POST", "signup", { email: "t@shop.com", password: "longenough" });
  const u = JSON.parse(e.RS_ACCOUNTS.m.get("user:t@shop.com"));
  u.trialEndsAt = new Date(Date.now() - 1000).toISOString();
  e.RS_ACCOUNTS.m.set("user:t@shop.com", JSON.stringify(u));
  let r = await c("POST", "access", { kind: "compare", fingerprint: fp(1) });
  assert.equal(r.data.allowed, false); assert.equal(r.data.reason, "expired"); assert.equal(r.data.status, "expired");
  assert.equal((await c("POST", "access", { kind: "compare", sample: true })).data.allowed, true);
  u.plan = "full"; e.RS_ACCOUNTS.m.set("user:t@shop.com", JSON.stringify(u));
  r = await c("POST", "access", { kind: "reconcile", fingerprint: fp(1) });
  assert.equal(r.data.allowed, true); assert.equal(r.data.status, "full");
});

test("requests from another website are blocked", async () => {
  const e = env();
  const evil = client(e, { origin: "https://evil.example" });
  assert.equal((await evil("POST", "signup", { email: "x@y.co", password: "longenough" })).status, 403);
  assert.equal((await evil("POST", "access", { kind: "compare", fingerprint: fp(1) })).status, 403);
  const formPost = client(e);
  const r = await formPost("POST", "login", undefined, { "Content-Type": "application/x-www-form-urlencoded" });
  assert.equal(r.status, 415, "only JSON is accepted");
});

test("login attempts are limited", async () => {
  const e = env(); const c = client(e);
  await c("POST", "signup", { email: "r@shop.com", password: "longenough" });
  let last;
  for (let i = 0; i < 9; i++) last = await c("POST", "login", { email: "r@shop.com", password: "nope-nope" });
  assert.equal(last.status, 429);
});

test("a forged or expired session is ignored", async () => {
  const e = env();
  const c = client(e);
  let r = await c("GET", "me", undefined, { Cookie: "rs_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" });
  assert.equal(r.data.signedIn, false);
  await c("POST", "signup", { email: "s@shop.com", password: "longenough" });
  for (const [k, v] of e.RS_ACCOUNTS.m) if (k.startsWith("sess:")) { const s = JSON.parse(v); s.exp = Date.now() - 1; e.RS_ACCOUNTS.m.set(k, JSON.stringify(s)); }
  r = await c("GET", "me"); assert.equal(r.data.signedIn, false);
});

test("routing: API only under the RosterStitch folder; everything else is unchanged", async () => {
  const e = env();
  let res = await worker.fetch(new Request(`${PREVIEW}${BASE}/app/`), e);
  assert.equal(await res.text(), `asset:${BASE}/app/`);
  res = await worker.fetch(new Request(`${PREVIEW}/arborbarbertreeservice-com/api/me`), e);
  assert.equal(await res.text(), "asset:/arborbarbertreeservice-com/api/me", "other client folders never reach the API");
  res = await worker.fetch(new Request("https://abarbtree.com/"), e);
  assert.equal(await res.text(), "asset:/arborbarbertreeservice-com/");
  res = await worker.fetch(new Request("https://abarbtree.com/api/me"), e);
  assert.equal(await res.text(), "asset:/arborbarbertreeservice-com/api/me");
  res = await worker.fetch(new Request(`${PREVIEW}${BASE}/api/me`), e);
  assert.equal(res.headers.get("Content-Type"), "application/json; charset=utf-8");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  // A future RosterStitch domain mapped to the folder gets the API at /api/ with cookies at Path=/
  const domEnv = env();
  const dom = await worker.fetch(new Request(`https://${RS_FOLDER}/api/signup`, { method: "POST", headers: { "Content-Type": "application/json", Origin: `https://${RS_FOLDER}`, "CF-Connecting-IP": "1.1.1.1" }, body: JSON.stringify({ email: "d@shop.com", password: "longenough" }) }), domEnv);
  assert.equal(dom.status, 201);
  assert.match(dom.headers.getSetCookie()[0], /Path=\/;/);
  // Pause still works for client domains.
  const pe = env(); await pe.SITE_STATUS.put("host:abarbtree.com", JSON.stringify({ status: "paused" }));
  res = await worker.fetch(new Request("https://abarbtree.com/"), pe);
  assert.equal(res.status, 503);
});

test("accounts store missing: clear error, no crash", async () => {
  const e = env({ RS_ACCOUNTS: undefined });
  const res = await worker.fetch(new Request(`${PREVIEW}${BASE}/api/me`), e);
  assert.equal(res.status, 503);
});

test("helpers", () => {
  assert.equal(normEmail(" A@B.CO "), "a@b.co");
  assert.equal(normEmail("a@b"), ""); assert.equal(normEmail("<a>@b.co"), ""); assert.equal(normEmail(5), "");
  const now = Date.parse("2027-01-01T00:00:00Z");
  assert.equal(publicState({ email: "x", plan: "trial", trialEndsAt: "2027-01-31T00:00:00Z" }, now).daysLeft, 30);
  assert.equal(publicState({ email: "x", plan: "trial", trialEndsAt: "2026-12-31T00:00:00Z" }, now).status, "expired");
  assert.equal(publicState({ email: "x", plan: "full" }, now).status, "full");
});
