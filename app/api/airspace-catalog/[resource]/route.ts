import {readLocalAirspaceCatalog} from '../../../lib/airspaceCatalogLocalServer';
export const runtime='nodejs';
export const dynamic='force-dynamic';
/** Explicit local development transport. No remote write or Production serving. */
export async function GET(request:Request,context:{params:Promise<{resource:string}>}){
 if(process.env.NODE_ENV!=='development')return new Response(null,{status:404});
 const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return new Response(null,{status:403});
 const {resource}=await context.params;if(resource!=='catalog'&&!/^[A-Z]{2}\.(?:low|detail)\.[a-f0-9]{64}\.geojson\.gz$/.test(resource))return new Response(null,{status:404});
 try{const {bytes,gzip}=await readLocalAirspaceCatalog(resource);return new Response(new Uint8Array(bytes),{headers:{'Content-Type':gzip?'application/geo+json':'application/json','Cache-Control':gzip?'private, max-age=31536000, immutable':'no-store',...(gzip?{'Content-Encoding':'gzip'}:{}),'X-Content-Type-Options':'nosniff'}});}catch{return new Response(null,{status:process.env.BC_AIRSPACE_CATALOG_DIR?503:404});}
}
