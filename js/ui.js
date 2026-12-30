// Small HTML helpers shared by all tabs.
import { sayButton } from "./sound.js";
import { blocks } from "./family.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Mute grammar placeholders such as [数字] / [number].
export const fmt = (s) => esc(s).replace(/\[([^\]]*)\]/g, '<span class="ph">[$1]</span>');

export const formatSource = (src) => {
  const [folder, set] = src.split("/");
  return `${folder} · set ${set}`;
};

export const plural = (n, word) =>
  `${n} ${n === 1 ? word : word.endsWith("y") ? `${word.slice(0, -1)}ies` : word.endsWith("ch") ? `${word}es` : `${word}s`}`;

export function cardHTML(e) {
  const badge = e.kind === "word" ? "" : `<span class="badge">${e.kind}</span>`;
  const long = e.hanzi.includes("[") || [...e.hanzi].length > 3; // long ones: squares above the text, not beside it
  return `<div class="card-wrap">${sayButton(e.hanzi, e.pinyin)}<a class="card${long ? " long" : ""}" href="#/entry/${e.id}">
    <span class="hz" lang="zh-Hans">${blocks(e.hanzi)}</span>
    <div class="card-text"><div class="py">${fmt(e.pinyin)}</div>
    <div class="meanings">
      <div class="m"><span class="lang" title="English" data-l="en">EN</span><span>${esc(e.english)}</span></div>
      <div class="m"><span class="lang" title="Italian" lang="it" data-l="it">IT</span><span lang="it">${esc(e.italian)}</span></div>
    </div>
    <div class="meta">${badge}<span>${e.sources.map(formatSource).join(", ")}</span></div></div>
  </a></div>`;
}

export function listHTML(list, limit = list.length) {
  return `<div class="list">${list.slice(0, limit).map(cardHTML).join("")}</div>`;
}

export function relativeDay(days) {
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

// "2026-12-21" -> "Sun 21 Dec"
export function shortDate(day, { weekday = true } = {}) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { ...(weekday ? { weekday: "short" } : {}), day: "numeric", month: "short" });
}
