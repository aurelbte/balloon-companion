import { useLanguage } from "../../contexts/LanguageContext";
import { Card } from "../../design-system";
import type { WeeklyActivityData } from "./types";
import styles from "./Cockpit.module.css";

type WeeklyActivityCardProps = {
  data: WeeklyActivityData;
};

export default function WeeklyActivityCard({
  data,
}: WeeklyActivityCardProps) {
  const { phase: t } = useLanguage();
  return (
    <Card className={`${styles.card} ${styles.summaryCard}`}>
      <h2 className={styles.cardTitle}>{t("week")}</h2>
      <p className={styles.summaryLead}>{data.hours}</p>
      <div className={styles.summaryMeta}>
        <div className={styles.summaryMetric}>
          <span>{t("flights")}</span>
          <strong>{data.flights}</strong>
        </div>
        <div className={styles.summaryMetric}>
          <span>{t("hours")}</span>
          <strong>{data.hours}</strong>
        </div>
        <div className={styles.summaryMetric}>
          <span>{t("totalTime")}</span>
          <strong>{data.cumulativeTime}</strong>
        </div>
      </div>
    </Card>
  );
}
