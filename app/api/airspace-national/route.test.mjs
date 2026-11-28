import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import ts from 'typescript';
import {NATIONAL_COUNTRIES} from '../../lib/airspaceNationalDataset.ts';
function load(){let reads=0;const exports={},js=ts.transpileModule(readFileSync(new URL('./[resource]/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','exports',js)(id=>id.includes('LocalServer')?{localNationalManifest:async()=>{reads++;return{local:true};},readLocalNationalFile:async()=>{reads++;return{bytes:new TextEncoder().encode('{}'),entry:{version:'a'.repeat(64)}};}}:{NATIONAL_COUNTRIES},exports);return{...exports,reads:()=>reads};}
function env(t,value){const old=process.env.NODE_ENV;process.env.NODE_ENV=value;t.after(()=>{if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old;});}
const context=resource=>({params:Promise.resolve({resource})});

test('production route cannot read or publish Downloads even with a valid resource',async t=>{
 env(t,'production');const route=load();assert.equal((await route.GET(new Request('http://localhost/api/airspace-national/fr?version='+'a'.repeat(64)),context('fr'))).status,404);assert.equal(route.reads(),0);
});
test('local route rejects unknown countries, cross-origin requests and changed versions; verified local bytes keep their content type',async t=>{
 env(t,'development');const route=load();assert.equal((await route.GET(new Request('http://localhost/api/airspace-national/us'),context('us'))).status,404);
 assert.equal((await route.GET(new Request('http://localhost/api/airspace-national/fr',{headers:{origin:'https://other.invalid'}}),context('fr'))).status,403);assert.equal(route.reads(),0);
 assert.equal((await route.GET(new Request('http://localhost/api/airspace-national/fr?version=old'),context('fr'))).status,409);
 const r=await route.GET(new Request('http://localhost/api/airspace-national/fr?version='+'a'.repeat(64)),context('fr'));assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/geo\+json/);assert.equal(await r.text(),'{}');
});
