import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setRuntimeAuthSnapshot, setIsolatedPreviewScopeActive } from "./auth/dataScopeRuntime.ts";
import {
  DEFAULT_UNIT_PREFERENCES,
  celsiusToFahrenheit,
  feetToMetres,
  formatFlightAltitude,
  formatFlightDistance,
  formatFlightSpeed,
  formatWeatherTemperature,
  formatWeatherWind,
  kilometresToNauticalMiles,
  kmhToKnots,
  metresToFeet,
  nauticalMilesToKilometres,
  preserveOfficialAviationUnit,
} from "./unitPreferences.ts";
import { massInUnit, kilogramsFromInput, massInputValue, formatMass, presentMassText } from "./massPresentation.ts";
import { loadUnitPreferences, saveUnitPreferences, normalizeUnitPreferences } from "./unitPreferencesStorage.ts";

const user = (id) => ({ id, email: `${id}@example.com`, firstName: "", lastName: "" });
function storage() { const values = new Map(); return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) }; }

test("les valeurs par défaut conservent les unités françaises actuelles", () => {
  globalThis.localStorage = storage();
  setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: user("default") });
  assert.deepEqual(loadUnitPreferences(), DEFAULT_UNIT_PREFERENCES);
  delete globalThis.localStorage;
});

test("les unités météo et instruments restent indépendantes et persistantes", () => {
  globalThis.localStorage = storage();
  setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: user("pilot") });
  saveUnitPreferences({ massUnit: "lb", weather: { windSpeedUnit: "kt", temperatureUnit: "°F" }, flightInstruments: { speedUnit: "km/h", altitudeUnit: "ft", distanceUnit: "NM" } });
  assert.deepEqual(loadUnitPreferences(), { timeFormat: "24h", massUnit: "lb", weather: { windSpeedUnit: "kt", temperatureUnit: "°F" }, flightInstruments: { speedUnit: "km/h", altitudeUnit: "ft", distanceUnit: "NM" } });
  delete globalThis.localStorage;
});

test("les conversions et formatters centraux sont exacts sans modifier les sources", () => {
  assert.equal(kmhToKnots(18.52), 10);
  assert.ok(Math.abs(metresToFeet(100) - 328.0839895) < 1e-7);
  assert.ok(Math.abs(feetToMetres(328.0839895) - 100) < 1e-7);
  assert.equal(kilometresToNauticalMiles(18.52), 10);
  assert.equal(nauticalMilesToKilometres(10), 18.52);
  assert.equal(celsiusToFahrenheit(20), 68);
  assert.equal(formatWeatherWind(18.52, "kt"), "10 kt");
  assert.equal(formatWeatherTemperature(20, "°F"), "68 °F");
  assert.equal(formatFlightSpeed(18.52, "kt"), "10 kt");
  assert.equal(formatFlightAltitude(100, "ft"), "328 ft");
  assert.equal(formatFlightDistance(18.52, "NM"), "10.0 NM");
});

test("USER et GUEST restaurent strictement leurs propres préférences", () => {
  globalThis.localStorage = storage();
  setIsolatedPreviewScopeActive(false);
  setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: user("A") });
  saveUnitPreferences({ weather: { windSpeedUnit: "kt", temperatureUnit: "°F" }, flightInstruments: { speedUnit: "kt", altitudeUnit: "ft", distanceUnit: "NM" } });
  setRuntimeAuthSnapshot({ state: "SIGNED_OUT", user: null });
  setIsolatedPreviewScopeActive(true);
  assert.deepEqual(loadUnitPreferences(), DEFAULT_UNIT_PREFERENCES);
  saveUnitPreferences({ ...DEFAULT_UNIT_PREFERENCES, weather: { ...DEFAULT_UNIT_PREFERENCES.weather, temperatureUnit: "°F" } });
  setIsolatedPreviewScopeActive(false);
  setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: user("A") });
  assert.deepEqual(loadUnitPreferences().flightInstruments, { speedUnit: "kt", altitudeUnit: "ft", distanceUnit: "NM" });
  setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: user("B") });
  assert.deepEqual(loadUnitPreferences(), DEFAULT_UNIT_PREFERENCES);
  delete globalThis.localStorage;
});

test("les conventions aéronautiques officielles restent hors des préférences pilote", () => {
  assert.equal(preserveOfficialAviationUnit("SFC → 2500 ft"), "SFC → 2500 ft");
  assert.equal(preserveOfficialAviationUnit("1500 ft → FL65"), "1500 ft → FL65");
  const settings = readFileSync(new URL("../more/settings/units/page.tsx", import.meta.url), "utf8");
  assert.match(settings, /t\("originalUnits"\)/);
});

test("Les anciennes préférences et les unités inconnues restent en kg", () => {
  assert.equal(normalizeUnitPreferences({}).massUnit, "kg");
  assert.equal(normalizeUnitPreferences({ massUnit: "invalid" }).massUnit, "kg");
  assert.equal(normalizeUnitPreferences({ massUnit: "lb" }).massUnit, "lb");
  assert.equal(DEFAULT_UNIT_PREFERENCES.massUnit, "kg");
});

test("Masse : conversion exacte des saisies, arrondi réservé à la présentation", () => {
  assert.equal(kilogramsFromInput("1", "lb"), "0.45359237");
  assert.equal(Number(kilogramsFromInput("2,5", "lb")), 2.5 * 0.45359237);
  assert.equal(kilogramsFromInput("12,5", "kg"), "12,5");
  assert.equal(kilogramsFromInput("", "lb"), "");
  assert.equal(massInputValue("", "lb"), "");
  assert.equal(massInputValue("0.45359237", "lb"), "1");
  assert.equal(formatMass(100, "lb", "en-GB"), "220.46 lb");
  assert.equal(formatMass(100, "lb", "fr-FR"), "220,46 lb");
  assert.equal(presentMassText("MTOM 952 kg", "lb", "en-GB"), "MTOM 2,098.8 lb");
  assert.equal(presentMassText("MTOM 952 kg", "kg", "en-GB"), "MTOM 952 kg");
  for (const limit of [476, 952, 1247, 1999, 2494]) {
    for (const delta of [-0.001, 0, 0.001]) {
      const kg = limit + delta;
      const pounds = massInUnit(kg, "lb");
      const restored = Number(kilogramsFromInput(String(pounds), "lb"));
      assert.ok(Math.abs(restored - kg) < 1e-10);
      if (delta !== 0) assert.equal(Math.sign(restored - limit), Math.sign(delta));
    }
  }
  assert.notEqual(formatMass(0.001, "lb", "en-GB"), "0 lb");
});

test("format horaire indépendant des unités, isolé par pilote et compatible avec les anciennes préférences", () => {
  globalThis.localStorage = storage();
  try {
    const select = id => setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: user(id) });
    select("clock-A");
    saveUnitPreferences({ ...DEFAULT_UNIT_PREFERENCES, massUnit: "lb", timeFormat: "12h" });
    select("clock-B");
    assert.equal(loadUnitPreferences().timeFormat, "24h");
    select("clock-A");
    assert.equal(loadUnitPreferences().timeFormat, "12h");
    assert.equal(loadUnitPreferences().massUnit, "lb");
    assert.equal(normalizeUnitPreferences({}).timeFormat, "24h");
    assert.equal(normalizeUnitPreferences({ timeFormat: "invalid" }).timeFormat, "24h");
  } finally {
    delete globalThis.localStorage;
  }
});
