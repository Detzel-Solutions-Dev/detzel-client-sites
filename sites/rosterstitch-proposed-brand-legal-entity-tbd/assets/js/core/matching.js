/**
 * Record matching: decide which original record and which updated record describe the same
 * player + garment. Row position is never used as identity, and jersey numbers are only a
 * tie-breaker inside a group of records that already share a player identity.
 *
 * Passes (each pass only sees records not matched by an earlier pass):
 *   0. Manual pairs chosen by the user.
 *   1. Player ID (+ team when both files have a team column) — "Exact player ID match".
 *   2. Normalized player name (+ team)                         — "Unique name and team match".
 *   Inside each identity group, garments are paired by product/SKU, then by identical
 *   content, then by supporting fields (number, sizes). Anything still unclear becomes an
 *   AMBIGUOUS group that needs a person to choose.
 *   3. Leftovers produce SUGGESTIONS only (possible spelling corrections, same name on another
 *      team). Suggestions are never applied automatically.
 *
 * Guarantees: each record is used in at most one pair; user-separated pairs are never
 * re-paired automatically; ambiguous records are not reported as added or removed.
 */
import { similarNames } from "./normalization.js";

export const MATCH_METHODS = {
  manual: "Matched manually",
  id: "Exact player ID match",
  idTeam: "Exact player ID and team match",
  name: "Unique name match",
  nameTeam: "Unique name and team match",
  garment: "Same player, same garment",
  identical: "Same player, identical record",
  support: "Same player name; paired by number and sizes",
  single: "Same player; only garment on both versions"
};

const pairKey = (o, u) => `${o}|${u}`;

/**
 * @param {import('./records.js').OrderRecord[]} originals
 * @param {import('./records.js').OrderRecord[]} updates
 * @param {Object} ctx
 * @param {boolean} ctx.useTeam   team column mapped in both files
 * @param {boolean} ctx.usePid    player ID column mapped in both files
 * @param {(r:any)=>string} ctx.signature  normalized content of the compared fields
 * @param {(r:any)=>string} ctx.support    normalized number + sizes, for tie-breaks
 * @param {{pairs?:[string,string][], separated?:[string,string][], rejected?:[string,string][]}} [ctx.overrides]
 * @param {number} [ctx.maxFuzzy]  skip spelling suggestions when leftovers exceed this
 */
