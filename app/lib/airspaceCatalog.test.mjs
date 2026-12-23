import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {AirspaceCatalogIndex,validateAirspaceCatalog} from './airspaceCatalog.ts';
import {buildAirspaceSpatialIndex,AirspaceSpatialIndex,geometryIntersectsRegions,trackIntersectsAirspaceIndex} from './airspaceSpatialIndex.ts';
import {CatalogAirspaceProvider} from './airspaceCatalogProvider.ts';
import {EUROPE_LAST_CATALOG_KEY,MemoryCatalogCache,catalogPruneKeys} from './airspaceCatalogCache.ts';
import {EUROPE_COUNTRY_CODES,verifyEuropeCohort} from './airspaceEuropeRelease.ts';
import {AirspaceRequestPool} from './airspaceRequestPool.ts';
import {adaptNationalExport} from './airspaceNationalDataset.ts';
import {getAirspaceCategoryStyle,getAirspaceVisualCategory,prepareAirspacesForMap} from './airspaceMapStyle.ts';
const sha=x=>createHash('sha256').update(x).digest('hex');
const box=(west,east,south,north)=>({west,east,south,north});
const poly=(w,e,s,n)=>({type:'Polygon',coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]]});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
const pause=()=>new Promise(r=>setTimeout(r,0));
const fixture=(country='FR',kind='detail',type=4)=>{const raw=JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',geometry:poly(2,4,49,52),properties:{_id:country+'-id',country,name:'Zone '+country,type,lowerLimit:{value:0,unit:1,referenceDatum:0},upperLimit:{value:100,unit:6,referenceDatum:2}}}]}),version=sha(raw);return{raw,asset:{country,kind,version,file:`${country}.${kind}.${version}.geojson.gz`,bytes:Buffer.byteLength(raw),gzipBytes:100,gzipSha256:'a'.repeat(64),count:1}};};
function catalog(fixtures){const countries=fixtures.map(f=>({country:f.asset.country,name:f.asset.country,status:'AVAILABLE',sourceUrl:`https://storage.openaip.net/openaip-system-exports/${f.asset.country.toLowerCase()}_asp.geojson`,acquiredAt:null,sourceUpdatedAt:null,assets:[f.asset],bands:[{kind:f.asset.kind,minZoom:f.asset.kind==='low'?0:8,maxZoom:null,cells:buildAirspaceSpatialIndex([poly(2,4,49,52)])}]}));const c={schema:2,adapter:'openaip-national-v1',indexDepth:10,countries,airac:{status:'UNATTESTED',cycle:null}};return{...c,version:sha(JSON.stringify(c))};}
function network(c,fixtures){return async url=>url.endsWith('/catalog')?Response.json(c):new Response(fixtures.find(f=>url.endsWith(f.asset.file))?.raw??'',{status:fixtures.some(f=>url.endsWith(f.asset.file))?200:404});}

test('geometric mask respects holes, edges, disjoint polygons and the antimeridian',()=>{
 const g=poly(0,10,0,10);g.coordinates.push([[3,3],[7,3],[7,7],[3,7],[3,3]]);
 const index=new AirspaceSpatialIndex(buildAirspaceSpatialIndex([g]));assert.ok(index.intersects(box(1,2,1,2)));assert.ok(!index.intersects(box(4,5,4,5)));assert.ok(index.intersects(box(9.9,10.1,5,6)));assert.ok(!index.intersects(box(15,16,1,2)));
 const dateline=poly(179,-179,-1,1),mask=new AirspaceSpatialIndex(buildAirspaceSpatialIndex([dateline]));assert.ok(mask.intersects(box(179.5,-179.5,-.5,.5)));assert.ok(!mask.intersects(box(0,1,0,.5)));
 assert.ok(geometryIntersectsRegions(g,[box(0,1,0,1)]));assert.ok(!geometryIntersectsRegions(g,[box(4,5,4,5)]));
});
test('catalog validates versions, asset paths, country identities and indexes without a fixed four-country list',()=>{
 const f=fixture('GL'),c=catalog([f]);assert.equal(validateAirspaceCatalog(c).countries[0].country,'GL');
 for(const mutate of [x=>x.schema=3,x=>x.countries.push(x.countries[0]),x=>x.countries[0].assets[0].file='../secret',x=>x.countries[0].bands[0].cells=['garbage']]){const bad=structuredClone(c);mutate(bad);assert.throws(()=>validateAirspaceCatalog(bad));}
});
test('bounded shared requests cancel only unused work and refuse late responses',async()=>{
 const pool=new AirspaceRequestPool(2),a=deferred(),b=deferred(),c=deferred();let count=0;
 const one=new AbortController(),two=new AbortController();
 const first=pool.read('a',async()=>{count++;return a.promise;},one.signal),same=pool.read('a',()=>assert.fail('duplicate'),two.signal);
 const second=pool.read('b',()=>b.promise),third=pool.read('c',()=>c.promise);await pause();assert.equal(count,1);assert.equal(pool.getMetrics().active,2);assert.equal(pool.getMetrics().queued,1);
 one.abort();await assert.rejects(first,{name:'AbortError'});a.resolve('a');assert.equal(await same,'a');await pause();c.resolve('c');b.resolve('b');assert.deepEqual(await Promise.all([second,third]),['b','c']);assert.equal(pool.peakActive,2);
 const delayed=deferred(),stop=new AbortController(),late=pool.read('late',()=>delayed.promise,stop.signal);await pause();stop.abort();await assert.rejects(late,{name:'AbortError'});delayed.resolve('obsolete');await pause();assert.equal(pool.getMetrics().active,0);
});
test('byte-bounded memory, corruption, failed writes and no-visible/outside states remain explicit',async()=>{
 const f=fixture(),c=catalog([f]),cache=new MemoryCatalogCache(),p=new CatalogAirspaceProvider({cache,fetcher:network(c,[f]),memoryBytes:1});
 const a=await p.load([{bounds:box(2.5,3,50,51),zoom:12}],true);assert.equal(a.state,'AVAILABLE');assert.equal(p.getMetrics().memoryBytes,0);
 assert.equal((await p.load([{bounds:box(2.5,3,50,51),zoom:0}],true)).noVisibleAirspace,true);
 assert.equal((await p.load([{bounds:box(100,101,0,1),zoom:12}],true)).state,'OUTSIDE');
 cache.put=async()=>{throw Error('quota');};cache.records.clear();const failed=await p.load([{bounds:box(2.5,3,50,51),zoom:12}],true);assert.equal(failed.countries[0].error,'CACHE_WRITE_FAILED');
 const bad=new CatalogAirspaceProvider({cache:new MemoryCatalogCache(),fetcher:async url=>url.endsWith('/catalog')?Response.json(c):new Response(f.raw+' ')});assert.equal((await bad.load([{bounds:box(2.5,3,50,51),zoom:12}],true)).state,'UNAVAILABLE');
});
test('safe retention preserves active versions and one rollback without touching other databases',()=>{
 const record=(key,asset,time)=>({key,asset,version:key,raw:'',bytes:10,accessedAt:time});
 const records=[record('current','FR:detail',4),record('previous','FR:detail',3),record('old','FR:detail',2),record('unrelated','BE:detail',1)];
 assert.deepEqual(catalogPruneKeys(records,new Set(['current']),100),['old']);assert.deepEqual(catalogPruneKeys(records,new Set(['current']),5),['previous','old']);
});
const realDir=process.env.BC_AIRSPACE_CATALOG_DIR??'/tmp/bc-airspace-europe-local/2e71dfbd782d0aa10e9bca3f2a3ff8991bfe9e7de616aff008a1245d69b6a44c';
test('47 real exports: full identities, FR/BE/GB/MA rendering inputs, global low zoom, Russia and borders',{skip:!existsSync(realDir+'/catalog.json')},async()=>{
 const c=validateAirspaceCatalog(JSON.parse(readFileSync(realDir+'/catalog.json'))),index=new AirspaceCatalogIndex(c);assert.equal(c.countries.filter(c=>c.status==='AVAILABLE').length,47);
 assert.equal(verifyEuropeCohort(c,'EUROPE_FULL_COVERAGE_REQUIRED',true).length,47);
 const low=index.select([box(-180,180,-90,90)],0);assert.ok(low.every(a=>a.kind==='low'));assert.equal(low.reduce((n,a)=>n+a.count,0),260);
 const lille=index.select([box(3.04,3.09,50.66,50.71)],12);assert.ok(lille.some(a=>a.country==='FR'));assert.ok(!lille.some(a=>a.country==='RU'&&a.kind==='detail'));
 const network=async url=>url.endsWith('/catalog')||url.endsWith('/catalog.json')?Response.json(c):new Response(gunzipSync(readFileSync(realDir+'/'+url.split('/').at(-1))));
 const strict=new CatalogAirspaceProvider({europeVersion:c.version,requireFullCoverage:true,cache:new MemoryCatalogCache(),fetcher:network});
 await strict.load([{bounds:box(3.04,3.09,50.66,50.71),zoom:12}],true);
 assert.equal(strict.getMetrics().catalogVersion,c.version);
 const p=new CatalogAirspaceProvider({cache:new MemoryCatalogCache(),fetcher:network});
 const global=await p.load([{bounds:box(-180,180,-90,90),zoom:0}],true);assert.equal(global.countries.reduce((n,c)=>n+c.data.airspaces.features.length,0),260);assert.ok(p.getMetrics().decodedNetworkBytes<3*1024*1024);assert.ok(p.getMetrics().peakActive<=2);
 for(const entry of c.countries.filter(c=>c.status==='AVAILABLE')){
  const detail=entry.assets.find(a=>a.kind==='detail'),raw=gunzipSync(readFileSync(realDir+'/'+detail.file));assert.equal(sha(raw),detail.version);const d=adaptNationalExport(JSON.parse(raw),entry.country,detail.version);assert.equal(d.airspaces.features.length,detail.count);
  for(const sample of [d.airspaces.features[0],d.airspaces.features.at(-1),d.airspaces.features[Math.floor(d.airspaces.features.length/2)]]){const point=sample.geometry.type==='Polygon'?sample.geometry.coordinates[0][0]:sample.geometry.coordinates[0][0][0],style=getAirspaceCategoryStyle(getAirspaceVisualCategory(sample.properties)),zoom=style.minZoom===0?0:style.minZoom+.01;const hits=index.select([box(point[0]-.00001,point[0]+.00001,Math.max(-90,point[1]-.00001),Math.min(90,point[1]+.00001))],zoom);assert.ok(hits.some(a=>a.country===entry.country),'Real geometric index '+entry.country);}

  if(['FR','BE','GB','MA'].includes(entry.country)){
   const f=JSON.parse(raw).features;assert.deepEqual(d.airspaces.features.map(x=>[x.id,x.geometry]),f.map(x=>[x.properties._id,x.geometry]));
   const result=await p.load([{bounds:box(-180,180,-90,90),zoom:24,context:true}],true);const country=result.countries.find(x=>x.country===entry.country);assert.equal(sha(JSON.stringify(prepareAirspacesForMap(country.data.airspaces,{currentAltitudeMeters:null}))),sha(JSON.stringify(prepareAirspacesForMap(d.airspaces,{currentAltitudeMeters:null}))),'Exact rendering inputs for '+entry.country);
  }
 }
 assert.ok(p.getMetrics().memoryBytes<=p.getMetrics().memoryBudget);
});

test('a partial country failure stays partial, and source-distinct coincident zones are not fused',async()=>{
 const fr=fixture('FR'),be=fixture('BE'),c=catalog([fr,be]);
 const p=new CatalogAirspaceProvider({cache:new MemoryCatalogCache(),fetcher:async url=>url.endsWith('/catalog')?Response.json(c):url.includes('FR.detail')?new Response(fr.raw):new Response('',{status:503})});
 const partial=await p.load([{bounds:box(2.5,3,50,51),zoom:12}],true);assert.ok(partial.partial);assert.equal(partial.countries.find(c=>c.country==='BE').state,'UNAVAILABLE');assert.equal(partial.countries.find(c=>c.country==='FR').data.airspaces.features[0].id,'FR-id');
 const full=new CatalogAirspaceProvider({cache:new MemoryCatalogCache(),fetcher:network(c,[fr,be])});const both=await full.load([{bounds:box(2.5,3,50,51),zoom:12}],true);assert.deepEqual(both.countries.flatMap(c=>c.data.airspaces.features.map(f=>f.id)).sort(),['BE-id','FR-id']);
 const pauseRead=deferred(),stop=new AbortController();const delayed=new CatalogAirspaceProvider({cache:new MemoryCatalogCache(),fetcher:async url=>url.endsWith('/catalog')?Response.json(c):pauseRead.promise});
 const pending=delayed.load([{bounds:box(2.5,3,50,51),zoom:12}],true,stop.signal);await pause();stop.abort();await assert.rejects(pending,{name:'AbortError'});pauseRead.resolve(new Response(fr.raw));await pause();assert.equal(delayed.getMetrics().memoryBytes,0);
});

test('failed detail retrieval retains only validated available low-zoom data with a partial warning',async()=>{
 const low=fixture('FR','low',33),detail=fixture('FR','detail',4),c=catalog([low]);c.countries[0].assets.push(detail.asset);c.countries[0].bands.push({kind:'detail',minZoom:8,maxZoom:null,cells:c.countries[0].bands[0].cells});const {version,...content}=c;c.version=sha(JSON.stringify(content));
 const p=new CatalogAirspaceProvider({cache:new MemoryCatalogCache(),fetcher:async url=>url.endsWith('/catalog')?Response.json(c):url.includes('.low.')?new Response(low.raw):new Response('',{status:503})});
 const result=await p.load([{bounds:box(2.5,3,50,51),zoom:12}],true);assert.ok(result.partial);assert.equal(result.countries[0].state,'STALE');assert.equal(result.countries[0].data.airspaces.features[0].properties.type,33);assert.match(result.countries[0].error,/DETAIL_UNAVAILABLE/);
});

test('pinned Europe transport verifies catalog identity and never falls back to the national provider',async()=>{
 const f=fixture('GL'),c=catalog([f]),prefix=`/api/airspace-r2/airspaces-europe/versions/${c.version}`;
 const load=provider=>provider.load([{bounds:box(2.5,3,50,51),zoom:12}],true);
 const requests=[],legacy={load:async()=>assert.fail('European Preview must never fall back')};
 const provider=new CatalogAirspaceProvider({europeVersion:c.version,legacy,cache:new MemoryCatalogCache(),fetcher:async url=>{
  requests.push(url);
  return url===prefix+'/catalog.json'?Response.json(c):new Response(f.raw);
 }});
 assert.equal((await load(provider)).countries[0].country,'GL');
 assert.deepEqual(requests,[prefix+'/catalog.json',prefix+'/'+f.asset.file]);
 for(const response of [()=>new Response(null,{status:404}),()=>Response.json(catalog([fixture('MA')]))]){
  const unavailable=new CatalogAirspaceProvider({europeVersion:c.version,legacy,cache:new MemoryCatalogCache(),fetcher:async()=>response()});
  assert.equal((await load(unavailable)).state,'UNAVAILABLE');
 }
});

test('active Europe follows a verified version per session, then tries previous and finally the pin', async () => {
 const original=fixture('FR'),updated=fixture('GL');
 const pin=catalog([original]),current=catalog([updated]),checks=[];
 const get=(pointer,badCurrent=false)=>new CatalogAirspaceProvider({
  europeVersion:pin.version,followActive:true,cache:new MemoryCatalogCache(),
  fetcher:async url=>{
   checks.push(url);
   if(url.endsWith('/active.json'))return Response.json(pointer);
   if(url.includes(current.version))return url.endsWith('/catalog.json')?(badCurrent?Response.json(pin):Response.json(current)):new Response(updated.raw);
   if(url.includes(pin.version))return url.endsWith('/catalog.json')?Response.json(pin):new Response(original.raw);
   return new Response(null,{status:404});
  },
 });
 const scopes=[{bounds:box(2.5,3,50,51),zoom:12}];
 const pointer={schema:1,current:current.version,previous:pin.version};
 const active=get(pointer);
 assert.equal((await active.load(scopes,true)).countries[0].country,'GL');
 assert.equal((await active.load(scopes,false)).countries[0].fromCache,true);
 assert.equal(checks.filter(url=>url.endsWith('active.json')).length,1);
 assert.equal((await get(pointer,true).load(scopes,true)).countries[0].country,'FR');
 assert.equal((await get({schema:1,current:'invalid',previous:null}).load(scopes,true)).countries[0].country,'FR');
 assert.equal((await get({schema:1,current:pin.version,previous:current.version}).load(scopes,true)).countries[0].country,'FR');
});

test('Russia exclusion flags border crossings without loading Russia and preserves cached neighbours', async () => {
 const neighbour=fixture('FI'), russia=fixture('RU'), original=catalog([neighbour,russia]);
 const {version:_previous,...body}=original;
 const excludedRussiaCells=buildAirspaceSpatialIndex([poly(3,5,49,52),poly(179,-179,-1,1)]);
 const reduced={...body,excludedRussiaCells,countries:body.countries.map(country=>
  country.country==='RU' ? {...country,status:'UNAVAILABLE',assets:[],bands:[]} : country)};
 const release={...reduced,version:sha(JSON.stringify(reduced))};
 assert.throws(()=>validateAirspaceCatalog({...original,excludedRussiaCells}),/INVALID_EUROPE_RUSSIA_EXCLUSION/);
 const cache=new MemoryCatalogCache(), scope={bounds:box(2.5,4.5,50,51),zoom:12};
 await new CatalogAirspaceProvider({cache,fetcher:network(original,[neighbour,russia])}).load([scope],true);
 const filtered=new CatalogAirspaceProvider({cache,fetcher:async url=>{
  assert.ok(url.endsWith('/catalog'),'No download for excluded Russia or cached Finland');
  return Response.json(release);
 }});
 const result=await filtered.load([scope],true);
 assert.deepEqual(result.countries.map(country=>country.country),['FI']);
 const mask=filtered.getRussiaExclusion();
 assert.ok(mask.intersects(scope.bounds));
 const point=(longitude,latitude=50)=>({longitude,latitude});
 assert.ok(trackIntersectsAirspaceIndex(mask,[point(1),point(7)]));
 assert.ok(trackIntersectsAirspaceIndex(mask,[point(178,0),point(-178,0)]));
 assert.ok(!trackIntersectsAirspaceIndex(mask,[point(-4),point(-2)]));
 assert.deepEqual((await filtered.load([scope],false)).countries.map(country=>country.country),['FI']);
 assert.ok(cache.records.has(`RU:detail:${russia.asset.version}`),'Rollback cache remains intact');
});

test('direct Europe falls back to Vercel for the identical version and verifies cached startup offline', async()=>{
 const direct='https://airspaces.balloon-companion.com';
 const fixtures=EUROPE_COUNTRY_CODES.map(country=>fixture(country));
 const complete=catalog(fixtures), older=catalog(EUROPE_COUNTRY_CODES.map(country=>fixture(country,'detail',33)));
 const filtered=catalog(fixtures.filter(f=>f.asset.country!=='RU'));
 const cache=new MemoryCatalogCache(), requests=[];
 const scope=[{bounds:box(2.5,3,50,51),zoom:12}];
 const options={europeVersion:older.version,followActive:true,directBase:direct,cache};
 const live=new CatalogAirspaceProvider({...options,fetcher:async(url,init)=>{
  requests.push(url);
  if(url.startsWith(direct))assert.equal(init.credentials,'omit');
  if(url.endsWith('/active.json')){
   assert.equal(init.cache,'no-store');
   return url.startsWith(direct)?new Response('bad pointer'):Response.json({schema:1,current:complete.version,previous:older.version});
  }
  assert.ok(url.includes(complete.version));
  if(url.endsWith('/catalog.json'))return Response.json(url.startsWith(direct)?filtered:complete);
  const f=fixtures.find(f=>url.endsWith(f.asset.file));
  assert.ok(f);
  return new Response(url.startsWith(direct)?f.raw+' ':f.raw);
 }});
 const result=await live.load(scope,true);
 assert.equal(result.countries.filter(c=>c.state==='AVAILABLE').length,47);
 assert.ok(result.countries.some(c=>c.country==='RU'&&c.data));
 assert.ok(requests.some(url=>url.startsWith(direct)&&url.includes('RU.detail.')));
 assert.ok(requests.some(url=>url.startsWith('/api/airspace-r2/')&&url.includes('RU.detail.')));
 await cache.prune(new Set(),0);
 const offline=()=>new CatalogAirspaceProvider({...options,fetcher:()=>assert.fail('Offline startup must not fetch')});
 const restored=await offline().load(scope,false);
 assert.equal(restored.manifestFromCache,true);
 assert.equal(restored.countries.filter(c=>c.fromCache).length,47);
 const saved=cache.records.get(EUROPE_LAST_CATALOG_KEY);
 cache.records.set(saved.key,{...saved,raw:saved.raw.replace('"RU"','"ZZ"')});
 assert.equal((await offline().load(scope,false)).state,'UNAVAILABLE');
});


test('interrupted or truncated relay assets are never stored and a complete retry is cached',async()=>{
 const direct='https://airspaces.balloon-companion.com',f=fixture('FR'),complete=catalog(EUROPE_COUNTRY_CODES.map(country=>country==='FR'?f:fixture(country)));
 // Give the other countries disjoint index cells so only FR is requested.
 for(const c of complete.countries.filter(c=>c.country!=='FR'))for(const b of c.bands)b.cells=buildAirspaceSpatialIndex([poly(30,31,20,21)]);
 const {version:_,...content}=complete;complete.version=sha(JSON.stringify(content));
 const cache=new MemoryCatalogCache(),scope=[{bounds:box(2.5,3,50,51),zoom:12}],assetKey=`FR:detail:${f.asset.version}`;
 for(const failure of ['interrupted','truncated','complete']){
  const requests=[];
  const provider=new CatalogAirspaceProvider({cache,europeVersion:complete.version,directBase:direct,fetcher:async url=>{
   requests.push(url);
   if(url.endsWith('/catalog.json'))return Response.json(complete);
   assert.ok(url.includes(complete.version));assert.ok(url.endsWith(f.asset.file));
   if(url.startsWith(direct))throw Error('direct unavailable');
   if(failure==='complete')return new Response(f.raw);
   if(failure==='truncated')return new Response(f.raw.slice(0,-1));
   return new Response(new ReadableStream({start(control){control.enqueue(new TextEncoder().encode(f.raw.slice(0,20)));control.error(Error('connection interrupted'));}}));
  }});
  const result=await provider.load(scope,true);
  assert.ok(requests.some(url=>url.startsWith('/api/airspace-r2/')&&url.endsWith(f.asset.file)));
  assert.equal(cache.records.has(assetKey),failure==='complete');
  assert.equal(result.countries.find(c=>c.country==='FR')?.state,failure==='complete'?'AVAILABLE':'UNAVAILABLE');
 }
 const offline=new CatalogAirspaceProvider({cache,europeVersion:complete.version,directBase:direct,fetcher:()=>assert.fail('offline must not fetch')});
 const result=await offline.load(scope,false);
 assert.equal(result.countries.find(c=>c.country==='FR')?.fromCache,true);
});


test('integrity retry is bounded per European object, bypasses cached transport, and preserves direct priority',async()=>{
 const direct='https://airspaces.balloon-companion.com',f=fixture('FR'),complete=catalog(EUROPE_COUNTRY_CODES.map(country=>country==='FR'?f:fixture(country)));
 for(const c of complete.countries.filter(c=>c.country!=='FR'))for(const b of c.bands)b.cells=buildAirspaceSpatialIndex([poly(30,31,20,21)]);
 const {version:_,...content}=complete;complete.version=sha(JSON.stringify(content));
 const scope=[{bounds:box(2.5,3,50,51),zoom:12}],assetKey=`FR:detail:${f.asset.version}`;
 for(const scenario of ['direct-retry','relay-retry','persistent-corruption','relay-only','cancel-before-retry','cancel-retry','network-error']){
  const cache=new MemoryCatalogCache(),calls=[],client=new AbortController();
  const prior=fixture('FR','detail',33),priorKey=`FR:detail:${prior.asset.version}`;
  await cache.put({key:priorKey,asset:'FR:detail',version:prior.asset.version,raw:prior.raw,bytes:prior.raw.length,accessedAt:1});
  const provider=new CatalogAirspaceProvider({cache,europeVersion:complete.version,directBase:scenario==='relay-only'||scenario==='cancel-before-retry'||scenario==='cancel-retry'||scenario==='network-error'?undefined:direct,fetcher:async(url,init)=>{
   if(url.endsWith('/catalog.json'))return Response.json(complete);
   assert.ok(url.includes(complete.version));assert.ok(url.endsWith(f.asset.file));
   calls.push({direct:url.startsWith(direct),cache:init.cache});
   if(scenario==='network-error')throw Error('network unavailable');
   if(scenario==='cancel-before-retry'){client.abort();return new Response(f.raw.slice(0,-1));}
   if(scenario==='cancel-retry'&&calls.length===2){client.abort();throw Error('cancelled');}
   if(scenario==='direct-retry'&&calls.length===2)return new Response(f.raw);
   if(scenario==='relay-retry'&&url.startsWith(direct))throw Error('direct unavailable');
   if(scenario==='relay-retry'&&calls.length===3)return new Response(f.raw);
   if(scenario==='relay-only'&&calls.length===2)return new Response(f.raw);
   // A valid-length altered payload exercises SHA, a shortened one exercises size.
   return new Response(calls.length===1?f.raw.slice(0,-1):f.raw.replace('Zone FR','Zone XX'));
  }});
  const result=scenario.startsWith('cancel-')?await assert.rejects(provider.load(scope,true,client.signal),{name:'AbortError'}):await provider.load(scope,true);
  const recovered=['direct-retry','relay-retry','relay-only'].includes(scenario);
  if(result)assert.equal(result.countries.find(c=>c.country==='FR')?.state,recovered?'AVAILABLE':'UNAVAILABLE',scenario);
  assert.equal(cache.records.has(assetKey),recovered,scenario);
  assert.equal(cache.records.get(priorKey)?.raw,prior.raw,scenario);
  const expectedCalls={
   'direct-retry':[{direct:true,cache:'default'},{direct:true,cache:'no-store'}],
   'relay-retry':[{direct:true,cache:'default'},{direct:false,cache:'no-store'},{direct:false,cache:'no-store'}],
   'persistent-corruption':[{direct:true,cache:'default'},{direct:true,cache:'no-store'},{direct:false,cache:'no-store'}],
   'relay-only':[{direct:false,cache:'no-store'},{direct:false,cache:'no-store'}],
   'cancel-before-retry':[{direct:false,cache:'no-store'}],
   'cancel-retry':[{direct:false,cache:'no-store'},{direct:false,cache:'no-store'}],
   'network-error':[{direct:false,cache:'no-store'}],
  };
  assert.deepEqual(calls,expectedCalls[scenario],scenario);
 }
});

test('truncated European catalog is retried once on the same version before replacing verified offline catalog',async()=>{
 const f=fixture('FR'),complete=catalog([f]),old=catalog([fixture('FR','detail',33)]),cache=new MemoryCatalogCache();
 const saved={key:EUROPE_LAST_CATALOG_KEY,asset:EUROPE_LAST_CATALOG_KEY,version:old.version,raw:JSON.stringify(old),bytes:Buffer.byteLength(JSON.stringify(old)),accessedAt:1};
 await cache.put(saved);
 for(const recover of [false,true]){
  let attempts=0;
  const p=new CatalogAirspaceProvider({europeVersion:complete.version,cache,fetcher:async(url,init)=>{
   assert.ok(url.includes(complete.version));assert.equal(init.cache,'no-store');
   if(url.endsWith('/catalog.json')){
    attempts++;
    if(attempts===2&&recover)return Response.json(complete);
    return new Response(JSON.stringify(complete).slice(0,-1));
   }
   return new Response(f.raw);
  }});
  const result=await p.load([{bounds:box(2.5,3,50,51),zoom:12}],true);
  assert.equal(attempts,2);
  assert.equal(cache.records.get(EUROPE_LAST_CATALOG_KEY)?.version,recover?complete.version:old.version);
  assert.equal(result.state,recover?'AVAILABLE':'UNAVAILABLE');
 }
});

for(const directBase of [undefined,'https://airspaces.balloon-companion.com']){
test(`strict Europe rejects a hashed 46-country release before using the complete previous version (${directBase?'direct':'relay only'})`, async()=>{
 const fixtures=EUROPE_COUNTRY_CODES.map(country=>fixture(country));
 const complete=catalog(fixtures), filtered=catalog(fixtures.filter(f=>f.asset.country!=='RU'));
 const dataRequests=[];
 const p=new CatalogAirspaceProvider({directBase,requireFullCoverage:true,europeVersion:complete.version,followActive:true,cache:new MemoryCatalogCache(),
  fetcher:async url=>{
   if(url.endsWith('/active.json'))return Response.json({schema:1,current:filtered.version,previous:complete.version});
   if(url.endsWith('/catalog.json'))return Response.json(url.includes(filtered.version)?filtered:complete);
   dataRequests.push(url);
   return new Response(fixtures.find(f=>url.endsWith(f.asset.file)).raw);
  }});
 assert.equal((await p.load([{bounds:box(2.5,3,50,51),zoom:12}],true)).state,'AVAILABLE');
 assert.ok(dataRequests.length);
 assert.ok(dataRequests.every(url=>url.includes(complete.version)&&!url.includes(filtered.version)));
});
}
