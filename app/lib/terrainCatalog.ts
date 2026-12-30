import { terrainCatalogManifest } from "./terrainCatalogManifest.ts";
import { indexTerrains, type TerrainIndex } from "./terrainSearch.ts";

export type Snapshot = { sha256: string; bytes: ArrayBuffer };
type Cache = { read(): Promise<Snapshot | undefined>; write(snapshot: Snapshot): Promise<void> };
export type LoadedTerrainCatalog = { index: TerrainIndex; source: "current" | "previous" | "memory" };

function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("balloon-companion-terrain-catalog", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("catalog");
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(Error("TERRAIN_CACHE_BLOCKED"));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("catalog", mode);
        const request = operation(tx.objectStore("catalog"));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export function terrainDiskCache(key: string): Cache {
  return {
    read: () => transaction("readonly", store => store.get(key)),
    write: async snapshot => { await transaction("readwrite", store => store.put(snapshot, key)); },
  };
}

const disk = terrainDiskCache("last-valid");

export async function verifyTerrainSnapshot(snapshot: Snapshot): Promise<unknown> {
  if (!/^[a-f0-9]{64}$/.test(snapshot.sha256) || !(snapshot.bytes instanceof ArrayBuffer) ||
      snapshot.bytes.byteLength > 4 * 1024 * 1024) throw Error("INVALID_TERRAIN_SNAPSHOT");
  const hash = await crypto.subtle.digest("SHA-256", snapshot.bytes);
  const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  if (digest !== snapshot.sha256) throw Error("TERRAIN_HASH_MISMATCH");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(snapshot.bytes));
}

async function verify(snapshot: Snapshot): Promise<TerrainIndex> {
  const rows = await verifyTerrainSnapshot(snapshot);
  if (!Array.isArray(rows)) throw Error("INVALID_TERRAIN_CATALOG");
  const digest = snapshot.sha256;
  if (digest === terrainCatalogManifest.sha256 &&
      (snapshot.bytes.byteLength !== terrainCatalogManifest.bytes || rows.length !== terrainCatalogManifest.count)) {
    throw Error("TERRAIN_CATALOG_INCOMPLETE");
  }
  return indexTerrains(rows);
}

export function createTerrainCatalogLoader(cache: Cache = disk, fetcher: typeof fetch = fetch) {
  let pending: Promise<LoadedTerrainCatalog> | undefined;
  async function load(): Promise<LoadedTerrainCatalog> {
    let previous: TerrainIndex | undefined;
    try {
      const saved = await cache.read();
      if (saved) {
        previous = await verify(saved);
        if (saved.sha256 === terrainCatalogManifest.sha256) return { index: previous, source: "current" };
      }
    } catch { /* Missing or corrupt local storage must not block network recovery. */ }
    try {
      const sha256 = terrainCatalogManifest.sha256;
      const response = await fetcher("/terrains/" + sha256 + ".json", {
        credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw Error("TERRAIN_CATALOG_UNAVAILABLE");
      const snapshot = { sha256, bytes: await response.arrayBuffer() };
      const index = await verify(snapshot);
      try { await cache.write(snapshot); }
      catch { return { index, source: "memory" }; }
      return { index, source: "current" };
    } catch (error) {
      if (previous) return { index: previous, source: "previous" };
      throw error;
    }
  }
  return () => pending ??= load().catch(error => {
    pending = undefined;
    throw error;
  });
}

export const loadTerrainCatalog = createTerrainCatalogLoader();
