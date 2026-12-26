// LabelGraph engine v1.0. Deterministic. Traces how a change to one piece of exhibition content (an object record, a label,
// a translation, a kiosk screen, a QR code) reaches everything built from it, and decides what can go to print.
export const VERSION = "1.1.0-preview";
export const S = { READY: "ready", UPDATE: "update", WAITING: "waiting", APPROVAL: "approval", BLOCKED: "blocked" };
export const LABEL = { ready: "Ready to print", update: "Needs update", waiting: "Waiting on upstream", approval: "Not approved", blocked: "Blocked" };
export const TONE = { ready: "ok", update: "bad", waiting: "info", approval: "warn", blocked: "bad" };
const RANK = { ready: 0, approval: 1, waiting: 2, update: 3, blocked: 4 };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = s => { if (!DATE.test(s)) return false; const d = new Date(s + "T00:00:00Z"); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };
const str = v => String(v ?? "").trim();
const up = v => str(v).toUpperCase();
const low = v => str(v).toLowerCase();
const rev = v => { const t = str(v); return /^\d{1,6}$/.test(t) ? Number(t) : NaN; };
const YES = ["y", "yes", "true", "1", "x"], NO = ["n", "no", "false", "0"];
const tri = v => { const t = low(v); return t === "" ? null : YES.includes(t) ? true : NO.includes(t) ? false : undefined; };

export function normalize(ws) {
  const m = ws.meta || {};
  return {
    meta: { name: str(m.name), org: str(m.org), exhibition: str(m.exhibition), asOf: str(m.asOf) },
    items: (ws.items || []).map((x, i) => ({ row: i + 1, id: up(x.id), kind: low(x.kind), title: str(x.title), lang: str(x.lang), revRaw: str(x.revision), revision: rev(x.revision), hash: str(x.hash), target: up(x.target), print: tri(x.print), printRaw: str(x.print) })),
    links: (ws.links || []).map((l, i) => ({ row: i + 1, from: up(l.from), to: up(l.to), basedOnRaw: str(l.basedOn), basedOn: rev(l.basedOn), basedOnHash: str(l.basedOnHash) })),
    roles: (ws.roles || []).map((r, i) => ({ row: i + 1, kind: low(r.kind), role: low(r.role) })),
    approvals: (ws.approvals || []).map((a, i) => ({ row: i + 1, id: up(a.id), revRaw: str(a.revision), revision: rev(a.revision), hash: str(a.hash), target: up(a.target), role: low(a.role), name: str(a.name), date: str(a.date), revokedRaw: str(a.revoked), revoked: str(a.revoked) })),
    changes: (ws.changes || []).map((c, i) => ({ row: i + 1, id: up(c.id), revRaw: str(c.revision), revision: rev(c.revision), date: str(c.date), summary: str(c.summary) }))
  };
}

