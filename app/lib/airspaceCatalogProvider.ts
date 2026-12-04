import {adaptNationalExport,type NationalDataset} from './airspaceNationalDataset.ts';
import {NationalAirspaceProvider,nationalSha256,type NationalViewResult,type NationalCountryResult} from './airspaceNationalProvider.ts';
import {AIRSPACE_EUROPE_ACTIVE,airspaceEuropeVersionKey,isAirspaceEuropeVersion,parseAirspaceEuropePointer} from './airspaceEuropeRelease.ts';
import {AirspaceCatalogIndex,validateAirspaceCatalog,catalogAssetKey,type AirspaceCatalog,type CatalogAsset} from './airspaceCatalog.ts';
import {AirspaceRequestPool,airspaceAbort} from './airspaceRequestPool.ts';
import {IndexedDbCatalogCache,type CatalogCache} from './airspaceCatalogCache.ts';
import {AirspaceSpatialIndex,geometryIntersectsRegions} from './airspaceSpatialIndex.ts';
import {getAirspaceVisualCategory,isAirspaceCategoryVisibleAtZoom} from './airspaceMapStyle.ts';
import {type AirspaceFeatureCollection} from './openaip.ts';
import type {GeographicBounds} from './airspaceTiles.ts';
export interface CatalogScope {bounds:GeographicBounds;zoom:number;context?:boolean;}
export function catalogFeatureVisible(f:AirspaceFeatureCollection['features'][number],scopes:readonly CatalogScope[]){const regions=scopes.filter(s=>s.context||isAirspaceCategoryVisibleAtZoom(getAirspaceVisualCategory(f.properties),s.zoom)).map(s=>s.bounds);return regions.length>0&&geometryIntersectsRegions(f.geometry,regions);}
interface MemoryRecord {data:NationalDataset;bytes:number;}
/** Schema 2 is development-local only; schema 1 R2 remains handled by the existing provider. */
export class CatalogAirspaceProvider{
 private fetcher:typeof fetch;private cache:CatalogCache;private pool:AirspaceRequestPool;private fallback:NationalAirspaceProvider;
 private catalog:AirspaceCatalog|null=null;private index:AirspaceCatalogIndex|null=null;private legacy=false;private memory=new Map<string,MemoryRecord>();private bytes=0;private budget:number;private catalogUrl:string;private assetBase:string;private europeVersion:string|undefined;private followActive:boolean;
 private russiaExclusion?: AirspaceSpatialIndex;
 getRussiaExclusion(){return this.russiaExclusion;}
 private protectedKeys=new Set<string>();private pruning:Promise<void>=Promise.resolve();
 private metrics={requests:0,decodedNetworkBytes:0,aborted:0,memoryHits:0,diskHits:0,decodeMs:0};
 constructor(options:{fetcher?:typeof fetch;cache?:CatalogCache;memoryBytes?:number;concurrency?:number;catalogUrl?:string;europeVersion?:string;followActive?:boolean;legacy?:NationalAirspaceProvider}={}){
  this.fetcher=options.fetcher??((input,init)=>fetch(input,init));this.cache=options.cache??new IndexedDbCatalogCache();this.pool=new AirspaceRequestPool(options.concurrency??2);this.budget=options.memoryBytes??24*1024*1024;if(!Number.isSafeInteger(this.budget)||this.budget<0)throw Error('INVALID_MEMORY_BUDGET');this.europeVersion=options.europeVersion;this.followActive=Boolean(this.europeVersion&&options.followActive);
  if(this.europeVersion!==undefined&&!isAirspaceEuropeVersion(this.europeVersion))throw Error('INVALID_EUROPE_CATALOG_VERSION');
  this.assetBase=this.europeVersion?`/api/airspace-r2/${airspaceEuropeVersionKey(this.europeVersion)}`:'/api/airspace-catalog';
  this.catalogUrl=this.europeVersion?`${this.assetBase}/catalog.json`:options.catalogUrl??`${this.assetBase}/catalog`;this.fallback=options.legacy??new NationalAirspaceProvider({fetcher:this.fetcher});
 }
 getMetrics(){return {...this.metrics,...this.pool.getMetrics(),memoryBytes:this.bytes,memoryBudget:this.budget,memoryEntries:this.memory.size,catalogVersion:this.catalog?.version??null};}
 private async text(url:string,signal:AbortSignal,max:number){
  const c=new AbortController(),abort=()=>c.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)c.abort();const timer=setTimeout(()=>c.abort(),12000);this.metrics.requests++;
  try{const r=await this.fetcher(url,{signal:c.signal,cache:'no-store'});if(!r.ok)throw Error(`HTTP_${r.status}`);const reader=r.body?.getReader();if(!reader)throw Error('EMPTY_BODY');const chunks:Uint8Array[]=[];let size=0;
   try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;if(size>max)throw Error('RESPONSE_TOO_LARGE');chunks.push(p.value);}}catch(e){await reader.cancel();throw e;}
   if(c.signal.aborted)throw airspaceAbort();const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}this.metrics.decodedNetworkBytes+=size;return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  }catch(e){if(signal.aborted){this.metrics.aborted++;throw airspaceAbort();}if(c.signal.aborted)throw Error('TIMEOUT');throw e;}finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
 }
 private async ensureCatalog(signal?:AbortSignal){
  if(this.catalog||this.legacy)return;
  const relay='/api/airspace-r2/';
  const versions=[this.europeVersion];
  if(this.followActive){
   const url=relay+AIRSPACE_EUROPE_ACTIVE;
   try{
    const pointer=parseAirspaceEuropePointer(JSON.parse(await this.pool.read(url,s=>this.text(url,s,4096),signal)));
    versions.unshift(pointer.current,...(pointer.previous?[pointer.previous]:[]));
   }catch{if(signal?.aborted)throw airspaceAbort();}
  }
  let catalog:AirspaceCatalog|undefined;
  for(const expected of new Set(versions)){
   const base=expected?relay+airspaceEuropeVersionKey(expected):this.assetBase;
   const url=expected?base+'/catalog.json':this.catalogUrl;
   try{
    const raw=await this.pool.read(url,s=>this.text(url,s,8*1024*1024),signal);
    const candidate=validateAirspaceCatalog(JSON.parse(raw)),{version,...content}=candidate;
    if((expected&&version!==expected)||await nationalSha256(JSON.stringify(content))!==version)throw Error('CATALOG_HASH_MISMATCH');
    if(signal?.aborted)throw airspaceAbort();
    if(this.catalog)return;
    catalog=candidate;this.assetBase=base;break;
   }catch(e){
    if(signal?.aborted)throw airspaceAbort();
    if(!this.europeVersion&&e instanceof Error&&e.message==='HTTP_404'){this.legacy=true;return;}
    if(!this.followActive)throw e;
   }
  }
  if(!catalog)throw Error('EUROPE_CATALOG_UNAVAILABLE');
  this.catalog=catalog;
  this.russiaExclusion=catalog.excludedRussiaCells ? new AirspaceSpatialIndex(catalog.excludedRussiaCells) : undefined;
  this.index=new AirspaceCatalogIndex(catalog);this.protectedKeys=new Set(catalog.countries.flatMap(c=>c.assets.map(catalogAssetKey)));
 }
 private remember(key:string,data:NationalDataset,rawBytes:number,normalizedBytes?:number){const bytes=rawBytes+(normalizedBytes??new TextEncoder().encode(JSON.stringify(data.airspaces)).length);if(bytes>this.budget)return;const old=this.memory.get(key);if(old)this.bytes-=old.bytes;this.memory.delete(key);this.memory.set(key,{data,bytes});this.bytes+=bytes;while(this.bytes>this.budget){const [first,r]=this.memory.entries().next().value!;this.memory.delete(first);this.bytes-=r.bytes;}}
 private async asset(asset:CatalogAsset,online:boolean,signal?:AbortSignal):Promise<{data:NationalDataset;fromCache:boolean;error:string|null}>{
  const key=catalogAssetKey(asset),cached=this.memory.get(key);if(cached){this.memory.delete(key);this.memory.set(key,cached);this.metrics.memoryHits++;return{data:cached.data,fromCache:true,error:null};}
  let raw:string|null=null,fromCache=false,error:string|null=null;
  try{const v=await this.cache.get(key);if(v?.key===key&&v.version===asset.version&&v.asset===`${asset.country}:${asset.kind}`&&typeof v.raw==='string'&&await nationalSha256(v.raw)===asset.version){raw=v.raw;fromCache=true;this.metrics.diskHits++;}}catch{}
  if(signal?.aborted)throw airspaceAbort();
  if(raw===null){if(!online)throw Error('OFFLINE');const url=`${this.assetBase}/${asset.file}`;raw=await this.pool.read(key,s=>this.text(url,s,32*1024*1024),signal);}
  if(signal?.aborted)throw airspaceAbort();if(new TextEncoder().encode(raw).length!==asset.bytes||await nationalSha256(raw)!==asset.version)throw Error('ASSET_INTEGRITY_MISMATCH');if(signal?.aborted)throw airspaceAbort();
  const start=performance.now(),data=adaptNationalExport(JSON.parse(raw),asset.country,asset.version);this.metrics.decodeMs+=performance.now()-start;if(data.airspaces.features.length!==asset.count)throw Error('ASSET_COUNT_MISMATCH');
  if(signal?.aborted)throw airspaceAbort();this.remember(key,data,asset.bytes,asset.normalizedBytes);
  if(!fromCache){try{await this.cache.put({key,asset:`${asset.country}:${asset.kind}`,version:asset.version,raw,bytes:asset.bytes,accessedAt:Date.now()});this.pruning=this.pruning.catch(()=>{}).then(()=>this.cache.prune(this.protectedKeys,128*1024*1024)).catch(()=>{});}catch{error='CACHE_WRITE_FAILED';}}
  return{data,fromCache,error};
 }
 async load(scopes:readonly CatalogScope[],online:boolean,signal?:AbortSignal):Promise<NationalViewResult>{
  if(scopes.some(s=>!Number.isFinite(s.zoom)||s.zoom<0||s.zoom>24||!Object.values(s.bounds).every(Number.isFinite)||s.bounds.south< -90||s.bounds.north>90||s.bounds.south>s.bounds.north))throw Error('INVALID_VIEWPORT');
  if(signal?.aborted)throw airspaceAbort();try{await this.ensureCatalog(signal);}catch(e){if(signal?.aborted)throw airspaceAbort();return{state:'UNAVAILABLE',countries:[],manifestFromCache:false};}
  if(this.legacy){const results=await Promise.all(scopes.map(s=>this.fallback.load(s.bounds,online)));if(signal?.aborted)throw airspaceAbort();const countries=[...new Map(results.flatMap(r=>r.countries).map(c=>[c.country,c])).values()];return{state:countries.length?countries.every(c=>c.state==='UNAVAILABLE')?'UNAVAILABLE':countries.some(c=>c.state==='STALE')?'STALE':'AVAILABLE':'OUTSIDE',countries,manifestFromCache:results.some(r=>r.manifestFromCache)};}
  const selected=[...new Map(scopes.flatMap(s=>this.index!.select([s.bounds],s.context?24:s.zoom).concat(s.context?this.index!.select([s.bounds],0):[])).map(a=>[catalogAssetKey(a),a])).values()];
  const detailedCountries=new Set(selected.filter(a=>a.kind==='detail').map(a=>a.country));const assets=selected.filter(a=>a.kind==='detail'||!detailedCountries.has(a.country));
  if(!assets.length){const hasData=this.index!.hasData(scopes.map(s=>s.bounds));return{state:hasData?'AVAILABLE':'OUTSIDE',countries:[],manifestFromCache:false,noVisibleAirspace:hasData};}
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
  return{state:countries.every(c=>!c.data)?'UNAVAILABLE':countries.some(c=>c.state!=='AVAILABLE')?'STALE':'AVAILABLE',countries,manifestFromCache:false,partial:loaded.some(p=>!p.data||('incomplete' in p&&p.incomplete))&&loaded.some(p=>p.data),noVisibleAirspace:loaded.every(p=>p.data&&!('incomplete' in p&&p.incomplete))&&countries.some(c=>c.data)&&!countries.some(c=>c.data?.airspaces.features.some(f=>catalogFeatureVisible(f,scopes)))};
 }
}
