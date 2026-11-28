# Espaces aériens nationaux — prototype local

Branche : `feature/airspace-national-datasets`. Aucune publication R2.

## Utilisation

`npm run dev` utilise les exports nationaux en développement. Les fichiers restent
hors Git dans `~/Downloads` : `fr_asp.geojson`, `be_asp.geojson`, `gb_asp.geojson`,
`ma_asp.geojson`. Un autre dossier peut être indiqué avec `BC_AIRSPACE_DATA_DIR`.
Aucun fichier n'est copié dans `public/` ni importé par le bundler.

Retour arrière : `NEXT_PUBLIC_AIRSPACE_PROVIDER=api npm run dev` puis recharger
l'application. Le fournisseur API historique et son cache restent disponibles.
Il conserve ses limites d'accès OpenAIP connues ; aucun correctif d'API n'est inclus.
En production, le fournisseur API reste sélectionné et la route locale répond 404,
même si des fichiers sont présents. Le build ne dépend pas des exports locaux.

## Architecture

- `airspaceNationalDataset.ts` : validation structurelle, enveloppes de recherche,
  conversion via `openAipAirspacesToGeoJson`. Identité = `_id`, jamais l'identifiant
  numérique du GeoJSON. Polygones et MultiPolygon complets, sans découpe ni
  reclassement des types source.
- `airspaceNationalLocalServer.ts` et `/api/airspace-national/[resource]` : lecture
  locale uniquement, manifeste et SHA-256 des octets ; conflit 409 si le fichier a
  changé entre manifeste et livraison. Métadonnée `localFileModifiedAt` = date du
  fichier, pas une date AIRAC. Aucun compte utilisateur ou secret requis.
- `airspaceNationalProvider.ts` : requêtes mutualisées par pays/version, timeout,
  validation SHA/taille/nombre d'objets, mémoire bornée à huit versions décodées.
  IndexedDB distinct `balloon-companion-airspace-national` : clé adaptateur/pays/SHA,
  octets bruts, manifeste et versions antérieures conservées. Les octets du cache
  sont revalidés avant décodage. Une indisponibilité IndexedDB n'empêche pas la lecture
  en ligne, mais ne promet pas de fonctionnement hors ligne.
- `useNationalAirspaceCoverage.ts` : fichiers nationaux entiers, y compris tous les
  SIV/FIS sans seuil de zoom d'acquisition ni limite des 24 tuiles. Protection des
  réponses obsolètes et conservation des jeux compatibles pendant les déplacements.
- `useAirspaceCoverage.ts` : sélection immuable du fournisseur. Aucun changement
  dans les composants des cartes, les styles, les filtres ou les interactions.

Les trois cartes qui disposent déjà des espaces (préparation, vol, carnet développé)
sont raccordées par le hook partagé. Le sélecteur de terrain favori n'avait pas cette
couche ; aucune nouvelle couche ni nouvelle interaction ne lui est ajoutée. Le carnet
conserve son comportement actuel, sans nouvelle fiche au toucher.

## Données et précautions

Référence inspectée : FR 1 729, BE 253, GB 1 189, MA 89 ; 3 260 zones, 7,48 Mo bruts.
Les fichiers ne prouvent pas une couverture nationale exhaustive ou une validité AIRAC.
Les enveloppes servent à choisir les fichiers, pas à déclarer un point sans espace.
Les zones dépassant des frontières ne sont pas coupées ni filtrées sur leur centre.
La disponibilité du contexte GPS n'est affirmée qu'au point GPS situé dans une
véritable géométrie chargée ; une emprise rectangulaire vide ne devient pas un
espace libre. Les calculs d'altitude et de détection existants ne sont pas modifiés.

Les limites et fréquences valides gardent leurs valeurs, unités et références.
La correction d'affichage Lille 118.550 → 118.555 reste appliquée et sa valeur brute
reste dans `sourceFrequencies`. Les horaires, accords spéciaux, paramètres transpondeur,
dates et fréquences brutes restent dans `sourceMetadata`, en plus du fichier brut
versionné dans le cache. Aucun statut d'activation n'est inventé à partir des horaires.

Deux fréquences GB (`EGAE`, `PARA`) sont des objets JSON étalés en caractères : les
valeurs 123.625 et 129.900 sont décodées de la source, sans estimation. Leur `primary`
extérieur contredit le contenu encodé ; il reste indéterminé. Elles restent affichées
mais sont exclues de la sélection opérationnelle automatique. Le contenu exact et
les anomalies sont conservés dans `sourceMetadata.rawFrequencies`/`issues`. Pour ces
seuls objets, `sourceFrequencies` n'est pas présenté comme une source brute normalisée ;
les consommateurs historiques ne doivent pas confondre valeur reconstruite et source
inchangée. Aucun générateur PDF n'est modifié.

Disponibilité : disponible, cache périmé (>24 h depuis la vérification locale),
indisponible ou hors emprise. Un cache récent reste utilisable hors ligne et est
identifié comme tel. Une ancienne version après erreur est explicitement périmée.
La fraîcheur du cache ne vaut jamais attestation AIRAC. L'absence de données n'est
jamais décrite comme un espace libre. Une actualisation des fichiers nécessite de
recharger l'application pour récupérer un nouveau manifeste (ou l'expiration du cache).

## Vérifications

Tests ciblés : quatre sources réelles quand elles sont présentes (sinon tests réels
explicitement ignorés), identités, géométries complètes/trous, fréquences ambiguës,
métadonnées, versions, intégrité, absence de fichier, cache périmé, échec d'écriture,
hors ligne, frontières, réponses obsolètes, blocage de publication en production,
non-régressions styles/sélection/fréquences/limites/cache existantes.

Référence française disponible : ancien convertisseur API appliqué au même export.
Les 1 729 sorties normalisées et les entrées de style sont identiques. Le contrôle
Chromium compare les deux rendus à source et caméra identiques : pixels identiques.
Cela ne constitue pas une comparaison avec un ancien cache Safari ou une ancienne
réponse API de production, qui ne sont pas disponibles dans ce chantier.

Contrôles locaux Chromium : Bondues, Lille, Bruxelles, Bristol, Londres, Marrakech ;
106 SIV/FIS français disponibles au zoom national ; superpositions et fiche existante ;
restauration des quatre pays depuis IndexedDB dans une nouvelle instance sans requête
de données ; hors emprise explicite. Le vrai `/flight` local est contrôlé en Standard,
Satellite et largeur 390 px, sans appel OpenAIP. Captures hors Git dans
`/tmp/bc-airspace-national-browser/`.

Limites : pas de validation Safari/iPhone physique pour ce lot ; validité topologique
complète et confrontation réglementaire AIP non couvertes. Le problème de périmètre
local du suivi de vol, déjà présent sur main, reste hors périmètre et n'est pas corrigé.
Les droits de diffusion doivent être clarifiés avant toute étape R2 ou activation en
production ; les exports restent des fichiers locaux et des caches navigateur locaux.
