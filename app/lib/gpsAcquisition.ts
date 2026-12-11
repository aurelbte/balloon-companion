import {
  canAppendRecordedFlightPoint,
  geoPointToRecordedFlightPoint,
  type PointRejectionReason,
  type RecordedFlightPoint,
} from "./recordedFlight.ts";
import type { GeoPoint } from "../types/flight.ts";

export type GpsRejection = PointRejectionReason | "OBSOLETE_WATCH" | "STALE_FIX" | "APP_HIDDEN";

// Adapter boundary. A native producer can provide a stable id when replaying
// its durable queue. Two browser callbacks get distinct ids even for one fix.
export interface GpsCallback {
  id: string;
  source: "web" | "simulation" | "native";
  receivedAt: number;
  raw: GeoPoint;
  point?: GeoPoint;
  rejection?: GpsRejection;
}

export type GpsAcquisitionEvent =
  | { kind: "callback"; callback: GpsCallback }
  | { kind: "interruption" };

export type GpsJournalEntry = {
  id: string;
  callback: GpsCallback;
  result: { point: RecordedFlightPoint } | { rejection: GpsRejection };
};

export function evaluateGpsCallback(
  callback: GpsCallback,
  previous: RecordedFlightPoint | null,
  interrupted: boolean,
): GpsJournalEntry {
  const { id } = callback;
  if (callback.rejection) return { id, callback, result: { rejection: callback.rejection } };
  const point = geoPointToRecordedFlightPoint(callback.point ?? callback.raw);
  // Callback deltas may refer to a fix that never entered the recorded trace.
  point.deltaTimeSincePreviousPoint = previous ? point.timestamp - previous.timestamp : undefined;
  if (interrupted) {
    point.firstFixAfterResume = true;
    point.appState = "RESUME";
    point.resumedAfterBackground = true;
  }
  const acceptance = canAppendRecordedFlightPoint(point, previous);
  if (acceptance.reason) return { id, callback, result: { rejection: acceptance.reason } };
  return { id, callback, result: { point } };
}

export function gpsJournalDiagnostics(entries: readonly GpsJournalEntry[]) {
  const rejections: Partial<Record<GpsRejection, number>> = {};
  let recordedPoints = 0;
  for (const { result } of entries) {
    if ("point" in result) recordedPoints++;
    else rejections[result.rejection] = (rejections[result.rejection] ?? 0) + 1;
  }
  return { callbacksReceived: entries.length, confirmedWrites: entries.length, recordedPoints, rejections };
}

export const GPS_PENDING_LIMIT = 512;
export const GPS_WRITE_BATCH_SIZE = 64;
export const GPS_WRITE_DELAY_MS = 1_100;

export class GpsOwnershipLost extends Error {
  constructor() { super("Session GPS obsolète"); }
}

export class GpsJournalBuffer {
  private pending: GpsJournalEntry[] = [];
  private writing: Promise<void> | null = null;
  private seen: Set<string>;
  private received = 0;
  private confirmed = 0;
  private recorded = 0;
  private lost = 0;
  private failures = 0;
  private retryAt = 0;
  private rejections: Partial<Record<GpsRejection, number>> = {};

  private readonly write: (entries: readonly GpsJournalEntry[]) => Promise<void>;

  constructor(previousIds: readonly string[], write: (entries: readonly GpsJournalEntry[]) => Promise<void>) {
    this.write = write;
    this.seen = new Set(previousIds.slice(-4096));
  }

  has(id: string): boolean {
    return this.seen.has(id);
  }

  enqueue(entry: GpsJournalEntry): boolean {
    this.received++;
    if (this.pending.length >= GPS_PENDING_LIMIT) {
      this.lost++;
      return false;
    }
    this.seen.add(entry.id);
    if (this.seen.size > 4096) this.seen.delete(this.seen.values().next().value!);
    this.pending.push(entry);
    if ("point" in entry.result) this.recorded++;
    else {
      const { rejection } = entry.result;
      this.rejections[rejection] = (this.rejections[rejection] ?? 0) + 1;
    }
    return true;
  }

  noteDropped(count = 1): void {
    this.received += count;
    this.lost += count;
  }

  get isWriting(): boolean { return this.writing !== null; }

  get pendingCount(): number { return this.pending.length; }

  hasPendingWrites(): boolean {
    return this.pending.length > 0;
  }

  canFlushAutomatically(now = Date.now()): boolean {
    return this.pending.length > 0 && this.failures < 3 && now >= this.retryAt;
  }

  get storageFailures(): number { return this.failures; }

  diagnostics() {
    return {
      callbacksReceived: this.received,
      confirmedWrites: this.confirmed,
      recordedPoints: this.recorded,
      pendingWrites: this.pending.length,
      rejections: { ...this.rejections },
      ...(this.lost > 0 ? { droppedCallbacks: this.lost } : {}),
      ...(this.failures >= 3 ? { automaticWritesPaused: true } : {}),
    };
  }

  flush(): Promise<void> {
    this.writing ??= Promise.resolve().then(async () => {
      while (this.pending.length) {
        const batch = this.pending.slice(0, GPS_WRITE_BATCH_SIZE);
        try {
          await this.write(batch);
        } catch (error) {
          this.failures++;
          this.retryAt = Date.now() + 1_000 * 2 ** Math.min(this.failures - 1, 2);
          throw error;
        }
        this.failures = 0;
        this.retryAt = 0;
        this.pending.splice(0, batch.length);
        this.confirmed += batch.length;
      }
    }).finally(() => { this.writing = null; });
    return this.writing;
  }
}
