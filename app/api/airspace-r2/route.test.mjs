import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import ts from 'typescript';
import {AIRSPACE_EUROPE_ACTIVE,isAirspaceEuropeObject} from '../../lib/airspaceEuropeRelease.ts';
import {airspacePublicBase} from '../../lib/airspaceNationalRemote.ts';
function load(t,environment='preview'){
 const old=process.env.VERCEL_ENV,base=process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL;process.env.VERCEL_ENV=environment;process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL='https://public.invalid';t.after(()=>{if(old===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=old;if(base===undefined)delete process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL;else process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL=base;});
 const exports={},js=ts.transpileModule(readFileSync(new URL('./[...key]/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','exports',js)(()=>({airspacePublicBase,AIRSPACE_EUROPE_ACTIVE,isAirspaceEuropeObject}),exports);return exports;
}
const context=key=>({params:Promise.resolve({key:key.split('/')})}),version='a'.repeat(64);
test('unpinned production relay stays closed and Preview cannot access another prefix or arbitrary URL',async t=>{
 const route=load(t,'production');let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('{}');});assert.equal((await route.GET(new Request('https://preview.invalid/api/airspace-r2/airspaces/active.json'),context('airspaces/active.json'))).status,404);assert.equal(calls,0);
 process.env.VERCEL_ENV='preview';for(const key of ['osm-power-lines/active.json','airspaces/../active.json','https://other.invalid/a','airspaces/versions/'+version+'/US.geojson.gz'])assert.equal((await route.GET(new Request('https://preview.invalid/x'),context(key))).status,404);
 assert.equal((await route.GET(new Request('https://preview.invalid/x?url=https://other.invalid'),context('airspaces/active.json'))).status,404);assert.equal(calls,0);
});
test('decoded gzip bytes, license and validators pass without forwarding cookies, secrets or encoding/length headers',async t=>{
 const route=load(t);const requests=[];t.mock.method(globalThis,'fetch',async(url,init)=>{requests.push({url,init});return new Response('données exactes',{headers:{'Content-Type':'application/geo+json','Content-Encoding':'gzip','Content-Length':'4',ETag:'"v1"','Set-Cookie':'never-forward=1'}});});
 const r=await route.GET(new Request('https://preview.invalid/x',{headers:{Cookie:'private=1','If-None-Match':'"old"'}}),context(`airspaces/versions/${version}/FR.geojson.gz`));assert.equal(r.status,200);assert.equal(await r.text(),'données exactes');assert.equal(r.headers.has('content-encoding'),false);assert.equal(r.headers.has('content-length'),false);assert.equal(r.headers.has('set-cookie'),false);assert.equal(r.headers.get('etag'),'"v1"');assert.equal(requests[0].init.headers.get('cookie'),null);assert.equal(requests[0].init.headers.get('authorization'),null);assert.equal(requests[0].init.headers.get('if-none-match'),'"old"');assert.equal(requests[0].init.redirect,'error');assert.equal(requests[0].url,`https://public.invalid/airspaces/versions/${version}/FR.geojson.gz`);
 t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:304,headers:{ETag:'"v1"'}}));assert.equal((await route.GET(new Request('https://preview.invalid/x'),context('airspaces/active.json'))).status,304);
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
  assert.match(reply.headers.get('Cache-Control'),/immutable/);
  assert.equal(urls.at(-1),`https://public.invalid/${key}`);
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
 assert.equal((await get(catalog)).status,200);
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
 assert.equal((await get('airspaces/active.json')).status,404);
 assert.equal((await get('airspaces-europe/versions/'+'b'.repeat(64)+'/catalog.json')).status,200);
 delete process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE;
 assert.equal((await get('airspaces-europe/active.json')).status,404);
 assert.equal((await get('airspaces-europe/versions/'+'b'.repeat(64)+'/catalog.json')).status,404);
});
