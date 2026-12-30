export const TERRAIN_LOCAL_PREVIEW = process.env.NEXT_PUBLIC_BC_TERRAIN_LOCAL_PREVIEW === "1";

export function localPreviewUnavailable(): Response {
  return Response.json({ error: "TERRAIN_LOCAL_PREVIEW" }, {
    status: 503,
    headers: { "Cache-Control": "no-store" },
  });
}
