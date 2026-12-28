import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,createReadStream,existsSync} from 'node:fs';import {createHash} from 'node:crypto';import {createGunzip} from 'node:zlib';import {Readable} from 'node:stream';import {join} from 'node:path';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';
import {prepareAirspaceEuropeDryRun} from '../../../scripts/prepare-airspace-europe-r2.mjs';import ts from 'typescript';
import {AIRSPACE_EUROPE_ACTIVE,isAirspaceEuropeObject} from '../../lib/airspaceEuropeRelease.ts';
import {airspacePublicBase} from '../../lib/airspaceNationalRemote.ts';
function load(t,environment='preview'){
 const old=process.env.VERCEL_ENV,base=process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL;process.env.VERCEL_ENV=environment;process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL='https://public.invalid';t.after(()=>{if(old===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=old;if(base===undefined)delete process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL;else process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL=base;});
 const exports={},js=ts.transpileModule(readFileSync(new URL('./[...key]/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','exports',js)(()=>({airspacePublicBase,AIRSPACE_EUROPE_ACTIVE,isAirspaceEuropeObject}),exports);return exports;
}
const context=key=>({params:Promise.resolve({key:key.split('/')})}),version='a'.repeat(64);
function assertNoStore(response){for(const name of ['Cache-Control','CDN-Cache-Control','Vercel-CDN-Cache-Control'])assert.equal(response.headers.get(name),'no-store',name);}
test('unpinned production relay stays closed and Preview cannot access another prefix or arbitrary URL',async t=>{
 const route=load(t,'production');let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('{}');});assert.equal((await route.GET(new Request('https://preview.invalid/api/airspace-r2/airspaces/active.json'),context('airspaces/active.json'))).status,404);assert.equal(calls,0);
 process.env.VERCEL_ENV='preview';for(const key of ['osm-power-lines/active.json','airspaces/../active.json','https://other.invalid/a','airspaces/versions/'+version+'/US.geojson.gz'])assert.equal((await route.GET(new Request('https://preview.invalid/x'),context(key))).status,404);
 assert.equal((await route.GET(new Request('https://preview.invalid/x?url=https://other.invalid'),context('airspaces/active.json'))).status,404);assert.equal(calls,0);
});
test('decoded gzip bytes, license and validators pass without forwarding cookies, secrets or encoding/length headers',async t=>{
 const route=load(t);const requests=[];t.mock.method(globalThis,'fetch',async(url,init)=>{requests.push({url,init});return new Response('données exactes',{headers:{'Content-Type':'application/geo+json','Content-Encoding':'gzip','Content-Length':'4',ETag:'"v1"','Set-Cookie':'never-forward=1'}});});
 const r=await route.GET(new Request('https://preview.invalid/x',{headers:{Cookie:'private=1','If-None-Match':'"old"'}}),context(`airspaces/versions/${version}/FR.geojson.gz`));assert.equal(r.status,200);assert.equal(await r.text(),'données exactes');assert.equal(r.headers.has('content-encoding'),false);assert.equal(r.headers.has('content-length'),false);assert.equal(r.headers.has('set-cookie'),false);assert.equal(r.headers.get('etag'),'"v1"');assert.equal(requests[0].init.headers.get('cookie'),null);assert.equal(requests[0].init.headers.get('authorization'),null);assert.equal(requests[0].init.headers.get('if-none-match'),'"old"');assert.equal(requests[0].init.redirect,'error');assert.equal(requests[0].url,`https://public.invalid/airspaces/versions/${version}/FR.geojson.gz`);
 t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:304,headers:{ETag:'"v1"'}}));const pointer=await route.GET(new Request('https://preview.invalid/x'),context('airspaces/active.json'));assert.equal(pointer.status,304);assert.equal(pointer.headers.get('etag'),'"v1"');
});
test('upstream errors are never converted into empty airspaces; bad MIME and oversized responses fail closed',async t=>{
 const route=load(t);for(const status of [404,410,403,503]){t.mock.method(globalThis,'fetch',async()=>new Response(null,{status}));const r=await route.GET(new Request('https://preview.invalid/x'),context('airspaces/active.json'));assert.equal(r.status,status===404||status===410?status:502);assert.equal(r.headers.get('cache-control'),'no-store');}
 t.mock.method(globalThis,'fetch',async()=>new Response('html',{headers:{'Content-Type':'text/html'}}));assert.equal((await route.GET(new Request('https://preview.invalid/x'),context('airspaces/active.json'))).status,502);
 t.mock.method(globalThis,'fetch',async()=>new Response('x'.repeat(1024*1024+1),{headers:{'Content-Type':'application/json'}}));assert.equal((await route.GET(new Request('https://preview.invalid/x'),context('airspaces/active.json'))).status,502);
});

