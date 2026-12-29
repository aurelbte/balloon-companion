import { useCallback, useEffect, useRef, useState } from "react";
import type {
  FlightMetrics,
  FlightSessionStatus,
  GeoPoint,
} from "../types/flight";
import { hasAdmissibleGpsAltitude, isGpsReadingAdmissible } from "../lib/gpsAdmissibility";
import { estimateVerticalSpeed } from "../lib/geo";
import {
  calculateRecordedFlightSummary,
  createRecordedFlight,
  finalizeRecordedFlight,
  geoPointToRecordedFlightPoint,
  interruptRecordedFlight,
  recordedFlightPointToGeoPoint,
  recordedFlightSegmentDistance,
  resumeRecordedFlight,
  type RecordedFlight,
} from "../lib/recordedFlight";
import {
  IndexedDbRecordedFlightStorage,
  type RecordedFlightStorage,
} from "../lib/recordedFlightStorage";
import { persistRecordedFlightInJournal } from "../lib/flightCompletionStorage";
import { loadFlightSession } from "../lib/flightSessionStorage";
import { legacyFlightSessionToRecordedFlight } from "../lib/realFlightJournal";
import { getRuntimeDataScope } from "../lib/auth/dataScopeRuntime";
import { enrichRecordedFlightLocations } from "../lib/flightLocationEnrichment";
import { withRecordedFlightLocationFallbacks } from "../lib/flightLocationResolver";
import { loadPreparationDraft } from "../lib/preparationDraftStorage";
import { classifyGpsTraceQuality, classifyGpsTailInPlace, GPS_QUALITY_LOOKAHEAD } from "../lib/gpsPointQuality";
import { assignFlightSegmentIds, assignFlightSegmentTailInPlace } from "../lib/flightSegments";
import { evaluateGpsCallback, GpsJournalBuffer, GpsOwnershipLost, GPS_PENDING_LIMIT, GPS_WRITE_DELAY_MS, GPS_WRITE_BATCH_SIZE, type GpsAcquisitionEvent } from "../lib/gpsAcquisition";
import { GPS_LOCAL_PREVIEW } from "../lib/gpsLocalPreview.ts";
import { GpsDiagnosticSession, readGpsDiagnosticReport, saveGpsDiagnosticReport, type GpsDiagnosticReport, type GpsLifecycleEvent } from "../lib/gpsDiagnosticExport.ts";
import type { FlightWeatherSnapshot } from "../lib/trajectory/weatherAnalysisStorage";

interface UseFlightTrackingOptions {
  isEnabled?: boolean;
  storage?: RecordedFlightStorage;
}

interface UseFlightTrackingResult {
  status: FlightSessionStatus;
  isTracking: boolean;
  gpsMotionPaused: boolean;
  storageReady: boolean;
  storageError: string | null;
  recoverableStopAvailable: boolean;
  points: GeoPoint[];
  metrics: FlightMetrics;
  activeFlight: RecordedFlight | null;
  recoverableFlight: RecordedFlight | null;
  completedFlight: RecordedFlight | null;
  markAcquiring: () => void;
  markReady: () => void;
  startTracking: (initialPoint?: GeoPoint | null, context?: { balloonRegistration?: string; weatherModel?: string; weatherSnapshot?: FlightWeatherSnapshot; timeZone?: string }) => Promise<boolean>;
  stopTracking: () => Promise<RecordedFlight | null>;
  resumeInterruptedFlight: () => void;
  completeInterruptedFlight: () => Promise<RecordedFlight | null>;
  abandonInterruptedFlight: () => Promise<boolean>;
  ignoreInterruptedFlight: () => void;
  dismissCompletedFlight: () => void;
  addPoint: (point: GeoPoint) => void;
  acceptGpsEvent: (event: GpsAcquisitionEvent) => void;
  acceptGpsLifecycle: (event: GpsLifecycleEvent) => void;
  getGpsDiagnosticReport: (flightId?: string) => GpsDiagnosticReport | null;
  getGpsDiagnostics: () => ReturnType<GpsJournalBuffer["diagnostics"]> | null;
}

