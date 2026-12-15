// Characters tab: 5 new characters a day (most-used in your glossary first),
// learnt in 4 steps (look, watch, trace, draw from memory), plus reviews.
import * as data from "./data.js";
import * as cd from "./chardata.js";
import { progress, save, today, daysBetween, logActivity, streak, doneToday } from "./store.js";
import { schedule, gradeDrawing, GRADE_TEXT } from "./srs.js";
import { createWriter, quiz, strokeCount } from "./writer.js";
import { goBack } from "./nav.js";
import { esc, plural, relativeDay } from "./ui.js";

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
    <a class="tile${done ? " done" : ""}" href="#/learn/char/${encodeURIComponent(c)}">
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
  const p = progress();
  const picks = todaysPicks();
  const left = picks.filter((c) => !learned(c));
  const due = dueChars();
  const total = cd.ranking().length;
  const learnedCount = Object.keys(p.chars).length;
  const next = nextReview();
  const st = streak();

  el.innerHTML = `
    <div class="stats">
      <div class="stat"><b>${learnedCount}</b><span>of ${total} learned</span></div>
      <div class="stat"><b>${st}</b><span>day streak${st ? " 🔥" : ""}</span></div>
      <div class="stat"><b>${doneToday("chars") + doneToday("charReviews")}</b><span>done today</span></div>
    </div>
    <div class="bar-track"><div class="bar-fill" style="width:${(100 * learnedCount) / Math.max(1, total)}%"></div></div>

    <section class="panel">
      <h2>Today's new characters</h2>
      <p class="sub">${left.length ? `${plural(left.length, "character")} to learn. Most used in your flashcards first.` : "All done for today. 太好了 tài hǎo le!"}</p>
      <div class="tiles">${picks.map((c) => tile(c, { swappable: true })).join("")}</div>
      ${left.length
        ? '<a class="button primary block-btn" href="#/learn/today">Start learning</a>'
        : picks.length ? '<button type="button" class="button block-btn" data-action="more">Learn 5 more</button>' : "<p>You've learned every character in your glossary. Add more flashcards!</p>"}
    </section>

    <section class="panel">
      <h2>Reviews</h2>
      ${due.length
        ? `<p class="sub">${plural(due.length, "character")} due. You draw each one from memory.</p>
           <div class="tiles small">${due.slice(0, 12).map((c) => `<span class="mini" lang="zh-Hans">${c}</span>`).join("")}${due.length > 12 ? `<span class="mini more-n">+${due.length - 12}</span>` : ""}</div>
           <a class="button primary block-btn" href="#/learn/review">Start reviews</a>`
        : `<p class="sub">Nothing due.${next ? ` Next: ${plural(next.count, "character")} ${relativeDay(daysBetween(today(), next.due))}.` : " Learn some characters first."}</p>`}
    </section>

    <details class="panel">
      <summary><h2>All characters</h2><span class="sub">${total}, most used first. Tap one to learn or practise it.</span></summary>
      <div class="all-grid" data-lazy="1"></div>
    </details>`;

  el.querySelector("details").addEventListener("toggle", (ev) => {
    const grid = ev.target.querySelector(".all-grid");
    if (ev.target.open && grid.dataset.lazy) {
      grid.innerHTML = cd.ranking().map((c) =>
        `<a class="mini${learned(c) ? " done" : ""}" href="#/learn/char/${encodeURIComponent(c)}" lang="zh-Hans">${c}</a>`).join("");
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

// kind: "today" | "review" | "char/<c>"
export async function startSession(el, kind) {
  el.innerHTML = '<p class="status" style="padding:24px">Loading…</p>';
  await cd.loadCharacters();

  let queue;
  let mode;
  if (kind === "today") { queue = todaysPicks().filter((c) => !learned(c)); mode = "learn"; }
  else if (kind === "review") { queue = dueChars(); mode = "review"; }
  else { queue = [decodeURIComponent(kind.slice(5))]; mode = "learn"; }
  queue = queue.filter(cd.hasStrokes);

  const s = { el, mode, queue, i: 0, results: [], writer: null };
  el.innerHTML = `
    <div class="sess-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="Close">✕</button>
      <div class="sess-track"><div class="sess-fill"></div></div>
      <span class="sess-count"></span>
    </div>
    <div class="sess-body"></div>`;
  el.querySelector('[data-act="close"]').onclick = () => goBack("#/characters");

  if (!queue.length) {
    body(s).innerHTML = `<div class="empty"><div class="big" lang="zh-Hans">好</div>
      <h2>Nothing to do here</h2><p>${mode === "review" ? "No reviews due." : "No characters left for today."}</p>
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
  if (s.i >= s.queue.length) return summary(s);
  const c = s.queue[s.i];
  if (s.mode === "review") return reviewStep(s, c);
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
      <span class="py big-py">${esc(r.pinyin)}</span>
      <div class="m"><span class="lang">EN</span><span>${esc(r.english)}</span></div>
      ${r.italian ? `<div class="m"><span class="lang">IT</span><span lang="it">${esc(r.italian)}</span></div>` : ""}
      ${r.id ? "" : '<div class="sub">(not a word on its own in your cards, so this is the dictionary meaning)</div>'}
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
  body(s).innerHTML = `${stepDots(0)}
    <div class="look-char" lang="zh-Hans">${c}</div>
    ${meaningLines(c)}
    <div class="facts">
      <div><b>Strokes</b> ${strokeCount(c)}</div>
      ${info.radical && info.radical !== c ? `<div><b>Radical</b> ${partLabel(info.radical)}</div>` : ""}
      ${parts.length ? `<div><b>Parts</b> ${parts.map(partLabel).join(" + ")}</div>` : ""}
      ${info.hint ? `<div class="ety">“${esc(info.hint)}”</div>` : ""}
      <div><b>In your cards</b> ${plural(used, "entry")}</div>
    </div>
    ${words.length ? `<h3 class="sec">In your words</h3><div class="words">${words.map((e) =>
      `<a class="word" href="#/entry/${e.id}"><span lang="zh-Hans">${esc(e.hanzi)}</span> <span class="py">${esc(e.pinyin)}</span> <span class="sub">${esc(e.english)}</span></a>`).join("")}</div>` : ""}
    <div class="actions">
      <button type="button" class="button primary" data-go>Watch the strokes →</button>
      ${s.practiceOnly ? "" : '<button type="button" class="button ghost" data-known>I already know it: test me</button>'}
    </div>`;
  body(s).querySelector("[data-go]").onclick = () => watchStep(s, c);
  body(s).querySelector("[data-known]")?.addEventListener("click", () => recallStep(s, c, { knownTest: true }));
  body(s).scrollTop = 0;
}

// 2. Watch
function watchStep(s, c) {
  const n = strokeCount(c);
  body(s).innerHTML = `${stepDots(1)}
    <p class="instr">Watch the stroke order. <span class="py">${esc(pinyinShort(c))}</span></p>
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
  body(s).innerHTML = `${stepDots(3)}
    <p class="instr">${knownTest ? "Prove it: draw it from memory." : "Now from memory. No outline."}
      <span class="py">${esc(pinyinShort(c))}</span> · <span class="sub">${esc(cd.readings(c)[0].english)}</span></p>
    <div class="writer-wrap"><div class="writer"></div></div>
    <p class="feedback-line" aria-live="polite">A hint appears after 3 misses on the same stroke.</p>
    <div class="actions row"><button type="button" class="button ghost" data-show>Show me</button></div>
    <div class="result" hidden></div>`;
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
    line.textContent = ok ? `Stroke ${st.strokeNum + 1} ✓` : st.mistakesOnStroke >= 3 ? "Here's a hint: follow the flash." : "Not quite, try that stroke again.";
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
  const restart = () => quiz(w, { hintAfter: 3, onStroke }).then((res) => finish(res));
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

// Review: you get the meaning + a word with the character blanked out, and draw it.
async function reviewStep(s, c) {
  const example = data.entriesContaining(c).find((e) => e.hanzi !== c && !e.hanzi.includes("[") && e.hanzi.length <= 6);
  const r = cd.readings(c)[0];
  body(s).innerHTML = `
    <p class="instr">Draw the character:</p>
    <div class="review-prompt">
      <span class="py big-py">${esc(r.pinyin)}</span>
      <div class="m"><span class="lang">EN</span><span>${esc(r.english)}</span></div>
      ${r.italian ? `<div class="m"><span class="lang">IT</span><span lang="it">${esc(r.italian)}</span></div>` : ""}
      ${example ? `<div class="example">as in <span lang="zh-Hans">${esc(example.hanzi.replaceAll(c, "＿"))}</span> <span class="py">${esc(example.pinyin)}</span></div>` : ""}
    </div>
    <div class="writer-wrap"><div class="writer"></div></div>
    <p class="feedback-line" aria-live="polite">A hint appears after 3 misses on the same stroke.</p>
    <div class="actions row"><button type="button" class="button ghost" data-show>Show me</button></div>
    <div class="result" hidden></div>`;
  const res = await drawFromMemory(s, c);
  const grade = gradeDrawing(res);
  record(c, grade, "charReviews");
  const due = progress().chars[c].due;
  showResult(s, `${GRADE_TEXT[grade]} Next review ${relativeDay(daysBetween(today(), due))}.`, nextLabel(s), () => advance(s, c, grade));
}

function summary(s) {
  const emoji = { easy: "🌟", good: "✅", hard: "💪", again: "🔁" };
  body(s).innerHTML = `<div class="empty">
      <div class="big" lang="zh-Hans">完成</div>
      <h2>Done! <span class="sub">完成 wánchéng</span></h2>
      <div class="summary">${s.results.map(([c, g]) => `<span class="sum-item"><span lang="zh-Hans">${c}</span>${emoji[g]}</span>`).join("")}</div>
      <p>${s.mode === "review" ? "Reviews done." : `${plural(s.results.length, "character")} learned.`} Streak: ${streak()} 🔥</p>
      <button type="button" class="button primary" data-act="close2">Back to Characters</button>
    </div>`;
  s.el.querySelector(".sess-fill").style.width = "100%";
  body(s).querySelector('[data-act="close2"]').onclick = () => goBack("#/characters");
}
