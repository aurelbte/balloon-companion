import { ruralFallbacks } from "./geoNamesProximity.ts";
import { geoNamesBounds } from "./geoNamesBounds.ts";
import { geoNamesFiles } from "./geoNamesManifest.ts";
import { terrainDiskCache, verifyTerrainSnapshot, type Snapshot } from "./terrainCatalog.ts";
import { normalizeTerrain, type TerrainResult } from "./terrainSearch.ts";

type Name = [number, string, string, string, number, string[]];
type Coordinates = [number, string, number, number];
type Part = { rows: Name[] | Coordinates[]; source: "current" | "previous" | "memory" };
type Storage = ReturnType<typeof terrainDiskCache>;

export function namePartition(normalized: string) {
  const [a, b] = normalized;
  if (!b) throw Error("GEONAMES_PREFIX_TOO_SHORT");
  return "n" + ((a.codePointAt(0)! * 31 + b.codePointAt(0)!) % 64);
}

async function parsePart(key: string, snapshot: Snapshot): Promise<Part> {
  const [sha, size, count] = geoNamesFiles[key];
  const data = await verifyTerrainSnapshot(snapshot);
  const current = snapshot.sha256 === sha;
  if (!Array.isArray(data) || data.length !== 2 || data[0] !== key || !Array.isArray(data[1]) ||
      !data[1].length || (current && (snapshot.bytes.byteLength !== size || data[1].length !== count))) {
    throw Error("INVALID_GEONAMES_PART");
  }
  const ids = new Set<number>();
  for (const row of data[1]) {
    if (!Array.isArray(row) || !Number.isSafeInteger(row[0]) || row[0] <= 0 || ids.has(row[0]) ||
        typeof row[1] !== "string" || !row[1].trim()) throw Error("INVALID_GEONAMES_ID");
    ids.add(row[0]);
    if (key.startsWith("n")) {
      if (row.length !== 6 || !Object.hasOwn(geoNamesFiles, row[2]) || !/^[A-Z]{2}/.test(row[2]) ||
          typeof row[3] !== "string" || !Number.isSafeInteger(row[4]) || row[4] < 0 ||
          !Array.isArray(row[5]) || !row[5].length || !row[5].every((v: unknown) =>
            typeof v === "string" && namePartition(v) === key)) {
        throw Error("INVALID_GEONAMES_NAME");
      }
    } else if (row.length !== 4 || !Number.isFinite(row[2]) || Math.abs(row[2]) > 90 ||
        !Number.isFinite(row[3]) || Math.abs(row[3]) > 180) throw Error("INVALID_GEONAMES_COORDINATES");
  }
  return { rows: data[1], source: current ? "current" : "previous" };
}

export function createLocalitySearch(storage: (key: string) => Storage = terrainDiskCache, fetcher: typeof fetch = fetch) {
  // Retain one name partition and three regional files across searches.
  const recent = new Map<string, Part>();
  const pending = new Map<string, Promise<Part>>();
  let queue = Promise.resolve();

  async function load(key: string): Promise<Part> {
    const disk = storage("geonames:" + key);
    let previous: Part | undefined;
    try {
      const saved = await disk.read();
      if (saved) {
        previous = await parsePart(key, saved);
        if (previous.source === "current") return previous;
      }
    } catch { /* An unavailable or corrupt local record can be recovered from the static file. */ }
    try {
      const [sha256, size] = geoNamesFiles[key];
      const response = await fetcher("/terrains/geonames/" + sha256 + ".json", {
        credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw Error("GEONAMES_UNAVAILABLE");
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== size) throw Error("GEONAMES_SIZE_MISMATCH");
      const snapshot = { sha256, bytes };
      const part = await parsePart(key, snapshot);
      try { await disk.write(snapshot); }
      catch { part.source = "memory"; }
      return part;
    } catch (error) {
      if (previous) return previous;
      throw error;
    }
  }

  function part(key: string): Promise<Part> {
    const cached = recent.get(key);
    if (cached) {
      recent.delete(key);
      recent.set(key, cached);
      return Promise.resolve(cached);
    }
    const existing = pending.get(key);
    if (existing) return existing;
    const task = queue.then(() => load(key)).then(result => {
      const names = key.startsWith("n");
      const sameKind = [...recent.keys()].filter(k => k.startsWith("n") === names);
      if (sameKind.length >= (names ? 1 : 3)) recent.delete(sameKind[0]);
      if (result.source !== "previous") recent.set(key, result);
      return result;
    }).finally(() => pending.delete(key));
    pending.set(key, task);
    queue = task.then(() => undefined, () => undefined);
    return task;
  }

  async function search(query: string, active = () => true) {
    const needle = normalizeTerrain(query);
    const results: TerrainResult[] = [];
    let incomplete = false;
    let previous = false;
    let memory = false;
    if (Array.from(needle).length < 2 || !active()) return { results, incomplete, previous, memory };
    const index = await part(namePartition(needle));
    if (!active()) return { results, incomplete, previous, memory };
    previous = index.source === "previous";
    memory = index.source === "memory";
    const matches = (index.rows as Name[]).filter(row => row[5].some(term => term.startsWith(needle)));
    matches.sort((a, b) => Number(b[5].includes(needle)) - Number(a[5].includes(needle)) ||
      b[4] - a[4] || a[0] - b[0]);
    for (const [id, name, area, label, , terms] of matches.slice(0, 3)) {
      if (!active()) break;
      try {
        const region = await part(area);
        if (!active()) break;
        const row = (region.rows as Coordinates[]).find(item => item[0] === id && item[1] === name);
        if (!row) throw Error("GEONAMES_ID_MISMATCH");
        previous ||= region.source === "previous";
        memory ||= region.source === "memory";
        results.push({
          kind: "Localité",
          point: { id: "geonames:" + id, name, latitude: row[2], longitude: row[3] },
          locality: [label, area.slice(0, 2)].filter(Boolean).join(" · "),
          exact: terms.includes(needle),
        });
      } catch { incomplete = true; }
    }
    return { results, incomplete, previous, memory };
  }

  async function nearest(point: { latitude: number; longitude: number }, active = () => true) {
    const { latitude, longitude } = point;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return;
    const radius = 5000;
    const latMargin = radius / 110000;
    const lonMargin = latMargin / Math.cos((Math.abs(latitude) + latMargin) * Math.PI / 180);
    let distance = Infinity;
    let name: string | undefined;
    for (const [area, [south, west, north, east]] of Object.entries(geoNamesBounds)) {
      if (!active()) return;
      if (latitude < south - latMargin || latitude > north + latMargin ||
          longitude < west - lonMargin || longitude > east + lonMargin) continue;
      const region = await part(area);
      if (region.source === "previous") throw Error("GEONAMES_STALE_REGION");
      for (const [id, label, lat, lon] of region.rows as Coordinates[]) {
        const dy = (lat - latitude) * Math.PI / 360;
        const dx = (lon - longitude) * Math.PI / 360;
        const h = Math.sin(dy) ** 2 + Math.cos(latitude * Math.PI / 180) * Math.cos(lat * Math.PI / 180) * Math.sin(dx) ** 2;
        const meters = 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
        if (meters >= radius) continue;
        // Prefer a town or village over a minor locality at comparable distance.
        const score = meters + (ruralFallbacks.has(id) ? 250 : 0);
        if (score < distance) { distance = score; name = label; }
      }
    }
    return name;
  }

  return Object.assign(search, { nearest });
}

export const searchLocalities = createLocalitySearch();
