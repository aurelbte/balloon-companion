import { invalidateCloudSyncVerdict } from "./cloudSyncVerdict.ts";
import { withSyncIntents, recoverIndexedDbSyncIntents, isLocalSyncDeleted, LOCAL_SYNC_DELETED, pendingSyncIntents } from "./durableSyncIntent.ts";
import type { SyncOutboxStorage } from "./syncOutbox.ts";
import {
  RECORDED_FLIGHT_SCHEMA_VERSION,
  type RecordedFlight,
} from "./recordedFlight.ts";
import { getRuntimeDataScope, scopedIndexedDbName } from "./auth/dataScopeRuntime.ts";
import type { LocalDataScope } from "./auth/dataScope.ts";
import { enqueueLocalSyncMutation } from "./syncOutbox.ts";
import { enqueueFlightTrackJob, IndexedDbFlightTrackQueueStorage } from "./flightTrackQueue.ts";

async function enqueueTrackJobForCurrentUser(flightId: string, operation: "UPLOAD" | "DELETE", scope: LocalDataScope | null = getRuntimeDataScope()): Promise<void> {
  if (!scope?.startsWith("USER:")) return;
  const userScope = scope as `USER:${string}`;
  await enqueueFlightTrackJob(new IndexedDbFlightTrackQueueStorage(userScope), { scope: userScope, flightId, operation });
}

export const RECORDED_FLIGHT_DB_NAME = "balloon-companion-flights";
const DATABASE_VERSION = 1;
export const RECORDED_FLIGHTS_STORE = "flights";
const DATABASE_NAME = RECORDED_FLIGHT_DB_NAME;
const FLIGHTS_STORE = RECORDED_FLIGHTS_STORE;
const ACTIVE_FLIGHT_STORE = "activeFlight";
const ACTIVE_FLIGHT_KEY = "current";

export type FlightLocationLabels = Pick<RecordedFlight, "startLocationLabel" | "endLocationLabel" | "generatedTitle">;

interface ActiveFlightRecord {
  key: typeof ACTIVE_FLIGHT_KEY;
  flight: RecordedFlight;
}

export type RecordedFlightRecoveryInspection = Readonly<{
  flight: RecordedFlight | null;
  rawRecordPresent: boolean;
  activeFlightWithSameId: boolean;
  matchingIntentIds: readonly string[];
}>;

export interface RecordedFlightStorage {
  getActiveFlight(): Promise<RecordedFlight | null>;
  saveActiveFlight(flight: RecordedFlight): Promise<void>;
  clearActiveFlight(): Promise<void>;
  completeFlight(flight: RecordedFlight): Promise<void>;
  getFlight(id: string): Promise<RecordedFlight | null>;
  listFlights(): Promise<RecordedFlight[]>;
  updateFlightNotes(id: string, notes: string | null): Promise<RecordedFlight | null>;
  updateFlightLocations(id: string, labels: FlightLocationLabels): Promise<RecordedFlight | null>;
  deleteFlight(id: string): Promise<void>;
}

type RecordedFlightDeletionDependencies = Readonly<{
  id: string;
  previous: RecordedFlight | null;
  scope: LocalDataScope | null;
  deleteLocal: () => Promise<void>;
  restoreLocal: (flight: RecordedFlight) => Promise<void>;
  enqueueDelete: () => Promise<boolean>;
}>;

export async function deleteRecordedFlightWithCloudMutation({
  previous,
  scope,
  deleteLocal,
  restoreLocal,
  enqueueDelete,
}: RecordedFlightDeletionDependencies): Promise<void> {
  await deleteLocal();
  if (await enqueueDelete() || !scope?.startsWith("USER:")) return;
  if (previous) await restoreLocal(previous);
  throw new Error("Mutation flight DELETE non persistée");
}

export function isRecordedFlight(value: unknown): value is RecordedFlight {
  if (!value || typeof value !== "object" || isLocalSyncDeleted(value)) return false;
  const flight = value as Partial<RecordedFlight>;
  return (
    typeof flight.id === "string" &&
    flight.id.length > 0 &&
    flight.schemaVersion === RECORDED_FLIGHT_SCHEMA_VERSION &&
    ["RECORDING", "COMPLETED", "INTERRUPTED"].includes(flight.status ?? "") &&
    typeof flight.startedAt === "number" &&
    Number.isFinite(flight.startedAt) &&
    (flight.endedAt === null ||
      (typeof flight.endedAt === "number" && Number.isFinite(flight.endedAt))) &&
    Array.isArray(flight.points) &&
    Boolean(flight.summary) &&
    typeof flight.createdAt === "number" &&
    typeof flight.updatedAt === "number"
  );
}

