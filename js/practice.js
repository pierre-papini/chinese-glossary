// Practice tab: you see the English + Italian meaning and answer in pinyin,
// by drawing the hanzi, or both. Or you listen: you hear the word and type its
// pinyin or pick its meaning. Two views: the smart mix (all words, or narrowed by
// when you added them, by HSK level, due, mistakes) and topics (js/topics.js).
//
// Listening is extra practice: it never pushes a word's review later and doesn't
// mark a word as practised; a miss brings its review forward to tomorrow.
import * as data from "./data.js";
import * as cd from "./chardata.js";
import * as py from "./pinyin.js";
import { progress, save, today, addDays, logActivity, doneToday, streak } from "./store.js";
import { schedule, gradeDrawing, worst } from "./srs.js";
import { createWriter, quiz } from "./writer.js";
import { goBack, navigate } from "./nav.js";
import { esc, plural } from "./ui.js";
import { accountHTML } from "./sync.js";
import { EDITION } from "./edition.js";
import { sayButton, speak, autoplay, spokenText, supported, SPEAKER } from "./sound.js";
import { setting, hintAfter, hintText } from "./settings.js";
import { blocks, goalHTML, fam } from "./family.js";
import { TOPICS } from "./topics.js";
import { levels, levelOf, levelName } from "./hsk.js";

const MAX_DRAW_CHARS = 6;
const ANSWERS = { pinyin: "Pinyin", hanzi: "Hanzi", both: "Both", listen: "Listen" };
const LISTEN = { pinyin: "Type the pinyin", meaning: "Pick the meaning" };
const SLOW = 0.5;

const wordsToday = () => doneToday("vocab") + doneToday("listen");

// ---------- pools ----------

const eligible = (e) => e.kind !== "pattern" && !e.hanzi.includes("[");

// Drawable = every character has stroke data and is learned in the Characters tab.
export function drawable(e) {
  const chars = cd.charsOf(e.hanzi.split("/")[0]);
  return chars.length > 0 && chars.length <= MAX_DRAW_CHARS && !e.hanzi.includes("/")
    && chars.every((c) => cd.hasStrokes(c) && progress().chars[c]);
}

const isMistake = (rec) => rec?.history.slice(-3).some(([, g]) => g === "again" || g === "hard");

// The order you added words in, in blocks of 100: #1 = your first 100.
const BLOCK = 100;
const NEWEST = 50;
const byAdded = () => data.allEntries().filter(eligible).sort((a, b) => a.order - b.order);

