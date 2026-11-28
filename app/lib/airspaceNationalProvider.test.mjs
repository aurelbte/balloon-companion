import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {NATIONAL_ADAPTER_VERSION,adaptNationalExport} from './airspaceNationalDataset.ts';
import {MemoryNationalCache,NationalAirspaceProvider,NATIONAL_CACHE_FRESH_MS} from './airspaceNationalProvider.ts';
const at={FR:[3,50],BE:[4.35,50.85],GB:[-.12,51.5],MA:[-7.98,31.63]};
function fixtures(){const files={},entries=[];
 for(const c of ['FR','BE','GB','MA']){const [x,y]=at[c];const raw=JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',id:1,geometry:{type:'Polygon',coordinates:[[[x,y],[x+.2,y],[x+.2,y+.2],[x,y+.2],[x,y]]]},properties:{_id:c+'-id',name:c+' SIV TEST',country:c,type:33,lowerLimit:{value:0,unit:1,referenceDatum:0},upperLimit:{value:100,unit:6,referenceDatum:2}}}]});const version=createHash('sha256').update(raw).digest('hex'),data=adaptNationalExport(JSON.parse(raw),c,version);files[c]={raw,version};entries.push({country:c,version,bytes:Buffer.byteLength(raw),count:1,bounds:data.bounds,sourceUpdatedAt:null,localFileModifiedAt:'2026-11-28T00:00:00Z'});}
 return{files,manifest:{schema:1,adapter:NATIONAL_ADAPTER_VERSION,checkedAt:1000,entries,missing:[]}};
}
const bounds={west:3.02,east:3.1,south:50.02,north:50.1};
function network(f){const calls=[];return{calls,fetcher:async url=>{calls.push(url);if(url.endsWith('/manifest'))return Response.json(f.manifest);const c=/\/([a-z]+)\?/.exec(url)?.[1].toUpperCase();return new Response(f.files[c].raw);}};}

test('national provider coalesces identical reads, validates SHA and version, and cold reloads offline from separate cache',async()=>{
 const f=fixtures(),cache=new MemoryNationalCache(),n=network(f),p=new NationalAirspaceProvider({cache,fetcher:n.fetcher,now:()=>1000});
 const [a,b]=await Promise.all([p.load(bounds,true),p.load(bounds,true)]);assert.equal(n.calls.length,2);assert.equal(a.state,'AVAILABLE');assert.equal(a.countries[0].data.airspaces.features[0].id,'FR-id');assert.equal(b.state,'AVAILABLE');
 const offline=new NationalAirspaceProvider({cache,fetcher:()=>assert.fail('No offline network call'),now:()=>1000});const cold=await offline.load(bounds,false);assert.equal(cold.countries[0].data.airspaces.features.length,1);assert.equal(cold.state,'AVAILABLE');assert.equal(cold.countries[0].fromCache,true);
 const aged=new NationalAirspaceProvider({cache,fetcher:()=>assert.fail('offline'),now:()=>1000+NATIONAL_CACHE_FRESH_MS+1});assert.equal((await aged.load(bounds,false)).state,'STALE');
 assert.ok([...cache.records.keys()][0].includes(f.files.FR.version));
});

test('missing datasets, empty offline cache and outside footprints never mean unrestricted airspace',async()=>{
 const p=new NationalAirspaceProvider({cache:new MemoryNationalCache(),fetcher:()=>assert.fail('offline'),now:()=>1000});
 assert.equal((await p.load(bounds,false)).state,'UNAVAILABLE');assert.equal((await p.load({west:120,east:121,south:-20,north:-19},false)).state,'OUTSIDE');
 const f=fixtures();f.manifest.entries=f.manifest.entries.filter(e=>e.country!=='FR');f.manifest.missing=['FR'];const n=network(f),q=new NationalAirspaceProvider({cache:new MemoryNationalCache(),fetcher:n.fetcher,now:()=>1000});const r=await q.load(bounds,true);assert.equal(r.state,'UNAVAILABLE');assert.equal(r.countries.find(c=>c.country==='FR').error,'EXPORT_MISSING');
});

test('new versions cannot reuse old cache silently; interrupted or corrupt deliveries retain only explicitly stale validated data',async()=>{
 const f=fixtures(),cache=new MemoryNationalCache(),n=network(f),p=new NationalAirspaceProvider({cache,fetcher:n.fetcher,now:()=>1000});await p.load(bounds,true);
 f.manifest.entries.find(e=>e.country==='FR').version='b'.repeat(64);const broken=network(f),q=new NationalAirspaceProvider({cache,fetcher:broken.fetcher,now:()=>1000+NATIONAL_CACHE_FRESH_MS});
 const r=await q.load(bounds,true);assert.equal(r.state,'STALE');assert.equal(r.countries[0].data.version,f.files.FR.version);assert.equal(r.countries[0].error,'HASH_MISMATCH');
 const fresh=new NationalAirspaceProvider({cache:new MemoryNationalCache(),fetcher:broken.fetcher,now:()=>1000});assert.equal((await fresh.load(bounds,true)).state,'UNAVAILABLE');
});

test('cache write failure does not prevent valid online display but does not promise offline persistence',async()=>{
 const f=fixtures(),cache=new MemoryNationalCache(),n=network(f);cache.put=async()=>{throw new Error('QuotaExceeded');};
 const p=new NationalAirspaceProvider({cache,fetcher:n.fetcher,now:()=>1000}),r=await p.load(bounds,true);assert.equal(r.state,'AVAILABLE');assert.equal(r.countries[0].error,'CACHE_WRITE_FAILED');
 const cold=new NationalAirspaceProvider({cache,fetcher:()=>assert.fail('offline'),now:()=>1000});assert.equal((await cold.load(bounds,false)).state,'UNAVAILABLE');
});

test('manifest/adapter mismatch and cross-country cache corruption are refused',async()=>{
 const f=fixtures();f.manifest.adapter='other';const n=network(f),cache=new MemoryNationalCache();assert.equal((await new NationalAirspaceProvider({cache,fetcher:n.fetcher,now:()=>1000}).load(bounds,true)).state,'UNAVAILABLE');
 f.manifest.adapter=NATIONAL_ADAPTER_VERSION;cache.records.set('FR:'+f.files.FR.version,{country:'GB',version:f.files.FR.version,raw:f.files.FR.raw,checkedAt:1000});await cache.putManifest(f.manifest);
 const r=await new NationalAirspaceProvider({cache,fetcher:n.fetcher,now:()=>1000}).load(bounds,true);assert.equal(r.countries[0].data.country,'FR');assert.equal(r.countries[0].fromCache,false);
});
