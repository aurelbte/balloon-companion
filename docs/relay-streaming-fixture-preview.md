# Preview jetable de validation du relais OpenAIP

Cette branche temporaire `test/openaip-relay-streaming-fixtures` est dérivée du SHA `768f80c30ef990689fdc25d1f9e2df1c17615a03` de la PR #11. Elle contient uniquement le dispositif de test, à supprimer après validation. Elle ne doit jamais être fusionnée. Le plafond de publication OpenAIP reste 5 609 115 octets et les workflows restent inchangés.

## Validation rapide de la PR #11 ordinaire

1. Ouvrir la Preview normale de la PR #11 après authentification Vercel. Conserver le mode Europe, le suivi du pointeur et le domaine direct absent pour tester le relais.
2. Dans Safari, ouvrir `/prepare`, afficher les espaces aériens et déplacer la carte sur France, Belgique, Allemagne, Maroc et Russie. Vérifier l’affichage et les popups sur les régions chargées. Dans l’onglet Réseau, filtrer `airspaces-europe` et vérifier que les nouveaux chargements utilisent `/api/airspace-r2/airspaces-europe/versions/<current>/…`, sans accès direct. Si les données sont déjà dans IndexedDB, choisir une région nouvelle ou une session Preview distincte. Ne pas effacer le stockage de la session GPS ni de Production.
3. Ouvrir `/flight` dans cette même Preview. Vérifier la carte et l’affichage des espaces aériens autour de la position disponible ou en exploration. Ne pas démarrer, sauvegarder ou synchroniser un vol pour cet essai. Confirmer les mêmes URL de relais pour les lectures nouvelles et la même version. Une donnée déjà chargée peut venir d’IndexedDB sans nouvelle requête réseau.
4. Vérifier qu’aucune erreur de lecture ou alerte de couverture injustifiée n’apparaît dans les deux écrans. Noter la version, les pays testés et le résultat. Ce contrôle complète le test HTTP Safari des cinq exports déjà réussi.

## Configuration Vercel réservée à la branche jetable

Le déploiement ne peut être créé qu’après autorisation explicite de commit, push et Preview. Ne jamais modifier les valeurs partagées Preview ou Production. Dans le projet Vercel, conserver la protection Vercel Authentication sur les Preview. Configurer des variables **Preview ciblées sur le nom exact de cette seule branche**, en séparant les valeurs héritées du projet et en utilisant les surcharges ci-dessous. Ne créer aucun secret d’accès R2 ou Supabase privé pour ce test.

| Variable | Valeur |
|---|---|
| `BC_RELAY_FIXTURE_TEST` | `1` |
| `NEXT_PUBLIC_AIRSPACE_PROVIDER` | `r2` |
| `NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION` | `be2848a53d9775b755dfdf05766afb44a884e7777866708f27abda266a0cca24` |
| `NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE` | `0` |
| `NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL` | `https://fixtures.invalid` |
| `NEXT_PUBLIC_AIRSPACE_EUROPE_DIRECT_BASE_URL` | Absente ou vide |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://fixtures.invalid` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `fixture-only-not-a-real-key` |

`VERCEL_ENV=preview` et `VERCEL_GIT_COMMIT_REF=test/openaip-relay-streaming-fixtures` doivent provenir des variables système Vercel. `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_FLIGHT_TRACKS` et `SUPABASE_SERVICE_ROLE_KEY` doivent rester absents. Une mauvaise configuration fait échouer le build et refuse les appels au relais à l’exécution. Le proxy renvoie une page HTML minimale sur `/` et bloque toutes les autres pages et API hors du préfixe versionné de test. L’application, la connexion Supabase et le service worker ne se lancent donc pas lors de l’essai normal. Les réponses d’amont sont générées à la demande dans le processus, sans `fetch` vers R2, Supabase ou un serveur de fixtures. Les exemples n’ont aucune donnée de vol ni donnée géographique réelle. Leur remplissage pseudo-aléatoire déterministe reste valide en JSON et produit environ 7,9 et 15,8 Mo de gzip, pour éprouver également des volumes HTTP compressés importants. Le relais utilise exactement le même `streamEuropeObject` que la PR #11.

Après autorisation et déploiement, vérifier d’abord que l’URL réagit avec HTTP 302 vers le SSO Vercel depuis une session non authentifiée. Ne pas créer de lien public ou de secret de contournement. Puis se connecter normalement dans une nouvelle fenêtre privée Safari (sans effacer le stockage existant), ouvrir la racine de la Preview jetable (titre « OpenAIP relay fixtures ») et contrôler que `/prepare`, `/flight`, `/flight-sw.js`, `/api/cloud/flight-tracks` et le pointeur Europe renvoient 404. Les essais de taille, de livraison progressive, d’interruption et d’annulation ont déjà été réussis sur la génération précédente no-store. Exécuter manuellement le contenu de `docs/relay-streaming-fixture-check.js` dans la console Safari pour la validation finale ciblée : deux GET de 10 Mio avec l’ancien ETag fort et faible, réponse HTTP 200 complète, SHA-256 conforme, absence d’ETag HTTP et de HIT, vérifications d’isolation et HTTP 404/502. Relever les en-têtes et les octets réellement transférés dans Réseau. Le test doit démontrer une réception progressive réelle, des octets intègres et aucun HIT CDN des objets relayés, même avec le cache navigateur par défaut. Les tests FR et MA sont répétés avec `no-store` puis avec le cache navigateur par défaut, et détectent un corps tronqué par taille et SHA-256, y compris en cas de fin HTTP normale. Les en-têtes `Cache-Control` et `CDN-Cache-Control` doivent valoir `no-store` ; Vercel consomme `Vercel-CDN-Cache-Control` après traitement. Chaque réponse observée doit rester `MISS` ou `BYPASS`, sans Age positif. Après annulation, un nouveau GET complet doit passer les mêmes contrôles. Une limite de la plateforme ou un résultat incomplet reste bloquant pour tout relèvement du plafond. Aucun test de cette Preview ne doit utiliser un espace aérien réel ou l’application normale.

## Nettoyage après validation et autorisation

1. Conserver uniquement les résultats de mesure et les conclusions dans le chantier PR #11. N’intégrer aucun fichier de cette branche jetable.
2. Supprimer le déploiement Preview jetable et son éventuel alias dans Vercel. Vérifier que l’URL ne sert plus aucun contenu de fixtures. Conserver les protections Vercel et la Preview ordinaire PR #11.
3. Retirer exclusivement les variables ciblées sur `test/openaip-relay-streaming-fixtures` de Vercel, sans toucher aux variables Preview communes ou Production. Vérifier le périmètre des suppressions.
4. Supprimer la branche distante de fixtures si elle a été poussée. Retirer ensuite le worktree et la branche locale seulement après la validation du nettoyage. Ces opérations nécessitent une autorisation séparée. Ne jamais fusionner cette branche.
5. Vérifier main, le SHA de la PR #11, le chantier GPS et le pointeur R2. Garder le plafond à 5 609 115 octets jusqu’à une décision distincte.
