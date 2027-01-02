import { useClock } from "../../hooks/useClock";
import { useLanguage } from "../../contexts/LanguageContext";
import type { RecordedFlight } from "../../lib/recordedFlight";
import { getRecordedFlightPresentation } from "../../lib/recordedFlightPresentation";
import { useUnitPreferences } from "../../contexts/UnitPreferencesContext";

export default function RecordedFlightSummaryCard({
  flight,
}: {
  flight: RecordedFlight;
}) {
  const { phase: t, locale } = useLanguage();
  const { clock } = useClock();
  const units = useUnitPreferences();
  const presentation = getRecordedFlightPresentation(flight, locale, units.flightInstruments);
  const rows = [
    [t("flightDate"), presentation.date],
    [t("start"), clock(presentation.startTime)],
    [t("finish"), clock(presentation.endTime)],
    [t("duration"), presentation.duration],
    [t("logDistance"), presentation.distance],
    [t("minAltitude"), presentation.minAltitude],
    [t("logMaxAltitude"), presentation.maxAltitude],
    [t("averageSpeed"), presentation.averageGroundSpeed],
    [t("maxSpeed"), presentation.maxGroundSpeed],
    [t("pointCount"), presentation.pointCount],
  ];
  return (
    <dl
      style={{
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: "1px",
        overflow: "hidden",
        border: "1px solid var(--bc-border)",
        borderRadius: "16px",
        background: "var(--bc-border)",
      }}
    >
      {rows.map(([label, value]) => (
        <div
          key={label}
          style={{
            minHeight: "78px",
            padding: "13px",
            background: "var(--bc-surface)",
          }}
        >
          <dt
            style={{
              color: "var(--bc-text-muted)",
              fontSize: "10px",
              fontWeight: 800,
              textTransform: "uppercase",
              letterSpacing: ".06em",
            }}
          >
            {label}
          </dt>
          <dd
            style={{
              marginTop: "7px",
              color: "var(--bc-text-primary)",
              fontSize: "18px",
              fontWeight: 900,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