const EMPTY_METRICS: FlightMetrics = {
  altitude: null,
  verticalSpeed: null,
  groundSpeed: null,
  heading: null,
  durationSeconds: 0,
  distanceKm: 0,
  lastUpdated: 0,
};
const PERSIST_INTERVAL_MS = 5_000;

function metricsFromFlight(flight: RecordedFlight): FlightMetrics {
  const summary = calculateRecordedFlightSummary(
    flight.points,
    flight.startedAt,
    flight.endedAt,
  );
  const geoPoints = flight.points.map(recordedFlightPointToGeoPoint);
  const lastPoint = geoPoints.at(-1);
  const lastRecorded = flight.points.at(-1);
  const motionPoint = lastPoint && isGpsReadingAdmissible(lastPoint) ? lastPoint : null;
  return {
    altitude: lastRecorded && hasAdmissibleGpsAltitude(lastRecorded) ? lastRecorded.altitudeMeters : null,
    verticalSpeed: estimateVerticalSpeed(geoPoints, 5),
    groundSpeed: motionPoint?.speed ?? null,
    heading: motionPoint?.heading ?? null,
    durationSeconds: summary.durationSeconds,
    distanceKm: summary.distanceMeters / 1000,
    lastUpdated: lastPoint?.timestamp ?? flight.updatedAt,
  };
}

