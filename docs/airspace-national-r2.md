# Espaces aériens nationaux : infrastructure R2 préparée, inactive

> Suite du chantier : [première publication réelle réussie, contrôles et rollback](airspace-national-first-publication.md).
> La CLI permet désormais une publication explicite avec preuves et contrôles ;
> la première publication réelle a réussi ; son pointeur est actif, sans bascule de production.


> Mise à jour : acquisition publique réelle et conditions OpenAIP vérifiées dans
> [le rapport de conformité](airspace-openaip-compliance-acquisition.md).
> Les mentions ci-dessous sur les dates inconnues et les droits à confirmer décrivent
> le dry-run initial ; le nouveau parcours conserve des preuves HTTP par pays.

Aucune publication, connexion authentifiée, modification CORS ou activation de carte
n'est effectuée par ce lot. Les droits OpenAIP restent à confirmer. Les scripts THT et
obstacles sont seulement importés pour les primitives S3 éprouvées, jamais modifiés.

## Contrat et atomicité

Préfixe indépendant, à la racine du bucket choisi :

```text
airspaces/versions/<version>/FR.geojson.gz
airspaces/versions/<version>/BE.geojson.gz
airspaces/versions/<version>/GB.geojson.gz
airspaces/versions/<version>/MA.geojson.gz
airspaces/versions/<version>/manifest.json
airspaces/active.json
```

Une version contient cinq objets immuables : quatre fichiers nationaux complets et
un manifeste. Le pointeur actif constitue le sixième objet lors de la première
publication. Aucun découpage, changement de géométrie, filtrage ou correction de
rendu supplémentaire n'est appliqué. Les octets décompressés sont ceux des exports.

Le manifeste contient SHA-256 des octets bruts et gzip, tailles brute/compressée,
nombre de zones, emprises, pays, version de l'adaptateur, provenance OpenAIP,
dates source et fichier, date d'acquisition et statut AIRAC explicitement non attesté.
`acquiredAt=null` signifie inconnu ; le mtime du fichier ne devient jamais une date
d'acquisition. Une date renseignée est une déclaration opérateur, pas une preuve du
cycle AIRAC. `createdAt` est uniquement la date de construction de la publication.
Les versions identifient également les métadonnées : figer les artefacts avant reprise.

Le script valide les quatre sources via l'adaptateur existant, les identifiants, les
comptages, les géométries et toutes les empreintes. Publication préparée :

1. Lire le pointeur actif et conserver son ETag.
2. Écrire les quatre objets immuables avec `If-None-Match: *`. Si présents, contrôler
   leur intégrité et leurs métadonnées ; aucun écrasement, même en cas d'erreur.
3. Relire tous les objets et contrôler leurs URL publiques, décodage gzip et CORS.
4. Publier le manifeste de version en dernier, puis le contrôler par URL publique.
5. Basculer `active.json` avec `If-Match` sur l'ETag précédent, ou `If-None-Match: *`
   pour la première publication. Ce seul PUT conditionnel constitue l'activation.
6. Vérifier le pointeur enregistré et son accès public. Une erreur de vérification
   après ce PUT doit être signalée comme telle : ne pas supposer que rien n'a changé.

Une interruption laisse des objets inactifs et conserve l'ancien pointeur. La reprise
réutilise les **mêmes artefacts figés**, sans les reconstruire. Deux opérateurs concurrents
ne peuvent pas remplacer silencieusement le pointeur de l'autre. Les anciennes versions
ne sont jamais supprimées. `previous` conserve la précédente référence SHA pour rollback ;
le rollback revalide données, métadonnées et accès public avant son propre PUT conditionnel.
Un rollback invalide ou incomplet laisse la version active intacte.

## Préparation locale exacte, sans réseau ni identifiants

```sh
mkdir -p /tmp/bc-airspaces-r2-staging
node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  scripts/publish-airspaces-r2.mjs --dry-run \
  --source "$HOME/Downloads" --output /tmp/bc-airspaces-r2-staging
```

L'option facultative `--acquired-at 2026-…Z` exige un horodatage UTC ISO complet réellement
justifiable pour les quatre acquisitions. Ne pas inventer de date pour franchir le contrôle.
Si elles diffèrent, préparer une évolution vers un registre d'acquisition par pays avant
publication. Les sorties et sources doivent être hors dépôt. Les fichiers de sortie existants
ne sont pas remplacés. Sans `--output`, le dry-run ne crée que son résumé sur stdout.

`readAirspacePlan(<dossier de version>)` recharge et revalide les cinq artefacts figés.
`publishAirspacePlan` et `rollbackAirspaces` sont des fonctions séparées, testées avec
un stockage simulé. La CLI **refuse `--publish`** tant que le lot droits n'est pas validé.
Aucun cron, workflow CI, migration ou variable d'activation n'est ajouté.

## Futurs prérequis R2 — aucune valeur secrète côté client

Le futur opérateur utilisera exclusivement des variables serveur/terminal :

- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, éventuellement `R2_ENDPOINT` ;
- `R2_BUCKET_AIRSPACES`, `R2_AIRSPACES_PUBLIC_BASE_URL`, `R2_AIRSPACES_CORS_ORIGINS`.

`readAirspaceR2Config` réutilise les validations endpoint/bucket/identifiants des scripts
existants, refuse le bucket privé des traces et fixe le préfixe `airspaces`. Il ne reprend
pas implicitement le bucket ou les origines THT. `createAirspaceR2Store` utilise le SDK S3
avec les paramètres de signature/checksum R2 existants. Aucun objet client ou secret n'est
journalisé. Les clés ne sont pas nécessaires au dry-run.

