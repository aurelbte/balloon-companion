"use client";

import { Check, ChevronDown } from "lucide-react";
import styles from "../more/More.module.css";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createFormats, languages, translator, type Language } from "../lib/i18n/messages.ts";
import { presentRoute, presentLabel, presentCoverage, presentAltitude, presentLoad, presentFreshness, presentRetrieval, presentTrack } from "../lib/i18n/phasePresentation.ts";
import { createPreferences, detectLanguage } from "../lib/i18n/preferences.ts";

export const languageSelectionEnabled = process.env.NEXT_PUBLIC_BC_I18N === "1" &&
  (process.env.NEXT_PUBLIC_BC_VERCEL_ENV === "production" || process.env.NEXT_PUBLIC_BC_VERCEL_ENV === "preview");

function messages(language: Language) {
  return {
    language,
    common: translator(language, "common"),
    auth: translator(language, "auth"),
    more: translator(language, "more"),
    phase: translator(language, "phase"),
    locale: language === "fr" ? "fr-FR" : language,
    presentRoute: (value: string) => presentRoute(value, language),
    label: (value: string) => presentLabel(value, language),
    coverage: (value: string) => presentCoverage(value, language),
    altitude: (value: string) => presentAltitude(value, language),
    loadCopy: (value: string) => presentLoad(value, language),
    bulletin: (value: string) => presentFreshness(value, language),
    retrieval: (value: string) => presentRetrieval(value, language),
    trackLabel: (value: string) => presentTrack(value, language),
    formats: createFormats(language),
  };
}

type LanguageState = ReturnType<typeof messages> & {
  select: (language: Language) => void;
  register: (id: string) => void;
};
const LanguageContext = createContext<LanguageState>({ ...messages("fr"), select() {}, register() {} });

export function useLanguage() {
  return useContext(LanguageContext);
}

export function LanguageProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  const [preferences] = useState(createPreferences);
  const [choice, setChoice] = useState<{ id: string | null; language: Language; manual?: boolean }>({
    id: null, language: "fr",
  });
  const language = languageSelectionEnabled && choice.id === userId ? choice.language : "fr";
  useEffect(() => {
    if (!languageSelectionEnabled || (userId && choice.id === userId)) return;
    if (!userId && !choice.id && choice.manual) return;
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      if (userId) {
        const explicit = !choice.id && choice.manual ? choice.language : undefined;
        setChoice({ id: userId, language: preferences.resolve(userId, explicit) });
      } else {
        const detected = detectLanguage(navigator.language);
        if (choice.id || detected !== choice.language) setChoice({ id: null, language: detected });
      }
    });
    return () => { current = false; };
  }, [userId, preferences, choice]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const value = useMemo<LanguageState>(() => ({
    ...messages(language),
    select(next) {
      if (!languageSelectionEnabled) return;
      if (userId) preferences.save(userId, next);
      setChoice({ id: userId, language: next, manual: true });
    },
    register(id) {
      if (languageSelectionEnabled && id) preferences.resolve(id, language);
    },
  }), [language, preferences, userId]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function LanguageChoices() {
  const { language, select, common } = useLanguage();
  if (!languageSelectionEnabled) return null;
  return (
    <div role="group" aria-label={common("language")}>
      {(Object.keys(languages) as Language[]).map(id => {
        const { flag, name, country } = languages[id];
        const selected = id === language;
        return (
          <button key={id} type="button" className={`${styles.card} ${styles.languageChoice}`}
            aria-pressed={selected} onClick={() => select(id)}>
            <span aria-hidden="true" className={styles.languageFlag}>{flag}</span>
            <span className={styles.cardContent} lang={id}>
              <span className={styles.languageName}>{name}</span>
              <span className={styles.languageCountry}>{country}</span>
            </span>
            {selected && <Check size={20} aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

// Keep the authentication form mounted while the pilot changes language.
export function LanguageSelector() {
  const { language, common } = useLanguage();
  if (!languageSelectionEnabled) return null;
  const { flag, name } = languages[language];
  return (
    <details className={styles.languageSelector}>
      <summary className={styles.languageSummary}>
        <span className="sr-only">{common("language")}</span>
        <span aria-hidden="true">{flag}</span>
        <span lang={language}>{name}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <LanguageChoices />
    </details>
  );
}
