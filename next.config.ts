import type { NextConfig } from "next";

const preview = process.env.VERCEL_ENV === "preview";
const production = process.env.VERCEL_ENV === "production";
const terrainBranch = process.env.VERCEL_GIT_COMMIT_REF === "feat/terrain-search-local";
const terrainLocalRequested = process.env.BC_TERRAIN_LOCAL_PREVIEW;
const terrainLocalPreview = preview && terrainBranch && terrainLocalRequested === "1";

if (process.env.NEXT_PUBLIC_BC_TERRAIN_LOCAL_PREVIEW !== undefined) {
  throw new Error("Terrain preview flag is derived at build time");
}
if (terrainBranch || terrainLocalRequested !== undefined) {
  if (!terrainLocalPreview) throw new Error("Terrain local preview requires the Terrain branch, Preview and BC_TERRAIN_LOCAL_PREVIEW=1");
  if (process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://terrain-preview.invalid" ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY !== "disabled-for-terrain-preview") {
    throw new Error("Terrain local preview requires branch-specific Supabase placeholder values");
  }
  const publicAirspaceBase = process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL?.replace(/\/$/, "");
  if (publicAirspaceBase !== "https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev") {
    throw new Error("Terrain local preview requires the known public OpenAIP R2 origin");
  }
  if (Object.keys(process.env).some(key => key.startsWith("R2_"))) {
    throw new Error("Terrain local preview prohibits private R2 configuration");
  }
  for (const key of [
    "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY", "BC_GPS_LOCAL_PREVIEW",
  ]) {
    if (process.env[key] !== undefined) throw new Error(`Terrain local preview prohibits ${key}`);
  }
}

// Keep the offline shell statically renderable. This policy restricts outbound
// connections and subresources without a per-request nonce.
const terrainLocalCsp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' https://tile.openstreetmap.org",
  "img-src 'self' data: blob: https://tile.openstreetmap.org",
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
  ...(terrainLocalPreview && {
    images: { unoptimized: true },
    pageExtensions: ["tsx", "ts", "jsx", "js", "preview.tsx", "preview.ts"],
  }),
  env: {
    NEXT_PUBLIC_BC_TERRAIN_LOCAL_PREVIEW: terrainLocalPreview ? "1" : "0",
    NEXT_PUBLIC_BC_VERCEL_ENV: process.env.VERCEL_ENV ?? "local",
  },
  async headers() {
    return [
      ...(terrainLocalPreview ? [{
        source: "/:path*",
        headers: [{ key: "Content-Security-Policy", value: terrainLocalCsp }],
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
