"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { BadgeCheck, Pencil, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "../../design-system";
import { useFlightCompletionState } from "../../hooks/useFlightCompletionState";
import { usePilotProfile } from "../../hooks/usePilotProfile";
import { calculateBplPrivilegesMaintenance, type QualificationRequirementResult, type QualificationRequirementStatus } from "../../lib/bplQualificationEngine";
import { calculatePilotOfficialTotals } from "../../lib/flightCompletion";
import { calculateMedicalQualification } from "../../lib/medicalTrainingQualificationEngine";
import { formatQualificationDate } from "../../lib/qualificationPresentation";
import type { PilotQualificationsState } from "../../lib/pilotQualifications";
import { createEmptyPilotQualificationsState, loadPilotQualifications, PILOT_QUALIFICATIONS_EVENT } from "../../lib/pilotQualificationsStorage";
import styles from "./Cockpit.module.css";

type CredentialVisualStatus = "valid" | "attention" | "expired" | "unknown";

function localIsoDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function credentialStatus(status: QualificationRequirementStatus): CredentialVisualStatus {
  if (status === "COMPLIANT") return "valid";
  if (status === "UPCOMING" || status === "WARNING") return "attention";
  if (status === "ACTION_REQUIRED") return "expired";
  return "unknown";
}

function statusLabel(status: CredentialVisualStatus, t: ReturnType<typeof useLanguage>["phase"]): string {
  if (status === "valid") return t("validStatus");
  if (status === "attention") return t("warning");
  if (status === "expired") return t("logExpired");
  return t("unspecified");
}

