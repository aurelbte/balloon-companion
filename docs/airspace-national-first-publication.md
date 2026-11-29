# Espaces aériens nationaux — première publication R2 réussie

## Résultat réel

Publication et activation effectuées sur la branche `feature/airspace-national-datasets`.
Aucun commit, push, merge ou déploiement Vercel. Aucune variable de production ni
configuration globale de bucket modifiée. Actualisation quotidienne toujours désactivée.

- Version active : `5e6a0a052a4ab4ddd7a92ffa3c8b964953b566f02e8151b7027769b03ffcade2`.
- Manifeste SHA-256 : `a0e29521b262cf0c3e3c099f06a12dd71e02716fea698744411b8fb69e6f4888` ; 5192 octets.
- **3260 zones**, six objets immuables : quatre GeoJSON gzip, `NOTICE.txt`, manifeste.
- Un pointeur actif supplémentaire : **sept objets** sous le seul préfixe `airspaces/`.
- Poids : **880024 octets** immuables + 207 octets de pointeur,
  soit **880231 octets** stockés pour cette première publication.
- Fin de commande de publication contrôlée : `2026-11-29T08:59:07.380Z`.
  Cet horodatage est la fin réelle enregistrée localement, pas une heure AIRAC ou
  une prétendue heure exacte du PUT d'activation.

Accès public, sans clé ni paiement BC :

- [Pointeur actif](https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev/airspaces/active.json)
- [Manifeste immuable](https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev/airspaces/versions/5e6a0a052a4ab4ddd7a92ffa3c8b964953b566f02e8151b7027769b03ffcade2/manifest.json)
- [Notice de licence et transformations](https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev/airspaces/versions/5e6a0a052a4ab4ddd7a92ffa3c8b964953b566f02e8151b7027769b03ffcade2/NOTICE.txt)

La permission spécifique OpenAIP pour les applications payantes sans vente exclusive,
la licence CC BY-NC 4.0, le libre partage, les transformations et les avertissements
sont conservés. La notice s'applique aux données, jamais au code source BC.
Les preuves officielles locales et leurs SHA corps/en-têtes ont été vérifiés avant
publication : [conditions](airspace-openaip-compliance-acquisition.md),
[index des preuves](licenses/openaip-evidence.json).
Empreinte de l'index de revue : `f2203b87dccb2fd850af80452908932d6ca64bce18b89cce1b6cb1d8066379a9`.

## Jeux publiés et acquisitions

| Pays | Zones | Source (octets) | Gzip (octets) | Acquisition réelle des octets UTC |
|---|---:|---:|---:|---|
| FR | 1729 | 3883444 | 431141 | 2026-11-28T16:56:04.274Z |
| BE | 253 | 692345 | 102212 | 2026-11-29T08:20:18.603Z |
| GB | 1189 | 2648589 | 296524 | 2026-11-29T08:20:19.101Z |
| MA | 89 | 255398 | 42659 | 2026-11-29T08:20:19.409Z |

La date d'acquisition France est conservée après le 304. Les dates de contrôle,
les Last-Modified du serveur et les dates d'acquisition ne sont pas confondus.
**Aucun cycle AIRAC n'est attesté.** Données non certifiées, complémentaires,
interdites comme source principale de navigation ou de préparation du vol ;
vérification des sources officielles indispensable. Pas d'exhaustivité garantie.

Les six artefacts gelés restent hors Git :

```text
~/BalloonCompanion-Data/openaip-national/releases/5e6a0a052a4ab4ddd7a92ffa3c8b964953b566f02e8151b7027769b03ffcade2/
```

## Accès et contrôles de publication

Le fichier fourni `.env.r2.airspaces.local` est ignoré par Git et n'a pas été modifié.
Aucune valeur secrète affichée ou intégrée au client. Aucun nouveau bucket/identifiant.
Le précontrôle réel a confirmé les identifiants, zéro objet cible existant et aucun
pointeur. `writeAccessVerified:null` était normal pour ce check sans PUT ; les
écritures et relectures réussies ont ensuite réellement confirmé l'accès en écriture.

GetBucketCors n'a pas attesté la politique du bucket (`bucketCorsVerified:false`).
La vérification a donc été faite obligatoirement sur les URL publiques, pour chaque
origine configurée. Aucun droit d'administration ajouté et aucun CORS modifié.

Ordre effectif :

