import {adaptNationalExport,type NationalDataset} from './airspaceNationalDataset.ts';
import {NationalAirspaceProvider,nationalSha256,type NationalViewResult,type NationalCountryResult} from './airspaceNationalProvider.ts';
import {AIRSPACE_EUROPE_ACTIVE,airspaceEuropeVersionKey,isAirspaceEuropeVersion,parseAirspaceEuropePointer,europeDirectOrigin,verifyEuropeCohort} from './airspaceEuropeRelease.ts';
import {AirspaceCatalogIndex,validateAirspaceCatalog,catalogAssetKey,type AirspaceCatalog,type CatalogAsset} from './airspaceCatalog.ts';
import {AirspaceRequestPool,airspaceAbort} from './airspaceRequestPool.ts';
import {EUROPE_LAST_CATALOG_KEY,IndexedDbCatalogCache,type CatalogCache} from './airspaceCatalogCache.ts';
import {AirspaceSpatialIndex,geometryIntersectsRegions} from './airspaceSpatialIndex.ts';
import {getAirspaceVisualCategory,isAirspaceCategoryVisibleAtZoom} from './airspaceMapStyle.ts';
import {type AirspaceFeatureCollection} from './openaip.ts';
import type {GeographicBounds} from './airspaceTiles.ts';
export interface CatalogScope {bounds:GeographicBounds;zoom:number;context?:boolean;}
export function catalogFeatureVisible(f:AirspaceFeatureCollection['features'][number],scopes:readonly CatalogScope[]){const regions=scopes.filter(s=>s.context||isAirspaceCategoryVisibleAtZoom(getAirspaceVisualCategory(f.properties),s.zoom)).map(s=>s.bounds);return regions.length>0&&geometryIntersectsRegions(f.geometry,regions);}
interface MemoryRecord {data:NationalDataset;bytes:number;}
const EUROPE_RELAY = "/api/airspace-r2/";
const CATALOG_MAX_BYTES = 8 * 1024 * 1024;
class AirspaceIntegrityError extends Error {}

