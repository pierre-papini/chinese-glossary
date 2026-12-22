// Login and syncing progress between devices, with Firebase (free Spark plan,
// project "chinese-glossary"), through its plain web APIs: no SDK to load.
//
// - Accounts: Firebase email/password. A username is turned into an address
//   (name -> name@chinese-glossary.firebaseapp.com); nobody sees it.
//   There's no sign-up screen: the first login for an allowed username creates
//   the account with the password typed then. Only allowed usernames work; they're
//   listed as SHA-256 hashes so the public code doesn't spell out anyone's name.
// - Data: Firestore, four documents per user (users/<uid>/state/chars, vocab,
//   flags, rest), each holding JSON text, so no single document gets near the 1 MB limit.
// - Merging: per record, the newer change wins (see store.js stamps); daily log
//   counts take the larger number. Works offline: changes are kept on the device
//   and sent the next time there's signal.
// - Restoring a backup is the exception: it replaces everything, on all devices
//   (meta.epoch, see merge).
// - Security: Firestore rules (in the Firebase console, copy in the private
//   source repo) only let the one allowed account read or write users/<its own uid>.
//   The API key below is meant to be public; the rules are what protect the data.
import { progress, replaceState, onSave, today, newestFlags, SECTIONS } from "./store.js";

const API_KEY = "AIzaSyClaFJe5NAQhTr9f9kzXpTlN4IBd9NVADM";
const PROJECT = "chinese-glossary";
const DOMAIN = "chinese-glossary.firebaseapp.com";
// sha256 of each allowed username (lowercase). Add one: printf 'name' | shasum -a 256
const ALLOWED = new Set(["d5a5d66b94e8da0cf63d4cd6d66cd489d78e77b697039c6c48e3ff8d81752139"]);
export const allowForTests = async (name) => ALLOWED.add(await sha256(name));

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const SESSION_KEY = "glossary-session-v1";
const PUSHED_KEY = "glossary-pushed-v1";
const AUTH = "https://identitytoolkit.googleapis.com/v1/accounts";
const TOKEN = "https://securetoken.googleapis.com/v1/token";
const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

// ---------- session (kept on the device) ----------

let sess = readJSON(SESSION_KEY);
function readJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function writeJSON(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* blocked */ } }

export const session = () => sess;
export const username = () => sess?.username ?? null;

async function post(url, body, form = false) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json" },
    body: form ? new URLSearchParams(body) : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new AuthError(json?.error?.message ?? `HTTP ${res.status}`);
  return json;
}

class AuthError extends Error {}

function keep(r, name) {
  sess = {
    username: name,
    uid: r.localId ?? r.user_id,
    idToken: r.idToken ?? r.id_token,
    refreshToken: r.refreshToken ?? r.refresh_token,
    expires: Date.now() + (Number(r.expiresIn ?? r.expires_in) - 60) * 1000,
  };
  writeJSON(SESSION_KEY, sess);
}

// Resolves with { created } or throws an Error whose message is shown on the login screen.
export async function login(rawName, password) {
  const name = String(rawName).trim().toLowerCase();
  if (!ALLOWED.has(await sha256(name))) throw new Error("There's no account with that username.");
  if (!password) throw new Error("Type your password.");
  if (!navigator.onLine) throw new Error("You're offline. Logging in needs an internet connection (only the first time on each device).");
  const email = `${name}@${DOMAIN}`;
  try {
    keep(await post(`${AUTH}:signInWithPassword?key=${API_KEY}`, { email, password, returnSecureToken: true }), name);
    return { created: false };
  } catch (err) {
    const code = err instanceof AuthError ? err.message : "NETWORK";
    if (code === "NETWORK") throw new Error("Couldn't reach the server. Check your connection and try again.");
    if (code.startsWith("TOO_MANY_ATTEMPTS")) throw new Error("Too many attempts. Wait a few minutes, then try again.");
    if (!/INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND|INVALID_PASSWORD/.test(code)) throw new Error(`Login failed (${code}).`);
  }
  // Wrong password, or the account doesn't exist yet: try creating it.
  try {
    keep(await post(`${AUTH}:signUp?key=${API_KEY}`, { email, password, returnSecureToken: true }), name);
    return { created: true };
  } catch (err) {
    const code = err.message;
    if (code === "EMAIL_EXISTS") throw new Error("Wrong password.");
    if (code.startsWith("WEAK_PASSWORD")) throw new Error("Choose a password of at least 6 characters.");
    throw new Error(`Login failed (${code}).`);
  }
}

