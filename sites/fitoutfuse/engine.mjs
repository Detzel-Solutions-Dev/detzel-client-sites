// InstallGrid engine v1.0. Deterministic. Decides which rooms an installation crew can actually finish, room by room,
// from kit lists, parts on site, room access, damage reports and room-to-room dependencies. It never reserves part of a kit.
export const VERSION = "1.1.0-preview";
export const S = { READY: "ready", WAITING: "waiting", SHORT: "short", BLOCKED: "blocked", DONE: "complete" };
export const LABEL = { ready: "Ready to install", waiting: "Waiting on another room", short: "Short of parts", blocked: "Blocked", complete: "Complete" };
export const TONE = { ready: "ok", waiting: "info", short: "warn", blocked: "bad", complete: "ok" };
const str = v => String(v ?? "").trim();
const up = v => str(v).toUpperCase();
const low = v => str(v).toLowerCase();
const num = v => {
  if (typeof v === "number") return Number.isFinite(v) && Math.abs(v) <= 1e9 ? v : NaN;
  const t = str(v);
  if (t.length > 20) return NaN;
  let n = NaN;
  if (/^-?\d+(\.\d+)?$/.test(t)) n = Number(t);
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) && Math.abs(n) <= 1e9 ? n : NaN;
};
const YES = ["y", "yes", "true", "1", "x"], NO = ["n", "no", "false", "0"];
const tri = v => { const t = low(v); return t === "" ? null : YES.includes(t) ? true : NO.includes(t) ? false : undefined; };
const whole = n => Number.isInteger(n) && n >= 0;
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + "T00:00:00Z").getTime()) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;

export function normalize(ws) {
  const m = ws.meta || {};
  return {
    meta: { name: str(m.name), company: str(m.company), job: str(m.job), date: str(m.date), crewHoursRaw: str(m.crewHours), crewHours: str(m.crewHours) === "" ? null : num(m.crewHours) },
    rooms: (ws.rooms || []).map((r, i) => ({ row: i + 1, room: up(r.room), name: str(r.name), floor: str(r.floor), statusRaw: low(r.status), status: low(r.status) || "open", priorityRaw: str(r.priority), priority: str(r.priority) === "" ? null : num(r.priority), hoursRaw: str(r.hours), hours: str(r.hours) === "" ? null : num(r.hours), accessRaw: str(r.access), access: tri(r.access), damageRaw: str(r.damage), damage: tri(r.damage), note: str(r.note) })),
    kits: (ws.kits || []).map((k, i) => ({ row: i + 1, room: up(k.room), sku: up(k.sku), desc: str(k.desc), qtyRaw: str(k.qty), qty: num(k.qty) })),
    stock: (ws.stock || []).map((s, i) => ({ row: i + 1, sku: up(s.sku), desc: str(s.desc), onHandRaw: str(s.onHand), onHand: num(s.onHand), location: str(s.location), usableRaw: str(s.usable ?? s.available), usable: tri(s.usable ?? s.available) })),
    deps: (ws.deps || []).map((d, i) => ({ row: i + 1, room: up(d.room), after: up(d.after), reason: str(d.reason) }))
  };
}

