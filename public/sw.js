const CACHE_NAME = "rajan-social-social-v44";
const APP_FILES = [
  "./",
  "./index.html",
  "./css/style.css?v=44",
  "./js/essentials.js?v=social-v44",
  "./js/docs-worker.js?v=social-v44",
  "./js/app.js?v=social-v44",
  "./js/settings.js?v=social-v44",
  "./js/safety.js?v=social-v44",
  "./js/account-delete.js?v=social-v44",
  "./js/stories.js?v=social-v44",
  "./js/story-audio.js?v=social-v44",
  "./js/story-editor.js?v=social-v44",
  "./js/install.js?v=social-v44",
  "./js/update.js?v=social-v44",
  "./fonts/baloo-2-latin.woff2",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // Straight from the site: the browser may still hold the page of the version before.
      .then(cache => cache.addAll(APP_FILES.map(file => new Request(file, {cache: "reload"}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(key => key.startsWith("rajan-social-") && key !== CACHE_NAME)
        .map(key => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

// The open page asks which version is ready (js/update.js).
self.addEventListener("message", event => {
  if (event.data === "version") event.ports[0]?.postMessage(CACHE_NAME);
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // The saved page opens the app when the network takes longer than a moment. Other pages wait.
    const app = url.pathname === new URL("./", self.location).pathname || url.pathname.endsWith("/index.html");
    // The browser may hold the page of the version before for ten minutes, so it asks the site.
    const page = app ? fetch(url.href, {cache: "no-cache"}) : fetch(request);
    const saved = () => caches.match("./index.html");
    event.respondWith(app
      ? Promise.race([page.catch(() => null), new Promise(resolve => setTimeout(resolve, 1000, null))])
          .then(async response => response || await saved() || page)
      : page.catch(saved));
    return;
  }

  event.respondWith(
    caches.match(request).then(cached =>
      cached || fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      })
    )
  );
});
