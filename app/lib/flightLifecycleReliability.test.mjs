import { decodeGpsEntry } from "./gpsJournalFormat.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import ts from "typescript";
import { createRecordedFlight, finalizeRecordedFlight, geoPointToRecordedFlightPoint } from "./recordedFlight.ts";
import { MemoryRecordedFlightStorage } from "./recordedFlightStorage.ts";
import { CloudBackfillService } from "./cloudBackfillService.ts";
import { FLIGHT_LOCATIONS_TIMEOUT_MS } from "./reverseGeocoding.ts";
import { MemorySyncOutboxStorage } from "./syncOutbox.ts";
import { navigateToFlightCompletion } from "./flightCompletionNavigation.ts";

const require = createRequire(import.meta.url);
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

// Execute the real hook bodies with a deterministic hook dispatcher. Browser
// callbacks, timers and storage failures are controlled; domain code is real.
function loadModule(relative, mocks = {}) {
  const path = resolve(dirname(new URL(import.meta.url).pathname), relative);
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  const localRequire = (id) => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    return id.startsWith(".") ? require(resolve(dirname(path), id.endsWith(".ts") ? id : `${id}.ts`)) : require(id);
  };
  new Function("require", "module", "exports", outputText)(localRequire, module, module.exports);
  return module.exports;
}

function hookDispatcher() {
  const slots = [];
  let cursor = 0;
  let pending = [];
  const changed = (a, b) => !a || a.length !== b.length || a.some((value, index) => value !== b[index]);
  return {
    react: {
      useState(initial) {
        const index = cursor++;
        slots[index] ??= { value: typeof initial === "function" ? initial() : initial };
        return [slots[index].value, (value) => { slots[index].value = typeof value === "function" ? value(slots[index].value) : value; }];
      },
      useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
      useCallback(callback, deps) { const index = cursor++; if (changed(slots[index]?.deps, deps)) slots[index] = { value: callback, deps }; return slots[index].value; },
      useEffect(effect, deps) {
        const index = cursor++;
        if (changed(slots[index]?.deps, deps)) {
          const previous = slots[index];
          slots[index] = { deps, cleanup: previous?.cleanup };
          pending.push(() => { previous?.cleanup?.(); slots[index].cleanup = effect(); });
        }
      },
    },
    render(hook) { cursor = 0; const result = hook(); const effects = pending; pending = []; effects.forEach((effect) => effect()); return result; },
    unmount() { slots.forEach((slot) => slot?.cleanup?.()); },
  };
}

function browser(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 100_000 });
  const doc = new EventTarget();
  doc.visibilityState = "visible";
  const win = new EventTarget();
  win.setInterval = (...args) => setInterval(...args);
  win.clearInterval = (...args) => clearInterval(...args);
  win.setTimeout = (...args) => setTimeout(...args);
  win.clearTimeout = (...args) => clearTimeout(...args);
  for (const [key, value] of Object.entries({ window: win, document: doc })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  t.mock.method(console, "error", () => {});
  return { doc, visibility(value) { doc.visibilityState = value; doc.dispatchEvent(new Event("visibilitychange")); } };
}

const point = (timestamp = Date.now()) => ({ latitude: 50.8, longitude: 2.68, altitude: 100, accuracy: 5, speed: 3, heading: 45, timestamp });

async function tracking(t, storage = new MemoryRecordedFlightStorage(), extra = {}) {
  const hooks = hookDispatcher();
  t.after(() => hooks.unmount());
  browser(t);
  const journal = [];
  const { useFlightTracking } = loadModule("../hooks/useFlightTracking.ts", {
    react: hooks.react,
    "../lib/flightLocationEnrichment": loadModule("./flightLocationEnrichment.ts", {
      "./auth/dataScopeRuntime.ts": { getRuntimeDataScope: () => "GUEST" },
      "./flightCompletionStorage.ts": { enrichJournalFlightLocations: () => true, loadFlightCompletionState: () => ({ journalFlights: [] }) },
    }),
    "../lib/flightCompletionStorage": { persistRecordedFlightInJournal: (flight) => { journal.push(flight); return { persisted: true }; }, enrichJournalFlightLocations: () => {} },
    "../lib/flightSessionStorage": { loadFlightSession: () => null },
    "../lib/preparationDraftStorage": { loadPreparationDraft: () => null },
    "../lib/auth/dataScopeRuntime": { getRuntimeDataScope: () => "GUEST" },
    ...extra,
  });
  const render = () => hooks.render(() => useFlightTracking({ storage }));
  render(); await flush();
  return { render, storage, journal, current: render() };
}