Permissions futures : lecture et écriture d'objets dans le bucket dédié choisi, et prise
en charge des PUT conditionnels. Aucune permission de modification CORS n'est utilisée.
Un partage de bucket éventuel exige une vérification de son isolation opérationnelle.

Métadonnées exigées :

| Objet | Content-Type | Content-Encoding | Cache-Control |
|---|---|---|---|
| GeoJSON gzip | application/geo+json | gzip | public, max-age=31536000, immutable |
| Manifeste versionné | application/json | absent | public, max-age=31536000, immutable |
| Pointeur actif | application/json | absent | no-store |

Le vérificateur public teste chaque origine configurée, GET et précontrôle OPTIONS,
`Access-Control-Allow-Origin`, GET autorisé et `If-None-Match` autorisé. Exposer `ETag`
permet les GET conditionnels depuis le navigateur. Ne pas modifier un CORS partagé THT
sans examen indépendant ; un échec bloque l'activation, il n'est jamais ignoré.
Les URL doivent être HTTPS et sans identifiants, redirections ou paramètres cachés.

## Fournisseur distant et hors ligne

`createRemoteNationalProvider` est une **fabrique non raccordée aux cartes**. Aucun choix
de fournisseur ni rendu existant ne change dans ce lot. Après autorisation future :

```ts
const provider = createRemoteNationalProvider({publicBase: 'https://<domaine-public>'});
// Même interface provider.load(bounds, online), même IndexedDbNationalCache.
```

Le fournisseur vérifie le pointeur, puis l'empreinte SHA/taille du manifeste immuable,
son schéma, adaptateur, version, quatre pays et chemins autorisés. Les acquisitions des
pays réutilisent les SHA des exports du cache IndexedDB national existant. Le navigateur
décompresse HTTP gzip : le runtime contrôle le SHA des octets décompressés ; le SHA gzip
est vérifié par la publication et la lecture S3, pas prétendument sur des octets wire
inaccessibles au JavaScript du navigateur.

Une vérification au plus toutes les 24 h par instance utilise l'ETag du pointeur ; `304`
évite le manifeste. Si l'ETag n'est pas exposé, le petit pointeur est relu et sa référence
SHA évite quand même les gros téléchargements. Une version de pays déjà en cache ne se
retélécharge pas, y compris après rollback ou changement de métadonnées de publication.
Le premier contrôle après rechargement relit le petit pointeur : aucun ETag persistant
supplémentaire n'est nécessaire. Les quatre fichiers ne sont chargés que si leurs emprises
intersectent le viewport, comme pour le fournisseur national local.

Le cache IndexedDB persistant et les derniers jeux validés restent utilisables hors ligne.
Une erreur d'intégrité, HTTP ou réseau ne remplace pas une version valide ; un repli ancien
est explicitement périmé. Une absence de cache reste indisponible. Le statut de fraîcheur
mesure la vérification locale du manifeste, **jamais la validité AIRAC**. Ni la date
source ni la date d'acquisition ne certifient une exhaustivité ou une validité opérationnelle.
Les avertissements de non-exhaustivité et les métadonnées source restent ceux du fournisseur
national ; aucune absence de données ne vaut espace libre. Pas de garantie si IndexedDB
est effacé, évincé ou interdit par le navigateur ; pas de nouvelle promesse de chargement
de l'application elle-même hors ligne.

## Actualisation automatisée préparée, désactivée

`NATIONAL_REFRESH_DEFAULT.enabled=false`. `refreshAirspaces()` retourne `DISABLED`
sans appeler aucun handler. Après autorisation explicite, des handlers d'acquisition
licite et de préparation peuvent produire un plan soumis à revue : le résultat reste
`AWAITING_MANUAL_PUBLICATION`. Cette fonction ne publie jamais et ne suppose ni endpoint
d'export automatisable, ni droit de scraping, ni cycle AIRAC. Pas de scheduler actif.

## Résultats locaux et limites

Dry-run des exports réellement présents dans Downloads :

| Pays | Zones | Octets source | Octets gzip |
|---|---:|---:|---:|
| FR | 1 729 | 3 883 444 | 431 141 |
| BE | 253 | 692 345 | 102 209 |
| GB | 1 189 | 2 648 589 | 296 523 |
| MA | 89 | 255 398 | 42 652 |

3 260 zones ; environ **875 ko** pour les quatre gzip et leur manifeste, contre 7,48 Mo
bruts. Cinq objets par version, plus le pointeur actif ; aucun objet R2 réellement écrit.
Les artefacts de contrôle sont dans `/tmp/bc-airspaces-r2-staging/airspaces/versions/`.
L'acquisition exacte et les droits restent inconnus : ils bloquent une publication réelle.

Tests : contrats et versions, gzip et SHA, inventaire complet, interruption/reprise,
refus d'écrasement, CORS, concurrence, rollback, source réelle quatre pays, `304`, cache
sans téléchargement national supplémentaire, hors ligne et hors couverture. Les tests
réels sont explicitement ignorés si les fichiers locaux manquent. Tests du rendu existant
rejoués sans changement de style, filtre, géométrie ou fiche. Aucun test authentifié R2
ni Safari physique n'est revendiqué ; aucune intégration de carte distante n'est activée.
