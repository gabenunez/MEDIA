/* MEDIA! app shell — do not cache video or API streams (iOS Cache API is tiny). */
const APP_VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const CACHE_NAME = `media-pwa-${APP_VERSION}`;
const BASE_PATH = self.location.pathname.replace(/\/sw\.js$/, "");

function appUrl(path) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${BASE_PATH}${normalized}`;
}

const PRECACHE = [appUrl("/")];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

function shouldBypass(request, url) {
  if (request.method !== "GET") return true;
  if (request.cache === "no-store") return true;
  if (request.headers.has("range")) return true;
  // Next client-router payloads must match the current server build.
  if (request.headers.has("rsc") || url.searchParams.has("_rsc")) return true;
  // Live scan progress, completed results, and the refreshed catalog need fresh data.
  if (/\/api\/(home|status|background-jobs)\/?$/.test(url.pathname)) return true;
  if (/\/api\/settings(?:\/|$)/.test(url.pathname)) return true;
  if (/\/api\/profiles(?:\/\d+)?\/?$/.test(url.pathname)) return true;
  if (url.pathname.includes("/api/images/profile-avatar-")) return true;
  // Update checks must never serve a stale beta-preference snapshot.
  if (/\/api\/updates\/(?:check|progress)\/?$/.test(url.pathname)) return true;
  // Logo availability can change after a scan. A cached 204 is still "ok",
  // so keep both the title payload and its authenticated logo out of this cache.
  if (/\/api\/media\/\d+(?:\/logo)?\/?$/.test(url.pathname)) return true;
  if (url.pathname.includes("/api/stream/")) return true;
  if (url.pathname.includes("/api/watch-progress")) return true;
  // Provider results and downloaded-track lists change between identical searches.
  if (/\/api\/subtitles\/(?:list|search)\/?$/.test(url.pathname)) return true;
  if (/\/api\/watch-parties(?:\/|$)/.test(url.pathname)) return true;
  if (url.pathname.endsWith("/sw.js")) return true;
  const dest = request.destination;
  if (dest === "video" || dest === "audioworklet") return true;
  return false;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (shouldBypass(request, url)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }

  if (url.pathname.includes("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});

async function openCache() {
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

async function safeCachePut(cache, request, response) {
  if (!cache || !response.ok) return;
  try {
    await cache.put(request, response.clone());
  } catch {
    // Cache quota or storage failures must never block network playback/navigation.
  }
}

async function networkFirst(request) {
  const cache = await openCache();
  try {
    const response = await fetch(request);
    await safeCachePut(cache, request, response);
    return response;
  } catch {
    if (cache) {
      try {
        const cached = await cache.match(request);
        if (cached) return cached;
      } catch {
        // Fall through to the offline response.
      }
    }
    return new Response("Offline", { status: 503, statusText: "Offline" });
  }
}

function offlineResponse() {
  return new Response("Offline", { status: 503, statusText: "Offline" });
}

async function cacheFirst(request) {
  const cache = await openCache();
  if (cache) {
    try {
      const cached = await cache.match(request);
      if (cached) return cached;
    } catch {
      // Fall back to the network when the Cache API is unavailable.
    }
  }
  try {
    const response = await fetch(request);
    await safeCachePut(cache, request, response);
    return response;
  } catch {
    return offlineResponse();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await openCache();
  let cached = null;
  if (cache) {
    try {
      cached = await cache.match(request);
    } catch {
      cached = null;
    }
  }
  const network = fetch(request)
    .then(async (response) => {
      await safeCachePut(cache, request, response);
      return response;
    })
    .catch(() => cached || offlineResponse());
  return cached || network;
}
