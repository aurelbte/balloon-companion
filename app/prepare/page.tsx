"use client";

import TwelveHourInput from "../components/TwelveHourInput";
import { formatClock, confirmedDepartureZone } from "../lib/clock";
import { useClock } from "../hooks/useClock";
import { useMassPresentation } from "../hooks/useMassPresentation";
import MassInput from "../components/MassInput";
import { useLanguage } from "../contexts/LanguageContext";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { analysisPathWithLoadDemo } from "../lib/loadPerformance/demoMode";
import {
  CalendarDays,
  ChevronRight,
  Clock3,
  Moon,
  Sunrise,
  Timer,
  X,
} from "lucide-react";
import NavigationBar from "../components/NavigationBar";
import BalloonSelector from "../components/prepare/BalloonSelector";
import { useBalloonRegistry } from "../hooks/useBalloons";
import { resolvePreparationBalloon, withPreparationBalloonChoice } from "../lib/preparationBalloonSelection";
import LaunchPointMapDialog from "../components/prepare/LaunchPointMapDialog";
import TerrainSelector from "../components/prepare/TerrainSelector";
import {
  PREPARATION_STORAGE_VERSION,
  type StoredFlightPreparationV2,
} from "../lib/flightStorage";
import {
  loadPreparationDraft,
  savePreparationDraft,
} from "../lib/preparationDraftStorage";
import {
  combineLocalDateAndTime,
  durationMinutesToSeconds,
  optionalVerticalRate,
  WEATHER_MODEL_REGISTRY,
  type GeocodingResult,
  type TrajectoryFormState,
  type MultiAltitudeProjectionRequest,
  type NumericAltitudeOption,
} from "../lib/trajectory/integration";
import { saveTrajectoryAnalysisRequest } from "../lib/trajectory/projectionStorage";
import { DATA_SCOPE_CHANGED_EVENT, getRuntimeDataScopeGeneration } from "../lib/auth/dataScopeRuntime";
import { FAVORITE_LAUNCH_SITES_EVENT, findFavoriteForSite, addFavoriteLaunchSite, loadFavoriteLaunchSites, removeFavoriteLaunchSite, saveFavoriteLaunchSites, updateFavoriteLaunchSite, type FavoriteLaunchSite } from "../lib/favoriteLaunchSites";
import {
  clampVerticalRateMps,
  normalizeTimeInput,
  optionalAscentRateMps,
  optionalDescentRateMps,
  stepVerticalRateMps,
  validDurationMinutes,
} from "../lib/preparationInputs";
import { calculateSunTimes } from "../lib/weather/sunTimes";
import { loadHourlyWeatherForecast } from "../lib/weather/hourlyForecastService";
import { isValidTimeZone, zonedDateTimeParts } from "../lib/timeZone.ts";
import styles from "./Prepare.module.css";

const DURATION_PRESETS = [30, 45, 60, 75, 90] as const;
function localDateParts(value: string | null, timeZone?: string): { date: string; time: string } {
  if (!value) return { date: "", time: "" };
  if (timeZone) return zonedDateTimeParts(value, timeZone) ?? { date: "", time: "" };
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return { date: "", time: "" };
  return {
    date: `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(
      2,
      "0",
    )}-${String(parsed.getDate()).padStart(2, "0")}`,
    time: `${String(parsed.getHours()).padStart(2, "0")}:${String(
      parsed.getMinutes(),
    ).padStart(2, "0")}`,
  };
}

function initialForm(): TrajectoryFormState {
  return {
    launchSite: null,
    launchSearch: "",
    date: "",
    time: "",
    durationMinutes: "",
    targetAltitudeAmslM: "",
    selectedAltitudes: [],
    weatherModel: "",
    ascentRateMps: 0,
    descentRateMps: 0,
    balloonName: "",
    occupantsWeightKg: "",
  };
}