export function validate(n) {
  const errors = [], warnings = [], e = (w, m) => errors.push({ where: w, msg: m });
  const okAsOf = isDate(n.meta.asOf);
  if (!okAsOf) e("Setup", "Enter the review date as a real date, YYYY-MM-DD.");
  const items = new Map();
  for (const x of n.items) {
    const at = `Content row ${x.row}`;
    if (!x.id) e(at, "ID is blank."); else if (items.has(x.id)) e(at, `ID ${x.id} is listed twice.`);
    items.set(x.id, x);
    if (!x.kind) e(at, "Kind is blank.");
    if (!(x.revision >= 1)) e(at, `Revision must be a whole number of 1 or more (got "${x.revRaw}").`);
    if (x.print === undefined) e(at, `Print must be yes, no or blank (got "${x.printRaw}").`);
  }
  const seen = new Set();
  for (const l of n.links) {
    const at = `Built from row ${l.row}`;
    if (!items.has(l.from)) e(at, `${l.from || "(blank)"} is not in the content list.`);
    if (!items.has(l.to)) e(at, `${l.to || "(blank)"} is not in the content list.`);
    if (l.from && l.from === l.to) e(at, `${l.from} cannot be built from itself.`);
    if (!(l.basedOn >= 1)) e(at, `Checked against revision must be a whole number of 1 or more (got "${l.basedOnRaw}").`);
    else if (items.get(l.from)?.revision >= 1 && l.basedOn > items.get(l.from).revision) e(at, `${l.to} says it was checked against ${l.from} revision ${l.basedOn}, but ${l.from} is only at revision ${items.get(l.from).revision}.`);
    const k = l.from + ">" + l.to; if (seen.has(k)) e(at, `The link from ${l.from} to ${l.to} is listed twice.`); seen.add(k);
  }
  const roles = new Map();
  for (const r of n.roles) { if (!r.kind || !r.role) { e(`Approval roles row ${r.row}`, "Kind and role are both needed. Use the role none for content that needs no approval."); continue; } if (!roles.has(r.kind)) roles.set(r.kind, new Set()); roles.get(r.kind).add(r.role); }
  for (const [kind, set] of roles) if (set.has("none") && set.size > 1) e("Approval roles", `${kind} content is listed both as needing no approval (none) and as needing ${[...set].filter(r => r !== "none").join(", ")}. Keep one.`);
  for (const a of n.approvals) {
    const at = `Approvals row ${a.row}`;
    if (!items.has(a.id)) e(at, `${a.id || "(blank)"} is not in the content list.`);
    if (!(a.revision >= 1)) e(at, `Revision must be a whole number of 1 or more (got "${a.revRaw}").`);
    if (!a.role) e(at, "Role is blank.");
    if (!a.name) e(at, "Approver name is blank.");
    if (!isDate(a.date)) e(at, "Date must be a real date, YYYY-MM-DD.");
    else if (okAsOf && a.date > n.meta.asOf) e(at, `Approval dated ${a.date} is after the review date.`);
    if (a.revoked && !isDate(a.revoked) && tri(a.revoked) === undefined) e(at, `Revoked must be a date, yes, no or blank (got "${a.revokedRaw}").`);
  }
  for (const c of n.changes) {
    const at = `Changes row ${c.row}`;
    if (!items.has(c.id)) e(at, `Change names ${c.id || "(blank)"}, which is not in the content list.`);
    else if (!(c.revision >= 1) || c.revision > items.get(c.id).revision) e(at, `Change to ${c.id} names revision "${c.revRaw}", but ${c.id} is at revision ${items.get(c.id).revision}.`);
    if (c.date && !isDate(c.date)) e(at, "Date must be a real date, YYYY-MM-DD.");
  }
  return { errors, warnings, items, roles };
}

const revokedBy = (a, asOf) => { if (!a.revoked) return false; if (isDate(a.revoked)) return a.revoked <= asOf; return tri(a.revoked) === true; };

// Strongly connected components with more than one node are circular "built from" chains.
function circles(ids, links) {
  const adj = new Map(ids.map(i => [i, []]));
  for (const l of links) adj.get(l.from)?.push(l.to);
  let i = 0; const idx = new Map(), lo = new Map(), on = new Set(), st = [], out = [];
  const visit = v => {
    idx.set(v, i); lo.set(v, i); i++; st.push(v); on.add(v);
    for (const w of adj.get(v)) { if (!idx.has(w)) { visit(w); lo.set(v, Math.min(lo.get(v), lo.get(w))); } else if (on.has(w)) lo.set(v, Math.min(lo.get(v), idx.get(w))); }
    if (lo.get(v) === idx.get(v)) { const c = []; let w; do { w = st.pop(); on.delete(w); c.push(w); } while (w !== v); if (c.length > 1) out.push(c.sort()); }
  };
  for (const v of [...ids].sort()) if (!idx.has(v)) visit(v);
  return out;
}

