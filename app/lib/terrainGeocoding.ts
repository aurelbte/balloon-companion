import { TERRAIN_LOCAL_PREVIEW } from "./terrainLocalPreview.ts";
import type { GeocodingResult } from "./trajectory/integration.ts";
import { normalizeTerrain } from "./terrainSearch.ts";

const TTL_MS = 15 * 60_000;
const LIMIT = 32;

// Per selector instance, never persisted across accounts or stored on disk.
export function createPlaceSearch(fetcher: typeof fetch = fetch, now = Date.now) {
  const cache = new Map<string, { expires: number; places: GeocodingResult[] }>();
  let active: AbortController | undefined;
  function cancel() {
    active?.abort();
    active = undefined;
  }
  async function search(query: string): Promise<GeocodingResult[]> {
    cancel();
    if (TERRAIN_LOCAL_PREVIEW) throw new Error("Recherche locale uniquement");
    const text = query.trim();
    if (text.length < 2 || text.length > 120) throw Error("INVALID_QUERY");
    const key = normalizeTerrain(text);
    if (!key) throw Error("INVALID_QUERY");
    const cached = cache.get(key);
    if (cached && cached.expires > now()) return cached.places;
    const controller = new AbortController();
    active = controller;
    try {
      const response = await fetcher("/api/geocoding/search?intent=terrain&q=" + encodeURIComponent(text), {
        signal: controller.signal, cache: "no-store", credentials: "same-origin", redirect: "error",
      });
      if (response.status === 429) throw Error("RATE_LIMITED");
      if (!response.ok) throw Error("UNAVAILABLE");
      const payload = await response.json();
      controller.signal.throwIfAborted();
      if (!Array.isArray(payload?.results)) throw Error("INVALID_RESPONSE");
      const places = payload.results.slice(0, 6).filter((point: GeocodingResult) =>
        point && typeof point.id === "string" && typeof point.name === "string" &&
        Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90 &&
        Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180);
      cache.delete(key);
      cache.set(key, { expires: now() + TTL_MS, places });
      if (cache.size > LIMIT) cache.delete(cache.keys().next().value!);
      return places;
    } finally {
      if (active === controller) active = undefined;
    }
  }
  return { search, cancel };
}
