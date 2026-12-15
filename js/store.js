// Progress saved on this device (localStorage). One JSON object, versioned,
// so it can later be exported/imported as a backup file.
//
//   chars[c]   = srs record for a character you've learned
//   vocab[id]  = srs record for a glossary entry (keyed by its permanent id)
//   daily      = today's new characters, fixed for the day
//   later      = characters you swapped out (moved to the back of the queue)
//   log[date]  = what you did each day (for streaks and stats)

const KEY = "glossary-progress-v1";

const blank = () => ({
  version: 1,
  chars: {},
  vocab: {},
  daily: null,
  later: [],
  log: {},
  settings: { newPerDay: 5, answer: "pinyin", sets: null, vocabGoal: 20 },
});

let state = read();

function read() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s?.version === 1) return { ...blank(), ...s, settings: { ...blank().settings, ...s.settings } };
  } catch { /* corrupted or unavailable: start fresh */ }
  return blank();
}

export const progress = () => state;

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
}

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
