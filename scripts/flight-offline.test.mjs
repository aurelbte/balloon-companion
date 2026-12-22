import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createContext, runInContext } from "node:vm";
import { createHash, webcrypto } from "node:crypto";
import appManifest from "../app/manifest.ts";
import { buildFlightOffline, staticReferences } from "./build-flight-offline.mjs";

async function fixture(t, { vercel = false, immutable = false, vercelEnv = "production" } = {}) {
  const root = await mkdtemp(resolve(tmpdir(), "flight-offline-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = {
    ".next/BUILD_ID": "build-A",
    ".next/prerender-manifest.json": JSON.stringify({ routes: { "/flight": { initialRevalidateSeconds: false }, "/flight/complete": { initialRevalidateSeconds: false } } }),
    ".next/server/app/flight.html": '<html><link href="/_next/static/chunks/style.css" rel="stylesheet"><script src="/_next/static/chunks/flight.js"></script>Static shell</html>',
    ".next/server/app/flight/complete.html": '<html><script src="/_next/static/chunks/complete.js"></script>Completion shell</html>',
    ".next/static/chunks/complete.js": 'console.log("completion dependency");',
    ".next/static/chunks/flight.js": 'load("static/chunks/lazy.js");',
    ".next/static/chunks/lazy.js": 'console.log("flight dependency");',
    ".next/static/chunks/style.css": '@font-face { src: url(../media/font.woff2); }',
    ".next/static/media/font.woff2": "font-bytes",
    ".next/static/chunks/journal-unrelated.js": "not flight",
    "public/geo/zone-vol-bourrous.geojson": await readFile(new URL("../public/geo/zone-vol-bourrous.geojson", import.meta.url), "utf8"),
  };
  if (immutable) {
    for (const [name, content] of Object.entries(files)) {
      if (name.startsWith(".next/static/")) {
        delete files[name];
        files[name.replace(".next/static/", ".next/static/immutable/")] = content.replaceAll("static/chunks/", "static/immutable/chunks/");
      } else if (name.endsWith(".html")) {
        files[name] = content.replaceAll("/_next/static/", "/_next/static/immutable/");
      }
    }
  }
  const deployed = ".next/output/static";
  if (vercel) {
    files[".next/output/config.json"] = JSON.stringify({ version: 3 });
    for (const route of ["flight", "flight/complete"]) {
      const stem = `.next/output/functions/${route}`;
      files[stem + ".prerender-config.json"] = JSON.stringify({
        expiration: false,
        fallback: route.split("/").at(-1) + ".prerender-fallback.html",
      });
      files[stem + ".prerender-fallback.html"] = files[`.next/server/app/${route}.html`];
      delete files[`.next/server/app/${route}.html`];
    }
    for (const name of Object.keys(files).filter(name => name.startsWith(".next/static/"))) {
      files[`${deployed}/_next/${name.slice(".next/".length)}`] = files[name];
      delete files[name];
    }
    files[`${deployed}/geo/zone-vol-bourrous.geojson`] = files["public/geo/zone-vol-bourrous.geojson"];
    files[`${deployed}/flight-sw.js`] = "// Previous worker copied by onBuildComplete";
  }
  for (const [name, content] of Object.entries(files)) {
    await mkdir(resolve(root, name, ".."), { recursive: true });
    await writeFile(resolve(root, name), content);
  }
  const manifest = await buildFlightOffline(root, { vercelEnv });
  const resources = new Map();
  for (const item of [...manifest.assets, manifest.shell, manifest.completionShell]) {
    const path = vercel ? deployed + item.url : item.url.startsWith("/_next/") ? ".next/" + item.url.slice(7) : "public/" + item.url.slice(1);
    resources.set(item.url, await readFile(resolve(root, path)));
  }
  return { root, manifest, resources, worker: await readFile(resolve(root, vercel ? deployed : "public", "flight-sw.js"), "utf8") };
}

function workerHarness(worker, resources, cachesData = new Map(), scope = "/", respond) {
  const events = new Map(), fetched = [];
  const caches = {
    async open(name) {
      if (!cachesData.has(name)) cachesData.set(name, new Map());
      const data = cachesData.get(name);
      return { match: async key => data.get(key)?.clone(), put: async (key, value) => { data.set(key, value.clone()); }, delete: async key => data.delete(key) };
    },
    keys: async () => [...cachesData.keys()],
    delete: async name => cachesData.delete(name),
  };
  let offline = false;
  const self = { registration: { scope: "https://balloon.test" + scope }, location: { origin: "https://balloon.test" }, addEventListener: (event, handler) => events.set(event, handler), skipWaiting() { assert.fail("Must not force activation"); }, clients: { claim() { assert.fail("Must not switch an open document"); } } };
  runInContext(worker, createContext({ self, caches, crypto: webcrypto, Response, URL, Uint8Array, Set, fetch: async (url, options) => {
    fetched.push({ url, options });
    if (offline) throw new Error("offline");
    if (respond) {
      const response = await respond(url, options);
      if (response) return response;
    }
    const bytes = resources.get(typeof url === "string" ? url : new URL(url.url).pathname);
    return new Response(bytes ?? "missing", { status: bytes ? 200 : 404 });
  } }));
  return {
    fetched, cachesData, offline: () => { offline = true; },
    async lifecycle(type) { let promise; events.get(type)({ waitUntil: value => { promise = value; } }); await promise; },
    request(path, { mode = "navigate", method = "GET", headers = {} } = {}) {
      let promise;
      events.get("fetch")({ request: { url: new URL(path, self.location.origin).href, mode, method, headers: new Headers(headers) }, respondWith: value => { promise = value; } });
      return promise;
    },
  };
}

test("build : deux shells statiques + fermeture des dépendances JS/CSS/polices, sans autres routes", async t => {
  const { root, manifest } = await fixture(t);
  assert.deepEqual(manifest.assets.map(({ url }) => url), ["/_next/static/chunks/complete.js", "/_next/static/chunks/flight.js", "/_next/static/chunks/lazy.js", "/_next/static/chunks/style.css", "/_next/static/media/font.woff2", "/geo/zone-vol-bourrous.geojson"]);
  const before = manifest.version;
  await writeFile(resolve(root, ".next/static/chunks/lazy.js"), "new build content");
  assert.notEqual((await buildFlightOffline(root)).version, before);
  await writeFile(resolve(root, ".next/prerender-manifest.json"), '{"routes":{}}');
  await assert.rejects(buildFlightOffline(root), /static build-time page/);
  assert.deepEqual(staticReferences('url(https://tiles.test/tile.png) url(data:image/png;base64,abc)', '/_next/static/chunks/style.css'), []);
});

test("premier chargement connecté : /flight se recharge ensuite hors ligne avec toutes ses dépendances", async t => {
  const { worker, resources, manifest } = await fixture(t);
  const h = workerHarness(worker, resources);
  await h.lifecycle("install"); await h.lifecycle("activate"); h.offline();
  const response = await h.request("/flight?view=map");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.match(await response.text(), /Static shell/);
  for (const asset of manifest.assets) {
    assert.equal((await h.request(asset.url, { mode: "cors" })).status, 200);
  }
  assert.equal(h.fetched.length, manifest.assets.length + 2);
  assert.ok(h.fetched.every(({ options }) => options.credentials === "omit" && options.redirect === "error"));
});

test("sortie Vercel après onBuildComplete : les deux shells déployés démarrent hors ligne", async t => {
  const { root, worker, resources } = await fixture(t, { vercel: true });
  assert.equal(worker, await readFile(resolve(root, "public/flight-sw.js"), "utf8"));
  const h = workerHarness(worker, resources);
  await h.lifecycle("install"); await h.lifecycle("activate"); h.offline();
  assert.match(await (await h.request("/flight")).text(), /Static shell/);
  assert.match(await (await h.request("/flight/complete")).text(), /Completion shell/);

  const stem = resolve(root, ".next/output/functions/flight/complete");
  await rm(stem + ".prerender-fallback.html");
  await assert.rejects(buildFlightOffline(root), { code: "ENOENT", path: stem + ".prerender-fallback.html" });
  await writeFile(stem + ".prerender-config.json", JSON.stringify({ expiration: 60, fallback: "complete.prerender-fallback.html" }));
  await assert.rejects(buildFlightOffline(root), /requires a static HTML fallback/);
});

test("Vercel avec assets immuables : précache les scripts, chunks différés, CSS et polices", async t => {
  const { worker, resources, manifest } = await fixture(t, { vercel: true, immutable: true });
  const prefix = "/_next/static/immutable/";
  const paths = ["chunks/complete.js", "chunks/flight.js", "chunks/lazy.js", "chunks/style.css", "media/font.woff2"];
  assert.deepEqual(manifest.assets.map(({ url }) => url), [...paths.map(path => prefix + path), "/geo/zone-vol-bourrous.geojson"]);

  const h = workerHarness(worker, resources);
  await h.lifecycle("install"); await h.lifecycle("activate"); h.offline();
  assert.match(await (await h.request("/flight")).text(), /Static shell/);
  assert.match(await (await h.request("/flight/complete")).text(), /Completion shell/);
  for (const path of paths) assert.equal((await h.request(prefix + path, { mode: "cors" })).status, 200);
});

test("Preview protégée : authentifie uniquement les objets statiques locaux et redémarre hors ligne", async t => {
  const { root, manifest, worker, resources } = await fixture(t, { vercel: true, immutable: true, vercelEnv: "preview" });
  assert.equal(manifest.preview, true);
  const production = await buildFlightOffline(root, { vercelEnv: "production" });
  assert.equal(production.preview, false);
  assert.notEqual(manifest.version, production.version);

  const externalUrl = "https://external.test/static.js";
  const externalBody = Buffer.from("external static resource");
  const externalAsset = { url: externalUrl, sha256: createHash("sha256").update(externalBody).digest("hex") };
  const manifestLine = `const FLIGHT_OFFLINE = ${JSON.stringify(manifest)};`;
  assert.ok(worker.includes(manifestLine));
  const workerWithExternal = worker.replace(manifestLine, `const FLIGHT_OFFLINE = ${JSON.stringify({
    ...manifest, assets: [...manifest.assets, externalAsset],
  })};`);
  resources.set(externalUrl, externalBody);
  const h = workerHarness(workerWithExternal, resources, new Map(), "/", (url, options) => {
    const expected = new URL(url, "https://balloon.test").origin === "https://balloon.test" ? "same-origin" : "omit";
    assert.equal(options.credentials, expected);
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
  });
  await h.lifecycle("install");
  await h.lifecycle("activate");
  h.offline();
  assert.match(await (await h.request("/flight")).text(), /Static shell/);
  assert.match(await (await h.request("/flight/complete")).text(), /Completion shell/);
  assert.equal(h.request("/auth/callback"), undefined);
  assert.equal(h.request(externalUrl, { mode: "cors" }), undefined);
});

test("Preview et Production : refus des redirections SSO et HTML d'authentification", async t => {
  for (const vercelEnv of ["preview", "production"]) {
    const { worker, resources, manifest } = await fixture(t, { vercel: true, vercelEnv });
    const expectedCredentials = vercelEnv === "preview" ? "same-origin" : "omit";
    for (const makeResponse of [
      () => new Response(null, { status: 302, headers: { Location: "https://vercel.com/sso-api" } }),
      () => new Response("<html>Vercel Authentication</html>", { status: 200 }),
    ]) {
      const existing = new Map([["balloon-flight-entry-root-old", new Map()]]);
      const h = workerHarness(worker, resources, existing, "/", (url, options) => {
        assert.equal(options.credentials, expectedCredentials);
        assert.equal(options.redirect, "error");
        if (url === manifest.shell.url) return makeResponse();
      });
      await assert.rejects(h.lifecycle("install"), /Offline artifact/);
      assert.deepEqual([...existing.keys()], ["balloon-flight-entry-root-old"]);
    }
  }
});

test("aucune interception ni cache des données auth/API/RSC, météo, tuiles ou autres pages", async t => {
  const { worker, resources } = await fixture(t);
  const h = workerHarness(worker, resources); await h.lifecycle("install");
  for (const path of ["/journal", "/api/weather", "/auth/callback", "https://tile.openstreetmap.org/0/0/0.png", "/flight?_rsc=abc", "/flight/complete?_rsc=abc", "/flight/complete/ascension"]) {
    assert.equal(h.request(path), undefined);
  }
  assert.equal(h.request("/flight", { mode: "cors", headers: { RSC: "1" } }), undefined);
  assert.equal(h.request("/flight", { method: "POST" }), undefined);
  assert.equal(h.request("/flight", { mode: "cors" }), undefined);
});

test("installation incomplète ou fichier d'un autre build : rejet atomique, ancien cache conservé", async t => {
  const { worker, resources, manifest } = await fixture(t);
  for (const replacement of [undefined, Buffer.from("different build")]) {
    const broken = new Map(resources);
    if (replacement) broken.set(manifest.assets[0].url, replacement); else broken.delete(manifest.assets[0].url);
    const old = new Map([["balloon-flight-entry-root-old", new Map()], ["weather-cache", new Map()]]);
    const h = workerHarness(worker, broken, old);
    await assert.rejects(h.lifecycle("install"));
    assert.deepEqual([...old.keys()], ["balloon-flight-entry-root-old", "weather-cache"]);
  }
});

test("activation sans prise de contrôle forcée ; nettoyage limité aux anciens shells", async t => {
  const { worker, resources, manifest } = await fixture(t);
  const cachesData = new Map([["balloon-flight-entry-root-old", new Map()], ["weather-cache", new Map()]]);
  const h = workerHarness(worker, resources, cachesData);
  await h.lifecycle("install");
  assert.ok(cachesData.has("balloon-flight-entry-root-old"));
  await h.lifecycle("activate");
  assert.deepEqual([...cachesData.keys()].sort(), ["balloon-flight-entry-root-" + manifest.version, "weather-cache"].sort());
});

test("asset manquant après installation : pas de remplacement par le nouveau déploiement", async t => {
  const { worker, resources, manifest } = await fixture(t);
  const h = workerHarness(worker, resources); await h.lifecycle("install");
  h.cachesData.get("balloon-flight-entry-root-" + manifest.version).delete(manifest.assets[0].url);
  const before = h.fetched.length;
  assert.equal((await h.request(manifest.assets[0].url, { mode: "cors" })).status, 503);
  assert.equal(h.fetched.length, before);
});


test("icône PWA : start_url / ouvre le Cockpit en ligne sans le mettre en cache", async t => {
  assert.equal(appManifest().start_url, "/");
  const registration = await readFile(new URL("../app/components/FlightOfflineRegistration.tsx", import.meta.url), "utf8");
  assert.match(registration, /scope: "\/"/);
  const { worker, resources } = await fixture(t);
  resources.set("/", Buffer.from("Personalized online cockpit"));
  const h = workerHarness(worker, resources);
  await h.lifecycle("install"); await h.lifecycle("activate");
  const response = await h.request(appManifest().start_url);
  assert.equal(await response.text(), "Personalized online cockpit");
  assert.equal(h.fetched.at(-1).options.cache, "no-store");
  for (const cache of h.cachesData.values()) assert.equal(cache.has("/"), false);
});

test("icône PWA hors ligne : / redirige vers /flight puis sert la page déjà précachée", async t => {
  const { worker, resources } = await fixture(t);
  const h = workerHarness(worker, resources);
  await h.lifecycle("install"); await h.lifecycle("activate"); h.offline();
  const launch = await h.request(appManifest().start_url);
  assert.equal(launch.status, 302);
  assert.equal(launch.headers.get("cache-control"), "no-store");
  assert.equal(launch.headers.get("location"), "https://balloon.test/flight");
  const flight = await h.request(launch.headers.get("location"));
  assert.equal(flight.status, 200);
  assert.match(await flight.text(), /Static shell/);
});

test("migration de scope : le worker racine et l'ancien worker /flight ne suppriment pas leurs caches respectifs", async t => {
  const { worker, resources } = await fixture(t);
  const cachesData = new Map([["balloon-flight-shell-original", new Map()]]);
  const root = workerHarness(worker, resources, cachesData);
  await root.lifecycle("install"); await root.lifecycle("activate");
  const rootCache = [...cachesData.keys()].find(name => name.startsWith("balloon-flight-entry-root-"));
  const legacy = workerHarness(worker, resources, cachesData, "/flight");
  await legacy.lifecycle("install"); await legacy.lifecycle("activate");
  await root.lifecycle("activate");
  assert.ok(cachesData.has(rootCache));
  assert.ok(cachesData.has("balloon-flight-shell-original"));
  assert.ok([...cachesData.keys()].some(name => name.startsWith("balloon-flight-entry-legacy-")));
  root.offline(); legacy.offline();
  assert.equal((await root.request("/flight")).status, 200);
  assert.equal((await legacy.request("/flight")).status, 200);
});


test("fin hors ligne : navigation HTML avec flightId, toutes dépendances de finalisation disponibles", async t => {
  const { worker, resources, manifest } = await fixture(t);
  const h = workerHarness(worker, resources);
  await h.lifecycle("install"); await h.lifecycle("activate");
  assert.equal((await h.request("/flight")).status, 200);
  h.offline();
  const before = h.fetched.length;
  for (const path of ["/flight/complete?flightId=local-flight", "/flight/complete/?flightId=local-flight"]) {
    const response = await h.request(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/html/);
    assert.match(await response.text(), /Completion shell/);
  }
  for (const asset of manifest.assets) assert.equal((await h.request(asset.url, { mode: "cors" })).status, 200);
  assert.equal((await h.request("/flight")).status, 200); // reprise/récupération après fermeture
  assert.equal(h.fetched.length, before);
});

test("shell de finalisation manquant ou modifié : installation entière refusée, ancien build conservé", async t => {
  const { worker, resources, manifest, root } = await fixture(t);
  for (const brokenShell of [null, Buffer.from("another completion build")]) {
    const broken = new Map(resources);
    if (brokenShell) broken.set(manifest.completionShell.url, brokenShell); else broken.delete(manifest.completionShell.url);
    const old = new Map([["balloon-flight-entry-root-old", new Map()]]);
    await assert.rejects(workerHarness(worker, broken, old).lifecycle("install"));
    assert.deepEqual([...old.keys()], ["balloon-flight-entry-root-old"]);
  }
  await writeFile(resolve(root, ".next/prerender-manifest.json"), JSON.stringify({ routes: { "/flight": { initialRevalidateSeconds: false }, "/flight/complete": { initialRevalidateSeconds: 60 } } }));
  await assert.rejects(buildFlightOffline(root), /Offline \/flight\/complete requires a static/);
});

test('Bourrous est préchargé avant consultation et disponible hors ligne avec son empreinte de build', async t => {
  const { root, manifest, resources, worker } = await fixture(t);
  const url = '/geo/zone-vol-bourrous.geojson';
  const h = workerHarness(worker, resources);
  await h.lifecycle('install'); await h.lifecycle('activate'); h.offline();
  const response = await h.request(url, { mode: 'cors' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), JSON.parse(resources.get(url).toString()));
  assert.ok(h.fetched.some(item => item.url === url));
  await writeFile(resolve(root, 'public/geo/zone-vol-bourrous.geojson'), resources.get(url).toString() + '\n');
  assert.notEqual((await buildFlightOffline(root)).version, manifest.version);
  const corrupt = new Map(resources); corrupt.set(url, Buffer.from('{}'));
  const broken = workerHarness(worker, corrupt);
  await assert.rejects(broken.lifecycle('install'), /different build/);
  assert.equal(broken.cachesData.size, 0);
});
