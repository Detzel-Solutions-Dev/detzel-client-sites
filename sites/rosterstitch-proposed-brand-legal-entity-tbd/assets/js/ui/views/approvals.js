/**
 * Customer review (approval prototype): build an encrypted review package from the current
 * comparison, preview exactly what is shared, share it as a link or file, and record the
 * customer's response after verifying it matches this exact revision.
 */
import { el, icon, clear, plural, download } from "../dom.js";
import { state } from "../../state.js";
import { pageHeader, button, emptyState, notice } from "../components.js";
import { buildReviewPackage, verifyResponse, SHAREABLE_COLUMNS } from "../../core/approvals.js";
import { sealJson, openJson, generatePassphrase, MAX_LINK_CHARS } from "../../core/secure-package.js";
import { getProject, saveProject } from "../../storage/projects.js";
import { contentDialog, confirmDialog } from "../dialogs.js";
import { toast } from "../notifications.js";
import { formatDateTime, safeFileName } from "../../core/export-format.js";
import { shortHash } from "../../core/hash.js";

const REVIEW_PAGE = new URL("../../../../review/", import.meta.url).href;
let root;

export async function render(host) { root = host; await draw(); }

async function reviewsList() {
  const ws = state.ws;
  if (ws.projectId) { const p = await getProject(ws.projectId); return { list: p?.reviews || [], project: p }; }
  return { list: state.sessionReviews, project: null };
}

async function draw() {
  clear(root);
  const ws = state.ws;
  root.append(pageHeader({ eyebrow: "Approval prototype", title: "Customer review",
    intro: "Send the customer a clean, read-only summary of the order and the changes that need their confirmation. They reply with an approval or a change request that you load back here." }));
  root.append(el("div", { className: "limits" }, icon("info"),
    el("div", {}, el("strong", {}, "What this is — and isn’t"),
      el("ul", {},
        el("li", {}, "The package is encrypted in your browser with a passphrase. Send the passphrase separately (phone or text)."),
        el("li", {}, "Links carry the encrypted package after the “#”, which browsers do not send to the website’s server. Nothing is stored online, so a link cannot be withdrawn once sent."),
        el("li", {}, "The customer’s response is a record made by their browser. It is not a verified electronic signature."),
        el("li", {}, "Responses are only accepted for the exact roster revision you sent.")))));
  if (!ws.result) {
    root.append(emptyState({ iconName: "approve", title: "No comparison open", text: "Customer review packages are built from a comparison so the customer sees the changes that need confirming.",
      actions: [button("Compare rosters", { kind: "primary", href: "#/compare" }), button("Open sample order", { href: "#/compare?sample=basketball" })] }));
    await drawExisting();
    return;
  }
  const r = ws.result;
  const form = el("section", { className: "panel", "aria-labelledby": "ap-new" }, el("h2", { id: "ap-new" }, "New review package"));
  const colBox = el("fieldset", { className: "group-fields" }, el("legend", {}, "Roster columns to share"),
    ...SHAREABLE_COLUMNS.map((c) => {
      const mapped = c.key === "name" || r.updated.mapped.includes(c.key);
      const id = `ap-col-${c.key}`;
      const cb = el("input", { type: "checkbox", id, checked: mapped && c.key !== "notes", disabled: !mapped, value: c.key });
      return el("label", { className: "check", htmlFor: id }, cb, el("span", {}, c.label, mapped ? "" : " (not in file)"));
    }));
  const incRoster = el("input", { type: "checkbox", id: "ap-roster", checked: true });
  const cats = [["changed", "Changed values"], ["added", "Added players"], ["removed", "Removed players"], ["issue", "Roster issues (e.g. missing sizes)"]];
  const catBox = el("fieldset", { className: "group-fields" }, el("legend", {}, "Changes to ask about"),
    ...cats.map(([k, label]) => { const id = `ap-cat-${k}`; return el("label", { className: "check", htmlFor: id }, el("input", { type: "checkbox", id, checked: k !== "issue", value: k }), el("span", {}, `${label} (${r.rows.filter((x) => x.category === k).length})`)); }));
  const msg = el("textarea", { className: "input", id: "ap-msg", rows: 3, maxLength: 2000, placeholder: "Hi Coach — here are the changes from your latest file. Please confirm or tell us what to fix." });
  const pass = el("input", { className: "input mono", id: "ap-pass", value: generatePassphrase(), maxLength: 80, autocomplete: "off", spellcheck: false });
  form.append(colBox, el("label", { className: "check", htmlFor: "ap-roster" }, incRoster, el("span", {}, `Include the full updated roster (${plural(r.updated.records.length, "row")})`)), catBox,
    el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "ap-msg" }, "Message to the customer"), msg),
    el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "ap-pass" }, "Passphrase"), el("p", { className: "field__hint" }, "At least 8 characters. Share it separately from the link or file."), pass),
    el("div", { className: "compare-action__row" }, button("Preview what will be shared", { kind: "primary", icon: "approve", onClick: preview })));
  root.append(form);
  await drawExisting();

  function collect() {
    const columns = [...colBox.querySelectorAll("input:checked")].map((c) => c.value);
    const chosen = new Set([...catBox.querySelectorAll("input:checked")].map((c) => c.value));
    return { columns, changeRows: r.rows.filter((x) => chosen.has(x.category)), includeRoster: incRoster.checked };
  }

  async function preview() {
    const c = collect();
    if (pass.value.trim().length < 8) { toast("Use a passphrase of at least 8 characters.", { kind: "error" }); pass.focus(); return; }
    if (!c.columns.length && c.includeRoster) { toast("Choose at least one column, or leave out the roster.", { kind: "error" }); return; }
    const { pkg, packageHash } = await buildReviewPackage({ records: r.updated.records, changeRows: c.changeRows, columns: c.columns, includeRoster: c.includeRoster, datasetHash: r.datasetHash,
      from: state.settings.companyName, orderName: ws.name, orderNumber: ws.orderNumber, customer: ws.customer, message: msg.value, revisionLabel: ws.revisionId ? "Saved revision" : "Current comparison" });
    const confirmed = await contentDialog({ title: "Preview: exactly what the customer will see", render: (body) => {
      body.append(notice(`This package contains ${plural(pkg.changes.length, "change")} and ${plural(pkg.roster.length, "roster row")} with the columns: ${pkg.columns.join(", ") || "none"}. Nothing else from your files is included.`, "info"),
        packagePreview(pkg));
    }, actions: (close) => [button("Back", { onClick: () => close(false) }), button("Create package", { kind: "primary", icon: "lock", onClick: () => close(true) })] });
    if (!confirmed) return;
    let token;
    try { token = await sealJson(pkg, pass.value); } catch (err) { toast(err.message, { kind: "error" }); return; }
    const record = { reviewId: pkg.reviewId, packageHash, datasetHash: r.datasetHash, revisionId: ws.revisionId, createdAt: pkg.createdAt, changes: pkg.changes.length, rosterRows: pkg.roster.length, passphrase: pass.value, responses: [] };
    if (ws.projectId) { const p = await getProject(ws.projectId); p.reviews = [...(p.reviews || []), record]; await saveProject(p); }
    else state.sessionReviews.push(record);
    showShare(token, pkg, pass.value);
    pass.value = generatePassphrase();
    draw();
  }
}

