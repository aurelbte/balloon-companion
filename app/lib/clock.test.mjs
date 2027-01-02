import assert from "node:assert/strict";
import test from "node:test";
import { confirmedDepartureZone, clockParts, formatClock, toCivilTime } from "./clock.ts";
import { civilDateTimeToIso } from "./timeZone.ts";

test("minuit, midi et retour à la saisie civile 24 h", () => {
  for (const [time, expected] of [["00:00", "12:00 AM"], ["12:00", "12:00 PM"], ["23:59", "11:59 PM"]]) {
    assert.equal(formatClock(time, "12h"), expected);
    assert.equal(formatClock(time, "24h"), time);
    const parts = clockParts(time);
    assert.equal(toCivilTime(parts.time, parts.period), time);
  }
  assert.equal(toCivilTime("12:00", ""), "");
  assert.equal(toCivilTime("13:00", "PM"), "");
  assert.equal(toCivilTime("10:60", "AM"), "");
  for (const value of ["18:30 UTC", "18:30Z", "18:30+01:00", "18:30 GMT", "06:30 PM"]) {
    assert.equal(formatClock(value, "12h"), value);
  }
});

test("Prépa : date UTC, heure inexistante et heure répétée selon le fuseau du départ", () => {
  const paris = (date, time) => civilDateTimeToIso(date, time, "Europe/Paris");
  assert.equal(paris("2027-01-02", "00:00"), "2027-01-01T23:00:00.000Z");
  assert.equal(paris("2027-03-28", "02:30"), null);
  assert.equal(paris("2027-03-28", "03:30"), "2027-03-28T01:30:00.000Z");
  assert.equal(paris("2027-10-31", "02:30"), null);
  assert.equal(paris("2027-10-31", "03:30"), "2027-10-31T02:30:00.000Z");
  assert.equal(civilDateTimeToIso("2027-10-31", "02:30", "Europe/London"), "2027-10-31T02:30:00.000Z");
});

test("Prépa : le fuseau du site prévaut, le fuseau de l’appareil exige un accord explicite", () => {
  const device = "Europe/Paris";
  assert.equal(confirmedDepartureZone(undefined, device, null), undefined);
  assert.equal(confirmedDepartureZone(undefined, device, "Europe/London"), undefined);
  assert.equal(confirmedDepartureZone(undefined, device, device), device);
  assert.equal(confirmedDepartureZone("Africa/Casablanca", device, device), "Africa/Casablanca");
});
