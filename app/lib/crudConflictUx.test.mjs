import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const runtimePath = new URL("../components/cloud/CloudSyncRuntime.tsx", import.meta.url);
const pagePath = new URL("../more/cloud-sync/page.tsx", import.meta.url);

import { CLOUD_SYNC_VERDICT_LABELS } from "./cloudSyncVerdict.ts";

test("l'UX expose les états et les deux choix sans identifiants techniques", async () => {
  const source = await readFile(pagePath, "utf8");
  assert.match(source, /CLOUD_SYNC_VERDICT_LABELS\[verdict.state\]/);
  assert.deepEqual(Object.values(CLOUD_SYNC_VERDICT_LABELS), [
    "Synchronisation en cours", "Modifications en attente", "Hors ligne — modifications en attente",
    "Erreur de synchronisation", "Conflit à résoudre", "État de synchronisation non vérifiable",
    "Données locales — non connecté", "Données synchronisables synchronisées",
  ]);
  for (const label of ["Garder ma version", "Utiliser la version Cloud"]) assert.match(source, new RegExp(label));
  assert.doesNotMatch(source, />mutationId</);
  assert.doesNotMatch(source, />revision</);
  assert.match(source, /retryCloudSyncThroughRuntimeController/);
  assert.doesNotMatch(source, /syncPendingMutations|syncMutationById|apply_cloud_sync_mutation/);
});

test("les helpers CRUD restent DEV targeted et réutilisent les primitives production", async () => {
  const source = await readFile(runtimePath, "utf8");
  assert.match(source, /const controlledApi = controlled \?/);
  assert.match(source, /resolveCrudConflictLocalWins:/);
  assert.match(source, /resolveCrudConflictServerWins:/);
  assert.match(source, /createBrowserCrudConflictResolver/);
});

test("l'abandon logbook attend le passage concurrent, nettoie son diagnostic puis réinspecte C1", async () => {
  const source = await readFile(pagePath, "utf8");
  assert.match(source, /await synchronizeCloudNowThroughRuntimeController\(\)\.catch\(\(\) => undefined\);\s*if \(orphanedChoice\.entityType === "logbook-entry"[\s\S]*await orphanedChoice\.cleanupDiagnostic\?\.\(\);\s*if \(inspectCloudSyncRuntimeControllerState\(\)\.scope === scope\) await synchronizeCloudNowThroughRuntimeController\(\)\.catch\(\(\) => undefined\);/);
});
