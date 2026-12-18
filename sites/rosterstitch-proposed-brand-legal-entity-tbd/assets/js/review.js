/**
 * Customer review page. The package arrives either in the URL fragment (never sent to the
 * server) or as a .rsreview file. It is decrypted here with the passphrase the shop shared
 * separately. The customer's decision becomes an encrypted response file / code that the
 * shop loads back into RosterStitch. Nothing is uploaded anywhere.
 */
import { el, icon, clear, download, plural } from "./ui/dom.js";
import { openJson, sealJson } from "./core/secure-package.js";
import { validatePackage, buildResponse } from "./core/approvals.js";
import { toast } from "./ui/notifications.js";
import { safeFileName, formatDateTime } from "./core/export-format.js";

window.__rsReady = true;
const root = document.querySelector("[data-review-root]");
let token = location.hash.length > 1 ? location.hash.slice(1) : "";
// Remove the package from the address bar so it is not kept in history or shared by accident.
if (token) history.replaceState(null, "", location.pathname);

function start() {
  clear(root);
  root.append(el("h1", { className: "review-title" }, "Review your order"),
    el("p", { className: "review-lead" }, "Your uniform supplier sent you an order review. Enter the passphrase they gave you to open it. The order is decrypted on this device only."));
  const form = el("form", { className: "form-card review-open", noValidate: true });
  const fileInput = el("input", { type: "file", id: "rv-file", accept: ".rsreview,.txt,application/octet-stream,text/plain", className: "input" });
  const pass = el("input", { className: "input mono", id: "rv-pass", autocomplete: "off", spellcheck: false, required: true });
  const err = el("p", { className: "field__error", role: "alert", hidden: true });
  if (!token) form.append(el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "rv-file" }, "Review file"), el("p", { className: "field__hint" }, "The .rsreview file attached to the email."), fileInput));
  else form.append(el("p", { className: "notice" }, icon("lock"), el("span", {}, "Review package found in the link.")));
  form.append(el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "rv-pass" }, "Passphrase"), pass), err,
    el("button", { type: "submit", className: "btn btn--primary" }, el("span", {}, "Open review"), icon("arrow", "icon icon--arrow")));
  fileInput.addEventListener("change", async () => { const f = fileInput.files[0]; if (f && f.size < 20_000_000) token = (await f.text()).trim(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.hidden = true;
    if (!token) { err.hidden = false; err.textContent = "Choose the review file first."; return; }
    if (!pass.value.trim()) { err.hidden = false; err.textContent = "Enter the passphrase."; pass.focus(); return; }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const pkg = await openJson(token, pass.value);
      validatePackage(pkg);
      showPackage(pkg, pass.value);
    } catch (ex) { err.hidden = false; err.textContent = ex.message; btn.disabled = false; pass.focus(); }
  });
  root.append(form, el("p", { className: "muted review-foot" }, "RosterStitch helps shops and customers check uniform orders. This page does not send your answers anywhere: you return a response file to your supplier."));
  (token ? pass : fileInput).focus();
}

