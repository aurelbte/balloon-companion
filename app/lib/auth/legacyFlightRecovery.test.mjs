import assert from "node:assert/strict";
import test from "node:test";
import { createRecordedFlight } from "../recordedFlight.ts";
import { RECORDED_FLIGHT_DB_NAME, RECORDED_FLIGHTS_STORE } from "../recordedFlightStorage.ts";
import { setRuntimeAuthSnapshot, scopedIndexedDbName, guestBusinessStorageKey } from "./dataScopeRuntime.ts";
import { memoryFactory, memoryStorage } from "./guestImportTestHarness.mjs";
import { readLegacyFlight, finishLegacyFlight } from "./legacyFlightRecovery.ts";
import { inspectGuestSources } from "./guestImportManifest.ts";
import { migrateGuestAndLegacyToUser } from "./guestToUserMigration.ts";
import { saveLocalDataMigrationDecision } from "./localDataMigrationDecision.ts";

const name = scopedIndexedDbName("GUEST", RECORDED_FLIGHT_DB_NAME);
const source = () => {
  const factory = memoryFactory();
  const db = factory.db(name);
  db.createObjectStore(RECORDED_FLIGHTS_STORE, { keyPath: "id" });
  const flight = createRecordedFlight({ id: "guest-1", startedAt: 1000 });
  flight.points.push({ latitude: 50, longitude: 3, timestamp: 2000, altitudeMeters: 100 });
  db.seed("activeFlight", { key: "current", flight }, "key");
  return { factory, db, flight, storage: memoryStorage() };
};

test("aucun vol ni base créés lors d’une lecture sans historique", async () => {
  const factory = memoryFactory();
  assert.equal(await readLegacyFlight(factory), null);
  assert.deepEqual(await factory.databases(), []);
});

test("l’ancien vol actif bloque tout import et se finalise dans son stockage d’origine", async () => {
  const { factory, db, flight, storage } = source();
  setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: { id: "A" } });
  const input = { factory, storage, userId: "A", deviceId: "D" };
  const inventory = await inspectGuestSources(storage, factory, () => {});
  assert.equal(inventory.activeFlights, 1);
  assert.equal(inventory.entries.length, 0);
  assert.equal((await migrateGuestAndLegacyToUser(input)).activeFlights, 1);
  const old = await readLegacyFlight(factory);
  assert.deepEqual(old, flight);
  const saved = await finishLegacyFlight(factory, old);
  assert.deepEqual(saved.points, flight.points);
  assert.equal(saved.endedAt, 2000);
  assert.equal(saved.status, "COMPLETED");
  assert.deepEqual(db.rows("activeFlight"), []);
  assert.deepEqual(db.rows(RECORDED_FLIGHTS_STORE), [saved]);
  assert.equal((await migrateGuestAndLegacyToUser(input)).state, "REVIEW_REQUIRED");
  assert.equal(factory.peek(scopedIndexedDbName("USER:A", RECORDED_FLIGHT_DB_NAME)), undefined);
});

test("concurrence et collision : aucune suppression de la trace active", async () => {
  const { factory, db, flight } = source();
  const old = await readLegacyFlight(factory);
  db.seed("activeFlight", { key: "current", flight: { ...flight, updatedAt: 3000 } }, "key");
  await assert.rejects(finishLegacyFlight(factory, old));
  const recent = await readLegacyFlight(factory);
  assert.equal(recent.updatedAt, 3000);
  db.seed(RECORDED_FLIGHTS_STORE, { ...flight, status: "COMPLETED" });
  await assert.rejects(finishLegacyFlight(factory, recent));
  assert.deepEqual(await readLegacyFlight(factory), recent);
  assert.equal(db.rows(RECORDED_FLIGHTS_STORE).length, 1);
});

test("favoris : aucune copie au login ni après une ancienne décision, consentement lié au lot", async () => {
  const factory = memoryFactory();
  const key = guestBusinessStorageKey("balloon-companion-favorite-launch-sites-v1");
  const storage = memoryStorage({ [key]: JSON.stringify({ favorites: [{ id: "a", name: "Terrain historique" }] }) });
  setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: { id: "A" } });
  const input = { userId: "A", deviceId: "D", factory, storage };
  const review = await migrateGuestAndLegacyToUser(input);
  assert.equal(review.state, "REVIEW_REQUIRED");
  assert.equal(review.entryCount, 1);
  const approval = { userId: "A", deviceId: "D", manifestId: review.manifestId, decision: "MIGRATION_APPROVED" };
  saveLocalDataMigrationDecision(storage, approval);
  assert.equal((await migrateGuestAndLegacyToUser(input)).state, "REVIEW_REQUIRED");
  assert.equal((await migrateGuestAndLegacyToUser({ ...input, deviceId: "other", approvedManifestId: review.manifestId })).state, "REVIEW_REQUIRED");
  storage.setItem(key, JSON.stringify({ favorites: [{ id: "a", name: "Terrain modifié" }] }));
  assert.equal((await migrateGuestAndLegacyToUser({ ...input, approvedManifestId: review.manifestId })).state, "SOURCE_CHANGED");
  assert.equal((await factory.databases()).length, 0);
  assert.equal(Object.keys(storage.snapshot()).some(name => name.startsWith("balloon-companion-user-data-")), false);
});

test("les anciennes clés et bases non reconnues sont signalées et restent intactes", async () => {
  const factory = memoryFactory();
  const storage = memoryStorage({ "balloon-companion-guest-data-v1:old": "legacy" });
  factory.db("other:guest");
  const result = await inspectGuestSources(storage, factory, () => {});
  assert.equal(result.retainedSources, 2);
  assert.equal(result.entries.length, 0);
  assert.equal(storage.getItem("balloon-companion-guest-data-v1:old"), "legacy");
});

test("une revendication interrompue ne reprend pas au prochain démarrage sans nouvelle action", async () => {
  const factory = memoryFactory();
  const storage = memoryStorage({ [guestBusinessStorageKey("balloon-companion-pilot-profile")]: JSON.stringify({ firstName: "Pilot" }) });
  setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: { id: "A" } });
  const input = { userId: "A", deviceId: "D", factory, storage };
  const proposal = await migrateGuestAndLegacyToUser(input);
  saveLocalDataMigrationDecision(storage, { userId: "A", deviceId: "D", manifestId: proposal.manifestId, decision: "MIGRATION_APPROVED" });
  await assert.rejects(migrateGuestAndLegacyToUser({
    ...input, approvedManifestId: proposal.manifestId, outbox: { enqueue: async () => { throw Error("interrupted"); } },
  }));
  const retry = await migrateGuestAndLegacyToUser(input);
  assert.equal(retry.state, "REVIEW_REQUIRED");
  assert.equal(retry.manifestId, proposal.manifestId);
  assert.equal(Object.keys(storage.snapshot()).some(name => name.startsWith("balloon-companion-user-data-")), false);
});
