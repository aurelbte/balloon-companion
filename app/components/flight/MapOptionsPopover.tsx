"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import {AirspaceInformation} from "../AirspaceInformation";
import { PowerLineInformation } from "../PowerLineInformation";
import type { PreparationPowerLineState } from "../../lib/preparationPowerLines";

import { useEffect, useRef } from "react";
import {
  FLIGHT_BOTTOM_LAYOUT,
  MAP_OPTIONS_POPOVER_LAYOUT,
  toggleMapLayerSetting,
} from "../../lib/flightMapPresentation";
import type { AirspaceUiState } from "../../lib/airspaceLoadState";
import type { BaseMap, FlightLayerSettings } from "../../types/flight";
import {
  Chip,
  FloatingPanel,
  SegmentedControl,
} from "../../design-system";

interface MapOptionsPopoverProps {
  isOpen: boolean;
  powerLineState?: PreparationPowerLineState | null;
  settings: FlightLayerSettings;
  baseMap: BaseMap;
  satelliteAvailable: boolean;
  reliefAvailable?: boolean;
  satelliteMessage: string | null;
  airspacesLoading: boolean;
  airspacesError: string | null;
  airspaceExclusionNotice?: string;
  airspacesStatus: AirspaceUiState;
  onBaseMapChange: (baseMap: BaseMap) => void;
  onSettingsChange: (settings: FlightLayerSettings) => void;
  onClose: () => void;
}

const optionKeys = [
  ["relief", "Relief"],
  ["obstacles", "Obstacles"],
  ["airspaces", "Espaces aériens"],
  ["powerLines", "Lignes haute tension"],
  ["gpsProjection", "Projection GPS"],
  ["highContrast", "Contraste élevé"],
] as const satisfies ReadonlyArray<
  readonly [keyof FlightLayerSettings, string]
>;

export default function MapOptionsPopover({
  isOpen,
  powerLineState = null,
  settings,
  baseMap,
  satelliteAvailable,
  reliefAvailable = false,
  satelliteMessage,
  airspacesLoading,
  airspacesError,
  airspaceExclusionNotice,
  airspacesStatus,
  onBaseMapChange,
  onSettingsChange,
  onClose,
}: MapOptionsPopoverProps) {
  const { phase: t, label: translateLabel, coverage } = useLanguage();
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    panelRef.current?.focus();
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const toggle = (key: keyof FlightLayerSettings) => {
    onSettingsChange(toggleMapLayerSetting(settings, key));
  };

  return (
    <>
      <button
        type="button"
        aria-label={t("closeOptions")}
        onClick={onClose}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 41,
          border: 0,
          padding: 0,
          background: "transparent",
          cursor: "default",
        }}
      />
      <div
        style={{
          position: "fixed",
          top: `max(64px, calc(env(safe-area-inset-top) + ${MAP_OPTIONS_POPOVER_LAYOUT.topSafeClearance}px))`,
          right: `${MAP_OPTIONS_POPOVER_LAYOUT.right}px`,
          bottom: `calc(max(16px, env(safe-area-inset-bottom)) + ${FLIGHT_BOTTOM_LAYOUT.popoverBottomClearance}px)`,
          zIndex: 42,
          width: "min(258px, calc(100vw - 92px))",
          display: "flex",
          alignItems: "center",
          pointerEvents: "none",
        }}
      >
        <FloatingPanel
          data-airspace-popup-obstacle
          ref={panelRef}
          role="dialog"
          aria-label={t("mapOptions")}
          tabIndex={-1}
          style={{
            position: "relative",
            width: "100%",
            maxHeight: "100%",
            overflowY: "auto",
            outline: "none",
            pointerEvents: "auto",
          }}
          onClick={(event) => event.stopPropagation()}
        >
        <h2
          style={{
            margin: "0 0 10px",
            fontSize: "15px",
            fontWeight: 900,
          }}
        >
          {t("map")}
        </h2>

        <p style={sectionLabelStyle}>{t("background")}</p>
        <SegmentedControl
          aria-label={t("baseMap")}
          className="mb-3"
          value={baseMap}
          onChange={onBaseMapChange}
          options={[
            { value: "plan", label: t("standard") },
            {
              value: "satellite",
              label: t("satellite"),
              disabled: !satelliteAvailable,
            },
          ]}
        />

        <p style={sectionLabelStyle}>{t("display")}</p>
        <div style={{ display: "grid", gap: "2px" }}>
          {optionKeys.map(([key, label]) => {
            const checked = Boolean(settings[key]);
            return (
              <div key={key} style={{ display: "flex", alignItems: "center" }}>
              <Chip
                role="checkbox"
                aria-checked={checked}
                selected={checked}
                disabled={key === "relief" && !reliefAvailable}
                onClick={() => toggle(key)}
                style={{
                  width: "100%",
                  minWidth: 0,
                  flex: "1 1 0",
                  justifyContent: "space-between",
                  textAlign: "left",
                }}
              >
                <span>{translateLabel(label)}</span>
                <span
                  aria-hidden="true"
                  style={{
                    display: "grid",
                    width: "20px",
                    height: "20px",
                    flex: "0 0 20px",
                    placeItems: "center",
                    border: `1px solid ${
                      checked ? "var(--bc-accent)" : "var(--bc-border-strong)"
                    }`,
                    borderRadius: "6px",
                    background: checked ? "var(--bc-accent)" : "transparent",
                    color: "var(--bc-accent-foreground)",
                    fontSize: "14px",
                    fontWeight: 950,
                  }}
                >
                  {checked ? "✓" : ""}
                </span>
              </Chip>
              {key === "airspaces" && <AirspaceInformation />}
              {key === "powerLines" && <PowerLineInformation state={powerLineState} />}
              </div>
            );
          })}
        </div>

        {(satelliteMessage ||
          (settings.airspaces && (airspacesLoading || airspacesError))) && (
          <p
            role="status"
            style={{
              margin: "8px 4px 0",
              color:
                airspacesStatus === "ERROR" || airspacesStatus === "OFFLINE"
                  ? "var(--bc-warning)"
                  : "var(--bc-text-muted)",
              fontSize: "10px",
              fontWeight: 700,
              lineHeight: 1.3,
            }}
          >
            {satelliteMessage ? translateLabel(satelliteMessage) :
              (airspacesLoading ? t("loading") : coverage(airspacesError ?? ""))}
          </p>
        )}
        {settings.airspaces && airspaceExclusionNotice && airspaceExclusionNotice !== airspacesError && (
          <p role="status" style={{ margin: "8px 4px 0", color: "var(--bc-text-muted)", fontSize: "10px" }}>
            {coverage(airspaceExclusionNotice)}
          </p>
        )}
        {settings.airspaces && !airspacesError && (
          <p
            style={{
              margin: "8px 4px 0",
              color: "var(--bc-text-muted)",
              fontSize: "9px",
              lineHeight: 1.25,
            }}
          >
            {t("indicative")}
          </p>
        )}
        </FloatingPanel>
      </div>
    </>
  );
}

const sectionLabelStyle = {
  margin: "0 0 5px",
  color: "var(--bc-text-muted)",
  fontSize: "9px",
  fontWeight: 850,
  letterSpacing: "0.09em",
  textTransform: "uppercase" as const,
};
