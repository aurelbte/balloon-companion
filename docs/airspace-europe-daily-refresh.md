# Actualisation OpenAIP européenne

Le workflow est préparé et désactivé tant que sa variable de planification est absente. La commande locale de rejeu reste disponible. Le job GitHub utilise le catalogue public déjà publié comme référence et conserve le pin Vercel comme secours.

## Exécuter le dry-run

Créer un répertoire hors dépôt et fournir le répertoire d'audit sauvegardé (avec `audit.json` et les sources brutes) et le répertoire du catalogue de référence :

```sh
backup="$HOME/BalloonCompanion-Data/airspace-europe"
pin=c9560df06e1a6a925faeba38a910a3e452273d1b1d6021bd36f50684e4bb6c9d
out="$(mktemp -d /tmp/bc-europe-refresh.XXXXXX)"
node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  scripts/refresh-airspace-europe.mjs --dry-run \
  "$backup/bc-openaip-europe-audit" "$backup/bc-airspace-europe-local/$pin" "$out"
```

Le CLI rejoue les exports sauvegardés. La fonction de préparation accepte un transport HTTP injectable pour simuler 200, 304, 429 et les erreurs. Elle contrôle les octets du référentiel avant d'accepter un 304 et utilise ETag ou Last-Modified lorsqu'ils sont disponibles. Les 429 attendent `Retry-After` en secondes ou date HTTP, avec repli exponentiel, quatre tentatives maximum et un budget de 120 secondes par attente. Une attente serveur plus longue reporte le traitement en clôturant l'essai plutôt que de réessayer trop tôt.

Le lot attend les 47 exports disponibles du catalogue de référence. Une réponse manquante, vide, invalide ou incompatible avec les SHA bloque l'opération. Après reconstruction de l'index, la préparation refuse une baisse de plus de 20 % du nombre d'entités d'un pays, de plus de 5 % du total, ou une perte de plus de 20 % des cellules couvrant une bande existante, pondérées à profondeur constante. Ces seuils conservateurs s'appliquent au lot entier. Un refus ne se transforme pas en publication partielle. L'acquisition n'atteste aucun cycle AIRAC.

Statuts JSON attendus : `UNCHANGED` ou `READY`. Une erreur journalise la phase et un code sans contenu brut, puis invoque le canal de notification simulé et retourne un code d'échec. Le répertoire `source` d'un lot prêt contient les exports et leur journal d'acquisition à conserver **après** bascule confirmée pour servir de référence au lot suivant.

## Configuration GitHub et activation

1. Une fois le code revu et la mise en service autorisée, rendre le workflow disponible sur la branche par défaut `main`. Dans **Settings → Environments**, créer `openaip-europe-dry-run` et `openaip-europe-write`. Restreindre l'environnement d'écriture à `main` et prévoir une approbation pour les premiers essais réels.
2. Dans **Settings → Secrets and variables → Actions → Variables**, définir :
   - `OPENAIP_EUROPE_PIN=c9560df06e1a6a925faeba38a910a3e452273d1b1d6021bd36f50684e4bb6c9d`.
   - `OPENAIP_EUROPE_PUBLIC_BASE=https://pub-2e6fdd961e8345a0984d4bdc2af49aa3.r2.dev` pour commencer en lecture seule. Utiliser de préférence un domaine R2 de production validé sur le même bucket si disponible.
   - Laisser `OPENAIP_EUROPE_RELAY_MAX_BYTES` absente pour utiliser le plafond de **5 609 115 octets décompressés par objet**. Une valeur entière positive permet uniquement de l’abaisser.
   - Laisser `OPENAIP_EUROPE_SCHEDULE_ENABLED` et `OPENAIP_EUROPE_SCHEDULE_PUBLISH` absentes au départ.