test("vario live : utilise la qualité classifiée plutôt que les fixes GPS bruts", async (t) => {
  const h = await tracking(t);
  await h.current.startTracking({ ...point(), verticalAccuracy: 8 });
  for (const [offset, altitude] of [[1_000, 102], [2_000, 104]]) {
    h.render().addPoint({ ...point(100_000 + offset), altitude, verticalAccuracy: 8 });
  }
  assert.equal(h.render().metrics.verticalSpeed, 2);
  h.render().addPoint({ ...point(103_000), altitude: 130, verticalAccuracy: 8 });
  assert.equal(h.render().activeFlight.points.at(-1).quality, "SUSPECT");
  assert.equal(h.render().metrics.verticalSpeed, null);
});

test("offline : départ connecté, perte réseau, commit local puis navigation HTML de finalisation", async (t) => {
  const h = await tracking(t);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const network = { onLine: true };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: network });
  t.after(() => previous ? Object.defineProperty(globalThis, "navigator", previous) : delete globalThis.navigator);
  const browserNavigations = [], routerNavigations = [];
  window.location = { assign: (path) => browserNavigations.push(path) };
  const router = { push: (path) => routerNavigations.push(path) };
  navigateToFlightCompletion("/flight/complete?flightId=online", router);
  assert.deepEqual(routerNavigations, ["/flight/complete?flightId=online"]);
  assert.equal(await h.current.startTracking({ ...point(), verticalAccuracy: 8 }), true);
  const flightId = h.render().activeFlight.id;
  network.onLine = false;
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  h.render().addPoint({ ...point(101_000), altitude: 102, verticalAccuracy: 8 });
  const completed = await h.render().stopTracking();
  assert.equal(completed.id, flightId);
  assert.equal(completed.status, "COMPLETED");
  assert.equal(await h.storage.getActiveFlight(), null);
  assert.equal((await h.storage.getFlight(flightId)).points.length, 2);
  assert.equal(h.journal[0].id, flightId);
  navigateToFlightCompletion(`/flight/complete?flightId=${completed.id}`, router);
  assert.deepEqual(browserNavigations, [`/flight/complete?flightId=${flightId}`]);
  assert.equal(h.render().status, "stopped");
});

test("ignorer conserve le verrou, l'identité et la trace récupérables", async (t) => {
  const storage = new MemoryRecordedFlightStorage();
  const flight = createRecordedFlight({ id: "old", startedAt: 1_000 });
  await storage.saveActiveFlight(flight);
  const h = await tracking(t, storage);
  h.current.ignoreInterruptedFlight();
  assert.equal(await h.render().startTracking(point()), false);
  assert.equal(h.render().recoverableFlight.id, "old");
  assert.equal((await storage.getActiveFlight()).id, "old");
  await assert.rejects(storage.saveActiveFlight(createRecordedFlight({ id: "new" })));
  assert.equal(await h.render().abandonInterruptedFlight(), true);
  assert.equal(await h.render().startTracking(point()), true);
});

test("départ confirmé seulement après le commit local, doubles clics coalescés", async (t) => {
  const storage = new MemoryRecordedFlightStorage();
  const gate = deferred();
  const save = storage.saveActiveFlight.bind(storage);
  let writes = 0;
  storage.saveActiveFlight = async (flight) => { writes++; await gate.promise; await save(flight); };
  const h = await tracking(t, storage);
  const first = h.current.startTracking(point());
  await flush();
  assert.equal(h.render().isTracking, false);
  assert.equal(await h.render().startTracking(point()), false);
  assert.equal(writes, 1);
  gate.resolve();
  assert.equal(await first, true);
  assert.equal(h.render().activeFlight.id, (await storage.getActiveFlight()).id);
});

test("lecture IndexedDB indisponible refuse le départ et reste Ready", async (t) => {
  const storage = new MemoryRecordedFlightStorage();
  storage.getActiveFlight = async () => { throw new Error("IndexedDB unavailable"); };
  const h = await tracking(t, storage);
  assert.equal(await h.current.startTracking(point()), false);
  assert.equal(h.render().status, "ready");
  assert.equal(h.render().activeFlight, null);
  assert.ok(h.render().storageError);
});

test("première écriture refusée : aucune session démarrée, nouvel essai possible", async (t) => {
  const storage = new MemoryRecordedFlightStorage();
  const save = storage.saveActiveFlight.bind(storage);
  storage.saveActiveFlight = async () => { throw new Error("QuotaExceededError"); };
  const h = await tracking(t, storage);
  h.current.markAcquiring();
  assert.equal(await h.render().startTracking(point()), false);
  assert.equal(h.render().status, "ready");
  assert.equal(await storage.getActiveFlight(), null);
  storage.saveActiveFlight = save;
  assert.equal(await h.render().startTracking(point()), true);
});

