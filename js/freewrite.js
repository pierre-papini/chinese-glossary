// "Write freely" (Characters → Practise): write the whole character with no help,
// then get stars and tips (js/rate.js). Plus the 🚩 button and its page (#/flags).
//
// Made for a pencil: once one has been used on a device, touches in the box are
// ignored, so a resting palm doesn't draw (there's a switch to use a finger).
// Doesn't change reviews. A flag saves the drawing with its rating, syncs, and is
// saved as a file on #/flags, to open in src/rating_lab.html and improve rate.js.
import * as cd from "./chardata.js";
import { rate, VERSION } from "./rate.js";
import { progress, logActivity, addFlag, today } from "./store.js";
import { createWriter } from "./writer.js";
import { saveJSON } from "./backup.js";
import { goBack } from "./nav.js";
import { EDITION } from "./edition.js";
import { PEN_KEY } from "./settings.js"; // this device: "pen" (ignore touches) | "any"
import { esc, plural, shortDate } from "./ui.js";

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const readPen = () => { try { return localStorage.getItem(PEN_KEY); } catch { return null; } };
const writePen = (v) => { try { localStorage.setItem(PEN_KEY, v); } catch { /* blocked */ } };

// ---------- the writing box ----------

// Strokes are [[x, y], …] in box units (0–1, y down), whatever the size on screen.
export function createPad(box, { onChange = () => {}, onPen = () => {} } = {}) {
  const canvas = document.createElement("canvas");
  box.append(canvas);
  const ctx = canvas.getContext("2d");
  let strokes = [];
  let active = null; // { id, type, pts }
  let size = 0;

  const width = (p) => (size / 42) * (p ? 0.5 + p : 1);
  function segment(a, b) {
    ctx.beginPath();
    ctx.lineWidth = width(b[2]);
    ctx.moveTo(a[0] * size, a[1] * size);
    ctx.lineTo(b[0] * size, b[1] * size);
    ctx.stroke();
  }
  const drawStroke = (pts) => { segment(pts[0], pts[0]); for (let i = 1; i < pts.length; i++) segment(pts[i - 1], pts[i]); };
  function redraw() {
    const ratio = window.devicePixelRatio || 1;
    size = canvas.clientWidth;
    canvas.width = canvas.height = Math.round(size * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = css("--text");
    strokes.forEach((s) => drawStroke(s.pts));
    if (active) drawStroke(active.pts);
  }
  new ResizeObserver(redraw).observe(canvas);

  const point = (ev, r) => [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height, ev.pointerType === "pen" ? ev.pressure : 0];

  canvas.addEventListener("pointerdown", (ev) => {
    if (ev.button > 0) return;
    const pen = ev.pointerType === "pen";
    if (pen && !readPen()) {
      writePen("pen"); // first time: whatever the palm drew so far goes
      strokes = strokes.filter((s) => s.type !== "touch");
      onPen();
    }
    if (ev.pointerType === "touch" && readPen() === "pen") return;
    if (active && !(pen && active.type === "touch")) return; // one stroke at a time; the pencil beats the palm
    ev.preventDefault();
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* not a real pointer */ }
    active = { id: ev.pointerId, type: ev.pointerType, pts: [point(ev, canvas.getBoundingClientRect())] };
    redraw();
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!active || ev.pointerId !== active.id) return;
    const r = canvas.getBoundingClientRect();
    const all = ev.getCoalescedEvents?.() ?? [];
    for (const e of all.length ? all : [ev]) {
      const p = point(e, r), last = active.pts.at(-1);
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.004) continue;
      segment(last, p);
      active.pts.push(p);
    }
  });
  const finish = (keep) => (ev) => {
    if (!active || ev.pointerId !== active.id) return;
    const { pts, type } = active;
    active = null;
    const length = pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    if (keep && length > 0.012) strokes.push({ pts, type }); // shorter = an accidental touch
    redraw();
    onChange();
  };
  canvas.addEventListener("pointerup", finish(true));
  canvas.addEventListener("pointercancel", finish(false));
  // Stops the iPad from scrolling, selecting or magnifying while you write.
  for (const type of ["touchstart", "touchmove"]) canvas.addEventListener(type, (ev) => ev.preventDefault(), { passive: false });

  return {
    strokes: () => strokes.map((s) => s.pts.map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4])),
    usedPen: () => strokes.some((s) => s.type === "pen"),
    undo() { strokes.pop(); redraw(); onChange(); },
    clear() { strokes = []; redraw(); onChange(); },
  };
}

// ---------- your writing on top of the model ----------

