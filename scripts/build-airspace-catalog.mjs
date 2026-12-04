#!/usr/bin/env node
/** Local immutable catalog only. No HTTP acquisition, cloud client or publication. */
import {readFile,writeFile,mkdir,realpath,rename} from 'node:fs/promises';
import {resolve,relative,join,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {adaptNationalExport,NATIONAL_ADAPTER_VERSION} from '../app/lib/airspaceNationalDataset.ts';
import {getAirspaceVisualCategory,getAirspaceCategoryStyle} from '../app/lib/airspaceMapStyle.ts';
import {buildAirspaceSpatialIndex} from '../app/lib/airspaceSpatialIndex.ts';
import {validateAirspaceCatalog} from '../app/lib/airspaceCatalog.ts';
const sha=b=>createHash('sha256').update(b).digest('hex');
async function immutable(path,bytes){try{await writeFile(path,bytes,{flag:'wx'});}catch(e){if(e.code!=='EEXIST'||sha(await readFile(path))!==sha(bytes))throw e;}}
export async function buildAirspaceCatalog({source,output,excludedRussiaCells,onCountry=()=>{}}){
 await mkdir(output,{recursive:true});const root=await realpath(output),repo=await realpath(fileURLToPath(new URL('..',import.meta.url))),rel=relative(repo,root);if(!rel||(!rel.startsWith('..'+(process.platform==='win32'?'\\':'/'))&&!isAbsolute(rel)))throw Error('OUTPUT_MUST_BE_OUTSIDE_REPOSITORY');
 const audit=JSON.parse(await readFile(join(source,'audit.json'),'utf8')),countries=[],assets=[],ids=new Set();
 for(const row of audit.rows){
  const country=row.country;if(!/^[A-Z]{2}$/.test(country))throw Error('INVALID_COUNTRY');
  const entry={country,name:row.name,status:row.acquisition.status===200?'AVAILABLE':'UNAVAILABLE',sourceUrl:row.url,acquiredAt:row.acquisition.status===200?row.acquisition.completedAt:null,sourceUpdatedAt:row.sourceDates?.max??null,bands:[],assets:[]};
  if(entry.status==='AVAILABLE'){
   const bytes=await readFile(join(source,'datasets',country,`${row.sha256}.geojson`));if(sha(bytes)!==row.sha256||bytes.length!==row.bytes)throw Error('SOURCE_INTEGRITY_MISMATCH');
   const raw=JSON.parse(bytes),normalized=adaptNationalExport(raw,country,row.sha256);for(const f of normalized.airspaces.features){if(ids.has(f.id))throw Error('CROSS_COUNTRY_ID_CONFLICT');ids.add(f.id);}if(normalized.airspaces.features.length!==row.count)throw Error('SOURCE_COUNT_MISMATCH');
   const groups=new Map();for(const f of raw.features){const style=getAirspaceCategoryStyle(getAirspaceVisualCategory(f.properties)),kind=style.minZoom===0?'low':'detail',key=`${kind}:${style.minZoom}:${style.maxZoom??'none'}`;if(!groups.has(key))groups.set(key,{kind,minZoom:style.minZoom,maxZoom:style.maxZoom??null,features:[]});groups.get(key).features.push(f);}
   const low=raw.features.filter(f=>getAirspaceCategoryStyle(getAirspaceVisualCategory(f.properties)).minZoom===0);
   for(const [kind,body,count]of [['low',Buffer.from(JSON.stringify({type:'FeatureCollection',features:low})),low.length],['detail',bytes,raw.features.length]]){
    if(!count)continue;const version=sha(body),gzip=gzipSync(body,{level:9}),file=`${country}.${kind}.${version}.geojson.gz`;
    const descriptor={country,kind,version,file,bytes:body.length,normalizedBytes:Buffer.byteLength(JSON.stringify((kind==='detail'?normalized:adaptNationalExport(JSON.parse(body),country,version)).airspaces)),gzipBytes:gzip.length,gzipSha256:sha(gzip),count};entry.assets.push(descriptor);assets.push({file,body:gzip});
   }
   for(const group of groups.values())entry.bands.push({kind:group.kind,minZoom:group.minZoom,maxZoom:group.maxZoom,cells:buildAirspaceSpatialIndex(group.features.map(f=>f.geometry))});
  }
  countries.push(entry);onCountry({country,assets:entry.assets.length,cells:entry.bands.reduce((n,b)=>n+b.cells.length,0)});
 }
 countries.sort((a,b)=>a.country.localeCompare(b.country));const content={schema:2,adapter:NATIONAL_ADAPTER_VERSION,indexDepth:10,...(excludedRussiaCells ? {excludedRussiaCells} : {}),countries,airac:{status:'UNATTESTED',cycle:null}},version=sha(JSON.stringify(content)),catalog={...content,version};validateAirspaceCatalog(catalog);
 const dir=join(root,version);await mkdir(dir,{recursive:true});for(const a of assets)await immutable(join(dir,a.file),a.body);await immutable(join(dir,'catalog.json'),Buffer.from(JSON.stringify(catalog)));
 return{directory:dir,version,countries:countries.filter(c=>c.status==='AVAILABLE').length,assets:assets.length,catalogBytes:Buffer.byteLength(JSON.stringify(catalog)),gzipBytes:assets.reduce((n,a)=>n+a.body.length,0)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const args=process.argv.slice(2),value=k=>args[args.indexOf(k)+1];if(!args.includes('--source')||!args.includes('--output'))throw Error('SOURCE_AND_OUTPUT_REQUIRED');console.log(JSON.stringify(await buildAirspaceCatalog({source:value('--source'),output:value('--output'),onCountry:entry=>console.log(JSON.stringify(entry))})));}
