// Practice tab: you see the English + Italian meaning and answer in pinyin,
// by drawing the hanzi, or both. Sections = your Quizlet sets.
import * as data from "./data.js";
import * as cd from "./chardata.js";
import * as py from "./pinyin.js";
import { progress, save, today, logActivity, doneToday, streak } from "./store.js";
import { schedule, gradeDrawing, worst } from "./srs.js";
import { createWriter, quiz } from "./writer.js";
import { goBack, navigate } from "./nav.js";
import { esc, plural, formatSource } from "./ui.js";
import { accountHTML } from "./sync.js";

const MAX_DRAW_CHARS = 6;
const ANSWERS = { pinyin: "Pinyin", hanzi: "Hanzi ✍️", both: "Both" };

// ---------- pools ----------

const eligible = (e) => e.kind !== "pattern" && !e.hanzi.includes("[");

// Drawable = every character has stroke data and is learned in the Characters tab.
export function drawable(e) {
  const chars = cd.charsOf(e.hanzi.split("/")[0]);
  return chars.length > 0 && chars.length <= MAX_DRAW_CHARS && !e.hanzi.includes("/")
    && chars.every((c) => cd.hasStrokes(c) && progress().chars[c]);
}

const setKey = (src) => { const [f, s] = src.split("/"); return [Number(f.replace(/\D/g, "")), s.length, s]; };
const bySet = (a, b) => { const x = setKey(a), y = setKey(b); return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0); };

export function allSets() {
  const sets = new Map();
  for (const e of data.allEntries()) {
    if (!eligible(e)) continue;
    for (const s of e.sources) sets.set(s, (sets.get(s) ?? 0) + 1);
  }
  return [...sets.keys()].sort(bySet).map((s) => ({ code: s, count: sets.get(s) }));
}

const latestSet = () => allSets().at(-1)?.code;

function isMistake(rec) {
  return rec && rec.history.slice(-3).some(([, g]) => g === "again" || g === "hard");
}

function pool(selection, answer) {
  const p = progress();
  const t = today();
  let list = data.allEntries().filter(eligible);
  const sel = selection?.length ? selection : ["@latest"];
  if (sel[0] === "@latest") { const l = latestSet(); list = list.filter((e) => e.sources.includes(l)); }
  else if (sel[0] === "@mistakes") list = list.filter((e) => isMistake(p.vocab[e.id]));
  else if (sel[0] === "@due") list = list.filter((e) => p.vocab[e.id]?.due <= t);
  else if (sel[0] !== "@all") { const set = new Set(sel); list = list.filter((e) => e.sources.some((s) => set.has(s))); }
  if (answer === "hanzi") list = list.filter(drawable);
  return list;
}

function describe(sel) {
  if (!sel?.length || sel[0] === "@latest") return `Latest set (${formatSource(latestSet() ?? "")})`;
  if (sel[0] === "@mistakes") return "Your mistakes";
  if (sel[0] === "@due") return "Due for review";
  if (sel[0] === "@all") return "Everything";
  return sel.length === 1 ? formatSource(sel[0]) : `${sel.length} sets`;
}

// ---------- tab home ----------