export function overlaySVG(strokes, char, fit, tip = null) {
  const k = 1000 / (1024 * fit.s);
  const model = char.strokes.map((d, j) => `<path d="${esc(d)}" class="${tip?.model?.includes(j) ? "hit" : ""}"/>`).join("");
  const yours = strokes.map((s, i) =>
    `<polyline points="${s.map(([x, y]) => `${(x * 1000).toFixed(1)},${(y * 1000).toFixed(1)}`).join(" ")}" class="${tip?.yours?.includes(i) ? "hit" : ""}"/>`).join("");
  return `<svg viewBox="0 0 1000 1000" role="img" aria-label="Your writing on top of the model">
    <g class="model" transform="matrix(${k} 0 0 ${-k} ${(-fit.tx / fit.s) * 1000} ${((900 / 1024 - fit.ty) / fit.s) * 1000})">${model}</g>
    <g class="yours">${yours}</g></svg>`;
}

const LEVEL = (x) => (x >= 0.85 ? "great" : x >= 0.65 ? "good" : x >= 0.4 ? "so-so" : "needs work");
const PRAISE = ["", "Keep going: compare it with the model.", "A start. One thing at a time.", "Getting there.", "Nice writing!", "Beautiful! 写得很好 xiě de hěn hǎo!"];

// ---------- the practice step ----------

// onNext(stars) is called when you move on.
export function freeStep(el, c, { prompt, nextLabel, onNext }) {
  const char = cd.charInfo(c);
  const radical = cd.partInfo(char.radical)?.pinyin?.[0];
  const named = { ...char, radical: radical ? `${char.radical} (${radical})` : char.radical };
  let counted = false;

  function write() {
    el.innerHTML = `
      <p class="instr">Write the whole character. No hints, no corrections until you're done.</p>
      ${prompt}
      <div class="free-box grid-box"></div>
      <p class="sub pen-line"></p>
      <div class="actions free-tools">
        <button type="button" class="button" data-undo disabled>Undo</button>
        <button type="button" class="button" data-clear disabled>Clear</button>
        <button type="button" class="button primary" data-done disabled>Done</button>
      </div>`;
    const line = el.querySelector(".pen-line");
    const penLine = () => {
      const pen = readPen();
      line.innerHTML = pen ? `${pen === "pen" ? "✏️ Pencil only, so your palm doesn't draw." : "Pencil and finger both draw."} <button type="button" class="linkish" data-pen>${pen === "pen" ? "Use a finger too" : "Pencil only"}</button>` : "";
    };
    line.onclick = (ev) => {
      if (!ev.target.closest("[data-pen]")) return;
      writePen(readPen() === "pen" ? "any" : "pen");
      penLine();
    };
    penLine();
    const buttons = el.querySelectorAll(".free-tools button");
    const pad = createPad(el.querySelector(".free-box"), {
      onPen: penLine,
      onChange: () => buttons.forEach((b) => { b.disabled = !pad.strokes().length; }),
    });
    el.querySelector("[data-undo]").onclick = () => pad.undo();
    el.querySelector("[data-clear]").onclick = () => pad.clear();
    el.querySelector("[data-done]").onclick = () => {
      const strokes = pad.strokes();
      if (strokes.length) show(strokes, pad.usedPen());
    };
  }

  function show(strokes, pen) {
    const r = rate(strokes, named);
    if (!counted) { counted = true; logActivity("charPractice"); }
    const tips = [...r.tips];
    if (!r.wrong && r.fit.s > 2 && tips.length < 2) tips.push({ text: "Write bigger: fill more of the box." });
    const fit = r.wrong ? { s: 1, tx: 0, ty: 0 } : r.fit;
    const row = (name, x) => `<div class="score"><span>${name}</span><span class="score-track"><span style="width:${Math.round(100 * Math.max(0.04, x))}%"></span></span><span class="sub">${LEVEL(x)}</span></div>`;
    el.innerHTML = `
      <div class="free-stars" role="img" aria-label="${r.stars} out of 5 stars">${"★".repeat(r.stars)}<span>${"★".repeat(5 - r.stars)}</span></div>
      <p class="instr">${r.wrong ? "Hmm." : esc(PRAISE[r.stars])}</p>
      <div class="free-box grid-box overlay"></div>
      <p class="sub free-key"><i class="k-yours"></i>yours <i class="k-model"></i>model${tips.some((t) => t.model?.length || t.yours?.length) ? ' <i class="k-hit"></i>the tip you picked' : ""}</p>
      ${tips.length ? `<div class="tips-list">${tips.map((t, i) => `<button type="button" class="tip" data-tip="${i}">${r.stars === 5 ? "✨" : "💡"} <span>${esc(t.text)}</span></button>`).join("")}</div>` : '<p class="instr">Nothing to fix. 👏</p>'}
      ${r.wrong ? "" : `<div class="scores">${row("Strokes", r.parts.strokes)}${row("Shape", r.parts.shape)}${row("Balance", r.parts.balance)}</div>`}
      <div class="actions row">
        <button type="button" class="button" data-again>↻ Try again</button>
        <button type="button" class="button" data-order>▶ Stroke order</button>
      </div>
      <div class="actions"><button type="button" class="button primary block-btn" data-next>${esc(nextLabel)}</button></div>
      ${EDITION.flags ? `<div class="flag-area"><button type="button" class="linkish" data-flag>Something's wrong with this rating</button></div>` : ""}`;

    const box = el.querySelector(".free-box");
    const pick = (i) => {
      box.className = "free-box grid-box overlay";
      box.removeAttribute("style");
      box.innerHTML = overlaySVG(strokes, char, fit, tips[i]);
      el.querySelectorAll(".tip").forEach((b, k) => b.classList.toggle("on", k === i));
    };
    pick(0);
    el.closest(".session")?.scrollTo(0, 0);
    el.onclick = (ev) => { const b = ev.target.closest("[data-tip]"); if (b) pick(Number(b.dataset.tip)); };
    el.querySelector("[data-again]").onclick = () => { el.onclick = null; write(); };
    el.querySelector("[data-order]").onclick = () => {
      box.classList.remove("overlay");
      createWriter(box, c, { outline: true, show: false }).animateCharacter();
    };
    el.querySelector("[data-next]").onclick = () => { el.onclick = null; onNext(r.stars); };
    el.querySelector("[data-flag]")?.addEventListener("click", () => flag({
      c, strokes, stars: r.stars, tips: tips.map((t) => t.text), v: VERSION, pen,
      parts: Object.fromEntries(Object.entries(r.parts).map(([k, x]) => [k, Math.round(x * 100) / 100])),
    }));
  }

  // One tap saves it; saying what was wrong is optional.
  function flag(data) {
    const id = addFlag({ ...data, at: new Date().toISOString(), note: "" });
    const area = el.querySelector(".flag-area");
    area.innerHTML = `<p><b>Flagged.</b> Your writing and this rating are saved.</p>
      <form class="flag-form"><input type="text" maxlength="300" placeholder="What was wrong? (optional)" aria-label="What was wrong?" autocomplete="off"><button type="submit" class="button">Add</button></form>`;
    area.querySelector("form").onsubmit = (ev) => {
      ev.preventDefault();
      const note = area.querySelector("input").value.trim();
      if (!note) return;
      addFlag({ note }, id);
      area.innerHTML = "<p><b>Flagged, with your note.</b> Thank you!</p>";
    };
  }

  write();
}

