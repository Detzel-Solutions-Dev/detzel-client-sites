/** Sign up, log in and account pages. Talks to /api through access.js. */
import { signUp, logIn, logOut, refreshAccount, siteUrl } from "../access.js";

const params = new URLSearchParams(location.search);
const nextUrl = () => (params.get("next") === "app" ? siteUrl("app/") : siteUrl("account/"));

function initForm(form) {
  const kind = form.dataset.authForm;
  const err = form.querySelector("[data-auth-error]");
  const btn = form.querySelector('button[type="submit"]');
  const show = (msg) => { err.textContent = msg; err.hidden = !msg; if (msg) err.focus?.(); };
  err.tabIndex = -1;
  refreshAccount().then((a) => {
    if (a.signedIn) show(`You are already logged in as ${a.email}. `), err.className = "auth__ok", err.append(Object.assign(document.createElement("a"), { href: siteUrl("account/"), textContent: "Go to your account" }));
  }).catch(() => {});
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.className = "auth__error";
    const v = Object.fromEntries(new FormData(form));
    if (!v.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v.email).trim())) return show("Enter a valid email address.");
    if (!v.password) return show("Enter your password.");
    if (kind === "signup" && String(v.password).length < 8) return show("Use a password of at least 8 characters.");
    btn.disabled = true;
    const label = btn.querySelector("span"); const was = label.textContent;
    label.textContent = kind === "signup" ? "Creating your account…" : "Logging in…";
    try {
      if (kind === "signup") await signUp({ name: v.name || "", shop: v.shop || "", email: v.email, password: v.password });
      else await logIn({ email: v.email, password: v.password });
      location.assign(nextUrl());
    } catch (ex) {
      show(ex.message);
      btn.disabled = false; label.textContent = was;
    }
  });
}

function row(label, value) {
  const d = document.createElement("div");
  const dt = document.createElement("dt"); dt.textContent = label;
  const dd = document.createElement("dd"); dd.textContent = value;
  d.append(dt, dd); return d;
}
function link(text, href, primary) {
  const a = document.createElement("a"); a.className = `btn ${primary ? "btn--primary" : "btn--ghost"}`; a.href = href;
  const s = document.createElement("span"); s.textContent = text; a.append(s); return a;
}

async function initAccount(card) {
  let a;
  try { a = await refreshAccount(); }
  catch (ex) { card.textContent = ex.message; return; }
  card.textContent = "";
  if (!a.signedIn) {
    const p = document.createElement("p"); p.textContent = "You are not logged in.";
    card.append(p, link("Log in", siteUrl("login/"), true), document.createTextNode(" "), link("Start free trial", siteUrl("signup/"), false));
    return;
  }
  const dl = document.createElement("dl"); dl.className = "auth__facts";
  dl.append(row("Email", a.email));
  if (a.name) dl.append(row("Name", a.name));
  if (a.shop) dl.append(row("Shop", a.shop));
  dl.append(row("Plan", a.planLabel));
  if (a.status === "trial") dl.append(row("Trial ends", `${new Date(a.trialEndsAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })} (${a.daysLeft} day${a.daysLeft === 1 ? "" : "s"} left)`));
  if (a.status === "expired") dl.append(row("Trial ended", new Date(a.trialEndsAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })));
  card.append(dl);
  if (a.status === "expired") {
    const p = document.createElement("p");
    p.textContent = "Your free trial has ended. Send us a message to become a founding customer and keep comparing your own rosters.";
    card.append(p, link("Contact us", siteUrl("contact/?interest=early-access"), true), document.createTextNode(" "));
  } else {
    card.append(link("Open RosterStitch", siteUrl("app/"), true), document.createTextNode(" "));
  }
  const out = document.createElement("button"); out.type = "button"; out.className = "btn btn--ghost";
  const s = document.createElement("span"); s.textContent = "Log out"; out.append(s);
  out.addEventListener("click", async () => { out.disabled = true; try { await logOut(); } catch { /* still leave */ } location.assign(siteUrl("login/")); });
  card.append(out);
}

document.querySelectorAll("[data-auth-form]").forEach(initForm);
const card = document.querySelector("[data-account-card]");
if (card) initAccount(card);
