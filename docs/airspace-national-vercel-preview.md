# Preview Vercel — espaces aériens nationaux R2

Préparation locale de `feature/airspace-national-datasets`, sans connexion au compte
Vercel, commit, push, merge, déploiement ou modification du bucket. **Aucune URL Preview
réelle n'existe encore dans ce lot.** Le serveur Safari sur localhost:3000 est conservé.

## Correctifs nécessaires et garanties

Le code antérieur réservait le fournisseur national à NODE_ENV=development ; une
Preview Vercel est pourtant un build de production. Le choix est désormais explicite :

| Environnement | Fournisseur |
|---|---|
| Vercel Production | API existante, même si le flag public vaut r2 |
| Vercel Preview | R2 national uniquement, jamais exports locaux/API en repli |
| Développement local | Choix actuel conservé : local, API explicite, R2 explicite |

Le marqueur public `NEXT_PUBLIC_BC_VERCEL_ENV` est **dérivé par next.config de VERCEL_ENV**,
jamais à configurer à la main. Le build Preview refuse un mode/base R2 manquant ou une
URL non HTTPS. Un build explicitement R2 mais sans environnement de plateforme connu
est refusé plutôt que basculer silencieusement vers l'API.

## CORS et HTTPS sans modification R2

L'origine exacte de la future Preview est inconnue. Un HEAD public avec une origine
Preview de test a répondu HTTP 200 **sans CORS autorisé** ; le CORS direct n'est donc
pas considéré comme prêt pour une URL arbitraire `vercel.app`.

La Preview utilise `/api/airspace-r2/airspaces/...`, relais de lecture sur sa propre
origine HTTPS vers la même version R2 publique réelle. Pas de nouvelle source de données,
de faux jeu, de découpage ou de normalisation supplémentaire. Les SHA/taille du manifeste
et des pays restent vérifiés par le lecteur national existant. Pas de repli Downloads.

Le relais :

- n'existe qu'avec VERCEL_ENV=preview ; répond 404 en Production et en local normal ;
- n'accepte que active.json et les artefacts autorisés FR/BE/GB/MA d'une version SHA ;
- refuse les autres préfixes (THT/obstacles compris), les traversées, paramètres d'URL
  et redirections ; la cible HTTPS est fixée par la configuration, pas par l'utilisateur ;
- n'utilise aucun compte, clé S3, SDK AWS ou bucket privé ; il lit des données déjà publiques ;
- ne transmet ni Cookie ni Authorization vers R2 et ne renvoie aucun Set-Cookie amont ;
- laisse passer les validateurs ETag, 304, MIME et cache immutable/no-store appropriés ;
- transmet les octets décompressés par Fetch en retirant les en-têtes gzip/longueur amont,
  afin d'éviter une double décompression ; le client vérifie le SHA des vrais octets bruts ;
- conserve les erreurs 404/410, transforme les autres échecs en erreur explicite, jamais
  en pays vide ; timeout 12 s et tailles limitées.

Cette architecture ne change pas la politique CORS globale : elle fournit une lecture
same-origin des objets R2 publics sous licence. La future Preview utilise son HTTPS
Vercel ; R2 reste HTTPS. Aucun contenu HTTP mixte. La vérification du certificat et des
réponses de l'URL réelle restera à faire après déploiement autorisé.

Seuls les espaces sont relayés. Les autres couches, dont THT, restent inchangées ;
leur CORS direct sur une nouvelle origine Preview n'est pas déclaré validé par ce lot.
La production et les accès déjà autorisés ne sont pas modifiés.

## Variables à saisir dans Vercel

Projet existant → Settings → Environment Variables. Ajouter **Preview seulement**, avec
la branche `feature/airspace-national-datasets` si le sélecteur de branche est proposé.
Ne pas cocher Production ni modifier ses valeurs.

| Variable publique | Valeur |
|---|---|
| NEXT_PUBLIC_AIRSPACE_PROVIDER | r2 |
| NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL | https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev |

Aucune autre variable R2 n'est nécessaire au déploiement. Ne pas importer
`.env.r2.airspaces.local`, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY ou un
endpoint S3 dans Vercel pour ce lecteur. Le publisher reste un outil de terminal séparé.
Conserver les variables Preview déjà nécessaires à BC : notamment la clé publique
MapTiler pour Satellite et les variables publiques Supabase existantes. Ne pas changer
le backend, les droits RLS, les clés serveur ni la configuration Production.

