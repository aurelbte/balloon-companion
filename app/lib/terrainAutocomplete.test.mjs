import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { indexTerrains, searchTerrains, mergeTerrainResults, normalizeTerrain } from "./terrainSearch.ts";
import { terrainCatalogManifest as manifest } from "./terrainCatalogManifest.ts";
import { createTerrainCatalogLoader } from "./terrainCatalog.ts";
import { createPlaceSearch } from "./terrainGeocoding.ts";
import { addFavoriteLaunchSite, updateFavoriteLaunchSite, removeFavoriteLaunchSite, loadFavoriteLaunchSites,
  FAVORITE_LAUNCH_SITES_STORAGE_KEY } from "./favoriteLaunchSites.ts";
import { setRuntimeAuthSnapshot, scopedBusinessStorageKey } from "./auth/dataScopeRuntime.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../prepare/page.tsx");
const selector = read("../components/prepare/TerrainSelector.tsx");
const bytes = readFileSync(new URL("../../public/terrains/" + manifest.sha256 + ".json", import.meta.url));
const sha = data => createHash("sha256").update(data).digest("hex");
const rows = JSON.parse(bytes);
const index = indexTerrains(rows);
const hit = query => searchTerrains(query, [], index)[0]?.point;

test("Prépa et gestion partagent la recherche locale, le réseau de lieux exige une action explicite", () => {
  assert.doesNotMatch(page + selector, /\/api\/geocoding\/search/);
  assert.match(selector, /useTerrainSearch\(query, favoriteTerrains\)/);
  assert.match(selector, /onClick=\{\(\) => void searchPlace\(\)\}/);
  assert.match(selector, /OpenStreetMap contributors/);
  assert.match(selector, /suggestions\.map/);
  assert.match(selector, /aria-label="Utiliser ma position"/);
  assert.match(selector, /terrain-search-feedback/);
  assert.match(page, /DATA_SCOPE_CHANGED_EVENT/);
  assert.match(page, /key=\{terrainScope\}/);
});

test("export réel, empreinte, couverture, codes distincts et provenance SIA", () => {
  assert.equal(sha(bytes), manifest.sha256);
  assert.equal(bytes.length, manifest.bytes);
  assert.equal(rows.length, 7446);
  assert.equal(new Set(rows.map(r => r[7])).size, 48);
  assert.equal(rows.filter(r => r[7] === "MA").length, 36);
  assert.equal(rows.filter(r => r[6] === "small_airport").length, 6425);
  assert.equal(rows.filter(r => r[6] === "balloonport").length, 7);
  assert.ok(rows.every(r => !r[6].includes("closed")));
  assert.equal(rows.find(r => r[1] === "LFQO")[2], "");
  assert.match(manifest.siaLfqO, /AD-2\.LFQO\.pdf$/);
  const local = rows.find(r => r[1].length === 4 && !r[2] && !r[14]);
  assert.equal(hit(local[1]).icaoCode, undefined);
  for (const bad of [[rows[0], rows[0]], [[...rows[0].slice(0,6), "closed", ...rows[0].slice(7)]],
    [[...rows[0].slice(0,10), 95, ...rows[0].slice(11)]]]) assert.throws(() => indexTerrains(bad));
});

test("recherche par codes, noms, villes, accents et ligatures", () => {
  for (const [icao, queries] of [
    ["LFQO", ["LFQO", "lfqo", "Bondues", "Bóndues", "Marcq", "Marcq-en-Barœul", "Marcq-en-Baroeul", "Marcq  en Barœul"]],
    ["LFQQ", ["LFQQ", "Lesquin", "Lille-Lesquin"]],
    ["GMMX", ["GMMX", "Marrakech", "Marrakesh", "Marrakéch", "Marrakech-Ménara"]],
  ]) for (const query of queries) assert.equal(hit(query)?.icaoCode, icao, query);
  assert.equal(normalizeTerrain(" École—CŒUR "), "ecole coeur");
  assert.deepEqual(searchTerrains("Marcq", [], index), searchTerrains("Marcq", [], index));
});

test("favoris immédiats, coordonnées personnalisées, déplacement et suppression par identité", () => {
  const point = hit("LFQO");
  const [a] = addFavoriteLaunchSite([], point, "2026-01-01", "Pré privé");
  const b = { ...a, id: "b", latitude: a.latitude + 0.00001 };
  const favorites = [a, b];
  const before = structuredClone(favorites);
  assert.equal(searchTerrains("pre prive", favorites).length, 2);
  assert.equal(searchTerrains("LFQO", favorites, index).length, 2);
  assert.deepEqual(removeFavoriteLaunchSite(favorites, b), [a]);
  const moved = updateFavoriteLaunchSite(favorites, a.id, { ...a, latitude: 50.7, icaoCode: undefined }).favorites[0];
  assert.equal(moved.icaoCode, undefined);
  assert.equal(moved.sourceId, undefined);
  assert.equal(moved.id, a.id);
  const airport = hit("LFQQ");
  const reassigned = updateFavoriteLaunchSite(favorites, a.id, {
    ...airport, association: { sourceId: airport.id, icaoCode: airport.icaoCode },
  }).favorites[0];
  assert.equal(reassigned.icaoCode, "LFQQ");
  assert.deepEqual(favorites, before);
  const renamed = updateFavoriteLaunchSite(favorites, a.id, { ...a, name: "Mon pré" }).favorites[0];
  assert.equal(renamed.icaoCode, "LFQO");
  const merged = mergeTerrainResults(searchTerrains("LFQO", favorites, index), [point, point]);
  assert.equal(merged.length, 2);
});

