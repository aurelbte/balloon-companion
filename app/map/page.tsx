"use client";

import { useClock } from "../hooks/useClock";
import { useMassPresentation } from "../hooks/useMassPresentation";
import { useLanguage } from "../contexts/LanguageContext";
import {AirspaceInformation} from "../components/AirspaceInformation";
import { PowerLineInformation } from "../components/PowerLineInformation";
import type { PreparationPowerLineState } from "../lib/preparationPowerLines";

import { archiveMoroccoCalculation, moroccoCalculationIdentity } from "../lib/moroccoCalculationArchive";
import T150CapacityEstimate from "../components/prepare/T150CapacityEstimate";
import { estimateUltramagicRemainingCapacity } from "../lib/t150CapacityEstimate";
import { getRuntimeDataScope, getRuntimeDataScopeGeneration } from "../lib/auth/dataScopeRuntime";
import { useWeatherFreshness } from "../hooks/useWeatherFreshness";
import { ANALYSIS_POLICY, classifyWeatherFreshness, oldestWeatherRetrieval } from "../lib/weather/weatherFreshness";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Download,
  Layers3,
  LocateFixed,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import { prepareFlightDossierOperations } from "../lib/flightDossierOperations";
import { RUSSIA_COVERAGE_NOTICE } from "../lib/airspaceCatalog";
import { trackIntersectsAirspaceIndex } from "../lib/airspaceSpatialIndex";
import { describePreparationAirspaces } from "../lib/preparationAirspaceSummary";
import { describePreparationLoad } from "../lib/preparationLoadSupport";
import { describePreparationLoadEstimate } from "../lib/preparationLoadEstimate";
import { prepareFlightDossier, selectFlightDossierTrace } from "../lib/flightDossierEntry";
import FlightDossierAction from "../components/FlightDossierAction";
import { resolveLoadGroundTemperature } from "../lib/loadGroundTemperatureSelection";
import PreparationMap from "../components/PreparationMap";
import AirspaceDetails from "../components/flight/AirspaceDetails";
import {
  Chip,
  FloatingAction,
  FloatingPanel,
} from "../design-system";
import { useSelectedAirspace } from "../hooks/useSelectedAirspace";
import { useBalloonRegistry } from "../hooks/useBalloons";
import {
  useAirspaceCoverage,
  type AirspaceCoverageViewport,
} from "../hooks/useAirspaceCoverage";
import { getAirspaceFrequencyPresentations } from "../lib/operationalFrequency";
import { rememberPreparationValue } from "../lib/preparationSession";
import { loadPreparationDraft, savePreparationDraft } from "../lib/preparationDraftStorage";
import { buildLoadCalculationInput } from "../lib/loadPerformance/balloonInput";
import { calculateOfficialLoad } from "../lib/loadPerformance/engine";
import { displayLoadMarginKg, loadMarginTone } from "../lib/loadPerformance/engine";
import { calculateDemoLoad, DEMO_LOAD_BADGE } from "../lib/loadPerformance/demoEngine";
import { resolveLoadDemoMode, resolveSyntheticMarginMode } from "../lib/loadPerformance/demoMode";
import { loadDisplayPolicy } from "../lib/loadPerformance/loadDisplayMode";
import { loadCardBalloonCorrectionPath } from "../lib/loadPerformance/loadCardPolicy";
import { formatDemoLoadDiagnostic } from "../lib/loadPerformance/demoDiagnostic";
import { ApiElevationProvider } from "../lib/loadPerformance/elevationProvider";
import { GROUND_TEMPERATURE_TTL_MS, usableGroundTemperature, type GroundTemperatureData, GROUND_TEMPERATURE_PROVIDER_ID, OpenMeteoGroundTemperatureProvider, canFetchGroundTemperature, groundTemperatureRequestKey } from "../lib/loadPerformance/groundTemperatureProvider";
import { formatInTimeZone } from "../lib/timeZone.ts";
import type { GroundTemperature } from "../lib/loadPerformance/types";
import { balloonDisplayName } from "../lib/balloons";
import type { StoredFlightPreparationV2 } from "../lib/flightStorage";
import { selectTrajectoryAirspaces } from "../lib/trajectoryAirspaces";
import {
  ALTITUDE_OPTIONS,
  altitudeKey,
  normalizeAltitudeOptions,
  type AltitudeOption,
  type MultiAltitudeProjectionApiResponse,
  type MultiAltitudeProjectionRequest,
} from "../lib/trajectory/integration";
import type { StoredTrajectoryAnalysisRequest } from "../lib/trajectory/projectionStorage";
import { loadMapAnalysisRequest } from "../lib/trajectory/mapAnalysisRequest";
import {
  MODEL_LINE_STYLES,
} from "../lib/trajectory/analysisStyles";
import {
  extractPredictedWind,
  isUsableWeatherAnalysisCache,
  loadWeatherAnalysis,
  resumeExactOfflineAnalysis,
  newAnalysisLayerSettings,
  saveExportedPlannedTrajectories,
  saveFlightWeatherSnapshot,
  saveWeatherAnalysis,
  type AnalysisLayerSettings,
  type ExportedPlannedTrajectory,
  type WeatherAnalysisState,
  type WeatherAnalysisTrace,
} from "../lib/trajectory/weatherAnalysisStorage";
import { WEATHER_MODEL_REGISTRY, weatherModelByProviderId } from "../lib/weather/models";
import type { BaseMap } from "../types/flight";
import { missingAltitudes, readProjection, reusableTraces } from "../lib/trajectory/progressiveProjection";
import { createTrajectoryAnalysisKey, createTrajectoryPreparationKey, selectedProjectionTraces, mergeProjectionResults, toggleSelection } from "../lib/trajectory/analysisState";
import { metersPerSecondToMetersPerMinute } from "../lib/preparationInputs";
import { useUnitPreferences } from "../contexts/UnitPreferencesContext";
import { formatWeatherTemperature } from "../lib/unitPreferences";

const ANALYSIS_ALTITUDE_OPTIONS = ALTITUDE_OPTIONS;
const REQUIRED_ANALYSIS_LAYERS: AnalysisLayerSettings = newAnalysisLayerSettings();

