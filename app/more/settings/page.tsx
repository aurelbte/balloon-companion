"use client";

import { useLanguage, LanguageSelector } from "../../contexts/LanguageContext";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import NavigationBar from "../../components/NavigationBar";
import styles from "../More.module.css";
export default function SettingsPage() {
  const { common } = useLanguage();
  return (
    <main className={styles.screen}>
      <div className={styles.layout}>
        <Link href="/more" className={styles.back}>
          <ChevronLeft size={18} aria-hidden="true" /> {common("more")}
        </Link>
        <header>
          <p className={styles.eyebrow}>{common("appSettings")}</p>
          <h1 className={styles.title}>{common("settings")}</h1>
        </header>
        <LanguageSelector />
        <Link href="/more/settings/units" className={styles.card}>
          <div>
            <h2>{common("units")}</h2>
            <p>{common("unitsInfo")}</p>
          </div>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </div>
      <NavigationBar activeItem="Plus" />
    </main>
  );
}
