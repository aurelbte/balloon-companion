"use client";

import { useClock } from "../hooks/useClock";
import { useLanguage } from "../contexts/LanguageContext";
import { freshnessLabel } from "../lib/weather/weatherFreshness";

import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Cloud, CloudRain, Droplets, Eye, Gauge, Moon, Navigation, Plus, Star, Sunrise, Thermometer, Trash2, Wind } from "lucide-react";
import { useEffect, useState } from "react";
import { useWeatherPreferences } from "../contexts/WeatherPreferencesContext";
import { useUnitPreferences } from "../contexts/UnitPreferencesContext";
import { formatWeatherTemperature, formatWeatherWind, type TemperatureUnit, type WeatherWindSpeedUnit } from "../lib/unitPreferences";
import { SUPPORTED_WEATHER_MODELS } from "../lib/weather/models";
import { relativeUpdateLabel } from "../lib/weather/weatherSelection";
import type { WeatherHourlyPoint } from "../lib/weather/openMeteo/types";
import type { WeatherPlace } from "./types";
import type { SunTimes } from "../lib/weather/sunTimes";
import { WeatherIcon, WEATHER_LABELS } from "./presentation";
import { windArrowRotationDegrees } from "./windArrow";
import { loadAviationWeatherForAirport } from "../lib/aviation/aviationWeatherService";
import type { AviationWeatherResult } from "../lib/aviation/types";
import { aviationFreshness, retainStaleAviation } from "../lib/aviation/aviationFreshness";
import { loadAviationPreferences, saveAviationPreferences, type AviationAirportFavorite } from "../lib/aviation/aviationPreferencesStorage";
import { aviationAnalysis, metarDisplay, tafPeriods, tafValidity } from "./aviationPresentation";
import styles from "./weather.module.css";
import WeatherFavoriteManager from "../components/weather/WeatherFavoriteManager";

function PlaceCard({ title, place, aviation = false, onSelect }: { title: string; place: WeatherPlace | null; aviation?: boolean; onSelect?: () => void }) {
  const { phase: t } = useLanguage();
  return <section className={`${styles.card} ${styles.placeCard}`} onClick={onSelect}><div><span className={styles.eyebrow}>{title}</span>{place ? <><strong><Star size={14} fill="currentColor" />{place.name}</strong>{place.detail && <small>{place.detail}</small>}</> : <strong>{aviation ? t("noAerodrome") : t("noWeatherLocation")}</strong>}</div><button type="button" onClick={onSelect}>{place ? t("edit") : aviation ? t("chooseAirport") : t("chooseLocation")}</button></section>;
}

function Stepper({ label, value, onPrevious, onNext, previousDisabled, nextDisabled }: { label: string; value: string; onPrevious: () => void; onNext: () => void; previousDisabled: boolean; nextDisabled: boolean }) {
  const { phase: t } = useLanguage();
  return <div className={styles.stepper} aria-label={label}><button type="button" onClick={onPrevious} disabled={previousDisabled} aria-label={t("previous", { label })}><ChevronLeft size={18} /></button><strong>{value}</strong><button type="button" onClick={onNext} disabled={nextDisabled} aria-label={t("next", { label })}><ChevronRight size={18} /></button></div>;
}

