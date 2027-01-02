"use client";

import { useUnitPreferences } from "../../contexts/UnitPreferencesContext";
import { useLanguage, languageSelectionEnabled } from "../../contexts/LanguageContext";
import { languages } from "../../lib/i18n/messages";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import NavigationBar from "../../components/NavigationBar";
import styles from "../More.module.css";
export default function SettingsPage() {
  const { common, language } = useLanguage();
  const { flag, name } = languages[language];
  const { timeFormat } = useUnitPreferences();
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
        {languageSelectionEnabled && (
          <Link href="/more/settings/language" className={styles.card}>
            <div>
              <h2>{common("language")}</h2>
              <p lang={language}><span aria-hidden="true">{flag}</span> {name}</p>
            </div>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        )}
        <Link href="/more/settings/time-format" className={styles.card}>
          <div>
            <h2>{common("timeFormat")}</h2>
            <p>{timeFormat === "12h" ? "12 h · AM/PM" : "24 h"}</p>
          </div>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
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