// ---------- flagged ratings (#/flags) ----------

const flagList = () => Object.entries(progress().flags ?? {}).sort(([a], [b]) => (a < b ? 1 : -1));

export function flagsLink() {
  const n = flagList().length;
  return n ? `<a class="stats-link flags-link" href="#/flags">${plural(n, "flagged rating")}</a>` : "";
}

export function renderFlags(el, message = "") {
  const all = flagList();
  el.innerHTML = `
    <div class="sess-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="Close"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <h2 class="stats-title">Flagged ratings</h2>
    </div>
    <div class="sess-body stats-page">
      <p class="backup-msg" role="status">${esc(message)}</p>
      <section class="panel">
        <p class="sub">${all.length ? "Save them as a file and give it to Claude, to make the ratings fairer. They sync, so you can do this on your Mac." : "Nothing flagged yet. When a rating seems wrong, tap “Something's wrong with this rating” under it."}</p>
        ${all.length ? '<button type="button" class="button primary block-btn" data-save>Save the file</button>' : ""}
      </section>
      ${all.map(([, f]) => `<section class="panel flag-item">
        <div class="grid-box flag-pic"><svg viewBox="0 0 1000 1000" aria-hidden="true"><g class="yours">${f.strokes.map((s) => `<polyline points="${s.map(([x, y]) => `${(Number(x) * 1000).toFixed(0)},${(Number(y) * 1000).toFixed(0)}`).join(" ")}"/>`).join("")}</g></svg></div>
        <div><b lang="zh-Hans">${esc(f.c)}</b> ${"★".repeat(f.stars)} <span class="sub">${shortDate(today(new Date(f.at)))}</span>
          ${f.note ? `<p>“${esc(f.note)}”</p>` : ""}<p class="sub">${f.tips.map(esc).join(" ")}</p></div>
      </section>`).join("")}
    </div>`;
  el.querySelector('[data-act="close"]').onclick = () => goBack("#/characters");
  el.querySelector("[data-save]")?.addEventListener("click", async () => {
    const ok = await saveJSON(`glossary-flags-${today()}.json`, JSON.stringify({ app: "chinese-glossary", kind: "flags", flags: all.map(([, f]) => f) }));
    if (ok) renderFlags(el, "Saved ✓ Now give the file to Claude.");
  });
}
