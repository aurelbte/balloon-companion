"use client";

import {MapLayerInformation} from './MapLayerInformation';
import {OPENAIP_DATA_LICENSE,OPENAIP_DATA_WARNING,OPENAIP_TRANSFORMATIONS,OPENAIP_LICENSE_URL,OPENAIP_SOURCE_URL} from '../lib/airspaceLegalNotice.ts';

/** Legal/source text remains available offline and independent of the layer switch. */
export function AirspaceInformation({above=false}:{above?:boolean}){
 return <MapLayerInformation label="Informations espaces aériens" title="Espaces aériens — OpenAIP" above={above}>
  <p className="m-0"><a href={OPENAIP_SOURCE_URL} target="_blank" rel="noopener noreferrer" className="text-sky-800 underline">{OPENAIP_DATA_LICENSE.attribution}</a> · <a href={OPENAIP_LICENSE_URL} target="_blank" rel="noopener noreferrer" className="text-sky-800 underline">CC BY-NC 4.0</a></p>
  <p className="mb-0 mt-2">{OPENAIP_DATA_WARNING}</p>
  <p className="mb-0 mt-2">Couverture non exhaustive : une zone vide ou non chargée ne garantit jamais l’absence d’espaces aériens. {OPENAIP_DATA_LICENSE.airac}</p>
  <p className="mb-0 mt-2">{OPENAIP_TRANSFORMATIONS}</p>
  <p className="mb-0 mt-2">Données sources et adaptations de données : CC BY-NC 4.0. Partage et adaptation libres selon la licence, sans restriction supplémentaire. OpenAIP autorise l’intégration à une application payante sans vente exclusive des données. La licence des données ne s’applique pas au code de Balloon Companion.</p>
  <p className="mb-0 mt-2">Exports sources publics : {['FR','BE','GB','MA'].map(country=><a key={country} href={`https://storage.openaip.net/openaip-system-exports/${country.toLowerCase()}_asp.geojson`} target="_blank" rel="noopener noreferrer" className="mr-2 inline-flex min-h-11 items-center text-sky-800 underline">{country}</a>)}</p>
  <p className="mb-0 mt-2">Ces mentions restent consultables hors ligne ; les liens externes nécessitent une connexion.</p>
 </MapLayerInformation>;
}