test("récupération : fin au dernier point, pas à la réouverture du lendemain", async (t) => {
  const storage = new MemoryRecordedFlightStorage();
  await storage.saveActiveFlight({ ...createRecordedFlight({ id: "interrupted", startedAt: 1_000 }), points: [point(1_000), point(61_000)] });
  const h = await tracking(t, storage);
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  t.mock.timers.tick(86_400_000);
  const completed = await h.current.completeInterruptedFlight();
  assert.equal(completed.endedAt, 61_000);
  assert.equal(completed.summary.durationSeconds, 60);
  assert.equal(await storage.getActiveFlight(), null);
});

test("récupération sans point : estimation limitée au début enregistré", async (t) => {
  const storage = new MemoryRecordedFlightStorage();
  await storage.saveActiveFlight(createRecordedFlight({ id: "no-fix", startedAt: 1_000 }));
  const h = await tracking(t, storage);
  assert.equal((await h.current.completeInterruptedFlight()).endedAt, 1_000);
});

test("fin locale immédiate malgré géocodage bloqué, sans résurrection par les timers", async (t) => {
  const h = await tracking(t);
  let signal;
  t.mock.method(globalThis, "fetch", (_url, options) => { signal = options.signal; return new Promise(() => {}); });
  await h.current.startTracking(point());
  const first = h.render().stopTracking();
  const second = h.render().stopTracking();
  const completed = await first;
  assert.equal((await second).id, completed.id);
  assert.equal(h.render().status, "stopped");
  assert.equal(h.journal.length, 1);
  assert.equal(await h.storage.getActiveFlight(), null);
  assert.equal(completed.endLocationLabel, "Arrivée inconnue");
  await flush();
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(FLIGHT_LOCATIONS_TIMEOUT_MS); await flush();
  assert.equal(signal.aborted, true);
  assert.equal(await h.storage.getActiveFlight(), null);
  assert.equal((await h.storage.listFlights()).length, 1);
});

test("échec de commit final : vol actif conservé, fin réessayable", async (t) => {
  const storage = new MemoryRecordedFlightStorage();
  const complete = storage.completeFlight.bind(storage);
  const h = await tracking(t, storage);
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  await h.current.startTracking(point());
  storage.completeFlight = async () => { throw new Error("transaction aborted"); };
  assert.equal(await h.render().stopTracking(), null);
  assert.equal(h.render().isTracking, true);
  assert.equal((await storage.getActiveFlight()).status, "RECORDING");
  storage.completeFlight = complete;
  assert.ok(await h.render().stopTracking());
  assert.equal(h.render().isTracking, false);
});

test("ancien activeFlight COMPLETED rendu visible sans recalcul ni doublon", async (t) => {
  const storage = new MemoryRecordedFlightStorage();
  const completed = finalizeRecordedFlight(createRecordedFlight({ id: "old-bug", startedAt: 1_000 }), 61_000);
  await storage.saveActiveFlight(completed);
  const h = await tracking(t, storage);
  assert.equal(h.current.completedFlight.endedAt, 61_000);
  assert.equal(await storage.getActiveFlight(), null);
  assert.equal((await storage.listFlights()).length, 1);
  assert.equal(h.journal[0].id, "old-bug");
});

test("ancien COMPLETED : réparation en échec reste visible et peut être réessayée", async (t) => {
  const storage = new MemoryRecordedFlightStorage();
  const completed = finalizeRecordedFlight(createRecordedFlight({ id: "old-bug", startedAt: 1_000 }), 61_000);
  await storage.saveActiveFlight(completed);
  const complete = storage.completeFlight.bind(storage);
  storage.completeFlight = async () => { throw new Error("unavailable"); };
  const h = await tracking(t, storage);
  assert.equal(h.current.recoverableFlight.status, "COMPLETED");
  h.current.resumeInterruptedFlight();
  assert.equal(h.render().isTracking, false);
  assert.equal(await h.render().startTracking(point()), false);
  storage.completeFlight = complete;
  assert.equal((await h.render().completeInterruptedFlight()).endedAt, 61_000);
});

function gps(t, options = {}) {
  const hooks = hookDispatcher();
  t.after(() => hooks.unmount());
  const env = browser(t);
  let nextId = 0;
  const watches = new Map();
  const active = new Set();
  const geolocation = {
    watchPosition(success, error) { const id = ++nextId; watches.set(id, { success, error }); active.add(id); return id; },
    clearWatch(id) { active.delete(id); },
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { geolocation } });
  t.after(() => Object.defineProperty(globalThis, "navigator", descriptor));
  const { useGeolocation } = loadModule("../hooks/useGeolocation.ts", { react: hooks.react });
  const render = () => hooks.render(() => useGeolocation(options));
  return { ...env, render, current: render(), watches, active, count: () => nextId,
    error(id, code) { watches.get(id).error({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }); },
    fix(id, timestamp = Date.now()) { watches.get(id).success({ timestamp, coords: { ...point(timestamp), altitudeAccuracy: 5 } }); },
  };
}

