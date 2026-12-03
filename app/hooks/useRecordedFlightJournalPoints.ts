"use client";

import { useEffect, useState } from "react";
import type { JournalFlight, JournalFlightPoint } from "../lib/journalMockData";
import { FLIGHT_COMPLETION_EVENT, loadRecordedFlightForJournal } from "../lib/flightCompletionStorage";
import { recordedFlightPointsToJournalPoints } from "../lib/realFlightJournal";
import { getRuntimeDataScope, getRuntimeDataScopeGeneration } from "../lib/auth/dataScopeRuntime";
import { BrowserFlightTrackCloudService } from "../lib/flightTrackCloudBrowser";
import { createBrowserSupabaseClient } from "../lib/supabase/client";
import { enqueueFlightTrackJob, IndexedDbFlightTrackQueueStorage } from "../lib/flightTrackQueue";

import { requestJournalTrack } from "./journalTrackRequests";
import { CLOUD_SYNC_VERDICT_CHANGED_EVENT } from "../lib/cloudSyncVerdict";

export type RecordedFlightJournalPointsState = Readonly<{
  points: readonly JournalFlightPoint[];
  trackState: "LOCAL" | "LOADING_CLOUD" | "CLOUD_OFFLINE" | "REMOTE_UNAVAILABLE" | "DOWNLOAD_ERROR" | "UNAVAILABLE";
}>;

export function useRecordedFlightJournalPoints(
  flight: JournalFlight,
): readonly JournalFlightPoint[] {
  return useRecordedFlightJournalPointsState(flight, false).points;
}

export function useRecordedFlightJournalPointsState(
  flight: JournalFlight,
  allowLazyCloudDownload: boolean,
  reader: "detail" | "thumbnail" = "detail",
): RecordedFlightJournalPointsState {
  const sourceFlightId = (flight as JournalFlight & { sourceFlightId?: string }).sourceFlightId ?? flight.id;
  const scope = getRuntimeDataScope();
  const generation = getRuntimeDataScopeGeneration();
  const requestKey = JSON.stringify([scope, generation, sourceFlightId]);
  const needsTrack = flight.origin === "REAL_GPS" && flight.points.length === 0;
  const [loaded, setLoaded] = useState<(RecordedFlightJournalPointsState & { key: string }) | null>(null);
  const state = needsTrack && loaded?.key === requestKey ? loaded : {
    points: flight.points,
    trackState: flight.points.length ? "LOCAL" : needsTrack ? "LOADING_CLOUD" : "UNAVAILABLE",
  } satisfies RecordedFlightJournalPointsState;

  useEffect(() => {
    if (!needsTrack || (reader === "thumbnail" && !allowLazyCloudDownload)) return;
    const setTrackState = (trackState: RecordedFlightJournalPointsState["trackState"]) => {
      setLoaded((previous) => previous?.key === requestKey && previous.points.length
        ? previous
        : { key: requestKey, points: flight.points, trackState });
    };
    const setRecordedPoints = (points: readonly JournalFlightPoint[]) => {
      setLoaded({ key: requestKey, points, trackState: "LOCAL" });
    };
    let active = true;
    let running = false;
    let pendingRead = false;
    let pendingDownload = false;
    const current = () => active && getRuntimeDataScope() === scope && getRuntimeDataScopeGeneration() === generation;

    const read = async (allowDownload: boolean) => {
      let downloading = false;
      try {
        const recorded = await loadRecordedFlightForJournal(sourceFlightId);
        if (!current()) return;
        if (recorded?.points.length) {
          setRecordedPoints(recordedFlightPointsToJournalPoints(recorded));
          return;
        }
        // Sync notifications only reread local data; they must not create a retry loop.
        if (!allowDownload) return;
        if (!allowLazyCloudDownload) { setTrackState("UNAVAILABLE"); return; }
        if (!navigator.onLine) { setTrackState("CLOUD_OFFLINE"); return; }
        if (!scope?.startsWith("USER:")) { setTrackState("UNAVAILABLE"); return; }
        setTrackState("LOADING_CLOUD");
        downloading = true;
        const userScope = scope as `USER:${string}`;
        const sameSession = () => getRuntimeDataScope() === scope && getRuntimeDataScopeGeneration() === generation;
        await requestJournalTrack(requestKey, current, async (hasReader) => {
          const latest = await loadRecordedFlightForJournal(sourceFlightId);
          if (!sameSession() || !hasReader() || !navigator.onLine || latest?.points.length) return;
          const service = new BrowserFlightTrackCloudService(createBrowserSupabaseClient(), userScope);
          if (!latest) {
            const restored = await service.restoreMissingLocalMetadata(sourceFlightId);
            if (!sameSession() || !hasReader()) return;
            if (restored === "ABSENT") throw new Error("REMOTE_TRACK_NOT_AVAILABLE");
          }
          await service.download(sourceFlightId);
        }, reader === "thumbnail");
        if (!current()) return;
        const hydrated = await loadRecordedFlightForJournal(sourceFlightId);
        if (!current()) return;
        if (hydrated?.points.length) {
          setRecordedPoints(recordedFlightPointsToJournalPoints(hydrated));
        } else {
          setTrackState(navigator.onLine ? "DOWNLOAD_ERROR" : "CLOUD_OFFLINE");
        }
      } catch (error: unknown) {
        if (!current()) return;
        const remoteUnavailable = error instanceof Error && error.message === "REMOTE_TRACK_NOT_AVAILABLE";
        setTrackState(!navigator.onLine ? "CLOUD_OFFLINE" : remoteUnavailable ? "REMOTE_UNAVAILABLE" : "DOWNLOAD_ERROR");
        if (downloading && reader === "detail" && !remoteUnavailable && scope?.startsWith("USER:")) {
          const userScope = scope as `USER:${string}`;
          void enqueueFlightTrackJob(new IndexedDbFlightTrackQueueStorage(userScope), { scope: userScope, flightId: sourceFlightId, operation: "DOWNLOAD" }).catch(() => {});
        }
      }
    };
    const refresh = async (allowDownload: boolean) => {
      if (!current()) return;
      pendingRead = true;
      pendingDownload ||= allowDownload;
      if (running) return;
      running = true;
      try {
        while (pendingRead && current()) {
          const download = pendingDownload;
          pendingRead = false;
          pendingDownload = false;
          await read(download);
        }
      } finally { running = false; }
    };
    const onSync = () => { void refresh(false); };
    const onOnline = () => { void refresh(true); };
    window.addEventListener(FLIGHT_COMPLETION_EVENT, onSync);
    window.addEventListener(CLOUD_SYNC_VERDICT_CHANGED_EVENT, onSync);
    window.addEventListener("online", onOnline);
    void refresh(true);
    return () => {
      active = false;
      window.removeEventListener(FLIGHT_COMPLETION_EVENT, onSync);
      window.removeEventListener(CLOUD_SYNC_VERDICT_CHANGED_EVENT, onSync);
      window.removeEventListener("online", onOnline);
    };
  }, [flight.points, needsTrack, allowLazyCloudDownload, reader, requestKey, scope, generation, sourceFlightId]);

  return { points: state.points, trackState: state.trackState };
}
