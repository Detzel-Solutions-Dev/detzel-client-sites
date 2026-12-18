/**
 * Contact / demo-request form.
 *
 * Builds the form from CONTACT_FORM (in main.js), validates it accessibly and sends exactly:
 *   { name, email, phone, message, client_key, _gotcha, _page }
 * as JSON to the existing lead endpoint. Extra answers are folded into `message`.
 * Success is shown only after HTTP 200 with {"ok": true}. Nothing is retried automatically.
 * Roster files and spreadsheet data are never part of this form.
 */
import { el, icon } from "../ui/dom.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[+()\d][\d\s().+-]{5,28}$/;

/** Format the answers that are not top-level fields into one readable message. */
export function buildMessage(values, config) {
  const lines = [];
  let freeText = "";
  for (const q of config.questions) {
    if (q.sendAs) continue;
    let v = values[q.id];
    if (v === undefined || v === null || String(v).trim() === "") continue;
    if (q.type === "choice" || q.type === "select") {
      const opt = (q.options || []).find((o) => (typeof o === "string" ? o : o.value) === v);
      v = opt ? (typeof opt === "string" ? opt : opt.label) : v;
    }
    if (q.id === "notes") { freeText = String(v).trim(); continue; }
    lines.push(`${q.messageLabel || q.label}: ${String(v).trim()}`);
  }
  let msg = lines.join("\n");
  if (freeText) msg += (msg ? "\n\n" : "") + "Message:\n" + freeText;
  if (msg.length > config.maxMessageChars) msg = msg.slice(0, config.maxMessageChars - 1) + "…";
  return msg;
}

/** The exact payload the lead system expects. */
export function buildPayload(values, config, clientKey, pathname) {
  const top = { name: "", email: "", phone: "" };
  for (const q of config.questions) if (q.sendAs) top[q.sendAs] = String(values[q.id] ?? "").trim();
  return {
    name: top.name,
    email: top.email,
    phone: top.phone,
    message: buildMessage(values, config),
    client_key: clientKey,
    _gotcha: String(values._gotcha ?? ""),
    _page: pathname
  };
}

export function validate(values, config) {
  const errors = {};
  for (const q of config.questions) {
    const v = String(values[q.id] ?? "").trim();
    if (q.required && !v) { errors[q.id] = `${shortLabel(q)} is required.`; continue; }
    if (!v) continue;
    if (q.type === "email" && !EMAIL_RE.test(v)) errors[q.id] = "Enter an email address like name@company.com.";
    else if (q.type === "tel" && !PHONE_RE.test(v)) errors[q.id] = "Enter a phone number using digits, spaces, +, - or brackets.";
    else if (q.maxlength && v.length > q.maxlength) errors[q.id] = `Keep this under ${q.maxlength} characters.`;
  }
  return errors;
}

function shortLabel(q) {
  return { name: "Your name", email: "Your business email" }[q.id] || "This answer";
}

/**
 * Send a lead. Returns {ok:true} or {ok:false, kind, field?}.
 * kind: "invalid" (400) | "rate" (429) | "blocked" (403) | "server" | "timeout" | "network"
 */
