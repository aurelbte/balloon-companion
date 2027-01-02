import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../components/journal/JournalFlightDetail.tsx", import.meta.url), "utf8");

test("toute la tuile Export ouvre le dialogue au toucher et au clavier", () => {
  assert.match(source, /aria-label=\{t\("exportOptions"\)\}/);
  assert.match(source, /onClick=\{\(\) => setExportDialogOpen\(true\)\}/);
  assert.match(source, /event\.key === "Enter" \|\| event\.key === " "/);
  assert.match(source, /<FlightExportDialog/);
});

test("le dialogue expose le souvenir PDF, GPX et BCFLIGHT", () => {
  const dialog = readFileSync(new URL("../components/journal/FlightExportDialog.tsx", import.meta.url), "utf8");
  assert.match(dialog, /t\("passengerKeepsake"\)/);
  assert.match(dialog, /onPreparePassengerMemory/);
  assert.doesNotMatch(dialog, /Bientôt disponible/);
  assert.match(dialog, /t\("gpxTrack"\)/);
  assert.match(dialog, /t\("bcFile"\)/);
  assert.match(source, /await exportGpx\(recordedFlight/);
  assert.match(source, /await exportBcFlight\(await loadExportFlight\(\)\)/);
  assert.match(source, /<article className=\{`\$\{styles\.moduleCard\} \$\{styles\.moduleLink\}`\}/);
});

test("le souvenir ouvre une préparation avec durée modifiable avant génération", () => {
  const preparation = readFileSync(new URL("../components/journal/PassengerMemoryDialog.tsx", import.meta.url), "utf8");
  assert.match(preparation, /t\("keepsake"\)/);
  assert.match(preparation, /t\("flightDuration"\)/);
  assert.match(preparation, /t\("createKeepsake"\)/);
  assert.match(preparation, /safe-area-inset-bottom/);
  assert.match(source, /formatPassengerMemoryDuration\(passengerMemoryFlight\.summary\.durationSeconds\)/);
  assert.match(source, /pilot: auth\.user/);
});
