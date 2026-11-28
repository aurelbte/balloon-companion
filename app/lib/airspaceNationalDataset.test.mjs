import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {adaptNationalExport,countriesForBounds} from './airspaceNationalDataset.ts';
import {openAipAirspacesToGeoJson} from './openaip.ts';
import {prepareAirspacesForMap,getAirspaceVisualCategory,isAirspaceCategoryVisibleAtZoom} from './airspaceMapStyle.ts';
import {isPositionInsideAirspaceGeometry} from './flightContext.ts';
import {getAirspaceFrequencyPresentations,selectOperationalFrequency} from './operationalFrequency.ts';
import {createAirspaceSelectionIndex,resolveRenderedAirspaces} from './airspaceSelection.ts';
const dir=process.env.BC_AIRSPACE_DATA_DIR??join(homedir(),'Downloads');
const source=c=>JSON.parse(readFileSync(join(dir,c.toLowerCase()+'_asp.geojson'),'utf8'));
const available=['FR','BE','GB','MA'].every(c=>existsSync(join(dir,c.toLowerCase()+'_asp.geojson')));
const fixture=c=>({type:'FeatureCollection',features:[{type:'Feature',id:1,geometry:{type:'Polygon',coordinates:[[[2,49],[4,49],[4,52],[2,52],[2,49]]]},properties:{_id:'stable',name:'SIV TEST',country:c,type:33,icaoClass:6,lowerLimit:{value:0,unit:1,referenceDatum:0},upperLimit:{value:115,unit:6,referenceDatum:2},byNotam:true,hoursOfOperation:{operatingHours:[]},frequencies:[{value:'118.550',unit:2}]}}]});

test('minimal adapter retains complete geometry, stable _id, raw activation and frequencies without mutating input',()=>{
 const raw=fixture('FR'),before=JSON.stringify(raw),d=adaptNationalExport(raw,'FR','a'.repeat(64)),f=d.airspaces.features[0];
 assert.equal(f.id,'stable');assert.equal(f.properties.airspaceId,'stable');assert.deepEqual(f.geometry,raw.features[0].geometry);assert.equal(f.properties.byNotam,true);assert.deepEqual(f.properties.sourceMetadata.hoursOfOperation,raw.features[0].properties.hoursOfOperation);assert.equal(JSON.stringify(raw),before);
 assert.throws(()=>adaptNationalExport({...raw,features:[...raw.features,...raw.features]},'FR','v'),/duplicate/);assert.throws(()=>adaptNationalExport(raw,'GB','v'),/country/);
 assert.throws(()=>adaptNationalExport({...raw,features:[{...raw.features[0],geometry:{type:'Point',coordinates:[3,50]}}]},'FR','v'),/geometry/);
});

test('MultiPolygon and holes remain complete; null/unknown numeric data is never invented',()=>{
 const raw=fixture('BE');raw.features[0].geometry={type:'MultiPolygon',coordinates:[raw.features[0].geometry.coordinates,[[[5,50],[6,50],[6,51],[5,51],[5,50]],[[5.2,50.2],[5.2,50.3],[5.3,50.3],[5.3,50.2],[5.2,50.2]]]]};
 assert.deepEqual(adaptNationalExport(raw,'BE','v').airspaces.features[0].geometry,raw.features[0].geometry);
 raw.features[0].properties.lowerLimit=null;assert.throws(()=>adaptNationalExport(raw,'BE','v'),/lowerLimit/);
});

