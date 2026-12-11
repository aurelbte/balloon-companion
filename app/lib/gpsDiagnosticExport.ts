import type { GpsJournalBuffer } from "./gpsAcquisition.ts";

export type GpsLifecycleEvent = {
  kind: "hidden" | "visible" | "watch-error" | "watch-restart";
  at: number;
  errorCode?: number;
};

type Counters = ReturnType<GpsJournalBuffer["diagnostics"]>;
type Accuracy = { count: number; minMeters: number | null; maxMeters: number | null; meanMeters: number | null };
type Resume = {
  at: number;
  gapMs: number | null;
  afterVisibleMs: number | null;
  afterRestartMs: number | null;
};
const EVENT_LIMIT = 256;
const STORAGE_PREFIX = "bc:gps-diagnostic-export:v1:";
const LATEST_KEY = STORAGE_PREFIX + "latest";

function summarize(values: Accuracy, accuracy: number | null) {
  if (accuracy === null || !Number.isFinite(accuracy) || accuracy < 0) return;
  values.count++;
  values.minMeters = Math.min(values.minMeters ?? accuracy, accuracy);
  values.maxMeters = Math.max(values.maxMeters ?? accuracy, accuracy);
  const mean = values.meanMeters ?? accuracy;
  values.meanMeters = mean + (accuracy - mean) / values.count;
}

function accuracySummary(): Accuracy {
  return { count: 0, minMeters: null, maxMeters: null, meanMeters: null };
}

export class GpsDiagnosticSession {
  readonly flightId: string;
  private readonly startedAt: number;
  private previousFixAt: number | null = null;
  private visibleAt: number | null = null;
  private restartAt: number | null = null;
  private interrupted = false;
  private readonly lifecycle: GpsLifecycleEvent[] = [];
  private readonly interruptions: Resume[] = [];
  private omittedEvents = 0;
  private omittedInterruptions = 0;
  private readonly horizontal = accuracySummary();
  private readonly vertical = accuracySummary();

  constructor(flightId: string, startedAt: number) {
    this.flightId = flightId;
    this.startedAt = startedAt;
  }

  event(event: GpsLifecycleEvent) {
    if (this.lifecycle.length === EVENT_LIMIT) {
      this.lifecycle.shift();
      this.omittedEvents++;
    }
    this.lifecycle.push(event);
    if (event.kind === "hidden") {
      this.interrupted = true;
      this.visibleAt = null;
      this.restartAt = null;
    }
    if (event.kind === "watch-error") this.interrupted = true;
    if (event.kind === "visible" && this.visibleAt === null) this.visibleAt = event.at;
    if (event.kind === "watch-restart" && this.restartAt === null) this.restartAt = event.at;
  }

  fix({ at, timestamp, horizontal, vertical, resumed }: {
    at: number; timestamp: number; horizontal: number | null; vertical: number | null; resumed?: boolean;
  }) {
    summarize(this.horizontal, horizontal);
    summarize(this.vertical, vertical);
    const gapMs = this.previousFixAt === null ? null : timestamp - this.previousFixAt;
    this.previousFixAt = timestamp;
    if (resumed || this.interrupted || this.restartAt !== null || (gapMs !== null && gapMs >= 8000)) {
      if (this.interruptions.length === EVENT_LIMIT) {
        this.interruptions.shift();
        this.omittedInterruptions++;
      }
      this.interruptions.push({
        at,
        gapMs,
        afterVisibleMs: this.visibleAt === null ? null : Math.max(0, at - this.visibleAt),
        afterRestartMs: this.restartAt === null ? null : Math.max(0, at - this.restartAt),
      });
    }
    this.visibleAt = null;
    this.restartAt = null;
    this.interrupted = false;
  }

  report(counters: Counters | null, endedAt: number | null) {
    return {
      schemaVersion: 1,
      flightId: this.flightId,
      diagnosticsStartedAt: this.startedAt,
      endedAt,
      exportedAt: Date.now(),
      counters,
      accuracyMeters: { horizontal: { ...this.horizontal }, vertical: { ...this.vertical } },
      visibilityAndWatchEvents: [...this.lifecycle],
      gpsInterruptions: [...this.interruptions],
      omittedEvents: this.omittedEvents,
      omittedInterruptions: this.omittedInterruptions,
      awaitingFirstFix: this.interrupted || this.restartAt !== null,
    };
  }
}

export type GpsDiagnosticReport = ReturnType<GpsDiagnosticSession["report"]>;

export function saveGpsDiagnosticReport(storage: Storage, report: GpsDiagnosticReport): void {
  // Save the report before its index. An index failure leaves the per-flight report readable.
  storage.setItem(STORAGE_PREFIX + report.flightId, JSON.stringify(report));
  storage.setItem(LATEST_KEY, report.flightId);
}

export function readGpsDiagnosticReport(storage: Storage, flightId?: string): GpsDiagnosticReport | null {
  const id = flightId ?? storage.getItem(LATEST_KEY);
  if (!id) return null;
  try {
    const report = JSON.parse(storage.getItem(STORAGE_PREFIX + id) ?? "null");
    return report?.schemaVersion === 1 && report.flightId === id ? report : null;
  } catch {
    return null;
  }
}
