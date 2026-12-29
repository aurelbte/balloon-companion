import assert from "node:assert/strict";
import test from "node:test";
import { evaluateGpsCallback } from "./gpsAcquisition.ts";
import { liveGpsPoint } from "./gpsAdmissibility.ts";
import { classifyGpsTraceQuality } from "./gpsPointQuality.ts";
import { assignFlightSegmentIds } from "./flightSegments.ts";
import { estimateVerticalSpeed, projectLiveGpsPoint } from "./geo.ts";
import { calculateRecordedFlightSummary, recalculateFlightStatistics, recordedFlightPointToGeoPoint } from "./recordedFlight.ts";

function fix(timestamp, altitude, metadata = {}) {
  return { timestamp, altitude, latitude: 48, longitude: 2, heading: 10, speed: 0.3,
    accuracy: 4, verticalAccuracy: 8, ...metadata };
}

function trace(fixes, resumeIndex = -1) {
  const rawPoints = [];
  for (const [index, raw] of fixes.entries()) {
    const entry = evaluateGpsCallback({ id: String(index), receivedAt: raw.timestamp, source: "web", raw }, rawPoints.at(-1) ?? null, index === resumeIndex);
    assert.ok("point" in entry.result);
    rawPoints.push(entry.result.point);
  }
  return assignFlightSegmentIds(classifyGpsTraceQuality(rawPoints));
}

test("reprise physique rejouée : 98,06 m / 300 m, mouvement masqué et altitude suivante valide", () => {
  const fixes = [fix(1000, 100), fix(2000, 101),
    fix(8184, 160, { accuracy: 98.06, verticalAccuracy: 300, speed: 18, heading: 240 }),
    fix(9184, 102), fix(10184, 103)];
  const points = trace(fixes, 2);
  assert.equal(points[2].qualityReason, "LOW_ACCURACY");
  assert.equal(points[2].altitudeMeters, 160);
  assert.equal(points[2].verticalAccuracyMeters, 300);
  assert.equal(points[2].speedMetersPerSecond, 18);
  assert.notEqual(points[1].segmentId, points[2].segmentId);
  assert.equal(points[3].segmentId, points[2].segmentId);
  assert.equal(points[3].quality, "VALID");
  assert.equal(liveGpsPoint(fixes[2], points[2], false), null);
  assert.deepEqual(projectLiveGpsPoint(liveGpsPoint(fixes[2], points[2], false)), []);
  assert.equal(estimateVerticalSpeed(points.slice(0, 4).map(recordedFlightPointToGeoPoint), 5), null);
  assert.equal(estimateVerticalSpeed(points.map(recordedFlightPointToGeoPoint), 5), 1);
  assert.equal(projectLiveGpsPoint(liveGpsPoint(fixes[3], points[3], false)).length, 5);
});

test("vitesse de ballon : zéro reste disponible, projection au-delà du seuil historique seulement", () => {
  for (const [speed, count] of [[0, 0], [0.1, 0], [0.5 / 3.6, 0], [0.15, 5], [0.3, 5]]) {
    const raw = fix(1000, 100, { speed, heading: 0 });
    const [point] = trace([raw]);
    assert.equal(liveGpsPoint(raw, point, false)?.speedMetersPerSecond, speed);
    assert.equal(liveGpsPoint(raw, point, false)?.headingDegrees, 0);
    assert.equal(projectLiveGpsPoint(liveGpsPoint(raw, point, false)).length, count);
    assert.equal(liveGpsPoint(raw, point, true), null);
    assert.equal(liveGpsPoint({ ...raw, timestamp: 2000 }, point, false), null);
    assert.equal(liveGpsPoint({ ...raw, firstFixAfterResume: true }, point, false), null);
    assert.equal(liveGpsPoint(raw, { ...point, appState: "RESUME" }, false), null);
    assert.equal(liveGpsPoint(raw, { ...point, quality: "INVALID" }, false), null);
  }
});

test("vario du carnet : limite de 25 m inclusive, aucune interpolation via un point imprécis ou absent", () => {
  const points = trace([0, 1, 2, 3, 4, 5, 6].map(i => fix(1000 + i * 1000, 100 + i * 2, { verticalAccuracy: 25 })));
  assert.equal(recalculateFlightStatistics(points).maximumClimbRateMetersPerSecond, 2);
  for (const accuracy of [25.01, 300, null]) {
    const interrupted = points.map((point, index) => index === 3 ? { ...point, verticalAccuracyMeters: accuracy } : point);
    assert.equal(recalculateFlightStatistics(interrupted).maximumClimbRateMetersPerSecond, null);
    assert.equal(recalculateFlightStatistics(interrupted).maximumDescentRateMetersPerSecond, null);
    assert.equal(recalculateFlightStatistics(interrupted).maxAltitudeMeters, 112);
  }
});

test("altitude imprécise : extrema filtrés, trace et déplacement horizontal conservés", () => {
  for (const precision of [300, 25.01, null, undefined]) {
    const fixes = [fix(1000, 100), fix(2000, 900, { verticalAccuracy: precision }), fix(3000, 102)];
    const points = trace(fixes);
    const reading = liveGpsPoint(fixes[1], points[1], false);
    assert.equal(reading?.speedMetersPerSecond, 0.3);
    assert.equal(reading?.headingDegrees, 10);
    assert.equal(projectLiveGpsPoint(reading).length, 5);
    assert.equal(points[1].altitudeMeters, 900);
    assert.equal(points[2].quality, "VALID");
    assert.equal(calculateRecordedFlightSummary(points, 1000, 3000).maxAltitudeMeters, 102);
    assert.equal(recalculateFlightStatistics(points).maxAltitudeMeters, 102);
    assert.equal(recalculateFlightStatistics(points).minAltitudeMeters, 100);
  }
});

test("une mesure au seuil de 25 m est admissible, sans précision aucun extremum ni biais à zéro", () => {
  const accurate = trace([fix(1000, -5, { verticalAccuracy: 25 }), fix(2000, -4, { verticalAccuracy: 25 })]);
  assert.equal(recalculateFlightStatistics(accurate).maxAltitudeMeters, -4);
  for (const precision of [25.01, 300, null, undefined]) {
    const points = accurate.map(point => ({ ...point, verticalAccuracyMeters: precision }));
    const summary = recalculateFlightStatistics(points);
    assert.equal(summary.maxAltitudeMeters, null);
    assert.equal(summary.minAltitudeMeters, null);
    assert.equal(summary.maximumClimbRateMetersPerSecond, null);
    assert.equal(estimateVerticalSpeed(points.map(recordedFlightPointToGeoPoint), 5), null);
  }
});

test("vario : le cockpit reprend sur deux fixes, le carnet attend trois secondes à 1 Hz", () => {
  const points = trace([0, 1, 2, 3].map(i => fix(1000 + i * 1000, 100 + i * 2)));
  assert.equal(estimateVerticalSpeed(points.slice(0, 2).map(recordedFlightPointToGeoPoint), 5), 2);
  assert.equal(recalculateFlightStatistics(points.slice(0, 3)).maximumClimbRateMetersPerSecond, null);
  assert.equal(recalculateFlightStatistics(points).maximumClimbRateMetersPerSecond, 2);
});
