#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { OPENAIP_EXPORT_BASE, request } from './acquire-openaip-airspaces.mjs';
import { buildAirspaceCatalog } from './build-airspace-catalog.mjs';
import { prepareAirspaceEuropeDryRun, verifyEuropeCohort } from './prepare-airspace-europe-r2.mjs';
import { adaptNationalExport } from '../app/lib/airspaceNationalDataset.ts';
import { parseAirspaceEuropePointer } from '../app/lib/airspaceEuropeRelease.ts';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const safeError = error => /^[A-Z0-9_:.-]+$/.test(error?.message ?? '') ? error.message : 'NETWORK_OR_LOCAL_VALIDATION_FAILURE';

async function acquire(country, url, headers, { fetcher, pause, now, log }) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await request(fetcher, url, { method: 'GET', headers }, true);
    if (response.status !== 429) return response;
    const value = response.retryAfter;
    const requested = value && /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value ?? '') - now();
    const delay = Math.max(1000 * 2 ** attempt, Number.isFinite(requested) ? requested : 0);
    log({ event: 'RATE_LIMITED', country, attempt: attempt + 1, delayMs: delay });
    // Abort the cohort rather than retry earlier than a long server-imposed wait.
    if (attempt === 3 || delay > 120_000) throw Error(`OPENAIP_${country}_HTTP_429`);
    await pause(delay);
  }
}

// Compare spatial support even when the quadtree replaces a cell with descendants.
function retainedCoverage(before, after) {
  const cells = new Set(after);
  const aggregates = new Map();
  for (const cell of after) {
    const area = 4 ** (10 - cell.length);
    for (let depth = 0; depth < cell.length; depth++) {
      const prefix = cell.slice(0, depth);
      aggregates.set(prefix, (aggregates.get(prefix) ?? 0) + area);
    }
  }
  let total = 0, retained = 0;
  for (const cell of before) {
    const area = 4 ** (10 - cell.length);
    total += area;
    let covered = false;
    for (let depth = 0; depth <= cell.length; depth++) if (cells.has(cell.slice(0, depth))) { covered = true; break; }
    retained += covered ? area : (aggregates.get(cell) ?? 0);
  }
  return total ? retained / total : 1;
}

export function verifyEuropeCoverage(previous, candidate, reintegrationCountry) {
  const before = verifyEuropeCohort(previous, 'EUROPE_COHORT_INCOMPLETE')
    .filter(country => country.country !== 'RU' || !candidate.excludedRussiaCells);
  const after = new Map(verifyEuropeCohort(candidate, 'EUROPE_COHORT_INCOMPLETE').map(c => [c.country, c]));
  if (previous.excludedRussiaCells && !candidate.excludedRussiaCells) {
    if (reintegrationCountry?.country !== 'RU' || reintegrationCountry.status !== 'AVAILABLE') throw Error('EUROPE_RU_REFERENCE_REQUIRED');
    before.push(reintegrationCountry);
  }
  let oldTotal = 0, newTotal = 0;
  for (const country of before) {
    const next = after.get(country.country);
    const oldCount = country.assets.find(a => a.kind === 'detail')?.count;
    const newCount = next?.assets.find(a => a.kind === 'detail')?.count;
    if (!oldCount || !newCount || newCount < oldCount * 0.8) throw Error(`EUROPE_COUNT_REGRESSION:${country.country}`);
    oldTotal += oldCount;
    newTotal += newCount;
    for (const band of country.bands) {
      const match = next.bands.find(b => b.kind === band.kind && b.minZoom === band.minZoom && b.maxZoom === band.maxZoom);
      if (band.cells.length && (!match || retainedCoverage(band.cells, match.cells) < 0.8)) {
        throw Error(`EUROPE_SPATIAL_REGRESSION:${country.country}`);
      }
    }
  }
  if (newTotal < oldTotal * 0.95) throw Error('EUROPE_TOTAL_COUNT_REGRESSION');
}

