import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {OPENAIP_DATA_LICENSE,OPENAIP_MAP_ATTRIBUTION} from './airspaceLegalNotice.ts';

test('existing MapLibre attribution remains linked and no airspace map adds a permanent notice control',()=>{
 for(const path of ['../components/PreparationMap.tsx','../components/flight/FlightMap.tsx','../components/journal/JournalFlightMap.tsx']){const source=readFileSync(new URL(path,import.meta.url),'utf8');assert.doesNotMatch(source,/AirspaceDataNoticeControl|bc-airspace-data-notice/);assert.ok(source.includes('OPENAIP_MAP_ATTRIBUTION'));}
 assert.match(OPENAIP_MAP_ATTRIBUTION,/href="https:\/\/www.openaip.net\//);assert.match(OPENAIP_MAP_ATTRIBUTION,/href="https:\/\/creativecommons.org\/licenses\/by-nc\/4.0\//);assert.equal(OPENAIP_DATA_LICENSE.derivedDataLicense,'CC-BY-NC-4.0');
 const text=readFileSync(new URL('../../public/data-licenses/openaip.txt',import.meta.url),'utf8').replace(/\s+/g,' ');assert.ok(text.includes('Interdit comme source principale'));assert.ok(text.includes('sans restriction supplémentaire'));assert.ok(text.includes('pas le code de Balloon Companion'));
 assert.ok(text.includes('Cloudflare R2'));assert.ok(text.includes('stockage local hors ligne'));assert.ok(text.includes('mêmes conditions'));assert.doesNotMatch(text,/Aucune publication/);
});
test('three menus have separate information for each layer without a conditional activation gate',()=>{
 for(const path of ['../map/page.tsx','../components/flight/MapOptionsPopover.tsx','../components/journal/JournalFlightMap.tsx']){const source=readFileSync(new URL(path,import.meta.url),'utf8');assert.match(source,/<PowerLineInformation state=/);assert.match(source,/<AirspaceInformation(?: above)? \/>/);assert.doesNotMatch(source,/includeAirspaces|AirspaceDataNoticeControl/);}
 const source=readFileSync(new URL('../components/prepare/LaunchPointMapDialog.tsx',import.meta.url),'utf8');assert.doesNotMatch(source,/AirspaceInformation/);
});
