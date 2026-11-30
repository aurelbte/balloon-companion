import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFCheckBox, decodePDFRawStream } from 'pdf-lib';
import { createFlightDossierPdf } from './flightDossierPdf.ts';
import { createMoroccoFlightDossierPdf } from './moroccoFlightDossierPdf.ts';
import { dossierAirspaceSummary } from './flightDossierAirspacePdf.ts';
import { dossierPdfFixture } from './flightDossierPdf.fixtures.mjs';
import { normalizeOpenAipAltitudeLimit } from './airspaceAltitude.ts';

const map = { error: 'Carte indisponible (test)' };
const textOf = page => {
  const streams = page.node.Contents();
  const values = typeof streams.size === 'function' ? Array.from({ length: streams.size() }, (_, i) => streams.lookup(i)) : [streams];
  return values.map(stream => Buffer.from(decodePDFRawStream(stream).decode()).toString()).join('\n');
};
const hex = value => '<' + Buffer.from(value, 'latin1').toString('hex').toUpperCase() + '>';
const zone = (source, id) => ({ ...structuredClone(source), airspace: { ...source.airspace, id, airspaceId: id, airspaceCompositeKey: id, name: id } });

test('groups by identity without losing class, type, limits, frequencies or mixed qualifications', async () => {
  const input = await dossierPdfFixture();
  const original = input.dossier.operations.airspaces.uncertain[0];
  const first = zone(original, 'ZONE-A');
  first.floor = normalizeOpenAipAltitudeLimit({ value: 0, unit: 1, referenceDatum: 0 });
  first.ceiling = normalizeOpenAipAltitudeLimit({ value: 75, unit: 6, referenceDatum: 1 });
  first.frequencies.values = [{ value: '118.550', unit: 2 }];
  const duplicate = structuredClone(first);
  duplicate.frequencies.values.push({ value: '120.000', unit: 2, name: 'TWR' });
  duplicate.passages.push({ spatialStatus: 'UNCERTAIN', reasons: ['VERTICAL_BOUNDARY_CONTACT'] });
  const second = zone(original, 'ZONE-B');
  second.floor = normalizeOpenAipAltitudeLimit({ value: 1500, unit: 1, referenceDatum: 0 });
  second.ceiling = normalizeOpenAipAltitudeLimit({ value: 2000, unit: 0, referenceDatum: 1 });
  second.frequencies.values = [];
  second.airspace.name = first.airspace.name;
  const airspaces = { confirmed: [first], uncertain: [duplicate, second] };
  const before = structuredClone(airspaces);
  const { rows, notes } = dossierAirspaceSummary(airspaces);
  assert.equal(rows.length, 2, 'homonyms with different identifiers remain distinct');
  assert.deepEqual(rows.map(row => row.slice(0, 6)), [
    ['ZONE-A', 'D', 'CTR', 'SFC', 'FL 075', '118.550 / 120.000 (TWR)'],
    ['ZONE-A', 'D', 'CTR', '1500 ft AGL', '2000 m AMSL', 'Non disponible'],
  ]);
  for (const label of ['Traversée confirmée', 'Traversée possible / activité incertaine', 'Intersection 3D', 'Intersection incertaine']) assert.ok(rows[0][6].includes(label));
  const warning = notes.get('Contact avec une limite verticale');
  assert.ok(rows[0][6].includes(`[${warning}]`));
  assert.ok(!rows[1][6].includes(`[${warning}]`));
  assert.deepEqual(airspaces, before);

  const unidentified = zone(original, 'UNIDENTIFIED');
  for (const key of ['airspaceCompositeKey', 'airspaceId', 'id']) delete unidentified.airspace[key];
  assert.equal(dossierAirspaceSummary({ confirmed: [], uncertain: [unidentified, unidentified] }).rows.length, 2);
});

