import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { aggregateObservedWind, closestFlightWindLevel, formatObservedWind, predictedWindProfile, snapshotWindProfile } from "./flightWindProfile.ts";
import { extractPredictedWind } from "./trajectory/weatherAnalysisStorage.ts";
import { orchestrateMultiAltitudeProjection } from "./trajectory/multiProjectionServer.ts";

const point = (altitude, speed, heading, timestamp) => ({ latitude: 50, longitude: 3, altitude, speed, heading, accuracy: 5, verticalAccuracy: 8, timestamp });

test("affecte une observation à la tranche d'altitude la plus proche", () => {
  assert.equal(closestFlightWindLevel(160), 200);
  assert.equal(closestFlightWindLevel(740), 800);
});

test("agrège plusieurs observations par moyenne de vitesse et moyenne circulaire", () => {
  const profile = aggregateObservedWind([point(198, 2, 359, 1), point(201, 4, 1, 2), point(205, 3, 0, 3)]);
  const observed = profile.get(200);
  assert.ok(observed);
  assert.ok(Math.abs(observed.directionDeg - 180) < 2);
  assert.ok(Math.abs(observed.speedKt - 5.831532) < 0.001);
  assert.equal(observed.sampleCount, 3);
});

for (const [heading, expectedFrom] of [[0, 180], [90, 270], [180, 0], [270, 90]]) {
  test(`dérive GPS vers ${heading}° : vent estimé venant de ${expectedFrom}°`, () => {
    const observed = aggregateObservedWind([1, 2, 3].map((time) => point(200, 3, heading, time))).get(200);
    assert.ok(Math.abs(observed.directionDeg - expectedFrom) < 1e-9);
    assert.ok(Math.abs(observed.speedKt - 3 * 1.943844) < 1e-9);
    assert.equal(observed.sampleCount, 3);
  });
}

test("conserve les tranches traversées et n'affiche rien sans assez de données", () => {
  const profile = aggregateObservedWind([
    point(300, 2, 80, 1), point(305, 2, 85, 2), point(295, 2, 90, 3),
    point(800, 3, 100, 4), point(805, 3, 105, 5), point(795, 3, 110, 6),
  ]);
  assert.equal(profile.has(300), true);
  assert.equal(profile.has(800), true);
  assert.equal(formatObservedWind(undefined), "—");
});