export function logout() {
  sess = null;
  writeJSON(SESSION_KEY, null);
  writeJSON(PUSHED_KEY, null);
  setStatus("off");
}

async function idToken() {
  if (!sess) throw new Error("not logged in");
  if (Date.now() < sess.expires) return sess.idToken;
  try {
    keep(await post(`${TOKEN}?key=${API_KEY}`, { grant_type: "refresh_token", refresh_token: sess.refreshToken }, true), sess.username);
  } catch (err) {
    if (err instanceof AuthError) { logout(); window.dispatchEvent(new Event("logged-out")); }
    throw err;
  }
  return sess.idToken;
}

// ---------- documents ----------

const PARTS = {
  chars: (s) => ({ chars: s.chars }),
  vocab: (s) => ({ vocab: s.vocab }),
  flags: (s) => ({ flags: s.flags ?? {} }),
  rest: (s) => ({ log: s.log, meta: s.meta, ...Object.fromEntries(SECTIONS.map((k) => [k, s[k]])) }),
};

async function api(method, part, body) {
  const url = `${DOCS}/users/${sess.uid}/state/${part}`;
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${await idToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (method === "GET" && res.status === 404) return null;
  if (!res.ok) throw new Error(`${method} ${part}: HTTP ${res.status}`);
  return res.json();
}

async function pull() {
  const out = {};
  await Promise.all(Object.keys(PARTS).map(async (part) => {
    const doc = await api("GET", part);
    const text = doc?.fields?.data?.stringValue;
    if (text) Object.assign(out, JSON.parse(text));
  }));
  return out;
}

async function push(state) {
  const pushed = readJSON(PUSHED_KEY) ?? {};
  for (const [part, pick] of Object.entries(PARTS)) {
    const text = JSON.stringify(pick(state));
    if (pushed[part] === text.length + ":" + hash(text)) continue; // unchanged since last upload
    await api("PATCH", part, { fields: { data: { stringValue: text }, updated: { timestampValue: new Date().toISOString() } } });
    pushed[part] = text.length + ":" + hash(text);
  }
  writeJSON(PUSHED_KEY, pushed);
}

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

// ---------- merging (pure, tested in tests/acceptance.html) ----------

const t = (r) => r?.t ?? 0;

// What's left of a device's state after a backup was restored at time `epoch`:
// only what changed later (for the daily log: that day onwards).
function since(s, epoch) {
  const newer = (recs) => Object.fromEntries(Object.entries(recs ?? {}).filter(([, r]) => t(r) > epoch));
  const day = today(new Date(epoch));
  return {
    ...s,
    chars: newer(s.chars),
    vocab: newer(s.vocab),
    log: Object.fromEntries(Object.entries(s.log ?? {}).filter(([d]) => d >= day)),
    meta: { epoch, ...Object.fromEntries(SECTIONS.filter((k) => (s.meta?.[k] ?? 0) > epoch).map((k) => [k, s.meta[k]])) },
  };
}

export function merge(local, remote) {
  const le = local.meta?.epoch ?? 0;
  const re = remote.meta?.epoch ?? 0;
  if (le < re) local = since(local, re);
  else if (re < le) remote = since(remote, le);
  const out = { ...local, chars: {}, vocab: {}, flags: {}, log: {}, meta: { ...(local.meta ?? {}) } };
  for (const sec of ["chars", "vocab", "flags"]) {
    const a = local[sec] ?? {};
    const b = remote[sec] ?? {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      out[sec][k] = !a[k] ? b[k] : !b[k] ? a[k] : t(b[k]) > t(a[k]) ? b[k] : a[k];
    }
  }
  out.flags = newestFlags(out.flags);
  for (const day of new Set([...Object.keys(local.log ?? {}), ...Object.keys(remote.log ?? {})])) {
    const a = local.log?.[day] ?? {};
    const b = remote.log?.[day] ?? {};
    out.log[day] = {};
    for (const kind of new Set([...Object.keys(a), ...Object.keys(b)])) out.log[day][kind] = Math.max(a[kind] ?? 0, b[kind] ?? 0);
  }
  for (const sec of SECTIONS) {
    const lt = local.meta?.[sec] ?? 0;
    const rt = remote.meta?.[sec] ?? 0;
    if (remote[sec] !== undefined && rt > lt) { out[sec] = remote[sec]; out.meta[sec] = rt; }
  }
  return out;
}

// ---------- syncing ----------

let status = sess ? "idle" : "off";
let lastSync = Number(localStorage.getItem("glossary-last-sync")) || 0;
export const syncStatus = () => ({ status, lastSync });

function setStatus(s) {
  status = s;
  window.dispatchEvent(new CustomEvent("sync-status", { detail: { status, lastSync } }));
}

let running = null;
let again = false;

// Pull, merge, push. Returns true if anything arrived from another device.
export function sync() {
  if (!sess) return Promise.resolve(false);
  if (running) { again = true; return running; }
  running = (async () => {
    if (!navigator.onLine) { setStatus("offline"); return false; }
    setStatus("syncing");
    try {
      const remote = await pull();
      const before = JSON.stringify(progress());
      const merged = merge(progress(), remote);
      const changed = JSON.stringify(merged) !== before;
      if (changed) replaceState(merged);
      await push(progress());
      lastSync = Date.now();
      try { localStorage.setItem("glossary-last-sync", String(lastSync)); } catch { /* blocked */ }
      setStatus("synced");
      if (changed) window.dispatchEvent(new Event("progress-merged"));
      return changed;
    } catch (err) {
      console.warn("sync failed:", err);
      setStatus(navigator.onLine ? "error" : "offline");
      return false;
    }
  })().finally(() => {
    running = null;
    if (again) { again = false; syncSoon(); }
  });
  return running;
}

let timer = null;
export function syncSoon(ms = 3000) {
  if (!sess) return;
  clearTimeout(timer);
  timer = setTimeout(sync, ms);
}

onSave(() => syncSoon());
window.addEventListener("online", () => syncSoon(0));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && timer) { clearTimeout(timer); timer = null; sync(); }
  if (document.visibilityState === "visible") syncSoon(500);
});

// ---------- account line (bottom of the Characters and Practice tabs) ----------

function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export function statusText() {
  if (!sess) return "Not logged in";
  if (status === "syncing") return "Syncing…";
  if (status === "offline") return "Offline: saved on this device, syncs when you're back online";
  if (status === "error") return "Couldn't sync. Tap Sync now to retry";
  return lastSync ? `Synced ${ago(lastSync)}` : "Not synced yet";
}

export function accountHTML() {
  if (!sess) return "";
  return `<div class="account">
    <span>Logged in as <b>${sess.username}</b> · <span class="account-status">${statusText()}</span></span>
    <span><a class="linkish" href="#/settings">Settings</a>
    · <a class="linkish" href="#/backup">Backup</a>
    · <button type="button" class="linkish" data-act="sync-now">Sync now</button>
    · <button type="button" class="linkish" data-act="logout">Log out</button></span>
  </div>`;
}

window.addEventListener("sync-status", () => {
  for (const el of document.querySelectorAll(".account-status")) el.textContent = statusText();
});
