import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createCommuneLookup, identifyInSample } from "./communePrototype.ts";
import { communeSamples } from "./communePrototypeManifest.ts";

const bytesFor = url => readFileSync(new URL("../../scripts" + url, import.meta.url));
const file = async url => new Response(bytesFor(url));
const cache = (records = new Map()) => ({
  async read(key) { return records.get(key); },
  async write(key, data) { records.set(key, data); },
});
const fix = (latitude, longitude, accuracy = 10) => ({ latitude, longitude, accuracy });
const bondues = fix(50.70196, 3.09497);
const sample = zone => ({
  zone, bounds: communeSamples[zone].bounds,
  rows: JSON.parse(bytesFor("/communes-prototype/" + zone + "/" + communeSamples[zone].sha256 + ".json"))[1],
});

// Independent reference points from the country's GeoNames P records, supplemented
// by the French public service directory for the Faches-Thumesnil town hall.
const references = [
  ["Lille",50.63391,3.05512], ["Bondues",50.70196,3.09497], ["Wasquehal",50.67043,3.13382],
  ["Croix",50.67846,3.1493], ["Marcq-en-Barœul",50.66667,3.08333], ["Lambersart",50.65,3.03333],
  ["Wambrechies",50.68276,3.04784], ["Quesnoy-sur-Deûle",50.71359,2.99996],
  ["Roncq",50.7533,3.12131], ["La Madeleine",50.64603,3.07585], ["Faches-Thumesnil",50.6028,3.06924],
  ["Lezennes",50.61553,3.11354], ["Kortrijk",50.82803,3.26487], ["Harelbeke",50.85343,3.30935],
  ["Zwevegem",50.81268,3.33848], ["Kuurne",50.85143,3.2824], ["Wevelgem",50.8,3.16667],
  ["Deerlijk",50.85337,3.35416], ["Lendelede",50.88626,3.23747],
  ["Marrakech",31.63416,-7.99994], ["Méchouar-Kasba",31.6008,-7.98653],
  ["Tameslohte",31.49472,-8.09772], ["Sidi Abdellah Ghiat",31.523,-7.833],
];

test("Références indépendantes et coordonnées de LFQO, sans recherche par nom", async () => {
  const lookup = createCommuneLookup(cache(), file);
  for (const [name, lat, lon] of references) {
    for (const scale of ["fr5", "fr50"]) {
      const result = await lookup(fix(lat, lon), scale);
      assert.equal(result.name, name, scale + " " + name);
    }
  }
  assert.equal((await lookup(fix(50.686341, 3.079865))).name, "Bondues");
  assert.equal((await lookup(fix(31.6069, -8.0363))).name, "Marrakech");
  assert.equal((await lookup(fix(31.35236, -7.95012))).name, "Tahannaout");
});

test("Limites françaises : comparaison reproductible des deux généralisations", () => {
  const fine = sample("fr5"), coarse = sample("fr50");
  const scores = new Map();
  for (const [, , polygons] of fine.rows) for (const [ring] of polygons) {
    for (let i = 2; i < ring.length; i += 34) {
      const x1 = ring[i-2]/1e6, y1 = ring[i-1]/1e6, x2 = ring[i]/1e6, y2 = ring[i+1]/1e6;
      const x = (x1+x2)/2, y = (y1+y2)/2, c = Math.cos(y*Math.PI/180);
      const dx = (x2-x1)*c, dy = y2-y1, length = Math.hypot(dx,dy);
      if (!length || x < 3 || x > 3.16 || y < 50.59 || y > 50.74) continue;
      for (const d of [0,20,-20,80,-80]) {
        const point = fix(y+d*dx/length/111195, x-d*dy/length/111195/c);
        const a = identifyInSample(fine, point), b = identifyInSample(coarse, point);
        const score = scores.get(Math.abs(d)) ?? [0,0,0,0];
        score[0]++;
        if (a.name) score[1]++;
        if (b.name) score[2]++;
        if (a.name && b.name && a.name !== b.name) score[3]++;
        scores.set(Math.abs(d), score);
      }
    }
  }
  assert.deepEqual(scores.get(0), [302,0,3,0]);
  assert.deepEqual(scores.get(20), [604,563,7,1]);
  assert.deepEqual(scores.get(80), [604,561,451,1]);
});

