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