export async function renderHome(el) {
  if (!cd.isLoaded()) {
    el.innerHTML = '<p class="status">Loading…</p>';
    await cd.loadCharacters();
  }
  const p = progress();
  const st = p.settings;
  const sel = st.sets?.length ? st.sets : ["@latest"];
  const n = pool(sel, st.answer).length;
  const goal = st.vocabGoal;
  const done = doneToday("vocab");
  const drawableCount = data.allEntries().filter((e) => eligible(e) && drawable(e)).length;
  const sets = allSets();
  const folders = [...new Set(sets.map((s) => s.code.split("/")[0]))];
  const quick = (code, label, count) => `<button type="button" class="chip${sel[0] === code ? " on" : ""}" data-quick="${code}">${label} <span class="sub">${count}</span></button>`;
  const mistakes = pool(["@mistakes"], "pinyin").length;
  const due = pool(["@due"], "pinyin").length;

  el.innerHTML = `
    <div class="stats">
      <div class="stat"><b>${done}</b><span>of ${goal} today</span></div>
      <div class="stat"><b>${streak()}</b><span>day streak${streak() ? " 🔥" : ""}</span></div>
      <div class="stat"><b>${Object.keys(p.vocab).length}</b><span>words practised</span></div>
    </div>
    <a class="stats-link" href="#/stats">📊 All stats</a>
    <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, (100 * done) / goal)}%"></div></div>

    <section class="panel">
      <h2>Answer with</h2>
      <div class="seg seg3" role="radiogroup" aria-label="Answer with">
        ${Object.entries(ANSWERS).map(([k, v]) => `<button type="button" role="radio" data-answer="${k}" aria-checked="${st.answer === k}">${v}</button>`).join("")}
      </div>
      <p class="sub">${st.answer === "pinyin" ? "Type pinyin with tones: <i>hao3</i>, <i>hǎo</i> or <i>hâo</i>."
        : `You draw words whose characters you've learned in the Characters tab (${drawableCount} so far).${st.answer === "both" ? " Other words are pinyin only." : ""}`}</p>
    </section>

    <section class="panel">
      <h2>What to practise</h2>
      <div class="chips left">
        ${quick("@latest", "Latest set", pool(["@latest"], st.answer).length)}
        ${quick("@due", "Due", due)}
        ${quick("@mistakes", "Mistakes", mistakes)}
        ${quick("@all", "Everything", pool(["@all"], st.answer).length)}
      </div>
      <p class="sub">Or pick sets:</p>
      ${folders.map((f) => {
        const fs = sets.filter((s) => s.code.startsWith(`${f}/`));
        const allOn = fs.every((s) => sel.includes(s.code));
        return `<details class="folder"${fs.some((s) => sel.includes(s.code)) ? " open" : ""}>
          <summary><span>${f}</span><span class="sub">${plural(fs.length, "set")} · ${fs.reduce((a, s) => a + s.count, 0)} words</span></summary>
          <label class="set-row all"><input type="checkbox" data-folder="${f}"${allOn ? " checked" : ""}> All of ${f}</label>
          ${fs.map((s) => `<label class="set-row"><input type="checkbox" data-set="${s.code}"${sel.includes(s.code) ? " checked" : ""}> set ${esc(s.code.split("/")[1])} <span class="sub">${s.count}</span></label>`).join("")}
        </details>`;
      }).join("")}
    </section>
    ${accountHTML()}

    <div class="start-dock">
      <button type="button" class="button primary block-btn" data-start${n ? "" : " disabled"}>
        ${n ? `Practise: ${esc(describe(sel))} · ${plural(n, "word")}` : st.answer === "hanzi" ? "No drawable words here yet. Learn some characters first!" : "Nothing in this selection"}
      </button>
    </div>`;

  const setSel = (list) => { st.sets = list; save(); renderHome(el); };
  el.onclick = (ev) => {
    const a = ev.target.closest("[data-answer]");
    if (a) { st.answer = a.dataset.answer; save(); renderHome(el); return; }
    const q = ev.target.closest("[data-quick]");
    if (q) { setSel([q.dataset.quick]); return; }
    if (ev.target.closest("[data-start]")) navigate("#/practice/go");
  };
  el.onchange = (ev) => {
    const cur = sel[0].startsWith("@") ? [] : [...sel];
    const t = ev.target;
    if (t.dataset.set) {
      const next = t.checked ? [...cur, t.dataset.set] : cur.filter((x) => x !== t.dataset.set);
      setSel(next.length ? next : ["@latest"]);
    } else if (t.dataset.folder) {
      const fs = sets.filter((s) => s.code.startsWith(`${t.dataset.folder}/`)).map((s) => s.code);
      const next = t.checked ? [...new Set([...cur, ...fs])] : cur.filter((x) => !fs.includes(x));
      setSel(next.length ? next : ["@latest"]);
    }
  };
}

// ---------- session ----------

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Due words first (oldest first), then never-seen words, then the rest shuffled.
function buildQueue(list, recent = []) {
  const p = progress();
  const t = today();
  const avoid = new Set(recent);
  const due = list.filter((e) => p.vocab[e.id]?.due <= t).sort((a, b) => (p.vocab[a.id].due < p.vocab[b.id].due ? -1 : 1));
  const unseen = list.filter((e) => !p.vocab[e.id]);
  const rest = shuffle(list.filter((e) => p.vocab[e.id] && !(p.vocab[e.id].due <= t)));
  const q = [...due, ...shuffle(unseen), ...rest];
  return list.length > avoid.size + 1 ? q.filter((e) => !avoid.has(e.id)).concat(q.filter((e) => avoid.has(e.id))) : q;
}

// Other words that share a meaning with this one (酒店 / 宾馆 = hotel).
function lookalikes(e) {
  const senses = new Set(e._senses);
  return data.allEntries().filter((o) => o.id !== e.id && eligible(o) && o._senses.some((x) => senses.has(x)));
}

export async function startSession(el) {
  el.innerHTML = '<p class="status" style="padding:24px">Loading…</p>';
  await cd.loadCharacters();
  const st = progress().settings;
  const list = pool(st.sets, st.answer);
  const s = { el, answer: st.answer, list, queue: buildQueue(list), recent: [], stats: { done: 0, right: 0, tones: 0, wrong: 0 }, sel: st.sets };
  el.innerHTML = `
    <div class="sess-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="End practice">✕</button>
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
  const done = doneToday("vocab");
  s.el.querySelector(".sess-fill").style.width = `${Math.min(100, (100 * done) / goal)}%`;
  s.el.querySelector(".sess-count").textContent = done >= goal ? `${done} ✓ goal` : `${done} / ${goal}`;
}

