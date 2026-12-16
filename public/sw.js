// Service worker: lets the app open without a connection, showing the pages as they were last loaded.
// Registered by src/components/Offline/OfflineSupport.tsx (production builds only). See README, "Offline".
//
// Kept on the device, in two caches:
// - PRIVATE: the household's data. Each main page's HTML, the alerts list and photos. Deleted on
//   sign-out (the sign-in pages send "forget", and a save that lands on /sign-in does the same).
// - ASSETS: the scripts, styles and fonts those pages use. Nothing personal.
//
// Online, pages always come from the network; a saved copy is shown only when that fails or takes
// too long. A saved copy carries <html data-saved-at="…">, which is how the page knows that it is one
// (src/lib/offline.ts) and turns itself read-only. Its Content-Security-Policy header is kept with it,
// so the nonce in the header still matches the one in the HTML.
const PRIVATE = "household-private-v1";
const ASSETS = "household-assets-v1";

const PAGES = ["/", "/budget", "/categories", "/transactions", "/insights", "/goals", "/reminders", "/members", "/account"];
const ALERTS = "/api/notifications";

/** With a saved copy to fall back on, how long a page may take on a bad connection. */
const PAGE_TIMEOUT_MS = 8_000;
/** When the app opens, copies newer than this are left alone. */
const FRESH_MS = 5 * 60_000;
/** Several changes in a row cause one save; it also gives the change time to reach the database. */
const SAVE_DELAY_MS = 2_000;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Pages waiting to be saved (saveSoon).
const queued = new Set();
let lastQueue = 0;

// Goes up on every "forget", so that a save already under way can't bring back what was deleted.
let generation = 0;

async function forget() {
  generation += 1;
  queued.clear();
  await caches.delete(PRIVATE);
}

// ── Saving ───────────────────────────────────────────────────────────────────

const assetUrls = html => new Set(html.match(/\/_next\/static\/[^"'\\\s<>()&]+/g) ?? []);

/** Saves a file if it isn't yet (their names change with their content), and the fonts a style sheet uses. */
async function saveAsset(url) {
  const cache = await caches.open(ASSETS);
  let response = await cache.match(url);
  if (!response) {
    response = await fetch(url);
    if (!response.ok) return [];
    await cache.put(url, response.clone());
  }
  const base = new URL(url, self.location.origin);
  if (!base.pathname.endsWith(".css")) return [url];
  const css = await response.text();
  const inside = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)]
    .map(match => new URL(match[1], base))
    .filter(file => file.origin === base.origin && file.pathname.startsWith("/_next/static/"))
    .map(file => file.pathname + file.search);
  await Promise.all(inside.map(saveAsset));
  return [url, ...inside];
}

async function storePage(path, response, startedIn) {
  const html = await response.text();
  // Its files first: a saved page is only useful with them.
  await Promise.all([...assetUrls(html)].map(saveAsset));
  const savedAt = new Date().toISOString();
  const headers = new Headers(response.headers);
  headers.delete("content-encoding");
  headers.delete("content-length");
  headers.set("x-saved-at", savedAt);
  const copy = new Response(html.replace("<html", `<html data-saved-at="${savedAt}"`), { headers });
  if (startedIn !== generation) return;
  const cache = await caches.open(PRIVATE);
  await cache.put(path, copy);
}

/** Loads a page in the background and saves it. False when there's nothing to save: signed out. */
async function savePage(path) {
  const startedIn = generation;
  const response = await fetch(path, { cache: "no-store", headers: { Accept: "text/html" } });
  if (response.redirected) {
    // Signed out (or no household any more): what's saved is no longer theirs to see.
    await forget();
    return false;
  }
  if (response.ok) await storePage(path, response, startedIn);
  return true;
}

async function saveAlerts() {
  const startedIn = generation;
  const response = await fetch(ALERTS, { cache: "no-store" });
  if (!response.ok || startedIn !== generation) return;
  const cache = await caches.open(PRIVATE);
  await cache.put(ALERTS, response);
}

/** Deletes the files of earlier versions of the app, which no saved page uses any more. */
async function pruneAssets() {
  const [pages, assets] = await Promise.all([caches.open(PRIVATE), caches.open(ASSETS)]);
  const saved = (await Promise.all(PAGES.map(path => pages.match(path, { ignoreVary: true })))).filter(Boolean);
  const urls = new Set((await Promise.all(saved.map(response => response.text()))).flatMap(html => [...assetUrls(html)]));
  const used = new Set((await Promise.all([...urls].map(saveAsset))).flat());
  const unused = (await assets.keys()).filter(request => {
    const { pathname, search } = new URL(request.url);
    return !used.has(pathname + search);
  });
  await Promise.all(unused.map(request => assets.delete(request)));
}

/** Saves these pages shortly, one after the other to go easy on the server. */
async function saveSoon(paths) {
  paths.forEach(path => queued.add(path));
  const mine = ++lastQueue;
  await wait(SAVE_DELAY_MS);
  if (mine !== lastQueue) return;
  const list = [...queued];
  queued.clear();
  try {
    for (const path of list) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await savePage(path))) return;
    }
    if (list.length > 1) {
      await saveAlerts();
      await pruneAssets();
    }
  } catch {
    // The connection dropped: the copies from before stay.
  }
}

