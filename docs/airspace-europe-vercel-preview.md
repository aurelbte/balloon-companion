# Catalogue OpenAIP européen — préparation R2 et Preview

## Source et attribution

OpenAIP a confirmé par écrit à Balloon Companion la compatibilité de son usage, y compris dans une application commerciale, et a encouragé l'architecture de stockage et de cache présentée. La correspondance reste privée. Les données gardent l'attribution OpenAIP, le lien CC BY-NC 4.0 et les conditions de partage. L'accord porte sur l'usage décrit à OpenAIP et ne change pas la licence des données redistribuées.

Le catalogue candidat est `c9560df06e1a6a925faeba38a910a3e452273d1b1d6021bd36f50684e4bb6c9d`. Il a été reconstruit à l'identique à partir des exports et de l'audit conservés dans `~/BalloonCompanion-Data/airspace-europe/`. Les exports du 29 novembre 2026 couvrent 47 pays ou territoires disponibles, dont MA et GL. Les 13 entrées indisponibles restent signalées dans le catalogue. Le statut AIRAC reste non attesté.

Chaque version contient le catalogue avec son index spatial, les GeoJSON compressés et une notice publique avec les sources, la licence, les transformations et l'avertissement d'usage. Les cartes conservent leurs liens d'attribution existants.

## Simulation locale

Créer un répertoire de sortie hors dépôt, puis exécuter :

```sh
node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  scripts/publish-airspaces-r2.mjs --dry-run --europe-catalog /chemin/vers/version \
  --output /chemin/vers/repertoire-existant-hors-depot > /tmp/airspace-europe-plan.json
```

Le plan donne les clés, tailles, SHA-256 et en-têtes attendus par objet. Il contrôle la version du catalogue, les SHA-256 gzip et décompressés, le nombre d'entités et, si déclaré, le poids des données normalisées. Une sortie existante avec le même contenu est réutilisée. Toute collision de contenu est refusée. Le mode européen du script est exclusivement local dans ce lot.

Pour une publication ultérieure autorisée, utiliser les clés `airspaces-europe/versions/<version>/`. Les objets utilisent `Cache-Control: public, max-age=31536000, immutable`. Publier les GeoJSON (`application/geo+json`, `Content-Encoding: gzip`) et la notice (`text/plain; charset=utf-8`) avant le catalogue (`application/json`). Exiger des écritures conditionnelles à la création, vérifier les objets publics et refuser toute collision de SHA ou de métadonnées. L'activation Preview vient après cette vérification. Le préfixe de production `airspaces/` et son pointeur ne sont pas concernés.

## Activation Preview et retour arrière

Variables à préparer exclusivement pour la branche `feature/airspace-europe` dans l'environnement **Preview** du projet :

| Variable | Valeur |
|---|---|
| `NEXT_PUBLIC_AIRSPACE_PROVIDER` | `r2` |
| `NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL` | URL HTTPS publique fixe de l'espace R2 choisi, sans identifiants, paramètres ni fragment |
| `NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION` | SHA-256 du catalogue européen à épingler |

Conserver `npm run build` et le marqueur système `VERCEL_ENV`. La Preview épinglée lit le catalogue et ses fichiers via le relais HTTPS same-origin. Le relais autorise la version sélectionnée et le client valide son identité et les SHA des données décompressées. Sans le pin, la Preview garde le lecteur national existant. Une variable ciblée sur Preview ne s'applique pas à Production. Un catalogue européen manquant ou invalide reste indisponible.

Retour arrière après publication autorisée : conserver les objets des anciennes versions, réépingler un SHA européen déjà publié et vérifié, puis reconstruire la Preview. La version locale précédente `2e71dfbd782d0aa10e9bca3f2a3ff8991bfe9e7de616aff008a1245d69b6a44c` a aussi fait l'objet d'un dry-run. Sa disponibilité distante reste à vérifier. Retirer le pin revient au lecteur national Preview. Aucun pointeur mutable, ordonnanceur, identifiant R2 ni import de correspondance privée n'est requis.


## Mise en production du catalogue européen

La version publiée et vérifiée contient 74 objets publics, dont les données de 47 pays ou territoires et le catalogue avec son index. Utiliser uniquement cette version pour la première activation.

1. Relever dans Vercel le déploiement Production national de référence et les valeurs Production existantes du fournisseur et de la base R2.
2. Préparer sur la branche de production le commit qui contient le support du pin européen côté client et relais.
3. Dans **Project → Settings → Environment Variables**, vérifier les deux valeurs R2 et ajouter le pin ci-dessous en sélectionnant **Production** seulement. Conserver les réglages Preview déjà validés et le marqueur système `VERCEL_ENV`.
4. Faire construire le commit autorisé pour **Production** via `npm run build` avec ces valeurs. Les variables publiques sont intégrées au build. Un changement de variable seul ne modifie pas un déploiement existant.
5. Contrôler que le catalogue de la version répond en HTTPS via `/api/airspace-r2/airspaces-europe/versions/<version>/catalog.json`. Vérifier l'affichage du Maroc, du Groenland et d'une zone frontalière en Prépa et en Vol, ainsi que l'attribution OpenAIP et l'avertissement de couverture. Confirmer que le worker hors ligne est servi.

```dotenv
NEXT_PUBLIC_AIRSPACE_PROVIDER=r2
NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL=https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev
NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION=c9560df06e1a6a925faeba38a910a3e452273d1b1d6021bd36f50684e4bb6c9d
```

[Variables d'environnement Vercel](https://vercel.com/docs/environment-variables)

### Retour durable au national en production

1. Retirer `NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION` de **Production**, ainsi que `NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE` si le suivi du pointeur européen a été activé. Restaurer les valeurs nationales relevées à l'étape 1 si elles avaient été modifiées pendant l'activation. Le lecteur national R2 conserve son pointeur `airspaces/active.json` et sa base habituelle.
2. Relancer un build **Production** depuis le même code. Vérifier que le relais européen répond 404 et que la couverture nationale existante se charge via R2 dans la carte.
3. En cas d'urgence, **Deployments → déploiement national de référence → Instant Rollback** restaure le build précédent s'il est éligible. Retirer aussi le pin Production pour éviter qu'un prochain build réactive l'Europe.

Aucune modification de R2 ni des variables Preview n'est nécessaire pour ce retour arrière.

[Instant Rollback Vercel](https://vercel.com/docs/instant-rollback)
