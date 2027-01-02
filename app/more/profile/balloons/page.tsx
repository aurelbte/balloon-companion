"use client";
import { useLanguage } from "../../../contexts/LanguageContext";
import { useState } from "react";
import { catalogModelDisplayName } from "../../../lib/balloonCatalog";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { duplicateBalloonRegistrationKeys } from "../../../lib/balloons";
import { setActiveBalloon } from "../../../lib/balloonStorage";
import Link from "next/link";
import { useBalloonRegistry } from "../../../hooks/useBalloons";
import styles from "../../More.module.css";

export default function BalloonsPage() {
  const { phase: t, label: translate } = useLanguage();
  const registry = useBalloonRegistry();
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const activate = (id: string) => {
    try {
      setActiveBalloon(id);
      setFeedback({ error: false, message: "Ballon actif mis à jour." });
    } catch {
      setFeedback({ error: true, message: "Impossible d'enregistrer le ballon actif. Réessayez." });
    }
  };
  return <main className={styles.screen}><div className={styles.layout}>
    <Link href="/more" className={styles.back}><ChevronLeft size={18} /> {t("plus")}</Link>
    <header><p className={styles.eyebrow}>{t("myBalloons")}</p><h1 className={styles.title}>{t("myBalloons")}</h1><p className={styles.subtitle}>{t("usedBalloons")}</p></header>
    {feedback && <p role={feedback.error ? "alert" : "status"}>{translate(feedback.message)}</p>}
    {duplicateBalloonRegistrationKeys(registry.balloons).length > 0 && <p role="alert">{t("duplicateBalloonList")}</p>}
    {registry.balloons.length === 0 && <p className={styles.documentEmpty}>{t("logNoBalloon")}</p>}
    <div className={styles.balloonList}>{registry.balloons.map((balloon) => <div key={balloon.id} className={styles.balloonListItem}>
      <Link className={styles.balloonCard} href={`/more/profile/balloons/${encodeURIComponent(balloon.id)}`}><span><strong>{balloon.registration}</strong><small>{balloon.manufacturer} {catalogModelDisplayName(balloon.manufacturer, balloon.model)}</small><small>{t(balloon.category === "Libre à gaz" ? "gasType" : "hotAirType")}</small></span><ChevronRight size={19} /></Link>
      <div className={styles.balloonCardAction}>
        {registry.activeBalloonId === balloon.id
          ? <p className={styles.activeBalloonStatus}><span aria-hidden="true">✓</span> {t("activeBalloon")}</p>
          : <button type="button" className={styles.setActiveBalloon} aria-label={t("makeActive", { registration: balloon.registration })} onClick={() => activate(balloon.id)}>{t("setActive")}</button>}
      </div>
    </div>)}</div>
    <Link className={styles.addBalloon} href="/more/profile/balloons/new"><Plus size={18} /> {t("addBalloon")}</Link>
  </div></main>;
}
