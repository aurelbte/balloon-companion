import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {adaptNationalExport,NATIONAL_ADAPTER_VERSION,NATIONAL_COUNTRIES,type NationalCountry,type NationalManifest,type NationalEntry} from './airspaceNationalDataset.ts';

/** Files are never copied into public/, bundled, uploaded or read at build time. */
export async function readLocalNationalFile(country:NationalCountry,dir=process.env.BC_AIRSPACE_DATA_DIR?.trim()||join(homedir(),'Downloads')){
 const path=join(dir,`${country.toLowerCase()}_asp.geojson`);const [bytes,info]=await Promise.all([readFile(path),stat(path)]);
 if(bytes.length>32*1024*1024)throw new Error('EXPORT_TOO_LARGE');
 const version=createHash('sha256').update(bytes).digest('hex');
 const adapted=adaptNationalExport(JSON.parse(bytes.toString('utf8')),country,version);
 const entry:NationalEntry={country,version,bytes:bytes.length,count:adapted.airspaces.features.length,bounds:adapted.bounds,sourceUpdatedAt:adapted.sourceUpdatedAt,localFileModifiedAt:info.mtime.toISOString()};
 return{bytes,entry};
}
export async function localNationalManifest(dir?:string):Promise<NationalManifest>{
 const entries:NationalEntry[]=[],missing:NationalCountry[]=[];
 await Promise.all(NATIONAL_COUNTRIES.map(async c=>{try{entries.push((await readLocalNationalFile(c,dir)).entry);}catch{missing.push(c);}}));
 return{schema:1,adapter:NATIONAL_ADAPTER_VERSION,checkedAt:Date.now(),entries:entries.sort((a,b)=>a.country.localeCompare(b.country)),missing:missing.sort()};
}
