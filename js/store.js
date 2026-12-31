// Progress saved on this device (localStorage). One JSON object, versioned,
// so it can later be exported/imported as a backup file.
//
//   chars[c]   = srs record for a character you've learned
//   vocab[id]  = srs record for a glossary entry (keyed by its permanent id)
//   daily      = today's new characters, fixed for the day
//   later      = characters you swapped out (moved to the back of the queue)
//   log[date]  = what you did each day (for streaks and stats)
//   reviews    = Sunday / end-of-month review progress: { week: {id, seen, done}, month: {…} }
//   radicals   = radical quiz score: { 氵: { right, wrong } }
//   flags[id]  = ratings flagged in "Write freely": the drawing, the rating, a note
//   meta       = when daily / later / settings / reviews last changed (ms), for syncing
//
// Every chars/vocab record also carries t = when it last changed (ms), stamped
// automatically by save(). Sync (js/sync.js) uses these to merge devices:
// the newer version of each record wins.
// meta.epoch = when a backup was last restored: anything older, on any device,
// no longer counts (see restoreProgress and sync.merge).

import { EDITION } from "./edition.js";

const KEY = `${EDITION.keys}progress-v1`;

const blank = () => ({
  version: 1,
  chars: {},
  vocab: {},
  daily: null,
  later: [],
  log: {},
  settings: { newPerDay: 5, answer: "pinyin", mix: null, vocabGoal: 20 },
  reviews: {},
  radicals: {},
  flags: {},
  meta: {},
});

export const SECTIONS = ["daily", "later", "settings", "reviews", "radicals"];

let state = read();

function read() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s?.version === 1) return { ...blank(), ...s, settings: { ...blank().settings, ...s.settings } };
  } catch { /* corrupted or unavailable: start fresh */ }
  return blank();
}

export const progress = () => state;

// ---------- change stamps ----------

const recordJSON = (r) => JSON.stringify({ ...r, t: undefined });

function snapshot(s) {
  const m = new Map();
  for (const sec of ["chars", "vocab"]) for (const [k, r] of Object.entries(s[sec])) m.set(`${sec}:${k}`, recordJSON(r));
  for (const sec of SECTIONS) m.set(sec, JSON.stringify(s[sec]));
  return m;
}
let snap = snapshot(state);

function stamp() {
  const now = Math.max(Date.now(), (state.meta?.epoch ?? 0) + 2);
  for (const sec of ["chars", "vocab"]) {
    for (const [k, r] of Object.entries(state[sec])) {
      if (snap.get(`${sec}:${k}`) !== recordJSON(r)) r.t = now;
    }
  }
  state.meta ??= {};
  for (const sec of SECTIONS) if (snap.get(sec) !== JSON.stringify(state[sec])) state.meta[sec] = now;
  snap = snapshot(state);
}

const listeners = new Set();
export const onSave = (fn) => listeners.add(fn);

function write() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
}

export function save() {
  stamp();
  write();
  for (const fn of listeners) fn();
}

// Replace everything (after merging with another device). No new stamps: the
// merged records keep the times they already had.
// The object is updated in place, so code holding progress() keeps working.
export function replaceState(next) {
  const merged = { ...blank(), ...next, settings: { ...blank().settings, ...next.settings } };
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, merged);
  snap = snapshot(state);
  write();
}

// Restore a backup: replaces everything, and wins over every other device.
export function restoreProgress(next) {
  const times = [Date.now(), state.meta?.epoch ?? 0, ...SECTIONS.map((k) => state.meta?.[k] ?? 0)];
  for (const sec of ["chars", "vocab"]) for (const r of Object.values(state[sec])) times.push(r.t ?? 0);
  const epoch = times.reduce((a, b) => Math.max(a, b), 0);
  const copy = JSON.parse(JSON.stringify(next));
  for (const sec of ["chars", "vocab"]) for (const r of Object.values(copy[sec])) r.t = epoch + 1;
  copy.flags = state.flags ?? {}; // not progress: kept
  copy.meta = { epoch, ...Object.fromEntries(SECTIONS.map((k) => [k, epoch + 1])) };
  replaceState(copy);
  for (const fn of listeners) fn();
}

// ---------- flagged ratings ----------

export const MAX_FLAGS = 200; // about 2 KB each: stays well under the sync limit

// A new flag, or (with its id) changes to one. Returns the id.
export function addFlag(data, id = `${Date.now()}-${Math.floor(Math.random() * 1e4)}`) {
  state.flags ??= {};
  state.flags[id] = { ...state.flags[id], ...data, t: Math.max(Date.now(), (state.flags[id]?.t ?? 0) + 1) };
  state.flags = newestFlags(state.flags);
  save();
  return id;
}

export const newestFlags = (flags) => Object.fromEntries(Object.entries(flags).sort(([a], [b]) => (a < b ? -1 : 1)).slice(-MAX_FLAGS));

// ---------- dates (local time, YYYY-MM-DD) ----------

export function today(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(date, n) {
  const [y, m, d] = date.split("-").map(Number);
  return today(new Date(y, m - 1, d + n));
}

export function daysBetween(a, b) {
  const t = (s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

// ---------- activity log ----------

export function logActivity(kind, n = 1) {
  const t = today();
  state.log[t] ??= {};
  state.log[t][kind] = (state.log[t][kind] ?? 0) + n;
  save();
}

export function doneToday(kind) {
  return state.log[today()]?.[kind] ?? 0;
}

// Days in a row with any practice, counting today if you've practised,
// otherwise up to yesterday (so the streak isn't "0" all morning).
export function streak() {
  let day = today();
  if (!state.log[day]) day = addDays(day, -1);
  let n = 0;
  while (state.log[day]) { n++; day = addDays(day, -1); }
  return n;
}
