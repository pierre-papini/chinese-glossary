// Backup page (#/backup): save your progress as a file, restore it later.
//
// Syncing protects against losing a phone; a backup protects against a mistake
// that syncs to every device. So restoring REPLACES the progress everywhere
// (store.restoreProgress + the epoch rule in sync.merge) instead of merging.
// The state from just before is kept on this device, for "Undo".
//
// The file holds study progress only: no password or login, and no flashcards
// (those are part of the website).
import { progress, save, today, daysBetween, restoreProgress } from "./store.js";
import { syncSoon, session } from "./sync.js";
import { CODE } from "./practice.js";
import { goBack } from "./nav.js";
import { EDITION } from "./edition.js";
import { esc, plural, shortDate } from "./ui.js";

const APP = EDITION.app;
const UNDO_KEY = `${EDITION.keys}before-restore`;
const REMIND_AFTER = 30; // days
const REMIND_FROM = 10; // learned characters or practised words

const counts = (p) => `${plural(Object.keys(p.chars).length, "character")} learned, ${plural(Object.keys(p.vocab).length, "word")} practised`;

// ---------- the file ----------

export const makeBackup = (now = new Date()) => JSON.stringify({ app: APP, format: 1, saved: now.toISOString(), progress: { ...progress(), flags: undefined } });

const HAN = /^\p{Script=Han}$/u;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const num = (x) => typeof x === "number" && Number.isFinite(x);
const obj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const hanList = (x) => (Array.isArray(x) ? x.filter((c) => HAN.test(c)) : []);
const GRADES = ["again", "hard", "good", "easy"];

function cleanRecords(recs, keyOK) {
  if (!obj(recs)) throw new Error("This backup is damaged.");
  const out = {};
  for (const [k, r] of Object.entries(recs)) {
    if (!keyOK(k) || !obj(r) || !DAY.test(r.due) || !DAY.test(r.added) || ![r.interval, r.ease, r.reps, r.lapses].every(num)) {
      throw new Error("This backup is damaged.");
    }
    out[k] = {
      added: r.added, due: r.due, interval: r.interval, ease: r.ease, reps: r.reps, lapses: r.lapses,
      history: (Array.isArray(r.history) ? r.history : []).filter((h) => Array.isArray(h) && DAY.test(h[0]) && GRADES.includes(h[1])).map((h) => [h[0], h[1]]),
    };
  }
  return out;
}

// Reads a backup file's text. Only known, well-formed data gets through (it ends
// up in the page). Throws an Error with a message for the user.
export function readBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { throw new Error("That's not a backup file from this app."); }
  if (!obj(b) || b.app !== APP || !obj(b.progress)) throw new Error("That's not a backup file from this app.");
  if (b.format !== 1 || b.progress.version !== 1) throw new Error("This backup comes from a newer version. Update the app first.");
  const p = b.progress;
  const out = {
    version: 1,
    chars: cleanRecords(p.chars, (k) => HAN.test(k)),
    vocab: cleanRecords(p.vocab, (k) => /^\d+$/.test(k)),
    daily: obj(p.daily) && DAY.test(p.daily.date) ? { date: p.daily.date, picks: hanList(p.daily.picks) } : null,
    later: hanList(p.later),
    log: {},
    reviews: {},
    radicals: {},
    settings: {},
  };
  for (const [r, s] of Object.entries(obj(p.radicals) ? p.radicals : {})) {
    if (HAN.test(r) && obj(s) && Number.isInteger(s.right) && Number.isInteger(s.wrong)) out.radicals[r] = { right: s.right, wrong: s.wrong };
  }
  for (const [day, kinds] of Object.entries(obj(p.log) ? p.log : {})) {
    if (DAY.test(day) && obj(kinds)) out.log[day] = Object.fromEntries(Object.entries(kinds).filter(([k, n]) => /^[a-zA-Z]+$/.test(k) && num(n)));
  }
  for (const kind of ["week", "month"]) {
    const r = p.reviews?.[kind];
    if (obj(r) && /^\d{4}-\d{2}(-\d{2})?$/.test(r.id)) out.reviews[kind] = { id: r.id, seen: hanList(r.seen), done: r.done === true };
  }
  const st = obj(p.settings) ? p.settings : {};
  for (const k of ["newPerDay", "vocabGoal"]) if (Number.isInteger(st[k]) && st[k] > 0 && st[k] <= 200) out.settings[k] = st[k];
  if (["pinyin", "hanzi", "both", "listen"].includes(st.answer)) out.settings.answer = st.answer;
  if (["pinyin", "meaning"].includes(st.listen)) out.settings.listen = st.listen;
  if (Array.isArray(st.mix) && st.mix.length && st.mix.every((s) => typeof s === "string" && CODE.test(s))) out.settings.mix = st.mix;
  if (DAY.test(st.lastBackup)) out.settings.lastBackup = st.lastBackup;
  const choices = { strict: ["relaxed", "normal", "strict"], tones: ["check", "relaxed"], meanings: ["both", "it", "en"], toneColours: ["off", "on"], rate: ["slow", "normal", "fast"], hsk: ["classic", "new"] };
  for (const [k, ok] of Object.entries(choices)) if (ok.includes(st[k])) out.settings[k] = st[k];
  if (EDITION.levels?.includes(st.start)) out.settings.start = st.start;
  if ([0, 2, 3, 5].includes(st.hint)) out.settings.hint = st.hint;
  const saved = new Date(b.saved);
  return { saved: Number.isNaN(saved.getTime()) ? null : saved, progress: out };
}

