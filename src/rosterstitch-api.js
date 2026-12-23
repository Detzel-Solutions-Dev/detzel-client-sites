/**
 * ROSTERSTITCH ACCOUNTS AND ACCESS
 *
 * Handles /api/* under the RosterStitch site folder:
 *   POST /api/signup   {email, password, name?, shop?}  → creates an account with a 30-day free trial
 *   POST /api/login    {email, password}
 *   POST /api/logout
 *   GET  /api/me                                         → who is signed in and what they can use
 *   POST /api/access   {kind, fingerprint, sample}        → may this comparison run?
 *
 * Storage: KV namespace bound as RS_ACCOUNTS.
 *   user:<email>          → account record (password stored only as a PBKDF2 hash)
 *   sess:<sha256(token)>  → { email, exp }   (expires by itself)
 *   anon:<id>             → { used: [fingerprints] }  free test comparisons for one browser
 *   anonip:<sha256(ip)>   → { used: [fingerprints] }  same, per network, so clearing cookies does not reset it
 *   rl:<key>              → login / sign-up attempt counter (expires by itself)
 *
 * Plans: "trial" (30 days from sign-up), "full" (paid or test access, set by Detzel by hand), "expired".
 * Anyone not signed in gets the sample orders plus FREE_COMPARISONS comparisons on their own files.
 */

export const RS_FOLDER = "rosterstitch-proposed-brand-legal-entity-tbd";
export const FREE_COMPARISONS = 3;
export const TRIAL_DAYS = 30;
const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100000; // the most Cloudflare Workers allow
const DAY = 86400000;
const enc = new TextEncoder();

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex"
};

/** True when this request should be handled here. base is "" on a live domain, "/<folder>" on the preview host. */
export function isApiPath(pathname, base) {
  return pathname.startsWith(`${base}/api/`);
}

export async function handleApi(request, env, { base, now = Date.now() } = {}) {
  const url = new URL(request.url);
  const route = url.pathname.slice(`${base}/api/`.length).replace(/\/+$/, "");
  const kv = env && env.RS_ACCOUNTS;
  if (!kv) return json(503, { error: "Accounts are not available right now. Please try again later." });

  const method = request.method.toUpperCase();
  if (method === "POST" && !sameOrigin(request, url)) return json(403, { error: "This request was blocked." });

  const ctx = { request, env, kv, base, now, url, cookies: parseCookies(request.headers.get("Cookie")) };
  try {
    if (route === "me" && method === "GET") return await me(ctx);
    if (route === "signup" && method === "POST") return await signup(ctx);
    if (route === "login" && method === "POST") return await login(ctx);
    if (route === "logout" && method === "POST") return await logout(ctx);
    if (route === "access" && method === "POST") return await access(ctx);
    return json(404, { error: "Not found." });
  } catch (err) {
    if (err && err.status) return json(err.status, { error: err.message });
    return json(500, { error: "Something went wrong on our side. Please try again." });
  }
}

/* ------------------------------------------------------------------ routes */

async function me(ctx) {
  const user = await currentUser(ctx);
  if (user) return json(200, publicState(user, ctx.now));
  const free = await freeUsage(ctx, false);
  return json(200, { signedIn: false, status: "free", freeLimit: FREE_COMPARISONS, freeLeft: Math.max(0, FREE_COMPARISONS - free.count) }, free.setCookie);
}

async function signup(ctx) {
  const body = await readJson(ctx.request);
  const email = normEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  const name = cleanText(body.name, 80);
  const shop = cleanText(body.shop, 120);
  if (!email) throw httpError(400, "Enter a valid email address.");
  if (password.length < 8) throw httpError(400, "Use a password of at least 8 characters.");
  if (password.length > 200) throw httpError(400, "That password is too long.");
  await rateLimit(ctx, `signup:${await sha256Hex(clientIp(ctx.request))}`, 10, 3600);

  const key = `user:${email}`;
  if (await ctx.kv.get(key)) throw httpError(409, "An account with this email already exists. Log in instead.");
  const salt = randomBytes(16);
  const user = {
    v: 1, email, name, shop,
    salt: b64(salt), iter: PBKDF2_ITERATIONS, hash: await hashPassword(password, salt, PBKDF2_ITERATIONS),
    plan: "trial", createdAt: new Date(ctx.now).toISOString(), trialEndsAt: new Date(ctx.now + TRIAL_DAYS * DAY).toISOString()
  };
  await ctx.kv.put(key, JSON.stringify(user));
  const cookie = await startSession(ctx, email);
  return json(201, publicState(user, ctx.now), cookie);
}