const valueOrDash = (value: number | undefined, suffix = "") => value === undefined ? "—" : `${value}${suffix}`;
const visibilityLabel = (value: number | undefined, locale: string) => value === undefined ? "—" : `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value / 1000)} km`;
function SelectedWeatherCard({ freshness, slot, sunTimes, modelName, windUnit, temperatureUnit, loading, error, onRetry }: { freshness: import("../lib/weather/weatherFreshness").WeatherFreshness; slot: WeatherHourlyPoint | null; sunTimes: SunTimes | null; modelName: string; windUnit: WeatherWindSpeedUnit; temperatureUnit: TemperatureUnit; loading: boolean; error: boolean; onRetry: () => void }) {
  const { phase: t, locale, label, retrieval } = useLanguage();
  const { clock } = useClock();
  if (loading && !slot) return <section className={`${styles.card} ${styles.weatherDetail}`}><p className={styles.empty}>{t("forecastLoading")}</p></section>;
  if (error && !slot) return <section className={`${styles.card} ${styles.weatherDetail}`}><div className={styles.weatherError}><p>{t("forecastUnavailable")}</p><button type="button" onClick={onRetry}>{t("retry")}</button></div></section>;
  if (!slot) return <section className={`${styles.card} ${styles.weatherDetail}`}><p className={styles.empty}>{t("slotUnavailable")}</p></section>;
  const secondary = [{ label: t("humidity"), value: valueOrDash(slot.humidityPercent, "%"), Icon: Droplets }, { label: t("precipitation"), value: valueOrDash(slot.precipitationMm, " mm"), Icon: CloudRain }, { label: t("cloudCover"), value: valueOrDash(slot.cloudCoverPercent, "%"), Icon: Cloud }, { label: t("visibility"), value: visibilityLabel(slot.visibilityM, locale), Icon: Eye }, { label: t("sunrise"), value: clock(sunTimes?.sunrise ?? "—"), Icon: Sunrise }, { label: t("sunset"), value: clock(sunTimes?.sunset ?? "—"), Icon: Moon }];
  return <article className={`${styles.card} ${styles.weatherDetail}`}><div className={styles.conditionFocus}><WeatherIcon code={slot.weatherCode} size={52} /><strong>{label(WEATHER_LABELS[slot.weatherCode])}</strong></div><div className={styles.windFocus}><div><Navigation className={styles.windArrow} size={23} style={{ transform: `rotate(${windArrowRotationDegrees(slot.windDirectionDeg)}deg)` }} /><strong>{valueOrDash(slot.windDirectionDeg, "°")}</strong><span>{slot.windSpeedKmh === undefined ? "—" : formatWeatherWind(slot.windSpeedKmh, windUnit)}</span></div><p>{t("gusts")} <strong>{slot.windGustKmh === undefined ? "—" : formatWeatherWind(slot.windGustKmh, windUnit)}</strong></p></div><div className={styles.weatherHero}><strong>{slot.temperatureC === undefined ? "—" : formatWeatherTemperature(slot.temperatureC, temperatureUnit)}</strong></div><dl className={styles.weatherSecondary}>{secondary.map(({ label, value, Icon: DetailIcon }) => <div key={label}><dt><DetailIcon size={15} />{label}</dt><dd>{value}</dd></div>)}</dl><p role="status">{t("forecastFor")} {clock(slot.timestamp.replace("T", " " + t("at") + " "))} · {label(freshnessLabel(freshness))} · {t("unknownRun")}{loading && " · " + t("updatingWeather")}{error && " · " + t("refreshFailed")}</p><footer>{(error || freshness !== "FRESH") && <button type="button" disabled={loading} onClick={onRetry}>{t("refresh")}</button>}<strong>{modelName}</strong><span>{clock(retrieval(relativeUpdateLabel(slot.sourceUpdatedAt)))}</span></footer></article>;
}

function TafPeriod({ period, initial }: { period: ReturnType<typeof tafPeriods>[number]; initial: boolean }) {
  const { phase: t } = useLanguage();
  const [wind, gusts] = period.wind.split(" · " + t("gusts").toLowerCase() + " ");
  return <section><header><strong>{initial ? t("initialConditions") : period.label}</strong></header><dl><div className={styles.tafWind}><dt>{t("wind")}</dt><dd>{wind}</dd></div>{gusts && <div><dt>{t("gusts")}</dt><dd>{gusts}</dd></div>}{period.cavok && <div><dt>{t("ceilingVisibility")}</dt><dd>OK</dd></div>}{period.visibility && <div><dt>{t("visibility")}</dt><dd>{period.visibility}</dd></div>}{period.clouds && <div><dt>{t("clouds")}</dt><dd>{period.clouds}</dd></div>}{period.phenomena && <div><dt>{t("phenomena")}</dt><dd>{period.phenomena}</dd></div>}</dl></section>;
}

