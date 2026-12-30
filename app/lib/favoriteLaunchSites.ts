import { writeBusinessValueWithSync } from "./durableSyncIntent.ts";
import type { GeocodingResult } from "./trajectory/integration.ts";
import { getRuntimeDataScope, readScopedBusinessValue, scopedBusinessStorageKey } from "./auth/dataScopeRuntime.ts";
import { enqueueLocalSyncMutation } from "./syncOutbox.ts";

export const FAVORITE_LAUNCH_SITES_STORAGE_KEY = "balloon-companion-favorite-launch-sites-v1";
export const FAVORITE_LAUNCH_SITES_VERSION = 1 as const;
export const FAVORITE_LAUNCH_SITES_EVENT = "balloon-companion:favorite-launch-sites-changed";

export type FavoriteLaunchSite = GeocodingResult & {
  /** Identité interne future ; absente des données historiques et jamais régénérée à la lecture. */
  syncId?: string;
  sourceId?: string;
  icaoCode?: string;
  altitudeAmslM?: number;
  /** Libellé technique d'origine, indépendant du nom personnalisé. */
  sourceName?: string;
  createdAt: string;
  updatedAt: string;
};

export type CloudFavoriteLaunchSite = Readonly<{
  id: string;
  syncId?: string;
  sourceId?: string | null;
  name: string;
  sourceName?: string;
  latitude: number;
  longitude: number;
  icaoCode?: string;
  altitudeAmslM?: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}>;

