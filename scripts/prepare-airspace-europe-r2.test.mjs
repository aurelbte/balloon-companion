import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { main } from './publish-airspaces-r2.mjs';
import { prepareAirspaceEuropeDryRun } from './prepare-airspace-europe-r2.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('European publication accepts only explicit dry-run and stages immutable checksum-verified objects', async t => {
  const root = await mkdtemp(join(tmpdir(), 'bc-europe-dry-run-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const output = join(root, 'output');
  await mkdir(output);
  for (const flag of ['--publish', '--check', '--rollback']) {
    await assert.rejects(main(['--europe-catalog', root, flag]), /EUROPE_REQUIRES_DRY_RUN/);
  }
  await assert.rejects(main(['--europe-catalog', root]), /EUROPE_REQUIRES_DRY_RUN/);

  const countries = [];
  const codes = ['MA', 'GL', ...Array.from({ length: 45 }, (_, i) => String.fromCharCode(65 + Math.floor(i / 26), 65 + i % 26))];
  for (const country of codes) {
    const raw = Buffer.from(JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { _id: country, country, name: country, type: 4, lowerLimit: { value: 0, unit: 1, referenceDatum: 0 }, upperLimit: { value: 100, unit: 6, referenceDatum: 2 } },
        geometry: { type: 'Polygon', coordinates: [[[2, 49], [4, 49], [4, 51], [2, 51], [2, 49]]] },
      }],
    }));
    const gzip = gzipSync(raw), version = sha(raw), file = `${country}.detail.${version}.geojson.gz`;
    await writeFile(join(root, file), gzip);
    countries.push({
      country, name: country, status: 'AVAILABLE', sourceUrl: `https://storage.openaip.net/openaip-system-exports/${country.toLowerCase()}_asp.geojson`,
      bands: [{ minZoom: 8, maxZoom: null, kind: 'detail', cells: ['2'] }],
      assets: [{ country, kind: 'detail', version, file, bytes: raw.length, gzipBytes: gzip.length, gzipSha256: sha(gzip), count: 1 }],
    });
  }
  const content = { schema: 2, adapter: 'openaip-national-v1', indexDepth: 10, countries, airac: { status: 'UNATTESTED', cycle: null } };
  const version = sha(JSON.stringify(content));
  await writeFile(join(root, 'catalog.json'), JSON.stringify({ ...content, version }));
  const plan = await prepareAirspaceEuropeDryRun(root, output);
  assert.equal(plan.publicationPerformed, false);
  assert.equal(plan.countries.length, 47);
  assert.equal(plan.indexCells, 47);
  assert.equal(plan.objects.length, 49);
  for (const object of plan.objects) {
    assert.ok(object.key.startsWith(`airspaces-europe/versions/${version}/`));
    assert.equal(sha(await readFile(join(output, object.key))), object.sha256);
  }
  assert.match(await readFile(join(output, plan.prefix, 'NOTICE.txt'), 'utf8'), /OpenAIP et contributeurs/);
  assert.deepEqual(await prepareAirspaceEuropeDryRun(root, output), plan);
  await writeFile(join(output, plan.prefix, 'catalog.json'), '{}');
  await assert.rejects(prepareAirspaceEuropeDryRun(root, output), /LOCAL_OUTPUT_CONFLICT/);
  await writeFile(join(root, countries[0].assets[0].file), 'corrupt');
  await assert.rejects(prepareAirspaceEuropeDryRun(root), /EUROPE_GZIP_MISMATCH/);
});
