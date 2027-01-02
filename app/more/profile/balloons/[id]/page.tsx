"use client";
import { useMassPresentation } from "../../../../hooks/useMassPresentation";
import { useLanguage } from "../../../../contexts/LanguageContext";
import { catalogModelDisplayName, balloonUiDisplayName as balloonDisplayName } from "../../../../lib/balloonCatalog";

import { ChevronLeft, ChevronRight, MoreHorizontal, Pencil, Scale, ShieldCheck, Tag } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import BalloonDocumentsCard from "../../../../components/balloons/BalloonDocumentsCard";
import { useBalloonRegistry } from "../../../../hooks/useBalloons";
import { balloonDocumentStorage } from "../../../../lib/balloonDocumentStorage";
import { balloonMinimumLandingMass } from "../../../../lib/balloonMinimumLandingMass";
import { calculateBalloonEmptyWeight } from "../../../../lib/balloons";
import { deleteBalloon } from "../../../../lib/balloonStorage";
import styles from "../../../More.module.css";

export default function BalloonDetailPage() {
  const { phase: t, label: translate, locale } = useLanguage();
  const { mass, massUnit } = useMassPresentation();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const registry = useBalloonRegistry();
  const balloon = registry.balloons.find((item) => item.id === decodeURIComponent(id));

  if (!balloon) return <main className={styles.screen}><div className={styles.layout}><Link href="/more/profile/balloons" className={styles.back}><ChevronLeft size={18} /> {t("myBalloons")}</Link><p className={styles.subtitle}>{t("missingBalloonDot")}</p></div></main>;

  const editHref = `/more/profile/balloons/${encodeURIComponent(balloon.id)}/edit`;
  const total = calculateBalloonEmptyWeight(balloon);
  const minimumLandingMass = balloonMinimumLandingMass(balloon);
  const cylinders = balloon.weights.fullCylinders.length;

  const removeBalloon = async () => {
    if (!window.confirm(t("removeBalloon", { name: balloonDisplayName(balloon) }))) return;
    try {
      const documentCount = await balloonDocumentStorage.countByBalloonId(balloon.id);
      if (documentCount > 0 && !window.confirm(t(documentCount > 1 ? "removeDocsOther" : "removeDocsOne", { count: documentCount }))) return;
      if (documentCount > 0) await balloonDocumentStorage.deleteByBalloonId(balloon.id);
      if (await deleteBalloon(balloon.id)) {
        const targeted = new URLSearchParams(window.location.search).get("cloudSyncTest") === "targeted";
        router.push(`/more/profile/balloons${targeted ? "?cloudSyncTest=targeted" : ""}`);
      }
      else window.alert(t("deleteQueue"));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : t("deleteIncomplete"));
    }
  };

  return <main className={`${styles.screen} ${styles.balloonDetailScreen}`}><div className={`${styles.layout} ${styles.balloonDetailLayout}`}>
    <Link href="/more/profile/balloons" className={styles.back}><ChevronLeft size={18} /> {t("myBalloons")}</Link>
    <header className={styles.balloonDetailHeader}>
      <div><h1 className={styles.balloonRegistration}>{balloon.registration}</h1><p>{balloon.manufacturer} {catalogModelDisplayName(balloon.manufacturer, balloon.model)}</p>{registry.activeBalloonId === balloon.id && <span className={styles.activeBalloonBadge}>{t("activeBalloon")}</span>}</div>
      <details className={styles.balloonOverflowMenu}><summary aria-label={t("extraActions")}><MoreHorizontal size={20} /></summary><div><button type="button" onClick={() => void removeBalloon()}>{t("deleteBalloon")}</button></div></details>
    </header>

    <section className={styles.balloonSummaryGrid} aria-label={t("balloonSummary")}>
      <Link href={editHref} className={styles.balloonSummaryCard}><Tag size={18} /><span><strong>{t("identity")}</strong><b>{balloon.manufacturer} {catalogModelDisplayName(balloon.manufacturer, balloon.model)}</b><small>{balloon.volumeM3.toLocaleString(locale)} m³</small></span><ChevronRight size={16} /></Link>
      <Link href={editHref} className={styles.balloonSummaryCard}><Scale size={18} /><span><strong>{t("equippedMass")}</strong><b>{total === null ? "— " + massUnit : mass(total)}</b><small>{t(cylinders > 1 ? "cylinderOther" : "cylinderOne", { count: cylinders })}</small></span><ChevronRight size={16} /></Link>
      <Link href={editHref} className={styles.balloonSummaryCard}><ShieldCheck size={18} /><span><strong>{t("limits")}</strong><b>{balloon.applicableMtowKg === undefined ? "MTOM —" : "MTOM " + mass(balloon.applicableMtowKg)}</b><small>MTOM {balloon.configurationLimitsConfirmed ? t("confirmedMass") : t("toConfirm")}</small><b>MLM {minimumLandingMass.valueKg === null ? "—" : mass(minimumLandingMass.valueKg)}</b><small>{translate(minimumLandingMass.notice)}</small></span><ChevronRight size={16} /></Link>
      <BalloonDocumentsCard balloonId={balloon.id} />
    </section>

    <Link className={styles.balloonModifyAction} href={editHref}><Pencil size={17} /> {t("editBalloon")}</Link>
  </div></main>;
}
