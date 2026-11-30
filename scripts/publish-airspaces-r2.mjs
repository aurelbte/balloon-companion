#!/usr/bin/env node
/** Dedicated publication. Explicit --publish and documented eligibility checks; no scheduler. */
import {OPENAIP_DATA_LICENSE} from '../app/lib/airspaceLegalNotice.ts';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {realpath,readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,relative,isAbsolute,join} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {GetObjectCommand,PutObjectCommand,ListObjectsV2Command,GetBucketCorsCommand} from '@aws-sdk/client-s3';
import {createR2Client,readConfig as sharedConfig,CACHE_CONTROL} from './publish-osm-r2.mjs';
import {readLocalNationalFile} from '../app/lib/airspaceNationalLocalServer.ts';
import {NATIONAL_ADAPTER_VERSION,NATIONAL_COUNTRIES,adaptNationalExport} from '../app/lib/airspaceNationalDataset.ts';
import {parseActive,parseRemoteManifest,AIRSPACE_PREFIX} from '../app/lib/airspaceNationalRemote.ts';
export const sha=body=>createHash('sha256').update(body).digest('hex');
const encode=v=>Buffer.from(JSON.stringify(v)+'\n');
function check(v,code){if(!v)throw new Error(code);}
const iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export async function buildAirspacePlan({source,acquiredAt=null,createdAt=new Date().toISOString()}={}){
 check(iso(createdAt)&&(acquiredAt===null||iso(acquiredAt)),'INVALID_DATE');
 const root=await realpath(source??join(homedir(),'Downloads')),repo=await realpath(new URL('..',import.meta.url));
 const rel=relative(repo,root);check(rel&&(rel==='..'||rel.startsWith('../')||isAbsolute(rel)),'SOURCE_MUST_BE_OUTSIDE_GIT');
 const files=await Promise.all(NATIONAL_COUNTRIES.map(c=>readLocalNationalFile(c,root)));
 let acquisitions=null;try{acquisitions=JSON.parse(await readFile(join(root,'acquisition.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 if(acquisitions){check(acquiredAt===null,'ACQUISITION_DATE_OVERRIDE_REFUSED');check(acquisitions.schema===1&&acquisitions.adapter===NATIONAL_ADAPTER_VERSION&&Array.isArray(acquisitions.entries)&&acquisitions.entries.length===4&&iso(acquisitions.snapshotCreatedAt),'INVALID_ACQUISITION_LEDGER');createdAt=acquisitions.snapshotCreatedAt;}
 const noticeBody=await readFile(new URL('../public/data-licenses/openaip.txt',import.meta.url)),noticeSha256=sha(noticeBody);
 const version=sha(encode({format:'national-gzip-with-notice-v1',noticeSha256,identity:acquisitions?{adapter:NATIONAL_ADAPTER_VERSION,files:files.map(f=>[f.entry.country,f.entry.version])}:{adapter:NATIONAL_ADAPTER_VERSION,createdAt,acquiredAt,files:files.map(f=>f.entry)}}));
 const entries=[],items=[];
 for(const f of files){const body=gzipSync(f.bytes,{level:9}),key=`${AIRSPACE_PREFIX}/versions/${version}/${f.entry.country}.geojson.gz`;
  const record=acquisitions?.entries.find(e=>e.country===f.entry.country);
  if(acquisitions)check(record&&record.sha256===f.entry.version&&record.bytes===f.entry.bytes&&iso(record.acquiredAt)&&record.sourceUrl===`https://storage.openaip.net/openaip-system-exports/${f.entry.country.toLowerCase()}_asp.geojson`&&(record.acquisitionResponse??record.lastResponse)?.status===200&&(record.acquisitionResponse??record.lastResponse).completedAt===record.acquiredAt&&iso((record.acquisitionResponse??record.lastResponse).startedAt)&&Date.parse((record.acquisitionResponse??record.lastResponse).startedAt)<=Date.parse(record.acquiredAt),'ACQUISITION_LEDGER_MISMATCH');
  const acquisition=record?{sourceUrl:record.sourceUrl,etag:(record.acquisitionResponse??record.lastResponse).etag,lastModified:(record.acquisitionResponse??record.lastResponse).lastModified,acquiredAt:record.acquiredAt,sha256:record.sha256,bytes:record.bytes,httpStatus:200}:undefined;
  entries.push({...f.entry,key,gzipSha256:sha(body),gzipBytes:body.length,acquiredAt:record?.acquiredAt??acquiredAt,...(acquisition?{acquisition}:{}),provenance:{provider:'OpenAIP',method:'national-geojson-export',acquisitionEvidence:record?'verified-http-get':acquiredAt?'operator-declared':'unknown'}});
  items.push({key,body,sha256:sha(body),contentType:'application/geo+json',contentEncoding:'gzip',cacheControl:CACHE_CONTROL});
 }
 const noticeItem={key:`${AIRSPACE_PREFIX}/versions/${version}/NOTICE.txt`,body:noticeBody,sha256:noticeSha256,contentType:'text/plain; charset=utf-8',cacheControl:CACHE_CONTROL};
 const manifest=parseRemoteManifest({schema:1,adapter:NATIONAL_ADAPTER_VERSION,version,createdAt,airac:{status:'UNATTESTED',cycle:null},entries,license:OPENAIP_DATA_LICENSE,dataNotice:{key:noticeItem.key,sha256:noticeSha256,bytes:noticeBody.length,contentType:noticeItem.contentType}});
 const body=encode(manifest),manifestItem={key:`${AIRSPACE_PREFIX}/versions/${version}/manifest.json`,body,sha256:sha(body),contentType:'application/json',cacheControl:CACHE_CONTROL};
 const plan={manifest,items,noticeItem,manifestItem,reference:{version,sha256:sha(body),bytes:body.length}};validateAirspacePlan(plan);return plan;
}
/** Reload exactly the frozen versioned artifacts for a later resume; never regenerate on retry. */
export async function readAirspacePlan(versionDirectory){
 const root=await realpath(versionDirectory),body=await readFile(join(root,'manifest.json'));
 const manifest=parseRemoteManifest(JSON.parse(body));
 const items=await Promise.all(manifest.entries.map(async e=>({key:e.key,body:await readFile(join(root,`${e.country}.geojson.gz`)),sha256:e.gzipSha256,contentType:'application/geo+json',contentEncoding:'gzip',cacheControl:CACHE_CONTROL})));
 const manifestItem={key:`${AIRSPACE_PREFIX}/versions/${manifest.version}/manifest.json`,body,sha256:sha(body),contentType:'application/json',cacheControl:CACHE_CONTROL};
 const noticeItem=manifest.dataNotice?{key:manifest.dataNotice.key,body:await readFile(join(root,'NOTICE.txt')),sha256:manifest.dataNotice.sha256,contentType:manifest.dataNotice.contentType,cacheControl:CACHE_CONTROL}:undefined;
 return validateAirspacePlan({manifest,items,noticeItem,manifestItem,reference:{version:manifest.version,sha256:sha(body),bytes:body.length}});
}
export function validateAirspacePlan(plan){
 const m=parseRemoteManifest(JSON.parse(plan.manifestItem.body));
 check(JSON.stringify(m)===JSON.stringify(plan.manifest)&&sha(plan.manifestItem.body)===plan.reference.sha256&&plan.manifestItem.sha256===plan.reference.sha256&&plan.manifestItem.body.length===plan.reference.bytes&&m.version===plan.reference.version&&plan.manifestItem.key===`${AIRSPACE_PREFIX}/versions/${m.version}/manifest.json`,'MANIFEST_INTEGRITY_MISMATCH');
 if(m.dataNotice){const n=plan.noticeItem;check(n&&Buffer.isBuffer(n.body)&&n.key===m.dataNotice.key&&n.sha256===m.dataNotice.sha256&&sha(n.body)===n.sha256&&n.body.length===m.dataNotice.bytes&&n.contentType===m.dataNotice.contentType&&n.cacheControl===CACHE_CONTROL&&!n.contentEncoding,'NOTICE_INTEGRITY_MISMATCH');}
 check(plan.items.length===4,'INVALID_INVENTORY');const ids=new Set();
 for(const e of m.entries){const matches=plan.items.filter(i=>i.key===e.key);check(matches.length===1,'INVALID_INVENTORY');const item=matches[0];
  check(item.body.length===e.gzipBytes&&sha(item.body)===e.gzipSha256&&item.sha256===e.gzipSha256&&item.contentType==='application/geo+json'&&item.contentEncoding==='gzip'&&item.cacheControl===CACHE_CONTROL,'ARTIFACT_INTEGRITY_MISMATCH');
  const raw=gunzipSync(item.body,{maxOutputLength:32*1024*1024});check(raw.length===e.bytes&&sha(raw)===e.version,'DECODED_INTEGRITY_MISMATCH');
  const d=adaptNationalExport(JSON.parse(raw),e.country,e.version);for(const f of d.airspaces.features){check(!ids.has(f.id),'CROSS_COUNTRY_DUPLICATE_ID');ids.add(f.id);}check(d.airspaces.features.length===e.count&&JSON.stringify(d.bounds)===JSON.stringify(e.bounds),'DATASET_MISMATCH');
 }
 check(plan.manifestItem.contentType==='application/json'&&!plan.manifestItem.contentEncoding&&plan.manifestItem.cacheControl===CACHE_CONTROL,'MANIFEST_METADATA_MISMATCH');return plan;
}
export function readAirspaceR2Config(env=process.env){
 const groups=[['R2_BUCKET_AIRSPACES','R2_AIRSPACES_PUBLIC_BASE_URL','R2_AIRSPACES_CORS_ORIGINS'],['R2_BUCKET_OSM_POWER_LINES','R2_OSM_PUBLIC_BASE_URL','R2_OSM_CORS_ORIGINS'],['R2_BUCKET_AERONAUTICAL_OBSTACLES','R2_OBSTACLES_PUBLIC_BASE_URL','R2_OBSTACLES_CORS_ORIGINS']];
 const group=groups.find(g=>g.some(k=>env[k]?.trim()));check(group&&group.every(k=>env[k]?.trim()),'AIRSPACES_CONFIGURATION_MISSING');
 return sharedConfig({...env,R2_BUCKET_OSM_POWER_LINES:env[group[0]],R2_OSM_PUBLIC_BASE_URL:env[group[1]],R2_OSM_CORS_ORIGINS:env[group[2]],R2_OSM_PREFIX:AIRSPACE_PREFIX});
}
/** SDK signs S3 requests. No CORS mutation, bucket administration or credentials in logs. */
export function createAirspaceR2Store(config,client=createR2Client(config)){
 return{
  async get(key){check(/^airspaces\/(?:active\.json|versions\/[a-f0-9]{64}\/(?:[A-Z]{2}\.geojson\.gz|manifest\.json|NOTICE\.txt))$/.test(key),'NON_AIRSPACE_KEY_REFUSED');try{const r=await client.send(new GetObjectCommand({Bucket:config.bucket,Key:key}));return{body:Buffer.from(await r.Body.transformToByteArray()),etag:r.ETag,contentType:r.ContentType,contentEncoding:r.ContentEncoding,cacheControl:r.CacheControl};}catch(e){if(e?.$metadata?.httpStatusCode===404&&e?.name!=='NoSuchBucket')return null;throw new Error(`R2_GET_FAILED_${e?.$metadata?.httpStatusCode??'UNKNOWN'}_${/^[A-Za-z0-9_]+$/.test(e?.name??'')?e.name:'Unknown'}`);}},
  async put(item,condition){check(/^airspaces\/(?:active\.json|versions\/[a-f0-9]{64}\/(?:[A-Z]{2}\.geojson\.gz|manifest\.json|NOTICE\.txt))$/.test(item.key),'NON_AIRSPACE_KEY_REFUSED');check(condition&&(condition.IfNoneMatch==='*'||typeof condition.IfMatch==='string'),'CONDITIONAL_WRITE_REQUIRED');try{await client.send(new PutObjectCommand({Bucket:config.bucket,Key:item.key,Body:item.body,ContentType:item.contentType,ContentEncoding:item.contentEncoding,CacheControl:item.cacheControl,...condition}));}catch(e){throw new Error(`R2_PUT_FAILED_${e?.$metadata?.httpStatusCode??'UNKNOWN'}_${/^[A-Za-z0-9_]+$/.test(e?.name??'')?e.name:'Unknown'}`);}}
 };
}
async function remoteNotice(manifest,store){if(!manifest.dataNotice)return undefined;const item=await store.get(manifest.dataNotice.key);check(item,'REMOTE_NOTICE_MISSING');return{...item,key:manifest.dataNotice.key,sha256:manifest.dataNotice.sha256};}
function verifyItem(actual,item){check(actual&&sha(actual.body)===item.sha256&&actual.contentType===item.contentType&&actual.contentEncoding===item.contentEncoding&&actual.cacheControl===item.cacheControl,`REMOTE_INTEGRITY_OR_METADATA_MISMATCH:${item.key}`);}
async function immutable(store,item){const old=await store.get(item.key);if(old){verifyItem(old,item);return;}await store.put(item,{IfNoneMatch:'*'});verifyItem(await store.get(item.key),item);}
/** Public URLs only; fetch transparently decodes gzip, so verify decoded SHA as well. */
export function createAirspacePublicVerifier(config,fetcher=fetch){
 return async items=>{for(const item of items)for(const origin of config.origins){
  const url=`${config.publicBase}/${item.key}`,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{const r=await fetcher(url,{headers:{Origin:origin},cache:'no-store',signal:controller.signal,redirect:'error'});
   check(r.status===200,`PUBLIC_HTTP_${r.status}`);if(r.headers.has('content-length'))check(Number(r.headers.get('content-length'))===item.body.length,'PUBLIC_SIZE_MISMATCH');check([origin,'*'].includes(r.headers.get('access-control-allow-origin')),'PUBLIC_CORS_MISMATCH');
   check(r.headers.get('content-type')?.split(';')[0]===item.contentType.split(';')[0]&&(!item.contentType.includes('charset=utf-8')||r.headers.get('content-type')?.toLowerCase().includes('charset=utf-8'))&&r.headers.get('content-encoding')===(item.contentEncoding??null)&&r.headers.get('cache-control')===item.cacheControl,'PUBLIC_METADATA_MISMATCH');
   const preflight=await fetcher(url,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'if-none-match'},signal:controller.signal,redirect:'error'});
   check(preflight.ok&&[origin,'*'].includes(preflight.headers.get('access-control-allow-origin'))&&preflight.headers.get('access-control-allow-methods')?.split(',').map(s=>s.trim().toUpperCase()).includes('GET')&&preflight.headers.get('access-control-allow-headers')?.split(',').map(s=>s.trim().toLowerCase()).some(s=>s==='if-none-match'||s==='*'),'PUBLIC_CORS_CONDITIONAL_GET_UNSUPPORTED');
   const expected=item.contentEncoding==='gzip'?gunzipSync(item.body):item.body,body=Buffer.from(await r.arrayBuffer());check(body.length===expected.length&&sha(body)===sha(expected),'PUBLIC_INTEGRITY_MISMATCH');
  }finally{clearTimeout(timer);}
 }};
}
/** Complete validation and immutable uploads first. One conditional pointer write is the commit. */
export async function publishAirspacePlan(plan,store,{redistributionApproved=false,verifyPublic}={}){
 check(redistributionApproved,'REDISTRIBUTION_NOT_APPROVED');check(typeof verifyPublic==='function','PUBLIC_CORS_VERIFIER_REQUIRED');validateAirspacePlan(plan);
 check(plan.manifest.entries.every(e=>e.acquiredAt!==null),'ACQUISITION_DATE_REQUIRED');
 const previous=await store.get(`${AIRSPACE_PREFIX}/active.json`);if(previous)parseActive(JSON.parse(previous.body));
 if(previous){
  const ref=parseActive(JSON.parse(previous.body)).current,stored=await store.get(`${AIRSPACE_PREFIX}/versions/${ref.version}/manifest.json`);
  check(stored&&stored.body.length===ref.bytes&&sha(stored.body)===ref.sha256,'ACTIVE_MANIFEST_INVALID');const m=parseRemoteManifest(JSON.parse(stored.body));check(m.version===ref.version,'ACTIVE_VERSION_INVALID');
  if(m.adapter===plan.manifest.adapter&&m.entries.every(e=>plan.manifest.entries.some(n=>n.country===e.country&&n.version===e.version))){
   const items=[];for(const e of m.entries){const item=await store.get(e.key);check(item,'ACTIVE_ARTIFACT_MISSING');items.push({...item,key:e.key,sha256:e.gzipSha256});}
   const noticeItem=await remoteNotice(m,store);validateAirspacePlan({manifest:m,items,noticeItem,manifestItem:{...stored,key:`${AIRSPACE_PREFIX}/versions/${ref.version}/manifest.json`,sha256:ref.sha256},reference:ref});await verifyPublic([...items,...(noticeItem?[noticeItem]:[]),{...stored,key:`${AIRSPACE_PREFIX}/versions/${ref.version}/manifest.json`}]);
   return{alreadyActive:true,reason:'CONTENT_UNCHANGED'};
  }
 }

 for(const item of [...plan.items,...(plan.noticeItem?[plan.noticeItem]:[])])await immutable(store,item);
 // Verify public gzip decoding, headers, hashes and CORS before publishing even the versioned manifest.
 await verifyPublic([...plan.items,...(plan.noticeItem?[plan.noticeItem]:[])]);
 await immutable(store,plan.manifestItem);await verifyPublic([plan.manifestItem]);
 const prior=previous?parseActive(JSON.parse(previous.body)).current:null;
 if(prior?.sha256===plan.reference.sha256)return{alreadyActive:true};
 const pointer={schema:1,current:plan.reference,previous:prior};
 await commitPointer(store,pointer,previous);await verifyPublic([{key:`${AIRSPACE_PREFIX}/active.json`,body:encode(pointer),contentType:'application/json',cacheControl:'no-store'}]);return{alreadyActive:false,pointer};
}
async function commitPointer(store,pointer,previous){
 check(!previous||previous.etag,'ACTIVE_ETAG_REQUIRED');
 const item={key:`${AIRSPACE_PREFIX}/active.json`,body:encode(parseActive(pointer)),contentType:'application/json',cacheControl:'no-store'};
 await store.put(item,previous?{IfMatch:previous.etag}:{IfNoneMatch:'*'});
 const saved=await store.get(item.key);check(saved&&sha(saved.body)===sha(item.body),'ACTIVE_VERIFICATION_FAILED');
}
/** Rollback verifies all original artifacts and CORS again, without deleting any version. */
export async function rollbackAirspaces(store,options={}){
 check(options.redistributionApproved,'REDISTRIBUTION_NOT_APPROVED');check(typeof options.verifyPublic==='function','PUBLIC_CORS_VERIFIER_REQUIRED');
 const active=await store.get(`${AIRSPACE_PREFIX}/active.json`);check(active,'NO_ACTIVE_VERSION');const p=parseActive(JSON.parse(active.body));check(p.previous,'NO_PREVIOUS_VERSION');
 const ref=p.previous,r=await store.get(`${AIRSPACE_PREFIX}/versions/${ref.version}/manifest.json`);
 check(r&&r.body.length===ref.bytes&&sha(r.body)===ref.sha256,'ROLLBACK_MANIFEST_INVALID');const m=parseRemoteManifest(JSON.parse(r.body));check(m.version===ref.version,'ROLLBACK_VERSION_INVALID');
 const items=[];for(const e of m.entries){const stored=await store.get(e.key);check(stored,'ROLLBACK_ARTIFACT_MISSING');items.push({key:e.key,...stored,sha256:e.gzipSha256});}
 const noticeItem=await remoteNotice(m,store);
 const plan={manifest:m,items,noticeItem,manifestItem:{key:`${AIRSPACE_PREFIX}/versions/${ref.version}/manifest.json`,...r,sha256:ref.sha256},reference:ref};validateAirspacePlan(plan);
 await options.verifyPublic([...items,...(noticeItem?[noticeItem]:[]),plan.manifestItem]);await commitPointer(store,{schema:1,current:ref,previous:p.current},active);
}
/** Explicit opt-in orchestration; unchanged cohorts never prepare or publish a new version. */
export async function refreshAirspaces({enabled=false,acquire,prepare,review}={}){
 if(!enabled)return{status:'DISABLED'};check(typeof acquire==='function'&&typeof prepare==='function'&&typeof review==='function','REFRESH_HANDLERS_REQUIRED');
 const input=await acquire();if(input?.changed===false)return{status:'UNCHANGED',version:input.state?.contentFingerprint??null};const plan=await prepare(input);validateAirspacePlan(plan);await review(plan);return{status:'AWAITING_MANUAL_PUBLICATION',version:plan.manifest.version};
}
/** Local documentary evidence is verified before an authenticated publication is permitted. */
export async function verifyAirspaceLicenseEvidence(evidencePath=new URL('../docs/licenses/openaip-evidence.json',import.meta.url)){
 const index=JSON.parse(await readFile(evidencePath,'utf8'));
 check(index.schema===1&&Array.isArray(index.artifacts),'LICENSE_EVIDENCE_INVALID');
 for(const url of ['https://www.openaip.net/','https://creativecommons.org/licenses/by-nc/4.0/legalcode.en']){
  const record=index.artifacts.find(a=>a.url===url);check(record&&record.httpStatuses?.at(-1)===200&&/^[a-f0-9]{64}$/.test(record.bodySha256),'LICENSE_EVIDENCE_MISSING');
  const bytes=await readFile(record.durableEvidence??record.localEvidence);check(bytes.length===record.bytes&&sha(bytes)===record.bodySha256,'LICENSE_EVIDENCE_SHA_MISMATCH');
  const headerBytes=await readFile(record.durableHeadersEvidence);check(sha(headerBytes)===record.headersSha256,'LICENSE_HEADERS_SHA_MISMATCH');
  if(url==='https://www.openaip.net/')check(bytes.toString('utf8').includes('paid/commercial applications')&&bytes.toString('utf8').includes('CC BY-NC 4.0'),'LICENSE_PERMISSION_NOT_FOUND');
 }
 return{verified:true,evidenceSha256:sha(await readFile(evidencePath))};
}
export function verifyAirspaceEligibility(plan,now=Date.now()){
 validateAirspacePlan(plan);check(plan.noticeItem&&plan.manifest.license,'PUBLIC_DATA_LICENSE_REQUIRED');
 check(plan.manifest.entries.every(e=>e.provenance.acquisitionEvidence==='verified-http-get'&&e.acquisition&&e.acquiredAt&&Date.parse(e.acquiredAt)<=now),'VERIFIED_ACQUISITION_REQUIRED');
 return true;
}
/** Read-only, prefix-scoped checks. Does not claim to prove PutObject permission. */
export async function checkAirspaceRemote(plan,config,{client=createR2Client(config)}={}){
 validateAirspacePlan(plan);
 try{await client.send(new ListObjectsV2Command({Bucket:config.bucket,Prefix:'airspaces/',MaxKeys:1}));}catch(e){throw new Error(`R2_LIST_FAILED_${e?.$metadata?.httpStatusCode??'UNKNOWN'}_${/^[A-Za-z0-9_]+$/.test(e?.name??'')?e.name:'Unknown'}`);}
 let bucketCorsVerified=false;
 try{const r=await client.send(new GetBucketCorsCommand({Bucket:config.bucket}));check(config.origins.every(origin=>r.CORSRules?.some(rule=>rule.AllowedOrigins?.some(o=>o===origin||o==='*')&&['GET','HEAD'].every(m=>rule.AllowedMethods?.includes(m))&&rule.AllowedHeaders?.some(h=>h==='*'||h.toLowerCase()==='if-none-match'))),'BUCKET_CORS_MISMATCH');bucketCorsVerified=true;}
 catch(e){if(!(e?.$metadata?.httpStatusCode===403&&e?.name==='AccessDenied'))throw e;}
 const store=createAirspaceR2Store(config,client);let existing=0;
 for(const item of [...plan.items,...(plan.noticeItem?[plan.noticeItem]:[]),plan.manifestItem]){const old=await store.get(item.key);if(old){verifyItem(old,item);existing++;}}
 const active=await store.get('airspaces/active.json');if(active)parseActive(JSON.parse(active.body));
 if(await store.get(plan.manifestItem.key))check(existing===plan.items.length+(plan.noticeItem?1:0)+1,'PUBLISHED_VERSION_INCOMPLETE');
 return{credentialsVerified:true,writeAccessVerified:null,bucketCorsVerified,publicCorsVerified:false,corsVerification:'REQUIRED_PUBLIC_URL_BEFORE_ACTIVATION',existingObjects:existing,activeExists:Boolean(active)};
}
export async function main(args=process.argv.slice(2)){
 if(args.includes('--europe-catalog')){
  const i=args.indexOf('--europe-catalog'),out=args.indexOf('--output');
  const path=args[i+1],output=out<0?undefined:args[out+1];
  const allowed=['--dry-run','--europe-catalog',path,...(out<0?[]:['--output',output])];
  check(path&&!path.startsWith('--')&&(out<0||(output&&!output.startsWith('--')))&&args.length===allowed.length&&new Set(args).size===args.length&&args.every(a=>allowed.includes(a)),'EUROPE_REQUIRES_DRY_RUN');
  const {prepareAirspaceEuropeDryRun}=await import('./prepare-airspace-europe-r2.mjs');
  console.log(JSON.stringify(await prepareAirspaceEuropeDryRun(path,output),null,2));
  return;
 }
 const flag=new Set(['--dry-run','--check','--publish','--rollback','--license-reviewed']),valued=new Set(['--source','--version-dir','--output','--acquired-at','--evidence']);
 for(let i=0;i<args.length;i++){if(flag.has(args[i]))continue;check(valued.has(args[i])&&args[i+1]&&!args[i+1].startsWith('--'),'INVALID_ARGUMENT');i++;}
 const mode=['--dry-run','--check','--publish','--rollback'].filter(x=>args.includes(x));check(mode.length<=1,'CONFLICTING_MODES');
 const arg=name=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};
 const evidence=await verifyAirspaceLicenseEvidence(arg('--evidence'));
 if(args.includes('--rollback')){check(args.includes('--license-reviewed'),'LICENSE_REVIEW_CONFIRMATION_REQUIRED');const config=readAirspaceR2Config();await rollbackAirspaces(createAirspaceR2Store(config),{redistributionApproved:true,verifyPublic:createAirspacePublicVerifier(config)});console.log(JSON.stringify({mode:'ROLLBACK',verified:true}));return;}
 check(!(arg('--source')&&arg('--version-dir')),'CONFLICTING_SOURCES');
 const plan=arg('--version-dir')?await readAirspacePlan(arg('--version-dir')):await buildAirspacePlan({source:arg('--source'),acquiredAt:arg('--acquired-at')??null});
 const output=arg('--output');if(output){const root=await realpath(resolve(output)),repo=await realpath(resolve(new URL('..',import.meta.url).pathname)),r=relative(repo,root);check(r&&(r==='..'||r.startsWith('../')||isAbsolute(r)),'OUTPUT_MUST_BE_OUTSIDE_GIT');
  for(const item of [...plan.items,...(plan.noticeItem?[plan.noticeItem]:[]),plan.manifestItem]){const path=join(root,item.key);await mkdir(resolve(path,'..'),{recursive:true});try{await writeFile(path,item.body,{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;check(sha(await readFile(path))===sha(item.body),'LOCAL_OUTPUT_CONFLICT');}}}
 const summary={version:plan.manifest.version,objects:plan.items.length+(plan.noticeItem?1:0)+1,zones:plan.manifest.entries.reduce((n,e)=>n+e.count,0),countries:plan.manifest.entries.map(e=>({country:e.country,zones:e.count,rawBytes:e.bytes,gzipBytes:e.gzipBytes,acquiredAt:e.acquiredAt})),totalBytes:[...plan.items,...(plan.noticeItem?[plan.noticeItem]:[]),plan.manifestItem].reduce((n,i)=>n+i.body.length,0),airac:'UNATTESTED',licenseEvidence:evidence};
 if(args.includes('--check')||args.includes('--publish')){
  verifyAirspaceEligibility(plan);if(args.includes('--publish'))check(args.includes('--license-reviewed'),'LICENSE_REVIEW_CONFIRMATION_REQUIRED');
  const config=readAirspaceR2Config(),client=createR2Client(config),preflight=await checkAirspaceRemote(plan,config,{client});
  if(args.includes('--check')){console.log(JSON.stringify({mode:'CHECK',...summary,preflight},null,2));return;}
  const result=await publishAirspacePlan(plan,createAirspaceR2Store(config,client),{redistributionApproved:true,verifyPublic:createAirspacePublicVerifier(config)});
  console.log(JSON.stringify({mode:'PUBLISH',...summary,result},null,2));return;
 }
 console.log(JSON.stringify({mode:'DRY_RUN',...summary,publicationPerformed:false},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error(`AIRSPACE_OPERATION_FAILED:${/^[A-Za-z0-9_:./-]+$/.test(e.message)?e.message:'NETWORK_LOCAL_IO_OR_CONFIGURATION_ERROR'}`);process.exitCode=1;});
