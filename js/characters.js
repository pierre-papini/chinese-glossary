// Characters tab: 5 new characters a day (most-used in your glossary first),
// learnt in 4 steps (look, watch, trace, draw from memory), plus reviews, plus
// extra practice of learned characters in 5 modes (copy 3 times, draw from the
// meaning, write freely, read it, paper mode), plus a Sunday review of the week's characters
// and an end-of-month read-through of everything learned so far.
import * as data from "./data.js";
import * as cd from "./chardata.js";
import { progress, save, today, addDays, daysBetween, logActivity, streak, doneToday } from "./store.js";
import { schedule, gradeDrawing, isDue, GRADE_TEXT } from "./srs.js";
import { createWriter, quiz, strokeCount } from "./writer.js";
import { goBack } from "./nav.js";
import { esc, plural, relativeDay, shortDate } from "./ui.js";
import { accountHTML } from "./sync.js";
import { EDITION } from "./edition.js";
import { sayButton, autoplay } from "./sound.js";
import { hintAfter, hintText } from "./settings.js";
import { fam, mini, mapHTML, paint, paintToday, blocks } from "./family.js";
import { reminderHTML } from "./backup.js";
import { freeStep, flagsLink } from "./freewrite.js";
import { panelHTML as radicalsPanel, radicalLink, loadRadicals, charSVG } from "./radicals.js";

// ---------- queue logic ----------

const learned = (c) => Boolean(progress().chars[c]);

function nextUnlearned(n, exclude = []) {
  const p = progress();
  const later = new Set(p.later);
  const skip = new Set(exclude);
  const fresh = cd.ranking().filter((c) => !learned(c) && !skip.has(c));
  // Swapped-out characters go to the back of the queue.
  const ordered = [...fresh.filter((c) => !later.has(c)), ...fresh.filter((c) => later.has(c))];
  return ordered.slice(0, n);
}

// Today's picks are fixed for the day, so adding flashcards mid-day doesn't reshuffle them.
export function todaysPicks() {
  const p = progress();
  if (p.daily?.date !== today()) {
    p.daily = { date: today(), picks: nextUnlearned(p.settings.newPerDay) };
    save();
  }
  return p.daily.picks;
}

// "Start from" changed (HSK edition): new picks, keeping what you've already learned today.
export function repick() {
  const p = progress();
  if (p.daily?.date !== today()) return;
  const done = p.daily.picks.filter(learned);
  p.daily.picks = [...done, ...nextUnlearned(Math.max(0, p.daily.picks.length - done.length), done)];
  save();
}

function swap(c) {
  const p = progress();
  const picks = todaysPicks();
  if (!p.later.includes(c)) p.later.push(c);
  const [next] = nextUnlearned(1, picks);
  p.daily.picks = picks.map((x) => (x === c ? next : x)).filter(Boolean);
  save();
}

function addMore() {
  const p = progress();
  const picks = todaysPicks();
  p.daily.picks = [...picks, ...nextUnlearned(p.settings.newPerDay, picks)];
  save();
}

export function dueChars() {
  const t = today();
  return Object.entries(progress().chars)
    .filter(([, r]) => r.due <= t)
    .sort((a, b) => (a[1].due < b[1].due ? -1 : a[1].due > b[1].due ? 1 : 0))
    .map(([c]) => c);
}

function nextReview() {
  const recs = Object.values(progress().chars);
  if (!recs.length) return null;
  const due = recs.map((r) => r.due).sort()[0];
  return { due, count: recs.filter((r) => r.due === due).length };
}

// ---------- tab home ----------

const pinyinShort = (c) => cd.pinyinOf(c).split(/[,/]/)[0].trim();

function tile(c, { swappable = false } = {}) {
  const done = learned(c);
  return `<div class="tile-wrap">
    <a ${fam(c, "tile")} href="#/learn/char/${encodeURIComponent(c)}">
      <span class="tile-hz" lang="zh-Hans">${c}</span><span class="tile-py">${esc(pinyinShort(c))}</span>
      ${done ? '<span class="tick" aria-label="learned">✓</span>' : ""}
    </a>
    ${swappable && !done ? `<button type="button" class="swap" data-swap="${c}" aria-label="Swap ${c} for another character">↻ swap</button>` : ""}
  </div>`;
}