for (const code of [2, 3]) test(`GPS erreur transitoire ${code} : retry unique, callbacks anciens ignorés`, (t) => {
  const h = gps(t);
  h.current.requestPermission(); h.fix(1);
  h.error(1, code); h.error(1, code);
  h.render().requestPermission();
  assert.equal(h.active.size, 0);
  t.mock.timers.tick(1_999); assert.equal(h.count(), 1);
  t.mock.timers.tick(1); assert.equal(h.count(), 2);
  assert.equal(h.active.size, 1);
  h.error(1, 1); // An obsolete permission callback must not stop watcher 2.
  h.fix(2);
  assert.equal(h.render().state, "active");
  t.mock.timers.tick(11_000);
  assert.equal(h.render().isStale, true);
  h.fix(2);
  assert.equal(h.render().isStale, false);
});

test("GPS permission refusée terminale, arrêt explicite annule tout retry", (t) => {
  const h = gps(t);
  h.current.requestPermission(); h.error(1, 1);
  h.visibility("hidden"); h.visibility("visible");
  t.mock.timers.tick(30_000);
  assert.equal(h.count(), 1);
  assert.equal(h.render().state, "permission_denied");
  h.render().requestPermission(); h.error(2, 3);
  h.render().stopTracking();
  t.mock.timers.tick(30_000); h.visibility("visible");
  assert.equal(h.count(), 2);
  assert.equal(h.active.size, 0);
});

test("GPS retour au premier plan réarme un watcher absent ou périmé, jamais deux", (t) => {
  const h = gps(t);
  h.current.requestPermission(); h.fix(1);
  h.visibility("hidden"); h.error(1, 3);
  t.mock.timers.tick(15_000);
  assert.equal(h.count(), 1);
  h.visibility("visible"); assert.equal(h.count(), 2);
  h.fix(2); h.visibility("visible"); assert.equal(h.count(), 2);
  h.visibility("hidden"); t.mock.timers.tick(15_000); h.visibility("visible");
  assert.equal(h.count(), 3);
  assert.equal(h.active.size, 1);
});

// Minimal transactional IDB double: runs actual storage callbacks and commits
// their writes together, or discards the transaction on abort.
function database() {
  let stores = new Map([["activeFlight", new Map()], ["flights", new Map()], ["gpsJournal", new Map()]]);
  let fail = false;
  return {
    abortNext() { fail = true; },
    transaction() {
      const copy = structuredClone(stores);
      let pending = 0, aborted = false;
      const transaction = {
        objectStore(name) {
          const map = copy.get(name);
          const read = (getValue) => {
            const request = {};
            pending++;
            queueMicrotask(() => { request.result = getValue(); if (!aborted) request.onsuccess?.(); pending--; finish(); });
            return request;
          };
          return {
            get(key) { return read(() => map.get(key)); },
            index(name) {
              return {
                getAll(value) { return read(() => [...map.values()].filter((row) => row[name] === value)); },
                getAllKeys(value) { return read(() => [...map].filter(([, row]) => row[name] === value).map(([key]) => key)); },
              };
            },
            put(value) { map.set(value.key ?? value.id, structuredClone(value)); },
            add(value) {
              assert.equal(map.has(value.key), false);
              map.set(value.key, structuredClone(value));
            },
            delete(key) { map.delete(key); },
          };
        },
        abort() { aborted = true; queueMicrotask(() => transaction.onabort?.()); },
      };
      function finish() {
        if (pending || aborted) return;
        if (fail) { fail = false; transaction.abort(); return; }
        stores = copy;
        transaction.oncomplete?.();
      }
      queueMicrotask(finish);
      return transaction;
    },
    read(store, key) { return stores.get(store).get(key); },
  };
}

for (const mode of ["reject", "blocked", "false"]) test(`commit IndexedDB indépendant des files Cloud/R2 (${mode})`, async () => {
  const queue = () => mode === "blocked" ? new Promise(() => {}) : mode === "false" ? Promise.resolve(false) : Promise.reject(new Error("queue unavailable"));
  const { IndexedDbRecordedFlightStorage } = loadModule("./recordedFlightStorage.ts", {
    "./auth/dataScopeRuntime.ts": { getRuntimeDataScope: () => "USER:pilot" },
    "./syncOutbox.ts": { enqueueLocalSyncMutation: queue },
    "./flightTrackQueue.ts": { enqueueFlightTrackJob: queue, IndexedDbFlightTrackQueueStorage: class {} },
  });
  const db = database();
  const storage = new IndexedDbRecordedFlightStorage();
  storage.scope = "USER:pilot";
  storage.database = async () => db;
  const flight = { ...createRecordedFlight({ id: "local", startedAt: 1_000 }), points: [point(1_000)] };
  await storage.saveActiveFlight(flight);
  await storage.completeFlight(finalizeRecordedFlight(flight, 61_000));
  assert.equal(db.read("activeFlight", "current"), undefined);
  assert.equal(db.read("flights", "local").status, "COMPLETED");
  await flush();
  assert.equal(db.read("activeFlight", "current"), undefined);
  await assert.rejects(storage.saveActiveFlight(flight));
});

