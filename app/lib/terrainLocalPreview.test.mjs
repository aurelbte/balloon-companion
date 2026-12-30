import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const env = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "feat/terrain-search-local",
  BC_TERRAIN_LOCAL_PREVIEW: "1",
  NEXT_PUBLIC_SUPABASE_URL: "https://terrain-preview.invalid",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "disabled-for-terrain-preview",
  NEXT_PUBLIC_AIRSPACE_PROVIDER: "r2",
  NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL: "https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev",
};

function compile(path, environment, dependencies = {}) {
  const { outputText } = ts.transpileModule(read(path), {
    fileName: path,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const result = {};
  new Function("exports", "process", "require", outputText)(
    result, { env: environment }, name => dependencies[name] ?? (name.startsWith("react") ? require(name) : {}),
  );
  return result;
}

const config = environment => compile("../../next.config.ts", environment).default;

test("Preview Terrain uniquement, CSP et drapeau dérivé", async () => {
  const dedicated = config(env);
  assert.equal(dedicated.env.NEXT_PUBLIC_BC_TERRAIN_LOCAL_PREVIEW, "1");
  const csp = (await dedicated.headers()).flatMap(rule => rule.headers)
    .find(header => header.key === "Content-Security-Policy").value;
  assert.equal(csp.split("; ").find(value => value.startsWith("connect-src")), "connect-src 'self' https://tile.openstreetmap.org");
  assert.equal(csp.split("; ").find(value => value.startsWith("img-src")), "img-src 'self' data: blob: https://tile.openstreetmap.org");
  for (const VERCEL_ENV of ["preview", "production"]) {
    const normal = config({ ...env, VERCEL_ENV, VERCEL_GIT_COMMIT_REF: "main", BC_TERRAIN_LOCAL_PREVIEW: undefined });
    assert.equal(normal.env.NEXT_PUBLIC_BC_TERRAIN_LOCAL_PREVIEW, "0");
    assert.doesNotMatch(JSON.stringify(await normal.headers()), /Content-Security-Policy/);
  }
});

test("Configurations ambiguës, identifiants réels et drapeaux concurrents refusés", () => {
  for (const change of [
    { VERCEL_ENV: "production" }, { VERCEL_ENV: undefined }, { VERCEL_GIT_COMMIT_REF: undefined },
    { VERCEL_GIT_COMMIT_REF: "feat/other" }, { BC_TERRAIN_LOCAL_PREVIEW: undefined },
    { BC_TERRAIN_LOCAL_PREVIEW: "0" }, { NEXT_PUBLIC_BC_TERRAIN_LOCAL_PREVIEW: "1" },
    { NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid" }, { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "unexpected" },
    { SUPABASE_SERVICE_ROLE_KEY: "unexpected" }, { R2_ACCESS_KEY_ID: "unexpected" },
    { BC_GPS_LOCAL_PREVIEW: "1" }, { NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL: "https://example.invalid" },
  ]) assert.throws(() => config({ ...env, ...change }), /Terrain/);
});

process.env.NEXT_PUBLIC_BC_TERRAIN_LOCAL_PREVIEW = "1";
const mode = await import("./terrainLocalPreview.ts");
const scope = await import("./auth/dataScopeRuntime.ts");
const { resolveRecordedFlightLocations } = await import("./flightLocationResolver.ts");
const { getSupabasePublicConfig } = await import("./supabase/config.ts");
const favorites = await import("./favoriteLaunchSites.ts");

test("Aucun transport Nominatim, cloud ou Supabase, y compris sur appel direct des routes", async t => {
  const forbidden = t.mock.fn(() => { throw Error("Transport interdit"); });
  t.mock.method(globalThis, "fetch", forbidden);
  for (const [path, method] of [["geocoding/search", "GET"], ["geocoding/reverse", "POST"], ["cloud/flight-tracks", "POST"]]) {
    const handler = compile("../api/" + path + "/route.ts", env, {
      "../../../lib/terrainLocalPreview.ts": mode,
      "../../../lib/supabase/server.ts": { createServerSupabaseClient: forbidden },
    });
    const response = await handler[method](new Request("https://example.invalid/api/" + path + "?q=Bondues", { method }));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
  assert.throws(getSupabasePublicConfig, /Supabase désactivé/);
  assert.equal(forbidden.mock.callCount(), 0);
});

test("Démarrage invité sans session, favoris personnalisés locaux sans file de synchronisation", t => {
  const forbidden = t.mock.fn(() => { throw Error("Accès interdit"); });
  const values = new Map();
  globalThis.window = {
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    dispatchEvent() {},
  };
  globalThis.indexedDB = { open: forbidden };
  t.after(() => { delete globalThis.window; delete globalThis.indexedDB; });
  const { BalloonAuthProvider } = compile("../contexts/AuthContext.tsx", env, {
    "../lib/terrainLocalPreview.ts": mode,
    "../lib/auth/dataScopeRuntime.ts": scope,
    "../lib/supabase/client.ts": { createBrowserSupabaseClient: forbidden },
    "../lib/auth/session.ts": { restoreAuthSnapshot: forbidden },
  });
  renderToStaticMarkup(createElement(BalloonAuthProvider, null, "Prépa"));
  assert.equal(scope.getRuntimeDataScope(), "GUEST");
  const sites = favorites.addFavoriteLaunchSite([], { id: "local", name: "Champ privé", latitude: 50.1, longitude: 3.2 });
  assert.equal(favorites.saveFavoriteLaunchSites(sites), true);
  assert.deepEqual(favorites.loadFavoriteLaunchSites(), sites);
  assert.equal(values.has(scope.guestBusinessStorageKey(favorites.FAVORITE_LAUNCH_SITES_STORAGE_KEY)), true);
  assert.doesNotMatch(JSON.stringify([...values]), /__balloonPendingSync/);
  assert.equal(forbidden.mock.callCount(), 0);
});

test("Météo réutilise la recherche locale, Prépa et favoris affichent le mode local", () => {
  for (const component of ["FavoriteWeatherPlaceDialog", "WeatherFavoriteManager"]) {
    const source = read("../components/weather/" + component + ".tsx");
    assert.match(source, /<WeatherPlaceSearch/);
    assert.doesNotMatch(source, /geocoding\/search|fetch\(/);
  }
  const selector = read("../components/prepare/TerrainSelector.tsx");
  assert.equal(selector.match(/Recherche locale uniquement/g).length, 2);
  assert.doesNotMatch(selector, /searchPlace|Rechercher un autre lieu/);
});

test("Production et Preview ordinaire retirent la route pour tous les anciens clients", async t => {
  const forbidden = t.mock.fn(() => { throw Error("Transport interdit"); });
  t.mock.method(globalThis, "fetch", forbidden);
  const route = compile("../api/geocoding/search/route.ts", {}, {
    "../../../lib/terrainLocalPreview.ts": { TERRAIN_LOCAL_PREVIEW: false },
  });
  for (const query of ["q=Wasquehal", "intent=terrain&q=Wasquehal", "intent=terrain", "intent=weather&intent=Terrain&q=Bondues", ""]) {
    const response = await route.GET(new Request("https://example.invalid/api/geocoding/search?" + query));
    assert.equal(response.status, 410);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal((await response.json()).error.code, "GEOCODING_SEARCH_RETIRED");
  }
  assert.equal(forbidden.mock.callCount(), 0);
});


test("Un vol invité de trois secondes déclenche GeoNames et la reprise locale en Preview", async t => {
  const fix = { latitude: 50.67043, longitude: 3.13382 };
  const flight = { points: [{ ...fix, timestamp: 1000 }, { ...fix, timestamp: 4000 }] };
  const { createLocalitySearch, searchLocalities } = await import("./geoNames.ts");
  const lookup = createLocalitySearch(() => ({ read: async () => undefined, write: async () => {} }),
    async url => {
      assert.ok(url.startsWith("/terrains/geonames/"));
      return new Response(readFileSync(new URL("../../public" + url, import.meta.url)));
    });
  t.mock.method(searchLocalities, "nearest", lookup.nearest);
  const result = await resolveRecordedFlightLocations(flight);
  assert.equal(result.startLocationLabel, "Proximité de Wasquehal");
  assert.equal(result.endLocationLabel, "Proximité de Wasquehal");
  assert.deepEqual(result.points, flight.points);
  assert.match(read("../layout.tsx"), /<FlightLocationRetry \/>[\s\S]*!TERRAIN_LOCAL_PREVIEW.*CloudSyncRuntime/);
});