3. Dans `openaip-europe-write`, définir les variables `OPENAIP_EUROPE_BUCKET=balloon-companion-osm`, `R2_ACCOUNT_ID` (ID du compte du bucket R2) et `OPENAIP_EUROPE_CORS_ORIGINS=http://localhost:3000,http://localhost:3001,https://www.balloon-companion.com,https://balloon-companion.com`, puis les secrets `OPENAIP_EUROPE_R2_ACCESS_KEY_ID`, `OPENAIP_EUROPE_R2_SECRET_ACCESS_KEY`. Créer un token parent **Object Read & Write** limité à ce bucket. Le job dérive des identifiants d'une heure limités à `GetObject` et `PutObject` sur `airspaces-europe/versions/` et à la clé `airspaces-europe/active.json`. Le token parent, plus large que le jeton dérivé, reste dans l'environnement protégé. Aucun accès d'administration ni token Cloudflare d'API générale requis. [Identifiants temporaires R2](https://developers.cloudflare.com/r2/api/s3/temporary-credentials/)
4. Pour recevoir les alertes, créer le secret Actions `OPENAIP_EUROPE_ALERT_WEBHOOK` avec un webhook HTTPS compatible `{"text":"…"}` vers un canal autorisé. L'alerte est déclenchée par l'échec du job et contient un lien vers le run et précise le motif lorsque le plafond du relais est dépassé. Sans webhook, l'échec reste visible dans GitHub Actions et les notifications natives dépendent des préférences GitHub. Vérifier la réception avec un échec contrôlé avant activation.
5. Dans **Actions → OpenAIP Europe → Run workflow**, sélectionner `main` et `dry-run`. Contrôler le journal, le nombre attendu de sources vérifiées (46 avec exclusion RU, 47 pour le périmètre complet) et `relayCompatible: true`. Ce mode lit uniquement les objets publics R2 et les exports OpenAIP. Il n'a aucun secret de publication. Les exports sont lus séquentiellement. Le catalogue publié ne contient pas les validateurs HTTP OpenAIP, donc le job reconstruit sa référence depuis R2 et compare les SHA après un GET complet par export.
6. Avec `OPENAIP_EUROPE_WRITE_APPROVED` absente de l’environnement manuel, lancer manuellement `verify-r2-read` sur `main` et approuver le job dans `openaip-europe-write`. Le job dérive un jeton limité à `GetObject` sur le seul `catalog.json` de la version épinglée. Il vérifie son SHA-256 et compare le contenu et les en-têtes à la réponse publique. Le journal doit indiquer `R2_READ_VERIFIED` et `publicationPerformed: false`. Cette étape valide la lecture authentifiée sans sonder le droit d’écriture.
7. Une fois le dry-run validé et la première écriture autorisée, définir `OPENAIP_EUROPE_WRITE_APPROVED=1` dans l'environnement d'écriture, puis lancer manuellement `publish`. Le premier passage initialise le pointeur sur le pin si les données sont identiques, ou publie un nouveau lot vérifié en gardant le pin comme version précédente. Une publication suivante sans changement n'écrit rien.
8. Mettre en service le lecteur une seule fois après contrôle du pointeur public. Dans les variables Vercel de Production, conserver `NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION` sur le pin et ajouter `NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE=1`, puis reconstruire Production. Contrôler le catalogue et les grands datasets via le relais. Les bascules quotidiennes suivantes ne requièrent pas de déploiement.
9. Pour les dry-runs quotidiens à **04 h 17 UTC**, définir `OPENAIP_EUROPE_SCHEDULE_ENABLED=1` dans les variables du dépôt et laisser `OPENAIP_EUROPE_SCHEDULE_PUBLISH` absente. GitHub peut retarder un run en période de charge. [Planification GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

### Suivi du cron avec Healthchecks.io

Après validation, créer un contrôle Healthchecks.io pour `17 4 * * *` en UTC avec une grâce de douze heures (alerte à 16 h 17 UTC en l’absence de signal). Dans **Settings → Secrets and variables → Actions → Secrets** du dépôt, enregistrer l’URL HTTPS de succès fournie par Healthchecks.io dans le secret `OPENAIP_EUROPE_HEALTHCHECK_URL`. Utiliser l’URL de base `https://hc-ping.com/<uuid>` ou `https://hc-ping.com/<clé>/<slug>`, sans suffixe, paramètre ni fragment. Laisser le secret absent pour désactiver l’envoi.

Le 28 décembre 2026, Healthchecks.io a reçu le ping nº 23 à 14 h 00 à Paris (13 h 00 UTC), correspondant au [cron nº 36](https://github.com/aurelbte/balloon-companion/actions/runs/52299986839). La grâce a ensuite été portée de huit à douze heures. Le seuil d’alerte est désormais 17 h 17 à Paris en hiver et 18 h 17 en été.

Après `publish` ou `rollback`, le job `verify-public` utilise uniquement des GET publics, sans secrets R2. Il compare le couple `current` / `previous` attendu aux pointeurs R2 et Vercel avant et après lecture. Il valide les catalogues des deux versions sur les deux transports, la couverture exacte de 47 pays et les octets décodés et le SHA-256 de RU via le relais. Les objets relayés doivent être `no-store`, sans ETag ni HIT. Le pointeur peut conserver son ETag. Une seule requête transitoirement indisponible peut être reprise après 30 secondes. Le dry-run et la sonde de lecture authentifiée ne déclenchent pas ce job.

En cas d’erreur `OPENAIP_PUBLIC_FAILED`, vérifier le champ `switched`, les versions attendues et observées et le lien du run. Le contrôle échoue après la bascule si celle-ci a déjà eu lieu. Suspendre les publications planifiées et contrôler les pointeurs avant toute intervention. Ne pas relancer le workflow complet ni effectuer de rollback automatique.

Le job de notification Healthchecks attend la fin de `refresh`, du contrôle authentifié planifié et du contrôle public. Il s’exécute uniquement pour le cron actif sur `main`.

- En dry-run, le succès exige `READY` ou `UNCHANGED` et la réussite du contrôle authentifié si requis. En publication, il exige `PUBLISHED` ou `UNCHANGED`, ainsi que `verify-public` réussi avec `verified=1`. Chaque contrôle non requis doit être `skipped`.
- En cas d’échec, de résultat métier manquant ou non accepté, ou de contrôle requis ignoré ou en échec, le job envoie `/fail`. Un cron absent ou une annulation avant l’envoi est détecté par l’absence de signal à l’expiration de la grâce.
- Un problème de livraison produit uniquement l’avertissement `OPENAIP_HEALTHCHECK_DELIVERY_FAILED`. L’URL et les détails de l’erreur ne sont pas journalisés. Il n’y a ni seconde tentative d’envoi ni nouvelle tentative de publication. Les alertes GitHub et le webhook facultatif existants restent indépendants.

Les tests du workflow remplacent le transport HTTP et utilisent une URL fictive. Pour qualifier la réception des courriels avant la mise en service, utiliser un contrôle Healthchecks.io de test séparé. [API des signaux](https://healthchecks.io/docs/http_api/) · [Planification et délai de grâce](https://healthchecks.io/docs/configuring_checks/)

### Contrôle des pull requests

Le workflow **OpenAIP Europe CI** exécute le contrôle **OpenAIP Europe checks** sur les pull requests vers `main`. Il vérifie le routage, les refus d’écriture, l’intégrité et le rollback avec des fixtures locales. Il dispose uniquement de `contents: read`, sans environnement de déploiement ni secrets R2. Après un premier run réussi, sélectionner ce contrôle GitHub Actions comme obligatoire dans le ruleset de `main`, avant d’autoriser la publication planifiée.

### Publication planifiée

1. Créer l’environnement GitHub `openaip-europe-write-scheduled`, limité à la branche `main` via **Deployment branches and tags → Selected branches and tags**. Laisser **Required reviewers** vide pour cet environnement. Conserver l’approbation et la restriction à `main` dans `openaip-europe-write` pour les modes manuels. Les règles de branche GitHub s’appliquent à l’environnement, tandis que le workflow impose aussi l’événement `schedule` et le cron `17 4 * * *`. Restreindre les modifications sur `main`, notamment celles des workflows et du code exécuté avec ces secrets.
2. Ajouter dans l’environnement planifié les mêmes trois variables R2 que pour l’environnement manuel, ainsi que `OPENAIP_EUROPE_WRITE_APPROVED=1`. Créer un deuxième token parent R2 **Object Read & Write** limité au bucket `balloon-companion-osm`, puis enregistrer ses deux valeurs dans les secrets d’environnement `OPENAIP_EUROPE_R2_ACCESS_KEY_ID` et `OPENAIP_EUROPE_R2_SECRET_ACCESS_KEY`. Garder ces secrets et l’autorisation d’écriture au niveau de leur environnement.
3. Après autorisation, activer la publication en ajoutant `OPENAIP_EUROPE_SCHEDULE_PUBLISH=1` aux variables du dépôt. Les deux interrupteurs doivent valoir `1`. Ne basculer qu’après le contrôle préparatoire ci-dessous. Le cron exécute uniquement `publish` dans l’environnement planifié. Les modes manuels `verify-r2-read`, `publish` et `rollback` restent soumis à l’approbation de l’environnement manuel.
4. Supprimer `OPENAIP_EUROPE_SCHEDULE_PUBLISH` pour revenir aux dry-runs. Supprimer aussi `OPENAIP_EUROPE_SCHEDULE_ENABLED` pour suspendre la planification. Vérifier les runs déjà lancés avant un rollback manuel. [Protections des environnements GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)

Un dépassement du plafond échoue en dry-run et fait échouer le job de publication avant tout PUT. Les journaux indiquent la taille maximale et le plafond. Dans les deux modes, l’échec déclenche le job de notification. Réévaluer le relais avec des mesures de production avant toute hausse du plafond dans le code.

### Séquence de finalisation pour le lot complet de 47 pays

1. Après revue, faire passer **OpenAIP Europe checks** et intégrer le workflow sur `main`. Dans le dépôt, garder `OPENAIP_EUROPE_SCHEDULE_ENABLED=1`, définir `OPENAIP_EUROPE_EXCLUDE_RU=0` et laisser `OPENAIP_EUROPE_SCHEDULE_PUBLISH` absente. Dans Healthchecks.io, ajuster le contrôle existant à `17 4 * * *` en UTC avec une grâce de douze heures. À Paris, le cron correspond à 05 h 17 en hiver et 06 h 17 en été.
2. Avec `OPENAIP_EUROPE_SCHEDULE_VERIFY_READ=1` et sans autorisation d’écriture planifiée, attendre un run du nouveau cron sur `main`. Exiger `READY` ou `UNCHANGED`, `checked: 47`, `relayCompatible: true`, `R2_READ_VERIFIED` et `publicationPerformed: false`. Examiner les avertissements de taille. Vérifier la réception du signal Healthchecks.io et la concordance du pointeur courant entre R2 et le relais. Ce run vérifie le lot complet sans activer sa publication.
3. Vérifier que Vercel Production suit le pointeur et couvre les 47 pays, Russie comprise, que le pin complet et les objets de la version de repli restent lisibles, et que les règles GitHub et la portée du token parent décrites ci-dessus sont en place. Vérifier aussi la compatibilité des plus gros objets de la cible de rollback via le relais. Un résultat `R2_READ_VERIFIED` ne vérifie pas le droit d’écriture du token parent.
4. Après autorisation, retirer `OPENAIP_EUROPE_SCHEDULE_VERIFY_READ`, définir `OPENAIP_EUROPE_WRITE_APPROVED=1` dans `openaip-europe-write-scheduled`, puis définir **en dernier** `OPENAIP_EUROPE_SCHEDULE_PUBLISH=1` dans les variables du dépôt. Le cron suivant relance tous les contrôles sur des exports frais. Vérifier `PUBLISHED`, le nouveau couple `current` / `previous` via R2 et Vercel, 47 pays disponibles, Russie comprise, puis le signal Healthchecks.io. Un pointeur inchangé avec `UNCHANGED` n’est acceptable que si le catalogue actif couvre déjà le périmètre attendu.
5. En cas d’échec ou d’état incertain, retirer `OPENAIP_EUROPE_SCHEDULE_PUBLISH`, vérifier les runs actifs ou en attente et relire le pointeur avant de relancer. Si un retour arrière est requis, utiliser le workflow manuel `rollback` sur `main`, approuvé dans `openaip-europe-write`. Réaligner ensuite `OPENAIP_EUROPE_EXCLUDE_RU` sur le périmètre souhaité avant toute reprise automatique.

### Contrôle des identifiants planifiés en lecture seule

Laisser `OPENAIP_EUROPE_SCHEDULE_PUBLISH` absente et l’autorisation d’écriture planifiée désactivée. Sur autorisation explicite, définir `OPENAIP_EUROPE_SCHEDULE_VERIFY_READ=1` avec `OPENAIP_EUROPE_SCHEDULE_ENABLED=1` et attendre le prochain cron sur `main`. Le dry-run normal continue en parallèle. Le job `verify-scheduled-read` utilise `openaip-europe-write-scheduled` avec la commande fixe `verify-r2-read`. Il ne peut ni être déclenché manuellement ni s’exécuter pendant la publication planifiée. Vérifier `R2_READ_VERIFIED`, le pin attendu et `publicationPerformed: false`, puis retirer l’interrupteur de contrôle. Le test valide le jeton dérivé limité à la lecture du catalogue épinglé. Vérifier séparément dans Cloudflare les droits et le périmètre du jeton parent.

### Exclusion de la Russie en dry-run

- `OPENAIP_EUROPE_EXCLUDE_RU=1` demande un catalogue de 46 codes pays exacts. La valeur absente, vide ou `0` demande la couverture complète de 47 codes. Les dry-runs utilisent cette configuration sans toucher au pointeur. Le changement de périmètre produit un nouveau catalogue même si les exports inclus sont identiques.
- Ce périmètre est réservé au dry-run. Toute publication à 46 pays est refusée avant écriture. Conserver le pin complet. RU n’est pas téléchargé tant qu’il est exclu. L’emprise de signalement est dérivée des cellules de l’export russe de référence.
- Pour réintégrer RU, remettre la variable à `0` et garder la publication planifiée désactivée pendant la validation. Le job restaure la référence russe depuis le pin complet intact, acquiert à nouveau l’export russe, vérifie ses seuils de couverture face au pin et conserve le catalogue courant comme référence pour les 46 autres pays. Attendre un dry-run `READY` avec 47 contrôles, puis soumettre la publication à validation. Un échec d’acquisition, d’intégrité, de couverture ou de taille conserve le pointeur actif.
- Un rollback manuel exige un catalogue complet de 47 pays vérifié et compatible avec le plafond du relais. Une cible réduite est refusée et le pointeur actif est conservé. Suspendre la publication planifiée avant le rollback. Les anciennes versions et les clés IndexedDB des objets inchangés restent disponibles. Un catalogue réduit ne sélectionne aucun objet RU, même s’il est encore en cache.
- Les dry-runs, publications et rollbacks émettent un avertissement à partir de 80 % du plafond effectif, soit **4 487 292 octets** avec la configuration par défaut. Au-delà du plafond, la publication ou le rollback est refusé.

## Bascule et retour arrière

Le job restaure le lot courant depuis R2, vérifie les empreintes des objets compressés et décompressés et leur couverture, puis crée les objets immuables par `If-None-Match: *`. Le catalogue est publié en dernier. Les en-têtes HTTP, le décodage, l'accès public et le CORS sont vérifiés avant le commit du pointeur. Le pointeur est le seul objet mutable, écrit en `no-store` avec `If-Match` sur son ETag initial, ou `If-None-Match: *` à l'initialisation. GitHub sérialise les exécutions. Une concurrence externe est arbitrée par R2. Un conflit non réconcilié ou une écriture dont l'issue reste incertaine exige de relire l'état avant relance. [Opérations conditionnelles R2](https://developers.cloudflare.com/r2/api/s3/api/)

Suspendre la publication planifiée, puis lancer manuellement `rollback` sur `main`. Le job vérifie les objets publics de `previous` et échange les deux versions avec le même verrou logique. Vérifier le pointeur puis rouvrir l'application. Les versions existantes sont conservées. Pour revenir au pin fixe, retirer `NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE` et reconstruire. Pour revenir au national, retirer aussi `NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION` et reconstruire avec les valeurs R2 nationales. Le pointeur national reste intact.

## Coûts, quotas et conditions

| Poste | Budget et limites |
|---|---|
| OpenAIP | 47 GET séquentiels par jour hors reprises, soit 1 457 sur 31 jours et environ 1,22 Go de données brutes au volume actuel. Aucun quota contractuel chiffré ni SLA des exports publics n'a été vérifié. Le job respecte `Retry-After` et clôt un essai trop longtemps limité. |
| R2 Standard | Environ 6,06 Mo par nouvelle version. Au maximum 2 325 PUT sur 31 mises à jour quotidiennes, hors reprises, et environ 23 000 requêtes de contrôle dont OPTIONS, pour quatre origines CORS. Une version par jour ajouterait environ 188 Mo sur 31 jours. Le quota Standard mensuel annoncé est de 10 Go-mois, 1 million d'opérations A et 10 millions B, partagés avec les autres usages. Au-delà, les tarifs affichés sont 0,015 USD/Go-mois, 4,50 USD/million A et 0,36 USD/million B, avec arrondi par unité facturable. Le trafic utilisateur et la rétention longue sont à compter séparément. |
| GitHub Actions | Runner Linux standard plafonné à 30 min par exécution, soit au plus 930 min sur 31 runs planifiés hors alertes et manuels. Au-delà des minutes incluses, 0,006 USD/min sur le runner Linux x64 standard, soit 5,58 USD pour 930 min. Le plafond est un maximum technique, pas un temps observé. |
| Vercel | Le job n’ajoute aucun build quotidien. Le 1er décembre 2026, le détail RU a renvoyé HTTP 200 avec **5 609 115 octets décompressés**, dont 663 521 octets transférés en gzip en cache MISS. Le plafond de publication est fixé à cette taille observée, sans marge de croissance sur le plus gros objet. La capacité maximale de Vercel reste inconnue. |

OpenAIP a confirmé par écrit l'usage présenté pour Balloon Companion. Respecter l'attribution, CC BY-NC 4.0, le libre partage des données sous licence et le périmètre de l'accord. Conserver la correspondance privée. Le point d'accès `r2.dev` est soumis à une limite variable et Cloudflare le destine aux essais. Vérifier le domaine public de production sans toucher au bucket ni aux origines actuellement validées.

[OpenAIP](https://www.openaip.net/) · [Prix R2](https://developers.cloudflare.com/r2/pricing/) · [Limites R2](https://developers.cloudflare.com/r2/platform/limits/) · [Prix GitHub Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions) · [Limite de réponse Vercel](https://vercel.com/docs/errors/function_payload_too_large) · [Conditions Vercel](https://vercel.com/docs/limits/fair-use-guidelines)

## Échec de test préexistant

Sur une copie propre de `main` au commit `edf734a`, le test isolé de pagination météo dans `app/lib/moroccoNotamPdf.test.mjs` échoue déjà avec l’assertion `at least one fixture exercises an additional weather page`. Le PDF Maroc et son test sont hors du périmètre de l’automatisation OpenAIP.
