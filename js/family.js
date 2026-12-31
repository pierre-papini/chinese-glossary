// The app's colour rule: colour always means a radical family.
//
// - Every character has the colour of its radical (氵 blue, 艹 green, 讠 teal…, set by
//   `hue` in src/radicals.tsv). Characters outside the 43 radicals are neutral grey.
// - Pale = not learned yet. Solid = you've learned to write it ("can").
// - The app itself takes the colour of today's first new character that has one (paintToday).
//
// In CSS, .fam + --h (an OKLCH hue) gives an element its family's --solid, --on (text on
// solid), --tint, --ink and --edge. Yellows (.sun) are bright with dark text: a dark yellow is mud.
// Never colour a prompt by its answer: the colour gives away the radical.
import { progress } from "./store.js";
import { EDITION } from "./edition.js";

const CJK = /[㐀-䶿一-鿿豈-﫿⺀-⻿]/;
const hues = new Map();

export function setFamilies(radicals) {
  for (const g of radicals) for (const c of [...g.forms, ...g.main]) if (!hues.has(c)) hues.set(c, g.ok);
}

const isYellow = (h) => h >= 72 && h <= 115;
export const sun = (h) => (isYellow(h) ? " sun" : "");
export const canWrite = (c) => Boolean(progress().chars[c]);

// Attributes for an element that stands for one character.
export function fam(c, cls = "") {
  const h = hues.get(c);
  return `class="fam${h === undefined ? " none" : sun(h)}${canWrite(c) ? " can" : ""}${cls ? ` ${cls}` : ""}"${h === undefined ? "" : ` style="--h:${h}"`}`;
}

// The same, on an existing element. c = null: back to the app's own colour.
export function paint(el, c, h = c ? hues.get(c) : undefined) {
  el.classList.toggle("fam", Boolean(c));
  el.classList.toggle("none", Boolean(c) && h === undefined);
  el.classList.toggle("sun", h !== undefined && isYellow(h));
  if (h === undefined) el.style.removeProperty("--h");
  else el.style.setProperty("--h", h);
}

const escape = (s) => s.replace(/[&<>"]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[x]);

// A word as a row of coloured squares, one per character. [Placeholders] and
// punctuation stay text.
export function blocks(hanzi, cls = "") {
  const parts = hanzi.match(/\[[^\]]*\]|./gu) ?? [];
  const n = parts.filter((x) => CJK.test(x) && !x.startsWith("[")).length;
  return `<span class="blks${cls ? ` ${cls}` : ""}" style="--n:${n}" role="img" aria-label="${escape(hanzi)}">${parts.map((x) =>
    (x.startsWith("[") ? `<span class="ph">${escape(x.slice(1, -1))}</span>`
      : CJK.test(x) ? `<span ${fam(x, "blk")}>${x}</span>`
        : `<span class="mark">${escape(x)}</span>`)).join("")}</span>`;
}

// Small square for one character, as a link or not.
export const mini = (c, href = "") => (href ? `<a ${fam(c, "mini")} lang="zh-Hans" href="${href}">${c}</a>` : `<span ${fam(c, "mini")} lang="zh-Hans">${c}</span>`);

// How well a learned character sits: 1 new, 2 getting there, 3 strong (as in Stats).
const strength = (r) => (r.interval >= 30 ? 3 : r.interval >= 7 ? 2 : 1);

// Every character as one small square, grouped by family: the map fills with colour.
export function mapHTML(chars) {
  const p = progress().chars;
  const order = [...chars].sort((a, b) => (hues.get(a) ?? 999) - (hues.get(b) ?? 999));
  const known = order.filter((c) => p[c]).length;
  return `<div class="map" role="img" aria-label="${known} of ${order.length} characters learned">${order.map((c) => {
    const h = hues.get(c);
    return `<i class="fam${h === undefined ? " none" : sun(h)}${p[c] ? ` s${strength(p[c])}` : ""}"${h === undefined ? "" : ` style="--h:${h}"`}></i>`;
  }).join("")}</div>`;
}

// A daily goal as squares that fill up.
export const goalHTML = (done, goal) => `<div class="goal" style="--n:${goal > 25 ? 25 : goal}" role="img" aria-label="${done} of ${goal}">${Array.from({ length: goal }, (_, i) => `<i${i < done ? ' class="on"' : ""}></i>`).join("")}</div>`;

export function paintToday() {
  const h = EDITION.hue ?? (progress().daily?.picks ?? []).map((c) => hues.get(c)).find((x) => x !== undefined && !isYellow(x)); // yellow is too pale for buttons and big numbers on white
  if (h === undefined) document.documentElement.style.removeProperty("--h");
  else document.documentElement.style.setProperty("--h", h);
}
