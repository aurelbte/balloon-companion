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

// Published European reference. A count alone would accept a substituted country.
export const EUROPE_COUNTRY_CODES = 'AL AM AT AZ BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GE GL GR HR HU IE IM IS IT KZ LT LU LV MA MD MK MT NL NO PL PT RO RS RU SE SI SK TR'.split(' ');

// Historical exports without available data in the published European reference.
const EUROPE_UNAVAILABLE_COUNTRY_CODES = new Set('AD AX GG GI JE LI MC ME SJ SM UA VA XK'.split(' '));

export function verifyEuropeCohort<T extends { country: string; status: string }>(
  catalog: { countries: T[]; excludedRussiaCells?: readonly string[] },
  error = 'EUROPE_CATALOG_SCOPE_MISMATCH',
  requireRussia = false,
) {
  if (requireRussia && catalog.excludedRussiaCells) throw Error(error);
  const seen = new Set<string>();
  for (const country of catalog.countries) {
    if (seen.has(country.country) || (country.status !== 'AVAILABLE' && country.status !== 'UNAVAILABLE')) throw Error(error);
    if (requireRussia && country.status === 'UNAVAILABLE' && !EUROPE_UNAVAILABLE_COUNTRY_CODES.has(country.country)) throw Error(error);
    seen.add(country.country);
  }
  const available = catalog.countries.filter(country => country.status === 'AVAILABLE');
  const expected = catalog.excludedRussiaCells
    ? EUROPE_COUNTRY_CODES.filter(country => country !== 'RU')
    : EUROPE_COUNTRY_CODES;
  const actual = new Set(available.map(country => country.country));
  if (available.length !== expected.length || expected.some(country => !actual.has(country))) throw Error(error);
  return available;
}

export function europeDirectOrigin(value: string | undefined) {
  if (!value) return undefined;
  const url = new URL(value);
  if (url.origin !== 'https://airspaces.balloon-companion.com' ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw Error('INVALID_EUROPE_DIRECT_ORIGIN');
  }
  return url.origin;
}
