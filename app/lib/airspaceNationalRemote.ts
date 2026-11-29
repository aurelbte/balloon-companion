/** Browser-safe publication contract. No credentials, Node imports or automatic activation. */
import {NATIONAL_ADAPTER_VERSION,type NationalEntry,type NationalManifest} from './airspaceNationalDataset.ts';
import {NationalAirspaceProvider,nationalSha256,validateNationalManifest,type NationalCache} from './airspaceNationalProvider.ts';
import {OPENAIP_DATA_LICENSE} from './airspaceLegalNotice.ts';
export const AIRSPACE_PREFIX='airspaces';
export const AIRSPACE_REMOTE_SCHEMA=1;
export interface RemoteEntry extends NationalEntry {
 key:string;gzipSha256:string;gzipBytes:number;acquiredAt:string|null;
 provenance:{provider:'OpenAIP';method:'national-geojson-export';acquisitionEvidence:'operator-declared'|'unknown'|'verified-http-get'};
 acquisition?:{sourceUrl:string;etag:string|null;lastModified:string|null;acquiredAt:string;sha256:string;bytes:number;httpStatus:200};
}
export interface RemoteManifest {
 schema:1;adapter:typeof NATIONAL_ADAPTER_VERSION;version:string;createdAt:string;
 airac:{status:'UNATTESTED';cycle:null};entries:RemoteEntry[];license?:typeof OPENAIP_DATA_LICENSE;
 dataNotice?:{key:string;sha256:string;bytes:number;contentType:'text/plain; charset=utf-8'};
}
export interface ManifestReference {version:string;sha256:string;bytes:number;}
export interface ActiveAirspaceManifest {schema:1;current:ManifestReference;previous:ManifestReference|null;}
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
function requireThat(v:unknown,code:string):asserts v {if(!v)throw new Error(code);}
export function parseActive(value:unknown):ActiveAirspaceManifest{
 const p=value as ActiveAirspaceManifest;
 const ref=(v:ManifestReference)=>v&&hash(v.version)&&hash(v.sha256)&&Number.isSafeInteger(v.bytes)&&v.bytes>0&&v.bytes<=1024*1024;
 requireThat(p?.schema===1&&ref(p.current)&&(p.previous===null||ref(p.previous)),'INVALID_ACTIVE_MANIFEST');return p;
}
export function parseRemoteManifest(value:unknown):RemoteManifest{
 const m=value as RemoteManifest;
 requireThat(m?.schema===1&&m.adapter===NATIONAL_ADAPTER_VERSION&&hash(m.version)&&date(m.createdAt)&&m.airac?.status==='UNATTESTED'&&m.airac.cycle===null&&Array.isArray(m.entries)&&m.entries.length===4,'INVALID_REMOTE_MANIFEST');
 if(m.dataNotice!==undefined)requireThat(m.dataNotice.key===`${AIRSPACE_PREFIX}/versions/${m.version}/NOTICE.txt`&&hash(m.dataNotice.sha256)&&Number.isSafeInteger(m.dataNotice.bytes)&&m.dataNotice.bytes>0&&m.dataNotice.bytes<1024*1024&&m.dataNotice.contentType==='text/plain; charset=utf-8','INVALID_DATA_NOTICE');
 if(m.license!==undefined)requireThat(JSON.stringify(m.license)===JSON.stringify(OPENAIP_DATA_LICENSE),'INVALID_DATA_LICENSE');
 validateNationalManifest({schema:1,adapter:m.adapter,checkedAt:0,entries:m.entries,missing:[]});
 for(const e of m.entries){requireThat(e.key===`${AIRSPACE_PREFIX}/versions/${m.version}/${e.country}.geojson.gz`&&hash(e.gzipSha256)&&Number.isSafeInteger(e.gzipBytes)&&e.gzipBytes>0&&e.gzipBytes<=32*1024*1024&&
  (e.acquiredAt===null||date(e.acquiredAt))&&e.provenance?.provider==='OpenAIP'&&e.provenance.method==='national-geojson-export'&&(e.acquisition?e.provenance.acquisitionEvidence==='verified-http-get':e.provenance.acquisitionEvidence===(e.acquiredAt===null?'unknown':'operator-declared')),'INVALID_REMOTE_ENTRY');
  if(e.acquisition){const a=e.acquisition;requireThat(a.sourceUrl===`https://storage.openaip.net/openaip-system-exports/${e.country.toLowerCase()}_asp.geojson`&&a.httpStatus===200&&a.sha256===e.version&&a.bytes===e.bytes&&date(a.acquiredAt)&&a.acquiredAt===e.acquiredAt&&(a.etag===null||typeof a.etag==='string')&&(a.lastModified===null||typeof a.lastModified==='string'),'INVALID_ACQUISITION_METADATA');}
 }
 return m;
}
export function airspacePublicBase(value:string){const u=new URL(value);requireThat(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash,'INVALID_PUBLIC_BASE');return u.href.replace(/\/$/,'');}
/** Explicit opt-in factory only. Uses browser HTTP gzip decoding, then the existing SHA/raw cache. */
export function createRemoteNationalProvider(options:{publicBase:string;cache?:NationalCache;fetcher?:typeof fetch;now?:()=>number;sameOrigin?:boolean}){
 const base=airspacePublicBase(options.publicBase),fetcher=options.fetcher??((...args:Parameters<typeof fetch>)=>fetch(...args)),now=options.now??Date.now;
 const assetUrl=(key:string)=>options.sameOrigin?`/api/airspace-r2/${key}`:`${base}/${key}`;
 let etag:string|null=null,remote:RemoteManifest|null=null,pointer:ActiveAirspaceManifest|null=null;
 const manifestUrl=assetUrl(`${AIRSPACE_PREFIX}/active.json`);
 const transport:typeof fetch=async(input,init)=>{
  const url=String(input);
  if(url!==manifestUrl)return fetcher(input,init);
  const headers=new Headers(init?.headers);if(etag&&remote)headers.set('If-None-Match',etag);
  const response=await fetcher(input,{...init,headers});
  if(response.status===304){requireThat(remote&&pointer,'UNEXPECTED_304');}
  else{
   requireThat(response.ok,`HTTP_${response.status}`);
   const next=parseActive(await response.json());
   if(!remote||next.current.sha256!==pointer?.current.sha256){
    const r=await fetcher(assetUrl(`${AIRSPACE_PREFIX}/versions/${next.current.version}/manifest.json`),init);requireThat(r.ok,`HTTP_${r.status}`);
    const raw=await r.text();requireThat(new TextEncoder().encode(raw).length===next.current.bytes&&await nationalSha256(raw)===next.current.sha256,'MANIFEST_INTEGRITY_MISMATCH');
    const parsed=parseRemoteManifest(JSON.parse(raw));requireThat(parsed.version===next.current.version,'MANIFEST_VERSION_MISMATCH');remote=parsed;
   }
   pointer=next;etag=response.headers.get('ETag');
  }
  const m=remote!;
  const local:NationalManifest={schema:1,adapter:m.adapter,checkedAt:now(),entries:m.entries,missing:[]};
  return new Response(JSON.stringify(local),{headers:{'Content-Type':'application/json'}});
 };
 return new NationalAirspaceProvider({cache:options.cache,fetcher:transport,now,manifestUrl,datasetUrl:e=>{
  // Cached entries retain their content SHA; never derive a remote path from a country alone.
  const entry=remote?.entries.find(r=>r.country===e.country&&r.version===e.version);
  if(!entry)throw new Error('REMOTE_VERSION_UNRESOLVED');return assetUrl(entry.key);
 }});
}
export const NATIONAL_REFRESH_DEFAULT={enabled:false,intervalHours:24,requiresRedistributionApproval:true} as const;
