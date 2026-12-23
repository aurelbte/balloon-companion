# Accès direct R2 aux espaces aériens Europe

Le relais Vercel reste le transport par défaut. La migration de transport part du catalogue actif complet à 47 pays, Russie comprise. Les simulations à 46 pays restent possibles. Le chargeur avec accès direct exige le catalogue complet, y compris pour ses versions de repli. La Preview ne change pas les garde-fous du pipeline de publication.

## Inventaire avant exposition

Des requêtes HEAD publiques sur le bucket ont confirmé les préfixes suivants.

| Préfixe | Objet témoin |
| --- | --- |
| `airspaces-europe/` | `active.json` |
| `airspaces/` | `active.json` |
| `osm-power-lines/` | Manifestes Belgique, France, Maroc et Royaume-Uni |
| `aeronautical-obstacles/` | `preuseville/active.json` |

La racine publique répond 404. R2 ne fournit pas de listing public. La documentation du dépôt identifie un bucket privé distinct pour les traces. Avant de connecter un domaine, ouvrir **R2 Object Storage → bucket correspondant au domaine public actuel → Objects** dans une session Cloudflare autorisée. Examiner toutes les entrées de premier niveau et les clés sous `airspaces-europe/`, y compris les versions historiques. Vérifier que seules les clés publiables attendues se trouvent dans ce préfixe. Si l'inventaire ne peut pas être validé ou si la règle WAF ne peut pas être appliquée en amont du raccordement, utiliser un bucket dédié au lieu d'exposer le bucket partagé. Cela nécessitera un plan de copie et de publication séparé.

## Configuration Cloudflare

1. Dans la zone `balloon-companion.com`, vérifier que la zone et le bucket appartiennent au même compte. Dans **Rules → Settings**, vérifier que la normalisation des URL entrantes est activée. Ne pas changer un réglage global de la zone sans revoir les autres hôtes.
2. **Avant** de rattacher le domaine, créer une règle **Security → Security rules → Custom rules** avec l'action **Block**. La placer avant toute règle susceptible de court-circuiter les contrôles pour cet hôte. Elle bloque les autres préfixes, les requêtes à paramètres et les méthodes hors lecture et préflight. Vérifier dans le simulateur et rechercher tout autre mécanisme de contournement de la règle dans la zone.

   ```text
   (http.host eq "airspaces.balloon-companion.com" and (
     not (http.request.method in {"GET" "HEAD" "OPTIONS"}) or
     http.request.uri.query ne "" or
     raw.http.request.uri.path contains "%" or
     raw.http.request.uri.path contains ".." or
     raw.http.request.uri.path contains "//" or
     raw.http.request.uri.path contains "\\" or
     not (raw.http.request.uri.path eq "/airspaces-europe/active.json" or
          starts_with(raw.http.request.uri.path, "/airspaces-europe/versions/")) or
     not (http.request.uri.path eq "/airspaces-europe/active.json" or
          starts_with(http.request.uri.path, "/airspaces-europe/versions/"))
   ))
   ```

3. Dans **R2 Object Storage → bucket → Settings → CORS policy**, exporter la configuration existante. Conserver les règles et origines utilisées par les autres préfixes. Vérifier que `https://www.balloon-companion.com` et, si elle sert directement l'application, `https://balloon-companion.com` sont autorisées pour `GET` et `HEAD`. Ajouter uniquement l'origine HTTPS exacte d'une Preview de validation ordinaire si nécessaire. Pour l'accès direct, aucun en-tête d'autorisation, cookie ou joker d'origine n'est requis. Garder les en-têtes et méthodes déjà nécessaires aux autres consommateurs. `OPTIONS` est traité par R2 comme préflight CORS. Si la politique change après mise en cache, purger les variantes affectées du seul nouveau domaine selon la procédure Cloudflare.
4. Dans **Caching → Cache Rules**, créer deux règles limitées à l'hôte `airspaces.balloon-companion.com`. Placer les règles spécifiques après toute règle générale contradictoire et vérifier le résultat avec Trace ou des requêtes réelles.
   - Chemin exact `/airspaces-europe/active.json` → **Bypass cache**. R2 doit continuer à renvoyer `Cache-Control: no-store`. Aucun Edge TTL forcé ni service de contenu périmé sur le pointeur.
   - Chemin commençant par `/airspaces-europe/versions/` et requête GET ou HEAD → **Eligible for cache**. Respecter les directives Cache-Control d'origine. Désactiver la mise en cache des réponses dépourvues d'en-tête d'origine si cette option est proposée. Vérifier que les fichiers absents ne sont pas conservés en cache et qu'aucune règle de transformation ne retire `Content-Encoding: gzip` ou n'altère les données. Les objets présents doivent garder `public, max-age=31536000, immutable`.