test("IndexedDB : pas d'écrasement d'un autre actif, abort final sans perte", async () => {
  const { IndexedDbRecordedFlightStorage } = loadModule("./recordedFlightStorage.ts", {
    "./auth/dataScopeRuntime.ts": { getRuntimeDataScope: () => "GUEST" },
    "./syncOutbox.ts": { enqueueLocalSyncMutation: async () => true },
  });
  const db = database();
  const storage = new IndexedDbRecordedFlightStorage();
  storage.database = async () => db;
  const old = createRecordedFlight({ id: "old", startedAt: 1_000 });
  await storage.saveActiveFlight(old);
  await assert.rejects(storage.saveActiveFlight(createRecordedFlight({ id: "new" })));
  assert.equal(db.read("activeFlight", "current").flight.id, "old");
  db.abortNext();
  await assert.rejects(storage.completeFlight(finalizeRecordedFlight(old, 61_000)));
  assert.equal(db.read("activeFlight", "current").flight.status, "RECORDING");
  assert.equal(db.read("flights", "old"), undefined);
  // Late enrichment/import of another flight cannot clear the ongoing one.
  await storage.completeFlight(finalizeRecordedFlight(createRecordedFlight({ id: "other" })));
  assert.equal(db.read("activeFlight", "current").flight.id, "old");
});

test("backfill existant réenfile un vol terminé dont l'enqueue initial avait échoué", async () => {
  const outbox = new MemorySyncOutboxStorage();
  const service = new CloudBackfillService({
    scope: "USER:pilot", getScope: () => "USER:pilot", isOnline: () => true,
    getOnlineUserId: async () => "pilot", listCandidates: async () => [{ entityType: "flight", entityId: "local" }],
    findExistingCloud: async () => new Set(), outbox,
  });
  assert.equal((await service.run()).enqueued, 1);
  assert.equal((await service.run()).pendingPreserved, 1);
  assert.equal((await outbox.list()).length, 1);
});

test("un échec de projection Journal après commit ne fait pas échouer la fin", async (t) => {
  const h = await tracking(t, undefined, {
    "../lib/flightCompletionStorage": {
      persistRecordedFlightInJournal() { throw new Error("Journal unavailable"); },
      enrichJournalFlightLocations() {},
    },
  });
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  await h.current.startTracking(point());
  assert.ok(await h.render().stopTracking());
  assert.equal(h.render().status, "stopped");
  assert.equal(await h.storage.getActiveFlight(), null);
});

test("enrichissement tardif : préserve notes et nouveau vol actif, ne ressuscite pas une suppression", async () => {
  const { IndexedDbRecordedFlightStorage } = loadModule("./recordedFlightStorage.ts", {
    "./auth/dataScopeRuntime.ts": { getRuntimeDataScope: () => "GUEST" },
    "./syncOutbox.ts": { enqueueLocalSyncMutation: async () => true },
  });
  const db = database();
  const storage = new IndexedDbRecordedFlightStorage();
  storage.database = async () => db;
  const completed = { ...finalizeRecordedFlight(createRecordedFlight({ id: "old" })), notes: "Saisi pendant la requête" };
  await storage.completeFlight(completed);
  await storage.saveActiveFlight(createRecordedFlight({ id: "new" }));
  const updated = await storage.updateFlightLocations("old", { startLocationLabel: "Départ", endLocationLabel: "Arrivée", generatedTitle: "Départ → Arrivée" });
  assert.equal(updated.notes, completed.notes);
  assert.deepEqual(updated.points, completed.points);
  assert.equal(updated.endedAt, completed.endedAt);
  assert.equal(db.read("activeFlight", "current").flight.id, "new");
  assert.equal(await storage.updateFlightLocations("deleted", { startLocationLabel: "Départ" }), null);
  assert.equal(db.read("flights", "deleted"), undefined);
});

