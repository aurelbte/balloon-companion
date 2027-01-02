"use client";

import { useLanguage } from "../contexts/LanguageContext";
import { useEffect, useState } from "react";
import {MapLayerInformation} from "./MapLayerInformation";
import type { PreparationPowerLineState } from "../lib/preparationPowerLines";
import { preparationPowerLineStatusLabel } from "../lib/tiledPowerLineStatus";

export const POWER_LINE_WARNING_MS = 8000;
export function powerLineWarningKey(state: PreparationPowerLineState | null): string {
  if (!state || (state.covered && !state.offline) || (state.loading && !state.offline)) return "";
  const errors = [...new Set(state.tileDiagnostics?.filter(t => !["AVAILABLE", "EMPTY", "OUTSIDE_COVERAGE", "LOADING", "NOT_LOADED"].includes(t.status)).map(t => t.status))].sort();
  return [state.offline ? "OFFLINE" : "UNCOVERED", ...errors].join(":");
}

/** Short notification only; the information control always retains the complete current diagnostic. */
export function PowerLineWarning({ enabled, state }: { enabled: boolean; state: PreparationPowerLineState | null }) {
  const { phase: t } = useLanguage();
  const key = enabled ? powerLineWarningKey(state) : "";
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    setDismissed(null);
    if (!key) return;
    const timer = window.setTimeout(() => setDismissed(key), POWER_LINE_WARNING_MS);
    return () => window.clearTimeout(timer);
  }, [key]);
  if (!key || dismissed === key) return null;
  return <p role="status" className="m-0 rounded border border-amber-400/50 bg-amber-50/95 px-2 py-1 text-[11px] text-amber-950">
    {t("powerWarning")}
  </p>;
}

export function PowerLineInformation({state,above=false}:{state:PreparationPowerLineState|null;above?:boolean}){
  const { phase: t, coverage } = useLanguage();
 const warning=Boolean(powerLineWarningKey(state));
 return <MapLayerInformation label={warning?t("powerInfoWarning"):t("powerInfo")} title={t("powerTitle")} above={above} warning={warning}>
  <p className="m-0">{state?coverage(preparationPowerLineStatusLabel(state)):t("unverified")}</p>
  <p className="mb-0 mt-2">{t("powerNotice")}</p>
 </MapLayerInformation>;
}
