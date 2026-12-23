import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {NextResponse} from 'next/server.js';
import * as fixture from '../../lib/relayFixtureConfig.ts';
import {AIRSPACE_EUROPE_ACTIVE,isAirspaceEuropeObject} from '../../lib/airspaceEuropeRelease.ts';
import {airspacePublicBase} from '../../lib/airspaceNationalRemote.ts';

const config={
 VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:fixture.FIXTURE_BRANCH,BC_RELAY_FIXTURE_TEST:'1',
 NEXT_PUBLIC_AIRSPACE_PROVIDER:'r2',NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION:fixture.FIXTURE_VERSION,
 NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE:'0',NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL:'https://fixtures.invalid',
 NEXT_PUBLIC_SUPABASE_URL:'https://fixtures.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fixture-only-not-a-real-key',
};
function assertNoStore(response){for(const name of ['Cache-Control','CDN-Cache-Control','Vercel-CDN-Cache-Control'])assert.equal(response.headers.get(name),'no-store',name);}
const forbidden=['NEXT_PUBLIC_AIRSPACE_EUROPE_DIRECT_BASE_URL','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','R2_BUCKET_FLIGHT_TRACKS','SUPABASE_SERVICE_ROLE_KEY'];
function configure(t){
 for(const name of [...Object.keys(config),...forbidden]){
  const old=process.env[name];
  if(name in config)process.env[name]=config[name];else delete process.env[name];
  t.after(()=>{if(old===undefined)delete process.env[name];else process.env[name]=old;});
 }
}
function load(path,require){
 const exports={};
 const js=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','exports',js)(require,exports);
 return exports;
}
const route=()=>load('./[...key]/route.ts',()=>({...fixture,AIRSPACE_EUROPE_ACTIVE,isAirspaceEuropeObject,airspacePublicBase}));
const proxy=()=>load('../../../proxy.ts',()=>({...fixture,NextResponse})).proxy;
const buildConfig=()=>load('../../../next.config.ts',()=>fixture).default;
const key=(country,sha)=>`${fixture.FIXTURE_PREFIX}${country}.detail.${sha}.geojson.gz`;
const url=path=>`https://preview.invalid${path}`;
const get=(handler,key,signal)=>handler.GET(new Request(url('/api/airspace-r2/'+key),{signal}),{params:Promise.resolve({key:key.split('/')})});

test('temporary fixture build and relay refuse incorrect environment, branch, production credentials and missing flags',async t=>{
 configure(t);
 assert.equal(fixture.isRelayFixtureConfiguration(process.env),true);
 assert.ok(buildConfig());
 for(const [name,value] of [...Object.keys(config).map(name=>[name,'invalid']),...forbidden.map(name=>[name,'unexpected'])]){
  const before=process.env[name];process.env[name]=value;
  assert.equal(fixture.isRelayFixtureConfiguration(process.env),false,name);
  assert.throws(buildConfig,/isolated/);
  assert.equal((await get(route(),key('RU',fixture.FIXTURE_10))).status,503);
  if(before===undefined)delete process.env[name];else process.env[name]=before;
 }
});

test('fixture proxy permits only the blank landing page and fixture prefix, preventing application or other API access',t=>{
 configure(t);const handler=proxy();
 const req=(path,method='GET')=>({method,nextUrl:new URL(url(path))});
 const home=handler(req('/'));assert.equal(home.status,200);assert.equal(home.headers.get('cache-control'),'no-store');
 assert.match(home.headers.get('content-security-policy'),/default-src 'none'/);
 for(const path of ['/prepare','/flight','/api/cloud/flight-tracks','/api/geocoding/search','/flight-sw.js','/api/airspace-r2/airspaces-europe/active.json','/api/airspace-r2/'+key('RU',fixture.FIXTURE_10)+'?x=1'])assert.equal(handler(req(path)).status,404,path);
 assert.equal(handler(req('/api/airspace-r2/'+key('RU',fixture.FIXTURE_10),'POST')).status,404);
 assert.equal(handler(req('/api/airspace-r2/'+key('RU',fixture.FIXTURE_10))).headers.get('x-middleware-next'),'1');
});

test('actual fixture route generates exact 10 and 20 MiB without any upstream network calls',async t=>{
 configure(t);t.mock.method(globalThis,'fetch',()=>assert.fail('network forbidden'));
 const handler=route();
 for(const [mib,expected] of [[10,fixture.FIXTURE_10],[20,fixture.FIXTURE_20]]){
  const response=await get(handler,key('RU',expected));assert.equal(response.status,200);assertNoStore(response);
  assert.equal(response.headers.get('content-encoding'),null);assert.equal(response.headers.get('content-length'),null);
  const hash=createHash('sha256');let bytes=0;
  for await(const part of response.body){hash.update(part);bytes+=part.byteLength;}
  assert.equal(bytes,mib*1024*1024);assert.equal(hash.digest('hex'),expected);
  assert.equal(response.headers.get('etag'),null);
 }
 const interrupted=await get(handler,key('FR',fixture.FIXTURE_10));assertNoStore(interrupted);await assert.rejects(interrupted.arrayBuffer(),/FIXTURE_UPSTREAM_INTERRUPTED/);
 const client=new AbortController(),cancelled=await get(handler,key('RU',fixture.FIXTURE_20),client.signal);const reader=cancelled.body.getReader();await reader.read();client.abort();await assert.rejects(reader.read());
});


test('fixture HTTP 404 and 502 errors remain uncached and omit ETags',async t=>{
 configure(t);t.mock.method(globalThis,'fetch',()=>assert.fail('network forbidden'));
 const handler=route();
 for(const [country,status] of [['DE',404],['BE',502]]){
  const response=await get(handler,key(country,fixture.FIXTURE_10));
  assert.equal(response.status,status);assertNoStore(response);assert.equal(response.headers.get('etag'),null);
 }
});


test('previous strong and weak fixture ETags cannot revalidate a streamed response',async t=>{
 configure(t);t.mock.method(globalThis,'fetch',()=>assert.fail('network forbidden'));
 const handler=route(),path=key('RU',fixture.FIXTURE_10);
 const oldETag=`"fixture-RU.detail.${fixture.FIXTURE_10}.geojson.gz"`;
 for(const validator of [oldETag,'W/'+oldETag]){
  const response=await handler.GET(new Request(url('/api/airspace-r2/'+path),{headers:{'If-None-Match':validator}}),{params:Promise.resolve({key:path.split('/')})});
  assert.equal(response.status,200);assert.equal(response.headers.get('etag'),null);assertNoStore(response);
  const hash=createHash('sha256');let bytes=0;
  for await(const part of response.body){hash.update(part);bytes+=part.byteLength;}
  assert.equal(bytes,10*1024*1024);assert.equal(hash.digest('hex'),fixture.FIXTURE_10);
 }
});


test('stalled fixture is terminated by the actual relay deadline',async t=>{
 configure(t);t.mock.method(globalThis,'fetch',()=>assert.fail('network forbidden'));
 const response=await get(route(),key('MA',fixture.FIXTURE_10));
 assertNoStore(response);const reader=response.body.getReader();assert.equal((await reader.read()).done,false);
 await assert.rejects(reader.read(),/R2_TIMEOUT/);
});
