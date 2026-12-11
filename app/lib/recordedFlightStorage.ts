import { encodeGpsEntry, decodeGpsEntry, type CompactGpsEntry } from "./gpsJournalFormat.ts";
import { ACTIVE_FLIGHT_STORE, GPS_JOURNAL_STORE, RECORDED_FLIGHT_DB_NAME, RECORDED_FLIGHTS_STORE, openRecordedFlightDatabase } from "./recordedFlightDatabase.ts";
import { gpsJournalDiagnostics, GpsOwnershipLost, type GpsJournalEntry } from "./gpsAcquisition.ts";
import { classifyGpsTraceQuality, GPS_QUALITY_LOOKAHEAD } from "./gpsPointQuality.ts";
import { assignFlightSegmentIds } from "./flightSegments.ts";
import { invalidateCloudSyncVerdict } from "./cloudSyncVerdict.ts";
import { withSyncIntents, recoverIndexedDbSyncIntents, isLocalSyncDeleted, LOCAL_SYNC_DELETED, pendingSyncIntents } from "./durableSyncIntent.ts";
import type { SyncOutboxStorage } from "./syncOutbox.ts";
import {
  RECORDED_FLIGHT_SCHEMA_VERSION,
  calculateRecordedFlightSummary,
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

export { RECORDED_FLIGHT_DB_NAME, RECORDED_FLIGHTS_STORE, GPS_JOURNAL_STORE } from "./recordedFlightDatabase.ts";
const FLIGHTS_STORE = RECORDED_FLIGHTS_STORE;
const ACTIVE_FLIGHT_KEY = "current";

export type FlightLocationLabels = Pick<RecordedFlight, "startLocationLabel" | "endLocationLabel" | "generatedTitle">;

interface ActiveFlightRecord {
  key: typeof ACTIVE_FLIGHT_KEY;
  flight: RecordedFlight;
  gpsOwner?: string;
  gpsRevision?: number;
}

type StoredGpsEntry = (GpsJournalEntry | CompactGpsEntry) & {
  key: string;
  flightId: string;
  owner: string;
  revision: number;
};

type ArchivedFlight = RecordedFlight & { gpsArchiveOwner?: string; gpsArchivePointCount?: number };

function readGpsEntries(rows: StoredGpsEntry[]): GpsJournalEntry[] {
  return rows.sort((a, b) => a.revision - b.revision).map(row =>
    decodeGpsEntry(JSON.parse(row.key)[1], row));
}

function deleteGpsJournal(transaction: IDBTransaction, id: string): void {
  const journal = transaction.objectStore(GPS_JOURNAL_STORE);
  const keys = journal.index("flightId").getAllKeys(id);
  keys.onsuccess = () => { for (const key of keys.result) journal.delete(key); };
}

export async function materializeArchivedFlight(db: IDBDatabase, flight: ArchivedFlight): Promise<RecordedFlight> {
  const { gpsArchiveOwner, gpsArchivePointCount, ...metadata } = flight;
  if (!gpsArchiveOwner) return flight;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([ACTIVE_FLIGHT_STORE, GPS_JOURNAL_STORE]);
    const baseline = transaction.objectStore(ACTIVE_FLIGHT_STORE).get(`gps:${gpsArchiveOwner}`);
    const rows = transaction.objectStore(GPS_JOURNAL_STORE).index("owner").getAll(gpsArchiveOwner);
    transaction.oncomplete = () => {
      try {
        if (!Array.isArray(baseline.result?.points)) throw new Error("Point de reprise GPS introuvable");
        const { points } = recoverGpsJournal({ ...metadata, points: baseline.result.points }, readGpsEntries(rows.result));
        if (gpsArchivePointCount !== undefined && points.length !== gpsArchivePointCount) throw new Error("Archive GPS locale incomplète");
        resolve({ ...metadata, points });
      } catch (error) { reject(error); }
    };
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

function matchesActiveVersion(current: ActiveFlightRecord, observed: ActiveFlightRecord | null): boolean {
  return current.flight.id === observed?.flight.id &&
    current.gpsOwner === observed.gpsOwner &&
    current.gpsRevision === observed.gpsRevision &&
    current.flight.updatedAt === observed.flight.updatedAt &&
    current.flight.points.length === observed.flight.points.length;
}

export function recoverGpsJournal(flight: RecordedFlight, entries: readonly GpsJournalEntry[]): RecordedFlight {
  const appended = entries.flatMap(({ result }) => "point" in result ? [result.point] : []);
  if (!appended.length) return flight;
  const stableLength = flight.points.length;
  const points = assignFlightSegmentIds(
    classifyGpsTraceQuality([...flight.points, ...appended], stableLength),
    Math.max(0, stableLength - GPS_QUALITY_LOOKAHEAD),
  );
  return {
    ...flight,
    points,
    updatedAt: Math.max(flight.updatedAt, points.at(-1)!.timestamp),
    summary: calculateRecordedFlightSummary(points, flight.startedAt, flight.endedAt),
  };
}

export type RecordedFlightRecoveryInspection = Readonly<{
  flight: RecordedFlight | null;
  rawRecordPresent: boolean;
  activeFlightWithSameId: boolean;
  matchingIntentIds: readonly string[];
}>;

export interface RecordedFlightStorage {
  beginGpsRecording?(flight: RecordedFlight): Promise<string[]>;
  appendGpsJournal?(flightId: string, entries: readonly GpsJournalEntry[]): Promise<void>;
  ownsGpsRecording?(flightId: string): Promise<boolean>;
  getActiveFlight(): Promise<RecordedFlight | null>;
  saveActiveFlight(flight: RecordedFlight): Promise<void>;
  clearActiveFlight(expectedFlightId?: string): Promise<void>;
  completeFlight(flight: RecordedFlight, retainGpsArchive?: boolean): Promise<void>;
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

function isRecordedFlight(value: unknown): value is RecordedFlight {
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
  async clearActiveFlight(expectedFlightId?: string) {
    if (expectedFlightId && this.activeFlight && this.activeFlight.id !== expectedFlightId) {
      throw new Error("État du vol actif modifié");
    }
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
  private observedActive: ActiveFlightRecord | null = null;
  private gpsOwner: string | null = null;
  private ownedFlightId: string | null = null;

  private canChangeActive(current: ActiveFlightRecord): boolean {
    if (!current.gpsOwner) return true;
    if (this.ownedFlightId === current.flight.id) return current.gpsOwner === this.gpsOwner;
    return matchesActiveVersion(current, this.observedActive);
  }

  private database(): Promise<IDBDatabase> {
    if (typeof indexedDB === "undefined") {
      return Promise.reject(new Error("IndexedDB indisponible"));
    }
    const operationScope = getRuntimeDataScope();
    if (this.scope && this.scope !== operationScope) return Promise.reject(new Error("SYNC_INTENT_SCOPE_MISMATCH"));
    this.scope ??= operationScope;
    if (!this.scope) return Promise.reject(new Error("Scope local indisponible"));
    this.databasePromise ??= openRecordedFlightDatabase(indexedDB, scopedIndexedDbName(this.scope, RECORDED_FLIGHT_DB_NAME))
      .then(database => {
        database.onversionchange = () => {
          database.close();
          this.databasePromise = null;
        };
        return database;
      })
      .catch(error => {
        this.databasePromise = null;
        throw error;
      });
    return this.databasePromise;
  }

  async getActiveFlight(): Promise<RecordedFlight | null> {
    const database = await this.database();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction([ACTIVE_FLIGHT_STORE, GPS_JOURNAL_STORE]);
      const request = transaction.objectStore(ACTIVE_FLIGHT_STORE).get(ACTIVE_FLIGHT_KEY);
      let record: ActiveFlightRecord | null = null;
      let baseline: RecordedFlight["points"] = [];
      let entries: StoredGpsEntry[] = [];
      request.onsuccess = () => {
        if (!isRecordedFlight(request.result?.flight)) return;
        record = request.result;
        if (record?.gpsOwner) {
          const checkpoint = transaction.objectStore(ACTIVE_FLIGHT_STORE).get(`gps:${record.gpsOwner}`);
          checkpoint.onsuccess = () => {
            if (!Array.isArray(checkpoint.result?.points)) transaction.abort();
            else baseline = checkpoint.result.points;
          };
          const rows = transaction.objectStore(GPS_JOURNAL_STORE).index("owner").getAll(record.gpsOwner);
          rows.onsuccess = () => { entries = rows.result; };
        }
      };
      transaction.oncomplete = () => {
        this.observedActive = record;
        try {
          resolve(record ? recoverGpsJournal(
            record.gpsOwner ? { ...record.flight, points: baseline } : record.flight,
            readGpsEntries(entries),
          ) : null);
        } catch (error) {
          reject(error);
        }
      };
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  }

  async beginGpsRecording(flight: RecordedFlight): Promise<string[]> {
    const database = await this.database();
    const owner = crypto.randomUUID();
    const observed = this.observedActive;
    const previousIds = await new Promise<string[]>((resolve, reject) => {
      const transaction = database.transaction([ACTIVE_FLIGHT_STORE, FLIGHTS_STORE, GPS_JOURNAL_STORE], "readwrite");
      let ids: string[] = [];
      const active = transaction.objectStore(ACTIVE_FLIGHT_STORE);
      const current = active.get(ACTIVE_FLIGHT_KEY);
      const completed = transaction.objectStore(FLIGHTS_STORE).get(flight.id);
      completed.onsuccess = () => {
        if (completed.result || (current.result
          ? current.result.flight.id !== flight.id || !matchesActiveVersion(current.result, observed)
          : observed !== null)) {
          transaction.abort();
          return;
        }
        active.put({ key: `gps:${owner}`, points: flight.points });
        // A small allocation reserved for compact completion metadata if the
        // origin reaches its quota. It never contains user data.
        active.put({ key: `reserve:${owner}`, bytes: crypto.getRandomValues(new Uint8Array(16_384)) });
        active.put({ key: ACTIVE_FLIGHT_KEY, flight: { ...flight, points: [] }, gpsOwner: owner, gpsRevision: 0 } satisfies ActiveFlightRecord);
        if (current.result?.gpsOwner) {
          active.delete(`gps:${current.result.gpsOwner}`);
          active.delete(`reserve:${current.result.gpsOwner}`);
        }
        if (current.result) {
          const journal = transaction.objectStore(GPS_JOURNAL_STORE);
          const keys = journal.index("flightId").getAllKeys(flight.id);
          keys.onsuccess = () => { ids = keys.result.map((key) => JSON.parse(String(key))[1]); };
        }
      };
      transaction.oncomplete = () => resolve(ids);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("État du vol actif modifié"));
    });
    this.gpsOwner = owner;
    this.ownedFlightId = flight.id;
    return previousIds;
  }

  async appendGpsJournal(flightId: string, entries: readonly GpsJournalEntry[]): Promise<void> {
    const owner = this.gpsOwner;
    const database = await this.database();
    const batch = new Map<string, GpsJournalEntry>();
    for (const entry of entries) if (!batch.has(entry.id)) batch.set(entry.id, entry);
    await new Promise<void>((resolve, reject) => {
      let obsolete = false;
      const transaction = database.transaction([ACTIVE_FLIGHT_STORE, GPS_JOURNAL_STORE], "readwrite");
      const active = transaction.objectStore(ACTIVE_FLIGHT_STORE);
      const journal = transaction.objectStore(GPS_JOURNAL_STORE);
      const request = active.get(ACTIVE_FLIGHT_KEY);
      request.onsuccess = () => {
        const current: ActiveFlightRecord | undefined = request.result;
        if (!owner || current?.gpsOwner !== owner || current.flight.id !== flightId) {
          obsolete = true;
          transaction.abort();
          return;
        }
        let revision = current.gpsRevision ?? 0;
        let remaining = batch.size;
        for (const entry of batch.values()) {
          const key = JSON.stringify([flightId, entry.id]);
          const existing = journal.get(key);
          existing.onsuccess = () => {
            if (!existing.result) {
              journal.add({ ...encodeGpsEntry(entry), key, flightId, owner, revision: ++revision } satisfies StoredGpsEntry);
            }
            if (--remaining === 0 && revision !== current.gpsRevision) {
              active.put({ ...current, gpsRevision: revision });
            }
          };
        }
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(obsolete ? new GpsOwnershipLost() : transaction.error ?? new Error("Écriture du journal GPS annulée"));
    });
  }

  async ownsGpsRecording(flightId: string): Promise<boolean> {
    const owner = this.gpsOwner;
    const database = await this.database();
    return new Promise((resolve, reject) => {
      const current = database.transaction(ACTIVE_FLIGHT_STORE).objectStore(ACTIVE_FLIGHT_STORE).get(ACTIVE_FLIGHT_KEY);
      current.onsuccess = () => resolve(Boolean(owner && current.result?.gpsOwner === owner && current.result.flight.id === flightId));
      current.onerror = () => reject(current.error);
    });
  }

  async getGpsJournalDiagnostics(flightId: string) {
    const database = await this.database();
    const entries = await new Promise<StoredGpsEntry[]>((resolve, reject) => {
      const request = database.transaction(GPS_JOURNAL_STORE).objectStore(GPS_JOURNAL_STORE).index("flightId").getAll(flightId);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return gpsJournalDiagnostics(readGpsEntries(entries));
  }

  async saveActiveFlight(flight: RecordedFlight): Promise<void> {
    if (this.ownedFlightId === flight.id) throw new Error("Écriture obsolète du vol actif");
    const database = await this.database();
    const record = { key: ACTIVE_FLIGHT_KEY, flight } satisfies ActiveFlightRecord;
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction([ACTIVE_FLIGHT_STORE, FLIGHTS_STORE], "readwrite");
      const active = transaction.objectStore(ACTIVE_FLIGHT_STORE);
      const request = active.get(ACTIVE_FLIGHT_KEY);
      request.onsuccess = () => {
        // Check and write in the same transaction, including concurrent tabs.
        if (request.result && (request.result.gpsOwner || request.result.flight?.id !== flight.id)) {
          transaction.abort();
          return;
        }
        const completed = transaction.objectStore(FLIGHTS_STORE).get(flight.id);
        completed.onsuccess = () => {
          if (completed.result) transaction.abort();
          else active.put(record);
        };
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Un vol conservé empêche cette écriture"));
    });
    this.observedActive = record;
  }

  async clearActiveFlight(expectedFlightId?: string): Promise<void> {
    const database = await this.database();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(
        [ACTIVE_FLIGHT_STORE, GPS_JOURNAL_STORE],
        "readwrite",
      );
      const active = transaction.objectStore(ACTIVE_FLIGHT_STORE);
      const current = active.get(ACTIVE_FLIGHT_KEY);
      current.onsuccess = () => {
        if (current.result && ((expectedFlightId && current.result.flight.id !== expectedFlightId) || !this.canChangeActive(current.result))) transaction.abort();
        else if (current.result) {
          active.delete(ACTIVE_FLIGHT_KEY);
          if (expectedFlightId) deleteGpsJournal(transaction, expectedFlightId);
          if (current.result.gpsOwner) {
            active.delete(`gps:${current.result.gpsOwner}`);
            active.delete(`reserve:${current.result.gpsOwner}`);
          }
        }
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  async completeFlight(flight: RecordedFlight, retainGpsArchive = false): Promise<void> {
    const scope = getRuntimeDataScope(); if (!scope) throw new Error("Scope local indisponible");
    const database = await this.database();
    if (retainGpsArchive && this.gpsOwner) {
      const owner = this.gpsOwner;
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(ACTIVE_FLIGHT_STORE, "readwrite");
        transaction.objectStore(ACTIVE_FLIGHT_STORE).delete(`reserve:${owner}`);
        transaction.oncomplete = () => resolve();
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
      });
    }
    await new Promise<void>((resolve, reject) => {
      let obsolete = false;
      const transaction = database.transaction(
        [FLIGHTS_STORE, ACTIVE_FLIGHT_STORE],
        "readwrite",
      );
      const active = transaction.objectStore(ACTIVE_FLIGHT_STORE);
      const request = active.get(ACTIVE_FLIGHT_KEY);
      request.onsuccess = () => {
        const current: ActiveFlightRecord | undefined = request.result;
        const observedRecovery = this.observedActive?.gpsOwner !== undefined && this.observedActive.flight.id === flight.id;
        if ((retainGpsArchive && !current?.gpsOwner) ||
            (current?.flight.id === flight.id && !this.canChangeActive(current)) ||
            (observedRecovery && current?.flight.id !== flight.id) ||
            (this.ownedFlightId === flight.id && current?.gpsOwner !== this.gpsOwner)) {
          obsolete = true;
          transaction.abort();
          return;
        }
        if (current?.flight.id === flight.id) {
          active.delete(ACTIVE_FLIGHT_KEY);
          if (current.gpsOwner) {
            if (!retainGpsArchive) active.delete(`gps:${current.gpsOwner}`);
            active.delete(`reserve:${current.gpsOwner}`);
          }
        }
        const stored = withSyncIntents(flight, [{ entityType: "flight", entityId: flight.id, operation: "UPSERT" }], flight, scope);
        transaction.objectStore(FLIGHTS_STORE).put(retainGpsArchive
          ? { ...stored, points: [], gpsArchiveOwner: current?.gpsOwner, gpsArchivePointCount: flight.points.length }
          : stored);
      };
      transaction.oncomplete = () => { invalidateCloudSyncVerdict(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(obsolete ? new GpsOwnershipLost() : transaction.error);
    });
    // The local transaction is the commit point. Existing backfill/track discovery
    // can reconstruct missing jobs from this durable flight after a queue failure.
    this.gpsOwner = null;
    this.ownedFlightId = null;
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
    return updated ? materializeArchivedFlight(database, updated) : null;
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
    return isRecordedFlight(value) ? materializeArchivedFlight(database, value) : null;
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
    return Promise.all(values.filter(isRecordedFlight)
      .sort((left, right) => right.startedAt - left.startedAt)
      .map(flight => materializeArchivedFlight(database, flight)));
  }

  /** Pull-only persistence. It preserves a device trace and never enqueues. */
  async applyFromCloudWithoutEnqueue(scope: `USER:${string}`, id: string, flight: RecordedFlight | null): Promise<boolean> {
    if (getRuntimeDataScope() !== scope) return false;
    const database = await this.database();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(FLIGHTS_STORE, "readwrite");
      const store = transaction.objectStore(FLIGHTS_STORE);
      if (flight) {
        const request = store.get(id);
        request.onsuccess = () => {
          const previous = request.result as ArchivedFlight | undefined;
          const existing = isRecordedFlight(previous) ? previous : null;
          store.put({
            ...mergeRecordedFlightFromCloud(existing, flight),
            ...(existing?.gpsCaptureLoss && { gpsCaptureLoss: existing.gpsCaptureLoss }),
            ...(existing?.gpsArchiveOwner && { gpsArchiveOwner: existing.gpsArchiveOwner, gpsArchivePointCount: existing.gpsArchivePointCount }),
          });
        };
      } else {
        // A remote tombstone must not silently purge a device's raw journal.
        store.delete(id);
      }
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
    return updated ? materializeArchivedFlight(database, updated) : null;
  }

  async recoverSyncIntents(scope: `USER:${string}`, outbox: SyncOutboxStorage, signal?: AbortSignal): Promise<void> {
    if (getRuntimeDataScope() !== scope) throw new Error("SYNC_INTENT_USER_SWITCH");
    if ((this.scope && this.scope !== scope) || outbox.getScope?.() !== scope) throw new Error("SYNC_INTENT_SCOPE_MISMATCH");
    const database = await this.database();
    if (this.scope !== scope || (database.name && database.name !== scopedIndexedDbName(scope, RECORDED_FLIGHT_DB_NAME))) throw new Error("SYNC_INTENT_SCOPE_MISMATCH");
    await recoverIndexedDbSyncIntents(database, FLIGHTS_STORE, scope, outbox, 30_000, signal);
  }

  async deleteFlight(id: string): Promise<void> {
    const scope = getRuntimeDataScope(); if (!scope) throw new Error("Scope local indisponible");
    const database = await this.database();
    const previous = await this.getFlight(id);
    if (!previous) return;
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction([FLIGHTS_STORE, ACTIVE_FLIGHT_STORE, GPS_JOURNAL_STORE], "readwrite");
      const store = transaction.objectStore(FLIGHTS_STORE);
      const current = store.get(id);
      current.onsuccess = () => {
        if (current.result?.gpsArchiveOwner) transaction.objectStore(ACTIVE_FLIGHT_STORE).delete(`gps:${current.result.gpsArchiveOwner}`);
        deleteGpsJournal(transaction, id);
        if (scope === "GUEST") store.delete(id);
        else store.put(withSyncIntents({ id, [LOCAL_SYNC_DELETED]: true }, [{ entityType: "flight", entityId: id, operation: "DELETE" }], current.result, scope));
      };
      transaction.oncomplete = () => { invalidateCloudSyncVerdict(); resolve(); }; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error);
    });
    await enqueueLocalSyncMutation("flight", id, "DELETE", scope);
    await enqueueTrackJobForCurrentUser(id, "DELETE", scope);
  }
}