export async function refreshEuropeDryRun({
  source, baseline, output, fetcher, excludeRussia = false, reintegration, pause = sleep, now = Date.now, log = () => {}, notify = () => {},
}) {
  let phase = 'BASELINE', stage;
  try {
    if (typeof fetcher !== 'function') throw Error('EXPLICIT_ACQUISITION_TRANSPORT_REQUIRED');
    const active = await prepareAirspaceEuropeDryRun(baseline);
    const previousCatalog = await readJson(join(baseline, 'catalog.json'));
    const audit = await readJson(join(source, 'audit.json'));
    const previous = new Map(previousCatalog.countries.map(country => [country.country, country]));
    if (new Set(audit.rows.map(row => row.country)).size !== previous.size || audit.rows.length !== previous.size) throw Error('BASELINE_SCOPE_MISMATCH');
    const changingScope = Boolean(previousCatalog.excludedRussiaCells) !== excludeRussia;
    const russia = previous.get('RU');
    const excludedRussiaCells = excludeRussia
      ? previousCatalog.excludedRussiaCells ?? [...new Set(russia.bands.flatMap(band => band.cells))].sort()
      : undefined;
    if (excludeRussia && !excludedRussiaCells.length) throw Error('EUROPE_RU_REFERENCE_REQUIRED');
    if (changingScope && !excludeRussia && !reintegration) throw Error('EUROPE_RU_REFERENCE_REQUIRED');
    await prepareAirspaceEuropeDryRun(baseline, output);
    stage = await mkdtemp(join(output, 'acquisition-'));
    const rows = [];
    let changed = 0;
    phase = 'ACQUISITION';
    for (const baselineRow of audit.rows) {
      const restoringRussia = baselineRow.country === 'RU' && changingScope && !excludeRussia;
      const row = restoringRussia ? reintegration.row : baselineRow;
      const old = restoringRussia ? reintegration.country : previous.get(row.country);
      const sourceDirectory = restoringRussia ? reintegration.source : source;
      const url = `${OPENAIP_EXPORT_BASE}${row.country.toLowerCase()}_asp.geojson`;
      if (!old || row.url !== url || (old.status === 'AVAILABLE') !== (row.acquisition.status === 200)) throw Error('BASELINE_SCOPE_MISMATCH');
      if (row.country === 'RU' && excludeRussia) {
        rows.push({ country: row.country, name: row.name, url, acquisition: { status: 404 } });
        continue;
      }
      if (old.status !== 'AVAILABLE') { rows.push(row); continue; }
      const detail = old.assets.find(a => a.kind === 'detail');
      const original = await readFile(join(sourceDirectory, 'datasets', row.country, detail.version + '.geojson'));
      if (sha(original) !== detail.version || row.sha256 !== detail.version || original.length !== detail.bytes) throw Error(`BASELINE_HASH_MISMATCH:${row.country}`);
      const headers = { 'Accept-Encoding': 'identity' };
      if (!restoringRussia && row.acquisition.etag) headers['If-None-Match'] = row.acquisition.etag;
      else if (!restoringRussia && row.acquisition.lastModified) headers['If-Modified-Since'] = row.acquisition.lastModified;
      const response = await acquire(row.country, url, headers, { fetcher, pause, now, log });
      if (response.status !== 200 && (response.status !== 304 || Object.keys(headers).length === 1)) throw Error(`OPENAIP_${row.country}_HTTP_${response.status}`);
      if (response.status === 200 && !['application/json', 'application/geo+json'].includes(response.contentType?.split(';')[0]?.trim())) throw Error(`OPENAIP_MIME:${row.country}`);
      const bytes = response.bytes ?? original, hash = sha(bytes);
      const dataset = adaptNationalExport(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), row.country, hash);
      const count = dataset.airspaces.features.length;
      if (!count) throw Error(`OPENAIP_EMPTY:${row.country}`);
      const folder = join(stage, 'datasets', row.country);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, hash + '.geojson'), bytes);
      if (hash === detail.version) rows.push(row);
      else {
        changed++;
        rows.push({ ...row, sha256: hash, bytes: bytes.length, count,
          sourceDates: dataset.sourceUpdatedAt ? { max: dataset.sourceUpdatedAt } : null, acquisition: { status: 200, completedAt: new Date(now()).toISOString(), etag: response.etag, lastModified: response.lastModified } });
      }
      log({ event: 'DATASET_CHECKED', country: row.country, status: response.status, changed: hash !== detail.version });
    }
    if (!changed && !changingScope) {
      await rm(stage, { recursive: true, force: true });
      return { status: 'UNCHANGED', version: active.version, checked: active.countries.length };
    }
    await writeFile(join(stage, 'audit.json'), JSON.stringify({ rows }));
    phase = 'COVERAGE';
    const build = await buildAirspaceCatalog({ source: stage, output: join(stage, 'catalogs'), excludedRussiaCells });
    verifyEuropeCoverage(previousCatalog, await readJson(join(build.directory, 'catalog.json')), reintegration?.country);
    phase = 'STAGING';
    const candidate = await prepareAirspaceEuropeDryRun(build.directory, output);
    return { status: 'READY', previous: active.version, version: candidate.version, checked: candidate.countries.length, changed, objects: candidate.objects.length, source: stage };
  } catch (error) {
    const failure = { event: 'FAILED', phase, code: safeError(error) };
    log(failure);
    if (stage) await rm(stage, { recursive: true, force: true }).catch(() => log({ event: 'CLEANUP_FAILED' }));
    try { await notify(failure); } catch { log({ event: 'NOTIFICATION_FAILED', phase }); }
    throw error;
  }
}

