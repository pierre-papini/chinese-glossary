// Radicals (部首 bùshǒu): the building blocks of characters, like 亻 in 你 and 他.
//   #/radicals          all of them: the ones from class first, then the others in your characters
//   #/radical/<id>      one radical: meaning, how to write it, your characters that use it
//   #/radicals/quiz     10 questions: what it means, which radical a character has, which character has it
// Data: data/radicals.json (built from src/radicals.tsv by src/build_radicals.py).
// The quiz is practice: it keeps a right/wrong count per radical (progress.radicals,
// synced) to ask about the shaky ones more often, and never touches the reviews.
import * as cd from "./chardata.js";
import { progress, save, logActivity } from "./store.js";
import { createWriter, quiz } from "./writer.js";
import { sayButton, autoplay } from "./sound.js";
import { goBack } from "./nav.js";
import { EDITION } from "./edition.js";
import { setFamilies, mini, canWrite, paint, sun } from "./family.js";
import { esc, plural } from "./ui.js";

let radicals = null;
let loading = null;

export function loadRadicals(url = "data/radicals.json") {
  loading ??= fetch(url).then((r) => r.json()).then((d) => { radicals = d.radicals; setFamilies(radicals); });
  return loading;
}

const byId = (id) => radicals?.find((g) => g.id === id);
// The radical group a character belongs to (its dictionary radical), if we have it.
export const radicalOf = (c) => {
  const r = cd.charInfo(c)?.radical;
  return r ? radicals?.find((g) => g.forms.includes(r)) : undefined;
};
const strokesOf = (g) => g.strokes && { strokes: g.strokes, medians: g.medians };
const short = (text) => text.split(/[;,]/)[0].trim();

// "氵 water · acqua" as a link, for the character pages.
export function radicalLink(c) {
  const g = radicalOf(c);
  return g ? `<a class="rad-link fam${sun(g.ok)}" style="--h:${g.ok}" href="#/radical/${encodeURIComponent(g.id)}"><span lang="zh-Hans" class="rad-link-hz">${g.id}</span> ${g.emoji} ${esc(short(g.english))}<span lang="it"> · ${esc(short(g.italian))}</span></a>` : "";
}

// A character drawn from its stroke data, with the radical's strokes in colour.
export function charSVG(c, highlight = true) {
  const info = cd.charInfo(c);
  if (!info?.strokes) return `<span class="rad-plain" lang="zh-Hans">${c}</span>`;
  const rad = new Set(highlight ? info.radStrokes ?? [] : []);
  return `<svg viewBox="0 0 1024 1024" aria-hidden="true"><g transform="scale(1,-1) translate(0,-900)">${info.strokes.map((d, i) =>
    `<path d="${esc(d)}" class="${rad.has(i) ? "rad-on" : ""}"/>`).join("")}</g></svg>`;
}

function bar(title) {
  return `<div class="sess-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="Close"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <h2 class="stats-title">${title}</h2>
    </div>`;
}

const score = (g) => progress().radicals?.[g.id] ?? { right: 0, wrong: 0 };
const known = (g) => { const s = score(g); return s.right >= 3 && s.right >= 2 * s.wrong; };

// ---------- the list ----------

export async function renderList(el) {
  el.innerHTML = `${bar('Radicals <span class="sub" lang="zh-Hans">部首 bùshǒu</span>')}<div class="sess-body stats-page"><p class="status">Loading…</p></div>`;
  el.querySelector('[data-act="close"]').onclick = () => goBack("#/characters");
  await Promise.all([loadRadicals(), cd.loadCharacters()]);
  const tile = (g) => `<a class="rad-tile fam${sun(g.ok)}${known(g) ? " can" : ""}" style="--h:${g.ok}" href="#/radical/${encodeURIComponent(g.id)}">
      <span class="rad-emoji" aria-hidden="true">${g.emoji}</span>
      <span class="rad-big" lang="zh-Hans">${g.id}</span>
      <span class="rad-mean">${esc(short(g.english))}</span><span class="sub" lang="it">${esc(short(g.italian))}</span>
      <span class="sub">${plural(g.main.length, "character")}</span>${known(g) ? '<span class="tick" aria-label="known">✓</span>' : ""}
    </a>`;
  const fromClass = radicals.filter((g) => g.class);
  const others = radicals.filter((g) => !g.class).sort((a, b) => b.main.length - a.main.length);
  el.querySelector(".stats-page").innerHTML = `
    <p class="sub">The parts that give a character its meaning: 亻 rén (person) in 你 and 他, 氵 (water) in 河 and 洗. Knowing them helps you guess meanings and remember how to write a character.</p>
    <a class="button primary block-btn" href="#/radicals/quiz">Radical quiz: 10 questions</a>
    ${fromClass.length ? `<div class="rad-grid">${fromClass.map(tile).join("")}</div>
    <h2 class="sec">More in your characters <span class="sub">most used first</span></h2>` : ""}
    <div class="rad-grid">${others.map(tile).join("")}</div>`;
}

// ---------- one radical ----------

