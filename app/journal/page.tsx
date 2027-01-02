"use client";

import { useLanguage } from "../contexts/LanguageContext";
import NavigationBar from "../components/NavigationBar";
import JournalHub from "../components/journal/JournalHub";
import styles from "./Journal.module.css";

export default function JournalPage() {
  const { phase: t } = useLanguage();
  return (
    <main className={styles.screen}>
      <div className={styles.layout}>
        <header>
          <p className={styles.eyebrow}>{t("logbook")}</p>
          <h1 className={styles.title}>{t("logbook")}</h1>
          <p className={styles.subtitle}>{t("journalDescription")}</p>
        </header>

        <JournalHub />
      </div>
      <NavigationBar activeItem="Journal" />
    </main>
  );
}