function AviationCards({ result, loading }: { result: AviationWeatherResult | null; loading: boolean }) {
  const { phase: t, language, label, bulletin } = useLanguage();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const initial = window.setTimeout(update, 0);
    const timer = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, []);
  if (loading || now === null) return <section className={`${styles.card} ${styles.empty}`}>{t("aviationLoading")}</section>;
  if (!result?.data) return <section className={`${styles.card} ${styles.empty}`}>{result?.error.message ? label(result.error.message) : t("aviationUnavailable")}</section>;
  const metarFreshness = aviationFreshness(result.data, "metar", now);
  const tafFreshness = aviationFreshness(result.data, "taf", now);
  const metar = result.data.metarRaw ? metarDisplay(result.data.metarRaw, language) : null;
  const periods = result.data.tafRaw ? tafPeriods(result.data.tafRaw, language) : [];
  const rows = metar ? [{ label: t("wind"), value: metar.wind, Icon: Wind }, ...(metar.cavok ? [{ label: t("ceilingVisibility"), value: "OK", Icon: Eye }] : []), ...(metar.visibility ? [{ label: t("visibility"), value: metar.visibility, Icon: Eye }] : []), ...(metar.clouds ? [{ label: t("clouds"), value: metar.clouds, Icon: Cloud }] : []), ...(metar.phenomena ? [{ label: t("weatherPhenomena"), value: metar.phenomena, Icon: CloudRain }] : []), { label: t("temperature"), value: metar.temperature, Icon: Thermometer }, { label: t("dewPoint"), value: metar.dewPoint, Icon: Droplets }, { label: "QNH", value: metar.qnh, Icon: Gauge }] : [];
  return <><section className={`${styles.card} ${styles.aviationCard}`}><h2>METAR</h2><p role="status" style={{ color: metarFreshness.usable ? "var(--bc-color-text-secondary)" : "var(--bc-color-warning, #fbbf24)" }}>{bulletin(metarFreshness.label)}</p>{metar ? <dl className={styles.aviationRows}>{rows.map(({ label, value, Icon }) => <div key={label}><dt><Icon size={15} />{label}</dt><dd>{value}</dd></div>)}</dl> : <p className={styles.empty}>{t("noMetar")}</p>}{result.data.metarRaw && <details><summary>{t("rawMetar")}</summary><pre>{result.data.metarRaw}</pre></details>}</section><section className={`${styles.card} ${styles.aviationCard}`}><h2>TAF</h2><p role="status" style={{ color: tafFreshness.usable ? "var(--bc-color-text-secondary)" : "var(--bc-color-warning, #fbbf24)" }}>{bulletin(tafFreshness.label)}</p>{result.data.tafRaw ? <><p className={styles.tafValidity}>{t("validity")} <strong>{tafValidity(result.data.tafRaw, language)}</strong></p><div className={styles.tafPeriods}>{periods.map((period, index) => <TafPeriod key={index} period={period} initial={index === 0} />)}</div><details><summary>{t("rawTaf")}</summary><pre>{result.data.tafRaw}</pre></details></> : <p className={styles.empty}>{t("noTaf")}</p>}</section><section className={`${styles.card} ${styles.aviationAnalysis}`}><h2><span aria-hidden="true">🎈</span> {t("analysisBC")}</h2>{(!metarFreshness.usable || !tafFreshness.usable) && <p role="status">{t("oldBulletins")}</p>}<p>{aviationAnalysis(result.data.metarRaw, result.data.tafRaw, language)}</p></section></>;
}