function parseNumber(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function preparationSnapshot(
  form: TrajectoryFormState,
  previous: StoredFlightPreparationV2 | null,
  now: number,
  departureTime: string | null,
  launchTimeZone?: string,
): StoredFlightPreparationV2 {
  const duration = parseNumber(form.durationMinutes);
  const altitude = parseNumber(form.targetAltitudeAmslM);
  const ascentRate = optionalAscentRateMps(form.ascentRateMps);
  const descentRate = form.descentRateMps === 0 ? undefined : -optionalDescentRateMps(form.descentRateMps)!;
  const occupantsWeight = parseNumber(form.occupantsWeightKg);
  return {
    storageVersion: PREPARATION_STORAGE_VERSION,
    launchSite: form.launchSite
      ? {
          name: form.launchSite.name,
          latitude: form.launchSite.latitude,
          longitude: form.launchSite.longitude,
        }
      : null,
    ...(!form.launchSite && form.launchSearch.trim()
      ? { unresolvedLaunchSiteName: form.launchSearch.trim() }
      : {}),
    departureTime,
    ...(launchTimeZone ? { launchTimeZone } : {}),
    durationMinutes: duration !== null && duration > 0 ? duration : null,
    weatherModel: form.weatherModel,
    targetAltitudeAmslM:
      altitude !== null && altitude >= 0 ? altitude : null,
    selectedAltitudes: form.selectedAltitudes,
    ...(altitude !== null &&
    form.selectedAltitudes.includes(altitude as NumericAltitudeOption)
      ? { primaryAltitudeAmslM: altitude }
      : {}),
    ...(ascentRate === undefined ? {} : { ascentRateMps: ascentRate }),
    ...(descentRate === undefined ? {} : { descentRateMps: descentRate }),
    ...(form.balloonName.trim()
      ? { balloonName: form.balloonName.trim() }
      : {}),
    ...(form.balloonName && occupantsWeight !== null && occupantsWeight > 0
      ? { occupantsWeightKg: occupantsWeight }
      : {}),
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
}

function displayPreparationDate(value: string, locale: string, todayLabel: string): string {
  if (!value) return "—";
  const today = new Date();
  const parsed = new Date(`${value}T12:00:00`);
  if (
    parsed.getFullYear() === today.getFullYear() &&
    parsed.getMonth() === today.getMonth() &&
    parsed.getDate() === today.getDate()
  ) {
    return todayLabel;
  }
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
  }).format(parsed);
}

function displayDuration(value: string): string {
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes <= 0) return "—";
  const hours = Math.floor(minutes / 60);
  const remainder = Math.round(minutes % 60);
  return hours > 0
    ? `${hours}h${String(remainder).padStart(2, "0")}`
    : `${remainder} min`;
}

