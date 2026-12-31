import assert from "node:assert/strict";
import test from "node:test";
import { DEVICE_IDENTITY_STORAGE_KEY, getOrCreateDeviceIdentity } from "./deviceIdentity.ts";
import { clearLocalAuthSession, LOCAL_AUTH_SESSION_STORAGE_KEY, restoreAuthSnapshot, saveLocalAuthSession } from "./session.ts";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function provider(restoredUser) {
  return {
    getCurrentUser: async () => restoredUser,
    signUp: async () => { throw new Error("not used"); },
    signIn: async () => { throw new Error("not used"); },
    signOut: async () => undefined,
    restoreSession: async () => restoredUser,
  };
}

const user = { id: "user-1", email: "pilot@example.com", firstName: "Ada", lastName: "Lovelace" };

test("le deviceId est généré une seule fois et persiste", () => {
  const storage = memoryStorage();
  let generations = 0;
  const first = getOrCreateDeviceIdentity(storage, {
    createId: () => `device-${++generations}`,
    now: () => "2026-08-10T08:00:00.000Z",
  });
  const second = getOrCreateDeviceIdentity(storage, {
    createId: () => `device-${++generations}`,
    now: () => "2026-08-10T09:00:00.000Z",
  });
  assert.equal(generations, 1);
  assert.equal(second.deviceId, first.deviceId);
  assert.equal(second.createdAt, first.createdAt);
  assert.equal(second.lastSeenAt, "2026-08-10T09:00:00.000Z");
  assert.equal(JSON.parse(storage.getItem(DEVICE_IDENTITY_STORAGE_KEY)).deviceId, first.deviceId);
});

test("une session provider simulée est restaurée en SIGNED_IN", async () => {
  const snapshot = await restoreAuthSnapshot({ provider: provider(user), storage: memoryStorage(), online: true });
  assert.deepEqual(snapshot, { state: "SIGNED_IN", user });
});

test("l'absence de compte produit SIGNED_OUT", async () => {
  const snapshot = await restoreAuthSnapshot({ provider: provider(null), storage: memoryStorage(), online: true });
  assert.deepEqual(snapshot, { state: "SIGNED_OUT", user: null });
});

test("une session locale existante permet OFFLINE_SESSION", async () => {
  const storage = memoryStorage();
  saveLocalAuthSession(storage, user);
  const snapshot = await restoreAuthSnapshot({ provider: provider(null), storage, online: false });
  assert.deepEqual(snapshot, { state: "OFFLINE_SESSION", user });
});

test("une restauration réseau temporairement en erreur conserve la session locale", async () => {
  const storage = memoryStorage();
  saveLocalAuthSession(storage, user);
  const failingProvider = { ...provider(null), restoreSession: async () => { throw new Error("NETWORK"); } };
  const snapshot = await restoreAuthSnapshot({ provider: failingProvider, storage, online: true });
  assert.deepEqual(snapshot, { state: "OFFLINE_SESSION", user });
  assert.equal(JSON.parse(storage.getItem(LOCAL_AUTH_SESSION_STORAGE_KEY)).id, user.id);
});

test("la déconnexion locale ne supprime que la session Auth", () => {
  const storage = memoryStorage();
  storage.setItem(LOCAL_AUTH_SESSION_STORAGE_KEY, JSON.stringify(user));
  storage.setItem("balloon-companion-flights", "vols");
  storage.setItem("balloon-companion-device", "deviceId");

  clearLocalAuthSession(storage);

  assert.equal(storage.getItem(LOCAL_AUTH_SESSION_STORAGE_KEY), null);
  assert.equal(storage.getItem("balloon-companion-flights"), "vols");
  assert.equal(storage.getItem("balloon-companion-device"), "deviceId");
});

test("une restauration périmée ne remplace ni n’efface la session locale du compte actif", async () => {
  const storage = memoryStorage();
  const active = { id: "active", email: "active@test.invalid", firstName: "A", lastName: "B" };
  for (const old of [null, { ...active, id: "old" }]) {
    const pending = restoreAuthSnapshot({ provider: provider(old), storage, online: true, isCurrent: () => false });
    saveLocalAuthSession(storage, active);
    assert.equal((await pending).state, "UNKNOWN");
    assert.deepEqual(JSON.parse(storage.getItem(LOCAL_AUTH_SESSION_STORAGE_KEY)), active);
  }
});

test("délai de restauration : priorité au compte local et aucune activation implicite", async () => {
  const storage = memoryStorage();
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const input = { provider: { ...provider(null), restoreSession: () => pending }, storage, online: true, timeoutMs: 5 };
  assert.deepEqual(await restoreAuthSnapshot(input), { state: "UNKNOWN", user: null });
  saveLocalAuthSession(storage, user);
  assert.deepEqual(await restoreAuthSnapshot(input), { state: "OFFLINE_SESSION", user });
  resolve({ ...user, id: "late" });
  await Promise.resolve();
  assert.deepEqual(JSON.parse(storage.getItem(LOCAL_AUTH_SESSION_STORAGE_KEY)), user);
});

test("un fournisseur sans session conserve le dernier compte connu pour la récupération locale", async () => {
  const storage = memoryStorage();
  saveLocalAuthSession(storage, user);
  assert.deepEqual(await restoreAuthSnapshot({ provider: provider(null), storage, online: true }), { state: "OFFLINE_SESSION", user });
  assert.deepEqual(await restoreAuthSnapshot({ provider: provider(null), storage, online: false }), { state: "OFFLINE_SESSION", user });
  clearLocalAuthSession(storage);
  assert.deepEqual(await restoreAuthSnapshot({ provider: provider(null), storage, online: false }), { state: "SIGNED_OUT", user: null });
});