export function validate(n) {
  const errors = [], warnings = [], e = (w, m) => errors.push({ where: w, msg: m });
  if (n.meta.date && !isDate(n.meta.date)) e("Setup", `Install day must be a real date, YYYY-MM-DD (got "${n.meta.date}").`);
  if (n.meta.crewHours !== null && !(n.meta.crewHours > 0)) e("Setup", `Crew hours must be a number more than 0, or blank for no limit (got "${n.meta.crewHoursRaw}").`);
  const rooms = new Map();
  for (const r of n.rooms) {
    const at = `Rooms row ${r.row}`;
    if (!r.room) e(at, "Room ID is blank."); else if (rooms.has(r.room)) e(at, `Room ${r.room} is listed twice.`);
    rooms.set(r.room, r);
    if (!r.statusRaw) { e(at, "Status is blank. Record open or complete explicitly."); }
    else if (!["open", "complete"].includes(r.status)) e(at, `Status must be open or complete (got "${r.statusRaw}").`);
    if (r.priority !== null && !whole(r.priority)) e(at, `Priority must be a whole number (got "${r.priorityRaw}").`);
    if (r.hours !== null && !(r.hours > 0)) e(at, `Hours must be a number more than 0 (got "${r.hoursRaw}").`);
    if (r.access === undefined) e(at, `Access must be yes, no or blank (got "${r.accessRaw}").`);
    if (r.damage === undefined) e(at, `Damage must be yes, no or blank (got "${r.damageRaw}").`);
  }
  const kitKeys = new Set();
  for (const k of n.kits) {
    const at = `Kit lists row ${k.row}`;
    if (!rooms.has(k.room)) e(at, `Room ${k.room || "(blank)"} is not in the room list.`);
    if (!k.sku) e(at, "Part number is blank.");
    if (!(Number.isInteger(k.qty) && k.qty > 0)) e(at, `Quantity must be a whole number of 1 or more (got "${k.qtyRaw}").`);
    const kk = k.room + "|" + k.sku; if (k.sku && kitKeys.has(kk)) e(at, `Part ${k.sku} is listed twice for room ${k.room}. Combine the lines.`); kitKeys.add(kk);
  }
  const stock = new Map();
  for (const s of n.stock) {
    const at = `Parts on site row ${s.row}`;
    if (!s.sku) e(at, "Part number is blank."); else if (stock.has(s.sku)) e(at, `Part ${s.sku} is listed twice. Combine the lines.`);
    if (!whole(s.onHand)) e(at, `On hand must be a whole number of 0 or more (got "${s.onHandRaw}").`);
    if (s.usable === undefined) e(at, `Usable must be yes or no when provided (got "${s.usableRaw}").`);
    if (s.usable === false && s.onHand > 0) e(at, "Unavailable or unverified stock cannot be counted as usable on hand. Enter zero or replace with inspected usable quantity.");
    stock.set(s.sku, s);
  }
  for (const d of n.deps) {
    const at = `Room order row ${d.row}`;
    if (!rooms.has(d.room)) e(at, `Room ${d.room || "(blank)"} is not in the room list.`);
    if (!rooms.has(d.after)) e(at, `Room ${d.after || "(blank)"} is not in the room list.`);
    if (d.room && d.room === d.after) e(at, `Room ${d.room} cannot wait on itself.`);
  }
  return { errors, warnings, rooms, stock };
}

// Rooms on a dependency cycle, found with Tarjan's strongly connected components over open rooms.
function cycles(open, deps) {
  const adj = new Map([...open].map(r => [r, []]));
  for (const d of deps) if (adj.has(d.room) && adj.has(d.after)) adj.get(d.room).push(d.after);
  let i = 0; const idx = new Map(), lowl = new Map(), on = new Set(), st = [], out = [];
  const visit = v => {
    idx.set(v, i); lowl.set(v, i); i++; st.push(v); on.add(v);
    for (const w of adj.get(v)) { if (!idx.has(w)) { visit(w); lowl.set(v, Math.min(lowl.get(v), lowl.get(w))); } else if (on.has(w)) lowl.set(v, Math.min(lowl.get(v), idx.get(w))); }
    if (lowl.get(v) === idx.get(v)) { const c = []; let w; do { w = st.pop(); on.delete(w); c.push(w); } while (w !== v); if (c.length > 1) out.push(c.sort()); }
  };
  for (const v of [...adj.keys()].sort()) if (!idx.has(v)) visit(v);
  return out;
}

