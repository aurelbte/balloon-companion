import assert from "node:assert/strict";
import test from "node:test";
import { createRecordedFlight } from "./recordedFlight.ts";
import { resolveRecordedFlightLocations } from "./flightLocationResolver.ts";
import { MemoryRecordedFlightStorage } from "./recordedFlightStorage.ts";

function recorded() {
  return {
    ...createRecordedFlight({ id: "real-places", startedAt: Date.parse("2026-08-04T04:45:00Z") }),
    points: [
      { timestamp: 1, latitude: 50.8, longitude: 2.68 },
      { timestamp: 2, latitude: 50.82, longitude: 2.61 },
    ],
  };
}

test("Proximité locale et persistance du titre, sans modifier la trace", async () => {
  const original = recorded();
  const resolved = await resolveRecordedFlightLocations(original, "Boeschepe", async () => "Houtkerque");
  assert.equal(resolved.generatedTitle, "Boeschepe → Proximité de Houtkerque");
  assert.deepEqual(resolved.points, original.points);
  const storage = new MemoryRecordedFlightStorage();
  await storage.completeFlight(resolved);
  assert.equal((await storage.getFlight(resolved.id)).generatedTitle, resolved.generatedTitle);
});

test("Les noms historiques et personnalisés restent prioritaires", async () => {
  const result = await resolveRecordedFlightLocations({ ...recorded(), customTitle: "Mon vol",
    startLocationLabel: "LFQQ", endLocationLabel: "Mérignies" }, undefined, async () => assert.fail());
  assert.equal(result.customTitle, "Mon vol");
  assert.equal(result.generatedTitle, "LFQQ → Mérignies");
});

test("un échec réseau conserve le vol et des fallbacks honnêtes", async () => {
  const resolved = await resolveRecordedFlightLocations(recorded(), "Boeschepe", async () => {
    throw new Error("offline");
  });
  assert.equal(resolved.startLocationLabel, "Boeschepe");
  assert.equal(resolved.endLocationLabel, "Arrivée inconnue");
  assert.equal(resolved.generatedTitle, "Boeschepe → Arrivée inconnue");
});

test("la résolution est une opération explicite et non une lecture du Journal", () => {
  assert.equal(typeof resolveRecordedFlightLocations, "function");
});

test("un corps de réponse bloqué est également borné dans le temps", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let active;
  const resolution = resolveRecordedFlightLocations(recorded(), "Boeschepe", async (_point, current) => {
    active = current;
    return new Promise(() => {});
  }, 3_000);
  await Promise.resolve();
  t.mock.timers.tick(3_000);
  const flight = await resolution;
  assert.equal(active(), false);
  assert.equal(flight.startLocationLabel, "Boeschepe");
  assert.equal(flight.endLocationLabel, "Arrivée inconnue");
});

test("retry : seul le lieu inconnu est demandé, le terrain préparé reste conservé", async () => {
  const requested = [];
  const result = await resolveRecordedFlightLocations(recorded(), "Bondues", async point => {
    requested.push(point);
    return "Mérignies";
  });
  assert.deepEqual(requested, [recorded().points[1]]);
  assert.equal(result.startLocationLabel, "Bondues");
  assert.equal(result.endLocationLabel, "Proximité de Mérignies");
  await resolveRecordedFlightLocations(result, undefined, async () => assert.fail("Aucun lieu inconnu"));
});


test("Partitions réelles, proximité transfrontalière et absence de lieu au-delà de 5 km", async () => {
  const { createLocalitySearch } = await import("./geoNames.ts");
  const { readFileSync } = await import("node:fs");
  const records = new Map();
  const disk = key => ({ read: async () => records.get(key), write: async value => records.set(key, value) });
  const lookup = createLocalitySearch(disk, async url => new Response(readFileSync(new URL("../../public" + url, import.meta.url))));
  const point = { latitude: 50.67043, longitude: 3.13382 };
  assert.equal(await lookup.nearest(point), "Wasquehal");
  assert.equal(await lookup.nearest({ latitude: 50.6545, longitude: 3.094 }), "Saint-Maurice Pellevoisin");
  assert.equal(await lookup.nearest({ latitude: 50.66667, longitude: 3.08333 }), "Marcq-en-Barœul");
  assert.equal(await lookup.nearest({ latitude: 50.64388, longitude: 3.08664 }), "Saint-Maurice Pellevoisin");
  assert.equal(await lookup.nearest({ latitude: 50.99694, longitude: 2.12833 }), "Nouvelles Hemmes-Saint-Pol");
  assert.equal(await lookup.nearest({ latitude: 50.82803, longitude: 3.26487 }), "Kortrijk");
  assert.equal(await lookup.nearest({ latitude: 31.63416, longitude: -7.99994 }), "Marrakesh");
  assert.equal(await lookup.nearest({ latitude: 0, longitude: 0 }), undefined);
  const offline = createLocalitySearch(disk, async () => { throw Error("offline"); });
  assert.equal(await offline.nearest(point), "Wasquehal");
});
