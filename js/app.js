// App shell: three tabs (Glossary, Characters, Practice), full-screen
// sessions (#/learn/…, #/practice/go) and the detail overlay (#/entry/…, #/char/…).
//
// Routes
//   #/                     Glossary tab (search)
//   #/characters           Characters tab
//   #/practice             Practice tab
//   #/entry/<id>           entry detail (stable link, for the glossary and other tabs)
//   #/char/<汉字>          every entry containing a character
//   #/learn/today          today's new characters
//   #/learn/review         character reviews
//   #/learn/char/<汉字>    learn / practise one character
//   #/learn/practice/<m>   practise learned characters: fade | draw | free | read | paper
//   #/learn/week           Sunday review (this week's characters)
//   #/learn/month          end-of-month read-through
//   #/stats                stats page
//   #/radicals             radicals (部首): list; #/radical/<r> one radical; #/radicals/quiz
//   #/settings             settings
//   #/flags                ratings flagged in "Write freely"
//   #/backup               save / restore a backup file
//   #/practice/topics      Practice tab, topics view
//   #/practice/go          practice session (uses the saved selection)
//   #/practice/topic/food  practice session on one topic
import * as data from "./data.js";
import * as cd from "./chardata.js";
import * as glossary from "./glossary.js";
import * as characters from "./characters.js";
import * as practice from "./practice.js";
import { EDITION } from "./edition.js";
import * as door from "./door.js";
import { syncSoon } from "./sync.js";
import * as stats from "./stats.js";
import * as sound from "./sound.js";
import * as backup from "./backup.js";
import { renderFlags } from "./freewrite.js";
import * as radicals from "./radicals.js";
import * as settings from "./settings.js";
import * as settingsPage from "./settingspage.js";
import { paintToday, paint } from "./family.js";
import { navigate, goBack, setRouter, tappedBack } from "./nav.js";
import { entering, leaving } from "./motion.js";

const $ = (sel) => document.querySelector(sel);
const tabs = { glossary: $("#tab-glossary"), characters: $("#tab-characters"), practice: $("#tab-practice") };
const tabLinks = [...document.querySelectorAll(".tabbar a")];
const detail = $("#detail");
const detailBody = $("#detail-body");
const session = $("#session");

let currentTab = "glossary";
let sessionKey = null;
const scrollByTab = {};

function showTab(name) {
  if (currentTab !== name) scrollByTab[currentTab] = window.scrollY;
  for (const [k, el] of Object.entries(tabs)) el.hidden = k !== name;
  for (const a of tabLinks) a.setAttribute("aria-current", a.dataset.tab === name ? "page" : "false");
  const changed = currentTab !== name;
  currentTab = name;
  if (name === "characters") characters.renderHome($("#chars-home"));
  if (name === "practice") practice.renderHome($("#practice-home"));
  if (changed) window.scrollTo(0, scrollByTab[name] ?? 0);
  document.title = `${{ glossary: "", characters: "Characters · ", practice: "Practice · " }[name]}${EDITION.name}`;
}

function openSession(key, start, opening) {
  if (sessionKey !== key) {
    const arrive = opening && entering(session, "rise");
    sessionKey = key;
    paint(session, null);
    document.title = EDITION.name;
    session.scrollTop = 0;
    session.hidden = false;
    start(session);
    if (arrive) arrive();
  }
  session.hidden = false;
  document.body.classList.add("locked");
}

function closeSession() {
  if (sessionKey === null) return;
  sessionKey = null;
  session.hidden = true;
  session.innerHTML = "";
}

let lastHash = null;

