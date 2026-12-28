import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {verifyPublicRelease} from './verify-openaip-europe-public.mjs';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {buildAirspaceCatalog} from './build-airspace-catalog.mjs';
import {runEuropeJob,createEuropeStore,scopedEuropeCredentials,validateRelayLimit,verifyEuropeR2Read,warnRelaySize} from './run-openaip-europe.mjs';
import {EUROPE_COUNTRY_CODES,prepareAirspaceEuropeDryRun,verifyEuropeCohort} from './prepare-airspace-europe-r2.mjs';
import {refreshEuropeDryRun,switchEuropePointer,verifyEuropeCoverage} from './refresh-airspace-europe.mjs';

import {verifyEuropeCohort as productionCohort} from '../app/lib/airspaceEuropeRelease.ts';

test('publication shares the exact production cohort',()=>{
 assert.equal(verifyEuropeCohort,productionCohort);
 const countries=EUROPE_COUNTRY_CODES.map(country=>({country,status:'AVAILABLE'}));
 assert.equal(verifyEuropeCohort({countries},'FULL',true).length,47);
 const withoutRussia=countries.filter(c=>c.country!=='RU');
 for(const invalid of [countries.slice(1),withoutRussia,[...withoutRussia,countries[0]],[...withoutRussia,{country:'ZZ',status:'AVAILABLE'}],[...countries,{country:'ZZ',status:'UNAVAILABLE'}]]){
  assert.throws(()=>verifyEuropeCohort({countries:invalid},'FULL',true),/FULL/);
 }
 const reduced={countries:withoutRussia,excludedRussiaCells:['cell']};
 assert.equal(verifyEuropeCohort(reduced).length,46);
 assert.throws(()=>verifyEuropeCohort(reduced,'FULL',true),/FULL/);
});

const historicalUnavailableCodes='AD AX GG GI JE LI MC ME SJ SM UA VA XK'.split(' ');
const historicalCountries=()=>[
 ...EUROPE_COUNTRY_CODES.map(country=>({country,status:'AVAILABLE'})),
 ...historicalUnavailableCodes.map(country=>({country,status:'UNAVAILABLE'})),
];

test('strict coverage accepts 47 available and 13 historical unavailable countries',()=>{
 const countries=historicalCountries();
 assert.equal(countries.length,60);
 assert.equal(verifyEuropeCohort({countries},'FULL',true).length,47);
});

test('strict coverage refuses an unavailable mandatory country including Russia',()=>{
 const countries=historicalCountries();
 countries.find(c=>c.country==='RU').status='UNAVAILABLE';
 assert.equal(countries.filter(c=>c.status==='AVAILABLE').length,46);
 assert.throws(()=>verifyEuropeCohort({countries},'FULL',true),/FULL/);
});

test('coverage refuses duplicate and contradictory statuses',()=>{
 const countries=historicalCountries();
 for(const row of [{country:'AD',status:'UNAVAILABLE'},{country:'RU',status:'UNAVAILABLE'},{country:'FR',status:'AVAILABLE'}]){
  assert.throws(()=>verifyEuropeCohort({countries:[...countries,row]},'FULL',true),/FULL/);
  assert.throws(()=>verifyEuropeCohort({countries:[...countries,row]},'FULL'),/FULL/);
 }
 countries.find(c=>c.country==='AD').status='UNKNOWN';
 assert.throws(()=>verifyEuropeCohort({countries},'FULL',true),/FULL/);
});