// Phone: the share sheet ("Save to Files"). Computer: a normal download.
// Resolves false if the share sheet was closed without saving.
export async function saveJSON(name, text) {
  const file = new File([text], name, { type: "application/json" });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (err) { if (err.name === "AbortError") return false; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

// ---------- reminder (Characters tab) ----------

export function reminderHTML() {
  const p = progress();
  if (Object.keys(p.chars).length + Object.keys(p.vocab).length < REMIND_FROM) return "";
  const last = p.settings.lastBackup;
  if (last && daysBetween(last, today()) < REMIND_AFTER) return "";
  return `<a class="backup-nudge" href="#/backup">${last ? `Last backup: ${shortDate(last)}.` : "You have no backup yet."} <b>Save one</b></a>`;
}

// ---------- page ----------

const readUndo = () => { try { return JSON.parse(localStorage.getItem(UNDO_KEY)); } catch { return null; } };

export function render(el, message = "") {
  const p = progress();
  const last = p.settings.lastBackup;
  const undo = readUndo();
  el.innerHTML = `
    <div class="sess-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="Close"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <h2 class="stats-title">Backup <span class="sub" lang="zh-Hans">备份 bèifèn</span></h2>
    </div>
    <div class="sess-body stats-page">
      <p class="backup-msg" role="status">${esc(message)}</p>
      <section class="panel">
        <h2>Save a backup</h2>
        <p class="sub">A small file with all your progress: ${counts(p)}. ${last ? `Last backup: ${shortDate(last)}.` : "No backup yet."}</p>
        <button type="button" class="button primary block-btn" data-save>Save backup file</button>
        <p class="sub">On iPhone, choose <b>Save to Files</b>. ${EDITION.text.backup}</p>
      </section>
      <section class="panel">
        <h2>Restore a backup</h2>
        <p class="sub">Goes back to how things were when the file was saved.</p>
        <label class="button block-btn">Choose a backup file<input type="file" accept=".json,application/json" data-file></label>
        <div class="backup-preview" hidden></div>
      </section>
      ${undo?.progress ? `<section class="panel">
        <h2>Undo the last restore</h2>
        <p class="sub">Goes back to just before it: ${counts(undo.progress)}. Anything you've done since the restore is replaced.</p>
        <button type="button" class="button block-btn" data-undo>Undo the restore</button>
      </section>` : ""}
    </div>`;
  const msg = el.querySelector(".backup-msg");
  el.querySelector('[data-act="close"]').onclick = () => goBack("#/characters");

  el.querySelector("[data-save]").onclick = async () => {
    const before = p.settings.lastBackup;
    p.settings.lastBackup = today();
    if (await saveJSON(`${EDITION.keys}backup-${today()}.json`, makeBackup())) { save(); render(el, "Backup saved ✓"); } else p.settings.lastBackup = before;
  };

  el.querySelector("[data-file]").onchange = async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = "";
    if (!file) return;
    const box = el.querySelector(".backup-preview");
    let b;
    try {
      if (file.size > 20e6) throw new Error("That's not a backup file from this app.");
      b = readBackup(await file.text());
    } catch (err) { box.hidden = true; msg.textContent = err.message; return; }
    msg.textContent = "";
    box.hidden = false;
    box.innerHTML = `<p><b>Backup${b.saved ? ` from ${shortDate(today(b.saved))} ${b.saved.getFullYear()}` : ""}:</b> ${counts(b.progress)}.<br>
      <b>Now:</b> ${counts(progress())}.</p>
      <p class="sub">Restoring replaces your progress now${session() ? ", on all your devices" : ""}. You can undo it here.</p>
      <div class="actions row"><button type="button" class="button primary" data-restore>Restore</button><button type="button" class="button ghost" data-cancel>Cancel</button></div>`;
    box.querySelector("[data-cancel]").onclick = () => { box.hidden = true; };
    box.querySelector("[data-restore]").onclick = () => {
      try { localStorage.setItem(UNDO_KEY, JSON.stringify({ progress: progress() })); } catch {
        msg.textContent = "Not restored: there's no room on this device to keep your current progress for undo.";
        return;
      }
      restoreProgress(b.progress);
      syncSoon(0);
      render(el, `Restored ✓ ${counts(progress())}.`);
    };
  };

  el.querySelector("[data-undo]")?.addEventListener("click", () => {
    restoreProgress(undo.progress);
    localStorage.removeItem(UNDO_KEY);
    syncSoon(0);
    render(el, `Undone ✓ ${counts(progress())}.`);
  });
}
