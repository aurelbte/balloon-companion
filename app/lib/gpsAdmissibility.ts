import type { GeoPoint, GpsAppState, GpsPointQuality } from "../types/flight.ts";
import type { RecordedFlightPoint } from "./recordedFlight.ts";

export function hasUsableVerticalAccuracy(accuracy: number | null | undefined): boolean {
  return typeof accuracy === "number" && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 25;
}

type GpsResumeFlags = { appState?: GpsAppState; firstFixAfterResume?: boolean };

export function isGpsResumeFix(point: GpsResumeFlags): boolean {
  return point.appState === "RESUME" || point.firstFixAfterResume === true;
}

export function isGpsReadingAdmissible(point: GpsResumeFlags & { quality?: GpsPointQuality }): boolean {
  return (point.quality === undefined || point.quality === "VALID") && !isGpsResumeFix(point);
}

// Vertical uncertainty excludes only altitude-derived readings.
export function hasAdmissibleGpsAltitude(
  point: RecordedFlightPoint,
): point is RecordedFlightPoint & { altitudeMeters: number } {
  return isGpsReadingAdmissible(point) && Number.isFinite(point.altitudeMeters) &&
    hasUsableVerticalAccuracy(point.verticalAccuracyMeters);
}

// The latest browser fix can have been refused by the recorder. Never use an
// older classified fix to authorize a different browser position.
export function liveGpsPoint(
  current: GeoPoint | null,
  recorded: RecordedFlightPoint | undefined,
  isStale: boolean,
): RecordedFlightPoint | null {
  if (isStale || !current || !recorded || !isGpsReadingAdmissible(current) || !isGpsReadingAdmissible(recorded) ||
      current.timestamp !== recorded.timestamp ||
      current.latitude !== recorded.latitude || current.longitude !== recorded.longitude) return null;
  return recorded;
}