test("Observé et Prévu restent distincts et les boutons de zoom sont retirés", () => {
  const panel = readFileSync(new URL("../components/flight/WindProfilePanel.tsx", import.meta.url), "utf8");
  const map = readFileSync(new URL("../components/flight/FlightMap.tsx", import.meta.url), "utf8");
  assert.match(panel, />\{t\("observed"\)\}</);
  assert.match(panel, />\{t\("expected"\)\} · \{predictedModelLabel/);
  assert.match(map, /showZoom: false/);
});

test("branche uniquement les vents prévus du modèle figé et laisse les niveaux absents vides", () => {
  const trajectories = [{ version: 1, traceId: "a", modelId: "arome", modelLabel: "AROME", providerModelId: "arome_seamless", altitudeKey: "300", altitudeAmslM: 300, altitudeLabel: "300 m", color: "#fff", dasharray: [], geometry: [], calculatedAtIso: "2026-08-13T10:00:00Z", forecastAtIso: "2026-08-13T12:00:00Z", predictedWind: { directionFromDeg: 110, speedMps: 2.57222 } }, { version: 1, traceId: "g", modelId: "gfs", modelLabel: "GFS", providerModelId: "gfs_seamless", altitudeKey: "300", altitudeAmslM: 300, altitudeLabel: "300 m", color: "#fff", dasharray: [], geometry: [], calculatedAtIso: "2026-08-13T10:00:00Z", forecastAtIso: "2026-08-13T12:00:00Z", predictedWind: { directionFromDeg: 220, speedMps: 4 } }];
  const profile = predictedWindProfile(trajectories, "arome_seamless");
  assert.equal(formatObservedWind(profile.get(300)), "110° / 5 kt");
  assert.equal(profile.has(400), false);
  assert.equal(predictedWindProfile(trajectories, null).size, 0);
});

test("exporte le premier windUsed disponible quand le point initial de projection n'en contient pas", () => {
  const windUsed = {
    queryAltitudeAmslM: 300,
    speedMps: 2.57222,
    directionFromDeg: 110,
    movementDirectionToDeg: 290,
    sourceModel: "arome_seamless",
    sourceSlices: [],
  };
  const predictedWind = extractPredictedWind([
    { windUsed: undefined },
    { windUsed },
  ]);
  const trajectories = [{
    version: 1, traceId: "arome-300", modelId: "arome", modelLabel: "AROME",
    providerModelId: "arome_seamless", altitudeKey: "300", altitudeAmslM: 300,
    altitudeLabel: "300 m", color: "#fff", dasharray: [], geometry: [],
    calculatedAtIso: "2026-08-13T10:00:00Z", forecastAtIso: "2026-08-13T12:00:00Z",
    predictedWind,
  }];

  assert.deepEqual(predictedWind, { directionFromDeg: 110, speedMps: 2.57222 });
  assert.equal(formatObservedWind(predictedWindProfile(trajectories, "arome_seamless").get(300)), "110° / 5 kt");
});

test("le profil prévu complet reste indépendant des altitudes de trajectoire sélectionnées", () => {
  for (const [modelId, providerModelId] of [["arome", "arome_seamless"], ["icon", "icon_seamless"]]) {
    const trajectory = {
      version: 1, traceId: `${modelId}-100`, modelId, modelLabel: modelId.toUpperCase(),
      providerModelId, altitudeKey: "100", altitudeAmslM: 100,
      altitudeLabel: "100 m", color: "#fff", dasharray: [], geometry: [],
      calculatedAtIso: "2026-08-13T10:00:00Z", forecastAtIso: "2026-08-13T12:00:00Z",
      predictedWindProfile: [
        { levelM: 100, altitudeAmslM: 100, directionFromDeg: 100, speedMps: 2 },
        { levelM: 200, altitudeAmslM: 200, directionFromDeg: 120, speedMps: 3 },
        { levelM: 2500, altitudeAmslM: 2500, directionFromDeg: 140, speedMps: 4 },
      ],
    };
    const profile = predictedWindProfile([trajectory], providerModelId);

    assert.equal(profile.has(200), true);
    assert.equal(profile.has(2500), true);
    assert.equal(profile.has(3000), false);
    assert.equal(formatObservedWind(profile.get(200)), "120° / 6 kt");
    assert.equal(formatObservedWind(profile.get(3000)), "—");
  }
});

test("la projection prépare tous les niveaux VENTS même si seules quelques altitudes sont cochées", async () => {
  const windSample = (query) => ({
    query,
    wind: { directionFromDeg: query.altitudeAmslM / 10, speedMps: 3 },
    sourceModel: query.weatherModel,
    sourceLatitude: query.latitude,
    sourceLongitude: query.longitude,
    sourceSlices: [{
      validAt: query.validAt,
      wind: { directionFromDeg: query.altitudeAmslM / 10, speedMps: 3 },
      lowerLevel: { geopotentialHeightAmslM: 0, windSpeedMps: 3, windDirectionFromDeg: 0 },
      upperLevel: { geopotentialHeightAmslM: 3_000, windSpeedMps: 3, windDirectionFromDeg: 300 },
      verticalInterpolationRatio: query.altitudeAmslM / 3_000,
    }],
    warnings: [],
  });
  const result = await orchestrateMultiAltitudeProjection({
    version: 2,
    launchSite: { name: "Test", latitude: 50, longitude: 3 },
    launchDateTimeIso: "2026-08-13T12:00:00Z",
    durationSeconds: 600,
    weatherModel: "arome_seamless",
    altitudesAmslM: [100, 300, 600, 1000, 1500],
  }, {
    async getTerrainAltitude() { return 50; },
    createWindProvider() {
      return {
        async getWind(query) { return windSample(query); },
        async prepareProjection() {
          return { async getWind(query) { return windSample(query); } };
        },
      };
    },
  });

  assert.equal(result.body.ok, true);
  assert.deepEqual(result.body.windProfile.map(({ levelM }) => levelM), [
    0, 100, 200, 300, 400, 500, 600, 800, 1000, 1500, 2000, 2500, 3000,
  ]);
  assert.equal(result.body.windProfile.find(({ levelM }) => levelM === 200)?.directionFromDeg, 20);
});

test("le panneau lit le snapshot du vol après validation, sans reconstituer les vents depuis les trajectoires", () => {
  assert.equal(snapshotWindProfile(null).size, 0);
  const page = readFileSync(new URL("../flight/page.tsx", import.meta.url), "utf8");
  assert.match(page, /selectFlightWeatherSnapshot\(\s*validatedWeatherSnapshot, activeFlight \?\? recoverableFlight/);
  assert.match(page, /snapshotWindProfile\(historicalWeatherSnapshot\)/);
  assert.doesNotMatch(page, /predictedWindProfile\(plannedTrajectories/);
});
