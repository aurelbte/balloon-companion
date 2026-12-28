import {createHash} from 'node:crypto';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {validateAirspaceCatalog} from '../app/lib/airspaceCatalog.ts';
import {airspacePublicBase} from '../app/lib/airspaceNationalRemote.ts';
import {
  AIRSPACE_EUROPE_ACTIVE, airspaceEuropeVersionKey, parseAirspaceEuropePointer, verifyEuropeCohort,
} from '../app/lib/airspaceEuropeRelease.ts';
import {VALIDATED_RELAY_MAX_BYTES,validateRelayLimit} from './openaip-europe-limit.mjs';

const relay='https://www.balloon-companion.com/api/airspace-r2';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const transientStatuses=new Set([408,429,500,502,503,504]);
const networkErrors=new Set(['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET']);
const fail=code=>{throw Error(code);};

function checkHeaders(response,source,kind) {
  const headers=response.headers;
  const type=kind==='RU'?'application/geo+json':'application/json';
  if(headers.get('content-type')?.split(';')[0]!==type) fail('PUBLIC_CONTENT_TYPE');
  // The R2 pointer may carry an ETag. Direct versioned objects remain immutable.
  if(source==='R2'&&kind!=='pointer') return;
  if(!headers.get('cache-control')?.split(',').some(v=>v.trim().toLowerCase()==='no-store'))
    fail('PUBLIC_CACHE_POLICY');
  if(source==='Vercel'&&kind!=='pointer'&&headers.has('etag')) fail('PUBLIC_STREAM_ETAG');
  if(/\bHIT\b/i.test(headers.get('x-vercel-cache')??'')||
     /\bHIT\b/i.test(headers.get('cf-cache-status')??'')||
     (headers.has('age')&&headers.get('age')!=='0')) fail('PUBLIC_CACHE_HIT');
}

async function readBytes(response,limit) {
  if(!response.body) fail('PUBLIC_EMPTY_BODY');
  const chunks=[];
  let size=0;
  for await(const part of response.body) {
    size+=part.byteLength;
    if(size>limit) fail('PUBLIC_SIZE_LIMIT');
    chunks.push(part);
  }
  return Buffer.concat(chunks,size);
}

function parseJson(bytes,validate,code) {
  try {return validate(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));}
  catch {fail(code);}
}

function checkCatalog(bytes,version,limit) {
  const catalog=parseJson(bytes,validateAirspaceCatalog,'PUBLIC_CATALOG_INVALID');
  const {version:actual,...content}=catalog;
  if(actual!==version||sha(JSON.stringify(content))!==version) fail('PUBLIC_CATALOG_HASH');
  const countries=verifyEuropeCohort(catalog,'PUBLIC_COVERAGE_INVALID',true);
  for(const country of countries){
    if(!country.assets.some(a=>a.kind==='detail')||
       country.assets.some(a=>!country.bands.some(b=>b.kind===a.kind&&b.cells.length)))
      fail('PUBLIC_CATALOG_INCOMPLETE');
    if(country.assets.some(a=>a.bytes>limit)) fail('PUBLIC_SIZE_LIMIT');
  }
  return countries.find(c=>c.country==='RU').assets.find(a=>a.kind==='detail');
}

