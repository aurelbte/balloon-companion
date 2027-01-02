# Glossaire FR / EN-GB

## Libellés retenus pour la phase 1

Ces choix d’interface suivent la demande produit. Ils ne constituent pas
une validation technique ou réglementaire par Cameron Balloons.

| Français | EN-GB |
|---|---|
| Cockpit | Cockpit |
| Prépa | Planning |
| Vol | Flight |
| Journal | Logbook |
| Plus | More |
| Réglages | Settings |
| Nouveautés | What’s new |
| Favoris | Favourites |
| Langue | Language |
| Créer un compte / Créer mon compte | Create account |
| Se connecter | Sign in |
| Accès local · synchronisation suspendue | Local access · Sync paused |
| Provenance des données et informations légales | Data sources and legal information |
| Dernier bootstrap | Last initial sync attempt ended: {date} |
| Immatriculation de ballon en double | Duplicate balloon registration |
| Ancien vol enregistré sur cet appareil | Flight previously recorded on this device |
| Déconnexion | Sign out |
| Hors ligne | Offline |
| Aérodrome | Aerodrome |
| Code OACI | ICAO code |
| Espace aérien | Airspace |
| Trace | Track |
| Terrain de décollage | Launch site |
| Localité, recherche grand public | Town, village or other locality |
| Point de décollage | Take-off location |
| Arrivée | Landing site, si le contexte désigne le lieu |

« Town, village or other locality » donne des exemples de lieux recherchables. Ce libellé
ne limite pas les résultats aux villes et villages. Pour un lieu de vol
inconnu, le carnet peut aussi retenir un hameau proche. Le nom reste approximatif.

La date de fin de la dernière tentative de synchronisation initiale
(`bootstrapAt`) peut correspondre à un échec. Elle est distincte de la
dernière synchronisation vérifiée (`verifiedAt`).

## Terminologie provisoire à vérifier

| Français | Proposition EN-GB | Validation requise |
|---|---|---|
| Montgolfière | Hot-air balloon | Usage constructeur |
| Enveloppe, nacelle, brûleur | Envelope, basket, burner | Matériel Cameron |
| Bouteille de propane | Propane cylinder | Désignation du modèle |
| Équipe de récupération | Retrieve crew | Usage britannique |
| Vol captif, vol libre | Tethered flight, free flight | Qualifications |
| Commandant de bord | Pilot-in-command (PIC) | Réglementation applicable |
| Double commande | Dual instruction / dual flight time | Champ du carnet |
| Direction GPS, route suivie | Track | Direction du déplacement au sol. Heading désigne l’orientation du ballon. |
| Vario | Variometer / vertical speed | Instrument ou mesure |
| Altitude, hauteur | Altitude, height | Référence AMSL ou AGL |
| Plancher, plafond | Lower limit, upper limit | Référence verticale |
| Calcul de charge | Load calculation | Manuel et modèle |
| Charge utile, portance disponible | Payload, available lift | Masses incluses et définitions |
| Masse maximale au décollage | Maximum take-off mass (MTOM) | Limite constructeur |
| Abaque de charge | Loading chart | Manuel applicable |
| Température de l’enveloppe | Envelope temperature | Mesure ou limite |

Consulter le manuel du modèle et son amendement applicable avant validation.
Les références suivantes ne prouvent pas l’applicabilité à tous les ballons.

