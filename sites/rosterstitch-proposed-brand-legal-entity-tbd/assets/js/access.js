/**
 * RosterStitch access: who is signed in and whether a comparison may run.
 *
 * Sample orders always run. Visitors who are not signed in get a small number of free
 * comparisons on their own files (counted by the server). Signed-in accounts on a free
 * trial or full access can run anything; an ended trial cannot.
 */
import { el } from "./ui/dom.js";
import { contentDialog } from "./ui/dialogs.js";

const API = new URL("../../api/", import.meta.url);
const SITE = new URL("../../", import.meta.url);
const allowed = new Set();
let account = null;
const listeners = new Set();

export function siteUrl(path) { return new URL(path, SITE).toString(); }
export function currentAccount() { return account; }
export function onAccount(fn) { listeners.add(fn); if (account) fn(account); return () => listeners.delete(fn); }
function setAccount(a) { account = a; for (const fn of listeners) { try { fn(a); } catch { /* ignore */ } } }

async function call(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(new URL(path, API), {
      method, credentials: "same-origin", cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new Error("We could not reach RosterStitch to check your account. Check your connection and try again.");
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong. Please try again."), { status: res.status });
  return data;
}

export async function refreshAccount() {
  const a = await call("me");
  setAccount(a);
  return a;
}

export async function signUp(fields) { const a = await call("signup", { method: "POST", body: fields }); setAccount(a); return a; }
export async function logIn(fields) { const a = await call("login", { method: "POST", body: fields }); setAccount(a); return a; }
export async function logOut() { const a = await call("logout", { method: "POST", body: {} }); allowed.clear(); setAccount({ signedIn: false, status: "free" }); return a; }

async function fingerprint(inputs) {
  const text = JSON.stringify(inputs.map((i) => i && i.rows ? i.rows : []));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

/**
 * Throws { code: "cancelled" } after showing the sign-up prompt when the run is not allowed.
 * @param {{kind:"compare"|"inspect"|"reconcile", sample:boolean, inputs:Array<{rows:any[][]}>}} o
 */
export async function ensureAccess({ kind, sample, inputs }) {
  if (sample) return;
  const fp = await fingerprint(inputs);
  const key = `${kind}:${fp}`;
  if (allowed.has(key) && account && (account.status === "trial" || account.status === "full")) return;
  const r = await call("access", { method: "POST", body: { kind, fingerprint: fp, sample: false } });
  setAccount({ ...(account || {}), ...stripDecision(r) });
  if (r.allowed) { allowed.add(key); return; }
  await showPaywall(r);
  throw Object.assign(new Error("Not allowed."), { code: "cancelled" });
}

function stripDecision(r) { const { allowed: _a, reason: _r, ...rest } = r; return rest; }

function showPaywall(r) {
  const expired = r.reason === "expired";
  const title = expired ? "Your free trial has ended" : "You have used your 3 free comparisons";
  const text = expired
    ? "To keep comparing your own rosters, become a founding customer. Send us a quick message and we will set it up. The sample orders still work."
    : "Start a 30-day free trial to keep comparing your own rosters. No card is needed. The sample orders stay free to try.";
  return contentDialog({
    title, wide: false,
    render: (body) => body.append(el("p", {}, text)),
    actions: (close) => expired
      ? [el("a", { className: "btn btn--ghost btn--sm", href: siteUrl("account/") }, el("span", {}, "My account")),
         el("a", { className: "btn btn--primary btn--sm", href: siteUrl("contact/?interest=early-access") }, el("span", {}, "Contact us"))]
      : [el("a", { className: "btn btn--ghost btn--sm", href: siteUrl("login/?next=app") }, el("span", {}, "Log in")),
         el("a", { className: "btn btn--primary btn--sm", href: siteUrl("signup/?next=app") }, el("span", {}, "Start free trial"))]
  });
}

/** Small status line in the app bar. */
export function mountAccountBadge(host) {
  if (!host) return;
  const draw = (a) => {
    host.textContent = "";
    if (!a) return;
    if (!a.signedIn) {
      host.append(el("span", { className: "acct-badge__text" }, `Free test · ${a.freeLeft ?? 0} of ${a.freeLimit ?? 3} comparisons left`),
        el("a", { className: "acct-badge__link", href: siteUrl("login/?next=app") }, "Log in"),
        el("a", { className: "acct-badge__cta", href: siteUrl("signup/?next=app") }, "Start free trial"));
    } else {
      const label = a.status === "full" ? "Full access" : a.status === "trial" ? `Free trial · ${a.daysLeft} day${a.daysLeft === 1 ? "" : "s"} left` : "Trial ended";
      host.append(el("span", { className: "acct-badge__text" }, label), el("a", { className: "acct-badge__link", href: siteUrl("account/") }, "Account"));
    }
  };
  onAccount(draw);
  refreshAccount().catch(() => { host.textContent = ""; });
}
