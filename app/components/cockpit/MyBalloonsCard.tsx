"use client";
import { useLanguage } from "../../contexts/LanguageContext";
import { catalogModelDisplayName } from "../../lib/balloonCatalog";

import Link from "next/link";
import { Balloon as BalloonIcon } from "lucide-react";
import { Card } from "../../design-system";
import { useActiveBalloon } from "../../hooks/useBalloons";
import styles from "./Cockpit.module.css";

type MyBalloonsCardProps = { href: string };

export default function MyBalloonsCard({
  href,
}: MyBalloonsCardProps) {
  const { phase: t } = useLanguage();
  const primary = useActiveBalloon();

  if (!primary) {
    return (
      <Card className={`${styles.card} ${styles.summaryCard}`}>
        <h2 className={styles.cardTitle}>
          <BalloonIcon size={15} aria-hidden="true" />
          {t("myBalloons")}
        </h2>
        <p className={styles.unavailableCard}>{t("unavailableInfo")}</p>
      </Card>
    );
  }

  return (
    <Link
      className={styles.cardLink}
      href={href}
      aria-label={t("openMyBalloons", { registration: primary.registration })}
    >
      <Card className={`${styles.card} ${styles.summaryCard}`}>
        <h2 className={styles.cardTitle}>
          <BalloonIcon size={15} aria-hidden="true" />
          {t("myBalloons")}
        </h2>
        <div className={styles.activeBalloon}>
          <strong>{primary.registration}</strong>
          <span>{primary.manufacturer} {catalogModelDisplayName(primary.manufacturer, primary.model)}</span>
        </div>
        <span className={styles.cardAction}>{t("viewBalloons")}</span>
      </Card>
    </Link>
  );
}
