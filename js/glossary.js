// Glossary tab: search page, entry detail (#/entry/<id>) and the
// "every entry with this character" page (#/char/<汉字>).
import * as data from "./data.js";
import * as cd from "./chardata.js";
import { progress, today, daysBetween } from "./store.js";
import { navigate } from "./nav.js";
import { sayButton } from "./sound.js";
import { radicalLink, charSVG } from "./radicals.js";
import { blocks, fam, canWrite } from "./family.js";
import { esc, fmt, formatSource, plural, cardHTML, listHTML, relativeDay } from "./ui.js";

const MODES = {
  pinyin: { label: "Pinyin", placeholder: "Pinyin, e.g. hao or zhongguo" },
  meaning: { label: "Meaning", placeholder: "English or Italian, e.g. city / città" },
  hanzi: { label: "Characters", placeholder: "Characters, e.g. 电" },
};
const PAGE = 120;
const DEBOUNCE_MS = 80;
const CJK = /[㐀-鿿豈-﫿]/;

const $ = (sel) => document.querySelector(sel);
let input, clearBtn, results, segButtons;

const state = { mode: "pinyin", autoFrom: null, limit: PAGE, composing: false };

// ---------- search page ----------

function setMode(mode, { auto = false } = {}) {
  state.mode = mode;
  if (!auto) state.autoFrom = null;
  for (const b of segButtons) b.setAttribute("aria-checked", String(b.dataset.mode === mode));
  input.placeholder = MODES[mode].placeholder;
}

function startHTML() {
  return `<div class="empty start">
    <h2 class="huge"><b>${data.allEntries().length}</b> words and phrases. Which one?</h2>
    <ul class="tips">
      <li><b>Pinyin</b>: no tones needed. <i>hao</i>, <i>zhong guo</i>, <i>nv</i> for nǚ all work.</li>
      <li><b>Meaning</b>: English and Italian at once. <i>citta</i> finds città.</li>
      <li><b><span lang="zh-Hans">汉字</span></b>: type a character and it switches mode on its own.</li>
    </ul>
    <div class="chips"><button type="button" class="chip" data-action="random">Show me a random word</button><a class="chip" href="#/settings">Settings</a></div>
  </div>`;
}

function emptyHTML(raw) {
  const q = raw.trim();
  const others = Object.keys(MODES)
    .filter((m) => m !== state.mode)
    .map((m) => [m, data.search(q, m).length])
    .filter(([, n]) => n > 0);
  const chips = others.map(([m, n]) =>
    `<button type="button" class="chip" data-switch="${m}">${plural(n, "match")} in ${MODES[m].label}</button>`).join("");
  const why = state.mode === "hanzi" && !data.hasHanzi(q)
    ? "Characters mode needs characters (汉字 hànzì). Try the Chinese keyboard, or another mode."
    : "Either it's not in your flashcards yet, or it's hiding under another spelling.";
  return `<div class="empty">
    <div class="big" lang="zh-Hans">没有</div>
    <h2>Nothing for “${esc(q)}” in ${MODES[state.mode].label}</h2>
    <p><span lang="zh-Hans">没有</span> méiyǒu: there isn't any. ${why}</p>
    ${chips ? `<div class="chips">${chips}</div>` : ""}
  </div>`;
}

function runSearch({ resetLimit = true } = {}) {
  const q = input.value;
  clearBtn.hidden = q.length === 0;
  if (resetLimit) state.limit = PAGE;
  if (!q.trim()) { results.innerHTML = startHTML(); return; }
  const list = data.search(q, state.mode);
  if (!list.length) { results.innerHTML = emptyHTML(q); return; }
  const more = list.length > state.limit
    ? `<button type="button" class="more" data-action="more">Show all ${list.length}</button>` : "";
  results.innerHTML = `<p class="status">${plural(list.length, "result")}</p>${listHTML(list, state.limit)}${more}`;
  if (resetLimit) window.scrollTo(0, 0);
}

let timer;
function onInput() {
  if (state.composing) return; // wait until the Chinese keyboard commits characters
  const q = input.value;
  if (data.hasHanzi(q) && state.mode !== "hanzi") {
    const from = state.mode;
    setMode("hanzi", { auto: true });
    state.autoFrom = from;
  } else if (state.autoFrom && !data.hasHanzi(q)) {
    setMode(state.autoFrom);
  }
  clearTimeout(timer);
  timer = setTimeout(runSearch, DEBOUNCE_MS);
}

