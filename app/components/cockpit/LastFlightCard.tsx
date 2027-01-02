"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import Link from "next/link";
import { Route } from "lucide-react";
import { Card } from "../../design-system";
import type { LastFlightData } from "./types";
import styles from "./Cockpit.module.css";

type LastFlightCardProps = {
  data: LastFlightData | null;
  href: string;
};

export default function LastFlightCard({ data, href }: LastFlightCardProps) {
  const { phase: t } = useLanguage();
  if (!data) {
    return (
      <Link className={styles.cardLink} href={href} aria-label={t("showJournal")}>
        <Card className={`${styles.card} ${styles.summaryCard}`}>
          <h2 className={styles.cardTitle}>
            <Route size={15} aria-hidden="true" />
            {t("lastFlight")}
          </h2>
          <div className={styles.emptyFlight}>
            <strong>{t("emptyLog")}</strong>
            <span>{t("nextFlight")}</span>
          </div>
          <span className={styles.cardAction}>{t("viewLogbook")}</span>
        </Card>
      </Link>
    );
  }

  return (
    <Link
      className={styles.cardLink}
      href={href}
      aria-label={t("openLastFlight", { date: data.date })}
    >
      <Card className={`${styles.card} ${styles.summaryCard}`}>
        <h2 className={styles.cardTitle}>
          <Route size={15} aria-hidden="true" />
          {t("lastFlight")}
        </h2>
        <div className={styles.lastFlightDetails}>
          <div>
            <span>{t("flightDate")}</span>
            <strong>{data.date}</strong>
          </div>
          <div>
            <span>{t("duration")}</span>
            <strong>{data.duration}</strong>
          </div>
          <div>
            <span>{t("route")}</span>
            <strong>
              {data.departure} → {data.arrival}
            </strong>
          </div>
        </div>
        <span className={styles.cardAction}>{t("viewLogbook")}</span>
      </Card>
    </Link>
  );
}