// A selection is a list of codes, all of one kind:
//   "@all" "@newest" "@due" "@mistakes", blocks "#1" "#2"…, levels "hsk1"… ("hsk0" = not in HSK), "topic:food"
export const CODE = /^(@(all|newest|due|mistakes)|#\d+|hsk\d)$/; // the ones that can be saved (progress.settings.mix)
const kindOf = (code) => (code[0] === "@" ? code : code.startsWith("#") ? "#" : code.slice(0, 3));

export function pool(codes, answer, p = progress()) {
  const t = today();
  const all = byAdded();
  const test = {
    "@all": () => true,
    "@newest": (e, i) => i >= all.length - NEWEST,
    "@due": (e) => p.vocab[e.id]?.due <= t,
    "@mistakes": (e) => isMistake(p.vocab[e.id]),
  };
  const matches = (code) => test[code]
    ?? (code.startsWith("#") ? (e, i) => Math.floor(i / BLOCK) + 1 === Number(code.slice(1))
      : code.startsWith("hsk") ? (e) => levelOf(e) === Number(code.slice(3))
        : (e) => e.topic === code.slice(6));
  const tests = codes.map(matches);
  const list = all.filter((e, i) => tests.some((f) => f(e, i)));
  return answer === "hanzi" ? list.filter(drawable) : list;
}

const blockName = (n, total) => `${(n - 1) * BLOCK + 1}–${Math.min(n * BLOCK, total)}`;

function describe(codes) {
  const [c] = codes;
  if (c === "@all") return "Smart mix";
  if (c === "@newest") return `Newest ${NEWEST}`;
  if (c === "@due") return "Due for review";
  if (c === "@mistakes") return "Your mistakes";
  const nums = codes.map((x) => Number(x.replace(/\D/g, ""))).sort((a, b) => a - b);
  if (c.startsWith("#")) return codes.length === 1 ? `Words ${blockName(nums[0], byAdded().length)}` : `${codes.length} groups`;
  return codes.length === 1 ? levelName(nums[0]) : codes.length === 2 ? nums.map(levelName).join(" + ") : `${codes.length} HSK levels`;
}

const selection = () => {
  const { mix } = progress().settings;
  return mix?.length ? mix : ["@all"];
};

// ---------- tab home ----------

const TOPICS_VIEW = "#/practice/topics";

function answerPanel(st, small = false) {
  const drawableCount = data.allEntries().filter((e) => eligible(e) && drawable(e)).length;
  return `<section class="${small ? "answer-small" : "panel"}">
      ${small ? '<p class="sub">Answer with</p>' : "<h2>Answer with</h2>"}
      <div class="seg seg4" role="radiogroup" aria-label="Answer with">
        ${Object.entries(ANSWERS).filter(([k]) => k !== "listen" || supported()).map(([k, v]) => `<button type="button" role="radio" data-answer="${k}" aria-checked="${st.answer === k}">${v}</button>`).join("")}
      </div>
      ${st.answer === "listen" ? `<div class="seg seg2" role="radiogroup" aria-label="When you hear a word">
        ${Object.entries(LISTEN).map(([k, v]) => `<button type="button" role="radio" data-listen="${k}" aria-checked="${(st.listen ?? "pinyin") === k}">${v}</button>`).join("")}
      </div>` : ""}
      <p class="sub"${small && st.answer === "pinyin" ? " hidden" : ""}>${st.answer === "listen" ? "You hear a word, without seeing it. Extra practice: it never delays a review; if you miss one, it comes back tomorrow."
        : st.answer === "pinyin" ? "Type pinyin with tones: <i>hao3</i>, <i>hǎo</i> or <i>hâo</i>."
        : `You draw words whose characters you've learned in the Characters tab (${drawableCount} so far).${st.answer === "both" ? " Other words are pinyin only." : ""}`}</p>
    </section>`;
}

function topicsHTML(st) {
  const p = progress();
  return `${answerPanel(st, true)}
    <section>
      <p class="sub">Tap a topic to start.</p>
      <div class="rad-grid topics">${Object.entries(TOPICS).map(([key, [c, name]]) => {
        const list = pool([`topic:${key}`], st.answer);
        const seen = list.filter((e) => p.vocab[e.id]).length;
        const inside = `<span class="rad-big" lang="zh-Hans" aria-hidden="true">${c}</span><span><span class="rad-mean">${name}</span>
          <span class="sub">${!list.length ? "nothing to draw yet" : seen ? `${seen} of ${list.length} done` : plural(list.length, "word")}</span></span>`;
        return list.length ? `<a ${fam(c, "rad-tile")} href="#/practice/topic/${key}">${inside}</a>` : `<span ${fam(c, "rad-tile off")}>${inside}</span>`;
      }).join("")}</div>
    </section>`;
}

function mixHTML(st) {
  const p = progress();
  const goal = st.vocabGoal;
  const done = wordsToday();
  const sel = selection();
  const n = pool(sel, st.answer).length;
  const chip = (code, label) => {
    const count = pool([code], st.answer).length;
    const obvious = st.answer !== "hanzi" && code.startsWith("#"); // "101–200" says how many
    return `<button type="button" class="chip${sel.includes(code) ? " on" : ""}" data-code="${code}" aria-pressed="${sel.includes(code)}">${label}${obvious ? "" : ` <span class="sub">${count}</span>`}</button>`;
  };
  const total = byAdded().length;
  const blocksNewestFirst = Array.from({ length: Math.ceil(total / BLOCK) }, (_, i) => i + 1).reverse();
  const fold = (title, note, kind, chips) => `<details class="folder"${kindOf(sel[0]) === kind ? " open" : ""}>
      <summary><span>${title}</span></summary>
      <p class="sub">${note}</p><div class="chips left">${chips}</div>
    </details>`;
  return `
    <section class="panel">
    <div class="score-line"><b>${done}</b><span>of ${goal} words today</span></div>
    ${goalHTML(done, goal)}
    <p class="under"><span><b>${streak()}</b> day streak</span><span><b>${Object.keys(p.vocab).length}</b> words practised</span><a href="#/stats">All stats</a></p>
    </section>
    ${answerPanel(st)}
    <section class="panel">
      <h2>Which words</h2>
      <p class="sub">${st.answer === "listen" ? "Shuffled, because listening is extra practice." : `Always a smart mix: words due for review and recent mistakes, with new words in between, ${EDITION.text.newWords}.`}</p>
      <div class="chips left">
        ${chip("@all", "All")}${EDITION.own ? chip("@newest", "Newest") : ""}${chip("@due", "Due")}${chip("@mistakes", "Mistakes")}
      </div>
      ${EDITION.levels ? `<div class="chips left">${levels().map((l) => chip(`hsk${l}`, levelName(l))).join("")}</div>` : ""}
      ${EDITION.own ? fold("By when you added them", "1 is the first word you ever added. Pick one group or more.", "#", blocksNewestFirst.map((b) => chip(`#${b}`, blockName(b, total))).join("")) : ""}
      ${EDITION.own ? fold("By HSK level", "The official exam levels. Pick one or more.", "hsk", [...levels(), 0].map((l) => chip(`hsk${l}`, levelName(l))).join("")) : ""}
    </section>
    ${accountHTML()}

    <div class="start-dock">
      <button type="button" class="button primary block-btn" data-start${n ? "" : " disabled"}>
        ${n ? `${esc(describe(sel))}: ${plural(n, "word")}` : st.answer === "hanzi" ? "No drawable words here yet. Learn some characters first!" : "Nothing in this selection"}
      </button>
    </div>`;
}

export async function renderHome(el) {
  if (!cd.isLoaded()) {
    el.innerHTML = '<p class="status">Loading…</p>';
    await cd.loadCharacters();
  }
  const st = progress().settings;
  const topics = location.hash === TOPICS_VIEW;
  el.innerHTML = `
    <div class="seg seg2 views" role="tablist" aria-label="Practice">
      <button type="button" role="tab" data-view="#/practice" aria-selected="${!topics}">Smart mix</button>
      <button type="button" role="tab" data-view="${TOPICS_VIEW}" aria-selected="${topics}">Topics</button>
    </div>
    ${topics ? topicsHTML(st) : mixHTML(st)}`;

  el.onclick = (ev) => {
    const v = ev.target.closest("[data-view]");
    if (v) { navigate(v.dataset.view, { replace: true }); return; }
    const a = ev.target.closest("[data-answer]");
    if (a) { st.answer = a.dataset.answer; save(); renderHome(el); return; }
    const l = ev.target.closest("[data-listen]");
    if (l) { st.listen = l.dataset.listen; save(); renderHome(el); return; }
    const c = ev.target.closest("[data-code]");
    if (c) {
      const { code } = c.dataset;
      const sel = selection();
      let next = [code];
      // Blocks and levels: several at once. The last one switched off = back to all.
      if (code[0] !== "@" && kindOf(sel[0]) === kindOf(code)) next = sel.includes(code) ? sel.filter((x) => x !== code) : [...sel, code];
      st.mix = next.length ? next : ["@all"];
      save();
      renderHome(el);
      return;
    }
    if (ev.target.closest("[data-start]")) navigate("#/practice/go");
  };
}

// ---------- session ----------

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// The smart mix. Reviews: words due (longest overdue first), then recent mistakes.
// After every 3 of them, one new word (your own flashcards: the latest added first;
// HSK edition: level by level from where you started), so a pile of reviews
// never blocks new words. Then everything else, shuffled.
// Listening: all shuffled (it doesn't change what's due or seen).
const REVIEWS_PER_NEW = 3;
const newRank = (e) => (EDITION.levels ? e.order + (levelOf(e) < setting("start") ? 1e6 : 0) : -e.order);

export function buildQueue(list, recent = [], listen = false, p = progress()) {
  const avoid = new Set(recent);
  const later = (q) => (list.length > avoid.size + 1 ? [...q.filter((e) => !avoid.has(e.id)), ...q.filter((e) => avoid.has(e.id))] : q);
  if (listen) return later(shuffle([...list]));
  const t = today();
  const rec = (e) => p.vocab[e.id];
  const due = list.filter((e) => rec(e)?.due <= t).sort((a, b) => (rec(a).due < rec(b).due ? -1 : rec(a).due > rec(b).due ? 1 : 0));
  const slips = shuffle(list.filter((e) => rec(e)?.due > t && isMistake(rec(e))));
  const fresh = list.filter((e) => !rec(e)).sort((a, b) => newRank(a) - newRank(b));
  const rest = shuffle(list.filter((e) => rec(e)?.due > t && !isMistake(rec(e))));
  const reviews = [...due, ...slips];
  const mix = [];
  while (reviews.length || fresh.length) mix.push(...reviews.splice(0, REVIEWS_PER_NEW), ...fresh.splice(0, 1));
  return later([...mix, ...rest]);
}

// Other words that share a meaning with this one (酒店 / 宾馆 = hotel).
function lookalikes(e) {
  const senses = new Set(e._senses);
  return data.allEntries().filter((o) => o.id !== e.id && eligible(o) && o._senses.some((x) => senses.has(x)));
}

// topic: a key of TOPICS, or nothing for the saved selection.
export async function startSession(el, topic = "") {
  el.innerHTML = '<p class="status" style="padding:24px">Loading…</p>';
  await cd.loadCharacters();
  const st = progress().settings;
  const list = pool(topic ? [`topic:${topic}`] : selection(), st.answer);
  const home = topic ? TOPICS_VIEW : "#/practice";
  const s = { el, home, answer: st.answer, listen: st.listen ?? "pinyin", list, queue: buildQueue(list, [], st.answer === "listen"), recent: [], stats: { done: 0, right: 0, tones: 0, wrong: 0 } };
  el.innerHTML = `
    <div class="sess-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="End practice"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <div class="sess-track"><div class="sess-fill"></div></div>
      <span class="sess-count"></span>
    </div>
    <div class="sess-body"></div>`;
  el.querySelector('[data-act="close"]').onclick = () => end(s);
  if (!list.length) {
    body(s).innerHTML = '<div class="empty"><h2>Nothing to practise in this selection</h2></div>';
    return;
  }
  nextCard(s);
}

const body = (s) => s.el.querySelector(".sess-body");

function updateBar(s) {
  const goal = progress().settings.vocabGoal;
  const done = wordsToday();
  s.el.querySelector(".sess-fill").style.width = `${Math.min(100, (100 * done) / goal)}%`;
  s.el.querySelector(".sess-count").textContent = done >= goal ? `${done} ✓ goal` : `${done} / ${goal}`;
}

function nextCard(s) {
  updateBar(s);
  if (!s.queue.length) s.queue = buildQueue(s.list, s.recent, s.answer === "listen");
  const e = s.queue.shift();
  s.recent = [...s.recent.slice(-4), e.id];
  if (s.answer === "listen") {
    s.card = { e, grades: [], others: [] };
    listenPrompt(s);
    if (s.listen === "meaning") meaningPhase(s);
    else pinyinPhase(s);
    return;
  }
  const draw = s.answer !== "pinyin" && drawable(e);
  const card = { e, draw, typePinyin: s.answer !== "hanzi", grades: [], others: lookalikes(e) };
  s.card = card;
  promptHTML(s);
  // Both: draw first, then type the pinyin (so seeing the characters doesn't give away the answer)
  if (draw) drawPhase(s);
  else pinyinPhase(s);
}

function promptHTML(s) {
  const { e, others } = s.card;
  const n = cd.charsOf(e.hanzi.split("/")[0]).length;
  const not = others.slice(0, 3).map((o) => `<span lang="zh-Hans">${esc(o.hanzi)}</span> ${esc(o.pinyin)}`).join(", ");
  body(s).innerHTML = `
    <div class="prompt">
      <div class="m"><span class="lang" data-l="en">EN</span><span class="prompt-text">${esc(e.english)}</span></div>
      <div class="m"><span class="lang" data-l="it">IT</span><span class="prompt-text" lang="it">${esc(e.italian)}</span></div>
      <div class="shape">${plural(n, "character")}${e.kind === "phrase" ? " · phrase" : ""}${not ? ` · <span class="not">not ${not}</span>` : ""}</div>
    </div>
    <div class="phase"></div>`;
}

const phase = (s) => body(s).querySelector(".phase");

// ---------- listening ----------

function listenPrompt(s) {
  const { e } = s.card;
  const text = esc(spokenText(e.hanzi, e.pinyin));
  body(s).innerHTML = `
    <div class="prompt listen">
      <button type="button" class="play" data-say="${text}" aria-label="Play again">${SPEAKER}</button>
      <button type="button" class="button slow" data-say="${text}" data-rate="${SLOW}">Slowly</button>
      <div class="shape">${e.kind === "phrase" ? "A phrase" : "A word"}. Tap to hear it again.</div>
    </div>
    <div class="phase"></div>`;
  speak(spokenText(e.hanzi, e.pinyin), { button: body(s).querySelector(".play") });
}

// Three wrong meanings: never a word that sounds the same or means the same.
export function meaningOptions(e, list) {
  const senses = new Set(e._senses);
  const sounds = new Set([e.pinyin_plain]);
  const out = [];
  const take = (pool) => {
    for (const o of shuffle([...pool])) {
      if (out.length === 3) return;
      if (o.id === e.id || !eligible(o) || sounds.has(o.pinyin_plain) || o._senses.some((x) => senses.has(x))) continue;
      sounds.add(o.pinyin_plain);
      o._senses.forEach((x) => senses.add(x));
      out.push(o);
    }
  };
  take(list.filter((o) => o.kind === e.kind)); // from the same selection first: harder
  take(data.allEntries().filter((o) => o.kind === e.kind));
  return shuffle([e, ...out]);
}

const firstSense = (text) => text.split(";")[0].trim();

function meaningPhase(s) {
  const { e } = s.card;
  const options = meaningOptions(e, s.list);
  phase(s).innerHTML = `
    <div class="options">${options.map((o) =>
      `<button type="button" class="button opt" data-opt="${o.id}"><span>${esc(firstSense(o.english))}</span><span class="sub" lang="it">${esc(firstSense(o.italian))}</span></button>`).join("")}</div>
    <div class="actions"><button type="button" class="button ghost" data-skip>I don't know</button></div>`;
  phase(s).onclick = (ev) => {
    const b = ev.target.closest("[data-opt], [data-skip]");
    if (!b || s.card.grades.length) return;
    const picked = options.find((o) => String(o.id) === b.dataset.opt);
    const ok = picked === e;
    s.card.grades.push(ok ? "good" : "again");
    if (picked && !ok) s.card.said = `You picked ${picked.hanzi} ${picked.pinyin}: ${firstSense(picked.english)}.`;
    finish(s, ok ? "right" : "wrong");
  };
}

function pinyinPhase(s) {
  phase(s).innerHTML = `
    <form class="answer-form" autocomplete="off">
      <input class="answer" type="text" inputmode="text" autocapitalize="none" autocorrect="off" spellcheck="false"
        enterkeyhint="done" placeholder="Pinyin: hao3 / hǎo / hâo" aria-label="Your answer in pinyin">
      <div class="actions row">
        <button type="submit" class="button primary">Check</button>
        <button type="button" class="button ghost" data-skip>I don't know</button>
      </div>
      <p class="feedback-line" aria-live="polite"></p>
    </form>`;
  const form = phase(s).querySelector("form");
  const input = form.querySelector("input");
  input.focus();
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    let { result } = py.check(text, s.card.e, { heard: s.answer === "listen" });
    if (result === "tones" && setting("tones") === "relaxed" && !py.parse(text).hasTones) result = "right"; // Settings: no tones = right
    if (s.answer === "listen" && result !== "right") s.card.said = `You typed: ${text}`;
    if (result === "wrong") {
      // Right answer to the meaning, but a different word than we wanted?
      const other = s.card.others.find((o) => py.check(text, o).result !== "wrong");
      if (other) {
        form.querySelector(".feedback-line").innerHTML = `That's <span lang="zh-Hans">${esc(other.hanzi)}</span> ${esc(other.pinyin)}: also right, but we want a different word. Hint: it starts with “${esc(s.card.e.pinyin_plain.slice(0, 1))}”.`;
        input.select();
        return;
      }
    }
    s.card.grades.push(result === "right" ? "good" : result === "tones" ? "hard" : "again");
    finish(s, result);
  };
  form.querySelector("[data-skip]").onclick = () => { s.card.grades.push("again"); finish(s, "wrong"); };
}

