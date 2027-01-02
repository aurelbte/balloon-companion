const WIND_DIRECTIONS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"] as const;

export function cockpitWindDirection(degrees: number | undefined, language: "fr" | "en-GB" = "fr"): string {
  if (degrees === undefined || !Number.isFinite(degrees)) return "—";
  const normalized = ((degrees % 360) + 360) % 360;
  const direction = WIND_DIRECTIONS[Math.round(normalized / 22.5) % 16];
  return `${language === "en-GB" ? direction.replaceAll("O", "W") : direction} · ${degrees}°`;
}

export function cockpitWindSpeed(speedKmh: number | undefined, unit: WeatherWindSpeedUnit = "km/h"): string {
  return speedKmh === undefined || !Number.isFinite(speedKmh) ? "—" : formatWeatherWind(speedKmh, unit);
}

export function cockpitWeatherFreshnessLabel(
  freshness: WeatherFreshness,
  state: Readonly<{ loading: boolean; error: boolean }>,
): string {
  const label = {
    FRESH: "À jour",
    STALE: "Données anciennes",
    EXPIRED: "Données périmées",
    UNKNOWN: "Fraîcheur inconnue",
  }[freshness];
  if (state.loading) return `${label} · actualisation…`;
  if (state.error) return `${label} · actualisation impossible`;
  return label;
}
import { formatWeatherWind, type WeatherWindSpeedUnit } from "../../lib/unitPreferences.ts";
import type { WeatherFreshness } from "../../lib/weather/weatherFreshness.ts";
