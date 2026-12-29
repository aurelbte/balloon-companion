import {createHash,randomBytes} from 'node:crypto';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {AIRSPACE_EUROPE_ACTIVE,parseAirspaceEuropePointer} from '../app/lib/airspaceEuropeRelease.ts';

const sha=value=>createHash('sha256').update(value).digest('hex');
const base='https://airspaces.balloon-companion.com';
const relay='https://www.balloon-companion.com/api/airspace-r2';
const bucket='balloon-companion-osm';
const check=(condition,code)=>{if(!condition)throw Error(code);};

export function identify({ACCESS_ID,SCHEDULED_HASH,AUTO_HASH}) {
  if(!ACCESS_ID || ![SCHEDULED_HASH,AUTO_HASH].every(h=>/^[a-f0-9]{64}$/.test(h)) ||
    SCHEDULED_HASH===AUTO_HASH) return 'inconnu';
  const fingerprint=sha(ACCESS_ID);
  return fingerprint===SCHEDULED_HASH?'Scheduled':fingerprint===AUTO_HASH?'Auto':'inconnu';
}

async function pointers(fetcher) {
  const values=[];
  for(const origin of [base,relay]){
    const response=await fetcher(origin+'/'+AIRSPACE_EUROPE_ACTIVE,{
      method:'GET',credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000),
    });
    check(response.status===200 && response.headers.get('cache-control')?.includes('no-store'),'POINTER_HTTP');
    const {current,previous}=parseAirspaceEuropePointer(await response.json());
    values.push(JSON.stringify({current,previous}));
  }
  check(values[0]===values[1],'POINTER_DIVERGENCE');
  return values[0];
}

async function openStore(env,key) {
  const {readAirspaceR2Config}=await import('./publish-airspaces-r2.mjs');
  const {createR2Client}=await import('./publish-osm-r2.mjs');
  const {scopedProbeCredentials,createEuropeStore}=await import('./run-openaip-europe.mjs');
  const config=readAirspaceR2Config({
    R2_ACCOUNT_ID:env.ACCOUNT,R2_ACCESS_KEY_ID:env.ACCESS_ID,R2_SECRET_ACCESS_KEY:env.SECRET_KEY,
    R2_BUCKET_AIRSPACES:env.BUCKET,R2_AIRSPACES_PUBLIC_BASE_URL:env.PUBLIC_BASE,
    R2_AIRSPACES_CORS_ORIGINS:env.ORIGINS,
  });
  const credentials=scopedProbeCredentials(config,key);
  const client=createR2Client({...config,credentials},{maxAttempts:1});
  return {...createEuropeStore(config,client),close:()=>client.destroy()};
}

export async function probe(env,{fetcher=fetch,connect=openStore,log=console.log}={}) {
  const role=identify(env);
  log(role);
  check(role==='Scheduled' && env.MANUAL_ROLE==='Auto','ROLE_MISMATCH');
  check(env.PROBE_APPROVED==='1' && !env.WRITE_APPROVED,'APPROVAL_REQUIRED');
  check(env.BUCKET===bucket && env.PUBLIC_BASE===base && env.SECRET_KEY,'CONFIGURATION_INVALID');
  const before=await pointers(fetcher);
  const version=sha(randomBytes(32));
  const key='airspaces-europe/versions/'+version+'/NOTICE.txt';
  const body=Buffer.from('R2 probe '+randomBytes(16).toString('hex')+'\n');
  const store=await connect(env,key);
  try {
    // Record the cleanup target before the only PUT, even if its acknowledgement is lost.
    log('PROBE_KEY='+key);
    let actual;
    try {
      let etag, lost=false;
      try {
        etag=await store.put({key,body,contentType:'text/plain; charset=utf-8',cacheControl:'no-store'},{IfNoneMatch:'*'});
      } catch(error) {
        const status=error?.$metadata?.httpStatusCode;
        if(status===412){
          log('PREEXISTING_DO_NOT_DELETE');
          throw Error('PREEXISTING_DO_NOT_DELETE');
        }
        if(status && status<500 && status!==408) throw Error('PUT_REFUSED');
        lost=true;
        log('PUT_ACK_UNCERTAIN');
      }
      actual=await store.read(key);
      check(body.equals(actual.body) && sha(actual.body)===sha(body),'PROBE_HASH_MISMATCH');
      check(/^"[a-f0-9]{32}"$/i.test(actual.etag) && (lost||actual.etag===etag),'PROBE_ETAG_MISMATCH');
      if(lost) log('PUT_CONFIRMED_BY_READBACK');
    } finally {
      check(await pointers(fetcher)===before,'POINTER_CHANGED');
      log('POINTERS_UNCHANGED');
    }
    log('CLEANUP_KEY='+key);
    log('OBJECT_ETAG='+actual.etag);
    log('OBJECT_SHA256='+sha(actual.body));
    log('PROBE_VERIFIED');
  } finally {store.close();}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    if(process.argv[2]==='identify'){
      const role=identify(process.env);
      console.log(role);
      appendFileSync(process.env.GITHUB_OUTPUT,'role='+role+'\n');
    } else if(process.argv[2]==='probe') await probe(process.env);
    else throw Error();
  } catch {
    // Never print exception details, SDK objects, credentials or fingerprints.
    console.error('PROBE_FAILED');
    process.exitCode=1;
  }
}
