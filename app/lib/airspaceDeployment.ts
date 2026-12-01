import {isAirspaceEuropeVersion} from "./airspaceEuropeRelease.ts";

/** Public build marker is supplied by next.config, never inferred from NODE_ENV alone. */
export function airspaceProviderMode(nodeEnv:string|undefined,vercelEnv:string|undefined,requested:string|undefined,europeVersion?:string):'api'|'local'|'r2'|'europe'{
 if(vercelEnv==='preview')return isAirspaceEuropeVersion(europeVersion)?'europe':'r2';
 if(vercelEnv==='production'&&nodeEnv==='production'&&requested==='r2'&&isAirspaceEuropeVersion(europeVersion))return 'europe';
 if(nodeEnv==='development')return requested==='api'?'api':requested==='r2'?'r2':'local';
 return nodeEnv==='production'&&requested==='r2'?'r2':'api'; // Production is opt-in; no flag retains the API.
}
export const AIRSPACE_PREVIEW=process.env.NEXT_PUBLIC_BC_VERCEL_ENV==='preview';
export const AIRSPACE_PROVIDER_MODE=airspaceProviderMode(process.env.NODE_ENV,process.env.NEXT_PUBLIC_BC_VERCEL_ENV,process.env.NEXT_PUBLIC_AIRSPACE_PROVIDER,process.env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION);
