// Ajouter chaque nouvelle publication en tête de liste.
export const releases = [
  {
    id: "trajectory-performance",
    date: "2027-01-02",
    title: "Des trajectoires plus fluides dans Prépa",
    text: "Chaque trajectoire s’affiche dès qu’elle est prête, pendant que les autres modèles et les données météo du dossier se chargent. Quand vous changez d’altitude ou de modèle, BC réutilise les trajectoires compatibles si les données météo sont encore récentes. Vous pouvez toujours actualiser la météo.",
  },
  {
    id: "time-format",
    date: "2027-01-02",
    title: "Choisissez le format de l’heure",
    text: "Dans Plus → Réglages, choisissez 24 h ou 12 h (AM/PM) pour afficher les horaires. Dans Prépa, saisissez l’heure au format choisi, 12 h ou 24 h. En 12 h, sélectionnez explicitement AM ou PM. Vérifiez l’heure dans l’autre format, la date, le fuseau et l’heure UTC. Le format 24 h reste le choix par défaut, quelle que soit la langue. Les heures aéronautiques en UTC, les durées de vol et les PDF officiels restent inchangés.",
  },
  {
    id: "english-uk",
    date: "2027-01-02",
    title: "Balloon Companion est disponible en anglais",
    text: "Dans Plus, ouvrez Réglages puis Langue pour choisir English (UK). Vous pouvez aussi choisir la langue avant de vous connecter. Le changement est immédiat et vos unités restent inchangées. Dans Réglages → Unités, vous pouvez aussi choisir les kilogrammes (kg) ou les livres (lb) pour saisir et afficher les masses.",
  },
  {
    id: "airspaces-daily",
    date: "2027-01-01",
    title: "Vos espaces aériens actualisés automatiquement",
    text: "Balloon Companion actualise désormais quotidiennement les données des espaces aériens de 47 pays. Chaque mise à jour est automatiquement contrôlée avant sa mise à disposition. En cas d'anomalie détectée avant publication, la dernière version validée reste disponible. Vous bénéficiez ainsi de données régulièrement actualisées, sans aucune manipulation supplémentaire.",
  },
  {
    id: "pilot-account",
    date: "2026-12-30",
    title: "Votre compte pilote protège vos vols",
    text: "Connectez-vous une première fois sur cet appareil. En vol, BC continue d’enregistrer votre trace localement si la connexion se coupe. Vos anciennes données restent sur l’appareil et leur import nécessite votre accord.",
  },
  {
    id: "airspace-highlight",
    date: "2026-12-30",
    title: "Repérez l’espace aérien sélectionné",
    text: "Dans Prépa et Vol, touchez un espace aérien pour voir sa surface et son contour en orange. Si plusieurs espaces se superposent, utilisez les flèches de la fiche pour passer de l’un à l’autre.",
  },
  {
    id: "terrain-search",
    date: "2026-12-30",
    title: "Trouvez un terrain ou une localité dans Prépa",
    text: "Recherchez un aérodrome par son nom ou son code OACI, ou saisissez le nom d’une localité. Touchez l’étoile pour enregistrer un favori et précisez le point de décollage sur la carte.",
  },
  {
    id: "weather-map",
    date: "2026-12-30",
    title: "Choisissez votre lieu météo sur la carte",
    text: "Recherchez une localité ou choisissez directement un point sur la carte. Vous pouvez donner un nom à ce lieu et le retrouver dans vos favoris météo.",
  },
  {
    id: "arrival-label",
    date: "2026-12-30",
    title: "Un repère pour les arrivées inconnues",
    text: "Après le vol, le carnet peut afficher directement le nom d’une localité proche du départ ou de l’arrivée. Ces indications sont approximatives. Vos titres personnalisés et les lieux déjà renseignés sont conservés.",
  },
  {
    id: "reliable-downloads",
    date: "2026-12-28",
    title: "Des téléchargements plus fiables",
    text: "Si le téléchargement direct échoue, BC passe par un serveur de secours pour récupérer la même version des espaces aériens. Si les données sont incomplètes, BC réessaie une fois et conserve la dernière copie vérifiée.",
  },
  {
    id: "offline-airspaces",
    date: "2026-12-23",
    title: "Les espaces déjà chargés restent visibles hors ligne",
    text: "En Prépa et en Vol, BC télécharge directement les espaces aériens des pays que vous consultez. Les zones déjà chargées sur cet appareil restent consultables sans réseau. À la reconnexion, BC peut charger les nouvelles zones.",
  },
  {
    id: "mobile-maps",
    date: "2026-12-03",
    title: "Des cartes plus lisibles sur téléphone",
    text: "En Prépa et en Vol, les fiches des espaces aériens s’adaptent à l’écran en portrait et en paysage. Faites défiler les détails dans la fiche pour garder le bouton de fermeture accessible.",
  },
  {
    id: "journal-thumbnails",
    date: "2026-12-03",
    title: "Les aperçus de traces dans le carnet",
    text: "Les aperçus des traces se chargent à mesure que vous faites défiler vos vols. Vous pouvez ainsi parcourir le carnet sans attendre le chargement de toutes les traces.",
  },
  {
    id: "europe-coverage",
    date: "2026-12-01",
    title: "Des espaces aériens dans 47 pays",
    text: "La couverture s’étend à 47 pays, dont la France, la Belgique, le Royaume-Uni et le Maroc. Consultez les espaces aériens sur la carte de Prépa ou de Vol.",
  },
] as const;
