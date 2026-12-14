const CACHE_NAME = "ssf-kondotty-council-v5";
const SHELL_ASSETS = [
  "/",
  "/manifest.json",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
  "/ssf-wordmark.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(SHELL_ASSETS).catch(() => { });
      try {
        const res = await fetch("/", { cache: "no-store" });
        if (res.ok) {
          const html = await res.text();
          const assetMatches =
            html.match(/(?:src|href)="(\/assets\/[^"]+)"/g) || [];
          const assetUrls = assetMatches
            .map((m) => m.replace(/^(?:src|href)="|"/g, ""))
            .filter(Boolean);
          if (assetUrls.length > 0) {
            await cache.addAll(assetUrls).catch(() => { });
          }
        }
      } catch {
        // ignore if offline during install
      }
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Never cache API calls
  if (url.pathname.startsWith("/api/") || request.method !== "GET") {
    return;
  }

  // Only handle same-origin assets/pages
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const shell = await caches.match("/");
          if (shell) return shell;
        }
        return new Response("Offline", {
          status: 503,
          statusText: "Offline",
        });
      })
  );
});
