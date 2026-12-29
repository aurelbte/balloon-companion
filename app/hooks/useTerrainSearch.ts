"use client";

import { TERRAIN_LOCAL_PREVIEW } from "../lib/terrainLocalPreview.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FavoriteLaunchSite } from "../lib/favoriteLaunchSites";
import type { GeocodingResult } from "../lib/trajectory/integration";
import { loadTerrainCatalog, type LoadedTerrainCatalog } from "../lib/terrainCatalog";
import { mergeTerrainResults, searchTerrains } from "../lib/terrainSearch";
import { searchLocalities } from "../lib/geoNames";
import { createPlaceSearch } from "../lib/terrainGeocoding";

export function useTerrainSearch(query: string, favorites: readonly FavoriteLaunchSite[]) {
  const [catalog, setCatalog] = useState<LoadedTerrainCatalog | null>(null);
  const [failed, setFailed] = useState(false);
  const [geography, setGeography] = useState<{
    query: string;
    result: Awaited<ReturnType<typeof searchLocalities>> | null;
  } | null>(null);
  const [places, setPlaces] = useState<{ query: string; results: GeocodingResult[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [remote] = useState(() => createPlaceSearch());
  const sequence = useRef(0);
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

  useEffect(() => {
    sequence.current++;
    remote.cancel();
    setPlaces(null);
    setSearching(false);
    setMessage(null);
    return () => { sequence.current++; remote.cancel(); };
  }, [query, remote]);

  async function searchPlace() {
    if (TERRAIN_LOCAL_PREVIEW) return;
    const current = ++sequence.current;
    setSearching(true);
    setMessage(null);
    try {
      const results = await remote.search(query);
      if (sequence.current !== current) return;
      setPlaces({ query, results });
      if (!results.length) setMessage("Aucun autre lieu trouvé.");
    } catch (error) {
      if (sequence.current !== current) return;
      setMessage(error instanceof Error && error.message === "RATE_LIMITED"
        ? "Patientez avant une nouvelle recherche de lieu."
        : "Recherche de lieu indisponible. Les résultats locaux restent accessibles.");
    } finally {
      if (sequence.current === current) setSearching(false);
    }
  }

  const geo = !exactCode && geography?.query === query ? geography : null;
  const local = useMemo(() => searchTerrains(query, favorites, catalog?.index, geo?.result?.results),
    [query, favorites, catalog, geo]);
  const suggestions = useMemo(() => mergeTerrainResults(local, places?.query === query ? places.results : []), [local, places, query]);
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
  return { suggestions, searching, message, catalogMessage, localityMessage, searchPlace };
}
