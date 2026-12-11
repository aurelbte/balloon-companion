// Derived by next.config.ts and overwritten for every build.
export const GPS_LOCAL_PREVIEW = process.env.NEXT_PUBLIC_BC_GPS_LOCAL_PREVIEW === "1";

export function gpsPreviewAllowsApi(pathname: string, method: string): boolean {
  return (method === "GET" || method === "HEAD") && pathname.startsWith("/api/airspace-r2/");
}
