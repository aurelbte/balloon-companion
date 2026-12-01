export const AIRSPACE_EUROPE_PREFIX = 'airspaces-europe';
export const isAirspaceEuropeVersion = (version: unknown): version is string => typeof version === 'string' && /^[a-f0-9]{64}$/.test(version);
export const airspaceEuropeVersionKey = (version: string) => `${AIRSPACE_EUROPE_PREFIX}/versions/${version}`;

export function isAirspaceEuropeObject(key: string, version?: string) {
  if (!isAirspaceEuropeVersion(version)) return false;
  const prefix = airspaceEuropeVersionKey(version) + '/';
  return key.startsWith(prefix) && /^(?:catalog\.json|NOTICE\.txt|[A-Z]{2}\.(?:low|detail)\.[a-f0-9]{64}\.geojson\.gz)$/.test(key.slice(prefix.length));
}

export const AIRSPACE_EUROPE_ACTIVE = `${AIRSPACE_EUROPE_PREFIX}/active.json`;

export function parseAirspaceEuropePointer(value: unknown) {
  const pointer = value as { schema: number; current: string; previous: string | null } | null;
  if (pointer?.schema !== 1 || !isAirspaceEuropeVersion(pointer.current)
    || (pointer.previous !== null && (!isAirspaceEuropeVersion(pointer.previous) || pointer.previous === pointer.current))) {
    throw Error('INVALID_EUROPE_POINTER');
  }
  return pointer;
}
