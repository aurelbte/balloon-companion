import { NextResponse, type NextRequest } from "next/server";
import { GPS_LOCAL_PREVIEW, gpsPreviewAllowsApi } from "./app/lib/gpsLocalPreview";

export function proxy(request: NextRequest) {
  if (!GPS_LOCAL_PREVIEW) return NextResponse.next();
  const { pathname } = request.nextUrl;
  if (gpsPreviewAllowsApi(pathname, request.method)) return NextResponse.next();
  if (pathname === "/_next/image" || pathname === "/api" || pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "GPS_LOCAL_PREVIEW" }, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return NextResponse.redirect(new URL("/flight", request.url));
}

export const config = {
  matcher: ["/_next/image", "/api/:path*", "/auth/:path*", "/more/friends/:path*", "/more/cloud-sync/:path*"],
};
