// Data layer for the glossary. No DOM code here: the future character app
// can import this module as it is.
//
//   await load()                 -> fetches glossary.json and indexes it
//   search(query, mode)          -> ranked entries; mode: "pinyin" | "meaning" | "hanzi"
//   getEntry(id)                 -> entry or undefined
//   entriesContaining(char)      -> entries whose hanzi contains char
//   samePinyin(entry)            -> other entries with the same toneless pinyin
//   hasHanzi(text)               -> true if text contains a CJK character

const KIND_RANK = { word: 0, phrase: 1, pattern: 2 };
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const CJK_ALL = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;

let entries = [];
let byId = new Map();
let italian = true; // whether Italian meanings count in search and when comparing words
export const searchItalian = (on) => { italian = on; };

export async function load(source = "glossary.json") {
  const data = typeof source === "string"
    ? await (await fetch(source)).json()
    : source;
  entries = data.entries.map(prepare);
  byId = new Map(entries.map((e) => [e.id, e]));
  return entries.length;
}

export const allEntries = () => entries;
export const getEntry = (id) => byId.get(Number(id));
export const hasHanzi = (text) => CJK.test(text);

export function entriesContaining(char) {
  return sortBy(entries.filter((e) => e.hanzi.includes(char)), (e) => [
    e.hanzi === char ? 0 : 1, KIND_RANK[e.kind], hanziLength(e), e.id,
  ]);
}

export function samePinyin(entry) {
  return entries.filter((e) => e.id !== entry.id && e.pinyin_plain === entry.pinyin_plain);
}

export function search(query, mode) {
  if (mode === "meaning") return searchMeaning(query);
  if (mode === "hanzi") return searchHanzi(query);
  return searchPinyin(query);
}

// ---------- normalisation ----------

const stripMarks = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// "Hǎo", "nü", "nv", "nu:", "xi'an", "zhong guo", "hao3" -> plain a–z, no spaces.
export function normPinyin(q) {
  return stripMarks(q.toLowerCase().replace(/u:/g, "u"))
    .replace(/v/g, "u")
    .replace(/[^a-z]/g, "");
}

// Case- and accent-insensitive text for meaning search.
export function normText(s) {
  return stripMarks(s.toLowerCase()).replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
}

// ---------- indexing ----------

function prepare(e) {
  // Offsets inside pinyin_plain where a syllable (or, without syllables, a word) starts.
  const parts = e.syllables ?? e.pinyin_plain_spaced.split(/[ /]+/).filter(Boolean);
  const starts = [];
  let offset = 0;
  for (const p of parts) { starts.push(offset); offset += p.length; }

  const senses = (text) => text.split(/[;,]/).map((s) =>
    normText(s).replace(/\([^)]*\)/g, "").replace(/^to /, "").trim()).filter(Boolean);

  return {
    ...e,
    _starts: starts,
    _en: normText(e.english),
    _it: normText(e.italian),
    _sensesEn: senses(e.english),
    _sensesIt: senses(e.italian),
    get _senses() { return italian ? [...this._sensesEn, ...this._sensesIt] : this._sensesEn; },
    _alts: e.hanzi.split("/"),
  };
}

// ---------- pinyin ----------

function searchPinyin(query) {
  const q = normPinyin(query);
  if (!q) return [];
  const hits = [];
  for (const e of entries) {
    let group = -1;
    if (e.pinyin_plain === q) group = 0;
    else {
      for (const s of e._starts) {
        if (e.pinyin_plain.startsWith(q, s)) { group = s === 0 ? 1 : 2; break; }
      }
    }
    if (group >= 0) hits.push([group, e]);
  }
  return rank(hits, (e) => [KIND_RANK[e.kind], e.pinyin_plain.length, hanziLength(e), e.id]);
}

// ---------- meaning ----------

const isWordChar = (c) => c !== undefined && /[a-z0-9]/.test(c);

// 0 exact sense, 1 whole word, 2 word prefix, 3 substring, -1 no match.
function textScore(text, q) {
  let best = -1;
  let i = text.indexOf(q);
  while (i !== -1) {
    const startOk = !isWordChar(text[i - 1]);
    const endOk = !isWordChar(text[i + q.length]);
    const score = startOk && endOk ? 1 : startOk ? 2 : 3;
    if (best === -1 || score < best) best = score;
    if (best === 1) break;
    i = text.indexOf(q, i + 1);
  }
  return best;
}

function searchMeaning(query) {
  const q = normText(query);
  if (!q) return [];
  const bare = q.replace(/^to /, "");
  const hits = [];
  for (const e of entries) {
    let group;
    const senseIndex = e._senses.indexOf(bare);
    if (senseIndex !== -1) group = 0;
    else {
      const scores = [textScore(e._en, q), italian ? textScore(e._it, q) : -1].filter((s) => s >= 0);
      if (!scores.length) continue;
      group = Math.min(...scores);
    }
    hits.push([group, e, senseIndex === -1 ? 99 : senseIndex]);
  }
  hits.sort((a, b) => compare(
    [a[0], KIND_RANK[a[1].kind], a[2], hanziLength(a[1]), a[1].id],
    [b[0], KIND_RANK[b[1].kind], b[2], hanziLength(b[1]), b[1].id]));
  return hits.map((h) => h[1]);
}

// ---------- characters ----------

function searchHanzi(query) {
  const chars = query.match(CJK_ALL);
  if (!chars) return [];
  const q = chars.join("");
  const hits = [];
  for (const e of entries) {
    let group = -1;
    if (e._alts.includes(q)) group = 0;
    else if (e.hanzi.includes(q)) group = 1;
    else if (chars.every((c) => e.hanzi.includes(c))) group = 2;
    if (group >= 0) hits.push([group, e]);
  }
  return rank(hits, (e) => [KIND_RANK[e.kind], hanziLength(e), e.id]);
}

// ---------- helpers ----------

function hanziLength(e) {
  return (e.hanzi.match(CJK_ALL) || []).length;
}

function compare(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

function rank(hits, key) {
  return hits
    .sort((a, b) => compare([a[0], ...key(a[1])], [b[0], ...key(b[1])]))
    .map((h) => h[1]);
}

function sortBy(list, key) {
  return list.sort((a, b) => compare(key(a), key(b)));
}
