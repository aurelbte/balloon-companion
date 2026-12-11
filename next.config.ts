import type { NextConfig } from "next";

const preview = process.env.VERCEL_ENV === "preview";
const production = process.env.VERCEL_ENV === "production";
const gpsBranch = process.env.VERCEL_GIT_COMMIT_REF === "fix/gps-acquisition-reliability";
const gpsLocalRequested = process.env.BC_GPS_LOCAL_PREVIEW;
const gpsLocalPreview = preview && gpsBranch && gpsLocalRequested === "1";

if (gpsBranch || gpsLocalRequested !== undefined) {
  if (!gpsLocalPreview) throw new Error("GPS local preview requires the GPS branch, Preview and BC_GPS_LOCAL_PREVIEW=1");
  if (process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://gps-preview.invalid" ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY !== "disabled-for-gps-preview") {
    throw new Error("GPS local preview requires branch-specific Supabase placeholder values");
  }
  const publicAirspaceBase = process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL?.replace(/\/$/, "");
  if (publicAirspaceBase !== "https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev") {
    throw new Error("GPS local preview requires the known public OpenAIP R2 origin");
  }
  for (const key of [
    "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY",
    "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_FLIGHT_TRACKS", "R2_ENDPOINT",
  ]) {
    if (process.env[key]) throw new Error(`GPS local preview prohibits ${key}`);
  }
}

// Keep the offline shell statically renderable. This policy restricts outbound
// connections and subresources without a per-request nonce.
const gpsLocalCsp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
].join("; ");

const requestedEuropeVersion = process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION;
const europeVersion = preview || production ? requestedEuropeVersion : undefined;
if (process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE === "1" && !europeVersion) {
  throw new Error("European active pointer requires a Vercel European fallback pin");
}
if (europeVersion !== undefined && !/^[a-f0-9]{64}$/.test(europeVersion)) {
  throw new Error("Invalid Vercel airspace Europe version: expected a SHA-256");
}
if (process.env.NODE_ENV === "production" && (process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER === "r2" || requestedEuropeVersion !== undefined) && !process.env.VERCEL_ENV) {
  throw new Error("R2 build requires VERCEL_ENV from the deployment platform; refusing an ambiguous provider fallback");
}
if (preview || europeVersion !== undefined || (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER === "r2")) {
  const value = process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL;
  if (process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER !== "r2" || !value) {
    throw new Error("R2 Preview/Production requires NEXT_PUBLIC_AIRSPACE_PROVIDER=r2 and NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL");
  }
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error("R2 public URL must be HTTPS without credentials");
}
const nextConfig: NextConfig = {
  ...(gpsLocalPreview && { images: { unoptimized: true } }),
  env: {
    NEXT_PUBLIC_BC_VERCEL_ENV: process.env.VERCEL_ENV ?? "local",
    NEXT_PUBLIC_BC_GPS_LOCAL_PREVIEW: gpsLocalPreview ? "1" : "0",
  },
  async headers() {
    return [
      ...(gpsLocalPreview ? [{
        source: "/:path*",
        headers: [{ key: "Content-Security-Policy", value: gpsLocalCsp }],
      }] : []),
      {
        source: "/flight-sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
};

export default nextConfig;
