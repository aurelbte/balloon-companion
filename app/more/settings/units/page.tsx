"use client";

import { useLanguage } from "../../../contexts/LanguageContext";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import NavigationBar from "../../../components/NavigationBar";
import { useUnitPreferences } from "../../../contexts/UnitPreferencesContext";
import styles from "./units.module.css";

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly T[]; onChange(value: T): void }) {
  return <div className={styles.row}><span>{label}</span><div className={styles.segmented} role="group" aria-label={label}>{options.map((option) => <button key={option} type="button" aria-pressed={value === option} onClick={() => onChange(option)}>{option}</button>)}</div></div>;
}

export default function UnitsPage() {
  const { phase: t } = useLanguage();
  const units = useUnitPreferences();
  return <main className={styles.screen}><div className={styles.layout}>
    <Link href="/more/settings" className={styles.back}><ChevronLeft size={18} /> {t("logSettings")}</Link>
    <header className={styles.header}><p>{t("settingsApp")}</p><h1>{t("units")}</h1></header>
    <section className={styles.unitSection}><h2>{t("weather")}</h2>
      <Segmented label={t("wind")} value={units.weather.windSpeedUnit} options={["km/h", "kt"]} onChange={(windSpeedUnit) => units.updateUnitPreferences({ weather: { ...units.weather, windSpeedUnit } })} />
      <Segmented label={t("temperature")} value={units.weather.temperatureUnit} options={["°C", "°F"]} onChange={(temperatureUnit) => units.updateUnitPreferences({ weather: { ...units.weather, temperatureUnit } })} />
    </section>
    <section className={styles.unitSection}><h2>{t("instruments")}</h2>
      <Segmented label={t("speed")} value={units.flightInstruments.speedUnit} options={["km/h", "kt"]} onChange={(speedUnit) => units.updateUnitPreferences({ flightInstruments: { ...units.flightInstruments, speedUnit } })} />
      <Segmented label={t("altitude")} value={units.flightInstruments.altitudeUnit} options={["m", "ft"]} onChange={(altitudeUnit) => units.updateUnitPreferences({ flightInstruments: { ...units.flightInstruments, altitudeUnit } })} />
      <Segmented label={t("logDistance")} value={units.flightInstruments.distanceUnit} options={["km", "NM"]} onChange={(distanceUnit) => units.updateUnitPreferences({ flightInstruments: { ...units.flightInstruments, distanceUnit } })} />
    </section>
    <section className={styles.unitSection}><h2>{t("balloonMasses")}</h2>
      <Segmented label={t("massUnit")} value={units.massUnit} options={["kg", "lb"]} onChange={(massUnit) => units.updateUnitPreferences({ massUnit })} />
    </section>
    <p className={styles.note}>{t("originalUnits")}</p>
  </div><NavigationBar activeItem="Plus" /></main>;
}
