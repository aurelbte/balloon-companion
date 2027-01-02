import test from "node:test";
import assert from "node:assert/strict";
import { missingAltitudes, reusableTraces, readProjection } from "./trajectory/progressiveProjection.ts";
import { projectionWeather, sharePending } from "./trajectory/projectionWeather.ts";

test("only fresh compatible layers are reused, independently per model", () => {
  const now = Date.now();
  const trace = (id, altitudeKey, age) => ({ model: { id }, altitudeKey, weatherFetchedAt: new Date(now - age).toISOString() });
  const fresh = reusableTraces([trace("a", "300", 1800000), trace("a", "600", 1800001),
    trace("b", "ground", 0), trace("b", "300", -1)], now);
  assert.deepEqual(missingAltitudes(fresh, "a", [300,600]), [600]);
  assert.deepEqual(missingAltitudes(fresh, "b", ["ground",300]), [300]);
  assert.deepEqual(missingAltitudes(fresh, "c", [300,600]), [300,600]);
});

test("identical concurrent queries share one request, with original time and forced refresh", async () => {
  let calls = 0;
  const client = { fetchWindColumn: async () => ++calls };
  const make = force => projectionWeather(client, "test", force);
  const query = { latitude: 50, longitude: 3, validAt: "2027-01-03T10:00:00Z", weatherModel: "arome_seamless" };
  const a = make(false), b = make(false);
  assert.deepEqual(await Promise.all([a.client.fetchWindColumn(query), b.client.fetchWindColumn(query)]), [1,1]);
  a.acceptColumn();
  const c = make(false);
  assert.equal(await c.client.fetchWindColumn(query), 1);
  assert.equal(c.retrievedAt(), a.retrievedAt());
  assert.equal(await make(true).client.fetchWindColumn(query), 2);
  assert.equal(await make(false).client.fetchWindColumn({ ...query, latitude: 50.00001 }), 3);
  assert.equal(await make(false).client.fetchWindColumn({ ...query, weatherModel: "gfs_seamless" }), 4);
  await assert.rejects(sharePending("failure", async () => { throw Error("offline"); }));
  assert.equal(await sharePending("failure", async () => 1), 1);
});

test("a truncated stream cannot deliver a complete dossier", async () => {
  const projection = { ok: true, layerProjections: [{ label: "départ" }] };
  const body = JSON.stringify(projection) + "\n" + '{"request":';
  const bytes = new TextEncoder().encode(body);
  const stream = new ReadableStream({ start(c) {
    for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
    c.close();
  } });
  let shown;
  await assert.rejects(readProjection(new Response(stream, { headers: { "content-type": "application/x-ndjson" } }),
    value => { shown = value; }), /Incomplete/);
  assert.deepEqual(shown, projection);
});

test("a late response cannot publish a trace after the selection or pilot changes", async () => {
  let active = true;
  let shown = 0;
  const { promise, resolve } = Promise.withResolvers();
  const stream = new ReadableStream({ async start(controller) {
    await promise;
    controller.enqueue(new TextEncoder().encode('{"ok":true,"layerProjections":[{}]}\n'));
    controller.close();
  } });
  const result = readProjection(new Response(stream, { headers: { "content-type": "application/x-ndjson" } }),
    () => shown++, () => active);
  active = false;
  resolve();
  await assert.rejects(result, { name: "AbortError" });
  assert.equal(shown, 0);
});