export async function renderHome(el) {
  if (!cd.isLoaded()) {
    el.innerHTML = '<p class="status">Loading stroke data…</p>';
    await cd.loadCharacters();
  }
  await loadRadicals().catch(() => {});
  const p = progress();
  const picks = todaysPicks();
  paintToday();
  const left = picks.filter((c) => !learned(c));
  const due = dueChars();
  const total = cd.ranking().length;
  const learnedCount = Object.keys(p.chars).length;
  const next = nextReview();
  const st = streak();
  const periodic = periodicReviews();

  el.innerHTML = `
    <section class="panel">
    <div class="score-line"><b>${learnedCount}</b><span>of ${total} characters learned</span></div>
    ${mapHTML(cd.ranking())}
    <p class="under"><span><b>${st}</b> day streak</span><span><b>${doneToday("chars") + doneToday("charReviews")}</b> done today</span><a href="#/stats">All stats</a></p>
    <p class="sub map-key">One square per character, coloured by radical. It fills in when you learn to write it.</p>
    </section>

    ${periodic.filter((r) => r.open).map(periodicPanel).join("")}

    <section class="panel">
      <h2>Today's new characters</h2>
      <p class="sub">${left.length ? `${plural(left.length, "character")} to learn. ${EDITION.text.newChars}` : "All done for today. 太好了 tài hǎo le!"}</p>
      <div class="tiles">${picks.map((c) => tile(c, { swappable: true })).join("")}</div>
      ${left.length
        ? '<a class="button primary block-btn" href="#/learn/today">Start learning</a>'
        : picks.length ? '<button type="button" class="button block-btn" data-action="more">Learn 5 more</button>' : `<p>${EDITION.text.allLearned}</p>`}
    </section>

    <section class="panel">
      <h2>Reviews</h2>
      ${due.length
        ? `<p class="sub">${plural(due.length, "character")} due. You draw each one from memory.</p>
           <div class="tiles small">${due.slice(0, 12).map((c) => mini(c)).join("")}${due.length > 12 ? `<span class="mini more-n">+${due.length - 12}</span>` : ""}</div>
           <a class="button primary block-btn" href="#/learn/review">Start reviews</a>`
        : `<p class="sub">Nothing due.${next ? ` Next: ${plural(next.count, "character")} ${relativeDay(daysBetween(today(), next.due))}.` : " Learn some characters first."}</p>`}
      ${periodic.filter((r) => !r.open).map((r) => `<p class="sub periodic-next">${esc(r.nextText)}</p>`).join("")}
    </section>

    <section class="panel">
      <h2>Practise</h2>
      ${learnedCount
        ? `<p class="sub">Your ${plural(learnedCount, "learned character")}, weakest first${learnedCount > PRACTICE_SIZE ? `, ${PRACTICE_SIZE} at a time` : ""}. Extra practice never delays a review; if one goes badly, it comes back tomorrow.</p>
           <div class="modes">${PRACTICE_MODES.map(([m, icon, name, what]) =>
             `<a class="mode" href="#/learn/practice/${m}"><span class="mode-icon fam" style="--h:${icon[1]}" lang="zh-Hans" aria-hidden="true">${icon[0]}</span><span><b>${name}</b><span class="sub">${what}</span></span></a>`).join("")}</div>${flagsLink()}`
        : '<p class="sub">Learn a few characters first, then practise them here in five ways.</p>'}
    </section>

    ${radicalsPanel()}

    <details class="panel">
      <summary><h2>All characters</h2><span class="sub">${total}, ${EDITION.text.allChars}. Tap one to learn or practise it.</span></summary>
      <div class="all-grid" data-lazy="1"></div>
    </details>
    ${reminderHTML()}
    ${accountHTML()}`;

  el.querySelector("details").addEventListener("toggle", (ev) => {
    const grid = ev.target.querySelector(".all-grid");
    if (ev.target.open && grid.dataset.lazy) {
      grid.innerHTML = cd.ranking().map((c) =>
        mini(c, `#/learn/char/${encodeURIComponent(c)}`)).join("");
      delete grid.dataset.lazy;
    }
  });
  el.onclick = (ev) => {
    const s = ev.target.closest("[data-swap]");
    if (s) { swap(s.dataset.swap); renderHome(el); return; }
    if (ev.target.closest('[data-action="more"]')) { addMore(); renderHome(el); }
  };
}

// ---------- sessions ----------

// ---------- extra practice ----------

const PRACTICE_SIZE = 10;
const PRACTICE_MODES = [
  ["fade", ["抄", 41], "Copy it 3 times", "With the outline, a faint outline, then a blank box"],
  ["draw", ["想", 20], "Draw from the meaning", "See the pinyin and meaning, write the character"],
  ["free", ["写", 262], "Write freely", "Write the whole character, then get stars and tips"],
  ["read", ["读", 215], "Read it", "See the character, pick its pinyin and meaning"],
  ["paper", ["纸", 325], "Paper mode", "Write it on paper or a whiteboard, then check yourself"],
];

// Higher = weaker: forgotten often, low ease, recent struggles.
function weakness(r) {
  const recent = (r.history ?? []).slice(-3).reduce((a, [, g]) => a + (g === "again" ? 2 : g === "hard" ? 1 : 0), 0);
  return r.lapses * 3 + (2.5 - r.ease) * 4 + recent;
}

