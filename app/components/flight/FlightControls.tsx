"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { LocateFixed, Map, Maximize2, Play, Square, UsersRound } from "lucide-react";
import type { LiveSharingConnectionState } from "../../lib/liveFlightUi.ts";
import { FLIGHT_BOTTOM_LAYOUT } from "../../lib/flightMapPresentation";
import { Button, FloatingAction } from "../../design-system";

interface FlightControlsProps {
  isTracking: boolean;
  followPosition: boolean;
  mapOptionsOpen: boolean;
  mapDisplayCustomized: boolean;
  liveSharingOpen: boolean;
  liveRecipientCount: number;
  liveConnectionState: LiveSharingConnectionState;
  withNavigation?: boolean;
  onRecenterMap: () => void;
  onFitProjection: () => void;
  onToggleMapOptions: () => void;
  onToggleLiveSharing: () => void;
  onStartTracking: () => void;
  onStopTracking: () => void;
}

export default function FlightControls({
  isTracking,
  followPosition,
  mapOptionsOpen,
  mapDisplayCustomized,
  liveSharingOpen,
  liveRecipientCount,
  liveConnectionState,
  withNavigation = false,
  onRecenterMap,
  onFitProjection,
  onToggleMapOptions,
  onToggleLiveSharing,
  onStartTracking,
  onStopTracking,
}: FlightControlsProps) {
  const { phase: t } = useLanguage();
  return (
    <div
      className="flight-control-cluster"
      style={{
        position: "fixed",
        bottom: withNavigation
          ? `calc(max(16px, env(safe-area-inset-bottom)) + ${FLIGHT_BOTTOM_LAYOUT.controlsBottomOffset}px)`
          : "calc(max(6px, env(safe-area-inset-bottom)) + 124px)",
        right: "16px",
        display: "flex",
        flexDirection: "column" as const,
        gap: "var(--bc-space-2)",
        alignItems: "flex-end",
        zIndex: "var(--bc-z-panel)",
        // The wide start/stop button must not make the empty space beside the
        // narrower map controls intercept taps on the airspace card underneath.
        pointerEvents: "none",
      }}
    >
      <div
        data-airspace-popup-obstacle
        className="bc-surface--floating"
        style={{
          display: "grid",
          gap: "var(--bc-space-1)",
          padding: "var(--bc-space-1)",
          border: "1px solid var(--bc-color-border-glass)",
          borderRadius: "var(--bc-radius-dock)",
          boxShadow: "var(--bc-shadow-card)",
          backdropFilter: "blur(20px)",
          pointerEvents: "auto",
        }}
      >
        <FloatingAction
          onClick={onRecenterMap}
          title={t("follow")}
          aria-label={
            followPosition
              ? t("following")
              : t("resumeFollow")
          }
          aria-pressed={followPosition}
          style={
            followPosition
              ? {
                  borderColor: "var(--bc-color-action)",
                  color: "var(--bc-color-action)",
                }
              : undefined
          }
        >
          <LocateFixed size={20} />
        </FloatingAction>

        <FloatingAction
          onClick={onFitProjection}
          title={t("expandProjection")}
          aria-label={t("expandProjectionHelp")}
        >
          <Maximize2 size={20} />
        </FloatingAction>

        <FloatingAction
          onClick={onToggleLiveSharing}
          title={t("sharing")}
          aria-label={t("sharing")}
          aria-expanded={liveSharingOpen}
          style={liveSharingOpen || liveRecipientCount > 0 ? { position: "relative", borderColor: "var(--bc-color-action)", color: "var(--bc-color-action)" } : { position: "relative" }}
        >
          <UsersRound size={20} />
          {liveRecipientCount > 0 && <span aria-label={`${liveRecipientCount} destinataire${liveRecipientCount > 1 ? "s" : ""}`} style={{ position: "absolute", top: 1, right: 1, display: "grid", placeItems: "center", minWidth: 16, height: 16, paddingInline: 3, borderRadius: 999, background: "var(--bc-color-action)", color: "#07111f", fontSize: 9, fontWeight: 950 }}>{liveRecipientCount}</span>}
          {liveConnectionState === "RECONNECTING" && <span aria-label={t("reconnect")} style={{ position: "absolute", bottom: 3, right: 3, width: 7, height: 7, borderRadius: "50%", background: "#f59e0b" }} />}
        </FloatingAction>

        <FloatingAction
          onClick={onToggleMapOptions}
          title={t("map")}
          aria-label={t("mapOptions")}
          aria-expanded={mapOptionsOpen}
          aria-pressed={mapDisplayCustomized}
          style={
            mapOptionsOpen || mapDisplayCustomized
              ? {
                  borderColor: "var(--bc-color-action)",
                  color: "var(--bc-color-action)",
                }
              : undefined
          }
        >
          <Map size={20} />
        </FloatingAction>
      </div>

      {!isTracking ? (
        <Button
          data-airspace-popup-obstacle
          onClick={onStartTracking}
          style={{ pointerEvents: "auto" }}
          className="text-[11px] tracking-[0.04em]"
          title={t("startTracking")}
          aria-label={t("startRecording")}
        >
          <Play size={20} fill="currentColor" />
          {t("startButton")}
        </Button>
      ) : (
        <Button
          data-airspace-popup-obstacle
          variant="danger"
          onClick={onStopTracking}
          style={{ pointerEvents: "auto" }}
          className="text-[11px] tracking-[0.04em]"
          title={t("stopTracking")}
          aria-label={t("stopRecording")}
        >
          <Square size={18} fill="currentColor" />
          {t("stopButton")}
        </Button>
      )}
    </div>
  );
}
