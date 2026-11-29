# OpenAIP — conditions vérifiées et acquisition nationale

> Suite du chantier : [première publication réelle réussie, contrôles et rollback](airspace-national-first-publication.md).
> La CLI permet désormais une publication explicite avec preuves et contrôles ;
> la première publication réelle a réussi ; son pointeur est actif, sans bascule de production.


État du lot : acquisition locale réelle et dry-run uniquement. Aucune publication R2,
aucun ordonnanceur installé, aucun choix de fournisseur distant activé.

## Conditions et preuves

Sources officielles consultées :

- [OpenAIP, section Data License](https://www.openaip.net/) : licence CC BY-NC 4.0,
  partage/adaptation, maintien du libre partage et permission spécifique d'intégration
  dans une application payante tant que les données ne sont pas vendues exclusivement,
  notamment comme un abonnement à des mises à jour de données.
- [CC BY-NC 4.0, texte juridique](https://creativecommons.org/licenses/by-nc/4.0/legalcode.en)
  et [résumé](https://creativecommons.org/licenses/by-nc/4.0/) : attribution, lien de
  licence, indication des transformations, règle NonCommercial et absence de restrictions
  supplémentaires sur la réutilisation autorisée.
- [Exports publics](https://storage.openaip.net/openaip-system-exports/) : accès direct
  HTTPS des quatre fichiers `_asp.geojson`, sans clé API.

La permission spécifique publiée par OpenAIP pour les applications commerciales est
**distincte** de la clause NC du texte CC standard. Nous ne transformons pas cette
permission en autorisation générale de revente. Les données ne deviennent ni exclusives,
ni propriétaires, ni vendues séparément par BC. Les adaptations de données BC sont mises
à disposition sous CC BY-NC 4.0, sans ajouter de restriction au partage autorisé. Cette
décision concerne les données, jamais le code source de l'application. Aucun ShareAlike
n'est inventé : conserver la même licence est ici notre choix pour les adaptations.

Les attributions créditent OpenAIP et ses contributeurs, sans suggérer leur approbation.
Les liens vers les quatre exports publics restent accessibles sans compte BC ni paiement.
La diffusion R2 future doit aussi conserver cet accès, la notice et les métadonnées du
manifeste ; aucune DRM ni clause propriétaire ne doit être ajoutée aux données.

Preuves conservées : [index horodaté et SHA-256](licenses/openaip-evidence.json).
Copies HTML et en-têtes originaux hors Git :
`~/BalloonCompanion-Data/openaip-national/license-evidence/20261128/`.
Les dates de capture de ces preuves proviennent de la fin d'écriture locale des téléchargements
curl, méthode explicitement enregistrée. Le HTML de `/legal` répond 200 mais ne fournit
qu'une coquille JavaScript, donc ses clauses ne sont pas considérées comme vérifiées.
Les conclusions ci-dessus reposent sur la section Data License lisible de la page d'accueil
et sur le texte CC officiel, pas sur ce HTML inexploitable. Les SHA ne sont pas une signature
ni une attestation notariale ; ils permettent de contrôler les copies réellement conservées.

La notice publique locale est [public/data-licenses/openaip.txt](../public/data-licenses/openaip.txt).
Elle est aussi dans les métadonnées des nouveaux manifestes. Les anciens manifestes restent
lisibles : les ajouts licence et acquisition sont optionnels pour la rétrocompatibilité,
mais strictement validés lorsqu'ils existent.

## Attribution cartographique et sécurité

Les trois cartes ayant déjà les espaces — préparation, Vol et carnet — possèdent un
contrôle MapLibre distinct toujours visible. Il affiche des liens OpenAIP et CC BY-NC 4.0,
un rappel non certifié/complémentaire et un volet natif dépliable :

- Données non certifiées, à usage complémentaire uniquement.
- Interdit comme source principale de navigation ou de préparation du vol.
- Vérification des sources officielles indispensable (AIP, NOTAM, autorités compétentes).
- La date d'acquisition et la fraîcheur du cache ne valident jamais un cycle AIRAC.
- Transformations BC explicites ; pas de garantie d'exhaustivité ou d'activation effective.

Le texte est embarqué, sans requête pour l'afficher, et reste consultable hors ligne.
Les liens externes exigent une connexion : ce n'est pas présenté comme un téléchargement
hors ligne garanti de sites tiers. La carte Vol utilise l'encombrement connu des instruments
pour dégager la nouvelle notice ; les autres contrôles et la disposition du cockpit ne
changent pas. Aucun style d'espace, couleur, filtre, seuil SIV, clic ou géométrie n'est modifié.
Le sélecteur de terrain n'avait pas de couche espaces : aucune nouvelle couche n'y est ajoutée.

## Acquisition quotidienne conditionnelle

Nouveau script : `scripts/acquire-openaip-airspaces.mjs`. Il n'importe aucun client R2.

```sh
node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  scripts/acquire-openaip-airspaces.mjs \
  --output "$HOME/BalloonCompanion-Data/openaip-national/acquisition"
```

Cette commande est **manuelle**. Elle n'installe ni cron, ni tâche GitHub/Vercel, ni
commande au démarrage de BC. Une invocation dans la même journée UTC avec cache intact
renvoie `NOT_DUE`. À la journée UTC suivante (ou après 24 h), le contrôle est permis.
`--force-check` permet un contrôle manuel ciblé sans attendre ; il a été utilisé une fois
pour vérifier la condition HTTP réelle. Aucun calcul ne dépend du fuseau du terrain.

Pour chaque pays :

1. HEAD pour enregistrer les métadonnées et sa réponse réelle. Si HEAD est indisponible,
   le GET reste possible ; aucune preuve HEAD n'est fabriquée.
2. GET avec `If-None-Match` sur l'ETag précédemment reçu, ou `If-Modified-Since` si seul
   Last-Modified est connu. Un ETag reçu par HEAD n'est jamais utilisé comme preuve que
   le contenu a déjà été acquis.
3. `304` : revalider les octets locaux, conserver la date du vrai GET 200 d'acquisition ;
   enregistrer séparément la nouvelle date de vérification et les nouveaux en-têtes.
4. `200` : enregistrer début/fin UTC réellement observés, ETag et Last-Modified tels que
   reçus, taille et SHA-256 des octets, puis valider avec l'adaptateur existant.
5. Comparer les SHA des quatre sources, pas seulement ETag, dates HTTP ou nombre de zones.
   Un GET 200 avec ETag différent mais octets identiques ne crée pas de nouvelle version.

Limites : 32 Mio par export, timeout 30 s par requête (corps inclus), HTTPS fixe,
redirections refusées. Erreurs HTTP, JSON, taille, géométrie, identifiant ou cache corrompu
font échouer le lot. Les anciens octets et l'ancien état complet restent conservés.
Un `304` sans octets locaux validés n'est jamais accepté comme un pays vide.

Stockage hors Git : blobs immuables par pays/SHA, cohorte/snapshot complet identifié par
les quatre SHA, journal append-only de contrôles, puis remplacement atomique de `state.json`.
Un verrou empêche deux acquisitions concurrentes. Après arrêt brutal, un verrou abandonné
bloque explicitement la prochaine acquisition : vérifier qu'aucun processus n'est actif
avant de retirer manuellement `.acquisition.lock`. Ne jamais le supprimer à l'aveugle.
Les snapshots existants ne sont pas écrasés ; leurs preuves de première acquisition sont
figées. Les contrôles ultérieurs ont leurs propres fiches. Les acquisitions ne certifient
ni les valeurs source ni le cycle AIRAC ; les horloges locales doivent rester synchronisées.

## Dry-run et contenu réellement changé

Le résultat JSON d'acquisition fournit `source`, le dossier snapshot exact. Exécuter :

```sh
mkdir -p /tmp/bc-openaip-fresh-staging
node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
  scripts/publish-airspaces-r2.mjs --dry-run \
  --source /chemin/source/retourne/par/acquisition \
  --output /tmp/bc-openaip-fresh-staging
```

Le préparateur lit automatiquement `acquisition.json`, vérifie pays, SHA/taille, URL
exacte, statut GET 200 d'origine et cohérence des horaires. Il conserve les dates propres
à chaque pays. La date du nouveau contrôle 304 et les métadonnées HTTP récentes ne sont
pas attribuées rétroactivement au GET d'origine. Pas de remplacement des dates par une
saisie globale `--acquired-at` lorsqu'un registre HTTP existe.

Le snapshot et son manifeste sont reproductibles pour un même contenu ; les quatre
SHA définissent l'identité de publication de ce nouveau parcours. Rejouer le dry-run
réutilise seulement des fichiers identiques et refuse tout conflit local.

`refreshAirspaces` reste désactivé par défaut et ne publie jamais. Explicitement activé
avec des handlers, il ne prépare rien si l'acquisition déclare `changed=false`. Un lot
nouveau et valide reste `AWAITING_MANUAL_PUBLICATION`.

La fonction de publication R2 préparée compare aussi les quatre SHA à la version active,
revalide ses artefacts et ses URL publiques : si le contenu est inchangé, aucune écriture,
pas même un nouveau manifeste ou une nouvelle date active. Si les données ont changé,
les contrôles d'intégrité, CORS, concurrence et rollback existants restent obligatoires.
La CLI refuse toujours `--publish` dans ce lot de préparation ; ce n'est plus un constat
d'inaccessibilité des conditions, mais la protection contre une publication non demandée.

## Résultats réels

Les premiers HEAD et GET des quatre pays ont répondu 200. Le contrôle suivant :

| Pays | HEAD | GET conditionnel | Zones | Acquisition des octets réutilisés (UTC) |
|---|---:|---:|---:|---|
| FR | 200 | 304 | 1 729 | 2026-11-28T16:56:04.274Z |
| BE | 200 | 200 | 253 | 2026-11-29T08:20:18.603Z |
| GB | 200 | 200 | 1 189 | 2026-11-29T08:20:19.101Z |
| MA | 200 | 200 | 89 | 2026-11-29T08:20:19.409Z |

Les exports BE/GB/MA ont réellement changé entre les deux jours (SHA différents), sans
variation du nombre de zones ; France est identique. Un changement de métadonnées dans
les octets est aussi un changement réel de l'export, même sans variation de géométrie.
Les SHA complets, ETag et Last-Modified sont dans le registre sauvegardé hors Git :
`~/BalloonCompanion-Data/openaip-national/acquisition/state.json`.

Dry-run frais : **3 260 zones**, cinq objets, **877 479 octets** au total (quatre gzip et
manifeste licence/provenance). Version :
`9188445990bc075b6e89772a5680cbcb941688201f321d42bb02b4d4b1f5ca62`.
Artefacts : `/tmp/bc-openaip-fresh-staging/airspaces/versions/<version>/`.
Copie source durable : `~/BalloonCompanion-Data/openaip-national/acquisition/snapshots/f9c95b0a1d717fcf7a42475b39646750fcb4a0a4ef8bd0094fde6b70088d26ed/`.

Tests ciblés : HTTP 200/304, quatre pays, changement réel et faux changement d'ETag,
Last-Modified sans ETag, HEAD 405, cache absent/corrompu, erreurs HTTP/JSON, verrou,
conservation des dates, manifeste avec preuve HTTP/licence, absence d'écriture R2 sur
contenu identique, reprise et rollback. Tests de rendu/sélection/SIV existants conservés.
Chromium local : Standard/Satellite, largeur iPhone, ouverture de la notice réseau coupé,
liens et texte vérifiés sans appel API OpenAIP. Aucun test Safari/iPhone physique ni
validation réglementaire ou certification des données n'est revendiqué.

Validation finale : 137 tests ciblés réussis ; derniers cas de notice/horodatages retestés après ajustement. TypeScript, build de production et git diff --check réussis. Aucune publication, tâche planifiée, modification des exports Downloads, commit, push ou déploiement.