export function practiceQueue(n = PRACTICE_SIZE) {
  return Object.entries(progress().chars)
    .filter(([c]) => cd.hasStrokes(c))
    .map(([c, r]) => [c, weakness(r) + Math.random() * 0.5]) // a little shuffle between equals
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([c]) => c);
}

// Practice never pushes a review later; a bad result brings it forward to tomorrow.
function practiced(c, grade) {
  const p = progress();
  const r = p.chars[c];
  const tomorrow = addDays(today(), 1);
  if (r && grade === "again" && r.due > tomorrow) { p.chars[c] = { ...r, due: tomorrow }; save(); }
  logActivity("charPractice");
}
const practiceNote = (grade) => (grade === "again" ? "It'll come back for a review tomorrow." : "Review schedule unchanged.");

// ---------- Sunday and end-of-month reviews ----------
//
// Sunday: draw every character you learned that week (Mon–Sun), from memory.
//   Open on Sunday, and still on Monday and Tuesday if you missed it.
// End of month: a quick read-through (pick the pinyin + meaning) of everything
//   learned so far. Open on the last 3 days of the month, and the first 3 of the
//   next if you missed it. You can do it in parts: progress is kept.
// Both combine with spaced repetition: a character that's due anyway counts as
// its review; otherwise it's practice (never delays a review, a miss brings it
// to tomorrow).

const dow = (day) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d).getDay(); };
const monday = (day) => addDays(day, -((dow(day) + 6) % 7));
const lastOfMonth = (month) => { const [y, m] = month.split("-").map(Number); return today(new Date(y, m, 0)); };
const prevMonth = (month) => { const [y, m] = month.split("-").map(Number); return today(new Date(y, m - 2, 1)).slice(0, 7); };

function periodState(kind, id) {
  const p = progress();
  const r = p.reviews?.[kind];
  return r?.id === id ? r : { id, seen: [], done: false };
}

function weekChars(mon) {
  const sun = addDays(mon, 6);
  return Object.entries(progress().chars).filter(([c, r]) => r.added >= mon && r.added <= sun && cd.hasStrokes(c)).map(([c]) => c);
}
function monthChars(month) {
  const end = lastOfMonth(month);
  return Object.entries(progress().chars).filter(([c, r]) => r.added <= end && cd.hasStrokes(c)).map(([c]) => c);
}

export function periodicReviews(day = today()) {
  const out = [];
  // Week
  const wd = dow(day); // 0 = Sunday
  const thisMon = monday(day);
  const weekId = wd === 0 ? thisMon : wd <= 2 ? addDays(thisMon, -7) : null;
  const wstate = weekId ? periodState("week", weekId) : null;
  const wchars = weekId ? weekChars(weekId) : [];
  if (weekId && !wstate.done && wchars.length) {
    out.push({ kind: "week", id: weekId, icon: "📅", open: true, chars: wchars, seen: wstate.seen,
      title: wd === 0 ? "Sunday review" : "Sunday review (catch-up)",
      what: `The ${plural(wchars.length, "character")} you learned ${shortDate(weekId, { weekday: false })} – ${shortDate(addDays(weekId, 6), { weekday: false })}. You draw each one from memory.` });
  } else {
    const nextSun = addDays(thisMon, 6) > day ? addDays(thisMon, 6) : addDays(thisMon, 13);
    const sunday = wd === 0 ? addDays(day, 7) : nextSun;
    const soFar = weekChars(monday(addDays(sunday, -6))).length;
    out.push({ kind: "week", open: false, icon: "📅",
      nextText: `${weekId && wstate.done ? "Sunday review done ✓ " : wd === 0 ? "Nothing new to review this Sunday. " : ""}Next Sunday review: ${shortDate(sunday)}${soFar ? `, ${plural(soFar, "character")} so far` : ""}.` });
  }
  // Month
  const month = day.slice(0, 7);
  const dom = Number(day.slice(8));
  const last = Number(lastOfMonth(month).slice(8));
  const monthId = dom >= last - 2 ? month : dom <= 3 ? prevMonth(month) : null;
  const mstate = monthId ? periodState("month", monthId) : null;
  const mchars = monthId ? monthChars(monthId) : [];
  if (monthId && !mstate.done && mchars.length) {
    const [y, m] = monthId.split("-").map(Number);
    const name = new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long" });
    out.push({ kind: "month", id: monthId, icon: "🗓️", open: true, chars: mchars, seen: mstate.seen,
      title: `End of ${name}: look back at everything`,
      what: `All ${plural(mchars.length, "character")} you've learned. A quick read-through: pick the pinyin and meaning. Any you miss come back tomorrow. You can do it in parts.` });
  } else {
    const from = addDays(lastOfMonth(month), -2);
    out.push({ kind: "month", open: false, icon: "🗓️",
      nextText: monthId && mstate.done ? "End-of-month review done ✓" : `End-of-month review: from ${shortDate(from)}.` });
  }
  return out;
}

