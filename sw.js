// Offline support. Everything is cached on first visit; after that the app
// opens from the cache instantly and refreshes the cache in the background
// ("stale-while-revalidate"), so new flashcards show up on the next launch.
// Bump VERSION only if you add or rename files in SHELL.
const VERSION = "v14";
const CACHE = `glossary-${VERSION}`;
const SHELL = [
  "./",
  "index.html",
  "css/style.css",
  "js/app.js",
  "js/backup.js",
  "js/data.js",
  "js/door.js",
  "js/edition.js",
  "js/chardata.js",
  "js/characters.js",
  "js/family.js",
  "js/hsk.js",
  "js/topics.js",
  "js/freewrite.js",
  "js/glossary.js",
  "js/motion.js",
  "js/nav.js",
  "js/pinyin.js",
  "js/practice.js",
  "js/radicals.js",
  "js/rate.js",
  "js/settings.js",
  "js/settingspage.js",
  "js/sound.js",
  "js/srs.js",
  "js/stats.js",
  "js/store.js",
  "js/sync.js",
  "js/ui.js",
  "js/writer.js",
  "vendor/hanzi-writer.min.js",
  "glossary.json",
  "data/characters.json",
  "data/radicals.json",
  "data/hsk.json",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  // cache: "reload" skips the browser's own HTTP cache, so a new version is never
  // installed with a mix of new and old files (GitHub Pages caches files for 10 min).
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("glossary-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    const fresh = fetch(req, { cache: "no-cache" }) // always ask the server (cheap if unchanged)
      .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
      .catch(() => undefined);
    if (cached) {
      event.waitUntil(fresh);
      return cached;
    }
    return (await fresh) ?? (req.mode === "navigate" ? cache.match("./") : Response.error());
  })());
});
