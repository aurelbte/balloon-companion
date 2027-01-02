"use client";

import { useClock } from "../../hooks/useClock";
import { useLanguage } from "../../contexts/LanguageContext";
import { Moon, Navigation, Star, Sunrise } from "lucide-react";
import Link from "next/link";
import { Card } from "../../design-system";
import { useWeatherPreferences } from "../../contexts/WeatherPreferencesContext";
import { useUnitPreferences } from "../../contexts/UnitPreferencesContext";
import { formatWeatherTemperature } from "../../lib/unitPreferences";
import { WeatherIcon } from "../../weather/presentation";
import { windArrowRotationDegrees } from "../../weather/windArrow";
import styles from "./Cockpit.module.css";
import { cockpitWeatherFreshnessLabel, cockpitWindDirection, cockpitWindSpeed } from "./weatherCardPresentation";
import { formatInTimeZone } from "../../lib/timeZone.ts";

export default function ConditionsCard({ href }: { href: string }) {
  const { phase: t, locale, language, label } = useLanguage();
  const { clock } = useClock();
  const preferences = useWeatherPreferences();
  const units = useUnitPreferences();
  const point = preferences.currentWeather.point;
  return (
    <Link className={styles.cardLink} href={href} aria-label={t("openWeather")}>
      <Card className={`${styles.card} ${styles.weatherCard}`}>
        <div className={styles.weatherHeader}>
          <h2 className={styles.cardTitle}>{t("weather")}</h2>
          <div className={styles.sunTimes} aria-label={t("logSunTimes")}>
            <span><Sunrise size={11} aria-hidden="true" />{clock(preferences.currentSunTimes?.sunrise ?? "—")}</span>
            <span><Moon size={10} aria-hidden="true" />{clock(preferences.currentSunTimes?.sunset ?? "—")}</span>
          </div>
        </div>
        <div className={styles.weatherLocation}>
          {point && <WeatherIcon code={point.weatherCode} size={22} />}
          <div><span>{t("favouritePlace")} <Star size={11} fill="currentColor" aria-hidden="true" /></span><strong>{preferences.activeFavorite?.name ?? t("noPlace")}</strong><small>{preferences.modelName || t("noModel")}</small></div>
        </div>
        <p className={styles.weatherForecastTime}>{preferences.currentWeather.validAt ? t("logForecastFor", { date: clock(formatInTimeZone(preferences.currentWeather.validAt, preferences.forecastTimeZone, { dateStyle: "short", timeStyle: "short", hourCycle: "h23" }, locale)) }) : t("noCurrentForecast")}</p>
        <div className={styles.cockpitWeatherMetrics}>
          <div className={styles.cockpitWind}><Navigation size={18} aria-hidden="true" style={{ transform: `rotate(${windArrowRotationDegrees(point?.windDirectionDeg)}deg)` }} /><strong>{cockpitWindDirection(point?.windDirectionDeg, language)}</strong><b>{cockpitWindSpeed(point?.windSpeedKmh, units.weather.windSpeedUnit)}</b></div>
          <div><span>{t("gusts")}</span><strong>{cockpitWindSpeed(point?.windGustKmh, units.weather.windSpeedUnit)}</strong></div>
          <div><span>{t("temperature")}</span><strong>{point?.temperatureC === undefined ? "—" : formatWeatherTemperature(point.temperatureC, units.weather.temperatureUnit)}</strong></div>
        </div>
        <div className={styles.weatherFooter}><span className={styles.cardAction}>{t("weatherDetail")}</span><small role="status">{cockpitWeatherFreshnessLabel(preferences.freshness, { loading: preferences.loading, error: Boolean(preferences.error) }).split(" · ").map(label).join(" · ")}</small></div>
      </Card>
    </Link>
  );
}