export async function verifyPublicRelease({
  status,expected,base,limit=VALIDATED_RELAY_MAX_BYTES,fetcher=fetch,pause=delay,log=()=>{},link='',
}) {
  const report={status,switched:status!=='UNCHANGED',expected:null,observed:{},link};
  let retryAvailable=true;
  async function read(source,kind,key,max) {
    report.check={source,kind,key};
    const url=(source==='R2'?base:relay)+'/'+key;
    for(;;) {
      let response,unavailable=false;
      try {
        response=await fetcher(url,{
          method:'GET',cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000),
        });
      } catch(error) {
        unavailable=error.name==='TimeoutError'||networkErrors.has(error.cause?.code??error.code);
        if(!unavailable) fail('PUBLIC_NETWORK_ERROR');
      }
      if(response?.status===200) {
        try {
          checkHeaders(response,source,kind);
          return await readBytes(response,max);
        } catch(error) {
          await response.body?.cancel().catch(()=>{});
          if(error.message?.startsWith('PUBLIC_')) throw error;
          fail('PUBLIC_STREAM_INTERRUPTED');
        }
      }
      if(response) {
        await response.body?.cancel().catch(()=>{});
        unavailable=transientStatuses.has(response.status);
        if(!unavailable) fail('PUBLIC_HTTP_'+response.status);
        const after=response.headers.get('retry-after');
        if(after!==null&&(!/^\d+$/.test(after)||Number(after)>30)) fail('PUBLIC_RETRY_AFTER');
      }
      if(!retryAvailable) fail('PUBLIC_UNAVAILABLE');
      retryAvailable=false;
      log({event:'OPENAIP_PUBLIC_RETRY',...report.check,delayMs:30000});
      await pause(30000);
    }
  }

  async function pointers(phase) {
    const pair={};
    report.observed[phase]=pair;
    for(const source of ['R2','Vercel']){
      const bytes=await read(source,'pointer',AIRSPACE_EUROPE_ACTIVE,4096);
      const {current,previous}=parseJson(bytes,parseAirspaceEuropePointer,'PUBLIC_POINTER_INVALID');
      pair[source]={current,previous};
    }
    for(const observed of Object.values(pair)){
      if(observed.current!==report.expected.current||observed.previous!==report.expected.previous)
        fail(phase==='final'?'PUBLIC_POINTER_CHANGED':'PUBLIC_POINTER_MISMATCH');
    }
  }

  try {
    if(!['PUBLISHED','UNCHANGED','ROLLED_BACK','BOOTSTRAPPED'].includes(status)) fail('PUBLIC_STATUS_INVALID');
    try {
      const {current,previous}=parseAirspaceEuropePointer(expected);
      report.expected={schema:1,current,previous};
    }
    catch {fail('PUBLIC_EXPECTED_POINTER_INVALID');}
    if(['PUBLISHED','ROLLED_BACK'].includes(status)&&!report.expected.previous) fail('PUBLIC_EXPECTED_POINTER_INVALID');
    if(status==='BOOTSTRAPPED'&&report.expected.previous!==null) fail('PUBLIC_EXPECTED_POINTER_INVALID');
    validateRelayLimit(limit);
    base=airspacePublicBase(base);
    await pointers('initial');
    for(const version of [report.expected.current,report.expected.previous]){
      if(!version) continue;
      const prefix=airspaceEuropeVersionKey(version);
      let ru;
      for(const source of ['R2','Vercel']){
        const bytes=await read(source,'catalog',prefix+'/catalog.json',limit);
        ru=checkCatalog(bytes,version,limit);
      }
      const bytes=await read('Vercel','RU',prefix+'/'+ru.file,limit);
      if(bytes.length!==ru.bytes) fail('PUBLIC_RU_SIZE');
      if(sha(bytes)!==ru.version) fail('PUBLIC_RU_HASH');
    }
    await pointers('final');
    return {event:'OPENAIP_PUBLIC_VERIFIED',...report};
  } catch(error) {
    const code=/^[A-Z0-9_]+$/.test(error.message??'')?error.message:'PUBLIC_VERIFICATION_FAILED';
    const failure={event:'OPENAIP_PUBLIC_FAILED',code,...report};
    log(failure);
    throw Object.assign(Error(code),{failure});
  }
}

async function main() {
  const env=process.env;
  const log=entry=>console.log(JSON.stringify(entry));
  let expected;
  try {expected=JSON.parse(env.EXPECTED_POINTER);}
  catch {expected=null;}
  const link=env.GITHUB_SERVER_URL+'/'+env.GITHUB_REPOSITORY+'/actions/runs/'+env.GITHUB_RUN_ID;
  try {
    const result=await verifyPublicRelease({
      status:env.PUBLICATION_STATUS,expected,base:env.OPENAIP_EUROPE_PUBLIC_BASE,
      limit:Number(env.OPENAIP_EUROPE_RELAY_MAX_BYTES||VALIDATED_RELAY_MAX_BYTES),log,link,
    });
    log(result);
    appendFileSync(env.GITHUB_OUTPUT,'verified=1\n');
  } catch(error) {
    if(error.failure) appendFileSync(env.GITHUB_OUTPUT,'failure='+JSON.stringify(error.failure)+'\n');
    process.exitCode=1;
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) await main();
