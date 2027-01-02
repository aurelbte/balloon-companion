"use client";
import { useClock } from "../hooks/useClock";
import { useLanguage } from "../contexts/LanguageContext";
import { useWeatherFreshness } from "../hooks/useWeatherFreshness";
import { HOURLY_POLICY, freshnessLabel, retrievalLabel } from "../lib/weather/weatherFreshness";

import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { airspaceVerticalNotice, normalizeOpenAipAltitudeLimit } from "../lib/airspaceAltitude";
import type { AirspaceFeatureCollection } from "../lib/openaip";
import { selectTrajectoryAirspaces } from "../lib/trajectoryAirspaces";
import { summarizeLandingWeather, trajectoryDistanceKm, trajectoryMaximumWindKmh, type LandingWeatherSummary } from "../lib/trajectoryArrivalSummary";
import { useUnitPreferences } from "../contexts/UnitPreferencesContext";
import { formatFlightDistance, formatWeatherWind } from "../lib/unitPreferences";
import type { WeatherAnalysisTrace } from "../lib/trajectory/weatherAnalysisStorage";
import type { WeatherHourlyForecast } from "../lib/weather/openMeteo/types";
import styles from "./TrajectoryArrivalDetails.module.css";
import { formatInTimeZone } from "../lib/timeZone.ts";

const time = (iso: string, timeZone?: string) => formatInTimeZone(iso, timeZone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const duration = (seconds: number) => `${Math.round(seconds / 60)} min`;

export default function TrajectoryArrivalDetails({ trace, airspaces, timeZone, onClose }: { trace: WeatherAnalysisTrace; airspaces: AirspaceFeatureCollection; timeZone?: string; onClose(): void }) {
  const { phase: t, language, locale, label, altitude, retrieval, trackLabel } = useLanguage();
  const { clock } = useClock();
  const [tab, setTab] = useState<"weather" | "airspaces">("weather");
  const units = useUnitPreferences();
  const [landing, setLanding] = useState<LandingWeatherSummary | null>(null);
  const landingFreshness = useWeatherFreshness(landing?.weatherFetchedAt, HOURLY_POLICY);
  const [landingPending, setLandingPending] = useState(true);
  const end = trace.projection.points.at(-1)!;
  const crossedAirspaces = useMemo(() => selectTrajectoryAirspaces(trace, airspaces), [airspaces, trace]);
  const speed = (value: number | null) => value === null ? "—" : formatWeatherWind(value, units.weather.windSpeedUnit);

  useEffect(() => {
    const controller = new AbortController();
    setLanding(null);
    setLandingPending(true);
    fetch("/api/weather/landing-zone", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ latitude: end.latitude, longitude: end.longitude, weatherModel: trace.model.providerModelId }),
      signal: controller.signal,
    }).then((response) => response.ok ? response.json() : Promise.reject())
      .then((payload: { data?: WeatherHourlyForecast[] }) => setLanding(summarizeLandingWeather(payload.data ?? [], end.timestamp)))
      .catch(() => { if (!controller.signal.aborted) setLanding(null); })
      .finally(() => { if (!controller.signal.aborted) setLandingPending(false); });
    return () => controller.abort();
  }, [end.latitude, end.longitude, end.timestamp, trace.model.providerModelId]);

  return <aside data-airspace-popup-obstacle className={styles.popup} aria-label={t("trackDetails")}>
    <div className={styles.top}><div><strong>{trackLabel(trace.label)} · {trace.model.label}</strong><span>{clock(time(trace.projection.startedAt, timeZone))} → {clock(time(end.timestamp, timeZone))} · {duration(trace.projection.durationSeconds)}</span></div><button type="button" onClick={onClose} aria-label={t("close")}><X size={18} /></button></div>
    <div className={styles.tabs}><button type="button" aria-pressed={tab === "weather"} onClick={() => setTab("weather")}>{t("flightWeather")}</button><button type="button" aria-pressed={tab === "airspaces"} onClick={() => setTab("airspaces")}>{t("airspaces")}</button></div>
    {tab === "weather" ? <div className={styles.content}>
      <dl className={styles.metrics}><div><dt>{t("distance")}</dt><dd>{formatFlightDistance(trajectoryDistanceKm(trace), units.flightInstruments.distanceUnit)}</dd></div><div><dt>{t("maxWind")}</dt><dd>{speed(trajectoryMaximumWindKmh(trace))}</dd></div></dl>
      <section className={styles.landing}><h3>{t("landing")}</h3>{landing && <p role="status">{t("landingForecast", { date: clock(formatInTimeZone(landing.forecastAtIso ?? end.timestamp, timeZone, { dateStyle: "short", timeStyle: "short", hourCycle: "h23" }, locale)) })} · {label(freshnessLabel(landingFreshness))} · {retrieval(retrievalLabel(landing.weatherFetchedAt))} · {t("unknownRun")}</p>}{landingPending ? <p>{t("analysing")}</p> : <dl className={styles.metrics}><div><dt>{t("meanWind")}</dt><dd>{speed(landing?.averageWindKmh ?? null)}</dd></div><div><dt>{t("maxWind")}</dt><dd>{speed(landing?.maximumWindKmh ?? null)}</dd></div><div><dt>{t("maxGust")}</dt><dd>{speed(landing?.maximumGustKmh ?? null)}</dd></div><div><dt>{t("direction")}</dt><dd>{(language === "en-GB" ? landing?.directionLabel.replaceAll("O", "W") : landing?.directionLabel) ?? "—"}</dd></div></dl>}</section>
    </div> : <div className={styles.content}>{crossedAirspaces.length === 0 ? <p>{t("noAirspaceOnTrack")}</p> : crossedAirspaces.map((airspace) => <section className={styles.airspace} key={airspace.airspaceCompositeKey || airspace.airspaceId}><h3>{airspace.name}</h3><p>{label(airspace.typeLabel)} · {t("class")} {label(airspace.icaoClassLabel)}</p><strong>{altitude(normalizeOpenAipAltitudeLimit(airspace.lowerLimit).displayLabel)} → {altitude(normalizeOpenAipAltitudeLimit(airspace.upperLimit).displayLabel)}</strong><p>{label(airspaceVerticalNotice(airspace.lowerLimit, airspace.upperLimit))}</p>{airspace.frequencies.filter(({ value }) => value.trim()).map((frequency) => <span key={`${frequency.value}-${frequency.name ?? ""}`}>{frequency.name ? `${frequency.name} · ` : t("frequency") + " · "}{frequency.value}</span>)}</section>)}</div>}
  </aside>;
}
