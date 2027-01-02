"use client";
import { useLanguage } from "../../../../contexts/LanguageContext";
import { useState } from "react";
import { DuplicateBalloonRegistrationError } from "../../../../lib/balloons";
import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import BalloonForm from "../../../../components/balloons/BalloonForm";
import { addBalloon, NEW_BALLOON_RETURN_KEY, NEW_BALLOON_SELECTION_KEY } from "../../../../lib/balloonStorage";
import styles from "../../../More.module.css";
export default function NewBalloonPage() {
  const { phase: t } = useLanguage(); const router = useRouter(); const [submissionError, setSubmissionError] = useState<string | null>(null); const destination = () => window.sessionStorage.getItem(NEW_BALLOON_RETURN_KEY) || "/more/profile/balloons"; const finish = (selectedId?: string) => { const target = destination(); const targeted = new URLSearchParams(window.location.search).get("cloudSyncTest") === "targeted"; window.sessionStorage.removeItem(NEW_BALLOON_RETURN_KEY); if (selectedId) window.sessionStorage.setItem(NEW_BALLOON_SELECTION_KEY, selectedId); router.push(`${target}${targeted ? `${target.includes("?") ? "&" : "?"}cloudSyncTest=targeted` : ""}`); }; return <main className={styles.screen}><div className={styles.layout}><button type="button" className={styles.back} onClick={() => finish()}><ChevronLeft size={18} aria-hidden="true" /> {t("myBalloons")}</button><header><p className={styles.eyebrow}>{t("pilotDetails")}</p><h1 className={styles.title}>{t("addBalloon")}</h1><p className={styles.subtitle}>{t("savedInfo")}</p></header><BalloonForm submissionError={submissionError} submitLabel={t("saveBalloon")} onCancel={() => finish()} onSubmit={async (input) => { setSubmissionError(null); let balloon; try { balloon = await addBalloon(input); } catch (error) { if (error instanceof DuplicateBalloonRegistrationError) setSubmissionError(error.message); else setSubmissionError("Impossible d’enregistrer le ballon. Réessayez."); return; } if (balloon) finish(balloon.id); else window.alert(t("balloonQueue")); }} /></div></main>; }