Vérifier que l'accès aux **System Environment Variables** est déjà activé dans le
projet afin que VERCEL_ENV soit fourni au build ET au runtime. Ne pas créer cette
variable manuellement. Si cette option est désactivée, arrêter et signaler ce prérequis
avant de changer un réglage de projet partagé. Ne pas forcer NODE_ENV=development.
Le Build Command doit rester `npm run build`, qui génère aussi le shell hors ligne.
Une modification de variable NEXT_PUBLIC impose un nouveau build, pas un simple refresh.

## Identifiants locaux et upload CLI

Constaté : `.env.r2.airspaces.local` et `.env.local` ignorés par Git et non suivis ;
seul `.env.example` est suivi. Aucun de ces fichiers n'a été modifié.

`.vercelignore` exclut explicitement les .env, *.env, dossiers privés de tooling,
secrets temporaires Supabase, caches de build et PDF de référence à la racine.
Les PDF applicatifs dans public/ restent inclus. Les exports nationaux et preuves
volumineuses restent hors dépôt. Les shells offline générés sont reconstruits sur
Vercel, pas envoyés depuis un ancien build local.

Le build Preview local a été lancé sans variables privées R2 dans son processus.
L'analyse de **128 fichiers client/shell** n'a retrouvé aucune valeur réelle
R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY ou R2_ACCOUNT_ID. Seuls le mode, l'URL publique
et le marqueur d'environnement sont embarqués par cette intégration.

## Terminal — à exécuter seulement après validation

Aucune des commandes Vercel ci-dessous n'a été exécutée par l'agent.

```sh
cd /Users/aurelienboitte/balloon-companion
git branch --show-current
git status --short
git check-ignore .env.r2.airspaces.local .env.local
```

La branche doit être `feature/airspace-national-datasets`. Ne pas faire de commit/push
pour cette procédure : le déploiement CLI enverra l'état local préparé, dont les nouveaux
fichiers. Vérifier qu'aucun autre chantier ne s'est ajouté au working tree.

```sh
npx vercel login
npx vercel link
```

Choisir la bonne équipe puis **le projet BC existant**. Ne pas créer de projet, ne pas
modifier la Production Branch (`main`), ne pas accepter une réécriture de .env.local
si un téléchargement d'environnement est proposé. Le lien local .vercel/ reste ignoré.

Le dépôt est lié à GitHub. Le SHA Git affiché restera celui du dernier commit : il
ne décrit pas à lui seul les modifications non commitées envoyées par cette procédure.
Une fois les deux variables Preview enregistrées :

```sh
npx vercel deploy --environment=preview \
  --meta githubDeployment=1 \
  --meta githubCommitRef=feature/airspace-national-datasets
```

Ne pas utiliser --prod, --temporary, --prebuilt, promote ou rollback de production.
Ne pas lancer la CLI avec le fichier de secrets R2 chargé. Vérifier dans le résumé
l'équipe/projet existants, le scope **Preview**, la branche et l'URL HTTPS retournée.
Si le scope ou le projet sont incorrects, arrêter. La commande est volontairement
explicite : la première publication d'un nouveau projet peut cibler Production,
d'où l'obligation de lier le projet existant.

## Protection Vercel et PWA : point important

Le service worker actuel récupère ses artefacts avec `credentials: omit` et vérifie
leurs SHA. Une Preview entièrement derrière Vercel Authentication peut donc être
consultable après login, mais **ne pas pouvoir installer le cache PWA** : la page de
connexion n'est pas le shell attendu. Un simple lien partageable/cookie ne prouve
pas que les téléchargements du worker sans cookies fonctionnent.

Pour un vrai essai hors ligne, après déploiement et validation de l'exposition choisie :
Settings → Deployment Protection → Deployment Protection Exceptions → ajouter **uniquement
le domaine de cette Preview**, pas le domaine de production ni un wildcard. Ce choix
rend cette Preview publiquement accessible ; garder le reste du projet protégé.
Aucune exception n'est créée par ce lot. Si vous souhaitez conserver une Preview
protégée sans exception, signaler le blocage PWA plutôt que contourner la protection.
Les sources officielles indiquent que les exceptions ciblées sont disponibles sur tous
les plans depuis septembre 2026 ; les libellés du dashboard peuvent varier.

Après autorisation du déploiement, copier son URL sans chemin dans une variable locale :

```sh
AIRSPACE_PREVIEW_URL='https://URL-PREVIEW-RETOURNEE-PAR-VERCEL'
curl --silent --show-error --max-time 20 --head "$AIRSPACE_PREVIEW_URL/flight-sw.js"
curl --silent --show-error --max-time 20 "$AIRSPACE_PREVIEW_URL/api/airspace-r2/airspaces/active.json"
```