5. **R2 Object Storage → bucket → Settings → Custom Domains → Add/Connect Domain**. Saisir `airspaces.balloon-companion.com`, accepter le DNS créé par Cloudflare et attendre l'état actif et un certificat valide. Conserver le domaine `r2.dev` utilisé par le relais et les autres données. Si un contrôle échoue, désactiver le nouveau domaine avant de poursuivre.
6. Contrôler le pointeur via `GET` avec un en-tête `Origin: https://www.balloon-companion.com`. Exiger HTTP 200, CORS pour cette origine, `no-store`, même contenu que le relais et absence de `HIT` après plusieurs lectures. Contrôler le catalogue et les GeoJSON, notamment RU, avec `curl --compressed` puis SHA-256 des octets décodés et comparaison au manifeste. Répéter pour un cache hit et contrôler `HEAD` et un préflight. Tester HTTP 403 pour la racine, `/airspaces/active.json`, les lignes électriques et les obstacles sur le nouveau domaine, ainsi que les variantes encodées et traversées avec `curl --path-as-is`. Un 200 hors du périmètre bloque la mise en service.

Documentation officielle [domaines publics R2](https://developers.cloudflare.com/r2/buckets/public-buckets/), [CORS R2](https://developers.cloudflare.com/r2/buckets/cors/), [cache R2](https://developers.cloudflare.com/cache/interaction-cloudflare-products/r2/), [règles WAF](https://developers.cloudflare.com/waf/custom-rules/) et [normalisation](https://developers.cloudflare.com/rules/normalization/settings/).

## Mise en service et retour arrière

- Réserver `NEXT_PUBLIC_AIRSPACE_EUROPE_DIRECT_BASE_URL=https://airspaces.balloon-companion.com` à une Preview ordinaire de validation, puis à Production après validation. C'est une variable publique compilée par Next.js. Garder les variables du relais et le pin actif existants. La Preview GPS locale ignore le transport direct. Si une CSP est active hors GPS, autoriser uniquement ce nouvel hôte dans `connect-src`.
- Tester sur Safari iPhone `/prepare` et `/flight`, notamment une frontière avec RU, le redémarrage hors ligne après chargement préalable, puis un échec du domaine direct. Les fichiers absents du cache restent indisponibles hors ligne. Le dernier catalogue vérifié est stocké à part des données de vol, dans le cache IndexedDB d'espaces aériens. Le chargement conserve une seule version par session. Après reconnexion ou rollback, rouvrir l'application pour relire le pointeur.
- Pour revenir immédiatement au relais sur les nouvelles lectures réseau, activer temporairement un blocage WAF limité au nouveau domaine. Le client réessaie chaque lecture au même chemin versionné via Vercel. Pour rétablir définitivement le relais en premier, retirer la variable et redéployer. Pour un rollback des données, utiliser le mécanisme de rollback existant sous protection, qui valide les objets puis effectue une écriture conditionnelle du pointeur vers la version précédente. Avant de le lancer, vérifier que la cible contient les 47 pays et reste compatible avec le relais. Ce chantier ne relève pas le plafond du relais.
- Avant toute activation de publication ultérieure, vérifier que `OPENAIP_EUROPE_EXCLUDE_RU` est absent ou à `0`, puis valider un dry-run à 47 exports. Aucun changement de variable, de DNS ou de publication n'est nécessaire pour les tests locaux.
