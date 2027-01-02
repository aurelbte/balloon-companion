import { useMassPresentation } from "../hooks/useMassPresentation";
import { useLanguage } from "../contexts/LanguageContext";
import type { FlightDossierOperations } from "../lib/flightDossierOperations";

export default function FlightDossierOperationsSummary({ data }: { data: FlightDossierOperations }) {
  const { phase: t, label, altitude } = useLanguage();
  const { mass, loadCopy, massText } = useMassPresentation();
  const load = data.load;
  return <details>
    <summary>{t("flightPack")}</summary>
    <p>{t("flightLoad")} · {load.status === "UNAVAILABLE" ? t("unavailable") : load.calculationStatus === "CANDIDATE_PILOT_VALIDATION" ? t("candidate") : load.calculationStatus === "OFFICIAL_VALIDATED" ? t("validated") : load.calculationStatus === "PENDING_VERIFICATION" ? t("pendingVerification") : t("unavailable")}</p>
    <p>{t("plannedMass")} {load.plannedMassKg === null ? t("lowerUnavailable") : mass(load.plannedMassKg)} · {t("limitLabel")} {load.applicableLimitKg === null ? t("lowerUnavailable") : mass(load.applicableLimitKg)} · {t("marginLabel")} {load.signedMarginKg === null ? t("lowerUnavailable") : massText(load.signedMarginKg)}</p>
    {load.message && <p>{loadCopy(load.message)}</p>}
    <p>{t("curve")} {load.curve.status === "SOURCE_DATA_AVAILABLE" ? t("sourcePoints") : t("lowerUnavailable")}.</p>
    {data.airspaces.notices.map((notice) => <p key={notice}>{label(notice)}</p>)}
    {data.airspaces.uncertain.map((item) => <section key={item.airspace.airspaceCompositeKey || item.airspace.airspaceId}>
      <strong>{item.airspace.name} · {t("class")} {item.airspace.icaoClassLabel}</strong>
      <p>{altitude(item.floor.displayLabel)} → {altitude(item.ceiling.displayLabel)}</p>
      <p>{item.spatialStatus === "INTERSECTS_3D" ? t("trackIntersection") : t("uncertainIntersection")} · {t("unknownActivity")}</p>
      {item.passages.map((passage, index) => <p key={index}>{passage.entryAt ?? t("unknownTime")} → {passage.exitAt ?? t("unknownTime")}{passage.reasons.length > 0 && " · " + t("checkReference")}</p>)}
      <p>{item.frequencies.values.length ? item.frequencies.values.map((frequency) => [frequency.name, frequency.value].filter(Boolean).join(" · ")).join(" ; ") : t("frequencyUnavailable")}</p>
      <p>{label(item.frequencies.notice)}</p>
      <p>{label(item.activity.notice)}</p>
    </section>)}
  </details>;
}
