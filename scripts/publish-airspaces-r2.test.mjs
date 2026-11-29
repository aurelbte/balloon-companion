import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir,homedir} from 'node:os';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {buildAirspacePlan,validateAirspacePlan,publishAirspacePlan,rollbackAirspaces,refreshAirspaces,createAirspacePublicVerifier,readAirspacePlan} from './publish-airspaces-r2.mjs';
const date='2026-11-28T12:00:00.000Z';
class Store{
 objects=new Map();writes=[];failKey=null;
 async get(k){const v=this.objects.get(k);return v?{...v,body:Buffer.from(v.body)}:null;}
 async put(i,c){if(this.failKey===i.key)throw Error('SIMULATED_INTERRUPTION');const old=this.objects.get(i.key);if(c.IfNoneMatch&&old||c.IfMatch&&old?.etag!==c.IfMatch)throw Error('PRECONDITION_FAILED');this.objects.set(i.key,{...i,body:Buffer.from(i.body),etag:JSON.stringify(this.writes.length)});this.writes.push(i.key);}
}
async function fixture(){const source=await mkdtemp(join(tmpdir(),'bc-airspace-r2-'));for(const country of ['FR','BE','GB','MA'])await writeFile(join(source,country.toLowerCase()+'_asp.geojson'),JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Polygon',coordinates:[[[3,50],[4,50],[4,51],[3,51],[3,50]]]},properties:{_id:country,country,name:country,type:33,lowerLimit:{value:0,unit:1,referenceDatum:0},upperLimit:{value:100,unit:6,referenceDatum:2}}}]}));return source;}
async function changeSource(source){const path=join(source,'fr_asp.geojson'),raw=JSON.parse(await readFile(path,'utf8'));raw.features[0].properties.name+=' changed';await writeFile(path,JSON.stringify(raw));}
const approved={redistributionApproved:true,verifyPublic:async()=>{}};
test('four validated gzip objects, deterministic plan, corruption and default gates',async()=>{
 const source=await fixture();try{const p=await buildAirspacePlan({source,createdAt:date,acquiredAt:date}),q=await buildAirspacePlan({source,createdAt:date,acquiredAt:date});assert.equal(p.reference.sha256,q.reference.sha256);assert.equal(p.items.length,4);validateAirspacePlan(p);
 await assert.rejects(publishAirspacePlan(p,new Store()),/REDISTRIBUTION/);
 await assert.rejects(publishAirspacePlan(p,new Store(),{redistributionApproved:true}),/CORS_VERIFIER/);
 const unknown=await buildAirspacePlan({source,createdAt:date});await assert.rejects(publishAirspacePlan(unknown,new Store(),approved),/ACQUISITION/);
 p.items[0].body[10]^=1;assert.throws(()=>validateAirspacePlan(p),/INTEGRITY/);
 let calls=0;assert.deepEqual(await refreshAirspaces({acquire:()=>calls++}),{status:'DISABLED'});assert.equal(calls,0);
 }finally{await rm(source,{recursive:true});}
});
test('interruption, resume, manifest last, public CORS failure, conditional commit and rollback',async()=>{
 const source=await fixture();try{const p=await buildAirspacePlan({source,createdAt:date,acquiredAt:date}),store=new Store();store.failKey=p.items[2].key;
 await assert.rejects(publishAirspacePlan(p,store,approved),/INTERRUPTION/);assert.equal(await store.get('airspaces/active.json'),null);assert.equal(await store.get(p.manifestItem.key),null);
 store.failKey=null;await assert.rejects(publishAirspacePlan(p,store,{...approved,verifyPublic:async()=>{throw Error('CORS');}}),/CORS/);assert.equal(await store.get('airspaces/active.json'),null);
 await publishAirspacePlan(p,store,approved);assert.equal(store.writes.filter(k=>k===p.items[0].key).length,1);assert.equal(store.writes.at(-2),p.manifestItem.key);assert.equal(store.writes.at(-1),'airspaces/active.json');
 await changeSource(source);const q=await buildAirspacePlan({source,createdAt:'2026-11-29T12:00:00.000Z',acquiredAt:date});await publishAirspacePlan(q,store,approved);await rollbackAirspaces(store,approved);
 assert.equal(JSON.parse((await store.get('airspaces/active.json')).body).current.version,p.manifest.version);
 // A mismatched existing object is never overwritten.
 store.objects.get(q.items[0].key).body=Buffer.from('corrupt');await assert.rejects(publishAirspacePlan(q,store,approved),/REMOTE_INTEGRITY/);
 }finally{await rm(source,{recursive:true});}
});
test('concurrent active pointer edit cannot be silently overwritten',async()=>{
 const source=await fixture();try{const p=await buildAirspacePlan({source,createdAt:date,acquiredAt:date}),store=new Store();await publishAirspacePlan(p,store,approved);
 await changeSource(source);const q=await buildAirspacePlan({source,createdAt:'2026-11-29T12:00:00.000Z',acquiredAt:date});await assert.rejects(publishAirspacePlan(q,store,{...approved,verifyPublic:async()=>{store.objects.get('airspaces/active.json').etag='changed';}}),/PRECONDITION/);
 assert.equal(JSON.parse((await store.get('airspaces/active.json')).body).current.version,p.manifest.version);
 }finally{await rm(source,{recursive:true});}
});
test('public verifier checks decoded body, Content-Encoding and CORS without bucket changes',async()=>{
 const source=await fixture();try{const p=await buildAirspacePlan({source,createdAt:date}),config={publicBase:'https://test.invalid',origins:['https://bc.invalid']};
 const {gunzipSync}=await import('node:zlib');const fetcher=async (url,init)=>{if(init?.method==='OPTIONS')return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':config.origins[0],'Access-Control-Allow-Methods':'GET, HEAD','Access-Control-Allow-Headers':'If-None-Match'}});const i=p.items.find(i=>url.endsWith(i.key));return new Response(gunzipSync(i.body),{headers:{'Content-Type':i.contentType,'Content-Encoding':'gzip','Cache-Control':i.cacheControl,'Access-Control-Allow-Origin':config.origins[0]}});};
 await createAirspacePublicVerifier(config,fetcher)(p.items);
 await assert.rejects(createAirspacePublicVerifier(config,async()=>new Response('no',{headers:{}}))(p.items),/CORS/);
 }finally{await rm(source,{recursive:true});}
});
const available=['FR','BE','GB','MA'].every(c=>existsSync(join(homedir(),'Downloads',c.toLowerCase()+'_asp.geojson')));
test('real four exports: validate complete compressed inventory locally, no R2', {skip:!available&&'Local exports unavailable'},async()=>{const p=await buildAirspacePlan({createdAt:date});validateAirspacePlan(p);assert.deepEqual(p.manifest.entries.map(e=>e.count),[1729,253,1189,89]);assert.equal(p.manifest.airac.cycle,null);});

test('frozen staging resume and disabled-by-default refresh never publish',async()=>{
 const source=await fixture();try{const p=await buildAirspacePlan({source,createdAt:date}),{mkdir}=await import('node:fs/promises');
 const root=join(source,'frozen');await mkdir(root);for(const i of p.items)await writeFile(join(root,i.key.split('/').at(-1)),i.body);await writeFile(join(root,'manifest.json'),p.manifestItem.body);
 const loaded=await readAirspacePlan(root);assert.equal(loaded.reference.sha256,p.reference.sha256);
 let reviewed=0;const r=await refreshAirspaces({enabled:true,acquire:async()=>source,prepare:async()=>loaded,review:async()=>{reviewed++;}});assert.equal(r.status,'AWAITING_MANUAL_PUBLICATION');assert.equal(reviewed,1);
 }finally{await rm(source,{recursive:true});}
});

test('dedicated S3 adapter reuses safe configuration and conditional headers without bucket administration',async()=>{
 const {readAirspaceR2Config,createAirspaceR2Store}=await import('./publish-airspaces-r2.mjs');
 const env={R2_ACCOUNT_ID:'a'.repeat(32),R2_ACCESS_KEY_ID:'test-only-id',R2_SECRET_ACCESS_KEY:'test-only-secret',R2_BUCKET_AIRSPACES:'bc-airspace-test',R2_AIRSPACES_PUBLIC_BASE_URL:'https://public.invalid',R2_AIRSPACES_CORS_ORIGINS:'https://bc.invalid'};
 const config=readAirspaceR2Config(env);assert.equal(config.prefix,'airspaces');assert.equal(config.bucket,'bc-airspace-test');assert.throws(()=>readAirspaceR2Config({...env,R2_BUCKET_FLIGHT_TRACKS:config.bucket}),/PRIVATE_FLIGHT_TRACK/);
 const commands=[],client={send:async command=>{commands.push(command);if(command.constructor.name==='GetObjectCommand')return{Body:{transformToByteArray:async()=>new Uint8Array([1,2])},ETag:'"etag"',ContentType:'application/json',CacheControl:'no-store'};return{};}};
 const store=createAirspaceR2Store(config,client);await store.put({key:'airspaces/active.json',body:Buffer.from('{}'),contentType:'application/json',cacheControl:'no-store'},{IfMatch:'"previous"'});
 assert.equal(commands[0].input.IfMatch,'"previous"');assert.equal(commands[0].input.Bucket,config.bucket);assert.equal((await store.get('airspaces/active.json')).etag,'"etag"');assert.deepEqual(commands.map(c=>c.constructor.name),['PutObjectCommand','GetObjectCommand']);
});

test('unchanged source bytes never create a new remote version, even with newer acquisition metadata',async()=>{
 const source=await fixture();try{const p=await buildAirspacePlan({source,createdAt:date,acquiredAt:date}),store=new Store();await publishAirspacePlan(p,store,approved);const before=store.writes.length;
 const q=await buildAirspacePlan({source,createdAt:'2026-11-29T12:00:00.000Z',acquiredAt:'2026-11-29T12:00:00.000Z'});assert.notEqual(q.reference.sha256,p.reference.sha256);const result=await publishAirspacePlan(q,store,approved);assert.equal(result.reason,'CONTENT_UNCHANGED');assert.equal(store.writes.length,before);
 }finally{await rm(source,{recursive:true});}
});
