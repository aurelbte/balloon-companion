"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import Link from "next/link";
import { useState } from "react";
import { useFlightCompletionState } from "../../hooks/useFlightCompletionState";
import styles from "./Cockpit.module.css";

export default function CockpitExperiencePrompt() {
  const { phase: t } = useLanguage();
  const state = useFlightCompletionState();
  const [deferred, setDeferred] = useState(() =>
    typeof window !== "undefined" &&
    window.sessionStorage.getItem("balloon-companion-experience-deferred") === "1"
  );
  if (state.openingBalance.confirmed || deferred) return null;
  return (
    <aside className={styles.experiencePrompt}>
      <div><strong>{t("priorExperience")}</strong><p>{t("experiencePrompt")}</p></div>
      <Link href="/more/profile/experience">{t("complete")}</Link>
      <button type="button" onClick={() => { window.sessionStorage.setItem("balloon-companion-experience-deferred", "1"); setDeferred(true); }}>{t("later")}</button>
    </aside>
  );
}
