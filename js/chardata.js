// Character-level data (stroke order, radicals, components) for the
// Characters and Practice tabs. Built by src/build_chars.py.
import * as data from "./data.js";

const CJK = /[㐀-䶿一-鿿豈-﫿]/;
let chars = null;
let parts = {};
let ranked = null;
let counts = null;
let loading = null;

export function loadCharacters(url = "data/characters.json") {
  loading ??= fetch(url).then((r) => r.json()).then((d) => {
    chars = d.chars;
    parts = d.parts;
    ranked = null;
  });
  return loading;
}

export const isLoaded = () => chars !== null;
export const charInfo = (c) => chars?.[c];
export const partInfo = (c) => chars?.[c] ?? parts[c];
export const hasStrokes = (c) => Boolean(chars?.[c]?.strokes);
export const charsOf = (text) => [...text.replace(/\[[^\]]*\]/g, "")].filter((c) => CJK.test(c));

// Hanzi Writer's charDataLoader format.
export const strokeData = (c) => {
  const d = chars?.[c];
  return d && { strokes: d.strokes, medians: d.medians, radStrokes: d.radStrokes };
};

// Every character in the glossary, most-used first (number of entries that
// contain it), ties broken by where it first appears in your sets.
export function ranking() {
  if (ranked) return ranked;
  counts = new Map();
  const first = new Map();
  for (const e of data.allEntries()) {
    for (const c of new Set(charsOf(e.hanzi))) {
      counts.set(c, (counts.get(c) ?? 0) + 1);
      if (!first.has(c)) first.set(c, e.id);
    }
  }
  ranked = [...counts.keys()]
    .filter(hasStrokes)
    .sort((a, b) => counts.get(b) - counts.get(a) || first.get(a) - first.get(b));
  return ranked;
}

export const usageCount = (c) => (ranking(), counts.get(c) ?? 0);

// Readings for a character: from your glossary first (single-character
// entries), then from the dictionary.
export function readings(c) {
  const own = data.allEntries().filter((e) => e.hanzi === c);
  if (own.length) {
    return own.map((e) => ({ pinyin: e.pinyin, english: e.english, italian: e.italian, id: e.id }));
  }
  const d = chars?.[c];
  return [{ pinyin: (d?.pinyin ?? []).join(", "), english: d?.definition ?? "", italian: null, id: null }];
}

// Pinyin for one character as used inside a word, e.g. 好 in 好吃 -> "hǎo".
// Falls back to the dictionary reading.
export function pinyinOf(c) {
  const r = readings(c)[0];
  return r.pinyin;
}