test('real four-country exports convert with exact identities; original French rendering inputs match legacy converter', {skip:!available&&'Local exports missing; no synthetic claim of real-data validation'},()=>{
 const expected={FR:1729,BE:253,GB:1189,MA:89},ids=new Set();
 for(const c of Object.keys(expected)){
  const raw=source(c),d=adaptNationalExport(raw,c,'real-local');assert.equal(d.airspaces.features.length,expected[c]);
  for(const f of d.airspaces.features){assert.ok(!ids.has(f.id));ids.add(f.id);assert.deepEqual(f.geometry,raw.features.find(r=>r.properties._id===f.id).geometry);}
  if(c!=='FR')continue;
  const items=raw.features.map(f=>({...f.properties,geometry:f.geometry}));const reference=openAipAirspacesToGeoJson({items,page:1,limit:items.length,totalCount:items.length,totalPages:1});
  const withoutMetadata={...d.airspaces,features:d.airspaces.features.map(f=>{const {sourceMetadata,...properties}=f.properties;return{...f,properties};})};
  assert.deepEqual(withoutMetadata,reference);
  assert.deepEqual(prepareAirspacesForMap(withoutMetadata,{currentAltitudeMeters:null}),prepareAirspacesForMap(reference,{currentAltitudeMeters:null}));
  for(const zoom of [0,3,5,6.5,8,9,12]){const siv=d.airspaces.features.filter(f=>getAirspaceVisualCategory(f.properties)==='INFORMATION_SERVICE');assert.equal(siv.length,106);assert.ok(siv.every(()=>isAirspaceCategoryVisibleAtZoom('INFORMATION_SERVICE',zoom)));}
  const lille=d.airspaces.features.find(f=>f.properties.name==='CTR LILLE');assert.equal(lille.properties.frequencies[0].value,'118.555');assert.equal(lille.properties.sourceFrequencies[0].value,'118.550');
 }
 assert.equal(ids.size,3260);
});

test('real GB encoded frequencies are reconstructed without selecting a primary or losing raw evidence', {skip:!available},()=>{
 const d=adaptNationalExport(source('GB'),'GB','real-local');assert.equal(d.issues.filter(i=>i.code==='FREQUENCY_PRIMARY_CONFLICT').length,2);
 for(const [name,value]of [['EGAE','123.625'],['PARA','129.900']]){
  const p=d.airspaces.features.find(f=>f.properties.name===name).properties,f=p.frequencies[0];assert.equal(f.value,value);assert.equal(f.primary,undefined);assert.equal(f.operationallyUnverified,true);assert.equal(p.sourceFrequencies,undefined);assert.equal(p.sourceMetadata.rawFrequencies[0].primary,false);assert.ok(p.sourceMetadata.rawFrequencies[0]['0']);
  assert.equal(getAirspaceFrequencyPresentations(p,null)[0].value,value);
  assert.equal(selectOperationalFrequency({airspace:{current:{airspace:{...p,type:4}}}}).status,'UNAVAILABLE');
 }
});

test('real Bondues/Lille, Brussels, Bristol, London and Marrakech have inspectable complete source zones', {skip:!available},()=>{
 const datasets=Object.fromEntries(['FR','BE','GB','MA'].map(c=>[c,adaptNationalExport(source(c),c,'real-local')]));
 for(const [label,c,latitude,longitude]of [['Bondues','FR',50.687,3.075],['Lille','FR',50.63,3.06],['Bruxelles','BE',50.85,4.35],['Bristol','GB',51.4545,-2.5879],['Londres','GB',51.5074,-.1278],['Marrakech','MA',31.6295,-7.9811]]){
  const d=datasets[c],hits=d.airspaces.features.filter(f=>isPositionInsideAirspaceGeometry({latitude,longitude},f.geometry));assert.ok(hits.length>0,label);
  const index=createAirspaceSelectionIndex(d.airspaces);assert.equal(resolveRenderedAirspaces(hits.map(f=>({id:f.id,properties:{airspaceId:f.id}})),index).length,hits.length,label);
 }
 assert.ok(countriesForBounds({west:2.9,east:3.3,south:50.5,north:50.9}).includes('BE'));assert.ok(countriesForBounds({west:2.9,east:3.3,south:50.5,north:50.9}).includes('FR'));
 assert.deepEqual(countriesForBounds({west:120,east:121,south:-20,north:-19}),[]);
});
export {fixture};
