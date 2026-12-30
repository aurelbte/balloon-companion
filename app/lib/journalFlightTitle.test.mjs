import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGeneratedFlightTitle,
  editableFlightLocations,
  buildFactualFlightLabel,
  formatJournalTakeoffTime,
  getJournalFlightDisplayTitle,
  selectFlightPlaceName,
  withoutCustomFlightTitle,
} from "./journalFlightTitle.ts";

const flight = {
  id: "flight-1", departure: "LFQQ", arrival: "Mérignies", takeoffTime: "06:45",
  date: "4 août 2026", dateIso: "2026-08-04", balloonRegistration: "F-HLFM",
  durationMinutes: 52, distanceKm: 17.8, landingTime: "07:37", maxAltitudeM: 900,
  maxSpeedKmh: 25, notes: null, statistics: {}, points: [],
};

test("la priorité de lieu n'utilise l'ICAO que pour un aérodrome explicitement identifié", () => {
  assert.equal(selectFlightPlaceName({ icaoCode: "lfqo", municipality: "Bondues", identifiedAerodrome: true }, "Départ inconnu"), "LFQO");
  assert.equal(selectFlightPlaceName({ icaoCode: "LFQO", municipality: "Bondues" }, "Départ inconnu"), "Bondues");
  assert.equal(selectFlightPlaceName({ aerodromeName: "Aérodrome de Lille", identifiedAerodrome: true }, "Départ inconnu"), "Aérodrome de Lille");
  assert.equal(selectFlightPlaceName({ preparedSiteName: "Terrain club" }, "Départ inconnu"), "Terrain club");
  assert.equal(selectFlightPlaceName({}, "Arrivée inconnue"), "Arrivée inconnue");
});

test("le titre automatique sépare la route de l'heure factuelle", () => {
  assert.equal(buildGeneratedFlightTitle(flight), "LFQQ → Mérignies");
  assert.equal(buildFactualFlightLabel(flight), "LFQQ → Mérignies · 06:45");
  assert.equal(buildFactualFlightLabel({ ...flight, takeoffTime: "19:33" }), "LFQQ → Mérignies · 19:33");
  assert.equal(buildGeneratedFlightTitle({ ...flight, balloonRegistration: "F-XXXX" }), buildGeneratedFlightTitle(flight));
});

test("l'heure est issue du timestamp et le fuseau est maîtrisé", () => {
  const startedAt = Date.parse("2026-08-04T04:45:00.000Z");
  assert.equal(formatJournalTakeoffTime(startedAt, "Europe/Paris"), "06:45");
  assert.equal(formatJournalTakeoffTime(startedAt, "UTC"), "04:45");
});

test("le titre personnalisé est prioritaire et peut être rétabli", () => {
  const customized = { ...flight, generatedTitle: buildGeneratedFlightTitle(flight), customTitle: "Vol du matin avec élève" };
  assert.equal(getJournalFlightDisplayTitle(customized), "Vol du matin avec élève");
  assert.equal(getJournalFlightDisplayTitle(withoutCustomFlightTitle(customized)), "LFQQ → Mérignies");
});


test("Les deux champs reprennent les lieux sans découper un ancien titre libre", () => {
  const legacy = { ...flight, customTitle: "Vol du matin avec élève" };
  assert.deepEqual(editableFlightLocations(legacy, legacy.customTitle), {
    departure: "LFQQ", arrival: "Mérignies", legacyTitle: legacy.customTitle,
  });
  assert.equal(getJournalFlightDisplayTitle(legacy), legacy.customTitle);
  const title = buildGeneratedFlightTitle({ departure: " Bondues ", arrival: " Croix " });
  assert.deepEqual(editableFlightLocations(flight, title), { departure: "Bondues", arrival: "Croix", legacyTitle: undefined });
  assert.equal(getJournalFlightDisplayTitle(withoutCustomFlightTitle({ ...flight, customTitle: title })), "LFQQ → Mérignies");
});

test("les anciens libellés automatiques sont raccourcis sans toucher au titre personnalisé", () => {
  const old = { ...flight, departure: "Proximité de Lille", arrival: "Proximité de Croix",
    generatedTitle: "Proximité de Lille → Proximité de Croix" };
  assert.equal(buildGeneratedFlightTitle(old), "Lille → Croix");
  assert.equal(getJournalFlightDisplayTitle(old), "Lille → Croix");
  assert.equal(getJournalFlightDisplayTitle({ ...old, customTitle: old.generatedTitle }), old.generatedTitle);
});
