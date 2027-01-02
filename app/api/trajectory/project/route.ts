import { projectionWeather } from "../../../lib/trajectory/projectionWeather";
import { validateMultiAltitudeProjectionRequest } from "../../../lib/trajectory/integration";
import type { MoroccoRawForecast } from "../../../lib/moroccoWeatherCapture";
import { captureCalculationAviation } from "../../../lib/moroccoCalculationAviation";
import { captureMoroccoArrivalWeather } from "../../../lib/moroccoArrivalWeather";
import { orchestrateMultiAltitudeProjection } from "../../../lib/trajectory/multiProjectionServer";
import { OpenMeteoWindProvider } from "../../../lib/weather/openMeteo/adapter";
import {
  createOpenMeteoClient,
  getOpenMeteoServerConfig,
} from "../../../lib/weather/openMeteo/client";
import { parseOpenMeteoElevation } from "../../../lib/weather/openMeteo/parser";

// Calculation plus bounded supplemental acquisitions; the numerical engine is unchanged.
export const maxDuration = 60;

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json(
      {
        ok: false,
        error: {
          code: "INVALID_REQUEST",
          message: "Le corps JSON de la requête est invalide.",
        },
      },
      { status: 400 },
    );
  }

  const retrievals: string[] = [];
  const config = getOpenMeteoServerConfig();
  const progressive = request.headers.get("accept") === "application/x-ndjson";
  const weather = projectionWeather(createOpenMeteoClient(config), config.tier, !progressive || request.headers.get("x-bc-refresh") === "1");
  const baseClient = weather.client;
  const rawForecasts: MoroccoRawForecast[] = [];
  const client = { ...baseClient, async fetchWindColumn(query: Parameters<typeof baseClient.fetchWindColumn>[0]) {
    const raw = await baseClient.fetchWindColumn(query);
    rawForecasts.push({ source: "Open-Meteo", endpoint: config.tier === "commercial" ? "https://customer-api.open-meteo.com/v1/forecast" : "https://api.open-meteo.com/v1/forecast", kind: "calculation", model: query.weatherModel, query: { ...query }, receivedAt: weather.retrievedAt()!, payload: raw });
    return raw;
  } };
  const result = await orchestrateMultiAltitudeProjection(payload, {
    async getTerrainAltitude(latitude, longitude) {
      return parseOpenMeteoElevation(
        await client.fetchElevation(latitude, longitude),
      );
    },
    createWindProvider(terrainAltitudeAmslM) {
      return new OpenMeteoWindProvider(client, terrainAltitudeAmslM, timestamp => retrievals.push(weather.retrievedAt() ?? timestamp));
    },
  });
  if (result.body.ok && retrievals.length) result.body.weatherFetchedAt = retrievals.sort()[0];
  if (result.body.ok) {
    weather.acceptColumn();
    result.body.moroccoCalculation = { request: validateMultiAltitudeProjectionRequest(payload), rawForecasts };
    const success = result.body;
    const calculation = success.moroccoCalculation!;
    const supplement = async () => {
      const [arrival, aviation] = await Promise.all([
        captureMoroccoArrivalWeather(success, baseClient, config.tier === "commercial" ? "https://customer-api.open-meteo.com/v1/forecast" : "https://api.open-meteo.com/v1/forecast"),
        captureCalculationAviation(success).catch(() => []),
      ]);
      calculation.rawForecasts.push(...arrival.rawForecasts);
      calculation.notices = arrival.notices;
      calculation.aviation = aviation;
      return calculation;
    };
    if (progressive) {
      const encoder = new TextEncoder();
      const projection = { ...result.body, moroccoCalculation: undefined };
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        cancel() { cancelled = true; },
        async start(controller) {
          controller.enqueue(encoder.encode(JSON.stringify(projection) + "\n"));
          const evidence = await supplement();
          if (cancelled) return;
          if (request.signal.aborted) { controller.close(); return; }
          controller.enqueue(encoder.encode(JSON.stringify(evidence) + "\n"));
          controller.close();
        },
      });
      return new Response(stream, { headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-store, no-transform",
      } });
    }
    await supplement();
  }
  return Response.json(result.body, { status: result.status });
}