test('European Preview reads only its pinned public catalog and assets', async t => {
 const route=load(t);
 const previous=process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION;
 process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION=version;
 t.after(()=>{if(previous===undefined)delete process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION;else process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION=previous;});
 const prefix=`airspaces-europe/versions/${version}`, urls=[];
 t.mock.method(globalThis,'fetch',async url=>{
  urls.push(url);
  return new Response('{}',{headers:{'Content-Type':url.endsWith('.gz')?'application/geo+json':'application/json'}});
 });
 const get=key=>route.GET(new Request('https://preview.invalid/x'),context(key));
 for(const key of ['airspaces/active.json',prefix+'/../catalog.json',prefix.replace(version,'b'.repeat(64))+'/catalog.json',prefix+'/GB.geojson.gz']){
  assert.equal((await get(key)).status,404);
 }
 for(const file of ['catalog.json',`GL.detail.${version}.geojson.gz`,`MA.detail.${version}.geojson.gz`]){
  const key=`${prefix}/${file}`;
  const reply=await get(key);
  assert.equal(reply.status,200);
  assertNoStore(reply);
  assert.equal(urls.at(-1),`https://public.invalid/${key}`);
  assert.equal(await reply.text(),'{}');
 }
 process.env.VERCEL_ENV='production';
 assert.equal((await get(prefix+'/catalog.json')).status,404);
 assert.equal(urls.length,3);
});

test('pinned production permits only its European version and rollback closes the relay again', async t => {
 const route=load(t,'production');
 const keys=['NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION','NEXT_PUBLIC_AIRSPACE_PROVIDER'];
 for(const key of keys){
  const previous=process.env[key];
  t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
 }
 process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION=version;
 process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER='r2';
 const urls=[];
 t.mock.method(globalThis,'fetch',async url=>{
  urls.push(url);
  return new Response('{}',{headers:{'Content-Type':'application/json'}});
 });
 const get=key=>route.GET(new Request('https://production.invalid/x'),context(key));
 const catalog=`airspaces-europe/versions/${version}/catalog.json`;
 const reply=await get(catalog);assert.equal(reply.status,200);await reply.text();
 for(const key of ['airspaces/active.json',catalog.replace(version,'b'.repeat(64))]){
  assert.equal((await get(key)).status,404);
 }
 delete process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION;
 assert.equal((await get(catalog)).status,404);
 assert.equal((await get('airspaces/active.json')).status,404);
 assert.deepEqual(urls,[`https://public.invalid/${catalog}`]);
});

test('Europe follow-active is opt-in and its pointer is never cached',async t=>{
 const route=load(t,'production');
 const values={NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION:version,NEXT_PUBLIC_AIRSPACE_PROVIDER:'r2',NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE:'1'};
 for(const [key,value] of Object.entries(values)){
  const previous=process.env[key];process.env[key]=value;
  t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
 }
 t.mock.method(globalThis,'fetch',async()=>Response.json({schema:1,current:version,previous:null}));
 const get=key=>route.GET(new Request('https://production.invalid/x'),context(key));
 assert.equal((await get('airspaces-europe/active.json')).headers.get('Cache-Control'),'no-store');
 t.mock.method(globalThis,'fetch',async(_url,init)=>{assert.equal(init.headers.get('if-none-match'),'"pointer"');return new Response(null,{status:304,headers:{ETag:'"pointer"'}});});
 const conditional=await route.GET(new Request('https://production.invalid/x',{headers:{'If-None-Match':'"pointer"'}}),context('airspaces-europe/active.json'));assert.equal(conditional.status,304);assert.equal(conditional.headers.get('etag'),'"pointer"');
 t.mock.method(globalThis,'fetch',async()=>Response.json({schema:1,current:version,previous:null}));
 assert.equal((await get('airspaces/active.json')).status,404);
 const reply=await get('airspaces-europe/versions/'+'b'.repeat(64)+'/catalog.json');assert.equal(reply.status,200);await reply.text();
 delete process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE;
 assert.equal((await get('airspaces-europe/active.json')).status,404);
 assert.equal((await get('airspaces-europe/versions/'+'b'.repeat(64)+'/catalog.json')).status,404);
});


