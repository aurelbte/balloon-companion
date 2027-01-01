"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBalloonAuth } from "../../contexts/AuthContext";
import styles from "./LocalDataMigrationDialog.module.css";

export default function LocalDataMigrationDialog() {
  const { auth: t, formats } = useLanguage();
  const auth = useBalloonAuth();
  const pathname = usePathname();
  const migration = auth.pendingLocalDataMigration;
  const collisions = auth.localDataMigrationCollisions;
  const visible = auth.state === "SIGNED_IN" && migration?.state === "PENDING_LOCAL_DATA_MIGRATION";
  const actionRequired = pathname !== "/more/cloud-sync" && auth.localDataImportNotice && (auth.localDataImportReviewPending || collisions.length > 0 || auth.localDataImportState === "IMPORT_BLOCKED" || auth.localDataImportState === "SOURCE_CHANGED");

  useEffect(() => {
    if (!visible) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [visible]);

  if (!visible) return actionRequired ? <aside className={styles.notice} role="status" title={auth.localDataImportNotice ?? undefined}><span>{t("review")}</span><Link href="/more/cloud-sync">{t("details")}</Link></aside> : null;
  if (!migration) return null;
  const summary = migration.legacyDataSummary;

  return (
    <div className={styles.backdrop}>
      <section className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="local-data-title">
        <div className={styles.handle} aria-hidden="true" />
        <h2 id="local-data-title">{t("found")}</h2>
        <p>{t("link")}</p>
        <ul className={styles.summary}>
          <li><strong>{summary.flights}</strong> {t(formats.one(summary.flights) ? "flightsOne" : "flightsOther")}</li>
          <li><strong>{summary.journalEntries}</strong> {t(formats.one(summary.journalEntries) ? "journalOne" : "journalOther")}</li>
          <li><strong>{summary.balloons}</strong> {t(formats.one(summary.balloons) ? "balloonsOne" : "balloonsOther")}</li>
          <li><strong>{summary.documents}</strong> {t(formats.one(summary.documents) ? "docsOne" : "docsOther")}</li>
          {summary.otherBusinessStorages > 0 && <li>{t("other")}</li>}
        </ul>
        <div className={styles.actions}>
          <button type="button" autoFocus onClick={() => auth.decideLocalDataMigration("MIGRATION_APPROVED")}>{t("attach")}</button>
          <button type="button" onClick={() => auth.decideLocalDataMigration("MIGRATION_DEFERRED")}>{t("skip")}</button>
          <button type="button" onClick={() => auth.decideLocalDataMigration("MIGRATION_DEFERRED")}>{t("later")}</button>
        </div>
      </section>
    </div>
  );
}
