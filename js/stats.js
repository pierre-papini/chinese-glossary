// Stats page (#/stats): activity calendar, totals, how strong your characters
// are, upcoming reviews and your weakest characters. Everything comes from the
// saved progress (store.js), so it's the same on every synced device.
import * as cd from "./chardata.js";
import { progress, today, addDays, streak } from "./store.js";
import { goBack } from "./nav.js";
import { esc, plural, shortDate } from "./ui.js";
import { mini } from "./family.js";
import * as data from "./data.js";
import { setting } from "./settings.js";
import { EDITION } from "./edition.js";
import { levelOf, levelName } from "./hsk.js";

const KINDS = { chars: "new characters", charReviews: "character reviews", charPractice: "character practice", vocab: "words", listen: "words by ear", radicals: "radical questions" };
const WEEKS = 12;

const dayTotal = (log, day) => Object.values(log[day] ?? {}).reduce((a, n) => a + n, 0);

function bestStreak(log) {
  const days = Object.keys(log).filter((d) => dayTotal(log, d) > 0).sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const d of days) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

const level = (n) => (n === 0 ? 0 : n < 5 ? 1 : n < 15 ? 2 : n < 30 ? 3 : 4);

function calendar(log) {
  const t = today();
  const dow = (new Date().getDay() + 6) % 7; // 0 = Monday
  const start = addDays(t, -(WEEKS - 1) * 7 - dow); // a Monday
  const cells = [];
  for (let i = 0; i < WEEKS * 7; i++) {
    const d = addDays(start, i);
    if (d > t) { cells.push('<span class="cal-day future"></span>'); continue; }
    const n = dayTotal(log, d);
    cells.push(`<button type="button" class="cal-day l${level(n)}${d === t ? " today" : ""}" data-day="${d}" aria-label="${shortDate(d)}: ${n}"></button>`);
  }
  return `<div class="cal-wrap">
      <div class="cal-labels"><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span><span>Sun</span></div>
      <div class="cal">${cells.join("")}</div>
    </div>
    <div class="cal-legend"><span>Less</span>${[0, 1, 2, 3, 4].map((l) => `<span class="cal-day l${l}"></span>`).join("")}<span>More</span></div>
    <p class="sub cal-detail" aria-live="polite">Tap a day to see what you did.</p>`;
}

function dayDetail(log, d) {
  const parts = Object.entries(log[d] ?? {}).filter(([, n]) => n).map(([k, n]) => `${n} ${KINDS[k] ?? k}`);
  return `${shortDate(d)}: ${parts.length ? parts.join(", ") : "nothing"}.`;
}