export function analyze(ws) {
  const n = normalize(ws);
  const { errors, warnings, items, roles } = validate(n);
  if (errors.length) return { ok: false, errors, warnings };
  const asOf = n.meta.asOf, ids = [...items.keys()];
  // A QR code depends on the content it opens, so it waits on that content too.
  const edges = [...n.links, ...n.items.filter(x => x.kind === "qr" && items.has(x.target) && x.target !== x.id).map(x => ({ from: x.target, to: x.id, implicit: true }))];
  const res = new Map(ids.map(id => [id, { id, kind: items.get(id).kind, title: items.get(id).title, lang: items.get(id).lang, revision: items.get(id).revision, print: items.get(id).print === true, checks: [], upstream: edges.filter(l => l.to === id).map(l => l.from), downstream: edges.filter(l => l.from === id).map(l => l.to) }]));
  const add = (id, status, msg, action = "") => res.get(id).checks.push({ status, msg, action });
  // 1. Circular chains block their members and everything built from them; unrelated content is unaffected.
  const inCircle = new Set();
  for (const c of circles(ids, edges)) for (const id of c) { inCircle.add(id); add(id, S.BLOCKED, `${c.join(", ")} are each built from another in a circle, so no version can be settled.`, "Fix the built-from links so the circle is broken."); }
  // 2. Each item on its own: QR targets, approval roles and approvals for the current revision.
  for (const x of n.items) {
    if (x.kind === "qr") {
      if (!x.target) add(x.id, S.BLOCKED, "The QR code has no target.", "Record which content the QR code opens.");
      else if (x.target === x.id) add(x.id, S.BLOCKED, "The QR code points to itself.", "Point the QR code at the content it should open.");
      else if (!items.has(x.target)) add(x.id, S.BLOCKED, `The QR code points to ${x.target}, which is not in the content list.`, `Point the QR code at a known item, or add ${x.target}.`);
    }
    const need = roles.get(x.kind);
    if (!need) { add(x.id, S.BLOCKED, `No approval roles are documented for ${x.kind} content.`, `Add the roles that must approve ${x.kind} content, or the role none.`); continue; }
    if (need.has("none")) continue;
    const mine = n.approvals.filter(a => a.id === x.id);
    // When the content records a fingerprint of its text, an approval must name the same fingerprint.
    const sameText = a => !x.hash || a.hash === x.hash;
    // A QR code's approval covers the target it opened when approved.
    const sameTarget = a => x.kind !== "qr" || a.target === x.target;
    for (const role of [...need].sort()) {
      // The newest approval for this role and revision decides: a later revocation is never rescued by an older approval.
      const forRev = mine.filter(a => a.role === role && a.revision === x.revision).sort((p, q) => (p.date < q.date ? 1 : p.date > q.date ? -1 : q.row - p.row));
      if (forRev.length && revokedBy(forRev[0], asOf) && forRev.some(a => a !== forRev[0] && !revokedBy(a, asOf))) { add(x.id, S.APPROVAL, `The newest ${role} approval of revision ${x.revision}, by ${forRev[0].name} on ${forRev[0].date}, was revoked. Earlier approvals do not count after it.`, `Get the ${role} to approve revision ${x.revision} again.`); continue; }
      const wrongTarget = mine.find(a => a.role === role && a.revision === x.revision && !sameTarget(a));
      const good = mine.filter(a => a.role === role && a.revision === x.revision && sameText(a) && sameTarget(a) && !revokedBy(a, asOf));
      if (good.length) { const a = good.sort((p, q) => (p.date < q.date ? 1 : -1))[0]; add(x.id, S.READY, `${a.name} approved revision ${x.revision} as ${role} on ${a.date}.`); continue; }
      const revoked = mine.find(a => a.role === role && a.revision === x.revision && revokedBy(a, asOf));
      const older = mine.filter(a => a.role === role && a.revision < x.revision).sort((p, q) => q.revision - p.revision)[0];
      const otherText = mine.find(a => a.role === role && a.revision === x.revision && !sameText(a));
      if (wrongTarget && !revoked) { add(x.id, S.APPROVAL, wrongTarget.target ? `The ${role} approval was for the QR code opening ${wrongTarget.target}, but it now opens ${x.target}.` : `The ${role} approval does not say which content the QR code opened.`, `Get the ${role} to approve the QR code opening ${x.target}.`); continue; }
      add(x.id, S.APPROVAL, revoked ? `The ${role} approval of revision ${x.revision} by ${revoked.name} was revoked.` : otherText ? `The ${role} approval names text fingerprint ${otherText.hash || "(none)"}, but the current text is ${x.hash}.` : older ? `The ${role} approval is for revision ${older.revision}, but the current revision is ${x.revision}.` : `No ${role} approval for revision ${x.revision}.`, `Get the ${role} to approve revision ${x.revision}.`);
    }
    const stray = mine.filter(a => !need.has(a.role));
    if (stray.length) warnings.push({ where: x.id, msg: `Approvals by ${[...new Set(stray.map(a => a.role))].join(", ")} do not count: that role is not documented for ${x.kind} content.` });
  }
  // 3. Walk the graph from sources down. A stale link means "needs update"; anything not ready upstream leaves its
  //    descendants waiting, because their content may change once the upstream item is settled.
  const status = id => res.get(id).checks.reduce((m, c) => (RANK[c.status] > RANK[m] ? c.status : m), S.READY);
  const done = new Set(), order = [];
  const indeg = new Map(ids.map(id => [id, 0]));
  for (const l of edges) if (!inCircle.has(l.from) || !inCircle.has(l.to)) indeg.set(l.to, indeg.get(l.to) + 1);
  const queue = ids.filter(id => indeg.get(id) === 0).sort();
  while (queue.length) { const id = queue.shift(); order.push(id); done.add(id); for (const l of edges.filter(l => l.from === id)) { if (inCircle.has(l.from) && inCircle.has(l.to)) continue; indeg.set(l.to, indeg.get(l.to) - 1); if (indeg.get(l.to) === 0) queue.push(l.to); } queue.sort(); }
  // Items not reached sit downstream of a circle.
  for (const id of ids) if (!done.has(id)) { order.push(id); }
  for (const id of order) {
    for (const l of edges.filter(l => l.to === id)) {
      const upItem = items.get(l.from), upStatus = res.get(l.from).final;
      if (inCircle.has(l.from) && inCircle.has(id)) continue;
      if (upStatus === undefined) { add(id, S.BLOCKED, `It is built from ${l.from}, which sits on a circular chain.`, `Fix the circle that ${l.from} is on.`); continue; }
      if (!l.implicit && l.basedOn < upItem.revision) {
        const ch = n.changes.filter(c => c.id === l.from && c.revision > l.basedOn).sort((a, b) => a.revision - b.revision);
        add(id, S.UPDATE, `It was checked against ${l.from} revision ${l.basedOn}; ${l.from} is now at revision ${upItem.revision}${ch.length ? ` (${ch.map(c => c.summary || `revision ${c.revision}`).join("; ")})` : ""}.`, `Update it to match ${l.from} revision ${upItem.revision}, then record the new link revision.`);
      }
      if (!l.implicit && l.basedOn === upItem.revision && upItem.hash && l.basedOnHash !== upItem.hash) add(id, S.UPDATE, l.basedOnHash ? `It was checked against ${l.from} text ${l.basedOnHash}, but ${l.from} now has text ${upItem.hash} at the same revision.` : `${l.from} records a text fingerprint (${upItem.hash}), but this link does not say which text it was checked against.`, `Check it against ${l.from}'s current text, then record fingerprint ${upItem.hash} on the link.`);
      if (upStatus === S.BLOCKED) add(id, S.BLOCKED, `It is built from ${l.from}, which is blocked, so this cannot be settled.`, `Clear the block on ${l.from} first.`);
      else if (upStatus !== S.READY) add(id, S.WAITING, `${l.from} is not settled yet (${LABEL[upStatus].toLowerCase()}), so this may still change.`, `Settle ${l.from} first.`);
      else if (l.implicit || (l.basedOn === upItem.revision && (!upItem.hash || l.basedOnHash === upItem.hash))) add(id, S.READY, l.implicit ? `Opens ${l.from}, which is settled.` : `Matches ${l.from} revision ${upItem.revision}.`);
    }
    res.get(id).final = status(id);
  }
  const results = ids.map(id => { const x = res.get(id), st = x.final; return { ...x, status: st, actions: [...new Set(x.checks.filter(c => c.status !== S.READY && c.action).map(c => c.action))] }; });
  const byId = new Map(results.map(x => [x.id, x]));
  // Change impact: everything reachable downstream of each recorded change.
  const reach = id => { const seen = new Set(), st = [id]; while (st.length) { const v = st.pop(); for (const w of byId.get(v).downstream) if (!seen.has(w)) { seen.add(w); st.push(w); } } return [...seen].sort(); };
  const impact = n.changes.map(c => ({ id: c.id, revision: c.revision, date: c.date, summary: c.summary, affected: reach(c.id).map(a => ({ id: a, status: byId.get(a).status })) }));
  const printList = results.filter(x => x.print && x.kind !== "source");
  const counts = Object.fromEntries(Object.values(S).map(s => [s, results.filter(r => r.status === s).length]));
  return { ok: true, version: VERSION, warnings, results, counts, impact, release: printList.filter(x => x.status === S.READY).map(x => x.id), hold: printList.filter(x => x.status !== S.READY).map(x => x.id) };
}