1. Dry-run et validation locale intégrale des sources, dates, licence, gzip et SHA.
2. Précontrôle authentifié, collisions, absence de pointeur existant.
3. Écriture conditionnelle des quatre gzip et de la notice, puis relecture S3 complète.
4. Contrôles publics HTTP 200, types, encodages, tailles, SHA décodés et CORS GET/OPTIONS.
5. Publication du manifeste immuable en dernier ; mêmes contrôles S3 et publics.
6. Activation atomique `If-None-Match:*`, puis relecture S3 et publique du pointeur.
7. Contrôle indépendant des six objets et de la référence active après publication.

Les contrôles ont tous réussi avant activation. Les empreintes portent sur les octets
stockés gzip ET sur les octets décompressés. La notice UTF-8 est publiquement accessible.
Aucun objet hors `airspaces/` n'a été écrit. Les objets immuables n'ont pas été écrasés.

| Objet | Content-Type vérifié | Content-Encoding | Cache-Control |
|---|---|---|---|
| Pays `.geojson.gz` | application/geo+json | gzip | public, max-age=31536000, immutable |
| Manifeste | application/json | absent | public, max-age=31536000, immutable |
| NOTICE.txt | text/plain; charset=utf-8 | absent | public, max-age=31536000, immutable |
| Pointeur | application/json | absent | no-store |

## Tests réels du fournisseur distant

BC a été démarré uniquement en développement sur **http://localhost:3000**, origine
déjà autorisée par le bucket. Le port 3000 était libre ; le serveur de contrôle a
été arrêté après les tests. Les origines localhost:3105 et 127.0.0.1:3105 ne sont
pas autorisées ; elles n'ont pas été utilisées pour contourner le CORS.

Mode `NEXT_PUBLIC_AIRSPACE_PROVIDER=r2`, URL publique issue de la configuration,
`BC_AIRSPACE_DATA_DIR=/tmp/bc-absent-airspace-exports-r2-test` (dossier absent).
Aucune dépendance aux exports téléchargés sur le Mac et aucun changement de production.

Contrôles Chromium réels :

- Lecteur national et renderer MapLibre du dépôt : FR 1 729, BE 253, GB 1 189, MA 89,
  directement depuis les URL R2, avec le CORS du navigateur normalement appliqué.
- Bondues, Lille, Bruxelles, Bristol, Londres, Marrakech : zones rendues.
- 106 SIV/FIS français dans la source nationale complète ; tracés affichés aux zooms
  **0 et 3**, sans plafond des 24 tuiles proches.
- Rendu français identique pixel par pixel à l'ancien convertisseur appliqué aux mêmes
  octets R2. Ce n'est pas une comparaison à une ancienne réponse API de production.
- Sélection de zones et ouverture du composant de fiche existant dans le banc de rendu.
- Vrai écran BC `/flight` : fonds Standard et Satellite, largeur iPhone 390 px,
  cinq réponses R2 200 (pointeur, manifeste, trois pays du viewport), **zéro appel
  API OpenAIP et zéro appel `/api/airspace-national`**.
- Clic réel dans BC ouvrant **SIV LILLE 1**, limites et fréquence affichées.
- Nouvelle instance de lecteur dans le navigateur, mémoire vide et réseau de données
  interdit : les quatre pays sont restaurés depuis **IndexedDB**.
- Hors emprise explicite ; jamais d'affirmation d'espace libre faute de données.
- Réseau coupé dans le vrai écran Vol : attribution, licence et avertissements
  restent lisibles et cliquables. Les sites tiers restent naturellement inaccessibles
  hors ligne ; la notice ne promet pas leur téléchargement.

Le banc six secteurs charge le vrai code lecteur/style/fiches sur l'origine locale
et les vraies données R2 ; le contrôle `/flight` valide séparément l'intégration BC.
Aucune sécurité CORS désactivée et aucun proxy de données R2 ajouté.
Les composants des autres cartes restent raccordés au même hook, avec leurs tests ciblés.

Limites honnêtes : pas de test Safari/iPhone physique dans ce lot, ni garantie d'un
premier chargement de Next en développement entièrement hors ligne. Le test de
restauration porte sur les **données persistées**, pas une certification de la navigation.
Le problème de suivi invité « Scope local indisponible », déjà présent, reste hors
périmètre ; aucun vol enregistré n'a été modifié ou utilisé pour ces contrôles.

ETag n'est pas exposé au JavaScript par la réponse publique actuelle. Le fournisseur
relit donc le petit pointeur lors d'une revérification, compare sa référence SHA et
évite quand même les téléchargements de manifeste/pays inchangés. Ce n'est pas un
blocage ; aucun changement global d'ExposeHeaders n'a été fait.

