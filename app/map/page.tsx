"use client";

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
import { createTrajectoryAnalysisKey, createTrajectoryPreparationKey, selectedProjectionTraces, mergeProjectionResults, toggleSelection } from "../lib/trajectory/analysisState";
import { metersPerSecondToMetersPerMinute } from "../lib/preparationInputs";
import { useUnitPreferences } from "../contexts/UnitPreferencesContext";
import { formatWeatherTemperature } from "../lib/unitPreferences";

const ANALYSIS_ALTITUDE_OPTIONS = ALTITUDE_OPTIONS;
const REQUIRED_ANALYSIS_LAYERS: AnalysisLayerSettings = newAnalysisLayerSettings();

export default function MapPage() {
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
  const [weatherRefreshToken, setWeatherRefreshToken] = useState(0);
  const analysisFetchedAt = oldestWeatherRetrieval(traces);
  const analysisFreshness = useWeatherFreshness(analysisFetchedAt, ANALYSIS_POLICY);
  const analysisBusyRef = useRef(false);
  const lastWeatherAttemptRef = useRef(0);
  const refreshAnalysis = useCallback(() => {
    if (!navigator.onLine || analysisBusyRef.current || Date.now() - lastWeatherAttemptRef.current < 60_000) return;
    lastWeatherAttemptRef.current = Date.now();
    signatureRef.current = "";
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
    // Compatible selected traces remain visible while new projections are calculated.
    analysisBusyRef.current = true;
    setLoading(true);
    setNotice(null);
    const timer = window.setTimeout(async () => {
      const calculatedAtIso = new Date().toISOString();
      const results = await Promise.all(
        selectedModels.map(async (modelId) => {
          const model = WEATHER_MODEL_REGISTRY.find((item) => item.id === modelId);
          if (!model?.supported) return null;
          const request: MultiAltitudeProjectionRequest = {
            version: 2,
            launchSite: config.request.launchSite,
            launchDateTimeIso: config.request.launchDateTimeIso,
            ...(config.request.launchTimeZone ? { launchTimeZone: config.request.launchTimeZone } : {}),
            durationSeconds: config.request.durationSeconds,
            weatherModel: model.providerModelId,
            altitudesAmslM: selectedAltitudes,
            ...(config.request.climbRateMps === undefined ? {} : { climbRateMps: config.request.climbRateMps }),
            ...(config.request.descentRateMps === undefined ? {} : { descentRateMps: config.request.descentRateMps }),
          };
          try {
            const response = await fetch("/api/trajectory/project", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(request),
              signal: controller.signal,
            });
            const payload =
              (await response.json()) as MultiAltitudeProjectionApiResponse;
            return { model, payload, receivedAt: new Date().toISOString() };
          } catch (error) {
            if (controller.signal.aborted) return null;
            return {
              model,
              payload: {
                ok: false as const,
                error: {
                  code: "NETWORK_UNAVAILABLE",
                  message:
                    error instanceof Error
                      ? error.message
                      : "Réseau indisponible",
                },
              },
            };
          }
        }),
      );
      if (controller.signal.aborted || desiredSignatureRef.current !== signature || getRuntimeDataScope() !== scope || getRuntimeDataScopeGeneration() !== generation) return;
      let nextTraces: WeatherAnalysisTrace[] = results.flatMap((result) => {
        if (!result?.payload.ok) return [];
        const payload = result.payload;
        return payload.layerProjections.map((trace) => {
          const next: WeatherAnalysisTrace = {
              ...trace,
              ...(payload.flightProfileProjection &&
              trace.altitudeAmslM === config.request.primaryAltitudeAmslM
                ? { projection: payload.flightProfileProjection }
                : {}),
              traceId: `${result.model.id}:${trace.altitudeKey}`,
              model: result.model,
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
      });
      // Snapshot the exact calculation evidence immediately; never wait for the PDF component.
      for (const result of results) {
        if (!result?.payload.ok || !result.payload.moroccoCalculation || !("receivedAt" in result) || !result.receivedAt) continue;
        for (const trace of nextTraces.filter(trace => trace.model.id === result.model.id)) {
          void archiveMoroccoCalculation(result.payload, trace, result.receivedAt).catch(error => {
            if (!controller.signal.aborted && getRuntimeDataScope() === scope && getRuntimeDataScopeGeneration() === generation)
              setNotice(`Archive météo Maroc non sauvegardée : ${error instanceof Error ? error.message : "stockage indisponible"}`);
          });
        }
      }
      const nextFailures = results.flatMap((result) => {
        if (!result) return [];
        if (!result.payload.ok) {
          return [
            {
              modelId: result.model.id,
              altitudeKey: "all",
              code: result.payload.error.code,
              message: result.payload.error.message,
            },
          ];
        }
        return result.payload.failures.map((failure) => ({
          ...failure,
          modelId: result.model.id,
        }));
      });
      nextTraces = mergeProjectionResults(compatibleTracesRef.current, nextTraces, nextFailures, selectedModels, selectedAltitudes);
      compatibleTracesRef.current = nextTraces;
      setTraces(nextTraces);
      setVisibleTraceIds(nextTraces.map((trace) => trace.traceId));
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
    }, 450);
    return () => {
      window.clearTimeout(timer);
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
      ? "Flux technique validé"
      : loadResult.reasonCode
    : loadResult.status === "AVAILABLE"
      ? null
      : ({
    NO_BALLOON: "Ballon non sélectionné",
    INCOMPLETE_BALLOON_MASSES: "Complétez les masses du ballon",
    NO_OCCUPANTS_WEIGHT: "Renseignez Pilote + passagers",
    NO_MAXIMUM_ALTITUDE: "Saisissez l’altitude maximale",
    NO_LAUNCH_ELEVATION: "Altitude terrain indisponible",
    NO_GROUND_TEMPERATURE: groundTemperatureLoading ? "Température sol : récupération…" : "Température au sol indisponible",
    UNSUPPORTED_MODEL: loadSupport.inactiveCandidate ? "Calcul constructeur non activé" : "Modèle non pris en charge",
    UNSUPPORTED_OFFICIAL_DATASET: "Données constructeur non encore intégrées",
    OUTSIDE_OFFICIAL_TABLE: loadResult.message,
    OUTSIDE_DEMO_TABLE: loadResult.message,
    MISSING_MTOW: "MTOM non renseignée",
    CONFIGURATION_LIMIT_MISSING: "Limite de configuration indisponible",
    CONFIGURATION_LIMITS_UNCONFIRMED: "Limites du ballon non confirmées",
    VOLUME_MISMATCH: "Volume incompatible avec le modèle",
    PENDING_VERIFICATION: loadSupport.inactiveCandidate ? "Calcul constructeur non activé" : "Paramètres constructeur en attente de validation",
    } as const)[loadResult.reasonCode] ?? "Calcul impossible";
  const unavailableLoadCardCopy = loadResult.status === "UNAVAILABLE" ? ({
    NO_BALLOON: ["Ballon", "à sélectionner"],
    INCOMPLETE_BALLOON_MASSES: ["Masses du ballon", "à compléter"],
    NO_OCCUPANTS_WEIGHT: ["Pilote + passagers", "à renseigner"],
    NO_MAXIMUM_ALTITUDE: ["Altitude maximale", "à renseigner"],
    NO_LAUNCH_ELEVATION: ["Altitude terrain", "indisponible"],
    NO_GROUND_TEMPERATURE: ["Température sol", groundTemperatureLoading ? "récupération…" : "indisponible"],
    UNSUPPORTED_MODEL: loadSupport.inactiveCandidate ? ["Calcul constructeur", "non activé"] : ["Modèle", "non pris en charge"],
    UNSUPPORTED_OFFICIAL_DATASET: ["Données constructeur", "non intégrées"],
    OUTSIDE_OFFICIAL_TABLE: ["Conditions", "hors domaine"],
    OUTSIDE_DEMO_TABLE: ["Conditions test", "hors domaine"],
    MISSING_MTOW: ["MTOM", "à renseigner"],
    CONFIGURATION_LIMIT_MISSING: ["Limite du ballon", "indisponible"],
    CONFIGURATION_LIMITS_UNCONFIRMED: ["Limites du ballon", "à confirmer"],
    VOLUME_MISMATCH: ["Volume du ballon", "à vérifier"],
    PENDING_VERIFICATION: loadSupport.inactiveCandidate ? ["Calcul constructeur", "non activé"] : ["Paramètres constructeur", "en attente"],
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
    if (!config) return;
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
    return <main className="flex h-dvh items-center justify-center">Chargement…</main>;
  }
  if (!config) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-2xl font-black">Préparation nécessaire</h1>
        <p>Renseignez les paramètres du vol avant d’ouvrir l’analyse météo.</p>
        <button
          type="button"
          onClick={() => router.push("/prepare")}
          className="min-h-12 rounded-xl bg-[var(--bc-accent)] px-5 font-black"
        >
          Revenir à Prépa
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
            aria-label="Revenir à la préparation"
          >
            <ArrowLeft size={17} />
            Préparation
          </button>
          <div
            className="min-w-0 border-l pl-2.5"
            style={{ borderColor: "var(--bc-border)" }}
          >
            <h1 className="truncate text-sm font-semibold tracking-tight">
              {launchSiteShortName}
            </h1>
            <span className="sr-only">Analyse des trajectoires</span>
          </div>
        </div>
      </header>

      {traces.length > 0 && analysisFreshness !== "FRESH" && <section data-airspace-popup-obstacle role="status" className="px-4 py-2 text-sm">
        <button type="button" disabled={loading} onClick={refreshAnalysis}>Actualiser l’analyse</button>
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
        {displayedTraces.length === 0 && <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-16 text-center text-sm font-semibold text-white/80">{loading ? "Calcul des trajectoires…" : selectedModels.length === 0 || selectedAltitudes.length === 0 ? "Sélectionnez un modèle et une altitude." : "Aucune trajectoire disponible"}</div>}
        {profileDebugEnabled && (
          <div className="pointer-events-none absolute bottom-2 left-2 z-40 rounded-lg bg-black/80 px-2 py-1 text-[9px] font-semibold text-white">
            <div>Montée : +{(config.request.climbRateMps ?? 0).toFixed(1).replace(".", ",")} m/s → {metersPerSecondToMetersPerMinute(config.request.climbRateMps ?? 0)} m/min</div>
            <div>Descente : −{(config.request.descentRateMps ?? 0).toFixed(1).replace(".", ",")} m/s → {metersPerSecondToMetersPerMinute(config.request.descentRateMps ?? 0)} m/min</div>
          </div>
        )}

        <FloatingAction
          data-airspace-popup-obstacle
          onClick={() => setSelectorsVisible((value) => !value)}
          className="absolute left-3 top-3 z-30 rounded-full"
          aria-label={
            selectorsVisible
              ? "Masquer les sélecteurs latéraux"
              : "Afficher les sélecteurs latéraux"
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
            aria-label="Modèles météo"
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
            aria-label="Altitudes"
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
                  {altitude === "ground" ? "Sol" : `${altitude} m`}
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
            aria-label="Couches de la carte"
            aria-expanded={displayOpen}
          >
            <Layers3 size={19} />
          </FloatingAction>
          {displayOpen && (
            <FloatingPanel data-airspace-popup-obstacle className="absolute right-0 mt-2 w-48 text-white">
              <p className="mb-1 text-[9px] font-semibold uppercase tracking-wider text-white/55">Fond de carte</p>
              <label className="flex min-h-10 items-center justify-between gap-3 text-xs font-semibold">
                Carte classique
                <input type="radio" name="analysis-base-map" checked={baseMap === "plan"} onChange={() => updateDisplay("satellite", false)} className="h-5 w-5 accent-[var(--bc-color-action)]" />
              </label>
              <label className="flex min-h-10 items-center justify-between gap-3 text-xs font-semibold">
                Satellite
                <input type="radio" name="analysis-base-map" checked={baseMap === "satellite"} disabled={!satelliteAvailable} onChange={() => updateDisplay("satellite", true)} className="h-5 w-5 accent-[var(--bc-color-action)]" />
              </label>
              <p className="mb-1 mt-2 border-t border-white/10 pt-2 text-[9px] font-semibold uppercase tracking-wider text-white/55">Superposition</p>
              <div className="flex items-center">
              <label className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 text-xs font-semibold">
                Espaces aériens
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
                Lignes électriques
                <input type="checkbox" checked={showPowerLines} onChange={(event) => setShowPowerLines(event.target.checked)} className="h-5 w-5 accent-[var(--bc-color-action)]" />
              </label>
              <PowerLineInformation state={powerLineState} />
              </div>
              <label className="flex min-h-10 items-center justify-between gap-3 text-xs font-semibold">
                Obstacles
                <input type="checkbox" checked={showObstacles} onChange={(event) => setShowObstacles(event.target.checked)} className="h-5 w-5 accent-[var(--bc-color-action)]" />
              </label>
              <label className="flex min-h-10 items-center justify-between gap-3 text-xs font-semibold">
                Relief
                <input type="checkbox" checked={showRelief} disabled={!satelliteAvailable} onChange={(event) => setShowRelief(event.target.checked)} className="h-5 w-5 accent-[var(--bc-color-action)]" />
              </label>
            </FloatingPanel>
          )}
        </div>

        <FloatingAction data-airspace-popup-obstacle onClick={() => setRecenterToken((value) => value + 1)} className="absolute right-3 top-16 z-20 rounded-full" aria-label="Recentrer les trajectoires"><LocateFixed size={18} /></FloatingAction>


      <section data-airspace-popup-obstacle aria-label="Actions de l’analyse" className="pointer-events-none absolute bottom-[max(40px,calc(env(safe-area-inset-bottom)+12px))] left-[max(12px,env(safe-area-inset-left))] right-[max(52px,calc(env(safe-area-inset-right)+52px))] z-40 max-w-[420px]">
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
          <span>Utiliser cette analyse en Vol</span>
          <span className="flex-1" />
        </button>
        {dossierTrace && <FlightDossierAction moroccoLoadInput={loadInput} moroccoCanonicalAltitudeAmslM={preparation?.targetAltitudeAmslM} onMoroccoAltitudeChange={value => persistMaximumAltitude(String(value), true)}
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
            {!dossierTrace && displayedTraces.length > 1 && <p className="text-[10px]">Pour le PDF, cochez une seule stratégie ou touchez son point d’arrivée.</p>}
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
                    {trace.model.label} {trace.label}
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={exportIds.length === 0}
                onClick={exportToFlight}
                className="mt-2 flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[var(--bc-accent)] text-xs font-black text-[var(--bc-accent-foreground)] disabled:opacity-45"
              >
                <Download size={16} /> Conserver en Vol
              </button>
            </div>
          </div>
        )}
      </section>

      {(notice || loading || airspaceCoverage.russiaCoverageNotice || trajectoryTouchesRussia) && (
        <p data-airspace-popup-obstacle className="absolute left-1/2 top-[max(14px,env(safe-area-inset-top))] z-40 -translate-x-1/2 rounded-full border border-white/20 bg-[var(--bc-color-surface-glass)] px-3 py-2 text-[10px] font-bold text-white shadow-[var(--bc-shadow-low)]">
          {[trajectoryTouchesRussia ? russiaCoverageNotice : airspaceCoverage.russiaCoverageNotice, loading ? "Mise à jour météo…" : notice].filter(Boolean).join(" · ")}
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
        aria-label="Paramètres des trajectoires"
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
                Charge
              </h2>
              {loadDisplay.showSyntheticBadge && <span className="mt-1 inline-block rounded bg-orange-600 px-1.5 py-0.5 text-[8px] font-black tracking-wider text-white">{DEMO_LOAD_BADGE} — DONNÉES SYNTHÉTIQUES</span>}
              {!testLoadEnabled && candidateLoadResult && <span className="mt-0.5 block text-[9px] font-semibold text-[var(--bc-color-text-muted)]">Validation pilote</span>}
              {ultramagicEstimate && <div className="mt-0.5 leading-tight">
                <p className="text-[11px] font-semibold">Estimation non validée</p>
                <p role="status" className="mt-0.5 text-xl font-semibold tracking-tight" style={{ color: ultramagicMarginColor }} aria-label="Marge théorique estimée Ultramagic">{ultramagicMargin === null ? "Non disponible" : `${ultramagicMargin > 0 ? "+" : ultramagicMargin < 0 ? "−" : ""}${Math.abs(ultramagicMargin).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} kg`}</p>
                <p className="text-[10px] text-[var(--bc-color-text-muted)]">Marge théorique · détails au toucher</p>
              </div>}
              {loadEstimate && !ultramagicEstimate && <div className="mt-0.5 leading-tight"><p className="text-[11px] font-semibold">Estimation non validée</p><p className="text-[10px] text-[var(--bc-color-text-muted)]">{loadEstimate.kind === "VALUES" ? "Valeurs théoriques · toucher" : "Refus · toucher pour le motif"}</p></div>}
              {!testLoadEnabled && !loadEstimate && !ultramagicEstimate && loadResult.status === "UNAVAILABLE" && unavailableLoadCardCopy && <div className="mt-0.5 leading-tight"><p className="text-[11px] font-semibold">{unavailableLoadCardCopy[0]}</p><p className="text-[10px] text-[var(--bc-color-text-muted)]">{unavailableLoadCardCopy[1]}</p>{(loadResult.reasonCode === "UNSUPPORTED_MODEL" || loadSupport.inactiveCandidate) && <p className="mt-1 text-[9px] text-[var(--bc-color-text-muted)]">{selectedBalloon?.manufacturer} {selectedBalloon?.model} · Toucher pour la raison</p>}</div>}
              {(!testLoadEnabled && displayedMargin !== null) && <p className="mt-0.5 text-xl font-semibold tracking-tight" style={{ color: marginColor }} aria-label={`Marge de charge ${displayedMargin} kilogrammes`}>{`${displayedMargin >= 0 ? "+" : "−"}${Math.abs(displayedMargin)} kg`}</p>}
              {testLoadEnabled && <p className={`${displayedMargin === null ? "text-sm leading-tight" : "text-2xl"} mt-1 font-semibold tracking-tight`} style={{ color: marginColor }} aria-label={blockingMessage ?? `Marge de charge ${displayedMargin} kilogrammes`}>{blockingMessage ?? `${displayedMargin! >= 0 ? "+" : "−"}${Math.abs(displayedMargin!)} kg`}</p>}
              {testLoadEnabled && loadResult.status === "AVAILABLE" && !loadDisplay.showSyntheticMargin && <p className="mt-1 text-[9px] font-semibold leading-tight text-[var(--bc-color-text-muted)]">Dataset officiel Cameron requis</p>}
              {testLoadEnabled && <p className="mt-1 whitespace-nowrap text-[8px] font-semibold tracking-tight text-[var(--bc-color-text-muted)]">{demoDiagnostic}</p>}
              {testLoadEnabled && loadResult.status === "UNAVAILABLE" && (
                <dl className="mt-1 space-y-0.5 text-[8px] leading-tight text-[var(--bc-color-text-muted)]">
                  <div><dt className="inline">constructeur : </dt><dd className="inline">{loadInput.manufacturer ?? "—"}</dd></div>
                  <div><dt className="inline">modèle : </dt><dd className="inline">{loadInput.model ?? "—"}</dd></div>
                  <div><dt className="inline">masse ballon : </dt><dd className="inline">{loadInput.balloonEquipmentWeightKg === undefined ? "—" : `${loadInput.balloonEquipmentWeightKg} kg`}</dd></div>
                  <div><dt className="inline">MTOM : </dt><dd className="inline">{loadInput.applicableMtowKg === undefined ? "—" : `${loadInput.applicableMtowKg} kg`}</dd></div>
                  <div><dt className="inline">pilote + passagers : </dt><dd className="inline">{loadInput.occupantsWeightKg === undefined ? "—" : `${loadInput.occupantsWeightKg} kg`}</dd></div>
                  <div><dt className="inline">altitude terrain : </dt><dd className="inline">{loadInput.launchElevationMslM === undefined ? "—" : `${loadInput.launchElevationMslM} m AMSL`}</dd></div>
                  <div><dt className="inline">altitude maximale : </dt><dd className="inline">{loadInput.plannedMaximumAltitudeMslM === undefined ? "—" : `${loadInput.plannedMaximumAltitudeMslM} m AMSL`}</dd></div>
                  <div><dt className="inline">température : </dt><dd className="inline">{loadInput.groundTemperature === undefined ? "—" : formatWeatherTemperature(loadInput.groundTemperature.temperatureC, units.weather.temperatureUnit)}</dd></div>
                  <div><dt className="inline">mode DEMO : </dt><dd className="inline">{testLoadEnabled ? "ON" : "OFF"}</dd></div>
                </dl>
              )}
              {groundTemperature ? <p className="mt-1 text-[9px] text-[var(--bc-color-text-muted)]">{temperatureMode === "manual" ? `Saisie manuelle · ${groundTemperature.temperatureC.toLocaleString("fr-FR")} °C` : `${groundTemperature.provider} · Prévision ${formatInTimeZone(groundTemperature.validTime, automaticGroundTemperature?.requestIdentity.timeZone, { dateStyle: "short", timeStyle: "short" })} · Récupérée ${new Date(automaticGroundTemperature!.fetchedAt).toLocaleString("fr-FR")}`}</p> : <p role="status" className="mt-1 text-[9px] text-[var(--bc-color-text-muted)]">{groundTemperatureLoading ? "Température sol : actualisation… Calcul indisponible." : "Température actuelle indisponible pour le calcul de charge."}</p>}
              {temperatureDebugEnabled && <div className="mt-1 text-[8px] font-semibold leading-tight text-[var(--bc-color-text-muted)]"><p>TEMP FETCH : {groundTemperatureFetchEnabled ? "ON" : "OFF"}</p><p>TEMP VALUE : {groundTemperature ? groundTemperature.temperatureC.toLocaleString("fr-FR") : "—"}</p><p>TEMP ERROR : {groundTemperatureErrorCode ?? "—"}</p></div>}
              <label className="mt-1.5 block">
                <span className="block text-[9px] font-semibold leading-tight">Altitude max</span>
                <span className="mt-0.5 flex items-center gap-1">
                  <input type="text" inputMode="numeric" pattern="[0-9]*" value={maximumAltitudeInput} onClick={(event) => event.stopPropagation()} onChange={(event) => updateMaximumAltitude(event.target.value)} placeholder="Ex. 1500" aria-label="Altitude maximale prévue en mètres AMSL" aria-invalid={maximumAltitudeBelowTerrain} className="min-w-0 w-full rounded-lg border bg-black/10 px-1.5 py-1 text-sm font-semibold outline-none focus:border-[var(--bc-accent)]" style={{ borderColor: maximumAltitudeBelowTerrain ? "#ef4444" : "var(--bc-border)" }} />
                  <span className="shrink-0 text-[9px]" style={{ color: "var(--bc-color-text-muted)" }}>m AMSL</span>
                </span>
              </label>
              {maximumAltitudeBelowTerrain && <p className="mt-0.5 text-[8px] font-semibold leading-tight text-red-500">Sous l’altitude terrain</p>}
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
                Espaces
              </h2>
              <p className="mt-4 text-2xl font-semibold tracking-tight">
                {airspaceSummary.value}
              </p>
              <p className="mt-1 text-[9px] leading-tight text-[var(--bc-color-text-muted)]">{airspaceSummary.label}</p>
              {russiaCoverageNotice && <p className="mt-1 text-[9px] leading-tight text-[var(--bc-color-text-muted)]">{russiaCoverageNotice}</p>}
              {airspaceSummary.coverageNotice && <p className="mt-1 text-[9px] leading-tight text-[var(--bc-color-text-muted)]">{airspaceSummary.coverageNotice}</p>}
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
                Fonctionnalité en cours de développement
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
          <div className="flex items-center justify-between gap-2"><h2 id="preparation-load-title" className="text-sm font-bold">Charge</h2><button autoFocus type="button" aria-label="Fermer le panneau charge" className="min-h-11 min-w-11" onClick={() => setLoadPanelOpen(false)}><X className="mx-auto" size={18} /></button></div>
          <p className="mb-2 text-sm">{selectedBalloon ? balloonDisplayName(selectedBalloon) : "Aucun ballon sélectionné dans Prépa"}</p>
          <fieldset className="mb-3 grid grid-cols-2 gap-3">
            <legend className="sr-only">Température au sol pour la charge</legend>
            <label className="grid min-w-0 gap-1 text-xs font-semibold">Source
              <select aria-label="Source de température au sol" value={temperatureMode} onChange={(event) => setTemperatureMode(event.target.value as "auto" | "manual")} className="h-12 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-sm">
                <option value="auto">Auto</option><option value="manual">Manuel</option>
              </select>
            </label>
            <div className="grid min-w-0 gap-1 text-xs font-semibold">
              <label htmlFor="preparation-manual-temperature">Température (°C)</label>
              {temperatureMode === "manual" ? <div className="flex min-w-0 gap-1">
                <input id="preparation-manual-temperature" type="text" inputMode="decimal" value={manualTemperatureInput} onChange={(event) => setManualTemperatureInput(event.target.value)} aria-label="Température au sol manuelle en degrés Celsius" aria-invalid={!groundTemperature} placeholder="°C" className="h-12 min-w-0 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-base" />
                <button type="button" aria-label="Changer le signe de la température manuelle" onClick={() => setManualTemperatureInput((value) => value.trim().startsWith("-") ? value.trim().slice(1) : `-${value.trim().replace(/^\+/, "")}`)} className="h-12 w-11 shrink-0 rounded-lg border">±</button>
              </div> : <output id="preparation-manual-temperature" className="flex h-12 items-center rounded-lg bg-black/5 px-2 text-base">{groundTemperature ? groundTemperature.temperatureC.toLocaleString("fr-FR") : "Indisponible"}</output>}
            </div>
          </fieldset>
          <p role="status" className="text-xs text-[var(--bc-color-text-muted)]">Température effective : {groundTemperature ? `${groundTemperature.temperatureC.toLocaleString("fr-FR")} °C` : "indisponible"} · {temperatureMode === "manual" ? "Manuel" : "Auto"} ({groundTemperature?.provider ?? "source indisponible"})</p>
          {temperatureMode === "manual" && !groundTemperature && <p className="mt-1 text-xs">Saisissez une température valide. Aucune valeur Auto utilisée en mode Manuel.</p>}
          {loadEstimate ? <div className="mt-3 text-sm">
            <p role="status" className="font-semibold">{loadEstimate.warning}</p>
            {loadEstimate.kind === "VALUES" ? <dl className="mt-2 space-y-2">
              {loadEstimate.values.map(({ label, value, unit }) => <div key={label}><dt className="text-xs text-[var(--bc-color-text-muted)]">{label}</dt><dd>{value.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} {unit}</dd></div>)}
            </dl> : <p className="mt-2">Estimation refusée : {loadEstimate.reason}</p>}
            {selectedBalloon && <T150CapacityEstimate key={selectedBalloon.id} input={loadInput} weights={selectedBalloon.weights} />}
            {loadEstimate.kind === "VALUES" && loadEstimate.admissibilityReasonCodes.length > 0 && <p className="mt-2 text-xs text-[var(--bc-color-text-muted)]">Configuration et justificatifs individuels non validés : aucune charge admissible déterminée. Motifs dans les détails ci-dessous.</p>}
          </div> : <p className="mt-3 text-sm"><strong>{testLoadEnabled ? "Démonstration" : loadResult.status === "AVAILABLE" ? "Charge disponible" : "Charge indisponible"}</strong>{loadResult.status === "UNAVAILABLE" && ` · ${loadSupport.reason}`}</p>}
          <details className="mt-2 text-xs"><summary>Références constructeur et détails</summary>
            <p>{loadSupport.message}</p>
            <p>Identifiant Prépa : {selectedBalloonId || "indisponible"}</p>
            <p>Mapping : {loadInput.manufacturer || "indisponible"} / {loadInput.model || "indisponible"} / {loadInput.volumeM3 ?? "indisponible"} m³</p>
            <p>Paramètres : {loadSupport.parameterId ?? "indisponibles"} · Méthode : {loadSupport.methodId ?? "indisponible"}</p>
            <p>Référence : {loadSupport.manualRevision ?? "indisponible"} · Statut : {loadSupport.parameterStatus ?? "indisponible"}</p>
            {loadEstimate && <><p>Consultation : {loadEstimate.status} · {loadEstimate.reasonCodes.join(", ")}</p><p>{loadEstimate.details}</p></>}
            <p>Résultat moteur : {loadResult.status}{loadResult.status === "UNAVAILABLE" ? ` / ${loadResult.reasonCode} : ${loadResult.message}` : ""}</p>
          </details>
          {((!loadEstimate && loadResult.status === "AVAILABLE") || loadCardBalloonCorrectionPath(selectedBalloon?.id, loadResult)) && <button type="button" onClick={openLoadDetails} className="mt-3 min-h-11 w-full rounded-lg border px-3 text-sm">{loadResult.status === "AVAILABLE" ? "Détail du calcul" : "Compléter la fiche ballon"}</button>}
        </section>
      </div>}
      {loadDetailOpen && !testLoadEnabled && candidateLoadResult && selectedBalloon && groundTemperature && (
        <div className="fixed inset-0 z-[80] flex items-end overflow-y-auto overscroll-contain bg-black/45 pt-[max(12px,env(safe-area-inset-top))]" onClick={() => setLoadDetailOpen(false)}>
          <section className="max-h-[calc(100dvh-12px)] w-full overflow-y-auto overscroll-contain rounded-t-[24px] border border-white/10 bg-[var(--bc-color-canvas-elevated)] p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl" onClick={(event) => event.stopPropagation()} aria-label="Détail du calcul de charge Cameron">
            <div className="mx-auto max-w-xl">
              <div className="flex items-center justify-between gap-3"><div><h2 className="text-base font-semibold">Charge</h2><p className="text-xs text-[var(--bc-color-text-muted)]">Validation pilote</p></div><button type="button" className="min-h-11 min-w-11 rounded-full" onClick={() => setLoadDetailOpen(false)} aria-label="Fermer"><X className="mx-auto" size={20} /></button></div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div className="col-span-2"><dt className="text-xs text-[var(--bc-color-text-muted)]">Ballon</dt><dd>{selectedBalloon.manufacturer} {selectedBalloon.model}<br />{selectedBalloon.registration}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Poids du ballon équipé</dt><dd>{loadInput.balloonEquipmentWeightKg} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Pilote + passagers</dt><dd>{loadInput.occupantsWeightKg} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Masse réelle</dt><dd>{Math.floor(candidateLoadResult.actualTotalMassKg)} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Altitude terrain</dt><dd>{Math.round(candidateLoadResult.launchElevationMslM)} m AMSL</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Altitude maximale prévue</dt><dd>{Math.round(candidateLoadResult.maximumAltitudeMslM)} m AMSL</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Température au sol</dt><dd>{formatWeatherTemperature(candidateLoadResult.groundTemperatureC, units.weather.temperatureUnit, 1)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Capacité maximale Pilote + passagers</dt><dd>{Math.floor(candidateLoadResult.availableOccupantsCapacityKg)} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Masse totale autorisée</dt><dd>{Math.floor(candidateLoadResult.permittedTotalMassKg)} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">MTOM applicable</dt><dd>{loadInput.applicableMtowKg} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Marge disponible</dt><dd style={{ color: marginColor }}>{displayedMargin! >= 0 ? "+" : "−"}{Math.abs(displayedMargin!)} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Règle limitante</dt><dd>{candidateLoadResult.limitingRule === "APPLICABLE_MTOW" ? "MTOM applicable" : "Performance selon conditions"}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Méthode</dt><dd>Cameron A2-1</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Source</dt><dd>HABFM Issue 10 — Amendment 18</dd></div>
              </dl>
              <p className="mt-4 text-xs leading-relaxed text-[var(--bc-color-text-muted)]">Calcul fondé sur la méthode constructeur référencée et les informations enregistrées pour ce ballon. Vérifiez les limitations et la configuration avec le manuel de vol applicable.</p>
            </div>
          </section>
        </div>
      )}
      {loadDetailOpen && loadDisplay.openSyntheticDetail && loadResult.status === "AVAILABLE" && selectedBalloon && groundTemperature && (
        <div className="fixed inset-0 z-[80] flex items-end overflow-y-auto overscroll-contain bg-black/45 pt-[max(12px,env(safe-area-inset-top))]" onClick={() => setLoadDetailOpen(false)}>
          <section className="max-h-[calc(100dvh-12px)] w-full overflow-y-auto overscroll-contain rounded-t-[24px] border border-white/10 bg-[var(--bc-color-canvas-elevated)] p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl" onClick={(event) => event.stopPropagation()} aria-label="Détail du calcul de charge de démonstration">
            <div className="mx-auto max-w-xl">
              <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-black text-orange-400">TEST — DONNÉES SYNTHÉTIQUES</h2><button type="button" className="min-h-11 min-w-11 rounded-full" onClick={() => setLoadDetailOpen(false)} aria-label="Fermer"><X className="mx-auto" size={20} /></button></div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div className="col-span-2"><dt className="text-xs text-[var(--bc-color-text-muted)]">Ballon</dt><dd>{balloonDisplayName(selectedBalloon)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Poids du ballon équipé</dt><dd>{loadInput.balloonEquipmentWeightKg} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Pilote + passagers</dt><dd>{loadInput.occupantsWeightKg} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Masse réelle</dt><dd>{Math.round(loadResult.actualTotalMassKg)} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Altitude terrain</dt><dd>{Math.round(loadResult.launchElevationMslM)} m AMSL</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Altitude maximale prévue</dt><dd>{Math.round(loadInput.plannedMaximumAltitudeMslM!)} m AMSL</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Température utilisée</dt><dd>{formatWeatherTemperature(loadResult.groundTemperatureC, units.weather.temperatureUnit)}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Masse autorisée de démonstration</dt><dd>{Math.floor(loadResult.permittedTotalMassKg)} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Marge de démonstration</dt><dd style={{ color: marginColor }}>{displayedMargin! >= 0 ? "+" : "−"}{Math.abs(displayedMargin!)} kg</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">{temperatureMode === "manual" ? "Saisie manuelle" : "Prévision"}</dt><dd>{temperatureMode === "manual" ? "Pas une prévision météo" : formatInTimeZone(groundTemperature.validTime, automaticGroundTemperature?.requestIdentity.timeZone, { hour: "2-digit", minute: "2-digit" })}</dd></div>
                <div><dt className="text-xs text-[var(--bc-color-text-muted)]">Décalage</dt><dd>{temperatureMode === "manual" ? "Indisponible" : `${(groundTemperature.forecastOffsetMinutes ?? 0) >= 0 ? "+" : "−"}${Math.abs(Math.round(groundTemperature.forecastOffsetMinutes ?? 0))} min`}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-[var(--bc-color-text-muted)]">Source</dt><dd>{groundTemperature.provider ?? "Open-Meteo"} · {groundTemperature.sourceModel}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-[var(--bc-color-text-muted)]">Dataset</dt><dd>Données synthétiques pour test UX</dd></div>
              </dl>
              <p className="mt-4 text-xs leading-relaxed text-[var(--bc-color-text-muted)]">Calcul de démonstration — non utilisable pour la préparation réelle d’un vol. Ce résultat sert uniquement à vérifier le fonctionnement de l’interface. Il ne reproduit pas encore la table officielle du manuel de vol.</p>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
