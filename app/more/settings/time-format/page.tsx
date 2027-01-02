"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useUnitPreferences } from "../../../contexts/UnitPreferencesContext";
import NavigationBar from "../../../components/NavigationBar";
import { useLanguage } from "../../../contexts/LanguageContext";
import styles from "../../More.module.css";

export default function TimeFormatPage() {
  const { common } = useLanguage();
  const { timeFormat, updateUnitPreferences } = useUnitPreferences();

  return (
    <main className={styles.screen}>
      <div className={styles.layout}>
        <Link href="/more/settings" className={styles.back}>
          <ChevronLeft size={18} aria-hidden="true" /> {common("settings")}
        </Link>
        <header>
          <p className={styles.eyebrow}>{common("appSettings")}</p>
          <h1 className={styles.title}>{common("timeFormat")}</h1>
        </header>
        <div role="group" aria-label={common("timeFormat")}>
          {(["24h", "12h"] as const).map(value => (
            <button key={value} type="button" className={styles.card}
              aria-pressed={timeFormat === value}
              onClick={() => updateUnitPreferences({ timeFormat: value })}>
              <span>{value === "12h" ? "12 h · AM/PM" : "24 h"}</span>
              {timeFormat === value && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      </div>
      <NavigationBar activeItem="Plus" />
    </main>
  );
}