export function useFlightTracking(
  options: UseFlightTrackingOptions = {},
): UseFlightTrackingResult {
  const { isEnabled = true } = options;
  const storageRef = useRef<RecordedFlightStorage>(
    options.storage ?? new IndexedDbRecordedFlightStorage(),
  );
  const [status, setStatus] = useState<FlightSessionStatus>("ready");
  const [gpsMotionPaused, setGpsMotionPaused] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [recoverableStopAvailable, setRecoverableStopAvailable] = useState(false);
  const [points, setPoints] = useState<GeoPoint[]>([]);
  const [metrics, setMetrics] = useState<FlightMetrics>(EMPTY_METRICS);
  const [activeFlight, setActiveFlight] = useState<RecordedFlight | null>(null);
  const [recoverableFlight, setRecoverableFlight] =
    useState<RecordedFlight | null>(null);
  const [completedFlight, setCompletedFlight] =
    useState<RecordedFlight | null>(null);

  const diagnosticSessionRef = useRef<GpsDiagnosticSession | null>(null);
  const completedDiagnosticsRef = useRef<GpsDiagnosticReport | null>(null);
  const gpsJournalRef = useRef<GpsJournalBuffer | null>(null);
  const interruptionPendingRef = useRef(false);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const duringStopRef = useRef<GpsAcquisitionEvent[] | null>(null);
  const stopOverflowRef = useRef(0);
  const allowRecoverableStopRef = useRef(false);
  const statusRef = useRef(status);
  const startingRef = useRef(false);
  const recoverableFlightRef = useRef<RecordedFlight | null>(null);
  const activeFlightRef = useRef<RecordedFlight | null>(null);
  const pointsRef = useRef<GeoPoint[]>([]);
  const metricsRef = useRef<FlightMetrics>(EMPTY_METRICS);
  const persistenceChainRef = useRef<Promise<void>>(Promise.resolve());
  const completionPromiseRef = useRef<Promise<RecordedFlight | null> | null>(
    null,
  );

  const updateStatus = useCallback((nextStatus: FlightSessionStatus) => {
    statusRef.current = nextStatus;
    setStatus(nextStatus);
  }, []);

  const applyActiveFlight = useCallback(
    (flight: RecordedFlight, nextStatus: FlightSessionStatus = "recording") => {
      const geoPoints = flight.points.map(recordedFlightPointToGeoPoint);
      const nextMetrics = metricsFromFlight(flight);
      setGpsMotionPaused(interruptionPendingRef.current);
      if (interruptionPendingRef.current) {
        nextMetrics.altitude = null;
        nextMetrics.verticalSpeed = null;
        nextMetrics.groundSpeed = null;
        nextMetrics.heading = null;
      }
      activeFlightRef.current = flight;
      pointsRef.current = geoPoints;
      metricsRef.current = nextMetrics;
      setActiveFlight(flight);
      setPoints(geoPoints);
      setMetrics(nextMetrics);
      updateStatus(nextStatus);
    },
    [updateStatus],
  );

  const queueActiveFlightPersistence = useCallback(
    (flight: RecordedFlight): Promise<void> => {
      const snapshot: RecordedFlight = {
        ...flight,
        points: [...flight.points],
        summary: calculateRecordedFlightSummary(
          flight.points,
          flight.startedAt,
          null,
        ),
        updatedAt: Date.now(),
      };
      persistenceChainRef.current = persistenceChainRef.current
        .catch(() => undefined)
        .then(() => storageRef.current.saveActiveFlight(snapshot))
        .then(() => setStorageError(null))
        .catch((error: unknown) => {
          console.error("Impossible de sauvegarder le vol actif", error);
          setStorageError("Enregistrement local temporairement indisponible");
        });
      return persistenceChainRef.current;
    },
    [],
  );

  const beginGpsRecording = useCallback(async (flight: RecordedFlight) => {
    const storage = storageRef.current;
    let previousIds: string[] = [];
    if (storage.beginGpsRecording && storage.appendGpsJournal) {
      previousIds = await storage.beginGpsRecording(flight);
    } else {
      await storage.saveActiveFlight(flight);
    }
    allowRecoverableStopRef.current = false;
    setRecoverableStopAvailable(false);
    gpsJournalRef.current = storage.appendGpsJournal
      ? new GpsJournalBuffer(previousIds, (entries) => storage.appendGpsJournal!(flight.id, entries))
      : null;
    if (GPS_LOCAL_PREVIEW) {
      diagnosticSessionRef.current = new GpsDiagnosticSession(flight.id, Date.now());
    }
  }, []);

  const flushGpsJournal = useCallback(() => {
    const journal = gpsJournalRef.current;
    if (!journal?.hasPendingWrites()) return Promise.resolve();
    return journal.flush().then(() => {
      if (!journal.diagnostics().droppedCallbacks && !allowRecoverableStopRef.current) setStorageError(null);
    });
  }, []);

  const handleGpsWriteFailure = useCallback((error: unknown) => {
    const journal = gpsJournalRef.current;
    if (error instanceof GpsOwnershipLost) {
      const remaining = (journal?.pendingCount ?? 0) + (journal?.diagnostics().droppedCallbacks ?? 0);
      activeFlightRef.current = null;
      setActiveFlight(null);
      updateStatus("ready");
      setStorageError(`Le suivi a été repris dans un autre onglet. ${remaining} relevé(s) locaux en attente n’ont pas été sauvegardés.`);
      void storageRef.current.getActiveFlight().then((flight) => {
        if (!flight || statusRef.current === "recording") return;
        const interrupted = interruptRecordedFlight(flight);
        recoverableFlightRef.current = interrupted;
        setRecoverableFlight(interrupted);
      }).catch(() => undefined);
    } else {
      setStorageError(journal && journal.storageFailures >= 3
        ? "Écritures GPS suspendues. Le vol pourra être terminé avec les relevés récupérables."
        : "Enregistrement local temporairement indisponible");
    }
  }, [updateStatus]);

  const scheduleGpsFlush = useCallback((immediately = false) => {
    const journal = gpsJournalRef.current;
    if (!journal?.canFlushAutomatically() || journal.isWriting) return;
    if (flushTimerRef.current !== null) {
      if (!immediately) return;
      clearTimeout(flushTimerRef.current);
    }
    const write = () => {
      flushTimerRef.current = null;
      if (journal === gpsJournalRef.current && !duringStopRef.current && journal.canFlushAutomatically()) {
        void flushGpsJournal().catch(handleGpsWriteFailure);
      }
    };
    if (immediately) write();
    else flushTimerRef.current = setTimeout(write, GPS_WRITE_DELAY_MS);
  }, [flushGpsJournal, handleGpsWriteFailure]);

  const getGpsDiagnostics = useCallback(() => gpsJournalRef.current?.diagnostics() ?? null, []);

  const acceptGpsLifecycle = useCallback((event: GpsLifecycleEvent) => {
    if (statusRef.current === "recording") diagnosticSessionRef.current?.event(event);
  }, []);

  const getGpsDiagnosticReport = useCallback((flightId?: string) => {
    if (!GPS_LOCAL_PREVIEW) return null;
    const session = diagnosticSessionRef.current;
    if (statusRef.current === "recording" && session && (!flightId || session.flightId === flightId)) {
      return session.report(getGpsDiagnostics(), null);
    }
    const completed = completedDiagnosticsRef.current;
    if (completed && (!flightId || completed.flightId === flightId)) return completed;
    try {
      return readGpsDiagnosticReport(window.localStorage, flightId);
    } catch {
      return null;
    }
  }, [getGpsDiagnostics]);

  const persistCurrentFlight = useCallback(() => {
    const flight = activeFlightRef.current;
    if (!flight || statusRef.current !== "recording" || completionPromiseRef.current) {
      return Promise.resolve();
    }
    if (gpsJournalRef.current) {
      scheduleGpsFlush(true);
      return Promise.resolve();
    }
    return queueActiveFlightPersistence(flight);
  }, [queueActiveFlightPersistence, scheduleGpsFlush]);

  useEffect(() => {
    let cancelled = false;
    void storageRef.current
      .getActiveFlight()
      .then(async (storedFlight) => {
        if (cancelled) return;
        if (!storedFlight) {
          const legacy = loadFlightSession();
          storedFlight = legacy ? legacyFlightSessionToRecordedFlight(legacy) : null;
          if (storedFlight && storedFlight.status !== "COMPLETED") {
            await storageRef.current.saveActiveFlight(storedFlight);
          }
        }
        if (!storedFlight || cancelled) return;
        if (storedFlight.status === "COMPLETED") {
          // Repair old rollbacks without recomputing dates or overwriting a richer
          // completed copy that may already exist in the Journal store.
          recoverableFlightRef.current = storedFlight;
          setRecoverableFlight(storedFlight);
          const completed = await storageRef.current.getFlight(storedFlight.id) ?? storedFlight;
          await storageRef.current.completeFlight(completed);
          try { persistRecordedFlightInJournal(completed); } catch { /* Journal reconstruction can retry later. */ }
          if (!cancelled) {
            recoverableFlightRef.current = null;
            setRecoverableFlight(null);
            setCompletedFlight(completed);
            updateStatus("stopped");
          }
          return;
        }
        const interrupted = interruptRecordedFlight(storedFlight);
        if (!cancelled) {
          recoverableFlightRef.current = interrupted;
          setRecoverableFlight(interrupted);
        }
        // Recovery is a read. Only an explicit resume can take ownership
        // and checkpoint the recovered tail of the raw journal.
      })
      .catch((error: unknown) => {
        console.error("Impossible de lire le vol actif", error);
        if (!cancelled) {
          setStorageError("Stockage des vols indisponible");
        }
      })
      .finally(() => {
        if (!cancelled) setStorageReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [updateStatus]);

  const markAcquiring = useCallback(() => {
    if (statusRef.current === "ready") updateStatus("acquiring");
  }, [updateStatus]);

  const markReady = useCallback(() => {
    if (statusRef.current === "acquiring") updateStatus("ready");
  }, [updateStatus]);

  const startTracking = useCallback(
    async (initialPoint: GeoPoint | null = null, context: { balloonRegistration?: string; weatherModel?: string; weatherSnapshot?: FlightWeatherSnapshot; timeZone?: string } = {}) => {
      if (
        !isEnabled ||
        !storageReady ||
        startingRef.current ||
        completionPromiseRef.current ||
        statusRef.current === "recording" ||
        recoverableFlightRef.current
      ) {
        return false;
      }
      startingRef.current = true;
      try {
        const now = Date.now();
        const firstPoint = initialPoint
          ? geoPointToRecordedFlightPoint(initialPoint)
          : null;
        const createdFlight = createRecordedFlight({
          startedAt: now,
          firstPoint,
          balloonRegistration: context.balloonRegistration,
          weatherModel: context.weatherModel,
          weatherSnapshot: context.weatherSnapshot,
          timeZone: context.timeZone,
        });
        const flight = {
          ...createdFlight,
          points: assignFlightSegmentIds(classifyGpsTraceQuality(createdFlight.points)),
        };
        // Re-read before starting: an ignored/recovered flight or another tab
        // must not be replaced. The storage transaction also enforces this.
        const stored = await storageRef.current.getActiveFlight();
        if (stored) {
          const recovered = stored.status === "COMPLETED" ? stored : interruptRecordedFlight(stored);
          recoverableFlightRef.current = recovered;
          setRecoverableFlight(recovered);
          updateStatus("ready");
          return false;
        }
        await beginGpsRecording(flight);
        interruptionPendingRef.current = false;
        setStorageError(null);
        setCompletedFlight(null);
        applyActiveFlight(flight);
        return true;
      } catch (error) {
        console.error("Impossible de démarrer le vol localement", error);
        setStorageError("Départ refusé : impossible de sauvegarder le vol sur cet appareil. Réessayez.");
        updateStatus("ready");
        return false;
      } finally {
        startingRef.current = false;
      }
    },
    [
      applyActiveFlight,
      beginGpsRecording,
      isEnabled,
      storageReady,
      updateStatus,
    ],
  );

  const acceptGpsEvent = useCallback((event: GpsAcquisitionEvent) => {
    const flight = activeFlightRef.current;
    if (!flight || statusRef.current !== "recording") return;
    if (duringStopRef.current) {
      if (duringStopRef.current.length < GPS_PENDING_LIMIT) duringStopRef.current.push(event);
      else if (event.kind === "callback") stopOverflowRef.current++;
      else interruptionPendingRef.current = true;
      return;
    }
    if (event.kind === "interruption") {
      interruptionPendingRef.current = true;
      setGpsMotionPaused(true);
      const pausedMetrics = { ...metricsRef.current, altitude: null, verticalSpeed: null, groundSpeed: null, heading: null };
      metricsRef.current = pausedMetrics;
      setMetrics(pausedMetrics);
      scheduleGpsFlush();
      return;
    }
    const { callback } = event;
    const journal = gpsJournalRef.current;
    if (journal?.has(callback.id)) return;

    const previousRecordedPoint = flight.points.at(-1);
    const entry = evaluateGpsCallback(callback, previousRecordedPoint ?? null, interruptionPendingRef.current);
    if (journal) {
      if (!journal.enqueue(entry)) {
        interruptionPendingRef.current = true;
        setStorageError("File GPS pleine. Des relevés ne peuvent plus être conservés.");
        return;
      }
      scheduleGpsFlush(journal.pendingCount >= GPS_WRITE_BATCH_SIZE);
    }
    if (!("point" in entry.result)) return;
    interruptionPendingRef.current = false;
    const recordedPoint = entry.result.point;
    diagnosticSessionRef.current?.fix({
      at: callback.receivedAt,
      timestamp: recordedPoint.timestamp,
      horizontal: recordedPoint.horizontalAccuracyMeters,
      vertical: recordedPoint.verticalAccuracyMeters,
      resumed: recordedPoint.firstFixAfterResume,
    });
    const point = callback.point ?? callback.raw;
    const stableLength = flight.points.length;
    const updatedPoints = [...flight.points, recordedPoint];
    const tailStart = Math.max(0, stableLength - GPS_QUALITY_LOOKAHEAD);
    classifyGpsTailInPlace(updatedPoints, tailStart);
    assignFlightSegmentTailInPlace(updatedPoints, tailStart);
    const nextFlight: RecordedFlight = {
      ...flight,
      updatedAt: Math.max(flight.updatedAt, recordedPoint.timestamp),
      points: updatedPoints,
    };
    const nextPoints = [...pointsRef.current, point];
    const latestClassified = updatedPoints[stableLength];
    const motionPoint = isGpsReadingAdmissible(latestClassified) ? latestClassified : null;
    if (motionPoint) setGpsMotionPaused(false);
    const nextMetrics: FlightMetrics = {
      ...metricsRef.current,
      altitude: hasAdmissibleGpsAltitude(latestClassified) ? latestClassified.altitudeMeters : null,
      verticalSpeed: estimateVerticalSpeed(nextFlight.points.slice(-5).map(recordedFlightPointToGeoPoint), 5),
      groundSpeed: motionPoint?.speedMetersPerSecond ?? null,
      heading: motionPoint?.headingDegrees ?? null,
      distanceKm:
        metricsRef.current.distanceKm +
        (previousRecordedPoint
          ? recordedFlightSegmentDistance(
              previousRecordedPoint,
              recordedPoint,
            ) / 1000
          : 0),
      lastUpdated: point.timestamp,
    };
    activeFlightRef.current = nextFlight;
    pointsRef.current = nextPoints;
    metricsRef.current = nextMetrics;
    setActiveFlight(nextFlight);
    setPoints(nextPoints);
    setMetrics(nextMetrics);
  }, [scheduleGpsFlush]);

  const completeFlight = useCallback(
    async (flight: RecordedFlight): Promise<RecordedFlight | null> => {
      const scope = getRuntimeDataScope();
      const preparedStartName = loadPreparationDraft()?.launchSite?.name;
      const journal = flight.status === "RECORDING" ? gpsJournalRef.current : null;
    const requestedStop = Date.now();
    const degradedRequested = allowRecoverableStopRef.current;
    if (journal) {
      if (flushTimerRef.current !== null) clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
      duringStopRef.current = [];
      stopOverflowRef.current = 0;
    }
    let completed: RecordedFlight;
    let savingArchive = false;
    try {
      let source = flight;
      if (journal) {
        try {
          await flushGpsJournal();
        } catch (error) {
          if (!degradedRequested || error instanceof GpsOwnershipLost) throw error;
          savingArchive = true;
        }
        // An earlier attempt may have flushed the journal successfully, then
        // failed to allocate a second copy of the complete trace.
        savingArchive ||= degradedRequested;
        if (savingArchive) {
          const durable = await storageRef.current.getActiveFlight();
          if (!durable || durable.id !== flight.id) throw new GpsOwnershipLost();
          source = durable;
        }
        const unconfirmedCallbacks = journal.pendingCount + (journal.diagnostics().droppedCallbacks ?? 0);
        if (unconfirmedCallbacks) {
          source = { ...source, gpsCaptureLoss: {
            unconfirmedCallbacks: unconfirmedCallbacks + (source.gpsCaptureLoss?.unconfirmedCallbacks ?? 0),
          } };
        }
      } else if (source.status === "RECORDING") {
        await queueActiveFlightPersistence(source);
      }
      const finalized = source.status === "COMPLETED" ? source : finalizeRecordedFlight(
        source,
        source.status === "INTERRUPTED" || savingArchive
          ? source.points.at(-1)?.timestamp ?? source.startedAt
          : requestedStop,
      );
      completed = withRecordedFlightLocationFallbacks(finalized, preparedStartName);
      await persistenceChainRef.current.catch(() => undefined);
      await storageRef.current.completeFlight(completed, savingArchive);
      const diagnostics = diagnosticSessionRef.current;
      if (diagnostics?.flightId === completed.id) {
        const report = diagnostics.report(journal?.diagnostics() ?? null, completed.endedAt);
        completedDiagnosticsRef.current = report;
        diagnosticSessionRef.current = null;
        try {
          saveGpsDiagnosticReport(window.localStorage, report);
        } catch {
          // A full browser store must not turn a committed flight into a failed stop.
          // The export remains available in this runtime.
        }
      }
      duringStopRef.current = null;
      setRecoverableStopAvailable(false);
      // Metadata projection is repairable from the durable completed record.
      // Its failure must not turn a successful local commit into a failed stop.
      try { persistRecordedFlightInJournal(completed); } catch { /* Best effort. */ }
      activeFlightRef.current = null;
      setActiveFlight(null);
      recoverableFlightRef.current = null;
      setRecoverableFlight(null);
      setCompletedFlight(completed);
      updateStatus("stopped");
      setStorageError(completed.gpsCaptureLoss?.unconfirmedCallbacks
        ? `Trace GPS partielle : ${completed.gpsCaptureLoss.unconfirmedCallbacks} relevé(s) non sauvegardé(s).`
        : null);
      // Detached from the local commit and navigation. Only patch labels in
      // the original scope, preserving edits made during the request.
      if (getRuntimeDataScope() === scope) {
        void enrichRecordedFlightLocations(completed, storageRef.current, preparedStartName).then((updated) => {
          if (updated && getRuntimeDataScope() === scope) setCompletedFlight((current) => current?.id === updated.id ? updated : current);
        }).catch(error => console.warn("[Flight locations] Enrichissement différé", error));
      }
      return completed;
    } catch (error) {
      const buffered = duringStopRef.current;
      duringStopRef.current = null;
      if (error instanceof GpsOwnershipLost) {
        if (buffered) journal?.noteDropped(buffered.filter(event => event.kind === "callback").length + stopOverflowRef.current);
        handleGpsWriteFailure(error);
        return null;
      }
      if (buffered) for (const event of buffered) acceptGpsEvent(event);
      if (stopOverflowRef.current) {
        journal?.noteDropped(stopOverflowRef.current);
        interruptionPendingRef.current = true;
      }
      if (journal) {
        allowRecoverableStopRef.current = true;
        setRecoverableStopAvailable(true);
      }
      setStorageError(journal && !savingArchive
        ? "Échec de l’arrêt. Réessayez pour sauvegarder le vol récupérable. Certains relevés peuvent manquer."
        : "Le vol reste conservé comme actif. Réessayez avant de fermer.");
      return null;
    }
  }, [acceptGpsEvent, flushGpsJournal, handleGpsWriteFailure, queueActiveFlightPersistence, updateStatus]);

  const completeFlightOnce = useCallback(
    (flight: RecordedFlight): Promise<RecordedFlight | null> => {
      if (completionPromiseRef.current) return completionPromiseRef.current;
      const completion = completeFlight(flight).finally(() => {
        if (completionPromiseRef.current === completion) {
          completionPromiseRef.current = null;
        }
      });
      completionPromiseRef.current = completion;
      return completion;
    },
    [completeFlight],
  );

  const stopTracking = useCallback(async () => {
    const flight = activeFlightRef.current;
    if (!flight || statusRef.current !== "recording") return null;
    return completeFlightOnce(flight);
  }, [completeFlightOnce]);

  const resumeInterruptedFlight = useCallback(() => {
    if (!recoverableFlight || recoverableFlight.status === "COMPLETED" ||
        completionPromiseRef.current || startingRef.current) return;
    startingRef.current = true;
    const resumed = resumeRecordedFlight(recoverableFlight);
    void beginGpsRecording(resumed).then(() => {
      interruptionPendingRef.current = true;
      recoverableFlightRef.current = null;
      setRecoverableFlight(null);
      setStorageError(null);
      applyActiveFlight(resumed);
    }).catch(() => {
      setStorageError("Impossible de reprendre le vol actif. Réessayez.");
    }).finally(() => { startingRef.current = false; });
  }, [applyActiveFlight, beginGpsRecording, recoverableFlight]);

  const completeInterruptedFlight = useCallback(async () => {
    if (!recoverableFlight || startingRef.current) return null;
    return completeFlightOnce(recoverableFlight);
  }, [completeFlightOnce, recoverableFlight]);

  const abandonInterruptedFlight = useCallback(async () => {
    if (startingRef.current || completionPromiseRef.current) return false;
    if (!recoverableFlight) return true;
    try {
      await storageRef.current.clearActiveFlight(recoverableFlight.id);
      recoverableFlightRef.current = null;
      setRecoverableFlight(null);
      setStorageError(null);
      return true;
    } catch (error) {
      console.error("Impossible d’abandonner le vol actif", error);
      setStorageError("Impossible de supprimer le vol actif");
      return false;
    }
  }, [recoverableFlight]);

  const ignoreInterruptedFlight = useCallback(() => {
    // Leaving the recovery screen must keep the start interlock intact.
    updateStatus("ready");
  }, [updateStatus]);

  const dismissCompletedFlight = useCallback(() => {
    setCompletedFlight(null);
    pointsRef.current = [];
    metricsRef.current = EMPTY_METRICS;
    setPoints([]);
    setMetrics(EMPTY_METRICS);
    updateStatus("ready");
  }, [updateStatus]);

  const addPoint = useCallback((point: GeoPoint) => {
    acceptGpsEvent({ kind: "callback", callback: {
      id: crypto.randomUUID(), source: "web", raw: point, point, receivedAt: Date.now(),
    } });
  }, [acceptGpsEvent]);

  useEffect(() => {
    if (status !== "recording" || !activeFlightRef.current) return;
    const updateDuration = () => {
      const flight = activeFlightRef.current;
      if (!flight) return;
      const nextMetrics = {
        ...metricsRef.current,
        durationSeconds: Math.max(0, (Date.now() - flight.startedAt) / 1000),
      };
      metricsRef.current = nextMetrics;
      setMetrics(nextMetrics);
    };
    updateDuration();
    const intervalId = window.setInterval(updateDuration, 1_000);
    return () => window.clearInterval(intervalId);
  }, [status]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void persistCurrentFlight();
      const flight = activeFlightRef.current;
      const storage = storageRef.current;
      if (flight && !duringStopRef.current && gpsJournalRef.current &&
          !gpsJournalRef.current.canFlushAutomatically() && document.visibilityState === "visible") {
        void storage.ownsGpsRecording?.(flight.id).then((owns) => {
          if (!owns && activeFlightRef.current?.id === flight.id && !duringStopRef.current) {
            handleGpsWriteFailure(new GpsOwnershipLost());
          }
        }).catch(() => undefined);
      }
    }, PERSIST_INTERVAL_MS);
    const forcePersistence = () => {
      void persistCurrentFlight();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") forcePersistence();
    };
    window.addEventListener("pagehide", forcePersistence);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("pagehide", forcePersistence);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (flushTimerRef.current !== null) clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
      forcePersistence();
    };
  }, [handleGpsWriteFailure, persistCurrentFlight]);

  return {
    status,
    isTracking: status === "recording",
    gpsMotionPaused,
    storageReady,
    storageError,
    recoverableStopAvailable,
    points,
    metrics,
    activeFlight,
    recoverableFlight,
    completedFlight,
    markAcquiring,
    markReady,
    startTracking,
    stopTracking,
    resumeInterruptedFlight,
    completeInterruptedFlight,
    abandonInterruptedFlight,
    ignoreInterruptedFlight,
    dismissCompletedFlight,
    addPoint,
    acceptGpsEvent,
    acceptGpsLifecycle,
    getGpsDiagnosticReport,
    getGpsDiagnostics,
  };
}
