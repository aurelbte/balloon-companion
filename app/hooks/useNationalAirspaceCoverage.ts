import {AIRSPACE_PROVIDER_MODE,AIRSPACE_PREVIEW} from '../lib/airspaceDeployment';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {UseAirspaceCoverageInput,UseAirspaceCoverageResult} from './useAirspaceCoverage';
import {countriesForBounds} from '../lib/airspaceNationalDataset';
import {NationalAirspaceProvider,type NationalViewResult} from '../lib/airspaceNationalProvider';
import {createRemoteNationalProvider} from '../lib/airspaceNationalRemote';
import {isPositionInsideAirspaceGeometry} from '../lib/flightContext';
import {mergeAirspaceFeatureCollections,type AirspaceFeatureCollection} from '../lib/openaip';
import type {GeographicBounds} from '../lib/airspaceTiles';
import type {AirspaceCoverageStatus} from '../services/airspaceTileLoader';

let shared:NationalAirspaceProvider|null=null;
const EMPTY:AirspaceFeatureCollection={type:'FeatureCollection',features:[]};
const REMOTE=AIRSPACE_PROVIDER_MODE==='r2';
const NOTICE=`Exports OpenAIP ${REMOTE||AIRSPACE_PROVIDER_MODE==='europe'?'R2':'locaux'} · cycle AIRAC non attesté · non exhaustif`;
export function createDevelopmentNationalProvider(){return REMOTE?createRemoteNationalProvider({publicBase:process.env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL??'',sameOrigin:AIRSPACE_PREVIEW}):new NationalAirspaceProvider();}
function scopeBounds(input:UseAirspaceCoverageInput):GeographicBounds|null{
 const viewport=input.explorationEnabled?input.viewport?.bounds:null;
 const gps=input.position&&!input.isPositionStale?input.position:null;
 if(!viewport)return gps?{west:gps.longitude-.01,east:gps.longitude+.01,south:gps.latitude-.01,north:gps.latitude+.01}:null;
 if(!gps||viewport.west>viewport.east)return viewport;
 return{west:Math.min(viewport.west,gps.longitude),east:Math.max(viewport.east,gps.longitude),south:Math.min(viewport.south,gps.latitude),north:Math.max(viewport.north,gps.latitude)};
}
export function nationalCoveragePresentation(result:NationalViewResult|null,loading:boolean,offline:boolean){
 if(!result)return{status:'LOADING' as const,fromCache:false,state:'LOADING' as const,message:`Chargement des exports nationaux… · ${NOTICE}`};
 const good=result.countries.filter(c=>c.data),missing=result.countries.filter(c=>!c.data),stale=result.countries.some(c=>c.state==='STALE');
 const count=good.reduce((n,c)=>n+(c.data?.issues.filter(i=>i.code==='FREQUENCY_PRIMARY_CONFLICT').length??0),0);
 const warning=count?` · ${count} fréquence(s) à priorité ambiguë, sélection automatique désactivée`:'';
 const unverified=result.manifestFromCache&&!offline?' · version locale non revérifiée':'';
 const noCache=result.countries.some(c=>c.error==='CACHE_WRITE_FAILED')?' · sauvegarde hors ligne impossible':'';
 if(result.state==='OUTSIDE')return{status:'UNAVAILABLE' as const,fromCache:false,state:'NO_DATA' as const,message:'Hors emprise des exports disponibles · couverture non établie, absence d’espaces non garantie'};
 if(result.partial)return{status:'PARTIAL' as const,fromCache:offline,state:'PARTIAL' as const,message:`Couverture partielle · certaines données indisponibles · aucune conclusion sur les espaces manquants · ${NOTICE}`};
 if(result.noVisibleAirspace)return{status:'COMPLETE' as const,fromCache:offline,state:offline?'CACHE' as const:'READY' as const,message:`Aucun espace affichable dans cette vue · couverture non exhaustive, absence d’espaces non garantie · ${NOTICE}`};
 if(!good.length)return{status:loading?'LOADING' as const:'UNAVAILABLE' as const,fromCache:false,state:offline?'OFFLINE' as const:'ERROR' as const,message:`Exports nationaux indisponibles${offline?' hors ligne':''} · aucune conclusion sur les espaces`};
 const available=good.map(c=>c.country).join('/'),unavailable=missing.length?` · manquant : ${missing.map(c=>c.country).join('/')}`:'';
 return{status:missing.length?'PARTIAL' as const:'COMPLETE' as const,fromCache:stale||offline,state:missing.length?'PARTIAL' as const:stale||offline?'CACHE' as const:'READY' as const,
  message:`${available} : ${stale?'exports périmés / version conservée':offline?'exports conservés hors ligne':'données disponibles'}${unavailable}${warning}${noCache}${unverified} · ${NOTICE}`};
}
/** Countries are loaded whole: no 24-tile cap, no clipping and no zoom filter on SIV/FIS acquisition. */
export function useNationalAirspaceCoverage(input:UseAirspaceCoverageInput):UseAirspaceCoverageResult{
 const [provider]=useState(()=>shared??=createDevelopmentNationalProvider());
 const [snapshot,setSnapshot]=useState<{key:string;result:NationalViewResult}|null>(null),[loading,setLoading]=useState(false),[online,setOnline]=useState(()=>typeof navigator==='undefined'||navigator.onLine),[retry,setRetry]=useState(0);
 const epoch=useRef(0);const bounds=scopeBounds(input),key=bounds?JSON.stringify(bounds):'';
 useEffect(()=>{const refresh=()=>{setOnline(navigator.onLine);setRetry(n=>n+1);};window.addEventListener('online',refresh);window.addEventListener('offline',refresh);return()=>{window.removeEventListener('online',refresh);window.removeEventListener('offline',refresh);};},[]);
 useEffect(()=>{
  const generation=++epoch.current;if(!key){setSnapshot(null);setLoading(false);return;}
  // Keep compatible data during a pan; synchronously scope its display to the new view below.
  setLoading(true);const timer=setTimeout(()=>{void provider.load(JSON.parse(key),online).then(r=>{if(epoch.current===generation){setSnapshot({key,result:r});setLoading(false);}}).catch(()=>{if(epoch.current===generation){setSnapshot({key,result:{state:'UNAVAILABLE',countries:[],manifestFromCache:false}});setLoading(false);}});},120);
  return()=>{++epoch.current;clearTimeout(timer);};
 },[provider,key,online,retry]);
 const scoped=useMemo(()=>{
  if(!bounds)return null;
  if(snapshot?.key===key)return snapshot.result;
  const wanted=countriesForBounds(bounds);if(!wanted.length)return{state:'OUTSIDE' as const,countries:[],manifestFromCache:false};
  if(!snapshot)return null;
  return{state:'STALE' as const,manifestFromCache:snapshot.result.manifestFromCache,countries:wanted.map(country=>snapshot.result.countries.find(c=>c.country===country)??{country,state:'UNAVAILABLE' as const,data:null,fromCache:false,error:'NOT_LOADED'})};
 // key serializes all bounds, avoiding object identity churn.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[snapshot,key]);
 const airspaces=useMemo(()=>scoped?.countries.reduce((all,c)=>c.data?mergeAirspaceFeatureCollections(all,c.data.airspaces):all,EMPTY)??EMPTY,[scoped]);
 const ui=nationalCoveragePresentation(scoped,loading,!online);
 const coverage:AirspaceCoverageStatus={status:key?ui.status:'UNAVAILABLE',fromCache:ui.fromCache};
 const position=input.position&&!input.isPositionStale?input.position:null;
 const hasKnownZone=!!position&&airspaces.features.some(f=>isPositionInsideAirspaceGeometry(position,f.geometry));
 // A national file envelope is not a proof that an empty point is uncontrolled.
 const loadedCoverage=position&&hasKnownZone&&scoped?.countries.some(c=>!!c.data)?[{latitude:position.latitude,longitude:position.longitude,radiusMeters:1}]:[];
 const sourceDates=scoped?.countries.flatMap(c=>c.data?.sourceUpdatedAt?[Date.parse(c.data.sourceUpdatedAt)]:[])??[];
 return{airspaces,loadedCoverage,gpsCoverage:position?coverage:{status:'UNAVAILABLE',fromCache:false},visibleCoverage:input.explorationEnabled?coverage:{status:'UNAVAILABLE',fromCache:false},
  visibleLoading:input.explorationEnabled&&loading,statusMessage:input.explorationEnabled&&key?ui.message:null,uiState:input.explorationEnabled?ui.state:'IDLE',lastUpdatedAt:sourceDates.length?Math.max(...sourceDates):null};
}