for (const [country, createPdf] of [['France', createFlightDossierPdf], ['Maroc', createMoroccoFlightDossierPdf]]) {
  test(`${country}: dense airspace table paginates without duplicating names or printing passage data`, async () => {
    const input = await dossierPdfFixture();
    const airspaces = input.dossier.operations.airspaces;
    const original = airspaces.uncertain[0];
    airspaces.uncertain = Array.from({ length: 60 }, (_, i) => zone(original, `ZONE-${String(i).padStart(3, '0')}`));
    const crossing = structuredClone(airspaces.uncertain[0]);
    crossing.passages.push({ entryAt: '2026-11-05T10:13:23Z', exitAt: '2026-11-05T10:14:22Z', entryAltitudeAmslM: 876.5, exitAltitudeAmslM: 987.6, spatialStatus: 'UNCERTAIN', reasons: ['VERTICAL_BOUNDARY_CONTACT'] });
    airspaces.confirmed.push(crossing);
    const pdf = await PDFDocument.load(await createPdf(input, map));
    const pages = pdf.getPages().map(textOf);
    const sectionPages = pages.filter(page => page.includes(hex('Qualification')));
    assert.ok(sectionPages.length > 1);
    const section = sectionPages.join('\n');
    for (const item of airspaces.uncertain) {
      assert.equal(section.split(hex(item.airspace.name)).length - 1, 1, item.airspace.name);
    }
    for (const header of ['Zone', 'Classe', 'Type', 'Plancher', 'Plafond', 'Fréquences', 'Qualification']) {
      assert.ok(sectionPages.every(page => page.includes(hex(header))), header);
    }
    for (const page of sectionPages) {
      const names = airspaces.uncertain.filter(item => page.includes(hex(item.airspace.name))).length;
      const references = page.split(hex('[1] [2]').slice(0, -1)).length - 1;
      assert.equal(references, names, 'ordinary rows keep their notices on the page with the zone name');
    }
    for (const text of ['Entrée locale / UTC', 'Sortie locale / UTC', 'Altitude entrée / sortie (m AMSL)', '876,5', '987,6']) {
      assert.ok(!section.includes(hex(text)), text);
    }
    const dossierText = pages.join('\n');
    assert.ok(dossierText.includes(hex('Contact avec une limite verticale').slice(1, -1)));
    assert.ok(pages.at(-1).includes(Buffer.from('Carte -', 'latin1').toString('hex').toUpperCase()));
    if (country === 'Maroc') {
      const fields = pdf.getForm().getFields();
      assert.equal(fields.filter(field => field instanceof PDFCheckBox).length, 39);
      assert.ok(fields.every(field => !field.isReadOnly()));
    }
  });
}

test('an oversized zone name continues across pages without dropping its end', async () => {
  const input = await dossierPdfFixture();
  const airspaces = input.dossier.operations.airspaces;
  airspaces.uncertain = [zone(airspaces.uncertain[0], 'ZONE-LONGUE '.repeat(260) + 'FIN-ZONE')];
  const pdf = await PDFDocument.load(await createFlightDossierPdf(input, map));
  const pages = pdf.getPages().map(textOf);
  assert.ok(pages.filter(page => page.includes(hex('Qualification'))).length > 1);
  assert.ok(pages.join('\n').includes(Buffer.from('FIN-ZONE').toString('hex').toUpperCase()));
});

test('missing and empty airspace data remain explicit and retain the official-publications note', async () => {
  for (const missing of [true, false]) {
    const input = await dossierPdfFixture();
    if (missing) delete input.dossier.operations.airspaces;
    else { input.dossier.operations.airspaces.confirmed = []; input.dossier.operations.airspaces.uncertain = []; }
    const pdf = await PDFDocument.load(await createFlightDossierPdf(input, map));
    const text = pdf.getPages().map(textOf).join('\n');
    for (const value of [missing ? 'Non disponible' : 'couverture non exhaustive', 'publications officielles et NOTAM']) {
      assert.ok(text.includes(Buffer.from(value, 'latin1').toString('hex').toUpperCase()));
    }
  }
});