test("compatibilité legacy : un vol terminé n'est jamais réécrit dans activeFlight", async (t) => {
  const storage = new MemoryRecordedFlightStorage();
  let writes = 0;
  storage.saveActiveFlight = async () => { writes++; throw new Error("Unexpected active write"); };
  const h = await tracking(t, storage, {
    "../lib/flightSessionStorage": { loadFlightSession: () => ({
      version: 1, status: "stopped", startTime: 1_000, savedAt: 61_000,
      points: [point(1_000), point(61_000)],
    }) },
  });
  assert.equal(writes, 0);
  assert.equal(h.current.completedFlight.endedAt, 61_000);
  assert.equal((await storage.listFlights()).length, 1);
  assert.equal(await storage.getActiveFlight(), null);
});

test("watchdog GPS : trois relances silencieuses, pause en arrière-plan, reprise via pageshow", (t) => {
  const events = [];
  const h = gps(t, { recoverSilentWatch: true, onAcquisition: (event) => events.push(event) });
  h.current.requestPermission();
  for (let i = 0; i < 5; i++) t.mock.timers.tick(11_000);
  assert.equal(h.count(), 4);
  h.visibility("hidden");
  h.fix(4);
  t.mock.timers.tick(60_000);
  assert.equal(h.count(), 4);
  h.doc.visibilityState = "visible";
  window.dispatchEvent(new Event("pageshow"));
  assert.equal(h.count(), 5);
  h.fix(4);
  h.fix(5);
  assert.deepEqual(events.map((event) => event.callback?.rejection ?? event.kind),
    ["interruption", "APP_HIDDEN", "OBSOLETE_WATCH", "callback"]);
  assert.equal(h.active.size, 1);
});

function indexedGpsStorage(db) {
  const { IndexedDbRecordedFlightStorage } = loadModule("./recordedFlightStorage.ts", {
    "./auth/dataScopeRuntime.ts": { getRuntimeDataScope: () => "GUEST" },
    "./syncOutbox.ts": { enqueueLocalSyncMutation: async () => true },
  });
  const storage = new IndexedDbRecordedFlightStorage();
  storage.scope = "GUEST";
  storage.database = async () => db;
  return storage;
}

function callback(id, timestamp, rejection) {
  const raw = { ...point(timestamp), verticalAccuracy: 8 };
  return { kind: "callback", callback: { id, receivedAt: timestamp, raw, source: "web", rejection } };
}

test("les rafales GPS sont archivées sans rendu React et une rupture survit aux rejets", async (t) => {
  const db = database();
  const storage = indexedGpsStorage(db);
  const h = await tracking(t, storage);
  assert.equal(await h.current.startTracking(point(100_000)), true);
  const ingest = h.current.acceptGpsEvent;
  ingest(callback("first", 101_000));
  ingest({ kind: "interruption" });
  ingest(callback("rejected", 102_000, "INACCURATE"));
  ingest(callback("duplicate", 101_000));
  ingest(callback("resume", 103_000));
  ingest(callback("resume", 103_000)); // Replay of the same delivered event.
  ingest(callback("next", 104_000));
  const runtime = h.render();
  assert.deepEqual(runtime.activeFlight.points.map((p) => p.timestamp),
    [100_000, 101_000, 103_000, 104_000]);
  assert.equal(runtime.activeFlight.points[2].firstFixAfterResume, true);
  assert.equal(runtime.activeFlight.points[2].deltaTimeSincePreviousPoint, 2_000);
  assert.notEqual(runtime.activeFlight.points[1].segmentId, runtime.activeFlight.points[2].segmentId);
  assert.equal(runtime.activeFlight.points[2].segmentId, runtime.activeFlight.points[3].segmentId);
  assert.equal(runtime.getGpsDiagnostics().callbacksReceived, 5);
  assert.equal(runtime.getGpsDiagnostics().confirmedWrites, 0);
  assert.ok(await runtime.stopTracking());
  const id = runtime.activeFlight.id;
  assert.deepEqual(await storage.getGpsJournalDiagnostics(id), {
    callbacksReceived: 5, confirmedWrites: 5, recordedPoints: 3,
    rejections: { INACCURATE: 1, STRICT_DUPLICATE: 1 },
  });
  assert.equal(decodeGpsEntry("rejected", db.read("gpsJournal", JSON.stringify([id, "rejected"]))).callback.raw.timestamp, 102_000);
});

