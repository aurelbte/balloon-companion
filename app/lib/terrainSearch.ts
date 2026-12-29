import type { FavoriteLaunchSite } from "./favoriteLaunchSites.ts";
import type { GeocodingResult } from "./trajectory/integration.ts";

export type TerrainResult = {
  kind: "Favori" | "Aérodrome" | "Localité" | "Lieu";
  exact?: boolean;
  point: GeocodingResult;
  locality?: string;
};
type Entry = TerrainResult & { codes: string[]; names: string[]; aliases: string[] };
export type TerrainIndex = { entries: Entry[]; codes: Map<string, Entry[]> };

export function normalizeTerrain(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replaceAll("œ", "oe").replaceAll("æ", "ae").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function normalized(values: string[]): string[] {
  return [...new Set(values.map(normalizeTerrain).filter(Boolean))];
}

const allowedTypes = new Set(["small_airport", "medium_airport", "large_airport", "balloonport"]);
const icao = /^[A-Z]{4}$/;
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

export function indexTerrains(rows: unknown): TerrainIndex {
  if (!Array.isArray(rows) || !rows.length || rows.length > 20000) throw Error("INVALID_TERRAIN_CATALOG");
  const entries: Entry[] = [];
  const codes = new Map<string, Entry[]>();
  const ids = new Set<number>(), identifiers = new Set<string>(), confirmed = new Set<string>();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 15) throw Error("INVALID_TERRAIN_ROW");
    const [id, ident, official, gps, local, iata, type, country, name, city, latitude, longitude, keywords, aliases, sia] = row;
    if (!Number.isSafeInteger(id) || id < 1 || ids.has(id) || identifiers.has(ident) ||
        ![ident, official, gps, local, iata, type, country, name, city, keywords, sia].every(v => typeof v === "string") ||
        !ident.trim() || !name.trim() || !allowedTypes.has(type) || !/^[A-Z]{2}$/.test(country) ||
        !Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
        !Array.isArray(aliases) || !aliases.every(v => typeof v === "string") ||
        (sia && (id !== 28987 || ident !== "LFQO" || sia !== "LFQO" || (official && official !== sia)))) {
      throw Error("INVALID_TERRAIN_ROW");
    }
    const icaoCode = official || sia;
    if (icaoCode && (!icao.test(icaoCode) || confirmed.has(icaoCode))) throw Error("INVALID_TERRAIN_ICAO");
    if (icaoCode) confirmed.add(icaoCode);
    ids.add(id);
    identifiers.add(ident);
    const entry: Entry = {
      kind: "Aérodrome",
      point: { id: "ourairports:" + id, name, latitude, longitude, ...(icaoCode && { icaoCode }) },
      locality: [city, country].filter(Boolean).join(" · "),
      codes: normalized([icaoCode, ident, gps, local, iata]),
      names: normalized([name, city, ...aliases]),
      aliases: normalized(keywords.split(",")),
    };
    entries.push(entry);
    for (const code of entry.codes) {
      const current = codes.get(code);
      if (current) current.push(entry);
      else codes.set(code, [entry]);
    }
  }
  return { entries, codes };
}

function score(entry: Entry, needle: string): number {
  if (entry.codes.includes(needle)) return 0;
  if (entry.names.includes(needle) || entry.aliases.includes(needle)) return 1;
  if (entry.codes.some(code => code.startsWith(needle))) return 2;
  if (entry.names.some(name => name.startsWith(needle))) return 3;
  if (entry.aliases.some(alias => alias.startsWith(needle))) return 4;
  if (entry.names.some(name => name.includes(needle))) return 5;
  return entry.aliases.some(alias => alias.includes(needle)) ? 6 : Infinity;
}

function near(point: GeocodingResult, center: GeocodingResult): boolean {
  const latitude = point.latitude - center.latitude;
  const longitude = (point.longitude - center.longitude) * Math.cos(center.latitude * Math.PI / 180);
  return Math.hypot(latitude, longitude) < 0.45;
}

export function searchTerrains(
  query: string, favorites: readonly FavoriteLaunchSite[], index?: TerrainIndex,
  localities: readonly TerrainResult[] = [],
): TerrainResult[] {
  const needle = normalizeTerrain(query);
  if (!needle) return [];
  const center = localities.find(item => item.exact)?.point;
  const matches: { entry: Entry; rank: number }[] = [];
  const add = (entry: Entry) => {
    let rank = score(entry, needle);
    if (entry.point.icaoCode?.toLowerCase() === needle) rank = -1;
    else if (rank >= 3 && center && entry.kind === "Aérodrome" && near(entry.point, center)) rank -= 0.5;
    if (Number.isFinite(rank)) matches.push({ entry, rank });
  };
  for (const point of favorites) {
    const codes = normalized([point.icaoCode ?? ""]);
    const names = normalized([point.name, point.sourceName ?? ""]);
    add({ kind: "Favori", point, codes, names, aliases: [] });
  }
  if (index && needle.length >= 2) {
    const exact = index.codes.get(needle);
    for (const entry of exact ?? index.entries) add(entry);
  }
  matches.sort((a, b) => a.rank - b.rank ||
    Number(b.entry.kind === "Favori") - Number(a.entry.kind === "Favori") ||
    compare(a.entry.names[0] ?? "", b.entry.names[0] ?? "") ||
    compare(a.entry.point.id, b.entry.point.id));
  const ranked = mergeTerrainResults(matches.map(({ entry }) => entry), []);
  const groups = [
    ranked.filter(item => item.kind === "Favori").slice(0, 8),
    ranked.filter(item => item.kind === "Aérodrome").slice(0, 5),
    localities.slice(0, 3),
  ].filter(group => group.length);
  const first = ranked[0];
  if (first?.kind === "Aérodrome" && first.point.icaoCode?.toLowerCase() === needle) {
    groups.sort((a, b) => Number(b[0] === first) - Number(a[0] === first));
  }
  return groups.flat();
}

export function mergeTerrainResults(local: readonly TerrainResult[], places: readonly GeocodingResult[]): TerrainResult[] {
  const coordinates = new Set<string>(), ids = new Set<string>();
  const results: TerrainResult[] = [];
  for (const item of [...local, ...places.map((point): TerrainResult => ({ kind: "Lieu", point }))]) {
    const { point, kind } = item;
    const position = point.latitude + ":" + point.longitude;
    const id = kind + ":" + point.id;
    if (ids.has(id) || (kind !== "Favori" && kind !== "Localité" && coordinates.has(position))) continue;
    ids.add(id);
    coordinates.add(position);
    results.push({ kind, point, ...(item.locality && { locality: item.locality }) });
  }
  return results;
}
