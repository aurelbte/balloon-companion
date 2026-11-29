import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {AirspaceDataNoticeControl,OPENAIP_DATA_LICENSE,OPENAIP_MAP_ATTRIBUTION,OPENAIP_DATA_WARNING} from './airspaceLegalNotice.ts';

test('notice is local, visible, linked, touch/keyboard native and independent of network or map datasets',t=>{
 const oldDocument=globalThis.document;let removed=false;const anchors=[];
 const root={style:{},setAttribute(){},remove(){removed=true;},querySelectorAll(){return anchors;}};
 globalThis.document={createElement:tag=>{assert.equal(tag,'div');return root;}};t.after(()=>{globalThis.document=oldDocument;});
 const control=new AirspaceDataNoticeControl();assert.equal(control.onAdd(),root);assert.ok(root.innerHTML.includes(OPENAIP_MAP_ATTRIBUTION));assert.ok(root.innerHTML.includes(OPENAIP_DATA_WARNING));assert.ok(root.innerHTML.includes('<details>'));assert.ok(root.innerHTML.includes('<summary'));
 for(const c of ['fr','be','gb','ma'])assert.ok(root.innerHTML.includes(`${c}_asp.geojson`));
 assert.ok(root.innerHTML.includes('hors ligne'));assert.ok(root.innerHTML.includes('AIRAC'));assert.ok(root.innerHTML.includes('code de Balloon Companion'));assert.equal(OPENAIP_DATA_LICENSE.derivedDataLicense,'CC-BY-NC-4.0');control.onRemove();assert.ok(removed);
});
test('all existing airspace maps attach the independent notice and preserve their layer data flow',()=>{
 for(const path of ['../components/PreparationMap.tsx','../components/flight/FlightMap.tsx','../components/journal/JournalFlightMap.tsx']){const source=readFileSync(new URL(path,import.meta.url),'utf8');assert.equal((source.match(/new AirspaceDataNoticeControl\(/g)??[]).length,1);assert.ok(source.includes('OPENAIP_MAP_ATTRIBUTION'));}
 const text=readFileSync(new URL('../../public/data-licenses/openaip.txt',import.meta.url),'utf8').replace(/\s+/g,' ');assert.ok(text.includes('CC BY-NC 4.0'));assert.ok(text.includes('Interdit comme source principale'));assert.ok(text.includes('sans restriction supplémentaire'));assert.ok(text.includes('pas le code de Balloon Companion'));
});