/** Loads one validated European release per provider session. */
export class CatalogAirspaceProvider{
 private fetcher:typeof fetch;private cache:CatalogCache;private pool:AirspaceRequestPool;private fallback:NationalAirspaceProvider;
 private catalog:AirspaceCatalog|null=null;private index:AirspaceCatalogIndex|null=null;private legacy=false;private memory=new Map<string,MemoryRecord>();private bytes=0;private budget:number;private catalogUrl:string;private assetBase:string;private europeVersion:string|undefined;private followActive:boolean;
 private directOrigin?:string;
 private requireFullCoverage:boolean;
 private catalogFromCache=false;
 private russiaExclusion?: AirspaceSpatialIndex;
 getRussiaExclusion(){return this.russiaExclusion;}
 private protectedKeys=new Set<string>();private pruning:Promise<void>=Promise.resolve();
 private metrics={requests:0,decodedNetworkBytes:0,aborted:0,memoryHits:0,diskHits:0,decodeMs:0};
 constructor(options:{fetcher?:typeof fetch;cache?:CatalogCache;memoryBytes?:number;concurrency?:number;catalogUrl?:string;europeVersion?:string;followActive?:boolean;directBase?:string;requireFullCoverage?:boolean;legacy?:NationalAirspaceProvider}={}){
  this.fetcher=options.fetcher??((input,init)=>fetch(input,init));this.cache=options.cache??new IndexedDbCatalogCache();this.pool=new AirspaceRequestPool(options.concurrency??2);this.budget=options.memoryBytes??24*1024*1024;if(!Number.isSafeInteger(this.budget)||this.budget<0)throw Error('INVALID_MEMORY_BUDGET');this.europeVersion=options.europeVersion;this.followActive=Boolean(this.europeVersion&&options.followActive);
  if(this.europeVersion!==undefined&&!isAirspaceEuropeVersion(this.europeVersion))throw Error('INVALID_EUROPE_CATALOG_VERSION');
  this.directOrigin=this.europeVersion?europeDirectOrigin(options.directBase):undefined;
  this.requireFullCoverage=Boolean(this.europeVersion&&(this.directOrigin||options.requireFullCoverage));
  this.assetBase=this.europeVersion?`/api/airspace-r2/${airspaceEuropeVersionKey(this.europeVersion)}`:'/api/airspace-catalog';
  this.catalogUrl=this.europeVersion?`${this.assetBase}/catalog.json`:options.catalogUrl??`${this.assetBase}/catalog`;this.fallback=options.legacy??new NationalAirspaceProvider({fetcher:this.fetcher});
 }
 getMetrics(){return {...this.metrics,...this.pool.getMetrics(),memoryBytes:this.bytes,memoryBudget:this.budget,memoryEntries:this.memory.size,catalogVersion:this.catalog?.version??null};}
 private async text(url:string,signal:AbortSignal,max:number,cache:RequestCache='no-store'){
  const c=new AbortController(),abort=()=>c.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)c.abort();const timer=setTimeout(()=>c.abort(),12000);this.metrics.requests++;
  try{const r=await this.fetcher(url,{signal:c.signal,cache,...(this.directOrigin&&url.startsWith(this.directOrigin+'/')?{credentials:'omit',redirect:'error'} as const:{})});if(!r.ok)throw Error(`HTTP_${r.status}`);const reader=r.body?.getReader();if(!reader)throw new AirspaceIntegrityError('EMPTY_BODY');const chunks:Uint8Array[]=[];let size=0;
   try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;if(size>max)throw Error('RESPONSE_TOO_LARGE');chunks.push(p.value);}}catch(e){await reader.cancel().catch(()=>{});throw e;}
   if(c.signal.aborted)throw airspaceAbort();const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}this.metrics.decodedNetworkBytes+=size;try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new AirspaceIntegrityError('INVALID_RESPONSE_UTF8');}
  }catch(e){if(signal.aborted){this.metrics.aborted++;throw airspaceAbort();}if(c.signal.aborted)throw Error('TIMEOUT');throw e;}finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
 }
 private async europeRead<T>(key:string,max:number,verify:(raw:string)=>T|Promise<T>,signal?:AbortSignal,immutable=false):Promise<T>{
  const relay=EUROPE_RELAY+key;
  const urls=this.directOrigin?[this.directOrigin+'/'+key,relay]:[relay];
  return this.pool.read(key,async work=>{
   // One extra integrity retry per versioned object, shared by both transports.
   let retryAvailable=immutable;
   const read=async(url:string,cache:RequestCache)=>{
    if(work.aborted)throw airspaceAbort();
    const result=await verify(await this.text(url,work,max,cache));
    if(work.aborted)throw airspaceAbort();
    return result;
   };
   for(const url of urls){
    try{
     try{return await read(url,immutable&&url!==relay?'default':'no-store');}
     catch(error){
      if(work.aborted||!retryAvailable||!(error instanceof AirspaceIntegrityError))throw error;
      retryAvailable=false;
      return await read(url,'no-store');
     }
    }catch(error){
     if(work.aborted||url===relay)throw error;
    }
   }
   throw Error('EUROPE_TRANSPORT_UNAVAILABLE');
  },signal);
 }

 private async validateCatalog(raw:string,expected?:string){
  let catalog:AirspaceCatalog;
  try{catalog=validateAirspaceCatalog(JSON.parse(raw));}
  catch(error){throw new AirspaceIntegrityError(error instanceof Error?error.message:'INVALID_AIRSPACE_CATALOG');}
  const {version,...content}=catalog;
  if((expected&&version!==expected)||await nationalSha256(JSON.stringify(content))!==version)throw new AirspaceIntegrityError('CATALOG_HASH_MISMATCH');
  if(this.requireFullCoverage){
   const countries=verifyEuropeCohort(catalog,'EUROPE_FULL_COVERAGE_REQUIRED',true);
   if(countries.some(country=>!country.assets.some(asset=>asset.kind==='detail')||
      country.assets.some(asset=>!country.bands.some(band=>band.kind===asset.kind&&band.cells.length)))){
    throw Error('EUROPE_CATALOG_INDEX_MISSING');
   }
  }
  return catalog;
 }

 private useCatalog(catalog:AirspaceCatalog,fromCache:boolean){
  if(this.catalog)return;
  this.catalog=catalog;
  this.catalogFromCache=fromCache;
  this.russiaExclusion=catalog.excludedRussiaCells ? new AirspaceSpatialIndex(catalog.excludedRussiaCells) : undefined;
  this.index=new AirspaceCatalogIndex(catalog);
  this.protectedKeys=new Set(catalog.countries.flatMap(c=>c.assets.map(catalogAssetKey)));
 }

 private async ensureCatalog(online:boolean,signal?:AbortSignal){
  if(this.catalog||this.legacy)return;
  if(!this.europeVersion){
   try{
    const url=this.catalogUrl;
    const raw=await this.pool.read(url,s=>this.text(url,s,CATALOG_MAX_BYTES),signal);
    const catalog=await this.validateCatalog(raw);
    if(signal?.aborted)throw airspaceAbort();
    this.useCatalog(catalog,false);
   }catch(error){
    if(signal?.aborted)throw airspaceAbort();
    if(error instanceof Error&&error.message==='HTTP_404'){this.legacy=true;return;}
    throw error;
   }
   return;
  }

  if(online){
   const versions=[this.europeVersion];
   if(this.followActive){
    try{
     const pointer=await this.europeRead(AIRSPACE_EUROPE_ACTIVE,4096,raw=>parseAirspaceEuropePointer(JSON.parse(raw)),signal);
     versions.unshift(pointer.current,...(pointer.previous?[pointer.previous]:[]));
    }catch{if(signal?.aborted)throw airspaceAbort();}
   }
   for(const version of new Set(versions)){
    try{
     const {catalog,raw}=await this.europeRead(airspaceEuropeVersionKey(version)+'/catalog.json',CATALOG_MAX_BYTES,
      async raw=>({catalog:await this.validateCatalog(raw,version),raw}),signal,true);
     if(signal?.aborted)throw airspaceAbort();
     if(this.catalog)return;
     this.useCatalog(catalog,false);
     try{
      await this.cache.put({key:EUROPE_LAST_CATALOG_KEY,asset:EUROPE_LAST_CATALOG_KEY,version,raw,
       bytes:new TextEncoder().encode(raw).length,accessedAt:Date.now()});
     }catch{} // A failed offline cache write must not block live coverage.
     return;
    }catch(error){
     if(signal?.aborted)throw airspaceAbort();
     if(!this.followActive){
      // A pinned deployment can only recover the same version from disk.
      break;
     }
    }
   }
  }

  try{
   const stored=await this.cache.get(EUROPE_LAST_CATALOG_KEY);
   if(stored?.key===EUROPE_LAST_CATALOG_KEY&&isAirspaceEuropeVersion(stored.version)&&
      (this.followActive||stored.version===this.europeVersion)&&typeof stored.raw==='string'&&
      new TextEncoder().encode(stored.raw).length<=CATALOG_MAX_BYTES){
    const catalog=await this.validateCatalog(stored.raw,stored.version);
    if(signal?.aborted)throw airspaceAbort();
    this.useCatalog(catalog,true);
    return;
   }
  }catch{if(signal?.aborted)throw airspaceAbort();}
  throw Error('EUROPE_CATALOG_UNAVAILABLE');
 }
 private remember(key:string,data:NationalDataset,rawBytes:number,normalizedBytes?:number){const bytes=rawBytes+(normalizedBytes??new TextEncoder().encode(JSON.stringify(data.airspaces)).length);if(bytes>this.budget)return;const old=this.memory.get(key);if(old)this.bytes-=old.bytes;this.memory.delete(key);this.memory.set(key,{data,bytes});this.bytes+=bytes;while(this.bytes>this.budget){const [first,r]=this.memory.entries().next().value!;this.memory.delete(first);this.bytes-=r.bytes;}}
 private async asset(asset:CatalogAsset,online:boolean,signal?:AbortSignal):Promise<{data:NationalDataset;fromCache:boolean;error:string|null}>{
  const key=catalogAssetKey(asset),cached=this.memory.get(key);if(cached){this.memory.delete(key);this.memory.set(key,cached);this.metrics.memoryHits++;return{data:cached.data,fromCache:true,error:null};}
  let raw:string|null=null,fromCache=false,error:string|null=null;
  try{const v=await this.cache.get(key);if(v?.key===key&&v.version===asset.version&&v.asset===`${asset.country}:${asset.kind}`&&typeof v.raw==='string'&&await nationalSha256(v.raw)===asset.version){raw=v.raw;fromCache=true;this.metrics.diskHits++;}}catch{}
  if(signal?.aborted)throw airspaceAbort();
  const decode=async (text:string)=>{
   if(new TextEncoder().encode(text).length!==asset.bytes||await nationalSha256(text)!==asset.version)throw new AirspaceIntegrityError('ASSET_INTEGRITY_MISMATCH');
   const start=performance.now(),data=adaptNationalExport(JSON.parse(text),asset.country,asset.version);
   this.metrics.decodeMs+=performance.now()-start;
   if(data.airspaces.features.length!==asset.count)throw Error('ASSET_COUNT_MISMATCH');
   return {raw:text,data};
  };
  let decoded;
  if(raw!==null)decoded=await decode(raw);
  else{
   if(!online)throw Error('OFFLINE');
   if(this.europeVersion){
    const key=airspaceEuropeVersionKey(this.catalog!.version)+'/'+asset.file;
    decoded=await this.europeRead(key,32*1024*1024,decode,signal,true);
   }else{
    const url=`${this.assetBase}/${asset.file}`;
    decoded=await decode(await this.pool.read(url,s=>this.text(url,s,32*1024*1024),signal));
   }
  }
  const {data}=decoded;
  raw=decoded.raw;
  if(signal?.aborted)throw airspaceAbort();this.remember(key,data,asset.bytes,asset.normalizedBytes);
  if(!fromCache){try{await this.cache.put({key,asset:`${asset.country}:${asset.kind}`,version:asset.version,raw,bytes:asset.bytes,accessedAt:Date.now()});this.pruning=this.pruning.catch(()=>{}).then(()=>this.cache.prune(this.protectedKeys,128*1024*1024)).catch(()=>{});}catch{error='CACHE_WRITE_FAILED';}}
  return{data,fromCache,error};
 }
 async load(scopes:readonly CatalogScope[],online:boolean,signal?:AbortSignal):Promise<NationalViewResult>{
  if(scopes.some(s=>!Number.isFinite(s.zoom)||s.zoom<0||s.zoom>24||!Object.values(s.bounds).every(Number.isFinite)||s.bounds.south< -90||s.bounds.north>90||s.bounds.south>s.bounds.north))throw Error('INVALID_VIEWPORT');
  if(signal?.aborted)throw airspaceAbort();try{await this.ensureCatalog(online,signal);}catch(e){if(signal?.aborted)throw airspaceAbort();return{state:'UNAVAILABLE',countries:[],manifestFromCache:false};}
  if(this.legacy){const results=await Promise.all(scopes.map(s=>this.fallback.load(s.bounds,online)));if(signal?.aborted)throw airspaceAbort();const countries=[...new Map(results.flatMap(r=>r.countries).map(c=>[c.country,c])).values()];return{state:countries.length?countries.every(c=>c.state==='UNAVAILABLE')?'UNAVAILABLE':countries.some(c=>c.state==='STALE')?'STALE':'AVAILABLE':'OUTSIDE',countries,manifestFromCache:results.some(r=>r.manifestFromCache)};}
  const selected=[...new Map(scopes.flatMap(s=>this.index!.select([s.bounds],s.context?24:s.zoom).concat(s.context?this.index!.select([s.bounds],0):[])).map(a=>[catalogAssetKey(a),a])).values()];
  const detailedCountries=new Set(selected.filter(a=>a.kind==='detail').map(a=>a.country));const assets=selected.filter(a=>a.kind==='detail'||!detailedCountries.has(a.country));
  if(!assets.length){const hasData=this.index!.hasData(scopes.map(s=>s.bounds));return{state:hasData?'AVAILABLE':'OUTSIDE',countries:[],manifestFromCache:this.catalogFromCache,noVisibleAirspace:hasData};}
  const loaded=await Promise.all(assets.map(async a=>{try{return{asset:a,...await this.asset(a,online,signal)};}catch(e){if(signal?.aborted)throw airspaceAbort();const error=e instanceof Error?e.message:'UNAVAILABLE';const low=selected.find(p=>p.country===a.country&&p.kind==='low');if(a.kind==='detail'&&low)try{return{asset:low,...await this.asset(low,online,signal),error:`DETAIL_UNAVAILABLE:${error}`,incomplete:true};}catch{if(signal?.aborted)throw airspaceAbort();}return{asset:a,data:null,fromCache:false,error};}}));if(signal?.aborted)throw airspaceAbort();
  const countries:NationalCountryResult[]=[];
  for(const country of [...new Set(assets.map(a=>a.country))]){
   const parts=loaded.filter(p=>p.asset.country===country),good=parts.filter(p=>p.data),first=(good.find(p=>p.asset.kind==='detail')??good[0])?.data;
   if(!first){countries.push({country,data:null,state:'UNAVAILABLE',fromCache:false,error:parts[0]?.error??'UNAVAILABLE'});continue;}
   const ordered=[...good].sort((a,b)=>Number(b.asset.kind==='detail')-Number(a.asset.kind==='detail'));
   const byId=new Map<string,AirspaceFeatureCollection['features'][number]>();for(const part of ordered)for(const f of part.data!.airspaces.features)if(!byId.has(f.properties.airspaceId))byId.set(f.properties.airspaceId,f);
   const combined:AirspaceFeatureCollection={type:'FeatureCollection',features:[...byId.values()]};
   // Keep whole geometries and source order, with a viewport halo for smooth local pans.
   // Do not send thousands of unrelated country features to MapLibre on every view change.
   const renderScopes=scopes.map(s=>{if(s.context)return s;const b=s.bounds,width=b.west<=b.east?b.east-b.west:360-b.west+b.east,dx=width/2,dy=(b.north-b.south)/2;return{...s,bounds:width*2>=360?{west:-180,east:180,south:Math.max(-90,b.south-dy),north:Math.min(90,b.north+dy)}:{west:b.west-dx,east:b.east+dx,south:Math.max(-90,b.south-dy),north:Math.min(90,b.north+dy)}};});
   const features=combined.features.filter(f=>catalogFeatureVisible(f,renderScopes));
   countries.push({country,state:parts.some(p=>!p.data||('incomplete' in p&&p.incomplete))?'STALE':'AVAILABLE',fromCache:parts.every(p=>p.fromCache),error:parts.find(p=>p.error)?.error??null,data:{...first,airspaces:{type:'FeatureCollection',features},issues:good.flatMap(p=>p.data!.issues),sourceUpdatedAt:this.catalog!.countries.find(c=>c.country===country)!.sourceUpdatedAt}});
  }
  return{state:countries.every(c=>!c.data)?'UNAVAILABLE':countries.some(c=>c.state!=='AVAILABLE')?'STALE':'AVAILABLE',countries,manifestFromCache:this.catalogFromCache,partial:loaded.some(p=>!p.data||('incomplete' in p&&p.incomplete))&&loaded.some(p=>p.data),noVisibleAirspace:loaded.every(p=>p.data&&!('incomplete' in p&&p.incomplete))&&countries.some(c=>c.data)&&!countries.some(c=>c.data?.airspaces.features.some(f=>catalogFeatureVisible(f,scopes)))};
 }
}