export function mergeRecordedFlightFromCloud(existing: RecordedFlight | null, cloud: RecordedFlight): RecordedFlight {
  return { ...cloud, points: existing?.points ?? [] };
}

export class MemoryRecordedFlightStorage implements RecordedFlightStorage {
  private activeFlight: RecordedFlight | null = null;
  private readonly flights = new Map<string, RecordedFlight>();

  async getActiveFlight() {
    return this.activeFlight;
  }
  async saveActiveFlight(flight: RecordedFlight) {
    if (this.activeFlight && this.activeFlight.id !== flight.id) throw new Error("Un autre vol actif est conservé");
    if (this.flights.has(flight.id)) throw new Error("Ce vol est déjà terminé");
    this.activeFlight = structuredClone(flight);
  }
  async clearActiveFlight() {
    this.activeFlight = null;
  }
  async completeFlight(flight: RecordedFlight) {
    this.flights.set(flight.id, structuredClone(flight));
    if (this.activeFlight?.id === flight.id) this.activeFlight = null;
  }
  async updateFlightLocations(id: string, labels: FlightLocationLabels) {
    const flight = this.flights.get(id);
    if (!flight) return null;
    const updated = { ...flight, ...labels, updatedAt: Date.now() };
    this.flights.set(id, structuredClone(updated));
    return updated;
  }
  async getFlight(id: string) {
    return this.flights.get(id) ?? null;
  }
  async listFlights() {
    return [...this.flights.values()].sort(
      (left, right) => right.startedAt - left.startedAt,
    );
  }
  async updateFlightNotes(id: string, notes: string | null) {
    const flight = this.flights.get(id);
    if (!flight) return null;
    const updated = { ...flight, updatedAt: Date.now() };
    if (notes) updated.notes = notes;
    else delete updated.notes;
    this.flights.set(id, structuredClone(updated));
    return structuredClone(updated);
  }
  async deleteFlight(id: string) {
    this.flights.delete(id);
  }
}

export class IndexedDbRecordedFlightStorage implements RecordedFlightStorage {
  private databasePromise: Promise<IDBDatabase> | null = null;
  private scope: LocalDataScope | null = null;

