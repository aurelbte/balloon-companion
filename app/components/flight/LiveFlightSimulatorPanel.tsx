"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { useEffect, useRef, useState } from "react";
import { SharedPilotMapStore, type SharedPilotIdentity, type SharedPilotMapEntry } from "../../lib/liveFlightMap.ts";
import { createTargetedLiveFlightSimulator, isTargetedLiveFlightSimulator, livePublisherScenarioAction, shouldInvalidatePublisherSource, targetedLiveSimulatorUi, type LiveSimulationScenario } from "../../lib/liveFlightSimulator.ts";
import type { LiveSharingConnectionState } from "../../lib/liveFlightUi.ts";
import type { LivePositionSource } from "../../lib/liveFlightRuntime.ts";

const CHARLES: SharedPilotIdentity = {
  pilotId: "dev-charles-grelin",
  displayName: "Charles Grelin",
  sessionId: "e217c050-10d2-4a59-8f7e-d076b9839a10",
};
const JEAN: SharedPilotIdentity = {
  pilotId: "dev-jean-dupont",
  displayName: "Jean Dupont",
  sessionId: "528664a5-c14c-41f1-9166-84649342329e",
};

const SCENARIOS: ReadonlyArray<Readonly<{ value: LiveSimulationScenario; label: string }>> = [
  { value: "NORMAL_FLIGHT", label: "Vol normal" },
  { value: "PROGRESSIVE_CLIMB", label: "Montée" },
  { value: "PROGRESSIVE_DESCENT", label: "Descente" },
  { value: "DIRECTION_CHANGE", label: "Changement de cap" },
  { value: "FROZEN_20_SECONDS", label: "Position figée" },
  { value: "SIMULATED_CRASH", label: "Fresh → stale → expiré" },
  { value: "NETWORK_LOSS_OVER_30_SECONDS", label: "Perte réseau" },
  { value: "RECONNECTION", label: "Reconnexion" },
  { value: "NORMAL_END", label: "Fin de partage" },
];

