"use client";

import { useEffect, useMemo, useState } from "react";
import type { FavoriteLaunchSite } from "../lib/favoriteLaunchSites";
import { loadTerrainCatalog, type LoadedTerrainCatalog } from "../lib/terrainCatalog";
import { searchTerrains } from "../lib/terrainSearch";
import { searchLocalities } from "../lib/geoNames";

export function useTerrainSearch(query: string, favorites: readonly FavoriteLaunchSite[]) {
  const [catalog, setCatalog] = useState<LoadedTerrainCatalog | null>(null);
  const [failed, setFailed] = useState(false);
  const [geography, setGeography] = useState<{
    query: string;
    result: Awaited<ReturnType<typeof searchLocalities>> | null;
  } | null>(null);
  const enabled = query.trim().length >= 2;

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setFailed(false);
    void loadTerrainCatalog().then(result => {
      if (active) setCatalog(result);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [enabled]);

  const exactCode = catalog?.index.codes.get(query.trim().toLowerCase())
    ?.some(entry => entry.point.icaoCode === query.trim().toUpperCase());
  useEffect(() => {
    if (!enabled || exactCode) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void searchLocalities(query, () => active).then(result => {
        if (active) setGeography({ query, result });
      }).catch(() => { if (active) setGeography({ query, result: null }); });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [enabled, exactCode, query]);

  const geo = !exactCode && geography?.query === query ? geography : null;
  const suggestions = useMemo(() => searchTerrains(query, favorites, catalog?.index, geo?.result?.results),
    [query, favorites, catalog, geo]);
  const catalogMessage = !enabled ? null
    : failed ? "Catalogue indisponible. Vos favoris restent accessibles."
    : !catalog ? "Chargement des aérodromes…"
    : catalog.source === "previous" ? "Dernier catalogue local vérifié."
    : catalog.source === "memory" ? "Catalogue disponible pour cette session seulement." : null;
  const localityMessage = !enabled || exactCode ? null
    : !geo ? "Chargement des localités…"
    : !geo.result || geo.result.incomplete ? "Certaines localités sont indisponibles."
    : geo.result.previous ? "Dernière version vérifiée des localités."
    : geo.result.memory ? "Localités disponibles pour cette session seulement." : null;
  return { suggestions, catalogMessage, localityMessage };
}