function europeRoute(t){
 const route=load(t);
 const previous=process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION;
 process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION=version;
 t.after(()=>{if(previous===undefined)delete process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION;else process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION=previous;});
 return route;
}
const assetKey=`airspaces-europe/versions/${version}/RU.detail.${version}.geojson.gz`;
const assetHeaders={'Content-Type':'application/geo+json','Content-Encoding':'gzip','Content-Length':'123','ETag':'"native-gzip"'};
const request=signal=>new Request('https://preview.invalid/x',{signal});
async function digest(body){
 const hash=createHash('sha256');let bytes=0;
 for await(const chunk of body){hash.update(chunk);bytes+=chunk.byteLength;}
 return {bytes,sha256:hash.digest('hex')};
}

for(const megabytes of [10,20])test(`European relay streams ${megabytes} MiB incrementally with exact SHA-256`,async t=>{
 const route=europeRoute(t),chunkSize=64*1024,count=megabytes*1024*1024/chunkSize;
 let produced=0,consumed=0,peakAhead=0,signal;
 const expected=createHash('sha256');
 for(let index=0;index<count;index++)expected.update(Buffer.alloc(chunkSize,index%251));
 t.mock.method(globalThis,'fetch',async(_url,init)=>{
  signal=init.signal;
  return new Response(new ReadableStream({pull(control){
   if(produced===count){control.close();return;}
   control.enqueue(Buffer.alloc(chunkSize,produced%251));produced++;
   peakAhead=Math.max(peakAhead,produced-consumed);
  }},{highWaterMark:0}),{headers:assetHeaders});
 });
 const response=await route.GET(request(),context(assetKey));
 assert.equal(response.status,200);assert.equal(produced,0,'GET returns before reading the upstream body');
 assert.equal(response.headers.get('etag'),null);assertNoStore(response);
 assert.equal(response.headers.get('content-type'),'application/geo+json');assert.equal(response.headers.has('content-encoding'),false);assert.equal(response.headers.has('content-length'),false);
 const reader=response.body.getReader(),actual=createHash('sha256');let bytes=0;
 for(;;){const part=await reader.read();if(part.done)break;consumed++;actual.update(part.value);bytes+=part.value.byteLength;}
 assert.equal(bytes,megabytes*1024*1024);assert.equal(actual.digest('hex'),expected.digest('hex'));
 assert.equal(peakAhead,1,'no read-ahead beyond current demand');assert.equal(signal.aborted,false);
});

test('streamed objects omit ETag, ignore old conditional validators and refuse unsolicited upstream 304',async t=>{
 const route=europeRoute(t),requests=[];
 t.mock.method(globalThis,'fetch',async(_url,init)=>{
  requests.push(init.headers.get('if-none-match'));
  return new Response('complete',{headers:assetHeaders});
 });
 for(const validator of ['"native-gzip"','W/"native-gzip"']){
  const response=await route.GET(new Request('https://preview.invalid/x',{headers:{'If-None-Match':validator}}),context(assetKey));
  assert.equal(response.status,200);assert.equal(response.headers.get('etag'),null);assertNoStore(response);
  assert.equal(await response.text(),'complete');
 }
 assert.deepEqual(requests,[null,null]);
 t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:304,headers:{ETag:'"native-gzip"'}}));
 const failed=await route.GET(request(),context(assetKey));assert.equal(failed.status,502);assertNoStore(failed);
 assert.equal((await failed.json()).error,'R2_HTTP_304');
});

test('European upstream interruption errors the body and never closes a partial response successfully',async t=>{
 const route=europeRoute(t);let signal,pulls=0;
 t.mock.method(globalThis,'fetch',async(_url,init)=>{
  signal=init.signal;
  return new Response(new ReadableStream({pull(control){
   if(pulls++===0)control.enqueue(Buffer.from('partial'));
   else control.error(Error('connection reset'));
  }},{highWaterMark:0}),{headers:assetHeaders});
 });
 const response=await route.GET(request(),context(assetKey)),reader=response.body.getReader();
 assertNoStore(response);
 assert.equal(Buffer.from((await reader.read()).value).toString(),'partial');
 await assert.rejects(reader.read(),/connection reset/);assert.equal(signal.aborted,true);
});

