/**
 * Hook pour la géolocalisation en temps réel
 * Utilise navigator.geolocation.watchPosition
 */

import { useEffect, useRef, useState, useCallback } from "react";
import type { GeoPoint, GeolocationState } from "../types/flight";
import type { GpsAcquisitionEvent, GpsRejection } from "../lib/gpsAcquisition";
import type { GpsLifecycleEvent } from "../lib/gpsDiagnosticExport.ts";
import { createGpsDebugLogger, GpsQualitySession } from "../lib/gpsQuality";

interface UseGeolocationOptions {
  enableHighAccuracy?: boolean;
  maximumAge?: number;
  timeout?: number;
  enableDevelopmentTestMode?: boolean;
  onAcquisition?: (event: GpsAcquisitionEvent) => void;
  onGpsLifecycle?: (event: GpsLifecycleEvent) => void;
  recoverSilentWatch?: boolean;
}

interface UseGeolocationResult {
  point: GeoPoint | null;
  state: GeolocationState;
  error: string | null;
  isStale: boolean;
  positionAgeMs: number | null;
  requestPermission: () => void;
  stopTracking: () => void;
}

const STALE_POSITION_MS = 10_000;
const GPS_RETRY_MS = 2_000;
const MAX_AUTOMATIC_RESTARTS = 3;
const MAX_ACCEPTED_ACCURACY_METERS = 100;
const MAX_PLAUSIBLE_SPEED_KMH = 200;
const JUMP_TOLERANCE_METERS = 500;

function rejectPoint(point: GeoPoint, previous: GeoPoint | null): GpsRejection | undefined {
  if (
    !Number.isFinite(point.latitude) ||
    point.latitude < -90 ||
    point.latitude > 90 ||
    !Number.isFinite(point.longitude) ||
    point.longitude < -180 ||
    point.longitude > 180
  ) return "INVALID_COORDINATES";
  if (!Number.isFinite(point.timestamp)) return "INVALID_TIMESTAMP";
  if (point.accuracy === null || !Number.isFinite(point.accuracy) ||
      point.accuracy < 0 || point.accuracy > MAX_ACCEPTED_ACCURACY_METERS) return "INACCURATE";
  if (!previous) return;
  if (point.timestamp < previous.timestamp) return "OLDER_TIMESTAMP";

  const latitudeMeters = (point.latitude - previous.latitude) * 111_320;
  const longitudeMeters =
    (((point.longitude - previous.longitude + 540) % 360) - 180) *
    111_320 *
    Math.cos((previous.latitude * Math.PI) / 180);
  const distanceMeters = Math.hypot(latitudeMeters, longitudeMeters);
  const elapsedHours = (point.timestamp - previous.timestamp) / 3_600_000;
  const plausibleDistance = Math.max(
    JUMP_TOLERANCE_METERS,
    elapsedHours * MAX_PLAUSIBLE_SPEED_KMH * 1000
  );

  // Ce garde-fou élimine uniquement les téléportations GPS manifestes. Il ne
  // constitue ni une validation aéronautique, ni une garantie de précision.
  return distanceMeters > plausibleDistance ? "IMPOSSIBLE_JUMP" : undefined;
}

interface SimulationState {
  latitude: number;
  longitude: number;
  elapsedSeconds: number;
}

function isDevelopmentTestRequest(): boolean {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") {
    return false;
  }

  const isLocalhost = ["localhost", "127.0.0.1", "::1"].includes(
    window.location.hostname
  );
  return (
    isLocalhost && new URLSearchParams(window.location.search).get("test") === "1"
  );
}

function generateSimulatedPosition(state: SimulationState): GeoPoint {
  const speedKilometersPerHour = 17 + Math.sin(state.elapsedSeconds / 18) * 5;
  const speedMetersPerSecond = speedKilometersPerHour / 3.6;
  const heading = (55 + Math.sin(state.elapsedSeconds / 25) * 35 + 360) % 360;
  const distanceMeters = speedMetersPerSecond;
  const headingRadians = (heading * Math.PI) / 180;

  state.latitude += (Math.cos(headingRadians) * distanceMeters) / 111_320;
  state.longitude +=
    (Math.sin(headingRadians) * distanceMeters) /
    (111_320 * Math.cos((state.latitude * Math.PI) / 180));
  state.elapsedSeconds += 1;

  return {
    latitude: state.latitude,
    longitude: state.longitude,
    altitude:
      128 +
      state.elapsedSeconds * 0.35 +
      Math.sin(state.elapsedSeconds / 10) * 4,
    speed: speedMetersPerSecond,
    heading,
    accuracy: 6,
    verticalAccuracy: 8,
    timestamp: Date.now(),
  };
}