  private database(): Promise<IDBDatabase> {
    if (typeof indexedDB === "undefined") {
      return Promise.reject(new Error("IndexedDB indisponible"));
    }
    const operationScope = getRuntimeDataScope();
    if (this.scope && this.scope !== operationScope) return Promise.reject(new Error("SYNC_INTENT_SCOPE_MISMATCH"));
    this.scope ??= operationScope;
    if (!this.scope) return Promise.reject(new Error("Scope local indisponible"));
    this.databasePromise ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(scopedIndexedDbName(this.scope!, DATABASE_NAME), DATABASE_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(FLIGHTS_STORE)) {
          request.result.createObjectStore(FLIGHTS_STORE, { keyPath: "id" });
        }
        if (!request.result.objectStoreNames.contains(ACTIVE_FLIGHT_STORE)) {
          request.result.createObjectStore(ACTIVE_FLIGHT_STORE, {
            keyPath: "key",
          });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { this.databasePromise = null; reject(request.error); };
    });
    return this.databasePromise;
  }

  async getActiveFlight(): Promise<RecordedFlight | null> {
    const database = await this.database();
    const record = await new Promise<ActiveFlightRecord | undefined>(
      (resolve, reject) => {
        const request = database
          .transaction(ACTIVE_FLIGHT_STORE)
          .objectStore(ACTIVE_FLIGHT_STORE)
          .get(ACTIVE_FLIGHT_KEY);
        request.onsuccess = () =>
          resolve(request.result as ActiveFlightRecord | undefined);
        request.onerror = () => reject(request.error);
      },
    );
    return record && isRecordedFlight(record.flight) ? record.flight : null;
  }

  async saveActiveFlight(flight: RecordedFlight): Promise<void> {
    const database = await this.database();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction([ACTIVE_FLIGHT_STORE, FLIGHTS_STORE], "readwrite");
      const active = transaction.objectStore(ACTIVE_FLIGHT_STORE);
      const request = active.get(ACTIVE_FLIGHT_KEY);
      request.onsuccess = () => {
        // Check and write in the same transaction, including concurrent tabs.
        if (request.result && request.result.flight?.id !== flight.id) {
          transaction.abort();
          return;
        }
        const completed = transaction.objectStore(FLIGHTS_STORE).get(flight.id);
        completed.onsuccess = () => {
          if (completed.result) transaction.abort();
          else active.put({ key: ACTIVE_FLIGHT_KEY, flight } satisfies ActiveFlightRecord);
        };
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Un vol conservé empêche cette écriture"));
    });
  }

  async clearActiveFlight(): Promise<void> {
    const database = await this.database();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(
        ACTIVE_FLIGHT_STORE,
        "readwrite",
      );
      transaction.objectStore(ACTIVE_FLIGHT_STORE).delete(ACTIVE_FLIGHT_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  async completeFlight(flight: RecordedFlight): Promise<void> {
    const scope = getRuntimeDataScope(); if (!scope) throw new Error("Scope local indisponible");
    const database = await this.database();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(
        [FLIGHTS_STORE, ACTIVE_FLIGHT_STORE],
        "readwrite",
      );
      transaction.objectStore(FLIGHTS_STORE).put(withSyncIntents(flight, [{ entityType: "flight", entityId: flight.id, operation: "UPSERT" }], flight, scope));
      const active = transaction.objectStore(ACTIVE_FLIGHT_STORE);
      const request = active.get(ACTIVE_FLIGHT_KEY);
      request.onsuccess = () => {
        if (request.result?.flight?.id === flight.id) active.delete(ACTIVE_FLIGHT_KEY);
      };
      transaction.oncomplete = () => { invalidateCloudSyncVerdict(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    // The local transaction is the commit point. Existing backfill/track discovery
    // can reconstruct missing jobs from this durable flight after a queue failure.
    this.enqueueCompletedFlightBestEffort(flight, scope);
  }

  private enqueueCompletedFlightBestEffort(flight: RecordedFlight, scope: LocalDataScope): void {
    if (this.scope !== getRuntimeDataScope()) return;
    void Promise.resolve().then(() => {
      if (this.scope === getRuntimeDataScope()) return enqueueLocalSyncMutation("flight", flight.id, "UPSERT", scope);
    }).catch(() => undefined);
    if (flight.status === "COMPLETED" && flight.points.length > 0) {
      void enqueueTrackJobForCurrentUser(flight.id, "UPLOAD", scope).catch(() => undefined);
    }
  }

  async updateFlightLocations(id: string, labels: FlightLocationLabels): Promise<RecordedFlight | null> {
    const scope = getRuntimeDataScope(); if (!scope) throw new Error("Scope local indisponible");
    const database = await this.database();
    const updated = await new Promise<RecordedFlight | null>((resolve, reject) => {
      const transaction = database.transaction(FLIGHTS_STORE, "readwrite");
      const store = transaction.objectStore(FLIGHTS_STORE);
      let updated: RecordedFlight | null = null;
      const request = store.get(id);
      request.onsuccess = () => {
        if (!isRecordedFlight(request.result)) return;
        // Patch labels only: never resurrect a deleted flight or overwrite notes.
        updated = withSyncIntents({ ...request.result, ...labels, updatedAt: Date.now() }, [{ entityType: "flight", entityId: id, operation: "UPSERT" }], request.result, scope);
        store.put(updated);
      };
      transaction.oncomplete = () => { invalidateCloudSyncVerdict(); resolve(updated); };
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    if (updated && this.scope === getRuntimeDataScope()) {
      void Promise.resolve().then(() => {
        if (this.scope === getRuntimeDataScope()) return enqueueLocalSyncMutation("flight", id, "UPSERT", scope);
      }).catch(() => undefined);
    }
    return updated;
  }

  async getFlight(id: string): Promise<RecordedFlight | null> {
    const database = await this.database();
    const value = await new Promise<unknown>((resolve, reject) => {
      const request = database
        .transaction(FLIGHTS_STORE)
        .objectStore(FLIGHTS_STORE)
        .get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return isRecordedFlight(value) ? value : null;
  }

  async inspectForBlockedMutationResolution(id: string): Promise<RecordedFlightRecoveryInspection> {
    const database = await this.database();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction([FLIGHTS_STORE, ACTIVE_FLIGHT_STORE]);
      const flightRequest = transaction.objectStore(FLIGHTS_STORE).get(id);
      const activeRequest = transaction.objectStore(ACTIVE_FLIGHT_STORE).get(ACTIVE_FLIGHT_KEY);
      transaction.oncomplete = () => {
        const raw = flightRequest.result as unknown;
        const active = activeRequest.result as ActiveFlightRecord | undefined;
        resolve({
          flight: isRecordedFlight(raw) ? raw : null,
          rawRecordPresent: raw !== undefined,
          activeFlightWithSameId: active?.flight?.id === id,
          matchingIntentIds: pendingSyncIntents(raw)
            .filter((intent) => intent.entityType === "flight" && intent.entityId === id)
            .map(({ mutationId }) => mutationId),
        });
      };
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  async listFlights(): Promise<RecordedFlight[]> {
    const database = await this.database();
    const values = await new Promise<unknown[]>((resolve, reject) => {
      const request = database
        .transaction(FLIGHTS_STORE)
        .objectStore(FLIGHTS_STORE)
        .getAll();
      request.onsuccess = () => resolve(request.result as unknown[]);
      request.onerror = () => reject(request.error);
    });
    return values
      .filter(isRecordedFlight)
      .sort((left, right) => right.startedAt - left.startedAt);
  }

  /** Pull-only persistence. It preserves a device trace and never enqueues. */
  async applyFromCloudWithoutEnqueue(scope: `USER:${string}`, id: string, flight: RecordedFlight | null): Promise<boolean> {
    if (getRuntimeDataScope() !== scope) return false;
    const database = await this.database();
    const existing = flight ? await this.getFlight(id) : null;
    const value = flight ? mergeRecordedFlightFromCloud(existing, flight) : null;
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(FLIGHTS_STORE, "readwrite");
      if (value) transaction.objectStore(FLIGHTS_STORE).put(value);
      else transaction.objectStore(FLIGHTS_STORE).delete(id);
      transaction.oncomplete = () => { invalidateCloudSyncVerdict(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    return true;
  }

  /** Track-download-only hydration. Never overwrites a non-empty device trace and never enqueues. */
  async hydrateTrackFromCloudWithoutEnqueue(scope: `USER:${string}`, id: string, points: RecordedFlight["points"]): Promise<boolean> {
    if (getRuntimeDataScope() !== scope || points.length === 0) return false;
    const database = await this.database();
    const existing = await this.getFlight(id);
    if (!existing) return false;
    if (existing.points.length > 0) return true;
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(FLIGHTS_STORE, "readwrite");
      transaction.objectStore(FLIGHTS_STORE).put({ ...existing, points: points.map((point) => ({ ...point })) });
      transaction.oncomplete = () => { invalidateCloudSyncVerdict(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    return true;
  }

  async updateFlightNotes(id: string, notes: string | null): Promise<RecordedFlight | null> {
    const scope = getRuntimeDataScope(); if (!scope) throw new Error("Scope local indisponible");
    const database = await this.database();
    const updated = await new Promise<RecordedFlight | null>((resolve, reject) => {
      const transaction = database.transaction(FLIGHTS_STORE, "readwrite");
      const store = transaction.objectStore(FLIGHTS_STORE);
      let updated: RecordedFlight | null = null;
      const request = store.get(id);
      request.onsuccess = () => {
        if (!isRecordedFlight(request.result)) return;
        updated = withSyncIntents({ ...request.result, updatedAt: Date.now() }, [{ entityType: "flight", entityId: id, operation: "UPSERT" }], request.result, scope);
        if (notes) updated.notes = notes;
        else delete updated.notes;
        store.put(updated);
      };
      transaction.oncomplete = () => { invalidateCloudSyncVerdict(); resolve(updated); };
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    if (updated) await enqueueLocalSyncMutation("flight", id, "UPSERT", scope);
    return updated;
  }

  async recoverSyncIntents(scope: `USER:${string}`, outbox: SyncOutboxStorage, signal?: AbortSignal): Promise<void> {
    if (getRuntimeDataScope() !== scope) throw new Error("SYNC_INTENT_USER_SWITCH");
    if ((this.scope && this.scope !== scope) || outbox.getScope?.() !== scope) throw new Error("SYNC_INTENT_SCOPE_MISMATCH");
    const database = await this.database();
    if (this.scope !== scope || (database.name && database.name !== scopedIndexedDbName(scope, DATABASE_NAME))) throw new Error("SYNC_INTENT_SCOPE_MISMATCH");
    await recoverIndexedDbSyncIntents(database, FLIGHTS_STORE, scope, outbox, 30_000, signal);
  }

  async deleteFlight(id: string): Promise<void> {
    const scope = getRuntimeDataScope(); if (!scope) throw new Error("Scope local indisponible");
    const database = await this.database();
    const previous = await this.getFlight(id);
    if (!previous) return;
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(FLIGHTS_STORE, "readwrite");
      const store = transaction.objectStore(FLIGHTS_STORE);
      if (scope === "GUEST") store.delete(id);
      else store.put(withSyncIntents({ id, [LOCAL_SYNC_DELETED]: true }, [{ entityType: "flight", entityId: id, operation: "DELETE" }], previous, scope));
      transaction.oncomplete = () => { invalidateCloudSyncVerdict(); resolve(); }; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error);
    });
    await enqueueLocalSyncMutation("flight", id, "DELETE", scope);
    await enqueueTrackJobForCurrentUser(id, "DELETE", scope);
  }
}