test("anciennes données et changement de compte : aucun mélange des favoris", t => {
  const values = new Map();
  globalThis.window = { localStorage: { getItem: key => values.get(key) ?? null } };
  t.after(() => { delete globalThis.window; setRuntimeAuthSnapshot({ state: "UNKNOWN", user: null }); });
  const switchTo = id => setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: { id } });
  const legacy = { id: "old", name: "Champ", latitude: 50, longitude: 3, addedAt: "2020-01-01" };
  values.set(scopedBusinessStorageKey("USER:A", FAVORITE_LAUNCH_SITES_STORAGE_KEY),
    JSON.stringify({ version: 1, favorites: [legacy, { ...legacy, id: "other", name: "Champ voisin" }] }));
  switchTo("A");
  assert.equal(searchTerrains("Champ", loadFavoriteLaunchSites()).length, 2);
  switchTo("B");
  assert.deepEqual(loadFavoriteLaunchSites(), []);
  switchTo("A");
  assert.equal(loadFavoriteLaunchSites()[0].id, "old");
});

function fakeCache(saved) {
  return { saved, writes: 0, async read() { return this.saved; },
    async write(value) { this.saved = value; this.writes++; } };
}

test("un seul téléchargement concurrent puis relecture hors ligne, sans accès réseau", async () => {
  const cache = fakeCache();
  let requests = 0;
  const load = createTerrainCatalogLoader(cache, async url => {
    requests++;
    assert.equal(url, "/terrains/" + manifest.sha256 + ".json");
    return new Response(bytes);
  });
  assert.equal(requests, 0);
  const a = load(), b = load();
  assert.equal(a, b);
  assert.equal((await a).index.entries.length, 7446);
  assert.equal(requests, 1);
  assert.equal(cache.writes, 1);
  const offline = await createTerrainCatalogLoader(cache, () => assert.fail("network"))();
  assert.equal(searchTerrains("Marcq", [], offline.index)[0].point.icaoCode, "LFQO");
});

test("catalogue absent, corrompu ou hors ligne : aucune écriture invalide, repli vérifié", async () => {
  const old = Buffer.from(JSON.stringify(rows.slice(0, 3)));
  const previous = { sha256: sha(old), bytes: Uint8Array.from(old).buffer };
  for (const response of [() => new Response("broken"), () => new Response(null, { status: 404 }), () => { throw Error("offline"); }]) {
    const cache = fakeCache(previous);
    assert.equal((await createTerrainCatalogLoader(cache, response)()).source, "previous");
    assert.equal(cache.writes, 0);
    assert.equal(cache.saved, previous);
    const empty = fakeCache();
    await assert.rejects(createTerrainCatalogLoader(empty, response)());
    assert.equal(empty.writes, 0);
  }
  const invalid = fakeCache({ sha256: manifest.sha256, bytes: previous.bytes });
  await assert.rejects(createTerrainCatalogLoader(invalid, () => { throw Error("offline"); })());
  assert.equal(invalid.writes, 0);
  const quota = fakeCache();
  quota.write = async () => { throw Error("quota"); };
  assert.equal((await createTerrainCatalogLoader(quota, () => new Response(bytes))()).source, "memory");
});

test("géocodage explicite : cache borné, annulation et refus des réponses tardives", async () => {
  let calls = 0, release;
  const search = createPlaceSearch(async url => {
    calls++;
    assert.match(url, /intent=terrain/);
    if (calls === 1) return new Promise(resolve => { release = resolve; });
    return Response.json({ results: [hit("LFQO")] });
  });
  assert.equal(calls, 0);
  const late = search.search("Marcq");
  const current = await search.search("Bondues");
  release(Response.json({ results: [] }));
  await assert.rejects(late, { name: "AbortError" });
  assert.deepEqual(await search.search("Bóndues"), current);
  assert.equal(calls, 2);
  for (let i = 0; i < 32; i++) await search.search("Ville " + i);
  await search.search("Bondues");
  assert.equal(calls, 35);
  const rate = createPlaceSearch(async () => new Response(null, { status: 429 }));
  await assert.rejects(rate.search("LFQO"), /RATE_LIMITED/);
  assert.equal(searchTerrains("LFQO", [], index)[0].point.icaoCode, "LFQO");
});