export default function PreparePage() {
  const { phase: t, locale, label } = useLanguage();
  const { clock, timeFormat } = useClock();
  const { massUnit, massText } = useMassPresentation();
  const balloonRegistry = useBalloonRegistry();
  const balloons = balloonRegistry.balloons;
  const router = useRouter();
  const [formDraft, setForm] = useState<TrajectoryFormState>(initialForm);
  const [balloonExplicitlyCleared, setBalloonExplicitlyCleared] = useState(false);
  const explicitBalloonId = formDraft.balloonName || (balloonExplicitlyCleared ? "" : undefined);
  const form = useMemo(() => explicitBalloonId !== undefined ? formDraft : {
    ...formDraft,
    balloonName: resolvePreparationBalloon(balloons, undefined, balloonRegistry.activeBalloonId)?.id ?? "",
  }, [formDraft, explicitBalloonId, balloons, balloonRegistry.activeBalloonId]);
  const [storageReady, setStorageReady] = useState(false);
  const [formDirty, setFormDirty] = useState(false);
  const [locating, setLocating] = useState(false);
  const [customDurationOpen, setCustomDurationOpen] = useState(false);
  const [customDuration, setCustomDuration] = useState("");
  const [timeDigits, setTimeDigits] = useState("");
  const [timeError, setTimeError] = useState<string | null>(null);
  const [confirmedZone, setConfirmedZone] = useState<string | null>(null);
  const [periodSelected, setPeriodSelected] = useState(false);
  const zone = form.launchTimeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const launchTimeZone = confirmedDepartureZone(form.launchTimeZone, zone, confirmedZone);
  const completeTime = timeFormat === "12h" ? periodSelected : timeDigits === form.time.replace(":", "");
  const departure = useMemo(() => {
    if (!form.date || !form.time || !completeTime || !launchTimeZone) return null;
    return combineLocalDateAndTime(form.date, form.time, launchTimeZone);
  }, [form.date, form.time, completeTime, launchTimeZone]);
  useEffect(() => setConfirmedZone(null), [form.launchSite, form.launchTimeZone]);
  useEffect(() => setPeriodSelected(false), [timeFormat]);
  const [favoriteTerrains, setFavoriteTerrains] = useState<FavoriteLaunchSite[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [launchPointDraft, setLaunchPointDraft] =
    useState<GeocodingResult | null>(null);
  const submissionRef = useRef(false);
  const [terrainScope, setTerrainScope] = useState(0);
  const scopeRef = useRef(getRuntimeDataScopeGeneration());

  useEffect(() => {
    const stored = loadPreparationDraft();
    const timer = window.setTimeout(() => {
      if (stored) {
        setBalloonExplicitlyCleared(stored.balloonName === "");
        const departure = localDateParts(stored.departureTime, stored.launchTimeZone);
        setTimeDigits(departure.time.replace(":", ""));
        setForm({
          launchSite: stored.launchSite
            ? {
                id: `stored-${stored.launchSite.latitude}-${stored.launchSite.longitude}`,
                name: stored.launchSite.name,
                latitude: stored.launchSite.latitude,
                longitude: stored.launchSite.longitude,
              }
            : null,
          launchSearch:
            stored.launchSite?.name ?? stored.unresolvedLaunchSiteName ?? "",
          date: departure.date,
          time: departure.time,
          launchTimeZone: stored.launchTimeZone,
          durationMinutes:
            stored.durationMinutes === null
              ? ""
              : String(stored.durationMinutes),
          targetAltitudeAmslM:
            stored.targetAltitudeAmslM === null
              ? ""
              : String(stored.targetAltitudeAmslM),
          selectedAltitudes:
            stored.selectedAltitudes ?? [],
          weatherModel: WEATHER_MODEL_REGISTRY.some(
            (model) =>
              model.providerModelId === stored.weatherModel &&
              model.supported,
          )
            ? stored.weatherModel
            : "",
          ascentRateMps: clampVerticalRateMps(stored.ascentRateMps ?? 0),
          descentRateMps: -clampVerticalRateMps(Math.abs(stored.descentRateMps ?? 0)),
          balloonName: stored.balloonName ?? "",
          occupantsWeightKg:
            stored.balloonName === "" || stored.occupantsWeightKg === undefined
              ? ""
              : String(stored.occupantsWeightKg),
        });
      }
      setStorageReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!storageReady || !formDirty) return;
    const previous = loadPreparationDraft();
    const timer = window.setTimeout(() => {
      savePreparationDraft(withPreparationBalloonChoice(preparationSnapshot(form, previous, Date.now(), departure, launchTimeZone), explicitBalloonId));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [form, formDirty, storageReady, explicitBalloonId, departure, launchTimeZone]);

  useEffect(() => {
    if (!form.launchSite || typeof navigator === "undefined" || !navigator.onLine) return;
    const site = form.launchSite;
    const timezoneLookupModel = form.weatherModel || "gfs_seamless";
    const controller = new AbortController();
    void loadHourlyWeatherForecast({ latitude: site.latitude, longitude: site.longitude, weatherModel: timezoneLookupModel }, controller.signal)
      .then((forecast) => {
        if (!forecast.timezone || !isValidTimeZone(forecast.timezone)) return;
        setForm((current) => current.launchSite?.latitude === site.latitude && current.launchSite.longitude === site.longitude
          ? { ...current, launchTimeZone: forecast.timezone }
          : current);
      }).catch(() => undefined);
    return () => controller.abort();
  }, [form.launchSite, form.weatherModel]);

  useEffect(() => {
    const refresh = () => setFavoriteTerrains(loadFavoriteLaunchSites());
    const changeScope = () => {
      refresh();
      const generation = getRuntimeDataScopeGeneration();
      if (generation !== scopeRef.current) {
        scopeRef.current = generation;
        setLaunchPointDraft(null);
        setForm(current => ({ ...current, launchSite: null, launchSearch: "", launchTimeZone: undefined }));
      }
      setTerrainScope(generation);
    };
    changeScope();
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, changeScope);
    window.addEventListener(FAVORITE_LAUNCH_SITES_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, changeScope);
      window.removeEventListener(FAVORITE_LAUNCH_SITES_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const update = <Key extends keyof TrajectoryFormState>(
    key: Key,
    value: TrajectoryFormState[Key],
  ) => {
    setFormDirty(true);
    setForm((current) => ({ ...current, [key]: value }));
  };

  const selectedDurationIsPreset = useMemo(
    () =>
      DURATION_PRESETS.some(
        (minutes) => String(minutes) === form.durationMinutes,
      ),
    [form.durationMinutes],
  );

  const sunTimes = useMemo(() => {
    if (!form.launchSite || !form.date) return null;
    return calculateSunTimes(
      form.date,
      form.launchSite.latitude,
      form.launchSite.longitude,
      form.launchTimeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  }, [form.date, form.launchSite, form.launchTimeZone]);

  const updateTimeDigits = (value: string) => {
    const normalized = normalizeTimeInput(value);
    setTimeDigits(normalized.digits);
    setTimeError(normalized.error);
    if (normalized.time) update("time", normalized.time);
  };

  const finalizeTimeDigits = () => {
    const normalized = normalizeTimeInput(timeDigits, true);
    setTimeDigits(normalized.time ? normalized.digits : form.time.replace(":", ""));
    setTimeError(normalized.error);
    if (normalized.time) update("time", normalized.time);
  };

  const beginTimeEdit = () => {
    setTimeDigits("");
    setTimeError(null);
  };

  const updateFavorites = (
    updater: (current: FavoriteLaunchSite[]) => FavoriteLaunchSite[],
  ) => {
    const next = updater(favoriteTerrains);
    if (saveFavoriteLaunchSites(next)) setFavoriteTerrains(next);
  };

  const useCurrentPosition = () => {
    if (!navigator.geolocation || locating) {
      setError("La géolocalisation n’est pas disponible.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const site: GeocodingResult = {
          id: `gps-${coords.latitude}-${coords.longitude}`,
          name: "Ma position",
          latitude: coords.latitude,
          longitude: coords.longitude,
        };
        setForm((current) => ({
          ...current,
          launchSite: site,
          launchTimeZone: undefined,
          launchSearch: site.name,
        }));
        setFormDirty(true);
        setLocating(false);
      },
      () => {
        setError("La position n’a pas pu être obtenue.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  };

  const buildRequest = (): MultiAltitudeProjectionRequest | null => {
    const launchDateTimeIso = departure;
    const durationMinutes = parseNumber(form.durationMinutes);
    const altitude = parseNumber(form.targetAltitudeAmslM);
    const optionalClimbRate = optionalVerticalRate(form.ascentRateMps);
    const optionalDescentRate = optionalVerticalRate(Math.abs(form.descentRateMps));
    if (!form.launchSite) {
      setError("Sélectionnez un point de départ.");
      return null;
    }
    if (!launchTimeZone) {
      setError(t("confirmDeviceZone"));
      return null;
    }
    if (!launchDateTimeIso) {
      setError("La date ou l’heure est invalide.");
      return null;
    }
    if (durationMinutes === null || durationMinutes <= 0 || durationMinutes > 180) {
      setError("La durée doit être comprise entre 1 et 180 minutes.");
      return null;
    }
    const numericAltitudes = form.selectedAltitudes.filter(
      (value): value is NumericAltitudeOption => typeof value === "number",
    );
    const primaryAltitude =
      altitude !== null &&
      numericAltitudes.includes(altitude as NumericAltitudeOption)
        ? altitude
        : numericAltitudes.at(-1);
    return {
      version: 2,
      launchSite: {
        name: form.launchSite.name,
        latitude: form.launchSite.latitude,
        longitude: form.launchSite.longitude,
      },
      launchDateTimeIso,
      ...(launchTimeZone ? { launchTimeZone } : {}),
      durationSeconds: durationMinutesToSeconds(durationMinutes),
      altitudesAmslM: form.selectedAltitudes,
      ...(primaryAltitude === undefined
        ? {}
        : { primaryAltitudeAmslM: primaryAltitude }),
      ...(optionalClimbRate === undefined
        ? {}
        : { climbRateMps: optionalClimbRate }),
      ...(optionalDescentRate === undefined
        ? {}
        : { descentRateMps: optionalDescentRate }),
      weatherModel: form.weatherModel,
    };
  };

  const submitProjection = async () => {
    if (submissionRef.current) return;
    const request = buildRequest();
    if (!request) return;
    submissionRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const storedPreparation = loadPreparationDraft();
      savePreparationDraft(
        withPreparationBalloonChoice(preparationSnapshot(form, storedPreparation, Date.now(), departure, launchTimeZone), explicitBalloonId ?? (form.balloonName || undefined)),
      );
      if (!saveTrajectoryAnalysisRequest(request)) {
        setError("Les paramètres ne peuvent pas être ouverts sur la carte.");
        return;
      }
      router.push(analysisPathWithLoadDemo());
    } catch {
      setError(
        "La projection n’a pas pu être calculée. Vérifiez la connexion et réessayez.",
      );
    } finally {
      submissionRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-dvh pb-[calc(82px+env(safe-area-inset-bottom))] pt-[max(8px,env(safe-area-inset-top))]">
      <div className={`${styles.content} mx-auto w-full max-w-3xl px-4 sm:px-6`}>
        <header className="mb-1">
          <p
            className="text-[10px] font-semibold uppercase tracking-[0.2em]"
            style={{ color: "var(--bc-accent)" }}
          >
            {t("planning")}
          </p>
          <h1 className="text-[clamp(1.5rem,6vw,2.25rem)] font-semibold leading-tight tracking-[-0.035em]">
            {t("planningTitle")}
          </h1>
          <p
            className="max-w-lg text-[11px] leading-tight"
            style={{ color: "var(--bc-color-text-secondary)" }}
          >
            {t("planningIntro")}
          </p>
        </header>

        <div className={styles.columns}>
          <div className={styles.primaryColumn}>
        <section
          className="relative rounded-[24px] border p-2 sm:p-3"
          style={{
            background:
              "linear-gradient(145deg, var(--bc-color-surface), var(--bc-color-canvas-elevated))",
            borderColor: "var(--bc-border)",
            boxShadow: "var(--bc-shadow-panel)",
          }}
          aria-labelledby="flight-context-title"
        >
          <h2
            id="flight-context-title"
            className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em]"
            style={{ color: "var(--bc-color-text-muted)" }}
          >
            {t("flightContext")}
          </h2>

          <TerrainSelector
            key={terrainScope}
            value={form.launchSite?.id.startsWith("gps-") && form.launchSearch === "Ma position" ? t("storedPosition") : form.launchSearch}
            hasSelectedTerrain={Boolean(form.launchSite)}
            locating={locating}
            onValueChange={(value) => {
              update("launchSearch", value);
              update("launchSite", null);
              update("launchTimeZone", undefined);
            }}
            onLocate={useCurrentPosition}
            favoriteTerrains={favoriteTerrains}
            selectedTerrain={form.launchSite}
            onAddFavorite={(terrain, displayName) => {
              const duplicate = findFavoriteForSite(favoriteTerrains, terrain);
              if (duplicate) return t("duplicate", { name: duplicate.name });
              const next = addFavoriteLaunchSite(favoriteTerrains, terrain, undefined, displayName);
              if (!saveFavoriteLaunchSites(next)) return t("localSaveFailed");
              setFavoriteTerrains(next);
              return null;
            }}
            onUpdateFavorite={(favoriteId, point, displayName) => {
              const result = updateFavoriteLaunchSite(favoriteTerrains, favoriteId, {
                name: displayName,
                latitude: point.latitude,
                longitude: point.longitude,
                ...(point.id !== favoriteId && { sourceName: point.name }),
                ...(/^(ourairports|geonames):/.test(point.id) && {
                  association: { sourceId: point.id, icaoCode: point.icaoCode },
                }),
              });
              if (result.duplicate) return t("duplicate", { name: result.duplicate.name });
              if (!saveFavoriteLaunchSites(result.favorites)) return t("localSaveFailed");
              setFavoriteTerrains(result.favorites);
              return null;
            }}
            onRemoveFavorite={(terrain) =>
              updateFavorites((current) =>
                removeFavoriteLaunchSite(current, terrain),
              )
            }
            onSelectFavorite={(favorite) => {
              setForm((current) => ({
                ...current,
                launchSite: favorite,
                launchTimeZone: undefined,
                launchSearch: favorite.name,
              }));
              setFormDirty(true);
            }}
            onSelectSuggestion={(suggestion) => {
              setLaunchPointDraft(suggestion);
            }}
            onRequestMapSelection={() => {
              if (form.launchSite) setLaunchPointDraft(form.launchSite);
            }}
          />

          <div className={timeFormat === "12h" ? "grid grid-cols-2 gap-2" : "grid grid-cols-3 gap-2"}>
            <label
              className={`${styles.dateField} relative flex min-h-14 cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border p-2`}
              style={{
                background: "rgb(255 255 255 / 3%)",
                borderColor: "var(--bc-border)",
              }}
            >
              <CalendarDays
                size={17}
                style={{ color: "var(--bc-accent)" }}
              />
              <span>
                <span
                  className="block text-[9px] font-semibold uppercase tracking-[0.12em]"
                  style={{ color: "var(--bc-color-text-muted)" }}
                >
                  {t("flightDate")}
                </span>
                <span className="block truncate text-sm font-semibold">
                  {displayPreparationDate(form.date, locale, t("today"))}
                </span>
              </span>
              <input
                type="date"
                value={form.date}
                onChange={(event) => update("date", event.target.value)}
                className={styles.dateInput}
                aria-label={t("flightDate")}
              />
            </label>

            <div
              className="flex min-h-14 cursor-text flex-col justify-between rounded-2xl border p-2 text-left"
              style={{
                background: "rgb(255 255 255 / 3%)",
                borderColor: timeError
                  ? "var(--bc-danger)"
                  : "var(--bc-border)",
              }}
            >
              <Clock3
                size={17}
                className="pointer-events-none"
                style={{ color: "var(--bc-accent)" }}
              />
              <span>
                <span
                  className="block text-[9px] font-semibold uppercase tracking-[0.12em]"
                  style={{ color: "var(--bc-color-text-muted)" }}
                >
                  {t("flightTime")} · {timeFormat === "12h" ? "12 h" : "24 h"}
                </span>
                {timeFormat === "12h" ? (
                  <TwelveHourInput explicitPeriod required label={t("timeInput")} value={form.time}
                    onChange={time => {
                      setTimeDigits(time.replace(":", ""));
                      setPeriodSelected(Boolean(time));
                      setTimeError(null);
                      update("time", time);
                    }} />
                ) : <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  enterKeyHint="next"
                  maxLength={5}
                  value={
                    timeDigits.length === 4
                      ? `${timeDigits.slice(0, 2)}:${timeDigits.slice(2, 4)}`
                      : timeDigits
                  }
                  onChange={(event) => updateTimeDigits(event.target.value)}
                  onBlur={finalizeTimeDigits}
                  onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); finalizeTimeDigits(); (event.currentTarget.closest(".grid")?.querySelector("button") as HTMLButtonElement | null)?.focus(); } }}
                  onFocus={beginTimeEdit}
                  onPointerDown={(event) => { if (document.activeElement === event.currentTarget) beginTimeEdit(); }}
                  className="block w-full border-0 bg-transparent p-0 text-sm font-semibold outline-none"
                  placeholder="—:—"
                  aria-label={t("timeInput")}
                  aria-invalid={Boolean(timeError)}
                  aria-describedby={timeError ? "time-error" : undefined}
                />}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setCustomDuration(form.durationMinutes);
                setCustomDurationOpen(true);
              }}
              className={`flex min-h-14 flex-col justify-between rounded-2xl border p-2 text-left ${timeFormat === "12h" ? "col-span-2" : ""}`}
              style={{
                background: "rgb(255 255 255 / 3%)",
                borderColor:
                  !form.durationMinutes || selectedDurationIsPreset
                  ? "var(--bc-border)"
                  : "var(--bc-accent)",
              }}
            >
              <Timer size={17} style={{ color: "var(--bc-accent)" }} />
              <span>
                <span
                  className="block text-[9px] font-semibold uppercase tracking-[0.12em]"
                  style={{ color: "var(--bc-color-text-muted)" }}
                >
                  {t("duration")}
                </span>
                <span className="block text-sm font-semibold">
                  {displayDuration(form.durationMinutes)}
                </span>
              </span>
            </button>
          </div>
          <div className="mt-2 text-center text-xs tabular-nums" role="status">
            <p>{t("flightDate")} {form.date || "—"} · {t(form.launchTimeZone ? "departureZone" : "deviceZone")} {zone}</p>
            <p>{completeTime && form.time ? (timeFormat === "12h" ? form.time : formatClock(form.time, "12h")) : "—"} · UTC {departure ? departure.slice(0, 10) + " " + departure.slice(11, 16) : "—"}</p>
            {!departure && launchTimeZone && form.date && form.time && completeTime && <p>{t("ambiguousTime")}</p>}
          </div>
          {form.launchSite && !form.launchTimeZone && (
            <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={confirmedZone === zone}
                onChange={event => setConfirmedZone(event.target.checked ? zone : null)} />
              {t("confirmDeviceZone")} ({zone})
            </label>
          )}
          {sunTimes && (
            <p
              className="mt-2 flex items-center justify-center gap-2 text-xs font-semibold tabular-nums"
              style={{ color: "var(--bc-color-text-secondary)" }}
              aria-label={t("sunTimes", { sunrise: clock(sunTimes.sunrise), sunset: clock(sunTimes.sunset) })}
            >
              <span className="inline-flex items-center gap-1">
                <Sunrise size={15} style={{ color: "var(--bc-accent)" }} aria-hidden="true" />
                {t("sunrise")} {clock(sunTimes.sunrise)}
              </span>
              <span aria-hidden="true" style={{ color: "var(--bc-color-text-muted)" }}>·</span>
              <span className="inline-flex items-center gap-1">
                <Moon size={14} style={{ color: "var(--bc-accent)" }} aria-hidden="true" />
                {t("sunset")} {clock(sunTimes.sunset)}
              </span>
            </p>
          )}
          {timeError && (
            <p
              id="time-error"
              className="mt-1.5 text-[10px] font-semibold"
              style={{ color: "var(--bc-danger)" }}
            >
              {timeError && label(timeError)}
            </p>
          )}

        </section>
          </div>

          <div className={styles.secondaryColumn}>

        <section className="mt-1.5 rounded-[20px] border p-2" style={{ background: "var(--bc-surface)", borderColor: "var(--bc-border)" }} aria-labelledby="vertical-rates-title">
          <div className="mb-1 flex items-center justify-between">
            <h2 id="vertical-rates-title" className="text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--bc-color-text-muted)" }}>{t("vertical")}</h2>
            <span className="text-[10px]" style={{ color: "var(--bc-color-text-muted)" }}>{t("optional")}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {([
              ["ascentRateMps", t("climb"), 1],
              ["descentRateMps", t("descent"), -1],
            ] as const).map(([field, label, sign]) => {
              const magnitude = Math.abs(form[field]);
              const setMagnitude = (next: number) => update(field, sign * clampVerticalRateMps(next));
              const display = magnitude === 0
                ? "0"
                : `${sign > 0 ? "+" : "−"}${magnitude.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
              return (
                <div key={field} className="rounded-xl border px-1 py-1" style={{ borderColor: "var(--bc-border)" }}>
                  <span className="sr-only">{label}</span>
                  <div className="flex items-center justify-center gap-0.5">
                    <button type="button" onClick={() => setMagnitude(stepVerticalRateMps(magnitude, -1))} disabled={magnitude === 0} className="grid size-11 shrink-0 place-items-center rounded-lg border text-xl disabled:opacity-30" style={{ borderColor: "var(--bc-border)" }} aria-label={t("reduceRate", { rate: label.toLowerCase() })}>−</button>
                    <output className="min-w-[3.75rem] text-center text-sm font-semibold tabular-nums" aria-live="polite" aria-label={t("rateValue", { rate: label.toLowerCase(), value: display })}>{display}<span className="ml-0.5 text-[9px] font-normal" style={{ color: "var(--bc-color-text-muted)" }}>m/s</span></output>
                    <button type="button" onClick={() => setMagnitude(stepVerticalRateMps(magnitude, 1))} disabled={magnitude === 10} className="grid size-11 shrink-0 place-items-center rounded-lg border text-xl disabled:opacity-30" style={{ borderColor: "var(--bc-border)" }} aria-label={t("increaseRate", { rate: label.toLowerCase() })}>+</button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="mt-1.5">
          <BalloonSelector
            balloons={balloons}
            selectedBalloonId={
              balloons.some(
                (balloon) => balloon.id === form.balloonName,
              )
                ? form.balloonName
                : ""
            }
            onChange={(balloonId) => {
              setBalloonExplicitlyCleared(balloonId === "");
              setFormDirty(true);
              setForm((current) => ({
                ...current,
                balloonName: balloonId,
                occupantsWeightKg: balloonId
                  ? current.occupantsWeightKg
                  : "",
              }));
            }}
          />
        </div>

        <section
          className="mt-1.5 rounded-[24px] border p-2.5 transition-opacity sm:p-3"
          style={{
            background: "var(--bc-surface)",
            borderColor: "var(--bc-border)",
            opacity: form.balloonName ? 1 : 0.5,
          }}
          aria-labelledby="charge-title"
        >
          <h2
            id="charge-title"
            className={`${form.balloonName ? "mb-2" : "mb-1"} text-[10px] font-semibold uppercase tracking-[0.16em]`}
            style={{ color: "var(--bc-color-text-muted)" }}
          >
            {t("flightLoad")}
          </h2>
          {form.balloonName && <label className="flex min-h-12 items-center justify-between gap-4 rounded-2xl border px-3">
            <span>
              <span className="block text-sm font-semibold">
                {t("occupants")}
              </span>
              <span
                className="mt-0.5 block text-xs"
                style={{ color: "var(--bc-color-text-secondary)" }}
              >
                {t("allOccupants")}
              </span>
            </span>
            <span className="flex shrink-0 items-baseline gap-1">
              <MassInput
                type="text"
                inputMode={massUnit === "kg" ? "numeric" : "decimal"}
                pattern={massUnit === "kg" ? "[0-9]*" : undefined}
                disabled={!form.balloonName}
                valueKg={form.occupantsWeightKg}
                onChangeKg={(value) =>
                  update(
                    "occupantsWeightKg",
                    massUnit === "kg" ? value.replace(/\D/g, "") : value,
                  )
                }
                className="w-20 border-0 bg-transparent p-0 text-right text-xl font-semibold outline-none disabled:cursor-not-allowed"
                placeholder="—"
                aria-label={massText(t("occupantsMass"))}
              />
              <span
                className="text-sm"
                style={{ color: "var(--bc-color-text-muted)" }}
              >
                {massUnit}
              </span>
            </span>
          </label>}
          {!form.balloonName && (
            <p
              className="text-xs leading-snug"
              style={{ color: "var(--bc-color-text-muted)" }}
            >
              {t("selectForLoad")}
            </p>
          )}
        </section>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="mt-5 rounded-2xl border px-4 py-3 text-sm font-semibold"
            style={{
              borderColor: "var(--bc-danger)",
              color: "var(--bc-danger)",
            }}
          >
            {label(error)}
          </p>
        )}

        <button
          type="button"
          onClick={() => void submitProjection()}
          disabled={submitting}
          className="mt-2 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl px-4 text-base font-semibold transition-[transform,background-color] active:scale-[0.99] disabled:opacity-60"
          style={{
            background: "var(--bc-accent)",
            color: "var(--bc-accent-foreground)",
            boxShadow: "var(--bc-shadow-action)",
          }}
        >
          {submitting ? t("opening") : t("open")}
          {!submitting && <ChevronRight size={19} />}
        </button>
        <p
          className="mt-1 text-center text-[10px] leading-tight"
          style={{ color: "var(--bc-color-text-muted)" }}
        >
          {t("advisory")}
        </p>

      </div>

      <NavigationBar activeItem="Prépa" />

      {customDurationOpen && (
        <div className="fixed inset-0 z-[80] flex items-end overflow-y-auto overscroll-contain bg-black/60 p-3 pt-[max(12px,env(safe-area-inset-top))]">
          <section
            className="mx-auto max-h-[calc(100dvh-24px)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border p-4 pb-[max(16px,env(safe-area-inset-bottom))]"
            style={{
              background: "var(--bc-background-elevated)",
              borderColor: "var(--bc-border)",
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black">{t("customDuration")}</h2>
              <button
                type="button"
                onClick={() => setCustomDurationOpen(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full"
                aria-label={t("close")}
              >
                <X size={20} />
              </button>
            </div>
            <input
              autoFocus
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              enterKeyHint="done"
              value={customDuration}
              onChange={(event) =>
                setCustomDuration(event.target.value.replace(/\D/g, ""))
              }
              className="mt-2 h-12 w-full rounded-xl border px-3 text-lg font-bold"
              aria-label={t("customMinutes")}
            />
            <button
              type="button"
              onClick={() => {
                const value = parseNumber(customDuration);
                if (validDurationMinutes(customDuration) && value !== null) {
                  update("durationMinutes", String(value));
                  setCustomDurationOpen(false);
                }
              }}
              className="mt-3 min-h-12 w-full rounded-xl font-black"
              style={{
                background: "var(--bc-accent)",
                color: "var(--bc-accent-foreground)",
              }}
            >
              {t("confirm")}
            </button>
          </section>
        </div>
      )}

      {launchPointDraft && (
        <LaunchPointMapDialog
          allowBaseMapSelection
          initialPoint={launchPointDraft}
          onCancel={() => setLaunchPointDraft(null)}
          onConfirm={(point) => {
            setForm((current) => ({
              ...current,
              launchSite: point,
              launchTimeZone: undefined,
              launchSearch: point.name,
            }));
            setFormDirty(true);
            setLaunchPointDraft(null);
          }}
        />
      )}
    </main>
  );
}
