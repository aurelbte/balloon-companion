import { ANALYSIS_POLICY, classifyWeatherFreshness } from "../weather/weatherFreshness.ts";
import type { AltitudeOption, MultiAltitudeProjectionApiResponse, MultiAltitudeProjectionSuccess } from "./integration.ts";
import type { WeatherAnalysisTrace } from "./weatherAnalysisStorage.ts";

export function missingAltitudes(traces: readonly WeatherAnalysisTrace[], modelId: string, selected: readonly AltitudeOption[]) {
  const available = new Set(traces.filter(trace => trace.model.id === modelId).map(trace => trace.altitudeKey));
  return selected.filter(altitude => !available.has(String(altitude)));
}

export function reusableTraces(traces: readonly WeatherAnalysisTrace[], now: number) {
  return traces.filter(trace => classifyWeatherFreshness(now, trace.weatherFetchedAt, ANALYSIS_POLICY) === "FRESH");
}

/** Only the completed response may be archived, exported or added to the cache. */
export async function readProjection(
  response: Response,
  show: (projection: MultiAltitudeProjectionSuccess) => void,
  isCurrent: () => boolean = () => true,
): Promise<MultiAltitudeProjectionApiResponse> {
  if (!response.body || !response.headers.get("content-type")?.startsWith("application/x-ndjson")) {
    return response.json();
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let projection: MultiAltitudeProjectionSuccess | undefined;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (!isCurrent()) {
        await reader.cancel();
        throw new DOMException("Obsolete projection", "AbortError");
      }
      if (done) throw new Error("Incomplete weather dossier");
      buffer += decoder.decode(value, { stream: true });
      let end = buffer.indexOf("\n");
      while (end !== -1) {
        const part = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (!projection) {
          if (!part.ok || !part.layerProjections?.length) throw new Error("Invalid projection");
          projection = part;
          show(part);
        } else {
          if (!part.request || !part.rawForecasts?.length || !Array.isArray(part.aviation)) {
            throw new Error("Incomplete weather dossier");
          }
          return { ...projection, moroccoCalculation: part };
        }
        end = buffer.indexOf("\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
