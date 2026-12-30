import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { createLocalitySearch, namePartition } from "./geoNames.ts";
import { geoNamesFiles, geoNamesCount } from "./geoNamesManifest.ts";
import { indexTerrains, normalizeTerrain, searchTerrains, mergeTerrainResults } from "./terrainSearch.ts";
import { terrainCatalogManifest } from "./terrainCatalogManifest.ts";
import { addFavoriteLaunchSite } from "./favoriteLaunchSites.ts";

const read = path => readFileSync(new URL("../../public" + path, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const airports = indexTerrains(JSON.parse(read("/terrains/" + terrainCatalogManifest.sha256 + ".json")));
const disk = (records = new Map()) => key => ({
  async read() { return records.get(key); },
  async write(snapshot) { records.set(key, snapshot); },
});
const fetchFile = async path => new Response(read(path));

test("Tous les fichiers GeoNames correspondent au manifeste et les noms pointent vers leur région", () => {
  const regions = new Map();
  const names = new Set();
  const entries = Object.entries(geoNamesFiles);
  assert.equal(readdirSync(new URL("../../public/terrains/geonames", import.meta.url)).length, entries.length);
  for (const [part, [hash, size, count]] of entries) {
    const bytes = read("/terrains/geonames/" + hash + ".json");
    assert.equal(bytes.length, size);
    assert.equal(sha(bytes), hash);
    const [key, rows] = JSON.parse(bytes);
    assert.equal(key, part);
    assert.equal(rows.length, count);
    if (!part.startsWith("n")) {
      for (const [id, name] of rows) {
        assert.ok(!regions.has(id));
        regions.set(id, part + ":" + name);
      }
    }
  }
  for (const [part, [hash]] of entries.filter(([key]) => key.startsWith("n"))) {
    const [, rows] = JSON.parse(read("/terrains/geonames/" + hash + ".json"));
    for (const [id, name, area, , , terms] of rows) {
      assert.equal(regions.get(id), area + ":" + name);
      for (const term of terms) assert.equal(namePartition(term), part);
      names.add(id);
    }
  }
  assert.equal(regions.size, geoNamesCount);
  assert.ok(names.size > 220000);
});

test("Localités, homonymes, accents et alias internationaux sans OACI", async () => {
  const search = createLocalitySearch(disk(), fetchFile);
  for (const [query, id] of [
    ["Wasquehal", 2967438], ["Croix", 3022376], ["Lille", 2998324], ["Bondues", 3031817],
    ["Boeschepe", 3032146], ["Marrakech", 2542997], ["Marrakéch", 2542997], ["Marrakesh", 2542997],
    ["Rijsel", 2998324], ["Londres", 2643743], ["Bruxelles", 2800866], ["Cologne", 2886242],
    ["Köln", 2886242], ["Séville", 2510911], ["Berlin", 2950159], ["Marcq-en-Barœul", 2995908],
    ["Marcq-en-Baroeul", 2995908], ["Rochefourchat", 2983260], ["Villers-sous-Ailly", 2968343],
  ]) {
    const { results, incomplete } = await search(query);
    assert.equal(incomplete, false, query);
    assert.equal(results[0]?.point.id, "geonames:" + id, query);
    assert.equal(results[0].point.icaoCode, undefined);
  }
  const { results } = await search("Croix");
  assert.equal(results.length, 3);
  assert.equal(new Set(results.map(r => r.locality)).size, 3);
  assert.ok(results.some(r => r.locality.endsWith("BE")));
  assert.equal((await search("l")).results.length, 0);
});

test("Lille privilégie LFQQ puis LFQO, les codes OACI restent prioritaires et les favoris distincts", async () => {
  const search = createLocalitySearch(disk(), fetchFile);
  const localities = (await search("Lille")).results;
  const [favorite] = addFavoriteLaunchSite([], { ...localities[0].point, latitude: 50.6299 }, undefined, "Lille privé");
  const favorites = [favorite, { ...favorite, id: "another" }];
  const preserved = structuredClone(favorites);
  const results = mergeTerrainResults(searchTerrains("Lille", favorites, airports, localities), []);
  assert.deepEqual(results.slice(0, 2).map(r => r.kind), ["Favori", "Favori"]);
  assert.deepEqual(results.slice(2, 4).map(r => r.point.icaoCode), ["LFQQ", "LFQO"]);
  assert.equal(results.at(-1).kind, "Localité");
  assert.deepEqual(favorites, preserved);
  for (const code of ["LFQO", "LFQQ", "GMMX"]) {
    const namesake = { ...favorite, name: code };
    const first = searchTerrains(code.toLowerCase(), [namesake], airports)[0];
    assert.equal(first.point.icaoCode, code);
  }
});

test("Chargement concurrent unique, puis relecture hors ligne après recréation du chargeur", async () => {
  const storage = disk();
  let requests = 0;
  const search = createLocalitySearch(storage, async url => { requests++; return fetchFile(url); });
  const results = await Promise.all([search("Wasquehal"), search("wasquehal"), search("Wasquehal")]);
  assert.equal(requests, 2);
  assert.deepEqual(results[0], results[1]);
  const offline = createLocalitySearch(storage, async () => { throw Error("offline"); });
  assert.deepEqual(await offline("Wasquehal"), results[0]);
  await assert.rejects(offline("Lille"), /offline/);
});

test("Réponse tardive ignorée et aucun chargement régional pour une requête obsolète", async () => {
  let active = true;
  let release;
  const delay = new Promise(resolve => { release = resolve; });
  const requests = [];
  const search = createLocalitySearch(disk(), async path => {
    requests.push(path);
    if (requests.length === 1) await delay;
    return fetchFile(path);
  });
  const old = search("Wasquehal", () => active);
  active = false;
  const latest = search("Marrakech");
  release();
  assert.deepEqual((await old).results, []);
  assert.equal((await latest).results[0].point.id, "geonames:2542997");
  assert.equal(requests.length, 3);
});

test("Corruption et indisponibilité préservent la dernière version validée, puis récupération", async () => {
  const key = namePartition(normalizeTerrain("Wasquehal"));
  const [hash] = geoNamesFiles[key];
  const bytes = read("/terrains/geonames/" + hash + ".json");
  const [part, rows] = JSON.parse(bytes);
  const old = Buffer.from(JSON.stringify([part, rows.filter(r => r[0] === 2967438)]));
  const previous = { sha256: sha(old), bytes: Uint8Array.from(old).buffer };
  const records = new Map([["geonames:" + key, previous]]);
  const storage = disk(records);
  let broken = true;
  const search = createLocalitySearch(storage, async path => {
    if (broken && path.includes(hash)) {
      const bad = Buffer.from(bytes);
      bad[10] ^= 1;
      return new Response(bad);
    }
    return fetchFile(path);
  });
  const fallback = await search("Wasquehal");
  assert.equal(fallback.previous, true);
  assert.equal(fallback.results[0].point.id, "geonames:2967438");
  assert.equal(records.get("geonames:" + key), previous);
  broken = false;
  assert.equal((await search("Wasquehal")).previous, false);
  assert.equal(records.get("geonames:" + key).sha256, hash);
  const corrupt = createLocalitySearch(disk(), async () => new Response("broken"));
  await assert.rejects(corrupt("Wasquehal"), /SIZE_MISMATCH/);
});

test("Sans IndexedDB, stockage saturé et absence de réseau", async () => {
  const unavailable = () => ({ async read() { throw Error("blocked"); }, async write() { throw Error("quota"); } });
  const search = createLocalitySearch(unavailable, fetchFile);
  assert.equal((await search("Lille")).memory, true);
  const offline = createLocalitySearch(unavailable, async () => { throw Error("offline"); });
  await assert.rejects(offline("Lille"), /offline/);
});


test("Les recherches consultées restent disponibles hors ligne après éviction de la mémoire", async () => {
  const records = new Map();
  const storage = disk(records);
  const online = createLocalitySearch(storage, fetchFile);
  const queries = ["Wasquehal", "Lille", "Croix", "Marrakech", "Londres"];
  const expected = [];
  for (const query of queries) expected.push(await online(query));
  const offline = createLocalitySearch(storage, async () => { throw Error("offline"); });
  for (const [i, query] of queries.entries()) assert.deepEqual(await offline(query), expected[i]);
  records.delete("geonames:FR.32");
  const partial = createLocalitySearch(storage, async () => { throw Error("offline"); });
  const result = await partial("Lille");
  assert.equal(result.incomplete, true);
  assert.deepEqual(result.results, expected[1].results.filter(item => item.point.id !== "geonames:2998324"));
});

test("Attributions dans Plus, icônes et sous-titres partagés sans répétition des groupes", () => {
  const selector = readFileSync(new URL("../components/prepare/TerrainSelector.tsx", import.meta.url), "utf8");
  const more = readFileSync(new URL("../more/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(selector, /OurAirports|GeoNames|\[kind, point.icaoCode/);
  assert.match(selector, /<Star[\s\S]*<Plane[\s\S]*<MapPin/);
  assert.match(selector, /overflow-wrap:anywhere/);
  assert.match(more, /Sources de données et licences/);
  assert.match(more, /href="\/more\/sources"/);
  const sources = readFileSync(new URL("../more/sources/page.tsx", import.meta.url), "utf8");
  assert.match(sources, /href="\/more"/);
  assert.match(sources, /geonames.org[\s\S]*creativecommons.org\/licenses\/by\/4.0/);
  assert.match(sources, /ourairports.com\/data/);
});
