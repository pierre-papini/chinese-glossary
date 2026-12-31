// What opens before the app: in this edition, the login screen (markup in index.html).
import * as sync from "./sync.js";

const $ = (sel) => document.querySelector(sel);
const loginEl = $("#login");
const loginMsg = $("#login-msg");
let onOpen = () => {};

export const isOpen = () => !loginEl.hidden;

function showLogin() {
  loginEl.hidden = false;
  document.body.classList.add("locked");
  loginMsg.textContent = "";
  loginMsg.className = "login-msg";
  setTimeout(() => $("#login-pass").focus(), 50);
}

// Shows the login if nobody is logged in. True if it did. route: redraws the app.
export function start(route) {
  onOpen = route;
  if (sync.session()) return false;
  showLogin();
  return true;
}

$("#login-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = $("#login-go");
  btn.disabled = true;
  loginMsg.className = "login-msg";
  loginMsg.textContent = "Logging in…";
  try {
    const { created } = await sync.login($("#login-user").value, $("#login-pass").value);
    loginMsg.className = "login-msg ok";
    loginMsg.textContent = created ? "Account ready: that's your password from now on. Syncing…" : "Welcome back! Syncing…";
    $("#login-pass").value = "";
    await sync.sync();
    loginEl.hidden = true;
    onOpen();
  } catch (err) {
    loginMsg.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

// Account line: "Sync now" and "Log out" (asks for a second tap, no pop-up).
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-act]");
  if (!b) return;
  if (b.dataset.act === "sync-now") sync.sync();
  if (b.dataset.act === "logout") {
    if (b.dataset.confirm) { sync.sync().finally(() => { sync.logout(); showLogin(); }); return; }
    b.dataset.confirm = "1";
    b.textContent = "Tap again to log out";
    setTimeout(() => { delete b.dataset.confirm; b.textContent = "Log out"; }, 4000);
  }
});

window.addEventListener("logged-out", showLogin);