Attendre HTTP 200 et un vrai JavaScript/JSON, pas une redirection ou page d'authentification.
Le pointeur doit référencer la version publiée
`5e6a0a052a4ab4ddd7a92ffa3c8b964953b566f02e8151b7027769b03ffcade2`.
La route d'exports Mac `/api/airspace-national/manifest` doit rester 404 en Preview.
Le réseau du navigateur ne doit montrer ni cette route ni l'API OpenAIP pour les espaces.

## Vérifications iPhone physique

1. Ouvrir l'URL HTTPS Preview dans Safari normal, hors navigation privée. Utiliser un
   profil invité ou un compte de test, pas modifier de vrais vols pour tester le rendu.
2. Préparation/Vol : Bondues/Lille, Bruxelles, Londres/Bristol, Marrakech. Activer Espaces,
   tester SIV à faible zoom, superpositions, clics, Standard/Satellite et avertissements.
3. Partager → Sur l'écran d'accueil. Ouvrir ensuite **l'application installée** en ligne.
   Ne pas supposer que son stockage est déjà celui de l'onglet Safari.
4. Visiter les pays souhaités pour remplir IndexedDB ; attendre le statut hors ligne prêt.
   Un pays jamais acquis reste explicitement indisponible hors ligne. Le stockage peut
   être évincé par iOS ; aucune garantie de conservation permanente n'est donnée.
5. Fermer/réouvrir la PWA en mode avion, puis /flight. Si demandé, cliquer **Continuer en
   mode invité** : c'est le contrôle d'accès existant, pas une perte du cache des espaces.
   Le départ depuis / doit rejoindre /flight offline grâce au worker.
6. Vérifier les mêmes pays, les fiches et les mentions de licence. Les fonds de carte
   et autres couches ont leurs propres limites de cache ; ne pas conclure à une carte
   complète hors ligne sur la seule présence des espaces.
7. Garder la même origine Preview : une nouvelle URL a ses propres IndexedDB/service worker.

Les routes /flight et /flight/complete disposent du shell précaché. Le périmètre racine
du worker ne signifie pas que /map, /prepare et toutes les pages disposent d'un shell
hors ligne. Ne pas effacer les données Safari/PWA pour essayer de résoudre une erreur :
cela supprimerait les préparations et caches locaux de cette origine.

## Tests locaux réellement effectués

- Build Preview de production simulé, avec fournisseur R2 réel et aucun identifiant R2.
- Relais sur localhost:3101 (origine non autorisée en accès R2 direct) : quatre pays,
  SHA, rendu, 106 SIV/FIS et zooms 0/3, fiches ; pas de repli API/exports.
- Service worker actif scope /, cache IndexedDB des quatre pays après rechargement
  offline de /flight et réactivation explicite du mode invité.
- Arrêt du seul serveur simulateur, puis ouverture / hors ligne : redirection vers
  /flight et affichage de la carte depuis le shell local. Aucun changement du worker.
  Le serveur Safari demandé sur localhost:3000 reste lancé.
- Protection de la Production et du relais vérifiée par tests ; build Production
  classique vérifié séparément, sans activer R2 en production.
- Contrôles Git/CLI d'exclusion des secrets, et inspection des sorties client.

**Résultats finaux : 169 tests ciblés réussis, zéro échec/ignoré ; TypeScript, builds
Preview et Production, et git diff --check réussis.** Les secrets sont ignorés et non
suivis ; aucune valeur privée R2 retrouvée dans les 128 sorties client inspectées.
Aucun test iPhone physique ni déploiement Vercel réel n'est revendiqué.

## Fichiers de ce lot

Sélection : app/lib/airspaceDeployment.ts, hooks espaces et next.config.ts.
Transport : app/lib/airspaceNationalRemote.ts, nouvelle route de relais Preview.
Sécurité upload : .vercelignore. Tests ciblés associés. Aucun moteur, style de zone,
calcul, PDF, THT, obstacle, donnée R2, Supabase ou cloud sync modifié.

## Références officielles

- Variables Preview et système : https://vercel.com/docs/environment-variables
  et https://vercel.com/docs/environment-variables/system-environment-variables
- CLI, environnement explicite et métadonnées de branche : https://vercel.com/docs/cli/deploy
- Exclusion des fichiers : https://vercel.com/docs/deployments/vercel-ignore
- Exceptions ciblées : https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/deployment-protection-exceptions
- Évolution de disponibilité septembre 2026 : https://vercel.com/changelog/protect-production-deployments-for-free-on-every-plan
- R2/CORS : https://developers.cloudflare.com/r2/buckets/cors/