const sha=b=>createHash('sha256').update(b).digest('hex');
test('daily replay checks the entire cohort, handles 429, and switches and rolls back only complete local versions',async t=>{
 const root=await mkdtemp(join(tmpdir(),'bc-europe-refresh-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const source=join(root,'raw'),output=join(root,'r2');await mkdir(output);
 const raws=new Map(),rows=[];
 for(const country of EUROPE_COUNTRY_CODES){
  const raw=Buffer.from(JSON.stringify({type:'FeatureCollection',features:[{
   type:'Feature',properties:{_id:country,country,name:country,type:4,lowerLimit:{value:0,unit:1,referenceDatum:0},upperLimit:{value:100,unit:6,referenceDatum:2}},
   geometry:{type:'Polygon',coordinates:[[[2,49],[4,49],[4,51],[2,51],[2,49]]]},
  }]}));
  const hash=sha(raw),folder=join(source,'datasets',country);await mkdir(folder,{recursive:true});await writeFile(join(folder,hash+'.geojson'),raw);
  const url=`https://storage.openaip.net/openaip-system-exports/${country.toLowerCase()}_asp.geojson`;
  raws.set(url,raw);
  rows.push({country,name:country,url,sha256:hash,bytes:raw.length,count:1,acquisition:{status:200,etag:'"known"',completedAt:'2026-11-29T00:00:00.000Z'}});
 }
 for(const country of historicalUnavailableCodes){
  rows.push({country,name:country,url:`https://storage.openaip.net/openaip-system-exports/${country.toLowerCase()}_asp.geojson`,acquisition:{status:404}});
 }
 await writeFile(join(source,'audit.json'),JSON.stringify({rows}));
 const baseline=await buildAirspaceCatalog({source,output:join(root,'catalogs')});
 const waits=[],failure=[],events=[];
 let requests=0;
 const options={source,baseline:baseline.directory,output,pause:async ms=>waits.push(ms),notify:r=>failure.push(r),log:r=>events.push(r)};
 const retry=await refreshEuropeDryRun({...options,fetcher:async(url,{headers})=>{
  assert.equal(headers['If-None-Match'],'"known"');
  return ++requests===1?new Response(null,{status:429,headers:{'Retry-After':'2'}}):new Response(null,{status:304});
 }});
 assert.equal(retry.status,'UNCHANGED');assert.equal(requests,48);assert.deepEqual(waits,[2000]);assert.equal(failure.length,0);
 assert.equal(events.filter(x=>x.event==='DATASET_CHECKED').length,47);
 const first=await switchEuropePointer(output,{current:baseline.version,previous:null,expected:null});
 const pointer=join(output,'airspaces-europe','active.json');
 await assert.rejects(refreshEuropeDryRun({...options,fetcher:async()=>new Response(null,{status:429,headers:{'Retry-After':'900'}})}),/HTTP_429/);
 assert.equal(failure.at(-1).code,'OPENAIP_AL_HTTP_429');
 await assert.rejects(refreshEuropeDryRun({...options,fetcher:async()=>new Response(null,{status:404})}),/HTTP_404/);
 assert.deepEqual(JSON.parse(await readFile(pointer)),first);
 const changed=await refreshEuropeDryRun({...options,fetcher:async url=>{
  if(!url.endsWith('/ma_asp.geojson'))return new Response(null,{status:304});
  const data=JSON.parse(raws.get(url));data.features[0].properties.name='MA corrigé';
  return Response.json(data);
 }});
 assert.equal(changed.status,'READY');assert.equal(changed.changed,1);assert.notEqual(changed.version,baseline.version);
 await assert.rejects(switchEuropePointer(output,{current:changed.version,previous:baseline.version,expected:null}),/POINTER_CONFLICT/);
 const second=await switchEuropePointer(output,{current:changed.version,previous:baseline.version,expected:baseline.version});
 const rolledBack=await switchEuropePointer(output,{current:second.previous,previous:second.current,expected:second.current});
 assert.equal(rolledBack.current,first.current);
 await writeFile(join(output,'airspaces-europe','versions',changed.version,'NOTICE.txt'),'corrupt');
 await assert.rejects(switchEuropePointer(output,{current:changed.version,previous:first.current,expected:first.current}),/STAGED_OBJECT_MISMATCH/);
 assert.deepEqual(JSON.parse(await readFile(pointer)),rolledBack);
 const original=JSON.parse(await readFile(join(baseline.directory,'catalog.json')));
 const bad=structuredClone(original);bad.countries.find(c=>c.status==='AVAILABLE').bands[0].cells=[];
 assert.throws(()=>verifyEuropeCoverage(original,bad),/SPATIAL_REGRESSION/);
 bad.countries=bad.countries.filter(c=>c.country!=='RU');assert.throws(()=>verifyEuropeCoverage(original,bad),/COHORT_INCOMPLETE/);

 // Exercise the scheduled job and the actual S3 command adapter without network.
 const objects=new Map();
 const base=await prepareAirspaceEuropeDryRun(baseline.directory);
 for(const item of base.objects){
  const body=await readFile(join(baseline.directory,item.key.split('/').at(-1))).catch(async error=>{
   if(!item.key.endsWith('/NOTICE.txt'))throw error;
   return readFile(join(output,item.key));
  });
  objects.set(item.key,{...item,body,etag:sha(body)});
 }
 const puts=[];
 const pointerKey='airspaces-europe/active.json';
 const precondition=()=>Object.assign(Error('precondition'),{$metadata:{httpStatusCode:412}});
 let fight=false,loseAck=false;
 const store=createEuropeStore({bucket:'synthetic-bucket'},{async send(command){
  const {Key:key,Body:body,ContentType:contentType,ContentEncoding:contentEncoding,CacheControl:cacheControl,IfMatch,IfNoneMatch}=command.input;
  const old=objects.get(key);
  if(command.constructor.name==='GetObjectCommand'){
   assert.ok(old);
   return {Body:{transformToByteArray:async()=>old.body},ETag:old.etag,ContentType:old.contentType,ContentEncoding:old.contentEncoding,CacheControl:old.cacheControl};
  }
  puts.push({key,IfMatch,IfNoneMatch});
  if(key===pointerKey&&fight)throw precondition();
  if((IfNoneMatch&&old)||(IfMatch&&IfMatch!==old?.etag))throw precondition();
  objects.set(key,{body,contentType,contentEncoding,cacheControl,etag:sha(body)});
  if(key===pointerKey&&loseAck)throw Error('connection lost');
 }});
 const catalogKey=`airspaces-europe/versions/${baseline.version}/catalog.json`;
 const publicCatalog=async key=>{
  assert.equal(key,catalogKey);
  return objects.get(key);
 };
 assert.deepEqual(await verifyEuropeR2Read(baseline.version,store.read,publicCatalog),
  {status:'R2_READ_VERIFIED',version:baseline.version,publicationPerformed:false});
 await assert.rejects(verifyEuropeR2Read(baseline.version,store.read,async key=>({...await publicCatalog(key),body:Buffer.from('{}')})),
  /EUROPE_REMOTE_INTEGRITY_OR_METADATA/);
 assert.equal(puts.length,0);
 const identical=async url=>new Response(raws.get(url),{headers:{'Content-Type':'application/geo+json'}});
 const revised=async url=>{
  const data=JSON.parse(raws.get(url));
  if(url.endsWith('/ma_asp.geojson'))data.features[0].properties.name='MA corrigé';
  return Response.json(data);
 };
 const job={pin:baseline.version,readPublic:async key=>objects.get(key)??null,store,
  verifyPublic:async items=>{for(const item of items)assert.deepEqual(item.body,objects.get(item.key)?.body);},
  fetcher:identical,now:()=>Date.parse("2026-12-01T04:00:00Z")};
 const replay=await runEuropeJob(job);
 assert.equal(replay.status,'UNCHANGED');
 assert.equal(replay.relayMaxBytes,5_609_115);
 assert.equal(puts.length,0);
 const relayMaxBytes=replay.largestRelayBytes-1;
 assert.equal((await runEuropeJob({...job,relayMaxBytes})).relayCompatible,false);
 assert.equal((await runEuropeJob({...job,relayMaxBytes:replay.largestRelayBytes})).relayCompatible,true);
 const relayEvents=[];
 await assert.rejects(runEuropeJob({...job,mode:'publish',relayMaxBytes,log:event=>relayEvents.push(event)}),/VERCEL_RELAY_SIZE_LIMIT/);
 assert.deepEqual(relayEvents.at(-1),{event:'OPENAIP_EUROPE_RELAY_SIZE_REFUSED',largestRelayBytes:replay.largestRelayBytes,relayMaxBytes});
 assert.equal(puts.length,0);
 assert.equal((await runEuropeJob({...job,mode:'publish'})).status,'BOOTSTRAPPED');
 assert.deepEqual(puts[0],{key:pointerKey,IfNoneMatch:'*',IfMatch:undefined});
 const unchangedWrite=await runEuropeJob({...job,mode:'publish'});
 assert.equal(unchangedWrite.status,'UNCHANGED');
 assert.equal(unchangedWrite.current,baseline.version);
 assert.equal(unchangedWrite.previous,null);
 assert.equal(replay.current,undefined);
 assert.equal(replay.previous,undefined);
 assert.equal(puts.length,1);
 const activeBeforeRefusal=objects.get(pointerKey);
 const revisedReplay=await runEuropeJob({...job,fetcher:revised});
 await assert.rejects(runEuropeJob({...job,mode:'publish',fetcher:revised,relayMaxBytes:revisedReplay.largestRelayBytes-1}),/VERCEL_RELAY_SIZE_LIMIT/);
 assert.equal(puts.length,1);
 assert.deepEqual(objects.get(pointerKey),activeBeforeRefusal);
 await assert.rejects(runEuropeJob({...job,mode:'publish',fetcher:revised,verifyPublic:async()=>{throw Error('CORS_FAILED');}}),/CORS_FAILED/);
 assert.equal(JSON.parse(objects.get(pointerKey).body).current,baseline.version);
 fight=true;
 await assert.rejects(runEuropeJob({...job,mode:'publish',fetcher:revised}),/POINTER_CONFLICT/);
 fight=false;loseAck=true;
 const published=await runEuropeJob({...job,mode:'publish',fetcher:revised});
 assert.equal(published.status,'PUBLISHED');
 assert.equal(published.previous,baseline.version);
 assert.equal(puts.at(-2).key,`airspaces-europe/versions/${published.current}/catalog.json`);
 assert.equal(puts.at(-1).key,pointerKey);
 assert.ok(puts.at(-1).IfMatch);
 const beforeRollback=objects.get(pointerKey),writesBeforeRollback=puts.length;
 const verifyAfterSwitch=(result,truncate=false)=>verifyPublicRelease({
  status:result.status,expected:{schema:1,current:result.current,previous:result.previous},
  base:'https://public.invalid',pause:()=>assert.fail('integrity failure must not retry'),
  fetcher:async url=>{
   const key=url.slice(url.indexOf('airspaces-europe/'));
   const item=objects.get(key);
   const body=item.contentEncoding==='gzip'?gunzipSync(item.body):item.body;
   const headers={'content-type':item.contentType,'cache-control':url.startsWith('https://public.invalid')?item.cacheControl:'no-store'};
   return new Response(truncate&&key.includes('RU.detail.')?body.subarray(0,-1):body,{headers});
  },
 });
 await verifyAfterSwitch(published);
 await assert.rejects(verifyAfterSwitch(published,true),error=>error.message==='PUBLIC_RU_SIZE'&&error.failure.switched);
 assert.equal(puts.length,writesBeforeRollback);
 assert.deepEqual(objects.get(pointerKey),beforeRollback);
 await assert.rejects(runEuropeJob({...job,mode:'rollback',relayMaxBytes}),/VERCEL_RELAY_SIZE_LIMIT/);
 assert.equal(puts.length,writesBeforeRollback);
 assert.equal(objects.get(pointerKey),beforeRollback);
 const rollback=await runEuropeJob({...job,mode:'rollback',fetcher:()=>assert.fail('rollback reads only the stored release')});
 assert.equal(rollback.current,baseline.version);
 assert.equal(rollback.previous,published.current);
 await verifyAfterSwitch(rollback);
 await assert.rejects(store.put({key:'airspaces/active.json'},{IfNoneMatch:'*'}),/KEY_REFUSED/);
 await assert.rejects(store.put({key:base.objects[0].key},{IfMatch:'forbidden'}),/CONDITIONAL_WRITE_REQUIRED/);

 const noRussia=async url=>{
  assert.ok(!url.endsWith('/ru_asp.geojson'));
  return identical(url);
 };
 const completePointer=objects.get(pointerKey),writesBeforeExclusion=puts.length;
 const rehearsal=await runEuropeJob({...job,excludeRussia:true,fetcher:noRussia});
 assert.equal(rehearsal.status,'READY');
 assert.equal(rehearsal.checked,46);
 assert.equal(rehearsal.publicationPerformed,false);
 await assert.rejects(runEuropeJob({...job,mode:'publish',excludeRussia:true,fetcher:noRussia}),/EUROPE_FULL_COVERAGE_REQUIRED/);
 assert.equal(puts.length,writesBeforeExclusion);
 assert.equal(objects.get(pointerKey),completePointer);
 // Simulate a historical reduced release already present in storage.
 const filtered=await refreshEuropeDryRun({...options,excludeRussia:true,fetcher:noRussia});
 const filteredPrefix=`airspaces-europe/versions/${filtered.version}`;
 const filteredPlan=await prepareAirspaceEuropeDryRun(join(output,filteredPrefix));
 for(const item of filteredPlan.objects){
  const body=await readFile(join(output,item.key));
  objects.set(item.key,{...item,body,etag:sha(body)});
 }
 const body=Buffer.from(JSON.stringify({schema:1,current:filtered.version,previous:baseline.version}));
 objects.set(pointerKey,{...completePointer,body,etag:sha(body)});
 const filteredCatalog=JSON.parse(objects.get(filteredPrefix+'/catalog.json').body);
 assert.deepEqual(filteredCatalog.countries.filter(c=>c.status==='AVAILABLE').map(c=>c.country), EUROPE_COUNTRY_CODES.filter(c=>c!=='RU'));
 assert.ok(filteredCatalog.excludedRussiaCells.length);
 assert.deepEqual(filteredCatalog.countries.find(c=>c.country==='RU').assets,[]);
 assert.ok(![...objects.keys()].some(key=>key.startsWith(filteredPrefix+'/RU.')));
 const unchanged=await runEuropeJob({...job,excludeRussia:true,fetcher:noRussia});
 assert.equal(unchanged.status,'UNCHANGED');
 assert.equal(unchanged.checked,46);
 const wrongCohort=structuredClone(filteredCatalog);
 wrongCohort.countries.find(c=>c.country==='AL').country='ZZ';
 assert.throws(()=>verifyEuropeCoverage(filteredCatalog,wrongCohort),/COHORT_INCOMPLETE/);

 const filteredPointer=objects.get(pointerKey);
 await assert.rejects(runEuropeJob({...job,mode:'publish',fetcher:async url=>{
  if(url.endsWith('/ru_asp.geojson'))return new Response(null,{status:404});
  return identical(url);
 }}),/OPENAIP_RU_HTTP_404/);
 assert.equal(objects.get(pointerKey),filteredPointer);
 const restored=await runEuropeJob({...job,mode:'publish',fetcher:async(url,{headers})=>{
  if(url.endsWith('/ru_asp.geojson'))assert.equal(Object.keys(headers).length,1);
  return identical(url);
 }});
 assert.equal(restored.current,baseline.version);
 assert.equal(restored.previous,filtered.version);
 const fullPointer=objects.get(pointerKey),writesBeforeReducedRollback=puts.length;
 await assert.rejects(runEuropeJob({...job,mode:'rollback',fetcher:()=>assert.fail('rollback must not fetch OpenAIP')}),/EUROPE_FULL_COVERAGE_REQUIRED/);
 assert.equal(puts.length,writesBeforeReducedRollback);
 assert.equal(objects.get(pointerKey),fullPointer);

});

test('the measured production relay limit is inclusive and configuration can only lower it',()=>{
 const warnings=[];
 const log=event=>warnings.push(event);
 assert.equal(warnRelaySize(4_487_291,5_609_115,log),false);
 assert.equal(warnRelaySize(4_487_292,5_609_115,log),true);
 assert.deepEqual(warnings,[{event:'OPENAIP_EUROPE_RELAY_SIZE_WARNING',largestRelayBytes:4_487_292,relayMaxBytes:5_609_115}]);
 assert.equal(validateRelayLimit(5_609_115),5_609_115);
 assert.equal(validateRelayLimit(4_500_000),4_500_000);
 for(const bytes of [5_609_116,32*1024*1024,0,1.5,NaN]){
  assert.throws(()=>validateRelayLimit(bytes),/EUROPE_INVALID_RELAY_LIMIT/);
 }
});

test('temporary S3 claims restrict the secret to Europe GetObject and PutObject',()=>{
 const credentials=scopedEuropeCredentials({endpoint:'https://synthetic.r2.cloudflarestorage.com',bucket:'fixture',
  credentials:{accessKeyId:'fixture',secretAccessKey:'fake-parent-secret'}},3000);
 const jwt=Buffer.from(credentials.sessionToken,'base64').toString().slice(4);
 const claims=JSON.parse(Buffer.from(jwt.split('.')[1],'base64url'));
 assert.deepEqual(claims.actions,['GetObject','PutObject']);
 assert.deepEqual(claims.paths,{prefixPaths:['airspaces-europe/versions/'],objectPaths:['airspaces-europe/active.json']});
 assert.equal(claims.exp-claims.iat,3600);
 assert.equal(credentials.secretAccessKey,sha(jwt));
});

test('credential verification permits only GetObject on the pinned catalog',()=>{
 const key=`airspaces-europe/versions/${'a'.repeat(64)}/catalog.json`;
 const config={endpoint:'https://synthetic.r2.cloudflarestorage.com',bucket:'fixture',
  credentials:{accessKeyId:'fixture',secretAccessKey:'fake-parent-secret'}};
 const credentials=scopedEuropeCredentials(config,3000,key);
 const jwt=Buffer.from(credentials.sessionToken,'base64').toString().slice(4);
 const claims=JSON.parse(Buffer.from(jwt.split('.')[1],'base64url'));
 assert.deepEqual(claims.actions,['GetObject']);
 assert.deepEqual(claims.paths,{objectPaths:[key]});
 assert.throws(()=>scopedEuropeCredentials(config,3000,'airspaces-europe/active.json'),/EUROPE_KEY_REFUSED/);
});