// ev: set when called by the browser (back / forward), not by a tap in the app.
function route(ev) {
  const h = location.hash || "#/";
  const moved = h !== lastHash; // going back fires two events: only the first counts
  const first = lastHash === null;
  lastHash = h;
  if (moved) sound.stop();
  const closing = tappedBack() && moved; // always asked, so a tap is never remembered for later
  // Moving on by a tap in the app; not at the start, nor when the browser went back.
  const opening = moved && !closing && !ev && !first;
  if (closing) leaving(detail.hidden ? session : detail, detail.hidden ? "rise" : "push");
  let m = h.match(/^#\/(entry|char)\/(.+)$/);
  if (m) {
    const arrive = opening && entering(detail, "push");
    detailBody.innerHTML = m[1] === "entry" ? glossary.entryView(m[2]) : glossary.charView(decodeURIComponent(m[2]));
    detail.hidden = false;
    detail.scrollTop = 0;
    if (arrive) arrive();
    document.body.classList.add("locked");
    document.activeElement?.blur?.();
    if (moved && !ev) sound.autoplay(detailBody.querySelector(".hero"));
    return;
  }
  detail.hidden = true;

  m = h.match(/^#\/learn\/(today|review|week|month|char\/.+|practice\/(?:fade|draw|free|read|paper))$/);
  if (m) { openSession(h, (el) => characters.startSession(el, m[1]), opening); return; }
  if (h === "#/practice/go") { openSession(h, (el) => practice.startSession(el), opening); return; }
  m = h.match(/^#\/practice\/topic\/(\w+)$/);
  if (m) { openSession(h, (el) => practice.startSession(el, m[1]), opening); return; }
  if (h === "#/backup") { openSession(h, (el) => backup.render(el), opening); return; }
  if (h === "#/settings") { openSession(h, (el) => settingsPage.render(el), opening); return; }
  if (h === "#/radicals") { openSession(h, (el) => radicals.renderList(el), opening); return; }
  if (h === "#/radicals/quiz") { openSession(h, (el) => radicals.startQuiz(el), opening); return; }
  m = h.match(/^#\/radical\/(.+)$/);
  if (m) { openSession(h, (el) => radicals.renderOne(el, decodeURIComponent(m[1])), opening); return; }
  if (EDITION.flags && h === "#/flags") { openSession(h, (el) => renderFlags(el), opening); return; }
  if (EDITION.pages[h]) { openSession(h, async (el) => (await EDITION.pages[h]()).render(el), opening); return; }
  if (h === "#/stats") { openSession(h, (el) => stats.render(el), opening); return; }

  closeSession();
  document.body.classList.remove("locked");
  showTab(h.startsWith("#/characters") ? "characters" : h.startsWith("#/practice") ? "practice" : "glossary");
}

setRouter(() => route());

window.addEventListener("click", () => sound.unlock(), { once: true, capture: true });

// 🔊 buttons. First in line (capture), so tapping one never opens the card around it.
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-say]");
  if (!b) return;
  ev.preventDefault();
  ev.stopPropagation();
  sound.speak(b.dataset.say, { button: b, rate: Number(b.dataset.rate) || undefined });
}, true);

// Internal links: push history (tabs replace, so the tab bar doesn't pile up history).
document.addEventListener("click", (ev) => {
  const link = ev.target.closest('a[href^="#/"]');
  if (!link) return;
  ev.preventDefault();
  navigate(link.getAttribute("href"), { replace: Boolean(link.dataset.tab) });
});

$("#back").addEventListener("click", () => goBack("#/"));

// Something arrived from another device: redraw the tab you're on (sessions in
// progress are left alone).
window.addEventListener("progress-merged", () => { if (session.hidden && detail.hidden && !door.isOpen()) route(); });
window.addEventListener("popstate", route);
window.addEventListener("hashchange", route);
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && !detail.hidden) goBack("#/");
});

// ---------- start ----------

window.__appStarted = true;
settings.apply();
window.addEventListener("progress-merged", () => settings.apply());
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => settings.apply());
try {
  // Radicals first: they give every character its colour.
  await Promise.all([data.load("glossary.json"), radicals.loadRadicals().catch(() => {})]);
  paintToday();
  glossary.init();
} catch (err) {
  $("#results").innerHTML = `<div class="empty"><h2>Couldn't load the glossary</h2><p>${String(err.message)}</p></div>`;
}
if (!history.state) history.replaceState({ depth: 0 }, "", location.hash || "#/");
route();
if (!door.start(route)) {
  syncSoon(0);
  if (currentTab === "glossary" && detail.hidden && session.hidden) glossary.focusSearch();
}
// In the background, so the other tabs open instantly. A character page opened
// before it finished gets re-rendered with its learning status.
Promise.all([cd.loadCharacters(), radicals.loadRadicals()]).then(() => { if (/^#\/char\//.test(location.hash)) route(); });

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => { /* offline mode is a bonus, not a blocker */ });
}