export async function submitLead(endpoint, payload, timeoutMs = 15000, fetchImpl = fetch) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
      credentials: "omit",
      referrerPolicy: "strict-origin-when-cross-origin"
    });
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    if (res.status === 200 && body && body.ok === true) return { ok: true };
    if (res.status === 400) return { ok: false, kind: "invalid", field: body && typeof body.field === "string" ? body.field : null };
    if (res.status === 429) return { ok: false, kind: "rate" };
    if (res.status === 403) return { ok: false, kind: "blocked" };
    return { ok: false, kind: "server" };
  } catch (err) {
    return { ok: false, kind: err && err.name === "AbortError" ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}

const ERROR_TEXT = {
  invalid: "One or more fields need attention. Check the highlighted answers and try again.",
  rate: "Too many messages have been sent from this connection recently. Please wait a few minutes and try again.",
  blocked: "We could not accept messages from this page right now. Please try again later.",
  server: "Something went wrong on our side and your message was not sent. Your answers are still here — please try again.",
  timeout: "The connection took too long, so we cannot confirm your message was received. Your answers are still here. Try again in a moment.",
  network: "We could not reach the server. Check your internet connection; your answers are still here so you can try again."
};

export function mountContactForm(host, { endpoint, clientKey, config }) {
  const params = new URLSearchParams(location.search);
  const preset = params.get("interest");
  host.textContent = "";
  const form = el("form", { className: "lead-form", noValidate: true, "aria-describedby": "lead-form-note" });
  const summary = el("div", { className: "form-alert", role: "alert", tabIndex: -1, hidden: true });
  const status = el("p", { className: "sr-only", role: "status", "aria-live": "polite" });
  form.append(summary, status);

  const fields = {};
  const makeField = (q) => {
    const id = `f-${q.id}`;
    const err = el("p", { className: "field__error", id: `${id}-error`, hidden: true });
    const wrap = el("div", { className: `field field--${q.type}` + (q.type === "textarea" ? " field--wide" : "") });
    const labelText = [q.label, q.required ? el("span", { className: "field__req" }, " (required)") : el("span", { className: "field__opt" }, " (optional)")];
    let control;
    if (q.type === "choice") {
      const fs = el("fieldset", { className: "choice", "aria-describedby": `${id}-error` });
      fs.append(el("legend", { className: "field__label" }, ...labelText));
      const opts = el("div", { className: "choice__options" });
      q.options.forEach((o, i) => {
        const oid = `${id}-${i}`;
        const input = el("input", { type: "radio", name: q.id, id: oid, value: o.value });
        if (preset && preset === o.value) input.checked = true;
        opts.append(el("label", { className: "choice__opt", htmlFor: oid }, input, el("span", {}, o.label)));
      });
      fs.append(opts);
      wrap.append(fs, err);
      fields[q.id] = { q, wrap, err, get: () => form.querySelector(`input[name="${q.id}"]:checked`)?.value || "", focus: () => form.querySelector(`input[name="${q.id}"]`)?.focus() };
      return wrap;
    }
    if (q.type === "select") {
      control = el("select", { id, name: q.id });
      control.append(el("option", { value: "" }, "Choose one"), ...q.options.map((o) => el("option", { value: o }, o)));
    } else if (q.type === "textarea") {
      control = el("textarea", { id, name: q.id, rows: 4, maxLength: q.maxlength || 2000 });
    } else {
      control = el("input", { id, name: q.id, type: q.type, maxLength: q.maxlength || 200 });
      if (q.autocomplete) control.autocomplete = q.autocomplete;
      if (q.type === "email") control.inputMode = "email";
      if (q.type === "tel") control.inputMode = "tel";
    }
    if (q.required) control.required = true;
    control.setAttribute("aria-describedby", `${id}-error`);
    wrap.append(el("label", { className: "field__label", htmlFor: id }, ...labelText), control, err);
    control.addEventListener("input", () => { if (wrap.classList.contains("has-error")) setError(q.id, null); });
    fields[q.id] = { q, wrap, err, control, get: () => control.value, focus: () => control.focus() };
    return wrap;
  };

  const setError = (id, msg) => {
    const f = fields[id];
    if (!f) return;
    f.wrap.classList.toggle("has-error", !!msg);
    f.err.hidden = !msg;
    f.err.textContent = msg || "";
    const target = f.control || f.wrap.querySelector("fieldset");
    if (target) target.setAttribute("aria-invalid", msg ? "true" : "false");
  };

  const basic = el("div", { className: "lead-form__grid" });
  config.questions.filter((q) => q.group !== "details").forEach((q) => basic.append(makeField(q)));
  const detailsQs = config.questions.filter((q) => q.group === "details");
  const details = el("div", { className: "lead-form__grid lead-form__details", id: "lead-details", hidden: true });
  detailsQs.forEach((q) => details.append(makeField(q)));
  const detailsBtn = el("button", { type: "button", className: "details-toggle", "aria-expanded": "false", "aria-controls": "lead-details" },
    icon("plus"), el("span", {}, config.detailsToggle));
  detailsBtn.addEventListener("click", () => {
    const open = detailsBtn.getAttribute("aria-expanded") !== "true";
    detailsBtn.setAttribute("aria-expanded", String(open));
    details.hidden = !open;
    detailsBtn.querySelector("span").textContent = open ? "Hide shop details" : config.detailsToggle;
    if (open) details.querySelector("input, select, textarea")?.focus();
  });

  // Honeypot: off-screen, not focusable, ignored by assistive technology. Real visitors leave it empty.
  const hp = el("div", { className: "hp", "aria-hidden": "true" },
    el("label", { htmlFor: "f-gotcha" }, "Leave this field empty"),
    el("input", { type: "text", id: "f-gotcha", name: "_gotcha", tabIndex: -1, autocomplete: "off", value: "" }));

  const submit = el("button", { type: "submit", className: "btn btn--primary lead-form__submit" }, el("span", {}, config.submitLabel), icon("arrow", "icon icon--arrow"));
  const note = el("p", { className: "lead-form__note", id: "lead-form-note" },
    "Only the answers above are sent. Roster files you open in the app are never attached to this form.");
  form.append(basic, detailsBtn, details, hp, el("div", { className: "lead-form__actions" }, submit, note));
  host.append(form);

  let sending = false, sent = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (sending || sent) return;
    const values = { _gotcha: form.elements._gotcha.value };
    for (const [id, f] of Object.entries(fields)) values[id] = f.get();
    const errors = validate(values, config);
    for (const id of Object.keys(fields)) setError(id, errors[id] || null);
    const ids = Object.keys(errors);
    if (ids.length) {
      const q0 = fields[ids[0]].q;
      if (q0.group === "details" && details.hidden) detailsBtn.click();
      showSummary(`Please fix ${ids.length === 1 ? "1 answer" : `${ids.length} answers`} before sending.`, ids);
      fields[ids[0]].focus();
      return;
    }
    hideSummary();
    sending = true;
    submit.disabled = true;
    submit.setAttribute("aria-busy", "true");
    submit.querySelector("span").textContent = config.sendingLabel;
    status.textContent = "Sending your message.";
    const payload = buildPayload(values, config, clientKey, window.location.pathname);
    const result = await submitLead(endpoint, payload, config.timeoutMs);
    sending = false;
    submit.removeAttribute("aria-busy");
    if (result.ok) {
      sent = true;
      showSuccess();
      return;
    }
    submit.disabled = false;
    submit.querySelector("span").textContent = "Try again";
    if (result.kind === "invalid" && result.field && fields[result.field]) setError(result.field, "Check this answer.");
    showSummary(ERROR_TEXT[result.kind] || ERROR_TEXT.server);
    status.textContent = "";
  });

  function showSummary(text, ids = []) {
    summary.hidden = false;
    summary.textContent = "";
    summary.append(icon("alert"), el("div", {}, el("p", {}, text),
      ids.length ? el("ul", {}, ...ids.map((id) => el("li", {}, el("a", { href: `#f-${id}` }, errorsLabel(fields[id].q))))) : ""));
    summary.querySelectorAll("a").forEach((a) => a.addEventListener("click", (ev) => { ev.preventDefault(); fields[a.getAttribute("href").slice(3)].focus(); }));
    if (!ids.length) summary.focus();
  }
  function hideSummary() { summary.hidden = true; summary.textContent = ""; }
  function errorsLabel(q) { return q.label.replace(/\?$/, ""); }

  function showSuccess() {
    const box = el("div", { className: "form-success", tabIndex: -1 },
      el("span", { className: "form-success__mark", "aria-hidden": "true" }, icon("check")),
      el("h2", {}, config.successTitle),
      el("p", {}, config.successText),
      el("button", { type: "button", className: "btn btn--ghost btn--sm" }, el("span", {}, "Send another message")));
    box.querySelector("button").addEventListener("click", () => mountContactForm(host, { endpoint, clientKey, config }));
    host.textContent = "";
    host.append(box);
    box.focus();
  }
}
