#!/usr/bin/env node
/** Explicit local acquisition only. No scheduler, API key or R2 client. */
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,realpath,rename,rm} from 'node:fs/promises';
import {resolve,relative,isAbsolute,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {NATIONAL_COUNTRIES,NATIONAL_ADAPTER_VERSION,adaptNationalExport} from '../app/lib/airspaceNationalDataset.ts';
export const OPENAIP_EXPORT_BASE='https://storage.openaip.net/openaip-system-exports/';
export const ACQUISITION_INTERVAL_MS=86400000;
const sha=b=>createHash('sha256').update(b).digest('hex');
const encode=v=>Buffer.from(JSON.stringify(v,null,2)+'\n');
function check(v,c){if(!v)throw Error(c);}
async function optional(path){try{return JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}}
async function immutable(path,body){try{await writeFile(path,body,{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;check(sha(await readFile(path))===sha(body),'LOCAL_IMMUTABLE_CONFLICT');}}
function metadata(r){return{status:r.status,etag:r.headers.get('etag'),lastModified:r.headers.get('last-modified'),serverDate:r.headers.get('date'),contentType:r.headers.get('content-type'),retryAfter:r.headers.get('retry-after')};}
export async function request(fetcher,url,init,body=false){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
 try{const response=await fetcher(url,{...init,signal:controller.signal,redirect:'error',cache:'no-store'});const meta=metadata(response);
  if(!body||response.status!==200){await response.body?.cancel();return{...meta,bytes:null};}
  const length=Number(response.headers.get('content-length')??0);check(length<=32*1024*1024,'EXPORT_TOO_LARGE');
  const reader=response.body?.getReader();check(reader,'EMPTY_BODY');const chunks=[];let size=0;
  try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;check(size<=32*1024*1024,'EXPORT_TOO_LARGE');chunks.push(Buffer.from(r.value));}}catch(e){await reader.cancel();throw e;}
  return{...meta,bytes:Buffer.concat(chunks)};
 }finally{clearTimeout(timer);}
}
/** A cohort commits only after all four countries validate. Failed attempts preserve prior state. */
export async function acquireNationalAirspaces({output,forceCheck=false,fetcher=fetch,now=()=>Date.now()}={}){
 check(output,'OUTPUT_REQUIRED');await mkdir(output,{recursive:true});const root=await realpath(output),repo=await realpath(fileURLToPath(new URL('..',import.meta.url))),rel=relative(repo,root);
 check(rel&&(rel==='..'||rel.startsWith('../')||isAbsolute(rel)),'OUTPUT_MUST_BE_OUTSIDE_GIT');
 const lock=join(root,'.acquisition.lock');await writeFile(lock,String(process.pid),{flag:'wx'});
 try{
  const prior=await optional(join(root,'state.json'));
  if(prior)check(prior.schema===1&&prior.adapter===NATIONAL_ADAPTER_VERSION&&Array.isArray(prior.entries)&&prior.entries.length===4&&new Set(prior.entries.map(e=>e.country)).size===4&&/^[a-f0-9]{64}$/.test(prior.contentFingerprint)&&Number.isFinite(Date.parse(prior.checkedAt)),'INVALID_ACQUISITION_STATE');
  const start=now();
  // Check cached bytes even when not due: a missing/corrupt snapshot cannot be called ready.
  if(prior)for(const e of prior.entries){check(NATIONAL_COUNTRIES.includes(e.country)&&/^[a-f0-9]{64}$/.test(e.sha256)&&e.blobKey===`blobs/${e.country}/${e.sha256}.geojson`,'INVALID_ACQUISITION_STATE');const raw=await readFile(join(root,e.blobKey));check(raw.length===e.bytes&&sha(raw)===e.sha256,'LOCAL_HASH_MISMATCH');adaptNationalExport(JSON.parse(raw),e.country,e.sha256);}
  if(prior&&!forceCheck&&new Date(start).toISOString().slice(0,10)===prior.checkedAt.slice(0,10)&&start-Date.parse(prior.checkedAt)<ACQUISITION_INTERVAL_MS){
   const source=join(root,'snapshots',prior.contentFingerprint);check(await optional(join(source,'acquisition.json')),'SNAPSHOT_LEDGER_MISSING');for(const e of prior.entries)check(sha(await readFile(join(source,`${e.country.toLowerCase()}_asp.geojson`)))===e.sha256,'SNAPSHOT_HASH_MISMATCH');return{status:'NOT_DUE',changed:false,state:prior,source};
  }
  const entries=[];
  for(const country of NATIONAL_COUNTRIES){
   const sourceUrl=`${OPENAIP_EXPORT_BASE}${country.toLowerCase()}_asp.geojson`,old=prior?.entries.find(e=>e.country===country);
   if(old)check(old.sourceUrl===sourceUrl,'SOURCE_URL_CHANGED');
   let head;const headAt=new Date(now()).toISOString();try{head=await request(fetcher,sourceUrl,{method:'HEAD',headers:{'Accept-Encoding':'identity'}});}catch(e){head={status:null,error:e.name==='AbortError'?'TIMEOUT':'NETWORK_OR_INVALID_HEAD'};}
   const headers={'Accept-Encoding':'identity'};if(old?.etag)headers['If-None-Match']=old.etag;else if(old?.lastModified)headers['If-Modified-Since']=old.lastModified;
   const getStartedAt=new Date(now()).toISOString(),r=await request(fetcher,sourceUrl,{method:'GET',headers},true),checkedAt=new Date(now()).toISOString();
   check(r.status===200||(r.status===304&&old),`GET_${country}_HTTP_${r.status}`);
   const {bytes,...response}=r;
   if(r.status===304){entries.push({...old,acquisitionResponse:old.acquisitionResponse??(old.lastResponse?.status===200?old.lastResponse:null),checkedAt,etag:r.etag??old.etag,lastModified:r.lastModified??old.lastModified,head:{...head,bytes:undefined,checkedAt:headAt},lastResponse:{...response,startedAt:getStartedAt,completedAt:checkedAt}});continue;}
   check(r.contentType?.split(';')[0]?.trim()==='application/geo+json'||r.contentType?.split(';')[0]?.trim()==='application/json','INVALID_CONTENT_TYPE');
   const hash=sha(bytes),data=adaptNationalExport(JSON.parse(bytes.toString('utf8')),country,hash),blobKey=`blobs/${country}/${hash}.geojson`;
   await mkdir(join(root,'blobs',country),{recursive:true});await immutable(join(root,blobKey),bytes);
   entries.push({country,sourceUrl,sha256:hash,bytes:bytes.length,count:data.airspaces.features.length,blobKey,acquiredAt:checkedAt,checkedAt,etag:r.etag,lastModified:r.lastModified,head:{...head,bytes:undefined,checkedAt:headAt},acquisitionResponse:{...response,startedAt:getStartedAt,completedAt:checkedAt},lastResponse:{...response,startedAt:getStartedAt,completedAt:checkedAt}});
  }
  const checkedAt=new Date(now()).toISOString(),contentFingerprint=sha(encode({adapter:NATIONAL_ADAPTER_VERSION,entries:entries.map(e=>[e.country,e.sha256])}));
  const changed=contentFingerprint!==prior?.contentFingerprint,state={schema:1,adapter:NATIONAL_ADAPTER_VERSION,checkedAt,contentFingerprint,entries};
  const source=join(root,'snapshots',contentFingerprint);await mkdir(source,{recursive:true});
  for(const e of entries)await immutable(join(source,`${e.country.toLowerCase()}_asp.geojson`),await readFile(join(root,e.blobKey)));
  // Preserve the initial acquisition evidence for this exact payload; checks have their own append-only ledger.
  if(!await optional(join(source,'acquisition.json')))await immutable(join(source,'acquisition.json'),encode({...state,snapshotCreatedAt:checkedAt}));
  await mkdir(join(root,'checks'),{recursive:true});const body=encode(state);await immutable(join(root,'checks',`${sha(body)}.json`),body);
  const temporary=join(root,'state.pending.json');await writeFile(temporary,body);await rename(temporary,join(root,'state.json'));
  return{status:changed?'CHANGED':'UNCHANGED',changed,state,source};
 }finally{await rm(lock,{force:true});}
}
export async function main(args=process.argv.slice(2)){
 const i=args.indexOf('--output');check(i>=0&&args[i+1]&&!args[i+1].startsWith('--'),'OUTPUT_REQUIRED');
 check(args.every((a,j)=>a==='--force-check'||a==='--output'||j===i+1),'UNKNOWN_ARGUMENT');
 const r=await acquireNationalAirspaces({output:args[i+1],forceCheck:args.includes('--force-check')});
 console.log(JSON.stringify({status:r.status,changed:r.changed,source:r.source,checkedAt:r.state.checkedAt,countries:r.state.entries.map(({country,count,sha256,acquiredAt,etag,lastModified,lastResponse,head})=>({country,count,sha256,acquiredAt,etag,lastModified,headStatus:head.status,getStatus:lastResponse.status}))},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error(`OPENAIP_ACQUISITION_FAILED:${/^[A-Z0-9_]+$/.test(e.message)?e.message:'NETWORK_OR_LOCAL_IO_ERROR'}`);process.exitCode=1;});
