import type { NextConfig } from "next";
import { isRelayFixtureConfiguration } from "./app/lib/relayFixtureConfig";

if (!isRelayFixtureConfiguration(process.env)) {
  throw new Error("Temporary OpenAIP fixtures require the isolated, protected Vercel Preview configuration");
}

const preview = process.env.VERCEL_ENV === "preview";
const production = process.env.VERCEL_ENV === "production";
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
  env: { NEXT_PUBLIC_BC_VERCEL_ENV: process.env.VERCEL_ENV ?? "local" },
  async headers() {
    return [{
      source: "/flight-sw.js",
      headers: [
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
      ],
    }];
  },
};

export default nextConfig;
