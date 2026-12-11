import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { GpsDiagnosticSession, readGpsDiagnosticReport, saveGpsDiagnosticReport } from "./gpsDiagnosticExport.ts";

test("rapport GPS local : délais distincts, précision et écritures en attente, sans coordonnées", () => {
  const session = new GpsDiagnosticSession("test", 1000);
  session.fix({ at: 1100, timestamp: 1000, horizontal: 5, vertical: null });
  session.event({ kind: "hidden", at: 1500 });
  session.event({ kind: "visible", at: 14_000 });
  session.event({ kind: "watch-error", at: 14_050, errorCode: 3 });
  session.event({ kind: "watch-restart", at: 14_100 });
  session.fix({ at: 14_600, timestamp: 14_500, horizontal: 15, vertical: 8, resumed: true });
  const counters = { callbacksReceived: 3, confirmedWrites: 1, recordedPoints: 2, pendingWrites: 2, rejections: { APP_HIDDEN: 1 } };
  const report = session.report(counters, null);
  assert.deepEqual(report.gpsInterruptions, [{ at: 14_600, gapMs: 13_500, afterVisibleMs: 600, afterRestartMs: 500 }]);
  assert.deepEqual(report.accuracyMeters, {
    horizontal: { count: 2, minMeters: 5, maxMeters: 15, meanMeters: 10 },
    vertical: { count: 1, minMeters: 8, maxMeters: 8, meanMeters: 8 },
  });
  assert.equal(report.counters.pendingWrites, 2);
  assert.equal(report.awaitingFirstFix, false);
  assert.doesNotMatch(JSON.stringify(report), /latitude|longitude|token|password/);
});

test("l'historique final reste accessible par vol après rechargement et pose une borne par session", () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const first = new GpsDiagnosticSession("first", 0);
  for (let i=0; i<300; i++) first.event({ kind: "hidden", at: i });
  const completed = first.report(null, 600);
  saveGpsDiagnosticReport(storage, completed);
  assert.equal(completed.visibilityAndWatchEvents.length, 256);
  assert.equal(completed.omittedEvents, 44);
  assert.equal(completed.awaitingFirstFix, true);
  assert.deepEqual(readGpsDiagnosticReport(storage), completed);
  const second = new GpsDiagnosticSession("second", 700).report(null, 1000);
  saveGpsDiagnosticReport(storage, second);
  assert.deepEqual(readGpsDiagnosticReport(storage), second);
  assert.deepEqual(readGpsDiagnosticReport(storage, "first"), completed);
  assert.equal(readGpsDiagnosticReport(storage, "not-found"), null);
});

test("les pages de trace exposent l’export Preview avec l’identifiant du vol affiché", () => {
  const journal = readFileSync(new URL("../components/journal/JournalFlightDetail.tsx", import.meta.url), "utf8");
  const replay = readFileSync(new URL("../flights/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(journal, /const sourceFlightId = [^;]*\.sourceFlightId \?\? flight\.id/);
  assert.match(journal, /GPS_LOCAL_PREVIEW && flight.origin !== "MANUAL" && flight.origin !== "DEMO" && <GpsDiagnosticExportButton key=\{sourceFlightId\} flightId=\{sourceFlightId\}/);
  assert.match(replay, /GPS_LOCAL_PREVIEW && flight.status === "COMPLETED"[\s\S]*?<GpsDiagnosticExportButton key=\{flight\.id\} flightId=\{flight\.id\}/);
});
