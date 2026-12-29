# Recherche locale des terrains V1

## Source et régénération

[OurAirports](https://ourairports.com/data/) publie les données dans le domaine public, sans garantie d’exactitude. Export [airports.csv](https://ourairports.com/data/airports.csv) du 29 décembre 2026 à 02 h 54 UTC. SHA-256 source `dec57df9a642069587ceaee73da3db098f5c0b30dbe267453b1cd54fd8d03344`. Conserver le fichier source hors du dépôt.

```sh
python3 scripts/build-terrain-catalog.py /chemin/airports.csv
python3 scripts/build-terrain-catalog.py /chemin/airports.csv --check
```

Le script refuse une nouvelle empreinte sans revue. Avant une mise à jour manuelle, examiner les variations de couverture, les types, les fermetures, les trois témoins et les alias. Ajuster le pin, la date et les seuils après validation. Aucun téléchargement automatique.

Périmètre `continent=EU` ou `iso_country=MA`. 7 446 terrains, 48 codes pays dont 36 terrains au Maroc. 6 425 petits aérodromes, 743 moyens, 271 grands et 7 balloonports. Les héliports, hydrobases, `closed` et `closed_airport` sont exclus. Un type inconnu bloque la génération. Une disparition du catalogue ne supprime jamais un favori.

Le tableau compact contient dans l’ordre l’identifiant stable, ident, OACI source, code GPS, code local, IATA, type, pays, nom, commune desservie, latitude, longitude, mots-clés, alias revus et confirmation SIA. [Dictionnaire des champs](https://ourairports.com/help/data-dictionary.html). Le champ OACI de LFQO est vide dans le CSV. La [fiche SIA LFQO](https://www.sia.aviation-civile.gouv.fr/media/dvd/eAIP_29_OCT_2026/Atlas-VAC/PDF_AIPparSSection/VAC/AD/AD-2.LFQO.pdf) confirme le code pour l’entrée 28987. Les alias francophones de Marrakech, Marcq-en-Barœul et Lille-Lesquin sont associés aux identités vérifiées. Aucun code n’est déduit du format d’ident, GPS ou local. AviationWeather reste indépendant pour METAR/TAF.

## Chargement

Les favoris sont lus dans le profil local. La première recherche d’au moins deux caractères charge le catalogue versionné. Une promesse commune évite les téléchargements simultanés. IndexedDB conserve le dernier fichier validé. Le SHA-256 et la structure sont vérifiés avant remplacement. Un fichier corrompu ou une panne réseau conserve la dernière copie exploitable. Les résultats restent accessibles hors ligne si Prépa est déjà ouverte et le stockage disponible. Le service worker de Vol ne prend pas en charge le redémarrage de Prépa.

Une position personnalisée ne doit jamais être ajustée automatiquement. Un déplacement manuel supprime l’association OACI et l’altitude obsolètes. Une sélection explicite d’un aérodrome permet une nouvelle association. La présence dans le catalogue ne vaut pas autorisation de décollage.

## Géocodage

Prépa envoie une requête de lieu uniquement sur action explicite. Le cache du sélecteur conserve 32 recherches pendant 15 minutes. Le serveur conserve 128 recherches terrain pendant 15 minutes par instance. Attribution OpenStreetMap, identification de BC et délai maximal de huit secondes. Les erreurs ne masquent pas les résultats locaux.

**Blocage Production** — le plafond d’une requête par seconde est local à chaque instance. Il ne garantit pas la limite globale du fournisseur. Avant mise en production, installer une régulation partagée pour l’ensemble des appels publics ou choisir un fournisseur autorisé. Les écrans météo existants utilisent encore l’autocomplétion et devront faire l’objet d’un chantier séparé. [Politique Nominatim](https://operations.osmfoundation.org/policies/nominatim/).

## Mesures locales

Node 24.17 sur Mac, médianes de cinq passages, 16 requêtes après échauffement. 984 707 octets bruts, 308 032 en gzip et 287 043 en Brotli (niveau 9). Lecture JSON 3 ms, normalisation et index 37 ms, recherche textuelle 0,69 ms (p95 1,64 ms), code exact 0,001 ms. Tas conservé après collecte environ 5 Mio. Mesurer séparément le pic mémoire, le délai réseau et le rendu sur iPhone.


## V2 — Localités GeoNames

Extraits téléchargés le 29 décembre 2026 depuis [GeoNames](https://www.geonames.org/) et son [répertoire de distribution](https://download.geonames.org/export/dump/), sous [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). GeoNames fournit les noms, coordonnées, populations et découpages administratifs. BC a filtré, normalisé, sélectionné des alias et réparti les données en fichiers de recherche. Les coordonnées désignent un lieu habité. Le pilote choisit le point précis de décollage sur la carte.

La liste explicite des 53 pays et territoires, les empreintes des six sources et les alias vérifiés figurent dans `scripts/build-geonames.py`. Le socle `cities500.zip` couvre les localités de plus de 500 habitants et certains chefs-lieux. Les archives FR, BE et MA ajoutent les petites localités de ces pays. Les lieux historiques, abandonnés et certains quartiers sont exclus. Les libellés de région et de département viennent des fichiers administratifs. Les homonymes sont distingués par territoire et identité GeoNames.

Placer les six entrées originales dans un répertoire externe et exécuter `python3 scripts/build-geonames.py <répertoire>`. Utiliser `--check` pour comparer les fichiers existants sans les réécrire. Un changement de source nécessite une nouvelle revue des empreintes. Le manifeste TypeScript fixe la taille, le nombre de lignes et le SHA-256 par partition.

La saisie déclenche après 180 ms le chargement d’une partition de noms, déterminée par les deux premiers caractères normalisés. Les trois premiers résultats sont classés par correspondance exacte, puis population et identifiant. Les coordonnées proviennent des fichiers nationaux ou régionaux correspondants. Les noms et les identifiants doivent concorder. L’index en mémoire conserve une partition de noms et trois fichiers géographiques. Le cache IndexedDB utilise une clé distincte par partition et conserve la dernière copie vérifiée lorsqu’un téléchargement échoue. La recherche hors ligne nécessite les partitions correspondantes déjà chargées.

Les favoris gardent leurs coordonnées personnalisées. Un OACI confirmé exact passe en tête. Pour un nom de ville exact, le moteur favorise les aérodromes proches à niveau de correspondance comparable. Les localités restent distinctes des aérodromes et la sélection ouvre la carte de précision existante. Les recherches distantes restent désactivées en Preview Terrain. Seules les tuiles visibles de `tile.openstreetmap.org` sont autorisées en complément des ressources locales, avec attribution OSM et sans préchargement. Voir la [politique des tuiles](https://operations.osmfoundation.org/policies/tiles/).