async function login(ctx) {
  const body = await readJson(ctx.request);
  const email = normEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) throw httpError(400, "Enter your email and password.");
  await rateLimit(ctx, `login:${await sha256Hex(clientIp(ctx.request) + "|" + email)}`, 8, 900);
  const user = await getUser(ctx.kv, email);
  // Same work and same answer whether or not the account exists.
  const salt = user ? fromB64(user.salt) : randomBytes(16);
  const hash = await hashPassword(password.slice(0, 200), salt, user ? user.iter : PBKDF2_ITERATIONS);
  if (!user || !timingSafeEqual(hash, user.hash)) throw httpError(401, "That email and password do not match an account.");
  const cookie = await startSession(ctx, email);
  return json(200, publicState(user, ctx.now), cookie);
}

async function logout(ctx) {
  const token = ctx.cookies.rs_session;
  if (token) await ctx.kv.delete(`sess:${await sha256Hex(token)}`).catch(() => {});
  return json(200, { signedIn: false }, sessionCookie(ctx, "", 0));
}

async function access(ctx) {
  const body = await readJson(ctx.request);
  const kind = ["compare", "inspect", "reconcile"].includes(body.kind) ? body.kind : "compare";
  const fingerprint = typeof body.fingerprint === "string" && /^[a-f0-9]{16,64}$/.test(body.fingerprint) ? body.fingerprint : "";
  if (body.sample === true) return json(200, { allowed: true, reason: "sample" });

  const user = await currentUser(ctx);
  if (user) {
    const st = publicState(user, ctx.now);
    if (st.status === "full" || st.status === "trial") return json(200, { allowed: true, reason: st.status, ...st });
    return json(200, { allowed: false, reason: "expired", ...st });
  }
  if (!fingerprint) throw httpError(400, "Missing file check.");
  const free = await freeUsage(ctx, true, fingerprint, kind);
  return json(200, { allowed: free.allowed, reason: free.allowed ? "free" : "limit", signedIn: false, status: "free",
    freeLimit: FREE_COMPARISONS, freeLeft: Math.max(0, FREE_COMPARISONS - free.count) }, free.setCookie);
}

/* ------------------------------------------------------------ free usage */

/**
 * Counts free comparisons for a visitor who is not signed in, by browser cookie and by network.
 * The same files compared again (re-running after a match fix) do not count twice.
 */
async function freeUsage(ctx, consume, fingerprint = "", kind = "compare") {
  let anonId = ctx.cookies.rs_anon;
  let setCookie = null;
  if (!anonId || !/^[A-Za-z0-9_-]{20,64}$/.test(anonId)) {
    anonId = b64url(randomBytes(18));
    setCookie = `rs_anon=${anonId}; Path=${ctx.base || ""}/; Max-Age=${365 * 86400}; HttpOnly; Secure; SameSite=Lax`;
  }
  const anonKey = `anon:${anonId}`;
  const ipKey = `anonip:${await sha256Hex("rs-ip|" + clientIp(ctx.request))}`;
  const [a, b] = await Promise.all([readUsed(ctx.kv, anonKey), readUsed(ctx.kv, ipKey)]);
  const tag = fingerprint ? `${kind}:${fingerprint}` : "";
  const count = Math.max(a.length, b.length);
  if (!consume) return { count, setCookie };
  if (tag && (a.includes(tag) || b.includes(tag))) return { allowed: true, count, setCookie };
  if (count >= FREE_COMPARISONS) return { allowed: false, count, setCookie };
  const ttl = 365 * 86400;
  await Promise.all([
    ctx.kv.put(anonKey, JSON.stringify({ used: [...a, tag].slice(-20) }), { expirationTtl: ttl }),
    ctx.kv.put(ipKey, JSON.stringify({ used: [...b, tag].slice(-20) }), { expirationTtl: 30 * 86400 })
  ]);
  return { allowed: true, count: count + 1, setCookie };
}

