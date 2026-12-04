import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { RUSSIA_COVERAGE_NOTICE, validateAirspaceCatalog } from '../app/lib/airspaceCatalog.ts';
import { AIRSPACE_EUROPE_PREFIX } from '../app/lib/airspaceEuropeRelease.ts';
import { OPENAIP_DATA_LICENSE } from '../app/lib/airspaceLegalNotice.ts';
import { adaptNationalExport } from '../app/lib/airspaceNationalDataset.ts';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const cacheControl = 'public, max-age=31536000, immutable';

// Canonical cohort from the published European reference. A count alone accepts substitutions.
export const EUROPE_COUNTRY_CODES = 'AL AM AT AZ BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GE GL GR HR HU IE IM IS IT KZ LT LU LV MA MD MK MT NL NO PL PT RO RS RU SE SI SK TR'.split(' ');

export function verifyEuropeCohort(catalog, error = 'EUROPE_CATALOG_SCOPE_MISMATCH') {
  const available = catalog.countries.filter(country => country.status === 'AVAILABLE');
  const expected = catalog.excludedRussiaCells
    ? EUROPE_COUNTRY_CODES.filter(country => country !== 'RU')
    : EUROPE_COUNTRY_CODES;
  const actual = new Set(available.map(country => country.country));
  if (available.length !== expected.length || expected.some(country => !actual.has(country))) throw Error(error);
  return available;
}

export async function prepareAirspaceEuropeDryRun(source, output) {
  const root = await realpath(source);
  const body = await readFile(join(root, 'catalog.json'));
  if (body.length > 8 * 1024 * 1024) throw Error('EUROPE_CATALOG_TOO_LARGE');
  const catalog = validateAirspaceCatalog(JSON.parse(body));
  const { version, ...content } = catalog;
  if (sha256(JSON.stringify(content)) !== version) throw Error('EUROPE_CATALOG_HASH_MISMATCH');
  const available = verifyEuropeCohort(catalog);

  const prefix = `${AIRSPACE_EUROPE_PREFIX}/versions/${version}`;
  const objects = [];
  const register = (file, bytes, contentType, contentEncoding) => objects.push({
    body: bytes,
    metadata: { key: `${prefix}/${file}`, bytes: bytes.length, sha256: sha256(bytes), contentType, ...(contentEncoding ? { contentEncoding } : {}), cacheControl },
  });
  for (const country of available) {
    if (!country.assets.some(asset => asset.kind === 'detail') || country.assets.some(asset => !country.bands.some(band => band.kind === asset.kind && band.cells.length))) {
      throw Error(`EUROPE_INDEX_MISSING:${country.country}`);
    }
    for (const asset of country.assets) {
      const path = await realpath(join(root, asset.file));
      if (path !== join(root, asset.file)) throw Error('EUROPE_ASSET_SYMLINK_REFUSED');
      const gzip = await readFile(path);
      if (gzip.length !== asset.gzipBytes || sha256(gzip) !== asset.gzipSha256) throw Error(`EUROPE_GZIP_MISMATCH:${asset.file}`);
      const raw = gunzipSync(gzip, { maxOutputLength: asset.bytes });
      if (raw.length !== asset.bytes || sha256(raw) !== asset.version) throw Error(`EUROPE_RAW_MISMATCH:${asset.file}`);
      const dataset = adaptNationalExport(JSON.parse(raw), country.country, asset.version);
      if (dataset.airspaces.features.length !== asset.count || (asset.normalizedBytes !== undefined && Buffer.byteLength(JSON.stringify(dataset.airspaces)) !== asset.normalizedBytes)) {
        throw Error(`EUROPE_DATASET_MISMATCH:${asset.file}`);
      }
      register(asset.file, gzip, 'application/geo+json', 'gzip');
    }
  }
  const license = OPENAIP_DATA_LICENSE;
  const sources = available.map(country => country.sourceUrl).join('\n');
  const notice = Buffer.from(`${license.attribution} — ${license.source}
Licence des données et adaptations : ${license.code} — ${license.url}
${license.transformations}
Sélection d'une partie des entités pour l'affichage à faible zoom et index spatial par bande de zoom.
Les données sous licence restent libres de partage dans les conditions de cette licence.
${license.warning}
${license.airac}
${catalog.excludedRussiaCells ? RUSSIA_COVERAGE_NOTICE + ".\n" : ""}Sources des exports :
${sources}
`);
  register('NOTICE.txt', notice, 'text/plain; charset=utf-8');
  register('catalog.json', body, 'application/json');

  if (output) {
    const destination = await realpath(output);
    const repo = await realpath(new URL('..', import.meta.url));
    const rel = relative(repo, destination);
    if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) throw Error('OUTPUT_MUST_BE_OUTSIDE_GIT');
    const versionDir = join(destination, prefix);
    await mkdir(versionDir, { recursive: true });
    if (await realpath(versionDir) !== versionDir) throw Error('EUROPE_OUTPUT_SYMLINK_REFUSED');
    for (const { body, metadata } of objects) {
      const path = join(destination, metadata.key);
      try {
        await writeFile(path, body, { flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (await realpath(path) !== path || sha256(await readFile(path)) !== metadata.sha256) throw Error('LOCAL_OUTPUT_CONFLICT');
      }
    }
  }
  return {
    mode: 'DRY_RUN', publicationPerformed: false, version, prefix,
    countries: available.map(country => country.country),
    unavailable: catalog.countries.filter(country => country.status === 'UNAVAILABLE').map(country => country.country),
    indexCells: available.reduce((sum, country) => sum + country.bands.reduce((n, band) => n + band.cells.length, 0), 0),
    totalBytes: objects.reduce((sum, item) => sum + item.metadata.bytes, 0),
    objects: objects.map(item => item.metadata),
  };
}