function AviationAirportPicker({ favorites, selected, onChange }: { favorites: readonly AviationAirportFavorite[]; selected: string | null; onChange(next: { selected: string | null; favorites: AviationAirportFavorite[] }): void }) {
  const { phase: t } = useLanguage();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<AviationAirportFavorite & { locality?: string }>>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  useEffect(() => { if (!adding || query.trim().length < 2) { setResults([]); setSearching(false); setSearchError(null); return; } let active = true; const controller = new AbortController(); const searchedQuery = query.trim(); setSearching(true); setSearchError(null); const timeout = window.setTimeout(() => { fetch(`/api/aviation/airports/search?q=${encodeURIComponent(searchedQuery)}`, { signal: controller.signal }).then(async (response) => { const payload = await response.json() as { results?: Array<AviationAirportFavorite & { locality?: string }>; error?: { message?: string } }; if (!response.ok) throw new Error(payload.error?.message || t("searchUnavailable")); return payload; }).then((payload) => { if (active) setResults(payload.results ?? []); }).catch((error: unknown) => { if (active && !(error instanceof DOMException && error.name === "AbortError")) { setResults([]); setSearchError("La recherche d’aérodrome est indisponible. Réessayez."); } }).finally(() => { if (active) setSearching(false); }); }, 350); return () => { active = false; controller.abort(); window.clearTimeout(timeout); }; }, [adding, query]);
  const add = (favorite: AviationAirportFavorite) => { const next = [...favorites.filter(({ icao }) => icao !== favorite.icao), favorite]; onChange({ selected: favorite.icao, favorites: next }); setAdding(false); setQuery(""); setResults([]); };
  const remove = (icao: string) => { const next = favorites.filter((favorite) => favorite.icao !== icao); onChange({ selected: selected === icao ? next[0]?.icao ?? null : selected, favorites: next }); };
  return <section className={`${styles.card} ${styles.preferenceGroup}`}><div className={styles.preferenceHeading}><span className={styles.eyebrow}>{t("aviationAirport")}</span><div className={styles.aviationActions}><button type="button" onClick={() => setAdding(true)}><Plus size={14} />{t("add")}</button><button type="button" onClick={() => setEditing((value) => !value)}>{t("edit")}</button></div></div><div className={styles.chips}>{favorites.length === 0 ? <span className={styles.empty}>{t("noAviationAirport")}</span> : favorites.map((favorite) => <span className={styles.editableChip} key={favorite.icao}><button type="button" aria-pressed={favorite.icao === selected} onClick={() => onChange({ selected: favorite.icao, favorites: [...favorites] })}>{favorite.icao}</button>{editing && <button type="button" aria-label={t("removeAirport", { icao: favorite.icao })} onClick={() => remove(favorite.icao)}><Trash2 size={13} /></button>}</span>)}</div>{adding && <div className={styles.airportSearch}><input type="search" enterKeyHint="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("airportQuery")} autoFocus />{query.trim().length < 2 ? <p className={styles.airportSearchStatus}>{t("airportSearch")}</p> : searching ? <p className={styles.airportSearchStatus}>{t("searching")}</p> : searchError ? <p className={styles.airportSearchStatus} role="alert">{t("airportSearchError")}</p> : results.length === 0 ? <p className={styles.airportSearchStatus}>{t("noAirportFound")}</p> : results.map((result) => <button className={styles.airportSearchResult} type="button" key={result.icao} onClick={() => add(result)}><strong>{result.icao}</strong><span>{result.name}</span>{result.locality && <small>{result.locality}</small>}</button>)}<button className={styles.airportSearchClose} type="button" onClick={() => setAdding(false)}>{t("close")}</button></div>}</section>;
}

export default function WeatherPage() {
  const { phase: t, locale } = useLanguage();
  const preferences = useWeatherPreferences();
  const units = useUnitPreferences();
  const { clock } = useClock();
  const [tab, setTab] = useState<"weather" | "aviation">("weather");
  const [aviation, setAviation] = useState<AviationWeatherResult | null>(null);
  const [aviationLoading, setAviationLoading] = useState(false);
  const [aviationAirport, setAviationAirport] = useState<string | null>(null);
  const [aviationFavorites, setAviationFavorites] = useState<AviationAirportFavorite[]>([]);
  const [aviationPreferencesReady, setAviationPreferencesReady] = useState(false);
  const [weatherFavoriteManagerOpen, setWeatherFavoriteManagerOpen] = useState(false);
  useEffect(() => { preferences.resetToCurrent(); return preferences.resetToCurrent; }, [preferences.resetToCurrent]);
  useEffect(() => { if (aviationPreferencesReady) return; const saved = loadAviationPreferences() ?? saveAviationPreferences(null, []); setAviationAirport(saved.airportIcao); setAviationFavorites(saved.favorites); setAviationPreferencesReady(true); }, [aviationPreferencesReady]);
  useEffect(() => {
    if (tab !== "aviation" || !aviationPreferencesReady) return;
    const controller = new AbortController();
    const keepLastOrError = (result: AviationWeatherResult) => {
      if (controller.signal.aborted) return;
      setAviation((previous) => {
        const retained = result.data ?? retainStaleAviation(previous?.data ?? null, aviationAirport);
        return retained ? { data: retained, error: null } : result;
      });
    };
    const initial = window.setTimeout(() => {
      setAviationLoading(true);
      loadAviationWeatherForAirport(aviationAirport, controller.signal)
        .then(keepLastOrError)
        .catch(() => keepLastOrError({ data: null, error: { code: "SOURCE_UNAVAILABLE", message: "Données aviation indisponibles" } }))
        .finally(() => { if (!controller.signal.aborted) setAviationLoading(false); });
    }, 0);
    return () => { controller.abort(); window.clearTimeout(initial); };
  }, [tab, aviationAirport, aviationPreferencesReady]);
  const model = preferences.weatherModel ?? "";
  const dayLabel = preferences.selectedDay ? new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(new Date(`${preferences.selectedDay}T12:00:00`)) : t("day");
  const previousTimeDisabled = preferences.timeIndex <= 0 && preferences.dayIndex <= 0;
  const nextTimeDisabled = preferences.timeIndex < 0 || (preferences.timeIndex >= preferences.times.length - 1 && preferences.dayIndex >= preferences.days.length - 1);
  const updateAviationPreferences = ({ selected, favorites }: { selected: string | null; favorites: AviationAirportFavorite[] }) => { const saved = saveAviationPreferences(selected, favorites); setAviationAirport(saved.airportIcao); setAviationFavorites(saved.favorites); setAviationPreferencesReady(true); };
  return <main className={styles.screen}><header><Link href="/" aria-label={t("backCockpit")}><ArrowLeft /></Link><div className={styles.tabs} role="tablist"><button role="tab" aria-selected={tab === "weather"} onClick={() => setTab("weather")}>{t("weather")}</button><button role="tab" aria-selected={tab === "aviation"} onClick={() => setTab("aviation")}>METAR TAF</button></div></header>{tab === "weather" ? <div className={styles.content}><section className={`${styles.card} ${styles.preferenceGroup}`}><div className={styles.preferenceHeading}><span className={styles.eyebrow}>{t("weatherPlace")}</span><button type="button" onClick={() => setWeatherFavoriteManagerOpen(true)}>{t("manage")}</button></div><div className={styles.chips}>{preferences.favorites.length === 0 ? <span className={styles.empty}>{t("noWeatherLocation")}</span> : preferences.favorites.map((favorite) => <span className={styles.editableChip} key={favorite.id}><button type="button" aria-pressed={favorite.id === preferences.favoriteWeatherLocationId} onClick={() => preferences.setFavoriteWeatherLocationId(favorite.id)}>{favorite.name}</button></span>)}</div></section><section className={`${styles.card} ${styles.preferenceGroup}`}><span className={styles.eyebrow}>{t("weatherModel")}</span><div className={styles.chips}>{SUPPORTED_WEATHER_MODELS.map((item) => <button type="button" key={item.id} aria-pressed={item.providerModelId === model} onClick={() => preferences.setWeatherModel(item.providerModelId)}>{item.label}</button>)}</div></section><section className={styles.forecast}><div className={styles.temporalNav}><Stepper label={t("day")} value={dayLabel} onPrevious={() => preferences.changeDay(-1)} onNext={() => preferences.changeDay(1)} previousDisabled={preferences.dayIndex <= 0} nextDisabled={preferences.dayIndex < 0 || preferences.dayIndex >= preferences.days.length - 1} /><Stepper label={t("flightTime")} value={preferences.selectedTime ? clock(preferences.selectedTime) : t("flightTime")} onPrevious={() => preferences.changeTime(-1)} onNext={() => preferences.changeTime(1)} previousDisabled={previousTimeDisabled} nextDisabled={nextTimeDisabled} /></div><SelectedWeatherCard freshness={preferences.freshness} slot={preferences.selectedPoint} sunTimes={preferences.sunTimes} modelName={preferences.modelName} windUnit={units.weather.windSpeedUnit} temperatureUnit={units.weather.temperatureUnit} loading={preferences.loading} error={preferences.error} onRetry={preferences.retry} /></section></div> : <div className={styles.content}><AviationAirportPicker favorites={aviationFavorites} selected={aviationAirport} onChange={updateAviationPreferences} /><AviationCards result={aviation?.data && aviation.data.airport !== aviationAirport ? null : aviation} loading={aviationLoading} /></div>}{weatherFavoriteManagerOpen && <WeatherFavoriteManager favorites={preferences.favorites} onClose={() => setWeatherFavoriteManagerOpen(false)} onAdd={(place) => preferences.addFavoriteWeatherLocation(place)} onRename={(id, name) => preferences.renameFavoriteWeatherLocation(id, name)} onRemove={(id) => preferences.removeFavoriteWeatherLocation(id)} />}</main>;
}
