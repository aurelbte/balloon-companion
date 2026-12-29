import { communeSamples } from "./communePrototypeManifest.ts";
import { verifyTerrainSnapshot, type Snapshot } from "./terrainCatalog.ts";

type Zone = keyof typeof communeSamples;
export type Fix = { latitude: number; longitude: number; accuracy: number };
type Ring = number[];
type Municipality = [string, string, Ring[][]];
type Bounds = readonly [number, number, number, number];
type Sample = { zone: Zone; bounds: Bounds; rows: Municipality[] };
type Cache = { read(key: Zone): Promise<Snapshot | undefined>; write(key: Zone, snapshot: Snapshot): Promise<void> };
export type Identification =
  | { status: "identified"; code: string; name: string; zone: Zone; boundaryMeters: number }
  | { status: "unknown"; reason: "invalid-fix" | "outside" | "boundary" | "overlap" | "gap" | "unavailable" };

const SCALE = 1_000_000;
const METERS_PER_DEGREE = 111_195;
// Prototype safety buffers, not certified source accuracy.
const margin: Record<Zone, number> = { fr5: 5, fr50: 50, be: 10, "ma-topo": 30 };

function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("balloon-companion-commune-prototype", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("samples");
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(Error("COMMUNE_CACHE_BLOCKED"));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("samples", mode);
        const request = action(tx.objectStore("samples"));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally { db.close(); }
    };
  });
}

const disk: Cache = {
  read: key => transaction("readonly", store => store.get(key)),
  write: async (key, snapshot) => { await transaction("readwrite", store => store.put(snapshot, key)); },
};

function validRing(ring: unknown): ring is Ring {
  return Array.isArray(ring) && ring.length >= 8 && ring.length % 2 === 0 &&
    ring[0] === ring.at(-2) && ring[1] === ring.at(-1) &&
    ring.every((v, i) => Number.isSafeInteger(v) && Math.abs(v) <= (i % 2 ? 90 : 180) * SCALE);
}

async function parseSample(zone: Zone, snapshot: Snapshot): Promise<Sample> {
  const spec = communeSamples[zone];
  if (snapshot.sha256 !== spec.sha256 || snapshot.bytes.byteLength !== spec.bytes) {
    throw Error("COMMUNE_MANIFEST_MISMATCH");
  }
  const value = await verifyTerrainSnapshot(snapshot);
  if (!Array.isArray(value) || value.length !== 2 || value[0] !== zone || !Array.isArray(value[1]) ||
      value[1].length !== spec.count) {
    throw Error("INVALID_COMMUNE_SAMPLE");
  }
  const ids = new Set<string>();
  for (const row of value[1]) {
    if (!Array.isArray(row) || row.length !== 3 || typeof row[0] !== "string" || !row[0].trim() ||
        ids.has(row[0]) || typeof row[1] !== "string" || !row[1].trim() ||
        !Array.isArray(row[2]) || !row[2].length ||
        !row[2].every(poly => Array.isArray(poly) && poly.length && poly.every(validRing))) {
      throw Error("INVALID_COMMUNE_GEOMETRY");
    }
    ids.add(row[0]);
  }
  return { zone, bounds: spec.bounds, rows: value[1] };
}

function insideBounds(fix: Fix, [west, south, east, north]: Bounds) {
  return fix.longitude >= west && fix.longitude <= east && fix.latitude >= south && fix.latitude <= north;
}

// A local metric projection is sufficient for these small samples. The horizontal
// ray uses the original coordinates and the segment distance includes hole edges.
function inspectRing(ring: Ring, x: number, y: number, scaleX: number) {
  let inside = false;
  let nearest = Infinity;
  for (let i = 2; i < ring.length; i += 2) {
    const ax = (ring[i - 2] - x) * scaleX;
    const ay = ring[i - 1] - y;
    const bx = (ring[i] - x) * scaleX;
    const by = ring[i + 1] - y;
    if ((ay > 0) !== (by > 0) && ax - ay * (bx - ax) / (by - ay) > 0) inside = !inside;
    const dx = bx - ax, dy = by - ay;
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length)) : 0;
    nearest = Math.min(nearest, (ax + dx * t) ** 2 + (ay + dy * t) ** 2);
  }
  return { inside, distance: Math.sqrt(nearest) * METERS_PER_DEGREE / SCALE };
}

function validFix(fix: Fix) {
  return [fix.latitude, fix.longitude, fix.accuracy].every(Number.isFinite) && fix.accuracy >= 0 &&
    Math.abs(fix.latitude) <= 90 && Math.abs(fix.longitude) <= 180;
}

