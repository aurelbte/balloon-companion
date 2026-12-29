import { hasAdmissibleGpsAltitude } from "./gpsAdmissibility.ts";
import {
  calculateRecordedFlightSummary,
  distanceBetweenRecordedPoints,
  recalculateFlightStatistics,
  type RecordedFlight,
  type RecordedFlightPoint,
} from "./recordedFlight.ts";
import { roundJournalAltitudeMeters, type CompletionJournalFlight } from "./flightCompletion.ts";
import type { JournalFlight } from "./journalMockData.ts";
import type { PersistedFlightSession } from "../types/flight.ts";
import { calculateRecordedFlightSummary as calculateSummary, geoPointToRecordedFlightPoint } from "./recordedFlight.ts";
import { buildGeneratedFlightTitle, UNKNOWN_ARRIVAL, UNKNOWN_DEPARTURE } from "./journalFlightTitle.ts";

export function journalFlightsForMode(flights: readonly JournalFlight[], demoEnabled: boolean): JournalFlight[] {
  return flights.filter((flight) => demoEnabled || flight.origin === "REAL_GPS" || flight.origin === "MANUAL");
}

export function journalFlightStartTimestamp(flight: Pick<JournalFlight, "startedAt" | "dateIso" | "takeoffTime">): number {
  if (typeof flight.startedAt === "number" && Number.isFinite(flight.startedAt)) return flight.startedAt;
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(flight.dateIso);
  const timeMatch = /^(\d{1,2}):(\d{2})/.exec(flight.takeoffTime);
  if (dateMatch && timeMatch) {
    return Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]), Number(timeMatch[1]), Number(timeMatch[2]));
  }
  const dateOnly = Date.parse(flight.dateIso);
  return Number.isFinite(dateOnly) ? dateOnly : 0;
}

export function compareJournalFlightsMostRecentFirst(left: JournalFlight, right: JournalFlight): number {
  return journalFlightStartTimestamp(right) - journalFlightStartTimestamp(left) || left.id.localeCompare(right.id);
}

export function latestRealJournalFlight(flights: readonly CompletionJournalFlight[]): CompletionJournalFlight | null {
  return journalFlightsForMode(flights, false).sort(compareJournalFlightsMostRecentFirst)[0] as CompletionJournalFlight | undefined ?? null;
}

export function legacyFlightSessionToRecordedFlight(session: PersistedFlightSession): RecordedFlight | null {
  if (session.points.length === 0) return null;
  const points = session.points.map(geoPointToRecordedFlightPoint);
  const startedAt = session.startTime ?? points[0]!.timestamp;
  const endedAt = session.status === "stopped" ? points.at(-1)!.timestamp : null;
  const summary = calculateSummary(points, startedAt, endedAt);
  // V1 sessions did not persist an altitude summary or necessarily a vertical accuracy.
  // Keep the historical extrema for a finished session without inventing precision.
  if (endedAt !== null && points.every(point => point.verticalAccuracyMeters === null)) {
    const historical = finiteValues(points.map(point => point.altitudeMeters));
    if (historical.length) {
      summary.minAltitudeMeters = Math.min(...historical);
      summary.maxAltitudeMeters = Math.max(...historical);
    }
  }
  return {
    id: `legacy-flight-${startedAt}`,
    schemaVersion: 1,
    status: session.status === "stopped" ? "COMPLETED" : "INTERRUPTED",
    startedAt,
    endedAt,
    points,
    summary,
    createdAt: startedAt,
    updatedAt: session.savedAt,
  };
}

function finiteValues(values: readonly (number | null)[]): number[] {
  return values.filter((value): value is number => value !== null && Number.isFinite(value));
}

