"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import NavigationBar from "../../../components/NavigationBar";
import { LanguageChoices, languageSelectionEnabled, useLanguage } from "../../../contexts/LanguageContext";
import styles from "../../More.module.css";

export default function LanguagePage() {
  const { common } = useLanguage();
  if (!languageSelectionEnabled) notFound();

  return (
    <main className={styles.screen}>
      <div className={styles.layout}>
        <Link href="/more/settings" className={styles.back}>
          <ChevronLeft size={18} aria-hidden="true" /> {common("settings")}
        </Link>
        <header>
          <p className={styles.eyebrow}>{common("appSettings")}</p>
          <h1 className={styles.title}>{common("language")}</h1>
        </header>
        <LanguageChoices />
      </div>
      <NavigationBar activeItem="Plus" />
    </main>
  );
}
