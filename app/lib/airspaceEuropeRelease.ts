export const AIRSPACE_EUROPE_PREFIX = 'airspaces-europe';
export const isAirspaceEuropeVersion = (version: string | undefined): version is string => /^[a-f0-9]{64}$/.test(version ?? '');
export const airspaceEuropeVersionKey = (version: string) => `${AIRSPACE_EUROPE_PREFIX}/versions/${version}`;

export function isAirspaceEuropeObject(key: string, version?: string) {
  if (!isAirspaceEuropeVersion(version)) return false;
  const prefix = airspaceEuropeVersionKey(version) + '/';
  return key.startsWith(prefix) && /^(?:catalog\.json|NOTICE\.txt|[A-Z]{2}\.(?:low|detail)\.[a-f0-9]{64}\.geojson\.gz)$/.test(key.slice(prefix.length));
}