async function drawPhase(s) {
  const chars = cd.charsOf(s.card.e.hanzi);
  let mistakes = 0;
  let hinted = false;
  for (let i = 0; i < chars.length; i++) {
    phase(s).innerHTML = `
      <p class="instr">Draw it${chars.length > 1 ? `: character ${i + 1} of ${chars.length}` : ""}.
        <span class="done-chars" lang="zh-Hans">${chars.slice(0, i).join("")}</span></p>
      <div class="writer-wrap"><div class="writer"></div></div>
      <p class="feedback-line" aria-live="polite">${hintText()}</p>
      <div class="actions row"><button type="button" class="button ghost" data-show>Show me</button></div>`;
    const w = createWriter(phase(s).querySelector(".writer"), chars[i], { outline: false, show: false });
    const line = phase(s).querySelector(".feedback-line");
    let shown = false;
    const res = await new Promise((resolve) => {
      const run = () => quiz(w, {
        charData: cd.strokeData(chars[i]),
        hintAfter: hintAfter(),
        onStroke: (st, ok) => { line.textContent = ok ? `Stroke ${st.strokeNum + 1} ✓` : "Not quite, try again."; },
      }).then(resolve);
      phase(s).querySelector("[data-show]").onclick = async () => {
        shown = true;
        w.cancelQuiz();
        await w.animateCharacter();
        await w.hideCharacter({ duration: 300 });
        run();
      };
      run();
    });
    mistakes += res.mistakes;
    hinted ||= res.hinted || shown;
  }
  s.card.grades.push(gradeDrawing({ mistakes, hinted }));
  s.card.drawn = { mistakes, hinted };
  if (s.card.typePinyin) pinyinPhase(s);
  else finish(s, null);
}