## Non-régression THT

Le filtre existant s'appelle **Lignes haute tension**. Testé dans le vrai écran Vol :
6 tuiles R2 HTTP 200, données présentes (246 fiches/tuiles, pas un nombre de lignes
physiques uniques), rendu rouge à contour sombre inchangé, conservé réseau coupé.
Zéro appel au proxy électrique/Overpass pendant ce contrôle. Les cinq réponses R2
espaces restent valides en parallèle. Aucun changement du code, des données publiées, des règles de cache ou du filtre
THT ; le profil invité isolé a rempli normalement son propre cache. Seuls des GET
ont été faits sur les URL THT pour le contrôle visuel.

Captures et journaux hors Git : `/tmp/bc-airspaces-r2-browser/`.

## Commandes de contrôle et reprise

Depuis la racine, avec le fichier local ignoré :

```sh
node --env-file=.env.r2.airspaces.local --experimental-strip-types \
  --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/publish-airspaces-r2.mjs \
  --version-dir "$HOME/BalloonCompanion-Data/openaip-national/releases/5e6a0a052a4ab4ddd7a92ffa3c8b964953b566f02e8151b7027769b03ffcade2" \
  --check
```

La commande de publication utilisée remplace `--check` par `--publish --license-reviewed`.
Une reprise revalide tout, refuse les écrasements et n'écrit pas de nouvelle version
si les quatre contenus sont inchangés. Ne pas reconstruire les artefacts gelés pour
reprendre une publication. Le check sans écriture conserve intentionnellement
`writeAccessVerified:null`, même après une publication réussie.

Pour redémarrer le contrôle local sans exporter de secret ni modifier de fichier :

```sh
node --env-file=.env.r2.airspaces.local --experimental-strip-types \
  --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --input-type=module -e '
import {spawn} from "node:child_process";
import {readAirspaceR2Config} from "./scripts/publish-airspaces-r2.mjs";
const config=readAirspaceR2Config();
const child=spawn("npm",["run","dev","--","--hostname","localhost","--port","3000"],{
  stdio:"inherit",
  env:{...process.env,NEXT_PUBLIC_AIRSPACE_PROVIDER:"r2",
    NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL:config.publicBase,
    BC_AIRSPACE_DATA_DIR:"/tmp/bc-absent-airspace-exports-r2-test"}
});
process.on("SIGINT",()=>child.kill("SIGINT"));
child.on("exit",code=>process.exit(code??0));'
```

Le port doit être libre. Aucun ordonnanceur n'est lancé : l'acquisition/publication
quotidienne reste désactivée. La vérification en lecture du pointeur par le runtime
lors de l'utilisation ne constitue pas une acquisition quotidienne OpenAIP.

## Retour arrière

`previous` est **null** : c'est la première version et il n'existe pas de précédente
version R2 à restaurer. Le retour local est de relancer BC avec
`NEXT_PUBLIC_AIRSPACE_PROVIDER=api`, ou de retirer le mode R2 pour revenir au fournisseur
national local. Cela ne supprime ni ne modifie les objets R2. La production n'a pas
été basculée vers ce fournisseur dans ce lot.

Après une seconde publication validée, la procédure conditionnelle est :

```sh
node --env-file=.env.r2.airspaces.local --experimental-strip-types \
  --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/publish-airspaces-r2.mjs \
  --rollback --license-reviewed
```

Elle revalide la version précédente et ses réponses publiques avant bascule conditionnelle.
Ne pas exécuter cette commande aujourd'hui en prétendant restaurer une version inexistante.
Ne pas supprimer le pointeur ou écraser un manifeste immuable pour contourner les contrôles.

## Validation finale et fichiers

Publication et tests réels terminés sans changement de code fonctionnel dans cette reprise.
Rapport de première publication mis à jour ; documents précédents référencent ce verdict.
Les modifications de publisher/contrat/hook et leurs tests étaient déjà préparées dans
le lot précédent, conservées sans commit. Les PDF non suivis restent inchangés.

**141 tests ciblés réussis, zéro échec/ignoré**, TypeScript, build de production et
`git diff --check` réussis. Le serveur de test local est arrêté et le port est libéré.
Aucune modification THT, PDF, Supabase ou Cloud Sync. Les valeurs privées du fichier
`.env.r2.airspaces.local` ne sont ni dans ce rapport ni dans Git.