function average(values: readonly number[]): number | null {
  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function timeLabel(timestamp: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", hour12: false, ...(timeZone ? { timeZone } : {}) }).format(timestamp);
}

function dateLabels(timestamp: number, timeZone?: string): { date: string; dateIso: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", ...(timeZone ? { timeZone } : {}) }).formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return {
    date: new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", ...(timeZone ? { timeZone } : {}) }).format(timestamp),
    dateIso: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

export function recordedFlightPointsToJournalPoints(
  source: RecordedFlight,
): JournalFlight["points"] {
  const firstSampleTimestamp = source.points.find((point) => Number.isFinite(point.timestamp))?.timestamp ?? source.startedAt;
  return source.points.map((point) => ({
    longitude: point.longitude,
    latitude: point.latitude,
    elapsedMinutes: Math.max(0, (point.timestamp - firstSampleTimestamp) / 60_000),
    altitudeM: point.altitudeMeters,
    speedKmh: journalSpeedKmh(point),
  }));
}

const UNRELIABLE_SPEED_REASONS = new Set([
  "LOW_ACCURACY",
  "BACKGROUND_RESUME",
  "TIME_GAP",
  "POSITION_JUMP",
  "SPEED_OUTLIER",
  "HEADING_OUTLIER",
]);

export function journalSpeedKmh(point: RecordedFlightPoint): number | null {
  const speed = point.speedMetersPerSecond;
  if (speed === null || !Number.isFinite(speed) || speed < 0 || point.quality === "INVALID") return null;
  if (point.quality === "SUSPECT" && UNRELIABLE_SPEED_REASONS.has(point.qualityReason ?? "NONE")) return null;
  return speed * 3.6;
}

export function recordedFlightToJournalFlight(
  source: RecordedFlight,
  options: Readonly<{ recovered?: boolean; balloonRegistration?: string }> = {},
): CompletionJournalFlight {
  const endedAt = source.endedAt ?? source.points.at(-1)?.timestamp ?? source.updatedAt;
  const metadataOnly = source.points.length === 0;
  const summary = metadataOnly || source.status === "COMPLETED"
    ? source.summary
    : recalculateFlightStatistics(source.points, source.startedAt, endedAt);
  const date = dateLabels(source.startedAt, source.timeZone);
  const statisticPoints = source.points.filter(({ quality }) => quality === undefined || quality === "VALID");
  // Historical archives without vertical precision retain their original altitude readings.
  const legacyAltitudes = source.status === "COMPLETED" &&
    source.points.every(point => point.verticalAccuracyMeters == null) &&
    (source.summary.maxAltitudeMeters !== null || source.summary.minAltitudeMeters !== null);
  const altitudePoints = legacyAltitudes ? statisticPoints : statisticPoints.filter(hasAdmissibleGpsAltitude);
  const altitudes = finiteValues(altitudePoints.map(({ altitudeMeters }) => altitudeMeters));
  const speeds = finiteValues(statisticPoints.map(({ speedMetersPerSecond }) => speedMetersPerSecond));
  const headings = finiteValues(statisticPoints.map(({ headingDegrees }) => headingDegrees));
  const first = statisticPoints[0];
  const last = statisticPoints.at(-1);
  const directDistanceKm = first && last ? distanceBetweenRecordedPoints(first, last) / 1000 : 0;
  const departure = source.startLocationLabel?.trim() || UNKNOWN_DEPARTURE;
  const arrival = source.endLocationLabel?.trim() || UNKNOWN_ARRIVAL;
  const takeoffTime = timeLabel(source.startedAt, source.timeZone);
  return {
    id: source.id,
    sourceFlightId: source.id,
    startedAt: source.startedAt,
    ...(source.timeZone ? { timeZone: source.timeZone } : {}),
    startLocationLabel: departure,
    endLocationLabel: arrival,
    departure,
    arrival,
    generatedTitle: source.generatedTitle?.trim() || buildGeneratedFlightTitle({ departure, arrival }),
    ...date,
    balloonRegistration: options.balloonRegistration ?? source.balloonRegistration ?? "Non renseigné",
    durationMinutes: Math.max(0, Math.round(summary.durationSeconds / 60)),
    distanceKm: summary.distanceMeters / 1000,
    takeoffTime,
    landingTime: timeLabel(endedAt, source.timeZone),
    maxAltitudeM: roundJournalAltitudeMeters(summary.maxAltitudeMeters),
    maxSpeedKmh: summary.maxGroundSpeedMetersPerSecond === null ? null : summary.maxGroundSpeedMetersPerSecond * 3.6,
    ...(source.gpsCaptureLoss && { gpsCaptureLoss: source.gpsCaptureLoss }),
    notes: source.notes?.trim() || (options.recovered ? "Vol récupéré depuis une session GPS locale." : null),
    statistics: {
      takeoffAltitudeAmslM: roundJournalAltitudeMeters(altitudePoints[0]?.altitudeMeters ?? null),
      landingAltitudeAmslM: roundJournalAltitudeMeters(altitudePoints.at(-1)?.altitudeMeters ?? null),
      averageAltitudeAmslM: roundJournalAltitudeMeters(average(altitudes)),
      averageSpeedKmh: metadataOnly
        ? summary.averageGroundSpeedMetersPerSecond === null ? null : summary.averageGroundSpeedMetersPerSecond * 3.6
        : average(speeds) === null ? null : average(speeds)! * 3.6,
      minimumInFlightSpeedKmh: speeds.length ? Math.min(...speeds) * 3.6 : null,
      maximumClimbRateMps: summary.maximumClimbRateMetersPerSecond ?? null,
      maximumDescentRateMps: summary.maximumDescentRateMetersPerSecond ?? null,
      averageHeadingDeg: average(headings),
      directDistanceKm,
    },
    // La trace détaillée reste dans IndexedDB. Le Journal ne conserve que ses métadonnées.
    points: [],
    logbookStatus: "CARNET_PENDING",
    origin: "REAL_GPS",
    ...(options.recovered ? { recovered: true } : {}),
  };
}