/** Local-only simulation of a conditional put on the single mutable pointer. */
export async function switchEuropePointer(output, { current, previous, expected }) {
  const next = parseAirspaceEuropePointer({ schema: 1, current, previous });
  const dir = join(output, 'airspaces-europe');
  const pointer = join(dir, 'active.json');
  const lock = join(dir, '.switch.lock');
  await writeFile(lock, '', { flag: 'wx' });
  try {
    const old = await readJson(pointer).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
    if (old) parseAirspaceEuropePointer(old);
    if ((old?.current ?? null) !== expected) throw Error('EUROPE_POINTER_CONFLICT');
    for (const version of [current, previous].filter(Boolean)) {
      const plan = await prepareAirspaceEuropeDryRun(join(dir, 'versions', version));
      if (plan.version !== version) throw Error('EUROPE_STAGED_VERSION_MISMATCH');
      for (const item of plan.objects) {
        const bytes = await readFile(join(output, item.key));
        if (bytes.length !== item.bytes || sha(bytes) !== item.sha256) throw Error('EUROPE_STAGED_OBJECT_MISMATCH');
      }
    }
    await writeFile(pointer + '.pending', JSON.stringify(next) + '\n');
    await rename(pointer + '.pending', pointer);
    return next;
  } finally { await rm(lock, { force: true }); }
}

async function main(args) {
  const [mode, source, baseline, output] = args;
  if (mode !== '--dry-run' || args.length !== 4) throw Error('USAGE_DRY_RUN_SOURCE_BASELINE_OUTPUT');
  const destination = await realpath(output);
  const repo = await realpath(new URL('..', import.meta.url));
  const rel = relative(repo, destination);
  if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) throw Error('OUTPUT_MUST_BE_OUTSIDE_GIT');
  const audit = await readJson(join(source, 'audit.json'));
  // Replay checked-in acquisition behavior with saved bytes only. No network or cloud transport.
  const fetcher = async url => {
    const row = audit.rows.find(entry => entry.url === url);
    if (!row || row.acquisition.status !== 200) return new Response(null, { status: 404 });
    return new Response(await readFile(join(source, 'datasets', row.country, row.sha256 + '.geojson')), { headers: { 'Content-Type': 'application/geo+json' } });
  };
  const result = await refreshEuropeDryRun({ source, baseline, output: destination, fetcher, log: event => console.log(JSON.stringify(event)), notify: event => console.error(JSON.stringify({ ...event, event: 'NOTIFICATION_DRY_RUN' })) });
  console.log(JSON.stringify({ mode: 'DRY_RUN', publicationPerformed: false, ...result }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => { console.error(safeError(error)); process.exitCode = 1; });
}
