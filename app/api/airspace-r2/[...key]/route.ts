import {AIRSPACE_EUROPE_ACTIVE,isAirspaceEuropeObject} from '../../../lib/airspaceEuropeRelease';
import {airspacePublicBase} from '../../../lib/airspaceNationalRemote';
export const runtime='nodejs';
export const dynamic='force-dynamic';
/** Public read relay for Preview and an explicitly pinned European production deployment.
 * Same-origin HTTPS avoids requiring a new global bucket CORS rule for each deployment URL.
 * Fetch decodes upstream gzip: forward decoded bytes, NEVER the gzip/length headers.
 */
export async function GET(request:Request,context:{params:Promise<{key:string[]}>}){
 const europeVersion=process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION;
 const preview=process.env.VERCEL_ENV==='preview';
 const productionEurope=process.env.VERCEL_ENV==='production'&&process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER==='r2'&&europeVersion!==undefined;
 if(!preview&&!productionEurope)return new Response(null,{status:404});
 const parts=(await context.params).key,key=parts.join('/');
 const follow=europeVersion!==undefined&&process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE==='1';
 const keyVersion=follow?parts[2]:europeVersion;
 const active=follow&&key===AIRSPACE_EUROPE_ACTIVE;
 const allowed=europeVersion!==undefined?(active||isAirspaceEuropeObject(key,keyVersion)):/^airspaces\/(?:active\.json|versions\/[a-f0-9]{64}\/(?:manifest\.json|NOTICE\.txt|FR\.geojson\.gz|BE\.geojson\.gz|GB\.geojson\.gz|MA\.geojson\.gz))$/.test(key);
 if(new URL(request.url).search||!allowed)return new Response(null,{status:404});
 let base:string;try{base=airspacePublicBase(process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL??'');}catch{return Response.json({error:'R2_PUBLIC_CONFIGURATION_UNAVAILABLE'},{status:503,headers:{'Cache-Control':'no-store'}});}
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 const headers=new Headers();const validator=request.headers.get('if-none-match');if(validator)headers.set('If-None-Match',validator);
 try{
  const upstream=await fetch(`${base}/${key}`,{headers,signal:controller.signal,cache:'no-store',redirect:'error'});
  const output=new Headers({'Cache-Control':(active||key==='airspaces/active.json')?'no-store':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'});
  const etag=upstream.headers.get('etag');if(etag)output.set('ETag',etag);
  if(upstream.status===304)return new Response(null,{status:304,headers:output});
  if(upstream.status!==200)return Response.json({error:`R2_HTTP_${upstream.status}`},{status:upstream.status===404||upstream.status===410?upstream.status:502,headers:{'Cache-Control':'no-store'}});
  const type=key.endsWith('.geojson.gz')?'application/geo+json':key.endsWith('.txt')?'text/plain; charset=utf-8':'application/json';
  if(upstream.headers.get('content-type')?.split(';')[0]!==type.split(';')[0])throw new Error('R2_INVALID_CONTENT_TYPE');
  const reader=upstream.body?.getReader();if(!reader)throw new Error('R2_EMPTY_BODY');const chunks:Uint8Array[]=[];let size=0;
  const limit=key.endsWith('.geojson.gz')?32*1024*1024:europeVersion&&key.endsWith('/catalog.json')?8*1024*1024:active?4096:1024*1024;
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>limit)throw new Error('R2_RESPONSE_TOO_LARGE');chunks.push(part.value);}}catch(e){await reader.cancel();throw e;}
  const body=new Uint8Array(size);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.length;}
  output.set('Content-Type',type);return new Response(body,{headers:output});
 }catch(e){return Response.json({error:e instanceof Error&&e.message.startsWith('R2_')?e.message:controller.signal.aborted?'R2_TIMEOUT':'R2_NETWORK_ERROR'},{status:502,headers:{'Cache-Control':'no-store'}});}
 finally{clearTimeout(timer);}
}
