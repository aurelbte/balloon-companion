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
  const { timeFormat, updateUnitPreferences } = useUnitPreferences();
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
        <div className={styles.card}>
          <div className={styles.cardContent}>
            <h2>{common("timeFormat")}</h2>
            <div className="mt-2 flex gap-2" role="group" aria-label={common("timeFormat")}>
              {(["12h", "24h"] as const).map(value => (
                <button key={value} type="button" aria-pressed={timeFormat === value}
                  className="min-h-11 rounded-xl border px-4 font-semibold"
                  style={{ background: timeFormat === value ? "var(--bc-accent)" : "transparent",
                    color: timeFormat === value ? "var(--bc-accent-foreground)" : "inherit" }}
                  onClick={() => updateUnitPreferences({ timeFormat: value })}>
                  {value === "12h" ? "12 h · AM/PM" : "24 h"}
                </button>
              ))}
            </div>
          </div>
        </div>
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
