"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import Link from "next/link";
import { useFlightCompletionState } from "../../hooks/useFlightCompletionState";
import { formatOfficialDuration } from "../../lib/ascensionMockData";
import styles from "../../journal/Journal.module.css";
import { useUnitPreferences } from "../../contexts/UnitPreferencesContext";
import { formatFlightAltitude } from "../../lib/unitPreferences";
import { roundJournalAltitudeMeters } from "../../lib/flightCompletion";
import {
  officialAscensionFlightNatureLabel,
  officialAscensionMovementLabels,
  officialAscensionOriginLabel,
  officialAscensionRegulatoryRoleLabel,
  qualificationPersonLabel,
} from "../../lib/officialAscensionPresentation";

export default function CompletionAscensionDetail({ ascensionId }: { ascensionId: string }) {
  const { phase: t, label } = useLanguage();
  const units = useUnitPreferences();
  const state = useFlightCompletionState();
  const ascension = state.officialAscensions.find(
    ({ id }) => id === ascensionId,
  );

  if (!ascension) {
    return <p className={styles.emptyState}>{t("notConfirmed")}</p>;
  }

  const movements = officialAscensionMovementLabels(ascension);
  const instructor = qualificationPersonLabel(ascension.instructor);
  const examiner = qualificationPersonLabel(ascension.examiner);
  const fields: ReadonlyArray<readonly [string, string]> = [
    [t("flightDate"), ascension.date],
    [t("balloonType"), `${ascension.balloonModel} · ${label(ascension.category)}`],
    [t("manufacturer"), ascension.balloonManufacturer || "—"],
    [t("registration"), ascension.registration],
    [t("launchPlace"), ascension.departure],
    [t("landingPlace"), ascension.arrival],
    [t("role"), label(officialAscensionRegulatoryRoleLabel(ascension))],
    ...(ascension.regulatoryRole === "PIC" && ascension.supervisedByFiB === true ? [[t("supervision"), t("supervised")] as const] : []),
    [t("nightFlight"), ascension.nightFlight ? t("yes") : t("no")],
    [t("altitudeReached"), ascension.maximumAltitudeM === null ? "—" : formatFlightAltitude(roundJournalAltitudeMeters(ascension.maximumAltitudeM)!, units.flightInstruments.altitudeUnit)],
    [t("loggedTime"), formatOfficialDuration(ascension.officialDurationMinutes)],
    [t("flightType"), label(officialAscensionFlightNatureLabel(ascension))],
    [t("takeoffs"), movements.takeoffs],
    [t("landings"), movements.landings],
    ...(instructor ? [[ascension.regulatoryRole === "PIC" && ascension.supervisedByFiB === true ? t("requiredRole") : t("instructor"), instructor] as const] : []),
    ...(examiner ? [[t("examiner"), examiner] as const] : []),
    [t("origin"), label(officialAscensionOriginLabel(ascension.source))],
  ];

  return (
    <>
      <header className={styles.detailHeader}>
        <p className={styles.eyebrow}>{t("ascent")}</p>
        <div className={styles.ascensionDetailTitleRow}>
          <h1 className={styles.routeTitle}>{ascension.departure} → {ascension.arrival}</h1>
          <Link className={styles.ascensionEditLink} href={`/journal/ascension/${ascension.id}/edit`}>{t("edit")}</Link>
        </div>
      </header>
      <section className={styles.ascensionDetailGrid} aria-label={t("officialInfo")}>
        {fields.map(([label, value]) => (
          <article key={label} className={styles.ascensionDetailCard}>
            <p>{label}</p><strong>{value}</strong>
          </article>
        ))}
      </section>
      <article className={styles.ascensionObservation}>
        <p>{t("observations")}</p><strong>{ascension.observations || "—"}</strong>
      </article>
    </>
  );
}
