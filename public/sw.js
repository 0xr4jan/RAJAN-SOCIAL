const CACHE_NAME = "rajan-social-social-v85";
const APP_FILES = [
  "./",
  "./index.html",
  "./privacy.html",
  "./terms.html",
  "./child-safety.html",
  "./delete-account.html",
  "./css/style.css?v=85",
  "./css/pages.css?v=85",
  "./js/essentials.js?v=social-v85",
  "./js/docs-worker.js?v=social-v85",
  "./js/kept.js?v=social-v85",
  "./js/accounts.js?v=social-v85",
  "./js/ads.js?v=social-v85",
  "./js/ai-caption.js?v=social-v85",
  "./js/app.js?v=social-v85",
  "./js/search.js?v=social-v85",
  "./js/username.js?v=social-v85",
  "./js/qr.js?v=social-v85",
  "./js/premium.js?v=social-v85",
  "./js/invite.js?v=social-v85",
  "./js/verify.js?v=social-v85",
  "./js/premium-more.js?v=social-v85",
  "./js/short-editor.js?v=social-v85",
  "./js/smart-profile.js?v=social-v85",
  "./js/member.js?v=social-v85",
  "./js/settings.js?v=social-v85",
  "./js/safety.js?v=social-v85",
  "./js/promote.js?v=social-v85",
  "./js/collab.js?v=social-v85",
  "./js/groups.js?v=social-v85",
  "./js/account-delete.js?v=social-v85",
  "./js/stories.js?v=social-v85",
  "./js/story-audio.js?v=social-v85",
  "./js/story-editor.js?v=social-v85",
  "./js/install.js?v=social-v85",
  "./js/share-video.js?v=social-v85",
  "./js/update.js?v=social-v85",
  "./js/discover.js?v=social-v85",
  "./css/discover.css?v=85",
  "./css/creator.css?v=85",
  "./js/creator-posts.js?v=social-v85",
  "./js/creator-media.js?v=social-v85",
  "./js/creator-writer.js?v=social-v85",
  "./js/creator.js?v=social-v85",
  "./fonts/baloo-2-latin.woff2",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png"
];

let installStarted = 0;
self.addEventListener("install", event => {
  installStarted = Date.now();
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
        .map(key => caches.delete(key))).then(() => keys)
    ).then(async keys => {
      await self.clients.claim();
      // Not waited for: the page that opens again needs this worker to be active first.
      if (keys.some(isBeforeUpdateButton)) void openOldPagesAgain();
    })
  );
});

// Pages from before v44 have no Update button (js/update.js), so they are opened again from here.
const isBeforeUpdateButton = key => key.startsWith("rajan-social-") && Number(/v(\d+)$/.exec(key)?.[1]) < 44;
const askedVersion = new Set();
async function openOldPagesAgain() {
  // Those pages look for a new version only while they open. Later than this, the member may be writing
  // or uploading something, and gets the new version the next time the app opens.
  if (Date.now() - installStarted > 10000) return;
  // A page with the Update button asks for the version as soon as this worker takes over.
  await new Promise(resolve => setTimeout(resolve, 1500));
  for (const client of await self.clients.matchAll({type: "window"})) {
    const url = new URL(client.url);
    const app = url.pathname === new URL("./", self.location).pathname || url.pathname.endsWith("/index.html");
    // A link to a story or a shared video would be lost.
    if (app && !url.hash && !askedVersion.has(client.id)) client.navigate(client.url).catch(() => {});
  }
}

// The open page asks which version is ready (js/update.js).
self.addEventListener("message", event => {
  if (event.data !== "version") return;
  if (event.source) askedVersion.add(event.source.id);
  event.ports[0]?.postMessage(CACHE_NAME);
});
// A video sent from another app's Share list arrives as a form post, which GitHub Pages cannot answer.
// It is kept on this device until the page takes it (share-video.js).
const MAX_VIDEO = 50 * 1024 * 1024;
const SHARE_CACHE = "social-shared-video";
async function pruneSharedVideos(cache) {
  const keys = await cache.keys();
  // Bound abandoned shares even when login was never completed. Keep room for two other launches.
  await Promise.all(keys.map(async (key, i) => {
    const saved = await cache.match(key);
    if (!saved) return;
    const age = Date.now() - Number(saved.headers.get("X-Time"));
    if (i < keys.length - 2 || !(age >= 0 && age < 3600000)) await cache.delete(key);
  }));
}

async function receiveVideo(request) {
  const open = result => Response.redirect("./#shared-video=" + result, 303);
  try {
    const files = (await request.formData()).getAll("video").filter(file => file instanceof File && file.size);
    const file = files[0];
    if (!file) return open("failed");
    // Some apps leave out the exact type, so the name is looked at too.
    const type = /^video\/(mp4|webm)(?:$|(?=;))/.exec(file.type)?.[0]
      || (/^(video\/\*|application\/octet-stream)?$/.test(file.type) && /\.(mp4|webm)$/i.exec(file.name)?.[0].toLowerCase().replace(".", "video/"));
    if (!type) return open("type");
    if (file.size > MAX_VIDEO) return open("big");
    const id = crypto.randomUUID();
    const cache = await caches.open(SHARE_CACHE);
    await pruneSharedVideos(cache);
    await cache.put("./share-video?share=" + id, new Response(file, {headers: {
      "Content-Type": type,
      "X-Name": encodeURIComponent(file.name),
      "X-Time": String(Date.now()),
      "X-More": files.length > 1 ? "1" : "0"
    }}));
    return open(id);
  } catch (error) {
    console.error("Shared video:", error);
    return open("failed");
  }
}

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method === "POST" && url.href === new URL("./share-video", self.location).href) {
    event.respondWith(receiveVideo(request));
    return;
  }

  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // The saved page opens the app when the network takes longer than a moment. Other pages wait.
    const app = url.pathname === new URL("./", self.location).pathname || url.pathname.endsWith("/index.html");
    // The browser may hold the page of the version before for ten minutes, so it asks the site.
    const page = app ? fetch(url.href, {cache: "no-cache"}) : fetch(request);
    const saved = () => caches.match("./index.html", {cacheName: CACHE_NAME});
    event.respondWith(app
      ? Promise.race([page.catch(() => null), new Promise(resolve => setTimeout(resolve, 1000, null))])
          .then(async response => response || await saved() || page)
      : page.catch(async () => await caches.match(request, {cacheName: CACHE_NAME}) || saved()));
    return;
  }

  // The install step caches the app shell. Never look up video handoffs or private data as assets.
  if (url.pathname === new URL("./share-video", self.location).pathname) return;
  event.respondWith(caches.match(request, {cacheName: CACHE_NAME}).then(cached => cached || fetch(request)));
});
