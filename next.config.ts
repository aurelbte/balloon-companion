import type { NextConfig } from "next";

const preview = process.env.VERCEL_ENV === "preview";
const production = process.env.VERCEL_ENV === "production";
const guestBranch = process.env.VERCEL_GIT_COMMIT_REF === "fix/guest-session-reliability";
const staging = process.env.VERCEL_GIT_COMMIT_REF === "staging";
const stagingMarker = process.env.BC_STAGING;
if ((staging || stagingMarker !== undefined) && (!preview || !staging || stagingMarker !== "1")) {
  throw new Error("Staging requires Preview, the staging branch and BC_STAGING=1");
}
const guestPreview = preview && (guestBranch || staging);
const guestTestUrl = "https://dxaiylxnhreisctmcgar.supabase.co";

if (guestBranch && !preview && !production) {
  throw new Error("Guest branch requires an explicit Vercel environment");
}
if (guestPreview) {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL !== guestTestUrl ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "")) {
    throw new Error("Guest Preview requires the Supabase Test URL and a publishable key");
  }
  const forbidden = Object.keys(process.env).some(key =>
    /^(?:NEXT_PUBLIC_)?(?:R2_|SUPABASE_|POSTGRES_|DATABASE_URL$|DIRECT_URL$)/i.test(key) &&
    key !== "NEXT_PUBLIC_SUPABASE_URL" && key !== "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"
  );
  if (forbidden) throw new Error("Guest Preview prohibits private database and R2 configuration");
}

async function verifyGuestTestKey() {
  // Publishable keys are opaque. Only the Test gateway can validate their project.
  const rejected = new Error("Guest Preview could not verify the Supabase Test publishable key");
  try {
    const response = await fetch(guestTestUrl + "/auth/v1/settings", {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (response.status !== 200 || !response.headers.get("content-type")?.includes("application/json")) {
      throw rejected;
    }
    const settings = await response.json();
    if (typeof settings?.external?.email !== "boolean") throw rejected;
  } catch {
    // Never log upstream errors, bodies or credentials.
    throw rejected;
  }
}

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

// A Preview without a branch cannot safely inherit the production project.
if (preview && !process.env.VERCEL_GIT_COMMIT_REF?.trim()) {
  throw new Error("Preview requires VERCEL_GIT_COMMIT_REF");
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
    NEXT_PUBLIC_BC_I18N: production || (preview && ["staging", "feat/i18n-foundation"].includes(process.env.VERCEL_GIT_COMMIT_REF ?? "")) ? "1" : "0",
    NEXT_PUBLIC_BC_VERCEL_ENV: process.env.VERCEL_ENV ?? "local",
  },
  async headers() {
    if (guestPreview) await verifyGuestTestKey();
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