function periodicPanel(r) {
  const left = r.chars.filter((c) => !r.seen.includes(c)).length;
  const started = left < r.chars.length;
  return `<section class="panel periodic">
      <h2>${esc(r.title)}</h2>
      <p class="sub">${esc(r.what)}</p>
      ${started ? `<div class="bar-track"><div class="bar-fill" style="width:${(100 * (r.chars.length - left)) / r.chars.length}%"></div></div>
        <p class="sub">${r.chars.length - left} of ${r.chars.length} done, ${left} to go.</p>` : ""}
      <a class="button primary block-btn" href="#/learn/${r.kind}">${started ? "Continue" : "Start"}</a>
    </section>`;
}

// Grading shared by practice and the Sunday / monthly reviews. Returns the note to show.
function gradeExtra(s, c, grade) {
  if (s.mode === "week" || s.mode === "month") {
    const p = progress();
    p.reviews ??= {};
    const st = periodState(s.mode, s.periodId);
    if (!st.seen.includes(c)) st.seen = [...st.seen, c];
    p.reviews[s.mode] = st;
    if (isDue(p.chars[c])) {
      record(c, grade, "charReviews");
      return `Counted as today's review. Next ${relativeDay(daysBetween(today(), progress().chars[c].due))}.`;
    }
    save();
  }
  practiced(c, grade);
  return practiceNote(grade);
}

// kind: "today" | "review" | "char/<c>" | "practice/<mode>" | "week" | "month"
export async function startSession(el, kind) {
  el.innerHTML = '<p class="status" style="padding:24px">Loading…</p>';
  await cd.loadCharacters();

  let queue;
  let mode;
  let periodId = null;
  if (kind === "today") { queue = todaysPicks().filter((c) => !learned(c)); mode = "learn"; }
  else if (kind === "review") { queue = dueChars(); mode = "review"; }
  else if (kind.startsWith("practice/")) { queue = practiceQueue(); mode = "practice"; }
  else if (kind === "week" || kind === "month") {
    const r = periodicReviews().find((x) => x.kind === kind && x.open);
    mode = kind;
    queue = r ? r.chars.filter((c) => !r.seen.includes(c)).sort(() => Math.random() - 0.5) : [];
    periodId = r?.id;
  }
  else { queue = [decodeURIComponent(kind.slice(5))]; mode = "learn"; }
  queue = queue.filter(cd.hasStrokes);

  const s = { el, mode, queue, i: 0, results: [], writer: null, pmode: kind.split("/")[1], periodId };
  el.innerHTML = `
    <div class="sess-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="Close"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <div class="sess-track"><div class="sess-fill"></div></div>
      <span class="sess-count"></span>
    </div>
    <div class="sess-body"></div>`;
  el.querySelector('[data-act="close"]').onclick = () => goBack("#/characters");

  if (!queue.length) {
    body(s).innerHTML = `<div class="empty"><div class="big" lang="zh-Hans">好</div>
      <h2>Nothing to do here</h2><p>${mode === "review" ? "No reviews due." : mode === "practice" ? "Learn some characters first." : mode === "week" || mode === "month" ? "This review isn't open right now, or it's already done." : "No characters left for today."}</p>
      <button type="button" class="button primary" data-act="close2">Back</button></div>`;
    body(s).querySelector('[data-act="close2"]').onclick = () => goBack("#/characters");
    return;
  }
  next(s);
}

const body = (s) => s.el.querySelector(".sess-body");

function bar(s) {
  s.el.querySelector(".sess-fill").style.width = `${(100 * s.i) / s.queue.length}%`;
  s.el.querySelector(".sess-count").textContent = `${Math.min(s.i + 1, s.queue.length)} / ${s.queue.length}`;
}

function next(s) {
  bar(s);
  paint(s.el, null);
  if (s.i >= s.queue.length) return summary(s);
  const c = s.queue[s.i];
  if (s.mode === "review") return reviewStep(s, c);
  if (s.mode === "practice") return { fade: fadeStep, draw: drawStep, free: writeStep, read: readStep, paper: paperStep }[s.pmode](s, c);
  if (s.mode === "week") return drawStep(s, c);
  if (s.mode === "month") return readStep(s, c);
  // Practising a character you already know doesn't change its schedule.
  s.practiceOnly = learned(c);
  lookStep(s, c);
}

function advance(s, c, grade) {
  s.results.push([c, grade]);
  s.i++;
  next(s);
}

const stepDots = (n) => `<div class="steps">${["Look", "Watch", "Trace", "Recall"].map((t, i) =>
  `<span class="${i < n ? "past" : i === n ? "now" : ""}">${t}</span>`).join("")}</div>`;