export async function renderOne(el, id) {
  el.innerHTML = `${bar("Radical")}<div class="sess-body"><p class="status">Loading…</p></div>`;
  el.querySelector('[data-act="close"]').onclick = () => goBack("#/radicals");
  await Promise.all([loadRadicals(), cd.loadCharacters()]);
  const g = byId(id);
  const body = el.querySelector(".sess-body");
  if (!g) { body.innerHTML = '<div class="empty"><h2>No such radical</h2></div>'; return; }
  const s = score(g);
  paint(el, g.id, g.ok);
  body.innerHTML = `
    <div class="field rad-hero fam${sun(g.ok)}${known(g) ? " can" : ""}">
      <span class="rad-huge" lang="zh-Hans">${g.id}</span><span class="rad-medal-emoji" aria-hidden="true">${g.emoji}</span>
      <div class="py big-py"><span lang="zh-Hans">${g.name}</span> ${esc(g.pinyin)} ${sayButton(g.name, g.pinyin)}</div>
      <div class="m"><span class="lang" data-l="en">EN</span><span>${esc(g.english)}</span></div>
      <div class="m"><span class="lang" data-l="it">IT</span><span lang="it">${esc(g.italian)}</span></div>
      ${g.forms.length > 1 ? `<p class="sub">Also written <span lang="zh-Hans">${g.forms.filter((f) => f !== g.id).join(" ")}</span></p>` : ""}
      <p>${esc(g.note)}</p>
      ${s.right + s.wrong ? `<p class="sub">Quiz: ${s.right} right, ${s.wrong} wrong${known(g) ? " · known ✓" : ""}</p>` : ""}
    </div>
    ${strokesOf(g) ? `<h3 class="sec">How to write it</h3>
      <div class="writer-wrap"><div class="writer"></div></div>
      <p class="feedback-line" aria-live="polite"></p>
      <div class="actions row"><button type="button" class="button" data-replay>▶ Play again</button><button type="button" class="button" data-try>Try it</button></div>` : ""}
    <h3 class="sec">${EDITION.own ? "In your characters" : "Characters with it"} <span class="sub">${plural(g.main.length, "character")}, radical in colour</span></h3>
    <div class="rad-chars">${g.main.map((c) => `<a class="rad-char fam${sun(g.ok)}${canWrite(c) ? " can" : ""}" style="--h:${g.ok}" href="#/char/${encodeURIComponent(c)}" aria-label="${c}">${charSVG(c)}<span class="sub">${esc(cd.pinyinOf(c).split(/[,/]/)[0])}</span></a>`).join("")}</div>
    ${g.also.length ? `<h3 class="sec">Also has it as a part</h3><div class="tiles small">${g.also.map((c) => mini(c, `#/char/${encodeURIComponent(c)}`)).join("")}</div>` : ""}`;
  autoplay(body.querySelector(".rad-hero"));
  if (!strokesOf(g)) return;
  const box = body.querySelector(".writer");
  const line = body.querySelector(".feedback-line");
  const draw = (outline) => createWriter(box, g.drawn, { outline, show: false, data: strokesOf(g) });
  let w = draw(true);
  w.animateCharacter();
  body.querySelector("[data-replay]").onclick = async () => { w = draw(true); w.animateCharacter(); line.textContent = ""; };
  body.querySelector("[data-try]").onclick = async () => {
    w = draw(true);
    line.textContent = "Trace it, following the grey outline.";
    const r = await quiz(w, { hintAfter: 2, charData: strokesOf(g), onStroke: (st, ok) => { line.textContent = ok ? `Stroke ${st.strokeNum + 1} ✓` : "Not quite, follow the outline."; } });
    line.textContent = r.mistakes ? `Done, with ${plural(r.mistakes, "slip")}.` : "Clean! 👌";
  };
}

// ---------- quiz ----------

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Radicals you get wrong come back more; the ones from class a little more too.
function pick(n) {
  const weight = (g) => { const s = score(g); return Math.max(0.2, 1 + 2 * s.wrong - 0.5 * s.right) * (g.class ? 2 : 1); };
  const pool = radicals.filter((g) => g.main.length);
  const out = [];
  while (out.length < n && out.length < pool.length) {
    const left = pool.filter((g) => !out.includes(g));
    let r = Math.random() * left.reduce((a, g) => a + weight(g), 0);
    out.push(left.find((g) => (r -= weight(g)) <= 0) ?? left.at(-1));
  }
  return out;
}

const has = (c, g) => g.main.includes(c) || g.also.includes(c);
const others = (g, n, ok = () => true) => shuffle(radicals.filter((x) => x !== g && ok(x))).slice(0, n);

