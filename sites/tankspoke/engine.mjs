// CylinderLedger engine v1.1. Deterministic. Rebuilds a customer's own gas-cylinder rental ledger across vendors, accounts and sites
// and checks each rental invoice against it. It never decides what a vendor owes: a difference is "not supported by your records".
export const VERSION = "1.3.0-preview";
export const S = { MATCH: "match", OVER: "over", UNDER: "under", UNKNOWN: "unknown" };
export const LABEL = { match: "Matches your records", over: "Billed more than your records support", under: "Billed less than your records", unknown: "Can't verify" };
export const TONE = { match: "ok", over: "bad", under: "info", unknown: "warn" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = s => { if (!DATE.test(s)) return false; const d = new Date(s + "T00:00:00Z"); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };
const str = v => String(v ?? "").trim();
const up = v => str(v).toUpperCase();
const low = v => str(v).toLowerCase();
const list = v => str(v).split(";").map(x => x.trim()).filter(Boolean);
const num = v => {
  if (typeof v === "number") return Number.isFinite(v) && Math.abs(v) <= 1e9 ? v : NaN;
  // One optional leading minus and dollar sign, then digits; no spaces or signs inside the number.
  const t = String(v ?? "").trim().replace(/^(-?)\$/, "$1");
  let n = NaN;
  if (t.length > 20) return NaN;
  if (/^-?\d+(\.\d+)?$/.test(t)) n = Number(t);
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) && Math.abs(n) <= 1e9 ? n : NaN;
};
// Half up to the cent on the decimal value (1.005 -> 1.01). Totals are rounded once, never per day.
const cents = n => { const r = Number(Math.round(Number(Math.abs(n).toFixed(9) + "e2")) + "e-2"); return n < 0 ? -r : r; };
export const addDays = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const TYPES = { delivery: 1, "transfer in": 1, return: -1, "transfer out": -1, transfer: 0 };
const key = (v, a, g) => `${v}|${a}|${g}`;
// Rates keep their own precision (0.335 stays 0.335) with at least two decimals.
const rt = r => r.toFixed(Math.max(2, (String(r).split(".")[1] || "").length));
const SITE = s => up(s);

export function normalize(ws) {
  const m = ws.meta || {};
  return {
    meta: { name: str(m.name), company: str(m.company), asOf: str(m.asOf), tolerance: str(m.tolerance) === "" ? 1 : num(m.tolerance), idleDays: str(m.idleDays) === "" ? 60 : num(m.idleDays), startAtZero: ["yes", "y", "true", "1"].includes(low(m.startAtZero)) },
    vendors: (ws.vendors || []).map(v => ({ vendor: str(v.vendor), method: low(v.method), allowance: str(v.allowance) === "" ? 0 : num(v.allowance), peakBasis: low(v.peakBasis) })),
    rates: (ws.rates || []).map(r => ({ vendor: str(r.vendor), gas: up(r.gas), rate: num(r.rate) })),
    accounts: (ws.accounts || []).map(a => ({ vendor: str(a.vendor), account: up(a.account), site: str(a.site), sites: list(a.site), aliases: list(a.aliases).map(up) })),
    opening: (ws.opening || []).map(o => ({ vendor: str(o.vendor), account: up(o.account), gas: up(o.gas), date: str(o.date), qty: num(o.qty), site: str(o.site) })),
    events: (ws.events || []).map((e, i) => ({ row: i + 1, id: str(e.id) || `row ${i + 1}`, date: str(e.date), vendor: str(e.vendor), account: up(e.account), gas: up(e.gas), type: low(e.type), qty: str(e.qty) === "" ? (str(e.serial) ? 1 : NaN) : num(e.qty), serial: up(e.serial), doc: str(e.doc), site: str(e.site), toSite: str(e.toSite), seqRaw: str(e.sequence), sequence: str(e.sequence) === "" ? null : num(e.sequence) })),
    invoices: (ws.invoices || []).map(v => ({ invoice: str(v.invoice), vendor: str(v.vendor), account: up(v.account), gas: up(v.gas), from: str(v.from), to: str(v.to), billedQty: str(v.billedQty) === "" ? NaN : num(v.billedQty), billed: num(v.billed) }))
  };
}