function meaningLines(c) {
  return cd.readings(c).map((r) => `<div class="reading">
      <span class="py big-py">${esc(r.pinyin)} ${sayButton(c, r.pinyin)}</span>
      <div class="m"><span class="lang" data-l="en">EN</span><span>${esc(r.english)}</span></div>
      ${r.italian ? `<div class="m"><span class="lang" data-l="it">IT</span><span lang="it">${esc(r.italian)}</span></div>` : ""}
      ${r.id ? "" : `<div class="sub">(not a word on its own ${EDITION.own ? "in your cards" : "in these levels"}, so this is the dictionary meaning)</div>`}
    </div>`).join("");
}

function partLabel(p) {
  const info = cd.partInfo(p);
  const py = info?.pinyin?.[0];
  const meaning = info?.definition?.split(/[;,]/)[0];
  return `<span lang="zh-Hans">${p}</span>${py ? ` ${esc(py)}` : ""}${meaning ? ` <span class="sub">(${esc(meaning)})</span>` : ""}`;
}

// 1. Look
function lookStep(s, c) {
  const info = cd.charInfo(c) ?? {};
  const parts = [...(info.decomposition ?? "")].filter((x) => /[㐀-鿿]/.test(x) && x !== c);
  const words = data.entriesContaining(c).filter((e) => e.hanzi !== c).slice(0, 6);
  const used = cd.usageCount(c);
  paint(s.el, c);
  body(s).innerHTML = `${stepDots(0)}
    <div ${fam(c, "field")}><div class="field-char" lang="zh-Hans">${charSVG(c)}</div>${meaningLines(c)}</div>
    <div class="facts">
      <div><b>Strokes</b> ${strokeCount(c)}</div>
      ${info.radical && info.radical !== c ? `<div><b>Radical</b> ${radicalLink(c) || partLabel(info.radical)}</div>` : ""}
      ${parts.length ? `<div><b>Parts</b> ${parts.map(partLabel).join(" + ")}</div>` : ""}
      ${info.hint ? `<div class="ety">“${esc(info.hint)}”</div>` : ""}
      <div><b>${EDITION.own ? "In your cards" : "Used in"}</b> ${plural(used, EDITION.own ? "entry" : "word")}</div>
    </div>
    ${words.length ? `<h3 class="sec">${EDITION.own ? "In your words" : "Words with it"}</h3><div class="words">${words.map((e) =>
      `<a class="word" href="#/entry/${e.id}"><span class="hz" lang="zh-Hans">${blocks(e.hanzi)}</span> <span class="py">${esc(e.pinyin)}</span> <span class="sub">${esc(e.english)}</span></a>`).join("")}</div>` : ""}
    ${s.practiceOnly ? "" : '<div class="actions"><button type="button" class="button ghost" data-known>I already know it: test me</button></div>'}
    <div class="next-dock"><button type="button" class="button primary block-btn" data-go>Watch the strokes →</button></div>`;
  body(s).querySelector("[data-go]").onclick = () => watchStep(s, c);
  body(s).querySelector("[data-known]")?.addEventListener("click", () => recallStep(s, c, { knownTest: true }));
  body(s).scrollTop = 0;
  autoplay(body(s));
}

// 2. Watch
function watchStep(s, c) {
  const n = strokeCount(c);
  body(s).innerHTML = `${stepDots(1)}
    <p class="instr">Watch the stroke order. <span class="py">${esc(pinyinShort(c))}</span> ${sayButton(c, cd.pinyinOf(c))}</p>
    <div class="writer-wrap"><div class="writer"></div></div>
    <div class="actions row">
      <button type="button" class="button" data-replay>▶ Play again</button>
      <button type="button" class="button" data-stroke>Stroke by stroke</button>
    </div>
    <div class="actions"><button type="button" class="button primary" data-go>Trace it →</button></div>`;
  const w = (s.writer = createWriter(body(s).querySelector(".writer"), c, { outline: true, show: false }));
  w.animateCharacter();
  let k = 0;
  const strokeBtn = body(s).querySelector("[data-stroke]");
  body(s).querySelector("[data-replay]").onclick = async () => {
    k = 0;
    strokeBtn.textContent = "Stroke by stroke";
    await w.hideCharacter({ duration: 0 });
    w.animateCharacter();
  };
  strokeBtn.onclick = async () => {
    if (k === 0) await w.hideCharacter({ duration: 0 });
    w.animateStroke(k);
    k = (k + 1) % n;
    strokeBtn.textContent = k === 0 ? `Stroke ${n} / ${n} · again` : `Stroke ${k} / ${n} · next`;
  };
  body(s).querySelector("[data-go]").onclick = () => traceStep(s, c);
}