// Three kinds of question about one radical.
function question(g) {
  const kinds = ["meaning", "which", "spot"];
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  if (kind === "which") {
    const c = g.main[Math.floor(Math.random() * Math.min(8, g.main.length))];
    const r = cd.readings(c)[0];
    return { g, kind, c, prompt: `<p class="instr">Which radical does this character have?</p><div class="rad-q">${charSVG(c, false)}</div><p class="sub center">${esc(cd.pinyinOf(c))} · ${esc(short(r.english))}</p>`,
      options: shuffle([g, ...others(g, 3, (x) => !has(c, x))]).map((x) => ({ key: x.id, html: `<span class="rad-opt" lang="zh-Hans">${x.id}</span><span class="sub">${esc(short(x.english))}</span>`, right: x === g })) };
  }
  if (kind === "spot") {
    const right = g.main[Math.floor(Math.random() * Math.min(10, g.main.length))];
    const wrong = shuffle(cd.ranking().slice(0, 250).filter((c) => !has(c, g) && c !== right)).slice(0, 3);
    return { g, kind, prompt: `<p class="instr">Which character has <span lang="zh-Hans" class="rad-inline">${g.id}</span> (${esc(short(g.english))})?</p>`,
      options: shuffle([right, ...wrong]).map((c) => ({ key: c, html: `<span class="rad-opt" lang="zh-Hans">${c}</span>`, right: c === right })) };
  }
  return { g, kind, prompt: `<p class="instr">What does this radical mean?</p><div class="rad-q"><span lang="zh-Hans">${g.id}</span></div>`,
    options: shuffle([g, ...others(g, 3, (x) => short(x.english) !== short(g.english))]).map((x) => ({ key: x.id, html: `<span>${esc(short(x.english))}</span><span class="sub" lang="it">${esc(short(x.italian))}</span>`, right: x === g })) };
}

export async function startQuiz(el) {
  el.innerHTML = `<div class="sess-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="Close"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <div class="sess-track"><div class="sess-fill"></div></div>
      <span class="sess-count"></span>
    </div><div class="sess-body"><p class="status">Loading…</p></div>`;
  el.querySelector('[data-act="close"]').onclick = () => goBack("#/radicals");
  await Promise.all([loadRadicals(), cd.loadCharacters()]);
  const qs = pick(10).map(question);
  const body = el.querySelector(".sess-body");
  let i = 0, right = 0;
  const next = () => {
    el.querySelector(".sess-fill").style.width = `${(100 * i) / qs.length}%`;
    el.querySelector(".sess-count").textContent = `${Math.min(i + 1, qs.length)} / ${qs.length}`;
    if (i >= qs.length) {
      body.innerHTML = `<div class="empty"><div class="big" lang="zh-Hans">部首</div><h2>${right} of ${qs.length} right</h2>
        <p>${right === qs.length ? "Perfect! 太棒了 tài bàng le!" : "The ones you missed will come up more often."}</p>
        <div class="actions"><a class="button primary" href="#/radicals">Back to radicals</a></div></div>`;
      return;
    }
    const q = qs[i];
    body.innerHTML = `${q.prompt}<div class="options">${q.options.map((o) => `<button type="button" class="button opt" data-key="${esc(o.key)}">${o.html}</button>`).join("")}</div><div class="result" hidden></div>`;
    body.querySelector(".options").onclick = (ev) => {
      const b = ev.target.closest("[data-key]");
      if (!b || body.querySelector(".options").dataset.done) return;
      body.querySelector(".options").dataset.done = "1";
      const chosen = q.options.find((o) => o.key === b.dataset.key);
      for (const btn of body.querySelectorAll("[data-key]")) {
        btn.disabled = true;
        if (q.options.find((o) => o.key === btn.dataset.key).right) btn.classList.add("right");
      }
      if (!chosen.right) b.classList.add("wrong");
      const p = progress();
      p.radicals ??= {};
      const s = { ...score(q.g) };
      s[chosen.right ? "right" : "wrong"]++;
      p.radicals[q.g.id] = s;
      save();
      logActivity("radicals");
      if (chosen.right) right++;
      const r = body.querySelector(".result");
      r.hidden = false;
      r.innerHTML = `<p><b>${chosen.right ? "✓ Right!" : "✗ Not this time."}</b> <span lang="zh-Hans">${q.g.id}</span> ${esc(q.g.name)} ${esc(q.g.pinyin)}: ${esc(q.g.english)}<span lang="it"> · ${esc(q.g.italian)}</span></p>
        <p class="sub">${esc(q.g.note)}</p>
        <button type="button" class="button primary block-btn">${i + 1 < qs.length ? "Next →" : "Finish"}</button>`;
      r.querySelector("button").onclick = () => { i++; next(); };
      r.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
  };
  next();
}

// Panel for the Characters tab.
export function panelHTML() {
  const n = radicals?.length;
  return `<section class="panel">
      <h2>Radicals <span class="sub" lang="zh-Hans">部首 bùshǒu</span></h2>
      <p class="sub">The building blocks of characters, like 亻 in 你 and 他: what they mean, how to write them, where they appear.${n && EDITION.own ? ` 10 from your class and ${n - 10} more.` : ""}</p>
      <div class="actions row"><a class="button" href="#/radicals">See them</a><a class="button" href="#/radicals/quiz">Quiz</a></div>
    </section>`;
}
