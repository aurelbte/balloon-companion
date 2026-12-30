import { TERRAIN_LOCAL_PREVIEW, localPreviewUnavailable } from "../../../lib/terrainLocalPreview.ts";

export function POST() {
  if (TERRAIN_LOCAL_PREVIEW) return localPreviewUnavailable();
  return Response.json({ error: "REVERSE_GEOCODING_RETIRED" }, {
    status: 410, headers: { "Cache-Control": "no-store" },
  });
}