export default function LiveFlightSimulatorPanel({
  scopeKey,
  onPilotsChange,
  onConnectionStateChange,
  trackingActive,
  onPublisherSource,
  onPublisherEnd,
  onPublisherScenarioActiveChange,
}: Readonly<{ scopeKey: string | null; onPilotsChange: (pilots: SharedPilotMapEntry[]) => void; onConnectionStateChange?: (state: LiveSharingConnectionState) => void; onPublisherSource?: (source: LivePositionSource) => void; onPublisherEnd?: () => void; onPublisherScenarioActiveChange?: (active: boolean) => void; trackingActive: boolean }>) {
  const { phase: t, label } = useLanguage();
  const storeRef = useRef(new SharedPilotMapStore());
  const timersRef = useRef<number[]>([]);
  const [scenario, setScenario] = useState<LiveSimulationScenario>("NORMAL_FLIGHT");
  const [enabled, setEnabled] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const publisherScenarioActiveRef = useRef(false);
  const publisherGenerationRef = useRef(0);
  const lastPublisherSourceRef = useRef<LivePositionSource | null>(null);

  const clear = () => {
    publisherGenerationRef.current += 1;
    for (const timer of timersRef.current) window.clearTimeout(timer);
    timersRef.current = [];
    lastPublisherSourceRef.current = null;
    storeRef.current.clearForUserSwitch();
    onPilotsChange([]);
  };

  const stopScenario = (endPublisher: boolean) => {
    clear();
    if (endPublisher && publisherScenarioActiveRef.current) onPublisherEnd?.();
    publisherScenarioActiveRef.current = false;
    onPublisherScenarioActiveChange?.(false);
  };

  useEffect(() => {
    clear();
    publisherScenarioActiveRef.current = false;
    onPublisherScenarioActiveChange?.(false);
    return clear;
    // Le changement de scope doit vider immédiatement les positions distantes en mémoire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, trackingActive]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setEnabled(isTargetedLiveFlightSimulator(window.location.search));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const visibility = targetedLiveSimulatorUi(enabled ? "?liveFlightTest=targeted" : "", expanded);
  if (!visibility.controlVisible) return null;

  const play = (identity: SharedPilotIdentity, selectedScenario: LiveSimulationScenario, coordinateOffset = 0) => {
    const simulator = createTargetedLiveFlightSimulator(window.location.search);
    const startedAt = Date.now();
    const events = simulator.run(selectedScenario, identity.sessionId, startedAt);
    for (const event of events) {
      timersRef.current.push(window.setTimeout(() => {
        if (event.kind === "POSITION") {
          const payload = event.payload && typeof event.payload === "object"
            ? { ...event.payload, latitude: Number((event.payload as { latitude?: unknown }).latitude) + coordinateOffset }
            : event.payload;
          storeRef.current.accept(identity, payload, Date.now());
          onPilotsChange(storeRef.current.list(Date.now()));
          onConnectionStateChange?.("ACTIVE");
        } else if (event.kind === "END") {
          storeRef.current.removeSession(identity.sessionId);
          onPilotsChange(storeRef.current.list(Date.now()));
        } else if (event.kind === "NETWORK_OFFLINE") {
          onConnectionStateChange?.("OFFLINE");
        } else if (event.kind === "NETWORK_ONLINE") {
          onConnectionStateChange?.("RECONNECTING");
        }
      }, Math.max(0, event.at - startedAt)));
    }
  };

  const playPublisherSource = () => {
    clear();
    const generation = publisherGenerationRef.current;
    publisherScenarioActiveRef.current = true;
    onPublisherScenarioActiveChange?.(true);
    const simulator = createTargetedLiveFlightSimulator(window.location.search);
    const startedAt = Date.now();
    for (const event of simulator.run(scenario, CHARLES.sessionId, startedAt)) timersRef.current.push(window.setTimeout(() => {
      if (generation !== publisherGenerationRef.current) return;
      const action = livePublisherScenarioAction(event);
      if (action === "END_EXPLICITLY") {
        clear();
        publisherScenarioActiveRef.current = false;
        onPublisherEnd?.();
        onPublisherScenarioActiveChange?.(false);
        return;
      }
      if (shouldInvalidatePublisherSource(event)) {
        const lastSource = lastPublisherSourceRef.current;
        if (lastSource) onPublisherSource?.({ ...lastSource, fresh: false });
        return;
      }
      if (action !== "PUBLISH_POSITION" || event.kind !== "POSITION" || !event.payload || typeof event.payload !== "object") return;
      const payload = event.payload as Record<string, unknown>;
      const source = { latitude: Number(payload.latitude), longitude: Number(payload.longitude), altitude: typeof payload.altitude === "number" ? payload.altitude : null, groundSpeed: typeof payload.groundSpeed === "number" ? payload.groundSpeed : null, heading: typeof payload.heading === "number" ? payload.heading : null, durationSeconds: Number(payload.durationSeconds), distanceKm: Number(payload.distanceKm), accuracy: typeof payload.accuracy === "number" ? payload.accuracy : null, gpsTimestamp: Date.now(), fresh: true } satisfies LivePositionSource;
      lastPublisherSourceRef.current = source;
      onPublisherSource?.(source);
    }, Math.max(0, event.at - startedAt)));
  };

  return (
    <div data-airspace-popup-obstacle style={{ position: "fixed", right: 10, top: "max(104px, calc(env(safe-area-inset-top) + 88px))", zIndex: 35 }}>
      {!visibility.panelVisible ? (
        <button type="button" aria-label={t("openLive")} onClick={() => setExpanded(true)} style={{ width: 42, minHeight: 32, padding: "0 8px", border: "1px solid rgba(253,230,138,.34)", borderRadius: 999, background: "rgba(7,17,31,.76)", color: "rgba(253,230,138,.82)", fontSize: 9, fontWeight: 850, letterSpacing: ".08em" }}>DEV</button>
      ) : (
        <div aria-label={t("liveSimulator")} style={{ position: "relative", display: "grid", gap: 6, width: 184, padding: "10px 8px 8px", border: "1px solid rgba(253,230,138,.35)", borderRadius: 12, background: "rgba(7,17,31,.92)", color: "#f3f7fb", fontSize: 10 }}>
          <button type="button" aria-label={t("closeLive")} onClick={() => setExpanded(false)} style={{ position: "absolute", top: 2, right: 3, width: 30, height: 30, border: 0, background: "transparent", color: "#f3f7fb", fontSize: 18 }}>×</button>
          <strong style={{ paddingRight: 28, color: "#fde68a", letterSpacing: ".08em" }}>{t("liveTarget")}</strong>
          <select aria-label={t("liveScenario")} value={scenario} onChange={(event) => setScenario(event.target.value as LiveSimulationScenario)} style={{ minHeight: 32, borderRadius: 7, background: "#102238", color: "#f3f7fb" }}>
            {SCENARIOS.map((item) => <option key={item.value} value={item.value}>{label(item.label)}</option>)}
          </select>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5 }}>
            <button type="button" disabled={!trackingActive} onClick={() => { stopScenario(true); play(CHARLES, scenario); }}>{t("localCg")}</button>
            <button type="button" disabled={!trackingActive} onClick={() => { stopScenario(true); play(CHARLES, scenario); play(JEAN, scenario, 0.0012); }}>{t("localCgJd")}</button>
          </div>
          <button type="button" disabled={!trackingActive || !onPublisherSource} onClick={playPublisherSource}>{t("testRealtime")}</button>
          <button type="button" onClick={() => stopScenario(true)}>{t("stopScenario")}</button>
        </div>
      )}
    </div>
  );
}
