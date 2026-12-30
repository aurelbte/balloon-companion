import { TERRAIN_LOCAL_PREVIEW } from "./terrainLocalPreview.ts";
import { searchLocalities } from "./geoNames.ts";
import type { RecordedFlight } from "./recordedFlight.ts";
import { UNKNOWN_ARRIVAL, UNKNOWN_DEPARTURE } from "./journalFlightTitle.ts";

export function isUnknownFlightLocation(value: unknown): boolean {
  return typeof value !== "string" || !value.trim() ||
    ["Lieu inconnu", UNKNOWN_DEPARTURE, UNKNOWN_ARRIVAL].includes(value.trim());
}

function usableLabel(value: unknown, fallback: string): string {
  return isUnknownFlightLocation(value) ? fallback : (value as string).trim();
}

export function withRecordedFlightLocationFallbacks(flight: RecordedFlight, preparedStartName?: string): RecordedFlight {
  const startLocationLabel = usableLabel(flight.startLocationLabel, preparedStartName?.trim() || UNKNOWN_DEPARTURE);
  const endLocationLabel = usableLabel(flight.endLocationLabel, UNKNOWN_ARRIVAL);
  return { ...flight, startLocationLabel, endLocationLabel, generatedTitle: `${startLocationLabel} → ${endLocationLabel}` };
}

export async function resolveRecordedFlightLocations(
  flight: RecordedFlight,
  preparedStartName?: string,
  nearest = searchLocalities.nearest,
  timeoutMs = 12000,
): Promise<RecordedFlight> {
  const fallback = withRecordedFlightLocationFallbacks(flight, preparedStartName);
  if (TERRAIN_LOCAL_PREVIEW) return fallback;
  async function resolve(point: RecordedFlight["points"][number] | undefined, label: string) {
    if (!point || !isUnknownFlightLocation(label)) return label;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const name = await Promise.race([
        nearest(point, () => active),
        new Promise<undefined>(done => { timer = setTimeout(() => done(undefined), timeoutMs); }),
      ]);
      return name ? "Proximité de " + name : label;
    } catch { return label; }
    finally { active = false; clearTimeout(timer); }
  }
  const [startLocationLabel, endLocationLabel] = await Promise.all([
    resolve(flight.points[0], fallback.startLocationLabel!),
    resolve(flight.points.at(-1), fallback.endLocationLabel!),
  ]);
  return { ...flight, startLocationLabel, endLocationLabel, generatedTitle: `${startLocationLabel} → ${endLocationLabel}` };
}
