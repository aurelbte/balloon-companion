"use client";

import { useEffect, useRef, type RefObject } from "react";
import { observeFlightAirspaceDialog } from "./airspaceDialogPosition";
import styles from "./AirspaceDetails.module.css";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  normalizeOpenAipAltitudeLimit,
  airspaceVerticalNotice,
} from "../../lib/airspaceAltitude";
import type {
  AirspaceGeoJsonProperties,
  OpenAipAltitudeLimit,
} from "../../lib/openaip";
import type { AirspaceFrequencyPresentation } from "../../lib/operationalFrequency";

interface AirspaceDetailsProps {
  airspace: AirspaceGeoJsonProperties;
  currentIndex: number;
  totalCount: number;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
  contextLabel?: "ESPACE ACTUEL" | "ESPACE CONSULTÉ";
  frequencies: AirspaceFrequencyPresentation[];
  cockpitViewport?: RefObject<HTMLDivElement | null>;
}

function formatAltitudeLimit(limit: OpenAipAltitudeLimit | null): string {
  return normalizeOpenAipAltitudeLimit(limit).displayLabel;
}

export default function AirspaceDetails({
  airspace,
  currentIndex,
  totalCount,
  onPrevious,
  onNext,
  onClose,
  contextLabel = "ESPACE CONSULTÉ",
  frequencies,
  cockpitViewport,
}: AirspaceDetailsProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const hasMultipleAirspaces = totalCount > 1;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const stop = cockpitViewport?.current && observeFlightAirspaceDialog(dialog, cockpitViewport.current);
    if (cockpitViewport && !stop) return;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      stop?.();
    };
  }, [cockpitViewport]);

  return (
    <dialog
      ref={dialogRef}
      aria-label="Informations sur l’espace aérien"
      className={styles.card}
      data-cockpit={cockpitViewport ? true : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <button type="button" onClick={onClose} aria-label="Fermer la fiche" className={styles.close}>
        <X size={20} />
      </button>
      <div className={styles.body} key={currentIndex} tabIndex={0} role="region" aria-label="Détails de la zone">
        <div>
          <p
            style={{
              margin: "0 0 4px",
              color: "var(--bc-text-muted)",
              fontSize: "9px",
              fontWeight: 800,
              letterSpacing: "0.08em",
            }}
          >
            {contextLabel}
          </p>
          <h2
            style={{
              margin: 0,
              fontSize: "17px",
              lineHeight: 1.2,
              fontWeight: 800,
              overflowWrap: "anywhere",
            }}
          >
            {airspace.name}
          </h2>
          <p
            style={{
              margin: "5px 0 0",
              color: "#c4b5fd",
              fontSize: "13px",
              fontWeight: 750,
            }}
          >
            {airspace.typeLabel} · Classe {airspace.icaoClassLabel}
          </p>
        </div>
        <p role="status" style={{ fontSize: "11px", margin: "10px 0" }}>{airspaceVerticalNotice(airspace.lowerLimit, airspace.upperLimit)}</p>
        <dl
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "10px 14px",
            margin: "12px 0 0",
          }}
        >
          <div>
            <dt style={{ color: "var(--bc-text-muted)", fontSize: "10px" }}>
              PLANCHER
            </dt>
            <dd style={{ margin: "2px 0 0", fontSize: "14px", fontWeight: 750 }}>
              {formatAltitudeLimit(airspace.lowerLimit)}
            </dd>
          </div>
          <div>
            <dt style={{ color: "var(--bc-text-muted)", fontSize: "10px" }}>
              PLAFOND
            </dt>
            <dd style={{ margin: "2px 0 0", fontSize: "14px", fontWeight: 750 }}>
              {formatAltitudeLimit(airspace.upperLimit)}
            </dd>
          </div>
          {frequencies.map((frequency, index) => (
            <div
              key={`${frequency.value}-${frequency.name ?? index}`}
              style={{
                gridColumn: "1 / -1",
                padding: frequency.isOperational ? "8px 9px" : 0,
                borderRadius: "9px",
                background: frequency.isOperational
                  ? "rgba(96, 165, 250, 0.12)"
                  : "transparent",
              }}
            >
              {frequency.name && (
                <dt
                  style={{
                    color: frequency.isOperational
                      ? "#bfdbfe"
                      : "var(--bc-text-primary)",
                    fontSize: "13px",
                    fontWeight: 800,
                  }}
                >
                  {frequency.name}
                </dt>
              )}
              <dd
                style={{
                  margin: frequency.name ? "2px 0 0" : 0,
                  fontSize: "18px",
                  lineHeight: 1,
                  fontWeight: 850,
                }}
              >
                {frequency.value}
              </dd>
            </div>
          ))}
          <div style={{ gridColumn: "1 / -1" }}>
            <dt style={{ color: "var(--bc-text-muted)", fontSize: "10px" }}>
              PAYS
            </dt>
            <dd style={{ margin: "2px 0 0", fontSize: "13px" }}>
              {airspace.country ?? "—"}
            </dd>
          </div>
          {airspace.remarks && (
            <div style={{ gridColumn: "1 / -1" }}>
              <dt style={{ color: "var(--bc-text-muted)", fontSize: "10px" }}>
                REMARQUES
              </dt>
              <dd
                style={{
                  margin: "2px 0 0",
                  fontSize: "12px",
                  lineHeight: 1.35,
                  whiteSpace: "pre-wrap",
                  overflowWrap: "anywhere",
                }}
              >
                {airspace.remarks}
              </dd>
            </div>
          )}
        </dl>
        <p className={styles.notice}>
          Données indicatives — vérifier l’AIP et les NOTAM officiels.
        </p>
      </div>

      {hasMultipleAirspaces && (
        <div className={styles.navigation}>
          <button
            type="button"
            onClick={onPrevious}
            aria-label="Espace aérien précédent"
            className={styles.navigationButton}
          >
            <ChevronLeft size={20} />
          </button>
          <span style={{ color: "var(--bc-color-text-secondary)", fontSize: "12px", fontWeight: 750, fontVariantNumeric: "tabular-nums" }}>
            {currentIndex + 1} / {totalCount}
          </span>
          <button
            type="button"
            onClick={onNext}
            aria-label="Espace aérien suivant"
            className={styles.navigationButton}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}
    </dialog>
  );
}