function showPackage(pkg, passphrase) {
  clear(root);
  const notes = {};
  root.append(el("p", { className: "eyebrow" }, pkg.from ? `From ${pkg.from}` : "Order review"),
    el("h1", { className: "review-title" }, pkg.orderName || "Order review"),
    el("p", { className: "muted" }, [pkg.orderNumber && `Order ${pkg.orderNumber}`, pkg.customer, `Sent ${formatDateTime(pkg.createdAt)}`, `Review ${pkg.reviewId}`].filter(Boolean).join(" · ")));
  if (pkg.message) root.append(el("blockquote", { className: "pkg-message" }, pkg.message));
  if (pkg.changes.length) {
    root.append(el("h2", { className: "group-title" }, `Changes to confirm (${pkg.changes.length})`));
    const list = el("ul", { className: "rv-changes" });
    pkg.changes.forEach((c, i) => {
      const id = `rv-note-${i}`;
      const ta = el("input", { className: "input input--sm", id, maxLength: 500, placeholder: "Optional comment" });
      ta.addEventListener("input", () => { notes[c.id] = ta.value; });
      list.append(el("li", {}, el("div", { className: "rv-change__what" }, el("strong", {}, c.player || "—"), el("span", {}, c.field),
        c.category === "added" ? el("span", { className: "status status--added" }, "Added") : c.category === "removed" ? el("span", { className: "status status--removed" }, "Removed") : null,
        c.category === "changed" || c.category === "issue" ? el("span", { className: "mono" }, `${c.from || "—"} → ${c.to || "blank"}`) : el("span", { className: "muted" }, c.to || c.from)),
        el("label", { className: "sr-only", htmlFor: id }, `Comment on ${c.player} ${c.field}`), ta));
    });
    root.append(list);
  }
  if (pkg.roster.length) {
    root.append(el("details", { className: "rv-roster" }, el("summary", {}, `Full roster (${plural(pkg.roster.length, "row")})`),
      el("div", { className: "table-scroll", tabIndex: 0 }, el("table", { className: "preview" },
        el("thead", {}, el("tr", {}, ...pkg.columns.map((h) => el("th", { scope: "col" }, h)))),
        el("tbody", {}, ...pkg.roster.map((r) => el("tr", {}, ...r.map((v) => el("td", {}, v)))))))));
  }
  const form = el("form", { className: "form-card rv-decision", noValidate: true });
  const err = el("p", { className: "field__error", role: "alert", hidden: true });
  form.append(el("h2", {}, "Your decision"),
    el("fieldset", { className: "choice" }, el("legend", { className: "field__label" }, "Is this order correct?"),
      el("div", { className: "choice__options" },
        el("label", { className: "choice__opt", htmlFor: "rv-approve" }, el("input", { type: "radio", name: "decision", id: "rv-approve", value: "approved" }), el("span", {}, "Approve this order")),
        el("label", { className: "choice__opt", htmlFor: "rv-changes" }, el("input", { type: "radio", name: "decision", id: "rv-changes", value: "changes-requested" }), el("span", {}, "Request changes")))),
    el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "rv-name" }, "Your name"), el("input", { className: "input", id: "rv-name", maxLength: 120, autocomplete: "name" })),
    el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "rv-comments" }, "Comments (optional)"), el("textarea", { className: "input", id: "rv-comments", rows: 3, maxLength: 4000 })),
    err,
    el("p", { className: "muted" }, "This records your answer for your supplier. It is an acknowledgement, not a legal signature."),
    el("button", { type: "submit", className: "btn btn--primary" }, el("span", {}, "Create my response")));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.hidden = true;
    const decision = form.querySelector("input[name=decision]:checked")?.value;
    try {
      if (!decision) throw new Error("Choose approve or request changes.");
      const resp = await buildResponse(pkg, { decision, reviewerName: form.querySelector("#rv-name").value, comments: form.querySelector("#rv-comments").value, itemNotes: notes });
      const code = await sealJson(resp, passphrase);
      showDone(pkg, resp, code);
    } catch (ex) { err.hidden = false; err.textContent = ex.message; }
  });
  root.append(form);
  root.querySelector("h1").tabIndex = -1;
  root.querySelector("h1").focus();
}

function showDone(pkg, resp, code) {
  clear(root);
  root.append(el("div", { className: "form-success" }, el("span", { className: "form-success__mark", "aria-hidden": "true" }, icon("check")),
    el("h1", { className: "review-title", tabIndex: -1 }, resp.decision === "approved" ? "Approval ready to send" : "Change request ready to send"),
    el("p", {}, "Send this response back to your supplier, by email attachment or by pasting the code. It can only be opened with the same passphrase."),
    el("div", { className: "share-grid" },
      el("div", { className: "share-box" }, el("h2", {}, "Response file"), el("button", { type: "button", className: "btn btn--primary", on: { click: () => download(safeFileName(`${pkg.orderName || "order"} response ${pkg.reviewId}`, "rsresponse"), code, "application/octet-stream") } }, icon("download"), el("span", {}, "Download response"))),
      el("div", { className: "share-box" }, el("h2", {}, "Or copy the code"), el("textarea", { className: "input mono", rows: 4, readOnly: true, value: code, "aria-label": "Response code" }),
        el("button", { type: "button", className: "btn btn--ghost btn--sm", on: { click: async () => { try { await navigator.clipboard.writeText(code); toast("Response code copied.", { kind: "success" }); } catch { toast("Select the code and copy it manually.", { kind: "warn" }); } } } }, icon("copy"), el("span", {}, "Copy code"))))));
  root.querySelector("h1").focus();
}

start();
