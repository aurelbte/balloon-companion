import { encodeGpsEntry, decodeGpsEntry } from "./gpsJournalFormat.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { evaluateGpsCallback, GpsJournalBuffer } from "./gpsAcquisition.ts";
import { assignFlightSegmentIds, buildFlightSegments } from "./flightSegments.ts";
import { classifyGpsTraceQuality, GPS_QUALITY_LOOKAHEAD } from "./gpsPointQuality.ts";

function callback(index, overrides = {}) {
  const raw = {
    timestamp: 1700000000000 + index * 1000,
    latitude: 48, longitude: 2 + index * 0.00001,
    altitude: 100 + (index % 17), accuracy: 5, verticalAccuracy: 8,
    speed: 0, heading: null,
    ...overrides,
  };
  return { id: String(index), receivedAt: raw.timestamp, raw, source: "native" };
}

test("journal : échec transitoire, même lot rejoué, confirmation seulement après écriture", async () => {
  const attempts = [];
  const buffer = new GpsJournalBuffer(["ancienne-position"], async (entries) => {
    attempts.push(entries.map(({ id }) => id));
    if (attempts.length === 1) throw new Error("quota temporaire");
  });
  assert.equal(buffer.has("ancienne-position"), true);
  const first = evaluateGpsCallback(callback(1), null, false);
  const rejected = evaluateGpsCallback(callback(2, { timestamp: first.result.point.timestamp - 1 }), first.result.point, true);
  assert.deepEqual(rejected.result, { rejection: "OLDER_TIMESTAMP" });
  buffer.enqueue(first);
  buffer.enqueue(rejected);
  await assert.rejects(buffer.flush());
  assert.equal(buffer.diagnostics().confirmedWrites, 0);
  assert.equal(buffer.diagnostics().pendingWrites, 2);
  const retry = buffer.flush();
  assert.equal(buffer.flush(), retry);
  await retry;
  assert.deepEqual(attempts, [["1", "2"], ["1", "2"]]);
  assert.deepEqual(buffer.diagnostics(), {
    callbacksReceived: 2, confirmedWrites: 2, recordedPoints: 1, pendingWrites: 0,
    rejections: { OLDER_TIMESTAMP: 1 },
  });
});

for (const hours of [2, 4, 8]) test(`session de ${hours} h, projections incrémentale et complète équivalentes`, async () => {
  const count = hours * 3600;
  let confirmed = 0;
  const buffer = new GpsJournalBuffer([], async (batch) => {
    assert.ok(batch.length <= 128);
    confirmed += batch.length;
  });
  const rawPoints = [];
  let derived = [];
  for (let index = 0; index < count; index++) {
    const event = callback(index + (index >= 3600 ? 59 : 0));
    const entry = evaluateGpsCallback(event, rawPoints.at(-1) ?? null, index === 3600);
    assert.ok("point" in entry.result);
    assert.equal(buffer.enqueue(entry), true);
    if (buffer.pendingCount === 64) await buffer.flush();
    rawPoints.push(entry.result.point);
    const stableLength = derived.length;
    derived = assignFlightSegmentIds(
      classifyGpsTraceQuality([...derived, entry.result.point], stableLength),
      Math.max(0, stableLength - GPS_QUALITY_LOOKAHEAD),
    );
  }
  await buffer.flush();
  assert.equal(confirmed, count);
  const expected = buildFlightSegments(classifyGpsTraceQuality(rawPoints)).flatMap(({ points }) => points);
  assert.deepEqual(derived, expected);
  assert.equal(derived[3600].deltaTimeSincePreviousPoint, 60_000);
  assert.notEqual(derived[3599].segmentId, derived[3600].segmentId);
});

test("format compact : conservation de NaN, -0, valeurs absentes et métadonnées", () => {
  const event = callback(1, { altitude: NaN, longitude: -0, verticalAccuracy: null });
  event.point = { ...event.raw, altitude: null, deliveryLatencyMs: 456 };
  const entry = evaluateGpsCallback(event, null, true);
  assert.deepEqual(decodeGpsEntry(entry.id, structuredClone(encodeGpsEntry(entry))), entry);
});

test("quota persistant : trois tentatives automatiques au plus, backlog et pertes comptés", async () => {
  let attempts = 0;
  const buffer = new GpsJournalBuffer([], async () => {
    attempts++;
    throw new DOMException("quota", "QuotaExceededError");
  });
  for (let i = 0; i < 700; i++) buffer.enqueue(evaluateGpsCallback(callback(i), null, false));
  assert.equal(buffer.pendingCount, 512);
  assert.equal(buffer.diagnostics().droppedCallbacks, 188);
  for (let i = 0; i < 3; i++) {
    assert.equal(buffer.canFlushAutomatically(Date.now() + 10_000), true);
    await assert.rejects(buffer.flush());
  }
  assert.equal(buffer.canFlushAutomatically(Number.MAX_SAFE_INTEGER), false);
  assert.equal(attempts, 3);
});
