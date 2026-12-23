/**
 * In-memory application state. Roster data lives here (in this tab) until the user saves a
 * project. Views subscribe to change events through `bus`.
 *
 * Accounts and access are checked in access.js (free test, 30-day trial, full access).
 */
import { loadSettings } from "./features/settings.js";

export const entitlements = Object.freeze({
  plan: "early-access",
  can: () => true // placeholder for future subscription checks; all features are open today
});

export function newWorkspace() {
  return {
    projectId: null,
    revisionId: null,
    name: "",
    orderNumber: "",
    customer: "",
    sample: false,
    files: { original: null, updated: null },
    overrides: { pairs: [], separated: [], rejected: [] },
    overrideHistory: [],
    review: null,
    result: null,
    options: null,
    dirty: false
  };
}

export const state = {
  settings: loadSettings(),
  ws: newWorkspace(),
  inspect: { file: null, result: null, review: null, rules: null, sample: false },
  vendor: { files: { approved: null, vendor: null }, result: null, mode: "auto", aggregateFields: [], sample: false },
  sessionReviews: [] // review packages created this session for an unsaved comparison
};

export const bus = new EventTarget();
export function emit(name, detail) { bus.dispatchEvent(new CustomEvent(name, { detail })); }
export function on(name, fn) { bus.addEventListener(name, fn); return () => bus.removeEventListener(name, fn); }
