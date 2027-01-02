import { ANALYSIS_POLICY, classifyWeatherFreshness } from "../weather/weatherFreshness.ts";
import type { OpenMeteoClient } from "../weather/openMeteo/types.ts";

const pending = new Map<string, Promise<unknown>>();
const columns = new Map<string, { value: unknown; receivedAt: string }>();

export function sharePending<T>(key: string, load: () => Promise<T>): Promise<T> {
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;
  const task = Promise.resolve().then(load).finally(() => {
    if (pending.get(key) === task) pending.delete(key);
  });
  pending.set(key, task);
  return task;
}

export function projectionWeather(client: OpenMeteoClient, tier: string, force: boolean) {
  const key = (kind: string, args: unknown) => JSON.stringify([tier, kind, args]);
  let receivedAt: string | undefined;
  let candidate: { id: string; entry: { value: unknown; receivedAt: string } } | undefined;
  return {
    retrievedAt: () => receivedAt,
    acceptColumn() {
      if (!candidate) return;
      const { id, entry } = candidate;
      if (columns.has(id) && columns.get(id)!.receivedAt > entry.receivedAt) return;
      columns.delete(id);
      columns.set(id, entry);
      if (columns.size > 32) columns.delete(columns.keys().next().value!);
    },
    client: {
      ...client,
      fetchElevation: (lat: number, lon: number) =>
        sharePending(key("terrain", [lat, lon]), () => client.fetchElevation(lat, lon)),
      fetchHourlyForecast: (query: Parameters<OpenMeteoClient["fetchHourlyForecast"]>[0]) =>
        sharePending(key("arrival", query), () => client.fetchHourlyForecast(query)),
      async fetchWindColumn(query: Parameters<OpenMeteoClient["fetchWindColumn"]>[0]) {
        const id = key("wind", query);
        const cached = columns.get(id);
        if (!force && cached && classifyWeatherFreshness(Date.now(), cached.receivedAt, ANALYSIS_POLICY) === "FRESH") {
          receivedAt = cached.receivedAt;
          return cached.value;
        }
        const column = await sharePending(id, async () => {
          const value = await client.fetchWindColumn(query);
          const entry = { value, receivedAt: new Date().toISOString() };
          return entry;
        });
        candidate = { id, entry: column };
        receivedAt = column.receivedAt;
        return column.value;
      },
    },
  };
}