export function validate(n) {
  const errors = [], warnings = [], e = (w, m) => errors.push({ where: w, msg: m });
  if (!isDate(n.meta.asOf)) e("Setup", "Enter the review date as a real date, YYYY-MM-DD.");
  if (!(n.meta.tolerance >= 0)) e("Setup", "Enter a tolerance in dollars (0 or more).");
  if (!(n.meta.idleDays > 0)) e("Setup", "Enter the idle-cylinder threshold in days.");
  const vendors = new Map();
  n.vendors.forEach((v, i) => { const at = `Vendors row ${i + 1}`; if (!v.vendor) e(at, "Vendor is blank."); else if (vendors.has(v.vendor.toLowerCase())) e(at, `Vendor ${v.vendor} is listed twice.`); vendors.set(v.vendor.toLowerCase(), v); if (!["daily", "peak", "end"].includes(v.method)) e(at, `Billing method must be daily, peak or end (got "${v.method}").`); if (!(Number.isInteger(v.allowance) && v.allowance >= 0)) e(at, "Allowance must be a whole number of 0 or more."); if (v.peakBasis && !["closing", "intraday"].includes(v.peakBasis)) e(at, `Peak counted at must be closing, intraday or blank (got "${v.peakBasis}").`); });
  const rates = new Map();
  n.rates.forEach((r, i) => { const at = `Rates row ${i + 1}`; if (!vendors.has(r.vendor.toLowerCase())) e(at, `Vendor ${r.vendor || "(blank)"} is not in the vendor list.`); if (!r.gas) e(at, "Gas and size is blank."); if (!(r.rate >= 0)) e(at, "Rate must be a number of 0 or more."); const k = r.vendor.toLowerCase() + "|" + r.gas; if (rates.has(k)) e(at, `There are two rates for ${r.vendor} ${r.gas}.`); rates.set(k, r.rate); });
  // Accounts are keyed by vendor and account number; aliases match exactly after trimming and ignoring case, never fuzzily.
  const accts = new Map(), alias = new Map();
  n.accounts.forEach((a, i) => {
    const at = `Accounts row ${i + 1}`, v = a.vendor.toLowerCase();
    if (!vendors.has(v)) e(at, `Vendor ${a.vendor || "(blank)"} is not in the vendor list.`);
    if (!a.account) e(at, "Account is blank.");
    const k = v + "|" + a.account; if (accts.has(k)) e(at, `Account ${a.account} is listed twice for ${a.vendor}.`); accts.set(k, a);
    for (const name of [a.account, ...a.aliases]) { const ak = v + "|" + name; const prev = alias.get(ak); if (prev && prev !== a.account) e(at, `${name} is used for both ${prev} and ${a.account} at ${a.vendor}.`); alias.set(ak, a.account); }
  });
  const openingKeys = new Set();
  n.opening.forEach((o, i) => { const at = `Opening balances row ${i + 1}`; if (!isDate(o.date)) e(at, "Date must be a real date, YYYY-MM-DD."); if (!(o.qty >= 0) || !Number.isInteger(o.qty)) e(at, "Quantity must be a whole number of 0 or more."); const acc = accts.get(o.vendor.toLowerCase() + "|" + (alias.get(o.vendor.toLowerCase() + "|" + o.account) || o.account)); if (!acc) e(at, `Account ${o.account} is not in the account list for ${o.vendor}.`); else if (o.site && acc.sites.length && !acc.sites.some(s => SITE(s) === SITE(o.site))) e(at, `Site ${o.site} is not one of account ${acc.account}'s sites.`); else if (!o.site && acc.sites.length > 1) e(at, `Account ${acc.account} has several sites, so the opening balance needs a site.`); if (acc) { const snapshot = [low(o.vendor), acc.account, o.gas, o.date, SITE(o.site || acc.sites[0] || "-")].join("|"); if (openingKeys.has(snapshot)) e(at, "Repeated opening balance for the same supplier, account, gas, site and date. Consolidate it to one verified row."); openingKeys.add(snapshot); } if (isDate(o.date) && isDate(n.meta.asOf) && (o.date > n.meta.asOf || daysBetween(o.date, n.meta.asOf) > 730)) e(at, "Opening balance must be on or before the review date, and within the supported 730-day review window."); });
  n.events.forEach((x, i) => { const at = `Movements row ${i + 1}`; if (!(x.type in TYPES)) e(at, `Type must be delivery, return, transfer, transfer in or transfer out (got "${x.type}").`); if (!(x.qty > 0) || !Number.isInteger(x.qty)) e(at, "Quantity must be a whole number of 1 or more."); if (x.date && !isDate(x.date)) e(at, `"${x.date}" is not a real date. Leave it blank if the date is unknown.`); if (isDate(x.date) && isDate(n.meta.asOf) && (x.date > n.meta.asOf || daysBetween(x.date, n.meta.asOf) > 730)) e(at, `Movement ${x.id} is outside the supported 730-day review window.`); if (x.seqRaw && !(Number.isInteger(x.sequence) && x.sequence >= 0)) e(at, `Sequence must be a whole number (got "${x.seqRaw}").`); if (x.serial && x.qty !== 1) e(at, `Movement ${x.id} names serial ${x.serial}, so its quantity must be 1.`); });
  n.invoices.forEach((v, i) => { const at = `Invoices row ${i + 1}`; if (!v.invoice) e(at, "Invoice number is blank."); if (!isDate(v.from) || !isDate(v.to)) e(at, "Period dates must be real dates, YYYY-MM-DD."); else if (v.to < v.from) e(at, "Period ends before it starts."); if (!(v.billed >= 0)) e(at, "Billed amount must be a number."); if (!vendors.has(v.vendor.toLowerCase())) e(at, `Vendor ${v.vendor || "(blank)"} is not in the vendor list.`); });
  return { errors, warnings, vendors, rates, accts, alias };
}

