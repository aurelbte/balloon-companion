import { TERRAIN_LOCAL_PREVIEW, localPreviewUnavailable } from "../../../lib/terrainLocalPreview.ts";

export function GET() {
  if (TERRAIN_LOCAL_PREVIEW) return localPreviewUnavailable();
  return Response.json({
    error: { code: "GEOCODING_SEARCH_RETIRED", message: "Utilisez la recherche locale de Balloon Companion." },
  }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
