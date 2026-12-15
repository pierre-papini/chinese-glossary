// Spaced repetition (a simplified SM-2, the method behind Anki).
// Each record: { added, due, interval (days), ease, reps, lapses, history: [[date, grade]] }.
// Grades: "again" (forgot / needed a hint), "hard", "good", "easy".
import { today, addDays } from "./store.js";

const FIRST = { again: 1, hard: 1, good: 2, easy: 4 };
const MAX_INTERVAL = 180;

export function schedule(rec, grade, day = today()) {
  const r = rec
    ? { ...rec, history: [...rec.history] }
    : { added: day, due: day, interval: 0, ease: 2.5, reps: 0, lapses: 0, history: [] };

  let interval;
  if (r.reps === 0) interval = FIRST[grade];
  else if (grade === "again") { interval = 1; r.lapses++; r.ease = Math.max(1.3, r.ease - 0.2); }
  else if (grade === "hard") { interval = Math.max(1, Math.round(r.interval * 1.2)); r.ease = Math.max(1.3, r.ease - 0.15); }
  else if (grade === "good") interval = Math.max(r.interval + 1, Math.round(r.interval * r.ease));
  else { interval = Math.max(r.interval + 2, Math.round(r.interval * r.ease * 1.3)); r.ease += 0.15; }

  r.interval = Math.min(MAX_INTERVAL, interval);
  r.due = addDays(day, r.interval);
  r.reps++;
  r.history.push([day, grade]);
  return r;
}

export const isDue = (rec, day = today()) => Boolean(rec) && rec.due <= day;

// Drawing result -> grade. A hint (shown after repeated misses on a stroke)
// means you didn't really know it.
export function gradeDrawing({ mistakes, hinted }) {
  if (hinted) return "again";
  if (mistakes >= 3) return "hard";
  if (mistakes >= 1) return "good";
  return "easy";
}

const ORDER = ["again", "hard", "good", "easy"];
export const worst = (...grades) => ORDER[Math.min(...grades.map((g) => ORDER.indexOf(g)))];

export const GRADE_TEXT = {
  again: "Needed some help.",
  hard: "Got there, with a few slips.",
  good: "Good.",
  easy: "Perfect, no mistakes.",
};