export function analyze(ws) {
  const n = normalize(ws);
  const { errors, warnings, rooms, stock } = validate(n);
  if (errors.length) return { ok: false, errors, warnings };
  const open = new Set(n.rooms.filter(r => r.status === "open").map(r => r.room));
  const res = new Map(n.rooms.map(r => [r.room, { room: r.room, name: r.name, floor: r.floor, priority: r.priority, hours: r.hours, status: r.status === "complete" ? S.DONE : null, reasons: [], actions: [], parts: [], waitsOn: [] }]));
  const block = (id, msg, action) => { const x = res.get(id); x.status = S.BLOCKED; x.reasons.push(msg); if (action) x.actions.push(action); };
  // 1. Room conditions. Completed rooms are never re-kitted: their parts are already installed.
  for (const r of n.rooms.filter(r => open.has(r.room))) {
    if (r.access === false) block(r.room, "The room is not accessible.", "Confirm access with the site contact.");
    else if (r.access === null) block(r.room, "Access to the room is not confirmed.", "Confirm access with the site contact.");
    if (r.damage === true) block(r.room, "Damage is reported in the room.", "Get the damage cleared or signed off before installing.");
    else if (r.damage === null) block(r.room, "Nobody has recorded whether the room is damage-free.", "Record yes or no for damage after a walk-through.");
    if (!n.kits.some(k => k.room === r.room)) block(r.room, "The room has no kit list, so the parts it needs are unknown.", "Add the room's kit list.");
  }
  // 2. Dependencies: cycles block every room on them; a room waits until every room it follows is complete.
  const inCircle = new Set();
  for (const c of cycles(open, n.deps)) for (const id of c) { inCircle.add(id); block(id, `Rooms ${c.join(", ")} each wait on another in a circle, so none can start.`, "Fix the room order so the circle is broken."); }
  const after = id => n.deps.filter(d => d.room === id).map(d => d.after);
  // A room that waits, directly or through others, on a room in a circle can never start either.
  const doomed = new Set(inCircle);
  for (let grew = true; grew;) { grew = false; for (const id of open) if (!doomed.has(id) && after(id).some(a => doomed.has(a))) { doomed.add(id); grew = true; block(id, `It waits on ${after(id).filter(a => doomed.has(a)).join(" and ")}, which can never start because of a circle in the room order.`, "Fix the room order so the circle is broken."); } }
  for (const id of open) {
    const x = res.get(id), pending = after(id).filter(a => open.has(a));
    x.waitsOn = pending;
    if (pending.length && x.status !== S.BLOCKED) { x.status = S.WAITING; x.reasons.push(`Waits until ${pending.join(" and ")} ${pending.length === 1 ? "is" : "are"} complete.`); }
  }
  // 3. Parts. Rooms that could start now take whole kits in priority order; a kit that cannot be filled takes nothing.
  const left = new Map([...stock].map(([k, s]) => [k, s.onHand]));
  const order = [...open].map(id => rooms.get(id)).sort((a, b) => (a.priority ?? 1e9) - (b.priority ?? 1e9) || (a.room < b.room ? -1 : 1));
  const kitOf = id => n.kits.filter(k => k.room === id);
  const fill = (id, reserve) => {
    const x = res.get(id), kit = kitOf(id);
    const lines = kit.map(k => ({ sku: k.sku, desc: k.desc || stock.get(k.sku)?.desc || "", need: k.qty, available: left.get(k.sku) ?? 0, known: stock.has(k.sku) }));
    const short = lines.filter(l => l.available < l.need);
    if (!short.length && reserve) for (const l of lines) left.set(l.sku, left.get(l.sku) - l.need);
    x.parts = lines.map(l => ({ ...l, short: Math.max(0, l.need - l.available), reserved: !short.length && reserve }));
    return short;
  };
  //    With a crew-hours limit, only rooms that fit in today's plan hold their parts; other ready rooms are checked
  //    against what is left once the plan is set, so no part is shown as held for work nobody has scheduled.
  let hoursLeft = n.meta.crewHours; const today = [], unplanned = [];
  const shortMsg = short => `Short of ${short.map(l => `${l.sku} (needs ${l.need}, ${l.available} left${l.known ? "" : ", not on the parts list"})`).join(", ")}.`;
  const shortAct = short => `Get ${short.map(l => `${l.need - l.available} more ${l.sku}`).join(", ")}, or install a higher-priority room's kit later.`;
  for (const r of order) {
    const x = res.get(r.room);
    if (x.status !== null) continue;
    const short = fill(r.room, false);
    if (short.length) { x.status = S.SHORT; x.reasons.push(shortMsg(short)); x.actions.push(shortAct(short)); continue; }
    x.status = S.READY; x.reasons.push("Accessible, no damage, nothing to wait on, and the whole kit is on site.");
    if (hoursLeft === null) { fill(r.room, true); x.today = true; today.push(r.room); }
    else if (x.hours === null) { x.today = false; unplanned.push(r.room); x.reasons.push("No hours estimate, so it is left out of today's plan and its parts are not held for it."); x.actions.push("Add an hours estimate to plan it."); }
    else if (x.hours <= hoursLeft) { fill(r.room, true); hoursLeft -= x.hours; x.today = true; today.push(r.room); }
    else { x.today = false; unplanned.push(r.room); x.reasons.push(`Ready, but it needs ${x.hours} crew hours and ${hoursLeft} are left today, so its parts are not held for it.`); }
  }
  // A ready room left out of today's plan may lose parts to a room that was planned after it.
  for (const id of unplanned) {
    const x = res.get(id), short = fill(id, false);
    if (short.length) { x.status = S.SHORT; x.reasons.push(`If today's plan goes ahead, it will be short: ${short.map(l => `${l.sku} ${l.available} of ${l.need}`).join(", ")}.`); x.actions.push(shortAct(short)); }
  }
  // IX1: say when equal or missing priorities decided who got scarce parts.
  const pr = id => res.get(id).priority;
  for (const s of order.filter(r => res.get(r.room).status === S.SHORT)) {
    const mine = new Set(kitOf(s.room).map(k => k.sku));
    const tied = today.filter(t => (pr(t) === null || pr(s.room) === null || pr(t) === pr(s.room)) && kitOf(t).some(k => mine.has(k.sku)));
    if (tied.length) { const msg = `${tied.join(" and ")} got the shared parts first only because ${pr(s.room) === null ? `${s.room} has no priority` : `the priorities are equal`} and ${tied.length === 1 ? "its ID sorts" : "their IDs sort"} first.`; res.get(s.room).reasons.push(msg); res.get(s.room).actions.push("Set priorities to choose which room gets the parts."); warnings.push({ where: s.room, msg }); }
  }
  // Waiting rooms: say whether the parts left over would cover them, without reserving anything.
  for (const r of order) {
    const x = res.get(r.room);
    if (x.status !== S.WAITING) continue;
    const short = fill(r.room, false);
    x.reasons.push(short.length ? `Parts left after the ready rooms would also be short: ${short.map(l => `${l.sku} ${l.available} of ${l.need}`).join(", ")}.` : "Parts left after the ready rooms would cover its kit.");
  }
  for (const x of res.values()) if (x.status === S.DONE) x.reasons.push("Marked complete. Its parts are treated as installed.");
  const results = [...res.values()];
  const counts = Object.fromEntries(Object.values(S).map(s => [s, results.filter(r => r.status === s).length]));
  const shortages = [...new Set(results.filter(r => r.status === S.SHORT).flatMap(r => kitOf(r.room).map(k => k.sku)))].sort().map(sku => {
    const need = results.filter(r => r.status === S.SHORT || r.status === S.READY).flatMap(r => kitOf(r.room)).filter(k => k.sku === sku).reduce((a, k) => a + k.qty, 0);
    const have = stock.get(sku)?.onHand ?? 0;
    return { sku, desc: stock.get(sku)?.desc || "", have, need, gap: Math.max(0, need - have) };
  }).filter(x => x.gap > 0);
  return { ok: true, version: VERSION, warnings, results, counts, today, hoursLeft, shortages, leftover: Object.fromEntries(left) };
}