export function matchRecords(originals, updates, ctx) {
  const ov = ctx.overrides || {};
  const separated = new Set((ov.separated || []).map(([o, u]) => pairKey(o, u)));
  const rejected = new Set((ov.rejected || []).map(([o, u]) => pairKey(o, u)));
  const oById = new Map(originals.map((r) => [r.id, r]));
  const uById = new Map(updates.map((r) => [r.id, r]));
  const usedO = new Set(), usedU = new Set();
  const pairs = [];
  const ambiguous = [];
  const notes = [];

  const take = (o, u, method, detail) => {
    usedO.add(o.id); usedU.add(u.id);
    pairs.push({ original: o, updated: u, method, explanation: detail || MATCH_METHODS[method] });
  };

  // Pass 0: manual pairs. Invalid or conflicting ones are dropped with a note.
  for (const [oid, uid] of ov.pairs || []) {
    const o = oById.get(oid), u = uById.get(uid);
    if (!o || !u) { notes.push(`A saved manual match no longer fits this data and was skipped.`); continue; }
    if (usedO.has(oid) || usedU.has(uid)) { notes.push(`A record was manually matched twice; only the first match was kept.`); continue; }
    take(o, u, "manual");
  }

  const free = (list, used) => list.filter((r) => !used.has(r.id));

  // Pass 1 + 2: identity groups.
  const runPass = (keyFn, methodSingle, describe) => {
    const og = groupBy(free(originals, usedO), keyFn);
    const ug = groupBy(free(updates, usedU), keyFn);
    for (const [k, os] of og) {
      if (!k) continue;
      const us = ug.get(k);
      if (!us) continue;
      pairGroup(os, us, methodSingle, describe(os[0]));
    }
  };

  const pairGroup = (os, us, methodSingle, groupLabel) => {
    let O = os.filter((r) => !usedO.has(r.id)), U = us.filter((r) => !usedU.has(r.id));
    const allowed = (o, u) => !separated.has(pairKey(o.id, u.id));
    const onePerSide = O.length === 1 && U.length === 1;

    // a) Single record on each side: the classic one-row-per-player roster.
    if (onePerSide) {
      if (allowed(O[0], U[0])) take(O[0], U[0], methodSingle);
      return;
    }
    // b) Same garment key, one on each side.
    pairBy(O, U, (r) => r.keys.garment, allowed, (o, u) => take(o, u, "garment"), true);
    O = O.filter((r) => !usedO.has(r.id)); U = U.filter((r) => !usedU.has(r.id));
    // c) Identical content (true duplicates are interchangeable, pair in source order).
    pairBy(O, U, (r) => ctx.signature(r), allowed, (o, u) => take(o, u, "identical"), false);
    O = O.filter((r) => !usedO.has(r.id)); U = U.filter((r) => !usedU.has(r.id));
    // d) Same garment AND same supporting fields (number + sizes), unique on both sides.
    pairBy(O, U, (r) => r.keys.garment + "\u0001" + ctx.support(r), allowed, (o, u) => take(o, u, "support"), true);
    O = O.filter((r) => !usedO.has(r.id)); U = U.filter((r) => !usedU.has(r.id));
    // e) Same garment, same number (sizes may have changed), unique on both sides.
    pairBy(O, U, (r) => r.keys.garment + "\u0001" + (ctx.numberOf ? ctx.numberOf(r) : ""), allowed, (o, u) => take(o, u, "support"), true);
    O = O.filter((r) => !usedO.has(r.id)); U = U.filter((r) => !usedU.has(r.id));

    if (!O.length || !U.length) return; // leftovers are genuine removals / additions
    // Different garments on each side (e.g. "Away jersey" dropped, "Practice jersey" added)
    // are removals/additions, not a silent product swap.
    const oG = new Set(O.map((r) => r.keys.garment)), uG = new Set(U.map((r) => r.keys.garment));
    const overlap = [...oG].some((g) => uG.has(g));
    if (!overlap && [...oG, ...uG].every(Boolean)) return;
    ambiguous.push({
      originals: O, updated: U,
      reason: `${O.length + U.length} records for ${groupLabel} could belong together in more than one way. Choose the matching records.`
    });
    O.forEach((r) => usedO.add(r.id)); U.forEach((r) => usedU.add(r.id));
  };

  if (ctx.usePid) {
    runPass((r) => (r.keys.pid ? `${ctx.useTeam ? r.keys.team : ""}\u0001${r.keys.pid}` : ""),
      ctx.useTeam ? "idTeam" : "id", (r) => `player ID ${r.keys.pid}`);
  }
  runPass((r) => (r.keys.name ? `${ctx.useTeam ? r.keys.team : ""}\u0001${r.keys.name}` : ""),
    ctx.useTeam ? "nameTeam" : "name", (r) => `“${r.displayName}”`);

  const removed = free(originals, usedO);
  const added = free(updates, usedU);

  // Pass 3: suggestions among leftovers.
  const suggestions = [];
  const maxFuzzy = ctx.maxFuzzy ?? 4000;
  if (removed.length && added.length) {
    if (removed.length > maxFuzzy || added.length > maxFuzzy) {
      notes.push(`Too many unmatched records (${removed.length} removed, ${added.length} added) to look for spelling differences. Check the column mapping.`);
    } else {
      const index = new Map();
      const blockKeys = (r) => {
        const toks = r.keys.name.split(" ").filter(Boolean);
        if (!toks.length) return [];
        const first = toks[0], last = toks[toks.length - 1];
        return [`f:${first.slice(0, 2)}`, `l:${last.slice(0, 2)}`, `e:${r.keys.name.slice(-3)}`, `s:${[...toks].sort().join(" ")}`];
      };
      added.forEach((u) => blockKeys(u).forEach((k) => { if (!index.has(k)) index.set(k, []); index.get(k).push(u); }));
      for (const o of removed) {
        if (!o.keys.name) continue;
        const seen = new Set();
        const cands = [];
        for (const k of blockKeys(o)) for (const u of index.get(k) || []) {
          if (seen.has(u.id)) continue;
          seen.add(u.id);
          if (rejected.has(pairKey(o.id, u.id)) || separated.has(pairKey(o.id, u.id))) continue;
          if (o.keys.garment && u.keys.garment && o.keys.garment !== u.keys.garment) continue;
          if (o.keys.name === u.keys.name) {
            if (ctx.useTeam && o.keys.team !== u.keys.team) {
              cands.push({ u, reason: "Same name on a different team — review required.", rank: 0 });
            }
            continue;
          }
          if (ctx.useTeam && o.keys.team !== u.keys.team) continue;
          if (similarNames(o.keys.name, u.keys.name)) {
            cands.push({ u, reason: "Possible spelling correction — review required.", rank: 1 });
          }
        }
        cands.sort((a, b) => a.rank - b.rank);
        for (const c of cands.slice(0, 3)) suggestions.push({ original: o, updated: c.u, reason: c.reason });
      }
    }
  }

  return { pairs, removed, added, ambiguous, suggestions, notes };
}

function groupBy(list, keyFn) {
  const m = new Map();
  for (const r of list) {
    const k = keyFn(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}

/**
 * Pair records that share a key. With `uniqueOnly`, a key must appear exactly once on each
 * side; otherwise records are paired in source order (used for identical duplicates).
 */
function pairBy(O, U, keyFn, allowed, onPair, uniqueOnly) {
  const og = groupBy(O, keyFn), ug = groupBy(U, keyFn);
  for (const [k, os] of og) {
    const us = ug.get(k);
    if (!us) continue;
    if (uniqueOnly) {
      if (os.length === 1 && us.length === 1 && allowed(os[0], us[0])) onPair(os[0], us[0]);
    } else {
      const usLeft = [...us];
      for (const o of os) {
        const idx = usLeft.findIndex((u) => allowed(o, u));
        if (idx >= 0) onPair(o, usLeft.splice(idx, 1)[0]);
      }
    }
  }
}
