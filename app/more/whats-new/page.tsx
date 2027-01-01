import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import NavigationBar from "../../components/NavigationBar";
import styles from "../More.module.css";

// Ajouter chaque nouvelle publication en tête de liste.
const releases = [
  {
    date: "2027-01-01",
    title: "Vos espaces aériens actualisés automatiquement",
    text: "Balloon Companion actualise désormais quotidiennement les données des espaces aériens de 47 pays. Chaque mise à jour est automatiquement contrôlée avant sa mise à disposition. En cas d'anomalie détectée avant publication, la dernière version validée reste disponible. Vous bénéficiez ainsi de données régulièrement actualisées, sans aucune manipulation supplémentaire.",
  },
  {
    date: "2026-12-30",
    title: "Votre compte pilote protège vos vols",
    text: "Connectez-vous une première fois sur cet appareil. En vol, BC continue d’enregistrer votre trace localement si la connexion se coupe. Vos anciennes données restent sur l’appareil et leur import nécessite votre accord.",
  },
  {
    date: "2026-12-30",
    title: "Repérez l’espace aérien sélectionné",
    text: "Dans Prépa et Vol, touchez un espace aérien pour voir sa surface et son contour en orange. Si plusieurs espaces se superposent, utilisez les flèches de la fiche pour passer de l’un à l’autre.",
  },
  {
    date: "2026-12-30",
    title: "Trouvez un terrain ou une localité dans Prépa",
    text: "Recherchez un aérodrome par son nom ou son code OACI, ou saisissez le nom d’une localité. Touchez l’étoile pour enregistrer un favori et précisez le point de décollage sur la carte.",
  },
  {
    date: "2026-12-30",
    title: "Choisissez votre lieu météo sur la carte",
    text: "Recherchez une localité ou choisissez directement un point sur la carte. Vous pouvez donner un nom à ce lieu et le retrouver dans vos favoris météo.",
  },
  {
    date: "2026-12-30",
    title: "Un repère pour les arrivées inconnues",
    text: "Après le vol, le carnet peut afficher directement le nom d’une localité proche du départ ou de l’arrivée. Ces indications sont approximatives. Vos titres personnalisés et les lieux déjà renseignés sont conservés.",
  },
  {
    date: "2026-12-28",
    title: "Des téléchargements plus fiables",
    text: "Si le téléchargement direct échoue, BC passe par un serveur de secours pour récupérer la même version des espaces aériens. Si les données sont incomplètes, BC réessaie une fois et conserve la dernière copie vérifiée.",
  },
  {
    date: "2026-12-23",
    title: "Les espaces déjà chargés restent visibles hors ligne",
    text: "En Prépa et en Vol, BC télécharge directement les espaces aériens des pays que vous consultez. Les zones déjà chargées sur cet appareil restent consultables sans réseau. À la reconnexion, BC peut charger les nouvelles zones.",
  },
  {
    date: "2026-12-03",
    title: "Des cartes plus lisibles sur téléphone",
    text: "En Prépa et en Vol, les fiches des espaces aériens s’adaptent à l’écran en portrait et en paysage. Faites défiler les détails dans la fiche pour garder le bouton de fermeture accessible.",
  },
  {
    date: "2026-12-03",
    title: "Les aperçus de traces dans le carnet",
    text: "Les aperçus des traces se chargent à mesure que vous faites défiler vos vols. Vous pouvez ainsi parcourir le carnet sans attendre le chargement de toutes les traces.",
  },
  {
    date: "2026-12-01",
    title: "Des espaces aériens dans 47 pays",
    text: "La couverture s’étend à 47 pays, dont la France, la Belgique, le Royaume-Uni et le Maroc. Consultez les espaces aériens sur la carte de Prépa ou de Vol.",
  },
];

const formatDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });

export default function WhatsNewPage() {
  return <main className={styles.screen}>
    <div className={styles.layout}>
      <Link href="/more" className={styles.back}><ChevronLeft size={18} aria-hidden="true" /> Plus</Link>
      <h1 className={styles.title}>Nouveautés</h1>
      {releases.map(({ date, title, text }) => (
        <article className={styles.card} key={title}>
          <div className={styles.cardContent}>
            <time className={styles.eyebrow} dateTime={date}>{formatDate.format(new Date(date))}</time>
            <h2 className="mt-1">{title}</h2>
            <p className={styles.releaseText}>{text}</p>
          </div>
        </article>
      ))}
    </div>
    <NavigationBar activeItem="Plus" />
  </main>;
}
