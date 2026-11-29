import test from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {buildAirspacePlan} from '../../scripts/publish-airspaces-r2.mjs';
import {createRemoteNationalProvider,parseRemoteManifest,parseActive,NATIONAL_REFRESH_DEFAULT} from './airspaceNationalRemote.ts';
import {MemoryNationalCache,NATIONAL_CACHE_FRESH_MS} from './airspaceNationalProvider.ts';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
const available=['fr','be','gb','ma'].every(c=>existsSync(join(homedir(),'Downloads',`${c}_asp.geojson`)));
const all={west:-17,south:23,east:11,north:61};
test('remote provider uses same raw SHA cache, gzip HTTP contract, conditional updates, offline and rollback', {skip:!available&&'Real exports missing'},async()=>{
 const p=await buildAirspacePlan({createdAt:'2026-11-28T12:00:00.000Z'}),cache=new MemoryNationalCache();let time=Date.now(),etag='"v1"',current=p,counts={active:0,manifest:0,dataset:0,conditional:0};
 const fetcher=async(url,init)=>{
  if(url.endsWith('/active.json')){counts.active++;if(new Headers(init?.headers).get('If-None-Match')===etag){counts.conditional++;return new Response(null,{status:304});}
   return new Response(JSON.stringify({schema:1,current:current.reference,previous:null}),{headers:{ETag:etag}});}
  if(url.endsWith('/manifest.json')){counts.manifest++;return new Response(current.manifestItem.body);}
  counts.dataset++;const i=current.items.find(i=>url.endsWith(i.key));return i?new Response(gunzipSync(i.body),{headers:{'Content-Encoding':'gzip'}}):new Response(null,{status:404});
 };
 const provider=createRemoteNationalProvider({publicBase:'https://r2.invalid',cache,fetcher,now:()=>time});
 const r=await provider.load(all,true);assert.equal(r.state,'AVAILABLE');assert.equal(r.countries.reduce((n,c)=>n+c.data.airspaces.features.length,0),3260);assert.equal(counts.dataset,4);
 time+=NATIONAL_CACHE_FRESH_MS+1;assert.equal((await provider.load(all,true)).state,'AVAILABLE');assert.equal(counts.conditional,1);assert.equal(counts.manifest,1);assert.equal(counts.dataset,4);
 // Same country content in a newer publication must not download the national files again.
 const newer=await buildAirspacePlan({createdAt:'2026-11-29T12:00:00.000Z'});current=newer;etag='"v2"';time+=NATIONAL_CACHE_FRESH_MS+1;await provider.load(all,true);assert.equal(counts.manifest,2);assert.equal(counts.dataset,4);
 current=p;etag='"rollback"';time+=NATIONAL_CACHE_FRESH_MS+1;await provider.load(all,true);assert.equal(counts.dataset,4);
 const offline=createRemoteNationalProvider({publicBase:'https://r2.invalid',cache,fetcher:async()=>{throw Error('NETWORK_FORBIDDEN');},now:()=>time});assert.equal((await offline.load(all,false)).state,'AVAILABLE');
 time+=NATIONAL_CACHE_FRESH_MS+1;assert.equal((await offline.load(all,false)).state,'STALE');
 assert.equal((await offline.load({west:130,south:30,east:140,north:40},false)).state,'OUTSIDE');
 assert.equal(NATIONAL_REFRESH_DEFAULT.enabled,false);
});
test('remote malformed versions, paths, missing country and manifest corruption are rejected', {skip:!available},async()=>{
 const p=await buildAirspacePlan();assert.throws(()=>parseActive({schema:1,current:{version:'../x'},previous:null}),/INVALID/);
 const wrong=structuredClone(p.manifest);wrong.entries[0].key='../fr.geojson';assert.throws(()=>parseRemoteManifest(wrong),/INVALID/);
 const missing=structuredClone(p.manifest);missing.entries.pop();assert.throws(()=>parseRemoteManifest(missing),/INVALID/);
 const provider=createRemoteNationalProvider({publicBase:'https://test.invalid',cache:new MemoryNationalCache(),fetcher:async url=>url.endsWith('active.json')?new Response(JSON.stringify({schema:1,current:p.reference,previous:null})):new Response('corrupt')});
 const r=await provider.load(all,true);assert.equal(r.state,'UNAVAILABLE');assert.ok(r.countries.every(c=>c.data===null));
 assert.throws(()=>createRemoteNationalProvider({publicBase:'http://insecure.invalid'}),/INVALID/);
});
test('Preview same-origin transport uses only allowed relay paths and restores the same raw IndexedDB cache', {skip:!available},async()=>{
 const p=await buildAirspacePlan(),cache=new MemoryNationalCache(),urls=[];
 const fetcher=async url=>{urls.push(String(url));assert.ok(String(url).startsWith('/api/airspace-r2/airspaces/'));if(String(url).endsWith('/active.json'))return new Response(JSON.stringify({schema:1,current:p.reference,previous:null}));if(String(url).endsWith('/manifest.json'))return new Response(p.manifestItem.body);const item=p.items.find(i=>String(url).endsWith(i.key));assert.ok(item);return new Response(gunzipSync(item.body));};
 const r=await createRemoteNationalProvider({publicBase:'https://r2.invalid',sameOrigin:true,cache,fetcher}).load(all,true);assert.equal(r.state,'AVAILABLE');assert.equal(r.countries.reduce((n,c)=>n+c.data.airspaces.features.length,0),3260);assert.equal(urls.length,6);
 const offline=await createRemoteNationalProvider({publicBase:'https://r2.invalid',sameOrigin:true,cache,fetcher:()=>{throw Error('OFFLINE');}}).load(all,false);assert.equal(offline.state,'AVAILABLE');assert.ok(offline.countries.every(c=>c.fromCache));
});