export default function MapPage() {
  const { phase: t, label, locale, coverage, trackLabel } = useLanguage();
  const { clock } = useClock();
  const { mass, massText, loadCopy } = useMassPresentation();
  const router = useRouter();
  const units = useUnitPreferences();
  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<StoredTrajectoryAnalysisRequest | null>(
    null,
  );
  const [selectedModels, setSelectedModels] = useState<string[]>([]);
  const [selectedAltitudes, setSelectedAltitudes] = useState<AltitudeOption[]>([]);
  const [layers, setLayers] = useState<AnalysisLayerSettings>(
    REQUIRED_ANALYSIS_LAYERS,
  );
  const [traces, setTraces] = useState<WeatherAnalysisTrace[]>([]);
  const [, setFailures] = useState<WeatherAnalysisState["failures"]>([]);
  const [visibleTraceIds, setVisibleTraceIds] = useState<string[]>([]);
  const [arrivalDetailsOpen, setArrivalDetailsOpen] = useState(false);
  const [exportIds, setExportIds] = useState<string[]>([]);
  const [selectedDossierTraceId, setSelectedDossierTraceId] = useState<string | null>(null);
  const [temperatureMode, setTemperatureMode] = useState<"auto" | "manual">("auto");
  const [manualTemperatureInput, setManualTemperatureInput] = useState("");
  const [legendOpen, setLegendOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [powerLineState, setPowerLineState] = useState<PreparationPowerLineState | null>(null);
  const [showPowerLines, setShowPowerLines] = useState(false);
  const [showRelief, setShowRelief] = useState(false);
  const [showObstacles, setShowObstacles] = useState(false);
  const [selectorsVisible, setSelectorsVisible] = useState(true);
  const [loading, setLoading] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedBalloonId, setSelectedBalloonId] = useState("");
  const [preparation, setPreparation] = useState<StoredFlightPreparationV2 | null>(null);
  const [maximumAltitudeInput, setMaximumAltitudeInput] = useState("");
  const [launchElevationMslM, setLaunchElevationMslM] = useState<number | null>(null);
  const [groundTemperatureState, setGroundTemperatureState] = useState<{ key: string; value: GroundTemperature & { fetchedAt: string } } | null>(null);
  const [groundTemperatureErrorCode, setGroundTemperatureErrorCode] = useState<string | null>(null);
  const [groundTemperaturePendingKey, setGroundTemperaturePendingKey] = useState<string | null>(null);
  const [temperatureDebugEnabled, setTemperatureDebugEnabled] = useState(false);
  const [profileDebugEnabled, setProfileDebugEnabled] = useState(false);
  const [testLoadEnabled, setTestLoadEnabled] = useState(false);
  const [showSyntheticMargin, setShowSyntheticMargin] = useState(false);
  const [loadDetailOpen, setLoadDetailOpen] = useState(false);
  const [loadPanelOpen, setLoadPanelOpen] = useState(false);
  const [viewport, setViewport] = useState<AirspaceCoverageViewport | null>(null);
  const requestAbortRef = useRef<AbortController | null>(null);
  const signatureRef = useRef("");
  const displayedPreparationRef = useRef("");
  const compatibleTracesRef = useRef<WeatherAnalysisTrace[]>([]);
  const traceCache = useRef(new Map<string, WeatherAnalysisTrace>());
  const cacheContext = useRef("");
  const forceRefresh = useRef(false);
  const [weatherRefreshToken, setWeatherRefreshToken] = useState(0);
  const analysisFetchedAt = oldestWeatherRetrieval(traces);
  const analysisFreshness = useWeatherFreshness(analysisFetchedAt, ANALYSIS_POLICY);
  const analysisBusyRef = useRef(false);
  const lastWeatherAttemptRef = useRef(0);
  const refreshAnalysis = useCallback(() => {
    if (!navigator.onLine || analysisBusyRef.current || Date.now() - lastWeatherAttemptRef.current < 60_000) return;
    lastWeatherAttemptRef.current = Date.now();
    signatureRef.current = "";
    forceRefresh.current = true;
    traceCache.current.clear();
    setWeatherRefreshToken(token => token + 1);
  }, []);
  const desiredSignatureRef = useRef("");
  const [analysisSessionId, setAnalysisSessionId] = useState("");
  const [recenterToken, setRecenterToken] = useState(0);
  const satelliteAvailable = Boolean(process.env.NEXT_PUBLIC_MAPTILER_KEY?.trim());
  const balloonRegistry = useBalloonRegistry();
  const {
    selectedAirspaces,
    selectedAirspace,
    selectedIndex,
    selectAirspaces,
    selectPrevious,
    selectNext,
    closeSelection,
  } = useSelectedAirspace(null, null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAnalysisSessionId(`analysis-${Date.now()}`);
      const demoEnabled = resolveLoadDemoMode(window.location.search);
      setTestLoadEnabled(demoEnabled);
      setShowSyntheticMargin(resolveSyntheticMarginMode(window.location.search, demoEnabled));
      setTemperatureDebugEnabled(process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).get("debugTemp") === "1");
      setProfileDebugEnabled(process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).get("debugProfile") === "1");
      const preparation = loadPreparationDraft();
      const stored = loadMapAnalysisRequest();
      setConfig(stored);
      setSelectedBalloonId(preparation?.balloonName ?? "");
      setPreparation(preparation);
      setMaximumAltitudeInput(
        preparation?.targetAltitudeAmslM === null || preparation?.targetAltitudeAmslM === undefined
          ? ""
          : String(preparation.targetAltitudeAmslM),
      );
      if (stored) {
        const savedModel = weatherModelByProviderId(preparation?.weatherModel ?? stored.request.weatherModel);
        const savedAltitudes = normalizeAltitudeOptions(preparation?.selectedAltitudes ?? stored.request.altitudesAmslM);
        const restoredModels = savedModel?.supported ? [savedModel.id] : [];
        const usableOfflineCache = !navigator.onLine
          ? resumeExactOfflineAnalysis(stored.request, restoredModels, savedAltitudes)
          : null;
        setSelectedModels(usableOfflineCache?.selectedModelIds ?? restoredModels);
        setSelectedAltitudes(usableOfflineCache?.selectedAltitudes ?? savedAltitudes);
        setTraces(usableOfflineCache?.traces ?? []);
        setFailures(usableOfflineCache?.failures ?? []);
        setVisibleTraceIds(usableOfflineCache?.traces.map(({ traceId }) => traceId) ?? []);
        setLayers(newAnalysisLayerSettings());
        signatureRef.current = usableOfflineCache?.analysisKey ?? "";
        displayedPreparationRef.current = usableOfflineCache ? createTrajectoryPreparationKey(stored.request) : "";
        compatibleTracesRef.current = usableOfflineCache?.traces ?? [];
        desiredSignatureRef.current = "";
        if (usableOfflineCache) {
          setNotice(`Hors ligne — analyse en cache du ${new Date(usableOfflineCache.updatedAtIso).toLocaleString("fr-FR")}.`);
        }
      }
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!config) return;
    let active = true;
    const provider = new ApiElevationProvider();
    void provider.getElevation(config.request.launchSite)
      .then(({ elevationMslM }) => { if (active) setLaunchElevationMslM(elevationMslM); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [config]);

  const temperatureLaunchSite = config?.request.launchSite ?? preparation?.launchSite;
  const temperatureDateTime = config?.request.launchDateTimeIso ?? preparation?.departureTime;
  const temperatureTimeZone = config?.request.launchTimeZone ?? preparation?.launchTimeZone;
  const groundTemperatureRequest = useMemo(() => temperatureLaunchSite && temperatureDateTime ? { latitude: temperatureLaunchSite.latitude, longitude: temperatureLaunchSite.longitude, dateTime: temperatureDateTime, provider: GROUND_TEMPERATURE_PROVIDER_ID, ...(temperatureTimeZone ? { timeZone: temperatureTimeZone } : {}) } : null, [temperatureLaunchSite, temperatureDateTime, temperatureTimeZone]);

  useEffect(() => {
    if (!groundTemperatureRequest || !canFetchGroundTemperature(groundTemperatureRequest)) return;
    const requestIdentity = groundTemperatureRequest;
    let active = true;
    const controller = new AbortController();
    const key = groundTemperatureRequestKey(requestIdentity);
    const provider = new OpenMeteoGroundTemperatureProvider();
    let latest: GroundTemperatureData | null = null;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    let fetching = false;
    const fetchTemperature = async () => {
      if (fetching || !active) return;
      fetching = true;
      await Promise.resolve();
      if (!active) { fetching = false; return; }
      setGroundTemperaturePendingKey(key);
      setGroundTemperatureErrorCode(null);
      try {
        const value = await provider.getGroundTemperature({ ...requestIdentity, weatherModel: GROUND_TEMPERATURE_PROVIDER_ID, signal: controller.signal });
        if (active) {
          latest = value;
          setGroundTemperatureState({ key, value });
          setGroundTemperaturePendingKey(null);
          setGroundTemperatureErrorCode(null);
          clearTimeout(expiryTimer);
          expiryTimer = setTimeout(checkTemperature, Math.max(1, Date.parse(value.fetchedAt) + GROUND_TEMPERATURE_TTL_MS + 1 - Date.now()));
        }
      } catch (error) {
        if (active && !controller.signal.aborted) {
          latest = null;
          setGroundTemperatureState(null);
          setGroundTemperaturePendingKey(null);
          setGroundTemperatureErrorCode(error instanceof Error ? error.name : "INVALID_OPEN_METEO_RESPONSE");
        }
      } finally { fetching = false; }
    };
    function checkTemperature() {
      if (!active || (latest && usableGroundTemperature(latest, requestIdentity))) return;
      setGroundTemperatureState(null);
      setGroundTemperatureErrorCode("GROUND_TEMPERATURE_EXPIRED");
      if (navigator.onLine) void fetchTemperature();
    }
    const resume = () => { if (document.visibilityState === "visible") checkTemperature(); };
    window.addEventListener("online", checkTemperature);
    window.addEventListener("focus", checkTemperature);
    document.addEventListener("visibilitychange", resume);
    void fetchTemperature();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(expiryTimer);
      window.removeEventListener("online", checkTemperature);
      window.removeEventListener("focus", checkTemperature);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [groundTemperatureRequest]);

  useEffect(() => {
    if (!ready || !config || !traces.length || analysisFreshness === "FRESH") return;
    const refresh = () => { if (classifyWeatherFreshness(Date.now(), analysisFetchedAt, ANALYSIS_POLICY) !== "FRESH") refreshAnalysis(); };
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    const timer = setTimeout(refresh, 0);
    window.addEventListener("online", refresh); window.addEventListener("focus", refresh); window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", visible);
    return () => { clearTimeout(timer); window.removeEventListener("online", refresh); window.removeEventListener("focus", refresh); window.removeEventListener("pageshow", refresh); document.removeEventListener("visibilitychange", visible); };
  }, [ready, config, traces.length, analysisFetchedAt, analysisFreshness, refreshAnalysis]);

  useEffect(() => {
    if (!ready || !config) return;
    if (selectedModels.length === 0 || selectedAltitudes.length === 0) {
      requestAbortRef.current?.abort();
      signatureRef.current = "";
      desiredSignatureRef.current = "";
      return;
    }
    const preparationKey = createTrajectoryPreparationKey(config.request);
    if (displayedPreparationRef.current !== preparationKey) {
      requestAbortRef.current?.abort();
      signatureRef.current = "";
      compatibleTracesRef.current = [];
      setTraces([]); setVisibleTraceIds([]); setFailures([]);
      setIncomplete(false);
      displayedPreparationRef.current = preparationKey;
    }
    const signature = createTrajectoryAnalysisKey(config.request, selectedModels, selectedAltitudes);
    desiredSignatureRef.current = signature;
    if (signature === signatureRef.current) return;
    if (!navigator.onLine) {
      const cached = loadWeatherAnalysis();
      if (isUsableWeatherAnalysisCache(cached, signature)) {
        rememberPreparationValue("analysis", cached);
        compatibleTracesRef.current = cached.traces;
        setTraces(cached.traces);
        setFailures(cached.failures);
        setVisibleTraceIds(cached.traces.map(({ traceId }) => traceId));
        signatureRef.current = signature;
        setNotice(`Hors ligne — analyse en cache du ${new Date(cached.updatedAtIso).toLocaleString("fr-FR")}.`);
      } else {
        setFailures([]);
        setNotice("Hors ligne — nouvelle projection indisponible ; seules les projections compatibles déjà chargées sont conservées.");
      }
      setLoading(false);
      return;
    }
    const scope = getRuntimeDataScope(), generation = getRuntimeDataScopeGeneration();
    const controller = new AbortController();
    requestAbortRef.current?.abort();
    requestAbortRef.current = controller;
    signatureRef.current = "";
    const context = JSON.stringify([scope, generation, preparationKey]);
    if (cacheContext.current !== context) {
      traceCache.current.clear();
      cacheContext.current = context;
    }
    const forced = forceRefresh.current;
    forceRefresh.current = false;
    const current = () => !controller.signal.aborted && desiredSignatureRef.current === signature
      && getRuntimeDataScope() === scope && getRuntimeDataScopeGeneration() === generation;
    const cached = reusableTraces([...traceCache.current.values()], Date.now());
    let nextTraces = selectedProjectionTraces(cached, selectedModels, selectedAltitudes);
    const nextFailures: WeatherAnalysisState["failures"] = [];
    const calculatedAtIso = new Date().toISOString();
    let interrupted = false;
    setIncomplete(false);
    setNotice(null);
    const publish = () => {
      if (!current()) return;
      setTraces(nextTraces);
      setVisibleTraceIds(nextTraces.map(trace => trace.traceId));
    };
    const plans = selectedModels.map(modelId => {
      const model = WEATHER_MODEL_REGISTRY.find(item => item.id === modelId);
      const missing = missingAltitudes(nextTraces, modelId, selectedAltitudes);
      return { model, missing };
    }).filter(plan => plan.model?.supported && plan.missing.length);
    analysisBusyRef.current = plans.length > 0;
    setLoading(analysisBusyRef.current);
    if (nextTraces.length) publish();

    const calculate = async () => {
      await Promise.all(plans.map(async ({ model, missing }) => {
        if (!model) return;
        const request: MultiAltitudeProjectionRequest = {
          version: 2,
          launchSite: config.request.launchSite,
          launchDateTimeIso: config.request.launchDateTimeIso,
          ...(config.request.launchTimeZone ? { launchTimeZone: config.request.launchTimeZone } : {}),
          durationSeconds: config.request.durationSeconds,
          weatherModel: model.providerModelId,
          altitudesAmslM: missing,
          ...(config.request.climbRateMps === undefined ? {} : { climbRateMps: config.request.climbRateMps }),
          ...(config.request.descentRateMps === undefined ? {} : { descentRateMps: config.request.descentRateMps }),
        };
        const toTraces = (payload: Extract<MultiAltitudeProjectionApiResponse, { ok: true }>) => {
          return payload.layerProjections.map((trace) => {
            const next: WeatherAnalysisTrace = {
                ...trace,
                ...(payload.flightProfileProjection &&
                trace.altitudeAmslM === config.request.primaryAltitudeAmslM
                  ? { projection: payload.flightProfileProjection }
                  : {}),
                traceId: `${model.id}:${trace.altitudeKey}`,
                model,
                weatherFetchedAt: payload.weatherFetchedAt,
                modelRunAt: null,
                calculatedAtIso,
                forecastAtIso: config.request.launchDateTimeIso,
                terrainAltitudeAmslM: payload.terrainAltitudeAmslM,
                predictedWindProfile: payload.windProfile,
              };
            if (payload.moroccoCalculation) next.moroccoPreparationIdentity = moroccoCalculationIdentity(payload.moroccoCalculation.request, next, payload.terrainAltitudeAmslM);
            return next;
          });
        };
        let provisional = false;
        try {
          const response = await fetch("/api/trajectory/project", {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/x-ndjson",
              ...(forced ? { "x-bc-refresh": "1" } : {}) },
            body: JSON.stringify(request),
            signal: controller.signal,
          });
          const payload = await readProjection(response, projection => {
            provisional = true;
            nextTraces = [...nextTraces, ...toTraces(projection)];
            publish();
          }, current);
          if (!current()) return;
          if (!payload.ok) {
            nextFailures.push({ modelId: model.id, altitudeKey: "all", code: payload.error.code, message: payload.error.message });
            return;
          }
          const complete = toTraces(payload);
          const ids = new Set(complete.map(trace => trace.traceId));
          nextTraces = [...nextTraces.filter(trace => !ids.has(trace.traceId)), ...complete];
          nextFailures.push(...payload.failures.map(failure => ({ ...failure, modelId: model.id })));
          const receivedAt = new Date().toISOString();
          for (const trace of complete) {
            traceCache.current.set(trace.traceId, trace);
            if (payload.moroccoCalculation) {
              void archiveMoroccoCalculation(payload, trace, receivedAt).catch(error => {
                if (current()) setNotice(`Archive météo Maroc non sauvegardée : ${error instanceof Error ? error.message : "stockage indisponible"}`);
              });
            }
          }
          publish();
        } catch (error) {
          if (!current()) return;
          interrupted ||= provisional;
          nextFailures.push({ modelId: model.id, altitudeKey: "all", code: "NETWORK_UNAVAILABLE",
            message: error instanceof Error ? error.message : "Réseau indisponible" });
        }
      }));
      if (!current()) return;
      const previous = compatibleTracesRef.current;
      nextTraces = mergeProjectionResults(previous, nextTraces, nextFailures, selectedModels, selectedAltitudes);
      if (interrupted) {
        setIncomplete(true);
        setNotice(t("incompleteProjection"));
        setFailures(nextFailures);
        setLoading(false);
        analysisBusyRef.current = false;
        return;
      }
      compatibleTracesRef.current = nextTraces;
      publish();
      if (nextTraces.length > 0) {
        setExportIds((current) =>
          current.filter((id) =>
            nextTraces.some((trace) => trace.traceId === id),
          ),
        );
        signatureRef.current = signature;
        saveWeatherAnalysis({
          version: 1,
          updatedAtIso: calculatedAtIso,
          selectedModelIds: [...selectedModels],
          selectedAltitudes: [...selectedAltitudes],
          layers,
          traces: nextTraces,
          failures: nextFailures,
          analysisKey: signature,
        });
        if (nextFailures.length) setNotice("Actualisation incomplète — seules les dernières projections compatibles sont conservées pour les sources en échec.");
        const verticalProfileFailure = nextFailures.find(
          (failure) =>
            failure.code === "INSUFFICIENT_DURATION_FOR_VERTICAL_PROFILE",
        );
        if (verticalProfileFailure) {
          setNotice("Profil vertical impossible avec cette durée.");
          if (process.env.NODE_ENV === "development") {
            console.debug("[vertical-profile]", verticalProfileFailure.details);
          }
        }
      } else {
        setNotice(
          navigator.onLine
            ? nextFailures[0]?.code ===
              "INSUFFICIENT_DURATION_FOR_VERTICAL_PROFILE"
              ? "Profil vertical impossible avec cette durée."
              : nextFailures[0]?.message ?? "Aucune trajectoire exploitable pour cette sélection."
            : "Hors ligne — une nouvelle projection nécessite une connexion réseau.",
        );
      }
      if (desiredSignatureRef.current === signature) {
        setFailures(nextFailures);
        setLoading(false);
        analysisBusyRef.current = false;
      }
    };
    void calculate();
    return () => {
      controller.abort();
      analysisBusyRef.current = false;
    };
  }, [config, ready, selectedAltitudes, selectedModels, weatherRefreshToken]);

  const airspaceCoverage = useAirspaceCoverage({
    position: null,
    isPositionStale: true,
    viewport,
    explorationEnabled: viewport !== null,
  });
  useEffect(() => {
    if (selectedAirspace && !airspaceCoverage.airspaces.features.some(({ properties }) =>
      properties.airspaceId === selectedAirspace.airspaceId
    )) closeSelection();
  }, [airspaceCoverage.airspaces, selectedAirspace, closeSelection]);

  const displayedTraces = useMemo(
    () =>
      traces.filter(
        (trace) =>
          selectedModels.includes(trace.model.id) &&
          selectedAltitudes.some(
            (altitude) => altitudeKey(altitude) === trace.altitudeKey,
          ),
      ),
    [selectedAltitudes, selectedModels, traces],
  );
  const dossierTrace = selectFlightDossierTrace(displayedTraces, selectedDossierTraceId, exportIds);
  const intersectedAirspaces = useMemo(
    () => [...new Map(displayedTraces.flatMap((trace) => selectTrajectoryAirspaces(trace, airspaceCoverage.airspaces))
      .map((airspace) => [airspace.airspaceCompositeKey || airspace.airspaceId, airspace])).values()],
    [airspaceCoverage.airspaces, displayedTraces],
  );
  const russiaExclusion = airspaceCoverage.russiaExclusion;
  const trajectoryTouchesRussia = russiaExclusion && displayedTraces.some((trace) =>
    trackIntersectsAirspaceIndex(russiaExclusion, trace.projection.points));
  const russiaCoverageNotice = trajectoryTouchesRussia
    ? `${RUSSIA_COVERAGE_NOTICE} sur la trajectoire.`
    : russiaExclusion ? RUSSIA_COVERAGE_NOTICE : null;
  const airspaceSummary = describePreparationAirspaces({
    count: intersectedAirspaces.length,
    hasTrajectory: displayedTraces.some((trace) => trace.projection.points.length >= 2),
    hasUsableCoverage: airspaceCoverage.loadedCoverage.length > 0,
    coverageStatus: trajectoryTouchesRussia ? "PARTIAL" : airspaceCoverage.visibleCoverage.status,
  });
  const selectedAirspaceFrequencies = useMemo(
    () =>
      selectedAirspace
        ? getAirspaceFrequencyPresentations(selectedAirspace, null)
        : [],
    [selectedAirspace],
  );
  const selectedBalloon = balloonRegistry.balloons.find(({ id }) => id === selectedBalloonId);
  const plannedMaximumAltitudeMslM = maximumAltitudeInput.trim() === "" ? undefined : Number(maximumAltitudeInput);
  const groundTemperatureFetchEnabled = groundTemperatureRequest !== null && canFetchGroundTemperature(groundTemperatureRequest);
  const groundTemperatureKey = groundTemperatureRequest ? groundTemperatureRequestKey(groundTemperatureRequest) : "";
  const automaticGroundTemperature = groundTemperatureRequest && groundTemperatureState?.key === groundTemperatureKey
    ? usableGroundTemperature(groundTemperatureState.value, groundTemperatureRequest) : null;
  const groundTemperature = resolveLoadGroundTemperature(temperatureMode, manualTemperatureInput, automaticGroundTemperature, temperatureDateTime);
  const groundTemperatureLoading = temperatureMode === "auto" && groundTemperatureFetchEnabled && groundTemperaturePendingKey === groundTemperatureKey;
  const loadInput = buildLoadCalculationInput({
    balloon: selectedBalloon,
    occupantsWeightKg: preparation?.occupantsWeightKg,
    launchLatitude: config?.request.launchSite.latitude,
    launchLongitude: config?.request.launchSite.longitude,
    launchElevationMslM: launchElevationMslM ?? undefined,
    launchDateTime: config?.request.launchDateTimeIso,
    plannedMaximumAltitudeMslM,
    groundTemperature: groundTemperature ?? undefined,
  });
  const loadResult = testLoadEnabled
    ? calculateDemoLoad(loadInput, true)
    : calculateOfficialLoad(loadInput);
  const loadEstimate = testLoadEnabled ? null : describePreparationLoadEstimate(loadInput, loadResult);
  const ultramagicEstimate = !testLoadEnabled && selectedBalloon
    ? estimateUltramagicRemainingCapacity(loadInput, selectedBalloon.weights) : null;
  const loadDisplay = loadDisplayPolicy({
    demoEnabled: testLoadEnabled,
    syntheticMarginRequested: showSyntheticMargin,
    resultAvailable: loadResult.status === "AVAILABLE",
  });
  const candidateLoadResult = !loadEstimate && loadResult.status === "AVAILABLE" && "calculationStatus" in loadResult
    && loadResult.calculationStatus === "CANDIDATE_PILOT_VALIDATION" ? loadResult : null;
  const displayedMargin = !loadEstimate && loadResult.status === "AVAILABLE" && (!testLoadEnabled || loadDisplay.showSyntheticMargin)
    ? displayLoadMarginKg(loadResult.marginKg)
    : null;
  const marginTone = displayedMargin === null ? null : loadMarginTone(displayedMargin);
  const marginColor = marginTone === "positive" ? "#37c978" : marginTone === "caution" ? "#f59e0b" : marginTone === "negative" ? "#ef4444" : "var(--bc-color-text-muted)";
  const ultramagicMargin = ultramagicEstimate?.remainingKg ?? null;
  const ultramagicMarginColor = ultramagicMargin !== null && ultramagicMargin > 0 ? "#37c978"
    : ultramagicMargin !== null && ultramagicMargin < 0 ? "#ef4444" : "var(--bc-color-text-muted)";
  const heightAboveTerrainM = plannedMaximumAltitudeMslM !== undefined && launchElevationMslM !== null
    ? plannedMaximumAltitudeMslM - launchElevationMslM
    : null;
  const maximumAltitudeBelowTerrain = heightAboveTerrainM !== null && heightAboveTerrainM < 0;
  const demoDiagnostic = `${formatDemoLoadDiagnostic({
    terrain: launchElevationMslM !== null,
    temperature: Boolean(groundTemperature),
    balloon: Boolean(selectedBalloon),
    occupantsWeight: typeof preparation?.occupantsWeightKg === "number" && preparation.occupantsWeightKg > 0,
    maximumAltitude: typeof plannedMaximumAltitudeMslM === "number" && Number.isFinite(plannedMaximumAltitudeMslM),
  })}${!groundTemperature && groundTemperatureErrorCode ? ` · ${groundTemperatureErrorCode}` : ""}`;
  const loadSupport = describePreparationLoad(loadInput, loadResult);
  const blockingMessage = testLoadEnabled
    ? loadResult.status === "AVAILABLE"
      ? t("flow")
      : loadResult.reasonCode
    : loadResult.status === "AVAILABLE"
      ? null
      : ({
    NO_BALLOON: t("noBalloon"),
    INCOMPLETE_BALLOON_MASSES: t("masses"),
    NO_OCCUPANTS_WEIGHT: t("inputOccupants"),
    NO_MAXIMUM_ALTITUDE: t("inputAltitude"),
    NO_LAUNCH_ELEVATION: t("noElevation"),
    NO_GROUND_TEMPERATURE: groundTemperatureLoading ? t("fetchTemperature") : t("noTemperature"),
    UNSUPPORTED_MODEL: loadSupport.inactiveCandidate ? t("disabledCalculation") : t("unsupported"),
    UNSUPPORTED_OFFICIAL_DATASET: t("noManufacturer"),
    OUTSIDE_OFFICIAL_TABLE: loadCopy(loadResult.message ?? ""),
    OUTSIDE_DEMO_TABLE: loadCopy(loadResult.message ?? ""),
    MISSING_MTOW: t("noMtom"),
    CONFIGURATION_LIMIT_MISSING: t("noLimit"),
    CONFIGURATION_LIMITS_UNCONFIRMED: t("unconfirmed"),
    VOLUME_MISMATCH: t("wrongVolume"),
    PENDING_VERIFICATION: loadSupport.inactiveCandidate ? t("disabledCalculation") : t("pendingParameters"),
    } as const)[loadResult.reasonCode] ?? t("impossible");
  const unavailableLoadCardCopy = loadResult.status === "UNAVAILABLE" ? ({
    NO_BALLOON: [t("balloon"), t("toSelect")],
    INCOMPLETE_BALLOON_MASSES: [t("balloonMasses"), t("toComplete")],
    NO_OCCUPANTS_WEIGHT: [t("occupants"), t("toEnter")],
    NO_MAXIMUM_ALTITUDE: [t("maximumAltitude"), t("toEnter")],
    NO_LAUNCH_ELEVATION: [t("elevation"), t("lowerUnavailable")],
    NO_GROUND_TEMPERATURE: [t("groundTemp"), groundTemperatureLoading ? t("fetching") : t("lowerUnavailable")],
    UNSUPPORTED_MODEL: loadSupport.inactiveCandidate ? [t("manufacturerCalculation"), t("disabled")] : [t("model"), t("unsupportedModel")],
    UNSUPPORTED_OFFICIAL_DATASET: [t("manufacturerData"), t("notIncluded")],
    OUTSIDE_OFFICIAL_TABLE: [t("conditions"), t("outside")],
    OUTSIDE_DEMO_TABLE: [t("testConditions"), t("outside")],
    MISSING_MTOW: ["MTOM", t("toEnter")],
    CONFIGURATION_LIMIT_MISSING: [t("balloonLimit"), t("lowerUnavailable")],
    CONFIGURATION_LIMITS_UNCONFIRMED: [t("balloonLimits"), t("toConfirm")],
    VOLUME_MISMATCH: [t("balloonVolume"), t("toCheck")],
    PENDING_VERIFICATION: loadSupport.inactiveCandidate ? [t("manufacturerCalculation"), t("disabled")] : [t("manufacturerParameters"), t("pending")],
  } as const)[loadResult.reasonCode] : null;

  const openLoadCard = () => setLoadPanelOpen(true);
  const openLoadDetails = () => {
    setLoadPanelOpen(false);
    const correctionPath = !testLoadEnabled ? loadCardBalloonCorrectionPath(selectedBalloon?.id, loadResult) : null;
    if (correctionPath) {
      router.push(correctionPath);
      return;
    }
    if ((testLoadEnabled && loadDisplay.openSyntheticDetail) || (!testLoadEnabled && !loadEstimate && loadResult.status === "AVAILABLE")) setLoadDetailOpen(true);
  };

  const persistMaximumAltitude = (value: string, requireSaved = false) => {
    const next = preparation ? { ...preparation, targetAltitudeAmslM: value === "" ? null : Number(value), updatedAt: Date.now() } : null;
    if (requireSaved && (!next || !savePreparationDraft(next))) throw new Error("Altitude non sauvegardée : stockage de la préparation indisponible. La dernière valeur validée est conservée.");
    setMaximumAltitudeInput(value);
    if (!next) return;
    setPreparation(next);
    if (!requireSaved) savePreparationDraft(next);
  };
  const updateMaximumAltitude = (value: string) => persistMaximumAltitude(value.replace(/\D/g, ""));

  const toggleModel = (modelId: string) => {
    const values = toggleSelection({ current: selectedModels, value: modelId, minimum: 0 });
    requestAbortRef.current?.abort();
    desiredSignatureRef.current = "";
    signatureRef.current = "";
    compatibleTracesRef.current = selectedProjectionTraces(compatibleTracesRef.current, values, selectedAltitudes);
    setTraces(compatibleTracesRef.current);
    setVisibleTraceIds(current => current.filter(id => compatibleTracesRef.current.some(trace => trace.traceId === id)));
    setSelectedModels(values);
    if (values.length === 0 || selectedAltitudes.length === 0) {
      requestAbortRef.current?.abort();
      setTraces([]);
      setVisibleTraceIds([]);
      setFailures([]);
      setLoading(false);
      setNotice(null);
    }
  };
  const toggleAltitude = (altitude: AltitudeOption) => {
    const toggled = toggleSelection({ current: selectedAltitudes, value: altitude, minimum: 0 });
    const values = ALTITUDE_OPTIONS.filter((option) => toggled.includes(option));
    requestAbortRef.current?.abort();
    desiredSignatureRef.current = "";
    signatureRef.current = "";
    compatibleTracesRef.current = selectedProjectionTraces(compatibleTracesRef.current, selectedModels, values);
    setTraces(compatibleTracesRef.current);
    setVisibleTraceIds(current => current.filter(id => compatibleTracesRef.current.some(trace => trace.traceId === id)));
    setSelectedAltitudes(values);
    if (values.length === 0 || selectedModels.length === 0) {
      requestAbortRef.current?.abort();
      setTraces([]);
      setVisibleTraceIds([]);
      setFailures([]);
      setLoading(false);
      setNotice(null);
    }
  };
  const handleMapPress = () => {
    setLegendOpen(false);
    setDisplayOpen(false);
  };
  const updateDisplay = (
    key: "satellite" | "airspaces",
    value: boolean,
  ) => {
    setLayers((current) => ({ ...current, [key]: value }));
    if (key === "airspaces" && !value) closeSelection();
  };
  const exportToFlight = () => {
    if (!config || loading || incomplete) return;
    const exportedTraces = displayedTraces.filter((trace) =>
      exportIds.includes(trace.traceId),
    );
    const exports: ExportedPlannedTrajectory[] = exportedTraces
      .map((trace) => {
        const predictedWind = extractPredictedWind(trace.projection.points);
        return {
          version: 1,
          traceId: trace.traceId,
          modelId: trace.model.id,
          modelLabel: trace.model.label,
          providerModelId: trace.model.providerModelId,
          altitudeKey: trace.altitudeKey,
          altitudeAmslM: trace.altitudeAmslM,
          altitudeLabel: trace.label,
          color: trace.color,
          dasharray: MODEL_LINE_STYLES[trace.model.id].dasharray,
          geometry: trace.projection.points.map((point) => [
            point.longitude,
            point.latitude,
          ]),
          calculatedAtIso: trace.calculatedAtIso,
          forecastAtIso: trace.forecastAtIso,
          ...(predictedWind ? { predictedWind } : {}),
          ...(trace.predictedWindProfile
            ? { predictedWindProfile: trace.predictedWindProfile }
            : {}),
        };
      });
    const referenceModelId = selectedModels.findLast((modelId) =>
      exportedTraces.some((trace) => trace.model.id === modelId),
    );
    const referenceTrace = exportedTraces.find(
      (trace) => trace.model.id === referenceModelId,
    );
    const snapshotSaved = referenceTrace?.predictedWindProfile
      ? saveFlightWeatherSnapshot({
          version: 1,
          weatherModel: referenceTrace.model.providerModelId,
          modelLabel: referenceTrace.model.label,
          referenceLocation: {
            name: config.request.launchSite.name,
            latitude: config.request.launchSite.latitude,
            longitude: config.request.launchSite.longitude,
            terrainAltitudeAmslM: referenceTrace.terrainAltitudeAmslM,
          },
          forecastAtIso: referenceTrace.forecastAtIso,
          sourceUpdatedAt: referenceTrace.calculatedAtIso,
          weatherFetchedAt: oldestWeatherRetrieval(exportedTraces),
          calculatedAtIso: referenceTrace.calculatedAtIso,
          modelRunAt: null,
          windProfile: referenceTrace.predictedWindProfile,
        })
      : false;
    if (saveExportedPlannedTrajectories(exports) && snapshotSaved) {
      setNotice(
        `${exports.length} trajectoire${exports.length > 1 ? "s" : ""} disponible${exports.length > 1 ? "s" : ""} en Vol.`,
      );
    }
  };

  if (!ready) {
    return <main className="flex h-dvh items-center justify-center">{t("loading")}</main>;
  }
  if (!config) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-2xl font-black">{t("planningRequired")}</h1>
        <p>{t("enterParameters")}</p>
        <button
          type="button"
          onClick={() => router.push("/prepare")}
          className="min-h-12 rounded-xl bg-[var(--bc-accent)] px-5 font-black"
        >
          {t("returnPlan")}
        </button>
      </main>
    );
  }

  const baseMap: BaseMap =
    layers.satellite && satelliteAvailable ? "satellite" : "plan";
  const launchSiteShortName =
    config.request.launchSite.name.split(",")[0]?.trim() ||
    config.request.launchSite.name;

  return (
    <main className="min-h-dvh overflow-x-hidden bg-[var(--bc-color-canvas)]">
      <header
        data-airspace-popup-obstacle
        className="sticky top-0 z-40 border-b px-3 pb-1 pt-[max(4px,env(safe-area-inset-top))]"
        style={{
          background: "var(--bc-color-canvas-elevated)",
          borderColor: "var(--bc-border)",
        }}
      >
        <div className="mx-auto flex max-w-3xl items-center gap-2">
          <button
            type="button"
            onClick={() => router.push("/prepare")}
            className="flex min-h-9 shrink-0 items-center gap-1 rounded-full px-1.5 text-xs font-semibold"
            style={{ color: "var(--bc-accent)" }}
            aria-label={t("returnPlanning")}
          >
            <ArrowLeft size={17} />
            {t("prepare")}
          </button>
          <div
            className="min-w-0 border-l pl-2.5"
            style={{ borderColor: "var(--bc-border)" }}
          >
            <h1 className="truncate text-sm font-semibold tracking-tight">
              {launchSiteShortName}
            </h1>
            <span className="sr-only">{t("analysis")}</span>
          </div>
        </div>
      </header>

      {traces.length > 0 && analysisFreshness !== "FRESH" && <section data-airspace-popup-obstacle role="status" className="px-4 py-2 text-sm">
        <button type="button" disabled={loading} onClick={refreshAnalysis}>{t("refreshAnalysis")}</button>
      </section>}
      <div data-airspace-popup-map className="relative h-[clamp(430px,68dvh,700px)]">
          <PreparationMap
            traces={displayedTraces}
            visibleTraceIds={visibleTraceIds}
            launchSiteName={config.request.launchSite.name}
            launchSite={config.request.launchSite}
            launchTimeZone={config.request.launchTimeZone}
            analysisKey={`${analysisSessionId}:${createTrajectoryAnalysisKey(config.request, selectedModels, selectedAltitudes)}`}
            baseMap={baseMap}
            layers={layers}
            showPowerLines={showPowerLines}
            onPowerLineStateChange={setPowerLineState}
            showRelief={showRelief}
            showObstacles={showObstacles}
            recenterToken={recenterToken}
            airspaces={airspaceCoverage.airspaces}
            selectedAirspaceId={selectedAirspace?.airspaceId ?? null}
            onAirspacesSelected={selectAirspaces}
            onMapPress={handleMapPress}
            onViewportChange={setViewport}
            onArrivalSelectionChange={setArrivalDetailsOpen}
            onSelectedTraceChange={setSelectedDossierTraceId}
          />
        {displayedTraces.length === 0 && <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-16 text-center text-sm font-semibold text-white/80">{loading ? t("calculating") : selectedModels.length === 0 || selectedAltitudes.length === 0 ? t("selectModel") : t("noTracks")}</div>}
        {profileDebugEnabled && (
          <div className="pointer-events-none absolute bottom-2 left-2 z-40 rounded-lg bg-black/80 px-2 py-1 text-[9px] font-semibold text-white">
            <div>{t("climbLabel")}{(config.request.climbRateMps ?? 0).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m/s → {metersPerSecondToMetersPerMinute(config.request.climbRateMps ?? 0)} m/min</div>
            <div>{t("descentLabel")}{(config.request.descentRateMps ?? 0).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m/s → {metersPerSecondToMetersPerMinute(config.request.descentRateMps ?? 0)} m/min</div>
          </div>
        )}

        <FloatingAction
          data-airspace-popup-obstacle
          onClick={() => setSelectorsVisible((value) => !value)}
          className="absolute left-3 top-3 z-30 rounded-full"
          aria-label={
            selectorsVisible
              ? t("hideSelectors")
              : t("showSelectors")
          }
          aria-pressed={!selectorsVisible}
        >
          {selectorsVisible ? (
            <PanelLeftClose size={20} />
          ) : (
            <PanelLeftOpen size={20} />
          )}
        </FloatingAction>

        {selectorsVisible && (
          <aside
            aria-label={t("weatherModels")}
            data-airspace-popup-obstacle
            className="absolute left-2 top-1/2 z-20 grid -translate-y-1/2 gap-0.5"
          >
            {WEATHER_MODEL_REGISTRY.filter((model) => model.supported).map(
              (model) => {
                const selected = selectedModels.includes(model.id);
                const selectionOrder = selectedModels.indexOf(model.id);
                return (
                  <Chip
                    key={model.id}
                    selected={selected}
                    onClick={() => toggleModel(model.id)}
                    className="!min-h-[22px] w-fit max-w-[68px] !justify-start !px-1.5 !py-0 text-[8px] font-bold"
                    style={{
                      borderStyle:
                        selectionOrder === 1 ? "dashed" : "solid",
                      borderWidth:
                        selectionOrder === 1 ? "2px" : selected ? "1.5px" : "1px",
                    }}
                  >
                    <span>{model.label}</span>
                  </Chip>
                );
              },
            )}
          </aside>
        )}

        {selectorsVisible && (
          <aside
            aria-label={t("altitudes")}
            data-airspace-popup-obstacle
            className="absolute right-2 top-1/2 z-20 grid -translate-y-1/2 gap-0.5"
          >
            {ANALYSIS_ALTITUDE_OPTIONS.map((altitude) => {
              const selected = selectedAltitudes.includes(altitude);
              const color =
                displayedTraces.find(
                  (trace) => trace.altitudeKey === altitudeKey(altitude),
                )?.color ?? "var(--bc-color-cloud)";
              return (
                <Chip
                  key={String(altitude)}
                  selected={selected}
                  onClick={() => toggleAltitude(altitude)}
                  className="!min-h-[22px] w-[52px] !px-0.5 !py-0 text-[9px] font-bold"
                  style={{
                    borderColor: selected
                      ? color
                      : "rgb(255 255 255 / 16%)",
                    color: selected ? color : "rgb(255 255 255 / 78%)",
                  }}
                >
                  {altitude === "ground" ? t("ground") : `${altitude} m`}
                </Chip>
              );
            })}
          </aside>
        )}

        <div data-airspace-popup-obstacle className="absolute right-3 top-3 z-30">
          <FloatingAction
            onClick={() => {
              setLegendOpen(false);
              setDisplayOpen((value) => !value);
            }}
            aria-label={t("layers")}
            aria-expanded={displayOpen}
          >
            <Layers3 size={19} />
          </FloatingAction>
          {displayOpen && (
            <FloatingPanel data-airspace-popup-obstacle className="absolute right-0 mt-2 w-48 text-white">
              <p className="mb-1 text-[9px] font-semibold uppercase tracking-wider text-white/55">{t("baseMap")}</p>
              <label className="flex min-h-10 items-center justify-between gap-3 text-xs font-semibold">
                {t("classic")}
                <input type="radio" name="analysis-base-map" checked={baseMap === "plan"} onChange={() => updateDisplay("satellite", false)} className="h-5 w-5 accent-[var(--bc-color-action)]" />
              </label>
              <label className="flex min-h-10 items-center justify-between gap-3 text-xs font-semibold">
                {t("satellite")}
                <input type="radio" name="analysis-base-map" checked={baseMap === "satellite"} disabled={!satelliteAvailable} onChange={() => updateDisplay("satellite", true)} className="h-5 w-5 accent-[var(--bc-color-action)]" />
              </label>
              <p className="mb-1 mt-2 border-t border-white/10 pt-2 text-[9px] font-semibold uppercase tracking-wider text-white/55">{t("overlay")}</p>
              <div className="flex items-center">
              <label className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 text-xs font-semibold">
                {t("airspaces")}
                <input
                  type="checkbox"
                  checked={layers.airspaces}
                  onChange={(event) =>
                    updateDisplay("airspaces", event.target.checked)
                  }
                  className="h-5 w-5 accent-[var(--bc-color-action)]"
                />
              </label>
              <AirspaceInformation />
              </div>
              <div className="flex items-center">
              <label className="flex min-h-10 flex-1 items-center justify-between gap-3 text-xs font-semibold">
                {t("powerLines")}
                <input type="checkbox" checked={showPowerLines} onChange={(event) => setShowPowerLines(event.target.checked)} className="h-5 w-5 accent-[var(--bc-color-action)]" />
              </label>
              <PowerLineInformation state={powerLineState} />
              </div>
              <label className="flex min-h-10 items-center justify-between gap-3 text-xs font-semibold">
                {t("obstacles")}
                <input type="checkbox" checked={showObstacles} onChange={(event) => setShowObstacles(event.target.checked)} className="h-5 w-5 accent-[var(--bc-color-action)]" />
              </label>
              <label className="flex min-h-10 items-center justify-between gap-3 text-xs font-semibold">
                {t("relief")}
                <input type="checkbox" checked={showRelief} disabled={!satelliteAvailable} onChange={(event) => setShowRelief(event.target.checked)} className="h-5 w-5 accent-[var(--bc-color-action)]" />
              </label>
            </FloatingPanel>
          )}
        </div>

        <FloatingAction data-airspace-popup-obstacle onClick={() => setRecenterToken((value) => value + 1)} className="absolute right-3 top-16 z-20 rounded-full" aria-label={t("recenterTracks")}><LocateFixed size={18} /></FloatingAction>


      <section data-airspace-popup-obstacle aria-label={t("analysisActions")} className="pointer-events-none absolute bottom-[max(40px,calc(env(safe-area-inset-bottom)+12px))] left-[max(12px,env(safe-area-inset-left))] right-[max(52px,calc(env(safe-area-inset-right)+52px))] z-40 max-w-[420px]">
        <div className="flex items-stretch gap-2">
        <button
          type="button"
          aria-expanded={legendOpen}
          onClick={() => {
            setDisplayOpen(false);
            setLegendOpen((value) => !value);
          }}
          className="pointer-events-auto flex h-14 min-w-0 flex-1 items-center gap-2 rounded-full border border-white/20 bg-[var(--bc-color-surface-glass)] px-3 text-left text-[11px] font-semibold leading-tight text-white shadow-[var(--bc-shadow-high)] backdrop-blur-md"
        >
          <Navigation className="shrink-0" size={15} style={{ color: "var(--bc-accent)" }} />
          <span>{t("useInFlight")}</span>
          <span className="flex-1" />
        </button>
        {!loading && !incomplete && dossierTrace && <FlightDossierAction moroccoLoadInput={loadInput} moroccoCanonicalAltitudeAmslM={preparation?.targetAltitudeAmslM} onMoroccoAltitudeChange={value => persistMaximumAltitude(String(value), true)}
          key={dossierTrace.traceId} trace={dossierTrace} timeZone={config.request.launchTimeZone}
          onFlightDossier={(traceId) => {
              const dossier = prepareFlightDossier(traceId, displayedTraces, selectedBalloon);
              if (dossier.status !== "READY") return dossier;
              return { ...dossier, data: { ...dossier.data, moroccoPreparationIdentity: displayedTraces.find(trace => trace.traceId === traceId)?.moroccoPreparationIdentity, launchSiteName: config.request.launchSite.name, launchTimeZone: config.request.launchTimeZone, operations: prepareFlightDossierOperations(dossier.data, loadInput, airspaceCoverage.airspaces, testLoadEnabled,
                russiaExclusion && trackIntersectsAirspaceIndex(russiaExclusion, dossier.data.points)
                  ? `${RUSSIA_COVERAGE_NOTICE} sur la trajectoire.`
                  : undefined) } };
            }} />}
        </div>
        {legendOpen && (
          <div data-airspace-popup-obstacle className="pointer-events-auto absolute bottom-full left-0 right-0 mb-2 grid max-h-[34vh] gap-2 overflow-y-auto rounded-[var(--bc-radius-control)] border border-white/20 bg-[var(--bc-color-surface-glass)] p-2.5 text-white shadow-[var(--bc-shadow-high)] backdrop-blur-md">
            {!dossierTrace && displayedTraces.length > 1 && <p className="text-[10px]">{t("selectForPdf")}</p>}
            <div>
              <div className="grid grid-cols-2 gap-1">
                {displayedTraces.map((trace) => (
                  <label
                    key={trace.traceId}
                    className="flex min-h-9 items-center gap-1.5 rounded-lg bg-white/5 px-2 text-[9px] font-bold"
                  >
                    <input
                      type="checkbox"
                      checked={exportIds.includes(trace.traceId)}
                      onChange={() =>
                        setExportIds((current) =>
                          current.includes(trace.traceId)
                            ? current.filter((id) => id !== trace.traceId)
                            : [...current, trace.traceId],
                        )
                      }
                      className="h-4 w-4"
                    />
                    <span style={{ color: trace.color }}>●</span>
                    {trace.model.label} {trackLabel(trace.label)}
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={loading || incomplete || exportIds.length === 0}
                onClick={exportToFlight}
                className="mt-2 flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[var(--bc-accent)] text-xs font-black text-[var(--bc-accent-foreground)] disabled:opacity-45"
              >
                <Download size={16} /> {t("keepInFlight")}
              </button>
            </div>
          </div>
        )}
      </section>

      {(notice || loading || airspaceCoverage.russiaCoverageNotice || trajectoryTouchesRussia) && (
        <p data-airspace-popup-obstacle className="absolute left-1/2 top-[max(14px,env(safe-area-inset-top))] z-40 -translate-x-1/2 rounded-full border border-white/20 bg-[var(--bc-color-surface-glass)] px-3 py-2 text-[10px] font-bold text-white shadow-[var(--bc-shadow-low)]">
          {[trajectoryTouchesRussia ? russiaCoverageNotice : airspaceCoverage.russiaCoverageNotice, loading ? t("projectionPending") : notice].filter(Boolean).map(text => coverage(text!)).join(" · ")}
        </p>
      )}
      </div>



      <section
        data-airspace-popup-obstacle
        className="relative z-30 border-t px-3 py-2.5"
        style={{
          background: "var(--bc-color-canvas-elevated)",
          borderColor: "var(--bc-border)",
        }}
        aria-label={t("trackParameters")}
      >
        <div className="mx-auto max-w-3xl">
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            <div
              role="button"
              tabIndex={0}
              onClick={openLoadCard}
              onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); openLoadCard(); } }}
              className="min-h-[118px] rounded-[16px] border p-2.5 text-left transition-transform active:scale-[0.98]"
              style={{
                background: "var(--bc-surface)",
                borderColor: "var(--bc-border)",
                boxShadow: "var(--bc-shadow-xs)",
              }}
            >
              <h2
                className="text-[10px] font-semibold uppercase tracking-[0.1em]"
                style={{ color: "var(--bc-color-text-muted)" }}
              >
                {t("flightLoad")}
              </h2>
              {loadDisplay.showSyntheticBadge && <span className="mt-1 inline-block rounded bg-orange-600 px-1.5 py-0.5 text-[8px] font-black tracking-wider text-white">{DEMO_LOAD_BADGE} — {t("synthetic")}</span>}
              {!testLoadEnabled && candidateLoadResult && <span className="mt-0.5 block text-[9px] font-semibold text-[var(--bc-color-text-muted)]">{t("pilotValidation")}</span>}
              {ultramagicEstimate && <div className="mt-0.5 leading-tight">
                <p className="text-[11px] font-semibold">{t("unvalidated")}</p>
                <p role="status" className="mt-0.5 text-xl font-semibold tracking-tight" style={{ color: ultramagicMarginColor }} aria-label={t("estimatedMargin")}>{ultramagicMargin === null ? t("notAvailable") : `${ultramagicMargin > 0 ? "+" : ultramagicMargin < 0 ? "−" : ""}${mass(Math.abs(ultramagicMargin))}`}</p>
                <p className="text-[10px] text-[var(--bc-color-text-muted)]">{t("marginDetails")}</p>
              </div>}
              {loadEstimate && !ultramagicEstimate && <div className="mt-0.5 leading-tight"><p className="text-[11px] font-semibold">{t("unvalidated")}</p><p className="text-[10px] text-[var(--bc-color-text-muted)]">{loadEstimate.kind === "VALUES" ? t("theoretical") : t("refused")}</p></div>}
              {!testLoadEnabled && !loadEstimate && !ultramagicEstimate && loadResult.status === "UNAVAILABLE" && unavailableLoadCardCopy && <div className="mt-0.5 leading-tight"><p className="text-[11px] font-semibold">{unavailableLoadCardCopy[0]}</p><p className="text-[10px] text-[var(--bc-color-text-muted)]">{unavailableLoadCardCopy[1]}</p>{(loadResult.reasonCode === "UNSUPPORTED_MODEL" || loadSupport.inactiveCandidate) && <p className="mt-1 text-[9px] text-[var(--bc-color-text-muted)]">{selectedBalloon?.manufacturer} {selectedBalloon?.model} · {t("tapReason")}</p>}</div>}
              {(!testLoadEnabled && displayedMargin !== null) && <p className="mt-0.5 text-xl font-semibold tracking-tight" style={{ color: marginColor }} aria-label={massText(t("loadMargin", { mass: displayedMargin ?? "—" }))}>{`${displayedMargin >= 0 ? "+" : "−"}${mass(Math.abs(displayedMargin))}`}</p>}
              {testLoadEnabled && <p className={`${displayedMargin === null ? "text-sm leading-tight" : "text-2xl"} mt-1 font-semibold tracking-tight`} style={{ color: marginColor }} aria-label={blockingMessage ?? massText(t("loadMargin", { mass: displayedMargin ?? "—" }))}>{blockingMessage ?? `${displayedMargin! >= 0 ? "+" : "−"}${mass(Math.abs(displayedMargin!))}`}</p>}
              {testLoadEnabled && loadResult.status === "AVAILABLE" && !loadDisplay.showSyntheticMargin && <p className="mt-1 text-[9px] font-semibold leading-tight text-[var(--bc-color-text-muted)]">{t("dataset")}</p>}
              {testLoadEnabled && <p className="mt-1 whitespace-nowrap text-[8px] font-semibold tracking-tight text-[var(--bc-color-text-muted)]">{demoDiagnostic}</p>}
              {testLoadEnabled && loadResult.status === "UNAVAILABLE" && (
                <dl className="mt-1 space-y-0.5 text-[8px] leading-tight text-[var(--bc-color-text-muted)]">
                  <div><dt className="inline">{t("manufacturerLabel")} </dt><dd className="inline">{loadInput.manufacturer ?? "—"}</dd></div>
                  <div><dt className="inline">{t("modelLabel")} </dt><dd className="inline">{loadInput.model ?? "—"}</dd></div>
                  <div><dt className="inline">{t("massLabel")} </dt><dd className="inline">{loadInput.balloonEquipmentWeightKg === undefined ? "—" : mass(loadInput.balloonEquipmentWeightKg)}</dd></div>
                  <div><dt className="inline">MTOM : </dt><dd className="inline">{loadInput.applicableMtowKg === undefined ? "—" : mass(loadInput.applicableMtowKg)}</dd></div>
                  <div><dt className="inline">{t("occupantsLabel")} </dt><dd className="inline">{loadInput.occupantsWeightKg === undefined ? "—" : mass(loadInput.occupantsWeightKg)}</dd></div>
                  <div><dt className="inline">{t("elevationLabel")} </dt><dd className="inline">{loadInput.launchElevationMslM === undefined ? "—" : `${loadInput.launchElevationMslM} m AMSL`}</dd></div>
                  <div><dt className="inline">{t("maxLabel")} </dt><dd className="inline">{loadInput.plannedMaximumAltitudeMslM === undefined ? "—" : `${loadInput.plannedMaximumAltitudeMslM} m AMSL`}</dd></div>
                  <div><dt className="inline">{t("tempLabel")} </dt><dd className="inline">{loadInput.groundTemperature === undefined ? "—" : formatWeatherTemperature(loadInput.groundTemperature.temperatureC, units.weather.temperatureUnit)}</dd></div>
                  <div><dt className="inline">{t("demoLabel")} </dt><dd className="inline">{testLoadEnabled ? "ON" : "OFF"}</dd></div>
                </dl>
              )}
              {groundTemperature ? <p className="mt-1 text-[9px] text-[var(--bc-color-text-muted)]">{temperatureMode === "manual" ? `${t("manualEntry")} · ${groundTemperature.temperatureC.toLocaleString(locale)} °C` : `${groundTemperature.provider} · ${t("forecast")} ${clock(formatInTimeZone(groundTemperature.validTime, automaticGroundTemperature?.requestIdentity.timeZone, { dateStyle: "short", timeStyle: "short", hourCycle: "h23" }, locale))} · ${t("retrievedAt")} ${clock(new Date(automaticGroundTemperature!.fetchedAt).toLocaleString(locale, { hourCycle: "h23" }))}`}</p> : <p role="status" className="mt-1 text-[9px] text-[var(--bc-color-text-muted)]">{groundTemperatureLoading ? t("refreshTemperature") : t("noCurrentTemp")}</p>}
              {temperatureDebugEnabled && <div className="mt-1 text-[8px] font-semibold leading-tight text-[var(--bc-color-text-muted)]"><p>TEMP FETCH : {groundTemperatureFetchEnabled ? "ON" : "OFF"}</p><p>TEMP VALUE : {groundTemperature ? groundTemperature.temperatureC.toLocaleString(locale) : "—"}</p><p>TEMP ERROR : {groundTemperatureErrorCode ?? "—"}</p></div>}
              <label className="mt-1.5 block">
                <span className="block text-[9px] font-semibold leading-tight">{t("maxAltitude")}</span>
                <span className="mt-0.5 flex items-center gap-1">
                  <input type="text" inputMode="numeric" pattern="[0-9]*" value={maximumAltitudeInput} onClick={(event) => event.stopPropagation()} onChange={(event) => updateMaximumAltitude(event.target.value)} placeholder="Ex. 1500" aria-label={t("altitudeAria")} aria-invalid={maximumAltitudeBelowTerrain} className="min-w-0 w-full rounded-lg border bg-black/10 px-1.5 py-1 text-sm font-semibold outline-none focus:border-[var(--bc-accent)]" style={{ borderColor: maximumAltitudeBelowTerrain ? "#ef4444" : "var(--bc-border)" }} />
                  <span className="shrink-0 text-[9px]" style={{ color: "var(--bc-color-text-muted)" }}>m AMSL</span>
                </span>
              </label>
              {maximumAltitudeBelowTerrain && <p className="mt-0.5 text-[8px] font-semibold leading-tight text-red-500">{t("belowGround")}</p>}
            </div>

            <button
              type="button"
              onClick={() => {
                if (intersectedAirspaces.length > 0) {
                  selectAirspaces(intersectedAirspaces);
                } else {
                  setNotice(airspaceSummary.emptyNotice);
                }
              }}
              className="min-h-[118px] rounded-[16px] border p-2.5 text-left transition-transform active:scale-[0.98]"
              style={{
                background: "var(--bc-surface)",
                borderColor: "var(--bc-border)",
                boxShadow: "var(--bc-shadow-xs)",
              }}
            >
              <h2
                className="text-[10px] font-semibold uppercase tracking-[0.1em]"
                style={{ color: "var(--bc-color-text-muted)" }}
              >
                {t("zones")}
              </h2>
              <p className="mt-4 text-2xl font-semibold tracking-tight">
                {airspaceSummary.value}
              </p>
              <p className="mt-1 text-[9px] leading-tight text-[var(--bc-color-text-muted)]">{label(airspaceSummary.label)}</p>
              {russiaCoverageNotice && <p className="mt-1 text-[9px] leading-tight text-[var(--bc-color-text-muted)]">{coverage(russiaCoverageNotice)}</p>}
              {airspaceSummary.coverageNotice && <p className="mt-1 text-[9px] leading-tight text-[var(--bc-color-text-muted)]">{label(airspaceSummary.coverageNotice)}</p>}
            </button>

            <button
              type="button"
              onClick={() => setNotice("Information NOTAM indisponible.")}
              className="min-h-[118px] rounded-[16px] border p-2.5 text-left transition-transform active:scale-[0.98]"
              style={{
                background: "var(--bc-surface)",
                borderColor: "var(--bc-border)",
                boxShadow: "var(--bc-shadow-xs)",
              }}
            >
              <h2
                className="text-[10px] font-semibold uppercase tracking-[0.1em]"
                style={{ color: "var(--bc-color-text-muted)" }}
              >
                NOTAM
              </h2>
              <p
                className="mt-3 text-[11px] font-medium leading-snug"
                style={{ color: "var(--bc-color-text-muted)" }}
              >
                {t("development")}
              </p>
            </button>
          </div>
        </div>
      </section>

      {selectedAirspace && (
        <AirspaceDetails
          airspace={selectedAirspace}
          currentIndex={selectedIndex}
          totalCount={selectedAirspaces.length}
          onPrevious={selectPrevious}
          onNext={selectNext}
          onClose={closeSelection}
          frequencies={selectedAirspaceFrequencies}
        />
      )}
      {loadPanelOpen && <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/45 p-3 pb-[max(12px,env(safe-area-inset-bottom))]" onClick={() => setLoadPanelOpen(false)}>
        <section role="dialog" aria-modal="true" aria-labelledby="preparation-load-title" className="max-h-[75dvh] w-full max-w-md overflow-y-auto rounded-2xl border p-4 shadow-2xl" style={{ background: "var(--bc-color-canvas-elevated)", borderColor: "var(--bc-border)" }} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === "Escape") setLoadPanelOpen(false); }}>
          <div className="flex items-center justify-between gap-2"><h2 id="preparation-load-title" className="text-sm font-bold">{t("flightLoad")}</h2><button autoFocus type="button" aria-label={t("closeLoad")} className="min-h-11 min-w-11" onClick={() => setLoadPanelOpen(false)}><X className="mx-auto" size={18} /></button></div>
          <p className="mb-2 text-sm">{selectedBalloon ? balloonDisplayName(selectedBalloon) : t("selectBalloon")}</p>
          <fieldset className="mb-3 grid grid-cols-2 gap-3">
            <legend className="sr-only">{t("forLoad")}</legend>
            <label className="grid min-w-0 gap-1 text-xs font-semibold">{t("source")}
              <select aria-label={t("temperatureSource")} value={temperatureMode} onChange={(event) => setTemperatureMode(event.target.value as "auto" | "manual")} className="h-12 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-sm">
                <option value="auto">Auto</option><option value="manual">{t("manual")}</option>
              </select>
            </label>
            <div className="grid min-w-0 gap-1 text-xs font-semibold">
              <label htmlFor="preparation-manual-temperature">{t("temperatureC")}</label>
              {temperatureMode === "manual" ? <div className="flex min-w-0 gap-1">
                <input id="preparation-manual-temperature" type="text" inputMode="decimal" value={manualTemperatureInput} onChange={(event) => setManualTemperatureInput(event.target.value)} aria-label={t("manualC")} aria-invalid={!groundTemperature} placeholder="°C" className="h-12 min-w-0 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-base" />
                <button type="button" aria-label={t("sign")} onClick={() => setManualTemperatureInput((value) => value.trim().startsWith("-") ? value.trim().slice(1) : `-${value.trim().replace(/^\+/, "")}`)} className="h-12 w-11 shrink-0 rounded-lg border">±</button>
              </div> : <output id="preparation-manual-temperature" className="flex h-12 items-center rounded-lg bg-black/5 px-2 text-base">{groundTemperature ? groundTemperature.temperatureC.toLocaleString(locale) : t("unavailable")}</output>}
            </div>
          </fieldset>
          <p role="status" className="text-xs text-[var(--bc-color-text-muted)]">{t("effective")} {groundTemperature ? `${groundTemperature.temperatureC.toLocaleString(locale)} °C` : t("lowerUnavailable")} · {temperatureMode === "manual" ? t("manual") : "Auto"} ({groundTemperature?.provider ?? t("sourceUnavailable")})</p>
          {temperatureMode === "manual" && !groundTemperature && <p className="mt-1 text-xs">{t("invalidTemperature")}</p>}
          {loadEstimate ? <div className="mt-3 text-sm">
            <p role="status" className="font-semibold">{loadCopy(loadEstimate.warning)}</p>
            {loadEstimate.kind === "VALUES" ? <dl className="mt-2 space-y-2">
              {loadEstimate.values.map(({ label, value, unit }) => <div key={label}><dt className="text-xs text-[var(--bc-color-text-muted)]">{loadCopy(label)}</dt><dd>{unit === "kg" ? mass(value) : value.toLocaleString(locale, { maximumFractionDigits: 2 }) + " " + unit}</dd></div>)}
            </dl> : <p className="mt-2">{t("estimateDeclined")} {loadCopy(loadEstimate.reason)}</p>}
            {selectedBalloon && <T150CapacityEstimate key={selectedBalloon.id} input={loadInput} weights={selectedBalloon.weights} />}
            {loadEstimate.kind === "VALUES" && loadEstimate.admissibilityReasonCodes.length > 0 && <p className="mt-2 text-xs text-[var(--bc-color-text-muted)]">{t("notValidated")}</p>}
          </div> : <p className="mt-3 text-sm"><strong>{testLoadEnabled ? t("demo") : loadResult.status === "AVAILABLE" ? t("loadAvailable") : t("loadUnavailable")}</strong>{loadResult.status === "UNAVAILABLE" && ` · ${loadCopy(loadSupport.reason)}`}</p>}
          <details className="mt-2 text-xs"><summary>{t("manufacturerReferences")}</summary>
            <p>{loadCopy(loadSupport.message)}</p>
            <p>{t("planId")} {selectedBalloonId || t("lowerUnavailable")}</p>
            <p>{t("mapping")} {loadInput.manufacturer || t("lowerUnavailable")} / {loadInput.model || t("lowerUnavailable")} / {loadInput.volumeM3 ?? t("lowerUnavailable")} m³</p>
            <p>{t("parameters")} {loadSupport.parameterId ?? t("lowerUnavailablePlural")} · {t("methodLabel")} {loadSupport.methodId ?? t("lowerUnavailable")}</p>
            <p>{t("reference")} {loadSupport.manualRevision ?? t("lowerUnavailable")} · {t("status")} {loadSupport.parameterStatus ?? t("lowerUnavailable")}</p>
            {loadEstimate && <><p>{t("consultation")} {loadEstimate.status} · {loadEstimate.reasonCodes.join(", ")}</p><p>{loadCopy(loadEstimate.details)}</p></>}
            <p>{t("engine")} {loadResult.status}{loadResult.status === "UNAVAILABLE" ? ` / ${loadResult.reasonCode} : ${loadCopy(loadResult.message)}` : ""}</p>
          </details>
          {((!loadEstimate && loadResult.status === "AVAILABLE") || loadCardBalloonCorrectionPath(selectedBalloon?.id, loadResult)) && <button type="button" onClick={openLoadDetails} className="mt-3 min-h-11 w-full rounded-lg border px-3 text-sm">{loadResult.status === "AVAILABLE" ? t("calculation") : t("completeBalloon")}</button>}
        </section>
      </div>}
      {loadDetailOpen && !testLoadEnabled && candidateLoadResult && selectedBalloon && groundTemperature && (
        <div className="fixed inset-0 z-[80] flex items-end overflow-y-auto overscroll-contain bg-black/45 pt-[max(12px,env(safe-area-inset-top))]" onClick={() => setLoadDetailOpen(false)}>
          <section className="max-h-[calc(100dvh-12px)] w-full overflow-y-auto overscroll-contain rounded-t-[24px] border border-white/10 bg-[var(--bc-color-canvas-elevated)] p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl" onClick={(event) => event.stopPropagation()} aria-label={t("cameron")}>
            <div className="mx-auto max-w-xl">
              <div className="flex items-center justify-between gap-3"><div><h2 className="text-base font-semibold">{t("flightLoad")}</h2><p className="text-xs text-[var(--bc-color-text-muted)]">{t("pilotValidation")}</p></div><button type="button" className="min-h-11 min-w-11 rounded-full" onClick={() => setLoadDetailOpen(false)} aria-label={t("close")}><X className="mx-auto" size={20} /></button></div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div className="col-span-2"><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("balloon")}</dt><dd>{selectedBalloon.manufacturer} {selectedBalloon.model}<br />{selectedBalloon.registration}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("equipped")}</dt><dd>{mass(loadInput.balloonEquipmentWeightKg)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("occupants")}</dt><dd>{mass(loadInput.occupantsWeightKg)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("mass")}</dt><dd>{mass(Math.floor(candidateLoadResult.actualTotalMassKg))}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("elevation")}</dt><dd>{Math.round(candidateLoadResult.launchElevationMslM)} m AMSL</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("plannedAltitude")}</dt><dd>{Math.round(candidateLoadResult.maximumAltitudeMslM)} m AMSL</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("groundTemperature")}</dt><dd>{formatWeatherTemperature(candidateLoadResult.groundTemperatureC, units.weather.temperatureUnit, 1)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("maximumOccupants")}</dt><dd>{mass(Math.floor(candidateLoadResult.availableOccupantsCapacityKg))}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("allowedMass")}</dt><dd>{mass(Math.floor(candidateLoadResult.permittedTotalMassKg))}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("mtom")}</dt><dd>{mass(loadInput.applicableMtowKg)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("margin")}</dt><dd style={{ color: marginColor }}>{displayedMargin! >= 0 ? "+" : "−"}{mass(Math.abs(displayedMargin!))}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("limitingRule")}</dt><dd>{candidateLoadResult.limitingRule === "APPLICABLE_MTOW" ? t("mtom") : t("performance")}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("method")}</dt><dd>Cameron A2-1</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("source")}</dt><dd>HABFM Issue 10 — Amendment 18</dd></div>
              </dl>
              <p className="mt-4 text-xs leading-relaxed text-[var(--bc-color-text-muted)]">{t("manufacturerNotice")}</p>
            </div>
          </section>
        </div>
      )}
      {loadDetailOpen && loadDisplay.openSyntheticDetail && loadResult.status === "AVAILABLE" && selectedBalloon && groundTemperature && (
        <div className="fixed inset-0 z-[80] flex items-end overflow-y-auto overscroll-contain bg-black/45 pt-[max(12px,env(safe-area-inset-top))]" onClick={() => setLoadDetailOpen(false)}>
          <section className="max-h-[calc(100dvh-12px)] w-full overflow-y-auto overscroll-contain rounded-t-[24px] border border-white/10 bg-[var(--bc-color-canvas-elevated)] p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl" onClick={(event) => event.stopPropagation()} aria-label={t("demoDetails")}>
            <div className="mx-auto max-w-xl">
              <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-black text-orange-400">TEST — {t("synthetic")}</h2><button type="button" className="min-h-11 min-w-11 rounded-full" onClick={() => setLoadDetailOpen(false)} aria-label={t("close")}><X className="mx-auto" size={20} /></button></div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div className="col-span-2"><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("balloon")}</dt><dd>{balloonDisplayName(selectedBalloon)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("equipped")}</dt><dd>{mass(loadInput.balloonEquipmentWeightKg)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("occupants")}</dt><dd>{mass(loadInput.occupantsWeightKg)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("mass")}</dt><dd>{mass(Math.round(loadResult.actualTotalMassKg))}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("elevation")}</dt><dd>{Math.round(loadResult.launchElevationMslM)} m AMSL</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("plannedAltitude")}</dt><dd>{Math.round(loadInput.plannedMaximumAltitudeMslM!)} m AMSL</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("usedTemperature")}</dt><dd>{formatWeatherTemperature(loadResult.groundTemperatureC, units.weather.temperatureUnit)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("demoMass")}</dt><dd>{mass(Math.floor(loadResult.permittedTotalMassKg))}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("demoMargin")}</dt><dd style={{ color: marginColor }}>{displayedMargin! >= 0 ? "+" : "−"}{mass(Math.abs(displayedMargin!))}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{temperatureMode === "manual" ? t("manualEntry") : t("forecast")}</dt><dd>{temperatureMode === "manual" ? t("notForecast") : clock(formatInTimeZone(groundTemperature.validTime, automaticGroundTemperature?.requestIdentity.timeZone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }))}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("offset")}</dt><dd>{temperatureMode === "manual" ? t("unavailable") : `${(groundTemperature.forecastOffsetMinutes ?? 0) >= 0 ? "+" : "−"}${Math.abs(Math.round(groundTemperature.forecastOffsetMinutes ?? 0))} min`}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-[var(--bc-color-text-muted)]">{t("source")}</dt><dd>{groundTemperature.provider ?? "Open-Meteo"} · {groundTemperature.sourceModel}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-[var(--bc-color-text-muted)]">Dataset</dt><dd>{t("testData")}</dd></div>
              </dl>
              <p className="mt-4 text-xs leading-relaxed text-[var(--bc-color-text-muted)]">{t("demoNotice")}</p>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
