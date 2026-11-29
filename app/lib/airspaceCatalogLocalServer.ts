import {readFile,realpath,stat} from 'node:fs/promises';
import {join,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {validateAirspaceCatalog} from './airspaceCatalog.ts';
/** Only an explicitly configured development directory; never Downloads or build-time data. */
export async function readLocalAirspaceCatalog(resource:string,dir=process.env.BC_AIRSPACE_CATALOG_DIR){
 if(!dir)throw Error('CATALOG_NOT_CONFIGURED');const root=await realpath(dir),path=await realpath(join(root,resource==='catalog'?'catalog.json':resource)),rel=relative(root,path);
 if(!rel||rel.startsWith('..')||isAbsolute(rel)||resource.includes('/')||resource.includes('\\'))throw Error('INVALID_LOCAL_RESOURCE');
 const max=resource==='catalog'?8*1024*1024:32*1024*1024;if((await stat(path)).size>max)throw Error('RESOURCE_TOO_LARGE');const bytes=await readFile(path);
 if(resource==='catalog'){const value=validateAirspaceCatalog(JSON.parse(bytes.toString('utf8'))),{version,...content}=value;if(createHash('sha256').update(JSON.stringify(content)).digest('hex')!==version)throw Error('CATALOG_HASH_MISMATCH');return{bytes,gzip:false};}
 if(!/^[A-Z]{2}\.(?:low|detail)\.[a-f0-9]{64}\.geojson\.gz$/.test(resource))throw Error('INVALID_LOCAL_RESOURCE');
 const catalog=validateAirspaceCatalog(JSON.parse(await readFile(join(root,'catalog.json'),'utf8'))),asset=catalog.countries.flatMap(c=>c.assets).find(a=>a.file===resource);
 if(!asset||bytes.length!==asset.gzipBytes||createHash('sha256').update(bytes).digest('hex')!==asset.gzipSha256)throw Error('ASSET_INTEGRITY_MISMATCH');return{bytes,gzip:true};
}
