/**
 * Review decisions on comparison rows (confirm / flag / ignore + notes).
 *
 * Decisions belong to one dataset hash. If the user imports a different file, changes the
 * mapping or the comparison options, the hash changes and old decisions are not applied.
 * Decisions survive filter changes because they are keyed by stable row keys, not positions.
 */

export const DECISIONS = {
  confirmed: "Confirmed",
  flagged: "Flagged",
  ignored: "Ignored"
};

export function createReviewState(datasetHash) {
  return { datasetHash, decisions: {}, history: [] };
}

/** Use stored decisions only when they were made for this exact dataset. */
export function adoptReviewState(stored, datasetHash) {
  if (stored && stored.datasetHash === datasetHash) return { state: stored, discarded: 0 };
  const discarded = stored ? Object.keys(stored.decisions || {}).length : 0;
  return { state: createReviewState(datasetHash), discarded };
}

function record(state, keys) {
  state.history.push(keys.map((k) => [k, state.decisions[k] ? { ...state.decisions[k] } : null]));
  if (state.history.length > 200) state.history.shift();
}

export function setDecision(state, keys, status, note) {
  const list = Array.isArray(keys) ? keys : [keys];
  record(state, list);
  const at = new Date().toISOString();
  for (const k of list) {
    const prev = state.decisions[k] || {};
    if (status === null) {
      if (prev.note) state.decisions[k] = { note: prev.note, at };
      else delete state.decisions[k];
    } else {
      state.decisions[k] = { ...prev, status, at, ...(note !== undefined ? { note } : {}) };
    }
  }
  return state;
}

export function setNote(state, key, note) {
  record(state, [key]);
  const prev = state.decisions[key] || {};
  const clean = String(note || "").slice(0, 2000);
  if (!clean && !prev.status) delete state.decisions[key];
  else state.decisions[key] = { ...prev, note: clean, at: new Date().toISOString() };
  return state;
}

export function undo(state) {
  const last = state.history.pop();
  if (!last) return false;
  for (const [k, prev] of last) {
    if (prev) state.decisions[k] = prev; else delete state.decisions[k];
  }
  return true;
}

export function resetReview(state) {
  state.decisions = {};
  state.history = [];
  return state;
}

export function statusOf(state, key) {
  return state?.decisions?.[key]?.status || null;
}

/** Rows that still need attention: not confirmed or ignored, and not plain unchanged rows. */
export function isUnresolved(state, row) {
  if (row.category === "unchanged") return false;
  const s = statusOf(state, row.key);
  return s !== "confirmed" && s !== "ignored";
}

export function reviewProgress(state, rows) {
  const actionable = rows.filter((r) => r.category !== "unchanged");
  let confirmed = 0, flagged = 0, ignored = 0;
  for (const r of actionable) {
    const s = statusOf(state, r.key);
    if (s === "confirmed") confirmed++; else if (s === "flagged") flagged++; else if (s === "ignored") ignored++;
  }
  const done = confirmed + ignored;
  return { total: actionable.length, confirmed, flagged, ignored, open: actionable.length - done,
    percent: actionable.length ? Math.round((done / actionable.length) * 100) : 100 };
}
