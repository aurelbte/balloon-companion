import {AIRSPACE_PROVIDER_MODE} from '../lib/airspaceDeployment';
import {useEffect,useMemo,useRef,useState} from 'react';
import { RUSSIA_COVERAGE_NOTICE } from '../lib/airspaceCatalog';
import {CatalogAirspaceProvider,catalogFeatureVisible,type CatalogScope} from '../lib/airspaceCatalogProvider';
import type {NationalViewResult} from '../lib/airspaceNationalProvider';
import {mergeAirspaceFeatureCollections,type AirspaceFeatureCollection} from '../lib/openaip';
import {isPositionInsideAirspaceGeometry} from '../lib/flightContext';
import {nationalCoveragePresentation} from './useNationalAirspaceCoverage';
import type {UseAirspaceCoverageInput,UseAirspaceCoverageResult} from './useAirspaceCoverage';
let shared:CatalogAirspaceProvider|null=null;
export function catalogAirspaceMetrics(){return shared?.getMetrics()??null;}
export function catalogScopes(input:UseAirspaceCoverageInput):CatalogScope[]{
 const scopes:CatalogScope[]=[];if(input.explorationEnabled&&input.viewport)scopes.push({bounds:input.viewport.bounds,zoom:input.viewport.zoom??12});
 if(input.position&&!input.isPositionStale){const {latitude:y,longitude:x}=input.position;scopes.push({bounds:{west:x-.001,east:x+.001,south:y-.001,north:y+.001},zoom:24,context:true});}return scopes;
}
export function useCatalogAirspaceCoverage(input:UseAirspaceCoverageInput):UseAirspaceCoverageResult{
 const [provider]=useState(()=>shared??=new CatalogAirspaceProvider({
  europeVersion:AIRSPACE_PROVIDER_MODE==='europe'?process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION:undefined,
  directBase:process.env.NEXT_PUBLIC_BC_GPS_LOCAL_PREVIEW==='1'?undefined:process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_DIRECT_BASE_URL,
  requireFullCoverage:process.env.NEXT_PUBLIC_BC_VERCEL_ENV==='production',
  followActive:process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE==='1',
 }));
 const [snapshot,setSnapshot]=useState<{key:string;result:NationalViewResult}|null>(null),[loading,setLoading]=useState(false),[online,setOnline]=useState(()=>typeof navigator==='undefined'||navigator.onLine),[retry,setRetry]=useState(0);
 const epoch=useRef(0),key=JSON.stringify(catalogScopes(input));
 useEffect(()=>{const change=()=>{setOnline(navigator.onLine);setRetry(n=>n+1);};window.addEventListener('online',change);window.addEventListener('offline',change);return()=>{window.removeEventListener('online',change);window.removeEventListener('offline',change);};},[]);
 useEffect(()=>{const generation=++epoch.current,controller=new AbortController(),scopes:CatalogScope[]=JSON.parse(key);if(!scopes.length){setSnapshot(null);setLoading(false);return;}
  setLoading(true);const timer=setTimeout(()=>{void provider.load(scopes,online,controller.signal).then(result=>{if(!controller.signal.aborted&&epoch.current===generation){setSnapshot({key,result});setLoading(false);}}).catch(()=>{if(!controller.signal.aborted&&epoch.current===generation){setSnapshot({key,result:{state:'UNAVAILABLE',countries:[],manifestFromCache:false}});setLoading(false);}});},120);
  return()=>{++epoch.current;clearTimeout(timer);controller.abort();};
 },[provider,key,online,retry]);
 // Never label a previous geographic selection as the new viewport. Disk/memory reads are shared by version.
 const result=useMemo(()=>{if(!snapshot)return null;if(snapshot.key===key)return snapshot.result;const scopes:CatalogScope[]=JSON.parse(key),countries=snapshot.result.countries.flatMap(c=>{if(!c.data)return[];const features=c.data.airspaces.features.filter(f=>catalogFeatureVisible(f,scopes));return features.length?[{...c,data:{...c.data,airspaces:{...c.data.airspaces,features}}}]:[];});return countries.length?{state:'STALE' as const,countries,manifestFromCache:false,partial:true}:null;},[snapshot,key]);
 const airspaces=useMemo(()=>result?.countries.reduce((all,c)=>c.data?mergeAirspaceFeatureCollections(all,c.data.airspaces):all,{type:'FeatureCollection',features:[]} as AirspaceFeatureCollection)??{type:'FeatureCollection' as const,features:[]},[result]);
 const ui=nationalCoveragePresentation(result,loading,!online),position=input.position&&!input.isPositionStale?input.position:null;
 const russiaExclusion = provider.getRussiaExclusion();
 const scopes = catalogScopes(input);
 const gpsExcluded = scopes.some(scope => scope.context && russiaExclusion?.intersects(scope.bounds));
 const viewportExcluded = scopes.some(scope => !scope.context && russiaExclusion?.intersects(scope.bounds));
 const known = !!position && airspaces.features.some(f => isPositionInsideAirspaceGeometry(position, f.geometry));
 const coverage = {status:ui.status,fromCache:ui.fromCache};
 const excludedCoverage = (hasUsableData: boolean) => ({
  ...coverage, status: hasUsableData ? 'PARTIAL' as const : 'UNAVAILABLE' as const,
 });
 const dates=result?.countries.flatMap(c=>c.data?.sourceUpdatedAt?[Date.parse(c.data.sourceUpdatedAt)]:[])??[];
 return {
  airspaces,
  russiaExclusion,
  russiaCoverageNotice: gpsExcluded || viewportExcluded ? RUSSIA_COVERAGE_NOTICE : undefined,
  loadedCoverage:known&&position&&!gpsExcluded?[{latitude:position.latitude,longitude:position.longitude,radiusMeters:1}]:[],
  gpsCoverage:position?(gpsExcluded ? excludedCoverage(known) : coverage):{status:'UNAVAILABLE',fromCache:false},
  visibleCoverage:input.explorationEnabled?(viewportExcluded ? excludedCoverage(airspaces.features.length > 0) : coverage):{status:'UNAVAILABLE',fromCache:false},
  visibleLoading:input.explorationEnabled&&loading,
  statusMessage:input.explorationEnabled?(viewportExcluded ? RUSSIA_COVERAGE_NOTICE : ui.message):null,
  uiState:input.explorationEnabled?(viewportExcluded ? 'PARTIAL' : ui.state):'IDLE',
  lastUpdatedAt:dates.length?Math.max(...dates):null,
 };
}
