"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import NavigationBar from "../../components/NavigationBar";
import styles from "../More.module.css";
export default function PilotProfilePage() {
  const { phase: t } = useLanguage(); return <main className={styles.screen}><div className={styles.layout}><Link href="/more" className={styles.back}><ChevronLeft size={18} aria-hidden="true" /> {t("plus")}</Link><header><p className={styles.eyebrow}>{t("pilotDetails")}</p><h1 className={styles.title}>{t("pilotDetails")}</h1><p className={styles.subtitle}>{t("personalReg")}</p></header><Link href="/more/profile/experience" className={styles.card}><span><h2>{t("myDetails")}</h2><p>{t("identityExp")}</p></span><ChevronRight size={18} aria-hidden="true" /></Link><Link href="/more/profile/qualifications" className={styles.card}><span><h2>{t("qualificationTitle")}</h2><p>{t("bplDetails")}</p></span><ChevronRight size={18} aria-hidden="true" /></Link></div><NavigationBar activeItem="Plus" /></main>; }