function finish(s, pinyinResult) {
  const { e, grades, drawn } = s.card;
  const grade = worst(...grades);
  const p = progress();
  const listening = s.answer === "listen";
  if (listening) {
    const tomorrow = addDays(today(), 1);
    const r = p.vocab[e.id];
    if (r && grade === "again" && r.due > tomorrow) p.vocab[e.id] = { ...r, due: tomorrow };
  } else p.vocab[e.id] = schedule(p.vocab[e.id], grade);
  save();
  logActivity(listening ? "listen" : "vocab");
  s.stats.done++;
  const ok = grade === "good" || grade === "easy";
  s.stats[ok ? "right" : grade === "hard" ? "tones" : "wrong"]++;

  const headline = pinyinResult === "right" ? "✓ Right!" : pinyinResult === "tones" ? (listening ? "Right sounds, check the tones" : "Right word, check the tones") : pinyinResult === "wrong" ? "✗ Not this time" : ok ? "✓ Well drawn!" : "Drawn, with some help";
  const cls = ok ? "good" : grade === "hard" ? "warn" : "bad";
  const drawNote = drawn ? `<p class="sub">Drawing: ${drawn.hinted ? "needed a hint" : plural(drawn.mistakes, "mistake")}.</p>` : "";
  phase(s).innerHTML = `
    <div class="verdict ${cls}">${headline}</div>
    <div class="card-wrap">${sayButton(e.hanzi, e.pinyin)}<a class="answer-card" href="#/entry/${e.id}">
      <span class="hz" lang="zh-Hans">${blocks(e.hanzi)}</span>
      <span class="py">${esc(e.pinyin)}</span>
      ${listening ? `<span class="answer-meaning">${esc(e.english)}<br><span class="sub" lang="it">${esc(e.italian)}</span></span>` : ""}
    </a></div>
    ${s.card.said ? `<p class="sub">${esc(s.card.said)}</p>` : ""}
    ${drawNote}
    <div class="actions"><button type="button" class="button primary block-btn" data-next>Next →</button></div>`;
  const nextBtn = phase(s).querySelector("[data-next]");
  nextBtn.onclick = () => nextCard(s);
  nextBtn.focus();
  autoplay(phase(s));
  updateBar(s);
}

function end(s) {
  if (!s.stats.done) { goBack(s.home); return; }
  const { done, right, tones, wrong } = s.stats;
  body(s).innerHTML = `<div class="empty">
    <div class="big" lang="zh-Hans">加油</div>
    <h2>${plural(done, "word")} ${s.answer === "listen" ? "heard" : "practised"}</h2>
    <p>✓ ${right} right · ${tones} tones/slips · ✗ ${wrong} to repeat</p>
    <p class="sub">加油 jiāyóu: keep it up! Words you missed come back sooner.</p>
    <button type="button" class="button primary" data-back>Back to Practice</button>
  </div>`;
  s.el.querySelector('[data-act="close"]').onclick = () => goBack(s.home);
  body(s).querySelector("[data-back]").onclick = () => goBack(s.home);
}
