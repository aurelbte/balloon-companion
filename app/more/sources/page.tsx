"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import NavigationBar from "../../components/NavigationBar";
import styles from "../More.module.css";

export default function SourcesPage() {
  const { phase: t } = useLanguage();
  return <main className={styles.screen}>
    <div className={styles.layout}>
      <Link href="/more" className={styles.back}><ChevronLeft size={18} aria-hidden="true" /> {t("plus")}</Link>
      <h1 className={styles.title}>{t("sources")}</h1>
      <section className={styles.sources}>
        <h2>{t("localities")}</h2>
        <p>
          {t("sourceData")} <a href="https://www.geonames.org/">GeoNames</a> {t("underLicence")}{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
          {t("geoDate")} <a href="https://download.geonames.org/export/dump/">{t("geoArchives")}</a>
          {" "}{t("geoScope")}
        </p>
        <p>{t("geoEdits")}</p>
        <p>{t("approxNames")}</p>
        <h2>{t("aerodromes")}</h2>
        <p>
          <a href="https://ourairports.com/data/">OurAirports</a>{t("airportSource")} <a href="https://www.sia.aviation-civile.gouv.fr/media/dvd/eAIP_29_OCT_2026/Atlas-VAC/PDF_AIPparSSection/VAC/AD/AD-2.LFQO.pdf">SIA</a>.
        </p>
      </section>
    </div>
    <NavigationBar activeItem="Plus" />
  </main>;
}
