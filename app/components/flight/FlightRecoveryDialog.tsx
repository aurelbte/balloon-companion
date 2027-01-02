"use client";

import { useClock } from "../../hooks/useClock";
import { useLanguage } from "../../contexts/LanguageContext";
import type { RecordedFlight } from "../../lib/recordedFlight";

interface FlightRecoveryDialogProps {
  flight: RecordedFlight;
  busy: boolean;
  onResume: () => void;
  onComplete: () => void;
  onIgnore: () => void;
}

export default function FlightRecoveryDialog({
  flight,
  busy,
  onResume,
  onComplete,
  onIgnore,
}: FlightRecoveryDialogProps) {
  const { phase: t, locale } = useLanguage();
  const { clock } = useClock();
  const startTime = new Date(flight.startedAt).toLocaleTimeString(locale, {
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
  });
  const buttonStyle = {
    minHeight: "50px",
    borderRadius: "13px",
    border: "1px solid var(--bc-border)",
    fontWeight: 850,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="flight-recovery-title"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        display: "grid",
        placeItems: "center",
        padding: "20px",
        background: "rgba(2, 8, 18, 0.78)",
      }}
    >
      <section
        style={{
          width: "min(100%, 390px)",
          padding: "22px",
          borderRadius: "20px",
          background: "var(--bc-background-elevated)",
          border: "1px solid var(--bc-border-strong)",
          boxShadow: "0 22px 60px rgba(0,0,0,.48)",
        }}
      >
        <p
          style={{
            color: "var(--bc-warning)",
            fontSize: "12px",
            fontWeight: 900,
            letterSpacing: ".09em",
          }}
        >
          {t("interrupted")}
        </p>
        <h2
          id="flight-recovery-title"
          style={{ marginTop: "8px", fontSize: "22px", fontWeight: 900 }}
        >
          {t("unfinished")}
        </h2>
        <p
          style={{
            marginTop: "10px",
            color: "var(--bc-text-secondary)",
            fontSize: "14px",
          }}
        >
          {t(flight.points.length === 1 ? "recoveryOne" : "recoveryOther", { time: clock(startTime), count: flight.points.length })}
        </p>
        <div style={{ display: "grid", gap: "10px", marginTop: "20px" }}>
          <button
            disabled={busy || flight.status === "COMPLETED"}
            onClick={onResume}
            style={{
              ...buttonStyle,
              border: "none",
              background: "var(--bc-accent)",
              color: "var(--bc-accent-foreground)",
            }}
          >
            {t("resume")}
          </button>
          <button
            disabled={busy}
            onClick={onComplete}
            style={{
              ...buttonStyle,
              background: "var(--bc-surface)",
              color: "var(--bc-text-primary)",
            }}
          >
            {t("finishSave")}
          </button>
          <button
            disabled={busy}
            onClick={onIgnore}
            style={{
              ...buttonStyle,
              background: "transparent",
              color: "var(--bc-danger)",
            }}
          >
            {t("ignore")}
          </button>
        </div>
      </section>
    </div>
  );
}
