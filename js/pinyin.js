// Checking typed pinyin answers.
//
// Accepted ways to type tones: numbers (hao3, xi3huan, xi3huan5, xi3huan0) or
// marks (hǎo). Because an Italian iPhone keyboard has no ǎ, the circumflex
// (hâo) and breve (hăo) also count as 3rd tone. "v", "u:" and "ü" are all ü.
// Spaces, apostrophes, capitals and punctuation don't matter.
//
// check(answer, entry) -> { result: "right" | "tones" | "wrong", ... }
//   "tones" = the right syllables with missing or wrong tones.
// { heard: true } (listening) also accepts 3rd tones typed the way they sound:
//   nǐ hǎo is said ní hǎo, so ni2hao3 is right too.

const MARKS = { "\u0304": 1, "\u0301": 2, "\u030C": 3, "\u0302": 3, "\u0306": 3, "\u0300": 4 };
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;

// -> { plain: "haochi", marks: [{ pos, tone }], hasTones }
export function parse(text) {
  const s = text.toLowerCase().replace(/u:/g, "u").normalize("NFD");
  let plain = "";
  const marks = [];
  for (const ch of s) {
    if (ch >= "a" && ch <= "z") plain += ch === "v" ? "u" : ch;
    else if (MARKS[ch] && plain) marks.push({ pos: plain.length - 1, tone: MARKS[ch] });
    else if (/[0-5]/.test(ch) && plain) marks.push({ pos: plain.length - 1, tone: ch === "0" ? 5 : Number(ch) });
  }
  return { plain, marks, hasTones: marks.length > 0 };
}

// Tone of each syllable, given syllable start offsets; unmarked = 5 (neutral).
function tonesBySyllable(marks, starts) {
  const tones = starts.map(() => 5);
  for (const { pos, tone } of marks) {
    let i = starts.length - 1;
    while (i > 0 && starts[i] > pos) i--;
    tones[i] = tone;
  }
  return tones;
}

function syllableStarts(syllables) {
  const starts = [];
  let o = 0;
  for (const s of syllables) { starts.push(o); o += s.length; }
  return starts;
}

// 一 and 不 change tone in speech (yí ge, bú yào); the data writes the spoken
// tone, but the dictionary tone is fine too.
const SANDHI = { "一": [1, 2, 4], "不": [2, 4] };

function tonesMatch(expected, given, hanziChars, heard) {
  if (expected.length !== given.length) return false;
  return expected.every((e, i) => {
    const g = given[i];
    if (e === g || e === 5) return true; // a neutral tone may be typed with its full tone
    if (heard && e === 3 && g === 2 && expected[i + 1] === 3) return true;
    const allowed = SANDHI[hanziChars?.[i]];
    return Boolean(allowed && allowed.includes(e) && allowed.includes(g));
  });
}

// Alternatives for one entry: 星期天/星期日 -> two answers.
function alternatives(entry) {
  const pys = entry.pinyin.split("/");
  const hzs = entry.hanzi.split("/");
  return pys.map((py, i) => {
    const p = parse(py);
    const hanzi = (hzs[i] ?? hzs[0]).match(CJK) ?? [];
    const syllables = pys.length === 1 ? entry.syllables : null;
    return { pinyin: py.trim(), ...p, syllables, hanzi };
  });
}

function compare(answer, alt, heard) {
  if (answer.plain !== alt.plain) return "wrong";
  if (!answer.hasTones) return alt.hasTones ? "tones" : "right"; // 的 de, 吗 ma have no tone to type
  if (alt.syllables) {
    const starts = syllableStarts(alt.syllables);
    // Line characters up with syllables; an erhua 儿 merges into the syllable before it (diǎnr).
    const noEr = alt.hanzi.filter((c, i) => !(c === "儿" && i > 0));
    const hz = alt.hanzi.length === alt.syllables.length ? alt.hanzi
      : noEr.length === alt.syllables.length ? noEr : null;
    return tonesMatch(tonesBySyllable(alt.marks, starts), tonesBySyllable(answer.marks, starts), hz, heard) ? "right" : "tones";
  }
  // No syllable split available: compare the sequence of non-neutral tones.
  const seq = (m) => m.map((x) => x.tone).filter((t) => t !== 5).join("");
  return seq(answer.marks) === seq(alt.marks) ? "right" : "tones";
}

export function check(text, entry, { heard = false } = {}) {
  const answer = parse(text);
  let best = "wrong";
  for (const alt of alternatives(entry)) {
    const r = compare(answer, alt, heard);
    if (r === "right") return { result: "right" };
    if (r === "tones") best = "tones";
  }
  return { result: best };
}
