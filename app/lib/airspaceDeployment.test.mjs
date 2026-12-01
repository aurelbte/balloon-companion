import test from 'node:test';
import assert from 'node:assert/strict';
import {airspaceProviderMode} from './airspaceDeployment.ts';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
test('production selects national R2 only with the explicit r2 flag; Preview remains strictly R2',()=>{
 for(const flag of [undefined,'','api','local','R2',' r2','r2 ']){assert.equal(airspaceProviderMode('production','production',flag),'api');assert.equal(airspaceProviderMode('production',undefined,flag),'api');}
 assert.equal(airspaceProviderMode('production','production','r2'),'r2');assert.equal(airspaceProviderMode('production',undefined,'r2'),'r2');
 const europeVersion='a'.repeat(64);
 assert.equal(airspaceProviderMode('production','preview','r2',europeVersion),'europe');
 assert.equal(airspaceProviderMode('production','production','r2',europeVersion),'europe');
 assert.equal(airspaceProviderMode('production','production','r2',undefined),'r2');
 assert.equal(airspaceProviderMode('production','production','r2','invalid'),'r2');
 assert.equal(airspaceProviderMode('production','production','api',europeVersion),'api');
 assert.equal(airspaceProviderMode('production','preview','r2'),'r2');assert.equal(airspaceProviderMode('production','preview','api'),'r2');assert.equal(airspaceProviderMode('development','local','r2'),'r2');assert.equal(airspaceProviderMode('development','local',undefined),'local');assert.equal(airspaceProviderMode('development','local','api'),'api');
});
test('CLI deployment ignore excludes credential files and references while retaining application PDF assets',()=>{
 const ignored=require('ignore')().add(readFileSync(new URL('../../.vercelignore',import.meta.url),'utf8'));
 for(const name of ['.env.r2.airspaces.local','.env.local','.env.production','nested/.env.secret','supabase/.temp/start-secrets/a/docker.env','MV04ar30.pdf','.aws/credentials','public/flight-sw.js'])assert.ok(ignored.ignores(name),name);
 for(const name of ['app/lib/airspaceNationalRemote.ts','scripts/build-flight-offline.mjs','public/morocco-flight-plan-template.pdf','package.json'])assert.equal(ignored.ignores(name),false,name);
});
test('Next config derives deployment marker from Vercel and rejects incomplete or unsafe R2 builds',async()=>{
 const ts=require('typescript'),source=readFileSync(new URL('../../next.config.ts',import.meta.url),'utf8');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 function config(env){const exports={};new Function('exports','process','URL',js)(exports,{env},URL);return exports.default;}
 assert.throws(()=>config({NODE_ENV:'production',NEXT_PUBLIC_AIRSPACE_PROVIDER:'r2'}),/VERCEL_ENV/);assert.throws(()=>config({VERCEL_ENV:'preview'}),/requires/);assert.throws(()=>config({VERCEL_ENV:'preview',NEXT_PUBLIC_AIRSPACE_PROVIDER:'r2',NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL:'http://not-secure.invalid'}),/HTTPS/);
 const preview={VERCEL_ENV:'preview',NEXT_PUBLIC_AIRSPACE_PROVIDER:'r2',NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL:'https://r2.invalid'};
 assert.throws(()=>config({...preview,NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION:'latest'}),/SHA-256/);
 assert.equal(config({...preview,NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION:'a'.repeat(64)}).env.NEXT_PUBLIC_BC_VERCEL_ENV,'preview');
 const prod={NODE_ENV:'production',VERCEL_ENV:'production',NEXT_PUBLIC_AIRSPACE_PROVIDER:'r2'};
 assert.throws(()=>config(prod),/requires/);
 const active={...prod,NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL:'https://r2.invalid',NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION:'a'.repeat(64)};
 assert.equal(config(active).env.NEXT_PUBLIC_BC_VERCEL_ENV,'production');
 assert.equal(config({...active,NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE:'1'}).env.NEXT_PUBLIC_BC_VERCEL_ENV,'production');
 assert.throws(()=>config({...active,NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION:undefined,NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE:'1'}),/fallback pin/);
 assert.equal(airspaceProviderMode('production','production','r2',undefined),'r2');
 assert.throws(()=>config({...active,NEXT_PUBLIC_AIRSPACE_PROVIDER:'api'}),/requires/);
 assert.throws(()=>config({...active,NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION:'latest'}),/SHA-256/);
 for(const url of ['http://r2.invalid','https://user:secret@r2.invalid','https://r2.invalid?token=x','https://r2.invalid/#fragment'])assert.throws(()=>config({...prod,NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL:url}),/HTTPS/);
 assert.equal(config({...prod,NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL:'https://r2.invalid'}).env.NEXT_PUBLIC_BC_VERCEL_ENV,'production');
 assert.equal(config({NODE_ENV:'production',VERCEL_ENV:'production'}).env.NEXT_PUBLIC_BC_VERCEL_ENV,'production');
 assert.equal(config({VERCEL_ENV:'preview',NEXT_PUBLIC_AIRSPACE_PROVIDER:'r2',NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL:'https://r2.invalid'}).env.NEXT_PUBLIC_BC_VERCEL_ENV,'preview');assert.equal(config({VERCEL_ENV:'production',NEXT_PUBLIC_BC_VERCEL_ENV:'preview'}).env.NEXT_PUBLIC_BC_VERCEL_ENV,'production');
});