async function readUsed(kv, key) {
  try {
    const v = JSON.parse((await kv.get(key)) || "null");
    return Array.isArray(v && v.used) ? v.used.filter((x) => typeof x === "string") : [];
  } catch { return []; }
}

/* -------------------------------------------------------------- sessions */

async function startSession(ctx, email) {
  const token = b64url(randomBytes(32));
  await ctx.kv.put(`sess:${await sha256Hex(token)}`, JSON.stringify({ email, exp: ctx.now + SESSION_DAYS * DAY }), { expirationTtl: SESSION_DAYS * 86400 });
  return sessionCookie(ctx, token, SESSION_DAYS * 86400);
}

function sessionCookie(ctx, value, maxAge) {
  return `rs_session=${value}; Path=${ctx.base || ""}/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

async function currentUser(ctx) {
  const token = ctx.cookies.rs_session;
  if (!token || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  let sess;
  try { sess = JSON.parse((await ctx.kv.get(`sess:${await sha256Hex(token)}`)) || "null"); } catch { return null; }
  if (!sess || typeof sess.email !== "string" || !(sess.exp > ctx.now)) return null;
  return getUser(ctx.kv, sess.email);
}

async function getUser(kv, email) {
  try {
    const u = JSON.parse((await kv.get(`user:${email}`)) || "null");
    return u && typeof u === "object" && u.email === email && typeof u.hash === "string" ? u : null;
  } catch { return null; }
}

/** What the browser is told about an account. Never includes the password hash. */
export function publicState(user, now) {
  const base = { signedIn: true, email: user.email, name: user.name || "", shop: user.shop || "" };
  if (user.plan === "full") return { ...base, status: "full", planLabel: "Full access" };
  const ends = Date.parse(user.trialEndsAt);
  const msLeft = Number.isFinite(ends) ? ends - now : -1;
  if (msLeft > 0) return { ...base, status: "trial", planLabel: "Free trial", trialEndsAt: user.trialEndsAt, daysLeft: Math.ceil(msLeft / DAY) };
  return { ...base, status: "expired", planLabel: "Trial ended", trialEndsAt: user.trialEndsAt, daysLeft: 0 };
}

/* --------------------------------------------------------------- helpers */

async function rateLimit(ctx, id, max, windowSec) {
  const key = `rl:${id}`;
  let n = 0;
  try { n = parseInt((await ctx.kv.get(key)) || "0", 10) || 0; } catch {}
  if (n >= max) throw httpError(429, "Too many attempts. Please wait a few minutes and try again.");
  await ctx.kv.put(key, String(n + 1), { expirationTtl: Math.max(60, windowSec) });
}

function sameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  if (origin) return origin === url.origin;
  const site = request.headers.get("Sec-Fetch-Site");
  return !site || site === "same-origin";
}

async function readJson(request) {
  const type = request.headers.get("Content-Type") || "";
  if (!type.toLowerCase().startsWith("application/json")) throw httpError(415, "Send the form as JSON.");
  const text = await request.text();
  if (text.length > 4096) throw httpError(413, "That request is too large.");
  try { const v = JSON.parse(text); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch {}
  throw httpError(400, "That request could not be read.");
}

export function normEmail(v) {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  return s.length <= 254 && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/.test(s) ? s : "";
}

function cleanText(v, max) {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max) : "";
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

function httpError(status, message) { return Object.assign(new Error(message), { status }); }

function json(status, body, setCookie) {
  const headers = new Headers(JSON_HEADERS);
  if (setCookie) headers.append("Set-Cookie", setCookie);
  return new Response(JSON.stringify(body), { status, headers });
}

export async function hashPassword(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return b64(new Uint8Array(bits));
}

export async function sha256Hex(s) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(s))));
  return [...d].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function randomBytes(n) { return crypto.getRandomValues(new Uint8Array(n)); }
function b64(bytes) { let s = ""; for (const x of bytes) s += String.fromCharCode(x); return btoa(s); }
function fromB64(s) { return Uint8Array.from(atob(String(s || "")), (c) => c.charCodeAt(0)); }
function b64url(bytes) { return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
