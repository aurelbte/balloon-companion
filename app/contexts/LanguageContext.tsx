"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createFormats, languages, translator, type Language } from "../lib/i18n/messages.ts";
import { createPreferences, detectLanguage } from "../lib/i18n/preferences.ts";

const enabled = process.env.NEXT_PUBLIC_BC_I18N === "1" && process.env.NEXT_PUBLIC_BC_VERCEL_ENV === "preview";

function messages(language: Language) {
  return {
    language,
    common: translator(language, "common"),
    auth: translator(language, "auth"),
    more: translator(language, "more"),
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
  const language = enabled && choice.id === userId ? choice.language : "fr";
  useEffect(() => {
    if (!enabled || (userId && choice.id === userId)) return;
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
      if (!enabled) return;
      if (userId) preferences.save(userId, next);
      setChoice({ id: userId, language: next, manual: true });
    },
    register(id) {
      if (enabled && id) preferences.resolve(id, language);
    },
  }), [language, preferences, userId]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function LanguageSelector() {
  const { language, select, common } = useLanguage();
  if (!enabled) return null;
  return <label className="flex items-center justify-between gap-3 py-3">
    <span>{common("language")}</span>
    <select className="min-h-11 rounded-xl border bg-transparent px-3 text-base" value={language}
      onChange={event => select(event.target.value as Language)}>
      <option lang="fr" value="fr">{languages.fr}</option>
      <option lang="en-GB" value="en-GB">{languages["en-GB"]}</option>
    </select>
  </label>;
}
