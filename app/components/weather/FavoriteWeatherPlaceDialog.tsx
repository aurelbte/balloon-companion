"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import WeatherPlaceSearch from "./WeatherPlaceSearch";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GeocodingResult } from "../../lib/trajectory/integration";

export default function FavoriteWeatherPlaceDialog({ onCancel, onSelect }: { onCancel: () => void; onSelect: (place: GeocodingResult) => void }) {
  const { phase: t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedPlace, setSelectedPlace] = useState<GeocodingResult | null>(null);
  const [displayName, setDisplayName] = useState("");

  useEffect(() => { const dialog = dialogRef.current; if (!dialog) return; dialog.showModal(); return () => { if (dialog.open) dialog.close(); }; }, []);
  return <dialog ref={dialogRef} className="m-auto max-h-[calc(100dvh-24px)] w-[min(92vw,430px)] overflow-y-auto rounded-[24px] border border-[var(--bc-border)] bg-[var(--bc-background-elevated)] p-4 text-[var(--bc-text-primary)] shadow-[var(--bc-shadow-high)] backdrop:bg-[rgb(3_10_19_/_78%)]" aria-labelledby="favorite-weather-place-title" onCancel={(event) => { event.preventDefault(); onCancel(); }}>
    <div className="flex items-center justify-between"><h2 id="favorite-weather-place-title" className="text-lg font-semibold">{t("addWeather")}</h2><button type="button" onClick={onCancel} className="grid min-h-11 min-w-11 place-items-center" aria-label={t("close")}><X size={20} /></button></div>
    <WeatherPlaceSearch compact onSelect={place => {
      setSelectedPlace(place);
      setDisplayName(place.name);
    }} />
    {selectedPlace && <form className="mt-3 border-t border-[var(--bc-border)] pt-3" onSubmit={(event) => { event.preventDefault(); if (displayName.trim()) onSelect({ ...selectedPlace, name: displayName.trim() }); }}><label className="text-xs font-semibold" htmlFor="favorite-weather-name">{t("favouriteName")}</label><input id="favorite-weather-name" autoFocus required maxLength={60} value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-[var(--bc-border)] bg-transparent px-3" /><button type="submit" className="mt-3 min-h-11 w-full rounded-full bg-[var(--bc-accent)] font-semibold text-[var(--bc-accent-foreground)]">{t("save")}</button></form>}
    <div style={{ paddingBottom: "max(0px, env(safe-area-inset-bottom))" }} />
  </dialog>;
}
