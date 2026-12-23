/* Generated configuration contains only build artifacts, never session responses. */
const FLIGHT_OFFLINE = __FLIGHT_OFFLINE_MANIFEST__;
// Separate namespaces during migration: the existing /flight worker may still
// control an open flight. Neither registration may delete the other's build.
const CACHE_PREFIX = new URL(self.registration.scope).pathname === "/"
  ? "balloon-flight-entry-root-" : "balloon-flight-entry-legacy-";
const CACHE_NAME = CACHE_PREFIX + FLIGHT_OFFLINE.version;
const allowedAssets = new Set(FLIGHT_OFFLINE.assets.map(({ url }) => url));

async function checkedResponse(asset) {
  // Preview protection requires the existing Vercel session for local static artifacts.
  const sameOrigin = new URL(asset.url, self.location.origin).origin === self.location.origin;
  const credentials = FLIGHT_OFFLINE.preview === true && sameOrigin ? "same-origin" : "omit";
  const response = await fetch(asset.url, { credentials, cache: "no-store", redirect: "error" });
  if (!response.ok || response.redirected || response.type === "opaque") throw new Error("Offline artifact unavailable");
  const digest = await crypto.subtle.digest("SHA-256", await response.clone().arrayBuffer());
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  if (hash !== asset.sha256) throw new Error("Offline artifact belongs to a different build");
  return response;
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      // Publish the shell last: a failed/partial download must never become usable.
      const shells = [FLIGHT_OFFLINE.shell, FLIGHT_OFFLINE.completionShell];
      for (const shell of shells) await cache.delete(shell.url);
      for (const asset of FLIGHT_OFFLINE.assets) {
        await cache.put(asset.url, await checkedResponse(asset));
      }
      for (const shell of shells) {
        const response = await checkedResponse(shell);
        await cache.put(shell.url, new Response(await response.arrayBuffer(), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        }));
      }
    } catch (error) {
      await caches.delete(CACHE_NAME);
      throw error;
    }
    // No skipWaiting: an open flight keeps its current worker and complete build.
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME) await caches.delete(name);
    }
    // No clients.claim: never switch an already loaded document to another build.
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Next RSC/prefetch payloads are not HTML documents and are never cached here.
  if (request.headers.has("RSC") || url.searchParams.has("_rsc")) return;
  if (request.mode === "navigate" && url.pathname === "/") {
    event.respondWith((async () => {
      try {
        // Keep the online Cockpit, but never persist its response or auth data.
        const response = await fetch(request, { cache: "no-store" });
        if (response.status < 500) return response;
      } catch { /* Offline launch: enter the already cached flight route. */ }
      return new Response(null, {
        status: 302,
        headers: { Location: new URL("/flight", self.location.origin).href, "Cache-Control": "no-store" },
      });
    })());
    return;
  }
  const shellUrl = url.pathname === "/flight" || url.pathname === "/flight/"
    ? FLIGHT_OFFLINE.shell.url
    : url.pathname === "/flight/complete" || url.pathname === "/flight/complete/"
      ? FLIGHT_OFFLINE.completionShell.url : null;
  const navigation = request.mode === "navigate" && shellUrl !== null;
  if (!navigation && !allowedAssets.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(navigation ? shellUrl : url.pathname);
    // Never repair a missing old-build file with an unchecked new deployment.
    return response ?? new Response("Offline flight cache incomplete. Reconnect and reopen the application.", {
      status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  })());
});
