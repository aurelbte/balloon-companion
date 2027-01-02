"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { Map, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { searchLocalities } from "../../lib/geoNames";
import type { GeocodingResult } from "../../lib/trajectory/integration";
import LaunchPointMapDialog from "../prepare/LaunchPointMapDialog";

type SearchState = {
  query: string;
  matches: Awaited<ReturnType<typeof searchLocalities>> | null;
};

export default function WeatherPlaceSearch({ onSelect, compact = false }: {
  onSelect: (point: GeocodingResult) => void;
  compact?: boolean;
}) {
  const { phase: t } = useLanguage();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchState | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const mapDialog = useRef<HTMLDialogElement>(null);
  const value = query.trim();

  useEffect(() => {
    if (value.length < 2 || mapOpen) return;
    let active = true;
    const timeout = window.setTimeout(() => {
      void searchLocalities(value, () => active).then(matches => {
        if (active) setResult({ query: value, matches });
      }).catch(() => {
        if (active) setResult({ query: value, matches: null });
      });
    }, 350);
    return () => { active = false; window.clearTimeout(timeout); };
  }, [value, mapOpen]);

  useEffect(() => {
    if (!mapOpen) return;
    const dialog = mapDialog.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, [mapOpen]);

  const current = result?.query === value ? result : null;
  const matches = current?.matches;
  const status = value.length < 2 ? t("twoCharacters")
    : !current ? t("searching")
    : !matches ? t("locationSearchFailed")
    : matches.incomplete ? t("missingLocalities")
    : matches.results.length ? t("selectLocation") : t("noLocation");

  return <>
    <label className={compact ? "mt-3 flex min-h-12 items-center gap-2 rounded-xl border border-[var(--bc-border)] px-3" : "block text-xs font-semibold"}>
      {compact ? <Search size={18} aria-hidden="true" className="shrink-0 text-[var(--bc-text-muted)]" /> : t("searchLocation")}
      <input id="weather-favorite-search" type="search" enterKeyHint="search" autoFocus autoCorrect="off" spellCheck={false}
        value={query} onChange={event => {
          if (event.target.value.trim() !== value) setResult(null);
          setQuery(event.target.value);
        }}
        className={compact ? "min-w-0 flex-1 border-0 bg-transparent p-0 text-base outline-none"
          : "mt-1 min-h-11 w-full rounded-xl border border-[var(--bc-border)] bg-transparent px-3 text-base"}
        placeholder={t("weatherSearchHint")} aria-label={t("searchWeather")} />
    </label>
    <p role="status" className="mt-2 text-xs text-[var(--bc-text-muted)]">{status}</p>
    <div className="mt-2 grid gap-1">
      {matches?.results.map(({ point, locality }) => <button key={point.id} type="button" onClick={() => onSelect(point)}
        className="min-h-11 rounded-xl px-2 py-2 text-left text-sm">
        <strong className="block font-semibold">{point.name}</strong>
        <span className="block text-xs text-[var(--bc-text-muted)]">{locality}</span>
      </button>)}
    </div>
    <button type="button" onClick={() => setMapOpen(true)} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--bc-accent)]">
      <Map size={17} aria-hidden="true" /> {t("chooseOnMap")}
    </button>
    {mapOpen && <dialog ref={mapDialog} aria-label={t("chooseWeather")}
      onCancel={event => { event.preventDefault(); setMapOpen(false); }}>
      <LaunchPointMapDialog weatherSelection
        initialPoint={matches?.results[0]?.point ?? { id: "map-center", name: "Lieu météo", latitude: 46, longitude: 3 }}
        title={t("weatherPlace")} instruction={t("selectPoint")}
        onCancel={() => setMapOpen(false)}
        onConfirm={point => {
          setMapOpen(false);
          onSelect({ ...point, id: "precise-" + point.latitude + "-" + point.longitude, name: "Lieu météo" });
        }} />
    </dialog>}
  </>;
}
