const CACHE_NAME = "rajan-social-social-v36";
const APP_FILES = [
  "./",
  "./index.html",
  "./css/style.css?v=36",
  "./js/essentials.js?v=social-v36",
  "./js/app.js?v=social-v36",
  "./js/settings.js?v=social-v36",
  "./js/safety.js?v=social-v36",
  "./js/account-delete.js?v=social-v36",
  "./js/stories.js?v=social-v36",
  "./js/story-audio.js?v=social-v36",
  "./js/story-editor.js?v=social-v36",
  "./js/install.js?v=social-v36",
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

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match("./index.html")
      )
    );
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