export function analyze(ws) {
  const n = normalize(ws);
  const { errors, warnings, vendors, rates, accts, alias } = validate(n);
  if (errors.length) return { ok: false, errors, warnings };
  const asOf = n.meta.asOf;
  const exceptions = [], unknownFrom = new Map(), provisional = new Map(), flags = new Map();
  const flag = (k, d, msg) => { if (!flags.has(k)) flags.set(k, []); flags.get(k).push({ date: d, msg }); };
  const markUnknown = (k, d, msg, code) => { if (!unknownFrom.has(k) || unknownFrom.get(k).date > d) unknownFrom.set(k, { date: d, msg, code }); };
  const resolve = (v, a) => alias.get(v + "|" + a);
  const siteOf = (acct, s) => { if (!acct.sites.length) return s ? SITE(s) : "-"; if (!s) return SITE(acct.sites[0]); const hit = acct.sites.find(x => SITE(x) === SITE(s)); return hit ? SITE(hit) : null; };
  const streams = new Map();
  const stream = k => { if (!streams.has(k)) streams.set(k, { opening: null, open: new Map(), byDay: new Map() }); return streams.get(k); };
  for (const o of n.opening) {
    const v = o.vendor.toLowerCase(), account = resolve(v, o.account), acct = accts.get(v + "|" + account), s = stream(key(v, account, o.gas));
    if (s.opening && s.opening.date !== o.date) s.openingConflict = true;
    s.opening = s.opening && s.opening.date < o.date ? s.opening : { date: o.date };
    const site = siteOf(acct, o.site); s.open.set(site, (s.open.get(site) || 0) + o.qty);
  }
  // Duplicate movement IDs within a vendor: an exact repeat is ignored, a different payload with the same ID blocks.
  const byId = new Map(), events = [];
  const sig = x => JSON.stringify([x.date, x.account, x.gas, x.type, x.qty, x.serial, x.doc, SITE(x.site), SITE(x.toSite), x.sequence]);
  for (const x of n.events) {
    const k = x.vendor.toLowerCase() + "|" + x.id, prev = byId.get(k);
    if (!prev) { byId.set(k, x); events.push(x); continue; }
    if (sig(prev) === sig(x)) { exceptions.push({ kind: "review", code: "EXACT_DUPLICATE_IGNORED", ref: x.id, msg: `Movement ${x.id} appears twice with identical details. The repeat was ignored.` }); continue; }
    exceptions.push({ kind: "unknown", code: "CONFLICTING_DUPLICATE_EVENT_ID", ref: x.id, msg: `Movement ${x.id} appears twice with different details, so neither can be trusted.` });
    for (const y of [prev, x]) { const v = y.vendor.toLowerCase(), a = resolve(v, y.account); if (a) markUnknown(key(v, a, y.gas), "0000-00-00", `Movement ${x.id} appears twice with different details.`, "CONFLICTING_DUPLICATE_EVENT_ID"); }
    prev.conflict = true;
  }
  const holder = new Map();
  const order = (a, b) => (a.date || "0000") < (b.date || "0000") ? -1 : (a.date || "0000") > (b.date || "0000") ? 1 : (a.sequence ?? 1e9) - (b.sequence ?? 1e9) || TYPES[b.type] - TYPES[a.type] || (a.id < b.id ? -1 : 1);
  for (const x of [...events].sort(order)) {
    if (x.conflict) continue;
    const v = x.vendor.toLowerCase();
    if (!vendors.has(v)) { exceptions.push({ kind: "unknown", code: "UNKNOWN_VENDOR", ref: x.id, msg: `Movement ${x.id} names vendor "${x.vendor}", which is not in the vendor list.` }); continue; }
    const account = resolve(v, x.account), acct = accts.get(v + "|" + account);
    if (!acct) {
      exceptions.push({ kind: "unknown", code: "UNKNOWN_ACCOUNT_ALIAS", ref: x.id, msg: `Movement ${x.id} uses account ${x.account || "(blank)"}, which is not a known ${x.vendor} account or alias. It was not matched to any account.` });
      for (const a of n.accounts.filter(a => a.vendor.toLowerCase() === v)) { const k = key(v, a.account, x.gas); if (!provisional.has(k)) provisional.set(k, `Movement ${x.id} could not be matched to an account, so this result is provisional.`); }
      continue;
    }
    const k = key(v, account, x.gas);
    if (!x.date) { exceptions.push({ kind: "unknown", code: "MISSING_DATE", ref: x.id, msg: `Movement ${x.id} (${x.type} of ${x.qty} ${x.gas}) has no date.` }); markUnknown(k, "0000-00-00", `Movement ${x.id} has no date.`, "MISSING_DATE"); continue; }
    if (!x.site && acct.sites.length > 1) { exceptions.push({ kind: "unknown", code: "MISSING_SITE", ref: x.id, msg: `Movement ${x.id} does not say which of account ${account}'s sites it was at.` }); markUnknown(k, x.date, `Movement ${x.id} has no site.`, "MISSING_SITE"); continue; }
    const site = siteOf(acct, x.site);
    if (site === null) { exceptions.push({ kind: "unknown", code: "UNKNOWN_SITE", ref: x.id, msg: `Movement ${x.id} names site ${x.site}, which is not one of account ${account}'s sites.` }); markUnknown(k, x.date, `Movement ${x.id} names an unknown site.`, "UNKNOWN_SITE"); continue; }
    let to = null;
    if (x.type === "transfer") {
      to = x.toSite ? siteOf(acct, x.toSite) : null;
      if (!x.toSite || to === null || !acct.sites.length) { exceptions.push({ kind: "unknown", code: "UNKNOWN_DESTINATION_SITE", ref: x.id, msg: `Transfer ${x.id} goes to ${x.toSite || "no site"}, which is not one of account ${account}'s sites. Transfers between accounts must be recorded as a return and a delivery.` }); markUnknown(k, x.date, `Transfer ${x.id} has an unknown destination site.`, "UNKNOWN_DESTINATION_SITE"); continue; }
    }
    let target = k, tsite = site;
    if (x.serial) {
      const sk = v + "|" + x.serial, held = holder.get(sk);
      const conflict = (code, msg) => { exceptions.push({ kind: "unknown", code, ref: x.id, msg }); markUnknown(k, x.date, msg, code); if (held) markUnknown(key(held.vendor, held.account, held.gas), x.date, msg, code); };
      if (TYPES[x.type] > 0) {
        if (held) conflict("SERIAL_ALREADY_HELD", `Cylinder ${x.serial} was delivered on ${x.date} while your records show it already on account ${held.account}.`);
        holder.set(sk, { vendor: v, account, gas: x.gas, site, since: x.date });
      } else if (!held) conflict("SERIAL_NOT_DELIVERED", `Cylinder ${x.serial} was ${x.type === "transfer" ? "transferred" : "returned"} on ${x.date}, but there is no delivery of it in your records.`);
      else if (held.gas !== x.gas) conflict("SERIAL_GAS_MISMATCH", `Cylinder ${x.serial} was delivered as ${held.gas} but moved as ${x.gas} on ${x.date}.`);
      else if (held.account !== account) {
        conflict("WRONG_ACCOUNT_RETURN", `Cylinder ${x.serial} was held on account ${held.account} but ${x.type === "transfer" ? "transferred" : "returned"} under account ${account} on ${x.date}. The supplier may credit the wrong account, so neither account can be checked until this is settled.`);
        // Physically the cylinder left the account that held it: book the movement there.
        target = key(held.vendor, held.account, held.gas); tsite = held.site;
        if (TYPES[x.type] < 0) holder.delete(sk);
      } else if (held.site !== site) {
        conflict("SERIAL_SITE_MISMATCH", `Cylinder ${x.serial} was at ${held.site} but ${x.type === "transfer" ? "transferred" : "returned"} from ${site} on ${x.date}.`);
        tsite = held.site;
        if (TYPES[x.type] < 0) holder.delete(sk);
      } else if (TYPES[x.type] < 0) holder.delete(sk);
      else held.site = to;
    }
    const s = stream(target);
    if (!s.byDay.has(x.date)) s.byDay.set(x.date, []);
    s.byDay.get(x.date).push({ id: x.id, type: x.type, qty: x.qty, site: tsite, to, sequence: x.sequence });
  }
  // Daily closing counts per stream, site by site. Same-day movements are applied in sequence order; without a full,
  // distinct sequence the day is valid only if no possible order would take a site below zero.
  const closes = new Map();
  for (const [k, s] of streams) {
    const days = [...s.byDay.keys()].sort();
    const start = s.opening ? s.opening.date : days[0];
    if (!start) continue;
    const bal = new Map(s.open), map = new Map();
    if (s.openingConflict) markUnknown(k, start, "The opening balances for this account and gas have different dates, so the starting count is unclear.", "OPENING_DATES_DIFFER");
    if (!s.opening) { if (n.meta.startAtZero) flag(k, start, "No opening balance is recorded, so the ledger starts at zero on the first movement, as your setup allows."); else markUnknown(k, start, "No opening balance is recorded, so what was held before the first movement is unknown.", "NO_OPENING_BALANCE"); }
    for (const d of days) if (d < start) markUnknown(k, d, `Movements on ${d} are before the opening balance date ${start}.`, "BEFORE_OPENING");
    const total = () => [...bal.values()].reduce((a, b) => a + b, 0);
    for (let d = start; d <= asOf; d = addDays(d, 1)) {
      const ms = s.byDay.get(d) || [], startTotal = total();
      const deltas = m => m.type === "transfer" ? [[m.site, -m.qty], [m.to, m.qty]] : [[m.site, TYPES[m.type] * m.qty]];
      const seqs = ms.map(m => m.sequence), ordered = ms.length < 2 || (seqs.every(q => q !== null) && new Set(seqs).size === seqs.length);
      let high = startTotal, mixed = false, bad = null;
      if (ordered) {
        for (const m of [...ms].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0))) {
          for (const [site, q] of deltas(m)) { bal.set(site, (bal.get(site) || 0) + q); if (bal.get(site) < 0 && !bad) bad = { site, id: m.id, q: bal.get(site) }; }
          high = Math.max(high, total());
        }
      } else {
        const ins = ms.some(m => TYPES[m.type] > 0 || m.type === "transfer"), outs = ms.some(m => TYPES[m.type] < 0 || m.type === "transfer");
        mixed = ins && outs;
        // Worst case: every decrease before any increase.
        const worst = new Map(bal);
        for (const m of ms) for (const [site, q] of deltas(m)) if (q < 0) worst.set(site, (worst.get(site) || 0) + q);
        const worstNeg = [...worst].find(([, q]) => q < 0);
        for (const m of ms) for (const [site, q] of deltas(m)) bal.set(site, (bal.get(site) || 0) + q);
        const finalNeg = [...bal].find(([, q]) => q < 0);
        if (finalNeg) bad = { site: finalNeg[0], id: ms.map(m => m.id).join(", "), q: finalNeg[1] };
        else if (worstNeg) {
          exceptions.push({ kind: "unknown", code: "UNRESOLVED_EVENT_ORDER", ref: ms.map(m => m.id).join(", "), msg: `${ms.map(m => m.id).join(", ")} on ${d} could be in an order that leaves fewer than zero cylinders at ${worstNeg[0]}. Add a sequence number to say which came first.` });
          markUnknown(k, d, `The order of same-day movements on ${d} is not recorded, and one order would be impossible.`, "UNRESOLVED_EVENT_ORDER");
        }
        high = mixed ? Math.max(total(), startTotal + ms.reduce((a, m) => a + (TYPES[m.type] > 0 ? m.qty : 0), 0)) : total();
      }
      if (bad) {
        exceptions.push({ kind: "unknown", code: "NEGATIVE_SITE_BALANCE", ref: bad.id, msg: `${k.split("|").slice(1).join(" ")}: on ${d}, ${bad.id} leaves ${bad.q} cylinders at ${bad.site}. A delivery record is probably missing.` });
        markUnknown(k, d, `Returns on ${d} are more than the cylinders on hand at ${bad.site}. A delivery record is probably missing.`, "NEGATIVE_SITE_BALANCE");
        for (const [site, q] of bal) if (q < 0) bal.set(site, 0);
      }
      map.set(d, { close: total(), high, mixed, sites: Object.fromEntries(bal) });
    }
    closes.set(k, map);
  }
  // Invoice checks. The same invoice line listed twice is never counted twice.
  const lineKey = v => [low(v.vendor), up(v.invoice), resolve(low(v.vendor),v.account) || v.account, v.gas, v.from, v.to].join("|");
  const lineCount = new Map(); for (const v of n.invoices) lineCount.set(lineKey(v), (lineCount.get(lineKey(v)) || 0) + 1);
  const invoices = n.invoices.map(v => {
    const vk = v.vendor.toLowerCase(), account = resolve(vk, v.account) || v.account, k = key(vk, account, v.gas), vend = vendors.get(vk), rate = rates.get(vk + "|" + v.gas);
    const out = { ...v, account, site: accts.get(vk + "|" + account)?.site || "", method: vend.method, reasons: [], flags: [], expected: null, expectedQty: null, diff: null };
    const unk = (msg, code) => { out.status = S.UNKNOWN; out.reasons.push(msg); if (code) out.flags.push(code); return out; };
    if (lineCount.get(lineKey(v)) > 1) return unk(`Invoice ${v.invoice} lists this account, gas and period more than once. Check it is not billed twice.`, "DUPLICATE_INVOICE_LINE");
    if (!accts.has(vk + "|" + account)) return unk(`Account ${v.account} is not one of your ${v.vendor} accounts.`, "UNKNOWN_ACCOUNT_ALIAS");
    if (rate === undefined) return unk(`There is no ${v.vendor} rate for ${v.gas}.`, "MISSING_RATE");
    const map = closes.get(k);
    if (!map || !map.has(v.from) || !map.has(v.to)) return unk(`Your records do not cover ${v.from} to ${v.to} for this account and gas.`, "PERIOD_NOT_COVERED");
    const u = unknownFrom.get(k);
    if (u && u.date <= v.to) return unk(u.msg, u.code);
    let qty = 0, peak = 0, peakHigh = 0, mixed = false;
    for (let d = v.from; d <= v.to; d = addDays(d, 1)) { const c = map.get(d); qty += c.close; peak = Math.max(peak, c.close); peakHigh = Math.max(peakHigh, c.high); mixed = mixed || c.mixed; }
    const days = daysBetween(v.from, v.to) + 1;
    if (vend.method === "daily") { out.expectedQty = qty; out.expected = cents(qty * rate); out.reasons.push(`${qty} cylinder-days (daily closing count, ${days} days) × $${rt(rate)} = $${out.expected.toFixed(2)}.`); }
    else {
      const base = vend.method === "peak" ? peak : map.get(v.to).close;
      out.expectedQty = Math.max(0, base - vend.allowance); out.expected = cents(out.expectedQty * rate);
      out.reasons.push(`${vend.method === "peak" ? "Highest daily closing count" : "Count at period end"} ${base}${vend.allowance ? ` minus ${vend.allowance} free` : ""} = ${out.expectedQty} × $${rt(rate)} = $${out.expected.toFixed(2)}.`);
      if (vend.method === "peak" && peakHigh > peak) {
        const alt = cents(Math.max(0, peakHigh - vend.allowance) * rate);
        if (vend.peakBasis === "intraday") { out.expectedQty = Math.max(0, peakHigh - vend.allowance); out.expected = alt; out.reasons.push(`This supplier counts the peak during the day: ${peakHigh}${vend.allowance ? ` minus ${vend.allowance} free` : ""} = ${out.expectedQty} × $${rt(rate)} = $${alt.toFixed(2)}.`); }
        else if (vend.peakBasis !== "closing") { out.altExpected = alt; out.reasons.push(`The highest count during the day was ${peakHigh}${mixed ? ", if a same-day delivery came before the return" : ""}, which would make the charge $${alt.toFixed(2)}. Record whether this supplier counts the peak at closing or during the day.`); }
      }
    }
    out.diff = cents(v.billed - out.expected);
    const tol = n.meta.tolerance;
    const qtyOff = !Number.isNaN(v.billedQty) && out.expectedQty !== null && v.billedQty !== out.expectedQty;
    if (out.altExpected !== undefined) { out.status = S.UNKNOWN; out.flags.push("PEAK_BASIS_UNKNOWN"); out.reasons.push("Your records support two different peaks, so the charge cannot be confirmed until the supplier's counting point is known."); }
    else if (qtyOff && Math.abs(out.diff) <= tol) { out.status = S.UNKNOWN; out.flags.push("INVOICE_QUANTITY_MISMATCH"); out.reasons.push(`The amount matches, but the invoice counts ${v.billedQty} where your records count ${out.expectedQty}. Ask the supplier how the amount was worked out.`); }
    else if (Math.abs(out.diff) <= tol) { out.status = S.MATCH; out.reasons.push(`Billed $${v.billed.toFixed(2)}, within $${tol.toFixed(2)} of your records.`); }
    else if (out.diff > 0) { out.status = S.OVER; out.flags.push("INVOICE_AMOUNT_MISMATCH"); out.reasons.push(`Billed $${v.billed.toFixed(2)}: $${out.diff.toFixed(2)} more than your records support. This is a question for the vendor, not a confirmed overcharge.`); }
    else { out.status = S.UNDER; out.flags.push("INVOICE_AMOUNT_MISMATCH"); out.reasons.push(`Billed $${v.billed.toFixed(2)}: $${(-out.diff).toFixed(2)} less than your records. The vendor may bill the rest later.`); }
    if (qtyOff && out.status !== S.UNKNOWN) { out.flags.push("INVOICE_QUANTITY_MISMATCH"); out.reasons.push(`The invoice counts ${v.billedQty}; your records count ${out.expectedQty}.`); }
    for (const f of flags.get(k) || []) if (f.date >= v.from && f.date <= v.to) out.reasons.push(f.msg);
    // An unmatched movement at this vendor could belong here: the result stands only provisionally.
    if (provisional.has(k)) { out.provisional = { status: out.status, expected: out.expected }; out.status = S.UNKNOWN; out.flags.push("UNKNOWN_ACCOUNT_ALIAS"); out.reasons.push(`${provisional.get(k)} Provisionally, your records support $${out.expected.toFixed(2)}.`); }
    return out;
  });
  // Holdings and idle cylinders.
  const holdings = [];
  for (const [k, map] of closes) {
    const [v, account, gas] = k.split("|"), vend = vendors.get(v), a = accts.get(v + "|" + account), rate = rates.get(v + "|" + gas);
    const day = map.get(asOf), now = day?.close ?? 0, s = streams.get(k), unknown = unknownFrom.has(k) || provisional.has(k);
    const moves = [...s.byDay.keys()].sort(), last = moves.at(-1) || s.opening?.date;
    const idle = !unknown && now > 0 && last && daysBetween(last, asOf) >= n.meta.idleDays;
    const monthly = rate === undefined || unknown ? null : vend.method === "daily" ? cents(now * rate * 30) : cents(Math.max(0, now - vend.allowance) * rate);
    holdings.push({ vendor: vend.vendor, account, site: a?.site || "", gas, onHand: now, sites: day?.sites || {}, lastMove: last, lastIsOpening: !moves.length, idle, idleDays: last ? daysBetween(last, asOf) : null, monthly, unknown });
  }
  holdings.sort((x, y) => (x.site + x.vendor + x.gas < y.site + y.vendor + y.gas ? -1 : 1));
  // Lines listed more than once count once in the billed total; the repeats are shown separately.
  const seenLine = new Set(), dup = []; for (const [i, v] of n.invoices.entries()) { const k = lineKey(v); if (seenLine.has(k)) dup.push(invoices[i]); else seenLine.add(k); }
  const totals = { billed: cents(invoices.filter(x => !dup.includes(x)).reduce((s, x) => s + x.billed, 0)), duplicateBilled: cents(dup.reduce((s, x) => s + x.billed, 0)), duplicateLines: dup.length, over: cents(invoices.filter(x => x.status === S.OVER).reduce((s, x) => s + x.diff, 0)), idleMonthly: cents(holdings.filter(h => h.idle && h.monthly).reduce((s, h) => s + h.monthly, 0)) };
  const counts = Object.fromEntries(Object.values(S).map(s => [s, invoices.filter(x => x.status === s).length]));
  return { ok: true, version: VERSION, warnings, invoices, holdings, exceptions, totals, counts, closes };
}

// Plain-text vendor question for one invoice line. The person edits and sends it themselves.
export function vendorQuery(inv, company) {
  if (inv.status !== S.OVER && inv.status !== S.UNKNOWN) return "";
  const lines = [`Invoice ${inv.invoice}, account ${inv.account}${inv.site ? ` (${inv.site})` : ""}, ${inv.gas}, ${inv.from} to ${inv.to}`, ""];
  if (inv.status === S.OVER) lines.push(`The invoice bills $${inv.billed.toFixed(2)}. Our delivery and return records support $${inv.expected.toFixed(2)} for this period, a difference of $${inv.diff.toFixed(2)}.`);
  else lines.push(`We could not reconcile this invoice with our records.`);
  lines.push("", "Our working:", ...inv.reasons.map(r => `- ${r.replace(/your records/g, "our records")}`), "", "Could you send the cylinder-level detail you used for this charge, so we can find where our records differ?", "", "Thank you,", company || "");
  return lines.join("\n");
}