// 3. Trace
async function traceStep(s, c) {
  body(s).innerHTML = `${stepDots(2)}
    <p class="instr">Trace it with your finger, following the grey outline.</p>
    <div class="writer-wrap"><div class="writer"></div></div>
    <p class="feedback-line" aria-live="polite"></p>
    <div class="actions"><button type="button" class="button primary" data-go hidden>Now from memory →</button></div>`;
  const w = (s.writer = createWriter(body(s).querySelector(".writer"), c, { outline: true, show: false }));
  const line = body(s).querySelector(".feedback-line");
  const res = await quiz(w, {
    charData: cd.strokeData(c),
    hintAfter: 1,
    onStroke: (st, ok) => { line.textContent = ok ? `Stroke ${st.strokeNum + 1} ✓` : "Not quite. Follow the highlighted stroke."; },
  });
  line.textContent = res.mistakes ? `Done, with ${plural(res.mistakes, "slip")}.` : "Clean trace! 👌";
  const go = body(s).querySelector("[data-go]");
  go.hidden = false;
  go.onclick = () => recallStep(s, c);
}

// 4. Recall (also used for "I already know it")
async function recallStep(s, c, { knownTest = false } = {}) {
  paint(s.el, null); // no family colour while you draw from memory
  body(s).innerHTML = `${stepDots(3)}
    <p class="instr">${knownTest ? "Prove it: draw it from memory." : "Now from memory. No outline."}
      <span class="py">${esc(pinyinShort(c))}</span> · <span class="sub">${esc(cd.readings(c)[0].english)}</span> ${sayButton(c, cd.pinyinOf(c))}</p>
    <div class="writer-wrap"><div class="writer"></div></div>
    <p class="feedback-line" aria-live="polite">${hintText()}</p>
    <div class="actions row"><button type="button" class="button ghost" data-show>Show me</button></div>
    <div class="result" hidden></div>`;
  autoplay(body(s));
  const res = await drawFromMemory(s, c);
  const grade = gradeDrawing(res);

  if (knownTest) {
    if (grade === "again" || grade === "hard") {
      // Not known after all: learn it properly, no record yet.
      showResult(s, `Close, but let's learn it properly.`, "Learn it →", () => watchStep(s, c));
      return;
    }
    record(c, "easy", "chars");
    showResult(s, "You know it. Marked as learned ✓", nextLabel(s), () => advance(s, c, "easy"));
    return;
  }
  if (!s.practiceOnly) record(c, grade, "chars");
  else logActivity("charPractice");
  const when = s.practiceOnly ? "Practice only, schedule unchanged." : `First review ${relativeDay(daysBetween(today(), progress().chars[c].due))}.`;
  showResult(s, `${GRADE_TEXT[grade]} ${when}`, nextLabel(s), () => advance(s, c, grade));
}

// Shared by recall and review: quiz without outline; "Show me" plays the
// animation, counts as a hint, then lets you draw it again.
async function drawFromMemory(s, c) {
  const box = body(s).querySelector(".writer");
  const line = body(s).querySelector(".feedback-line");
  const showBtn = body(s).querySelector("[data-show]");
  let shown = false;
  let w = (s.writer = createWriter(box, c, { outline: false, show: false }));
  const onStroke = (st, ok) => {
    line.textContent = ok ? `Stroke ${st.strokeNum + 1} ✓` : hintAfter() && st.mistakesOnStroke >= hintAfter() ? "Here's a hint: follow the flash." : "Not quite, try that stroke again.";
  };
  showBtn.onclick = async () => {
    shown = true;
    w.cancelQuiz();
    line.textContent = "Watch, then draw it again.";
    await w.animateCharacter();
    await w.hideCharacter({ duration: 300 });
    restart();
  };
  let finish;
  const done = new Promise((r) => { finish = r; });
  const restart = () => quiz(w, { hintAfter: hintAfter(), onStroke, charData: cd.strokeData(c) }).then((res) => finish(res));
  restart();
  const res = await done;
  showBtn.hidden = true;
  return { mistakes: res.mistakes, hinted: res.hinted || shown };
}

function nextLabel(s) {
  return s.i + 1 < s.queue.length ? "Next character →" : "Finish";
}

