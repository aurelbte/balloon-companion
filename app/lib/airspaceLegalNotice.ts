import type {IControl} from 'maplibre-gl';
/** Data notices only: no geometry, layer, provider, account or network dependency. */
export const OPENAIP_LICENSE_URL='https://creativecommons.org/licenses/by-nc/4.0/';
export const OPENAIP_SOURCE_URL='https://www.openaip.net/';
export const OPENAIP_DATA_WARNING='Données non certifiées, à usage complémentaire uniquement. Interdit comme source principale de navigation ou de préparation du vol. Vérification des sources officielles indispensable.';
export const OPENAIP_TRANSFORMATIONS='Normalisation des attributs pour Balloon Companion, correction d’affichage de la fréquence Lille et décodage signalé de deux fréquences britanniques ambiguës. Géométries et fréquences brutes conservées. Compression gzip pour le transport.';
export const OPENAIP_DATA_LICENSE={
 code:'CC-BY-NC-4.0',url:OPENAIP_LICENSE_URL,attribution:'© OpenAIP et contributeurs',
 source:OPENAIP_SOURCE_URL,notice:'/data-licenses/openaip.txt',derivedDataLicense:'CC-BY-NC-4.0',
 transformations:OPENAIP_TRANSFORMATIONS,warning:OPENAIP_DATA_WARNING,
 airac:'La date d’acquisition et la fraîcheur du cache ne valident pas un cycle AIRAC.',
} as const;
export const OPENAIP_MAP_ATTRIBUTION=`<a href="${OPENAIP_SOURCE_URL}" target="_blank" rel="noopener noreferrer">© OpenAIP</a> · <a href="${OPENAIP_LICENSE_URL}" target="_blank" rel="noopener noreferrer">CC BY-NC 4.0</a>`;
/** Own MapLibre control remains visible even when compact base-map attribution is closed.
 * Native disclosure works offline and on touch/keyboard without fetching its text.
 */
export class AirspaceDataNoticeControl implements IControl {
 private element:HTMLDivElement|null=null;
 private placement:{bottomMarginPx:number;leftMarginPx:number;viewportInsetPx:number};
 constructor(placement:Partial<{bottomMarginPx:number;leftMarginPx:number;viewportInsetPx:number}>={}){this.placement={bottomMarginPx:0,leftMarginPx:10,viewportInsetPx:96,...placement};}
 onAdd(){
  const root=document.createElement('div');root.className='maplibregl-ctrl bc-airspace-data-notice';root.setAttribute('role','note');root.setAttribute('aria-label','OpenAIP : licence et limites des espaces aériens');
  root.style.cssText='box-sizing:border-box;max-width:min(320px,calc(100vw - 96px));padding:6px 8px;border:1px solid #64748b;border-radius:8px;background:#f8fafc;color:#0f172a;font:11px/1.4 system-ui,sans-serif;box-shadow:0 1px 5px #0003;text-align:left;';
  if(this.placement.bottomMarginPx)root.style.marginBottom=`${this.placement.bottomMarginPx}px`;
  root.style.marginLeft=`${this.placement.leftMarginPx}px`;root.style.maxWidth=`min(320px,calc(100vw - ${this.placement.viewportInsetPx}px))`;
  root.innerHTML=`<div>${OPENAIP_MAP_ATTRIBUTION}</div><details><summary style="cursor:pointer;min-height:28px;display:list-item;padding:3px 0;font-weight:600;">Non certifié · complément uniquement</summary><div style="max-height:40dvh;overflow:auto;padding-top:4px;overscroll-behavior:contain;">
<p>${OPENAIP_DATA_WARNING}</p><p>${OPENAIP_DATA_LICENSE.airac}</p><p>${OPENAIP_TRANSFORMATIONS}</p>
<p>Données sources et adaptations de données : CC BY-NC 4.0. Partage et adaptation libres selon la licence, sans restriction supplémentaire. OpenAIP autorise l’intégration à une application payante sans vente exclusive des données. La licence des données ne s’applique pas au code de Balloon Companion.</p>
<p><a href="${OPENAIP_SOURCE_URL}" target="_blank" rel="noopener noreferrer">Conditions de l’éditeur</a> · <a href="${OPENAIP_LICENSE_URL}" target="_blank" rel="noopener noreferrer">Texte CC BY-NC 4.0</a></p>
<p>Exports sources publics : ${['FR','BE','GB','MA'].map(c=>`<a href="https://storage.openaip.net/openaip-system-exports/${c.toLowerCase()}_asp.geojson" target="_blank" rel="noopener noreferrer" style="display:inline-block;min-width:36px;padding:8px 2px;">${c}</a>`).join(' ')}</p>
<p>Cette notice reste lisible hors ligne ; les liens externes nécessitent une connexion.</p></div></details>`;
  // MapLibre's generic control CSS can otherwise make links too faint on satellite.
  for(const a of root.querySelectorAll('a')){a.style.color='#075985';a.style.textDecoration='underline';}
  this.element=root;return root;
 }
 onRemove(){this.element?.remove();this.element=null;}
}