test('European relay cancels the upstream on client cancel, request abort and deadline',async t=>{
 const route=europeRoute(t);
 for(const mode of ['cancel','abort','timeout']){
  if(mode==='timeout')t.mock.timers.enable({apis:['setTimeout']});
  let signal,cancellations=0;
  t.mock.method(globalThis,'fetch',async(_url,init)=>{
   signal=init.signal;
   return new Response(new ReadableStream({pull(control){control.enqueue(Buffer.from('x'));},cancel(){cancellations++;}},{highWaterMark:0}),{headers:assetHeaders});
  });
  const client=new AbortController(),response=await route.GET(request(client.signal),context(assetKey));
  const reader=response.body.getReader();assert.equal((await reader.read()).done,false);
  if(mode==='cancel')await reader.cancel();
  else if(mode==='abort'){client.abort(Error('client disconnected'));await assert.rejects(reader.read(),/client disconnected/);}
  else{t.mock.timers.tick(12000);await assert.rejects(reader.read(),/R2_TIMEOUT/);t.mock.timers.reset();}
  assert.equal(signal.aborted,true);assert.equal(cancellations,1);
 }
});

test('European relay refuses network errors before headers and terminates an oversized streamed body',async t=>{
 const route=europeRoute(t);
 t.mock.method(globalThis,'fetch',async()=>{throw Error('network unavailable');});
 const failed=await route.GET(request(),context(assetKey));assert.equal(failed.status,502);assertNoStore(failed);assert.equal((await failed.json()).error,'R2_NETWORK_ERROR');
 let count=0,cancelled=false;
 t.mock.method(globalThis,'fetch',async()=>new Response(new ReadableStream({pull(control){count++;control.enqueue(new Uint8Array(1024*1024));},cancel(){cancelled=true;}},{highWaterMark:0}),{headers:assetHeaders}));
 const oversized=await route.GET(request(),context(assetKey)),reader=oversized.body.getReader();
 for(let i=0;i<32;i++)assert.equal((await reader.read()).value.byteLength,1024*1024);
 await assert.rejects(reader.read(),/R2_RESPONSE_TOO_LARGE/);assert.equal(count,33);assert.equal(cancelled,true);
});

const realDirectory=process.env.BC_RELAY_CATALOG_DIR??process.env.BC_AIRSPACE_CATALOG_DIR;
test('real European versioned catalog, notice and five gzip exports preserve decoded bytes and SHA-256', {skip:!realDirectory||!existsSync(join(realDirectory,'catalog.json'))},async t=>{
 const route=europeRoute(t),catalogBytes=readFileSync(join(realDirectory,'catalog.json')),catalog=JSON.parse(catalogBytes);
 process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION=catalog.version;
 let directory=realDirectory;
 if(!existsSync(join(directory,'NOTICE.txt'))){
  const stage=await mkdtemp(join(tmpdir(),'bc-relay-fixture-'));t.after(()=>rm(stage,{recursive:true,force:true}));
  const plan=await prepareAirspaceEuropeDryRun(realDirectory,stage);
  directory=join(stage,plan.prefix);
 }
 const files=['catalog.json','NOTICE.txt',...['FR','BE','DE','MA','RU'].map(country=>catalog.countries.find(c=>c.country===country).assets.find(a=>a.kind==='detail').file)];
 t.mock.method(globalThis,'fetch',async url=>{
  const file=url.split('/').at(-1),source=createReadStream(join(directory,file));
  const gzip=file.endsWith('.gz'),type=gzip?'application/geo+json':file.endsWith('.txt')?'text/plain':'application/json';
  return new Response(Readable.toWeb(gzip?source.pipe(createGunzip()):source),{headers:{'Content-Type':type,...(gzip?{'Content-Encoding':'gzip'}:{})}});
 });
 for(const file of files){
  const response=await route.GET(request(),context(`airspaces-europe/versions/${catalog.version}/${file}`));
  assert.equal(response.status,200);assertNoStore(response);assert.equal(response.headers.has('content-encoding'),false);
  const result=await digest(response.body);
  if(file.endsWith('.gz')){
   const asset=catalog.countries.flatMap(c=>c.assets).find(a=>a.file===file);
   const encoded=await digest(createReadStream(join(directory,file)));
   assert.deepEqual(encoded,{bytes:asset.gzipBytes,sha256:asset.gzipSha256});
   assert.deepEqual(result,{bytes:asset.bytes,sha256:asset.version});
  }else assert.deepEqual(result,{bytes:readFileSync(join(directory,file)).length,sha256:createHash('sha256').update(readFileSync(join(directory,file))).digest('hex')});
 }
});