function showShare(token, pkg, passphrase) {
  const link = `${REVIEW_PAGE}#${token}`;
  const tooLong = link.length > MAX_LINK_CHARS;
  contentDialog({ title: "Review package ready", render: (body) => {
    body.append(el("p", {}, `Review ID `, el("strong", { className: "mono" }, pkg.reviewId), `. Send the customer the file or the link, and the passphrase separately.`));
    body.append(el("div", { className: "share-grid" },
      el("div", { className: "share-box" }, el("h3", {}, "1. File"), el("p", { className: "muted" }, "Attach to an email. The customer opens it on the review page."),
        button("Download review file", { kind: "primary", icon: "download", onClick: () => download(safeFileName(`${pkg.orderName || "order"} review ${pkg.reviewId}`, "rsreview"), token, "application/octet-stream") })),
      el("div", { className: "share-box" }, el("h3", {}, "2. Link"),
        tooLong ? el("p", { className: "muted" }, "This package is too large for a reliable link. Send the file instead, or include fewer rows.")
          : [el("p", { className: "muted" }, `${Math.round(link.length / 1024)} KB link. Some email programs shorten very long links; the file always works.`),
            el("input", { className: "input mono", readOnly: true, value: link, "aria-label": "Review link", on: { focus: (e) => e.target.select() } }),
            button("Copy link", { icon: "copy", onClick: () => copy(link, "Link copied.") })]),
      el("div", { className: "share-box share-box--pass" }, el("h3", {}, "3. Passphrase"), el("p", { className: "mono share-pass" }, passphrase),
        button("Copy passphrase", { icon: "copy", onClick: () => copy(passphrase, "Passphrase copied.") }),
        el("p", { className: "muted" }, "Kept with this review on this device so you can open the customer’s reply."))));
  } });
}

async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg, { kind: "success", timeout: 2500 }); }
  catch { toast("Copy is blocked in this browser. Select the text and copy it manually.", { kind: "warn" }); }
}

