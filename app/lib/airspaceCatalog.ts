import {NATIONAL_ADAPTER_VERSION} from './airspaceNationalDataset.ts';
import {AirspaceSpatialIndex} from './airspaceSpatialIndex.ts';
import type {GeographicBounds} from './airspaceTiles.ts';
export const AIRSPACE_CATALOG_SCHEMA=2;
export interface CatalogAsset {country:string;kind:'low'|'detail';version:string;file:string;bytes:number;normalizedBytes?:number;gzipBytes:number;gzipSha256:string;count:number;}
export interface CatalogBand {minZoom:number;maxZoom:number|null;kind:'low'|'detail';cells:string[];}
export interface CatalogCountry {country:string;name:string;status:'AVAILABLE'|'UNAVAILABLE';sourceUrl:string;acquiredAt:string|null;sourceUpdatedAt:string|null;bands:CatalogBand[];assets:CatalogAsset[];}
export const RUSSIA_COVERAGE_NOTICE = "Couverture OpenAIP Russie non incluse";
export interface AirspaceCatalog {schema:2;adapter:typeof NATIONAL_ADAPTER_VERSION;version:string;indexDepth:10;excludedRussiaCells?: string[];countries:CatalogCountry[];airac:{status:'UNATTESTED';cycle:null};}
export const catalogAssetKey=(a:CatalogAsset)=>`${a.country}:${a.kind}:${a.version}`;
export function validateAirspaceCatalog(value:unknown):AirspaceCatalog{
 const c=value as AirspaceCatalog,hash=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 if(c?.schema!==2||c.adapter!==NATIONAL_ADAPTER_VERSION||!hash(c.version)||c.indexDepth!==10||c.airac?.status!=='UNATTESTED'||c.airac.cycle!==null||!Array.isArray(c.countries)||c.countries.length>300)throw Error('INVALID_AIRSPACE_CATALOG');
 const seen=new Set<string>();for(const e of c.countries){
  if(!/^[A-Z]{2}$/.test(e.country)||seen.has(e.country)||typeof e.name!=='string'||!['AVAILABLE','UNAVAILABLE'].includes(e.status)||e.sourceUrl!==`https://storage.openaip.net/openaip-system-exports/${e.country.toLowerCase()}_asp.geojson`||!Array.isArray(e.bands)||!Array.isArray(e.assets))throw Error('INVALID_CATALOG_COUNTRY');seen.add(e.country);
  const kinds=new Set<string>();for(const a of e.assets){if(a.country!==e.country||!['low','detail'].includes(a.kind)||kinds.has(a.kind)||!hash(a.version)||!hash(a.gzipSha256)||a.file!==`${a.country}.${a.kind}.${a.version}.geojson.gz`||!Number.isSafeInteger(a.count)||a.count<=0||!Number.isSafeInteger(a.bytes)||a.bytes<=0||a.bytes>32*1024*1024||!Number.isSafeInteger(a.gzipBytes)||a.gzipBytes<=0||a.gzipBytes>32*1024*1024)throw Error('INVALID_CATALOG_ASSET');if(a.normalizedBytes!==undefined&&(!Number.isSafeInteger(a.normalizedBytes)||a.normalizedBytes<=0||a.normalizedBytes>128*1024*1024))throw Error('INVALID_NORMALIZED_SIZE');kinds.add(a.kind);}
  for(const b of e.bands)if(!Number.isFinite(b.minZoom)||b.minZoom<0||b.minZoom>24||(b.maxZoom!==null&&(!Number.isFinite(b.maxZoom)||b.maxZoom<=b.minZoom))||!kinds.has(b.kind)||!Array.isArray(b.cells)||b.cells.length>300000||b.cells.some(s=>typeof s!=='string'||!/^[0-3]{0,10}$/.test(s)))throw Error('INVALID_CATALOG_INDEX');
  if(e.status==='UNAVAILABLE'&&(e.assets.length||e.bands.length))throw Error('UNAVAILABLE_CATALOG_HAS_DATA');
 }
 if (c.excludedRussiaCells !== undefined &&
     (!Array.isArray(c.excludedRussiaCells) || !c.excludedRussiaCells.length ||
      c.excludedRussiaCells.length > 300000 ||
      c.excludedRussiaCells.some(cell => typeof cell !== 'string' || !/^[0-3]{0,10}$/.test(cell)) ||
      !c.countries.some(country => country.country === 'RU' && country.status === 'UNAVAILABLE'))) {
  throw Error('INVALID_EUROPE_RUSSIA_EXCLUSION');
 }
 return c;
}
/** Country codes are metadata, not a hard-coded rendering restriction. */
export class AirspaceCatalogIndex{
 private countries: {entry:CatalogCountry;bands:{band:CatalogBand;index:AirspaceSpatialIndex}[]}[];
 readonly catalog:AirspaceCatalog;
 constructor(catalog:AirspaceCatalog){this.catalog=catalog;this.countries=catalog.countries.map(entry=>({entry,bands:entry.bands.map(band=>({band,index:new AirspaceSpatialIndex(band.cells)}))}));}
 hasData(regions:readonly GeographicBounds[]){return this.countries.some(c=>c.bands.some(b=>regions.some(r=>b.index.intersects(r))));}
 select(regions:readonly GeographicBounds[],zoom:number):CatalogAsset[]{const result:CatalogAsset[]=[];for(const {entry,bands}of this.countries){const kinds=new Set(bands.filter(({band,index})=>zoom>=band.minZoom&&(band.maxZoom===null||zoom<band.maxZoom)&&regions.some(r=>index.intersects(r))).map(x=>x.band.kind));result.push(...entry.assets.filter(a=>kinds.has(a.kind)));}return result;}
}
