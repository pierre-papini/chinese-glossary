// Spoken Chinese, with the voice built into the device (Web Speech API): free,
// no files to download, works offline when the voice is on the device.
//
// sayButton(hanzi, pinyin) -> a 🔊 button (or "" when there's nothing to say).
// app.js has one click handler for every [data-say] button.
// autoplay(el) -> says the first 🔊 in `el` by itself, at the device's volume; the
// button is then for hearing it again. Call it only where the word is already on
// screen: never before you've answered.
//
// A character with two readings, on its own, is read with its most common one.
// SAY_AS swaps in an unambiguous character with the right sound (还 huán -> 环).
// src/check_sound.py finds the ones that need it, using the Mac's voice.
import { esc } from "./ui.js";
import { device, speechRate } from "./settings.js";

const SAY_AS = {
  "为 wèi": "位",
  "还 huán": "环",
  "个 gè": "各",
  "长 zhǎng": "掌",
  "长着 zhǎngzhe": "掌着",
  "兴 xìng": "姓",
  "教 jiāo": "交",
  "炸 zhá": "闸",
  "漂 piào": "票",
  "吐 tù": "兔",
  "什 shén": "神",
  "便 pián": "骈",
  "相 xiàng": "向",
  "舍 shè": "射",
  "只 zhǐ": "纸",
  "地 de": "的",
  "应 yīng": "婴",
  "调 tiáo": "条",
  "假 jià": "架",
};

// "a/b" entries, written out as they'd be said.
const SAY_SLASH = {
  "打/玩儿游戏": "打游戏，玩儿游戏",
  "你想吃/喝什么": "你想吃什么，你想喝什么",
};

export const SPEAKER = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a8 8 0 0 1 0 11"/></svg>';

export const supported = () => "speechSynthesis" in window && typeof SpeechSynthesisUtterance === "function";

export function spokenText(hanzi, pinyin = "") {
  if (hanzi.includes("[")) return ""; // grammar pattern with placeholders
  return SAY_AS[`${hanzi} ${pinyin}`] ?? SAY_SLASH[hanzi] ?? hanzi.replaceAll("/", "，").replace(/…+/g, " ").trim();
}

export function sayButton(hanzi, pinyin, cls = "") {
  const text = supported() ? spokenText(hanzi, pinyin) : "";
  return text ? `<button type="button" class="say ${cls}" data-say="${esc(text)}" aria-label="Listen to ${esc(pinyin || hanzi)}">${SPEAKER}</button>` : "";
}

// Mainland Mandarin only, then Taiwan; never zh-HK (that's Cantonese). Apple's
// novelty voices (Eddy, Flo…) speak Chinese too, but badly.
const NOVELTY = /^(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/i;
// The Chinese voices on this device, best first (for Settings).
export function chineseVoices() {
  const all = window.speechSynthesis.getVoices();
  const ok = all.filter((v) => /^(zh|cmn)[-_](cn|tw)|^(zh|cmn)-han[st]/i.test(v.lang) && !NOVELTY.test(v.name));
  const best = pickVoice(all, "");
  return best ? [best, ...ok.filter((v) => v !== best)] : ok;
}

export function pickVoice(voices, chosen = device("voice")) {
  const mine = chosen && voices.find((v) => v.name === chosen);
  if (mine) return mine;
  const score = (v) => {
    const lang = v.lang.replace("_", "-").toLowerCase();
    const base = /^(zh|cmn)(-hans)?-cn$/.test(lang) ? 100 : /^(zh|cmn)(-hant)?-tw$/.test(lang) ? 50 : 0;
    if (!base) return 0;
    return base - (NOVELTY.test(v.name) ? 30 : 0) + (/premium|enhanced|siri/i.test(v.name) ? 10 : 0) + (v.localService ? 5 : 0);
  };
  return voices.map((v) => [score(v), v]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0])[0]?.[1] ?? null;
}

const NO_VOICE = "This device has no Chinese voice. On iPhone: Settings → Accessibility → Read & Speak → Voices → Chinese.";
let current = null; // kept, or some browsers drop the utterance half-way

let turn = 0; // only the latest request gets to speak
let cancelledAt = -1000;

function cancel() {
  turn++;
  const synth = window.speechSynthesis;
  if (synth.speaking || synth.pending) { synth.cancel(); cancelledAt = performance.now(); }
}

export function autoplay(el) {
  if (device("sound") === "off") return;
  const b = el?.querySelector("[data-say]");
  if (b) speak(b.dataset.say, { button: b, quiet: true });
}

// Browsers only allow sound after a tap. The first tap anywhere says nothing,
// silently, so that automatic sound works from then on (needed on iPhone).
export function unlock() {
  if (!supported()) return;
  const u = new SpeechSynthesisUtterance(" ");
  u.volume = 0;
  window.speechSynthesis.speak(u);
}

// quiet: no message if the device has no Chinese voice.
export function speak(text, { rate = speechRate(), button = null, quiet = false } = {}) {
  if (!supported() || !text) return;
  const synth = window.speechSynthesis;
  const voices = synth.getVoices();
  const voice = pickVoice(voices);
  if (voices.length && !voice) { if (!quiet) toast(NO_VOICE); return; }
  cancel();
  const mine = turn;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "zh-CN";
  if (voice) u.voice = voice;
  u.rate = rate;
  const off = () => button?.classList.remove("on");
  u.onend = off;
  u.onerror = (ev) => {
    off();
    if (!quiet && /language-unavailable|voice-unavailable/.test(ev.error)) toast(NO_VOICE);
  };
  const start = () => {
    if (mine !== turn) return;
    button?.classList.add("on");
    current = u;
    synth.speak(u);
  };
  // Some browsers drop speech that starts in the same instant as a cancel.
  if (performance.now() - cancelledAt < 80) setTimeout(start, 80);
  else start();
}

export function stop() {
  if (supported()) cancel();
  current = null;
}

let toastTimer = null;
function toast(text) {
  let el = document.querySelector(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    document.body.append(el);
  }
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 7000);
}

// Voices load in the background; asking early means they're ready at the first tap.
if (supported()) window.speechSynthesis.getVoices();
