import {openAipAirspacesToGeoJson,type AirspaceFeatureCollection,type OpenAipAirspace,type OpenAipFrequency} from './openaip.ts';
import type {GeographicBounds} from './airspaceTiles.ts';

export const NATIONAL_ADAPTER_VERSION='openaip-national-v1';
export const NATIONAL_COUNTRIES=['FR','BE','GB','MA'] as const;
export type NationalCountry=typeof NATIONAL_COUNTRIES[number];
/** Search envelopes derived from the inspected exports, not assertions of exhaustive national coverage. */
export const NATIONAL_ENVELOPES:Record<NationalCountry,GeographicBounds>={
 FR:{west:-8,south:39,east:10.7,north:51.17861},BE:{west:2,south:49.44778,east:6.40778,north:51.50528},
 GB:{west:-13,south:49.37947,east:3.16417,north:61},MA:{west:-16.46559,south:23.24506,east:-1.67694,north:35.94639},
};
export interface NationalEntry {country:NationalCountry;version:string;bytes:number;count:number;bounds:GeographicBounds;sourceUpdatedAt:string|null;localFileModifiedAt:string;}
export interface NationalManifest {schema:1;adapter:string;checkedAt:number;entries:NationalEntry[];missing:NationalCountry[];}
export interface NationalIssue {airspaceId:string;code:string;detail:string;}
export interface NationalDataset {country:string;version:string;airspaces:AirspaceFeatureCollection;issues:NationalIssue[];bounds:GeographicBounds;sourceUpdatedAt:string|null;}
function fail(ok:unknown,reason:string):asserts ok{if(!ok)throw new Error(`NATIONAL_DATA_INVALID:${reason}`);}
function object(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v);}
function validLimit(v:unknown){return object(v)&&typeof v.value==='number'&&Number.isFinite(v.value)&&[0,1,6].includes(v.unit as number)&&[0,1,2].includes(v.referenceDatum as number);}
function frequencies(raw:unknown,id:string,issues:NationalIssue[]):OpenAipFrequency[]{
 if(raw===undefined)return[];fail(Array.isArray(raw),'frequencies');
 return raw.map((v:unknown)=>{
  fail(object(v),'frequency object');
  if(typeof v.value==='string'&&typeof v.unit==='number')return {...v} as unknown as OpenAipFrequency;
  // Two real GB records contain a JSON object spread into character keys.
  const keys=Object.keys(v).filter(k=>/^\d+$/.test(k)).sort((a,b)=>Number(a)-Number(b));
  fail(keys.length>0&&keys.every((k,i)=>Number(k)===i&&typeof v[k]==='string'&&(v[k] as string).length===1),'malformed frequency');
  let decoded:unknown;try{decoded=JSON.parse(keys.map(k=>v[k]).join(''));}catch{throw new Error('NATIONAL_DATA_INVALID:encoded frequency');}
  fail(object(decoded)&&typeof decoded.value==='string'&&typeof decoded.unit==='number','decoded frequency');
  fail(v.unit===undefined||v.unit===decoded.unit,'frequency unit conflict');
  issues.push({airspaceId:id,code:'FREQUENCY_RECONSTRUCTED',detail:'Valeur décodée du contenu source ; données brutes conservées.'});
  const conflict=typeof v.primary==='boolean'&&typeof decoded.primary==='boolean'&&v.primary!==decoded.primary;
  if(conflict)issues.push({airspaceId:id,code:'FREQUENCY_PRIMARY_CONFLICT',detail:'Statuts primary contradictoires dans la source ; aucune priorité ni utilisation opérationnelle automatique.'});
  return {...decoded,primary:conflict?undefined:(v.primary??decoded.primary),operationallyUnverified:true} as unknown as OpenAipFrequency;
 });
}
/** Only presentation normalization; the complete source geometry and source _id are retained. */
export function adaptNationalExport(value:unknown,country:string,version:string):NationalDataset{
 fail(/^[A-Z]{2}$/.test(country),'country code');
 fail(object(value)&&value.type==='FeatureCollection'&&Array.isArray(value.features),'FeatureCollection');
 const ids=new Set<string>(),issues:NationalIssue[]=[],metadata=new Map<string,Record<string,unknown>>();
 const bounds={west:180,south:90,east:-180,north:-90};let sourceUpdatedAt:string|null=null;
 const items:OpenAipAirspace[]=value.features.map((f:unknown)=>{
  fail(object(f)&&f.type==='Feature'&&object(f.properties)&&object(f.geometry),'feature');const p=f.properties,g=f.geometry;
  fail(typeof p._id==='string'&&p._id.length>0&&!ids.has(p._id),'duplicate/missing _id');ids.add(p._id);
  fail(p.country===country&&typeof p.name==='string'&&typeof p.type==='number'&&Number.isInteger(p.type),'country/name/type');
  fail(p.icaoClass===undefined||typeof p.icaoClass==='number','class');
  for(const key of ['lowerLimit','upperLimit'])fail(validLimit(p[key]),key);
  for(const key of ['lowerLimitMin','upperLimitMax'])if(p[key]!==undefined)fail(validLimit(p[key]),key);
  for(const key of ['onDemand','onRequest','byNotam','specialAgreement','requestCompliance'])if(p[key]!==undefined)fail(typeof p[key]==='boolean',key);
  for(const key of ['activeFrom','activeUntil','updatedAt'])if(p[key]!==undefined)fail(typeof p[key]==='string'&&Number.isFinite(Date.parse(p[key])),key);
  fail((g.type==='Polygon'||g.type==='MultiPolygon')&&Array.isArray(g.coordinates)&&g.coordinates.length>0,'geometry');
  const polys=g.type==='Polygon'?[g.coordinates]:g.coordinates;
  for(const poly of polys){fail(Array.isArray(poly)&&poly.length>0,'polygon');for(const ring of poly){fail(Array.isArray(ring)&&ring.length>=4,'ring');
   for(const xy of ring){fail(Array.isArray(xy)&&xy.length>=2&&xy.every(n=>typeof n==='number'&&Number.isFinite(n))&&Math.abs(xy[0])<=180&&Math.abs(xy[1])<=90,'coordinate');bounds.west=Math.min(bounds.west,xy[0]);bounds.east=Math.max(bounds.east,xy[0]);bounds.south=Math.min(bounds.south,xy[1]);bounds.north=Math.max(bounds.north,xy[1]);}
   fail(JSON.stringify(ring[0])===JSON.stringify(ring.at(-1)),'unclosed ring');
  }}
  if(typeof p.updatedAt==='string'&&(!sourceUpdatedAt||Date.parse(p.updatedAt)>Date.parse(sourceUpdatedAt)))sourceUpdatedAt=p.updatedAt;
  metadata.set(p._id,{provider:'OPENAIP_NATIONAL_LOCAL',country,version,updatedAt:p.updatedAt??null,createdAt:p.createdAt??null,hoursOfOperation:p.hoursOfOperation??null,specialAgreement:p.specialAgreement??null,requestCompliance:p.requestCompliance??null,transponderSettings:p.transponderSettings??null,rawFrequencies:p.frequencies??[],issues});
  return {...p,frequencies:frequencies(p.frequencies,p._id,issues),geometry:g} as unknown as OpenAipAirspace;
 });
 fail(items.length>0||Object.hasOwn(NATIONAL_ENVELOPES,country),'empty dataset without documented bounds');
 const airspaces=openAipAirspacesToGeoJson({page:1,limit:items.length,totalCount:items.length,totalPages:1,items});
 fail(airspaces.features.length===items.length,'conversion lost features');
 for(const f of airspaces.features){
  const perFeature=issues.filter(i=>i.airspaceId===f.properties.airspaceId);
  f.properties.sourceMetadata={...metadata.get(f.properties.airspaceId),issues:perFeature};
  // Decoded display values must never be labelled unmodified upstream frequencies.
  // Exact malformed evidence remains in sourceMetadata.rawFrequencies and the raw cache.
  if(perFeature.some(i=>i.code==='FREQUENCY_RECONSTRUCTED'))delete f.properties.sourceFrequencies;
 }
 return{country,version,airspaces,issues,bounds:items.length?bounds:NATIONAL_ENVELOPES[country as NationalCountry],sourceUpdatedAt};
}
export function intersectsBounds(a:GeographicBounds,b:GeographicBounds){
 const ranges=(v:GeographicBounds)=>v.west<=v.east?[v]:[{...v,east:180},{...v,west:-180}];
 return ranges(a).some(x=>ranges(b).some(y=>x.west<=y.east&&x.east>=y.west&&x.south<=y.north&&x.north>=y.south));
}
export function countriesForBounds(bounds:GeographicBounds,manifest?:NationalManifest|null):NationalCountry[]{
 return NATIONAL_COUNTRIES.filter(c=>intersectsBounds(bounds,manifest?.entries.find(e=>e.country===c)?.bounds??NATIONAL_ENVELOPES[c]));
}
