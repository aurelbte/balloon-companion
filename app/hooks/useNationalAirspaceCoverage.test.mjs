import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import ts from 'typescript';
import {airspaceProviderMode} from '../lib/airspaceDeployment.ts';
import * as dataset from '../lib/airspaceNationalDataset.ts';import * as geo from '../lib/flightContext.ts';import * as openaip from '../lib/openaip.ts';
const require=createRequire(import.meta.url);
function harness(t,remote=false,preview=false){
 const oldMarker=process.env.NEXT_PUBLIC_BC_VERCEL_ENV;if(preview)process.env.NEXT_PUBLIC_BC_VERCEL_ENV="preview";t.after(()=>{if(oldMarker===undefined)delete process.env.NEXT_PUBLIC_BC_VERCEL_ENV;else process.env.NEXT_PUBLIC_BC_VERCEL_ENV=oldMarker;});
 const oldMode=process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER,oldBase=process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL;if(remote){process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER="r2";process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL="https://r2.invalid";}t.after(()=>{if(oldMode===undefined)delete process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER;else process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER=oldMode;if(oldBase===undefined)delete process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL;else process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL=oldBase;});const remoteOptions=[];
 const slots=[];let cursor=0,pending=[];const calls=[];const old=globalThis.window;globalThis.window=new EventTarget();t.after(()=>{slots.forEach(s=>s?.cleanup?.());globalThis.window=old;});t.mock.timers.enable({apis:['setTimeout']});
 const changed=(a,b)=>!a||a.length!==b.length||b.some((v,i)=>v!==a[i]);
 const react={useState(v){const i=cursor++;slots[i]??={value:typeof v==='function'?v():v};return[slots[i].value,x=>slots[i].value=typeof x==='function'?x(slots[i].value):x];},useRef(v){return slots[cursor++]??={current:v};},useMemo(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps))slots[i]={deps,value:fn()};return slots[i].value;},useEffect(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps)){const old=slots[i];slots[i]={deps};pending.push(()=>{old?.cleanup?.();slots[i].cleanup=fn();});}}};
 class Provider{load(bounds){return new Promise(resolve=>calls.push({bounds,resolve}));}}
 const mocks={react,'../lib/airspaceDeployment':{AIRSPACE_PROVIDER_MODE:airspaceProviderMode('development',process.env.NEXT_PUBLIC_BC_VERCEL_ENV,process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER),AIRSPACE_PREVIEW:process.env.NEXT_PUBLIC_BC_VERCEL_ENV==='preview'},'../lib/airspaceNationalRemote':{createRemoteNationalProvider:options=>{remoteOptions.push(options);return new Provider();}},'../lib/airspaceNationalProvider':{NationalAirspaceProvider:Provider},'../lib/airspaceNationalDataset':dataset,'../lib/flightContext':geo,'../lib/openaip':openaip};
 const js=ts.transpileModule(readFileSync(new URL('./useNationalAirspaceCoverage.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const exports={};new Function('require','exports',js)(id=>mocks[id]??require(id),exports);
 const render=input=>{cursor=0;const r=exports.useNationalAirspaceCoverage(input);const queue=pending;pending=[];queue.forEach(fn=>fn());return r;};return{render,calls,remoteOptions,presentation:exports.nationalCoveragePresentation};
}
const input=(lat,lon)=>({position:null,isPositionStale:true,explorationEnabled:true,viewport:{latitude:lat,longitude:lon,bounds:{west:lon-.01,east:lon+.01,south:lat-.01,north:lat+.01}}});
const result=c=>({state:'AVAILABLE',manifestFromCache:false,countries:[{country:c,state:'AVAILABLE',fromCache:false,error:null,data:{issues:[],sourceUpdatedAt:null,bounds:dataset.NATIONAL_ENVELOPES[c],airspaces:{type:'FeatureCollection',features:[{type:'Feature',id:c,geometry:{type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,1],[0,0]]]},properties:{airspaceId:c}}]}}}]});

test('rapid viewport updates never apply obsolete country responses or show a foreign cache as current coverage',async t=>{
 const h=harness(t);h.render(input(50.63,3.06));t.mock.timers.tick(120);assert.equal(h.calls.length,1);
 h.render(input(51.5,-.12));t.mock.timers.tick(120);assert.equal(h.calls.length,2);h.calls[1].resolve(result('GB'));await Promise.resolve();assert.equal(h.render(input(51.5,-.12)).airspaces.features[0].id,'GB');
 h.calls[0].resolve(result('FR'));await Promise.resolve();assert.equal(h.render(input(51.5,-.12)).airspaces.features[0].id,'GB');
 const far=h.render(input(-20,120));assert.equal(far.airspaces.features.length,0);assert.match(far.statusMessage,/Hors emprise/);
});

test('statuses distinguish available, stale, unavailable, outside and failed persistence without a free-airspace claim',t=>{
 const h=harness(t),ready=result('FR');assert.match(h.presentation(ready,false,false).message,/données disponibles/);
 ready.countries[0].state='STALE';assert.match(h.presentation(ready,false,false).message,/périmés/);
 ready.countries[0].error='CACHE_WRITE_FAILED';assert.match(h.presentation(ready,false,false).message,/sauvegarde hors ligne impossible/);
 assert.match(h.presentation({state:'OUTSIDE',countries:[],manifestFromCache:false},false,false).message,/absence.*non garantie/);
 assert.match(h.presentation({state:'UNAVAILABLE',countries:[],manifestFromCache:false},false,true).message,/indisponibles hors ligne/);
});

test('explicit local R2 mode selects only the remote provider with its public URL',t=>{const h=harness(t,true);const r=h.render(input(51.5,-.12));t.mock.timers.tick(120);assert.deepEqual(h.remoteOptions,[{publicBase:'https://r2.invalid',sameOrigin:false}]);assert.equal(h.calls.length,1);assert.match(r.statusMessage,/R2/);});

test('Preview selects exclusively R2 through same-origin transport',t=>{const h=harness(t,true,true);h.render(input(51.5,-.12));t.mock.timers.tick(120);assert.deepEqual(h.remoteOptions,[{publicBase:'https://r2.invalid',sameOrigin:true}]);assert.equal(h.calls.length,1);});
