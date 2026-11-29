import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {acquireNationalAirspaces,ACQUISITION_INTERVAL_MS} from './acquire-openaip-airspaces.mjs';
import {buildAirspacePlan,refreshAirspaces} from './publish-airspaces-r2.mjs';
function fixtures(){
 const raw=Object.fromEntries(['FR','BE','GB','MA'].map(c=>[c,JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Polygon',coordinates:[[[3,50],[4,50],[4,51],[3,51],[3,50]]]},properties:{_id:c,country:c,name:c,type:33,lowerLimit:{value:0,unit:1,referenceDatum:0},upperLimit:{value:100,unit:6,referenceDatum:2}}}]})]));
 let modified='Sat, 28 Nov 2026 01:00:00 GMT',omitEtag=false,headStatus=200,getError=null,revision=1;
 const calls=[],fetcher=async(url,init)=>{calls.push({url,...init});const country=url.split('/').at(-1).slice(0,2).toUpperCase(),etag=`"${country}-${revision}"`,headers={'Content-Type':'application/geo+json','Last-Modified':modified,...(omitEtag?{}:{ETag:etag})};
 if(init.method==='HEAD')return new Response(null,{status:headStatus,headers});if(getError)return new Response(null,{status:getError});
 if(init.headers['If-None-Match']===etag||omitEtag&&init.headers['If-Modified-Since']===modified)return new Response(null,{status:304,headers});return new Response(raw[country],{headers});};
 return{raw,calls,fetcher,setRevision(){revision++;},setHead(v){headStatus=v;},setError(v){getError=v;},noEtag(){omitEtag=true;},setModified(v){modified=v;}};
}
test('HEAD/GET four exports, exact acquisition dates/validators/SHA and daily conditional 304 preserve acquisition',async()=>{
 const output=await mkdtemp(join(tmpdir(),'bc-acquire-')),f=fixtures();let time=Date.parse('2026-11-28T12:00:00Z');const options={output,fetcher:f.fetcher,now:()=>time++};
 try{const first=await acquireNationalAirspaces(options);assert.equal(first.status,'CHANGED');assert.equal(f.calls.length,8);assert.ok(first.state.entries.every(e=>e.head.status===200&&e.lastResponse.status===200&&e.sha256.length===64&&e.acquiredAt.endsWith('Z')&&e.etag&&e.lastModified));
 const initialDates=first.state.entries.map(e=>e.acquiredAt);const idle=await refreshAirspaces({enabled:true,acquire:async()=>({changed:false,state:first.state}),prepare:async()=>{throw Error('UNNECESSARY_PREPARATION');},review:async()=>{throw Error('UNNECESSARY_REVIEW');}});assert.equal(idle.status,'UNCHANGED');assert.equal((await acquireNationalAirspaces(options)).status,'NOT_DUE');assert.equal(f.calls.length,8);
 f.setModified('Sun, 29 Nov 2026 01:00:00 GMT');time+=ACQUISITION_INTERVAL_MS+1;const second=await acquireNationalAirspaces(options);assert.equal(second.status,'UNCHANGED');assert.equal(second.source,first.source);assert.deepEqual(second.state.entries.map(e=>e.acquiredAt),initialDates);assert.ok(second.state.entries.every(e=>e.lastResponse.status===304));assert.ok(f.calls.filter(c=>c.method==='GET').slice(-4).every(c=>c.headers['If-None-Match']));
 const p=await buildAirspacePlan({source:first.source}),q=await buildAirspacePlan({source:second.source});assert.equal(p.reference.sha256,q.reference.sha256);assert.ok(p.manifest.entries.every(e=>e.provenance.acquisitionEvidence==='verified-http-get'&&e.acquisition.httpStatus===200));assert.ok(p.manifest.entries.every(e=>e.acquisition.lastModified==='Sat, 28 Nov 2026 01:00:00 GMT'));assert.equal(p.manifest.airac.status,'UNATTESTED');assert.equal(p.manifest.license.code,'CC-BY-NC-4.0');
 f.setRevision();time+=ACQUISITION_INTERVAL_MS+1;const sameBytes=await acquireNationalAirspaces(options);assert.equal(sameBytes.status,'UNCHANGED');assert.ok(sameBytes.state.entries.every(e=>e.lastResponse.status===200));assert.notDeepEqual(sameBytes.state.entries.map(e=>e.acquiredAt),initialDates);assert.equal((await buildAirspacePlan({source:sameBytes.source})).reference.sha256,p.reference.sha256);
 f.raw.FR=f.raw.FR.replace('"name":"FR"','"name":"changed"');f.setRevision();time+=ACQUISITION_INTERVAL_MS+1;const changed=await acquireNationalAirspaces(options);assert.equal(changed.status,'CHANGED');assert.notEqual(changed.source,first.source);assert.notEqual((await buildAirspacePlan({source:changed.source})).manifest.version,p.manifest.version);
 }finally{await rm(output,{recursive:true});}
});
test('HEAD unsupported, Last-Modified fallback, invalid body, HTTP failure, corrupt cache and locks never replace last valid state',async()=>{
 const output=await mkdtemp(join(tmpdir(),'bc-acquire-')),f=fixtures();let time=Date.parse('2026-11-28T12:00:00Z');const options={output,fetcher:f.fetcher,now:()=>time++};
 try{f.noEtag();f.setHead(405);await acquireNationalAirspaces(options);time+=ACQUISITION_INTERVAL_MS+1;const conditional=await acquireNationalAirspaces(options);assert.equal(conditional.status,'UNCHANGED');assert.ok(f.calls.filter(c=>c.method==='GET').slice(-4).every(c=>c.headers['If-Modified-Since']));
 const before=await readFile(join(output,'state.json'),'utf8');f.setError(403);await assert.rejects(acquireNationalAirspaces({...options,forceCheck:true}),/HTTP_403/);assert.equal(await readFile(join(output,'state.json'),'utf8'),before);
 f.setError(null);const bad=async(url,init)=>init.method==='HEAD'?new Response(null):new Response('not JSON',{headers:{'Content-Type':'application/json'}});await assert.rejects(acquireNationalAirspaces({...options,forceCheck:true,fetcher:bad}));assert.equal(await readFile(join(output,'state.json'),'utf8'),before);
 await writeFile(join(output,'.acquisition.lock'),'another-process');await assert.rejects(acquireNationalAirspaces(options),/EEXIST/);await rm(join(output,'.acquisition.lock'));
 const state=JSON.parse(before);await writeFile(join(output,state.entries[0].blobKey),'corrupt');await assert.rejects(acquireNationalAirspaces(options),/LOCAL_HASH_MISMATCH/);assert.equal(await readFile(join(output,'state.json'),'utf8'),before);
 }finally{await rm(output,{recursive:true});}
});
test('unconditional 304 without cached bytes is never an empty valid country',async()=>{const output=await mkdtemp(join(tmpdir(),'bc-acquire-'));try{await assert.rejects(acquireNationalAirspaces({output,fetcher:async()=>new Response(null,{status:304})}),/HTTP_304/);}finally{await rm(output,{recursive:true});}});