export default function PilotStatusCard() {
  const { phase: t, label: translateLabel } = useLanguage();
  const router = useRouter();
  const profile = usePilotProfile();
  const completion = useFlightCompletionState();
  const [qualifications, setQualifications] = useState<PilotQualificationsState>(() => createEmptyPilotQualificationsState());
  const [open, setOpen] = useState(false);
  const referenceDateIso = localIsoDate();
  const bpl = useMemo(() => calculateBplPrivilegesMaintenance({
    profile: qualifications.profile,
    events: qualifications.events,
    ascensions: completion.officialAscensions,
    referenceDateIso,
    ascensionHistoryComplete: true,
    historyCoverageStartDate: qualifications.profile.historyCoverageStartDate,
    openingBalance: completion.openingBalance,
  }), [completion, qualifications, referenceDateIso]);
  const medical = useMemo(() => calculateMedicalQualification({
    events: qualifications.events,
    legacy: { medicalDueDateIso: null },
    referenceDateIso,
    requiredClass: "LAPL",
  }), [qualifications.events, referenceDateIso]);
  const unknownBpl: QualificationRequirementResult = { status: "UNKNOWN", reason: "Privilèges BPL non renseignés." };
  const rows = [
    { label: t("testFlight"), result: bpl.referenceRequirement?.trainingFlightFiB ?? unknownBpl, medical: false },
    { label: t("medical"), result: medical.overall, medical: true },
  ];
  const credentialRows = rows.map((row) => ({
    ...row,
    visualStatus: credentialStatus(row.result.status),
  }));
  const globalQualificationStatuses = [credentialStatus(bpl.overall.status), credentialStatus(medical.overall.status)];
  const globalStatus = globalQualificationStatuses.some((visualStatus) => visualStatus === "expired")
    ? { label: t("nonCompliant"), visualStatus: "danger" }
    : globalQualificationStatuses.every((visualStatus) => visualStatus === "unknown")
      ? { label: t("unspecified"), visualStatus: "unknown" }
    : globalQualificationStatuses.some((visualStatus) => visualStatus !== "valid")
      ? { label: t("warning"), visualStatus: "attention" }
      : { label: t("readyToFly"), visualStatus: "valid" };
  const totals = useMemo(() => calculatePilotOfficialTotals(completion), [completion]);

  useEffect(() => {
    const refresh = () => setQualifications(loadPilotQualifications());
    const timer = window.setTimeout(refresh, 0);
    window.addEventListener(PILOT_QUALIFICATIONS_EVENT, refresh);
    return () => { window.clearTimeout(timer); window.removeEventListener(PILOT_QUALIFICATIONS_EVENT, refresh); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className={styles.pilotStatusTrigger}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <Card className={`${styles.card} ${styles.summaryCard}`}>
          <h2 className={styles.cardTitle}>
            <BadgeCheck size={15} aria-hidden="true" />
            {t("pilotStatus")}
          </h2>
          <div className={styles.rows}>
            <div className={styles.row}>
              <span className={styles.label}>{t("overallStatus")}</span>
              <strong className={styles.statusValue} data-status={globalStatus.visualStatus}>
                <span className={styles.statusDot} aria-hidden="true" />
                {globalStatus.label}
              </strong>
            </div>
            {credentialRows.map(({ label, visualStatus }) => (
              <div className={styles.row} key={label}>
                <span className={styles.label}>{label}</span>
                <strong
                  className={styles.statusValue}
                  data-status={visualStatus === "expired" ? "danger" : visualStatus}
                >
                  <span className={styles.statusDot} aria-hidden="true" />
                  {statusLabel(visualStatus, t)}
                </strong>
              </div>
            ))}
          </div>
          <span className={styles.cardAction}>{t("viewDetail")}</span>
        </Card>
      </button>

      {open && (
        <section
          className={styles.pilotStatusDetail}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pilot-status-detail-title"
        >
          <header className={styles.pilotStatusDetailHeader}>
            <h2 id="pilot-status-detail-title">{t("pilotStatus")}</h2>
            <button
              type="button"
              className={styles.pilotStatusClose}
              onClick={() => setOpen(false)}
              aria-label={t("closePilotStatus")}
              autoFocus
            >
              <X size={24} aria-hidden="true" />
            </button>
          </header>

          <div className={styles.pilotStatusDetailContent}>
            <article className={styles.pilotStatusBlock}>
              <div className={styles.pilotStatusBlockHeader}>
                <h3>{t("licence")}</h3>
              </div>
              <dl className={styles.pilotStatusFacts}>
                <div><dt>{t("number")}</dt><dd>{profile.licenseNumber || t("unspecified")}</dd></div>
                <div><dt>{t("role")}</dt><dd>{profile.usualFunction ? translateLabel(profile.usualFunction) : t("notEnteredF")}</dd></div>
              </dl>
            </article>

            {rows.map(({ label, result, medical: medicalRow }) => {
              const visualStatus = credentialStatus(result.status);
              return (
                <article className={styles.pilotStatusBlock} key={label}>
                  <div className={styles.pilotStatusBlockHeader}>
                    <h3>{label}</h3>
                    <span className={styles.pilotStatusBadge} data-status={visualStatus}>
                      <span aria-hidden="true" />{statusLabel(visualStatus, t)}
                    </span>
                  </div>
                  <dl className={styles.pilotStatusFacts}>
                    <div><dt>{t("due")}</dt><dd>{translateLabel(formatQualificationDate(result.dueDate))}</dd></div>
                    <div><dt>{t("logStatus")}</dt><dd>{medicalRow && visualStatus === "valid" ? t("validStatus") : statusLabel(visualStatus, t)}</dd></div>
                  </dl>
                </article>
              );
            })}

            <article className={styles.pilotStatusBlock}>
              <div className={styles.pilotStatusBlockHeader}><h3>{t("experience")}</h3></div>
              <dl className={styles.pilotStatusFacts}>
                <div>
                  <dt>{t("flightHours")}</dt>
                  <dd>{totals.officialDurationMinutes === null ? t("notEnteredP") : `${Math.floor(totals.officialDurationMinutes / 60)} h ${totals.remainingMinutes} min`}</dd>
                </div>
                <div><dt>{t("flightCount")}</dt><dd>{totals.ascensions ?? t("unspecified")}</dd></div>
              </dl>
            </article>
          </div>

          <footer className={styles.pilotStatusDetailFooter}>
            <button
              type="button"
              onClick={() => router.push("/more/profile/qualifications")}
            >
              <Pencil size={17} aria-hidden="true" />
              {t("edit")}
            </button>
          </footer>
        </section>
      )}
    </>
  );
}
