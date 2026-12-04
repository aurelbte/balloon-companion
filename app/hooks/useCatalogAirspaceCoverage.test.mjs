import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import ts from'typescript';
import{mergeAirspaceFeatureCollections}from'../lib/openaip.ts';import{isPositionInsideAirspaceGeometry}from'../lib/flightContext.ts';
import{RUSSIA_COVERAGE_NOTICE}from'../lib/airspaceCatalog.ts';
import{catalogFeatureVisible}from'../lib/airspaceCatalogProvider.ts';
function harness(t,russiaExclusion){
 let cursor=0,pending=[];const slots=[],calls=[];const old=globalThis.window;globalThis.window=new EventTarget();t.after(()=>{slots.forEach(s=>s?.cleanup?.());globalThis.window=old;});t.mock.timers.enable({apis:['setTimeout']});
 const changed=(a,b)=>!a||a.length!==b.length||b.some((v,i)=>v!==a[i]);
 const react={useState(v){const i=cursor++;slots[i]??={value:typeof v==='function'?v():v};return[slots[i].value,x=>slots[i].value=typeof x==='function'?x(slots[i].value):x];},useRef(v){return slots[cursor++]??={current:v};},useMemo(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps))slots[i]={deps,value:fn()};return slots[i].value;},useEffect(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps)){const old=slots[i];slots[i]={deps};pending.push(()=>{old?.cleanup?.();slots[i].cleanup=fn();});}}};
 class Provider{getRussiaExclusion(){return russiaExclusion;}load(scopes,online,signal){return new Promise(resolve=>calls.push({scopes,online,signal,resolve}));}}
 const mocks={react,'../lib/airspaceCatalog':{RUSSIA_COVERAGE_NOTICE},'../lib/airspaceDeployment':{AIRSPACE_PROVIDER_MODE:'local'},'../lib/airspaceCatalogProvider':{CatalogAirspaceProvider:Provider,catalogFeatureVisible},'../lib/openaip':{mergeAirspaceFeatureCollections},'../lib/flightContext':{isPositionInsideAirspaceGeometry},'./useNationalAirspaceCoverage':{nationalCoveragePresentation:r=>({status:r?'COMPLETE':'LOADING',fromCache:false,state:r?'READY':'LOADING',message:'Non exhaustif'})}};
 const exports={},js=ts.transpileModule(readFileSync(new URL('./useCatalogAirspaceCoverage.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','exports',js)(id=>{if(!(id in mocks))throw Error(id);return mocks[id];},exports);
 return{calls,scopes:exports.catalogScopes,render(input){cursor=0;const result=exports.useCatalogAirspaceCoverage(input);const effects=pending;pending=[];effects.forEach(fn=>fn());return result;}};
}
const input=(lon=3)=>({position:null,isPositionStale:true,explorationEnabled:true,viewport:{latitude:50,longitude:lon,zoom:12,bounds:{west:lon-.1,east:lon+.1,south:49.9,north:50.1}}});
const result=country=>({state:'AVAILABLE',manifestFromCache:false,countries:[{country,state:'AVAILABLE',fromCache:false,error:null,data:{issues:[],sourceUpdatedAt:null,airspaces:{type:'FeatureCollection',features:[{type:'Feature',id:country,geometry:{type:'Polygon',coordinates:[[[2,49],[4,49],[4,51],[2,51],[2,49]]]},properties:{airspaceId:country,name:country,type:4}}]}}}]});
test('GPS and viewport scopes stay separate and zoom is passed without rendering changes',t=>{
 const h=harness(t),value={...input(-50),position:{latitude:50,longitude:3},isPositionStale:false};const scopes=h.scopes(value);assert.equal(scopes.length,2);assert.equal(scopes[0].zoom,12);assert.equal(scopes[0].bounds.west,-50.1);assert.ok(scopes[1].context);assert.ok(scopes[1].bounds.east<4);
});
test('rapid views cancel obsolete reads and never apply late responses; compatible traces persist while loading',async t=>{
 const h=harness(t);h.render(input());t.mock.timers.tick(120);h.calls[0].resolve(result('FR'));await Promise.resolve();assert.equal(h.render(input()).airspaces.features[0].id,'FR');
 assert.equal(h.render(input(3.01)).airspaces.features[0].id,'FR');t.mock.timers.tick(120);assert.ok(h.calls[0].signal.aborted);
 h.render(input(-.1));t.mock.timers.tick(120);assert.ok(h.calls[1].signal.aborted);h.calls[2].resolve(result('GB'));await Promise.resolve();assert.equal(h.render(input(-.1)).airspaces.features[0].id,'GB');
 h.calls[1].resolve(result('FR'));await Promise.resolve();assert.equal(h.render(input(-.1)).airspaces.features[0].id,'GB');
});

test('mixed border coverage reports partial while an unrelated GPS scope keeps its status',async t=>{
 const h=harness(t,{intersects:bounds=>bounds.east>=3 && bounds.west<=4});
 const value={...input(3),position:{latitude:50,longitude:2.5},isPositionStale:false};
 h.render(value);t.mock.timers.tick(120);h.calls[0].resolve(result('FI'));await Promise.resolve();
 const coverage=h.render(value);
 assert.equal(coverage.gpsCoverage.status,'COMPLETE');
 assert.equal(coverage.visibleCoverage.status,'PARTIAL');
 assert.equal(coverage.statusMessage,RUSSIA_COVERAGE_NOTICE);
 assert.equal(coverage.airspaces.features[0].id,'FI');
});
