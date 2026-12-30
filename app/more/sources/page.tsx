import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import NavigationBar from "../../components/NavigationBar";
import styles from "../More.module.css";

export default function SourcesPage() {
  return <main className={styles.screen}>
    <div className={styles.layout}>
      <Link href="/more" className={styles.back}><ChevronLeft size={18} aria-hidden="true" /> Plus</Link>
      <h1 className={styles.title}>Sources de données et licences</h1>
      <section className={styles.sources}>
        <h2>Localités</h2>
        <p>
          Données de <a href="https://www.geonames.org/">GeoNames</a> sous licence{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
          Extraits du 29 décembre 2026 issus des <a href="https://download.geonames.org/export/dump/">archives GeoNames</a>
          {" "}(cities500, France, Belgique, Maroc et découpages administratifs).
        </p>
        <p>Balloon Companion a filtré les lieux, normalisé les noms, sélectionné des alias et réparti les données par zone de recherche.</p>
        <p>Dans le carnet, les lieux de départ et d’arrivée identifiés automatiquement sont approximatifs. Ils indiquent une localité proche du point GPS, sans garantir la commune exacte.</p>
        <h2>Aérodromes</h2>
        <p>
          <a href="https://ourairports.com/data/">OurAirports</a>, données du domaine public.
          Extrait du 29 décembre 2026, filtré pour l’Europe et le Maroc. Alias complétés et code LFQO vérifié
          auprès du <a href="https://www.sia.aviation-civile.gouv.fr/media/dvd/eAIP_29_OCT_2026/Atlas-VAC/PDF_AIPparSSection/VAC/AD/AD-2.LFQO.pdf">SIA</a>.
        </p>
      </section>
    </div>
    <NavigationBar activeItem="Plus" />
  </main>;
}