function nextCard(s) {
  updateBar(s);
  if (!s.queue.length) s.queue = buildQueue(s.list, s.recent);
  const e = s.queue.shift();
  s.recent = [...s.recent.slice(-4), e.id];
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
      <div class="m"><span class="lang">EN</span><span class="prompt-text">${esc(e.english)}</span></div>
      <div class="m"><span class="lang">IT</span><span class="prompt-text" lang="it">${esc(e.italian)}</span></div>
      <div class="shape">${plural(n, "character")}${e.kind === "phrase" ? " · phrase" : ""}${not ? ` · <span class="not">not ${not}</span>` : ""}</div>
    </div>
    <div class="phase"></div>`;
}

const phase = (s) => body(s).querySelector(".phase");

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
    const { result } = py.check(text, s.card.e);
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
      <p class="feedback-line" aria-live="polite">A hint appears after 3 misses on the same stroke.</p>
      <div class="actions row"><button type="button" class="button ghost" data-show>Show me</button></div>`;
    const w = createWriter(phase(s).querySelector(".writer"), chars[i], { outline: false, show: false });
    const line = phase(s).querySelector(".feedback-line");
    let shown = false;
    const res = await new Promise((resolve) => {
      const run = () => quiz(w, {
        hintAfter: 3,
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
  p.vocab[e.id] = schedule(p.vocab[e.id], grade);
  save();
  logActivity("vocab");
  s.stats.done++;
  const ok = grade === "good" || grade === "easy";
  s.stats[ok ? "right" : grade === "hard" ? "tones" : "wrong"]++;

  const headline = pinyinResult === "right" ? "✓ Right!" : pinyinResult === "tones" ? "Right word, check the tones" : pinyinResult === "wrong" ? "✗ Not this time" : ok ? "✓ Well drawn!" : "Drawn, with some help";
  const cls = ok ? "good" : grade === "hard" ? "warn" : "bad";
  const drawNote = drawn ? `<p class="sub">Drawing: ${drawn.hinted ? "needed a hint" : plural(drawn.mistakes, "mistake")}.</p>` : "";
  phase(s).innerHTML = `
    <div class="verdict ${cls}">${headline}</div>
    <a class="answer-card" href="#/entry/${e.id}">
      <span class="hz" lang="zh-Hans">${esc(e.hanzi)}</span>
      <span class="py">${esc(e.pinyin)}</span>
    </a>
    ${drawNote}
    <div class="actions"><button type="button" class="button primary block-btn" data-next>Next →</button></div>`;
  const nextBtn = phase(s).querySelector("[data-next]");
  nextBtn.onclick = () => nextCard(s);
  nextBtn.focus();
  updateBar(s);
}

function end(s) {
  if (!s.stats.done) { goBack("#/practice"); return; }
  const { done, right, tones, wrong } = s.stats;
  body(s).innerHTML = `<div class="empty">
    <div class="big" lang="zh-Hans">加油</div>
    <h2>${plural(done, "word")} practised</h2>
    <p>✓ ${right} right · ${tones} tones/slips · ✗ ${wrong} to repeat</p>
    <p class="sub">加油 jiāyóu: keep it up! Words you missed come back sooner.</p>
    <button type="button" class="button primary" data-back>Back to Practice</button>
  </div>`;
  s.el.querySelector('[data-act="close"]').onclick = () => goBack("#/practice");
  body(s).querySelector("[data-back]").onclick = () => goBack("#/practice");
}