test("append IndexedDB atomique, reprise idempotente et protection contre un écrivain obsolète", async () => {
  const db = database();
  const first = indexedGpsStorage(db);
  const second = indexedGpsStorage(db);
  const initial = geoPointToRecordedFlightPoint(point(100_000));
  const flight = createRecordedFlight({ id: "gps-test", startedAt: initial.timestamp, firstPoint: initial });
  await first.beginGpsRecording(flight);
  const event = callback("durable", 101_000).callback;
  const entry = { id: event.id, callback: event, result: { point: geoPointToRecordedFlightPoint(event.raw) } };
  db.abortNext();
  await assert.rejects(first.appendGpsJournal(flight.id, [entry]));
  assert.equal((await second.getActiveFlight()).points.length, 1);
  await first.appendGpsJournal(flight.id, [entry, entry]);
  await first.appendGpsJournal(flight.id, [entry]);
  assert.equal((await first.getGpsJournalDiagnostics(flight.id)).confirmedWrites, 1);
  await assert.rejects(second.beginGpsRecording(flight)); // Revision changed since read.
  const recovered = await second.getActiveFlight();
  assert.deepEqual(recovered.points.map(({ timestamp }) => timestamp), [100_000, 101_000]);
  assert.deepEqual(await second.beginGpsRecording(recovered), ["durable"]);
  await assert.rejects(first.appendGpsJournal(flight.id, [entry]));
  await assert.rejects(first.saveActiveFlight(flight));
  await assert.rejects(first.completeFlight(finalizeRecordedFlight(flight)));
  await assert.rejects(first.clearActiveFlight(flight.id));
  await second.appendGpsJournal(flight.id, [entry]);
  assert.equal((await second.getGpsJournalDiagnostics(flight.id)).confirmedWrites, 1);
  assert.equal((await second.getActiveFlight()).points.length, 2);
});

test("vol actif historique sans journal : reprise sans réécriture des coordonnées historiques", async () => {
  const db = database();
  const storage = indexedGpsStorage(db);
  const points = [100_000, 105_000].map((time) => geoPointToRecordedFlightPoint(point(time)));
  const old = { ...createRecordedFlight({ id: "legacy", startedAt: 100_000 }), points };
  await storage.saveActiveFlight(old);
  assert.deepEqual(await storage.getActiveFlight(), old);
  assert.deepEqual(await storage.beginGpsRecording(old), []);
  assert.deepEqual(await storage.getActiveFlight(), old);
});

test("réouverture du runtime : queue récupérée en lecture, reprise explicite et rupture conservée", async (t) => {
  const db = database();
  const prior = indexedGpsStorage(db);
  const reopened = indexedGpsStorage(db);
  const base = createRecordedFlight({ id: "reopen", startedAt: 100_000 });
  await prior.beginGpsRecording(base);
  const event = callback("before-crash", 101_000).callback;
  await prior.appendGpsJournal(base.id, [{ id: event.id, callback: event, result: { point: geoPointToRecordedFlightPoint(event.raw) } }]);
  const h = await tracking(t, reopened);
  assert.equal(h.current.storageError, null);
  assert.deepEqual(h.current.recoverableFlight.points.map(({ timestamp }) => timestamp), [101_000]);
  assert.equal((await prior.getActiveFlight()).status, "RECORDING");
  h.current.resumeInterruptedFlight();
  await new Promise((resolve) => setImmediate(resolve));
  const runtime = h.render();
  assert.equal(runtime.isTracking, true);
  runtime.acceptGpsEvent(callback("before-crash", 101_000));
  runtime.acceptGpsEvent(callback("new-duplicate", 101_000));
  runtime.acceptGpsEvent(callback("after-crash", 102_000));
  assert.equal(runtime.getGpsDiagnostics().callbacksReceived, 2);
  const completed = await runtime.stopTracking();
  assert.deepEqual(completed.points.map(({ timestamp }) => timestamp), [101_000, 102_000]);
  assert.equal(completed.points.at(-1).firstFixAfterResume, true);
  assert.equal((await reopened.getGpsJournalDiagnostics(base.id)).confirmedWrites, 3);
});

test("un arrêt échoué rejoue les callbacks livrés pendant la transaction dans leur ordre", async (t) => {
  const storage = indexedGpsStorage(database());
  const h = await tracking(t, storage);
  assert.ok(await h.current.startTracking(point(100_000)));
  const runtime = h.render();
  const gate = deferred();
  const complete = storage.completeFlight.bind(storage);
  storage.completeFlight = async () => gate.promise;
  const stopping = runtime.stopTracking();
  runtime.acceptGpsEvent(callback("during-1", 101_000));
  runtime.acceptGpsEvent({ kind: "interruption" });
  runtime.acceptGpsEvent(callback("during-2", 102_000));
  gate.reject(new Error("transaction annulée"));
  assert.equal(await stopping, null);
  const resumed = h.render();
  assert.equal(resumed.isTracking, true);
  assert.deepEqual(resumed.activeFlight.points.map(p => p.timestamp), [100_000,101_000,102_000]);
  assert.equal(resumed.activeFlight.points.at(-1).firstFixAfterResume, true);
  storage.completeFlight = complete;
  assert.equal((await resumed.stopTracking()).points.length, 3);
});

