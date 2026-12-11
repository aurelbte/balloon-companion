import { geoPointToRecordedFlightPoint, type RecordedFlightPoint } from "./recordedFlight.ts";
import type { GeoPoint } from "../types/flight.ts";
import type { GpsCallback, GpsJournalEntry, GpsRejection } from "./gpsAcquisition.ts";

const RAW_FIELDS = ["latitude", "longitude", "timestamp", "altitude", "speed", "heading", "accuracy", "verticalAccuracy"] as const;

type Patch = Array<[string, unknown]>;

function differences(base: object, value: object): [Patch, string[]] {
  const values = value as Record<string, unknown>;
  const defaults = base as Record<string, unknown>;
  return [
    Object.entries(value).filter(([key, member]) => !Object.hasOwn(base, key) || !Object.is(defaults[key], member)),
    Object.keys(base).filter(key => !Object.hasOwn(values, key)),
  ];
}

function applyPatch<T extends object>(base: T, [changes, removed]: [Patch, string[]]): T {
  const patched = { ...base };
  for (const key of removed) delete (patched as Record<string, unknown>)[key];
  return Object.assign(patched, Object.fromEntries(changes));
}

export type CompactGpsEntry = {
  v: 1;
  data: [
    GpsCallback["source"], number, unknown[], [Patch, string[]],
    [Patch, string[]] | null, GpsRejection | undefined,
    [Patch, string[]] | GpsRejection, number,
  ];
};

export function encodeGpsEntry({ callback, result }: GpsJournalEntry): CompactGpsEntry {
  const rawDefaults = Object.fromEntries(RAW_FIELDS.map(key => [key, callback.raw[key]]));
  return { v: 1, data: [
    callback.source, callback.receivedAt, RAW_FIELDS.map(key => callback.raw[key]),
    differences(rawDefaults, callback.raw),
    callback.point ? differences(callback.raw, callback.point) : null,
    callback.rejection,
    "point" in result ? differences(geoPointToRecordedFlightPoint(callback.point ?? callback.raw), result.point) : result.rejection,
    Number(Object.hasOwn(callback, "point")) | (Number(Object.hasOwn(callback, "rejection")) << 1),
  ] };
}

export function decodeGpsEntry(id: string, value: CompactGpsEntry | GpsJournalEntry): GpsJournalEntry {
  if (!("v" in value)) return value;
  const [source, receivedAt, coordinates, rawPatch, pointPatch, rejection, result, flags] = value.data;
  const raw = applyPatch(Object.fromEntries(RAW_FIELDS.map((key, index) => [key, coordinates[index]])), rawPatch) as unknown as GeoPoint;
  const point = pointPatch ? applyPatch(raw, pointPatch) : undefined;
  return {
    id,
    callback: { id, source, receivedAt, raw, ...(flags & 1 ? { point } : {}), ...(flags & 2 ? { rejection } : {}) },
    result: typeof result === "string" ? { rejection: result }
      : { point: applyPatch<RecordedFlightPoint>(geoPointToRecordedFlightPoint(point ?? raw), result) },
  };
}
