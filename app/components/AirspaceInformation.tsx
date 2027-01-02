"use client";

import { useLanguage } from "../contexts/LanguageContext";
import {MapLayerInformation} from './MapLayerInformation';
import {OPENAIP_DATA_LICENSE,OPENAIP_DATA_WARNING,OPENAIP_TRANSFORMATIONS,OPENAIP_LICENSE_URL,OPENAIP_SOURCE_URL} from '../lib/airspaceLegalNotice.ts';

/** Legal/source text remains available offline and independent of the layer switch. */
export function AirspaceInformation({above=false}:{above?:boolean}){
  const { phase: t, label } = useLanguage();
 return <MapLayerInformation label={t("airspaceInformation")} title={t("airspaceTitle")} above={above}>
  <p className="m-0"><a href={OPENAIP_SOURCE_URL} target="_blank" rel="noopener noreferrer" className="text-sky-800 underline">{label(OPENAIP_DATA_LICENSE.attribution)}</a> · <a href={OPENAIP_LICENSE_URL} target="_blank" rel="noopener noreferrer" className="text-sky-800 underline">CC BY-NC 4.0</a></p>
  <p className="mb-0 mt-2">{label(OPENAIP_DATA_WARNING)}</p>
  <p className="mb-0 mt-2">{t("coverage")} {label(OPENAIP_DATA_LICENSE.airac)}</p>
  <p className="mb-0 mt-2">{label(OPENAIP_TRANSFORMATIONS)}</p>
  <p className="mb-0 mt-2">{t("dataLicence")}</p>
  <p className="mb-0 mt-2">{t("exports")} {['FR','BE','GB','MA'].map(country=><a key={country} href={`https://storage.openaip.net/openaip-system-exports/${country.toLowerCase()}_asp.geojson`} target="_blank" rel="noopener noreferrer" className="mr-2 inline-flex min-h-11 items-center text-sky-800 underline">{country}</a>)}</p>
  <p className="mb-0 mt-2">{t("offlineLegal")}</p>
 </MapLayerInformation>;
}
