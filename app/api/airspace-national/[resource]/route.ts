import {NATIONAL_COUNTRIES} from '../../../lib/airspaceNationalDataset';
import {localNationalManifest,readLocalNationalFile} from '../../../lib/airspaceNationalLocalServer';

export const runtime='nodejs';
export const dynamic='force-dynamic';
/** Development-only local transport. Production must never publish unapproved exports. */
export async function GET(request:Request,{params}:{params:Promise<{resource:string}>}){
 if(process.env.NODE_ENV!=='development')return new Response('Local datasets only',{status:404});
 // Same-origin browser access only; no CORS authorization for third-party sites.
 const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return new Response('Forbidden',{status:403});
 const {resource}=await params;
 if(resource==='manifest')return Response.json(await localNationalManifest(),{headers:{'Cache-Control':'no-store'}});
 const country=NATIONAL_COUNTRIES.find(c=>c.toLowerCase()===resource);
 if(!country)return new Response('Unknown dataset',{status:404});
 try{
  const {bytes,entry}=await readLocalNationalFile(country);
  if(new URL(request.url).searchParams.get('version')!==entry.version)return new Response('Dataset version changed',{status:409});
  return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'application/geo+json; charset=utf-8','Cache-Control':'no-store','X-BC-Dataset-SHA256':entry.version}});
 }catch{return new Response('Local export unavailable or invalid',{status:404});}
}