export function packagePreview(pkg) {
  const wrap = el("div", { className: "pkg-preview" });
  wrap.append(el("dl", { className: "file-meta" }, ...[["Order", pkg.orderName], ["Order number", pkg.orderNumber], ["Customer", pkg.customer], ["From", pkg.from]].filter(([, v]) => v).map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v)))));
  if (pkg.message) wrap.append(el("blockquote", { className: "pkg-message" }, pkg.message));
  if (pkg.changes.length) wrap.append(el("h3", {}, "Changes to confirm"), el("div", { className: "table-scroll" }, el("table", { className: "preview" },
    el("thead", {}, el("tr", {}, ...["Player", "Field", "Before", "Now"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, ...pkg.changes.map((c) => el("tr", {}, el("td", {}, c.player), el("td", {}, c.field), el("td", { className: "mono" }, c.from), el("td", { className: "mono" }, c.to)))))));
  if (pkg.roster.length) wrap.append(el("h3", {}, "Roster"), el("div", { className: "table-scroll" }, el("table", { className: "preview" },
    el("thead", {}, el("tr", {}, ...pkg.columns.map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, ...pkg.roster.map((row) => el("tr", {}, ...row.map((v) => el("td", {}, v))))))));
  return wrap;
}

async function drawExisting() {
  const { list, project } = await reviewsList();
  const sec = el("section", { className: "section-block", "aria-labelledby": "ap-list" }, el("div", { className: "section-title" }, el("h2", { id: "ap-list" }, "Sent packages and responses"),
    project ? null : el("p", { className: "muted" }, "Not saved: packages for an unsaved comparison are kept only in this tab. Save the project to keep them.")));
  if (!list.length) { sec.append(el("p", { className: "muted" }, "No review packages yet.")); root.append(sec); return; }
  const responseInput = el("input", { type: "file", accept: ".rsresponse,.txt,text/plain", className: "sr-only", tabIndex: -1, "aria-hidden": "true" });
  for (const rv of [...list].reverse()) {
    const current = state.ws.result?.datasetHash === rv.datasetHash;
    const item = el("article", { className: "review-pkg" },
      el("header", {}, el("h3", { className: "mono" }, rv.reviewId), el("span", { className: "muted" }, `Created ${formatDateTime(rv.createdAt)} · ${plural(rv.changes, "change")} · ${plural(rv.rosterRows, "row")} · revision ${shortHash(rv.datasetHash)}`),
        current ? el("span", { className: "status status--ok" }, "Matches open comparison") : el("span", { className: "status status--neutral" }, "Other revision")),
      ...(rv.responses || []).map((resp) => el("div", { className: `response response--${resp.decision}` },
        el("span", { className: `status ${resp.decision === "approved" ? "status--ok" : "status--review"}` }, resp.decision === "approved" ? "Approved by customer" : "Changes requested"),
        el("span", {}, `${resp.reviewerName} · ${formatDateTime(resp.decidedAt)}`), resp.comments ? el("p", {}, `“${resp.comments}”`) : null,
        Object.keys(resp.itemNotes || {}).length ? el("p", { className: "muted" }, `${plural(Object.keys(resp.itemNotes).length, "item note")}: ${Object.entries(resp.itemNotes).map(([, n]) => n).slice(0, 3).join(" · ")}`) : null)),
      el("div", { className: "review-pkg__actions" }, button("Load customer response", { icon: "upload", onClick: () => loadResponse(rv, project) })));
    sec.append(item);
  }
  sec.append(responseInput);
  root.append(sec);
}

async function loadResponse(rv, project) {
  contentDialog({ title: "Load the customer’s response", render: (body, close) => {
    const ta = el("textarea", { className: "input mono", rows: 5, id: "resp-code", placeholder: "RS1.…", spellcheck: false });
    const file = el("input", { type: "file", id: "resp-file", accept: ".rsresponse,.txt,text/plain", className: "input" });
    file.addEventListener("change", async () => { const f = file.files[0]; if (f && f.size < 2_000_000) ta.value = (await f.text()).trim(); });
    const err = el("p", { className: "field__error", hidden: true });
    body.append(el("p", {}, "Open the response file the customer sent back, or paste their response code."),
      el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "resp-file" }, "Response file"), file),
      el("div", { className: "field" }, el("label", { className: "field__label", htmlFor: "resp-code" }, "Or paste the response code"), ta), err,
      el("div", { className: "dialog__foot dialog__foot--inline" }, button("Cancel", { onClick: () => close() }), button("Check and record", { kind: "primary", onClick: async () => {
        err.hidden = true;
        try {
          const resp = await openJson(ta.value, rv.passphrase);
          const v = verifyResponse(resp, rv);
          if (!v.ok) throw new Error(v.reason);
          if ((rv.responses || []).some((x) => x.decidedAt === resp.decidedAt && x.reviewerName === resp.reviewerName)) throw new Error("This response has already been recorded.");
          rv.responses = [...(rv.responses || []), resp];
          if (project) { const p = await getProject(project.id); const target = p.reviews.find((x) => x.reviewId === rv.reviewId); target.responses = rv.responses; await saveProject(p); }
          close();
          toast(resp.decision === "approved" ? `Approval from ${resp.reviewerName} recorded.` : `Change request from ${resp.reviewerName} recorded.`, { kind: "success", timeout: 6000 });
          draw();
        } catch (e) { err.hidden = false; err.textContent = e.message; }
      } })));
  } });
}

void confirmDialog;
