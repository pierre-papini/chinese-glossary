// Settings (page: js/settingspage.js, #/settings).
//
// Two kinds:
// - SYNCED: how you study, kept in progress.settings, the same on every device.
// - DEVICE: what suits one device (theme, automatic sound, voice), in localStorage.
// setting(key) / device(key) give the value or its default; apply() puts the
// display ones into effect (theme, which meanings show, tone colours).
import { progress, save } from "./store.js";
import { EDITION } from "./edition.js";
import { searchItalian } from "./data.js";

export const SYNCED = {
  newPerDay: { def: 5, options: [[3, "3"], [5, "5"], [8, "8"], [10, "10"]] },
  vocabGoal: { def: 20, options: [[10, "10"], [20, "20"], [30, "30"], [50, "50"]] },
  strict: { def: "normal", options: [["relaxed", "Relaxed"], ["normal", "Normal"], ["strict", "Strict"]] },
  hint: { def: 3, options: [[2, "2 misses"], [3, "3"], [5, "5"], [0, "Never"]] },
  tones: { def: "check", options: [["check", "Check the tones"], ["relaxed", "Count as right"]] },
  meanings: { def: "both", options: [["both", "Both"], ["it", "Italian"], ["en", "English"]] },
  hsk: { def: "classic", options: [["classic", "Classic 1–6"], ["new", "New 1–9"]] },
  start: { def: 1, options: (EDITION.levels ?? []).map((n) => [n, `HSK ${n}`]) }, // only with EDITION.levels
  toneColours: { def: "off", options: [["off", "Off"], ["on", "On"]] },
  rate: { def: "normal", options: [["slow", "Slow"], ["normal", "Normal"], ["fast", "Fast"]] },
};

export const DEVICE = {
  sound: { def: "on", options: [["on", "On"], ["off", "Off"]] },
  theme: { def: "system", options: [["system", "Like the phone"], ["light", "Light"], ["dark", "Dark"]] },
  voice: { def: "" }, // a voice name, or "" = the best Chinese voice found
};

const DEVICE_KEY = `${EDITION.keys}device-v1`;
export const PEN_KEY = `${EDITION.keys}pen`; // "Pencil only" in Write freely
const readDevice = () => { try { return JSON.parse(localStorage.getItem(DEVICE_KEY)) ?? {}; } catch { return {}; } };

export const setting = (key) => progress().settings?.[key] ?? EDITION.defaults[key] ?? SYNCED[key].def;
export const device = (key) => readDevice()[key] ?? DEVICE[key].def;

export function setSetting(key, value) {
  progress().settings[key] = value;
  save();
  apply();
}

export function setDevice(key, value) {
  try { localStorage.setItem(DEVICE_KEY, JSON.stringify({ ...readDevice(), [key]: value })); } catch { /* blocked */ }
  apply();
}

// ---------- what the settings mean elsewhere ----------

export const hintAfter = () => setting("hint") || false; // false = never
export const hintText = () => (hintAfter() ? `A hint appears after ${hintAfter()} misses on the same stroke.` : "No hints: you're on your own.");
export const leniency = () => ({ relaxed: 1.35, normal: 1.1, strict: 0.9 })[setting("strict")] ?? 1.1;
export const secondLook = () => setting("strict") !== "strict"; // the forgiving check for bending strokes
export const speechRate = () => ({ slow: 0.65, normal: 0.85, fast: 1 })[setting("rate")] ?? 0.85;

// ---------- display ----------

const MARKS = { "\u0304": 1, "\u0301": 2, "\u030C": 3, "\u0300": 4 };
const VOWELS = "aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ";
const SYLLABLE = new RegExp(`(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?[${VOWELS}]+(?:ng(?![${VOWELS}])|n(?![${VOWELS}])|r(?![${VOWELS}]))?`, "gi");
const toneOf = (syl) => { for (const ch of syl.normalize("NFD")) if (MARKS[ch]) return MARKS[ch]; return 5; };

// Wraps each pinyin syllable in an element's text in <span class="tone-N">.
export function colourTones(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement.closest("button, .tone, .ph, input") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const t of texts) {
    const s = t.textContent;
    if (!SYLLABLE.test(s)) continue;
    SYLLABLE.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const m of s.matchAll(SYLLABLE)) {
      if (m.index > at) frag.append(s.slice(at, m.index));
      const span = document.createElement("span");
      span.className = `tone tone-${toneOf(m[0])}`;
      span.textContent = m[0];
      frag.append(span);
      at = m.index + m[0].length;
    }
    frag.append(s.slice(at));
    t.replaceWith(frag);
  }
}

const PINYIN = ".py, .tile-py, .big-py";
let watcher = null;

export function apply() {
  const root = document.documentElement;
  const theme = device("theme");
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.content = dark ? "#101317" : "#ffffff";

  document.body.classList.toggle("show-it", setting("meanings") === "it");
  document.body.classList.toggle("show-en", setting("meanings") === "en");
  if (!EDITION.own) searchItalian(setting("meanings") !== "en"); // or "come" would find 怎么 (Italian "come?")

  const on = setting("toneColours") === "on";
  document.body.classList.toggle("tone-colours", on);
  if (on && !watcher) {
    document.querySelectorAll(PINYIN).forEach(colourTones);
    watcher = new MutationObserver((changes) => {
      for (const c of changes) for (const n of c.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches(PINYIN)) colourTones(n);
        n.querySelectorAll(PINYIN).forEach(colourTones);
      }
    });
    watcher.observe(document.body, { childList: true, subtree: true });
  } else if (!on && watcher) {
    watcher.disconnect();
    watcher = null;
  }
}
