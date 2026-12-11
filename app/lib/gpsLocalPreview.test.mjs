import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { gpsPreviewAllowsApi } from "./gpsLocalPreview.ts";

const source = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
function config(env) {
  const exports = {};
  new Function("exports", "process", outputText)(exports, { env });
  return exports.default;
}

const preview = {
  VERCEL_ENV: "preview",
  NEXT_PUBLIC_AIRSPACE_PROVIDER: "r2",
  NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL: "https://r2.invalid",
};
const gps = {
  ...preview,
  VERCEL_GIT_COMMIT_REF: "fix/gps-acquisition-reliability",
  BC_GPS_LOCAL_PREVIEW: "1",
  NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL: "https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev",
  NEXT_PUBLIC_SUPABASE_URL: "https://gps-preview.invalid",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "disabled-for-gps-preview",
};

test("GPS preview fails closed, ordinary Preview and Production do not inherit protections", async () => {
  const isolated = config(gps);
  assert.equal(isolated.env.NEXT_PUBLIC_BC_GPS_LOCAL_PREVIEW, "1");
  const headers = await isolated.headers();
  assert.match(headers[0].headers[0].value, /connect-src 'self'; img-src 'self'/);
  for (const env of [
    { ...gps, BC_GPS_LOCAL_PREVIEW: undefined },
    { ...gps, VERCEL_GIT_COMMIT_REF: undefined },
    { ...gps, VERCEL_GIT_COMMIT_REF: "main" },
    { ...gps, VERCEL_ENV: "production" },
    { ...gps, VERCEL_ENV: "production", BC_GPS_LOCAL_PREVIEW: undefined },
    { ...gps, NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL: "https://production.supabase.co" },
    { ...gps, NEXT_PUBLIC_SUPABASE_URL: "https://production.supabase.co" },
    { ...gps, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "production-key" },
    { ...gps, R2_SECRET_ACCESS_KEY: "unexpected" },
    { ...gps, SUPABASE_SERVICE_ROLE_KEY: "unexpected" },
  ]) assert.throws(() => config(env), /GPS local preview/);

  for (const env of [preview, { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" }, {}]) {
    const normal = config({ ...env, NEXT_PUBLIC_BC_GPS_LOCAL_PREVIEW: "1" });
    assert.equal(normal.env.NEXT_PUBLIC_BC_GPS_LOCAL_PREVIEW, "0");
    assert.deepEqual((await normal.headers()).map(rule => rule.source), ["/flight-sw.js"]);
  }
});

test("only public airspace reads can leave the GPS Preview server via an API route", () => {
  for (const method of ["GET", "HEAD"]) assert.equal(gpsPreviewAllowsApi("/api/airspace-r2/airspaces-europe/active.json", method), true);
  for (const method of ["GET", "POST", "PUT", "DELETE", "OPTIONS"]) {
    for (const path of [
      "/api/cloud/flight-tracks", "/api/geocoding/reverse", "/api/elevation", "/api/trajectory/project",
      "/api/aviation/weather", "/api/airspace-r2-other", "/api/openaip", "/api/osm/power-lines",
    ]) assert.equal(gpsPreviewAllowsApi(path, method), false, path);
  }
  assert.equal(gpsPreviewAllowsApi("/api/airspace-r2/airspaces-europe/active.json", "POST"), false);
});