export const DEFAULT_FAVORITE_LAUNCH_SITES: readonly FavoriteLaunchSite[] = [
  { id: "favorite-lfqo", name: "LFQO", latitude: 50.686341, longitude: 3.079865, icaoCode: "LFQO", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
  { id: "favorite-boeschepe", name: "Boeschepe", latitude: 50.80135, longitude: 2.687643, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
];

function coordinateKey(site: Pick<GeocodingResult, "latitude" | "longitude">): string {
  return `${site.latitude}:${site.longitude}`;
}

function createInternalFavoriteId(): string | undefined {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : undefined;
}

export function sameLaunchSite(
  left: Pick<GeocodingResult, "id" | "latitude" | "longitude"> | null,
  right: Pick<GeocodingResult, "id" | "latitude" | "longitude"> | null,
): boolean {
  // A shared catalogue identity does not imply the same chosen takeoff point.
  return Boolean(left && right && (left.id === right.id || coordinateKey(left) === coordinateKey(right)));
}

/** A catalogue association survives precision edits, independently of the chosen point. */
export function findFavoriteForSite(favorites: readonly FavoriteLaunchSite[], site: GeocodingResult) {
  const catalogue = /^(ourairports|geonames):[0-9]+$/.test(site.id);
  return favorites.find(favorite => sameLaunchSite(favorite, site) ||
    (catalogue && favorite.sourceId === site.id));
}

export function addFavoriteLaunchSite(
  favorites: readonly FavoriteLaunchSite[],
  site: GeocodingResult,
  addedAt = new Date().toISOString(),
  displayName = proposeFavoriteDisplayName(site),
): FavoriteLaunchSite[] {
  if (findFavoriteForSite(favorites, site)) return [...favorites];
  const syncId = createInternalFavoriteId();
  if (!syncId) throw new Error("Secure favorite identity generation is unavailable");
  return [...favorites, {
    ...site,
    id: syncId,
    syncId,
    ...(site.id.trim() ? { sourceId: site.id.trim() } : {}),
    name: displayName.trim() || "Nouveau terrain",
    sourceName: site.name,
    createdAt: addedAt,
    updatedAt: addedAt,
  }];
}

export function addOrReuseFavoriteLaunchSite(
  favorites: readonly FavoriteLaunchSite[],
  site: GeocodingResult,
  addedAt = new Date().toISOString(),
): { favorites: FavoriteLaunchSite[]; selected: FavoriteLaunchSite } {
  const existing = findFavoriteForSite(favorites, site);
  if (existing) return { favorites: [...favorites], selected: existing };
  const next = addFavoriteLaunchSite(favorites, site, addedAt);
  return { favorites: next, selected: next.at(-1)! };
}

export function proposeFavoriteDisplayName(site: GeocodingResult): string {
  const icao = "icaoCode" in site && typeof site.icaoCode === "string"
    ? site.icaoCode.trim().toUpperCase()
    : "";
  if (/^[A-Z]{4}$/.test(icao)) return icao;
  const firstPart = site.name.split(",")[0]?.trim() ?? "";
  return firstPart.slice(0, 40) || "Nouveau terrain";
}

export function renameFavoriteLaunchSite(
  favorites: readonly FavoriteLaunchSite[],
  favoriteId: string,
  displayName: string,
): FavoriteLaunchSite[] {
  const normalizedName = displayName.trim();
  if (!normalizedName) return [...favorites];
  return favorites.map((favorite) =>
    favorite.id === favoriteId ? { ...favorite, name: normalizedName, updatedAt: new Date().toISOString() } : favorite,
  );
}

export function updateFavoriteLaunchSite(
  favorites: readonly FavoriteLaunchSite[],
  favoriteId: string,
  update: { name: string; latitude: number; longitude: number; sourceName?: string; association?: { sourceId: string; icaoCode?: string } },
  updatedAt = new Date().toISOString(),
): { favorites: FavoriteLaunchSite[]; duplicate: FavoriteLaunchSite | null } {
  const existing = favorites.find((favorite) => favorite.id === favoriteId);
  if (!existing) return { favorites: [...favorites], duplicate: null };
  const duplicate = favorites.find((favorite) =>
    favorite.id !== favoriteId && (coordinateKey(favorite) === coordinateKey(update) ||
      (update.association && favorite.sourceId === update.association.sourceId)),
  ) ?? null;
  if (duplicate) return { favorites: [...favorites], duplicate };
  const coordinatesChanged = existing.latitude !== update.latitude || existing.longitude !== update.longitude;
  const associationChanged = update.association && update.association.sourceId !== existing.sourceId;
  return {
    duplicate: null,
    favorites: favorites.map((favorite) => favorite.id === favoriteId ? {
      ...favorite,
      name: update.name.trim() || favorite.name,
      latitude: update.latitude,
      longitude: update.longitude,
      ...(update.sourceName ? { sourceName: update.sourceName } : {}),
      ...(coordinatesChanged && { altitudeAmslM: undefined }),
      ...(coordinatesChanged || associationChanged ? {
        icaoCode: update.association?.icaoCode,
        sourceId: update.association?.sourceId,
      } : {}),
      updatedAt,
    } : favorite),
  };
}

export function removeFavoriteLaunchSite(
  favorites: readonly FavoriteLaunchSite[],
  site: GeocodingResult,
): FavoriteLaunchSite[] {
  const selected = favorites.find(favorite => favorite.id === site.id) ??
    favorites.find(favorite => sameLaunchSite(favorite, site));
  return favorites.filter(favorite => favorite.id !== selected?.id);
}

export function saveFavoriteLaunchSites(favorites: readonly FavoriteLaunchSite[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    const previous = loadFavoriteLaunchSites();
    const changes = [
      ...favorites.filter((favorite) => { const prior = previous.find((item) => item.id === favorite.id); return !prior || JSON.stringify(prior) !== JSON.stringify(favorite); }).map((favorite) => ({ entityType: "favorite-launch-site", entityId: favorite.id, operation: "UPSERT" as const })),
      ...previous.filter((item) => !favorites.some((favorite) => favorite.id === item.id)).map((item) => ({ entityType: "favorite-launch-site", entityId: item.id, operation: "DELETE" as const })),
    ];
    const saved = writeBusinessValueWithSync(window.localStorage, FAVORITE_LAUNCH_SITES_STORAGE_KEY, JSON.stringify({ version: FAVORITE_LAUNCH_SITES_VERSION, favorites }), changes);
    if (!saved) return false;
    for (const favorite of favorites) {
      const prior = previous.find(({ id }) => id === favorite.id);
      if (!prior || JSON.stringify(prior) !== JSON.stringify(favorite)) enqueueLocalSyncMutation("favorite-launch-site", favorite.id);
    }
    for (const removed of previous.filter(({ id }) => !favorites.some((favorite) => favorite.id === id))) {
      enqueueLocalSyncMutation("favorite-launch-site", removed.id, "DELETE");
    }
    window.dispatchEvent(new Event(FAVORITE_LAUNCH_SITES_EVENT));
    return true;
  } catch {
    return false;
  }
}

/** Pull-only hydration primitive. It never calls the outbox or emits its enqueue event. */
export function applyFavoriteLaunchSiteFromCloudWithoutEnqueue(
  scope: `USER:${string}`,
  cloud: CloudFavoriteLaunchSite,
  storage: Storage = window.localStorage,
): boolean {
  if (getRuntimeDataScope() !== scope) return false;
  const key = scopedBusinessStorageKey(scope, FAVORITE_LAUNCH_SITES_STORAGE_KEY);
  let current: FavoriteLaunchSite[] = [];
  try {
    const value = JSON.parse(storage.getItem(key) ?? "null") as { version?: unknown; favorites?: unknown } | null;
    if (value?.version === FAVORITE_LAUNCH_SITES_VERSION && Array.isArray(value.favorites)) current = value.favorites as FavoriteLaunchSite[];
  } catch {}
  const existing = current.find(({ id }) => id === cloud.id);
  // Historical rows have no cloud provenance. Preserve only a known association of the
  // same favorite at the same position, never infer an association from a label.
  const sourceId = cloud.sourceId == null && existing && coordinateKey(existing) === coordinateKey(cloud)
    && existing.icaoCode === cloud.icaoCode && existing.sourceName === cloud.sourceName
    ? existing.sourceId : cloud.sourceId;
  const retained = current.filter(({ id }) => id !== cloud.id);
  const next = cloud.deletedAt ? retained : [...retained, {
    id: cloud.id,
    ...(cloud.syncId ? { syncId: cloud.syncId } : {}),
    ...(sourceId ? { sourceId } : {}),
    name: cloud.name,
    ...(cloud.sourceName ? { sourceName: cloud.sourceName } : {}),
    latitude: cloud.latitude,
    longitude: cloud.longitude,
    ...(cloud.icaoCode ? { icaoCode: cloud.icaoCode } : {}),
    ...(cloud.altitudeAmslM === undefined ? {} : { altitudeAmslM: cloud.altitudeAmslM }),
    createdAt: cloud.createdAt,
    updatedAt: cloud.updatedAt,
  }];
  storage.setItem(key, JSON.stringify({ version: FAVORITE_LAUNCH_SITES_VERSION, favorites: next }));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(FAVORITE_LAUNCH_SITES_EVENT));
  return true;
}

export function loadFavoriteLaunchSites(): FavoriteLaunchSite[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = readScopedBusinessValue(window.localStorage, FAVORITE_LAUNCH_SITES_STORAGE_KEY);
    if (!raw) return [];
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || (value as { version?: unknown }).version !== FAVORITE_LAUNCH_SITES_VERSION || !Array.isArray((value as { favorites?: unknown }).favorites)) return [];
    return (value as { favorites: FavoriteLaunchSite[] }).favorites.filter((site) =>
      typeof site.id === "string" && Boolean(site.id.trim()) && typeof site.name === "string" && Boolean(site.name.trim()) &&
      Number.isFinite(site.latitude) && site.latitude >= -90 && site.latitude <= 90 &&
      Number.isFinite(site.longitude) && site.longitude >= -180 && site.longitude <= 180 &&
      ((typeof site.createdAt === "string" && Number.isFinite(Date.parse(site.createdAt))) ||
        (typeof (site as { addedAt?: unknown }).addedAt === "string" && Number.isFinite(Date.parse((site as unknown as { addedAt: string }).addedAt)))),
    ).reduce<FavoriteLaunchSite[]>((unique, site) => {
      const legacyAddedAt = (site as unknown as { addedAt?: string }).addedAt;
      const createdAt = typeof site.createdAt === "string" ? site.createdAt : legacyAddedAt ?? new Date().toISOString();
      const migrated = {
        ...site,
        sourceName: typeof site.sourceName === "string" && site.sourceName.trim()
          ? site.sourceName
          : site.name,
      };
      if (unique.some((current) => current.id === migrated.id)) return unique;
      return [...unique, {
        ...migrated,
        id: site.id,
        createdAt,
        updatedAt: typeof site.updatedAt === "string" ? site.updatedAt : createdAt,
      }];
    }, []);
  } catch {
    return [];
  }
}