// Each HSK level: how many of its words you have (pale), and have practised (solid).
function hskHTML(hsk, vocab) {
  if (EDITION.levels) {
    return `<section class="panel">
      <h2>HSK</h2>
      <p class="sub">How many words of each level you've practised.</p>
      ${EDITION.levels.map((n) => {
        const list = data.allEntries().filter((e) => levelOf(e) === n);
        const done = list.filter((e) => vocab[e.id]).length;
        return `<div class="hsk-row"><b>${levelName(n)}</b><div class="hsk-bar"><i style="width:${(100 * done) / list.length}%"></i></div><span class="sub">${done} of ${list.length}</span></div>`;
      }).join("")}
    </section>`;
  }
  if (!hsk) return "";
  const levels = Object.entries(hsk[setting("hsk")] ?? hsk.classic).map(([n, x]) => ({ n: Number(n), ...x }));
  const rows = levels.map(({ n, total, have }) => {
    const done = Math.min(have, data.allEntries().filter((e) => levelOf(e) === n && vocab[e.id]).length);
    return `<div class="hsk-row"><b>${levelName(n)}</b>
        <div class="hsk-bar"><span style="width:${(100 * have) / total}%"></span><i style="width:${(100 * done) / total}%"></i></div>
        <span class="sub">${have} of ${total}${done ? ` · ${done} practised` : ""}</span></div>`;
  }).join("");
  const missing = levels.filter((l) => l.missing?.length).map(({ n, missing: list }) => `<details class="folder">
      <summary><span>${levelName(n)}</span><span class="sub">${plural(list.length, "word")}</span></summary>
      <div class="words">${list.map(([h, p, en]) => `<div class="word"><span lang="zh-Hans" class="hsk-hz">${esc(h)}</span> <span class="py">${esc(p)}</span> <span class="sub">${esc(en)}</span></div>`).join("")}</div>
    </details>`).join("");
  return `<section class="panel">
      <h2>HSK</h2>
      <p class="sub">How much of each exam level is in your list. ${setting("hsk") === "new" ? "New version (2021)." : "Classic version, like your textbook."} You can switch in <a href="#/settings">Settings</a>.</p>
      ${rows}
      ${missing ? `<h3 class="sec">Words you don't have yet</h3><p class="sub">Most used first, just to look at. Meanings come from a dictionary.</p>${missing}` : ""}
    </section>`;
}

function weakness(r) {
  const recent = (r.history ?? []).slice(-3).reduce((a, [, g]) => a + (g === "again" ? 2 : g === "hard" ? 1 : 0), 0);
  return r.lapses * 3 + (2.5 - r.ease) * 4 + recent;
}

export async function render(el) {
  el.innerHTML = `
    <div class="sess-bar">
      <button type="button" class="icon-btn" data-act="close" aria-label="Close"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <h2 class="stats-title">Stats <span class="sub" lang="zh-Hans">统计 tǒngjì</span></h2>
    </div>
    <div class="sess-body stats-page"><p class="status">Loading…</p></div>`;
  el.querySelector('[data-act="close"]').onclick = () => goBack("#/characters");
  const [hsk] = await Promise.all([EDITION.levels ? null : fetch("data/hsk.json").then((r) => r.json()).catch(() => null), cd.loadCharacters()]);

  const p = progress();
  const t = today();
  const log = p.log ?? {};
  const chars = Object.entries(p.chars);
  const vocab = Object.values(p.vocab);
  const sum = (kind, from = "0000") => Object.entries(log).filter(([d]) => d >= from).reduce((a, [, k]) => a + (k[kind] ?? 0), 0);
  const weekFrom = addDays(t, -((new Date().getDay() + 6) % 7));

  const strong = chars.filter(([, r]) => r.interval >= 30).length;
  const mid = chars.filter(([, r]) => r.interval >= 7 && r.interval < 30).length;
  const fresh = chars.length - strong - mid;
  const pct = (n) => (chars.length ? (100 * n) / chars.length : 0);

  const upcoming = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(t, i);
    const n = chars.filter(([, r]) => (i === 0 ? r.due <= d : r.due === d)).length;
    return { d, n };
  });
  const maxUp = Math.max(1, ...upcoming.map((u) => u.n));
  const weakest = chars.filter(([, r]) => weakness(r) > 0.5).sort((a, b) => weakness(b[1]) - weakness(a[1])).slice(0, 10);

  el.querySelector(".stats-page").innerHTML = `
    <section class="panel">
      <h2>Activity <span class="sub">last ${WEEKS} weeks</span></h2>
      ${calendar(log)}
      <div class="stats">
        <div class="stat"><b>${streak()}</b><span>day streak</span></div>
        <div class="stat"><b>${bestStreak(log)}</b><span>best streak</span></div>
        <div class="stat"><b>${Object.keys(log).filter((d) => dayTotal(log, d) > 0).length}</b><span>days studied</span></div>
      </div>
    </section>

    <section class="panel">
      <h2>This week</h2>
      <div class="stats">
        <div class="stat"><b>${sum("chars", weekFrom)}</b><span>new characters</span></div>
        <div class="stat"><b>${sum("charReviews", weekFrom) + sum("charPractice", weekFrom)}</b><span>characters revised</span></div>
        <div class="stat"><b>${sum("vocab", weekFrom) + sum("listen", weekFrom)}</b><span>words practised</span></div>
      </div>
    </section>

    <section class="panel">
      <h2>Characters</h2>
      <p class="sub">${chars.length} of ${cd.ranking().length} learned · ${sum("charReviews")} reviews done in total</p>
      ${chars.length ? `<div class="strength">
          <span class="s-fresh" style="width:${pct(fresh)}%"></span><span class="s-mid" style="width:${pct(mid)}%"></span><span class="s-strong" style="width:${pct(strong)}%"></span>
        </div>
        <div class="strength-key">
          <span><i class="s-fresh"></i>New ${fresh}</span><span><i class="s-mid"></i>Getting there ${mid}</span><span><i class="s-strong"></i>Strong ${strong}</span>
        </div>
        <p class="sub">Strong = next review a month or more away.</p>` : ""}
    </section>

    <section class="panel">
      <h2>Reviews coming up</h2>
      <div class="upcoming">${upcoming.map(({ d, n }, i) => `<div class="up-col">
          <span class="up-n">${n || ""}</span>
          <span class="up-bar" style="height:${n ? Math.max(6, (100 * n) / maxUp) : 2}%"></span>
          <span class="up-day">${i === 0 ? "Today" : shortDate(d).split(" ")[0]}</span>
        </div>`).join("")}</div>
    </section>

    ${weakest.length ? `<section class="panel">
      <h2>Your weakest characters</h2>
      <p class="sub">Tap one to practise it. Practise → any mode also starts with these.</p>
      <div class="tiles small">${weakest.map(([c]) => mini(c, `#/learn/char/${encodeURIComponent(c)}`)).join("")}</div>
    </section>` : ""}

    <section class="panel">
      <h2>Words</h2>
      <div class="stats">
        <div class="stat"><b>${vocab.length}</b><span>words seen</span></div>
        <div class="stat"><b>${vocab.filter((r) => r.interval >= 30).length}</b><span>strong</span></div>
        <div class="stat"><b>${sum("vocab") + sum("listen")}</b><span>answers in total</span></div>
      </div>
    </section>

    ${hskHTML(hsk, p.vocab)}`;

  el.querySelector(".cal").onclick = (ev) => {
    const b = ev.target.closest("[data-day]");
    if (!b) return;
    el.querySelector(".cal-detail").textContent = dayDetail(log, b.dataset.day);
    for (const x of el.querySelectorAll(".cal-day.picked")) x.classList.remove("picked");
    b.classList.add("picked");
  };
  el.querySelector(".sess-body").scrollTop = 0;
}
