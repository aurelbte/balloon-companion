import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  addFavoriteLaunchSite,
  DEFAULT_FAVORITE_LAUNCH_SITES,
  proposeFavoriteDisplayName,
  renameFavoriteLaunchSite,
  removeFavoriteLaunchSite,
  sameLaunchSite,
  updateFavoriteLaunchSite,
} from "./favoriteLaunchSites.ts";
import {
  clampVerticalRateMps,
  metersPerSecondToMetersPerMinute,
  normalizeTimeInput,
  optionalAscentRateMps,
  optionalDescentRateMps,
  stepVerticalRateMps,
  validDurationMinutes,
} from "./preparationInputs.ts";
import {
  createTrajectoryAnalysisKey,
  toggleSelection,
} from "./trajectory/analysisState.ts";
import {
  ALTITUDE_OPTIONS,
  WEATHER_MODEL_REGISTRY,
} from "./trajectory/integration.ts";
import {
  analysisFitPadding,
  analysisFitMaxZoom,
  calculateTrajectoryBounds,
  countValidTrajectoryPoints,
  createTrajectoryFitKey,
  trajectoryContentKey,
} from "./trajectory/trajectoryBounds.ts";
import { newAnalysisLayerSettings } from "./trajectory/weatherAnalysisStorage.ts";

test("les favoris évitent les doublons et peuvent être retirés", () => {
  const lfqo = DEFAULT_FAVORITE_LAUNCH_SITES[0];
  assert.equal(addFavoriteLaunchSite(DEFAULT_FAVORITE_LAUNCH_SITES, lfqo).length, 2);
  const custom = { id: "custom", name: "Champ", latitude: 50.7, longitude: 3.1 };
  const added = addFavoriteLaunchSite(DEFAULT_FAVORITE_LAUNCH_SITES, custom, "2026-08-04T10:00:00.000Z");
  assert.equal(added.length, 3);
  assert.equal(sameLaunchSite(added[2], custom), true);
  assert.deepEqual(removeFavoriteLaunchSite(added, custom), DEFAULT_FAVORITE_LAUNCH_SITES);
});

test("un favori reçoit un nom court et peut être renommé sans modifier ses coordonnées", () => {
  const source = { id: "osm-1", name: "Boeschepe, 59299, Nord, Hauts-de-France, France", latitude: 50.80135, longitude: 2.687643 };
  assert.equal(proposeFavoriteDisplayName(source), "Boeschepe");
  const [favorite] = addFavoriteLaunchSite([], source, "2026-08-04T10:00:00.000Z");
  const [renamed] = renameFavoriteLaunchSite([favorite], favorite.id, "Terrain maison");
  assert.equal(renamed.name, "Terrain maison");
  assert.equal(renamed.sourceName, source.name);
  assert.equal(renamed.latitude, source.latitude);
  assert.equal(renamed.longitude, source.longitude);
  assert.equal(renamed.id, favorite.id);
});

test("modifier le point conserve l'identifiant et invalide l'altitude en cache", () => {
  const original = { ...DEFAULT_FAVORITE_LAUNCH_SITES[0], altitudeAmslM: 62 };
  const result = updateFavoriteLaunchSite([original], original.id, { name: "Terrain maison", latitude: 50.7, longitude: 3.1 }, "2026-08-05T10:00:00.000Z");
  assert.equal(result.duplicate, null);
  assert.equal(result.favorites[0].id, original.id);
  assert.equal(result.favorites[0].altitudeAmslM, undefined);
  assert.equal(result.favorites[0].updatedAt, "2026-08-05T10:00:00.000Z");
});

test("modifier un favori refuse les coordonnées exactes d'un autre favori", () => {
  const [first, second] = DEFAULT_FAVORITE_LAUNCH_SITES;
  const result = updateFavoriteLaunchSite(DEFAULT_FAVORITE_LAUNCH_SITES, first.id, { name: first.name, latitude: second.latitude, longitude: second.longitude });
  assert.equal(result.duplicate?.id, second.id);
  assert.deepEqual(result.favorites, DEFAULT_FAVORITE_LAUNCH_SITES);
});

