import { TERRAIN_LOCAL_PREVIEW, localPreviewUnavailable } from "../../../lib/terrainLocalPreview.ts";
import type { GeocodingResult } from "../../../lib/trajectory/integration";
import { parseNominatimResults } from "../../../lib/geocodingSearch";

let lastUpstreamRequestAt = 0;
// Per-instance safety only. A shared limiter is required before Production.
const MIN_UPSTREAM_INTERVAL_MS = 1_000;
const terrainCache = new Map<string, { expires: number; results: GeocodingResult[] }>();

export async function GET(request: Request) {
  if (TERRAIN_LOCAL_PREVIEW) return localPreviewUnavailable();
  const query = new URL(request.url).searchParams.get("q")?.trim();
  if (!query || query.length < 2 || query.length > 120) {
    return Response.json(
      { error: { code: "INVALID_QUERY", message: "La recherche doit contenir entre 2 et 120 caractères." } },
      { status: 400 },
    );
  }

  const now = Date.now();
  const terrain = new URL(request.url).searchParams.get("intent") === "terrain";
  const cacheKey = query.normalize("NFC").toLowerCase();
  const cached = terrain ? terrainCache.get(cacheKey) : undefined;
  if (cached && cached.expires > now) {
    return Response.json({ results: cached.results, attribution: "© OpenStreetMap contributors" });
  }
  if (now - lastUpstreamRequestAt < MIN_UPSTREAM_INTERVAL_MS) {
    return Response.json(
      {
        error: {
          code: "GEOCODING_RATE_LIMITED",
          message: "Patientez un instant avant une nouvelle recherche.",
        },
      },
      { status: 429 },
    );
  }
  lastUpstreamRequestAt = now;

  const url = new URL(
    process.env.GEOCODING_BASE_URL?.trim() ||
      "https://nominatim.openstreetmap.org/search",
  );
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "6");
  url.searchParams.set("addressdetails", "0");

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);
    const cancel = () => controller.abort();
    if (terrain) {
      request.signal.addEventListener("abort", cancel, { once: true });
      if (request.signal.aborted) cancel();
    }
    let response: Response;
    let payload: unknown;
    try {
      response = await fetch(url, {
        headers: {
          accept: "application/json",
          "accept-language": "fr",
          referer: new URL(request.url).origin,
          "user-agent": "Balloon-Companion/1.0 (geocoding for flight preparation)",
        },
        cache: terrain ? "no-store" : "force-cache",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      payload = await response.json();
    } finally {
      clearTimeout(timeout);
      request.signal.removeEventListener("abort", cancel);
    }
    const results: GeocodingResult[] = parseNominatimResults(payload);
    if (terrain && !controller.signal.aborted) {
      terrainCache.delete(cacheKey);
      terrainCache.set(cacheKey, { expires: now + 15 * 60_000, results });
      if (terrainCache.size > 128) terrainCache.delete(terrainCache.keys().next().value!);
    }
    return Response.json({
      results,
      attribution: "© OpenStreetMap contributors",
    });
  } catch {
    return Response.json(
      {
        error: {
          code: "GEOCODING_UNAVAILABLE",
          message: "La recherche de lieu est indisponible.",
        },
      },
      { status: 502 },
    );
  }
}