function showResult(s, text, label, onNext) {
  const r = body(s).querySelector(".result");
  r.hidden = false;
  r.innerHTML = `<p>${esc(text)}</p><button type="button" class="button primary block-btn">${esc(label)}</button>`;
  r.querySelector("button").onclick = onNext;
  r.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function record(c, grade, kind) {
  const p = progress();
  p.chars[c] = schedule(p.chars[c], grade);
  save();
  logActivity(kind);
}

// The meaning + a word with the character blanked out (reviews, draw, paper mode).
function promptHTML(c) {
  const example = data.entriesContaining(c).find((e) => e.hanzi !== c && !e.hanzi.includes("[") && e.hanzi.length <= 6);
  const r = cd.readings(c)[0];
  return `<div class="review-prompt">
      <span class="py big-py"><span class="the-py">${esc(r.pinyin)}</span> ${sayButton(c, r.pinyin)}</span>
      <div class="m"><span class="lang" data-l="en">EN</span><span>${esc(r.english)}</span></div>
      ${r.italian ? `<div class="m"><span class="lang" data-l="it">IT</span><span lang="it">${esc(r.italian)}</span></div>` : ""}
      ${example ? `<div class="example">as in <span lang="zh-Hans">${esc(example.hanzi.replaceAll(c, "＿"))}</span> <span class="py">${esc(example.pinyin)}</span></div>` : ""}
    </div>`;
}

// Review: you get the meaning + a word with the character blanked out, and draw it.
async function reviewStep(s, c) {
  body(s).innerHTML = `
    <p class="instr">Draw the character:</p>
    ${promptHTML(c)}
    <div class="writer-wrap"><div class="writer"></div></div>
    <p class="feedback-line" aria-live="polite">${hintText()}</p>
    <div class="actions row"><button type="button" class="button ghost" data-show>Show me</button></div>
    <div class="result" hidden></div>`;
  autoplay(body(s));
  const res = await drawFromMemory(s, c);
  const grade = gradeDrawing(res);
  record(c, grade, "charReviews");
  const due = progress().chars[c].due;
  showResult(s, `${GRADE_TEXT[grade]} Next review ${relativeDay(daysBetween(today(), due))}.`, nextLabel(s), () => advance(s, c, grade));
}

// Practice 1: copy it 3 times, with less help each time. Graded on the last one.
async function fadeStep(s, c) {
  paint(s.el, c);
  const rounds = [
    { name: "Outline", say: "1 of 3: trace the outline.", outline: true, faint: false, hint: 1 },
    { name: "Faint", say: "2 of 3: again, with a faint outline.", outline: true, faint: true, hint: 2 },
    { name: "Blank", say: "3 of 3: now in a blank box.", outline: false, faint: false, hint: hintAfter() },
  ];
  body(s).innerHTML = `
    <p class="instr"><span class="py">${esc(pinyinShort(c))}</span> · <span class="sub">${esc(cd.readings(c)[0].english)}</span> ${sayButton(c, cd.pinyinOf(c))}</p>
    <div class="steps">${rounds.map((r) => `<span>${r.name}</span>`).join("")}</div>
    <div class="writer-wrap"><div class="writer"></div></div>
    <p class="feedback-line" aria-live="polite"></p>
    <div class="result" hidden></div>`;
  autoplay(body(s));
  const box = body(s).querySelector(".writer");
  const line = body(s).querySelector(".feedback-line");
  const dots = [...body(s).querySelectorAll(".steps span")];
  let res;
  for (const [i, r] of rounds.entries()) {
    dots.forEach((d, j) => { d.className = j < i ? "past" : j === i ? "now" : ""; });
    line.textContent = r.say;
    const w = (s.writer = createWriter(box, c, { outline: r.outline, faint: r.faint, show: false }));
    res = await quiz(w, {
      charData: cd.strokeData(c),
      hintAfter: r.hint,
      onStroke: (st, ok) => { line.textContent = ok ? `${r.say} Stroke ${st.strokeNum + 1} ✓` : "Not quite, try that stroke again."; },
    });
    if (i < rounds.length - 1) {
      line.textContent = res.mistakes ? `Done, with ${plural(res.mistakes, "slip")}.` : "Clean! 👌";
      await new Promise((ok) => setTimeout(ok, 900));
    }
  }
  dots.forEach((d) => { d.className = "past"; });
  const grade = gradeDrawing(res);
  practiced(c, grade);
  showResult(s, `Blank box: ${GRADE_TEXT[grade].toLowerCase()} ${practiceNote(grade)}`, nextLabel(s), () => advance(s, c, grade));
}

// Practice 2: draw it from the meaning (like a review, but any time).
async function drawStep(s, c) {
  body(s).innerHTML = `
    <p class="instr">Draw the character:</p>
    ${promptHTML(c)}
    <div class="writer-wrap"><div class="writer"></div></div>
    <p class="feedback-line" aria-live="polite">${hintText()}</p>
    <div class="actions row"><button type="button" class="button ghost" data-show>Show me</button></div>
    <div class="result" hidden></div>`;
  autoplay(body(s));
  const grade = gradeDrawing(await drawFromMemory(s, c));
  const note = gradeExtra(s, c, grade);
  showResult(s, `${GRADE_TEXT[grade]} ${note}`, nextLabel(s), () => advance(s, c, grade));
}

// Practice 3: read it. See the character, pick its pinyin + meaning out of 4.
const shortMeaning = (c) => cd.readings(c)[0].english.split(/[;,]/)[0].trim().slice(0, 32);

function distractors(c, n = 3) {
  const used = new Set([pinyinShort(c), shortMeaning(c)]);
  const pool = [...Object.keys(progress().chars), ...cd.ranking().slice(0, 300)].filter((x) => x !== c && cd.hasStrokes(x));
  const out = [];
  for (const x of pool.sort(() => Math.random() - 0.5)) {
    if (out.length === n) break;
    const py = pinyinShort(x);
    const m = shortMeaning(x);
    if (used.has(py) || used.has(m)) continue;
    used.add(py); used.add(m);
    out.push(x);
  }
  return out;
}

function readStep(s, c) {
  paint(s.el, c);
  const options = [c, ...distractors(c)].sort(() => Math.random() - 0.5);
  body(s).innerHTML = `
    <p class="instr">What's this character?</p>
    <div ${fam(c, "field")}><div class="field-char" lang="zh-Hans">${charSVG(c, false)}</div></div>
    <div class="options">${options.map((x) =>
      `<button type="button" class="button opt" data-opt="${x}"><span class="py">${esc(pinyinShort(x))}</span><span>${esc(shortMeaning(x))}</span></button>`).join("")}</div>
    <div class="read-more" hidden>${meaningLines(c)}</div>
    <div class="result" hidden></div>`;
  body(s).querySelector(".options").onclick = (ev) => {
    const b = ev.target.closest("[data-opt]");
    if (!b || body(s).querySelector(".options").dataset.done) return;
    body(s).querySelector(".options").dataset.done = "1";
    const ok = b.dataset.opt === c;
    for (const o of body(s).querySelectorAll("[data-opt]")) {
      o.disabled = true;
      if (o.dataset.opt === c) o.classList.add("right");
    }
    if (!ok) b.classList.add("wrong");
    const grade = ok ? "good" : "again";
    const note = gradeExtra(s, c, grade);
    body(s).querySelector(".read-more").hidden = false;
    autoplay(body(s).querySelector(".read-more"));
    showResult(s, ok ? `Right! ${note}` : `Not this time: it's ${pinyinShort(c)}. ${note}`, nextLabel(s), () => advance(s, c, grade));
  };
}

// Practice 4: paper mode. Write it by hand, then compare with the stroke-order animation.
function paperStep(s, c) {
  body(s).innerHTML = `
    <p class="instr">Write it on paper or a whiteboard, then check.</p>
    ${promptHTML(c)}
    <div class="actions"><button type="button" class="button primary" data-reveal>Show the answer</button></div>
    <div class="paper-answer" hidden>
      <div class="writer-wrap"><div class="writer"></div></div>
      <div class="actions row"><button type="button" class="button" data-replay>▶ Play again</button></div>
      <p class="instr">Check the shape and the stroke order. How did you do?</p>
      <div class="grade-row">
        <button type="button" class="button" data-g="again">✗ Wrong</button>
        <button type="button" class="button" data-g="hard">~ Some slips</button>
        <button type="button" class="button primary" data-g="good">✓ Right</button>
      </div>
    </div>`;
  autoplay(body(s));
  const ans = body(s).querySelector(".paper-answer");
  body(s).querySelector("[data-reveal]").onclick = (ev) => {
    ev.target.hidden = true;
    ans.hidden = false;
    const w = (s.writer = createWriter(ans.querySelector(".writer"), c, { outline: true, show: false }));
    w.animateCharacter();
    ans.querySelector("[data-replay]").onclick = async () => { await w.hideCharacter({ duration: 0 }); w.animateCharacter(); };
    ans.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  ans.querySelector(".grade-row").onclick = (ev) => {
    const b = ev.target.closest("[data-g]");
    if (!b) return;
    practiced(c, b.dataset.g);
    advance(s, c, b.dataset.g);
  };
}

// Practice 5: write freely, get a rating (js/freewrite.js). Doesn't touch the reviews.
function writeStep(s, c) {
  freeStep(body(s), c, { prompt: promptHTML(c), nextLabel: nextLabel(s), onNext: (stars) => advance(s, c, stars) });
  autoplay(body(s));
}

function summary(s) {
  if ((s.mode === "week" || s.mode === "month") && s.periodId) {
    const p = progress();
    p.reviews ??= {};
    p.reviews[s.mode] = { ...periodState(s.mode, s.periodId), done: true };
    save();
  }
  const emoji = { easy: "🌟", good: "✅", hard: "💪", again: "🔁" };
  body(s).innerHTML = `<div class="empty">
      <div class="big" lang="zh-Hans">完成</div>
      <h2>Done! <span class="sub">完成 wánchéng</span></h2>
      <div class="summary">${s.results.map(([c, g]) => `<span class="sum-item">${mini(c)}${emoji[g] ?? `${g}★`}</span>`).join("")}</div>
      <p>${s.mode === "review" ? "Reviews done." : s.mode === "practice" ? `${plural(s.results.length, "character")} practised.` : s.mode === "week" ? "Sunday review done. See you next week!" : s.mode === "month" ? "Month reviewed. 一个月了 yí ge yuè le!" : `${plural(s.results.length, "character")} learned.`} Streak: ${streak()} 🔥</p>
      <button type="button" class="button primary" data-act="close2">Back to Characters</button>
    </div>`;
  s.el.querySelector(".sess-fill").style.width = "100%";
  body(s).querySelector('[data-act="close2"]').onclick = () => goBack("#/characters");
}