export function init() {
  input = $("#q");
  clearBtn = $("#clear");
  results = $("#results");
  segButtons = [...document.querySelectorAll("#tab-glossary .seg button")];

  input.addEventListener("input", onInput);
  input.addEventListener("compositionstart", () => { state.composing = true; });
  input.addEventListener("compositionend", () => { state.composing = false; onInput(); });
  input.addEventListener("keydown", (ev) => { if (ev.key === "Enter") input.blur(); });
  clearBtn.addEventListener("click", () => {
    input.value = "";
    if (state.autoFrom) setMode(state.autoFrom);
    runSearch();
    input.focus();
  });
  for (const b of segButtons) {
    b.addEventListener("click", () => { setMode(b.dataset.mode); runSearch(); input.focus(); });
  }
  results.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-action], button[data-switch]");
    if (!btn) return;
    if (btn.dataset.switch) { setMode(btn.dataset.switch); runSearch(); return; }
    if (btn.dataset.action === "more") { state.limit = Infinity; runSearch({ resetLimit: false }); }
    if (btn.dataset.action === "random") {
      const all = data.allEntries();
      navigate(`#/entry/${all[Math.floor(Math.random() * all.length)].id}`);
    }
  });
  setMode("pinyin");
  runSearch();
}

export const focusSearch = () => input?.focus();

// ---------- entry + character pages ----------

function sensesHTML(text, lang) {
  const senses = text.split(/;\s*/).filter(Boolean);
  const attr = lang === "it" ? ' lang="it"' : "";
  return senses.length > 1
    ? `<ol${attr}>${senses.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`
    : `<p class="one"${attr}>${esc(text)}</p>`;
}

function charButton(c) {
  return `<a ${fam(c, "char-btn")} href="#/char/${encodeURIComponent(c)}" lang="zh-Hans" aria-label="Entries containing ${c}">${c}</a>`;
}

function heroHTML(e) {
  if (!e.hanzi.includes("[")) {
    const parts = [...e.hanzi].map((c) => CJK.test(c) ? charButton(c) : `<span class="plain-hz">${esc(c)}</span>`);
    return `<div class="chars" style="--n:${[...e.hanzi].filter((c) => CJK.test(c)).length}">${parts.join("")}</div>`;
  }
  // Pattern: show it as text, then the real characters (outside placeholders) as buttons.
  const outside = e.hanzi.replace(/\[[^\]]*\]/g, "");
  const chars = [...new Set([...outside].filter((c) => CJK.test(c)))];
  return `<div class="hz" lang="zh-Hans">${blocks(e.hanzi)}</div>
    ${chars.length ? `<div class="chars" style="--n:6;margin-top:12px">${chars.map(charButton).join("")}</div>` : ""}`;
}

export function entryView(id) {
  const e = data.getEntry(id);
  if (!e) {
    document.title = "Not found · Chinese Glossary";
    return `<div class="empty"><div class="big" lang="zh-Hans">?</div><h2>No entry number ${esc(id)}</h2>
      <p>It may have been a link from an older version.</p></div>`;
  }
  document.title = `${e.hanzi} ${e.pinyin} · Chinese Glossary`;
  const badge = e.kind === "word" ? "" : ` <span class="badge">${e.kind}</span>`;
  const homophones = data.samePinyin(e);
  return `<div class="hero">
      ${heroHTML(e)}
      <div class="py">${fmt(e.pinyin)}${badge} ${sayButton(e.hanzi, e.pinyin)}</div>
      <div class="hint">Tap a character to see every entry that uses it, or to learn to write it.</div>
    </div>
    <div class="block"><h3>English</h3>${sensesHTML(e.english, "en")}</div>
    <div class="block"><h3>Italiano</h3>${sensesHTML(e.italian, "it")}</div>
    <div class="block"><h3>From your sets</h3><p class="one">${e.sources.map(formatSource).join(", ")}</p></div>
    ${homophones.length ? `<h2 class="related-title">Same pinyin, different word <small>(tones ignored)</small></h2>
      <div class="compact">${listHTML(homophones)}</div>` : ""}`;
}

function learnStatus(c) {
  const rec = progress().chars[c];
  if (!rec) return "Not learned yet.";
  const days = daysBetween(today(), rec.due);
  return `Learned ✓ · next review ${relativeDay(days)}.`;
}

export function charView(c) {
  const list = data.entriesContaining(c);
  document.title = `${c} · Chinese Glossary`;
  const canLearn = !cd.isLoaded() || cd.hasStrokes(c);
  return `<div ${fam(c, "field hero")}><div class="field-char" lang="zh-Hans">${cd.hasStrokes(c) ? charSVG(c) : esc(c)}</div>
      ${cd.readings(c).filter((r) => r.pinyin).map((r) => `<div class="py">${esc(r.pinyin)} ${sayButton(c, r.pinyin)}</div>`).join("")}
      ${canLearn ? `<p class="hint">${cd.isLoaded() ? learnStatus(c) : ""}</p>
      ${radicalLink(c) ? `<p class="hint">Radical: ${radicalLink(c)}</p>` : ""}
      <a class="button primary" href="#/learn/char/${encodeURIComponent(c)}">${canWrite(c) ? "Practise" : "Learn to write"} <span lang="zh-Hans">${esc(c)}</span></a>` : ""}
    </div>
    <h2 class="related-title">${plural(list.length, "entry")} with <span lang="zh-Hans">${esc(c)}</span></h2>
    ${list.length ? `<div class="compact">${listHTML(list)}</div>` : "<p>None yet.</p>"}`;
}

export { cardHTML };
