// The Settings page (#/settings). What each setting does: js/settings.js.
import * as data from "./data.js";
import * as cd from "./chardata.js";
import { progress } from "./store.js";
import { EDITION } from "./edition.js";
import { repick } from "./characters.js";
import { SYNCED, DEVICE, PEN_KEY, setting, device, setSetting, setDevice } from "./settings.js";
import { speak, supported, chineseVoices } from "./sound.js";
import { accountHTML } from "./sync.js";
import { goBack } from "./nav.js";
import { esc } from "./ui.js";

const pen = () => { try { return localStorage.getItem(PEN_KEY); } catch { return null; } };

function row(label, help, kind, key, options, value) {
  if (options.length === 2 && options.every(([v]) => v === "on" || v === "off")) { // a plain switch
    const on = value === "on";
    return `<div class="set has-switch">
      <div class="set-text"><b>${label}</b>${help ? `<span class="sub">${help}</span>` : ""}</div>
      <button type="button" class="switch" role="switch" aria-label="${esc(label)}" aria-checked="${on}" data-kind="${kind}" data-key="${key}" data-value="${on ? "off" : "on"}"><i></i></button>
    </div>`;
  }
  return `<div class="set">
      <div class="set-text"><b>${label}</b>${help ? `<span class="sub">${help}</span>` : ""}</div>
      <div class="seg set-seg" role="radiogroup" aria-label="${esc(label)}" style="--n:${options.length}">
        ${options.map(([v, text]) => `<button type="button" role="radio" data-kind="${kind}" data-key="${key}" data-value="${esc(String(v))}" aria-checked="${String(v) === String(value)}">${esc(text)}</button>`).join("")}
      </div>
    </div>`;
}
const synced = (key, label, help) => row(label, help, "synced", key, SYNCED[key].options, setting(key));
const local = (key, label, help) => row(label, help, "device", key, DEVICE[key].options, device(key));

export function render(el) {
  const voices = supported() ? chineseVoices() : [];
  const p = progress();
  el.innerHTML = `
    <div class="sess-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="Close"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <h2 class="stats-title">Settings <span class="sub" lang="zh-Hans">设置 shèzhì</span></h2>
    </div>
    <div class="sess-body stats-page settings">
      <section class="panel">
        <h2>Learning</h2>
        ${synced("newPerDay", "New characters a day", "Today's picks stay as they are; this counts from tomorrow.")}
        ${synced("vocabGoal", "Daily word goal", "The row of squares in the Practice tab.")}
        ${EDITION.levels ? synced("start", "Start from", "New words and characters come from this level up. Easier ones stay searchable and come last.")
          : synced("hsk", "HSK levels", "Classic is the one your textbook follows. New is the 2021 version.")}
      </section>

      <section class="panel">
        <h2>Drawing</h2>
        ${synced("strict", "How strict the stroke check is", "Relaxed forgives wobbly strokes; Strict wants them close to the model.")}
        ${synced("hint", "Show the right stroke after", "When drawing from memory: reviews, practice, the Sunday review.")}
        <div class="set"><div class="set-text"><b>Write freely: Pencil only</b><span class="sub">${pen() ? "On this device." : "Switches on by itself the first time you use an Apple Pencil here."}</span></div>
          <div class="seg set-seg" role="radiogroup" aria-label="Pencil only" style="--n:2">
            <button type="button" role="radio" data-kind="pen" data-value="pen" aria-checked="${pen() === "pen"}">Pencil only</button>
            <button type="button" role="radio" data-kind="pen" data-value="any" aria-checked="${pen() !== "pen"}">Finger too</button>
          </div></div>
      </section>

      <section class="panel">
        <h2>Answers</h2>
        ${synced("tones", "Pinyin typed without tones", "“hao” for hǎo. Counting it as right is handy on a keyboard without tone marks.")}
        ${synced("meanings", "Meanings to show", "On cards and in practice. Both helps when one language is vague.")}
      </section>

      <section class="panel">
        <h2>Sound</h2>
        ${supported() ? `
          ${local("sound", "Say words automatically", "On this device. Off: only when you tap the speaker.")}
          ${synced("rate", "Speed")}
          ${voices.length > 1 ? row("Voice", "On this device. Tap one to hear it.", "device", "voice", [["", "Best"], ...voices.map((v) => [v.name, v.name.replace(/\s*\(.*\)$/, "")])], device("voice")) : ""}
        ` : '<p class="sub">This browser can\'t speak.</p>'}
      </section>

      <section class="panel">
        <h2>Display</h2>
        ${local("theme", "Theme", "On this device.")}
        ${synced("toneColours", "Colour pinyin by tone", '<span class="py tone-sample">nǐ hǎo · xièxie · Zhōngguó · māma mǎ</span> 1st red, 2nd orange, 3rd green, 4th blue, neutral grey.')}
      </section>

      <section class="panel">
        <h2>${EDITION.own ? "Account and data" : "Your data"}</h2>
        <p class="sub">${data.allEntries().length} ${EDITION.own ? "entries" : "words"} · ${cd.isLoaded() ? cd.ranking().length : "…"} characters · you've learned ${Object.keys(p.chars).length} and practised ${Object.keys(p.vocab).length} words.</p>
        <div class="actions row"><a class="button" href="#/backup">Backup</a><a class="button" href="#/stats">Stats</a></div>
        ${accountHTML()}
      </section>
      ${EDITION.settingsFooter}
    </div>`;
  el.querySelector('[data-act="close"]').onclick = () => goBack("#/characters");
  el.querySelector(".settings").onclick = (ev) => {
    const b = ev.target.closest("[data-kind]");
    if (!b) return;
    const { kind, key, value } = b.dataset;
    if (kind === "synced") {
      setSetting(key, typeof SYNCED[key].def === "number" ? Number(value) : value);
      if (key === "start") repick();
    } else if (kind === "device") {
      setDevice(key, value);
      if (key === "voice") speak("你好，我是你的中文老师。");
    } else if (kind === "pen") { try { localStorage.setItem(PEN_KEY, value); } catch { /* blocked */ } }
    const y = el.scrollTop;
    render(el);
    el.scrollTop = y;
    if (key === "rate") speak("你好");
  };
}