test("la saisie horaire accepte les formats numériques iPad", () => {
  assert.deepEqual(normalizeTimeInput("0615"), { digits: "0615", time: "06:15", error: null });
  assert.deepEqual(normalizeTimeInput("6:15"), { digits: "0615", time: "06:15", error: null });
  assert.equal(normalizeTimeInput("2568").error, "Heure invalide");
  assert.deepEqual(normalizeTimeInput("001", true), { digits: "001", time: "", error: "Heure incomplète" });
  assert.deepEqual(normalizeTimeInput("2359", true), { digits: "2359", time: "23:59", error: null });
  assert.equal(normalizeTimeInput("2400", true).error, "Heure invalide");
  assert.equal(validDurationMinutes("75"), true);
  assert.equal(validDurationMinutes("0"), false);
});

test("Prépa conserve l'heure valide pendant un nouveau brouillon et permet de recommencer au focus", () => {
  const source = readFileSync(new URL("../prepare/page.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(normalized\.time\) update\("time", normalized\.time\)/);
  assert.match(source, /normalized\.time \? normalized\.digits : form\.time\.replace\(":", ""\)/);
  assert.match(source, /const beginTimeEdit = \(\) => \{\s*setTimeDigits\(""\);\s*setTimeError\(null\)/);
  assert.match(source, /onFocus=\{beginTimeEdit\}/);
  assert.match(source, /onPointerDown=\{\(event\) => \{ if \(document\.activeElement === event\.currentTarget\) beginTimeEdit\(\); \}\}/);
});

test("les taux verticaux sont optionnels, positifs et convertis seulement à la frontière moteur", () => {
  assert.equal(optionalAscentRateMps(0), undefined);
  assert.equal(optionalAscentRateMps(2), 2);
  assert.equal(optionalDescentRateMps(-3), 3);
  assert.equal(stepVerticalRateMps(0, 1), 0.5);
  assert.equal(stepVerticalRateMps(10, 1), 10);
  assert.equal(stepVerticalRateMps(0, -1), 0);
  assert.equal(clampVerticalRateMps(2.24), 2);
  assert.equal(clampVerticalRateMps(2.26), 2.5);
  assert.equal(metersPerSecondToMetersPerMinute(2), 120);
  assert.equal(metersPerSecondToMetersPerMinute(10), 600);
});

test("la clé d'analyse change avec chaque entrée métier", () => {
  const request = {
    version: 2,
    launchSite: { name: "LFQO", latitude: 50.686341, longitude: 3.079865 },
    launchDateTimeIso: "2026-08-04T06:15:00.000Z",
    durationSeconds: 3600,
    weatherModel: "arome_seamless",
    altitudesAmslM: ["ground", 300],
  };
  const first = createTrajectoryAnalysisKey(request, ["arome"], ["ground", 300]);
  assert.notEqual(first, createTrajectoryAnalysisKey({ ...request, durationSeconds: 4500 }, ["arome"], ["ground", 300]));
  assert.notEqual(first, createTrajectoryAnalysisKey(request, ["icon"], ["ground", 300]));
  assert.notEqual(first, createTrajectoryAnalysisKey(request, ["arome"], ["ground", 600]));
  assert.notEqual(first, createTrajectoryAnalysisKey({ ...request, launchSite: { ...request.launchSite, longitude: 3.2 } }, ["arome"], ["ground", 300]));
  assert.notEqual(first, createTrajectoryAnalysisKey({ ...request, climbRateMps: 10, descentRateMps: 10 }, ["arome"], ["ground", 300]));
});

test("la sélection accepte tous les modèles et toutes les altitudes sans limite", () => {
  assert.deepEqual(toggleSelection({ current: ["a"], value: "a", minimum: 0 }), []);
  assert.deepEqual(toggleSelection({ current: ["a", "b", "c"], value: "d" }), ["a", "b", "c", "d"]);
  assert.deepEqual(toggleSelection({ current: [100, 300], value: 100 }), [300]);
  const allModels = WEATHER_MODEL_REGISTRY.filter((model) => model.supported).map((model) => model.id);
  assert.deepEqual(allModels.reduce((selected, model) => toggleSelection({ current: selected, value: model, minimum: 0 }), []), allModels);
  const allAltitudes = [...ALTITUDE_OPTIONS];
  assert.deepEqual(allAltitudes.reduce((selected, altitude) => toggleSelection({ current: selected, value: altitude, minimum: 0 }), []), allAltitudes);
});

test("le cadrage inclut le départ, tous les points et gère l'antiméridien", () => {
  const trace = {
    projection: { points: [
      { latitude: 50.7, longitude: 3.2 },
      { latitude: 51.1, longitude: 4.4 },
    ] },
  };
  assert.deepEqual(calculateTrajectoryBounds([trace], { latitude: 50.6, longitude: 3 }), { west: 3, east: 4.4, south: 50.6, north: 51.1 });
  const wrapped = calculateTrajectoryBounds([{ projection: { points: [{ latitude: 10, longitude: -179 }] } }], { latitude: 9, longitude: 179 });
  assert.equal(wrapped.east - wrapped.west, 2);
  assert.deepEqual(analysisFitPadding(402), { top: 95, right: 105, bottom: 125, left: 105 });
  assert.equal(analysisFitMaxZoom(402), 11);
});

test("la clé de cadrage distingue chaque analyse, sélection, taille et recentrage", () => {
  const base = { analysisKey: "analysis-a", visibleTraceIds: ["trace-a"], width: 402, height: 650, recenterToken: 0, trajectoryKey: "trace-a:2:start:end" };
  const first = createTrajectoryFitKey(base);
  assert.notEqual(first, createTrajectoryFitKey({ ...base, analysisKey: "analysis-b" }));
  assert.notEqual(first, createTrajectoryFitKey({ ...base, visibleTraceIds: ["trace-a", "trace-b"] }));
  assert.notEqual(first, createTrajectoryFitKey({ ...base, width: 650, height: 402 }));
  assert.notEqual(first, createTrajectoryFitKey({ ...base, recenterToken: 1 }));
  assert.notEqual(first, createTrajectoryFitKey({ ...base, trajectoryKey: "trace-a:200:start:new-end" }));
  assert.equal(countValidTrajectoryPoints([{ projection: { points: [{ latitude: 50, longitude: 3 }, { latitude: Number.NaN, longitude: 4 }] } }]), 1);
});

test("une trajectoire LFQO longue vers le nord-est inclut son dernier point", () => {
  const points = Array.from({ length: 301 }, (_, index) => ({
    latitude: 50.686341 + index * 0.002,
    longitude: 3.079865 + index * 0.003,
  }));
  const trace = { traceId: "arome:1000", model: { id: "arome" }, altitudeKey: "1000", calculatedAtIso: "2026-08-04T06:00:00Z", projection: { points } };
  const bounds = calculateTrajectoryBounds([trace], { latitude: 50.686341, longitude: 3.079865 });
  assert.equal(countValidTrajectoryPoints([trace]), 301);
  assert.equal(bounds.north, points.at(-1).latitude);
  assert.equal(bounds.east, points.at(-1).longitude);
});

test("une trace partielle puis complète produit une nouvelle signature de cadrage", () => {
  const buildTrace = (points) => ({ traceId: "arome:1000", model: { id: "arome" }, altitudeKey: "1000", calculatedAtIso: "2026-08-04T06:00:00Z", projection: { points } });
  const partial = buildTrace([{ latitude: 50.68, longitude: 3.08 }]);
  const complete = buildTrace([{ latitude: 50.68, longitude: 3.08 }, { latitude: 51.2, longitude: 4.1 }]);
  assert.notEqual(trajectoryContentKey([partial]), trajectoryContentKey([complete]));
});

test("une nouvelle analyse ouvre le fond classique sans espaces aériens", () => {
  const layers = newAnalysisLayerSettings();
  assert.equal(layers.satellite, false);
  assert.equal(layers.airspaces, false);
  assert.equal(layers.trajectories, true);
});

test("Prépa expose une gestion dédiée et un état sélectionné accessible des favoris", () => {
  const source = readFileSync(new URL("../components/prepare/TerrainSelector.tsx", import.meta.url), "utf8");
  assert.match(source, /Gérer les favoris/);
  assert.match(source, /Ajouter un favori/);
  assert.match(source, /Modifier/);
  assert.match(source, /Supprimer/);
  assert.match(source, /aria-selected=\{selected\}/);
});

test("la carte de confirmation est ouverte avant l'enregistrement du favori", () => {
  const source = readFileSync(new URL("../components/prepare/TerrainSelector.tsx", import.meta.url), "utf8");
  const mapSource = readFileSync(new URL("../components/prepare/LaunchPointMapDialog.tsx", import.meta.url), "utf8");
  assert.match(source, /setMapDraft\(\{ point: terrain/);
  assert.match(source, /Déplacez le point sur le lieu exact de décollage/);
  assert.match(mapSource, /draggable: true/);
  assert.match(mapSource, /map\.on\("click"/);
  assert.match(mapSource, /Utiliser ma position/);
});

test("l'Analyse restaure les sélections valides du brouillon sans réintroduire de limite", () => {
  const source = readFileSync(new URL("../map/page.tsx", import.meta.url), "utf8");
  assert.match(source, /weatherModelByProviderId\(preparation\?\.weatherModel \?\? stored\.request\.weatherModel\)/);
  assert.match(source, /normalizeAltitudeOptions\(preparation\?\.selectedAltitudes \?\? stored\.request\.altitudesAmslM\)/);
  assert.match(source, /setSelectedModels\(usableOfflineCache\?\.selectedModelIds \?\? restoredModels\)/);
  assert.match(source, /setSelectedAltitudes\(usableOfflineCache\?\.selectedAltitudes \?\? savedAltitudes\)/);
  assert.match(source, /Sélectionnez un modèle et une altitude\./);
});

test("l'Analyse sauvegarde un cache signé et ne le restaure hors ligne que pour la même requête", () => {
  const source = readFileSync(new URL("../map/page.tsx", import.meta.url), "utf8");
  assert.match(source, /saveWeatherAnalysis\(\{/);
  assert.match(source, /analysisKey: signature/);
  assert.match(source, /isUsableWeatherAnalysisCache\(cached, signature\)/);
  assert.match(source, /Hors ligne — analyse en cache du/);
  assert.match(source, /Hors ligne — une nouvelle projection nécessite une connexion réseau\./);
  assert.doesNotMatch(source, /Hors ligne — dernières trajectoires conservées/);
});

test("le mode Vol résout l'immatriculation depuis l'identifiant interne du ballon", () => {
  const source = readFileSync(new URL("../flight/page.tsx", import.meta.url), "utf8");
  assert.match(source, /resolvePreparationBalloon\(balloonRegistry\.balloons, selectedBalloonId, balloonRegistry\.activeBalloonId\)/);
  assert.match(source, /balloonRegistration: selectedBalloon\.registration/);
  assert.doesNotMatch(source, /balloonRegistration: selectedBalloonId/);
});

test("l'Analyse n'impose plus de maximum aux modèles ni aux altitudes", () => {
  const source = readFileSync(new URL("../map/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /MAX_ANALYSIS_(?:MODELS|ALTITUDES)/);
  assert.doesNotMatch(source, /Maximum \d+ (?:modèles|altitudes)/);
  assert.match(source, /selectedModels\.map/);
  assert.match(source, /altitudesAmslM: selectedAltitudes/);
});

test("la section NOTAM reste visible et annonce son état temporaire", () => {
  const source = readFileSync(new URL("../map/page.tsx", import.meta.url), "utf8");
  assert.match(source, />\s*NOTAM\s*</);
  assert.match(source, /Fonctionnalité en cours de développement/);
});

test("le cadrage final attend MapLibre idle et partage une seule fonction de fit", () => {
  const source = readFileSync(new URL("../components/PreparationMap.tsx", import.meta.url), "utf8");
  assert.match(source, /pointCount === 0/);
  assert.ok(source.indexOf("map.resize()") < source.indexOf('map.once("idle"'));
  assert.match(source, /lastCompletedTrajectoryFitKey\.current = fitKey/);
  assert.match(source, /fitVisibleTrajectoryBounds/);
  assert.match(source, /scheduleTrajectoryFit/);
  assert.match(source, /map\.off\("idle", handleIdle\)/);
  assert.equal(source.match(/map\.fitBounds/g).length, 1);
});

test("l'Analyse charge les espaces indépendamment de leur visibilité et réutilise C10 pour les lignes", () => {
  const page = readFileSync(new URL("../map/page.tsx", import.meta.url), "utf8");
  const map = readFileSync(new URL("../components/PreparationMap.tsx", import.meta.url), "utf8");
  assert.match(page, /explorationEnabled: viewport !== null/);
  assert.match(page, /selectTrajectoryAirspaces/);
  assert.match(page, /coverageStatus: trajectoryTouchesRussia \? "PARTIAL" : airspaceCoverage\.visibleCoverage\.status/);
  assert.match(page, /airspaceSummary\.coverageNotice/);
  const summary = readFileSync(new URL("./preparationAirspaceSummary.ts", import.meta.url), "utf8");
  assert.match(summary, /coverageStatus !== "COMPLETE"/);
  assert.match(summary, /Zones potentielles détectées/);
  assert.match(map, /PowerLineRuntime/);
  assert.match(map, /<PowerLineWarning enabled=\{showPowerLines\} state=\{powerLineState\}/);
  assert.match(map, /POWER_LINES_SOURCE/);
  assert.match(page, /const \[showPowerLines, setShowPowerLines\] = useState\(false\)/);
  assert.match(page, />\s*Lignes électriques\s*</);
  assert.match(map, /showPowerLines \? "visible" : "none"/);
  assert.match(map, /if \(!showPowerLines\) powerLineRuntimeRef\.current\?\.stopLines\(\)/);
  assert.match(map, /trace\.projection\.points\.at\(-1\)/);
  assert.match(map, /\.slice\(0, 9\)/);
});

test("le sélecteur de date garde une zone native desktop complète et un focus visible", () => {
  const page = readFileSync(new URL("../prepare/page.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../prepare/Prepare.module.css", import.meta.url), "utf8");
  assert.match(page, /className=\{styles\.dateInput\}/);
  assert.match(page, /styles\.dateField/);
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(css, /\.dateInput::\-webkit-calendar-picker-indicator[\s\S]*inset: 0/);
  assert.match(css, /\.dateField:focus-within/);
});

test("Prépa affiche deux steppers facultatifs en m\/s sans clavier", () => {
  const source = readFileSync(new URL("../prepare/page.tsx", import.meta.url), "utf8");
  assert.match(source, /ascentRateMps/);
  assert.match(source, /descentRateMps/);
  assert.match(source, /stepVerticalRateMps/);
  assert.doesNotMatch(source, /ascentRateMPerMin/);
  assert.match(source, /m\/s/);
  assert.match(source, /disabled=\{magnitude === 10\}/);
  assert.match(source, /pb-\[calc\(82px\+env\(safe-area-inset-bottom\)\)\]/);
  assert.match(source, /mt-2 flex min-h-14 w-full/);
});

test("Prépa calcule lever et coucher avec la date et les coordonnées exactes du terrain", () => {
  const source = readFileSync(new URL("../prepare/page.tsx", import.meta.url), "utf8");
  assert.match(source, /calculateSunTimes\(/);
  assert.match(source, /form\.launchSite\.latitude/);
  assert.match(source, /form\.launchSite\.longitude/);
  assert.match(source, /resolvedOptions\(\)\.timeZone/);
  assert.match(source, /Lever \{sunTimes\.sunrise\}/);
  assert.match(source, /Coucher \{sunTimes\.sunset\}/);
});

test("l'Analyse transmet les deux taux convertis au moteur existant", () => {
  const source = readFileSync(new URL("../map/page.tsx", import.meta.url), "utf8");
  assert.match(source, /config\.request\.climbRateMps/);
  assert.match(source, /config\.request\.descentRateMps/);
});