export function identifyInSample(sample: Sample, fix: Fix): Identification {
  if (!validFix(fix)) return { status: "unknown", reason: "invalid-fix" };
  if (!insideBounds(fix, sample.bounds)) return { status: "unknown", reason: "outside" };
  const x = fix.longitude * SCALE, y = fix.latitude * SCALE;
  const scaleX = Math.cos(fix.latitude * Math.PI / 180);
  const [west, south, east, north] = sample.bounds;
  const edge = METERS_PER_DEGREE * Math.min((fix.longitude - west) * scaleX, (east - fix.longitude) * scaleX,
    fix.latitude - south, north - fix.latitude);
  const tolerance = fix.accuracy + margin[sample.zone] + 0.1;
  if (edge <= tolerance) return { status: "unknown", reason: "boundary" };
  let match: Municipality | undefined;
  let nearest = Infinity;
  for (const row of sample.rows) {
    let contains = false;
    for (const poly of row[2]) {
      let interior = true;
      for (let i = 0; i < poly.length; i++) {
        const ring = inspectRing(poly[i], x, y, scaleX);
        nearest = Math.min(nearest, ring.distance);
        if (i === 0 ? !ring.inside : ring.inside) interior = false;
      }
      contains ||= interior;
    }
    if (contains) {
      if (match) return { status: "unknown", reason: "overlap" };
      match = row;
    }
  }
  if (nearest <= tolerance) return { status: "unknown", reason: "boundary" };
  if (!match) return { status: "unknown", reason: "gap" };
  return { status: "identified", code: match[0], name: match[1], zone: sample.zone,
    boundaryMeters: nearest };
}

export type CommuneMetrics = {
  source: "none" | "memory" | "indexeddb" | "network" | "pending";
  persisted: boolean;
  bytes: number;
  loadMs: number;
  searchMs: number;
};

export function createCommuneLookup(cache: Cache = disk, fetcher: typeof fetch = fetch) {
  type Loaded = { sample: Sample; persisted: boolean; source: "indexeddb" | "network" };
  const pending = new Map<Zone, Promise<Loaded>>();
  const recent = new Map<Zone, Loaded>();
  async function load(zone: Zone, metrics?: CommuneMetrics): Promise<Loaded> {
    try {
      const saved = await cache.read(zone);
      if (saved) return { sample: await parseSample(zone, saved), persisted: true, source: "indexeddb" };
    } catch { /* Corrupt or unavailable storage must not block recovery. */ }
    const spec = communeSamples[zone];
    if (metrics) metrics.source = "network";
    const response = await fetcher("/communes-prototype/" + zone + "/" + spec.sha256 + ".json", {
      credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error("COMMUNE_UNAVAILABLE");
    const bytes = await response.arrayBuffer();
    if (metrics) metrics.bytes = bytes.byteLength;
    if (bytes.byteLength !== spec.bytes) throw Error("COMMUNE_SIZE_MISMATCH");
    const sample = await parseSample(zone, { sha256: spec.sha256, bytes });
    let persisted = true;
    try { await cache.write(zone, { sha256: spec.sha256, bytes }); } catch { persisted = false; }
    return { sample, persisted, source: "network" };
  }
  return async function lookup(fix: Fix, france: "fr5" | "fr50" = "fr5", metrics?: CommuneMetrics): Promise<Identification> {
    if (!validFix(fix)) return { status: "unknown", reason: "invalid-fix" };
    const zone = ([france, "be", "ma-topo"] as const).find(id => insideBounds(fix, communeSamples[id].bounds));
    if (!zone) return { status: "unknown", reason: "outside" };
    const start = performance.now();
    try {
      let loaded = recent.get(zone);
      if (metrics) metrics.source = loaded ? "memory" : "pending";
      if (!loaded) {
        let task = pending.get(zone);
        if (!task) {
          if (metrics) metrics.source = "network";
          task = load(zone, metrics).finally(() => pending.delete(zone));
          pending.set(zone, task);
        }
        loaded = await task;
        if (metrics && metrics.source !== "pending") metrics.source = loaded.source;
      }
      recent.delete(zone);
      recent.set(zone, loaded);
      if (recent.size > 2) recent.delete(recent.keys().next().value!);
      const ready = performance.now();
      if (metrics) {
        metrics.loadMs = ready - start;
        metrics.persisted = loaded.persisted;
      }
      const result = identifyInSample(loaded.sample, fix);
      if (metrics) metrics.searchMs = performance.now() - ready;
      return result;
    } catch {
      if (metrics) metrics.loadMs = performance.now() - start;
      return { status: "unknown", reason: "unavailable" };
    }
  };
}