export function useGeolocation(
  options: UseGeolocationOptions = {}
): UseGeolocationResult {
  const {
    enableHighAccuracy = true,
    maximumAge = 1000,
    timeout = 10000,
    enableDevelopmentTestMode = false,
    onAcquisition,
    onGpsLifecycle,
    recoverSilentWatch = false,
  } = options;

  const [point, setPoint] = useState<GeoPoint | null>(null);
  const [state, setState] = useState<GeolocationState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  const restartBudgetRef = useRef(MAX_AUTOMATIC_RESTARTS);
  const lastFreshSignalRef = useRef(0);
  const wasHiddenRef = useRef(false);
  const watchIdRef = useRef<number | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trackingRequestedRef = useRef(false);
  const watchGenerationRef = useRef(0);
  const simulationIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastValidPointRef = useRef<GeoPoint | null>(null);
  const stateRef = useRef<GeolocationState>("idle");
  const gpsQualitySessionRef = useRef<GpsQualitySession | null>(null);
  gpsQualitySessionRef.current ??= new GpsQualitySession(createGpsDebugLogger());
  const simulationStateRef = useRef<SimulationState>({
    latitude: 50.631,
    longitude: 3.058,
    elapsedSeconds: 0,
  });

  const updateState = useCallback((nextState: GeolocationState) => {
    stateRef.current = nextState;
    setState(nextState);
  }, []);

  const clearActiveWatch = useCallback(() => {
    watchGenerationRef.current += 1;
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const cancelRetry = useCallback(() => {
    if (retryTimerRef.current !== null) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = null;
  }, []);

  const stopTracking = useCallback(() => {
    trackingRequestedRef.current = false;
    cancelRetry();
    clearActiveWatch();
    if (simulationIntervalRef.current !== null) {
      clearInterval(simulationIntervalRef.current);
      simulationIntervalRef.current = null;
    }
    updateState("idle");
    setError(null);
  }, [cancelRetry, clearActiveWatch, updateState]);

  const startWatch = useCallback(function requestPosition(): void {
    if (
      watchIdRef.current !== null ||
      simulationIntervalRef.current !== null ||
      retryTimerRef.current !== null ||
      stateRef.current === "requesting"
    ) {
      return;
    }

    trackingRequestedRef.current = true;
    lastFreshSignalRef.current = Date.now();
    updateState("requesting");
    setError(null);

    if (enableDevelopmentTestMode && isDevelopmentTestRequest()) {
      const emitSimulatedPoint = () => {
        const receivedAt = Date.now();
        const raw = generateSimulatedPosition(simulationStateRef.current);
        const simulatedPoint = gpsQualitySessionRef.current!.enrichPoint(
          raw,
          receivedAt,
        );
        lastValidPointRef.current = simulatedPoint;
        setPoint(simulatedPoint);
        updateState("simulation");
        onAcquisition?.({ kind: "callback", callback: { id: crypto.randomUUID(), source: "simulation", raw, receivedAt, point: simulatedPoint } });
      };

      emitSimulatedPoint();
      simulationIntervalRef.current = setInterval(emitSimulatedPoint, 1000);
      return;
    }

    // Vérifier si la géolocalisation est disponible
    if (!navigator.geolocation) {
      updateState("unavailable");
      setError("Géolocalisation non disponible sur ce navigateur");
      return;
    }

    // Ignore late callbacks from a stopped/replaced watcher.
    const generation = ++watchGenerationRef.current;
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const receivedAt = Date.now();
        const { latitude, longitude, altitude, accuracy, altitudeAccuracy } =
          position.coords;
        const { speed, heading } = position.coords;

        const callbackPoint: GeoPoint = {
          latitude,
          longitude,
          altitude: altitude !== null ? altitude : null,
          speed: speed !== null ? speed : null,
          heading: heading !== null ? heading : null,
          accuracy,
          verticalAccuracy: altitudeAccuracy,
          timestamp: position.timestamp,
        };

        const usablePoint = {
          ...callbackPoint,
          accuracy: accuracy || null,
          verticalAccuracy: altitudeAccuracy !== null && Number.isFinite(altitudeAccuracy) ? altitudeAccuracy : null,
        };
        let rejection: GpsRejection | undefined;
        if (generation !== watchGenerationRef.current || !trackingRequestedRef.current) rejection = "OBSOLETE_WATCH";
        else if (document.visibilityState === "hidden") rejection = "APP_HIDDEN";
        else if (receivedAt - callbackPoint.timestamp > STALE_POSITION_MS) rejection = "STALE_FIX";
        else rejection = rejectPoint(usablePoint, lastValidPointRef.current);
        if (rejection) {
          onAcquisition?.({ kind: "callback", callback: { id: crypto.randomUUID(), source: "web", raw: callbackPoint, receivedAt, rejection } });
          return;
        }
        if (!lastValidPointRef.current || callbackPoint.timestamp > lastValidPointRef.current.timestamp) {
          lastFreshSignalRef.current = receivedAt;
          restartBudgetRef.current = MAX_AUTOMATIC_RESTARTS;
        }
        const newPoint = gpsQualitySessionRef.current!.enrichPoint(
          usablePoint,
          receivedAt,
        );

        lastValidPointRef.current = newPoint;
        setPoint(newPoint);
        updateState("active");
        setError(null);

        onAcquisition?.({ kind: "callback", callback: {
          id: crypto.randomUUID(), source: "web", raw: callbackPoint, receivedAt, point: newPoint,
        } });
      },
      (err) => {
        if (generation !== watchGenerationRef.current || !trackingRequestedRef.current) return;
        onGpsLifecycle?.({ kind: "watch-error", at: Date.now(), errorCode: err.code });
        clearActiveWatch();
        switch (err.code) {
          case err.PERMISSION_DENIED:
            trackingRequestedRef.current = false;
            cancelRetry();
            updateState("permission_denied");
            setError("Permission de géolocalisation refusée");
            break;
          case err.POSITION_UNAVAILABLE:
            updateState("unavailable");
            setError("Position indisponible");
            break;
          case err.TIMEOUT:
            updateState("unavailable");
            setError("Timeout lors de la récupération de la position");
            break;
          default:
            updateState("error");
            setError("Erreur de géolocalisation");
        }
        if (err.code !== err.PERMISSION_DENIED) {
          cancelRetry();
          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null;
            if (trackingRequestedRef.current && document.visibilityState === "visible" && restartBudgetRef.current > 0) {
              restartBudgetRef.current--;
              onGpsLifecycle?.({ kind: "watch-restart", at: Date.now() });
              lastValidPointRef.current = null;
              requestPosition();
            }
          }, GPS_RETRY_MS);
        }
      },
      {
        enableHighAccuracy,
        maximumAge,
        timeout,
      }
    );
  }, [
    cancelRetry,
    clearActiveWatch,
    enableDevelopmentTestMode,
    enableHighAccuracy,
    maximumAge,
    onAcquisition,
    onGpsLifecycle,
    timeout,
    updateState,
  ]);

  const requestPermission = useCallback(() => {
    if (!trackingRequestedRef.current) {
      restartBudgetRef.current = MAX_AUTOMATIC_RESTARTS;
      lastValidPointRef.current = null;
    }
    startWatch();
  }, [startWatch]);

  const restartInForeground = useCallback(() => {
    if (!trackingRequestedRef.current || simulationIntervalRef.current !== null ||
        document.visibilityState !== "visible" || restartBudgetRef.current === 0) return;
    restartBudgetRef.current--;
    onGpsLifecycle?.({ kind: "watch-restart", at: Date.now() });
    cancelRetry();
    clearActiveWatch();
    lastValidPointRef.current = null;
    updateState("unavailable");
    startWatch();
  }, [cancelRetry, clearActiveWatch, onGpsLifecycle, startWatch, updateState]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const currentTime = Date.now();
      setNow(currentTime);
      if (recoverSilentWatch && retryTimerRef.current === null &&
          currentTime - lastFreshSignalRef.current > STALE_POSITION_MS) {
        restartInForeground();
      }
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [recoverSilentWatch, restartInForeground]);

  useEffect(() => {
    const enterBackground = () => {
      if (wasHiddenRef.current) return;
      wasHiddenRef.current = true;
      onGpsLifecycle?.({ kind: "hidden", at: Date.now() });
      gpsQualitySessionRef.current?.enteredBackground();
      onAcquisition?.({ kind: "interruption" });
    };
    const enterForeground = () => {
      if (document.visibilityState !== "visible") return;
      if (wasHiddenRef.current) {
        wasHiddenRef.current = false;
        onGpsLifecycle?.({ kind: "visible", at: Date.now() });
        restartBudgetRef.current = MAX_AUTOMATIC_RESTARTS;
        gpsQualitySessionRef.current?.returnedToForeground();
        lastValidPointRef.current = null;
      }
      if (watchIdRef.current === null || Date.now() - lastFreshSignalRef.current > STALE_POSITION_MS) {
        restartInForeground();
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") enterBackground();
      else enterForeground();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", enterBackground);
    window.addEventListener("pageshow", enterForeground);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", enterBackground);
      window.removeEventListener("pageshow", enterForeground);
    };
  }, [onAcquisition, onGpsLifecycle, restartInForeground]);

  // Cleanup au démontage
  useEffect(() => {
    return () => {
      stopTracking();
    };
  }, [stopTracking]);

  return {
    point,
    state,
    error,
    isStale:
      point !== null && now > 0 && now - point.timestamp > STALE_POSITION_MS,
    positionAgeMs: point ? Math.max(0, now - point.timestamp) : null,
    requestPermission,
    stopTracking,
  };
}
