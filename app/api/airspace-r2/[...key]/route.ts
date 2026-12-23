import {AIRSPACE_EUROPE_ACTIVE,isAirspaceEuropeObject} from '../../../lib/airspaceEuropeRelease';
import {airspacePublicBase} from '../../../lib/airspaceNationalRemote';
export const runtime='nodejs';
export const dynamic='force-dynamic';
/** Forward decoded bytes on demand, retaining only the current chunk. */
function streamEuropeObject(reader:ReadableStreamDefaultReader<Uint8Array>,limit:number,upstream:AbortController,cleanup:()=>void){
 let size=0,finished=false;
 let destination:ReadableStreamDefaultController<Uint8Array>;
 const finish=()=>{
  if(finished)return false;
  finished=true;
  upstream.signal.removeEventListener('abort',onAbort);
  cleanup();
  return true;
 };
 const stop=(reason:unknown)=>{
  if(!finish())return;
  upstream.abort();
  void reader.cancel(reason).catch(()=>{});
 };
 const onAbort=()=>{
  if(finished)return;
  const error=upstream.signal.reason;
  stop(error);
  destination.error(error);
 };
 return new ReadableStream<Uint8Array>({
  start(control){
   destination=control;
   upstream.signal.addEventListener('abort',onAbort,{once:true});
   if(upstream.signal.aborted)onAbort();
  },
  async pull(control){
   try{
    const part=await reader.read();
    if(finished)return;
    if(part.done){finish();control.close();return;}
    size+=part.value.byteLength;
    if(size>limit)throw Error('R2_RESPONSE_TOO_LARGE');
    control.enqueue(part.value);
   }catch(error){
    if(finished)return;
    stop(error);
    control.error(error);
   }
  },
  cancel(reason){stop(reason);},
 },{highWaterMark:0});
}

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
 const streamObject=europeVersion!==undefined&&!active;
 // A failed stream can arrive as a successful truncated HTTP response at the CDN.
 const noStoreHeaders:Record<string,string>=streamObject?{'Cache-Control':'no-store','CDN-Cache-Control':'no-store','Vercel-CDN-Cache-Control':'no-store'}:{'Cache-Control':'no-store'};
 let base:string;try{base=airspacePublicBase(process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL??'');}catch{return Response.json({error:'R2_PUBLIC_CONFIGURATION_UNAVAILABLE'},{status:503,headers:noStoreHeaders});}
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(Error('R2_TIMEOUT')),12000);
 const abortRequest=()=>controller.abort(request.signal.reason);
 request.signal.addEventListener('abort',abortRequest,{once:true});
 if(request.signal.aborted)abortRequest();
 const cleanup=()=>{clearTimeout(timer);request.signal.removeEventListener('abort',abortRequest);};
 let streaming=false;
 let upstream:Response|undefined;
 const headers=new Headers();
 // A 304 could validate a previously cached truncated representation.
 const validator=streamObject?null:request.headers.get('if-none-match');if(validator)headers.set('If-None-Match',validator);
 try{
  upstream=await fetch(`${base}/${key}`,{headers,signal:controller.signal,cache:'no-store',redirect:'error'});
  const output=new Headers(streamObject?noStoreHeaders:{'Cache-Control':(active||key==='airspaces/active.json')?'no-store':'public, max-age=31536000, immutable'});
  output.set('X-Content-Type-Options','nosniff');
  // Vercel can answer If-None-Match itself whenever the response exposes an ETag.
  const etag=upstream.headers.get('etag');if(etag&&!streamObject)output.set('ETag',etag);
  if(upstream.status===304&&!streamObject)return new Response(null,{status:304,headers:output});
  if(upstream.status!==200)return Response.json({error:`R2_HTTP_${upstream.status}`},{status:upstream.status===404||upstream.status===410?upstream.status:502,headers:noStoreHeaders});
  const type=key.endsWith('.geojson.gz')?'application/geo+json':key.endsWith('.txt')?'text/plain; charset=utf-8':'application/json';
  if(upstream.headers.get('content-type')?.split(';')[0]!==type.split(';')[0])throw new Error('R2_INVALID_CONTENT_TYPE');
  const reader=upstream.body?.getReader();if(!reader)throw new Error('R2_EMPTY_BODY');
  const limit=key.endsWith('.geojson.gz')?32*1024*1024:europeVersion&&key.endsWith('/catalog.json')?8*1024*1024:active?4096:1024*1024;
  output.set('Content-Type',type);
  if(streamObject){
   const body=streamEuropeObject(reader,limit,controller,cleanup);
   const response=new Response(body,{headers:output});
   streaming=true;
   return response;
  }
  // The active pointer and the legacy national relay retain their existing HTTP error semantics.
  const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>limit)throw new Error('R2_RESPONSE_TOO_LARGE');chunks.push(part.value);}}catch(e){await reader.cancel();throw e;}
  const body=new Uint8Array(size);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.length;}
  return new Response(body,{headers:output});
 }catch(e){return Response.json({error:e instanceof Error&&e.message.startsWith('R2_')?e.message:controller.signal.aborted?'R2_TIMEOUT':'R2_NETWORK_ERROR'},{status:502,headers:noStoreHeaders});}
 finally{if(!streaming){cleanup();if(upstream?.body&&!upstream.body.locked)void upstream.body.cancel().catch(()=>{});}}
}
