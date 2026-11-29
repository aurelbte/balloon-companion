import {adaptNationalExport,NATIONAL_ADAPTER_VERSION,NATIONAL_COUNTRIES,countriesForBounds,type NationalCountry,type NationalDataset,type NationalManifest,type NationalEntry} from './airspaceNationalDataset.ts';
import type {GeographicBounds} from './airspaceTiles.ts';

export const NATIONAL_CACHE_FRESH_MS=24*60*60*1000;
export type NationalDataState='AVAILABLE'|'STALE'|'UNAVAILABLE'|'OUTSIDE';
export interface NationalCountryResult {country:string;state:NationalDataState;data:NationalDataset|null;fromCache:boolean;error:string|null;}
export interface NationalViewResult {countries:NationalCountryResult[];state:NationalDataState;manifestFromCache:boolean;noVisibleAirspace?:boolean;partial?:boolean;}
export interface NationalStored {country:NationalCountry;version:string;raw:string;checkedAt:number;}
export interface NationalCache {
 getManifest():Promise<NationalManifest|null>;putManifest(m:NationalManifest):Promise<void>;
 get(country:NationalCountry,version:string):Promise<NationalStored|null>;latest(country:NationalCountry):Promise<NationalStored|null>;put(v:NationalStored):Promise<void>;
}
export class MemoryNationalCache implements NationalCache{
 manifest:NationalManifest|null=null;records=new Map<string,NationalStored>();
 async getManifest(){return this.manifest;}async putManifest(m:NationalManifest){this.manifest=m;}
 async get(c:NationalCountry,v:string){return this.records.get(`${c}:${v}`)??null;}
 async latest(c:NationalCountry){return [...this.records.values()].filter(r=>r.country===c).sort((a,b)=>b.checkedAt-a.checkedAt)[0]??null;}
 async put(v:NationalStored){this.records.set(`${v.country}:${v.version}`,v);}
}
export class IndexedDbNationalCache implements NationalCache{
 private pending:Promise<IDBDatabase>|null=null;
 private db(){return this.pending??=new Promise<IDBDatabase>((resolve,reject)=>{const q=indexedDB.open('balloon-companion-airspace-national',1);q.onupgradeneeded=()=>{q.result.createObjectStore('metadata');q.result.createObjectStore('datasets',{keyPath:'key'});};q.onsuccess=()=>resolve(q.result);q.onerror=()=>{this.pending=null;reject(q.error);};});}
 private async read<T>(store:string,key:IDBValidKey):Promise<T|null>{const db=await this.db();return new Promise((resolve,reject)=>{const q=db.transaction(store).objectStore(store).get(key);q.onsuccess=()=>resolve(q.result??null);q.onerror=()=>reject(q.error);});}
 private async write(store:string,value:unknown,key?:IDBValidKey){const db=await this.db();await new Promise<void>((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(value,key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}
 getManifest(){return this.read<NationalManifest>('metadata',NATIONAL_ADAPTER_VERSION+':manifest');}
 putManifest(m:NationalManifest){return this.write('metadata',m,NATIONAL_ADAPTER_VERSION+':manifest');}
 get(c:NationalCountry,v:string){return this.read<NationalStored>('datasets',`${NATIONAL_ADAPTER_VERSION}:${c}:${v}`);}
 async latest(c:NationalCountry){const v=await this.read<string>('metadata',`${NATIONAL_ADAPTER_VERSION}:${c}:latest`);return v?this.get(c,v):null;}
 async put(v:NationalStored){await this.write('datasets',{...v,key:`${NATIONAL_ADAPTER_VERSION}:${v.country}:${v.version}`});await this.write('metadata',v.version,`${NATIONAL_ADAPTER_VERSION}:${v.country}:latest`);}
}
export async function nationalSha256(raw:string){const bytes=new TextEncoder().encode(raw);return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join('');}
export function validateNationalManifest(value:unknown):NationalManifest{
 const m=value as NationalManifest;
 if(!m||m.schema!==1||m.adapter!==NATIONAL_ADAPTER_VERSION||!Number.isFinite(m.checkedAt)||!Array.isArray(m.entries)||!Array.isArray(m.missing))throw new Error('INVALID_MANIFEST');
 const seen=new Set<string>();
 for(const e of m.entries){if(!NATIONAL_COUNTRIES.includes(e.country)||seen.has(e.country)||!/^[a-f0-9]{64}$/.test(e.version)||!Number.isSafeInteger(e.bytes)||e.bytes<=0||e.bytes>32*1024*1024||!Number.isSafeInteger(e.count)||e.count<0||!e.bounds||!Object.values(e.bounds).every(Number.isFinite)||e.bounds.west>e.bounds.east||e.bounds.south>e.bounds.north)throw new Error('INVALID_MANIFEST');seen.add(e.country);}
 if(m.missing.some(c=>!NATIONAL_COUNTRIES.includes(c)||seen.has(c))||new Set(m.missing).size!==m.missing.length||seen.size+m.missing.length!==4)throw new Error('INVALID_MANIFEST');return m;
}
/** National files are shared across views. Cancellation belongs to each view, not to other maps' downloads. */
export class NationalAirspaceProvider{
 private cache:NationalCache;private fetcher:typeof fetch;private now:()=>number;
 private manifestUrl:string;private datasetUrl:(entry:NationalEntry)=>string;
 private manifest:NationalManifest|null=null;private manifestCached=false;private manifestRequest:Promise<NationalManifest|null>|null=null;
 private requests=new Map<string,Promise<NationalCountryResult>>();private memory=new Map<string,NationalDataset>();
 constructor(options:{cache?:NationalCache;fetcher?:typeof fetch;now?:()=>number;manifestUrl?:string;datasetUrl?:(entry:NationalEntry)=>string}={}){this.cache=options.cache??new IndexedDbNationalCache();this.fetcher=options.fetcher??((...args)=>fetch(...args));this.now=options.now??Date.now;this.manifestUrl=options.manifestUrl??'/api/airspace-national/manifest';this.datasetUrl=options.datasetUrl??(e=>`/api/airspace-national/${e.country.toLowerCase()}?version=${e.version}`);}
 private async read(url:string){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);try{const r=await this.fetcher(url,{signal:controller.signal,cache:'no-store'});if(!r.ok)throw new Error(`HTTP_${r.status}`);return await r.text();}finally{clearTimeout(timer);}}
 async getManifest(online:boolean){
  if(this.manifest&&!this.manifestCached&&this.now()-this.manifest.checkedAt<NATIONAL_CACHE_FRESH_MS)return this.manifest;
  if(this.manifestRequest)return this.manifestRequest;
  this.manifestRequest=(async()=>{if(online)try{const m=validateNationalManifest(JSON.parse(await this.read(this.manifestUrl)));this.manifest=m;this.manifestCached=false;try{await this.cache.putManifest(m);}catch{}return m;}catch{}
   try{const m=validateNationalManifest(await this.cache.getManifest());this.manifest=m;this.manifestCached=true;return m;}catch{return null;}
  })().finally(()=>{this.manifestRequest=null;});return this.manifestRequest;
 }
 private async decode(v:NationalStored):Promise<NationalDataset>{
  const key=`${v.country}:${v.version}`;const existing=this.memory.get(key);if(existing)return existing;
  if(await nationalSha256(v.raw)!==v.version)throw new Error('HASH_MISMATCH');
  const d=adaptNationalExport(JSON.parse(v.raw),v.country,v.version);this.memory.set(key,d);while(this.memory.size>8)this.memory.delete(this.memory.keys().next().value!);return d;
 }
 private country(entry:NationalEntry,online:boolean,manifestStale:boolean):Promise<NationalCountryResult>{
  const key=`${entry.country}:${entry.version}`;const existing=this.requests.get(key);if(existing)return existing;
  const task=(async()=>{
   let cached:NationalStored|null=null;try{cached=await this.cache.get(entry.country,entry.version);}catch{}
   if(cached&&(cached.country!==entry.country||cached.version!==entry.version||typeof cached.raw!=='string'))cached=null;
   if(cached)try{const data=await this.decode(cached);if(data.airspaces.features.length!==entry.count)throw new Error('COUNT_MISMATCH');return{country:entry.country,state:manifestStale?'STALE':'AVAILABLE',data,fromCache:true,error:null} as NationalCountryResult;}catch{cached=null;}
   if(online)try{
    const raw=await this.read(this.datasetUrl(entry));
    if(new TextEncoder().encode(raw).length!==entry.bytes)throw new Error('SIZE_MISMATCH');
    const stored={country:entry.country,version:entry.version,raw,checkedAt:this.now()},data=await this.decode(stored);
    if(data.airspaces.features.length!==entry.count)throw new Error('COUNT_MISMATCH');
    let error:string|null=null;try{await this.cache.put(stored);}catch{error='CACHE_WRITE_FAILED';}
    return{country:entry.country,state:manifestStale?'STALE':'AVAILABLE',data,fromCache:false,error} as NationalCountryResult;
   }catch(e){return this.fallback(entry.country,e instanceof Error?e.message:'UNAVAILABLE');}
   return this.fallback(entry.country,'OFFLINE');
  })().finally(()=>this.requests.delete(key));this.requests.set(key,task);return task;
 }
 private async fallback(country:NationalCountry,error:string):Promise<NationalCountryResult>{
  try{const v=await this.cache.latest(country);if(v&&v.country===country&&typeof v.raw==='string'&&/^[a-f0-9]{64}$/.test(v.version))return{country,state:'STALE',data:await this.decode(v),fromCache:true,error};}catch{}
  return{country,state:'UNAVAILABLE',data:null,fromCache:false,error};
 }
 async load(bounds:GeographicBounds,online:boolean):Promise<NationalViewResult>{
  const manifest=await this.getManifest(online),wanted=countriesForBounds(bounds,manifest);
  if(!wanted.length)return{state:'OUTSIDE',countries:[],manifestFromCache:this.manifestCached};
  const stale=!manifest||this.now()-manifest.checkedAt>NATIONAL_CACHE_FRESH_MS;
  const countries=await Promise.all(wanted.map(c=>{const entry=manifest?.entries.find(e=>e.country===c);return entry?this.country(entry,online,stale):this.fallback(c,'EXPORT_MISSING');}));
  return{countries,state:countries.every(c=>c.state==='UNAVAILABLE')?'UNAVAILABLE':countries.some(c=>c.state!=='AVAILABLE')?'STALE':'AVAILABLE',manifestFromCache:this.manifestCached};
 }
}
