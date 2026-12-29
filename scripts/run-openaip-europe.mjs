#!/usr/bin/env node
import {createHash,createHmac} from 'node:crypto';
import {get} from 'node:https';
import {appendFileSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {airspacePublicBase} from '../app/lib/airspaceNationalRemote.ts';
import {validateAirspaceCatalog} from '../app/lib/airspaceCatalog.ts';
import {AIRSPACE_EUROPE_ACTIVE,airspaceEuropeVersionKey,isAirspaceEuropeObject,isAirspaceEuropeVersion,parseAirspaceEuropePointer,verifyEuropeCohort} from '../app/lib/airspaceEuropeRelease.ts';
import {prepareAirspaceEuropeDryRun} from './prepare-airspace-europe-r2.mjs';
import {refreshEuropeDryRun} from './refresh-airspace-europe.mjs';
import {readAirspaceR2Config,createAirspacePublicVerifier} from './publish-airspaces-r2.mjs';
import {createR2Client} from './publish-osm-r2.mjs';

import {VALIDATED_RELAY_MAX_BYTES,validateRelayLimit} from './openaip-europe-limit.mjs';
export {VALIDATED_RELAY_MAX_BYTES,validateRelayLimit};

const sha=body=>createHash('sha256').update(body).digest('hex');
const isVersionedKey=key=>isAirspaceEuropeObject(key,key.split('/')[2]);
const pointerItem=pointer=>({key:AIRSPACE_EUROPE_ACTIVE,body:Buffer.from(JSON.stringify(pointer)+'\n'),contentType:'application/json',cacheControl:'no-store'});
const check=(condition,code)=>{if(!condition)throw Error(code);};

export function scopedEuropeCredentials(config,now=Date.now(),readOnlyKey) {
  if(readOnlyKey!==undefined)check(isVersionedKey(readOnlyKey)&&readOnlyKey.endsWith('/catalog.json'),'EUROPE_KEY_REFUSED');
  return deriveCredentials(config,now,readOnlyKey?['GetObject']:['GetObject','PutObject'],
    readOnlyKey?{objectPaths:[readOnlyKey]}:{prefixPaths:['airspaces-europe/versions/'],objectPaths:[AIRSPACE_EUROPE_ACTIVE]});
}

// Temporary probe scope: no prefix grant and no active pointer.
export function scopedProbeCredentials(config,key,now=Date.now()) {
  check(/^airspaces-europe\/versions\/[a-f0-9]{64}\/NOTICE\.txt$/.test(key),'EUROPE_PROBE_KEY_REFUSED');
  return deriveCredentials(config,now,['GetObject','PutObject'],{objectPaths:[key]});
}

function deriveCredentials(config,now,actions,paths) {
  const {host}=new URL(config.endpoint),iat=Math.floor(now/1000);
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims={bucket:config.bucket,actions,paths,
    sub:host.split('.')[0],iss:config.credentials.accessKeyId,aud:host,iat,exp:iat+3600};
  const data=encode({alg:'HS256',typ:'JWT'})+'.'+encode(claims);
  const jwt=data+'.'+createHmac('sha256',config.credentials.secretAccessKey).update(data).digest('base64url');
  return {accessKeyId:config.credentials.accessKeyId,secretAccessKey:sha(jwt),sessionToken:Buffer.from('jwt/'+jwt).toString('base64')};
}

export function createEuropeStore(config,client) {
  function allowed(key){check(key===AIRSPACE_EUROPE_ACTIVE||isVersionedKey(key),'EUROPE_KEY_REFUSED');}
  const bucket=config.bucket;
  return {
    async read(key){
      allowed(key);
      const result=await client.send(new GetObjectCommand({Bucket:bucket,Key:key}));
      return {body:Buffer.from(await result.Body.transformToByteArray()),etag:result.ETag,
        contentType:result.ContentType,contentEncoding:result.ContentEncoding,cacheControl:result.CacheControl};
    },
    async put(item,condition){
      allowed(item.key);
      check(condition?.IfNoneMatch==='*'||(item.key===AIRSPACE_EUROPE_ACTIVE&&typeof condition?.IfMatch==='string'&&condition.IfMatch.length>0),'EUROPE_CONDITIONAL_WRITE_REQUIRED');
      check(!(condition.IfMatch&&condition.IfNoneMatch),'EUROPE_CONDITIONAL_WRITE_CONFLICT');
      const result=await client.send(new PutObjectCommand({Bucket:bucket,Key:item.key,Body:item.body,ContentType:item.contentType,
        ContentEncoding:item.contentEncoding,CacheControl:item.cacheControl,...condition}));
      return result?.ETag;
    },
  };
}

/** HTTPS keeps the encoded bytes for gzip SHA verification. Redirects fail closed. */
export function publicEuropeReader(base) {
  const origin=airspacePublicBase(base);
  return key=>new Promise((resolve,reject)=>{
    check(key===AIRSPACE_EUROPE_ACTIVE||isVersionedKey(key),'EUROPE_KEY_REFUSED');
    const req=get(origin+'/'+key,{signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-cache','Accept-Encoding':key.endsWith('.gz')?'gzip':'identity'}},async response=>{
      try{
        if(response.statusCode===404&&key===AIRSPACE_EUROPE_ACTIVE){response.destroy();return resolve(null);}
        check(response.statusCode===200,`R2_PUBLIC_HTTP_${response.statusCode}`);
        const max=key===AIRSPACE_EUROPE_ACTIVE?4096:key.endsWith('.gz')?32*1024*1024:8*1024*1024;
        const chunks=[];let size=0;
        for await(const chunk of response){size+=chunk.length;check(size<=max,'R2_PUBLIC_SIZE_LIMIT');chunks.push(chunk);}
        resolve({body:Buffer.concat(chunks),contentType:response.headers['content-type'],contentEncoding:response.headers['content-encoding'],cacheControl:response.headers['cache-control']});
      }catch(error){response.destroy();reject(error);}
    });
    req.on('error',reject);
  });
}

function verifyObject(expected,actual) {
  check(actual&&actual.body.length===expected.body.length&&sha(actual.body)===sha(expected.body)&&actual.contentType===expected.contentType&&
    actual.contentEncoding===expected.contentEncoding&&actual.cacheControl===expected.cacheControl,'EUROPE_REMOTE_INTEGRITY_OR_METADATA');
}

export async function verifyEuropeR2Read(pin,readAuthenticated,readPublic) {
  const key=airspaceEuropeVersionKey(pin)+'/catalog.json';
  const authenticated=await readAuthenticated(key);
  const {version,...content}=validateAirspaceCatalog(JSON.parse(authenticated.body));
  check(version===pin&&sha(JSON.stringify(content))===pin,'EUROPE_CATALOG_HASH_MISMATCH');
  verifyObject(authenticated,await readPublic(key));
  return {status:'R2_READ_VERIFIED',version,publicationPerformed:false};
}

async function releaseFiles(plan,directory) {
  return Promise.all(plan.objects.map(async item=>{
    const body=await readFile(join(directory,item.key.split('/').at(-1)));
    check(body.length===item.bytes&&sha(body)===item.sha256,'EUROPE_STAGED_OBJECT_MISMATCH');
    return {...item,body};
  }));
}

async function restoreRelease(version,root,readPublic) {
  check(isAirspaceEuropeVersion(version),'INVALID_EUROPE_RELEASE');
  const prefix=airspaceEuropeVersionKey(version),directory=join(root,version),source=join(directory,'source');
  await mkdir(source,{recursive:true});
  const catalogObject=await readPublic(prefix+'/catalog.json');
  check(catalogObject,'EUROPE_CATALOG_MISSING');
  const catalog=validateAirspaceCatalog(JSON.parse(catalogObject.body)),{version: actual,...content}=catalog;
  check(actual===version&&sha(JSON.stringify(content))===version,'EUROPE_CATALOG_HASH_MISMATCH');
  const received=new Map([['catalog.json',catalogObject]]);
  await writeFile(join(directory,'catalog.json'),catalogObject.body);
  const rows=[];
  for(const entry of catalog.countries){
    const row={country:entry.country,name:entry.name,url:entry.sourceUrl,
      acquisition:{status:entry.status==='AVAILABLE'?200:404,completedAt:entry.acquiredAt},sourceDates:{max:entry.sourceUpdatedAt}};
    for(const asset of entry.assets){
      const remote=await readPublic(prefix+'/'+asset.file);
      check(remote&&remote.body.length===asset.gzipBytes&&sha(remote.body)===asset.gzipSha256,'EUROPE_REMOTE_GZIP_MISMATCH');
      received.set(asset.file,remote);
      await writeFile(join(directory,asset.file),remote.body);
      if(asset.kind==='detail'){
        const folder=join(source,'datasets',entry.country);
        await mkdir(folder,{recursive:true});
        await writeFile(join(folder,asset.version+'.geojson'),gunzipSync(remote.body,{maxOutputLength:asset.bytes}));
        Object.assign(row,{sha256:asset.version,bytes:asset.bytes,count:asset.count});
      }
    }
    rows.push(row);
  }
  const notice=await readPublic(prefix+'/NOTICE.txt');
  check(notice,'EUROPE_NOTICE_MISSING');
  received.set('NOTICE.txt',notice);
  await writeFile(join(directory,'NOTICE.txt'),notice.body);
  const plan=await prepareAirspaceEuropeDryRun(directory);
  const items=await releaseFiles(plan,directory);
  for(const item of items)verifyObject(item,received.get(item.key.split('/').at(-1)));
  await writeFile(join(source,'audit.json'),JSON.stringify({rows}));
  return {directory,source,items,catalog,rows,largestRelayBytes:largestRelayBytes(catalog,catalogObject.body.length)};
}

function largestRelayBytes(catalog,catalogBytes){
  return Math.max(catalogBytes,...catalog.countries.flatMap(country=>country.assets.map(asset=>asset.bytes)));
}

/** One conditional write is the commit. Reconcile a lost acknowledgement by reading the exact value. */
async function commitPointer(store,previous,next) {
  const item=pointerItem(next);
  const condition=previous?{IfMatch:previous.etag}:{IfNoneMatch:'*'};
  check(!previous||typeof previous.etag==='string','EUROPE_POINTER_ETAG_REQUIRED');
  try{await store.put(item,condition);}
  catch(error){
    try{verifyObject(item,await store.read(item.key));return;}
    catch{
      throw Error(error?.$metadata?.httpStatusCode===412?'EUROPE_POINTER_CONFLICT':'EUROPE_POINTER_COMMIT_UNCERTAIN');
    }
  }
  try{verifyObject(item,await store.read(item.key));}
  catch{throw Error('EUROPE_POINTER_COMMIT_UNCERTAIN');}
}

export async function runEuropeJob({mode='dry-run',pin,readPublic,store,verifyPublic,fetcher,now=Date.now,excludeRussia=false,relayMaxBytes=VALIDATED_RELAY_MAX_BYTES,log=()=>{}}) {
  check(['dry-run','publish','rollback'].includes(mode)&&isAirspaceEuropeVersion(pin),'EUROPE_INVALID_MODE_OR_PIN');
  check(mode!=='publish'||!excludeRussia,'EUROPE_FULL_COVERAGE_REQUIRED');
  const writes=mode!=='dry-run';
  validateRelayLimit(relayMaxBytes);
  check(!writes||(store&&typeof verifyPublic==='function'),'EUROPE_WRITE_TRANSPORT_REQUIRED');
  const root=await mkdtemp(join(tmpdir(),'bc-europe-job-'));
  try{
    // A public 404 enables bootstrap only. Even a stale 404 cannot overwrite an existing pointer.
    const publicPointer=await readPublic(AIRSPACE_EUROPE_ACTIVE);
    const previous=publicPointer&&writes?await store.read(AIRSPACE_EUROPE_ACTIVE):publicPointer;
    if(previous)check(previous.body.length<=4096&&previous.cacheControl==='no-store'&&previous.contentType==='application/json','EUROPE_POINTER_METADATA');
    const current=previous?parseAirspaceEuropePointer(JSON.parse(previous.body)):{schema:1,current:pin,previous:null};
    if(mode==='rollback'){
      check(current.previous,'EUROPE_NO_ROLLBACK_VERSION');
      const target=await restoreRelease(current.previous,root,readPublic);
      verifyEuropeCohort(target.catalog,'EUROPE_FULL_COVERAGE_REQUIRED',true);
      if(target.largestRelayBytes>relayMaxBytes){
        log({event:'OPENAIP_EUROPE_RELAY_SIZE_REFUSED',largestRelayBytes:target.largestRelayBytes,relayMaxBytes});
        throw Error('EUROPE_VERCEL_RELAY_SIZE_LIMIT');
      }
      warnRelaySize(target.largestRelayBytes, relayMaxBytes, log);
      await verifyPublic(target.items);
      const next={schema:1,current:current.previous,previous:current.current};
      await commitPointer(store,previous,next);
      return {status:'ROLLED_BACK',...next};
    }
    const base=await restoreRelease(current.current,root,readPublic);
    const output=join(root,'objects');await mkdir(output);
    let reintegration;
    if (base.catalog.excludedRussiaCells && !excludeRussia) {
      check(pin !== current.current, 'EUROPE_RU_REFERENCE_REQUIRED');
      const reference = await restoreRelease(pin, root, readPublic);
      const country = reference.catalog.countries.find(country => country.country === 'RU' && country.status === 'AVAILABLE');
      const row = reference.rows.find(row => row.country === 'RU');
      check(country && row, 'EUROPE_RU_REFERENCE_REQUIRED');
      reintegration = { source: reference.source, country, row };
    }
    const result=await refreshEuropeDryRun({source:base.source,baseline:base.directory,output,fetcher,now,log,excludeRussia,reintegration});
    const candidateDirectory=join(output,airspaceEuropeVersionKey(result.version));
    const candidateCatalog=result.status==='READY'?await readFile(join(candidateDirectory,'catalog.json')):null;
    const catalog=candidateCatalog?validateAirspaceCatalog(JSON.parse(candidateCatalog)):base.catalog;
    const largest=candidateCatalog?largestRelayBytes(catalog,candidateCatalog.length):base.largestRelayBytes;
    const relayWarning = warnRelaySize(largest, relayMaxBytes, log);
    if(!writes)return {status:result.status,publicationPerformed:false,version:result.version,checked:result.checked,
      largestRelayBytes:largest,relayMaxBytes,relayWarning,relayCompatible:largest<=relayMaxBytes};
    verifyEuropeCohort(catalog,'EUROPE_FULL_COVERAGE_REQUIRED',true);
    if(largest>relayMaxBytes){
      log({event:'OPENAIP_EUROPE_RELAY_SIZE_REFUSED',largestRelayBytes:largest,relayMaxBytes});
      throw Error('EUROPE_VERCEL_RELAY_SIZE_LIMIT');
    }
    if(result.status==='UNCHANGED'&&previous)return {status:'UNCHANGED',publicationPerformed:false,version:current.current,...current};
    if(result.status==='READY'){
      const plan=await prepareAirspaceEuropeDryRun(candidateDirectory);
      for(const item of await releaseFiles(plan,candidateDirectory)){
        try{await store.put(item,{IfNoneMatch:'*'});}
        catch(error){if(error?.$metadata?.httpStatusCode!==412)throw error;}
        verifyObject(item,await store.read(item.key));
        await verifyPublic([item]);
      }
    }
    if(!previous)await verifyPublic(base.items);
    const next={schema:1,current:result.version,previous:result.version===current.current?null:current.current};
    await commitPointer(store,previous,next);
    return {status:result.status==='READY'?'PUBLISHED':'BOOTSTRAPPED',...next};
  }finally{await rm(root,{recursive:true,force:true});}
}

export function warnRelaySize(largestRelayBytes, relayMaxBytes, log) {
  const warned = largestRelayBytes >= Math.ceil(relayMaxBytes * 0.8);
  if (warned) log({event:'OPENAIP_EUROPE_RELAY_SIZE_WARNING',largestRelayBytes,relayMaxBytes});
  return warned;
}

async function main(mode='dry-run'){
  const pin=process.env.OPENAIP_EUROPE_PIN;
  const base=process.env.OPENAIP_EUROPE_PUBLIC_BASE;
  const verifyOnly=mode==='verify-r2-read';
  check(['dry-run','verify-r2-read','publish','rollback'].includes(mode),'EUROPE_INVALID_MODE');
  check(mode==='dry-run'||verifyOnly||process.env.OPENAIP_EUROPE_WRITE_APPROVED==='1','EUROPE_WRITE_NOT_APPROVED');
  let client,store,verifyPublic;
  try{
    if(mode!=='dry-run'){
      const config=readAirspaceR2Config({
        R2_ACCOUNT_ID:process.env.R2_ACCOUNT_ID,R2_ACCESS_KEY_ID:process.env.R2_ACCESS_KEY_ID,
        R2_SECRET_ACCESS_KEY:process.env.R2_SECRET_ACCESS_KEY,R2_BUCKET_AIRSPACES:process.env.OPENAIP_EUROPE_BUCKET,
        R2_AIRSPACES_PUBLIC_BASE_URL:base,R2_AIRSPACES_CORS_ORIGINS:process.env.OPENAIP_EUROPE_CORS_ORIGINS,
      });
      const readOnlyKey=verifyOnly?airspaceEuropeVersionKey(pin)+'/catalog.json':undefined;
      client=createR2Client({...config,credentials:scopedEuropeCredentials(config,Date.now(),readOnlyKey)});
      store=createEuropeStore(config,client);
      if(verifyOnly){
        console.log(JSON.stringify(await verifyEuropeR2Read(pin,store.read,publicEuropeReader(base))));
        return;
      }
      verifyPublic=createAirspacePublicVerifier(config);
    }
    const exclusion = process.env.OPENAIP_EUROPE_EXCLUDE_RU;
    check(exclusion === undefined || ['', '0', '1'].includes(exclusion), 'EUROPE_INVALID_RU_EXCLUSION');
    const result=await runEuropeJob({mode,pin,readPublic:publicEuropeReader(base),store,verifyPublic,
      fetcher:fetch,excludeRussia:exclusion==='1',relayMaxBytes:Number(process.env.OPENAIP_EUROPE_RELAY_MAX_BYTES||VALIDATED_RELAY_MAX_BYTES),log:event=>{
        console.log(JSON.stringify(event));
        if (process.env.GITHUB_ACTIONS === 'true' && event.event === 'OPENAIP_EUROPE_RELAY_SIZE_WARNING') {
          console.log(`::warning::OpenAIP Europe : au moins 80 % du plafond du relais (${event.largestRelayBytes}/${event.relayMaxBytes} octets).`);
        }
      }});
    console.log(JSON.stringify(result));
    check(result.relayCompatible!==false,'EUROPE_VERCEL_RELAY_SIZE_LIMIT');
    if (process.env.GITHUB_OUTPUT && ['READY', 'PUBLISHED', 'UNCHANGED', 'ROLLED_BACK', 'BOOTSTRAPPED'].includes(result.status)) {
      let outputs = `validated_status=${result.status}\n`;
      if(mode==='publish'||mode==='rollback'){
        const {current,previous}=result;
        const pointer=parseAirspaceEuropePointer({schema:1,current,previous});
        outputs+=`expected_pointer=${JSON.stringify(pointer)}\n`;
      }
      appendFileSync(process.env.GITHUB_OUTPUT,outputs);
    }
  }finally{client?.destroy();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  main(process.argv[2]).catch(error=>{
    const code=/^[A-Z0-9_:.-]+$/.test(error?.message??'')?error.message:'EUROPE_JOB_FAILED';
    console.error(JSON.stringify({event:'OPENAIP_EUROPE_FAILED',code}));
    if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,`failure_code=${code}\n`);
    process.exitCode=1;
  });
}