test("Enclaves réelles, trous, multipolygones, contiguïté et recouvrement", () => {
  const ma = sample("ma-topo");
  const hole = ma.rows.find(row => row[1] === "Aghouatim")[2][0][1];
  assert.equal(identifyInSample(ma, fix(hole[1]/1e6, hole[0]/1e6)).status, "unknown");
  assert.equal(identifyInSample(ma, fix(31.35236,-7.95012)).name, "Tahannaout");
  const rect = (x1,y1,x2,y2) => [x1,y1,x2,y1,x2,y2,x1,y2,x1,y1].map(n => n*1e6);
  const a = rect(1,1,2,2), b = rect(3,3,4,4), island = rect(1.3,1.3,1.7,1.7);
  const synthetic = { zone: "fr5", bounds: [0,0,5,5], rows: [
    ["A","Commune A",[[a,island],[b]]], ["B","Commune B",[[island]]],
  ] };
  assert.equal(identifyInSample(synthetic,fix(1.5,1.5)).name, "Commune B");
  assert.equal(identifyInSample(synthetic,fix(3.5,3.5)).name, "Commune A");
  assert.equal(identifyInSample(synthetic,fix(1.3,1.5)).status, "unknown");
  assert.equal(identifyInSample(synthetic,fix(1.3001,1.5)).reason, "boundary");
  assert.equal(identifyInSample(synthetic,fix(2.5,2.5)).reason, "gap");
  synthetic.rows.push(["C","Commune C",[[b]]]);
  assert.equal(identifyInSample(synthetic,fix(3.5,3.5)).reason, "overlap");
});

test("Chargement à la demande, concurrence et relecture hors ligne", async () => {
  const records = new Map(), storage = cache(records);
  const calls = [];
  const lookup = createCommuneLookup(storage, async url => { calls.push(url); return file(url); });
  assert.equal((await lookup(fix(0,0))).reason, "outside");
  assert.equal((await lookup(fix(50.7,3.1,-1))).reason, "invalid-fix");
  assert.equal((await lookup(fix(50.7,3.1,NaN))).reason, "invalid-fix");
  assert.equal(calls.length, 0);
  const results = await Promise.all([lookup(bondues),lookup(bondues)]);
  assert.equal(results[0].name,"Bondues");
  assert.equal(calls.length, 1);
  assert.deepEqual([...records.keys()], ["fr5"]);
  const offline = createCommuneLookup(storage, async () => { throw Error("offline"); });
  assert.equal((await offline(bondues)).name, "Bondues");
  assert.equal((await offline(fix(50.82803,3.26487))).reason, "unavailable");
  assert.equal((await offline(fix(50.70196,3.09497,5000))).reason, "boundary");
});

test("Corruption, catalogue manquant et empreinte non approuvée ne produisent aucun nom", async () => {
  const records = new Map(), storage = cache(records);
  const lookup = createCommuneLookup(storage, async url => {
    const bytes = bytesFor(url);
    bytes[10] ^= 1;
    return new Response(bytes);
  });
  assert.equal((await lookup(bondues)).reason, "unavailable");
  assert.equal(records.size, 0);
  const bad = new TextEncoder().encode(JSON.stringify(["fr5", []]));
  records.set("fr5", { bytes: bad.buffer, sha256: createHash("sha256").update(bad).digest("hex") });
  const missing = createCommuneLookup(storage, async () => new Response(null, { status: 404 }));
  assert.equal((await missing(bondues)).reason, "unavailable");
  const recovered = createCommuneLookup(storage, file);
  assert.equal((await recovered(bondues)).name, "Bondues");
  assert.equal(records.get("fr5").sha256, communeSamples.fr5.sha256);
  const unavailable = { read: async () => { throw Error("blocked"); }, write: async () => { throw Error("quota"); } };
  assert.equal((await createCommuneLookup(unavailable, file)(bondues)).name, "Bondues");
});


test("Diagnostic des trois extraits autorisés, sans nouvelle lecture à chaud", async () => {
  const storage = cache();
  const lookup = createCommuneLookup(storage, file);
  const measure = async (engine, point) => {
    const metrics = { source: "none", persisted: false, bytes: 0, loadMs: 0, searchMs: 0 };
    const result = await engine(point, "fr5", metrics);
    assert.ok(metrics.loadMs >= 0 && metrics.searchMs >= 0);
    return { result, metrics };
  };
  for (const [zone, point] of [["fr5", bondues], ["be", fix(50.82803, 3.26487)], ["ma-topo", fix(31.63416, -7.99994)]]) {
    const cold = await measure(lookup, point);
    assert.equal(cold.result.zone, zone);
    assert.equal(cold.metrics.source, "network");
    assert.equal(cold.metrics.bytes, communeSamples[zone].bytes);
    assert.equal(cold.metrics.persisted, true);
    const warm = await measure(lookup, point);
    assert.equal(warm.metrics.source, "memory");
    assert.equal(warm.metrics.bytes, 0);
    const offline = await measure(createCommuneLookup(storage, () => { throw Error("offline"); }), point);
    assert.equal(offline.metrics.source, "indexeddb");
    assert.equal(offline.metrics.bytes, 0);
  }
  assert.equal((await measure(lookup, fix(0,0))).metrics.source, "none");
});

test("La page est réservée à la Preview Terrain et utilise la résolution 5 m", () => {
  const page = readFileSync(new URL("../communes-test/page.preview.tsx", import.meta.url), "utf8");
  const client = readFileSync(new URL("../communes-test/CommuneTest.tsx", import.meta.url), "utf8");
  assert.match(page, /if \(!TERRAIN_LOCAL_PREVIEW\) notFound\(\)/);
  assert.match(client, /"fr5", metrics/);
  assert.doesNotMatch(client, /fr50|geocoding|flightLocation/);
});