async function saveOldPages() {
  const cache = await caches.open(PRIVATE);
  const saved = await Promise.all(PAGES.map(path => cache.match(path, { ignoreVary: true })));
  const old = PAGES.filter((_, index) => {
    const savedAt = saved[index]?.headers.get("x-saved-at");
    return !savedAt || Date.now() - Date.parse(savedAt) > FRESH_MS;
  });
  if (old.length) await saveSoon(old);
}

// ── Answering ────────────────────────────────────────────────────────────────

async function openPage(event, url) {
  const startedIn = generation;
  const isMain = PAGES.includes(url.pathname);

  const network = fetch(event.request).then(response => {
    // Filtered views (?category=…) aren't saved, only the page itself.
    if (isMain && !url.search && response.ok) {
      event.waitUntil(storePage(url.pathname, response.clone(), startedIn).catch(() => {}));
    }
    return response;
  });
  // Still running after the timeout: keep it going (it's saved when it arrives), ignore its failure.
  event.waitUntil(network.catch(() => {}));

  const saved = isMain ? await caches.match(url.pathname, { cacheName: PRIVATE, ignoreVary: true }) : undefined;
  try {
    const response = await (saved ? Promise.race([network, wait(PAGE_TIMEOUT_MS)]) : network);
    if (response) return response;
  } catch {
    // No connection.
  }
  if (!saved) return new Response(NOT_SAVED_HTML, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
  // The address should match what's shown: the page without its filters.
  return url.search ? Response.redirect(url.pathname, 302) : saved;
}

async function networkThenSaved(request) {
  const startedIn = generation;
  try {
    const response = await fetch(request);
    if (response.ok && startedIn === generation) {
      const cache = await caches.open(PRIVATE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return (await caches.match(request, { cacheName: PRIVATE, ignoreVary: true })) ?? Response.error();
  }
}

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      const old = (await caches.keys()).filter(name => name !== PRIVATE && name !== ASSETS);
      await Promise.all(old.map(name => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", event => {
  if (event.data === "forget") event.waitUntil(forget());
  if (event.data === "save") event.waitUntil(saveOldPages());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.method === "POST") {
    // A Server Action: something probably changed, which can show on any page.
    if (request.headers.has("next-action")) event.waitUntil(saveSoon(PAGES));
    return;
  }
  if (request.method !== "GET") return;

  if (request.mode === "navigate") {
    // Not /api: downloads, and the ways back from Google and the bank.
    if (!url.pathname.startsWith("/api/")) event.respondWith(openPage(event, url));
    return;
  }
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(caches.match(request, { cacheName: ASSETS, ignoreVary: true }).then(saved => saved ?? fetch(request)));
    return;
  }
  if (url.pathname === ALERTS || url.pathname.startsWith("/api/avatar/") || url.pathname === "/_next/image") {
    event.respondWith(networkThenSaved(request));
    return;
  }
  // A page opened or refreshed inside the app loads as data, not HTML: save its HTML separately.
  // (Offline that load fails, and Next.js falls back to opening the page's address: openPage.)
  const isPrefetch = request.headers.has("next-router-prefetch") || request.headers.has("next-router-segment-prefetch");
  if (request.headers.has("rsc") && !isPrefetch && PAGES.includes(url.pathname)) event.waitUntil(saveSoon([url.pathname]));
});

const NOT_SAVED_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Offline · Household Hub</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; text-align: center; padding: 24px; box-sizing: border-box;
    font: 16px/1.55 system-ui, sans-serif; background: #0f172a; color: #f8fafc; }
  h1 { font-size: 1.3rem; margin: 24px 0 4px; }
  p { margin: 0; }
  a { display: inline-block; margin-top: 28px; color: #67e8f9; }
</style>
</head>
<body>
<main>
  <h1>You're offline</h1>
  <p>This page isn't saved on this device.</p>
  <div lang="el">
    <h1>Είστε εκτός σύνδεσης</h1>
    <p>Αυτή η σελίδα δεν είναι αποθηκευμένη σε αυτή τη συσκευή.</p>
  </div>
  <a href="/">Household Hub</a>
</main>
</body>
</html>`;