test("quota : arrêt explicite en mode dégradé, réouverture et suppression du journal", async (t) => {
  const db = database();
  const storage = indexedGpsStorage(db);
  const h = await tracking(t, storage);
  assert.ok(await h.current.startTracking(point(100_000)));
  const runtime = h.render();
  runtime.acceptGpsEvent(callback("durable", 101_000));
  t.mock.timers.tick(1_100);
  await new Promise(resolve => setImmediate(resolve));
  storage.appendGpsJournal = async () => { throw new DOMException("quota", "QuotaExceededError"); };
  runtime.acceptGpsEvent(callback("quota", 102_000));
  assert.equal(await runtime.stopTracking(), null);
  assert.match(h.render().storageError, /vol récupérable/);
  const completed = await runtime.stopTracking();
  assert.deepEqual(completed.points.map(p => p.timestamp), [100_000, 101_000]);
  assert.equal(completed.gpsCaptureLoss.unconfirmedCallbacks, 1);
  assert.deepEqual((await indexedGpsStorage(db).getFlight(completed.id)).points, completed.points);
  assert.equal(db.read("flights", completed.id).points.length, 0); // No second copy at quota.
  await storage.deleteFlight(completed.id);
  assert.equal(await storage.getFlight(completed.id), null);
  assert.equal((await storage.getGpsJournalDiagnostics(completed.id)).confirmedWrites, 0);
});

test("un onglet obsolète sort du mode enregistrement après reprise concurrente", async (t) => {
  const db = database();
  const owner = indexedGpsStorage(db);
  const next = indexedGpsStorage(db);
  const h = await tracking(t, owner);
  await h.current.startTracking(point(100_000));
  const runtime = h.render();
  await next.beginGpsRecording(await next.getActiveFlight());
  runtime.acceptGpsEvent(callback("ancienne-session", 101_000));
  t.mock.timers.tick(1_100);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.render().isTracking, false);
  assert.match(h.render().storageError, /autre onglet/);
  assert.equal((await next.getActiveFlight()).points.length, 1);
});

test("mouvement cockpit suspendu entre le passage en arrière-plan et le premier fix admissible", async (t) => {
  const h = await tracking(t);
  await h.current.startTracking({ ...point(100_000), speed: 0.3, heading: 10, verticalAccuracy: 8 });
  assert.equal(h.render().metrics.groundSpeed, 0.3);
  h.current.acceptGpsEvent({ kind: "interruption" });
  assert.equal(h.render().gpsMotionPaused, true);
  assert.equal(h.render().metrics.groundSpeed, null);
  const resumed = { ...point(106_184), altitude: 160, accuracy: 98.06, verticalAccuracy: 300, speed: 18, heading: 240 };
  h.current.addPoint(resumed);
  assert.equal(h.render().activeFlight.points.at(-1).speedMetersPerSecond, 18);
  assert.equal(h.render().metrics.heading, null);
  assert.equal(h.render().gpsMotionPaused, true);
  h.current.addPoint({ ...point(107_184), altitude: 102, verticalAccuracy: 8, speed: 0.3, heading: 0 });
  assert.equal(h.render().gpsMotionPaused, false);
  assert.equal(h.render().metrics.verticalSpeed, null);
  assert.equal(h.render().metrics.groundSpeed, 0.3);
  assert.equal(h.render().metrics.heading, 0);
});

test("interruption : vario immédiatement masqué, reprise après deux altitudes admissibles", async (t) => {
  const h = await tracking(t);
  const fix = (timestamp, altitude, verticalAccuracy = 8) => ({ ...point(timestamp), altitude, verticalAccuracy });
  await h.current.startTracking(fix(100_000, 100));
  h.render().addPoint(fix(101_000, 102));
  assert.equal(h.render().metrics.verticalSpeed, 2);
  h.current.acceptGpsEvent({ kind: "interruption" });
  assert.equal(h.render().metrics.verticalSpeed, null);
  assert.equal(h.render().metrics.altitude, null);
  h.render().addPoint(fix(102_000, 103));
  assert.equal(h.render().metrics.verticalSpeed, null);
  h.render().addPoint(fix(103_000, 900, 300));
  assert.equal(h.render().metrics.altitude, null);
  assert.equal(h.render().metrics.groundSpeed, 3);
  assert.equal(h.render().metrics.heading, 45);
  assert.equal(h.render().activeFlight.points.at(-1).altitudeMeters, 900);
  h.render().addPoint(fix(104_000, 104, 25));
  assert.equal(h.render().metrics.altitude, 104);
  assert.equal(h.render().metrics.verticalSpeed, null);
  h.render().addPoint(fix(105_000, 106, 25));
  assert.equal(h.render().metrics.verticalSpeed, 2);
  h.render().addPoint(fix(106_000, 108, 25.01));
  assert.equal(h.render().metrics.altitude, null);
  assert.equal(h.render().metrics.verticalSpeed, null);
});