- [Cameron, amendement 18](https://www.cameronballoons.co.uk/c/download/Hot-Air-Balloon-Flight-Manual-Amendment-18-Updated-pages-only.pdf)
- [Cameron, amendement 17](https://www.cameronballoons.co.uk/c/download/Hot-Air-Balloon-Flight-Manual-Amendment-17.pdf)
- [CAA, Balloon Pilot Licence](https://www.caa.co.uk/general-aviation/pilot-licences/balloons/balloon-pilot-licence-bpl/)
- [CAA, Understanding airspace](https://www.caa.co.uk/commercial-industry/airspace/airspace-change/understanding-airspace/)


## Phase 2 — Préparation et météo

| Français | EN-GB | Usage |
|---|---|---|
| Terrain de décollage / point de décollage | Launch site / launch point | Lieu ou coordonnées choisies |
| Ville, village ou autre localité | Town, village or other locality | Recherche, y compris les lieux ruraux |
| Aérodrome / code OACI | Aerodrome / ICAO code | Les noms et les codes restent inchangés |
| Trajectoire prévisionnelle | Predicted track | Prévision météo issue du modèle |
| Projection GPS | Projected track | Extrapolation de la position et du mouvement GPS |
| Analyse de trajectoire | Track analysis | Analyse des trajectoires prévues |
| Préparation du vol | Flight planning | Préparation dans BC. Flight plan désigne un plan de vol réglementaire. |
| Dossier de vol | Flight briefing pack | Préparation du pilote, sans modification des PDF |
| Lignes électriques | Power lines | Libellé de couche commun aux trois écrans |
| Masse en kg | Mass | Conserver les sigles et définitions constructeur |
| Capacité en masse / nombre de passagers | Maximum combined pilot and passenger mass / passenger count | Limite en kg et nombre de personnes distincts |
| Trace GPS | Recorded track | Points effectivement enregistrés |
| Cap moyen | Mean track | Direction moyenne de la trace au sol |
| Ouest-sud-ouest | West-south-west (WSW) | OSO en français, même angle |
| Montée / palier / descente | Climb / level flight / descent | Profil vertical |
| Taux de montée / descente | Rate of climb / descent | Instruments et réglages |
| Altitude du terrain | Ground elevation | Référence AMSL conservée |
| Vent moyen / rafales | Mean wind / gusts | Unités du profil conservées |
| Plafond et visibilité | Cloud ceiling and visibility | Bulletin météo |
| Nuages épars / fragmentés | Scattered cloud / broken cloud | SCT / BKN |
| Brume / brouillard / brume sèche | Mist / fog / haze | BR / FG / HZ |
| Évolution / temporairement | Becoming / temporarily | BECMG / TEMPO |
| Plancher / plafond d’espace aérien | Lower limit / upper limit | Référence verticale d’origine |
| Lignes aériennes / pylône | Overhead power lines ≥ 63 kV / electricity pylon | Couverture et obstacles OSM |
| Fond de carte / carte classique | Basemap / standard map | Le plan et le satellite restent distincts |
| Abaque de charge | Loading chart | Manuel constructeur |
| Température de l’enveloppe | Envelope temperature | Limite constructeur |

### Arbitrages à demander à Cameron et aux pilotes

- Confirmer l’usage de « strategy » pour les variantes de prévision. « Predicted track » et « Projected track » distinguent les données météo et GPS.
- « Load margin », « available load », « permissible load » et « theoretical lift » doivent être rapprochés des définitions et masses exactes de chaque manuel. Ne pas assimiler une estimation à une charge autorisée.
- Vérifier « turning vent », « basket load plate », « frame », les désignations FDS, TOM, MLW, MTOW/RMTOW et MTOM avec les constructeurs concernés. Conserver les références et codes originaux.
- Confirmer « Flight briefing pack » et « launch site » auprès des pilotes. Les modèles réglementaires et PDF restent dans leur langue d’origine.
- Le seuil de fraîcheur METAR de 90 minutes est propre à BC. Les libellés de visibilité, de nuages et de vent décrivent les bulletins. Ils ne constituent pas une autorisation de vol. Les codes METAR, TAF, CAVOK et les heures UTC restent intacts.

Références terminologiques consultées, sans validation constructeur du contenu BC.

- [Met Office, METARs & TAFs](https://www.metoffice.gov.uk/services/transport/aviation/regulated/training-resources-for-aviation/metars-and-tafs)
- [CAA, Danger Areas](https://infringements.caa.co.uk/tutorial/danger-areas/)
- [Cameron, Flight Manual, amendement 18, sections 2.8 et 5.2](https://www.cameronballoons.co.uk/c/download/Hot-Air-Balloon-Flight-Manual-Amendment-18-Updated-pages-only.pdf)

### Cameron Flight Manual Issue 10 — affichage

| Français | EN-GB | Contexte |
| --- | --- | --- |
| Montgolfière / ballon à gaz | Hot-air balloon / Gas balloon | Mes ballons, catégories enregistrées inchangées |
| Vol libre / vol captif | Free flight / Tethered flight | Mode de vol |
| Cylindre / cylindres pleins | Fuel cylinder / Full fuel cylinders | Équipement |
| Consommation de carburant | Fuel consumption | Masse consommée |
| Cadre du brûleur | Burner frame | Uniquement lorsque le cadre est celui du brûleur |
| Calcul de charge / abaque de charge | Loading calculation / Loading chart | Préparation |
| Marge disponible | Remaining load margin | Résultat selon la méthode applicable |
| TOM / MTOM / MLM | Take-off mass / Maximum take-off mass / Minimum landing mass | Définitions et limites du manuel conservées |

La préférence kg/lb concerne la présentation et la saisie. Les valeurs en kg restent la référence des calculs et des documents officiels.
